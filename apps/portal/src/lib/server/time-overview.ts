/**
 * Hours overview (review) built on the server: the browser receives totals,
 * the top rows/columns and one page of drill-down entries, never the whole
 * period. Input rows come from the already authorized `listTimeForScope`
 * result, so nothing here widens what a role can see. Operational fields only
 * (no money).
 */
import { DAY_WARN_MINUTES, personName } from '$lib/portal/sections/time-hours';
import { mondayOf } from './portal-week';
import { weekStartForDate } from '$lib/portal/sections/time-entry-actions';
import { isRealIsoDate } from './iso-date';
import type { DatabaseSync } from 'node:sqlite';
import { isSystemAccount } from '$lib/portal/system-accounts';
import { personDisplayName } from '$lib/portal/display-name';

import type {
  OverviewBillingBlock,
  OverviewBillingRow,
  OverviewBucket,
  OverviewBulkOp,
  OverviewDrillBilling,
  OverviewEntry,
  OverviewLine,
  OverviewStatus,
  TimeOverviewData,
  TimeOverviewGroup,
} from '$lib/portal/time-overview-types';
import { OTHER_KEY, OTHERS_ROW, OVERVIEW_BULK_OPS } from '$lib/portal/time-overview-types';
export { OTHER_KEY, OTHERS_ROW };

export type { TimeOverviewData } from '$lib/portal/time-overview-types';

export const OVERVIEW_ROWS = 15;
export const OVERVIEW_COLUMNS = 10;
export const OVERVIEW_PAGE = 25;



const statusOf = (state: unknown): OverviewStatus => {
  const value = String(state);
  if (value === 'approved' || value === 'locked') return 'approved';
  if (value === 'submitted') return 'submitted';
  if (value === 'needs_changes') return 'needs_changes';
  return 'draft';
};
const emptyBucket = (): OverviewBucket => ({
  minutes: 0,
  entries: 0,
  by: { draft: 0, submitted: 0, approved: 0, needs_changes: 0 },
});
const add = (bucket: OverviewBucket, entry: OverviewEntry) => {
  bucket.minutes += entry.minutes;
  bucket.entries += 1;
  bucket.by[statusOf(entry.approval_state)] += entry.minutes;
};
const fold = (target: OverviewBucket, source: OverviewBucket) => {
  target.minutes += source.minutes;
  target.entries += source.entries;
  for (const key of Object.keys(source.by) as OverviewStatus[]) target.by[key] += source.by[key];
};

/** Accent- and case-insensitive text for search. */
export const foldText = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/gu, '')
    .toLowerCase();

const shift = (date: string, days: number) => {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};

/**
 * Period window from the URL (`period`, `from`, `to`). "This week" / "Last week" use the
 * project's own week when the overview is filtered to one project with overtime rules
 * (`weekStartDay`, e.g. Saturday on KHS projects; items 17/27), else Monday.
 */
export function overviewPeriod(
  params: URLSearchParams,
  today = new Date().toISOString().slice(0, 10),
  weekStartDay = 1,
): { period: string; from: string; to: string } {
  const thisMonday =
    weekStartDay === 1 ? mondayOf(today) : (weekStartForDate(today, weekStartDay) ?? mondayOf(today));
  const requested = params.get('period') ?? 'this_week';
  const period = ['this_week', 'last_week', 'this_month', 'last_month', 'custom'].includes(requested)
    ? requested
    : 'this_week';
  let from = thisMonday;
  let to = shift(thisMonday, 6);
  if (period === 'last_week') {
    from = shift(thisMonday, -7);
    to = shift(thisMonday, -1);
  } else if (period === 'this_month') {
    from = `${today.slice(0, 7)}-01`;
    to = shift(`${shift(`${today.slice(0, 7)}-28`, 4).slice(0, 7)}-01`, -1);
  } else if (period === 'last_month') {
    const lastMonthEnd = shift(`${today.slice(0, 7)}-01`, -1);
    from = `${lastMonthEnd.slice(0, 7)}-01`;
    to = lastMonthEnd;
  } else if (period === 'custom') {
    const f = params.get('from') ?? '';
    const tt = params.get('to') ?? '';
    if (isRealIsoDate(f)) from = f;
    if (isRealIsoDate(tt) && tt >= from) to = tt;
    else to = from > to ? from : to;
  }
  return { period, from, to };
}

