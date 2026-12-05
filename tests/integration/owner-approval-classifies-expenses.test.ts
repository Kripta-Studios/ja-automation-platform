import { afterEach, describe, expect, it } from 'vitest';
import type { Principal } from '@ja/domain';
import {
  AssignmentExpensePolicyRepository,
  AssignmentExtrasRepository,
  claimCoverSkippedDays,
  currentCurrencyConversion,
  recordCurrencyConversion,
  storeEcbRates,
} from '@ja/database';
import { draftInvoiceTemplateSnapshot } from '../../apps/portal/src/lib/server/invoice-draft-preview.ts';
import { renderInvoiceTemplate } from '../../packages/invoice-templates/src/index.ts';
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
// Fixture setup is slow on the shared server: give each test room.
const SLOW = 240_000;
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

const DAY = '2026-08-20';
const ECB_08 = { rate: '0.8', rateSource: 'ECB' } as const;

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
  const expense = (
    category: string,
    amountMinor: bigint,
    currency = 'USD',
    spentOn = DAY,
    quantity?: { quantity: number; unitAmountMinor: bigint },
  ) => {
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
      ...(quantity ?? {}),
    } as never);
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
  /** Named Extras item on the person's current Extras version (plan 02 section 2.3). */
  const extrasItem = (item: {
    counted: 'day' | 'quantity';
    clientUnitMinor: number | null;
    workerUnitMinor: number | null;
    replaces: string[];
  }) => {
    // Saved through the Extras repository (named items, merged model): its real item row.
    const saved = new AssignmentExtrasRepository(f.sqlite).set(f.owner, {
      projectMemberId: member,
      expectedVersion: 0,
      items: [
        {
          kind: 'meals',
          counted: item.counted,
          clientUnitMinor: item.clientUnitMinor === null ? null : String(item.clientUnitMinor),
          workerUnitMinor: item.workerUnitMinor === null ? null : String(item.workerUnitMinor),
          replacesCategories: item.replaces,
        },
      ],
    });
    const stored = saved.extras?.items.find((entry) => entry.kind === 'meals');
    if (!stored) throw new Error('Extras item not saved');
    return stored.id;
  };
  return { ...f, rule, member, expense, state, ecb, extrasItem };
}

