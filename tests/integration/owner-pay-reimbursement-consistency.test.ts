import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

const openPortalRepository = vi.fn();
vi.mock('$lib/server/portal-repository', () => ({ openPortalRepository }));
const { load } = await import('../../apps/portal/src/routes/app/manage/worker-pay/+page.server.ts');

/**
 * Review 2026-11-29 item 7 (worker-3): the owner's Worker pay review showed $157.80 of
 * approved reimbursements in its card, then "No reimbursements" in the table and nothing
 * outstanding. Card, table, outstanding and the worker's own My Pay now share one rule;
 * expenses finance has not classified yet are listed and owed at the receipt amount.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  openPortalRepository.mockReset();
  fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture);
});

const stamp = '2026-11-01T00:00:00.000Z';
function fixture() {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const expense = f.sqlite.prepare(
    `INSERT INTO expense(id,project_id,worker_id,spent_on,category,currency,amount_minor,client_treatment,
       approval_state,who_paid,reimbursement_state,billing_treatment,expense_policy_required,
       commercial_classification_state,created_at,updated_at)
     VALUES(?,?,?,?,'meals','EUR',?,'reimbursable',?,'worker',?,'reimbursable_at_cost',?,?,?,?)`,
  );
  // The two worker-paid expenses of the report: approved, policy required, not classified.
  expense.run(
    'e-120',
    f.project.id,
    f.worker.userId,
    '2026-11-03',
    12000,
    'approved',
    'pending',
    1,
    'unclassified',
    stamp,
    stamp,
  );
  expense.run(
    'e-3780',
    f.project.id,
    f.worker.userId,
    '2026-11-04',
    3780,
    'approved',
    'pending',
    1,
    'unclassified',
    stamp,
    stamp,
  );
  // Classified with nothing to reimburse: neither listed nor counted.
  expense.run(
    'e-zero',
    f.project.id,
    f.worker.userId,
    '2026-11-05',
    999,
    'approved',
    'pending',
    1,
    'classified',
    stamp,
    stamp,
  );
  f.sqlite.prepare('UPDATE expense SET reimbursement_amount_minor=0 WHERE id=?').run('e-zero');
  // Reimbursement rejected: neither listed nor counted either.
  expense.run(
    'e-rejected',
    f.project.id,
    f.worker.userId,
    '2026-11-06',
    555,
    'approved',
    'rejected',
    0,
    'legacy_classified',
    stamp,
    stamp,
  );
  // Sent, not approved yet: listed, counted as pending, not outstanding.
  expense.run(
    'e-sent',
    f.project.id,
    f.worker.userId,
    '2026-11-07',
    700,
    'submitted',
    'pending',
    0,
    'legacy_classified',
    stamp,
    stamp,
  );
  return f;
}

type OwnerData = {
  pay: { approvedReimbursementMinor: string; pendingReimbursementMinor: string };
  expenses: Array<Record<string, unknown>>;
  outstanding: Array<{ currency: string; reimbursementMinor: string }>;
};

describe('owner Worker pay: reimbursement card matches the table (item 7)', () => {
  it('lists the unclassified expenses the card counts, flagged as an estimate', async () => {
    const f = fixture();
    const owner = stepUpB5Principal(f.sqlite, f.owner, 'refunds');
    openPortalRepository.mockReturnValue({
      sqlite: { prepare: f.sqlite.prepare.bind(f.sqlite), close: vi.fn() },
      principal: owner,
      v3: f.v3,
    });
    const data = (await load({
      locals: { user: { id: owner.userId, role: 'owner_admin' }, session: { id: owner.sessionId } },
      url: new URL(
        `http://localhost/j-aautomation/app/manage/worker-pay?worker=${f.worker.userId}&start=2026-11-01&end=2026-11-29`,
      ),
    } as never)) as unknown as OwnerData;
    const sum = (states: string[]) =>
      data.expenses
        .filter((row) => states.includes(String(row.approvalState)))
        .reduce((total, row) => total + BigInt(String(row.reimbursementAmountMinor)), 0n)
        .toString();
    expect(data.pay.approvedReimbursementMinor).toBe('15780');
    expect(sum(['approved', 'locked'])).toBe(data.pay.approvedReimbursementMinor);
    expect(sum(['submitted'])).toBe(data.pay.pendingReimbursementMinor);
    expect(data.expenses.map((row) => row.id).sort()).toEqual(['e-120', 'e-3780', 'e-sent']);
    expect(
      data.expenses.filter((row) => Number(row.awaitingClassification) === 1).map((row) => row.id),
    ).toEqual(expect.arrayContaining(['e-120', 'e-3780']));
    expect(data.outstanding).toEqual([
      { currency: 'EUR', settlementMinor: '0', reimbursementMinor: '15780' },
    ]);
    // The worker's own My Pay lists the very same expenses and amounts.
    const own = f.repository.listWorkerStatementExpenses(f.worker, '2026-11-01', '2026-11-29');
    expect(own.map((row) => [row.id, row.reimbursementAmountMinor]).sort()).toEqual(
      data.expenses.map((row) => [row.id, String(row.reimbursementAmountMinor)]).sort(),
    );
    expect(f.v3.workerPay(f.worker, '2026-11-01', '2026-11-29').approvedReimbursementMinor).toBe(
      '15780',
    );
  });
});
