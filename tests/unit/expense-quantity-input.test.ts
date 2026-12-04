import { describe, expect, it } from 'vitest';
import { expenseInputSchema } from '@ja/schemas';

/** Plan 02 section 11: the Quantity box next to the amount (1 to 999, exact total). */
const meals = {
  projectId: '4d533fd6-ef5b-48e5-8fe9-4aa12ad52dac',
  spentOn: '2026-11-08',
  category: 'meals' as const,
  description: 'Meals for the crew',
  currency: 'USD' as const,
  whoPaid: 'worker' as const,
};

describe('expense quantity input', () => {
  it('accepts 4 x 40.00 = 160.00 exactly', () => {
    const parsed = expenseInputSchema.parse({
      ...meals,
      amountMinor: '16000',
      quantity: '4',
      unitAmountMinor: '4000',
    });
    expect(parsed).toMatchObject({ amountMinor: 16000n, quantity: 4, unitAmountMinor: 4000n });
  });

  it('keeps a single-amount expense without quantity', () => {
    const parsed = expenseInputSchema.parse({ ...meals, amountMinor: '12000' });
    expect(parsed.quantity).toBeUndefined();
    expect(parsed.unitAmountMinor).toBeUndefined();
  });

  it.each([
    [{ amountMinor: '15000', quantity: '4', unitAmountMinor: '4000' }, 'mismatch'],
    [{ amountMinor: '16000', quantity: '4' }, 'unit missing'],
    [{ amountMinor: '4000000', quantity: '1000', unitAmountMinor: '4000' }, 'over 999'],
    [{ amountMinor: '0', quantity: '0', unitAmountMinor: '4000' }, 'zero'],
    [{ amountMinor: '6000', quantity: '1.5', unitAmountMinor: '4000' }, 'not whole'],
  ])('refuses %o (%s)', (fields) => {
    const result = expenseInputSchema.safeParse({ ...meals, ...fields });
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues.some((issue) => issue.path[0] === 'quantity')).toBe(true);
  });
});