describe('owner approval classifies expenses from the expense policy', { timeout: SLOW }, () => {
  it('classifies a USD expense on a EUR project at the confirmed ECB rate and bills it on the expenses invoice', () => {
    const f = setup();
    f.ecb(DAY, '1.25'); // 1 EUR = 1.25 USD, so 1 USD = 0.8 EUR.
    const visa = f.expense('visa_permit', 10_533n);
    const taxi = f.expense('ground_transport', 5_006n);
    const result = f.repository.operationalApproveExpense(f.owner, visa, 'approved', undefined, {
      confirmation: ECB_08,
    });
    expect(result.ownerClassification).toEqual({
      state: 'classified',
      perDiemCovered: false,
      conversion: 'created',
    });
    f.repository.operationalApproveExpense(f.owner, taxi, 'approved', undefined, {
      confirmation: ECB_08,
    });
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
    expect(
      f.repository.operationalApproveExpense(f.owner, meals, 'approved', undefined, {
        confirmation: ECB_08,
      }),
    ).toEqual({
      ownerClassification: { state: 'classified', perDiemCovered: true, conversion: 'created' },
    });
    f.repository.operationalApproveExpense(f.owner, baggage, 'approved', undefined, {
      confirmation: ECB_08,
    });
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

describe(
  'ECB rate proposed and confirmed on owner approval (plan 04 section 7.2)',
  { timeout: SLOW },
  () => {
    it('proposes the ECB rate, refuses a stale confirmation and accepts a typed rate', () => {
      const f = setup();
      f.ecb(DAY, '1.25');
      const visa = f.expense('visa_permit', 10_533n);
      // Without a confirmation: approved, not billed, the proposal is returned.
      expect(f.repository.operationalApproveExpense(f.owner, visa, 'approved')).toEqual({
        ownerClassification: {
          state: 'needs_confirmation',
          sourceCurrency: 'USD',
          projectCurrency: 'EUR',
          spentOn: DAY,
          proposedRate: '0.8',
          rateDate: DAY,
        },
      });
      expect(f.state(visa)).toMatchObject({
        approval_state: 'approved',
        commercial_classification_state: 'unclassified',
      });
      expect(currentCurrencyConversion(f.sqlite, 'expense', visa, 'EUR')).toBeNull();

      // A confirmation claiming ECB with another rate refuses the whole approval.
      const taxi = f.expense('ground_transport', 5_006n);
      expect(() =>
        f.repository.operationalApproveExpense(f.owner, taxi, 'approved', undefined, {
          confirmation: { rate: '0.9', rateSource: 'ECB' },
        }),
      ).toThrow(/ECB rate changed/u);
      expect(f.state(taxi)).toMatchObject({
        approval_state: 'submitted',
        commercial_classification_state: 'unclassified',
      });

      // A rate the owner types is stored as manual and the expense is billed in the same step.
      expect(
        f.repository.operationalApproveExpense(f.owner, taxi, 'approved', undefined, {
          confirmation: { rate: '0.81', rateSource: 'manual' },
        }).ownerClassification,
      ).toMatchObject({ state: 'classified', conversion: 'created' });
      expect(f.state(taxi)).toMatchObject({
        client_treatment: 'reimbursable',
        billing_treatment: 'reimbursable_at_cost',
        billing_amount_minor: '4055',
      });
      expect(currentCurrencyConversion(f.sqlite, 'expense', taxi, 'EUR')).toMatchObject({
        rateSource: 'manual',
        rate: '0.81',
      });
    });

    it('refuses a rate confirmation from anyone but the owner', () => {
      const f = setup();
      f.ecb(DAY, '1.25');
      const visa = f.expense('visa_permit', 10_533n);
      expect(() =>
        f.repository.operationalApproveExpense(f.manager, visa, 'approved', undefined, {
          confirmation: { rate: '0.8', rateSource: 'ECB' },
        }),
      ).toThrow(/Only the owner/u);
    });
  },
);

describe('expense quantity x unit on both sides (plan 02 section 11)', { timeout: SLOW }, () => {
  it('bills 4 meals x 40.00 USD of the worker as 4 x 50.00 EUR to the client', () => {
    const f = setup();
    f.ecb(DAY, '1.25');
    const itemId = f.extrasItem({
      counted: 'quantity',
      clientUnitMinor: 5_000,
      workerUnitMinor: 4_000,
      replaces: ['meals'],
    });
    const meals = f.expense('meals', 16_000n, 'USD', DAY, { quantity: 4, unitAmountMinor: 4_000n });
    expect(
      f.sqlite
        .prepare('SELECT quantity,unit_amount_minor,amount_minor FROM expense WHERE id=?')
        .get(meals),
    ).toEqual({ quantity: 4, unit_amount_minor: 4_000, amount_minor: 16_000 });
    const result = f.repository.operationalApproveExpense(f.owner, meals, 'approved', undefined, {
      confirmation: ECB_08,
    });
    expect(result.ownerClassification).toMatchObject({
      state: 'classified',
      perDiemCovered: false,
      clientUnitPricing: { quantity: 4, unitMinor: '5000', totalMinor: '20000', currency: 'EUR' },
    });
    expect(f.state(meals)).toMatchObject({
      client_treatment: 'reimbursable',
      billing_treatment: 'allowance_per_diem',
      billing_amount_minor: '20000',
      // The cost stays the converted receipt; the worker is refunded what he paid.
      project_currency_amount_minor: '12800',
      reimbursement_amount_minor: '16000',
      reimbursement_state: 'pending',
    });
    expect(
      f.sqlite.prepare('SELECT assignment_extra_item_id FROM expense WHERE id=?').get(meals),
    ).toEqual({ assignment_extra_item_id: itemId });
    // Correct the receipt's exchange rate after owner approval. Its cost moves in EUR,
    // while the four client units still use the price frozen on the assignment item.
    const conversion = currentCurrencyConversion(f.sqlite, 'expense', meals, 'EUR');
    recordCurrencyConversion(f.sqlite, f.finance, {
      sourceKind: 'expense', sourceId: meals, targetCurrency: 'EUR', rate: '0.9',
      rateSource: 'manual', expectedCurrentId: conversion!.id, idempotencyKey: 'correct-meal-fx',
    });
    expect(f.state(meals)).toMatchObject({
      project_currency_amount_minor: '14400', billing_amount_minor: '20000', reimbursement_amount_minor: '16000',
    });
    const dry = f.repository.invoiceDraftDryRun(f.finance, f.rule.id, '2026-08-01', '2026-08-31');
    if (!dry.ok) throw new Error(JSON.stringify(dry.reasons));
    expect(dry.lines).toMatchObject([{ sourceId: meals, quantityNumerator: 4, unitPriceMinor: '5000', subtotalMinor: '20000' }]);
  });

  it('keeps the original units of USD receipts and displays exact EUR unit rates, including fractions of a cent', () => {
    const f = setup();
    f.ecb(DAY, '1.25');
    const exact = f.expense('ground_transport', 15000n, 'USD', DAY, { quantity: 3, unitAmountMinor: 5000n });
    const fractional = f.expense('other', 303n, 'USD', DAY, { quantity: 3, unitAmountMinor: 101n });
    for (const id of [exact, fractional]) {
      f.repository.operationalApproveExpense(f.owner, id, 'approved', undefined, { confirmation: ECB_08 });
    }
    const dry = f.repository.invoiceDraftDryRun(f.finance, f.rule.id, '2026-08-01', '2026-08-31');
    if (!dry.ok) throw new Error(JSON.stringify(dry.reasons));
    expect(dry.totals.subtotalMinor).toBe('12242');
    expect(dry.lines).toHaveLength(2);
    expect(dry.lines.find(line => line.sourceId === exact)).toMatchObject({
      quantityNumerator: 3, unitPriceMinor: '4000', subtotalMinor: '12000',
    });
    const draft = f.repository.createInvoiceDraft(f.finance, f.rule.id, '2026-08-01', '2026-08-31');
    const preview = f.repository.invoicePreview(f.finance, draft.id);
    const snapshot = draftInvoiceTemplateSnapshot(preview, 'es');
    const html = renderInvoiceTemplate(snapshot).lineBody;
    const row = html.split('<tr ').find(part => part.includes('data-invoice-source-id="' + fractional + '"'));
    expect(row).toContain('3,00</td>');
    expect(row).toMatch(/2,42[^<]*÷ 3/u);
    expect(row).toContain('3 x USD 1.01');
    // Old issued snapshots have their original one-lot row and never acquire the new display.
    const historical = snapshot.lines!.map(line => {
      if (line.source_id !== fractional) return line;
      const facts = JSON.parse(String(line.snapshot_json));
      delete facts.billedExpenseUnits;
      return { ...line, snapshot_json: JSON.stringify(facts) };
    });
    const oldHtml = renderInvoiceTemplate({ ...snapshot, lines: historical }).lineBody;
    expect(oldHtml).not.toContain('÷ 3');
    const oldRow = oldHtml.split('<tr ').find(part => part.includes('data-invoice-source-id="' + fractional + '"'));
    expect(oldRow).toContain('1,00</td>');
    expect(f.sqlite.prepare('SELECT count(*) n FROM invoice_source WHERE invoice_id=?').get(draft.id)).toEqual({ n: 2 });
  }, SLOW);

  it('charges a quantity expense with no item at cost and keeps single amounts unchanged', () => {
    const f = setup();
    const taxi = f.expense('ground_transport', 12_000n, 'EUR', DAY, {
      quantity: 3,
      unitAmountMinor: 4_000n,
    });
    const single = f.expense('other', 8_857n, 'EUR');
    f.repository.operationalApproveExpense(f.owner, taxi, 'approved');
    f.repository.operationalApproveExpense(f.owner, single, 'approved');
    expect(f.state(taxi)).toMatchObject({
      billing_treatment: 'reimbursable_at_cost',
      billing_amount_minor: '12000',
    });
    expect(f.state(single)).toMatchObject({
      billing_treatment: 'reimbursable_at_cost',
      billing_amount_minor: '8857',
    });
    expect(
      f.sqlite
        .prepare(
          'SELECT quantity,unit_amount_minor,assignment_extra_item_id FROM expense WHERE id=?',
        )
        .get(single),
    ).toEqual({ quantity: null, unit_amount_minor: null, assignment_extra_item_id: null });
  });

  it('refuses a quantity that does not match the amount, in the repository and the database', () => {
    const f = setup();
    expect(() =>
      f.expense('meals', 15_000n, 'USD', DAY, { quantity: 4, unitAmountMinor: 4_000n }),
    ).toThrow(/quantity x unit amount/u);
    expect(() =>
      f.expense('meals', 4_000_000n, 'USD', DAY, { quantity: 1000, unitAmountMinor: 4_000n }),
    ).toThrow(/1 to 999/u);
    const meals = f.expense('meals', 16_000n, 'USD', DAY, { quantity: 4, unitAmountMinor: 4_000n });
    expect(() =>
      f.sqlite.prepare('UPDATE expense SET amount_minor=15000 WHERE id=?').run(meals),
    ).toThrow(/quantity x unit amount/u);
  });

  it('edits a draft quantity and clears it when only the amount changes', () => {
    const f = setup();
    const row = f.repository.createExpense(f.worker, {
      projectId: f.project.id,
      spentOn: DAY,
      category: 'meals',
      description: 'Meals',
      currency: 'EUR',
      amountMinor: 16_000n,
      quantity: 4,
      unitAmountMinor: 4_000n,
      whoPaid: 'worker',
      receiptRequired: false,
    } as never);
    const quantityOf = () =>
      f.sqlite
        .prepare('SELECT quantity,unit_amount_minor,amount_minor,version FROM expense WHERE id=?')
        .get(row.id) as Record<string, number | null>;
    f.repository.updateExpense(f.worker, {
      id: row.id,
      version: 1,
      amountMinor: 25_000n,
      quantity: 5,
      unitAmountMinor: 5_000n,
    });
    expect(quantityOf()).toMatchObject({
      quantity: 5,
      unit_amount_minor: 5_000,
      amount_minor: 25_000,
    });
    f.repository.updateExpense(f.worker, { id: row.id, version: 2, amountMinor: 9_900n });
    expect(quantityOf()).toMatchObject({
      quantity: null,
      unit_amount_minor: null,
      amount_minor: 9_900,
    });
  });
});

describe('worker claim vs per diem (plan 02 section 10)', { timeout: SLOW }, () => {
  it('never charges the client and lets the owner pay the per diem or the claim', () => {
    const f = setup();
    new AssignmentExtrasRepository(f.sqlite).set(f.owner, {
      projectMemberId: f.member,
      expectedVersion: 0,
      perDiemClientMinor: '5000',
      perDiemWorkerMinor: '4000',
    });
    const first = f.expense('meals', 12_000n, 'EUR', DAY);
    const second = f.expense('meals', 9_000n, 'EUR', '2026-08-21');
    f.repository.operationalApproveExpense(f.owner, first, 'approved', undefined, {
      claimCover: 'per_diem',
    });
    f.repository.operationalApproveExpense(f.owner, second, 'approved', undefined, {
      claimCover: 'claim',
    });
    // Client side, automatic: neither claim reaches the invoice.
    for (const id of [first, second])
      expect(f.state(id)).toMatchObject({
        client_treatment: 'non_billable',
        billing_amount_minor: '0',
        commercial_classification_state: 'classified',
      });
    // Worker side, the owner's choice.
    expect(f.state(first)).toMatchObject({
      reimbursement_amount_minor: '0',
      reimbursement_state: 'not_applicable',
    });
    expect(f.state(second)).toMatchObject({
      reimbursement_amount_minor: '9000',
      reimbursement_state: 'pending',
    });
    const choices = f.sqlite
      .prepare(
        "SELECT entity_id,details_json FROM audit_event WHERE action='expense.claim_cover_choice' ORDER BY occurred_at",
      )
      .all() as Array<{ entity_id: string; details_json: string }>;
    expect(choices.map((row) => [row.entity_id, JSON.parse(row.details_json).choice])).toEqual([
      [first, 'per_diem'],
      [second, 'claim'],
    ]);
    // The per diem worker unit of the claim day is skipped, stored with the claim id.
    expect(
      claimCoverSkippedDays(f.sqlite, { projectId: f.project.id, workerId: f.worker.userId }),
    ).toEqual([{ expenseId: second, date: '2026-08-21', itemId: null }]);
    // Changing the mind after approval: pay the per diem for the second claim too.
    f.repository.chooseClaimCover(f.owner, second, 'per_diem');
    expect(f.state(second)).toMatchObject({
      reimbursement_amount_minor: '0',
      reimbursement_state: 'not_applicable',
    });
    expect(
      claimCoverSkippedDays(f.sqlite, { projectId: f.project.id, workerId: f.worker.userId }),
    ).toEqual([]);
  });

  it('refuses a cover choice when no per diem covers the claim', () => {
    const f = setup();
    const taxi = f.expense('ground_transport', 5_000n, 'EUR');
    expect(() =>
      f.repository.operationalApproveExpense(f.owner, taxi, 'approved', undefined, {
        claimCover: 'per_diem',
      }),
    ).toThrow(/No per diem/u);
    expect(f.state(taxi)).toMatchObject({ approval_state: 'submitted' });
  });
});
