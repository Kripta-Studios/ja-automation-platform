import { afterEach, describe, expect, it } from 'vitest';
import type { Principal } from '@ja/domain';
import {
  AssignmentExpensePolicyRepository,
  AssignmentExtrasRepository,
  currentCurrencyConversion,
  storeEcbRates,
} from '@ja/database';
import { applyProjectExpenseConditions } from '../../apps/portal/src/lib/server/expense-conditions.ts';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * Call 2026-12-04 (items 8 and 10): the Owner's approval of an expense also classifies it from
 * the person's expense policy, converted at the stored ECB rate of the expense date; a meals
 * claim on a day the client per diem covers is never recharged to the client.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

const DAY = '2026-08-20';

function setup() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const f = {
    ...base,
    owner: stepUpB5Principal(base.sqlite, base.owner, 'owner-classify'),
    finance: stepUpB5Principal(base.sqlite, base.finance, 'owner-classify'),
    worker: stepUpB5Principal(base.sqlite, base.worker, 'owner-classify'),
  };
  const legacy = f.repository.createLegalEntity(f.owner, {
    code: 'OWN-CLS',
    legalName: 'Owner classification issuer',
    currency: 'EUR',
    billingAddress: 'Test address',
    companyIdentifiers: 'OWN-CLS',
  });
  const revision = f.v3.createCanonicalLegalEntityRevision(f.finance, {
    legacyLegalEntityId: legacy.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Owner classification issuer S.L.',
    taxIdentifier: 'ESB11112222',
    registrationIdentifier: 'OWN-REG-1',
    addressLine1: 'Calle 1',
    addressLine2: null,
    locality: 'Madrid',
    region: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR',
    timezone: 'Europe/Madrid',
    reason: 'Issuing company for owner classification tests',
    idempotencyKey: 'owner-classify:revision',
  } as never) as { revisionId: string };
  f.v3.assignCanonicalLegalEntityToProject(f.finance, {
    projectId: f.project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'Bind project to its issuing company',
    idempotencyKey: 'owner-classify:assignment',
  });
  const tax = f.repository.createTaxProfile(f.finance, {
    name: 'No tax',
    currency: 'EUR',
    effectiveFrom: '2026-01-01',
    components: [{ name: 'No tax', basisPoints: 0 }],
  });
  const rule = f.repository.createBillingRule(f.finance, {
    projectId: f.project.id,
    legalEntityId: legacy.id,
    streamType: 'expense',
    cadenceType: 'monthly',
    taxProfileId: tax.id,
    currency: 'EUR',
    effectiveFrom: '2026-01-01',
  });
  const member = (
    f.sqlite
      .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
      .get(f.project.id, f.worker.userId) as { id: string }
  ).id;
  // Izac's rule on Alesayi: reimbursed at cost, recovered from the client at cost.
  new AssignmentExpensePolicyRepository(f.sqlite).create(f.finance, {
    projectMemberId: member,
    payer: 'worker',
    category: null,
    effectiveFrom: '2026-01-01',
    workerReimbursement: 'at_cost',
    clientRecovery: 'at_cost',
    reason: 'Receipts are recharged to the client as per receipt',
  });
  const expense = (category: string, amountMinor: bigint, currency = 'USD', spentOn = DAY) => {
    const row = f.repository.createExpense(f.worker, {
      projectId: f.project.id,
      spentOn,
      vendor: 'Vendor',
      category,
      description: `${category} receipt`,
      currency,
      amountMinor,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    f.repository.submitExpense(f.worker, row.id, row.version);
    return row.id;
  };
  const state = (id: string) =>
    f.sqlite
      .prepare(
        `SELECT approval_state,client_treatment,billing_treatment,commercial_classification_state,
                CAST(project_currency_amount_minor AS TEXT) project_currency_amount_minor,
                CAST(billing_amount_minor AS TEXT) billing_amount_minor,
                CAST(reimbursement_amount_minor AS TEXT) reimbursement_amount_minor,
                reimbursement_state,finance_approved_by
           FROM expense WHERE id=?`,
      )
      .get(id) as Record<string, string | null>;
  const ecb = (date: string, usd: string) =>
    storeEcbRates(f.sqlite, [{ date, rates: { USD: usd } }], new Date().toISOString());
  return { ...f, rule, member, expense, state, ecb };
}

describe('owner approval classifies expenses from the expense policy', () => {
  it('classifies a USD expense on a EUR project at the ECB rate and bills it on the expenses invoice', () => {
    const f = setup();
    f.ecb(DAY, '1.25'); // 1 EUR = 1.25 USD, so 1 USD = 0.8 EUR.
    const visa = f.expense('visa_permit', 10_533n);
    const taxi = f.expense('ground_transport', 5_006n);
    const result = f.repository.operationalApproveExpense(f.owner, visa, 'approved');
    expect(result.ownerClassification).toEqual({
      state: 'classified',
      perDiemCovered: false,
      conversion: 'created',
    });
    f.repository.operationalApproveExpense(f.owner, taxi, 'approved');
    expect(f.state(visa)).toEqual({
      approval_state: 'approved',
      client_treatment: 'reimbursable',
      billing_treatment: 'reimbursable_at_cost',
      commercial_classification_state: 'classified',
      project_currency_amount_minor: '8426',
      billing_amount_minor: '8426',
      reimbursement_amount_minor: '10533',
      reimbursement_state: 'pending',
      finance_approved_by: f.owner.userId,
    });
    expect(f.state(taxi)).toMatchObject({ billing_amount_minor: '4005' });
    const conversion = currentCurrencyConversion(f.sqlite, 'expense', visa, 'EUR');
    expect(conversion).toMatchObject({
      rateSource: 'ECB',
      rateDate: DAY,
      rate: '0.8',
      targetAmountMinor: '8426',
      confirmedBy: f.owner.userId,
    });
    // Audited on the existing classification revision path and on the finance approval.
    expect(
      f.sqlite
        .prepare('SELECT count(*) count FROM expense_classification_revision WHERE expense_id=?')
        .get(visa),
    ).toEqual({ count: 1 });
    const approval = f.sqlite
      .prepare(
        "SELECT details_json FROM audit_event WHERE entity_id=? AND action='expense.finance_approve'",
      )
      .get(visa) as { details_json: string };
    expect(JSON.parse(approval.details_json)).toMatchObject({
      combinedOwnerApproval: true,
      commercialClassificationState: 'classified',
      ownerApprovalClassification: { state: 'classified', conversion: 'created' },
    });
    const dry = f.repository.invoiceDraftDryRun(f.finance, f.rule.id, '2026-08-01', '2026-08-31');
    if (!dry.ok) throw new Error(`Dry run blocked: ${JSON.stringify(dry.reasons)}`);
    expect(dry.totals).toMatchObject({ currency: 'EUR', subtotalMinor: '12431' });
    expect(dry.lines.map((line) => [line.sourceId, line.subtotalMinor]).sort()).toEqual(
      [
        [visa, '8426'],
        [taxi, '4005'],
      ].sort(),
    );
  });

  it('never recharges a meals claim on a client per diem day, but still reimburses the worker', () => {
    const f = setup();
    f.ecb(DAY, '1.25');
    new AssignmentExtrasRepository(f.sqlite).set(f.owner, {
      projectMemberId: f.member,
      expectedVersion: 0,
      perDiemClientMinor: '5000',
      perDiemWorkerMinor: '4000',
    });
    const meals = f.expense('meals', 12_000n);
    const baggage = f.expense('other', 8_857n);
    expect(f.repository.operationalApproveExpense(f.owner, meals, 'approved')).toEqual({
      ownerClassification: { state: 'classified', perDiemCovered: true, conversion: 'created' },
    });
    f.repository.operationalApproveExpense(f.owner, baggage, 'approved');
    expect(f.state(meals)).toMatchObject({
      client_treatment: 'non_billable',
      billing_treatment: 'internal_non_billable',
      commercial_classification_state: 'classified',
      billing_amount_minor: '0',
      reimbursement_amount_minor: '12000',
      reimbursement_state: 'pending',
    });
    const reason = f.sqlite
      .prepare('SELECT reason FROM expense_classification_revision WHERE expense_id=?')
      .get(meals) as { reason: string };
    expect(reason.reason).toMatch(/^Client per diem in Extras covers 2026-08-20/u);
    // Other receipts on the same day follow the policy (recharged at cost).
    expect(f.state(baggage)).toMatchObject({
      client_treatment: 'reimbursable',
      billing_amount_minor: '7086',
    });
    const dry = f.repository.invoiceDraftDryRun(f.finance, f.rule.id, '2026-08-01', '2026-08-31');
    if (!dry.ok) throw new Error(`Dry run blocked: ${JSON.stringify(dry.reasons)}`);
    expect(
      dry.lines.filter((line) => line.sourceType === 'expense').map((line) => line.sourceId),
    ).toEqual([baggage]);
  });

  it('approves but leaves the expense unclassified and flagged when no ECB rate is stored', () => {
    const f = setup();
    const visa = f.expense('visa_permit', 10_533n);
    expect(f.repository.operationalApproveExpense(f.owner, visa, 'approved')).toEqual({
      ownerClassification: {
        state: 'needs_rate',
        sourceCurrency: 'USD',
        projectCurrency: 'EUR',
        spentOn: DAY,
      },
    });
    expect(f.state(visa)).toMatchObject({
      approval_state: 'approved',
      commercial_classification_state: 'unclassified',
      finance_approved_by: f.owner.userId,
    });
    expect(currentCurrencyConversion(f.sqlite, 'expense', visa, 'EUR')).toBeNull();
    const approval = f.sqlite
      .prepare(
        "SELECT details_json FROM audit_event WHERE entity_id=? AND action='expense.finance_approve'",
      )
      .get(visa) as { details_json: string };
    expect(JSON.parse(approval.details_json)).toMatchObject({
      ownerApprovalClassification: { state: 'needs_rate', sourceCurrency: 'USD' },
    });
  });

  it('keeps the PM and finance_admin approval path unchanged', () => {
    const f = setup();
    f.ecb(DAY, '1.25');
    const visa = f.expense('visa_permit', 10_533n);
    expect(f.repository.operationalApproveExpense(f.manager, visa, 'approved')).toEqual({
      ownerClassification: null,
    });
    expect(f.state(visa)).toMatchObject({
      approval_state: 'approved',
      commercial_classification_state: 'unclassified',
      finance_approved_by: null,
    });
    expect(currentCurrencyConversion(f.sqlite, 'expense', visa, 'EUR')).toBeNull();
    expect(() => f.repository.financeApproveExpense(f.finance, visa)).toThrow(/classified/u);
  });

  it('applies the project conditions with the ECB conversion from Finance', () => {
    const f = setup();
    f.ecb(DAY, '1.25');
    const visa = f.expense('visa_permit', 10_533n);
    f.repository.operationalApproveExpense(f.manager, visa, 'approved');
    const version = Number(
      (f.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(visa) as { version: number })
        .version,
    );
    const context = {
      sqlite: f.sqlite,
      repository: f.repository,
      principal: f.finance as Principal,
    } as unknown as Parameters<typeof applyProjectExpenseConditions>[0];
    applyProjectExpenseConditions(context, {
      projectId: f.project.id,
      source: { id: visa, version },
      requestKey: 'apply-conditions:visa',
    });
    expect(f.state(visa)).toMatchObject({
      commercial_classification_state: 'classified',
      client_treatment: 'reimbursable',
      project_currency_amount_minor: '8426',
      billing_amount_minor: '8426',
    });
    expect(currentCurrencyConversion(f.sqlite, 'expense', visa, 'EUR')).toMatchObject({
      rateSource: 'ECB',
      confirmedBy: f.finance.userId,
    });
  });
});