export type OverviewFilters = { workerId: string; status: string; find: string };

/**
 * Same parameter names as the expenses overview: `worker` (the older `rworker`
 * links keep working as an alias).
 */
export function overviewFilters(params: URLSearchParams): OverviewFilters {
  return {
    workerId: params.get('worker')?.trim() || params.get('rworker')?.trim() || '',
    status: params.get('status')?.trim() || '',
    find: (params.get('find') ?? '').trim().slice(0, 100),
  };
}

/**
 * Worker filter of the Hours overview: the people in the viewer's project scope
 * (anyone with hours on a visible project, plus the active members of visible
 * live projects who still have an active account), the same list for every reviewing role. Shared mailboxes,
 * service accounts and supplier coordinators without hours are left out, so the
 * picker never lists every account. Names only (no money, no contact data).
 */
export function timeOverviewPeople(
  sqlite: DatabaseSync,
  projectIds: Iterable<string>,
): Array<[string, string]> {
  const ids = [...new Set([...projectIds].map(String))];
  if (!ids.length) return [];
  const people = new Map<string, string>();
  for (let start = 0; start < ids.length; start += 500) {
    const chunk = ids.slice(start, start + 500);
    const marks = chunk.map(() => '?').join(',');
    const rows = sqlite
      .prepare(
        `SELECT u.id,u.name,u.email FROM user u
          WHERE u.id IN (SELECT t.worker_id FROM time_entry t
                          WHERE t.project_id IN (${marks}) AND t.approval_state<>'void')
             OR (u.status='active' AND u.id IN (SELECT pm.user_id FROM project_member pm JOIN project p ON p.id=pm.project_id
                           WHERE pm.project_id IN (${marks}) AND pm.status='active'
                             AND p.status IN ('active','planned','paused','closing'))
                 AND NOT EXISTS (SELECT 1 FROM supplier_user_profile sp
                                  WHERE sp.user_id=u.id AND sp.profile<>'external_technician'))`,
      )
      .all(...chunk, ...chunk) as Array<{ id: string; name: string | null; email: string | null }>;
    for (const row of rows) {
      if (people.has(String(row.id)) || isSystemAccount(row)) continue;
      const name = personDisplayName(String(row.name || row.email || ''));
      if (name) people.set(String(row.id), name);
    }
  }
  return [...people.entries()].sort((x, y) => x[1].localeCompare(y[1]));
}

const settled = (state: unknown) => ['approved', 'locked'].includes(String(state));

/**
 * One effective record per correction chain (T09, same rule as the project hub):
 * an APPROVED original keeps counting until its correction is approved, and that
 * correction counts only once approved. A sent-back original is replaced by its
 * correction as soon as the correction exists.
 */
export function countsAsEffectiveTime(row: Readonly<Record<string, unknown>>): boolean {
  if (row.active_correction_id)
    return settled(row.approval_state) && !settled(row.active_correction_state);
  if (Number(row.corrects_approved ?? 0) === 1) return settled(row.approval_state);
  return true;
}

/**
 * Billing facts of the candidate entries (Owner/Finance only, built by the caller from
 * OwnerTimeControls.billingFacts): `held` entries are on a live invoice draft or invoice,
 * `replaced` ones have an approved correction, `outside` ones are marked "invoiced outside".
 */
export type OverviewBillingSets = {
  held: ReadonlySet<string>;
  replaced: ReadonlySet<string>;
  outside: ReadonlySet<string>;
};
type OverviewBillingFact = Readonly<{
  held: boolean;
  replaced: boolean;
  external: Readonly<{ reference: string | null }> | null;
}>;

