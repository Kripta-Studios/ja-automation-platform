import { shownExpenseDescription } from '$lib/portal/expense-description';
/**
 * Approvals at scale: one server function for the "to approve" numbers and the
 * paginated Approvals page. Every row comes from the authorized repository
 * queue first (`listApprovalQueue`), is narrowed to visible projects, and only
 * then decorated with operational context for the rows actually sent.
 * Project managers never receive expense money.
 */
import type { openPortalRepository } from './portal-repository';
import { canDecideOperationalApproval } from '@ja/domain';
import {
  AssignmentExpensePolicyRepository,
  isSupplierTimeEntry,
  projectWeekOf,
  projectWeekStartDayLookup,
} from '@ja/database';
import type { WeeklyHoursMarkerData } from '$lib/portal/sections/weekly-hours-copy';
import { projectVisibility, visibleProjectRecords } from '$lib/portal/project-visibility';
import {
  isPendingApproval,
  pendingApprovalSummary,
  type ApprovalPendingSummary,
} from '$lib/portal/home-inbox';
import {
  APPROVAL_BATCH_LIMIT,
  APPROVAL_PAGE_SIZE,
  APPROVED_PAGE_SIZE,
  filterQueueRows,
  groupQueueRows,
  parseApprovalQueueQuery,
  queueFilterOptions,
  queueTotals,
  rowMatchesTab,
  type ApprovalQueuePage,
  type ApprovalTab,
  type ApprovalWorkerSummary,
} from '$lib/portal/approval-queue-page';
import { personDisplayName } from '$lib/portal/display-name';
import { expenseEstimate } from './expense-estimate';
import { ownerExpenseSides } from './owner-expense-sides';
import { timeDayFacts } from './time-day-review';
import { expensesAwaitingClassification } from './approved-expenses-waiting';
import { projectManagerApprovalQueueProjection } from '../../routes/app/[section]/role-projections';

type PortalContext = ReturnType<typeof openPortalRepository>;
type Row = Record<string, unknown>;
type Visible = ReturnType<typeof projectVisibility<Record<string, unknown>>>;

const text = (value: unknown): string => (value == null ? '' : String(value));

function roleRows(context: PortalContext, rows: readonly Row[]): Row[] {
  return context.principal.role === 'project_manager'
    ? projectManagerApprovalQueueProjection(rows)
    : [...rows];
}

/**
 * Exact expense amount and currency for the people who decide on it: owner,
 * Finance and the project's PM (T10: the PM approved expenses blind while the
 * project hub already shows him the same amounts). Reimbursement, billing and
 * payment details stay owner/Finance only.
 */
function withExpenseMoney(context: PortalContext, rows: Row[]): Row[] {
  if (!['owner_admin', 'finance_admin', 'project_manager'].includes(context.principal.role))
    return rows;
  const ids = rows.filter((row) => row.type === 'expense').map((row) => text(row.id));
  const money = new Map<
    string,
    { currency: string; amount_minor: string; project_currency: string; spent_on: string }
  >();
  for (let offset = 0; offset < ids.length; offset += 500) {
    const batch = ids.slice(offset, offset + 500);
    for (const row of context.sqlite
      .prepare(
        `SELECT e.id,e.currency,CAST(e.amount_minor AS TEXT) amount_minor,p.currency project_currency,e.spent_on
           FROM expense e JOIN project p ON p.id=e.project_id
          WHERE e.id IN (${batch.map(() => '?').join(',')})`,
      )
      .all(...batch) as Array<{
      id: string;
      currency: string;
      amount_minor: string;
      project_currency: string;
      spent_on: string;
    }>)
      money.set(row.id, row);
  }
  return rows.map((row) => {
    const found = row.type === 'expense' ? money.get(text(row.id)) : undefined;
    if (!found) return row;
    // ECB indicative amount in the project currency (T36), never stored.
    const estimate = expenseEstimate(
      context.sqlite,
      found.amount_minor,
      found.currency,
      found.project_currency,
      found.spent_on,
    );
    return {
      ...row,
      expense_currency: found.currency,
      expense_amount_minor: found.amount_minor,
      ...(estimate
        ? {
            expense_estimate_minor: estimate.minor,
            expense_estimate_currency: estimate.currency,
            expense_estimate_rate_date: estimate.rateDate,
          }
        : {}),
    };
  });
}

