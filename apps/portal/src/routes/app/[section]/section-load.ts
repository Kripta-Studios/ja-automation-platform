import { personDisplayName } from '$lib/portal/display-name';
import { ownerExpenseControls } from '$lib/server/owner-expense-controls';
import { ownExpenseUnitPrices } from '$lib/server/own-expense-unit-prices';
import {
  ownPayPeriodStatus,
  ownPayView,
  ownSettlementsView,
} from '$lib/server/worker-pay-visibility';
import { viewerWorkTimeZone, withResolvedMissingTime } from '$lib/server/notification-reminders';
import { invoiceSourceHolders } from '$lib/server/invoice-source-holders';
import { approvedExpensesWaiting } from '$lib/server/approved-expenses-waiting';
import {
  documentClassificationFor,
  withDocumentClassificationFacts,
} from '$lib/server/document-classification-load';
import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  clientOfficesAvailable,
  AssignmentExpensePolicyRepository,
  supplierExpenseRulesForViewer,
  supplierExpensePaybackForViewer,
  CrewLeaderRepository,
  MailIdentityRepository,
  cancelledInvoiceSettings,
  listInvoiceEmailDeliveries,
} from '@ja/database';
import { canManageClients } from '@ja/domain';
import { error, redirect } from '@sveltejs/kit';
import { defaultLookbackPeriod, isRealIsoDate } from '$lib/server/iso-date';
import type { ProblemData } from '$lib/problem/contract';
import { openPortalRepository } from '$lib/server/portal-repository';
import {
  openReturnedTime,
  projectManagerNames,
  rejectedTimeInRange,
  timeRecorders,
} from '$lib/server/time-returns';
import { mondayOf } from '$lib/server/portal-week';
import { listSignedWeekSheets, signedSheetWeekSent } from '$lib/server/signed-week-sheets';
import { workerPayOutstanding } from '$lib/server/worker-pay-outstanding';
import { listProjectSettlementWorkers } from '$lib/server/finance-settlement-workers';
import { financeResultCache } from '$lib/server/finance-read-cache';
import { buildMoneyOverview, slimFinancePortfolio } from '$lib/server/money-overview';
import { canReadFinanceEngine, moneyFinanceSummary, moneyWorkProjects } from '$lib/server/finance-engine-api';
import { withNetOutstanding } from '$lib/server/invoice-balance';
import { draftInvoiceProfits } from '$lib/server/invoice-profit';
import { buildRatesOverview } from '$lib/server/rates-overview';
import { loadApprovalQueuePage } from '$lib/server/approval-queue';
import {
  buildTimeOverview,
  OVERVIEW_SELECT_LIMIT,
  overviewBillingSets,
  overviewDrillBilling,
  overviewEntries,
  overviewFilters,
  overviewPeriod,
  timeOverviewPeople,
  type OverviewBillingSets,
  type TimeOverviewData,
} from '$lib/server/time-overview';
import type { OverviewEntry } from '$lib/portal/time-overview-types';
import type { ExpenseBulkOp } from '$lib/portal/expense-overview-types';
import { buildExpenseOverview, captureExpenses } from '$lib/server/expense-overview';
import { buildAuditPage } from '$lib/server/audit-page';
import { buildClientDirectory } from '$lib/server/client-directory';
import { projectWorkflowFrom } from '$lib/portal/assignment-form-action';
import {
  reviewFinanceReimbursement,
  withFinanceReimbursementSnapshot,
} from '$lib/server/finance-reimbursement-review';
import type { PageServerLoad } from './$types';
import type { PortalRow } from '$lib/portal/portal-data';
import {
  projectManagerMilestoneProjection,
  projectManagerSearchProjection,
  projectManagerSearchSuggestionsProjection,
} from './role-projections';
import {
  listMailboxAccounts,
  listPortalLinkedMailboxes,
  mailboxQueryFrom,
  pageMailboxDirectory,
  type MailboxDirectoryMeta,
} from '$lib/server/mail-directory';
import { pagePeopleDirectory, peopleQueryFrom } from '$lib/server/team-directory-page';
import { loadTeamDirectoryExtras } from '$lib/server/team-directory-load';
import { describePayInterval, nextOwnPayPeriod, OwnerTimeControls, projectWeekStartDay } from '@ja/database';
import { overviewWeeklyHours, sheetWeeklyHours } from '$lib/server/weekly-hours';
import { withNextInvoicePeriods } from '$lib/server/intervals';
import {
  includesArchivedProjectHistory,
  normalizeVisibleProjectSelection,
  projectVisibility,
  visibleProjectRecords,
} from '$lib/portal/project-visibility';
import { clientCalendarWindow, normalizeCalendarMonth } from '$lib/portal/client-work-calendar';
import { publishedAssignmentMatches } from '$lib/portal/sections/published-assignment-filter';
import {
  buildReportWindow,
  isTechnicalReport,
  reportFiltersFromUrl,
  reportWindowLimit,
} from '$lib/portal/sections/report-window';
import { browseRecords } from '$lib/portal/ui/record-browser';
import { buildMissingList, canSeeMissingList, type MissingList } from '$lib/server/missing-list';
import { hidesWorkerPay, ledgerFor, moneyOverviewFor } from '$lib/server/back-office-visibility';
import { isSystemAccount } from '$lib/portal/system-accounts';

/** Own recent hours and last daily report, used to prefill a new daily report. */
function ownReportPrefill(
  sqlite: DatabaseSync,
  userId: string,
  visible: ReadonlySet<string>,
) {
  const since = new Date(Date.now() - 8 * 86_400_000).toISOString().slice(0, 10);
  const recentTime = (
    sqlite
      .prepare(
        // Effective hours only, as on the Time screen: an entry superseded by a live
        // correction counts once, as the correction.
        `SELECT project_id projectId, work_date workDate, SUM(minutes) minutes
           FROM time_entry
          WHERE worker_id=? AND work_date>=? AND approval_state NOT IN ('void','rejected')
            AND NOT EXISTS (
              SELECT 1 FROM record_correction_link rcl
                JOIN time_entry correction ON correction.id=rcl.correction_id
               WHERE rcl.record_type='time_entry' AND rcl.original_id=time_entry.id
                 AND correction.approval_state NOT IN ('rejected','void'))
          GROUP BY project_id, work_date
          ORDER BY work_date DESC`,
      )
      .all(userId, since) as unknown as Array<{ projectId: string; workDate: string; minutes: number }>
  )
    .filter((row) => visible.has(String(row.projectId)))
    .map((row) => ({ ...row, minutes: Number(row.minutes) }));
  const last = (
    sqlite
      .prepare(
        `SELECT project_id projectId, work_date workDate, COALESCE(site_shift,'') siteShift,
                COALESCE(open_items,'') openItems, COALESCE(next_day_plan,'') nextDayPlan
           FROM daily_report
          WHERE worker_id=? AND approval_state<>'void'
          ORDER BY work_date DESC, created_at DESC
          LIMIT 5`,
      )
      .all(userId) as unknown as Array<{
      projectId: string;
      workDate: string;
      siteShift: string;
      openItems: string;
      nextDayPlan: string;
    }>
  ).find((row) => visible.has(String(row.projectId)));
  return { recentTime, lastDaily: last ?? null };
}

/** Active assignments and distinct active workers per project, for slim lists. */
function projectAssignmentCounts(assignments: ReadonlyArray<Record<string, unknown>>) {
  const counts: Record<string, { active: number; workers: number }> = {};
  const seen = new Set<string>();
  for (const assignment of assignments) {
    if (assignment.status !== 'active') continue;
    const projectId = String(assignment.project_id ?? '');
    const workerId = String(assignment.user_id ?? assignment.worker_id ?? '');
    const entry = (counts[projectId] ??= { active: 0, workers: 0 });
    entry.active += 1;
    if (workerId && !seen.has(`${projectId}\u0000${workerId}`)) {
      seen.add(`${projectId}\u0000${workerId}`);
      entry.workers += 1;
    }
  }
  return counts;
}

const DOCUMENT_PAGE_SIZE = 25;

/** Documents register (scale): search + order on the server, one page of 25. */
function pageDocuments(rows: PortalRow[], params: URLSearchParams) {
  const find = (params.get('find') ?? '').trim().slice(0, 120);
  const requestedOrder = params.get('order');
  const order: 'newest' | 'oldest' | 'name' =
    requestedOrder === 'oldest' || requestedOrder === 'name' ? requestedOrder : 'newest';
  const matched = browseRecords(rows, find, '', order);
  const pages = Math.max(1, Math.ceil(matched.length / DOCUMENT_PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(params.get('page'))) || 1));
  return {
    documents: matched.slice((page - 1) * DOCUMENT_PAGE_SIZE, page * DOCUMENT_PAGE_SIZE),
    documentList: {
      find,
      order,
      page,
      pages,
      pageSize: DOCUMENT_PAGE_SIZE,
      total: rows.length,
      matched: matched.length,
    },
  };
}

const sections = [
  'time',
  'reports',
  'expenses',
  'projects',
  'pay',
  'documents',
  'notifications',
  'profile',
  'planning',
  'approvals',
  'billing',
  'finance',
  'ledger',
  'accounting',
  'audit',
];

const cachedMoneyOverview = financeResultCache<ReturnType<typeof buildMoneyOverview>>();

