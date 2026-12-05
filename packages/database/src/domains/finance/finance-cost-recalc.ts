/**
 * "Recalculate cost with today's rules" (plan 08 section 6.5, open point 25).
 *
 * Invoices issued before R4 keep the cost frozen with the old rule (hours at the cost per hour
 * of that day, no per diem or allowances). This action lets the owner or finance price the
 * cost of such an invoice again with today's engine rules (worker pay with rounding, worker
 * extras, refunds, company-paid expenses, optional overhead) and keep it as a NEW cost
 * revision:
 *
 * - append-only: the new rows of finance_internal_cost_snapshot carry `cost_revision` =
 *   current + 1; the old rows stay (the 0020 per-source rows of an old-rule invoice count as
 *   revision 1, so the first recalculation is revision 2);
 * - internal only: the invoice, its lines, its number, its income, its issued snapshot and
 *   its PDF are never read for writing or touched;
 * - audited as `invoice.cost_recalculated` (registered by migration 0105) with before / after
 *   totals, the reason and the actor role;
 * - idempotent per request key (the key and a hash of the request are kept in the audit row;
 *   the same key with the same request answers the first result, with another request 409).
 *
 * Who: owner_admin and finance_admin, but not a back office whose "sees worker pay" switch
 * is off (cost and profit follow pay, R5). Only invoices issued before R4 qualify: an
 * invoice frozen by the R4 issue (revision 1 rows of its own) already holds today's rules.
 * Without the R4 schema the preview says so and the write answers 409.
 */
import type { DatabaseSync } from 'node:sqlite';
import { canSeeProfit, type Principal } from '@ja/domain';
import { canonicalJson, sha256 } from '../../core/canonical-json.ts';
import { assertActiveAccount, assertLiveSession } from '../../core/authorization.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';
import { V3Repository } from '../../v3-repository.ts';
import { marginBps, snapshotKindOf, type EconomicLine } from './economic-lines.ts';
import { freezeInvoiceCostLines, invoiceCostLines } from './finance-cost-freeze.ts';
import { ISSUED_INVOICE_STATES } from './finance-engine.ts';
import { R4_SCHEMA_MISSING_MESSAGE, hasR4CostSnapshotSchema } from './finance-engine-schema.ts';

export const COST_RECALC_AUDIT_ACTION = 'invoice.cost_recalculated';
/** At most this many invoices in one bulk preview or recalculation. */
export const COST_RECALC_BULK_LIMIT = 50;

/** Snapshot kinds the invoice ledger counts as direct cost (masterLedger, plan 08 6.4). */
const LEDGER_COST_KINDS: ReadonlySet<string> = new Set([
  'pay',
  'pay_rounding',
  'extra_worker',
  'refund',
  'company_expense',
  'supplier_bill',
]);

export type CostRecalcBlock =
  /** Draft, approved, cancelled or credited: only a live issued invoice has a frozen cost. */
  | 'not_issued'
  /** Frozen by the R4 issue: its cost already follows today's rules. */
  | 'frozen_at_issue'
  /** No hours or expenses on the invoice (a credit note, milestones only). */
  | 'no_records'
  /** The R4 database update is missing. */
  | 'schema';

export type CostRecalcSide = Readonly<{
  /** 1 = frozen at issue (old rule or R4); higher = after a recalculation. */
  costRevision: number;
  costBasis: 'old_rule' | 'pay';
  /** Direct cost as the ledger counts it; null when some lines are missing (not complete). */
  costMinor: string | null;
  knownCostMinor: string;
  complete: boolean;
  profitMinor: string | null;
  marginBps: string | null;
}>;

export type CostRecalcPreview = Readonly<{
  invoiceId: string;
  invoiceNumber: string | null;
  projectId: string;
  currency: string;
  /** The invoiced amount without tax. Never changed by a recalculation. */
  incomeMinor: string;
  eligible: boolean;
  block: CostRecalcBlock | null;
  current: CostRecalcSide | null;
  /** The cost with today's rules; null when the invoice does not qualify. */
  recalculated:
    | (CostRecalcSide & {
        /** Overhead per hour of the lines (shown apart, not in the ledger cost). */
        overheadMinor: string;
        /** Hour lines of people with no pay set (counted at 0). */
        noPayCount: number;
        /** Lines in another currency with no ECB rate (left out, so not complete). */
        unconvertedCount: number;
        lineCount: number;
      })
    | null;
  /** Earlier recalculations, newest first ("See the previous figure"). */
  history: CostRecalcHistoryEntry[];
}>;

