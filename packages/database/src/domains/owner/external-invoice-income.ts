import type { DatabaseSync } from 'node:sqlite';
import { isStrictIsoCalendarDate } from '@ja/billing-engine';
import { newId, type Principal } from '@ja/domain';
import { formatMinorPlain, isCurrency, parseMajorToMinor } from '@ja/money';
import { ConflictError, ValidationError } from '../../repository.ts';
import { recordAuditEvent } from '../../core/audit.ts';

/*
 * "Amount invoiced outside" (open point 26, answered 2026-12-05): hours or an expense marked
 * "invoiced outside the system" stay out of Profit unless the owner or finance types what the
 * client was invoiced outside. That amount is income in Money and in the project finance
 * export, in its own currency, converted with the ECB rate of the outside invoice date.
 *
 * Storage: table external_invoice_income (docs/r-migrations/ext-income-schema.sql), one row
 * per time entry or expense. A row counts only while the mark is live (same SQL as the mark);
 * the undo, a reopen and a delete remove it. Every write and removal is audited with before
 * and after. Worker pay never reads it.
 *
 * Without the table every read answers "no amount" and a write answers 409 (needs the
 * database update), so a database restored from before the migration keeps today's rules.
 */

export type ExternalIncomeSource = 'time' | 'expense';

export type ExternalIncome = Readonly<{
  amountMinor: string;
  currency: string;
  invoiceDate: string;
  reference: string | null;
  version: number;
  /** Several entries typed as one total, split by hours. */
  batchTotalMinor: string | null;
  updatedAt: string;
  updatedByName: string | null;
}>;

/** What the caller sends: a typed amount ("1200.50") or exact minor units. */
export type ExternalIncomeInput = Readonly<{
  amount?: string | null;
  amountMinor?: string | number | bigint | null;
  currency: string;
  invoiceDate: string;
  reference?: string | null;
}>;

export type CleanExternalIncome = Readonly<{
  amountMinor: bigint;
  currency: string;
  invoiceDate: string;
  reference: string | null;
}>;

export const EXTERNAL_INCOME_SCHEMA_MISSING_MESSAGE =
  'Saving an amount invoiced outside needs the database update.';

const AUDIT_ACTION: Record<ExternalIncomeSource, string> = {
  time: 'time.external_invoice_income',
  expense: 'expense.external_invoice_income',
};
const ENTITY: Record<ExternalIncomeSource, string> = { time: 'time_entry', expense: 'expense' };
const COLUMN: Record<ExternalIncomeSource, string> = {
  time: 'time_entry_id',
  expense: 'expense_id',
};

/**
 * SQL condition: the expense aliased `e` is currently marked "invoiced outside the system":
 * approved, not billable, and its latest mark/undo audit event is a mark (the R2 rule of
 * OwnerExpenseControls.externalMark).
 */
export const EXTERNALLY_INVOICED_EXPENSE_SQL = `(e.approval_state IN ('approved','locked')
  AND NOT (e.billing_treatment LIKE 'reimbursable%' OR e.billing_treatment='allowance_per_diem') AND (
  SELECT a.action FROM audit_event a
   WHERE a.entity_type='expense' AND a.entity_id=e.id
     AND a.action IN ('expense.external_invoice_mark','expense.external_invoice_revert')
   ORDER BY a.occurred_at DESC, a.rowid DESC LIMIT 1
) = 'expense.external_invoice_mark')`;

const ready = new WeakMap<DatabaseSync, boolean>();

/** The external_invoice_income table exists (cached per connection once present). */
export function hasExternalIncomeSchema(sqlite: DatabaseSync): boolean {
  if (ready.get(sqlite) === true) return true;
  let present = false;
  try {
    present = Boolean(
      sqlite
        .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='external_invoice_income'")
        .get(),
    );
  } catch {
    present = false;
  }
  ready.set(sqlite, present);
  return present;
}

/** Test hook: forget what was detected for a connection (after applying the SQL). */
export function resetExternalIncomeSchemaDetection(sqlite: DatabaseSync): void {
  ready.delete(sqlite);
}

