import type { DatabaseSync } from 'node:sqlite';
import { canManageBilling, type Principal } from '@ja/domain';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';
import { V3Repository } from '../../v3-repository.ts';
import { assertActiveAccount, assertLiveSession } from '../../core/authorization.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { currentInvoiceColumnSql, currentInvoiceVersion } from '../billing/invoice-current-version.ts';
import { REVISION_FIELDS, type RevisionField } from '../billing/invoice-revision.ts';
import { invoiceEmailRecipient } from './invoice-email.ts';
import {
  INVOICE_RECIPIENTS_MAX,
  invoiceRecipientsOf,
  invoiceTitleOf,
  normalizeInvoiceTitle,
  type InvoiceRecipients,
} from './invoice-snapshot-presentation.ts';

/**
 * R2 invoice lifecycle for the Owner (plan 04, sections 8, 13 and 14):
 *
 * - draft title / recipients: snapshot-only keys on an unissued draft (audited);
 * - "Cancel and make a new one": the existing void + source release (`voidInvoice`,
 *   `releaseVoidInvoiceSources`) in one transaction, plus the prefill of the replacement.
 *   Nothing is hard-deleted; the cancelled invoice keeps its snapshot, lines, PDF and audit;
 * - list helpers: cancelled (void) invoices hidden by default, replacement links.
 *
 * "Fix this invoice" is `correctIssuedInvoice` (invoice-revision.ts) and "Delete for good" is
 * the Owner purge / draft discard (invoice-delete-for-good.ts); neither is duplicated here.
 */

type Row = Record<string, unknown>;

/** Fields "Fix this invoice" accepts (the correction fields, title included), for API schemas. */
export const REVISION_FIELDS_FOR_FIX = REVISION_FIELDS as unknown as readonly [RevisionField, ...RevisionField[]];

const COLLECTIBLE = ['issued', 'sent', 'partially_paid', 'paid', 'overdue'] as const;
/** States shown as "Cancelled" and hidden from lists unless asked for. */
export const CANCELLED_INVOICE_STATES = ['void', 'cancelled'] as const;
export const CANCEL_REASON_DEFAULT = 'Replaced by a new invoice';

export type InvoiceLifecycleBlockCode = 'HAS_PAYMENTS' | 'HAS_CREDIT_NOTE' | 'CHANGED' | 'NOT_ISSUED';

export type InvoiceLifecycleFix = Readonly<{ label: string; href: string }>;

/** A refusal with a stable code and the button that fixes it (409 in the API). */
export class InvoiceLifecycleBlockedError extends ConflictError {
  constructor(
    readonly code: InvoiceLifecycleBlockCode,
    message: string,
    readonly fix: InvoiceLifecycleFix | null,
  ) {
    super(message);
  }
}

function authorizeFinance(sqlite: DatabaseSync, principal: Principal) {
  assertActiveAccount(sqlite, principal, AccessDeniedError);
  const user = sqlite.prepare('SELECT role,status FROM user WHERE id=?').get(principal.userId) as
    | { role: string; status: string }
    | undefined;
  if (
    !canManageBilling(principal) ||
    !user ||
    user.status !== 'active' ||
    user.role !== principal.role ||
    (user.role !== 'owner_admin' && user.role !== 'finance_admin')
  )
    throw new AccessDeniedError('Owner or Finance role required');
  assertLiveSession(sqlite, principal, AccessDeniedError);
}