export type CostRecalcHistoryEntry = Readonly<{
  at: string;
  costRevision: number;
  beforeCostMinor: string | null;
  afterCostMinor: string | null;
  beforeBasis: string | null;
  reason: string | null;
  actorRole: string | null;
}>;

export type CostRecalcResult = Readonly<{
  invoiceId: string;
  invoiceNumber: string | null;
  /** True when the same request key had already done this (nothing new was written). */
  replayed: boolean;
  costRevision: number;
  recalculatedAt: string;
  before: CostRecalcSide;
  after: CostRecalcSide;
}>;

export type CostRecalcInput = Readonly<{
  invoiceId: string;
  reason: string;
  /** Idempotency key chosen by the client for this click (8-120 safe characters). */
  requestKey: string;
  /** The revision the preview showed; a different current revision answers 409. */
  expectedRevision?: number;
}>;

export type CostRecalcBulkInput = Readonly<{
  invoiceIds: readonly string[];
  reason: string;
  requestKey: string;
}>;

export type CostRecalcBulkResult = Readonly<{
  results: CostRecalcResult[];
  skipped: Array<{ invoiceId: string; invoiceNumber: string | null; block: CostRecalcBlock | 'not_found' }>;
}>;

type InvoiceRow = {
  id: string;
  invoice_number: string | null;
  project_id: string;
  currency: string;
  state: string;
  subtotal_minor: string;
  legal_entity_revision_id: string | null;
};

const REQUEST_KEY = /^[A-Za-z0-9][A-Za-z0-9:_.-]{7,119}$/u;
const INVOICE_ID = /^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u;

/** Owner and finance; a back office only with "sees worker pay" on. */
export function canRecalculateInvoiceCost(
  principal: Pick<Principal, 'role'> & Partial<Pick<Principal, 'backOffice'>>,
): boolean {
  return ['owner_admin', 'finance_admin'].includes(principal.role) && canSeeProfit(principal);
}

function assertAllowed(sqlite: DatabaseSync, principal: Principal): void {
  if (!canRecalculateInvoiceCost(principal)) throw new AccessDeniedError('Owner or finance access required');
  assertActiveAccount(sqlite, principal, AccessDeniedError);
}

function invoiceRow(sqlite: DatabaseSync, invoiceId: string): InvoiceRow | undefined {
  return sqlite
    .prepare(
      `SELECT id,invoice_number,project_id,currency,state,CAST(subtotal_minor AS TEXT) subtotal_minor,
              legal_entity_revision_id
         FROM invoice WHERE id=?`,
    )
    .get(invoiceId) as InvoiceRow | undefined;
}

function hasRecords(sqlite: DatabaseSync, invoiceId: string): boolean {
  return Boolean(
    sqlite
      .prepare(
        "SELECT 1 present FROM invoice_source WHERE invoice_id=? AND source_type IN ('time','expense') LIMIT 1",
      )
      .get(invoiceId),
  );
}

/** Highest R4 cost revision of the invoice and whether it has its own revision 1 (R4 issue). */
function revisions(sqlite: DatabaseSync, invoiceId: string): { max: number | null; issuedR4: boolean } {
  const row = sqlite
    .prepare(
      `SELECT MAX(cost_revision) max_revision,
              MAX(CASE WHEN cost_revision=1 THEN 1 ELSE 0 END) issued_r4
         FROM finance_internal_cost_snapshot WHERE invoice_id=?`,
    )
    .get(invoiceId) as { max_revision: number | null; issued_r4: number | null };
  return { max: row.max_revision, issuedR4: row.issued_r4 === 1 };
}

function blockOf(sqlite: DatabaseSync, invoice: InvoiceRow): CostRecalcBlock | null {
  if (!ISSUED_INVOICE_STATES.has(invoice.state)) return 'not_issued';
  if (!hasR4CostSnapshotSchema(sqlite)) return 'schema';
  if (!hasRecords(sqlite, invoice.id)) return 'no_records';
  if (revisions(sqlite, invoice.id).issuedR4) return 'frozen_at_issue';
  return null;
}

function side(
  income: bigint,
  revision: number,
  basis: 'old_rule' | 'pay',
  known: bigint,
  complete: boolean,
): CostRecalcSide {
  const profit = income - known;
  const margin = marginBps(profit, income);
  return {
    costRevision: revision,
    costBasis: basis,
    costMinor: complete ? known.toString() : null,
    knownCostMinor: known.toString(),
    complete,
    profitMinor: complete ? profit.toString() : null,
    marginBps: complete && margin !== null && income >= 0n ? margin.toString() : null,
  };
}