const hasInvoice = (row: Readonly<Record<string, unknown>>) =>
  row.invoice_id !== null && row.invoice_id !== undefined && row.invoice_id !== '';
const readyBillability = (row: Readonly<Record<string, unknown>>) =>
  ['pending', 'billable'].includes(String(row.billability_state));

/**
 * The few rows whose billing facts the status filter needs: approved, open for billing and
 * on no invoice for "Ready to invoice"; approved and not billable for "Invoiced outside".
 * Other statuses need none.
 */
export function overviewBillingCandidates(
  rows: ReadonlyArray<Record<string, unknown>>,
  status: string,
): string[] {
  if (status === 'unbilled')
    return rows
      .filter((row) => settled(row.approval_state) && readyBillability(row) && !hasInvoice(row))
      .map((row) => String(row.id));
  if (status === 'invoiced_outside')
    return rows
      .filter(
        (row) => settled(row.approval_state) && String(row.billability_state) === 'non_billable',
      )
      .map((row) => String(row.id));
  return [];
}

/** Billing sets for `overviewEntries` from a facts lookup (no lookup for other statuses). */
export function overviewBillingSets(
  rows: ReadonlyArray<Record<string, unknown>>,
  status: string,
  facts: (ids: string[]) => ReadonlyMap<string, OverviewBillingFact>,
): OverviewBillingSets {
  const held = new Set<string>();
  const replaced = new Set<string>();
  const outside = new Set<string>();
  const ids = overviewBillingCandidates(rows, status);
  if (ids.length)
    for (const [id, fact] of facts(ids)) {
      if (fact.held) held.add(id);
      if (fact.replaced) replaced.add(id);
      if (fact.external) outside.add(id);
    }
  return { held, replaced, outside };
}

/**
 * Status filter. With billing sets (Owner/Finance) "Ready to invoice" is the project hub's
 * figure: approved, billability pending or billable, on no invoice, not held by a live invoice
 * and not replaced by an approved correction; "Invoiced outside" is approved and marked.
 * Without them (other roles) "Ready to invoice" keeps the older rule and "Invoiced outside" is
 * ignored.
 */
function matchesStatus(
  row: Readonly<Record<string, unknown>>,
  status: string,
  billing: OverviewBillingSets | undefined,
): boolean {
  if (!status) return true;
  const id = String(row.id);
  if (status === 'unbilled') {
    if (!settled(row.approval_state) || hasInvoice(row)) return false;
    if (!billing) return String(row.billability_state) === 'billable';
    return readyBillability(row) && !billing.held.has(id) && !billing.replaced.has(id);
  }
  if (status === 'invoiced_outside')
    return billing ? settled(row.approval_state) && billing.outside.has(id) : true;
  return (
    String(row.approval_state) === status ||
    (status === 'approved' && String(row.approval_state) === 'locked')
  );
}

/** Rows that count in the overview, projected to operational fields. */
export function overviewEntries(
  rows: ReadonlyArray<Record<string, unknown>>,
  filters: OverviewFilters,
  billing?: OverviewBillingSets,
): { entries: OverviewEntry[]; workers: Array<[string, string]> } {
  const needle = foldText(filters.find);
  const workers = new Map<string, string>();
  const entries: OverviewEntry[] = [];
  for (const row of rows) {
    if (['void', 'rejected'].includes(String(row.approval_state))) continue;
    if (!countsAsEffectiveTime(row)) continue;
    const workerName = personName(row.worker_name ?? row.worker_id ?? '');
    workers.set(String(row.worker_id), workerName);
    if (filters.workerId && String(row.worker_id) !== filters.workerId) continue;
    // "Ready to invoice" / "Invoiced outside" (Owner/Finance see invoice_id and billability).
    if (!matchesStatus(row, filters.status, billing)) continue;
    if (
      needle &&
      ![workerName, row.project_number, row.project_name].some((value) =>
        foldText(value).includes(needle),
      )
    )
      continue;
    entries.push({
      id: String(row.id),
      worker_id: String(row.worker_id),
      worker_name: workerName,
      project_id: String(row.project_id),
      project_number: String(row.project_number ?? ''),
      project_name: String(row.project_name ?? ''),
      work_date: String(row.work_date),
      category: String(row.category ?? ''),
      minutes: Number(row.minutes ?? 0),
      approval_state: String(row.approval_state),
      ...(row.start_time && row.end_time
        ? {
            start_time: String(row.start_time),
            end_time: String(row.end_time),
            break_minutes: Number(row.break_minutes ?? 0),
          }
        : {}),
      ...(row.activity_summary ? { note: String(row.activity_summary).slice(0, 300) } : {}),
    });
  }
  return {
    entries,
    workers: [...workers.entries()].sort((x, y) => x[1].localeCompare(y[1])),
  };
}

