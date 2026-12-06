/**
 * Project hub figures (owner round 2026-11-16): compact per-person summaries,
 * pending approvals and invoice rows for one project.
 *
 * Callers MUST have passed `repository.projectOverview(principal, projectId)`
 * first (object-level authorization). This module only narrows the projection
 * further by role: workers see their own rows, money from invoices and the
 * all-time finance projection is returned only to finance-visible roles.
 */
import {
  NOT_BILLED_TIME_ENTRY_SQL,
  isSupplierTimeEntry,
  projectCalendarDate,
  currentExpenseSql,
  projectWeekFor,
} from '@ja/database';
import { splitUnbilledSources } from '../portal/home-inbox';
import { invoiceSourceHolders } from './invoice-source-holders';
import { projectHourBillingStateSql } from './project-hour-billing';
import { buildMissingList, missingPeopleCount } from './missing-list';
import { personDisplayName } from '$lib/portal/display-name';
import type { openPortalRepository } from './portal-repository';
import { invoiceOpenBalance, netOutstandingByInvoice } from './invoice-balance';
import { projectExpenseTotals, type ProjectExpenseTotals } from './project-expense-totals';
import {
  showWeeklyMarker,
  type WeeklyHoursMarkerData,
} from '$lib/portal/sections/weekly-hours-copy';

type Context = ReturnType<typeof openPortalRepository>;

/** Excludes superseded originals and unapproved corrections, like projectOverview. */
const liveTime = `approval_state NOT IN ('rejected','void')
  AND NOT EXISTS (
    SELECT 1 FROM record_correction_link rcl
      JOIN time_entry correction ON correction.id=rcl.correction_id
     WHERE rcl.record_type='time_entry'
       AND ((rcl.original_id=t.id AND correction.approval_state='approved')
         OR (rcl.correction_id=t.id AND correction.approval_state<>'approved'
           -- Since migration 83 a sent correction rejects its original: keep the correction.
           AND NOT EXISTS (SELECT 1 FROM time_entry superseded WHERE superseded.id=rcl.original_id AND superseded.approval_state IN ('rejected','void')))))`;

export type HubPersonHours = {
  workerId: string;
  name: string;
  monthMinutes: number;
  totalMinutes: number;
  waitingMinutes: number;
  /** #44: sent back to the worker (needs changes), not waiting for approval. */
  sentBackMinutes: number;
  draftMinutes: number;
  approvedMinutes: number;
};
export type HubMoney = { currency: string; amountMinor: string };
export type HubPersonExpenses = {
  workerId: string;
  name: string;
  count: number;
  waitingCount: number;
  missingReceipts: number;
  month: HubMoney[];
  total: HubMoney[];
};
export type HubInvoice = {
  id: string;
  number: string | null;
  state: string;
  currency: string;
  totalMinor: string;
  outstandingMinor: string;
  periodStart: string | null;
  periodEnd: string | null;
  issuedAt: string | null;
  dueAt: string | null;
};
export type HubAssignment = {
  id: string;
  version: number;
  workerId: string;
  name: string;
  role: string | null;
  startsOn: string;
  endsOn: string | null;
  /** Assignment PO (migration 0081); null: the project PO applies. */
  poNumber: string | null;
  /**
   * "Billed to the client" (migration 0104, item 30). Finance-visible roles only: the key is
   * absent for project managers, auditors without finance and workers.
   */
  billToClient?: boolean;
};
export type ProjectHubData = {
  today: string;
  monthStart: string;
  managerName: string | null;
  /** Client default PO (project PO falls back to it on invoices). */
  clientPo: string | null;
  /**
   * The client's invoice identity, for the billing-data checks in "What needs you"
   * (see lib/portal/client-billing-issues.ts). Finance-visible roles only.
   */
  clientBilling: {
    clientId: string;
    billingAddress: string | null;
    billingEmail: string | null;
    taxId: string | null;
  } | null;
  hours: {
    monthMinutes: number;
    totalMinutes: number;
    people: HubPersonHours[];
    /**
     * Items 17/27: the last project weeks (the project's own week start) per worker, from the
     * invoice's weekly classification. Minutes only; never filled for workers.
     */
    weeks?: WeeklyHoursMarkerData[];
  };
  expenses: {
    month: HubMoney[];
    people: HubPersonExpenses[];
    /**
     * Item 26: total in the project currency, billable to the client vs worker only;
     * foreign amounts without a stored conversion apart. Finance-visible roles only.
     */
    totals?: ProjectExpenseTotals | null;
  };
  missingPeople?: number;
  pending: { timeCount: number; timeMinutes: number; expenseCount: number; reportCount: number };
  /**
   * The part of `pending` this viewer may approve: everything for the owner;
   * for a project manager, other people's records except supplier-workforce
   * time (owner-only); nothing for Finance, auditors and workers.
   */
  reviewable: { timeCount: number; timeMinutes: number; expenseCount: number; reportCount: number };
  assignments: HubAssignment[];
  /**
   * Ended (removed) assignments with a real date interval, so the owner or the
   * project manager can change their dates or re-open them.
   */
  endedAssignments: HubAssignment[];
  /**
   * Per person, the last day of an earlier (ended) assignment on this project,
   * including removed ones: re-adding them must start after it (W10).
   */
  lastEndedOn: Record<string, string>;
  invoices: HubInvoice[] | null;
  finance: {
    currency: string;
    approvedUnbilledMinor: string;
    unbilledMinutes: number;
    invoicedMinutes: number;
    notYetInvoicedMinutes: number;
    receivableMinor: string;
    budgetMinor: string | null;
    budgetConsumedBps: string | null;
    missingRate: boolean;
    openDrafts: number;
    overdue: number;
  } | null;
};

