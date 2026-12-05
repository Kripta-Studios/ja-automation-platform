import { createHash } from 'node:crypto';
import { AssignmentExtrasRepository, FinanceEngine } from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from './b5-lifecycle-security-fixture.ts';

/**
 * KHS-shaped fixture for the R4 finance engine (plan 16 section 4.1, invented names):
 * an EUR project, one technician, client 50.00 EUR/h with overtime x1.5 over 40 h per week
 * (week from Saturday, Friday double time), pay 30.00 EUR/h (worker overtime = same), and the
 * ECB rates stored in production for November / December 2026 (USD per 1 EUR).
 */
export const ECB_USD_PER_EUR: Readonly<Record<string, string>> = {
  '2026-11-06': '1.1165',
  '2026-11-09': '1.1193',
  '2026-11-10': '1.1214',
  '2026-11-27': '1.0957',
  '2026-11-30': '1.0894',
  '2026-12-01': '1.0907',
  '2026-12-02': '1.0856',
};

/** Al Jomaih approved entries (plan 16 section 4.2, pin 8f7a0e190304). */
export const AL_JOMAIH_ENTRIES: ReadonlyArray<readonly [string, string, number]> = [
  ['2026-11-27', 'travel', 659],
  ['2026-11-28', 'travel', 179],
  ['2026-11-28', 'regular', 300],
  ['2026-11-29', 'regular', 659],
  ['2026-11-30', 'regular', 659],
  ['2026-12-01', 'regular', 659],
  ['2026-12-02', 'regular', 659],
];

export type FinanceEngineFixture = ReturnType<typeof createFinanceEngineFixture>;