export type PendingApprovals = {
  visible: Visible;
  /** Authorized, visible rows in submitted / needs_changes (operational and report stages). */
  rows: Row[];
  /** The one "to approve" definition: submitted records waiting for this reviewer. */
  summary: ApprovalPendingSummary;
  /**
   * The part of `summary` this viewer can actually approve (P1): everything for
   * the owner; never their own records for anyone else, and for a project
   * manager never supplier-workforce time (owner-only). Home and the nav badge
   * show this number, so they never promise an approval the viewer cannot make.
   */
  reviewable: ApprovalPendingSummary;
};

/** Whether the viewer may decide this pending row (presentation; the server re-checks). */
export function viewerCanDecide(context: PortalContext, row: Row): boolean {
  // R5 (plan 10, 8.4): finance and the back office never decide; no button that fails later.
  if (!canDecideOperationalApproval(context.principal)) return false;
  if (context.principal.role === 'owner_admin') return true;
  if (text(row.worker_id) === context.principal.userId) return false;
  if (
    context.principal.role === 'project_manager' &&
    row.type === 'time' &&
    isSupplierTimeEntry(context.sqlite, text(row.id))
  )
    return false;
  return true;
}

/**
 * The single source of the pending numbers shown in the nav badge, on Home, in
 * the Approvals tabs and in "Approve all".
 */
export function readPendingApprovals(
  context: PortalContext,
  options: { includeArchived?: boolean; visible?: Visible } = {},
): PendingApprovals {
  const visible =
    options.visible ??
    projectVisibility(
      context.repository.listAssignedProjects(context.principal) as Record<string, unknown>[],
      options.includeArchived ?? false,
    );
  const rows = withExpenseMoney(
    context,
    roleRows(
      context,
      visibleProjectRecords(
        context.repository.listApprovalQueue(context.principal, { view: 'pending' }),
        visible.projectIds,
      ),
    ),
  );
  return {
    visible,
    rows,
    summary: pendingApprovalSummary(rows),
    reviewable: pendingApprovalSummary(
      rows.filter((row) => isPendingApproval(row) && viewerCanDecide(context, row)),
    ),
  };
}

/**
 * Supplier-workforce hours waiting on a PM's projects. They never reach the
 * PM queue (owner-only approval), so the PM is told who approves them (P8).
 */
function ownerOnlyTime(
  context: PortalContext,
  projectIds: ReadonlySet<string> | readonly string[],
): { count: number; ownerName: string } | null {
  if (context.principal.role !== 'project_manager') return null;
  const ids = [...projectIds].map(String).filter((id) => context.principal.projectIds.has(id));
  if (!ids.length) return null;
  const rows = context.sqlite
    .prepare(
      `SELECT id FROM time_entry WHERE approval_state='submitted' AND worker_id<>?
          AND project_id IN (${ids.map(() => '?').join(',')}) LIMIT 500`,
    )
    .all(context.principal.userId, ...ids) as Array<{ id: string }>;
  const count = rows.filter((row) => isSupplierTimeEntry(context.sqlite, String(row.id))).length;
  if (!count) return null;
  const owner = context.sqlite
    .prepare(
      "SELECT name,email FROM user WHERE role='owner_admin' AND status='active' ORDER BY created_at LIMIT 1",
    )
    .get() as { name: string | null; email: string | null } | undefined;
  return { count, ownerName: owner ? personDisplayName(owner.name, owner.email) : '' };
}

