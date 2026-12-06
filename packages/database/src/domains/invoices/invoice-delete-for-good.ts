import { storedAuditReason } from '../../core/optional-audit-reason.ts';
import type { DatabaseSync } from 'node:sqlite';
import type { Principal } from '@ja/domain';
import { AccessDeniedError, ValidationError } from '../../repository.ts';
import { assertActiveAccount, assertLiveSession } from '../../core/authorization.ts';
import { currentInvoiceColumnSql } from '../billing/invoice-current-version.ts';
import { discardOwnerInvoice } from '../owner/owner-invoice-management.ts';
import { OwnerTestDataPurge, type TestDataPlan } from '../owner/owner-test-data-purge.ts';
import { InvoiceLifecycleBlockedError } from './owner-invoice-lifecycle.ts';

/**
 * "Delete for good" (plan 04, section 13.4) is a router over two existing Owner-only tools;
 * it is reworded, not widened:
 *
 * - draft / approved (never issued): `discardOwnerInvoice` (label "Delete draft"); its hours
 *   and expenses stay ready to invoice; audit `invoice.owner_delete` as today;
 * - issued: `OwnerTestDataPurge` (owner decision 2026-12-02, migration 0099). Same plan,
 *   fingerprint, typed invoice number, reason, audit event with the full plan and freed
 *   numbers. Stored files are removed by the caller after commit (`storageKeys`).
 *
 * Payments (owner decision, Álvaro 2026-12-04): Delete for good stays possible when the
 * invoice has payments, because Antonny sometimes records one by mistake. The flag stays
 * off; instead the preview lists every payment that goes with the invoice (amount,
 * currency, date, reference, reversed or not) so the confirmation shows them clearly, the
 * invoice number must be typed, and the payments are removed by the same audited purge
 * (its audit event records the payment count and total; the fingerprint covers them, so a
 * payment added after the preview makes the confirmation fail).
 */
export const DELETE_FOR_GOOD_REFUSES_PAYMENTS = false;

type Row = Record<string, unknown>;

function assertOwner(sqlite: DatabaseSync, principal: Principal) {
  assertActiveAccount(sqlite, principal, AccessDeniedError);
  const role = (sqlite.prepare('SELECT role FROM user WHERE id=?').get(principal.userId) as { role?: string } | undefined)
    ?.role;
  if (principal.role !== 'owner_admin' || role !== 'owner_admin')
    throw new AccessDeniedError('Only the owner can delete an invoice for good');
  assertLiveSession(sqlite, principal, AccessDeniedError);
}

function invoiceRow(sqlite: DatabaseSync, invoiceId: string) {
  const row = sqlite
    .prepare('SELECT id,state,version,invoice_number,issued_at,source_lock_at FROM invoice WHERE id=?')
    .get(invoiceId) as Row | undefined;
  if (!row) throw new ValidationError('Invoice not found');
  return row;
}

const isDraft = (row: Row) =>
  ['draft', 'approved'].includes(String(row.state)) && !row.issued_at && !row.invoice_number && !row.source_lock_at;

export type DeleteForGoodPayment = Readonly<{
  id: string;
  invoiceId: string;
  invoiceNumber: string | null;
  amountMinor: string;
  currency: string;
  /** The date the payment was received (as recorded). */
  receivedAt: string;
  reference: string | null;
  method: string | null;
  /** Total of the reversals already recorded against this payment. */
  reversedMinor: string;
}>;

function paymentLines(sqlite: DatabaseSync, plan: TestDataPlan): DeleteForGoodPayment[] {
  const invoices = plan.invoices.map((invoice) => invoice.id);
  if (!invoices.length) return [];
  const marks = invoices.map(() => '?').join(',');
  return (
    sqlite
      .prepare(
        `SELECT p.id,p.invoice_id,${currentInvoiceColumnSql(sqlite, 'i', 'invoice_number')} invoice_number,CAST(p.amount_minor AS TEXT) amount_minor,p.currency,p.received_at,
                COALESCE(p.reference,p.external_reference) reference,p.method,
                CAST(COALESCE((SELECT SUM(r.amount_minor) FROM invoice_payment_reversal_event r WHERE r.original_payment_id=p.id),0) AS TEXT) reversed_minor
           FROM payment p JOIN invoice i ON i.id=p.invoice_id
          WHERE p.invoice_id IN (${marks})
          ORDER BY p.received_at,p.created_at,p.id`,
      )
      .all(...invoices) as Row[]
  ).map((row) => ({
    id: String(row.id),
    invoiceId: String(row.invoice_id),
    invoiceNumber: row.invoice_number == null ? null : String(row.invoice_number),
    amountMinor: String(row.amount_minor),
    currency: String(row.currency),
    receivedAt: String(row.received_at),
    reference: row.reference == null || row.reference === '' ? null : String(row.reference),
    method: row.method == null || row.method === '' ? null : String(row.method),
    reversedMinor: String(row.reversed_minor),
  }));
}