export function createFinanceEngineFixture(
  options: Readonly<{ weeklyRules?: boolean; legalEntity?: boolean }> = {},
) {
  const base = createB5LifecycleSecurityFixture();
  const f = {
    ...base,
    owner: stepUpB5Principal(base.sqlite, base.owner, 'finance-engine'),
    finance: stepUpB5Principal(base.sqlite, base.finance, 'finance-engine'),
    worker: stepUpB5Principal(base.sqlite, base.worker, 'finance-engine'),
  };
  for (const [day, rate] of Object.entries(ECB_USD_PER_EUR))
    f.sqlite
      .prepare(
        `INSERT INTO exchange_rate(rate_date,base_currency,quote_currency,rate_decimal,source,fetched_at)
         VALUES(?,'EUR','USD',?,'ECB','2026-12-04T16:00:00Z')`,
      )
      .run(day, rate);
  f.v3.createClientLaborRate(f.finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 5000n,
    rateBasis: 'hourly',
    overtimeMethod: 'BASE_RATE_MULTIPLIER',
    overtimeMultiplierBps: 15_000,
    effectiveFrom: '2026-07-01',
  });
  f.v3.createCompensationRule(f.finance, {
    workerId: f.worker.userId,
    projectId: f.project.id,
    currency: 'EUR',
    ruleType: 'Hourly',
    rateMinor: 3000n,
    overtimeMethod: 'NONE',
    travelMethod: 'BASE',
    effectiveFrom: '2026-07-01',
  });
  if (options.weeklyRules !== false)
    f.repository.createProjectCommercialPolicy(f.owner, {
      projectId: f.project.id,
      effectiveFrom: '2026-07-01',
      overtimeEnabled: false,
      overtimeThresholdMinutes: null,
      travelClientBillable: true,
      customerSignoffRequired: false,
      weeklyThresholdMinutes: 40 * 60,
      weekStartDay: 6,
      doubleTimeWeekdays: [5],
      doubleTimeMultiplierBps: 20_000,
      clientOvertimeMethod: 'multiplier',
      clientOvertimeMultiplierBps: 15_000,
    });
  const member = f.sqlite
    .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
    .get(f.project.id, f.worker.userId) as { id: string };

  let entity: { id: string } | null = null;
  let rule: { id: string } | null = null;
  const billing = () => {
    if (rule) return rule;
    entity = f.repository.createLegalEntity(f.owner, {
      code: 'FEN',
      legalName: 'Finance engine issuer',
      currency: 'EUR',
      billingAddress: 'Test address',
      companyIdentifiers: 'FEN-1',
    }) as { id: string };
    const revision = f.v3.createCanonicalLegalEntityRevision(f.owner, {
      legacyLegalEntityId: entity.id,
      effectiveFrom: '2026-01-01',
      legalName: 'Finance engine issuer',
      taxIdentifier: 'FEN-1',
      addressLine1: 'Test address',
      locality: 'Madrid',
      postalCode: '28001',
      countryCode: 'ES',
      baseCurrency: 'EUR',
      timezone: 'UTC',
      reason: 'Finance engine fixture',
      idempotencyKey: 'finance-engine:entity',
    });
    f.v3.assignCanonicalLegalEntityToProject(f.owner, {
      projectId: f.project.id,
      legalEntityRevisionId: revision.revisionId,
      effectiveFrom: '2026-01-01',
      reason: 'Finance engine fixture',
      idempotencyKey: 'finance-engine:assignment',
    });
    f.repository.createInvoiceNumberPolicy(f.owner, {
      legalEntityId: entity.id,
      prefix: 'FEN',
      digits: 6,
      effectiveFrom: '2026-01-01',
      accountantApprovedAt: '2026-01-01T00:00:00.000Z',
    });
    rule = f.repository.createBillingRule(f.finance, {
      projectId: f.project.id,
      legalEntityId: entity.id,
      streamType: 'labor',
      includeExpenses: true,
      cadenceType: 'custom',
      currency: 'EUR',
      effectiveFrom: '2026-07-01',
    }) as { id: string };
    return rule;
  };

  let setupVersion = 0;
  const setup = (config: Record<string, unknown>) => {
    const labor = billing();
    setupVersion += 1;
    f.sqlite
      .prepare(
        `INSERT INTO project_billing_setup_revision(id,project_id,version,effective_from,mode,config_json,
           labor_rule_id,request_key,payload_hash,created_by_user_id,created_at)
         VALUES(?,?,?,'2026-07-01','combined',?,?,?,?,?,'2026-07-01T00:00:00Z')`,
      )
      .run(
        `setup-rev-${setupVersion}`,
        f.project.id,
        setupVersion,
        JSON.stringify(config),
        labor.id,
        `setup-request-${setupVersion}`,
        createHash('sha256').update(`setup-${setupVersion}`).digest('hex'),
        f.owner.userId,
      );
  };

  const time = (date: string, minutes: number, category = 'regular', approve = true) => {
    const row = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: date,
      category,
      minutes,
      summary: `Work ${date}`,
    });
    f.repository.submitTime(f.worker, row.id, row.version);
    if (approve) {
      f.repository.operationalApproveTime(f.manager, row.id, 'approved');
      f.repository.financeApproveTime(f.finance, row.id, true);
    }
    return row.id;
  };

  const perDiem = (clientMinor: string | null, workerMinor: string | null, version = 0) =>
    new AssignmentExtrasRepository(f.sqlite).set(f.owner, {
      projectMemberId: member.id,
      expectedVersion: version,
      perDiemClientMinor: clientMinor,
      perDiemWorkerMinor: workerMinor,
    });

  /** R1 pay currency of the person on the project (project_member.pay_currency; null = project). */
  const payCurrency = (currency: string | null) =>
    f.sqlite
      .prepare('UPDATE project_member SET pay_currency=? WHERE project_id=? AND user_id=?')
      .run(currency, f.project.id, f.worker.userId);

  /**
   * Per diem whose worker side is in `workerCurrency` (R1: assignment_extra.worker_currency is
   * the pay currency when the Extras are saved) while the hours stay paid in the project
   * currency, as for a version saved before the pay currency changed back.
   */
  const perDiemPaidIn = (workerCurrency: string, clientMinor: string, workerMinor: string, version = 0) => {
    payCurrency(workerCurrency);
    const saved = perDiem(clientMinor, workerMinor, version);
    payCurrency(null);
    return saved;
  };

  /**
   * An approved expense paid by the worker. `classify` makes it billable at cost with the
   * given confirmed project-currency amount (decided outside this test's scope).
   */
  const expense = (
    date: string,
    currency: 'EUR' | 'USD',
    amountMinor: bigint,
    options: Readonly<{ classify?: bigint | null; refundOnly?: bigint | null; category?: string }> = {},
  ) => {
    const row = f.repository.createExpense(f.worker, {
      projectId: f.project.id,
      spentOn: date,
      vendor: 'Vendor',
      category: options.category ?? 'ground_transport',
      description: `Expense ${date} ${amountMinor}`,
      currency,
      amountMinor,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    f.sqlite
      .prepare(
        `UPDATE expense SET approval_state='approved',finance_approved_at='2026-12-03T00:00:00Z' WHERE id=?`,
      )
      .run(row.id);
    if (options.classify !== undefined && options.classify !== null)
      f.sqlite
        .prepare(
          `UPDATE expense SET commercial_classification_state='legacy_classified',client_treatment='reimbursable',
             billing_treatment='reimbursable_at_cost',billing_state='unlocked',
             billing_amount_minor=?,project_currency_amount_minor=?,reimbursement_amount_minor=amount_minor
           WHERE id=?`,
        )
        .run(options.classify, options.classify, row.id);
    if (options.refundOnly !== undefined && options.refundOnly !== null)
      f.sqlite
        .prepare(
          `UPDATE expense SET commercial_classification_state='legacy_classified',client_treatment='non_billable',
             billing_treatment='non_billable',billing_state='unlocked',
             project_currency_amount_minor=?,reimbursement_amount_minor=amount_minor
           WHERE id=?`,
        )
        .run(options.refundOnly, row.id);
    return row.id;
  };

  const issue = (start: string, end: string) => {
    const labor = billing();
    const draft = f.repository.createInvoiceDraft(f.finance, labor.id, start, end);
    f.repository.approveInvoiceDraft(f.finance, draft.id);
    f.repository.issueInvoice(f.finance, draft.id, 'en');
    return draft.id as string;
  };

  const engine = () => new FinanceEngine(f.sqlite);

  return { ...f, member, billing, setup, time, perDiem, perDiemPaidIn, payCurrency, expense, issue, engine };
}

export function closeFinanceEngineFixture(fixture: { sqlite: unknown } & B5LifecycleSecurityFixture): void {
  closeB5LifecycleSecurityFixture(fixture);
}