/** Who approves a PM's own time and expenses (the owner), named on the queue (T83). */
function ownApprover(context: PortalContext): string {
  if (context.principal.role !== 'project_manager') return '';
  const owner = context.sqlite
    .prepare(
      "SELECT name,email FROM user WHERE role='owner_admin' AND status='active' ORDER BY created_at LIMIT 1",
    )
    .get() as { name: string | null; email: string | null } | undefined;
  return owner ? personDisplayName(owner.name, owner.email) : '';
}

type Labels = {
  workerName: (id: string) => string;
  projectLabel: (id: string) => string;
  projectSearch: (id: string) => string;
  identity: (id: string) => Record<string, unknown>;
};

function queueLabels(context: PortalContext, rows: readonly Row[]): Labels {
  const workerIds = [...new Set(rows.map((row) => text(row.worker_id)).filter(Boolean))];
  const names = new Map<string, string>();
  for (let offset = 0; offset < workerIds.length; offset += 500) {
    const batch = workerIds.slice(offset, offset + 500);
    for (const row of context.sqlite
      .prepare(`SELECT id,name,email FROM user WHERE id IN (${batch.map(() => '?').join(',')})`)
      .all(...batch) as Array<{ id: string; name: string | null; email: string | null }>)
      names.set(row.id, personDisplayName(row.name ?? '', row.email ?? '') || text(row.name));
  }
  const projectIds = [...new Set(rows.map((row) => text(row.project_id)).filter(Boolean))];
  const projects = new Map<string, Record<string, unknown>>();
  for (let offset = 0; offset < projectIds.length; offset += 500) {
    const batch = projectIds.slice(offset, offset + 500);
    for (const row of context.sqlite
      .prepare(
        `SELECT p.id,p.name project_name,p.project_number,c.display_name client_name
           FROM project p JOIN client c ON c.id=p.client_id
          WHERE p.id IN (${batch.map(() => '?').join(',')})`,
      )
      .all(...batch) as Array<Record<string, unknown>>)
      projects.set(text(row.id), row);
  }
  return {
    workerName: (id) => names.get(id) ?? '',
    projectLabel: (id) => {
      const project = projects.get(id);
      return project
        ? [project.project_number, project.project_name].filter(Boolean).map(text).join(' · ')
        : '';
    },
    projectSearch: (id) => {
      const project = projects.get(id);
      return project
        ? [project.project_number, project.project_name, project.client_name].map(text).join(' ')
        : '';
    },
    identity: (id) => {
      const project = projects.get(id);
      return project
        ? {
            project_name: project.project_name,
            project_number: project.project_number,
            client_name: project.client_name,
          }
        : {};
    },
  };
}

/**
 * T27: a pending row that replaces a sent-back (or approved) original says so, with the
 * reviewer's earlier note, the worker's reason and the original hours, so the reviewer sees
 * what changed. A record fixed in place after a send-back is marked too. No money is read.
 */
// The timesheet stores this English text when the worker fixes a sent-back day without typing a
// reason (repository saveTimeWeek). It is not the worker's words, so the marker leaves it out.
const SYSTEM_CORRECTION_REASON = 'Hours corrected after reviewer request';

