import { afterEach, expect, it } from 'vitest';
import {
  cancelInvoiceAndPrepareReplacement,
  cancelInvoicePreview,
  deleteInvoiceForGood,
} from '@ja/database';
import { buildMoneyOverview } from '../../apps/portal/src/lib/server/money-overview.ts';
import { invoiceSourceHolders } from '../../apps/portal/src/lib/server/invoice-source-holders.ts';
import {
  createFinanceEngineFixture,
  closeFinanceEngineFixture,
  type FinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

let fixture: FinanceEngineFixture | undefined;
afterEach(() => {
  if (fixture) closeFinanceEngineFixture(fixture);
  fixture = undefined;
});

it('restores ready expenses after draft deletion or unpaid cancellation and preserves one worker cost and the original document', () => {
  const f = (fixture = createFinanceEngineFixture());
  f.setup({});
  const date = '2026-11-09';
  const id = f.expense(date, 'EUR', 10000n, { classify: 10000n });
  f.sqlite
    .prepare(
      "UPDATE expense SET commercial_classification_state='classified', expense_policy_required=0, reimbursement_override=1, reimbursement_amount_minor=10000, reimbursement_state='pending' WHERE id=?",
    )
    .run(id);
  const scope = f.billing();
  const money = () =>
    buildMoneyOverview(f.v3, f.finance, 'this_month', {
      includeArchived: false,
      today: new Date().toISOString().slice(0, 10),
      holders: invoiceSourceHolders(f.sqlite),
    }).currencies.find((row) => row.currency === 'EUR');
  const costs = () =>
    f
      .engine()
      .projectEconomics(f.project.id, date, date, f.finance)
      .lines.filter((line) => line.side === 'cost' && line.source.id === id)
      .map((row) => row.convertedMinor);
  expect(money()).toMatchObject({
    readyToInvoiceMinor: '10000',
    inDraftMinor: '0',
    outstandingMinor: '0',
  });
  const draft = f.repository.createInvoiceDraft(f.finance, scope.id, date, date);
  expect(money()).toMatchObject({
    readyToInvoiceMinor: '0',
    inDraftMinor: '10000',
    invoicedMinor: '0',
    outstandingMinor: '0',
  });
  deleteInvoiceForGood(f.sqlite, f.owner, draft.id, { reason: 'Withdraw unissued draft' });
  expect(money()).toMatchObject({
    readyToInvoiceMinor: '10000',
    inDraftMinor: '0',
    outstandingMinor: '0',
  });
  const issued = f.issue(date, date);
  const before = f.sqlite
    .prepare('SELECT invoice_number,snapshot_json FROM invoice WHERE id=?')
    .get(issued)!;
  const lines = () =>
    f.sqlite
      .prepare('SELECT id,snapshot_json FROM invoice_line WHERE invoice_id=? ORDER BY id')
      .all(issued);
  const originalLines = lines();
  expect(money()).toMatchObject({
    readyToInvoiceMinor: '0',
    inDraftMinor: '0',
    invoicedMinor: '10000',
    outstandingMinor: '10000',
  });
  const payment = f.repository.recordPayment(f.finance, {
    invoiceId: issued,
    amountMinor: 3000n,
    currency: 'EUR',
    receivedAt: new Date().toISOString(),
    reference: 'Partial bank transfer',
    idempotencyKey: 'cancel-money-payment',
  });
  expect(money()).toMatchObject({ collectedMinor: '3000', outstandingMinor: '7000' });
  expect(cancelInvoicePreview(f.sqlite, f.owner, issued).blocked?.code).toBe('HAS_PAYMENTS');
  f.v3.reversePayment(f.finance, {
    paymentId: payment.id,
    amountMinor: 3000n,
    effectiveAt: new Date().toISOString(),
    reasonCode: 'mistake',
    reason: 'Payment reversed before cancellation',
    idempotencyKey: 'cancel-money-reversal',
  });
  const preview = cancelInvoicePreview(f.sqlite, f.owner, issued);
  expect(preview.blocked).toBeNull();
  cancelInvoiceAndPrepareReplacement(f.sqlite, f.owner, issued, {
    reason: 'Customer asked for corrected billing records',
    expectedVersion: preview.version,
    expectedRevision: preview.revision,
    idempotencyKey: 'cancel-money-full',
  });
  expect(money()).toMatchObject({
    readyToInvoiceMinor: '10000',
    inDraftMinor: '0',
    invoicedMinor: '0',
    outstandingMinor: '0',
    collectedMinor: '0',
    overdueMinor: '0',
  });
  expect(costs()).toEqual(['10000']);
  expect(lines()).toEqual(originalLines);
  expect(
    f.sqlite.prepare('SELECT invoice_number,snapshot_json FROM invoice WHERE id=?').get(issued),
  ).toEqual(before);
  expect(
    f.sqlite
      .prepare('SELECT reimbursement_amount_minor,reimbursement_state FROM expense WHERE id=?')
      .get(id),
  ).toEqual({ reimbursement_amount_minor: 10000, reimbursement_state: 'pending' });
  expect(f.v3.masterLedger(f.finance).find((row) => row.invoiceId === issued)).toMatchObject({
    billingStatus: 'void',
    netOutstandingMinor: '0',
  });
});
