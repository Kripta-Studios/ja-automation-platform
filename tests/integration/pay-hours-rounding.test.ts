import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { settlementDetail } from '../../apps/portal/src/lib/server/subcontractor-settlement.ts';
import { settlementCsv } from '../../apps/portal/src/lib/server/subcontractor-settlement-export.ts';
import {
  ownPayView,
  ownSettlementsView,
} from '../../apps/portal/src/lib/server/worker-pay-visibility.ts';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

// Plan 02 §8.3 / plan 16 §6.9 (R1-PR): "Also round up the hours you pay" adds one visible
// "Rounding up" line per pay line of a settlement, frozen into the settlement amount.
// Three days of 10:59 = 32:57 at 30.00/h: exact 988.50, rounded 33 h = 990.00.
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  for (const f of fixtures.splice(0)) closeB5LifecycleSecurityFixture(f);
});

const stamp = '2026-11-01T00:00:00.000Z';
const period = { periodStart: '2026-11-16', periodEnd: '2026-11-22' };
const DAYS = ['2026-11-16', '2026-11-17', '2026-11-18'];

function fixture() {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'pay-rounding');
  f.sqlite
    .prepare(
      `INSERT INTO compensation_rule(id,worker_id,project_id,currency,rate_minor,rate_basis,effective_from,created_at,updated_at)
       VALUES('pay-rule',?,?,'EUR',3000,'hourly','2026-01-01',?,?)`,
    )
    .run(f.worker.userId, f.project.id, stamp, stamp);
  for (const day of DAYS)
    f.sqlite
      .prepare(
        `INSERT INTO time_entry(id,project_id,worker_id,work_date,category,minutes,approval_state,billability_state,created_at,updated_at)
         VALUES(?,?,?,?,'regular',659,'approved','billable',?,?)`,
      )
      .run(`time-${day}`, f.project.id, f.worker.userId, day, stamp, stamp);
  const entity = f.repository.createLegalEntity(f.owner, {
    code: 'PRX',
    legalName: 'Pay rounding issuer',
    currency: 'EUR',
    billingAddress: 'Test address',
    companyIdentifiers: 'PRX-1',
  });
  const laborRule = f.repository.createBillingRule(finance, {
    projectId: f.project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    includeExpenses: false,
    cadenceType: 'custom',
    currency: 'EUR',
    effectiveFrom: '2026-01-01',
  });
  let version = 0;
  const setup = (config: Record<string, unknown>) => {
    version += 1;
    f.sqlite
      .prepare(
        `INSERT INTO project_billing_setup_revision(id,project_id,version,effective_from,mode,config_json,
           labor_rule_id,request_key,payload_hash,created_by_user_id,created_at)
         VALUES(?,?,?,'2026-01-01','combined',?,?,?,?,?,?)`,
      )
      .run(
        `setup-rev-${version}`,
        f.project.id,
        version,
        JSON.stringify(config),
        laborRule.id,
        `setup-request-${version}`,
        createHash('sha256').update(`setup-${version}`).digest('hex'),
        f.owner.userId,
        stamp,
      );
  };
  const settle = () =>
    f.v3.settleCompensation(finance, {
      workerId: f.worker.userId,
      projectId: f.project.id,
      ...period,
    });
  const timeAmounts = () =>
    f.sqlite
      .prepare('SELECT id,minutes,compensation_amount_minor FROM time_entry ORDER BY id')
      .all();
  const ctx = { sqlite: f.sqlite, v3: f.v3, principal: finance };
  return { ...f, finance, ctx, setup, settle, timeAmounts };
}

