import { describe, expect, it } from 'vitest';
import {
  assertWorkerStatementSnapshot,
  workerStatementCsv,
  workerStatementHtml,
  type WorkerStatementSnapshot,
} from '@ja/reporting';
import {
  ownPayView as redactOwnPay,
  ownSettlementsView as redactOwnSettlements,
} from '../../apps/portal/src/lib/server/worker-pay-visibility';

/**
 * Owner request 2026-11-29 (Antonny): workers must not see rates on their own
 * pay report. Pay ÷ hours is the rate, so no compensation money reaches the
 * worker's My Pay data or statement; hours, statuses and expense refunds do.
 */
const PAY = '8250'; // 82.50 = 1:30 h at 55.00/h
const SETTLED = '4125';

const ownPay = {
  currency: 'USD',
  approvedMinutes: 90,
  pendingMinutes: 30,
  estimatedApprovedMinor: PAY,
  estimatedPendingMinor: '2750',
  approvedReimbursementMinor: '1999',
  pendingReimbursementMinor: '500',
  currencyBreakdown: [
    {
      currency: 'USD',
      estimatedApprovedMinor: PAY,
      estimatedPendingMinor: '2750',
      approvedReimbursementMinor: '1999',
      pendingReimbursementMinor: '500',
    },
  ],
  projectProgress: [
    { projectId: 'p1', estimatedApprovedMinor: PAY, estimatedPendingMinor: '2750' },
  ],
  extras: [{ kind: 'per_diem', units: 3, basis: 'day', amountMinor: '9000', currency: 'USD' }],
  missingCompensationRules: 0,
};

const settlements = [
  {
    id: 's1',
    projectNumber: 'P-001',
    projectName: 'Own project',
    periodStart: '2026-11-01',
    periodEnd: '2026-11-15',
    amountMinor: SETTLED,
    paidAmountMinor: SETTLED,
    remainingAmountMinor: '0',
    currency: 'USD',
    state: 'paid',
    paymentState: 'paid',
    expectedPaymentOn: '2026-11-20',
    actualPaymentOn: '2026-11-20',
    settledAt: '2026-11-16T10:00:00.000Z',
  },
];

describe('worker pay amounts hidden (no rates on the worker report)', () => {
  it('removes every compensation amount from own pay and settlements, keeps hours and refunds', () => {
    const pay = redactOwnPay(ownPay);
    const json = JSON.stringify({ pay, settlements: redactOwnSettlements(settlements) });
    expect(json).not.toContain(PAY);
    expect(json).not.toContain(SETTLED);
    expect(json).not.toContain('9000');
    expect(pay.approvedMinutes).toBe(90);
    expect(pay.approvedReimbursementMinor).toBe('1999');
    expect(pay.currencyBreakdown[0]?.pendingReimbursementMinor).toBe('500');
    expect(pay.extras?.[0]).toEqual({ kind: 'per_diem', units: 3, basis: 'day', currency: 'USD' });
    expect(redactOwnSettlements(settlements)[0]).toMatchObject({
      state: 'paid',
      actualPaymentOn: '2026-11-20',
    });
    expect(redactOwnSettlements(settlements)[0]).not.toHaveProperty('amountMinor');
  });

  it('prints a statement (PDF source and CSV) with hours and refunds but no pay amounts', () => {
    const pay = redactOwnPay(ownPay);
    const snapshot: WorkerStatementSnapshot = {
      locale: 'en',
      worker: { id: 'worker-own', name: 'Own Worker' },
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      currency: 'USD',
      approvedMinutes: pay.approvedMinutes,
      pendingMinutes: pay.pendingMinutes,
      // The statement builder stores "0" placeholders for the schema's pay amounts.
      estimatedApprovedMinor: '0',
      estimatedPendingMinor: '0',
      approvedReimbursementMinor: pay.approvedReimbursementMinor,
      pendingReimbursementMinor: pay.pendingReimbursementMinor,
      currencyBreakdown: (pay.currencyBreakdown ?? []).map((row) => ({
        ...row,
        estimatedApprovedMinor: '0',
        estimatedPendingMinor: '0',
      })),
      missingCompensationRules: 0,
      compensationHidden: true,
      activities: [
        {
          id: 't1',
          projectNumber: 'P-001',
          projectName: 'Own project',
          date: '2026-11-12',
          category: 'regular',
          activitySummary: 'Commissioning',
          actualMinutes: 90,
          approvalState: 'approved',
        },
      ],
      settlements: redactOwnSettlements(settlements).map((row) => ({
        ...row,
        amountMinor: '0',
        paidAmountMinor: '0',
        remainingAmountMinor: '0',
      })),
      expenses: [
        {
          id: 'e1',
          projectNumber: 'P-001',
          spentOn: '2026-11-13',
          vendor: 'Hotel',
          category: 'lodging',
          reimbursementAmountMinor: '1999',
          currency: 'USD',
          approvalState: 'approved',
          reimbursementState: 'pending',
        },
      ],
    };
    expect(() => assertWorkerStatementSnapshot(snapshot)).not.toThrow();
    const html = workerStatementHtml(snapshot);
    const csv = Buffer.from(workerStatementCsv(snapshot)).toString('utf8');
    for (const text of [html, csv]) {
      expect(text).not.toMatch(/82\.50|41\.25|27\.50|\b8250\b|\b4125\b/u);
      expect(text).toMatch(/19\.99/u); // own expense refund stays
    }
    expect(html).not.toMatch(/Approved compensation|Estimated pay|Reviewed settlement/iu);
    expect(html).toMatch(/1:30|1\.5/u);
    expect(csv).not.toContain('compensation_summary');
    expect(csv).not.toContain('pending_compensation');
    expect(csv).toContain('time_activity');
    expect(csv).toContain('reimbursable_expense');
  });
});