const closedInvoiceStates = new Set(['draft', 'approved', 'void', 'credited', 'cancelled', 'superseded', 'paid']);

function sumByCurrency(rows: Array<{ currency: string; amount: string }>): HubMoney[] {
  const totals = new Map<string, bigint>();
  for (const row of rows) totals.set(row.currency, (totals.get(row.currency) ?? 0n) + BigInt(row.amount));
  return [...totals].map(([currency, amount]) => ({ currency, amountMinor: amount.toString() }));
}

export function projectHubData(
  context: Context,
  projectId: string,
  project: { timezone?: unknown; project_manager_id?: unknown },
  options: { financeVisible: boolean },
): ProjectHubData {
  const { sqlite, principal } = context;
  const ownOnly = principal.role === 'worker';
  let today: string;
  try {
    today = projectCalendarDate(String(project.timezone ?? 'UTC'));
  } catch {
    today = new Date().toISOString().slice(0, 10);
  }
  const monthStart = `${today.slice(0, 7)}-01`;
  const scope = ownOnly ? ' AND t.worker_id=?' : '';
  const scopeArgs = ownOnly ? [principal.userId] : [];

  const hourRows = sqlite
    .prepare(
      `SELECT t.worker_id workerId,u.name name,
              SUM(t.minutes) totalMinutes,
              -- Office review 2026-11-30: "this month" counts sent hours, not unsent drafts.
              SUM(CASE WHEN t.work_date>=? AND t.work_date<=? AND t.approval_state<>'draft' THEN t.minutes ELSE 0 END) monthMinutes,
              SUM(CASE WHEN t.approval_state='submitted' THEN t.minutes ELSE 0 END) waitingMinutes,
              SUM(CASE WHEN t.approval_state='needs_changes' THEN t.minutes ELSE 0 END) sentBackMinutes,
              SUM(CASE WHEN t.approval_state='draft' THEN t.minutes ELSE 0 END) draftMinutes,
              SUM(CASE WHEN t.approval_state IN ('approved','locked') THEN t.minutes ELSE 0 END) approvedMinutes
         FROM time_entry t JOIN user u ON u.id=t.worker_id
        WHERE t.project_id=?${scope} AND ${liveTime}
        GROUP BY t.worker_id,u.name ORDER BY u.name`,
    )
    .all(monthStart, today, projectId, ...scopeArgs) as HubPersonHours[];
  const people = hourRows.map((row) => ({
    ...row,
    workerId: String(row.workerId),
    name: personDisplayName(row.name),
    totalMinutes: Number(row.totalMinutes ?? 0),
    monthMinutes: Number(row.monthMinutes ?? 0),
    waitingMinutes: Number(row.waitingMinutes ?? 0),
    sentBackMinutes: Number(row.sentBackMinutes ?? 0),
    draftMinutes: Number(row.draftMinutes ?? 0),
    approvedMinutes: Number(row.approvedMinutes ?? 0),
  }));

  const expenseScope = ownOnly ? ' AND e.worker_id=?' : '';
  const expenseRows = sqlite
    .prepare(
      `SELECT e.worker_id workerId,u.name name,e.currency currency,CAST(e.amount_minor AS TEXT) amount,
              e.spent_on spentOn,e.approval_state state,e.receipt_document_id receipt,
              COALESCE(e.receipt_required,0) receiptRequired
         FROM ${currentExpenseSql(sqlite)} e JOIN user u ON u.id=e.worker_id
        WHERE e.project_id=?${expenseScope} AND e.approval_state NOT IN ('rejected','void')
        ORDER BY u.name`,
    )
    .all(projectId, ...scopeArgs) as Array<{
    workerId: string;
    name: string;
    currency: string;
    amount: string;
    spentOn: string;
    state: string;
    receipt: string | null;
    receiptRequired: number;
  }>;
  const byWorker = new Map<string, typeof expenseRows>();
  for (const row of expenseRows) {
    const list = byWorker.get(row.workerId) ?? [];
    list.push(row);
    byWorker.set(row.workerId, list);
  }
  const inMonth = (row: { spentOn: string }) => row.spentOn >= monthStart && row.spentOn <= today;
  const expensePeople: HubPersonExpenses[] = [...byWorker].map(([workerId, rows]) => ({
    workerId,
    name: personDisplayName(rows[0]?.name),
    count: rows.length,
    waitingCount: rows.filter((row) => ['submitted', 'needs_changes'].includes(row.state)).length,
    missingReceipts: rows.filter((row) => !row.receipt).length,
    month: sumByCurrency(rows.filter((row) => inMonth(row) && row.state !== 'draft')),
    total: sumByCurrency(rows),
  }));

  const pendingSql = (table: string, worker: string) =>
    `SELECT COUNT(*) count FROM ${table} WHERE project_id=? AND approval_state IN ('submitted')${ownOnly ? ` AND ${worker}=?` : ''}`;
  const pendingTime = sqlite
    .prepare(
      `SELECT COUNT(*) count,COALESCE(SUM(minutes),0) minutes FROM time_entry
        WHERE project_id=? AND approval_state='submitted'${ownOnly ? ' AND worker_id=?' : ''}`,
    )
    .get(projectId, ...scopeArgs) as { count: number; minutes: number };
  const pendingExpenses = sqlite
    .prepare(pendingSql('expense', 'worker_id'))
    .get(projectId, ...scopeArgs) as { count: number };
  const pendingDaily = sqlite
    .prepare(pendingSql('daily_report', 'worker_id'))
    .get(projectId, ...scopeArgs) as { count: number };
  const pendingTechnical = sqlite
    .prepare(pendingSql('technical_report', 'author_id'))
    .get(projectId, ...scopeArgs) as { count: number };

  const pending = {
    timeCount: Number(pendingTime.count ?? 0),
    timeMinutes: Number(pendingTime.minutes ?? 0),
    expenseCount: Number(pendingExpenses.count ?? 0),
    reportCount: Number(pendingDaily.count ?? 0) + Number(pendingTechnical.count ?? 0),
  };
  let reviewable = { timeCount: 0, timeMinutes: 0, expenseCount: 0, reportCount: 0 };
  if (principal.role === 'owner_admin') reviewable = pending;
  else if (
    principal.role === 'project_manager' &&
    sqlite
      .prepare(
        "SELECT 1 FROM project_member WHERE project_id=? AND user_id=? AND status='active' AND can_review=1 AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?) LIMIT 1",
      )
      .get(projectId, principal.userId, today, today)
  ) {
    // Self-approval stays blocked and supplier-workforce time is owner-only,
    // so the project page never promises an approval the PM cannot make.
    const time = (
      sqlite
        .prepare(
          "SELECT id,minutes FROM time_entry WHERE project_id=? AND approval_state='submitted' AND worker_id<>?",
        )
        .all(projectId, principal.userId) as Array<{ id: string; minutes: number }>
    ).filter((row) => !isSupplierTimeEntry(sqlite, row.id));
    const others = (table: string, worker: string) =>
      Number(
        (
          sqlite
            .prepare(
              `SELECT COUNT(*) count FROM ${table} WHERE project_id=? AND approval_state='submitted' AND ${worker}<>?`,
            )
            .get(projectId, principal.userId) as { count: number }
        ).count ?? 0,
      );
    reviewable = {
      timeCount: time.length,
      timeMinutes: time.reduce((sum, row) => sum + Number(row.minutes ?? 0), 0),
      expenseCount: others('expense', 'worker_id'),
      reportCount: others('daily_report', 'worker_id') + others('technical_report', 'author_id'),
    };
  }

  // Who is on the project (name, role, dates; never pay): every non-worker role that
  // passed projectOverview sees the list. Finance and auditors read it; only the owner
  // and project managers get the add/end controls (the UI gates them and the
  // assignment actions re-check on the server).
  const canReadAssignments = principal.role !== 'worker';
  const assignmentRows = (where: string): HubAssignment[] =>
    (
        sqlite
          .prepare(
            `SELECT pm.id,pm.version,pm.user_id workerId,u.name,u.email email,
                    -- The person's real role (P4): a supplier coordinator or external
                    -- technician, or a project manager, is not shown as "Worker".
                    CASE WHEN u.role='project_manager' THEN 'project_manager'
                         WHEN sp.profile IS NOT NULL THEN sp.profile
                         ELSE pm.assignment_role END role,
                    pm.starts_on startsOn,pm.ends_on endsOn,
                    ${sqlite.prepare("SELECT 1 FROM pragma_table_info('project_member') WHERE name='po_number'").get() ? 'pm.po_number' : 'NULL'} poNumber,
                    pm.bill_to_client billToClientRaw
               FROM project_member pm JOIN user u ON u.id=pm.user_id
               LEFT JOIN supplier_user_profile sp ON sp.user_id=u.id
              WHERE pm.project_id=? AND ${where} ORDER BY u.name`,
          )
          .all(projectId) as Array<
          Omit<HubAssignment, 'billToClient'> & { email: string | null; billToClientRaw: number }
        >
      ).map(({ email, billToClientRaw, ...row }) => ({
        ...row,
        ...(options.financeVisible ? { billToClient: Number(billToClientRaw ?? 1) === 1 } : {}),
        // Display name, never the login (F6/P3).
        name: personDisplayName(row.name, email),
        id: String(row.id),
        version: Number(row.version),
      }));
  const assignments: HubAssignment[] = canReadAssignments ? assignmentRows("pm.status='active'") : [];
  const endedAssignments: HubAssignment[] = canReadAssignments
    ? assignmentRows("pm.status='inactive' AND pm.ends_on IS NOT NULL AND pm.ends_on>=pm.starts_on")
    : [];

  const lastEndedOn: Record<string, string> = {};
  if (canReadAssignments)
    for (const row of sqlite
      .prepare(
        `SELECT user_id workerId,MAX(ends_on) endsOn FROM project_member
          WHERE project_id=? AND ends_on IS NOT NULL
            AND (status='active' OR (status='inactive' AND ends_on>=starts_on))
          GROUP BY user_id`,
      )
      .all(projectId) as Array<{ workerId: string; endsOn: string }>)
      lastEndedOn[String(row.workerId)] = String(row.endsOn);

  const managerRow = project.project_manager_id
    ? (sqlite.prepare('SELECT name,email FROM user WHERE id=?').get(String(project.project_manager_id)) as
        | { name: string | null; email: string | null }
        | undefined)
    : undefined;
  const managerName = managerRow ? personDisplayName(managerRow.name, managerRow.email) || null : null;

  const clientPo =
    principal.role === 'worker'
      ? null
      : ((
          sqlite
            .prepare(
              'SELECT c.po_reference po FROM project p JOIN client c ON c.id=p.client_id WHERE p.id=?',
            )
            .get(projectId) as { po: string | null } | undefined
        )?.po ?? null);

  let invoices: HubInvoice[] | null = null;
  let finance: ProjectHubData['finance'] = null;
  let clientBilling: ProjectHubData['clientBilling'] = null;
  let expenseTotals: ProjectExpenseTotals | null = null;
  if (options.financeVisible) {
    expenseTotals = projectExpenseTotals(sqlite, projectId);
    clientBilling =
      (sqlite
        .prepare(
          `SELECT c.id clientId,c.billing_address billingAddress,c.billing_email billingEmail,c.tax_id taxId
             FROM project p JOIN client c ON c.id=p.client_id WHERE p.id=?`,
        )
        .get(projectId) as ProjectHubData['clientBilling'] | undefined) ?? null;
    const netOpen = netOutstandingByInvoice(context.v3, principal, { projectId });
    invoices = context.repository
      .listInvoices(principal)
      .filter((invoice) => String(invoice.project_id) === projectId)
      .map((invoice) => {
        const total = BigInt(String(invoice.total_minor ?? 0));
        const state = String(invoice.state);
        return {
          id: String(invoice.id),
          number: invoice.invoice_number ? String(invoice.invoice_number) : null,
          state,
          currency: String(invoice.currency),
          totalMinor: total.toString(),
          // Net of payments and credit notes (T12); drafts, void and credit notes carry none.
          outstandingMinor: closedInvoiceStates.has(state) ? '0' : invoiceOpenBalance(invoice, netOpen).toString(),
          periodStart: invoice.period_start ? String(invoice.period_start) : null,
          periodEnd: invoice.period_end ? String(invoice.period_end) : null,
          issuedAt: invoice.issued_at ? String(invoice.issued_at) : null,
          dueAt: invoice.due_at ? String(invoice.due_at) : null,
        };
      });
    const allTime = context.v3.projectFinance(principal, projectId) as Record<string, unknown>;
    const unbilled = sqlite
      .prepare(
        `SELECT COALESCE(SUM(minutes),0) minutes FROM time_entry
          WHERE project_id=? AND approval_state IN ('approved','locked') AND invoice_id IS NULL
            AND billability_state IN ('pending','billable') AND NOT ${NOT_BILLED_TIME_ENTRY_SQL}
            AND NOT EXISTS (SELECT 1 FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
                   WHERE source.source_type='time' AND source.source_id=time_entry.id
                     AND invoice.state NOT IN ('void','cancelled','superseded'))
            -- Round 2: an approved original replaced by its approved correction counts once.
            AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl
                   JOIN time_entry replacement ON replacement.id=rcl.correction_id
                   WHERE rcl.record_type='time_entry' AND rcl.original_id=time_entry.id
                     AND replacement.approval_state IN ('approved','locked'))`,
      )
      .get(projectId) as { minutes: number };
    const billedHours = sqlite
      .prepare(`
        SELECT bucket,SUM(minutes) minutes FROM (
          SELECT t.minutes,${projectHourBillingStateSql(sqlite)} bucket FROM time_entry t WHERE t.project_id=?
        ) GROUP BY bucket
      `)
      .all(projectId) as Array<{ bucket: string | null; minutes: number }>;
    const outstanding = invoices.reduce((sum, row) => sum + BigInt(row.outstandingMinor), 0n);
    finance = {
      currency: String(allTime.currency ?? ''),
      approvedUnbilledMinor: Array.isArray(allTime.approvedUnbilledSources)
        ? splitUnbilledSources(allTime.approvedUnbilledSources, invoiceSourceHolders(sqlite, new Set([projectId]))).readyMinor
        : String(allTime.approvedUnbilledWipMinor ?? '0'),
      unbilledMinutes: Number(unbilled.minutes ?? 0),
      invoicedMinutes: billedHours.find((row) => row.bucket === 'hours_invoiced')?.minutes ?? 0,
      notYetInvoicedMinutes: billedHours.find((row) => row.bucket === 'hours_not_invoiced')?.minutes ?? 0,
      receivableMinor: outstanding.toString(),
      budgetMinor: allTime.budgetMinor == null ? null : String(allTime.budgetMinor),
      budgetConsumedBps:
        allTime.budgetConsumedBps == null ? null : String(allTime.budgetConsumedBps),
      missingRate: Array.isArray(allTime.alerts) && allTime.alerts.includes('MISSING_RATE'),
      openDrafts: invoices.filter((row) => row.state === 'draft' || row.state === 'approved').length,
      overdue: invoices.filter((row) => row.state === 'overdue').length,
    };
  }

  return {
    today,
    monthStart,
    managerName,
    clientPo,
    clientBilling,
    hours: {
      monthMinutes: people.reduce((sum, row) => sum + row.monthMinutes, 0),
      totalMinutes: people.reduce((sum, row) => sum + row.totalMinutes, 0),
      people,
      weeks: ownOnly ? [] : recentProjectWeeks(context, projectId, today),
    },
    expenses: {
      month: sumByCurrency(expenseRows.filter((row) => inMonth(row) && row.state !== 'draft')),
      people: expensePeople,
      totals: expenseTotals,
    },
    ...(principal.role === 'owner_admin' || principal.backOffice
      ? { missingPeople: missingPeopleCount(buildMissingList(sqlite, principal, { projectId, visibleProjectIds: [projectId], today })) }
      : {}),
    pending,
    reviewable,
    assignments,
    endedAssignments,
    lastEndedOn,
    invoices,
    finance,
  };
}