const isWeekend = (date: string) => [0, 6].includes(new Date(`${date}T00:00:00.000Z`).getUTCDay());
const projectLabel = (entry: OverviewEntry) =>
  [entry.project_number, entry.project_name].filter(Boolean).join(' · ');

export function buildTimeOverview(input: {
  entries: OverviewEntry[];
  workers: Array<[string, string]>;
  period: { period: string; from: string; to: string };
  filters: OverviewFilters;
  params: URLSearchParams;
  today?: string;
  /**
   * Receives every entry of the drill-down (sorted like the pages) when there are at most
   * `limit`; the Owner/Finance list uses it to offer "select all". Output is unchanged.
   */
  drillMatches?: { limit: number; receive: (entries: OverviewEntry[]) => void };
}): TimeOverviewData {
  const { entries, period, filters, params } = input;
  const today = input.today ?? new Date().toISOString().slice(0, 10);
  const dates: string[] = [];
  for (let d = period.from; d <= period.to && dates.length < 400; d = shift(d, 1)) dates.push(d);
  const requestedGroup = params.get('group');
  const group: TimeOverviewGroup =
    requestedGroup === 'project' ? 'project' : requestedGroup === 'day' && dates.length <= 42 ? 'day' : 'worker';
  const show = Math.min(
    500,
    Math.max(OVERVIEW_ROWS, Math.ceil((Number(params.get('show')) || OVERVIEW_ROWS) / OVERVIEW_ROWS) * OVERVIEW_ROWS),
  );

  const byWorker = group !== 'project';
  const keyA = (e: OverviewEntry) => (byWorker ? e.worker_id : e.project_id);
  const keyB = (e: OverviewEntry) => (group === 'day' ? e.work_date : byWorker ? e.project_id : e.worker_id);
  const labelA = (e: OverviewEntry) => (byWorker ? e.worker_name : projectLabel(e));
  const labelB = (e: OverviewEntry) => (group === 'day' ? e.work_date : byWorker ? projectLabel(e) : e.worker_name);

  const total = emptyBucket();
  const aTotals = new Map<string, OverviewLine>();
  const bTotals = new Map<string, OverviewLine>();
  const perDay = new Map<string, number>();
  for (const entry of entries) {
    add(total, entry);
    const a = keyA(entry);
    const b = keyB(entry);
    if (!aTotals.has(a)) aTotals.set(a, { key: a, label: labelA(entry), bucket: emptyBucket() });
    if (!bTotals.has(b)) bTotals.set(b, { key: b, label: labelB(entry), bucket: emptyBucket() });
    add(aTotals.get(a)!.bucket, entry);
    add(bTotals.get(b)!.bucket, entry);
    const dayKey = `${entry.worker_id}|${entry.work_date}`;
    perDay.set(dayKey, (perDay.get(dayKey) ?? 0) + entry.minutes);
  }
  const byHours = (x: OverviewLine, y: OverviewLine) =>
    y.bucket.minutes - x.bucket.minutes || x.label.localeCompare(y.label);
  const allRows = [...aTotals.values()].sort(byHours);
  const rows = allRows.slice(0, show);
  const shownRows = new Set(rows.map((row) => row.key));
  let columns: OverviewLine[];
  if (group === 'day') {
    columns = dates.map(
      (date) => bTotals.get(date) ?? { key: date, label: date, bucket: emptyBucket() },
    );
  } else {
    columns = [...bTotals.values()].sort(byHours).slice(0, OVERVIEW_COLUMNS);
  }
  const shownColumns = new Set(columns.map((column) => column.key));
  const hiddenColumns = [...bTotals.values()].filter((column) => !shownColumns.has(column.key));
  let otherColumn: TimeOverviewData['otherColumn'] = null;
  if (hiddenColumns.length) {
    const bucket = emptyBucket();
    for (const column of hiddenColumns) fold(bucket, column.bucket);
    otherColumn = { count: hiddenColumns.length, bucket };
  }
  let others: TimeOverviewData['others'] = null;
  if (allRows.length > rows.length) {
    const bucket = emptyBucket();
    for (const row of allRows.slice(show)) fold(bucket, row.bucket);
    others = { count: allRows.length - rows.length, bucket };
  }
  const columnOf = (entry: OverviewEntry) =>
    shownColumns.has(keyB(entry)) ? keyB(entry) : OTHER_KEY;
  const cells: Record<string, OverviewBucket> = {};
  for (const entry of entries) {
    const a = keyA(entry);
    if (!shownRows.has(a)) continue;
    const key = `${a}|${columnOf(entry)}`;
    add((cells[key] ??= emptyBucket()), entry);
  }

  let over12 = 0;
  let weekend = 0;
  let missing = 0;
  const activeWorkers = new Set<string>();
  for (const [key, minutes] of perDay) {
    const [worker, date] = key.split('|') as [string, string];
    activeWorkers.add(worker);
    if (minutes > DAY_WARN_MINUTES) over12 += 1;
    if (minutes > 0 && isWeekend(date)) weekend += 1;
  }
  for (const worker of activeWorkers)
    for (const date of dates)
      if (date <= today && !isWeekend(date) && !perDay.get(`${worker}|${date}`)) missing += 1;

  // Drill-down: one page of entries for the selected cell, row or column.
  let drill: TimeOverviewData['drill'] = null;
  const cell = params.get('cell') ?? '';
  const separator = cell.indexOf('|');
  if (separator > 0) {
    const a = cell.slice(0, separator);
    const b = cell.slice(separator + 1);
    const matchA = (entry: OverviewEntry) =>
      a === '*' || (a === OTHERS_ROW ? !shownRows.has(keyA(entry)) : keyA(entry) === a);
    const matchB = (entry: OverviewEntry) =>
      b === '*' || (b === OTHER_KEY ? !shownColumns.has(keyB(entry)) : keyB(entry) === b);
    const matching = entries
      .filter((entry) => matchA(entry) && matchB(entry))
      .sort(
        (x, y) =>
          x.work_date.localeCompare(y.work_date) ||
          x.worker_name.localeCompare(y.worker_name) ||
          x.id.localeCompare(y.id),
      );
    if (matching.length) {
      const pages = Math.max(1, Math.ceil(matching.length / OVERVIEW_PAGE));
      const page = Math.min(pages, Math.max(1, Math.floor(Number(params.get('cpage')) || 1)));
      const bucket = emptyBucket();
      for (const entry of matching) add(bucket, entry);
      const workerIds = new Set(matching.map((entry) => entry.worker_id));
      drill = {
        a,
        b,
        bucket,
        page,
        pageSize: OVERVIEW_PAGE,
        count: matching.length,
        entries: matching.slice((page - 1) * OVERVIEW_PAGE, page * OVERVIEW_PAGE),
        workerId: workerIds.size === 1 ? [...workerIds][0]! : '',
        firstDate: matching[0]!.work_date,
        hasSubmitted: matching.some((entry) => entry.approval_state === 'submitted'),
      };
      if (input.drillMatches && matching.length <= input.drillMatches.limit)
        input.drillMatches.receive(matching);
    }
  }

  return {
    ...period,
    ...filters,
    group,
    show,
    total,
    rowCount: allRows.length,
    rows,
    others,
    columns,
    otherColumn,
    cells,
    anomalies: { over12, weekend, missing },
    workers: input.workers,
    drill,
  };
}