export function resubmissionReader(sqlite: Pick<PortalContext['sqlite'], 'prepare'>) {
  const latestReviewReason = sqlite.prepare(
    "SELECT reason FROM approval_event WHERE entity_type=? AND entity_id=? AND to_state='needs_changes' ORDER BY occurred_at DESC LIMIT 1",
  );
  const correctionLink = (table: 'time_entry' | 'expense') =>
    sqlite.prepare(
      `SELECT link.original_id,link.reason,original.approval_state original_state
         FROM record_correction_link link
         JOIN ${table} original ON original.id=link.original_id
        WHERE link.record_type='${table}' AND link.correction_id=?
          AND original.project_id=? AND original.worker_id=?
        LIMIT 1`,
    );
  const timeCorrectionOf = correctionLink('time_entry');
  const expenseCorrectionOf = correctionLink('expense');
  const originalMinutes = sqlite.prepare('SELECT minutes FROM time_entry WHERE id=?');
  return (row: Row, keys: readonly [string, string, string]): Row => {
    if (row.approval_state !== 'submitted' || !['time', 'expense'].includes(text(row.type)))
      return {};
    const entityType = text(row.type);
    const link = (entityType === 'time' ? timeCorrectionOf : expenseCorrectionOf).get(...keys) as
      | { original_id: string; reason: string | null; original_state: string }
      | undefined;
    if (link) {
      // A rejected original here is one superseded after a send-back (the repository rejects
      // the sent-back original with "Superseded by correction …" when the fix is created).
      const previousNote = latestReviewReason.get(entityType, link.original_id) as
        | { reason: string | null }
        | undefined;
      const minutes =
        entityType === 'time'
          ? (originalMinutes.get(link.original_id) as { minutes: number } | undefined)?.minutes
          : undefined;
      return {
        resubmitted:
          link.original_state === 'approved' || link.original_state === 'locked'
            ? 'correction_of_approved'
            : 'after_send_back',
        ...(previousNote?.reason ? { previous_review_note: previousNote.reason } : {}),
        ...(link.reason && link.reason !== SYSTEM_CORRECTION_REASON
          ? { correction_reason: text(link.reason).slice(0, 500) }
          : {}),
        ...(minutes != null ? { previous_minutes: minutes } : {}),
      };
    }
    // Fixed in place: the same record was sent back and is pending again.
    const previousNote = latestReviewReason.get(entityType, keys[0]) as
      | { reason: string | null }
      | undefined;
    return previousNote
      ? {
          resubmitted: 'after_send_back',
          ...(previousNote.reason ? { previous_review_note: previousNote.reason } : {}),
        }
      : {};
  };
}