/** The figures the invoice lists show today (the masterLedger row of the invoice). */
function currentSide(sqlite: DatabaseSync, principal: Principal, invoice: InvoiceRow): CostRecalcSide {
  const ledger = (
    new V3Repository(sqlite).masterLedger(principal, { projectId: invoice.project_id }) as Array<
      Record<string, unknown>
    >
  ).find((row) => row.invoiceId === invoice.id);
  const income = BigInt(invoice.subtotal_minor);
  if (!ledger) return side(income, revisions(sqlite, invoice.id).max ?? 1, 'old_rule', 0n, false);
  const revision = typeof ledger.costRevision === 'number' ? ledger.costRevision : 1;
  const basis = ledger.costBasis === 'pay' ? 'pay' : 'old_rule';
  return side(
    income,
    revision,
    basis,
    BigInt(String(ledger.directCostKnownMinor ?? '0')),
    ledger.directCostComplete === true,
  );
}

function recalculatedLines(sqlite: DatabaseSync, invoiceId: string): EconomicLine[] {
  return invoiceCostLines(sqlite, invoiceId, { recalculate: true });
}

function recalculatedSide(
  invoice: InvoiceRow,
  revision: number,
  lines: readonly EconomicLine[],
): NonNullable<CostRecalcPreview['recalculated']> {
  let known = 0n;
  let overhead = 0n;
  let unconvertedCount = 0;
  const noPay = new Set<string>();
  for (const line of lines) {
    const kind = snapshotKindOf(line);
    if (!kind) continue;
    if (line.flags.includes('no_pay_set')) noPay.add(line.source.id);
    if (line.convertedMinor === null) {
      if (LEDGER_COST_KINDS.has(kind)) unconvertedCount += 1;
      continue;
    }
    if (kind === 'overhead') overhead += BigInt(line.convertedMinor);
    else if (LEDGER_COST_KINDS.has(kind)) known += BigInt(line.convertedMinor);
  }
  return {
    ...side(BigInt(invoice.subtotal_minor), revision, 'pay', known, unconvertedCount === 0),
    overheadMinor: overhead.toString(),
    noPayCount: noPay.size,
    unconvertedCount,
    lineCount: lines.length,
  };
}

/** Earlier recalculations of one invoice, newest first, from the audit rows. */
export function invoiceCostRecalcHistory(sqlite: DatabaseSync, invoiceId: string): CostRecalcHistoryEntry[] {
  const rows = sqlite
    .prepare(
      `SELECT occurred_at,metadata_json FROM audit_event
        WHERE action=? AND entity_type='invoice' AND entity_id=?
        ORDER BY occurred_at DESC,rowid DESC LIMIT 20`,
    )
    .all(COST_RECALC_AUDIT_ACTION, invoiceId) as Array<{ occurred_at: string; metadata_json: string | null }>;
  return rows.map((row) => {
    let meta: Record<string, unknown> = {};
    try {
      meta = JSON.parse(row.metadata_json ?? '{}') as Record<string, unknown>;
    } catch {
      meta = {};
    }
    const before = (meta.before ?? {}) as Record<string, unknown>;
    const after = (meta.after ?? {}) as Record<string, unknown>;
    const text = (value: unknown) => (value === null || value === undefined ? null : String(value));
    return {
      at: text(meta.recalculatedAt) ?? row.occurred_at,
      costRevision: Number(after.costRevision ?? 0),
      beforeCostMinor: text(before.costMinor),
      afterCostMinor: text(after.costMinor),
      beforeBasis: text(before.costBasis),
      reason: text(meta.reason),
      actorRole: text(meta.actorRole),
    };
  });
}

function previewOf(sqlite: DatabaseSync, principal: Principal, invoice: InvoiceRow): CostRecalcPreview {
  const block = blockOf(sqlite, invoice);
  const base = {
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoice_number,
    projectId: invoice.project_id,
    currency: invoice.currency,
    incomeMinor: invoice.subtotal_minor,
    history: hasR4CostSnapshotSchema(sqlite) ? invoiceCostRecalcHistory(sqlite, invoice.id) : [],
  };
  if (block === 'not_issued' || block === 'schema')
    return { ...base, eligible: false, block, current: null, recalculated: null };
  const current = currentSide(sqlite, principal, invoice);
  if (block) return { ...base, eligible: false, block, current, recalculated: null };
  const lines = recalculatedLines(sqlite, invoice.id);
  if (!lines.some((line) => snapshotKindOf(line) !== null))
    return { ...base, eligible: false, block: 'no_records', current, recalculated: null };
  return {
    ...base,
    eligible: true,
    block: null,
    current,
    recalculated: recalculatedSide(invoice, current.costRevision + 1, lines),
  };
}

