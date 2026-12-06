import { expect, it } from 'vitest';
import { activityBreakdown } from '../../apps/portal/src/lib/server/money-activity';

it('reconciles currency, project, issue dates, reversals, credits and current overdue balances independently', () => {
  const base = {
    invoiceId: 'a',
    invoiceNumber: 'INV',
    issueDate: '2026-03-01',
    dueDate: '2026-03-10',
    billingStatus: 'issued',
    currency: 'EUR',
    projectId: 'p',
    totalMinor: '10000',
    netOutstandingMinor: '7000',
    payments: [
      { grossAmountMinor: '3000', received_at: '2026-03-02' },
      { grossAmountMinor: '500', received_at: '2026-02-10' },
    ],
    paymentReversals: [{ amountMinor: '500', effectiveAt: '2026-03-05' }],
  };
  const rows = [
    base,
    {
      ...base,
      invoiceId: 'c',
      totalMinor: '-500',
      netOutstandingMinor: '0',
      payments: [],
      paymentReversals: [],
    },
    { ...base, currency: 'USD' },
    { ...base, projectId: 'q' },
  ];
  const metric = (key: Parameters<typeof activityBreakdown>[1]) =>
    activityBreakdown(
      rows,
      key,
      'EUR',
      { from: '2026-03-01', to: '2026-03-31' },
      '2026-04-01',
      'p',
    );
  expect(metric('invoiced').totalMinor).toBe('9500');
  expect(metric('credited').totalMinor).toBe('-500');
  expect(metric('collected').rows.map((row) => row.amountMinor)).toEqual(['3000', '-500']);
  expect(metric('collected').totalMinor).toBe('2500');
  expect(metric('outstanding').totalMinor).toBe('7000');
  expect(metric('overdue').totalMinor).toBe('7000');
});