/** Operational detail for the rows actually sent (no rates, cost or billing fields). */
function decorator(context: PortalContext, labels: Labels) {
  const isProjectManager = context.principal.role === 'project_manager';
  const isOwner = context.principal.role === 'owner_admin';
  const dailyTitle = context.sqlite.prepare(
    'SELECT summary title FROM daily_report WHERE id=? AND project_id=? AND worker_id=?',
  );
  const technicalTitle = context.sqlite.prepare(
    'SELECT system_name title FROM technical_report WHERE id=? AND project_id=? AND author_id=?',
  );
  const dailyDetail = context.sqlite.prepare(
    `SELECT tasks_completed tasks,problems_found problems,open_items open_items,blockers,next_day_plan next_day,
            safety_notes safety,downtime_minutes downtime FROM daily_report
      WHERE id=? AND project_id=? AND worker_id=?`,
  );
  const technicalDetail = context.sqlite.prepare(
    `SELECT change_summary change,validation_result validation,open_risk risk,
            production_impact impact FROM technical_report
      WHERE id=? AND project_id=? AND author_id=?`,
  );
  const expenseIdentity = context.sqlite.prepare(
    `SELECT e.category,e.vendor,e.description,e.amount_minor,e.currency,e.version,
            e.receipt_document_id,d.media_type receipt_media_type
       FROM expense e
       LEFT JOIN document d ON d.id=e.receipt_document_id
      WHERE e.id=? AND e.project_id=? AND e.worker_id=?`,
  );
  const timeDetail = context.sqlite.prepare(
    'SELECT category,start_time,end_time,break_minutes,activity_summary,version FROM time_entry WHERE id=? AND project_id=? AND worker_id=?',
  );
  const latestReviewReason = context.sqlite.prepare(
    "SELECT reason FROM approval_event WHERE entity_type=? AND entity_id=? AND to_state='needs_changes' ORDER BY occurred_at DESC LIMIT 1",
  );
  const resubmissionContext = resubmissionReader(context.sqlite);
  return (row: Row): Row => {
    const keys = [text(row.id), text(row.project_id), text(row.worker_id)] as const;
    const resubmission = resubmissionContext(row, keys);
    const expense =
      row.type === 'expense'
        ? (expenseIdentity.get(...keys) as
            | {
                category: string;
                vendor: string | null;
                description: string | null;
                amount_minor: string | number;
                currency: string;
                version: number;
                receipt_document_id: string | null;
                receipt_media_type: string | null;
              }
            | undefined)
        : undefined;
    const time =
      row.type === 'time'
        ? (timeDetail.get(...keys) as
            | {
                category: string;
                start_time: string | null;
                end_time: string | null;
                break_minutes: number | null;
                activity_summary: string | null;
                version: number;
              }
            | undefined)
        : undefined;
    const reviewReason =
      row.approval_state === 'needs_changes' && ['time', 'expense'].includes(text(row.type))
        ? (latestReviewReason.get(text(row.type), text(row.id)) as
            | { reason: string | null }
            | undefined)
        : undefined;
    const report = row.type === 'daily' || row.type === 'technical';
    return {
      ...row,
      ...resubmission,
      ...(isOwner && resubmission.resubmitted === 'correction_of_approved'
        ? { back_office_proposal: context.repository.backOfficeProposalForReview(
            context.principal, row.type === 'time' ? 'time_entry' : 'expense', keys[0],
          ) }
        : {}),
      ...(time
        ? {
            time_category: time.category,
            start_time: time.start_time,
            end_time: time.end_time,
            break_minutes: time.break_minutes,
            activity_summary: text(time.activity_summary).slice(0, 500),
            record_version: time.version,
          }
        : {}),
      ...(reviewReason?.reason ? { review_reason: reviewReason.reason } : {}),
      ...(expense
        ? {
            record_version: expense.version,
            receipt_document_id: expense.receipt_document_id ?? '',
            receipt_media_type: expense.receipt_media_type ?? '',
            expense_category: expense.category,
            expense_label:
              expense.vendor?.trim() || shownExpenseDescription(expense.description, expense.category),
            ...(!isProjectManager
              ? {
                  expense_amount_minor: String(expense.amount_minor),
                  expense_currency: expense.currency,
                }
              : {}),
            // Plan 02 sections 10-11 / plan 04 section 7: owner only (client prices, pay).
            ...(isOwner && row.approval_state === 'submitted'
              ? ownerExpenseSides(context.sqlite, keys[0])
              : {}),
          }
        : {}),
      ...(report
        ? {
            report_detail: Object.fromEntries(
              Object.entries(
                ((row.type === 'daily' ? dailyDetail : technicalDetail).get(...keys) ?? {}) as Row,
              )
                .filter(
                  ([, detail]) =>
                    detail !== null && String(detail).trim() !== '' && String(detail) !== '0',
                )
                .map(([key, detail]) => [key, String(detail).slice(0, 2000)]),
            ),
            report_title: text(
              (row.type === 'daily' ? dailyTitle : technicalTitle).get(...keys)?.title,
            ),
          }
        : {}),
      worker_name: labels.workerName(text(row.worker_id)),
      ...labels.identity(text(row.project_id)),
    };
  };
}