/** Validates a typed amount; throws ValidationError with a short message. */
export function cleanExternalIncome(input: ExternalIncomeInput): CleanExternalIncome {
  const currency = String(input?.currency ?? '').trim().toUpperCase();
  if (!isCurrency(currency)) throw new ValidationError('Choose the currency of the outside invoice');
  let amountMinor: bigint | null = null;
  if (input.amountMinor !== undefined && input.amountMinor !== null && input.amountMinor !== '') {
    const text = String(input.amountMinor);
    amountMinor = /^\d{1,15}$/u.test(text) ? BigInt(text) : null;
  } else amountMinor = parseMajorToMinor(String(input.amount ?? ''), currency);
  if (amountMinor === null || amountMinor <= 0n || amountMinor > 999_999_999_999_999n)
    throw new ValidationError('Enter the amount invoiced outside, more than 0');
  const invoiceDate = String(input.invoiceDate ?? '').trim();
  if (!isStrictIsoCalendarDate(invoiceDate))
    throw new ValidationError('Enter the date of the outside invoice');
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  if (invoiceDate > tomorrow)
    throw new ValidationError('The date of the outside invoice cannot be in the future');
  const reference = String(input.reference ?? '').trim() || null;
  if (reference && reference.length > 200)
    throw new ValidationError('The external invoice reference can have up to 200 characters');
  return { amountMinor, currency, invoiceDate, reference };
}

type Row = {
  id: string;
  source_id: string;
  amount_minor: number | bigint;
  currency: string;
  invoice_date: string;
  reference: string | null;
  batch_id: string | null;
  batch_total_minor: number | bigint | null;
  version: number;
  updated_at: string;
  updated_by_name: string | null;
};

function toIncome(row: Row): ExternalIncome {
  return {
    amountMinor: String(row.amount_minor),
    currency: row.currency,
    invoiceDate: row.invoice_date,
    reference: row.reference,
    version: Number(row.version),
    batchTotalMinor: row.batch_total_minor === null ? null : String(row.batch_total_minor),
    updatedAt: row.updated_at,
    updatedByName: row.updated_by_name,
  };
}

/** The stored amounts of these sources (whether the mark is live is the caller's check). */
export function readExternalIncome(
  sqlite: DatabaseSync,
  source: ExternalIncomeSource,
  ids: ReadonlyArray<string>,
): Map<string, ExternalIncome> {
  const out = new Map<string, ExternalIncome>();
  if (!ids.length || !hasExternalIncomeSchema(sqlite)) return out;
  const column = COLUMN[source];
  for (let index = 0; index < ids.length; index += 400) {
    const chunk = ids.slice(index, index + 400);
    const rows = sqlite
      .prepare(
        `SELECT x.id,x.${column} source_id,x.amount_minor,x.currency,x.invoice_date,x.reference,
                x.batch_id,x.batch_total_minor,x.version,x.updated_at,u.name updated_by_name
           FROM external_invoice_income x LEFT JOIN user u ON u.id=x.updated_by
          WHERE x.${column} IN (${chunk.map(() => '?').join(',')})`,
      )
      .all(...chunk) as Row[];
    for (const row of rows) out.set(row.source_id, toIncome(row));
  }
  return out;
}

function rowOf(sqlite: DatabaseSync, source: ExternalIncomeSource, id: string): Row | undefined {
  if (!hasExternalIncomeSchema(sqlite)) return undefined;
  return sqlite
    .prepare(
      `SELECT x.id,x.${COLUMN[source]} source_id,x.amount_minor,x.currency,x.invoice_date,x.reference,
              x.batch_id,x.batch_total_minor,x.version,x.updated_at,NULL updated_by_name
         FROM external_invoice_income x WHERE x.${COLUMN[source]}=?`,
    )
    .get(id) as Row | undefined;
}

const snapshot = (row: Row | undefined) =>
  row
    ? {
        amountMinor: String(row.amount_minor),
        currency: row.currency,
        invoiceDate: row.invoice_date,
        reference: row.reference,
        batchTotalMinor: row.batch_total_minor === null ? null : String(row.batch_total_minor),
        version: Number(row.version),
      }
    : null;

export type ExternalIncomeAuditContext = Readonly<{
  projectId: string;
  workerId: string | null;
  reason: string;
  extra?: Record<string, unknown>;
}>;

/**
 * Inside an open transaction: saves (insert or replace) the amount of one source and writes
 * the audit event. `expectedVersion` (the amount's own version) guards an edit; null skips
 * the check (first save together with the mark).
 */
