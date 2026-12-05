import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssignmentExtrasRepository } from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

/**
 * Review 2026-11-29 item 3: My Pay and the worker statement are built from an
 * allowlist. This contract walks the real My Pay page data and the statement
 * snapshot and fails on any money or rate key that is not an own expense refund,
 * so a new repository field can never reach a worker or PM by accident.
 *
 * Named exception (answer 6 of 2026-12-04, plan 02 §12.2): his OWN extras rows carry
 * `unitMinor` / `amountMinor` / `payCurrency` (quantity x worker unit in his pay currency).
 * Nowhere else, and never `rateMinor`.
 */
const openPortalRepository = vi.fn();
vi.mock('$lib/server/portal-repository', () => ({ openPortalRepository }));
vi.mock('$lib/server/mail-directory', () => ({ listMailboxAccounts: vi.fn(() => []) }));

const { sectionLoad } = await import('../../apps/portal/src/routes/app/[section]/section-load.ts');
const { buildWorkerStatementSnapshot } =
  await import('../../apps/portal/src/routes/app/api/worker-statement/worker-statement-api.ts');
const { OWN_REFUND_MONEY_KEYS } =
  await import('../../apps/portal/src/lib/server/worker-pay-visibility.ts');

const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  openPortalRepository.mockReset();
  for (const value of fixtures.splice(0)) closeB5LifecycleSecurityFixture(value);
});

const MONEY_OR_RATE = /rate|Minor$/iu;
// His own extras rows only: My Pay `pay.extras[n]` and the statement `ownExtras[n]`.
const OWN_EXTRA_MONEY = /\.(?:extras|ownExtras)\[\d+\]\.(?:unitMinor|amountMinor)$/u;
// The stored statement schema still requires these amounts; they must be "0".
const SNAPSHOT_PLACEHOLDERS = new Set([
  'estimatedApprovedMinor',
  'estimatedPendingMinor',
  'amountMinor',
  'paidAmountMinor',
  'remainingAmountMinor',
]);

function moneyKeys(
  value: unknown,
  path = '$',
): Array<{ path: string; key: string; value: unknown }> {
  if (Array.isArray(value))
    return value.flatMap((item, index) => moneyKeys(item, `${path}[${index}]`));
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => [
    ...(MONEY_OR_RATE.test(key) ? [{ path: `${path}.${key}`, key, value: child }] : []),
    ...moneyKeys(child, `${path}.${key}`),
  ]);
}

function seeded() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const finance = stepUpB5Principal(base.sqlite, base.finance, 'dto');
  const owner = stepUpB5Principal(base.sqlite, base.owner, 'dto');
  base.v3.createCompensationRule(finance, {
    workerId: base.worker.userId,
    projectId: base.project.id,
    currency: 'EUR',
    ruleType: 'Hourly',
    rateMinor: 5_531n,
    effectiveFrom: '2026-01-01',
  });
  const member = base.sqlite
    .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
    .get(base.project.id, base.worker.userId) as { id: string };
  new AssignmentExtrasRepository(base.sqlite).set(owner, {
    projectMemberId: member.id,
    expectedVersion: 0,
    perDiemClientMinor: '5000',
    perDiemWorkerMinor: '3333',
    allowanceBasis: 'day',
    allowanceClientMinor: '2500',
    allowanceWorkerMinor: '1777',
  });
  for (const day of ['2026-08-04', '2026-08-05']) {
    const row = base.repository.createTimeEntry(base.worker, {
      projectId: base.project.id,
      workDate: day,
      category: 'regular',
      minutes: 480,
      summary: `Commissioning ${day}`,
    });
    base.repository.submitTime(base.worker, row.id, row.version);
    base.repository.operationalApproveTime(base.manager, row.id, 'approved');
    base.repository.financeApproveTime(finance, row.id, true);
  }
  const expense = base.repository.createExpense(base.worker, {
    projectId: base.project.id,
    spentOn: '2026-08-05',
    vendor: 'Hotel',
    category: 'lodging',
    description: 'Own receipt',
    currency: 'EUR',
    amountMinor: 1_999n,
    whoPaid: 'worker',
    receiptRequired: false,
  });
  // Approved, so My Pay also lists it as an outstanding own refund.
  base.sqlite
    .prepare("UPDATE expense SET expense_policy_required=0,approval_state='approved' WHERE id=?")
    .run(expense.id);
  const now = new Date().toISOString();
  base.sqlite
    .prepare(
      `INSERT INTO compensation_settlement(
         id,worker_id,project_id,compensation_rule_id,period_start,period_end,
         source_basis,source_amount_minor,amount_minor,currency,state,settled_at,
         expected_payment_on,created_at,updated_at
       ) VALUES('dto-settlement',?,?,(SELECT id FROM compensation_rule LIMIT 1),
         '2026-08-01','2026-08-15','approved_labor',88496,88496,'EUR','settled',?,'2026-08-20',?,?)`,
    )
    .run(base.worker.userId, base.project.id, now, now, now);
  return base;
}

