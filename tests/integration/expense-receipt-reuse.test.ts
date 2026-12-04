import { afterEach, describe, expect, it } from 'vitest';
import { ConflictError } from '@ja/database';
import { findOtherLiveExpenseForReceipt } from '../../packages/database/src/domains/expenses/receipt-reuse.ts';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  signInB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  for (const value of fixtures.splice(0)) closeB5LifecycleSecurityFixture(value);
});

function fixture(): B5LifecycleSecurityFixture {
  const value = createB5LifecycleSecurityFixture();
  fixtures.push(value);
  value.worker = signInB5Principal(value.sqlite, value.worker, 'receipt-reuse-worker');
  value.manager = signInB5Principal(value.sqlite, value.manager, 'receipt-reuse-pm');
  return value;
}

function receipt(value: B5LifecycleSecurityFixture, seed: string) {
  return value.repository.registerReceipt(value.worker, {
    projectId: value.project.id,
    sha256: seed.repeat(64),
    mediaType: 'application/pdf',
    byteLength: 128,
    storageKey: `receipts/reuse-${seed}.pdf`,
    originalFilename: `reuse-${seed}.pdf`,
  });
}

function expenseInput(value: B5LifecycleSecurityFixture, receiptDocumentId?: string) {
  return {
    projectId: value.project.id,
    spentOn: '2026-08-18',
    vendor: 'Hotel',
    category: 'hotel',
    description: 'Lodging',
    currency: 'EUR' as const,
    amountMinor: 10_000n,
    whoPaid: 'worker' as const,
    receiptRequired: Boolean(receiptDocumentId),
    ...(receiptDocumentId ? { receiptDocumentId } : {}),
  };
}

describe('one receipt document backs one live expense', () => {
  it('refuses a receipt already attached to another live expense on create and update', () => {
    const value = fixture();
    const shared = receipt(value, 'c');
    const first = value.repository.createExpense(value.worker, expenseInput(value, shared.id));
    expect(() =>
      value.repository.createExpense(value.worker, expenseInput(value, shared.id)),
    ).toThrow(ConflictError);
    const other = value.repository.createExpense(value.worker, expenseInput(value));
    expect(() =>
      value.repository.updateExpense(value.worker, {
        id: other.id,
        version: other.version,
        receiptDocumentId: shared.id,
      }),
    ).toThrow(ConflictError);
    // Re-saving the expense that already owns the receipt stays allowed.
    expect(() =>
      value.repository.updateExpense(value.worker, {
        id: first.id,
        version: first.version,
        receiptDocumentId: shared.id,
      }),
    ).not.toThrow();
    expect(
      value.sqlite
        .prepare('SELECT COUNT(*) n FROM expense WHERE receipt_document_id=?')
        .get(shared.id),
    ).toEqual({ n: 1 });
  });

  it('frees the receipt once the holding expense is rejected', () => {
    const value = fixture();
    const document = receipt(value, 'd');
    const first = value.repository.createExpense(value.worker, expenseInput(value, document.id));
    value.repository.submitExpense(value.worker, first.id, first.version);
    value.repository.operationalApproveExpense(
      value.manager,
      first.id,
      'rejected',
      'Wrong project, record it again',
    );
    expect(() =>
      value.repository.createExpense(value.worker, expenseInput(value, document.id)),
    ).not.toThrow();
  });

  it('lets a correction draft keep the receipt of its original', () => {
    const value = fixture();
    const document = receipt(value, 'e');
    const original = value.repository.createExpense(value.worker, expenseInput(value, document.id));
    value.repository.submitExpense(value.worker, original.id, original.version);
    value.repository.operationalApproveExpense(value.manager, original.id, 'approved');
    const correction = value.repository.createCorrectionDraft(value.worker, {
      recordType: 'expense',
      originalId: original.id,
      requestId: 'receipt-reuse-correction-keeps-receipt',
      reason: 'Correct the amount',
      patch: { amountMinor: 9_000 },
    });
    expect(
      value.sqlite
        .prepare('SELECT receipt_document_id FROM expense WHERE id=?')
        .get(correction.correctionId),
    ).toEqual({ receipt_document_id: document.id });
    // The correction chain shares the receipt by design (both directions).
    expect(findOtherLiveExpenseForReceipt(value.sqlite, document.id, correction.correctionId)).toBe(
      null,
    );
    expect(findOtherLiveExpenseForReceipt(value.sqlite, document.id, original.id)).toBe(null);
    expect(findOtherLiveExpenseForReceipt(value.sqlite, document.id, null)).toBe(original.id);
    // A brand-new expense is not part of the chain.
    expect(() =>
      value.repository.createExpense(value.worker, expenseInput(value, document.id)),
    ).toThrow(ConflictError);
  });
});