export function saveExternalIncome(
  sqlite: DatabaseSync,
  principal: Principal,
  source: ExternalIncomeSource,
  sourceId: string,
  value: CleanExternalIncome,
  context: ExternalIncomeAuditContext & {
    expectedVersion?: number | null;
    batch?: { batchId: string; totalMinor: bigint } | null;
  },
): ExternalIncome {
  if (!hasExternalIncomeSchema(sqlite)) throw new ConflictError(EXTERNAL_INCOME_SCHEMA_MISSING_MESSAGE);
  const before = rowOf(sqlite, source, sourceId);
  if (
    context.expectedVersion !== undefined &&
    context.expectedVersion !== null &&
    (before?.version ?? 0) !== context.expectedVersion
  )
    throw new ConflictError('This amount changed. Reload before continuing.');
  const timestamp = new Date().toISOString();
  const batchId = context.batch?.batchId ?? null;
  const batchTotal = context.batch ? context.batch.totalMinor : null;
  if (before)
    sqlite
      .prepare(
        `UPDATE external_invoice_income SET amount_minor=?,currency=?,invoice_date=?,reference=?,
            batch_id=?,batch_total_minor=?,version=version+1,updated_by=?,updated_at=?
          WHERE id=? AND version=?`,
      )
      .run(
        value.amountMinor,
        value.currency,
        value.invoiceDate,
        value.reference,
        batchId,
        batchTotal,
        principal.userId,
        timestamp,
        before.id,
        before.version,
      );
  else
    sqlite
      .prepare(
        `INSERT INTO external_invoice_income(id,${COLUMN[source]},amount_minor,currency,invoice_date,
            reference,batch_id,batch_total_minor,version,created_by,created_at,updated_by,updated_at)
         VALUES(?,?,?,?,?,?,?,?,1,?,?,?,?)`,
      )
      .run(
        newId(),
        sourceId,
        value.amountMinor,
        value.currency,
        value.invoiceDate,
        value.reference,
        batchId,
        batchTotal,
        principal.userId,
        timestamp,
        principal.userId,
        timestamp,
      );
  const after = rowOf(sqlite, source, sourceId)!;
  recordAuditEvent(sqlite, principal, AUDIT_ACTION[source], ENTITY[source], sourceId, {
    projectId: context.projectId,
    workerId: context.workerId,
    reason: context.reason,
    actorRole: principal.role,
    amount: `${formatMinorPlain(value.amountMinor, value.currency)} ${value.currency}`,
    before: snapshot(before),
    after: snapshot(after),
    ...(context.extra ?? {}),
  });
  return toIncome({ ...after, updated_by_name: null });
}

/**
 * Inside an open transaction: removes the amount of one source (the undo, a reopen, a delete
 * or "Remove the amount") with an audit event. False when there was none or no table.
 */
export function removeExternalIncome(
  sqlite: DatabaseSync,
  principal: Principal,
  source: ExternalIncomeSource,
  sourceId: string,
  context: ExternalIncomeAuditContext & { expectedVersion?: number | null },
): boolean {
  const before = rowOf(sqlite, source, sourceId);
  if (!before) {
    if (context.expectedVersion !== undefined && context.expectedVersion !== null)
      throw new ConflictError('This amount changed. Reload before continuing.');
    return false;
  }
  if (
    context.expectedVersion !== undefined &&
    context.expectedVersion !== null &&
    before.version !== context.expectedVersion
  )
    throw new ConflictError('This amount changed. Reload before continuing.');
  sqlite.prepare('DELETE FROM external_invoice_income WHERE id=?').run(before.id);
  recordAuditEvent(sqlite, principal, AUDIT_ACTION[source], ENTITY[source], sourceId, {
    projectId: context.projectId,
    workerId: context.workerId,
    reason: context.reason,
    actorRole: principal.role,
    removed: true,
    before: snapshot(before),
    after: null,
    ...(context.extra ?? {}),
  });
  return true;
}

/**
 * One total split over several entries by their minutes (largest remainder, ties in the given
 * order), so the parts always add up to the total exactly.
 */
export function splitByMinutes(
  totalMinor: bigint,
  items: ReadonlyArray<{ id: string; minutes: number }>,
): Map<string, bigint> {
  const out = new Map<string, bigint>();
  if (!items.length) return out;
  const weights = items.map((item) => BigInt(Math.max(0, Math.trunc(item.minutes))));
  let sum = weights.reduce((total, weight) => total + weight, 0n);
  const even = sum === 0n;
  if (even) sum = BigInt(items.length);
  const parts = items.map((item, index) => {
    const weight = even ? 1n : weights[index]!;
    const exact = totalMinor * weight;
    return { id: item.id, index, base: exact / sum, remainder: exact % sum };
  });
  let left = totalMinor - parts.reduce((total, part) => total + part.base, 0n);
  const order = [...parts].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  );
  for (const part of order) {
    if (left <= 0n) break;
    part.base += 1n;
    left -= 1n;
  }
  for (const part of parts) out.set(part.id, part.base);
  return out;
}