describe('worker pay DTO contract (allowlist)', () => {
  it('My Pay page data carries no pay, rate or settlement amount', async () => {
    const value = seeded();
    // The owner side really has the amounts the worker must not see.
    const full = value.v3.workerPay(value.worker, '2026-08-01', '2026-08-31');
    expect(JSON.stringify(full)).toContain('3333');
    openPortalRepository.mockReturnValue({
      sqlite: {
        prepare: value.sqlite.prepare.bind(value.sqlite),
        exec: value.sqlite.exec.bind(value.sqlite),
        close: vi.fn(),
      },
      principal: value.worker,
      repository: value.repository,
      v3: value.v3,
    });
    const data = await sectionLoad({
      locals: {
        user: { id: value.worker.userId, role: 'worker', status: 'active' },
        session: { id: value.worker.sessionId },
      },
      params: { section: 'pay' },
      url: new URL('http://localhost/j-aautomation/app/pay?start=2026-08-01&end=2026-08-31'),
    } as never);
    const json = JSON.stringify(data);
    const leaks = moneyKeys(JSON.parse(json)).filter(
      (entry) =>
        !(OWN_REFUND_MONEY_KEYS as readonly string[]).includes(entry.key) &&
        !OWN_EXTRA_MONEY.test(entry.path),
    );
    expect(leaks).toEqual([]);
    // Hourly pay rate, pay for hours / settlement (16 h x 55.31 = 884.96) and the pay total
    // (884.96 + 66.66 + 35.54) stay hidden.
    for (const secret of ['5531', '88496', '98716']) expect(json).not.toContain(secret);
    // Hours, statuses, the own refund and his own extras (2 days x unit) are there.
    expect(json).toContain('1999');
    expect(json).toMatch(/"kind":"per_diem"/u);
    expect(
      (data as { pay: { extras: Array<Record<string, unknown>> } }).pay.extras.map((row) => [
        row.kind,
        row.units,
        row.unitMinor,
        row.amountMinor,
        row.payCurrency,
      ]),
    ).toEqual([
      ['allowance', 2, '1777', '3554', 'EUR'],
      ['per_diem', 2, '3333', '6666', 'EUR'],
    ]);
    expect(json).toContain('"paymentState":"scheduled"');
    expect((data as { pay: { approvedMinutes: number } }).pay.approvedMinutes).toBe(960);
    expect((data as { payOutstanding: unknown[] }).payOutstanding).toEqual([
      { currency: 'EUR', reimbursementMinor: '1999' },
    ]);
  });

  it('the stored statement snapshot carries only own refunds and "0" placeholders', () => {
    const value = seeded();
    const snapshot = buildWorkerStatementSnapshot(
      {
        principal: value.worker,
        sqlite: value.sqlite,
        v3: value.v3,
        repository: value.repository,
      } as never,
      { id: value.worker.userId, name: 'Worker' },
      '2026-08-01',
      '2026-08-31',
    );
    expect(snapshot.compensationHidden).toBe(true);
    const leaks = moneyKeys(snapshot).filter(
      (entry) =>
        !(OWN_REFUND_MONEY_KEYS as readonly string[]).includes(entry.key) &&
        !OWN_EXTRA_MONEY.test(entry.path) &&
        !(SNAPSHOT_PLACEHOLDERS.has(entry.key) && entry.value === '0'),
    );
    expect(leaks).toEqual([]);
    const json = JSON.stringify(snapshot);
    for (const secret of ['5531', '88496', '98716']) expect(json).not.toContain(secret);
    expect(json).toContain('1999');
    expect(snapshot.ownExtras?.map((row) => row.line)).toEqual([
      'Safety allowance · 2 days x 17.77 EUR = 35.54 EUR',
      'Per diem · 2 days x 33.33 EUR = 66.66 EUR',
    ]);
  });
});
