import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { EXTERNALLY_INVOICED_TIME_SQL } from './owner-time-external-mark.ts';
import { EXTERNALLY_INVOICED_EXPENSE_SQL, hasExternalIncomeSchema } from './external-income-sql.ts';

/*
 * "Invoiced outside the system" in the collection ledger and the accounting pack (open point
 * 26, Álvaro 2026-12-05). The amounts typed on hours / expenses invoiced outside, grouped into
 * one row per outside invoice: same project, invoice date, currency and reference. A record
 * without a reference is its own row. Only live marks count (same SQL as the finance engine).
 *
 * These rows are NOT invoices of the system: no due date, aging, payments or balance. Callers
 * keep them apart from the receivables and show them under their own subtotal.
 */

export const INVOICED_OUTSIDE_SOURCE = 'outside' as const;
export const INVOICED_OUTSIDE_TYPE = 'invoiced_outside' as const;
/** Version of the accounting pack section (written in new pack snapshots). */
export const INVOICED_OUTSIDE_PACK_VERSION = 1 as const;

export type InvoicedOutsideRow = Readonly<{
  rowId: string;
  source: typeof INVOICED_OUTSIDE_SOURCE;
  type: typeof INVOICED_OUTSIDE_TYPE;
  reference: string | null;
  invoiceDate: string;
  projectId: string;
  projectNumber: string;
  projectName: string;
  clientId: string;
  clientNumber: string;
  clientName: string;
  currency: string;
  amountMinor: string;
  timeEntryCount: number;
  expenseCount: number;
}>;

export type InvoicedOutsideTotal = Readonly<{
  currency: string;
  amountMinor: string;
  rowCount: number;
}>;

export type InvoicedOutsideFilters = Readonly<{
  start?: string;
  end?: string;
  /** Only these projects (a project manager); null or absent = every project. */
  projectIds?: ReadonlySet<string> | null;
}>;

type SourceRow = {
  source_id: string;
  project_id: string;
  amount_minor: number | bigint;
  currency: string;
  invoice_date: string;
  reference: string | null;
  project_number: string;
  project_name: string;
  client_id: string;
  client_number: string;
  client_name: string;
};

const SELECT = `x.amount_minor,x.currency,x.invoice_date,x.reference,
       p.project_number,p.name project_name,c.id client_id,c.client_number,c.display_name client_name`;

function rowId(parts: readonly string[]): string {
  return `outside:${createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24)}`;
}

/** The outside invoices (grouped) whose invoice date falls in the period. */
export function invoicedOutsideRegister(
  sqlite: DatabaseSync,
  filters: InvoicedOutsideFilters = {},
): InvoicedOutsideRow[] {
  if (!hasExternalIncomeSchema(sqlite)) return [];
  const projectIds = filters.projectIds ? [...filters.projectIds] : null;
  if (projectIds && projectIds.length === 0) return [];
  const clauses: string[] = [];
  const values: string[] = [];
  if (filters.start) {
    clauses.push('x.invoice_date >= ?');
    values.push(filters.start);
  }
  if (filters.end) {
    clauses.push('x.invoice_date <= ?');
    values.push(filters.end);
  }
  const scope = (column: string) => {
    if (!projectIds) return '';
    return ` AND ${column} IN (${projectIds.map(() => '?').join(',')})`;
  };
  const where = clauses.length ? ` AND ${clauses.join(' AND ')}` : '';
  const time = sqlite
    .prepare(
      `SELECT t.id source_id,t.project_id,${SELECT}
         FROM external_invoice_income x JOIN time_entry t ON t.id=x.time_entry_id
         JOIN project p ON p.id=t.project_id JOIN client c ON c.id=p.client_id
        WHERE ${EXTERNALLY_INVOICED_TIME_SQL}${where}${scope('t.project_id')}`,
    )
    .all(...values, ...(projectIds ?? [])) as SourceRow[];
  const expenses = sqlite
    .prepare(
      `SELECT e.id source_id,e.project_id,${SELECT}
         FROM external_invoice_income x JOIN expense e ON e.id=x.expense_id
         JOIN project p ON p.id=e.project_id JOIN client c ON c.id=p.client_id
        WHERE ${EXTERNALLY_INVOICED_EXPENSE_SQL}${where}${scope('e.project_id')}`,
    )
    .all(...values, ...(projectIds ?? [])) as SourceRow[];

  type Group = {
    row: Omit<InvoicedOutsideRow, 'amountMinor' | 'timeEntryCount' | 'expenseCount'>;
    amount: bigint;
    time: number;
    expense: number;
  };
  const groups = new Map<string, Group>();
  for (const [kind, rows] of [
    ['time', time],
    ['expense', expenses],
  ] as const)
    for (const source of rows) {
      const reference = source.reference?.trim() || null;
      const parts = reference
        ? ['ref', source.project_id, source.invoice_date, source.currency, reference]
        : ['record', kind, source.source_id];
      const key = JSON.stringify(parts);
      let group = groups.get(key);
      if (!group) {
        group = {
          row: {
            rowId: rowId(parts),
            source: INVOICED_OUTSIDE_SOURCE,
            type: INVOICED_OUTSIDE_TYPE,
            reference,
            invoiceDate: source.invoice_date,
            projectId: source.project_id,
            projectNumber: source.project_number,
            projectName: source.project_name,
            clientId: source.client_id,
            clientNumber: source.client_number,
            clientName: source.client_name,
            currency: source.currency,
          },
          amount: 0n,
          time: 0,
          expense: 0,
        };
        groups.set(key, group);
      }
      group.amount += BigInt(source.amount_minor);
      if (kind === 'time') group.time += 1;
      else group.expense += 1;
    }
  return [...groups.values()]
    .map((group) => ({
      ...group.row,
      amountMinor: group.amount.toString(),
      timeEntryCount: group.time,
      expenseCount: group.expense,
    }))
    .sort(
      (a, b) =>
        b.invoiceDate.localeCompare(a.invoiceDate) ||
        a.projectNumber.localeCompare(b.projectNumber) ||
        (a.reference ?? '').localeCompare(b.reference ?? '') ||
        a.rowId.localeCompare(b.rowId),
    );
}

/** One subtotal per currency (currencies are never combined). */
export function invoicedOutsideTotals(
  rows: ReadonlyArray<Pick<InvoicedOutsideRow, 'currency' | 'amountMinor'>>,
): InvoicedOutsideTotal[] {
  const totals = new Map<string, { amount: bigint; count: number }>();
  for (const row of rows) {
    const total = totals.get(row.currency) ?? { amount: 0n, count: 0 };
    total.amount += BigInt(row.amountMinor);
    total.count += 1;
    totals.set(row.currency, total);
  }
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, total]) => ({
      currency,
      amountMinor: total.amount.toString(),
      rowCount: total.count,
    }));
}

/**
 * Latest change to an amount invoiced outside (write or removal, both audited), or null.
 * Used to tell that an accounting pack built earlier no longer matches.
 */
export function latestInvoicedOutsideChange(sqlite: DatabaseSync): string | null {
  if (!hasExternalIncomeSchema(sqlite)) return null;
  const row = sqlite
    .prepare(
      `SELECT MAX(occurred_at) changed_at FROM audit_event
        WHERE entity_type IN ('time_entry','expense')
          AND action IN ('time.external_invoice_income','expense.external_invoice_income')`,
    )
    .get() as { changed_at: string | null } | undefined;
  return row?.changed_at ?? null;
}