export const sectionLoad: PageServerLoad = async ({ locals, params, url }) => {
  const section = params.section;
  if (!section || !sections.includes(section)) error(404, 'Page not found');
  if (!locals.user) redirect(303, '/j-aautomation/app/login');
  if (
    ['billing', 'finance', 'ledger', 'accounting'].includes(section) &&
    !['owner_admin', 'finance_admin', 'auditor_read_only'].includes(locals.user.role ?? '')
  )
    error(403, 'Finance access required');
  if (section === 'audit' && !['owner_admin', 'auditor_read_only'].includes(locals.user.role ?? ''))
    error(403, 'Audit access required');
  if (
    section === 'approvals' &&
    !['owner_admin', 'project_manager', 'finance_admin'].includes(locals.user.role ?? '')
  )
    error(403, 'Approval access required');
  const context = openPortalRepository(locals);
  try {
    const restrictedProfile = context.sqlite
      .prepare('SELECT profile FROM supplier_user_profile WHERE user_id=?')
      .get(context.principal.userId) as
      | { profile: 'external_technician' | 'supplier_coordinator' }
      | undefined;
    if (restrictedProfile && !['time', 'expenses', 'reports', 'profile'].includes(section))
      error(403, 'Operational account: access denied');
    const searchQuery = url.searchParams.get('q')?.trim() ?? '';
    const isProjectManager = context.principal.role === 'project_manager';
    const includeArchived = includesArchivedProjectHistory(url.searchParams);
    function normalizeProjectQuery(projectIds: ReadonlySet<string>): string {
      const requested = url.searchParams.get('project');
      const selected = normalizeVisibleProjectSelection(requested, projectIds);
      if (requested && !selected) {
        const canonical = new URL(url);
        canonical.searchParams.delete('project');
        redirect(303, `${canonical.pathname}${canonical.search}${canonical.hash}`);
      }
      return selected;
    }
    const canonicalOwner = (() => {
      if (context.principal.role !== 'owner_admin') return false;
      try {
        new MailIdentityRepository(context.sqlite).assertCanonicalOwner(context.principal);
        return true;
      } catch {
        return false;
      }
    })();
    const common = {
      workers:
        ['owner_admin', 'project_manager', 'finance_admin'].includes(context.principal.role) &&
        ['time', 'expenses', 'reports'].includes(section)
          ? context.repository
              .listAllWorkers(context.principal)
              .filter(
                (worker) =>
                  worker.status === 'active' &&
                  ['worker', 'project_manager'].includes(String(worker.role)) &&
                  !isSystemAccount(worker),
              )
          : [],
      // Presentation only: lets the shell hide "Include archived" when nothing is archived.
      archivedProjectCount:
        !restrictedProfile &&
        ['owner_admin', 'project_manager', 'finance_admin', 'auditor_read_only'].includes(
          context.principal.role,
        )
          ? context.repository
              .listAssignedProjects(context.principal)
              .filter((project) => project.status === 'archived').length
          : 0,
      // canonicalOwner lets the Ctrl+K navigator offer owner-only People actions.
      user: { ...locals.user, workforceProfile: restrictedProfile?.profile, canonicalOwner },
      section,
      searchQuery,
      // Supplier-workforce accounts get no record search; Ctrl+K offers only
      // their own authorized projects (the same list as their Time picker).
      restrictedProjectSuggestions: restrictedProfile
        ? (context.repository.listAssignedProjects(context.principal) as Array<Record<string, unknown>>)
            .slice(0, 50)
            .map((project) => ({
              id: String(project.id),
              number: String(project.project_number ?? ''),
              name: String(project.name ?? ''),
            }))
        : [],
      searchSuggestions: restrictedProfile
        ? []
        : isProjectManager
          ? projectManagerSearchSuggestionsProjection(
              context.repository.searchSuggestions(context.principal, 24, { includeArchived }),
            )
          : context.repository.searchSuggestions(context.principal, 24, { includeArchived }),
      searchResults:
        !restrictedProfile && searchQuery.length >= 2
          ? isProjectManager
            ? projectManagerSearchProjection(
                context.repository.search(context.principal, searchQuery, { includeArchived }),
              )
            : context.repository.search(context.principal, searchQuery, { includeArchived })
          : [],
    };
    switch (section) {
      case 'time': {
        // One week timesheet (rows = project + category, columns = days) and
        // a compact register. Planned/scheduled hours are never projected
        // into the sheet: only recorded actual time is returned.
        const timeScope = projectVisibility(
          context.repository.listAssignedProjects(context.principal),
          includeArchived,
        );
        const timeProjects = timeScope.projects;
        const selectedProject = normalizeProjectQuery(timeScope.projectIds);
        const timeProjectIds = timeProjects.map((project) => String(project.id));
        const allAssignments = (
          timeProjectIds.length
            ? context.sqlite
                .prepare(
                  `SELECT pm.project_id,pm.user_id AS worker_id,pm.starts_on,pm.ends_on
                     FROM project_member pm
                     JOIN project p ON p.id=pm.project_id
                    WHERE pm.project_id IN (${timeProjectIds.map(() => '?').join(',')})
                      AND pm.status='active'
                      AND p.status IN ('active','planned','paused')`,
                )
                .all(...timeProjectIds)
            : []
        ) as Array<Record<string, unknown>>;
        // R5: the back office records hours for a person on his assignment ("Add hours for
        // this person" on the Missing list); the repository checks the live capability.
        const delegating =
          ['owner_admin', 'project_manager'].includes(context.principal.role) ||
          Boolean(context.principal.backOffice);
        // "One day" mode selects a day; the sheet loads that day's ISO week.
        const requestedDay = url.searchParams.get('day');
        const timeDay = requestedDay && isRealIsoDate(requestedDay) ? requestedDay : '';
        const weekStart = mondayOf(timeDay || url.searchParams.get('week'));
        const weekEnd = context.repository.listOwnTimeWeek(context.principal, weekStart).weekEnd;
        const crew = context.principal.role === 'worker' && !delegating
          ? new CrewLeaderRepository(context.sqlite) : null;
        const today = new Date().toISOString().slice(0, 10);
        const captureDay = url.searchParams.get('mode') === 'week' ? '' : timeDay || (today >= weekStart && today <= weekEnd ? today : weekStart);
        const crewAssignments: Array<{project_id:string;worker_id:string;starts_on:string;ends_on:string;name:string}> = [];
        for (const project of crew?.projects(context.principal) ?? []) {
          if (!timeScope.projectIds.has(project.id) || (selectedProject && project.id !== selectedProject)) continue;
          for (const person of crew!.weekPeople(context.principal, project.id, weekStart)) {
            if (person.own) continue;
            for (const day of person.days) {
              if (captureDay && day !== captureDay) continue;
              crewAssignments.push({project_id:project.id,worker_id:person.id,starts_on:day,ends_on:day,name:person.name});
            }
          }
        }
        const crewPeople = new Map(crewAssignments.map(row => [row.worker_id, {id:row.worker_id,name:row.name}]));
        const assignedWorkerIds = new Set(allAssignments.map((row) => String(row.worker_id)));
        // Picker: the viewer first ("Myself"), then everyone else once, by name.
        // D3/D5 (round 2): a supplier coordinator never logs billable hours, and supplier
        // staff hours are recorded by their coordinator, not by a project manager.
        const supplierProfiles = new Map(
          (
            context.sqlite
              .prepare('SELECT user_id,profile FROM supplier_user_profile')
              .all() as Array<{ user_id: string; profile: string }>
          ).map((row) => [row.user_id, row.profile]),
        );
        // Owner powers (2026-11-25): the Owner may record for every active workforce
        // member, supplier technicians and coordinators included, assigned or not (a day
        // outside the assignment is saved through "Extend/create the assignment and save").
        const ownerPicker = context.principal.role === 'owner_admin';
        const pickable = (id: string) => !supplierProfiles.has(id) || ownerPicker;
        const timeWorkers = delegating
          ? (() => {
              const others = new Map<string, { id: string; name: string }>();
              for (const worker of common.workers as Array<Record<string, unknown>>) {
                const id = String(worker.id);
                if (
                  id === context.principal.userId ||
                  (!ownerPicker && !assignedWorkerIds.has(id)) ||
                  others.has(id) ||
                  !pickable(id)
                )
                  continue;
                others.set(id, { id, name: String(worker.name ?? '') });
              }
              return [
                ...(assignedWorkerIds.has(context.principal.userId)
                  ? [{ id: context.principal.userId, name: locals.user.name ?? locals.user.email }]
                  : []),
                ...[...others.values()].sort((a, b) => a.name.localeCompare(b.name)),
              ];
            })()
          : crewPeople.size ? [{id:context.principal.userId,name:locals.user.name ?? locals.user.email}, ...crewPeople.values()] : [];
        const requestedWorker = url.searchParams.get('worker')?.trim() ?? '';
        const timeWorkerId = !delegating && !crewPeople.size
          ? context.principal.userId
          : timeWorkers.some((worker) => worker.id === requestedWorker)
            ? requestedWorker
            : context.principal.userId;
        const delegatedCrewWorker = crewPeople.has(timeWorkerId) && timeWorkerId !== context.principal.userId;
        const timeAssignments = (delegatedCrewWorker ? crewAssignments : allAssignments).filter(
          (assignment) => String(assignment.worker_id) === timeWorkerId,
        );
        const crewRows: PortalRow[] = delegatedCrewWorker ? [...new Set(timeAssignments.map(row => String(row.project_id)))].flatMap(projectId =>
          crew!.entries(context.principal, projectId, weekStart, weekEnd)
            .filter(row => row.workerId === timeWorkerId && !row.replaced)
            .map(row => {
              const detail = crew!.entryDetail(context.principal,row.id);
              return {id:row.id,worker_id:row.workerId,project_id:projectId,work_date:row.workDate,category:row.category,
                minutes:row.minutes,version:row.version,approval_state:row.approvalState,activity_summary:row.summary,
                start_time:detail.startTime,end_time:detail.endTime,break_minutes:detail.breakMinutes,
                review_reason:detail.reviewReason ?? null,editable:row.editable};
            })) : [];
        const ownWeekRows = delegatedCrewWorker ? crewRows : context.repository.listTimeForScope(context.principal, {
          from: weekStart,
          to: weekEnd,
        });
        // T19: a worker's own list is already scoped by the repository (the
        // assignment must cover the day; closed projects, stale sessions and
        // revoked supplier grants excluded). Keep entries of an assignment that
        // has ended visible (read-only) instead of filtering them by today's
        // project list.
        const weekEntries = (
          context.principal.role === 'worker'
            ? ownWeekRows
            : visibleProjectRecords(ownWeekRows, timeScope.projectIds)
        )
          .filter(
            (row) =>
              String(row.worker_id) === timeWorkerId &&
              !['void', 'rejected'].includes(String(row.approval_state)) &&
              !row.active_correction_id,
          )
          .map((row) => {
            if (String(row.approval_state) !== 'needs_changes') return row;
            try {
              const detail = context.repository.timeDetail(context.principal, String(row.id));
              return { ...row, review_reason: detail.review_reason ?? null };
            } catch {
              return row;
            }
          });
        // Hours overview (review): owner, PM (own projects via repository scope),
        // finance and auditor read-only. Operational fields only, no money.
        const canReview = ['owner_admin', 'project_manager', 'finance_admin', 'auditor_read_only'].includes(
          context.principal.role,
        );
        // The read-only auditor never logs hours: Time always opens the overview.
        // R5 (plan 10, 6.2): the "Missing" tab, /app/time?view=missing[&project=][&reports=1].
        const missingRequested =
          url.searchParams.get('view') === 'missing' && canSeeMissingList(context.principal);
        const timeView: 'capture' | 'overview' | 'missing' = missingRequested
          ? 'missing'
          : canReview &&
              (context.principal.role === 'auditor_read_only' ||
                reviewViewRequested(context, url, ['owner_admin', 'finance_admin']))
            ? 'overview'
            : 'capture';
        let missingList: MissingList | undefined;
        if (timeView === 'missing') {
          const activeIds = timeScope.projects
            .filter((project) => String(project.status) === 'active')
            .map((project) => String(project.id));
          missingList = buildMissingList(context.sqlite, context.principal, {
            visibleProjectIds: activeIds,
            projectId: url.searchParams.get('project'),
            reports: url.searchParams.get('reports') === '1',
          });
        }
        let overview: TimeOverviewData | undefined;
        if (timeView === 'overview') {
          const ovWindow = overviewPeriod(
            url.searchParams,
            undefined,
            selectedProject
              ? projectWeekStartDay(context.sqlite, selectedProject, new Date().toISOString().slice(0, 10))
              : 1,
          );
          const filters = overviewFilters(url.searchParams);
          const scopedTime = visibleProjectRecords(
            context.repository.listTimeForScope(context.principal, {
              projectId: selectedProject || undefined,
              from: ovWindow.from,
              to: ovWindow.to,
            }),
            timeScope.projectIds,
          );
          // Owner request 2026-12-04 (BBS Mexico): Owner/Finance see "Ready to invoice" with the
          // project hub's rule (held and replaced hours left out), "Invoiced outside", and can
          // change approved hours from the list. Other roles keep today's payload.
          const billingViewer = ['owner_admin', 'finance_admin'].includes(context.principal.role);
          const correlationId = locals.correlationId || randomBytes(16).toString('hex');
          let ownerTime: OwnerTimeControls | undefined;
          let billingSets: OverviewBillingSets | undefined;
          if (billingViewer) {
            try {
              ownerTime = new OwnerTimeControls(context.sqlite);
              const controls = ownerTime;
              billingSets = overviewBillingSets(scopedTime, filters.status, (ids) =>
                controls.billingFacts(context.principal, ids),
              );
            } catch (cause) {
              console.error('Hours overview billing facts unavailable', { correlationId, cause });
              // Never show every hour under "Invoiced outside" when the marks cannot be read.
              billingSets =
                filters.status === 'invoiced_outside'
                  ? { held: new Set(), replaced: new Set(), outside: new Set() }
                  : undefined;
            }
          }
          const { entries, workers } = overviewEntries(scopedTime, filters, billingSets);
          // Worker filter: the people in scope, the same list for owner, PM, finance
          // and auditor (never every account); people with hours in the period and
          // the selected person always stay listed.
          const known = new Map(timeOverviewPeople(context.sqlite, timeScope.projectIds));
          for (const [id, name] of workers) if (!known.has(id)) known.set(id, name);
          const drillMatch: { all: OverviewEntry[] | null } = { all: null };
          overview = buildTimeOverview({
            entries,
            workers: [...known.entries()].sort((x, y) => x[1].localeCompare(y[1])),
            period: ovWindow,
            filters,
            params: url.searchParams,
            ...(billingViewer
              ? {
                  drillMatches: {
                    limit: OVERVIEW_SELECT_LIMIT,
                    receive: (matching: OverviewEntry[]) => {
                      drillMatch.all = matching;
                    },
                  },
                }
              : {}),
          });
          overview.weeklyHours = overviewWeeklyHours(context, {
            projectId: selectedProject || undefined,
            from: ovWindow.from,
            to: ovWindow.to,
            workerId: filters.workerId || undefined,
            visibleProjectIds: timeScope.projectIds,
            projects: timeScope.projects as Array<Record<string, unknown>>,
          });
          // drill.billing: owner_admin / finance_admin only (row selection and bulk changes).
          if (billingViewer && ownerTime && overview.drill?.entries.length) {
            try {
              const allEntries = drillMatch.all;
              const ids = (allEntries ?? overview.drill.entries).map((entry) => entry.id);
              overview.drill.billing = overviewDrillBilling({
                canOwner: context.principal.role === 'owner_admin',
                pageEntries: overview.drill.entries,
                allEntries,
                statuses: ownerTime.statusMany(context.principal, ids),
              });
            } catch (cause) {
              console.error('Hours overview entry controls unavailable', { correlationId, cause });
            }
          }
          // Signed sheets for the worker/project weeks shown in the drill-down page.
          if (overview.drill?.entries.length) {
            const pageEntries = overview.drill.entries;
            const wanted = new Set(
              pageEntries.map((entry) => `${entry.worker_id}|${entry.project_id}|${mondayOf(entry.work_date)}`),
            );
            const dates = pageEntries.map((entry) => entry.work_date).sort();
            overview.drill.sheets = listSignedWeekSheets(context.sqlite, {
              projectIds: [...new Set(pageEntries.map((entry) => entry.project_id))],
              from: dates[0],
              to: dates.at(-1),
            })
              .filter((sheet) => wanted.has(`${sheet.workerId}|${sheet.projectId}|${sheet.weekStart}`))
              .map(({ id, projectId, workerId, weekStart, filename }) => ({
                id,
                projectId,
                workerId,
                weekStart,
                filename,
              }));
          }
        }
        const weekSheets = delegatedCrewWorker ? [] : listSignedWeekSheets(context.sqlite, {
          projectIds: timeProjectIds,
          workerId: timeWorkerId,
          weekStart,
        }).map(({ id, projectId, workerId: sheetWorkerId, filename, createdAt, uploadedBy }) => ({
          id,
          projectId,
          filename,
          createdAt,
          // T38: the uploader (or the owner) may remove it while the week is not sent.
          removable:
            (uploadedBy === context.principal.userId || context.principal.role === 'owner_admin') &&
            !signedSheetWeekSent(context.sqlite, { projectId, workerId: sheetWorkerId, weekStart }),
        }));
        // Reviewer outcomes (T07): sent-back entries in any week (landing banner with
        // links) and rejected entries of this week (read-only, with the note).
        const timeReturns =
          !delegatedCrewWorker && timeView === 'capture'
            ? openReturnedTime(context.sqlite, timeWorkerId, timeProjectIds)
            : [];
        const weekRejected =
          !delegatedCrewWorker && timeView === 'capture'
            ? rejectedTimeInRange(context.sqlite, timeWorkerId, timeProjectIds, weekStart, weekEnd)
            : [];
        // B2 (2026-11-30): "Copy last week" in the week grid. Hours only (per project,
        // type and weekday), same scope and filters as this week's entries.
        const lastWeekHours =
          !delegatedCrewWorker && timeView === 'capture' &&
          url.searchParams.get('mode') === 'week' &&
          context.principal.role !== 'auditor_read_only'
            ? (() => {
                const start = new Date(`${weekStart}T00:00:00.000Z`);
                start.setUTCDate(start.getUTCDate() - 7);
                const from = start.toISOString().slice(0, 10);
                const end = new Date(`${weekStart}T00:00:00.000Z`);
                end.setUTCDate(end.getUTCDate() - 1);
                const rows = context.repository.listTimeForScope(context.principal, {
                  from,
                  to: end.toISOString().slice(0, 10),
                });
                return (
                  context.principal.role === 'worker'
                    ? rows
                    : visibleProjectRecords(rows, timeScope.projectIds)
                )
                  .filter(
                    (row) =>
                      String(row.worker_id) === timeWorkerId &&
                      !['void', 'rejected'].includes(String(row.approval_state)) &&
                      !row.active_correction_id &&
                      Number(row.minutes) > 0,
                  )
                  .map((row) => ({
                    projectId: String(row.project_id),
                    category: String(row.category),
                    dayIndex: Math.round(
                      (Date.parse(`${String(row.work_date)}T00:00:00.000Z`) - start.valueOf()) /
                        86_400_000,
                    ),
                    minutes: Number(row.minutes),
                  }));
              })()
            : [];
        const recorders = timeRecorders(
          context.sqlite,
          weekEntries.map((row) => String(row.id)),
          timeWorkerId,
        );
        const timeReviewers = projectManagerNames(context.sqlite, timeProjectIds);
        return {
          ...common,
          projects: timeProjects,
          timeAssignments,
          timeWorkers,
          timeCanDelegate: delegating || crewPeople.size > 0,
          timeWorkerId,
          timeDay,
          timeView,
          ...(missingList ? { missingList } : {}),
          canSeeMissing: canSeeMissingList(context.principal),
          canReviewTime: canReview,
          weekEntries: weekEntries.map((row) =>
            recorders.has(String(row.id))
              ? { ...row, recorded_by_name: personDisplayName(recorders.get(String(row.id))!) }
              : row,
          ),
          weekSheets,
          // Items 17/27: hours of the project weeks overlapping this sheet (role projection).
          weeklyHours:
            !delegatedCrewWorker && timeView === 'capture'
              ? sheetWeeklyHours(context, {
                  from: weekStart,
                  to: weekEnd,
                  workerId: timeWorkerId,
                  visibleProjectIds:
                    context.principal.role === 'worker' ? undefined : timeScope.projectIds,
                })
              : [],
          lastWeekHours,
          timeReturns,
          timeReviewers,
          weekRejected,
          overview,
          timeFilter: {
            category: '',
            projectId: selectedProject ?? '',
            workerId: overview?.workerId ?? '',
            status: overview?.status ?? '',
            from: overview?.from ?? '',
            to: overview?.to ?? '',
          },
          weekStart,
          weekEnd,
        };
      }
      case 'reports': {
        const scope = projectVisibility(
          context.repository.listAssignedProjects(context.principal),
          includeArchived,
        );
        normalizeProjectQuery(scope.projectIds);
        // Scale: one bounded, server-filtered window of the register; the worker
        // picker of the create form loads assignments on demand
        // (/app/api/reports/eligible-workers).
        // T19: a worker's own reports are scoped by the repository (assignment
        // covering the report date); an ended assignment keeps them listed.
        const ownReports = context.repository.listOwnReports(context.principal);
        const visibleReports = (
          context.principal.role === 'worker'
            ? ownReports
            : visibleProjectRecords(ownReports, scope.projectIds)
        ) as PortalRow[];
        const reportRegister = buildReportWindow(
          visibleReports,
          reportFiltersFromUrl(url.searchParams),
          reportWindowLimit(url.searchParams),
        );
        const canGenerateFromTechnical =
          !restrictedProfile && ['owner_admin', 'finance_admin'].includes(context.principal.role);
        return {
          ...common,
          projects: scope.projects,
          reportPrefill: ownReportPrefill(context.sqlite, context.principal.userId, scope.projectIds),
          records: reportRegister.records,
          reportWindow: reportRegister.window,
          // Period generation selects approved technical reports by project/period.
          periodTechnicalReports: canGenerateFromTechnical
            ? visibleReports
                .filter(
                  (row) =>
                    isTechnicalReport(row) &&
                    ['approved', 'locked'].includes(
                      String(row.approval_state ?? '').trim().toLowerCase(),
                    ),
                )
                .map((row) => ({
                  id: row.id,
                  type: row.type,
                  title: row.title,
                  date: row.date,
                  project_id: row.project_id,
                  project_number: row.project_number,
                  approval_state: row.approval_state,
                  author_name: row.author_name,
                }))
            : [],
          technicalChanges: restrictedProfile
            ? []
            : visibleProjectRecords(
                context.v3.listTechnicalChanges(context.principal),
                scope.projectIds,
              ),
          periodReports: restrictedProfile
            ? []
            : visibleProjectRecords(
                context.v3.listPeriodReports(context.principal),
                scope.projectIds,
              ),
        };
      }
      case 'expenses': {
        const undoableExpenses = context.principal.role === 'owner_admin' ? ownerExpenseControls(context).undoableExpenses(context.principal) : undefined;
        const authorizedRecords = context.repository.listExpensesForScope(context.principal);
        const weekStart = mondayOf(url.searchParams.get('week'));
        const weekEndDate = new Date(`${weekStart}T00:00:00Z`);
        weekEndDate.setUTCDate(weekEndDate.getUTCDate() + 6);
        const weekEnd = weekEndDate.toISOString().slice(0, 10);
        const assignedProjects = context.repository.listAssignedProjects(context.principal);
        // A supplier coordinator may be delegated a crew on a project without
        // receiving the separate supplier-project grant used for their own
        // work. Add only currently authorized crew projects to expense intake;
        // the worker/date is checked again for every saved expense.
        const crewProjects =
          context.principal.role === 'worker'
            ? new CrewLeaderRepository(context.sqlite).projects(context.principal)
            : [];
        const assignedIds = new Set(assignedProjects.map((project) => String(project.id)));
        const delegatedProjects = crewProjects.flatMap((project) => {
          if (assignedIds.has(project.id)) return [];
          const row = context.sqlite
            .prepare(
              'SELECT id,project_number,name,status,currency,timezone,start_date,planned_end_date,actual_end_date,version FROM project WHERE id=?',
            )
            .get(project.id);
          return row ? [row] : [];
        });
        const scope = projectVisibility(
          [...assignedProjects, ...delegatedProjects],
          includeArchived,
        );
        normalizeProjectQuery(scope.projectIds);
        // Returned expenses show the reviewer's note in the list so the person
        // knows what to fix. Rows are already authorized; the note is the same
        // operational review reason the expense detail view returns.
        const reviewNote = (() => {
          let statement: ReturnType<typeof context.sqlite.prepare> | undefined;
          return {
            get: (id: string) =>
              (statement ??= context.sqlite.prepare(
                "SELECT reason FROM approval_event WHERE entity_type='expense' AND entity_id=? AND to_state IN ('needs_changes','rejected') AND (reason IS NULL OR (reason NOT LIKE 'Superseded by append-only correction retry %' AND reason NOT LIKE 'Superseded by correction %')) ORDER BY occurred_at DESC,id DESC LIMIT 1",
              )).get(id),
          };
        })();
        // The owner's capture list shows only expenses the owner entered (for
        // themselves or for someone else), never other people's own drafts.
        const createdByMe = (() => {
          // Office review 2026-11-30: the PM's list also shows what he recorded for others.
          if (!['owner_admin', 'project_manager'].includes(context.principal.role)) return null;
          try {
            return new Set(
              (
                context.sqlite
                  .prepare(
                    "SELECT entity_id FROM audit_event WHERE actor_id=? AND action='expense.create' AND entity_type='expense'",
                  )
                  .all(context.principal.userId) as Array<{ entity_id: string }>
              ).map((row) => row.entity_id),
            );
          } catch {
            return null;
          }
        })();
        // T19: a worker's own expenses are scoped by the repository (assignment
        // covering the spend date); an ended assignment keeps them listed.
        const visibleRecords =
          context.principal.role === 'worker'
            ? authorizedRecords
            : visibleProjectRecords(authorizedRecords, scope.projectIds);
        // The auditor reads the same authorized, role-projected rows as an
        // overview only (no capture, no actions).
        const canReviewExpenses = [
          'owner_admin',
          'finance_admin',
          'project_manager',
          'auditor_read_only',
        ].includes(context.principal.role);
        // A link that opens one expense or the add form (`?edit=`, `?action=record…`,
        // `?timeEntry=`, e.g. "Open record" in Data management) is a capture request: the
        // overview has no form, so an Owner without a current assignment saw nothing open.
        const entryRequested =
          !url.searchParams.get('view') &&
          (url.searchParams.has('edit') ||
            url.searchParams.has('timeEntry') ||
            /^record/u.test(url.searchParams.get('action') ?? ''));
        const expenseView =
          canReviewExpenses &&
          (context.principal.role === 'auditor_read_only' ||
            (!entryRequested &&
              reviewViewRequested(context, url, ['owner_admin', 'finance_admin'])))
            ? 'overview'
            : 'capture';
        if (expenseView === 'overview') {
          // Review: aggregates, top groups and one opened group only (never every expense).
          return {
            ...common,
            projects: scope.projects,
            expenseView,
            undoableExpenses,
            records: [],
            expenseOverview: buildExpenseOverview(
              visibleRecords as Array<Record<string, unknown>>,
              url.searchParams,
              undefined,
              (context.principal.role === 'owner_admin' || (context.principal.role === 'finance_admin' && !context.principal.backOffice))
                ? (rows, fullGroup) => {
                    const owner = context.principal.role === 'owner_admin';
                    const states = ownerExpenseControls(context).statusMany(context.principal, rows.map(row => String(row.id)));
                    return {
                      owner,
                      fullGroup,
                      rows: rows.flatMap(row => {
                        const state = states.get(String(row.id));
                        if (!state) return [];
                        const ops = (Object.keys(state.ops) as ExpenseBulkOp[]).filter(op => {
                          const block = state.ops[op];
                          return block === null || (block.fix?.action === 'release_draft' && op !== 'revert_external' && op !== 'classify' && (owner || op === 'mark_external'));
                        });
                        const restrictions = Object.fromEntries(
                          (Object.keys(state.ops) as ExpenseBulkOp[]).flatMap(op => {
                            const block = state.ops[op];
                            return block && !ops.includes(op) ? [[op, block.code]] : [];
                          }),
                        );
                        const invoice = Object.values(state.ops).find(block => block?.invoice)?.invoice;
                        return [{ id: state.id, version: state.version, amountMinor: state.amountMinor,
                          restrictions, ...(invoice ? { invoice: { id: invoice.id, number: invoice.number } } : {}),
                          currency: state.currency, date: state.spentOn, workerId: state.workerId, workerName: String(row.worker_name ?? ''), ops }];
                      }),
                    };
                  }
                : undefined,
            ),
            weekStart,
            weekEnd,
            weekDraftRecords: [],
          };
        }
        // Browser review 2026-11-30: an expense sent back and then replaced by its sent
        // correction is closed as "rejected" (migration 83). In the person's own list it
        // read as a red "Rejected" for doing exactly what was asked: leave it out; the
        // correction is the record that counts (its detail page still links the original).
        const replacedByCorrection = context.sqlite.prepare(
          `SELECT 1 FROM approval_event WHERE entity_type='expense' AND entity_id=?
              AND to_state='rejected' AND reason LIKE 'Superseded by correction %' LIMIT 1`,
        );
        const captureSource = (visibleRecords as Array<Record<string, unknown>>).filter(
          (row) =>
            String(row.approval_state) !== 'rejected' || !replacedByCorrection.get(String(row.id)),
        );
        // Capture: only the person's own recent items (drafts and returned items always).
        const capture = captureExpenses(captureSource, {
          userId: context.principal.userId,
          createdByMe,
          weeks: Number(url.searchParams.get('weeks')) || 0,
          editId: url.searchParams.get('edit') ?? undefined,
        });
        const records = (capture.records as typeof visibleRecords)
          .map((row) => (createdByMe?.has(String(row.id)) ? { ...row, created_by_me: 1 } : row))
          .map((row) =>
            ['needs_changes', 'rejected'].includes(String(row.approval_state))
              ? {
                  ...row,
                  review_note:
                    (reviewNote.get(String(row.id)) as { reason: string | null } | undefined)
                      ?.reason ?? null,
                }
              : row,
          );
        // Item 14 (SUP-2): a supplier's technician sees, per expense, who pays him back
        // under the rule in force on the expense's own date, and J&A's refund status.
        const payback =
          context.principal.role === 'worker'
            ? readSupplierExpenseRules(() => [
                supplierExpensePaybackForViewer(
                  context.sqlite,
                  context.principal,
                  records as Array<Record<string, unknown>>,
                ),
              ])[0]
            : undefined;
        const capturedRecords = payback?.size
          ? records.map((row) => {
              const item = payback.get(String(row.id));
              return item
                ? {
                    ...row,
                    paid_back_by: item.paidBackBy,
                    refund_state: item.refundState,
                    refunded_on: item.refundedOn,
                  }
                : row;
            })
          : records;
        // T54 (finance-43): capture lists only projects this person can book on. The
        // owner records for anyone; Finance and project managers only where they hold an
        // active assignment themselves (the server refuses the others anyway).
        const captureProjects =
          context.principal.role === 'finance_admin' || context.principal.role === 'project_manager'
            ? (() => {
                const own = new Set(
                  (
                    context.sqlite
                      .prepare(
                        "SELECT DISTINCT project_id FROM project_member WHERE user_id=? AND status='active' AND (ends_on IS NULL OR ends_on>=date('now','-90 days'))",
                      )
                      .all(context.principal.userId) as Array<{ project_id: string }>
                  ).map((row) => row.project_id),
                );
                return scope.projects.filter((project) => own.has(String(project.id)));
              })()
            : scope.projects;
        return {
          ...common,
          projects: captureProjects,
          expenseView,
          undoableExpenses,
          records: capturedRecords,
          // D4: a supplier's technician sees plainly who pays his expenses on each project.
          supplierExpenseRules: readSupplierExpenseRules(() =>
            supplierExpenseRulesForViewer(context.sqlite, context.principal),
          ).map(
            (rule) => ({
              projectId: rule.projectId,
              projectName: String(
                captureProjects.find((project) => String(project.id) === rule.projectId)?.name ??
                  '',
              ),
              carrier: rule.carrier,
              supplierName: rule.supplierName,
              since: rule.since,
              previousCarrier: rule.previousCarrier,
              next: rule.next,
            }),
          ).filter((rule) => rule.projectName),
          // Plan 02 §11 rule 4: "Amount each" prefill from the person's OWN Extras items
          // counted by quantity (worker unit in his pay currency; never a client amount).
          // The owner records for anyone: no prefill there (it is someone else's price).
          ownUnitPrices:
            context.principal.role === 'owner_admin'
              ? []
              : ownExpenseUnitPrices(
                  context.sqlite,
                  context.principal.userId,
                  captureProjects.map((project) => String(project.id)),
                ),
          expenseCapture: {
            weeks: capture.weeks,
            from: capture.from,
            olderCount: capture.olderCount,
          },
          weekStart,
          weekEnd,
          weekDraftRecords: visibleProjectRecords(
            records,
            projectVisibility(scope.projects).projectIds,
          ).filter(
            (row) =>
              row.approval_state === 'draft' &&
              String(row.spent_on) >= weekStart &&
              String(row.spent_on) <= weekEnd,
          ),
        };
      }
      case 'documents': {
        const scope = projectVisibility(
          context.repository.listAssignedProjects(context.principal),
          includeArchived,
        );
        const projects = scope.projects;
        const requestedProjectId = normalizeProjectQuery(scope.projectIds);
        const selectedDocumentProject =
          projects.find((project) => String(project.id) === requestedProjectId) ?? null;
        return {
          ...common,
          projects,
          selectedDocumentProject,
          documentCorrection: context.principal.role === 'owner_admin' && url.searchParams.get('correct')
            ? context.v3.projectDocumentCorrections(context.principal, url.searchParams.get('correct')!)
            : null,
          // "Change type" (owner decision 2026-12-08): type + work date of one document.
          documentClassification: documentClassificationFor(
            context,
            url.searchParams.get('reclassify'),
          ),
          ...withDocumentClassificationFacts(
            context,
            pageDocuments(
              context.repository
                .listDocuments(
                  context.principal,
                  selectedDocumentProject ? String(selectedDocumentProject.id) : undefined,
                )
                .filter(
                  (document) =>
                    !document.project_id || scope.projectIds.has(String(document.project_id)),
                ) as PortalRow[],
              url.searchParams,
            ),
          ),
          // Owner-only: archived documents (bytes retained) listed for restore.
          archivedDocuments:
            includeArchived && context.principal.role === 'owner_admin'
              ? context.repository.listArchivedDocuments(
                  context.principal,
                  selectedDocumentProject ? String(selectedDocumentProject.id) : undefined,
                )
              : [],
        };
      }
      case 'pay': {
        if (context.principal.role === 'owner_admin')
          redirect(303, `/j-aautomation/app/manage/worker-pay${url.search}`);
        if (!['worker', 'project_manager'].includes(context.principal.role))
          error(403, 'Worker or project manager role required');
        // Owner request 2026-11-25: open on the period the person's next pay covers when
        // their pay interval is set; otherwise the usual lookback.
        // The person's interval or an assignment override (final verify 2026-11-26).
        const nextPay = nextOwnPayPeriod(context.sqlite, context.principal.userId);
        // Review 2026-11-29 item 13: the same interval and source as the owner's review.
        const resolvedInterval = describePayInterval(context.sqlite, nextPay);
        const payInterval = {
          interval: resolvedInterval.interval,
          source: resolvedInterval.source,
          projectNumber: resolvedInterval.projectNumber,
          projectName: resolvedInterval.projectName,
          nextStart: nextPay.period?.start ?? null,
          nextEnd: nextPay.period?.end ?? null,
        };
        const lookback = nextPay.period
          ? { periodStart: nextPay.period.start, periodEnd: nextPay.period.end }
          : defaultLookbackPeriod();
        const startValues = url.searchParams.getAll('start');
        const endValues = url.searchParams.getAll('end');
        const periodStart = startValues[0] ?? lookback.periodStart;
        const periodEnd = endValues[0] ?? lookback.periodEnd;
        const fieldErrors: Record<string, string[]> = {};
        if (startValues.length > 1 || !isRealIsoDate(periodStart))
          fieldErrors.start = ['problem.pay.startInvalid'];
        if (endValues.length > 1 || !isRealIsoDate(periodEnd))
          fieldErrors.end = ['problem.pay.endInvalid'];
        if (!fieldErrors.start && !fieldErrors.end && periodStart > periodEnd)
          fieldErrors.end = ['problem.pay.endBeforeStart'];
        if (Object.keys(fieldErrors).length) {
          const payPeriodProblem = {
            code: 'PAY_PERIOD_INVALID',
            messageKey: 'problem.pay.periodInvalid',
            message: 'Choose one valid From and Through date; Through must be on or after From.',
            params: {},
            fieldErrors,
            remedies: [{ id: 'correct_fields' }],
            correlationId: locals.correlationId || randomBytes(16).toString('hex'),
          } satisfies ProblemData;
          return { ...common, periodStart, periodEnd, payInterval, payPeriodProblem };
        }

        // Owner request 2026-11-29: no compensation money (and so no rate) on the
        // person's own pay screen; hours, statuses and expense refunds remain.
        // Review 2026-11-29 item 3: allowlisted DTOs, not a denylist of known amounts.
        const pay = ownPayView(context.v3.workerPay(context.principal, periodStart, periodEnd));
        const settlements = ownSettlementsView(
          context.v3.listCompensationSettlements(context.principal, periodStart, periodEnd),
        );
        // My Pay is always the signed-in person's own statement. A PM can review
        // project-team work elsewhere, but that broader scope must never cross
        // this compensation boundary.
        const payActivities = context.repository
          .listWorkerStatementTime(context.principal, periodStart, periodEnd)
          .map((row) => ({
            id: String(row.id),
            projectNumber: String(row.project_number),
            projectName: String(row.project_name),
            date: String(row.work_date),
            category: String(row.category),
            activitySummary: String(row.activity_summary ?? ''),
            actualMinutes: Number(row.minutes),
            ...(row.start_time && row.end_time
              ? {
                  startTime: String(row.start_time),
                  endTime: String(row.end_time),
                  ...(row.break_minutes != null ? { breakMinutes: Number(row.break_minutes) } : {}),
                }
              : {}),
            approvalState: String(row.approval_state),
          }));
        const statementExpenses = context.repository.listWorkerStatementExpenses(context.principal, periodStart, periodEnd);
        const focus = url.searchParams.get('payFocus');
        const currency = url.searchParams.get('refundCurrency');
        const payExpenses = statementExpenses
          .filter((row) => {
            if (focus !== 'refunds' && focus !== 'recoverable') return true;
            if (row.currency !== currency) return false;
            const balance = workerPayOutstanding([], [row])[0];
            return focus === 'refunds'
              ? Boolean(balance && balance.reimbursementMinor !== '0')
              : Boolean(balance?.recoverableMinor);
          })
          .map((row) => ({
            id: row.id,
            projectNumber: row.projectNumber,
            spentOn: row.spentOn,
            vendor: row.vendor,
            description: row.description,
            category: row.category,
            reimbursementAmountMinor: row.reimbursementAmountMinor,
            currency: row.currency,
            approvalState: row.approvalState,
            reimbursementState: row.reimbursementState,
            expectedReimbursementOn: row.expectedReimbursementOn,
            reimbursedAt: row.reimbursedAt,
          }));

        return {
          ...common,
          periodStart,
          periodEnd,
          payInterval,
          compensationHidden: true,
          pay,
          settlements,
          payActivities,
          payExpenses,
          // Own refunds only: settlements carry no amount for this person (item 3).
          payOutstanding: workerPayOutstanding(settlements, statementExpenses).map(
            ({ currency, reimbursementMinor, recoverableMinor }) => ({ currency, reimbursementMinor, recoverableMinor }),
          ),
          // Review 2026-11-29 item 29: Paid / Scheduled per pay period, no amounts.
          payPeriods: ownPayPeriodStatus(settlements),
          // T41: link a project only when its page opens for this person.
          payOpenableProjectIds: [
            ...new Set(
              [
                ...((pay as { projectProgress?: Array<{ projectId?: unknown }> }).projectProgress ??
                  []),
                ...(settlements as Array<{ projectId?: unknown }>),
              ]
                .map((row) => String(row.projectId ?? ''))
                .filter(Boolean),
            ),
          ].filter((projectId) => context.repository.canOpenProject(context.principal, projectId)),
        };
      }
      // The base project list is already role-scoped by the repository. Add
      // only the identity/site fields needed by the Clients directory using
      // those authorized ids; this keeps the directory useful without
      // widening the worker/PM projection to finance data.
      case 'projects': {
        // Clients directory (scale): one server page of compact rows, or one
        // focused client for contact management. Project workflows opened from
        // the directory (?action=...) keep the full Projects payload below.
        if (
          url.searchParams.get('view') === 'clients' &&
          projectWorkflowFrom(url) === null &&
          context.principal.role !== 'worker'
        )
          return {
            ...common,
            ...buildClientDirectory(context, url, includeArchived),
            canonicalOwner,
            canManageMail: canonicalOwner,
          };
        const authorizedProjects = context.repository.listAssignedProjects(context.principal);
        // A direct assignment link must retain a project that became unavailable
        // after the link was created. Expose only the normal project-list columns,
        // and only when this manager still has an effective membership. This is
        // display access, never assignment permission.
        const linkedProjectId = url.searchParams.get('project')?.trim();
        const unavailableLinkedProject =
          context.principal.role === 'project_manager' &&
          url.searchParams.get('action') === 'assign-worker' &&
          linkedProjectId &&
          !authorizedProjects.some((project) => String(project.id) === linkedProjectId)
            ? context.sqlite
                .prepare(
                  `SELECT p.id,p.project_number,p.name,p.status,p.currency,p.timezone,
                          p.start_date,p.planned_end_date,p.actual_end_date,p.version
                     FROM project p
                     JOIN project_member pm ON pm.project_id=p.id
                    WHERE p.id=? AND p.status IN ('closing','closed')
                      AND pm.user_id=? AND pm.status='active'
                      AND pm.starts_on<=date('now')
                      AND (pm.ends_on IS NULL OR pm.ends_on>=date('now'))
                    LIMIT 1`,
                )
                .get(linkedProjectId, context.principal.userId)
            : undefined;
        const projectHistory = includeArchived || url.searchParams.get('status') === 'archived';
        const directoryScope = projectVisibility(
          unavailableLinkedProject
            ? [...authorizedProjects, unavailableLinkedProject]
            : authorizedProjects,
          projectHistory,
        );
        const visibleProjects = directoryScope.projects;
        // Scale: the plain project list ships only what it renders. Workers,
        // assignments, contacts and expertise load with the workflow that needs
        // them (?action=…, a native form result, or ?history=1 for Assignment
        // history); the browser navigates to that URL on demand.
        const projectPeopleLoaded =
          url.searchParams.get('view') === 'team' ||
          projectWorkflowFrom(url) !== null ||
          url.searchParams.get('history') === '1' ||
          Boolean(unavailableLinkedProject);
        // Creating a client or project needs people and contacts, not assignment rows.
        const projectAssignmentsLoaded =
          projectPeopleLoaded &&
          !['new-project', 'new-client', 'update-client'].includes(projectWorkflowFrom(url) ?? '');
        const authorizedAssignments =
          context.principal.role !== 'worker'
            ? visibleProjectRecords(
                context.repository.listAssignments(context.principal),
                directoryScope.projectIds,
              )
            : [];
        const assignmentIds = (projectAssignmentsLoaded ? authorizedAssignments : [])
          .map((assignment) => String(assignment.id ?? ''))
          .filter(Boolean);
        const actualMinutesByAssignment = new Map(
          (assignmentIds.length
            ? (context.sqlite
                .prepare(
                  `SELECT pm.id,
                          COALESCE(SUM(CASE
                            WHEN t.approval_state NOT IN ('rejected','void') THEN t.minutes
                            ELSE 0
                          END),0) actual_minutes
                     FROM project_member pm
                     LEFT JOIN time_entry t
                       ON t.project_id=pm.project_id
                      AND t.worker_id=pm.user_id
                      AND t.work_date>=pm.starts_on
                      AND (pm.ends_on IS NULL OR t.work_date<=pm.ends_on)
                    WHERE pm.id IN (${assignmentIds.map(() => '?').join(',')})
                    GROUP BY pm.id`,
                )
                .all(...assignmentIds) as Array<{ id: string; actual_minutes: number }>)
            : []
          ).map((row) => [row.id, row.actual_minutes]),
        );
        const projectIds = visibleProjects
          .map((project) => String(project.id ?? ''))
          .filter(Boolean);
        const directoryProjects = projectIds.length
          ? context.sqlite
              .prepare(
                `SELECT p.id,p.client_id,p.project_number,p.name,p.status,p.currency,p.timezone,
                          p.cost_center_code,p.po_number,
                          p.start_date,p.planned_end_date,p.actual_end_date,p.version,
                          p.site_name,p.country,c.client_number,c.display_name client_name
                     FROM project p
                     LEFT JOIN client c ON c.id=p.client_id
                    WHERE p.id IN (${projectIds.map(() => '?').join(',')})
                    ORDER BY p.project_number`,
              )
              .all(...projectIds)
          : [];
        const calendarMonth = normalizeCalendarMonth(url.searchParams.get('calendarMonth'));
        const calendarWindow = clientCalendarWindow(calendarMonth);
        const canViewClientWorkCalendar = [
          'owner_admin',
          'finance_admin',
          'project_manager',
        ].includes(context.principal.role);
        // The client work calendar is rendered only by the Clients directory.
        const calendarEntries =
          canViewClientWorkCalendar && url.searchParams.get('view') === 'clients'
          ? context.repository.listClientCalendarEntries(
              context.principal,
              calendarWindow.from,
              calendarWindow.to,
            )
          : [];
        const projectManagerClients =
          context.principal.role === 'project_manager' && projectIds.length
            ? context.sqlite
                .prepare(
                  `SELECT c.id,c.client_number,c.client_code,c.display_name,c.legal_name,c.status
                     FROM client c
                    WHERE EXISTS (
                      SELECT 1 FROM project p
                       WHERE p.client_id=c.id AND p.id IN (${projectIds.map(() => '?').join(',')})
                    )
                    ORDER BY c.client_number`,
                )
                .all(...projectIds)
            : [];
        // People directory (view=team) is scoped on the server: one page of 25
        // people, or only the opened person. Native assignment workflows on
        // this route (action=…, ?/action) keep the complete projections.
        const teamView =
          url.searchParams.get('view') === 'team' &&
          !url.searchParams.get('action') &&
          ![
            '/createClient',
            '/updateClient',
            '/createProject',
            '/assignWorker',
            '/updateAssignment',
            '/removeAssignment',
          ].some((key) => url.searchParams.has(key));
        // The live Stalwart directory is read only on the Mailboxes tab.
        const mailboxTab =
          url.searchParams.get('view') === 'team' &&
          url.searchParams.get('directory') === 'mailboxes';
        let mailboxes: Awaited<ReturnType<typeof listMailboxAccounts>> = [];
        let mailboxesUnavailable = false;
        let mailboxDirectory: MailboxDirectoryMeta | null = null;
        if (canonicalOwner && mailboxTab) {
          let all: Awaited<ReturnType<typeof listMailboxAccounts>>;
          let source: 'live' | 'portal' = 'live';
          try {
            all = await listMailboxAccounts(context.sqlite);
          } catch {
            // Degrade to the portal-linked mailboxes so portal-side actions
            // (reactivate, role) never depend on the mail server.
            mailboxesUnavailable = true;
            source = 'portal';
            all = listPortalLinkedMailboxes(context.sqlite);
          }
          const paged = pageMailboxDirectory(all, mailboxQueryFrom(url), source);
          mailboxes = paged.rows;
          mailboxDirectory = paged.meta;
        }
        const portalAccessForUser = canonicalOwner
          ? context.sqlite.prepare(
              `SELECT
                 EXISTS(
                   SELECT 1 FROM account a
                    WHERE a.user_id=?
                      AND (a.provider_id<>'credential' OR length(COALESCE(a.password,''))>0)
                 ) OR EXISTS(SELECT 1 FROM passkey pk WHERE pk.user_id=?) has_portal_access`,
            )
          : null;
        const supplierDirectoryForUser = canonicalOwner
          ? context.sqlite.prepare(
              `SELECT profile workforce_profile,supplier_id,
                      d.phone,d.company,d.contact_name,d.notes
                 FROM supplier_user_profile p
                 LEFT JOIN supplier_contact_directory d ON d.user_id=p.user_id
                WHERE p.user_id=?`,
            )
          : null;
        const supplierProfiles = new Map(
          context.principal.role !== 'worker' && projectPeopleLoaded
            ? (
                context.sqlite
                  .prepare('SELECT user_id,profile FROM supplier_user_profile')
                  .all() as Array<{ user_id: string; profile: string }>
              ).map((row) => [String(row.user_id), String(row.profile)])
            : [],
        );
        const projectWorkers =
          context.principal.role !== 'worker' && projectPeopleLoaded
            ? context.repository
                .listAllWorkers(context.principal)
                .filter(
                  (worker) =>
                    includeArchived ||
                    // The People directory filters status on the page itself.
                    url.searchParams.get('view') === 'team' ||
                    url.searchParams.get('includeInactive') === '1' ||
                    url.searchParams.get('status') === 'inactive' ||
                    worker.status === 'active',
                )
                .map((worker): Record<string, unknown> => ({
                  ...worker,
                  // T47: every viewer sees the person's real role ("Supplier
                  // coordinator", "External technician"), not "Worker".
                  ...(supplierProfiles.has(String(worker.id))
                    ? { workforce_profile: supplierProfiles.get(String(worker.id)) }
                    : {}),
                  ...(canonicalOwner
                    ? {
                        ...(supplierDirectoryForUser?.get(String(worker.id)) ?? {}),
                        ...(portalAccessForUser?.get(String(worker.id), String(worker.id)) ?? {}),
                      }
                    : {}),
                }))
            : [];
        const requestedPerson = teamView
          ? (url.searchParams.get('person') ?? url.searchParams.get('worker') ?? '').trim()
          : '';
        const openedPerson = requestedPerson
          ? projectWorkers.filter((worker) => String(worker.id) === requestedPerson)
          : [];
        const peoplePage =
          teamView && context.principal.role !== 'worker'
            ? pagePeopleDirectory(
                projectWorkers as Array<Record<string, unknown>>,
                authorizedAssignments as Array<Record<string, unknown>>,
                peopleQueryFrom(url),
              )
            : null;
        const shippedWorkers = !teamView
          ? projectWorkers
          : openedPerson.length
            ? openedPerson
            : ((peoplePage?.rows ?? projectWorkers) as typeof projectWorkers);
        const shippedWorkerIds = new Set(shippedWorkers.map((worker) => String(worker.id)));
        const shippedAssignments = teamView
          ? authorizedAssignments.filter((assignment) =>
              shippedWorkerIds.has(String(assignment.worker_id ?? assignment.user_id ?? '')),
            )
          : authorizedAssignments;
        const eligibleWorkerIds = shippedWorkers
          .filter((worker) => worker.status === 'active')
          .map((worker) => String(worker.id));
        const workerExpertise = eligibleWorkerIds.length
          ? context.sqlite
              .prepare(
                `SELECT ws.worker_id,ws.skill_id
                   FROM worker_skill ws
                  WHERE ws.worker_id IN (${eligibleWorkerIds.map(() => '?').join(',')})`,
              )
              .all(...eligibleWorkerIds)
          : [];
        // People directory: week hours, pending counts, mailbox link and (Owner
        // only) the viewed person's pay terms. Scoped to visible projects.
        const teamExtras =
          url.searchParams.get('view') === 'team' && context.principal.role !== 'worker'
            ? loadTeamDirectoryExtras(context.sqlite, {
                role: context.principal.role,
                canonicalOwner,
                projectIds: [...directoryScope.projectIds],
                personId: url.searchParams.get('person'),
                projects: directoryProjects as Array<Record<string, unknown>>,
                hidePay: hidesWorkerPay(context.principal),
              })
            : null;
        if (teamView && teamExtras)
          teamExtras.teamStats = teamExtras.teamStats.filter((row) =>
            shippedWorkerIds.has(String(row.worker_id)),
          );
        return {
          ...common,
          ...(teamExtras ?? {}),
          ...(teamView
            ? {
                peopleDirectory: peoplePage?.meta ?? null,
                nameFixWorkers: canonicalOwner
                  ? (peoplePage?.nameFixWorkers ?? []).map((worker) => ({
                      id: worker.id,
                      name: worker.name,
                      email: worker.email,
                      status: worker.status,
                    }))
                  : [],
                // "Add person → existing person" picker: people without a login.
                existingPeople: canonicalOwner
                  ? projectWorkers.filter(
                      (worker) =>
                        worker.status === 'active' &&
                        String((worker as Record<string, unknown>).has_portal_access ?? '') !==
                          '1' &&
                        String(worker.email ?? '').toLowerCase() !==
                          'antonny.luty@j-aautomation.com',
                    )
                  : [],
              }
            : {}),
          projects: directoryProjects,
          clients: teamView
            ? []
            : context.principal.role === 'owner_admin' ||
            context.principal.role === 'finance_admin' ||
            context.principal.role === 'auditor_read_only'
              ? context.repository
                  .listClients(context.principal)
                  .filter((client) => includeArchived || client.status !== 'archived')
              : projectManagerClients.filter(
                  (client) => includeArchived || client.status !== 'archived',
                ),
          contacts:
            context.principal.role === 'worker' || teamView || !projectPeopleLoaded
              ? []
              : context.repository.listAllClientContacts(context.principal),
          projectSettingsCopyChoices:
            projectWorkflowFrom(url) === 'new-project' &&
            ['owner_admin', 'finance_admin'].includes(context.principal.role)
              ? context.sqlite.prepare(
                  'SELECT id,client_id,name,currency FROM project ORDER BY created_at DESC,id DESC',
                ).all() as Array<{ id: string; client_id: string; name: string; currency: string }>
              : [],
          projectOfficeChoices:
            projectWorkflowFrom(url) === 'new-project' &&
            canManageClients(context.principal) &&
            clientOfficesAvailable(context.sqlite)
              ? context.repository.listAllClientOffices(context.principal)
                  .filter((office) => !office.archived_at)
                  .map(({ id, client_id, name }) => ({ id, client_id, name }))
              : [],
          workers: shippedWorkers,
          calendarEntries: teamView ? [] : calendarEntries,
          calendarMonth,
          canViewWorkCalendar: canViewClientWorkCalendar,
          allSkills:
            context.principal.role !== 'worker' && projectPeopleLoaded
              ? context.repository.listSkills(context.principal)
              : [],
          workerSkills: workerExpertise,
          suppliers: canonicalOwner
            ? context.sqlite
                .prepare("SELECT id,name FROM supplier WHERE status='active' ORDER BY name")
                .all()
            : [],
          mailboxes,
          mailboxDirectory,
          mailboxesUnavailable,
          mailboxDirectoryStatus: mailboxesUnavailable ? 'unavailable' : 'ready',
          mailboxDirectoryError: mailboxesUnavailable
            ? 'The live Stalwart directory could not be reached.'
            : null,
          canonicalOwner,
          canManageMail: canonicalOwner,
          // Owner People directory: unused invitation links (pending or recently expired).
          invitations:
            canonicalOwner && url.searchParams.get('view') === 'team'
              ? context.v3.listOpenInvitations(context.principal)
              : [],
          assignmentToday: new Date().toISOString().slice(0, 10),
          projectPeopleLoaded,
          projectAssignmentsLoaded,
          // Per-project active assignment counts for the list (people load on demand).
          projectAssignmentCounts: projectAssignmentCounts(authorizedAssignments),
          assignments: (projectAssignmentsLoaded ? shippedAssignments : []).map((assignment) => ({
            ...assignment,
            actual_minutes: actualMinutesByAssignment.get(String(assignment.id ?? '')) ?? 0,
          })),
        };

      }
      case 'approvals': {
        const scope = projectVisibility(
          context.repository.listAssignedProjects(context.principal),
          includeArchived,
        );
        normalizeProjectQuery(scope.projectIds);
        const approvalIdentity = context.sqlite.prepare(
          `SELECT p.name project_name,p.project_number,c.display_name client_name
             FROM project p
             JOIN client c ON c.id=p.client_id
            WHERE p.id=?`,
        );
        // Pending only by default, searched, filtered and paginated on the server.
        const approvalQueue = loadApprovalQueuePage(
          context,
          url,
          includeArchived,
          scope as Parameters<typeof loadApprovalQueuePage>[3],
        );
        const { projects: approvalProjects, ...approvalPage } = approvalQueue;
        return {
          ...common,
          projects: approvalProjects,
          approvalQueue: approvalPage,
          // Every row sent, for failure lookups ("problem with …") in the section.
          records: [
            ...approvalPage.groups.flatMap((group) => group.rows),
            ...approvalPage.reports,
            ...approvalPage.waiting.rows,
            ...(approvalPage.approved?.rows ?? []),
            ...approvalPage.finance.rows,
          ],
          milestones: visibleProjectRecords(
            isProjectManager
              ? projectManagerMilestoneProjection(
                  context.repository.listMilestonesForReview(context.principal),
                )
              : context.repository.listMilestonesForReview(context.principal),
            scope.projectIds,
          ).map((row) => ({
            ...row,
            ...(approvalIdentity.get(String(row.project_id ?? '')) ?? {}),
          })),
          technicalChanges:
            context.principal.role === 'owner_admin' || context.principal.role === 'project_manager'
              ? visibleProjectRecords(
                  context.v3.listTechnicalChanges(context.principal, true),
                  scope.projectIds,
                )
              : [],
        };
      }
      case 'planning': {
        const scope = projectVisibility(
          context.repository.listAssignedProjects(context.principal),
          includeArchived,
        );
        const selectedProjectId = normalizeProjectQuery(scope.projectIds);
        const selectedWorkerId = url.searchParams.get('worker');
        // Published-schedule filters use workers represented in the authorized
        // schedule, including historical rows whose current assignment ended.
        // Derive options before the Worker filter so users can switch workers.
        const allRows = visibleProjectRecords(
          context.repository.listPlanning(context.principal),
          scope.projectIds,
        );
        const projectRows = allRows.filter(
          (row) => !selectedProjectId || String(row.project_id) === selectedProjectId,
        );
        const representedWorkers = new Map<string, string>();
        for (const row of projectRows) {
          const id = String(row.worker_id ?? '').trim();
          // Z4: "Gabriel Lamoglia", not the login "gabriel.lamoglia".
          if (id) representedWorkers.set(id, personDisplayName(row.worker_name) || id);
        }
        const duplicateNames = new Map<string, number>();
        for (const name of representedWorkers.values())
          duplicateNames.set(name, (duplicateNames.get(name) ?? 0) + 1);
        const planningFilterWorkers = [...representedWorkers].map(([id, name]) => ({
          id,
          name,
          label: (duplicateNames.get(name) ?? 0) > 1 ? `${name} · ${id}` : name,
        }));
        planningFilterWorkers.sort(
          (left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id),
        );
        // Scale: default to this week + next, one search box, server-side pages
        // of 25. Only the page rows are serialized; the calendar gets compact
        // events for a three-month window of the same filters.
        const PLANNING_PAGE_SIZE = 25;
        const shiftDays = (date: string, days: number) => {
          const value = new Date(`${date}T00:00:00.000Z`);
          value.setUTCDate(value.getUTCDate() + days);
          return value.toISOString().slice(0, 10);
        };
        const thisMonday = mondayOf(new Date().toISOString().slice(0, 10));
        const requestedWeek = url.searchParams.get('week') ?? '';
        const requestedPeriod = url.searchParams.get('period') ?? '';
        const planningPeriod =
          requestedWeek && isRealIsoDate(requestedWeek)
            ? 'week'
            : ['this_week', 'next_week', 'last_week', 'all'].includes(requestedPeriod)
              ? requestedPeriod
              : 'upcoming';
        const periodFrom =
          planningPeriod === 'week'
            ? mondayOf(requestedWeek)
            : planningPeriod === 'next_week'
              ? shiftDays(thisMonday, 7)
              : planningPeriod === 'last_week'
                ? shiftDays(thisMonday, -7)
                : planningPeriod === 'all'
                  ? ''
                  : thisMonday;
        const periodTo =
          planningPeriod === 'all'
            ? ''
            : shiftDays(periodFrom, planningPeriod === 'upcoming' ? 13 : 6);
        const planningSearch = (url.searchParams.get('find') ?? '').trim().slice(0, 120);
        const projectById = new Map(
          scope.projects.map((project) => [String(project.id), project as unknown as PortalRow]),
        );
        const filtered = projectRows.filter(
          (row) =>
            (!selectedWorkerId || String(row.worker_id) === selectedWorkerId) &&
            publishedAssignmentMatches(row as PortalRow, projectById.get(String(row.project_id)), {
              search: planningSearch,
              projectId: '',
              workerId: '',
            }),
        );
        const overlaps = (row: Record<string, unknown>, from: string, to: string) => {
          const start = String(row.starts_at ?? '').slice(0, 10);
          const end = String(row.ends_at ?? row.starts_at ?? '').slice(0, 10) || start;
          return (!to || start <= to) && (!from || end >= from);
        };
        const inScope = filtered
          .filter((row) => overlaps(row, periodFrom, periodTo))
          .sort(
            (left, right) =>
              String(left.starts_at).localeCompare(String(right.starts_at)) ||
              String(left.worker_name ?? '').localeCompare(String(right.worker_name ?? '')),
          );
        const pageCount = Math.max(1, Math.ceil(inScope.length / PLANNING_PAGE_SIZE));
        const planningPageNumber = Math.min(
          pageCount,
          Math.max(1, Math.floor(Number(url.searchParams.get('ppage') ?? '1')) || 1),
        );
        const pageRows = inScope.slice(
          (planningPageNumber - 1) * PLANNING_PAGE_SIZE,
          planningPageNumber * PLANNING_PAGE_SIZE,
        );
        const focusId = url.searchParams.get('focus') ?? '';
        const planningFocus = focusId
          ? (allRows.find((row) => String(row.id) === focusId) ?? null)
          : null;
        const calendarAnchor =
          url.searchParams.get('date') && isRealIsoDate(url.searchParams.get('date') ?? '')
            ? String(url.searchParams.get('date'))
            : periodFrom || thisMonday;
        const calendarFrom = `${shiftDays(calendarAnchor, -45).slice(0, 7)}-01`;
        const calendarTo = shiftDays(calendarAnchor, 75);
        const planningCalendar = filtered
          .filter((row) => overlaps(row, calendarFrom, calendarTo))
          .slice(0, 1500)
          .map((row) => ({
            id: row.id,
            project_id: row.project_id,
            project_number: row.project_number,
            worker_name: row.worker_name,
            planned_minutes: row.planned_minutes,
            starts_at: row.starts_at,
            ends_at: row.ends_at,
          }));
        const manager = context.principal.role !== 'worker';
        return {
          ...common,
          records: pageRows,
          planningFocus,
          planningCalendar,
          planningList: {
            period: planningPeriod,
            from: periodFrom,
            to: periodTo,
            search: planningSearch,
            page: planningPageNumber,
            pageSize: PLANNING_PAGE_SIZE,
            total: inScope.length,
            allTotal: allRows.length,
          },
          planningFilterWorkers,
          projects: scope.projects,
          skills: context.repository.listSkills(context.principal),
          workers: manager ? context.repository.listPlanningWorkerOptions(context.principal) : [],
          // Only what the create/edit forms need to offer eligible workers.
          assignments: manager
            ? visibleProjectRecords(
                context.repository.listAssignments(context.principal),
                scope.projectIds,
              )
                .filter((assignment) => assignment.status === 'active')
                .map((assignment) => ({
                project_id: assignment.project_id,
                worker_id: assignment.worker_id ?? assignment.user_id,
                status: assignment.status,
                starts_on: assignment.starts_on,
                ends_on: assignment.ends_on,
              }))
            : [],
        };
      }
      case 'profile': {
        // Owner/finance administrators can inspect and manage the workforce from this screen.
        // Keep the target selection server-side and constrained to the same active-worker list
        // used by the repository so a forged `?worker=` cannot broaden the data scope.
        const workforceAdmin = ['owner_admin', 'finance_admin'].includes(context.principal.role);
        const canInspectWorkforce = workforceAdmin || context.principal.role === 'project_manager';
        const workforceRows = canInspectWorkforce
          ? context.repository
              .listAllWorkers(context.principal)
              .filter(
                (worker) =>
                  worker.status === 'active' &&
                  ['worker', 'project_manager'].includes(String(worker.role)) &&
                  !isSystemAccount(worker),
              )
          : [];
        // Label supplier accounts by their workforce profile ("Supplier coordinator",
        // "External technician") instead of the generic access role "Worker".
        const workforceProfiles = new Map(
          workforceRows.length
            ? (
                context.sqlite
                  .prepare('SELECT user_id,profile FROM supplier_user_profile')
                  .all() as Array<{ user_id: string; profile: string }>
              ).map((row) => [String(row.user_id), String(row.profile)])
            : [],
        );
        const workers = workforceRows.map((worker) => {
          const profile = workforceProfiles.get(String(worker.id));
          return profile === 'external_technician' || profile === 'supplier_coordinator'
            ? { ...worker, workforce_profile: profile }
            : worker;
        });
        const requestedWorkerId = url.searchParams.get('worker')?.trim();
        const validRequestedWorkerId =
          requestedWorkerId && workers.some((worker) => String(worker.id) === requestedWorkerId)
            ? requestedWorkerId
            : undefined;
        // T43: Profile always opens on the signed-in person; inspecting another
        // worker is an explicit choice (?worker=…), never the first list entry.
        const fallbackWorkerId = context.principal.userId;
        const targetWorkerId = canInspectWorkforce
          ? (validRequestedWorkerId ?? fallbackWorkerId)
          : context.principal.userId;
        const workerSkills = context.repository.listWorkerSkills(context.principal, targetWorkerId);
        return {
          ...common,
          workers: workers,
          selectedWorkerId: targetWorkerId,
          // `skills` is retained for existing worker-facing markup; `workerSkills` makes the
          // selected scoped target explicit for the editor.
          skills: workerSkills,
          workerSkills,
          allSkills: context.repository.listSkills(context.principal),
          availability: context.repository.listWorkerAvailability(
            context.principal,
            targetWorkerId,
          ),
          // D13/T31: availability is typed and shown in the time zone of the
          // person's current (or latest) project; UTC only without a project.
          availabilityTimeZone:
            (
              context.sqlite
                .prepare(
                  `SELECT p.timezone FROM project_member pm JOIN project p ON p.id=pm.project_id
                    WHERE pm.user_id=? AND pm.status='active'
                    ORDER BY (pm.ends_on IS NULL OR pm.ends_on>=date('now')) DESC, pm.starts_on DESC LIMIT 1`,
                )
                .get(targetWorkerId) as { timezone?: string } | undefined
            )?.timezone ?? 'UTC',
        };
      }
      case 'notifications': {
        // Scale: one page of 25, unread first, counts from SQL.
        const unreadOnly = url.searchParams.get('read') === 'unread';
        const inbox = context.repository.listNotificationPage(context.principal, {
          unreadOnly,
          page: Number(url.searchParams.get('page')) || 1,
          pageSize: 25,
        });
        // #37: a "Hours not sent" reminder whose day now has sent hours says so (no
        // Log hours action), and times are shown in the person's working time zone.
        const records = withResolvedMissingTime(
          context.sqlite,
          context.principal.userId,
          inbox.rows as Record<string, unknown>[],
        );
        const viewerTimeZone = viewerWorkTimeZone(context.sqlite, context.principal.userId);
        return {
          ...common,
          records,
          notificationPage: {
            total: inbox.total,
            all: inbox.all,
            unread: inbox.unread,
            page: inbox.page,
            pages: inbox.pages,
            pageSize: inbox.pageSize,
            unreadOnly,
            timeZone: viewerTimeZone,
          },
        };
      }
      case 'billing': {
        const scope = projectVisibility(
          context.repository.listFinanceProjects(context.principal),
          includeArchived,
        );
        normalizeProjectQuery(scope.projectIds);
        const billingInvoices = context.repository.listInvoices(context.principal).map((invoice) => ({
          ...invoice,
          // A command token belongs to the displayed payment form, not to invoice.version:
          // recording a payment must not consume the invoice concurrency version. A fresh
          // server token on the next rendered form permits a later partial payment while an
          // identical replay of the current form remains idempotent.
          paymentCommandToken: randomBytes(32).toString('base64url'),
        }));
        return {
          ...common,
          // Each stream carries the period its next invoice covers (owner request 2026-11-25).
          billingRules: withNextInvoicePeriods(
            context.sqlite,
            visibleProjectRecords(
              context.repository.listBillingRules(context.principal),
              scope.projectIds,
            ),
          ),
          invoiceEmailDeliveries:
            context.principal.role === 'auditor_read_only'
              ? []
              : // Only the invoices on this page; the newest 1000 deliveries at most.
                listInvoiceEmailDeliveries(context.sqlite, context.principal, {
                  invoiceIds: billingInvoices.map((invoice) => String(invoice.id)),
                  limit: 1000,
                }),

          invoices: billingInvoices,
          replacementSettings: url.searchParams.get('newInvoice') === '1' && url.searchParams.has('replaces')
            && scope.projectIds.has(url.searchParams.get('project') ?? '')
            && ['owner_admin', 'finance_admin'].includes(context.principal.role)
            ? cancelledInvoiceSettings(context.sqlite, context.principal,
                url.searchParams.get('project')!, url.searchParams.get('replaces')!)
            : null,
          // Payments: open balances net of credit notes (T12), as on Money and Clients.
          // R5: a back office with pay off gets the ledger without cost / profit / margin.
          ledger: ledgerFor(
            context.principal,
            withNetOutstanding(context.v3.masterLedger(context.principal)),
          ),
          ledgerCostHidden: hidesWorkerPay(context.principal),
          // R4 (plan 08 10.2): estimated Cost · Profit · Margin of drafts (owner / finance).
          draftProfit: draftInvoiceProfits(
            context,
            billingInvoices.map((invoice) => String((invoice as { id?: unknown }).id ?? '')),
          ),
          projects: scope.projects,
          legalEntities: context.repository.listLegalEntities(context.principal),
          taxProfiles: context.repository.listTaxProfiles(context.principal),
          contacts: context.repository.listAllClientContacts(context.principal),
        };
      }
      case 'finance': {
        const requestedFinanceView = (url.searchParams.get('view') ?? '').trim().toLowerCase();
        const financeView = ['economic', 'commercial'].includes(requestedFinanceView)
          ? requestedFinanceView
          : 'overview';
        const scope = projectVisibility(
          context.repository.listFinanceProjects(context.principal),
          includeArchived,
        );
        const projects = scope.projects;
        const requestedProject = normalizeProjectQuery(scope.projectIds);
        // Each finance view loads only its own data. The per-project workspace (rules,
        // settlements, expenses, reimbursements, legal entities) belongs to "Detailed
        // analysis" and to a project opened in Rates; Money and the Rates list never build it.
        const loadsProjectWorkspace =
          financeView === 'economic' ||
          (financeView === 'commercial' &&
            // Rates "Advanced settings" (opened explicitly or through older deep links).
            ['advanced', 'task', 'asOf', 'category', 'policyPerson', 'expense', 'sourceRecord'].some(
              (key) => url.searchParams.has(key),
            ));
        const selected = loadsProjectWorkspace
          ? requestedProject || (projects[0] as { id?: string } | undefined)?.id || ''
          : '';
        const financeSearch = (url.searchParams.get('find') ?? '').trim().slice(0, 80);
        const financeShow = Number.parseInt(url.searchParams.get('show') ?? '', 10);
        const financeListLimit =
          Number.isInteger(financeShow) && financeShow > 0 ? Math.min(financeShow, 500) : 20;
        // Rules of the selected project plus the global rules of the people on it.
        const selectedMemberIds = new Set(
          selected
            ? (
                context.sqlite
                  .prepare('SELECT DISTINCT user_id FROM project_member WHERE project_id=?')
                  .all(selected) as Array<{ user_id: string }>
              ).map((row) => row.user_id)
            : [],
        );
        const inSelectedScope = (rule: Record<string, unknown>) =>
          rule.project_id
            ? String(rule.project_id) === selected
            : selectedMemberIds.has(String(rule.worker_id ?? ''));
        const canManageCanonicalAuthority = ['owner_admin', 'finance_admin'].includes(
          context.principal.role,
        );
        // V3 owns authorization and effective-date filtering; the route only selects the current
        // project and serializes the already-authorized rows for the UI.
        const settlements = selected
          ? context.v3.listCompensationSettlements(
              context.principal,
              undefined,
              undefined,
              selected,
            )
          : [];
        const settlementIds = new Set(settlements.map((settlement) => String(settlement.id)));
        const financeToday = new Date().toISOString().slice(0, 10);
        const requestedAsOf = url.searchParams.get('asOf') ?? '';
        const parsedAsOf = new Date(`${requestedAsOf}T00:00:00.000Z`);
        const commercialAsOf =
          /^\d{4}-\d{2}-\d{2}$/u.test(requestedAsOf) &&
          Number.isFinite(parsedAsOf.getTime()) &&
          parsedAsOf.toISOString().slice(0, 10) === requestedAsOf
            ? requestedAsOf
            : financeToday;
        const commercialCategory =
          url.searchParams.get('category')?.trim().slice(0, 80) || 'regular';
        // Retained inactive memberships can be reviewed within their recorded date interval.
        // A recorded end date is required, matching the commercial resolver's boundary.
        const commercialTermsSummary = selected
          ? (
              context.sqlite
                .prepare(
                  `SELECT pm.id,pm.user_id,u.name,pm.version,pm.starts_on,pm.ends_on,
                          pm.status assignment_status,u.status worker_status,
                          p.currency project_currency,
                          pm.client_bill_rule_id,pm.worker_compensation_rule_id,
                          pm.internal_cost_rule_id,
                          pm.allow_global_compensation_fallback,
                          pm.allow_global_internal_cost_fallback,
                          pm.worker_expense_reimbursement_override
                     FROM project_member pm
                     JOIN user u ON u.id=pm.user_id
                     JOIN project p ON p.id=pm.project_id
                    WHERE pm.project_id=?
                      AND ((pm.status='active' AND u.status='active')
                        OR (pm.status='inactive' AND pm.ends_on IS NOT NULL))
                      AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?)
                    ORDER BY u.name,pm.id`,
                )
                .all(selected, commercialAsOf, commercialAsOf) as Array<{
                id: string;
                user_id: string;
                name: string;
                version: number;
                starts_on: string;
                ends_on: string | null;
                assignment_status: string;
                worker_status: string;
                project_currency: string;
                client_bill_rule_id: string | null;
                worker_compensation_rule_id: string | null;
                internal_cost_rule_id: string | null;
                allow_global_compensation_fallback: number;
                allow_global_internal_cost_fallback: number;
                worker_expense_reimbursement_override: string | null;
              }>
            ).map((member) => {
              const terms = context.v3.resolveAssignmentCommercialTerms(
                context.principal,
                selected,
                member.user_id,
                commercialCategory,
                commercialAsOf,
              );
              const reimbursement = new AssignmentExpensePolicyRepository(
                context.sqlite,
              ).effectiveReimbursementPreference(selected, member.id, commercialAsOf);
              return {
                assignmentId: member.id,
                assignmentVersion: member.version,
                assignmentStartsOn: member.starts_on,
                assignmentEndsOn: member.ends_on,
                assignmentStatus: member.assignment_status,
                workerStatus: member.worker_status,
                canConfigure:
                  member.assignment_status === 'active' && member.worker_status === 'active',
                historicalReadOnly: member.assignment_status === 'inactive',
                projectCurrency: member.project_currency,
                workerId: member.user_id,
                workerName: member.name,
                clientBillRuleId: member.client_bill_rule_id,
                workerCompensationRuleId: member.worker_compensation_rule_id,
                internalCostRuleId: member.internal_cost_rule_id,
                allowGlobalCompensation: member.allow_global_compensation_fallback === 1,
                allowGlobalInternalCost: member.allow_global_internal_cost_fallback === 1,
                workerExpenseReimbursementOverride: reimbursement.workerOverride,
                workerExpenseReimbursementEffectiveFrom: reimbursement.overrideEffectiveFrom,
                clientRateMinor:
                  terms.clientLaborRate?.rateBasis === 'daily' ||
                  terms.clientLaborRate?.rateBasis === 'weekly'
                    ? terms.clientLaborRate.unitRateMinor
                    : (terms.clientLaborRate?.hourlyRateMinor ?? null),
                clientRateBasis: terms.clientLaborRate?.rateBasis ?? null,
                clientCurrency: terms.clientLaborRate?.currency ?? null,
                clientSource: terms.clientLaborRate?.provenance.source ?? null,
                clientRuleId: terms.clientLaborRate?.id ?? null,
                payRateMinor: terms.workerCompensation?.rateMinor ?? null,
                payCurrency: terms.workerCompensation?.currency ?? null,
                payMethod: terms.workerCompensation?.ruleType ?? null,
                paySource: terms.workerCompensation?.provenance.source ?? null,
                payRuleId: terms.workerCompensation?.id ?? null,
                internalRateMinor: terms.internalCost?.hourlyRateMinor ?? null,
                internalCurrency: terms.internalCost?.currency ?? null,
                issueCodes: terms.issues.map((issue) => issue.code),
              };
            })
          : [];
        const { assignmentExpensePolicies, reimbursementReview } =
          selected && canManageCanonicalAuthority
            ? withFinanceReimbursementSnapshot(context.sqlite, () => {
                const repository = new AssignmentExpensePolicyRepository(context.sqlite);
                // Reuse the existing live Finance guard before the internal resolver.
                const policies = repository.listForProject(context.principal, selected);
                return {
                  assignmentExpensePolicies: policies,
                  reimbursementReview: reviewFinanceReimbursement(
                    context.sqlite,
                    repository,
                    selected,
                    commercialTermsSummary.map((person) => ({
                      assignmentId: person.assignmentId,
                      workerId: person.workerId,
                      workerName: person.workerName,
                      startsOn: person.assignmentStartsOn,
                      endsOn: person.assignmentEndsOn,
                    })),
                    url.searchParams.has('policyPerson'),
                    {
                      assignmentId: url.searchParams.get('policyPerson') ?? '',
                      date:
                        url.searchParams.get('asOf') ??
                        (url.searchParams.has('policyPerson') ? '' : commercialAsOf),
                      payer:
                        url.searchParams.get('policyPayer') ??
                        (url.searchParams.has('policyPerson') ? '' : 'worker'),
                      category:
                        url.searchParams.get('policyCategory') ??
                        (url.searchParams.has('policyPerson') ? '' : 'parking'),
                    },
                  ),
                };
              })
            : { assignmentExpensePolicies: [], reimbursementReview: undefined };
        return {
          ...common,
          projects,
          workers:
            canManageCanonicalAuthority && selected
              ? listProjectSettlementWorkers(context.sqlite, selected, financeToday)
              : [],
          selectedProjectId: selected,
          projectExpenseReimbursement: selected
            ? {
                ...(context.sqlite
                  .prepare('SELECT version FROM project WHERE id=?')
                  .get(selected) ?? {}),
                mode: new AssignmentExpensePolicyRepository(
                  context.sqlite,
                ).effectiveReimbursementPreference(selected, '', commercialAsOf).projectDefault,
                effectiveFrom: new AssignmentExpensePolicyRepository(
                  context.sqlite,
                ).effectiveReimbursementPreference(selected, '', commercialAsOf)
                  .projectEffectiveFrom,
              }
            : null,
          reimbursementPreferenceAsOf: commercialAsOf,
          ...(reimbursementReview ? { reimbursementReview } : {}),
          reimbursementPreferenceHistory:
            selected && canManageCanonicalAuthority
              ? new AssignmentExpensePolicyRepository(context.sqlite).listReimbursementPreferences(
                  context.principal,
                  selected,
                )
              : [],
          finance: selected ? context.v3.projectFinance(context.principal, selected) : null,
          // Finance classification only acts on live expense source records.
          // Withdrawn and rejected expenses remain in operational history but
          // must not appear as classification work or skew inbox counts.
          // Worker and PM loaders never expose this projection; the repository's
          // role-aware list method is the authorization boundary.
          financeExpenses: selected
            ? context.repository
                .listExpensesForScope(context.principal)
                .filter(
                  (expense) =>
                    String(expense.project_id ?? expense.projectId ?? '') === String(selected) &&
                    !['void', 'rejected'].includes(String(expense.approval_state ?? '')),
                )
                .map((expense) => ({
                  ...expense,
                  policyPreview:
                    canManageCanonicalAuthority &&
                    Number(expense.expense_policy_required ?? 0) === 1
                      ? new AssignmentExpensePolicyRepository(context.sqlite).preview(
                          context.principal,
                          String(expense.id),
                        )
                      : null,
                }))
            : [],
          commercialPolicies: selected
            ? context.repository.listProjectCommercialPolicies(context.principal, selected)
            : [],
          // Keep global rules while restricting project-specific configuration to this mode.
          // Settlements, payments and invoice/ledger history retain their authoritative scopes.
          compensationRules: selected
            ? context.v3
                .listCompensationRules(context.principal)
                .filter(
                  (rule) =>
                    (!rule.project_id || scope.projectIds.has(String(rule.project_id))) &&
                    inSelectedScope(rule),
                )
            : [],
          clientLaborRates: selected
            ? visibleProjectRecords(
                context.v3.listClientLaborRates(context.principal),
                scope.projectIds,
              ).filter(inSelectedScope)
            : [],
          internalCostRules: selected
            ? context.v3
                .listInternalCostRules(context.principal)
                .filter(
                  (rule) =>
                    (!rule.project_id || scope.projectIds.has(String(rule.project_id))) &&
                    inSelectedScope(rule),
                )
            : [],
          // Detailed analysis only. Per-project rows keep their summary numbers; the
          // source-record arrays (time/expense economics) are shown for the selected
          // project from `finance`, so they are not serialized for every project.
          ...(financeView === 'economic'
            ? {
                portfolio: slimFinancePortfolio(
                  context.v3.financePortfolio(context.principal, undefined, undefined, {
                    includeArchived,
                  }),
                ),
              }
            : {}),
          settlements,
          compensationPayments: settlementIds.size
            ? context.v3
                .listCompensationPaymentEvents(context.principal)
                .filter((payment) => settlementIds.has(String(payment.settlement_id)))
            : [],
          financeToday,
          commercialTermsSummary,
          commercialAsOf,
          commercialCategory,
          assignmentExpensePolicies,
          reimbursements: selected
            ? context.v3.listReimbursementQueue(context.principal, selected)
            : [],
          legalEntities:
            canManageCanonicalAuthority && selected
              ? context.repository.listLegalEntities(context.principal)
              : [],
          canonicalLegalEntityOptions:
            canManageCanonicalAuthority && selected
              ? context.v3.listCanonicalLegalEntityRevisionOptions(context.principal)
              : [],
          projectLegalEntityAssignments:
            canManageCanonicalAuthority && selected
              ? context.v3.listProjectLegalEntityAssignments(context.principal, selected)
              : [],
          canonicalAssignmentCommandToken: canManageCanonicalAuthority
            ? randomBytes(32).toString('base64url')
            : undefined,
          canonicalRevisionCommandToken: canManageCanonicalAuthority
            ? randomBytes(32).toString('base64url')
            : undefined,
          canonicalAuthorityAsOf: canManageCanonicalAuthority
            ? new Date().toISOString().slice(0, 10)
            : undefined,
          // Owner "Money" and "Rates" views: exact per-currency sums from the same
          // authorized repository reads; nothing is persisted or combined across currencies.
          ...(financeView === 'overview' && canReadFinanceEngine(context.principal)
            ? { financeSummary: moneyFinanceSummary(context, url.searchParams.get('period')) }
            : {}),
          ...(financeView === 'overview'
            ? {
                // R5: income side only for a back office without "sees worker pay".
                moneyOverview: moneyOverviewFor(
                  context.principal,
                  cachedMoneyOverview(
                    context.sqlite,
                    JSON.stringify([
                      context.principal.userId,
                      context.principal.role,
                      [...context.principal.projectIds].sort(),
                      financeToday,
                      url.searchParams.get('period'),
                      includeArchived,
                      financeSearch,
                      financeListLimit,
                    ]),
                    () => buildMoneyOverview(
                      context.v3,
                      context.principal,
                      url.searchParams.get('period'),
                      {
                        includeArchived,
                        search: financeSearch,
                        limit: financeListLimit,
                        periodProjects: (period) => moneyWorkProjects(context, scope.projectIds, period),
                        holders: invoiceSourceHolders(context.sqlite),
                        expensesWaiting: approvedExpensesWaiting(
                          context.sqlite,
                          (projects as Array<Record<string, unknown>>).map((project) => String(project.id)),
                        ),
                      },
                    ),
                  ),
                ),
              }
            : {}),
          ...(financeView === 'commercial'
            ? {
                ratesOverview: buildRatesOverview(
                  context.sqlite,
                  context.v3,
                  context.principal,
                  projects as Array<Record<string, unknown>>,
                  {
                    openProjectId: requestedProject,
                    workerId: url.searchParams.get('ratePerson') ?? '',
                    workDate: url.searchParams.get('rateDate') ?? '',
                    search: financeSearch,
                    missingOnly: url.searchParams.get('missing') === '1',
                    limit: financeListLimit,
                  },
                ),
              }
            : {}),
        };
      }
      case 'ledger':
        return {
          ...common,
          ledger: ledgerFor(context.principal, context.v3.masterLedger(context.principal)),
          ledgerCostHidden: hidesWorkerPay(context.principal),
          // Open point 26: income, not pay, so a back office with pay hidden sees it too.
          invoicedOutside: context.v3.invoicedOutsideLedger(context.principal),
          financeToday: new Date().toISOString().slice(0, 10),
        };
      case 'accounting': {
        return {
          ...common,
          packs: context.v3.listAccountingPacks(context.principal).map((pack) => ({
            ...pack,
            artifacts: String(pack.export_types ?? '')
              .split(',')
              .map((type) => type.trim())
              .filter(Boolean),
          })),
        };
      }
      case 'audit': {
        // Scale: the log holds hundreds of thousands of events. Filters are
        // server-side (date range, actor, entity type, search) and one page of
        // 25 is returned with an exact count for the current filter.
        const audit = buildAuditPage(context, url.searchParams);
        return { ...common, ...audit };
      }
      default:
        return { ...common, records: [] };
    }
  } finally {
    context.sqlite.close();
  }
};