/** Old and new cost / profit / margin of one invoice. Reads only. */
export function previewInvoiceCostRecalc(
  sqlite: DatabaseSync,
  principal: Principal,
  invoiceId: string,
): CostRecalcPreview {
  assertAllowed(sqlite, principal);
  if (!INVOICE_ID.test(invoiceId)) throw new ValidationError('Invalid invoice');
  const invoice = invoiceRow(sqlite, invoiceId);
  if (!invoice) throw new ValidationError('Invoice not found');
  return previewOf(sqlite, principal, invoice);
}

/** The preview of several invoices (bulk option of the invoice list). Unknown ids are left out. */
export function previewInvoiceCostRecalcBulk(
  sqlite: DatabaseSync,
  principal: Principal,
  invoiceIds: readonly string[],
): CostRecalcPreview[] {
  assertAllowed(sqlite, principal);
  const ids = uniqueIds(invoiceIds);
  return ids
    .map((id) => invoiceRow(sqlite, id))
    .filter((invoice): invoice is InvoiceRow => Boolean(invoice))
    .map((invoice) => previewOf(sqlite, principal, invoice));
}

function uniqueIds(invoiceIds: readonly string[]): string[] {
  const ids = [...new Set(invoiceIds)];
  if (ids.length === 0) throw new ValidationError('Choose at least one invoice');
  if (ids.length > COST_RECALC_BULK_LIMIT)
    throw new ValidationError(`Choose ${COST_RECALC_BULK_LIMIT} invoices or fewer`);
  if (ids.some((id) => typeof id !== 'string' || !INVOICE_ID.test(id))) throw new ValidationError('Invalid invoice');
  return ids;
}

function cleanReason(reason: unknown): string {
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (!text) throw new ValidationError('Write why you recalculate the cost');
  if (text.length > 500) throw new ValidationError('The reason is too long (500 characters at most)');
  return text;
}

function sideFromAudit(value: unknown): CostRecalcSide {
  const row = (value ?? {}) as Record<string, unknown>;
  const text = (item: unknown) => (item === null || item === undefined ? null : String(item));
  return {
    costRevision: Number(row.costRevision ?? 0),
    costBasis: row.costBasis === 'pay' ? 'pay' : 'old_rule',
    costMinor: text(row.costMinor),
    knownCostMinor: text(row.knownCostMinor) ?? '0',
    complete: row.complete === true,
    profitMinor: text(row.profitMinor),
    marginBps: text(row.marginBps),
  };
}

/** The audit row an earlier call with this request key wrote, if any. */
function earlier(
  sqlite: DatabaseSync,
  invoiceId: string,
  requestKey: string,
): Record<string, unknown> | null {
  const row = sqlite
    .prepare(
      `SELECT metadata_json FROM audit_event
        WHERE action=? AND entity_type='invoice' AND entity_id=?
          AND json_extract(metadata_json,'$.requestKey')=?
        ORDER BY rowid DESC LIMIT 1`,
    )
    .get(COST_RECALC_AUDIT_ACTION, invoiceId, requestKey) as { metadata_json: string | null } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.metadata_json ?? '{}') as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Writes one recalculation inside the caller's transaction. */
function recalculateOne(
  sqlite: DatabaseSync,
  principal: Principal,
  input: Readonly<{ invoiceId: string; reason: string; requestKey: string; expectedRevision?: number }>,
): CostRecalcResult {
  const payloadHash = sha256(canonicalJson({ invoiceId: input.invoiceId, reason: input.reason }));
  const invoice = invoiceRow(sqlite, input.invoiceId);
  if (!invoice) throw new ValidationError('Invoice not found');
  const replay = earlier(sqlite, invoice.id, input.requestKey);
  if (replay) {
    if (replay.payloadHash !== payloadHash)
      throw new ConflictError('This request was already used for another change. Reload and try again.');
    const after = sideFromAudit(replay.after);
    return {
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoice_number,
      replayed: true,
      costRevision: after.costRevision,
      recalculatedAt: String(replay.recalculatedAt ?? ''),
      before: sideFromAudit(replay.before),
      after,
    };
  }
  const block = blockOf(sqlite, invoice);
  if (block === 'schema') throw new ConflictError(R4_SCHEMA_MISSING_MESSAGE);
  if (block === 'not_issued') throw new ConflictError('Only an issued invoice has a frozen cost.');
  if (block === 'no_records') throw new ConflictError('This invoice has no hours or expenses to recalculate.');
  if (block === 'frozen_at_issue')
    throw new ConflictError('This invoice was issued with today\'s rules. Its cost needs no recalculation.');
  const before = currentSide(sqlite, principal, invoice);
  if (input.expectedRevision !== undefined && input.expectedRevision !== before.costRevision)
    throw new ConflictError('The cost of this invoice changed. Look at the new figures and try again.');
  const revision = before.costRevision + 1;
  const lines = recalculatedLines(sqlite, invoice.id);
  if (!lines.some((line) => snapshotKindOf(line) !== null))
    throw new ConflictError('This invoice has no hours or expenses to recalculate.');
  const after = recalculatedSide(invoice, revision, lines);
  const recalculatedAt = new Date().toISOString();
  freezeInvoiceCostLines(sqlite, {
    invoiceId: invoice.id,
    legalEntityRevisionId: invoice.legal_entity_revision_id,
    createdAt: recalculatedAt,
    revision,
    lines,
  });
  const { overheadMinor, noPayCount, unconvertedCount, lineCount, ...afterSide } = after;
  recordAuditEvent(sqlite, principal, COST_RECALC_AUDIT_ACTION, 'invoice', invoice.id, {
    projectId: invoice.project_id,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoice_number,
    currency: invoice.currency,
    incomeMinor: invoice.subtotal_minor,
    before,
    after: afterSide,
    overheadMinor,
    noPayCount,
    unconvertedCount,
    lineCount,
    reason: input.reason,
    actorRole: principal.role,
    requestKey: input.requestKey,
    payloadHash,
    recalculatedAt,
    ...(principal.correlationId ? { correlationId: principal.correlationId } : {}),
  });
  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoice_number,
    replayed: false,
    costRevision: revision,
    recalculatedAt,
    before,
    after: afterSide,
  };
}