/** The Approvals page payload: pending by default, server-side search, filters and paging. */
export function loadApprovalQueuePage(
  context: PortalContext,
  url: URL,
  includeArchived: boolean,
  visible?: Visible,
): ApprovalQueuePage & { projects: Record<string, unknown>[] } {
  const pending = readPendingApprovals(context, { includeArchived, visible });
  // Items 17/27 (2026-12-04): hours are grouped by the project's own week (Saturday on KHS
  // projects, Monday without overtime rules), the week the weekly overtime limit counts.
  const weekDay = projectWeekStartDayLookup(context.sqlite);
  const withProjectWeek = (row: Row): Row =>
    row.type === 'time' && text(row.project_id) && /^\d{4}-\d{2}-\d{2}$/u.test(text(row.date))
      ? {
          ...row,
          week_start: projectWeekOf(text(row.date), weekDay(text(row.project_id), text(row.date)))
            .weekStart,
        }
      : row;
  const decidable = pending.rows.filter((row) => isPendingApproval(row)).map(withProjectWeek);
  const fallbackTab: ApprovalTab | null = url.searchParams.get('tab')
    ? null
    : pending.summary.time.count === 0
      ? pending.summary.expenses.count
        ? 'expenses'
        : pending.summary.reports
          ? 'reports'
          : null
      : null;
  const query = parseApprovalQueueQuery(url.searchParams, fallbackTab);
  const isOwner = context.principal.role === 'owner_admin';
  const labels = queueLabels(context, pending.rows);
  // #16 / #31: who entered crew hours, and days to check before bulk approval.
  const dayFacts = timeDayFacts(context.sqlite, decidable);
  const baseDecorate = decorator(context, labels);
  const decorate = (row: Row): Row => {
    const facts = row.type === 'time' ? dayFacts.get(text(row.id)) : undefined;
    return {
      ...baseDecorate(row),
      ...(facts?.enteredByName ? { entered_by_name: facts.enteredByName } : {}),
      ...(facts?.flag ? { day_flag: facts.flag, day_minutes: facts.dayMinutes } : {}),
    };
  };
  const flagged = (row: Row): boolean =>
    row.type === 'time' && Boolean(dayFacts.get(text(row.id))?.flag);
  const filters = {
    search: query.search,
    worker: query.worker,
    project: query.project,
    week: query.week,
  };
  const filterLabels = { worker: labels.workerName, projectSearch: labels.projectSearch };

  const tabRows = decidable.filter((row) => rowMatchesTab(row, query.tab));
  const options = queueFilterOptions(tabRows, {
    worker: labels.workerName,
    project: labels.projectLabel,
  });
  const matchingAll = filterQueueRows(tabRows, filters, filterLabels);
  // Y4: totals, groups and "Showing N of M" count only what this viewer can
  // decide. A reviewer's own hours/expenses (never self-approvable) are listed
  // apart, collapsed, so the list total matches the tab badge.
  const splitOwn = !isOwner && query.tab !== 'reports';
  // A viewer who cannot approve (finance, back office) reads the queue: only his own
  // records are listed apart; everyone else's stay in the main list, without buttons.
  const approver = canDecideOperationalApproval(context.principal);
  const listed = (row: Row): boolean =>
    approver ? viewerCanDecide(context, row) : text(row.worker_id) !== context.principal.userId;
  const matchingTab = splitOwn ? matchingAll.filter(listed) : matchingAll;
  const ownTab = splitOwn
    ? matchingAll
        .filter((row) => !listed(row))
        .sort((a, b) => text(b.date).localeCompare(text(a.date)))
    : [];

  // `show` pages the list that is open: the approved list in view=approved, else the queue.
  const pendingShow = query.view === 'approved' ? APPROVAL_PAGE_SIZE : query.show;
  let groups: ApprovalQueuePage['groups'] = [];
  let reports: Row[] = [];
  let groupCount = 0;
  if (query.tab === 'reports') {
    const sorted = [...matchingTab].sort((a, b) => text(a.date).localeCompare(text(b.date)));
    reports = sorted.slice(0, pendingShow).map(decorate);
  } else {
    const all = groupQueueRows(
      matchingTab,
      query.tab === 'time' ? 'time' : 'expense',
      labels.workerName,
    );
    groupCount = all.length;
    const shown = all.slice(0, pendingShow);
    const markers = query.tab === 'time' ? weeklyHoursForGroups(context, shown) : null;
    groups = shown.map((group) => ({
      key: group.key,
      kind: group.kind,
      workerId: group.workerId,
      workerName: group.workerName,
      weekStart: group.weekStart,
      rows: group.rows.map(decorate),
      ...(markers
        ? {
            weeklyHours: markers.filter(
              (marker) =>
                marker.workerId === group.workerId &&
                marker.weekStart === group.weekStart &&
                group.rows.some((row) => text(row.project_id) === marker.projectId),
            ),
          }
        : {}),
    }));
  }

  // "Approve all" acts on every matching submitted hour and expense, oldest first,
  // in batches of APPROVAL_BATCH_LIMIT (one transaction each).
  const approvable = filterQueueRows(
    decidable.filter((row) => row.type === 'time' || row.type === 'expense'),
    filters,
    filterLabels,
  ).sort(
    (a, b) => text(a.date).localeCompare(text(b.date)) || text(a.id).localeCompare(text(b.id)),
  );
  const ownable = isOwner
    ? []
    : approvable.filter((row) => text(row.worker_id) === context.principal.userId);
  const decidableAll = isOwner
    ? approvable
    : approvable.filter((row) => viewerCanDecide(context, row));
  // #16: flagged days are approved one by one after a look, never in bulk.
  const actionable = decidableAll.filter((row) => !flagged(row));
  const flaggedExcluded = decidableAll.length - actionable.length;
  const batchRows = actionable.slice(0, APPROVAL_BATCH_LIMIT);
  const versionOf = {
    time: context.sqlite.prepare('SELECT version FROM time_entry WHERE id=?'),
    expense: context.sqlite.prepare('SELECT version FROM expense WHERE id=?'),
  };
  const tokens = batchRows.flatMap((row) => {
    const version = (row.type === 'time' ? versionOf.time : versionOf.expense).get(
      text(row.id),
    )?.version;
    return version == null ? [] : [`${text(row.type)}:${text(row.id)}:${text(version)}`];
  });
  const byWorker = new Map<string, Row[]>();
  for (const row of batchRows) {
    const list = byWorker.get(text(row.worker_id)) ?? [];
    list.push(row);
    byWorker.set(text(row.worker_id), list);
  }
  const workers: ApprovalWorkerSummary[] = [...byWorker]
    .map(([workerId, list]) => ({
      workerId,
      workerName: labels.workerName(workerId),
      projects: [...new Set(list.map((row) => labels.projectLabel(text(row.project_id))))],
      ...queueTotals(list),
    }))
    .sort((a, b) => a.workerName.localeCompare(b.workerName));

  const waitingAll = filterQueueRows(
    pending.rows.map(withProjectWeek).filter(
      (row) => row.approval_state === 'needs_changes' && rowMatchesTab(row, query.tab),
    ),
    filters,
    filterLabels,
  ).sort((a, b) => text(b.date).localeCompare(text(a.date)));

  // Approved, not invoiced: only on request (it grows with every approved week).
  let approved: ApprovalQueuePage['approved'] = null;
  if (query.view === 'approved') {
    const rows = roleRows(
      context,
      visibleProjectRecords(
        context.repository.listApprovalQueue(context.principal, { view: 'approved' }),
        pending.visible.projectIds,
      ),
    ).filter((row) => rowMatchesTab(row, query.tab));
    const approvedLabels = queueLabels(context, rows);
    const matching = filterQueueRows(rows, filters, {
      worker: approvedLabels.workerName,
      projectSearch: approvedLabels.projectSearch,
    }).sort((a, b) => text(b.date).localeCompare(text(a.date)));
    approved = {
      count: matching.length,
      rows: matching.slice(0, query.show).map(decorator(context, approvedLabels)),
    };
  }

  const financeQueueRows = ['owner_admin', 'finance_admin', 'auditor_read_only'].includes(
    context.principal.role,
  )
    ? visibleProjectRecords(
        context.repository.listApprovalQueue(context.principal, { view: 'finance' }),
        pending.visible.projectIds,
      )
    : [];
  // Item 18: approved expenses that still wait for Finance's classification (the owner's
  // approval already took them out of the Finance stage) are listed here too.
  const queuedIds = new Set(financeQueueRows.map((row) => `${text(row.type)}:${text(row.id)}`));
  const financeRows = [
    ...financeQueueRows,
    ...(['owner_admin', 'finance_admin', 'auditor_read_only'].includes(context.principal.role)
      ? expensesAwaitingClassification(context.sqlite, [...pending.visible.projectIds]).filter(
          (row) => !queuedIds.has(`expense:${row.id}`),
        )
      : []),
  ] as typeof financeQueueRows;
  // Item 17 (owner decision): no automatic default policy. When no person expense policy
  // matches an expense that waits for classification, the queue says so and links to a
  // prefilled policy form. Only Owner and Finance may read the policy preview.
  const policyRepository = ['owner_admin', 'finance_admin'].includes(context.principal.role)
    ? new AssignmentExpensePolicyRepository(context.sqlite)
    : null;
  const withPolicyWarning = (row: Row): Row => {
    if (
      !policyRepository ||
      text(row.type) !== 'expense' ||
      text(row.commercial_classification_state) === 'classified'
    )
      return row;
    try {
      const issues = policyRepository.preview(context.principal, text(row.id)).issues ?? [];
      return issues.includes('missing_policy') ? { ...row, policy_missing: 1 } : row;
    } catch {
      return row;
    }
  };
  const financeLabels = queueLabels(context, financeRows);

  return {
    projects: pending.visible.projects.map((project) => ({
      id: project.id,
      name: project.name,
      project_number: project.project_number,
      status: project.status,
    })),
    query,
    pageSize: query.view === 'approved' ? APPROVED_PAGE_SIZE : APPROVAL_PAGE_SIZE,
    summary: pending.summary,
    reviewable: pending.reviewable,
    ownerOnlyTime: ownerOnlyTime(context, pending.visible.projectIds),
    ownApprover: ownApprover(context),
    options,
    filtersActive: Boolean(query.search || query.worker || query.project || query.week),
    matching: {
      ...queueTotals(matchingTab),
      reports: query.tab === 'reports' ? matchingTab.length : 0,
      groups: groupCount,
    },
    groups,
    reports,
    waiting: { count: waitingAll.length, rows: waitingAll.slice(0, 25).map(decorate) },
    ownEntries: {
      count: ownTab.length,
      minutes: queueTotals(ownTab).minutes,
      rows: ownTab.slice(0, 25).map(decorate),
    },
    approveAll: {
      matching: queueTotals(actionable),
      batch: queueTotals(batchRows),
      workers,
      tokens,
      ownExcluded: ownable.length,
      flaggedExcluded,
    },
    approved,
    finance: {
      count: financeRows.length,
      rows: financeRows.slice(0, 50).map(decorator(context, financeLabels)).map(withPolicyWarning),
    },
  };
}

