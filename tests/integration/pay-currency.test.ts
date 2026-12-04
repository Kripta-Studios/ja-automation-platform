import { afterEach, describe, expect, it } from 'vitest';
import {
  AccessDeniedError,
  AssignmentExtrasRepository,
  ConflictError,
  PayCurrencyRepository,
  ValidationError,
  V3ConflictError,
  V3ValidationError,
  payCurrencyFor,
  projectPayCurrencies,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { saveWorkerPay } from '../../apps/portal/src/lib/server/rates-core.ts';

/**
 * R1 pay currency (plan 02 sections 1, 7.3, 12, 13.4; plan 14 section 9.2; owner answer 13):
 * one pay currency per person per project. The client is invoiced in the project currency
 * (50.00 EUR/h); the worker is paid in his pay currency (40.00 USD/h). Two currencies are
 * never added together, and the pay currency is fixed once pay is approved or settled.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

function setup() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const f = {
    ...base,
    owner: stepUpB5Principal(base.sqlite, base.owner, 'pay-currency'),
    finance: stepUpB5Principal(base.sqlite, base.finance, 'pay-currency'),
    worker: stepUpB5Principal(base.sqlite, base.worker, 'pay-currency'),
  };
  f.v3.createClientLaborRate(f.finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 5000n,
    rateBasis: 'hourly',
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-08-01',
  });
  const entity = f.repository.createLegalEntity(f.owner, {
    code: 'PAYC',
    legalName: 'Pay currency issuer',
    currency: 'EUR',
    billingAddress: 'Test address',
    companyIdentifiers: 'PAYCUR',
  });
  const rule = f.repository.createBillingRule(f.finance, {
    projectId: f.project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    includeExpenses: false,
    cadenceType: 'custom',
    currency: 'EUR',
    effectiveFrom: '2026-08-01',
  });
  const member = (
    f.sqlite
      .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
      .get(f.project.id, f.worker.userId) as { id: string }
  ).id;
  const time = (date: string, minutes = 480) => {
    const row = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: date,
      category: 'regular',
      minutes,
      summary: `Work ${date}`,
    });
    f.repository.submitTime(f.worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(f.finance, row.id, true);
    return row.id;
  };
  const payRule = (currency: string, rateMinor = 4000n) =>
    f.v3.createCompensationRule(f.finance, {
      workerId: f.worker.userId,
      projectId: f.project.id,
      currency: currency as 'USD',
      ruleType: 'Hourly',
      rateMinor,
      overtimeMethod: 'NONE',
      travelMethod: 'BASE',
      effectiveFrom: '2026-08-01',
    });
  const settle = () =>
    f.v3.settleCompensation(f.finance, {
      workerId: f.worker.userId,
      projectId: f.project.id,
      periodStart: '2026-08-01',
      periodEnd: '2026-08-15',
    });
  return {
    ...f,
    rule,
    member,
    time,
    payRule,
    settle,
    payCurrency: new PayCurrencyRepository(f.sqlite),
    extras: new AssignmentExtrasRepository(f.sqlite),
  };
}

// The B5 fixture is slow on a shared CPU; each case builds its own database.
describe('pay currency per person per project', { timeout: 240_000 }, () => {
  it('invoices 50.00 EUR/h in EUR and pays 40.00 USD/h in USD, never summing the two', () => {
    const f = setup();
    expect(f.sqlite.prepare('SELECT currency FROM project WHERE id=?').get(f.project.id)).toEqual({
      currency: 'EUR',
    });
    // Default: the project currency. A USD pay rule is refused until the pay currency is USD.
    expect(payCurrencyFor(f.sqlite, f.member)).toBe('EUR');
    expect(() => f.payRule('USD')).toThrow(
      new V3ValidationError('Compensation currency must match the project currency'),
    );

    // Only owner / finance set it; unsupported codes are refused.
    expect(() =>
      f.payCurrency.set(f.worker, { projectMemberId: f.member, payCurrency: 'USD' }),
    ).toThrow(AccessDeniedError);
    expect(() =>
      f.payCurrency.set(f.owner, { projectMemberId: f.member, payCurrency: 'XYZ' }),
    ).toThrow(ValidationError);
    const view = f.payCurrency.set(f.owner, { projectMemberId: f.member, payCurrency: 'usd' });
    expect(view).toMatchObject({
      projectCurrency: 'EUR',
      payCurrency: 'USD',
      differs: true,
      locked: false,
    });
    expect(
      f.sqlite.prepare('SELECT pay_currency FROM project_member WHERE id=?').get(f.member),
    ).toEqual({ pay_currency: 'USD' });
    // Saving the same value again writes nothing.
    f.payCurrency.set(f.owner, { projectMemberId: f.member, payCurrency: 'USD' });
    const audits = f.sqlite
      .prepare(
        "SELECT entity_type,entity_id,details_json FROM audit_event WHERE action='assignment.pay_currency_set'",
      )
      .all() as Array<{ entity_type: string; entity_id: string; details_json: string }>;
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ entity_type: 'project_member', entity_id: f.member });
    expect(JSON.parse(audits[0]!.details_json)).toMatchObject({
      projectId: f.project.id,
      workerId: f.worker.userId,
      before: { payCurrency: 'EUR' },
      after: { payCurrency: 'USD' },
    });
    expect(projectPayCurrencies(f.sqlite, f.project.id)[f.member]).toMatchObject({
      payCurrency: 'USD',
    });

    // Client side stays in the project currency.
    expect(() =>
      f.v3.createClientLaborRate(f.finance, {
        projectId: f.project.id,
        workerId: f.worker.userId,
        currency: 'USD',
        hourlyRateMinor: 5000n,
        rateBasis: 'hourly',
        overtimeMethod: 'NONE',
        effectiveFrom: '2026-08-02',
      }),
    ).toThrow(new V3ValidationError('Client rate currency must match the project currency'));
    // Worker side: pay and cost rules in the pay currency only; percentage of client labor
    // (a share of a EUR amount) cannot be paid in USD.
    expect(() => f.payRule('EUR')).toThrow(/pay currency on the project \(USD\)/u);
    expect(() =>
      f.v3.createCompensationRule(f.finance, {
        workerId: f.worker.userId,
        projectId: f.project.id,
        currency: 'USD',
        ruleType: 'PercentageOfEligibleClientLabor',
        percentageBps: 1_000,
        percentageBasis: 'CLIENT_LABOR_BEFORE_TAX',
        effectiveFrom: '2026-08-01',
      }),
    ).toThrow(/Percentage of client labor/u);
    expect(() =>
      f.v3.createInternalCostRule(f.finance, {
        workerId: f.worker.userId,
        projectId: f.project.id,
        currency: 'EUR',
        hourlyRateMinor: 3000n,
        overtimeMethod: 'NONE',
        effectiveFrom: '2026-08-01',
      }),
    ).toThrow(/pay currency on the project \(USD\)/u);
    f.v3.createInternalCostRule(f.finance, {
      workerId: f.worker.userId,
      projectId: f.project.id,
      currency: 'USD',
      hourlyRateMinor: 4500n,
      overtimeMethod: 'NONE',
      effectiveFrom: '2026-08-01',
    });
    f.payRule('USD', 4000n);

    // Extras: worker currency derived from the pay currency at save (no second picker).
    const saved = f.extras.set(f.owner, {
      projectMemberId: f.member,
      expectedVersion: 0,
      perDiemClientMinor: '15000',
      perDiemWorkerMinor: '4700',
    });
    expect(saved.extras).toMatchObject({ currency: 'EUR', workerCurrency: 'USD' });
    expect(f.sqlite.prepare('SELECT currency,worker_currency FROM assignment_extra').get()).toEqual(
      { currency: 'EUR', worker_currency: 'USD' },
    );

    f.time('2026-08-03');
    f.time('2026-08-04');

    // Invoice: EUR only. 2 days x 8 h x 50.00 EUR = 2 x 400.00 EUR, per diem 2 x 150.00 EUR.
    const draft = f.repository.invoiceDraftDryRun(f.finance, f.rule.id, '2026-08-01', '2026-08-15');
    if (!draft.ok) throw new Error(JSON.stringify(draft.reasons));
    const subtotals = draft.lines.map((line) => line.subtotalMinor).sort();
    expect(subtotals).toEqual(['30000', '40000', '40000']);
    expect(JSON.stringify(draft.lines)).not.toContain('4700');
    expect(JSON.stringify(draft.lines)).not.toContain('USD');

    // My Pay: USD only. 16 h x 40.00 USD = 640.00 USD + 2 x 47.00 USD = 734.00 USD.
    const pay = f.v3.workerPay(f.worker, '2026-08-01', '2026-08-15');
    expect(pay.currency).toBe('USD');
    expect(pay.estimatedApprovedMinor).toBe('73400');
    expect(pay.missingCompensationRules).toBe(0);
    expect(pay.currencyBreakdown.map((row) => [row.currency, row.estimatedApprovedMinor])).toEqual([
      ['USD', '73400'],
    ]);
    expect(pay.projectProgress[0]).toMatchObject({
      currency: 'USD',
      estimatedApprovedMinor: '73400',
    });
    // Privacy: no client amount and no project currency reach the worker's own pay.
    const json = JSON.stringify(pay);
    expect(json).not.toContain('EUR');
    expect(json).not.toContain('80000');
    expect(json).not.toContain('15000');

    // Settlement: one row, USD, exact.
    const settled = f.settle();
    expect(settled.map((row) => [row.currency, row.amountMinor])).toEqual([['USD', '73400']]);
    expect(f.settle().map((row) => row.id)).toEqual(settled.map((row) => row.id));

    // Fixed once settled: friendly refusal, and the trigger refuses a direct write.
    expect(() =>
      f.payCurrency.set(f.owner, { projectMemberId: f.member, payCurrency: 'EUR' }),
    ).toThrow(ConflictError);
    expect(() =>
      f.payCurrency.set(f.owner, { projectMemberId: f.member, payCurrency: 'EUR' }),
    ).toThrow(/pay currency is fixed at USD/u);
    expect(f.payCurrency.get(f.owner, f.member)).toMatchObject({
      payCurrency: 'USD',
      locked: true,
    });
    expect(() =>
      f.sqlite.prepare('UPDATE project_member SET pay_currency=NULL WHERE id=?').run(f.member),
    ).toThrow(/pay currency is fixed once pay is settled/u);
    // Setting the same value stays allowed (nothing changes).
    expect(
      f.payCurrency.set(f.owner, { projectMemberId: f.member, payCurrency: 'USD' }),
    ).toMatchObject({ payCurrency: 'USD' });
  });

  it('refuses to settle mixed rows and names the fix; My Pay never adds them', () => {
    const f = setup();
    f.payRule('EUR', 2000n); // made while the pay currency was the project currency
    f.time('2026-08-03');
    f.payCurrency.set(f.owner, { projectMemberId: f.member, payCurrency: 'USD' });

    let error: unknown;
    try {
      f.settle();
    } catch (cause) {
      error = cause;
    }
    expect(error).toBeInstanceOf(V3ConflictError);
    expect((error as Error).message).toMatch(
      /^Pay currency mismatch for \S+: pay rule \S+ is in EUR but this person's pay currency on the project is USD\..*add a pay rule in USD/u,
    );
    const pay = f.v3.workerPay(f.worker, '2026-08-01', '2026-08-15');
    expect(pay.currency).toBe('USD');
    expect(pay.estimatedApprovedMinor).toBe('0');
    expect(pay.missingCompensationRules).toBe(1);
    expect(f.sqlite.prepare('SELECT count(*) n FROM compensation_settlement').get()).toEqual({
      n: 0,
    });
  });

  it('refuses to settle worker extras saved in another currency than the pay currency', () => {
    const f = setup();
    f.extras.set(f.owner, {
      projectMemberId: f.member,
      expectedVersion: 0,
      perDiemClientMinor: '15000',
      perDiemWorkerMinor: '4700',
    }); // saved in EUR
    f.payCurrency.set(f.owner, { projectMemberId: f.member, payCurrency: 'USD' });
    f.payRule('USD', 4000n);
    f.time('2026-08-03');
    expect(() => f.settle()).toThrow(
      /Extras currency mismatch: the worker per diem from 2026-08-03 is saved in EUR .*enter the worker amounts in USD and save/u,
    );
    // My Pay shows the USD hours only; the EUR per diem is left out, not added.
    const pay = f.v3.workerPay(f.worker, '2026-08-01', '2026-08-15');
    expect(pay.currencyBreakdown.map((row) => [row.currency, row.estimatedApprovedMinor])).toEqual([
      ['USD', '32000'],
    ]);
    // Saving the Extras again follows the pay currency; the settlement then goes through.
    const resaved = f.extras.set(f.owner, {
      projectMemberId: f.member,
      expectedVersion: 1,
      perDiemClientMinor: '15000',
      perDiemWorkerMinor: '4700',
    });
    expect(resaved.extras).toMatchObject({ version: 2, workerCurrency: 'USD' });
    expect(f.settle().map((row) => [row.currency, row.amountMinor])).toEqual([['USD', '36700']]);
  });

  it('keeps the project currency as the default and stores NULL for it', () => {
    const f = setup();
    f.payCurrency.set(f.owner, { projectMemberId: f.member, payCurrency: 'USD' });
    const back = f.payCurrency.set(f.owner, { projectMemberId: f.member, payCurrency: 'EUR' });
    expect(back).toMatchObject({ payCurrency: 'EUR', differs: false });
    expect(
      f.sqlite.prepare('SELECT pay_currency FROM project_member WHERE id=?').get(f.member),
    ).toEqual({ pay_currency: null });
    f.payCurrency.set(f.owner, { projectMemberId: f.member, payCurrency: null });
    expect(
      f.sqlite
        .prepare("SELECT count(*) n FROM audit_event WHERE action='assignment.pay_currency_set'")
        .get(),
    ).toEqual({ n: 2 });
  });

  it('saves Team worker pay in the pay currency', () => {
    const f = setup();
    f.payCurrency.set(f.owner, { projectMemberId: f.member, payCurrency: 'USD' });
    saveWorkerPay(f.sqlite, f.v3, f.finance, {
      projectId: f.project.id,
      workerId: f.worker.userId,
      amount: '40.00',
      basis: 'hourly',
      effectiveFrom: '2026-08-01',
    });
    expect(
      f.sqlite
        .prepare(
          'SELECT currency,rate_minor FROM compensation_rule WHERE worker_id=? AND project_id=?',
        )
        .all(f.worker.userId, f.project.id),
    ).toEqual([{ currency: 'USD', rate_minor: 4000 }]);
  });
});