describe('Also round up the hours you pay', () => {
  it('rounds 32:57 up to 33 h with a frozen "Rounding up" line', () => {
    const f = fixture();
    f.setup({ roundHoursUp: true, roundPaidHoursUp: true });
    const before = f.timeAmounts();
    const detailBefore = settlementDetail(f.ctx, {
      payee: `person:${f.worker.userId}`,
      start: period.periodStart,
      end: period.periodEnd,
    });
    // The statement shows its own line before settling: +0:03 at 30.00 = 1.50.
    expect(detailBefore?.rounding).toEqual([
      expect.objectContaining({
        hourType: 'regular',
        minutes: 1977,
        paidMinutes: 1980,
        roundingMinutes: 3,
        rateMinor: '3000',
        amountMinor: '150',
        settled: false,
      }),
    ]);
    expect(detailBefore?.totals).toEqual([{ currency: 'EUR', minor: '99000' }]);
    const csv = settlementCsv(
      detailBefore!,
      { start: period.periodStart, end: period.periodEnd, interval: 'weekly' } as never,
      'en',
    );
    expect(csv).toContain('Rounding up · 32.95 → 33 h');

    const [settlement] = f.settle();
    // 32:57 → 33 h × 30.00 = 990.00; source minutes stay exact.
    expect(settlement).toMatchObject({ amountMinor: '99000', sourceAmountMinor: '1977' });
    expect(settlement!.payRounding).toEqual([
      expect.objectContaining({ minutes: 1977, paidMinutes: 1980, amountMinor: '150' }),
    ]);
    const audit = f.sqlite
      .prepare(
        "SELECT details_json FROM audit_event WHERE action='compensation.settle' ORDER BY rowid DESC LIMIT 1",
      )
      .get() as { details_json: string };
    expect(JSON.parse(audit.details_json).payRounding).toEqual([
      expect.objectContaining({ ruleId: 'pay-rule', roundingMinutes: 3, amountMinor: '150' }),
    ]);
    // Stored time entries never change.
    expect(f.timeAmounts()).toEqual(before);

    // Already settled: switching off later neither changes the settlement nor conflicts.
    f.setup({ roundHoursUp: true });
    expect(f.settle()[0]).toMatchObject({ amountMinor: '99000' });
    const detailAfter = settlementDetail(f.ctx, {
      payee: `person:${f.worker.userId}`,
      start: period.periodStart,
      end: period.periodEnd,
    });
    expect(detailAfter?.rounding).toEqual([
      expect.objectContaining({ amountMinor: '150', settled: true }),
    ]);
    expect(f.sqlite.prepare('SELECT amount_minor FROM compensation_settlement').all()).toEqual([
      { amount_minor: 99000 },
    ]);
  });

  it('pays exact time when the switch is off (default), and turning it on later keeps it', () => {
    const f = fixture();
    f.setup({ roundHoursUp: true });
    const [settlement] = f.settle();
    // 3 × 659 min × 30.00 = 988.50, no rounding line.
    expect(settlement).toMatchObject({ amountMinor: '98850', payRounding: [] });
    const audit = f.sqlite
      .prepare(
        "SELECT details_json FROM audit_event WHERE action='compensation.settle' ORDER BY rowid DESC LIMIT 1",
      )
      .get() as { details_json: string };
    expect(JSON.parse(audit.details_json)).not.toHaveProperty('payRounding');

    f.setup({ roundHoursUp: true, roundPaidHoursUp: true });
    expect(f.settle()[0]).toMatchObject({ amountMinor: '98850', payRounding: [] });
    expect(
      settlementDetail(f.ctx, {
        payee: `person:${f.worker.userId}`,
        start: period.periodStart,
        end: period.periodEnd,
      })?.rounding,
    ).toEqual([]);
    expect(f.sqlite.prepare('SELECT amount_minor FROM compensation_settlement').all()).toEqual([
      { amount_minor: 98850 },
    ]);
  });

  it('keeps My Pay to hours: no amounts and no rounding money for the worker', () => {
    const f = fixture();
    f.setup({ roundPaidHoursUp: true });
    f.settle();
    const pay = ownPayView(f.v3.workerPay(f.worker, period.periodStart, period.periodEnd));
    expect(pay.approvedMinutes).toBe(1977);
    const settlements = ownSettlementsView(
      f.v3.listCompensationSettlements(f.worker, period.periodStart, period.periodEnd),
    );
    const json = JSON.stringify({ pay, settlements });
    for (const amount of ['99000', '98850', '990', '150', 'payRounding', 'rounding'])
      expect(json).not.toContain(amount);
  });
});