const objectOf = (value: unknown): Row => {
  if (typeof value === 'string') {
    try {
      return objectOf(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};
};

function recipientList(value: unknown, label: 'to' | 'cc'): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ValidationError(`Recipients (${label}) must be a list`);
  const seen = new Set<string>();
  for (const item of value) seen.add(invoiceEmailRecipient(item));
  if (seen.size > INVOICE_RECIPIENTS_MAX)
    throw new ValidationError(`Use at most ${INVOICE_RECIPIENTS_MAX} addresses in ${label === 'to' ? 'Send to' : 'Copy to'}.`);
  return [...seen];
}

/** Validates and normalizes `{ to, cc }`: 0..5 each, valid addresses, no address twice. */
export function normalizeInvoiceRecipients(value: unknown): InvoiceRecipients | null {
  if (value === null || value === undefined) return null;
  const object = objectOf(value);
  const to = recipientList(object.to, 'to');
  const cc = recipientList(object.cc, 'cc').filter((address) => !to.includes(address));
  return to.length || cc.length ? { to, cc } : null;
}

// ---------------------------------------------------------------------------------------------
// Draft title and recipients (snapshot only)
// ---------------------------------------------------------------------------------------------

export type DraftPresentationInput = Readonly<{
  expectedVersion: number;
  /** undefined = unchanged; null or '' = remove the title. */
  title?: string | null;
  /** undefined = unchanged; null = remove. */
  recipients?: { to?: string[]; cc?: string[] } | null;
}>;

/**
 * Title and recipients of an unissued draft. Snapshot only: no source record changes, the
 * calculation fingerprint and the amounts stay as they are. Audited with before/after.
 */
export function setInvoiceDraftPresentation(
  sqlite: DatabaseSync,
  principal: Principal,
  invoiceId: string,
  input: DraftPresentationInput,
) {
  authorizeFinance(sqlite, principal);
  if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1)
    throw new ValidationError('Reload the invoice and try again.');
  let title: string | null | undefined;
  if (input.title !== undefined) {
    const normalized = normalizeInvoiceTitle(input.title);
    if (!normalized.ok)
      throw new ValidationError(
        normalized.problem === 'too_long'
          ? 'Use 120 characters or fewer.'
          : 'The title must be one line of text.',
      );
    title = normalized.title;
  }
  const recipients = input.recipients === undefined ? undefined : normalizeInvoiceRecipients(input.recipients);
  return runImmediateTransaction(sqlite, 'invoice-draft-presentation', () => {
    authorizeFinance(sqlite, principal);
    const invoice = sqlite
      .prepare(
        'SELECT id,project_id,state,version,snapshot_json,invoice_number,issued_at FROM invoice WHERE id=?',
      )
      .get(invoiceId) as Row | undefined;
    if (!invoice) throw new ValidationError('Invoice not found');
    if (invoice.state !== 'draft' || invoice.invoice_number != null || invoice.issued_at != null)
      throw new ConflictError(
        'Only an unissued draft can change its title here. On an issued invoice use "Fix this invoice".',
      );
    if (
      sqlite
        .prepare("SELECT 1 FROM localized_pdf_variant WHERE owner_type='invoice' AND owner_id=? LIMIT 1")
        .get(invoiceId)
    )
      throw new ConflictError('This draft has a sealed PDF artifact. Create a replacement draft before editing.');
    if (Number(invoice.version) !== input.expectedVersion)
      throw new InvoiceLifecycleBlockedError(
        'CHANGED',
        'This invoice changed in another session. Refresh the page before saving again.',
        null,
      );
    const before = objectOf(invoice.snapshot_json);
    const after: Row = { ...before };
    const beforeTitle = invoiceTitleOf(before);
    const beforeRecipients = invoiceRecipientsOf(before);
    if (title !== undefined) {
      if (title) after.invoiceTitle = title;
      else delete after.invoiceTitle;
    }
    if (recipients !== undefined) {
      if (recipients) after.recipients = { to: [...recipients.to], cc: [...recipients.cc] };
      else delete after.recipients;
    }
    const afterTitle = invoiceTitleOf(after);
    const afterRecipients = invoiceRecipientsOf(after);
    const changed =
      beforeTitle !== afterTitle || JSON.stringify(beforeRecipients) !== JSON.stringify(afterRecipients);
    if (!changed)
      return { id: invoiceId, version: input.expectedVersion, title: afterTitle, recipients: afterRecipients, changed: false };
    const updated = sqlite
      .prepare(
        "UPDATE invoice SET snapshot_json=?,updated_at=?,version=version+1 WHERE id=? AND version=? AND state='draft' AND invoice_number IS NULL AND issued_at IS NULL",
      )
      .run(JSON.stringify(after), new Date().toISOString(), invoiceId, input.expectedVersion);
    if (updated.changes !== 1) throw new ConflictError('Invoice changed. Reload before saving.');
    const fields = [
      ...(beforeTitle !== afterTitle ? ['invoiceTitle'] : []),
      ...(JSON.stringify(beforeRecipients) !== JSON.stringify(afterRecipients) ? ['recipients'] : []),
    ];
    recordAuditEvent(sqlite, principal, 'invoice.draft_details_update', 'invoice', invoiceId, {
      projectId: invoice.project_id,
      field: fields.join(','),
      expectedVersion: input.expectedVersion,
      resultingVersion: input.expectedVersion + 1,
      before: { invoiceTitle: beforeTitle, recipients: beforeRecipients },
      after: { invoiceTitle: afterTitle, recipients: afterRecipients },
    });
    return {
      id: invoiceId,
      version: input.expectedVersion + 1,
      title: afterTitle,
      recipients: afterRecipients,
      changed: true,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Cancel and make a new one
// ---------------------------------------------------------------------------------------------

export type CancelReleaseCounts = Readonly<{
  time: number;
  expense: number;
  milestone: number;
  /** Per diem / allowance days billed on this invoice (free again once it is void). */
  extraDays: number;
  /** Monthly allowance months billed on this invoice (free again once it is void). */
  extraMonths: number;
}>;

export type ReplacementPrefill = Readonly<{
  projectId: string;
  periodStart: string | null;
  periodEnd: string | null;
  stream: string;
  billingRuleId: string | null;
  replacesInvoiceId: string;
  prefill: Readonly<{
    lineGrouping: string;
    extrasOn: string;
    title: string | null;
    recipients: InvoiceRecipients;
    /** R3: the office the cancelled invoice was billed to (plan 04 section 13.3); null = none. */
    officeId: string | null;
    purchaseNo: string | null;
  }>;
}>;

export type CancelAndReplaceResult = Readonly<{
  cancelledInvoiceId: string;
  cancelledNumber: string | null;
  reason: string;
  released: CancelReleaseCounts;
  newInvoice: ReplacementPrefill;
  replayed: boolean;
}>;

function invoiceRow(sqlite: DatabaseSync, invoiceId: string) {
  return sqlite
    .prepare(
      `SELECT id,project_id,state,version,stream_type,billing_rule_id,period_start,period_end,
              ${currentInvoiceColumnSql(sqlite, 'i', 'invoice_number')} invoice_number,
              ${currentInvoiceColumnSql(sqlite, 'i', 'revision_number')} revision_number,
              snapshot_json,voided_at FROM invoice i WHERE id=?`,
    )
    .get(invoiceId) as Row | undefined;
}

function bookedCollectionBalance(sqlite: DatabaseSync, invoiceId: string): bigint {
  const sum = (sql: string) =>
    (sqlite.prepare(sql).all(invoiceId) as Array<{ amount: string }>).reduce(
      (total, row) => total + BigInt(row.amount),
      0n,
    );
  // Same rule as voidInvoice: payments minus reversals must be 0.
  return (
    sum('SELECT CAST(amount_minor AS TEXT) amount FROM payment WHERE invoice_id=?') -
    sum('SELECT CAST(amount_minor AS TEXT) amount FROM invoice_payment_reversal_event WHERE invoice_id=?')
  );
}

function liveCreditNote(sqlite: DatabaseSync, invoiceId: string) {
  return sqlite
    .prepare(
      `SELECT a.adjustment_invoice_id id,credit.invoice_number number
         FROM invoice_adjustment a JOIN invoice credit ON credit.id=a.adjustment_invoice_id
        WHERE a.original_invoice_id=? AND a.adjustment_type='credit'
          AND credit.state NOT IN ('void','cancelled','superseded')
        ORDER BY a.created_at LIMIT 1`,
    )
    .get(invoiceId) as { id: string; number: string | null } | undefined;
}

function extrasBilled(sqlite: DatabaseSync, invoiceId: string) {
  const rows = sqlite
    .prepare(
      `SELECT json_extract(line.snapshot_json,'$.extraBasis') basis,COUNT(unit.value) n
         FROM invoice_line line, json_each(line.snapshot_json,'$.extraUnits') unit
        WHERE line.invoice_id=? AND line.source_type='billing_adjustment'
        GROUP BY basis`,
    )
    .all(invoiceId) as Array<{ basis: string | null; n: number }>;
  let days = 0;
  let months = 0;
  for (const row of rows) {
    if (row.basis === 'month') months += Number(row.n);
    else if (row.basis === 'day') days += Number(row.n);
  }
  return { days, months };
}

/** What a cancel would free, read from the live reservations (before the void). */
function liveSourceCounts(sqlite: DatabaseSync, invoiceId: string) {
  const counts = { time: 0, expense: 0, milestone: 0 };
  const seen = new Set<string>();
  for (const row of sqlite
    .prepare(
      "SELECT source_type,source_id FROM invoice_source WHERE invoice_id=? AND source_type IN ('time','expense','milestone')",
    )
    .all(invoiceId) as Array<{ source_type: 'time' | 'expense' | 'milestone'; source_id: string }>)
    seen.add(`${row.source_type}:${row.source_id}`);
  const pointers: Array<['time' | 'expense' | 'milestone', string]> = [
    ['time', 'SELECT id FROM time_entry WHERE invoice_id=?'],
    ['expense', 'SELECT id FROM expense WHERE invoice_id=?'],
    ['milestone', 'SELECT id FROM project_milestone WHERE invoice_id=?'],
  ];
  for (const [type, sql] of pointers)
    for (const row of sqlite.prepare(sql).all(invoiceId) as Array<{ id: string }>)
      seen.add(`${type}:${row.id}`);
  for (const key of seen) counts[key.slice(0, key.indexOf(':')) as keyof typeof counts] += 1;
  return counts;
}

/** What was freed by one void event (from the append-only release archive). */
function releasedByVoidEvent(sqlite: DatabaseSync, voidEventId: string) {
  const counts = { time: 0, expense: 0, milestone: 0 };
  for (const row of sqlite
    .prepare(
      'SELECT source_type,COUNT(DISTINCT source_id) n FROM invoice_void_source_release WHERE void_event_id=? GROUP BY source_type',
    )
    .all(voidEventId) as Array<{ source_type: string; n: number }>)
    if (row.source_type in counts) counts[row.source_type as keyof typeof counts] = Number(row.n);
  return counts;
}

function sentRecipients(sqlite: DatabaseSync, invoiceId: string): string[] {
  const recipients = new Set<string>();
  for (const row of sqlite
    .prepare(
      "SELECT payload_json FROM outbox_event WHERE topic='invoice.email.requested' AND aggregate_id=? ORDER BY created_at",
    )
    .all(invoiceId) as Array<{ payload_json: string }>) {
    const payload = objectOf(row.payload_json);
    if (typeof payload.recipient === 'string') recipients.add(payload.recipient);
  }
  return [...recipients];
}

function replacementPrefill(sqlite: DatabaseSync, invoice: Row): ReplacementPrefill {
  const invoiceId = String(invoice.id);
  const current = currentInvoiceVersion(sqlite, invoiceId);
  const snapshot = objectOf(current?.snapshotJson ?? invoice.snapshot_json);
  const purchase = snapshot.purchaseNo ?? snapshot.purchase_no;
  const placement = snapshot.extrasPlacement;
  const grouping = snapshot.lineGrouping;
  const billTo = objectOf(snapshot.billTo);
  return {
    projectId: String(invoice.project_id),
    periodStart: invoice.period_start == null ? null : String(invoice.period_start),
    periodEnd: invoice.period_end == null ? null : String(invoice.period_end),
    stream: String(invoice.stream_type),
    billingRuleId: invoice.billing_rule_id == null ? null : String(invoice.billing_rule_id),
    replacesInvoiceId: invoiceId,
    // Layout, title, recipients, office and PO only. Amount overrides and days adjustments
    // are never copied: the point of cancelling is to recompute from the corrected records.
    prefill: {
      lineGrouping:
        grouping === 'worker' || grouping === 'detailed' || grouping === 'hour_type' ? grouping : 'worker',
      extrasOn: placement === 'hours' || placement === 'expenses' ? placement : 'setting',
      title: invoiceTitleOf(snapshot),
      recipients: invoiceRecipientsOf(snapshot) ?? { to: [], cc: [] },
      officeId: typeof billTo.officeId === 'string' && billTo.officeId ? billTo.officeId : null,
      purchaseNo: typeof purchase === 'string' && purchase.trim() && purchase !== '—' ? purchase : null,
    },
  };
}

/** Read the cancelled document for either replacement entry point, including a resumed draft. */
export function cancelledInvoiceSettings(
  sqlite: DatabaseSync, principal: Principal, projectId: string, invoiceId: string,
) {
  authorizeFinance(sqlite, principal);
  const invoice = invoiceRow(sqlite, invoiceId);
  if (!invoice || invoice.project_id !== projectId || invoice.state !== 'void') return null;
  const settings = replacementPrefill(sqlite, invoice).prefill;
  const version = currentInvoiceVersion(sqlite, invoiceId);
  const snapshot = objectOf(version?.snapshotJson ?? invoice.snapshot_json);
  return {
    ...settings,
    // Legacy invoices without a frozen choice still follow their project defaults.
    office: 'officeId' in objectOf(snapshot.billTo) ? settings.officeId ?? '' : 'project',
    recipients: snapshot.recipients != null
      ? { to: [...settings.recipients.to], cc: [...settings.recipients.cc] }
      : null,
  };
}

function cancelBlock(sqlite: DatabaseSync, invoice: Row, expectedVersion: number | null, expectedRevision = 1) {
  const invoiceId = String(invoice.id);
  if (!(COLLECTIBLE as readonly string[]).includes(String(invoice.state)) || invoice.voided_at)
    return new InvoiceLifecycleBlockedError(
      'NOT_ISSUED',
      String(invoice.state) === 'void'
        ? 'This invoice is already cancelled.'
        : 'Only an issued invoice can be cancelled. Delete a draft instead.',
      null,
    );
  if (expectedVersion !== null && (Number(invoice.version) !== expectedVersion || Number(invoice.revision_number) !== expectedRevision))
    return new InvoiceLifecycleBlockedError(
      'CHANGED',
      'This invoice changed in another session. Refresh the page and try again.',
      { label: 'Refresh', href: `/app/billing/invoices/${encodeURIComponent(invoiceId)}` },
    );
  if (bookedCollectionBalance(sqlite, invoiceId) !== 0n)
    return new InvoiceLifecycleBlockedError(
      'HAS_PAYMENTS',
      'This invoice has payments. Reverse them first, or use "Fix this invoice".',
      { label: 'Open payments', href: `/app/billing/invoices/${encodeURIComponent(invoiceId)}#payments` },
    );
  const credit = liveCreditNote(sqlite, invoiceId);
  if (credit)
    return new InvoiceLifecycleBlockedError(
      'HAS_CREDIT_NOTE',
      'This invoice has a credit note. Cancel it from the credit note.',
      { label: 'Open credit note', href: `/app/billing/invoices/${encodeURIComponent(credit.id)}` },
    );
  return null;
}

export type CancelPreview = Readonly<{
  invoiceId: string;
  number: string | null;
  version: number;
  revision: number;
  state: string;
  willRelease: CancelReleaseCounts;
  sentTo: string[];
  reasonDefault: string;
  blocked: { code: InvoiceLifecycleBlockCode; message: string; fix: InvoiceLifecycleFix | null } | null;
  newInvoice: ReplacementPrefill;
}>;

/** What the confirm dialog shows: the parts that go back to "ready to invoice" and blocks. */
export function cancelInvoicePreview(sqlite: DatabaseSync, principal: Principal, invoiceId: string): CancelPreview {
  authorizeFinance(sqlite, principal);
  const invoice = invoiceRow(sqlite, invoiceId);
  if (!invoice) throw new ValidationError('Invoice not found');
  const block = cancelBlock(sqlite, invoice, null);
  const extras = extrasBilled(sqlite, invoiceId);
  return {
    invoiceId,
    number: invoice.invoice_number == null ? null : String(invoice.invoice_number),
    version: Number(invoice.version),
    revision: Number(invoice.revision_number),
    state: String(invoice.state),
    willRelease: { ...liveSourceCounts(sqlite, invoiceId), extraDays: extras.days, extraMonths: extras.months },
    sentTo: sentRecipients(sqlite, invoiceId),
    reasonDefault: CANCEL_REASON_DEFAULT,
    blocked: block ? { code: block.code, message: block.message, fix: block.fix } : null,
    newInvoice: replacementPrefill(sqlite, invoice),
  };
}

/**
 * "Cancel and make a new one": one transaction voids the invoice (existing `voidInvoice`,
 * reason and idempotency key, `invoice.void` audit) and frees its sources (existing
 * `releaseVoidInvoiceSources`, archived in `invoice_void_source_release`). Per diem and
 * allowance days free themselves because a void invoice no longer counts as billed.
 *
 * The answer carries the prefill of the replacement. The replacement link is written when
 * the new invoice is created with `replacesInvoiceId` (existing quick-invoice path), so a
 * closed New invoice leaves the old one cancelled and its records free.
 *
 * Only this invoice is cancelled: a companion expenses invoice stays as it is.
 * The same idempotency key returns the same answer without a second void.
 */
export function cancelInvoiceAndPrepareReplacement(
  sqlite: DatabaseSync,
  principal: Principal,
  invoiceId: string,
  input: Readonly<{ expectedVersion: number; expectedRevision?: number; reason?: string; idempotencyKey: string }>,
): CancelAndReplaceResult {
  authorizeFinance(sqlite, principal);
  if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1)
    throw new ValidationError('Reload the invoice and try again.');
  const reason = (input.reason ?? '').trim() || CANCEL_REASON_DEFAULT;
  if (reason.length > 2000) throw new ValidationError('Use a reason of at most 2000 characters.');
  const key = String(input.idempotencyKey ?? '').trim();
  if (key.length < 8 || key.length > 180) throw new ValidationError('A request key is required.');
  const voidKey = `cancel-replace:${key}`;
  return runImmediateTransaction(sqlite, 'invoice-cancel-replace', () => {
    authorizeFinance(sqlite, principal);
    const invoice = invoiceRow(sqlite, invoiceId);
    if (!invoice) throw new ValidationError('Invoice not found');
    const prior = sqlite
      .prepare('SELECT id,invoice_id,event_type,reason FROM invoice_event WHERE idempotency_key=?')
      .get(voidKey) as { id: string; invoice_id: string; event_type: string; reason: string } | undefined;
    let voidEventId: string;
    let replayed = false;
    if (prior) {
      if (prior.invoice_id !== invoiceId || prior.event_type !== 'void' || prior.reason !== reason)
        throw new ConflictError('This request key was already used for another cancellation.');
      voidEventId = prior.id;
      replayed = true;
    } else {
      const block = cancelBlock(sqlite, invoice, input.expectedVersion, input.expectedRevision);
      if (block) throw block;
      // Nested in this transaction (savepoint): void + release + invoice.void audit.
      new V3Repository(sqlite).voidInvoice(principal, invoiceId, reason, voidKey);
      const event = sqlite
        .prepare("SELECT id FROM invoice_event WHERE idempotency_key=? AND event_type='void'")
        .get(voidKey) as { id: string } | undefined;
      if (!event) throw new ConflictError('The invoice could not be cancelled. Nothing was changed.');
      voidEventId = event.id;
    }
    const after = invoiceRow(sqlite, invoiceId)!;
    const extras = extrasBilled(sqlite, invoiceId);
    return {
      cancelledInvoiceId: invoiceId,
      cancelledNumber: after.invoice_number == null ? null : String(after.invoice_number),
      reason,
      released: { ...releasedByVoidEvent(sqlite, voidEventId), extraDays: extras.days, extraMonths: extras.months },
      newInvoice: replacementPrefill(sqlite, after),
      replayed,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Lists: cancelled hidden by default, replacement links
// ---------------------------------------------------------------------------------------------

export type InvoiceReplacementState = Readonly<{
  replaces: { invoiceId: string; number: string | null } | null;
  replacedBy: { invoiceId: string; number: string | null; state: string } | null;
  /** Cancelled and no live replacement yet ("Cancelled, not replaced yet"). */
  pendingReplacement: boolean;
}>;

function replacementTableExists(sqlite: DatabaseSync) {
  return Boolean(
    sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='invoice_replacement_link'").get(),
  );
}

/** "Replaces CP-…-001" / "Replaced by CP-…-002" and the pending line for many invoices. */
export function invoiceReplacementStates(
  sqlite: DatabaseSync,
  invoices: ReadonlyArray<{ id: string; state: string }>,
): Map<string, InvoiceReplacementState> {
  const result = new Map<string, InvoiceReplacementState>();
  const hasTable = replacementTableExists(sqlite);
  const replaces = hasTable
    ? sqlite.prepare(
        `SELECT l.voided_invoice_id id,v.invoice_number number FROM invoice_replacement_link l
           JOIN invoice v ON v.id=l.voided_invoice_id WHERE l.replacement_invoice_id=?`,
      )
    : null;
  const replacedBy = hasTable
    ? sqlite.prepare(
        `SELECT r.id,r.invoice_number number,r.state FROM invoice_replacement_link l
           JOIN invoice r ON r.id=l.replacement_invoice_id
          WHERE l.voided_invoice_id=? ORDER BY CASE WHEN r.state IN ('void','cancelled','superseded') THEN 1 ELSE 0 END,l.created_at DESC
          LIMIT 1`,
      )
    : null;
  for (const invoice of invoices) {
    const from = replaces?.get(invoice.id) as { id: string; number: string | null } | undefined;
    const by = replacedBy?.get(invoice.id) as { id: string; number: string | null; state: string } | undefined;
    const cancelled = (CANCELLED_INVOICE_STATES as readonly string[]).includes(invoice.state);
    result.set(invoice.id, {
      replaces: from ? { invoiceId: from.id, number: from.number } : null,
      replacedBy: by ? { invoiceId: by.id, number: by.number, state: by.state } : null,
      pendingReplacement:
        cancelled && (!by || (CANCELLED_INVOICE_STATES as readonly string[]).includes(by.state) || by.state === 'superseded'),
    });
  }
  return result;
}

export function isCancelledInvoiceState(state: unknown): boolean {
  return (CANCELLED_INVOICE_STATES as readonly string[]).includes(String(state));
}

/** Reads the list query flag: `?cancelled=show` / `?includeCancelled=1|true`. Default hidden. */
export function includeCancelledFromQuery(params: URLSearchParams): boolean {
  const cancelled = params.get('cancelled');
  const include = params.get('includeCancelled');
  return cancelled === 'show' || cancelled === '1' || include === '1' || include === 'true';
}

/**
 * Cancelled invoices are hidden by default in every list; "Show cancelled" brings them back.
 * `cancelledCount` feeds the chip. Totals are not computed here (finance excludes void).
 */
export function filterInvoicesForList<T extends { state?: unknown }>(
  rows: readonly T[],
  options: Readonly<{ includeCancelled?: boolean }> = {},
): { rows: T[]; cancelledCount: number } {
  const cancelledCount = rows.filter((row) => isCancelledInvoiceState(row.state)).length;
  return {
    rows: options.includeCancelled ? [...rows] : rows.filter((row) => !isCancelledInvoiceState(row.state)),
    cancelledCount,
  };
}