export type DeleteForGoodPreview =
  | Readonly<{ mode: 'draft'; invoiceId: string; state: string; version: number }>
  | Readonly<{
      mode: 'purge';
      invoiceId: string;
      state: string;
      version: number;
      number: string | null;
      /** Word to type: the invoice number. */
      confirmation: string;
      plan: TestDataPlan;
      payments: number;
      /** Every payment deleted with the invoice, oldest first, for the confirmation dialog. */
      paymentLines: DeleteForGoodPayment[];
      blocked: { code: 'HAS_PAYMENTS'; message: string; fix: { label: string; href: string } } | null;
    }>;

function paymentsBlock(invoiceId: string, payments: number) {
  if (!DELETE_FOR_GOOD_REFUSES_PAYMENTS || payments === 0) return null;
  return {
    code: 'HAS_PAYMENTS' as const,
    message: 'This invoice has payments. Reverse them first.',
    fix: { label: 'Open payments', href: `/app/billing/invoices/${encodeURIComponent(invoiceId)}#payments` },
  };
}

export function deleteForGoodPreview(
  sqlite: DatabaseSync,
  principal: Principal,
  invoiceId: string,
  options: Readonly<{ includeSources?: boolean }> = {},
): DeleteForGoodPreview {
  assertOwner(sqlite, principal);
  const row = invoiceRow(sqlite, invoiceId);
  if (isDraft(row))
    return { mode: 'draft', invoiceId, state: String(row.state), version: Number(row.version) };
  const plan = new OwnerTestDataPurge(sqlite).preview(principal, {
    kind: 'invoice',
    id: invoiceId,
    ...(options.includeSources ? { includeSources: true } : {}),
  });
  const payments = plan.payments.count;
  return {
    mode: 'purge',
    invoiceId,
    state: String(row.state),
    version: Number(row.version),
    number: plan.invoices.find((invoice) => invoice.id === invoiceId)?.number ?? null,
    confirmation: plan.confirmation,
    plan,
    payments,
    paymentLines: paymentLines(sqlite, plan),
    blocked: paymentsBlock(invoiceId, payments),
  };
}

export type DeleteForGoodResult =
  | Readonly<{ mode: 'draft'; invoiceId: string; storageKeys: string[] }>
  | Readonly<{ mode: 'purge'; invoiceId: string; plan: TestDataPlan; storageKeys: string[] }>;

export function deleteInvoiceForGood(
  sqlite: DatabaseSync,
  principal: Principal,
  invoiceId: string,
  input: Readonly<{
    reason?: string;
    expectedVersion?: number;
    /** Issued only: the typed invoice number. */
    confirmation?: string;
    /** Issued only: the fingerprint of the plan the Owner saw. */
    fingerprint?: string;
    includeSources?: boolean;
  }>,
): DeleteForGoodResult {
  assertOwner(sqlite, principal);
  const reason = storedAuditReason(input.reason);
  if (reason.length > 2000) throw new ValidationError('Use a note of at most 2000 characters.');
  const row = invoiceRow(sqlite, invoiceId);
  if (input.expectedVersion !== undefined && Number(row.version) !== input.expectedVersion)
    throw new InvoiceLifecycleBlockedError(
      'CHANGED',
      'This invoice changed in another session. Refresh the page and try again.',
      null,
    );
  if (isDraft(row)) {
    discardOwnerInvoice(sqlite, principal, invoiceId, reason, input.expectedVersion);
    return { mode: 'draft', invoiceId, storageKeys: [] };
  }
  if (!input.fingerprint || !/^[0-9a-f]{64}$/u.test(input.fingerprint))
    throw new ValidationError('Review what will be deleted before confirming.');
  if (!input.confirmation?.trim()) throw new ValidationError('Type the invoice number to confirm.');
  if (DELETE_FOR_GOOD_REFUSES_PAYMENTS) {
    const payments = Number(
      (sqlite.prepare('SELECT COUNT(*) n FROM payment WHERE invoice_id=?').get(invoiceId) as { n: number }).n,
    );
    const block = paymentsBlock(invoiceId, payments);
    if (block) throw new InvoiceLifecycleBlockedError('HAS_PAYMENTS', block.message, block.fix);
  }
  const target = { kind: 'invoice' as const, id: invoiceId, ...(input.includeSources ? { includeSources: true } : {}) };
  const result = new OwnerTestDataPurge(sqlite).purge(principal, target, {
    reason,
    confirmation: input.confirmation,
    fingerprint: input.fingerprint,
  });
  return { mode: 'purge', invoiceId, plan: result.plan, storageKeys: result.storageKeys };
}