/**
 * Time / Expenses open on the review overview when asked (?view=overview), and by default for
 * owner / finance / auditor accounts that are not assigned to any current project (nothing to
 * log themselves). ?view=capture always opens the capture screen.
 */
function reviewViewRequested(
  context: { sqlite: import('node:sqlite').DatabaseSync; principal: { role: string; userId: string } },
  url: URL,
  defaultRoles: readonly string[],
): boolean {
  const view = url.searchParams.get('view');
  if (view === 'overview') return true;
  if (view) return false;
  if (!defaultRoles.includes(context.principal.role)) return false;
  const today = new Date().toISOString().slice(0, 10);
  const assigned = context.sqlite
    .prepare(
      `SELECT 1 FROM project_member m JOIN project p ON p.id=m.project_id
        WHERE m.user_id=? AND COALESCE(m.status,'active') NOT IN ('ended','removed','inactive')
          AND (m.ends_on IS NULL OR m.ends_on>=?) AND p.status IN ('active','closing','paused') LIMIT 1`,
    )
    .get(context.principal.userId, today);
  return !assigned;
}

/** D4: "who pays my expenses" is informational; a failing read never breaks the page. */
function readSupplierExpenseRules<T>(read: () => T[]): T[] {
  try {
    return read();
  } catch (cause) {
    console.error('Supplier expense rules unavailable', cause);
    return [];
  }
}