/** All filtered entries (export), sorted by date then worker. */
export function sortedOverviewEntries(entries: OverviewEntry[]): OverviewEntry[] {
  return [...entries].sort(
    (x, y) => x.work_date.localeCompare(y.work_date) || x.worker_name.localeCompare(y.worker_name),
  );
}

/** Most entries the Owner/Finance list offers to select at once (the batch limit). */
export const OVERVIEW_SELECT_LIMIT = 200;

type OverviewOwnerBlock = Readonly<{
  code: string;
  invoice: Readonly<{ id: string; number: string; state: string }> | null;
  fix?: Readonly<{ action: string; href: string | null }> | null;
}>;
/** The part of OwnerTimeControls.statusMany the list needs (safe DTO: no messages, no money). */
export type OverviewOwnerStatus = Readonly<{
  version: number;
  minutes: number;
  billabilityState: string;
  external: Readonly<{ reference: string | null }> | null;
  ops: Readonly<Record<OverviewBulkOp, OverviewOwnerBlock | null>>;
}>;

const blockDto = (block: OverviewOwnerBlock | null): OverviewBillingBlock | null =>
  block
    ? {
        code: String(block.code),
        invoice: block.invoice
          ? {
              id: String(block.invoice.id),
              number: String(block.invoice.number ?? ''),
              state: String(block.invoice.state ?? ''),
            }
          : null,
        // R2: the server's next step (exact pay period, report, correction); paths only.
        fix: block.fix ? { action: String(block.fix.action), href: block.fix.href ?? null } : null,
      }
    : null;