/**
 * Writes a new cost revision of one invoice with today's rules. Never touches the invoice,
 * its lines, its snapshot or its PDF.
 */
export function recalculateInvoiceCost(
  sqlite: DatabaseSync,
  principal: Principal,
  input: CostRecalcInput,
): CostRecalcResult {
  assertAllowed(sqlite, principal);
  assertLiveSession(sqlite, principal, AccessDeniedError);
  if (typeof input.invoiceId !== 'string' || !INVOICE_ID.test(input.invoiceId))
    throw new ValidationError('Invalid invoice');
  if (typeof input.requestKey !== 'string' || !REQUEST_KEY.test(input.requestKey))
    throw new ValidationError('Reload the invoice and try again.');
  if (
    input.expectedRevision !== undefined &&
    (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1)
  )
    throw new ValidationError('Reload the invoice and try again.');
  const reason = cleanReason(input.reason);
  return runImmediateTransaction(sqlite, 'finance-cost-recalc', () =>
    recalculateOne(sqlite, principal, {
      invoiceId: input.invoiceId,
      reason,
      requestKey: input.requestKey,
      ...(input.expectedRevision !== undefined ? { expectedRevision: input.expectedRevision } : {}),
    }),
  );
}

/**
 * Bulk option of the invoice list: recalculates every selected invoice that qualifies, in
 * one transaction (all or nothing), and lists the others as skipped. Each invoice keeps its
 * own idempotency key (`<requestKey>:<n>` by position in the sorted selection).
 */
export function recalculateInvoiceCostBulk(
  sqlite: DatabaseSync,
  principal: Principal,
  input: CostRecalcBulkInput,
): CostRecalcBulkResult {
  assertAllowed(sqlite, principal);
  assertLiveSession(sqlite, principal, AccessDeniedError);
  const ids = uniqueIds(input.invoiceIds).sort();
  if (typeof input.requestKey !== 'string' || !REQUEST_KEY.test(input.requestKey) || input.requestKey.length > 110)
    throw new ValidationError('Reload the list and try again.');
  const reason = cleanReason(input.reason);
  if (!hasR4CostSnapshotSchema(sqlite)) throw new ConflictError(R4_SCHEMA_MISSING_MESSAGE);
  return runImmediateTransaction(sqlite, 'finance-cost-recalc', () => {
    const results: CostRecalcResult[] = [];
    const skipped: CostRecalcBulkResult['skipped'] = [];
    ids.forEach((invoiceId, index) => {
      const requestKey = `${input.requestKey}:${index + 1}`;
      const invoice = invoiceRow(sqlite, invoiceId);
      if (!invoice) {
        skipped.push({ invoiceId, invoiceNumber: null, block: 'not_found' });
        return;
      }
      const block = earlier(sqlite, invoiceId, requestKey) ? null : blockOf(sqlite, invoice);
      if (block) {
        skipped.push({ invoiceId, invoiceNumber: invoice.invoice_number, block });
        return;
      }
      results.push(recalculateOne(sqlite, principal, { invoiceId, reason, requestKey }));
    });
    return { results, skipped };
  });
}