/**
 * Weekly hours of the project weeks shown in the queue (items 17/27), from the repository's
 * read-only classification (the invoice's own slices). The repository projects by role:
 * Owner/Finance/PM get Regular/OT/DT/Travel minutes, a worker only plain hours. Minutes only.
 */
function weeklyHoursForGroups(
  context: PortalContext,
  groups: ReadonlyArray<{ workerId: string; weekStart: string; rows: readonly Row[] }>,
): WeeklyHoursMarkerData[] {
  const ranges = new Map<string, { from: string; to: string }>();
  for (const group of groups)
    for (const row of group.rows) {
      const projectId = text(row.project_id);
      const date = text(row.date);
      if (!projectId || !date) continue;
      const range = ranges.get(projectId);
      if (!range) ranges.set(projectId, { from: date, to: date });
      else {
        if (date < range.from) range.from = date;
        if (date > range.to) range.to = date;
      }
    }
  const wanted = new Set(groups.map((group) => `${group.workerId}|${group.weekStart}`));
  const markers: WeeklyHoursMarkerData[] = [];
  for (const [projectId, range] of ranges) {
    try {
      for (const marker of context.repository.listWeeklyHours(context.principal, {
        projectId,
        ...range,
      }) as WeeklyHoursMarkerData[])
        if (wanted.has(`${marker.workerId}|${marker.weekStart}`)) markers.push(marker);
    } catch {
      // Informative only: a failure is logged and never blocks the approval queue.
      console.warn('weekly hours marker unavailable', projectId);
    }
  }
  return markers;
}