/**
 * Owner/Finance drill-down billing payload: per page row its version, "invoiced outside" mark
 * and allowed changes; `selectable` lists every matching entry that allows at least one
 * change when the drill has at most OVERVIEW_SELECT_LIMIT entries, otherwise only this page
 * (`tooMany`). Entries without a status (no longer visible) are left out.
 */
export function overviewDrillBilling(input: {
  canOwner: boolean;
  pageEntries: ReadonlyArray<OverviewEntry>;
  allEntries: ReadonlyArray<OverviewEntry> | null;
  statuses: ReadonlyMap<string, OverviewOwnerStatus>;
}): OverviewDrillBilling {
  const rows: Record<string, OverviewBillingRow> = {};
  for (const entry of input.pageEntries) {
    const status = input.statuses.get(entry.id);
    if (!status) continue;
    rows[entry.id] = {
      version: Number(status.version),
      outside: Boolean(status.external),
      reference: status.external?.reference ?? null,
      billability: String(status.billabilityState),
      ops: Object.fromEntries(
        OVERVIEW_BULK_OPS.map((op) => [op, blockDto(status.ops[op] ?? null)]),
      ) as Record<OverviewBulkOp, OverviewBillingBlock | null>,
    };
  }
  const source = input.allEntries ?? input.pageEntries;
  const selectable: OverviewDrillBilling['selectable'] = [];
  for (const entry of source) {
    const status = input.statuses.get(entry.id);
    if (!status) continue;
    const ops = OVERVIEW_BULK_OPS.filter((op) => status.ops[op] === null);
    if (!ops.length) continue;
    selectable.push({
      id: entry.id,
      version: Number(status.version),
      minutes: Number(status.minutes ?? entry.minutes),
      project_id: entry.project_id,
      project_label: projectLabel(entry),
      work_date: entry.work_date,
      worker_name: entry.worker_name,
      ops,
    });
  }
  return { canOwner: input.canOwner, rows, selectable, tooMany: input.allEntries === null };
}
