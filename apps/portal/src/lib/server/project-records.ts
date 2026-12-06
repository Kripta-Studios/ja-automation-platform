import { projectHourBillingStateSql, liveProjectHourInvoiceIdSql } from './project-hour-billing';
import {
  EXTERNALLY_INVOICED_TIME_SQL,
  projectWeekFor,
  currentExpenseSql,
  OwnerExpenseControls,
  OwnerTimeControls,
  type OwnerExpenseBatchOperation,
  type OwnerTimeBatchOperation,
} from '@ja/database';
import { isRealIsoDate } from './iso-date';
import type { openPortalRepository } from './portal-repository';

/**
 * R2 (plan 06, section 10): one screen per project. The Hours and Expenses tabs list the
 * project's records by state with counts, 25 rows per page, each row with the actions the
 * Owner or Finance may take (statusMany), for the row actions and the bulk bar.
 * Owner/Finance only (amounts and billing states are not for other roles).
 */
export const PROJECT_RECORD_STATES = [
  'submitted',
  'needs_changes',
  'draft',
  'approved',
  'on_draft',
  'invoiced',
  'rejected',
] as const;
export const PROJECT_RECORD_FLAGS = ['outside', 'settled'] as const;
const hourBillingFilters = ['hours_invoiced', 'hours_not_invoiced'] as const;
export type ProjectRecordState = (typeof PROJECT_RECORD_STATES)[number];
export type ProjectRecordFilter = ProjectRecordState | (typeof PROJECT_RECORD_FLAGS)[number] | (typeof hourBillingFilters)[number];
export type ProjectRecordKind = 'hours' | 'expenses';
export type ProjectRecordBlock = {
  code: string;
  invoice: { id: string; number: string; state: string } | null;
  fix: { action: string; href: string | null } | null;
} | null;
export type ProjectRecordRow = {
  id: string;
  version: number;
  workerId: string;
  workerName: string;
  date: string;
  category: string;
  state: ProjectRecordState;
  outside: boolean;
  settled: boolean;
  minutes: number | null;
  amountMinor: number | null;
  currency: string | null;
  invoiceId: string | null;
  linkedDraft: { id: string; version: number } | null;
  ops: Record<string, ProjectRecordBlock>;
};
export type ProjectRecords = {
  kind: ProjectRecordKind;
  filter: ProjectRecordFilter;
  person: string;
  hourCategory?: string;
  page: number;
  pageSize: number;
  week: { weekStart: string; weekEnd: string } | null;
  total: number;
  counts: Record<ProjectRecordKind, Record<ProjectRecordFilter, number>>;
  rows: ProjectRecordRow[];
  /** Hours per type (Hours tab) or amounts per currency (Expenses tab) for the filter. */
  totals: Array<{ key: string; value: number }>;
  canOwner: boolean;
};

export const PROJECT_RECORDS_PAGE = 25;

const liveSource = (type: 'time' | 'expense', alias: string, states: string) =>
  `EXISTS(SELECT 1 FROM invoice_source s JOIN invoice i ON i.id=s.invoice_id
     WHERE s.source_type='${type}' AND s.source_id=${alias}.id AND i.state ${states})`;

function stateSql(type: 'time' | 'expense', alias: string, billing: string): string {
  return `CASE
  WHEN ${alias}.approval_state IN ('draft','submitted','needs_changes','rejected') THEN ${alias}.approval_state
  WHEN ${alias}.invoice_id IS NOT NULL OR ${alias}.approval_state='locked'
    OR ${liveSource(type, alias, "NOT IN ('draft','approved','void','cancelled','superseded')")} THEN 'invoiced'
  WHEN ${liveSource(type, alias, "IN ('draft','approved')")} OR ${alias}.billing_lock_id IS NOT NULL
    OR ${alias}.${billing}<>'unlocked' THEN 'on_draft'
  ELSE 'approved' END`;
}
const TIME_STATE = stateSql('time', 't', 'billing_status');
const EXPENSE_STATE = stateSql('expense', 'e', 'billing_state');
const TIME_SETTLED = `EXISTS(SELECT 1 FROM compensation_settlement cs WHERE cs.worker_id=t.worker_id
  AND cs.project_id=t.project_id AND cs.period_start<=t.work_date AND cs.period_end>=t.work_date
  AND cs.state IN ('settled','paid'))`;

const EXPENSE_OUTSIDE = `(e.approval_state IN ('approved','locked')
  AND NOT (e.billing_treatment LIKE 'reimbursable%' OR e.billing_treatment='allowance_per_diem')
  AND (SELECT a.action FROM audit_event a WHERE a.entity_type='expense' AND a.entity_id=e.id
        AND a.action IN ('expense.external_invoice_mark','expense.external_invoice_revert')
      ORDER BY a.occurred_at DESC, a.rowid DESC LIMIT 1)='expense.external_invoice_mark')`;
