import { expect, it } from 'vitest';
import { reportMoneyLines } from '../../apps/portal/src/lib/portal/report-money-lines';
import {
  collectionSummaries,
  overdueContribution,
} from '../../apps/portal/src/lib/portal/collections-analysis';
it('shows only net due per overdue invoice and keeps independently issued credit notes in the credit group', () => {
  const base = {
    currency: 'EUR',
    dueDate: '2026-01-11',
    paymentStatus: 'partial',
    outstandingMinor: '7000',
    netOutstandingMinor: '6000',
  };
  const credit = { ...base, outstandingMinor: '-1000', netOutstandingMinor: '0' };
  const asOf = '2026-01-20T23:59:59Z';
  expect(overdueContribution(base, asOf)).toBe(6000n);
  expect(overdueContribution(credit, asOf)).toBe(0n);
  expect(collectionSummaries([base, credit], asOf)[0]).toMatchObject({
    overdue: 6000n,
    credits: -1000n,
    netOutstanding: 6000n,
  });
});
it('uses frozen fixed price, milestone and expense with signed accounting operands', () => {
  const snapshot = {
    financialSummary: {
      billingModel: 'all_in',
      fixedPriceMinor: '500',
      approvedCostMinor: '450',
      directLaborCostMinor: '350',
      expenseCostMinor: '100',
      invoiceContributions: [{ number: 'A', subtotal: '530', total: '550', paid: '300' }],
    },
    commercialSummary: {
      candidateSubtotalMinor: '530',
      laborRevenueMinor: '1200',
      expenseRevenueMinor: '20',
      milestoneRevenueMinor: '10',
    },
  };
  const sums = (metric: Parameters<typeof reportMoneyLines>[1]) =>
    reportMoneyLines(snapshot, metric, (s) => s).map((l) => l.amount);
  expect(sums('candidate')).toEqual(['500', '20', '10']);
  expect(sums('profit')).toEqual(['530', '-450']);
  expect(sums('cost')).toEqual(['350', '100']);
  expect(sums('receivable')).toEqual(['550', '-300']);
});
