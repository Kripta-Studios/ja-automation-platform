import { afterEach, describe, expect, it } from 'vitest';
import { EcbRates, financeOneCurrency } from '@ja/database';
import {
  closeFinanceEngineFixture,
  createFinanceEngineFixture,
  type FinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

/**
 * R4 plan 08 4.3: "Show everything in {currency} at today's rate". Each per-currency total
 * at the latest ECB rate, display only, always an estimate; a currency without a rate is
 * named and left out instead of being guessed.
 */
const fixtures: FinanceEngineFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeFinanceEngineFixture));

const row = (currency: string, income: string, cost: string) => ({ currency, incomeMinor: income, costMinor: cost });

describe("Show everything in one currency at today's rate", () => {
  it('converts each currency once with the latest ECB rate and keeps the target as is', () => {
    const f = createFinanceEngineFixture();
    fixtures.push(f);
    const view = financeOneCurrency(
      new EcbRates(f.sqlite),
      // Only the fields the view reads; the summary carries more.
      { currencies: [row('EUR', '367500', '213000'), row('USD', '100000', '40000')] } as never,
      'USD',
      '2026-12-04',
    );
    // EUR -> USD at 1.0856 (ECB, 2 Dec): 3,675.00 -> 3,989.58; 2,130.00 -> 2,312.33.
    expect(view).toEqual({
      currency: 'USD',
      today: '2026-12-04',
      incomeMinor: (398958n + 100000n).toString(),
      costMinor: (231233n + 40000n).toString(),
      profitMinor: (398958n + 100000n - 231233n - 40000n).toString(),
      marginBps: expect.any(String),
      estimate: true,
      rates: [{ currency: 'EUR', rate: '1.0856', rateDate: '2026-12-02' }],
      missing: [],
    });
  });

  it('names a currency without a rate and leaves it out', () => {
    const f = createFinanceEngineFixture();
    fixtures.push(f);
    const view = financeOneCurrency(
      new EcbRates(f.sqlite),
      { currencies: [row('EUR', '1000', '500'), row('SAR', '1000', '500')] } as never,
      'EUR',
      '2026-12-04',
    );
    expect(view.missing).toEqual(['SAR']);
    expect(view.incomeMinor).toBe('1000');
    expect(view.rates).toEqual([]);
  });
});