const EXPENSE_SETTLED = `(e.reimbursed_at IS NOT NULL OR e.reimbursement_state IN ('paid','reimbursed'))`;

function emptyCounts(): Record<ProjectRecordFilter, number> {
  return Object.fromEntries(
    [...PROJECT_RECORD_STATES, ...PROJECT_RECORD_FLAGS, ...hourBillingFilters].map((key) => [key, 0]),
  ) as Record<ProjectRecordFilter, number>;
}

export function parseProjectRecordFilter(value: string | null): ProjectRecordFilter | null {
  return value && ([...PROJECT_RECORD_STATES, ...PROJECT_RECORD_FLAGS, ...hourBillingFilters] as string[]).includes(value)
    ? (value as ProjectRecordFilter)
    : null;
}

export function projectRecords(
  context: ReturnType<typeof openPortalRepository>,
  projectId: string,
  input: Readonly<{
    kind: ProjectRecordKind;
    filter: string | null;
    person: string | null;
    page: number;
    weekDate?: string | null;
    hourCategory?: string | null;
  }>,
): ProjectRecords | null {
  const role = context.principal.role;
  if (role !== 'owner_admin' && role !== 'finance_admin') return null;
  const sqlite = context.sqlite;
  const week = input.weekDate && isRealIsoDate(input.weekDate)
    ? projectWeekFor(sqlite, projectId, input.weekDate)
    : null;
  const dates = week ? [week.weekStart, week.weekEnd] : [];
  const dateCondition = (column: string) => week ? ` AND ${column} BETWEEN ? AND ?` : '';
  const counts = { hours: emptyCounts(), expenses: emptyCounts() };
  const sources = {
    hours: {
      table: 'time_entry t',
      state: TIME_STATE,
      outside: EXTERNALLY_INVOICED_TIME_SQL,
      settled: TIME_SETTLED,
      date: 't.work_date',
      alias: 't',
    },
    expenses: {
      table: `${currentExpenseSql(sqlite)} e`,
      state: EXPENSE_STATE,
      outside: EXPENSE_OUTSIDE,
      settled: EXPENSE_SETTLED,
      date: 'e.spent_on',
      alias: 'e',
    },
  } as const;
  for (const kind of ['hours', 'expenses'] as const) {
    const source = sources[kind];
    const rows = sqlite
      .prepare(
        `SELECT state,COUNT(*) count,SUM(outside) outside,SUM(settled) settled FROM (
           SELECT ${source.state} state,${source.outside} outside,${source.settled} settled
             FROM ${source.table} WHERE ${source.alias}.project_id=?${dateCondition(source.date)} AND ${source.alias}.approval_state<>'void'
         ) GROUP BY state`,
      )
      .all(projectId, ...dates) as Array<{ state: string; count: number; outside: number; settled: number }>;
    for (const row of rows) {
      if ((PROJECT_RECORD_STATES as readonly string[]).includes(row.state))
        counts[kind][row.state as ProjectRecordState] += Number(row.count);
      counts[kind].outside += Number(row.outside ?? 0);
      counts[kind].settled += Number(row.settled ?? 0);
    }
  }
  const kind = input.kind;
  const source = sources[kind];
  const selectedFilter = parseProjectRecordFilter(input.filter);
  const billingHours = kind === 'hours' && hourBillingFilters.some(filter => filter === selectedFilter);
  const filter =
    (billingHours || !hourBillingFilters.some(filter => filter === selectedFilter) ? selectedFilter : null) ??
    (counts[kind].submitted > 0 ? 'submitted' : 'approved');
  const person = input.person && /^[A-Za-z0-9:_.-]{1,200}$/u.test(input.person) ? input.person : '';
  const hourCategory = kind === 'hours' && input.hourCategory ? input.hourCategory : '';
  const where = [
    `${source.alias}.project_id=?${dateCondition(source.date)}`,
    `${source.alias}.approval_state<>'void'`,
    filter === 'outside'
      ? source.outside
      : filter === 'settled'
        ? source.settled
        : billingHours ? `(${projectHourBillingStateSql(sqlite)})=?` : `(${source.state})=?`,
    ...(person ? [`${source.alias}.worker_id=?`] : []),
    ...(hourCategory ? ['t.category=?'] : []),
  ].join(' AND ');
  const args = [
    projectId,
    ...dates,
    ...(filter === 'outside' || filter === 'settled' ? [] : [filter]),
    ...(person ? [person] : []),
    ...(hourCategory ? [hourCategory] : []),
  ];
  const total = Number(
    (
      sqlite.prepare(`SELECT COUNT(*) count FROM ${source.table} WHERE ${where}`).get(...args) as {
        count: number;
      }
    ).count,
  );
  if (billingHours) counts.hours[filter] = total;
  const pages = Math.max(1, Math.ceil(total / PROJECT_RECORDS_PAGE));
  const page = Math.min(Math.max(1, Math.floor(input.page) || 1), pages);
  const companion = kind === 'hours'
    ? "SELECT json_object('id',e.id,'version',e.version) FROM operational_time_expense_request r JOIN expense e ON e.id=r.expense_id WHERE r.time_entry_id=t.id AND e.approval_state='draft' AND e.project_id=t.project_id AND e.worker_id=t.worker_id"
    : "SELECT json_object('id',t.id,'version',t.version) FROM operational_time_expense_request r JOIN time_entry t ON t.id=r.time_entry_id WHERE r.expense_id=e.id AND t.approval_state='draft' AND t.project_id=e.project_id AND t.worker_id=e.worker_id";
  const base =
    kind === 'hours'
      ? `SELECT t.id,t.version,t.worker_id,u.name worker_name,t.work_date date,t.category,t.minutes,
           NULL amount_minor,NULL currency,${billingHours ? liveProjectHourInvoiceIdSql() : 'NULL'} AS invoice_id,${TIME_STATE} state,${EXTERNALLY_INVOICED_TIME_SQL} outside,
           ${TIME_SETTLED} settled, (${companion}) linked
           FROM time_entry t LEFT JOIN user u ON u.id=t.worker_id WHERE ${where}`
      : `SELECT e.id,e.version,e.worker_id,u.name worker_name,e.spent_on date,e.category,NULL minutes,
           e.amount_minor,e.currency,NULL AS invoice_id,${EXPENSE_STATE} state,${EXPENSE_OUTSIDE} outside,
           ${EXPENSE_SETTLED} settled, (${companion}) linked
           FROM ${sources.expenses.table} LEFT JOIN user u ON u.id=e.worker_id WHERE ${where}`;
  const found = sqlite
    .prepare(`${base} ORDER BY 5 DESC,1 LIMIT ? OFFSET ?`)
    .all(...args, PROJECT_RECORDS_PAGE, (page - 1) * PROJECT_RECORDS_PAGE) as Array<{
    id: string;
    version: number;
    worker_id: string;
    worker_name: string | null;
    date: string;
    category: string;
    minutes: number | null;
    amount_minor: number | null;
    currency: string | null;
    invoice_id: string | null;
    state: ProjectRecordState;
    outside: number;
    settled: number;
    linked: string | null;
  }>;
  const ids = found.map((row) => row.id);
  const status =
    kind === 'hours'
      ? new OwnerTimeControls(sqlite).statusMany(context.principal, ids)
      : new OwnerExpenseControls(sqlite).statusMany(context.principal, ids);
  const totals =
    kind === 'hours'
      ? (
          sqlite
            .prepare(
              `SELECT t.category key,SUM(t.minutes) value FROM time_entry t WHERE ${where} GROUP BY t.category ORDER BY t.category`,
            )
            .all(...args) as Array<{ key: string; value: number }>
        ).map((row) => ({ key: row.key, value: Number(row.value) }))
      : (
          sqlite
            .prepare(
              `SELECT e.currency key,SUM(e.amount_minor) value FROM ${sources.expenses.table} WHERE ${where} GROUP BY e.currency ORDER BY e.currency`,
            )
            .all(...args) as Array<{ key: string; value: number }>
        ).map((row) => ({ key: row.key, value: Number(row.value) }));
  return {
    kind,
    filter,
    person,
    ...(hourCategory ? {hourCategory} : {}),
    page,
    pageSize: PROJECT_RECORDS_PAGE,
    week,
    total,
    counts,
    totals,
    canOwner: role === 'owner_admin',
    rows: found.map((row) => {
      const ops = status.get(row.id)?.ops as
        | Record<OwnerTimeBatchOperation | OwnerExpenseBatchOperation, ProjectRecordBlock>
        | undefined;
      return {
        id: row.id,
        version: Number(row.version),
        workerId: row.worker_id,
        workerName: row.worker_name ?? '',
        date: row.date,
        category: row.category,
        state: row.state,
        outside: Boolean(row.outside),
        settled: Boolean(row.settled),
        invoiceId: row.invoice_id,
        linkedDraft: row.state === 'draft' && row.linked ? JSON.parse(row.linked) : null,
        minutes: row.minutes === null ? null : Number(row.minutes),
        amountMinor: row.amount_minor === null ? null : Number(row.amount_minor),
        currency: row.currency,
        ops: Object.fromEntries(
          Object.entries(ops ?? {}).map(([operation, found]) => [
            operation,
            found ? { code: found.code, invoice: found.invoice, fix: found.fix } : null,
          ]),
        ),
      };
    }),
  };
}