/** Neutral hub when the summary cannot be computed; the page still renders. */
export function emptyProjectHub(): ProjectHubData {
  const today = new Date().toISOString().slice(0, 10);
  return {
    today,
    monthStart: `${today.slice(0, 7)}-01`,
    managerName: null,
    clientPo: null,
    clientBilling: null,
    hours: { monthMinutes: 0, totalMinutes: 0, people: [] },
    expenses: { month: [], people: [] },
    pending: { timeCount: 0, timeMinutes: 0, expenseCount: 0, reportCount: 0 },
    reviewable: { timeCount: 0, timeMinutes: 0, expenseCount: 0, reportCount: 0 },
    assignments: [],
    endedAssignments: [],
    lastEndedOn: {},
    invoices: null,
    finance: null,
  };
}

/** Project weeks shown on the Hours tab: the current one and the five before it. */
export const HUB_PROJECT_WEEKS = 6;

/** Items 17/27: recent project weeks with weekly rules, newest first (review roles). */
function recentProjectWeeks(context: Context, projectId: string, today: string): WeeklyHoursMarkerData[] {
  try {
    const current = projectWeekFor(context.sqlite, projectId, today);
    const from = new Date(Date.parse(`${current.weekStart}T00:00:00.000Z`) - (HUB_PROJECT_WEEKS - 1) * 7 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    return (
      context.repository.listWeeklyHours(context.principal, {
        projectId,
        from,
        to: current.weekEnd,
      }) as WeeklyHoursMarkerData[]
    )
      .filter(showWeeklyMarker)
      .sort((a, b) => b.weekStart.localeCompare(a.weekStart));
  } catch (error) {
    // Informative only: a failure is logged and never blocks the project page.
    console.warn('project weekly hours unavailable', error instanceof Error ? error.message : error);
    return [];
  }
}
