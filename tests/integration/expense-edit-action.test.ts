import { describe, expect, it } from 'vitest';
import { parseExpenseUpdateForm } from '../../apps/portal/src/lib/server/actions/expense-actions';

const baseForm = {
  id: '00000000-0000-4000-8000-000000000001',
  version: '7',
  spentOn: '2026-08-23',
  vendor: 'Travel supplier',
  category: 'hotel',
  description: 'One night near the project site',
  amount: '12.34',
  paymentMethod: 'Company card',
};

describe('expense edit action input', () => {
  it('converts decimal amounts to exact minor units and preserves the version', () => {
    const result = parseExpenseUpdateForm(baseForm);

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.id).toBe(baseForm.id);
    expect(result.data.version).toBe(7);
    expect(result.data.amountMinor).toBe(1234n);
  });

  it.each([
    ['projectCurrencyAmount', '12.34'],
    ['projectCurrencyAmountMinor', '1234'],
    ['fxRateBps', '10000'],
    ['taxAmountMinor', '210'],
    ['markupBps', '1000'],
    ['clientTreatment', 'reimbursable'],
    ['billingTreatment', 'reimbursable_at_cost'],
  ])('rejects forged Finance-only %s', (field, value) => {
    expect(parseExpenseUpdateForm({ ...baseForm, [field]: value }).success).toBe(false);
  });

  it('rejects malformed decimal input before reaching the repository', () => {
    // '12.345' now reads as the displayed thousands separator (12,345.00, 2026-11-23);
    // four decimals are still malformed for USD.
    const result = parseExpenseUpdateForm({ ...baseForm, amount: '12.3456' });

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.flatten().fieldErrors.amountMinor).toBeDefined();
  });

  it('requires the optimistic-lock identity fields', () => {
    const result = parseExpenseUpdateForm({ ...baseForm, id: '', version: '' });

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.flatten().fieldErrors.id).toBeDefined();
    expect(result.error.flatten().fieldErrors.version).toBeDefined();
  });

  it('allows edits from the list when the legacy list row omits description', () => {
    const result = parseExpenseUpdateForm({ ...baseForm, description: '' });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.description).toBeUndefined();
  });

  it('clears optional occurrence time and shift link when their controls are blank', () => {
    const result = parseExpenseUpdateForm({ ...baseForm, occurredTimeLocal: '', timeEntryId: '' });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.occurredTimeLocal).toBeNull();
    expect(result.data.timeEntryId).toBeNull();
  });

  it('scales the amount by the stored currency, never by the browser amountCurrency field', () => {
    // A forged USD scale on a JPY expense must not turn 1000 yen into 100000.
    const forged = parseExpenseUpdateForm(
      { ...baseForm, amount: '1000', amountCurrency: 'USD' },
      'JPY',
    );
    expect(forged.success).toBe(true);
    if (forged.success) expect(forged.data.amountMinor).toBe(1000n);
    const usd = parseExpenseUpdateForm({ ...baseForm, amountCurrency: 'JPY' }, 'USD');
    expect(usd.success).toBe(true);
    if (usd.success) expect(usd.data.amountMinor).toBe(1234n);
  });

  it('accepts an empty vendor as an explicit draft edit', () => {
    const result = parseExpenseUpdateForm({ ...baseForm, vendor: '' });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.vendor).toBe('');
  });
});
