import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  draftFinanceCell,
  invoiceCalculationQuery,
  invoiceFinanceCell,
} from '../../apps/portal/src/lib/portal/invoice-finance';
import { moneyText } from '../../apps/portal/src/lib/portal/money-copy';

/** R4 plan 08 10.2: Cost · Profit · Margin in the invoice lists, read from the ledger row. */
describe('invoice list finance cell', () => {
  const issued = {
    invoiceId: 'inv_1',
    projectId: 'proj_1',
    currency: 'EUR',
    periodStart: '2026-11-27',
    periodEnd: '2026-12-02',
    issueDate: '2026-12-07T09:00:00.000Z',
    directCostComplete: true,
    directCostMinor: '213000',
    directCostKnownMinor: '213000',
    contributionMinor: '154500',
    contributionMarginBps: '4204',
    directCostMissingSourceIds: [],
    costBasis: 'pay',
    billingStatus: 'issued',
    paymentStatus: 'issued',
  };

  it('shows the frozen figures as they are (no arithmetic in the page)', () => {
    expect(invoiceFinanceCell(issued)).toEqual({
      kind: 'known',
      costMinor: '213000',
      profitMinor: '154500',
      marginBps: '4204',
      oldRule: false,
      negative: false,
      estimate: false,
    });
  });

  it('shows a draft with its estimate instead of a dash (plan 08 10.2)', () => {
    const draft = { costMinor: '213000', profitMinor: '154500', marginBps: '4204', noPayCount: 0, unconvertedCount: 0 };
    expect(draftFinanceCell(draft)).toEqual({
      kind: 'known',
      costMinor: '213000',
      profitMinor: '154500',
      marginBps: '4204',
      oldRule: false,
      negative: false,
      estimate: true,
    });
    expect(draftFinanceCell({ ...draft, noPayCount: 1 })).toMatchObject({ kind: 'incomplete', missing: 1 });
    expect(draftFinanceCell({ ...draft, profitMinor: '-1' })).toMatchObject({ negative: true, estimate: true });
    expect(draftFinanceCell(undefined)).toEqual({ kind: 'none' });
    const billing = readFileSync('apps/portal/src/lib/portal/sections/BillingSection.svelte', 'utf8');
    expect(billing).toContain('data-invoice-profit-estimate');
    expect(billing).toContain("moneyText(locale, 'estimate')");
  });

  it('tags invoices frozen with the old rule and flags incomplete or void ones', () => {
    expect(invoiceFinanceCell({ ...issued, costBasis: 'old_rule' })).toMatchObject({ oldRule: true });
    expect(
      invoiceFinanceCell({
        ...issued,
        directCostComplete: false,
        directCostMinor: null,
        contributionMinor: null,
        directCostMissingSourceIds: ['a', 'b'],
      }),
    ).toMatchObject({ kind: 'incomplete', missing: 2 });
    expect(invoiceFinanceCell({ ...issued, billingStatus: 'void' })).toEqual({ kind: 'none' });
    expect(invoiceFinanceCell(undefined)).toEqual({ kind: 'none' });
    expect(invoiceFinanceCell({ ...issued, contributionMinor: '-500' })).toMatchObject({ negative: true });
  });

  it('opens the calculation over the invoice service period (at most 366 days)', () => {
    expect(Object.fromEntries(invoiceCalculationQuery(issued)!)).toEqual({
      currency: 'EUR',
      period: 'custom',
      from: '2026-11-27',
      to: '2026-12-02',
      projectId: 'proj_1',
      invoiceId: 'inv_1',
    });
    const long = invoiceCalculationQuery({ ...issued, periodStart: '2024-01-01' })!;
    expect(long.get('from')).toBe('2025-12-01');
    const noPeriod = invoiceCalculationQuery({ ...issued, periodStart: null, periodEnd: null })!;
    expect(noPeriod.get('to')).toBe('2026-12-07');
    expect(invoiceCalculationQuery({ ...issued, projectId: null })).toBeNull();
  });

  it('uses the catalogue words in three languages', () => {
    expect(moneyText('en', 'profitShort', { amount: '1,545.00 EUR', percent: '42%' })).toBe(
      'Profit 1,545.00 EUR · 42%',
    );
    expect(moneyText('es', 'profitShort', { amount: 'x', percent: 'y' })).toBe('Ganancia x · y');
    expect(moneyText('pt', 'profitShort', { amount: 'x', percent: 'y' })).toBe('Lucro x · y');
    const billing = readFileSync('apps/portal/src/lib/portal/sections/BillingSection.svelte', 'utf8');
    expect(billing).toContain("financeWord('costTile')");
    expect(billing).toContain("financeWord('profit')");
    expect(billing).toContain("financeWord('marginPct')");
    expect(billing).toContain('id="invoice-profit"');
  });
});
