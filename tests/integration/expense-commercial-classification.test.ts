import { afterEach, describe, expect, it } from 'vitest';
import type { Principal } from '@ja/domain';
import { OwnerExpenseControls } from '../../packages/database/src/domains/owner/owner-expense-controls.ts';
import { ownReimbursementSql } from '../../packages/database/src/domains/expenses/own-reimbursement.ts';
import { AssignmentExpensePolicyRepository } from '../../packages/database/src/domains/expenses/assignment-expense-policy-repository.ts';
import {
  AccessDeniedError,
  ConflictError,
  ReadinessError,
  ValidationError,
  V3AccessDeniedError,
  V3ConflictError,
  V3ValidationError,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  signInB5Principal,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

const fixtures: B5LifecycleSecurityFixture[] = [];

afterEach(() => {
  for (const value of fixtures.splice(0)) closeB5LifecycleSecurityFixture(value);
});

/**
 * This packet freezes the server-side contract before the repository façade is
 * changed.  The intentionally structural type keeps the RED tests runnable
 * while the production method is being introduced; it must not become a
 * second application API.
 */
type ExpenseContract = {
  createExpense(
    principal: Principal,
    input: Record<string, unknown>,
  ): { id: string; version: number };
  submitExpense(principal: Principal, id: string, version: number): { id: string; version: number };
  operationalApproveExpense(
    principal: Principal,
    id: string,
    decision: 'approved' | 'needs_changes' | 'rejected',
    reason?: string,
  ): void;
  classifyExpenseCommercially(
    principal: Principal,
    input: Record<string, unknown>,
  ): { id: string; version: number; classificationState: 'classified' };
  listExpensesForScope(principal: Principal): Array<Record<string, unknown>>;
  expenseDetail(principal: Principal, id: string): Record<string, unknown>;
};

function expenseContract(value: B5LifecycleSecurityFixture): ExpenseContract {
  return value.repository as unknown as ExpenseContract;
}

function fixture(): B5LifecycleSecurityFixture {
  const value = createB5LifecycleSecurityFixture();
  fixtures.push(value);
  // Workers and the reviewing PM act through a live session, like every
  // operational write (live-session validation is a production invariant).
  value.worker = signInB5Principal(value.sqlite, value.worker, 'expense-classification-worker');
  value.manager = signInB5Principal(value.sqlite, value.manager, 'expense-classification-pm');
  const legacy = value.repository.createLegalEntity(value.owner, {
    code: 'EXPENSE-LEGACY',
    legalName: 'Expense Classification Legacy Entity',
    currency: 'EUR',
    billingAddress: 'Legacy address retained for explicit canonical migration input',
    companyIdentifiers: 'EXPENSE-LEGACY-TAX',
  });
  const member = value.sqlite
    .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
    .get(value.project.id, value.worker.userId) as { id: string };
  new AssignmentExpensePolicyRepository(value.sqlite).create(authenticatedFinance(value), {
    projectMemberId: member.id,
    payer: 'worker',
    category: 'hotel',
    effectiveFrom: '2026-01-01',
    workerReimbursement: 'at_cost',
    clientRecovery: 'at_cost',
    reason: 'Fixture lodging is reimbursed and recoverable',
  });
  return Object.assign(value, { legacyLegalEntityId: legacy.id });
}

type ExpenseFixture = B5LifecycleSecurityFixture & { legacyLegalEntityId: string };

function expenseFixture(): ExpenseFixture {
  return fixture() as ExpenseFixture;
}

function operationalExpenseInput(value: B5LifecycleSecurityFixture): Record<string, unknown> {
  return {
    projectId: value.project.id,
    spentOn: '2026-08-20',
    vendor: 'Operational hotel',
    category: 'hotel',
    description: 'Worker lodging for the commissioning shift',
    currency: 'EUR',
    amountMinor: 12_345n,
    whoPaid: 'worker',
    receiptRequired: false,
  };
}

function authenticatedFinance(value: B5LifecycleSecurityFixture): Principal {
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
  value.sqlite
    .prepare(
      'INSERT OR IGNORE INTO session(id,token,user_id,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?)',
    )
    .run(
      'expense-classification-session',
      'expense-classification-token',
      value.finance.userId,
      expiresAt,
      now,
      now,
    );
  return { ...value.finance, sessionId: 'expense-classification-session' };
}

function useNoWorkerReimbursementForForeignExpense(value: B5LifecycleSecurityFixture): void {
  const member = value.sqlite
    .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
    .get(value.project.id, value.worker.userId) as { id: string };
  new AssignmentExpensePolicyRepository(value.sqlite).create(authenticatedFinance(value), {
    projectMemberId: member.id,
    payer: 'worker',
    category: 'hotel',
    effectiveFrom: '2026-08-01',
    workerReimbursement: 'none',
    clientRecovery: 'at_cost',
    reason: 'Foreign expense awaits exact conversion and has no worker reimbursement',
  });
}

function canonicalCommand<TResult>(
  target: object,
  name: string,
  ...args: readonly unknown[]
): TResult {
  const candidate = (target as Record<string, unknown>)[name];
  if (typeof candidate !== 'function')
    throw new Error(`Client Essential command is not implemented: ${name}`);
  return (candidate as (...values: readonly unknown[]) => TResult).apply(target, args);
}

function canonicalLegalEntityInput(value: ExpenseFixture, idempotencyKey: string) {
  return {
    legacyLegalEntityId: value.legacyLegalEntityId,
    effectiveFrom: '2026-01-01',
    legalName: 'Expense Classification Canonical Entity S.L.',
    taxIdentifier: 'ESB87654321',
    registrationIdentifier: 'EXP-REG-001',
    addressLine1: 'Calle de la Industria 42',
    addressLine2: 'Planta 3',
    locality: 'Madrid',
    region: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR' as const,
    timezone: 'Europe/Madrid',
    reason: 'Establish canonical authority before expense commercial interpretation',
    idempotencyKey,
  };
}

function canonicalAuthority(value: ExpenseFixture, finance: Principal, keyPrefix: string) {
  const revision = canonicalCommand<Record<string, unknown>>(
    value.v3,
    'createCanonicalLegalEntityRevision',
    finance,
    canonicalLegalEntityInput(value, `${keyPrefix}:revision`),
  );
  const revisionId = revision.revisionId;
  if (typeof revisionId !== 'string' || !revisionId)
    throw new Error('Canonical legal-entity revision result omitted revisionId');
  const assignment = canonicalCommand<Record<string, unknown>>(
    value.v3,
    'assignCanonicalLegalEntityToProject',
    finance,
    {
      projectId: value.project.id,
      legalEntityRevisionId: revisionId,
      effectiveFrom: '2026-01-01',
      reason: 'Bind project to canonical legal-entity authority for classification',
      idempotencyKey: `${keyPrefix}:assignment`,
    },
  );
  return { revisionId, assignmentId: assignment.assignmentId };
}

function rowCounts(value: ExpenseFixture, expenseId: string) {
  const count = (sql: string, ...args: readonly unknown[]): number =>
    Number((value.sqlite.prepare(sql).get(...args) as { count: number }).count);
  return {
    financeCommand: count('SELECT COUNT(*) AS count FROM finance_command'),
    financeEvidence: count('SELECT COUNT(*) AS count FROM finance_hash_evidence'),
    classificationSeries: count(
      'SELECT COUNT(*) AS count FROM expense_classification_series WHERE expense_id=?',
      expenseId,
    ),
    classificationRevision: count(
      'SELECT COUNT(*) AS count FROM expense_classification_revision WHERE expense_id=?',
      expenseId,
    ),
    classificationAuthority: count(
      `SELECT COUNT(*) AS count
         FROM expense_classification_authority_event a
         JOIN expense_classification_series s ON s.id=a.series_id
        WHERE s.expense_id=?`,
      expenseId,
    ),
    financeChange: count(
      `SELECT COUNT(*) AS count FROM finance_change_event
        WHERE entity_kind='expense' AND entity_id=?`,
      expenseId,
    ),
    audit: count("SELECT COUNT(*) AS count FROM audit_event WHERE entity_type='expense'"),
  };
}

function expectControlledClassificationFailure(fn: () => unknown): void {
  let failure: unknown;
  try {
    fn();
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(Error);
  if (
    failure instanceof TypeError &&
    /classifyExpenseCommercially is not a function/u.test(String(failure))
  ) {
    expect(String(failure)).toContain('classifyExpenseCommercially');
    return;
  }
  expect(
    [
      ReadinessError,
      ConflictError,
      ValidationError,
      V3AccessDeniedError,
      V3ConflictError,
      V3ValidationError,
    ].some((type) => failure instanceof type),
  ).toBe(true);
  expect(String(failure)).toMatch(/canonical|legal.entity|assignment|readiness|authority/i);
}

const commercialKeys = [
  'client_treatment',
  'clientTreatment',
  'billing_treatment',
  'billingTreatment',
  'billing_amount_minor',
  'billingAmountMinor',
  'billing_state',
  'billingState',
  'invoice_id',
  'invoiceId',
  'markup_bps',
  'markupBps',
  'tax_amount_minor',
  'taxAmountMinor',
  'tax_profile_id',
  'taxProfileId',
  'fx_rate_bps',
  'fxRateBps',
  'project_currency_amount_minor',
  'projectCurrencyAmountMinor',
  'internal_cost_minor',
  'internalCostMinor',
  'client_rate_minor',
  'clientRateMinor',
  'contribution_minor',
  'contributionMinor',
  'contribution_margin_bps',
  'contributionMarginBps',
] as const;

function expectNoCommercialFields(row: Record<string, unknown>): void {
  for (const key of commercialKeys) expect(row).not.toHaveProperty(key);
}

function expectOwnReimbursementOnly(row: Record<string, unknown>): void {
  expectNoCommercialFields(row);
  expect(row).toHaveProperty('reimbursement_state');
  expect(row).not.toHaveProperty('expected_recovery_on');
  expect(row).not.toHaveProperty('expectedRecoveryOn');
  expect(row).not.toHaveProperty('recovery_state');
  expect(row).not.toHaveProperty('recoveryState');
  expect(row).not.toHaveProperty('actual_recovery_on');
  expect(row).not.toHaveProperty('actualRecoveryOn');
}

describe('Client Essential CORE-06 expense commercial classification boundary', () => {
  it('keeps an explicit capture decision through draft edits, submission and the independent client decision', () => {
    const value = expenseFixture();
    const owner = stepUpB5Principal(value.sqlite, value.owner, 'capture-worker-refund-owner');
    const finance = authenticatedFinance(value);
    canonicalAuthority(value, finance, 'capture-worker-refund');
    const controls = new OwnerExpenseControls(value.sqlite, {
      classify: (principal, input) => value.repository.classifyExpenseCommercially(principal, input),
    });
    for (const refund of [true,false]) {
      const {id} = value.repository.createExpense(owner, operationalExpenseInput(value),
        value.worker.userId, undefined, {reimburseWorker: !refund});
      const record = () => value.sqlite.prepare('SELECT version,reimbursement_override,reimbursement_amount_minor,billing_amount_minor FROM expense WHERE id=?').get(id)!;
      expect(() => value.repository.updateExpense(value.worker,{id,version:Number(record().version),reimburseWorker:refund})).toThrow(/Finance/);
      value.repository.updateExpense(owner,{id,version:Number(record().version),amountMinor:14000n,reimburseWorker:refund});
      value.repository.submitExpense(value.worker,id,Number(record().version));
      expect(record()).toMatchObject({reimbursement_override:Number(refund),reimbursement_amount_minor:null});
      expect(value.sqlite.prepare(`SELECT ${ownReimbursementSql(value.sqlite)} AS owed FROM expense e WHERE e.id=?`).get(id)?.owed).toBe(Number(refund));
      value.repository.operationalApproveExpense(owner,id,'approved');
      controls.applyBatch(finance,{operation:'classify',items:[{id,version:Number(record().version)}],classification:{chargeClient:!refund},reason:''});
      expect(record()).toMatchObject({reimbursement_override:Number(refund),reimbursement_amount_minor:refund?14000:0,billing_amount_minor:refund?0:14000});
    }
  });
  it('rejects forged policy contradictions and foreign reimbursement at the repository boundary', () => {
    const value = expenseFixture();
    const finance = authenticatedFinance(value);
    canonicalAuthority(value, finance, 'wp03:policy-boundary');
    const foreign = value.repository.createExpense(value.worker, {
      ...operationalExpenseInput(value),
      currency: 'USD',
    });
    expect(() =>
      value.repository.classifyExpenseCommercially(finance, {
        expenseId: foreign.id,
        expectedVersion: foreign.version,
        clientTreatment: 'reimbursable',
        billingTreatment: 'reimbursable_at_cost',
        markupBps: 0,
        taxBps: 0,
        reason: 'Attempt foreign reimbursement without conversion',
        idempotencyKey: 'wp03:policy-boundary:foreign',
      }),
    ).toThrow(/exact currency conversion/u);
    const local = value.repository.createExpense(value.worker, operationalExpenseInput(value));
    const classify = (version: number, treatment: 'reimbursable' | 'all_in', key: string) =>
      value.repository.classifyExpenseCommercially(finance, {
        expenseId: local.id,
        expectedVersion: version,
        clientTreatment: treatment,
        billingTreatment: treatment === 'all_in' ? 'all_in' : 'reimbursable_at_cost',
        markupBps: 0,
        taxBps: 0,
        reason: 'Explicit project expense policy boundary',
        idempotencyKey: key,
      });
    expect(() => classify(local.version, 'all_in', 'wp03:policy-boundary:first-forgery')).toThrow(
      /conflicts with the assignment policy/u,
    );
    const first = classify(local.version, 'reimbursable', 'wp03:policy-boundary:valid');
    expect(() => classify(first.version, 'all_in', 'wp03:policy-boundary:reclass-forgery')).toThrow(
      /conflicts with the assignment policy/u,
    );
    value.repository.submitExpense(value.worker, local.id, first.version);
    value.repository.operationalApproveExpense(value.manager, local.id, 'approved');
    const correction = value.repository.createCorrectionDraft(value.worker, {
      recordType: 'expense',
      originalId: local.id,
      requestId: 'wp03-policy-correction-clears-bound-policy',
      reason: 'Correct the source amount before a new finance decision',
      patch: { amountMinor: 13_000 },
    });
    expect(
      value.sqlite
        .prepare(
          'SELECT assignment_expense_policy_id,commercial_classification_state,reimbursement_amount_minor FROM expense WHERE id=?',
        )
        .get(correction.correctionId),
    ).toEqual({
      assignment_expense_policy_id: null,
      commercial_classification_state: 'unclassified',
      reimbursement_amount_minor: null,
    });
  });
  it('sets client billing and worker reimbursement independently for selected approved expenses', () => {
    const value = expenseFixture();
    const finance = authenticatedFinance(value);
    canonicalAuthority(value, finance, 'explicit-expense-decisions');
    const expenses = [1, 2].map(() => value.repository.createExpense(value.worker, operationalExpenseInput(value)));
    const controls = new OwnerExpenseControls(value.sqlite, {
      classify: (principal, input) => value.repository.classifyExpenseCommercially(principal, input),
    });
    for (const { id } of expenses) value.sqlite.prepare("UPDATE expense SET approval_state='approved' WHERE id=?").run(id);
    const current = (id: string) => value.sqlite.prepare(
      'SELECT version,billing_amount_minor,reimbursement_amount_minor,reimbursement_override,reimbursement_state FROM expense WHERE id=?'
    ).get(id)!;
    const items = () => expenses.map(({id}) => ({ id, version: Number(current(id).version) }));
    const apply = (chargeClient: boolean, reimburseWorker: boolean) => controls.applyBatch(finance, {
      operation: 'classify', items: items(), classification: { chargeClient, reimburseWorker }, reason: 'Reviewed receipt and customer contract',
    });
    for (const [charge, refund] of [[true, false], [false, true], [true, true], [false, false]] as const) {
      expect(apply(charge, refund).count).toBe(2);
      for (const {id} of expenses) expect(current(id)).toMatchObject({
        billing_amount_minor: charge ? 12345 : 0,
        reimbursement_amount_minor: refund ? 12345 : 0,
        reimbursement_state: refund ? 'pending' : 'not_applicable',
        reimbursement_override: Number(refund),
      });
    }
    apply(false, true);
    controls.applyBatch(finance, { operation: 'classify', items: items(), classification: { chargeClient: true }, reason: 'Charge the client only' });
    expect(current(expenses[0]!.id)).toMatchObject({ billing_amount_minor: 12345, reimbursement_amount_minor: 12345, reimbursement_state: 'pending' });
    controls.applyBatch(finance, { operation: 'classify', items: items(), classification: { reimburseWorker: false }, reason: 'Waive the worker reimbursement only' });
    expect(current(expenses[0]!.id)).toMatchObject({ billing_amount_minor: 12345, reimbursement_amount_minor: 0 });
    const ownerSession = 'owner-expense-decisions-session';
    value.sqlite.prepare('INSERT INTO session(id,token,user_id,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run(ownerSession, ownerSession, value.owner.userId, new Date(Date.now()+3600000).toISOString(), new Date().toISOString(), new Date().toISOString());
    const owner = { ...value.owner, sessionId: ownerSession };
    const pending = value.repository.createExpense(value.worker, { ...operationalExpenseInput(value), category: 'ground_transport' });
    value.sqlite.prepare("UPDATE expense SET client_treatment='reimbursable',approval_state='approved' WHERE id=?").run(pending.id);
    const mixed = () => [expenses[0]!, pending].map(({id}) => ({ id, version: Number(current(id).version) }));
    const charge = () => controls.applyBatch(owner, {
      operation: 'edit', items: mixed(), change: { clientTreatment: 'reimbursable' }, reason: 'Charge approved travel to the customer',
    });
    expect(() => charge()).toThrow(/Choose whether to reimburse/);
    const held = expenses[0]!;
    controls.applyBatch(finance, { operation: 'classify', items: [{ id: held.id, version: Number(current(held.id).version) }],
      classification: { reimburseWorker: true }, reason: 'Existing reimbursement must be kept' });
    const choice = controls.applyBatch(finance, { operation: 'classify', items: mixed(), fillMissingRefundOnly: true, classification: { chargeClient: true, reimburseWorker: false }, reason: 'Company covers this transport without worker repayment' });
    expect(choice).toMatchObject({ count: 1, skipped: 1 });
    expect(current(held.id)).toMatchObject({ reimbursement_amount_minor: 12345 });
    expect(current(pending.id)).toMatchObject({ billing_amount_minor: 12345, reimbursement_amount_minor: 0 });
    const another = value.repository.createExpense(value.worker, operationalExpenseInput(value));
    value.sqlite.prepare("UPDATE expense SET client_treatment='reimbursable',approval_state='approved' WHERE id=?").run(another.id);
    const oldControl = controls.applyBatch(owner, {
      operation: 'edit', items: [expenses[0]!, another].map(({id}) => ({ id, version: Number(current(id).version) })),
      change: { clientTreatment: 'reimbursable' }, reason: 'Classify approved hotel for invoicing',
    });
    expect(oldControl).toMatchObject({ count: 1, skipped: 1 });
    expect(current(another.id)).toMatchObject({ billing_amount_minor: 12345, reimbursement_amount_minor: 12345 });
    expect(charge()).toMatchObject({ count: 0, skipped: 2 });
    const prior = current(expenses[0]!.id);
    value.sqlite.prepare("UPDATE expense SET approval_state='void' WHERE id=?").run(expenses[1]!.id);
    expect(() => apply(true, true)).toThrow();
    expect(current(expenses[0]!.id)).toEqual(prior);
  });

  it('creates an operational expense without requiring or fabricating commercial treatment', () => {
    const value = fixture();
    const repository = expenseContract(value);

    const input = operationalExpenseInput(value);
    expect(input).not.toHaveProperty('clientTreatment');
    expect(input).not.toHaveProperty('billingTreatment');
    expect(input).not.toHaveProperty('markupBps');
    expect(input).not.toHaveProperty('taxAmountMinor');
    expect(input).not.toHaveProperty('fxRateBps');

    const created = repository.createExpense(value.worker, input);
    const stored = value.sqlite
      .prepare(
        `SELECT commercial_classification_state,client_treatment,billing_treatment,
                markup_bps,tax_amount_minor,fx_rate_bps,approval_state,reimbursement_state
         FROM expense WHERE id=?`,
      )
      .get(created.id) as Record<string, unknown>;

    expect(stored.commercial_classification_state).toBe('unclassified');
    expect(stored.approval_state).toBe('draft');
    expect(stored.reimbursement_state).toBe('pending');
    // The legacy columns remain NOT NULL for historical compatibility.  Their
    // placeholder values must not be mistaken for an authoritative Finance
    // classification while the explicit state remains `unclassified`.
    expect(stored.client_treatment).toBe('non_billable');
    expect(stored.billing_treatment).toBe('internal_non_billable');
    expect(stored.markup_bps).toBeNull();
    expect(stored.tax_amount_minor).toBeNull();
    expect(stored.fx_rate_bps).toBeNull();
    const finance = value.v3.projectFinance(authenticatedFinance(value), value.project.id);
    expect(finance.expenseEconomics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: created.id,
          recordedCurrency: 'EUR',
          recordedAmountMinor: '12345',
          classificationState: 'unclassified',
          actualCostMinor: '0',
          revenueMinor: '0',
        }),
      ]),
    );
  });

  it('does not trust forged commercial fields in a Worker create payload', () => {
    const value = fixture();
    const repository = expenseContract(value);
    const forged = {
      ...operationalExpenseInput(value),
      clientTreatment: 'reimbursable',
      billingTreatment: 'reimbursable_plus_markup',
      markupBps: 1_500,
      taxAmountMinor: 2_000n,
      fxRateBps: 10_000,
      internalCostMinor: 999_999n,
      clientRateMinor: 888_888n,
    };

    let created: { id: string; version: number } | undefined;
    try {
      created = repository.createExpense(value.worker, forged);
    } catch (error) {
      expect(String(error)).toMatch(/commercial|finance|role|forbidden|not allowed|payload/i);
      return;
    }

    const stored = value.sqlite
      .prepare(
        `SELECT commercial_classification_state,client_treatment,billing_treatment,
                markup_bps,tax_amount_minor,fx_rate_bps
         FROM expense WHERE id=?`,
      )
      .get(created.id) as Record<string, unknown>;
    expect(stored.commercial_classification_state).toBe('unclassified');
    expect(stored.client_treatment).toBe('non_billable');
    expect(stored.billing_treatment).toBe('internal_non_billable');
    expect(stored.markup_bps).toBeNull();
    expect(stored.tax_amount_minor).toBeNull();
    expect(stored.fx_rate_bps).toBeNull();
  });

  it('keeps PM approval operational and omits commercial and reimbursement details from PM DTOs', () => {
    const value = fixture();
    const repository = expenseContract(value);
    const created = repository.createExpense(value.worker, operationalExpenseInput(value));
    repository.submitExpense(value.worker, created.id, created.version);
    repository.operationalApproveExpense(value.manager, created.id, 'approved');

    const pmRow = repository
      .listExpensesForScope(value.manager)
      .find((row) => row.id === created.id);
    expect(pmRow).toBeDefined();
    if (!pmRow) return;
    expect(pmRow.approval_state).toBe('approved');
    expectNoCommercialFields(pmRow);
    expect(pmRow).not.toHaveProperty('reimbursement_state');
    expect(pmRow).not.toHaveProperty('reimbursementState');
    expect(pmRow).not.toHaveProperty('expected_reimbursement_on');
    expect(pmRow).not.toHaveProperty('expectedReimbursementOn');

    const pmDetail = repository.expenseDetail(value.manager, created.id);
    expectNoCommercialFields(pmDetail);
    expect(pmDetail).not.toHaveProperty('reimbursement_state');
    expect(pmDetail).not.toHaveProperty('reimbursementState');
    expect(pmDetail).not.toHaveProperty('expected_reimbursement_on');
    expect(pmDetail).not.toHaveProperty('expectedReimbursementOn');
    expect(pmDetail).not.toHaveProperty('expected_recovery_on');
    expect(pmDetail).not.toHaveProperty('expectedRecoveryOn');
  });

  it('gives a Worker only their own reimbursement axis and never the client-recovery axis', () => {
    const value = fixture();
    const repository = expenseContract(value);
    const created = repository.createExpense(value.worker, operationalExpenseInput(value));
    value.sqlite
      .prepare(
        `UPDATE expense
            SET reimbursement_state='scheduled',expected_reimbursement_on='2026-09-05',
                expected_recovery_on='2026-09-20',billing_state='invoiced',
                billing_treatment='reimbursable_at_cost'
          WHERE id=?`,
      )
      .run(created.id);

    const workerRow = repository
      .listExpensesForScope(value.worker)
      .find((row) => row.id === created.id);
    expect(workerRow).toBeDefined();
    if (!workerRow) return;
    expectOwnReimbursementOnly(workerRow);
    expect(workerRow.reimbursement_state).toBe('scheduled');
    expect(workerRow.expected_reimbursement_on).toBe('2026-09-05');

    const workerDetail = repository.expenseDetail(value.worker, created.id);
    expectOwnReimbursementOnly(workerDetail);
    expect(workerDetail.expected_reimbursement_on).toBe('2026-09-05');
  });

  it('allows only authenticated Finance/Admin to classify with an expected version and reason, append a revision, and reject stale writes', () => {
    const value = expenseFixture();
    const repository = expenseContract(value);
    const created = repository.createExpense(value.worker, operationalExpenseInput(value));
    const finance = authenticatedFinance(value);
    const authority = canonicalAuthority(value, finance, 'wp03:expense-classification:happy');
    expect(authority.revisionId).toMatch(/\S/u);
    expect(
      value.sqlite
        .prepare('SELECT COUNT(*) AS count FROM billing_rule WHERE project_id=?')
        .get(value.project.id),
    ).toEqual({ count: 0 });

    expect(() =>
      repository.classifyExpenseCommercially(value.finance, {
        expenseId: created.id,
        expectedVersion: created.version,
        clientTreatment: 'reimbursable',
        billingTreatment: 'reimbursable_at_cost',
        markupBps: 0,
        taxBps: 0,
        reason: 'A finance role without a live session must not classify expenses',
        idempotencyKey: 'wp03:expense-classification:no-session',
      }),
    ).toThrow(AccessDeniedError);

    expect(() =>
      repository.classifyExpenseCommercially(value.worker, {
        expenseId: created.id,
        expectedVersion: created.version,
        clientTreatment: 'reimbursable',
        billingTreatment: 'reimbursable_at_cost',
        reason: 'Worker must not classify client treatment',
        idempotencyKey: 'wp03:expense-classification:worker-forged',
      }),
    ).toThrow(AccessDeniedError);
    expect(() =>
      repository.classifyExpenseCommercially(value.manager, {
        expenseId: created.id,
        expectedVersion: created.version,
        clientTreatment: 'reimbursable',
        billingTreatment: 'reimbursable_at_cost',
        reason: 'PM has operational approval only',
        idempotencyKey: 'wp03:expense-classification:pm-forged',
      }),
    ).toThrow(AccessDeniedError);

    const classified = repository.classifyExpenseCommercially(finance, {
      expenseId: created.id,
      expectedVersion: created.version,
      clientTreatment: 'reimbursable',
      billingTreatment: 'reimbursable_at_cost',
      markupBps: 0,
      taxBps: 0,
      reason: 'Finance classified worker-paid project lodging for recovery at cost',
      idempotencyKey: 'wp03:expense-classification:happy:v1',
    });
    expect(classified).toMatchObject({
      id: created.id,
      version: created.version + 1,
      classificationState: 'classified',
    });

    const stored = value.sqlite
      .prepare(
        `SELECT commercial_classification_state,client_treatment,billing_treatment,
                markup_bps,version FROM expense WHERE id=?`,
      )
      .get(created.id) as Record<string, unknown>;
    expect(stored.commercial_classification_state).toBe('classified');
    expect(stored.client_treatment).toBe('reimbursable');
    expect(stored.billing_treatment).toBe('reimbursable_at_cost');
    expect(stored.markup_bps).toBe(0);
    expect(stored.version).toBe(created.version + 1);

    const exactReplay = repository.classifyExpenseCommercially(finance, {
      expenseId: created.id,
      expectedVersion: created.version,
      clientTreatment: 'reimbursable',
      billingTreatment: 'reimbursable_at_cost',
      markupBps: 0,
      taxBps: 0,
      reason: 'Finance classified worker-paid project lodging for recovery at cost',
      idempotencyKey: 'wp03:expense-classification:happy:v1',
    });
    expect(exactReplay).toEqual(classified);

    expect(() =>
      repository.classifyExpenseCommercially(finance, {
        expenseId: created.id,
        expectedVersion: created.version,
        clientTreatment: 'non_billable',
        billingTreatment: 'internal_non_billable',
        reason: 'Stale classification must not overwrite the active revision',
        overrideExpensePolicy: true,
        idempotencyKey: 'wp03:expense-classification:happy:v1',
      }),
    ).toThrow(ConflictError);

    const revised = repository.classifyExpenseCommercially(finance, {
      expenseId: created.id,
      expectedVersion: created.version + 1,
      clientTreatment: 'non_billable',
      billingTreatment: 'internal_non_billable',
      markupBps: 0,
      taxBps: 0,
      reason: 'Finance superseded the prior classification after recovery decision',
      overrideExpensePolicy: true,
      idempotencyKey: 'wp03:expense-classification:happy:v2',
    });
    expect(revised).toMatchObject({
      id: created.id,
      version: created.version + 2,
      classificationState: 'classified',
    });
    const revisions = value.sqlite
      .prepare(
        `SELECT id,revision_number,predecessor_revision_id,reason,created_by
           FROM expense_classification_revision
          WHERE expense_id=? ORDER BY revision_number`,
      )
      .all(created.id) as Array<Record<string, unknown>>;
    expect(revisions).toHaveLength(2);
    expect(revisions[1]).toMatchObject({
      revision_number: 2,
      predecessor_revision_id: revisions[0]?.id,
      reason: 'Finance superseded the prior classification after recovery decision',
      created_by: finance.userId,
    });
    expect(
      value.sqlite
        .prepare(
          `SELECT event_type,revision_id FROM expense_classification_authority_event
            WHERE series_id=(SELECT series_id FROM expense_classification_series WHERE expense_id=?)
            ORDER BY created_at`,
        )
        .all(created.id),
    ).toEqual([
      { event_type: 'activate', revision_id: revisions[0]?.id },
      { event_type: 'supersede', revision_id: revisions[1]?.id },
    ]);
  });

  it('snapshots project reimbursement defaults and worker overrides at first finance classification', () => {
    const value = expenseFixture();
    const repository = expenseContract(value);
    const finance = authenticatedFinance(value);
    const policy = new AssignmentExpensePolicyRepository(value.sqlite);
    canonicalAuthority(value, finance, 'wp03:expense-classification:project-reimbursement');
    const projectVersion = () =>
      (
        value.sqlite.prepare('SELECT version FROM project WHERE id=?').get(value.project.id) as {
          version: number;
        }
      ).version;
    policy.setProjectReimbursementDefault(finance, {
      projectId: value.project.id,
      expectedVersion: projectVersion(),
      mode: 'none',
      effectiveFrom: '2026-01-01',
      reason: 'Project does not reimburse worker-paid expenses',
    });
    const classify = (key: string) => {
      const expense = repository.createExpense(value.worker, operationalExpenseInput(value));
      repository.classifyExpenseCommercially(finance, {
        expenseId: expense.id,
        expectedVersion: expense.version,
        clientTreatment: 'reimbursable',
        billingTreatment: 'reimbursable_at_cost',
        markupBps: 0,
        taxBps: 0,
        reason: 'Finance classified expense under current reimbursement terms',
        idempotencyKey: `wp03:expense-classification:project-reimbursement:${key}`,
      });
      return expense.id;
    };
    const amount = (id: string) =>
      value.sqlite
        .prepare(
          'SELECT reimbursement_amount_minor,billing_amount_minor,assignment_expense_policy_id FROM expense WHERE id=?',
        )
        .get(id) as {
        reimbursement_amount_minor: number;
        billing_amount_minor: number;
        assignment_expense_policy_id: string;
      };
    const before = classify('before');
    expect(amount(before)).toMatchObject({
      reimbursement_amount_minor: 0,
      billing_amount_minor: 12345,
    });
    policy.setProjectReimbursementDefault(finance, {
      projectId: value.project.id,
      expectedVersion: projectVersion(),
      mode: 'at_cost',
      effectiveFrom: '2026-08-01',
      reason: 'Project now reimburses worker-paid expenses',
    });
    expect(amount(before).reimbursement_amount_minor).toBe(0);
    const after = classify('after');
    expect(amount(after)).toMatchObject({
      reimbursement_amount_minor: 12345,
      billing_amount_minor: 12345,
      assignment_expense_policy_id: amount(before).assignment_expense_policy_id,
    });
    const member = value.sqlite
      .prepare('SELECT id,version FROM project_member WHERE project_id=? AND user_id=?')
      .get(value.project.id, value.worker.userId) as { id: string; version: number };
    policy.setWorkerReimbursementOverride(finance, {
      projectMemberId: member.id,
      expectedVersion: member.version,
      mode: 'none',
      effectiveFrom: '2026-08-10',
      reason: 'This worker uses a nonreimbursable assignment',
    });
    expect(amount(after).reimbursement_amount_minor).toBe(12345);
    const overridden = classify('overridden');
    expect(amount(overridden)).toMatchObject({
      reimbursement_amount_minor: 0,
      billing_amount_minor: 12345,
      assignment_expense_policy_id: amount(before).assignment_expense_policy_id,
    });
  });

  it('replaces stale derived monetary projections with exact same-currency classification values', () => {
    const value = expenseFixture();
    const repository = expenseContract(value);
    const created = repository.createExpense(value.worker, operationalExpenseInput(value));
    const finance = authenticatedFinance(value);
    canonicalAuthority(value, finance, 'wp03:expense-classification:derived-values');
    value.sqlite
      .prepare(
        `UPDATE expense
            SET billing_amount_minor=99123,project_currency_amount_minor=88123,
                tax_amount_minor=77123,fx_rate_bps=66123
          WHERE id=?`,
      )
      .run(created.id);

    repository.classifyExpenseCommercially(finance, {
      expenseId: created.id,
      expectedVersion: created.version,
      clientTreatment: 'reimbursable',
      billingTreatment: 'reimbursable_plus_markup',
      markupBps: 1_000,
      taxBps: 2_100,
      reason: 'Finance changed treatment; dependent amounts require canonical recalculation',
      overrideExpensePolicy: true,
      idempotencyKey: 'wp03:expense-classification:derived-values:v1',
    });

    expect(
      value.sqlite
        .prepare(
          `SELECT billing_amount_minor,project_currency_amount_minor,tax_amount_minor,fx_rate_bps
             FROM expense WHERE id=?`,
        )
        .get(created.id),
    ).toEqual({
      billing_amount_minor: 13_580,
      project_currency_amount_minor: 12_345,
      tax_amount_minor: 2_852,
      fx_rate_bps: null,
    });
    const financeProjection = repository
      .listExpensesForScope(finance)
      .find((row) => row.id === created.id);
    expect(financeProjection).toBeDefined();
    expect(financeProjection).toMatchObject({
      billing_amount_minor: 13_580,
      project_currency_amount_minor: 12_345,
      tax_amount_minor: 2_852,
      fx_rate_bps: null,
    });
  });

  it('rejects contradictory treatment pairs and markup outside marked-up reimbursement', () => {
    const value = expenseFixture();
    const repository = expenseContract(value);
    const finance = authenticatedFinance(value);
    canonicalAuthority(value, finance, 'wp03:expense-classification:pair-validation');

    const invalid = [
      ['all_in', 'reimbursable_at_cost', 0],
      ['reimbursable', 'all_in', 0],
      ['non_billable', 'reimbursable_plus_markup', 1_000],
      ['reimbursable', 'reimbursable_at_cost', 1],
      ['reimbursable', 'reimbursable_plus_markup', 0],
    ] as const;
    for (const [clientTreatment, billingTreatment, markupBps] of invalid) {
      const created = repository.createExpense(value.worker, operationalExpenseInput(value));
      expect(() =>
        repository.classifyExpenseCommercially(finance, {
          expenseId: created.id,
          expectedVersion: created.version,
          clientTreatment,
          billingTreatment,
          markupBps,
          taxBps: 0,
          reason: 'Contradictory classification must be rejected',
          idempotencyKey: `wp03:expense-classification:invalid:${clientTreatment}:${billingTreatment}:${markupBps}`,
        }),
      ).toThrow(ValidationError);
    }
  });

  it('uses exact same-currency marked-up projections in project finance and invoice billing', () => {
    const value = expenseFixture();
    const repository = expenseContract(value);
    const finance = authenticatedFinance(value);
    canonicalAuthority(value, finance, 'wp03:expense-classification:markup-billing');
    const created = repository.createExpense(value.worker, operationalExpenseInput(value));
    const classified = repository.classifyExpenseCommercially(finance, {
      expenseId: created.id,
      expectedVersion: created.version,
      clientTreatment: 'reimbursable',
      billingTreatment: 'reimbursable_plus_markup',
      markupBps: 1_000,
      taxBps: 0,
      reason: 'Recover the same-currency approved expense with ten percent markup',
      overrideExpensePolicy: true,
      idempotencyKey: 'wp03:expense-classification:markup-billing:v1',
    });
    expect(
      value.sqlite
        .prepare(
          `SELECT project_currency_amount_minor,billing_amount_minor,tax_amount_minor,fx_rate_bps
             FROM expense WHERE id=?`,
        )
        .get(created.id),
    ).toEqual({
      project_currency_amount_minor: 12_345,
      billing_amount_minor: 13_580,
      tax_amount_minor: 0,
      fx_rate_bps: null,
    });
    repository.submitExpense(value.worker, created.id, classified.version);
    repository.operationalApproveExpense(value.manager, created.id, 'approved');
    value.repository.financeApproveExpense(finance, created.id);
    const approvedReview = value.sqlite
      .prepare('SELECT finance_approved_by,finance_approved_at,version FROM expense WHERE id=?')
      .get(created.id);
    expect(() => value.repository.financeApproveExpense(finance, created.id)).toThrow(
      ConflictError,
    );
    expect(
      value.sqlite
        .prepare('SELECT finance_approved_by,finance_approved_at,version FROM expense WHERE id=?')
        .get(created.id),
    ).toEqual(approvedReview);
    const entity = value.repository.createLegalEntity(value.owner, {
      code: 'EXP-MARKUP',
      legalName: 'Expense Markup Entity S.L.',
      currency: 'EUR',
      billingAddress: 'Calle Exact Money 1, Madrid',
      companyIdentifiers: 'ESB11223344',
    });
    const tax = value.repository.createTaxProfile(finance, {
      name: 'Expense markup no tax',
      currency: 'EUR',
      effectiveFrom: '2026-01-01',
      components: [{ name: 'No tax', basisPoints: 0 }],
    });
    const rule = value.repository.createBillingRule(finance, {
      projectId: value.project.id,
      legalEntityId: entity.id,
      streamType: 'expense',
      cadenceType: 'monthly',
      taxProfileId: tax.id,
      currency: 'EUR',
      effectiveFrom: '2026-01-01',
    });
    const projectFinance = value.repository.projectFinance(finance, value.project.id);
    expect(projectFinance).toMatchObject({
      state: 'ready',
      approvedCostMinor: '12345',
      revenueCandidateMinor: '13580',
      contributionMarginMinor: '1235',
    });
    expect(value.v3.projectFinance(finance, value.project.id)).toMatchObject({
      state: 'ready',
      approvedCostMinor: '12345',
      expenseRevenueMinor: '13580',
      contributionMarginMinor: '1235',
    });
    const invoice = value.repository.createInvoiceDraft(
      finance,
      rule.id,
      '2026-08-01',
      '2026-08-31',
    );
    expect(
      value.sqlite
        .prepare('SELECT subtotal_minor,total_minor FROM invoice WHERE id=?')
        .get(invoice.id),
    ).toEqual({ subtotal_minor: 13_580, total_minor: 13_580 });
  });

  it('excludes foreign-currency classified expense money and blocks billing without conversion', () => {
    const value = expenseFixture();
    const repository = expenseContract(value);
    const finance = authenticatedFinance(value);
    useNoWorkerReimbursementForForeignExpense(value);
    canonicalAuthority(value, finance, 'wp03:expense-classification:foreign-fail-closed');
    const created = repository.createExpense(value.worker, {
      ...operationalExpenseInput(value),
      currency: 'USD',
      amountMinor: 20_001n,
    });
    const classified = repository.classifyExpenseCommercially(finance, {
      expenseId: created.id,
      expectedVersion: created.version,
      clientTreatment: 'reimbursable',
      billingTreatment: 'reimbursable_at_cost',
      markupBps: 0,
      taxBps: 0,
      reason: 'Foreign source awaits authoritative EUR conversion evidence',
      idempotencyKey: 'wp03:expense-classification:foreign-fail-closed:v1',
    });
    repository.submitExpense(value.worker, created.id, classified.version);
    repository.operationalApproveExpense(value.manager, created.id, 'approved');
    value.repository.financeApproveExpense(finance, created.id);
    value.sqlite
      .prepare("UPDATE expense SET commercial_classification_state='legacy_classified' WHERE id=?")
      .run(created.id);

    expect(
      value.sqlite
        .prepare(
          'SELECT project_currency_amount_minor,billing_amount_minor,tax_amount_minor,fx_rate_bps FROM expense WHERE id=?',
        )
        .get(created.id),
    ).toEqual({
      project_currency_amount_minor: null,
      billing_amount_minor: null,
      tax_amount_minor: null,
      fx_rate_bps: null,
    });
    expect(value.repository.projectFinance(finance, value.project.id)).toMatchObject({
      state: 'incomplete',
      approvedCostMinor: '0',
      revenueCandidateMinor: '0',
      reasons: [{ code: 'missing_expense_currency_conversion', sourceId: created.id }],
    });
    expect(value.v3.projectFinance(finance, value.project.id)).toMatchObject({
      state: 'incomplete',
      approvedCostMinor: '0',
      expenseRevenueMinor: '0',
      reasons: [{ code: 'missing_expense_currency_conversion', sourceId: created.id }],
    });

    const entity = value.repository.createLegalEntity(value.owner, {
      code: 'EXP-FOREIGN',
      legalName: 'Foreign Expense Entity S.L.',
      currency: 'EUR',
      billingAddress: 'Calle Fail Closed 1, Madrid',
      companyIdentifiers: 'ESB55667788',
    });
    const tax = value.repository.createTaxProfile(finance, {
      name: 'Foreign expense no tax',
      currency: 'EUR',
      effectiveFrom: '2026-01-01',
      components: [{ name: 'No tax', basisPoints: 0 }],
    });
    const rule = value.repository.createBillingRule(finance, {
      projectId: value.project.id,
      legalEntityId: entity.id,
      streamType: 'expense',
      cadenceType: 'monthly',
      taxProfileId: tax.id,
      currency: 'EUR',
      effectiveFrom: '2026-01-01',
    });
    expect(
      value.repository.billingReadiness(finance, rule.id, '2026-08-01', '2026-08-31'),
    ).toMatchObject({
      state: 'incomplete',
      reasons: [{ code: 'missing_expense_currency_conversion', sourceId: created.id }],
    });
    expect(value.v3.billingReadiness(finance, rule.id, '2026-08-01', '2026-08-31')).toMatchObject({
      state: 'incomplete',
      reasons: expect.arrayContaining([
        { code: 'missing_expense_currency_conversion', sourceId: created.id },
      ]),
    });
    expect(value.v3.closeBillingPeriod(finance, rule.id, '2026-08-01', '2026-08-31')).toMatchObject(
      { closed: false, state: 'incomplete' },
    );
    expect(
      value.sqlite
        .prepare('SELECT billing_state,billing_lock_id FROM expense WHERE id=?')
        .get(created.id),
    ).toEqual({ billing_state: 'unlocked', billing_lock_id: null });
    expect(() =>
      value.repository.createInvoiceDraft(finance, rule.id, '2026-08-01', '2026-08-31'),
    ).toThrow(ReadinessError);
    expect(
      value.sqlite
        .prepare('SELECT COUNT(*) AS count FROM invoice WHERE billing_rule_id=?')
        .get(rule.id),
    ).toEqual({ count: 0 });
    expect(
      value.sqlite
        .prepare(
          'SELECT COUNT(*) AS count FROM invoice_source s JOIN invoice i ON i.id=s.invoice_id WHERE i.billing_rule_id=?',
        )
        .get(rule.id),
    ).toEqual({ count: 0 });

    value.sqlite
      .prepare(
        'UPDATE expense SET project_currency_amount_minor=18000,billing_amount_minor=18000 WHERE id=?',
      )
      .run(created.id);
    const draft = value.repository.createInvoiceDraft(finance, rule.id, '2026-08-01', '2026-08-31');
    value.repository.approveInvoiceDraft(finance, draft.id);
    const source = value.sqlite
      .prepare(
        "SELECT source_link_id,invoice_id,source_type,source_id,source_version FROM invoice_source WHERE invoice_id=? AND source_type='expense'",
      )
      .get(draft.id) as {
      source_link_id: string;
      invoice_id: string;
      source_type: string;
      source_id: string;
      source_version: number;
    };
    value.sqlite
      .prepare('DELETE FROM invoice_source WHERE source_link_id=?')
      .run(source.source_link_id);
    value.sqlite
      .prepare('UPDATE expense SET project_currency_amount_minor=NULL WHERE id=?')
      .run(created.id);
    value.sqlite
      .prepare(
        'INSERT INTO invoice_source(source_link_id,invoice_id,source_type,source_id,source_version) VALUES(?,?,?,?,?)',
      )
      .run(
        source.source_link_id,
        source.invoice_id,
        source.source_type,
        source.source_id,
        source.source_version,
      );
    expect(() => value.repository.issueInvoice(finance, draft.id)).toThrow(ReadinessError);
    expect(
      value.sqlite.prepare('SELECT state,invoice_number FROM invoice WHERE id=?').get(draft.id),
    ).toEqual({ state: 'approved', invoice_number: null });
  });

  it('fails closed for an approved unclassified foreign expense instead of treating source minor units as project currency', () => {
    const value = expenseFixture();
    const repository = expenseContract(value);
    const finance = authenticatedFinance(value);
    useNoWorkerReimbursementForForeignExpense(value);
    canonicalAuthority(value, finance, 'wp03:expense-classification:unclassified-foreign');
    const created = repository.createExpense(value.worker, {
      ...operationalExpenseInput(value),
      currency: 'USD',
      amountMinor: 20_001n,
    });
    const classified = repository.classifyExpenseCommercially(finance, {
      expenseId: created.id,
      expectedVersion: created.version,
      clientTreatment: 'reimbursable',
      billingTreatment: 'reimbursable_at_cost',
      markupBps: 0,
      taxBps: 0,
      reason: 'Establish the source before simulating legacy unclassified truth',
      idempotencyKey: 'wp03:expense-classification:unclassified-foreign:v1',
    });
    repository.submitExpense(value.worker, created.id, classified.version);
    repository.operationalApproveExpense(value.manager, created.id, 'approved');
    value.repository.financeApproveExpense(finance, created.id);
    value.sqlite
      .prepare(
        `UPDATE expense
            SET commercial_classification_state='unclassified',
                markup_bps=NULL,
                tax_amount_minor=NULL,project_currency_amount_minor=NULL,
                billing_amount_minor=NULL,fx_rate_bps=NULL
          WHERE id=?`,
      )
      .run(created.id);

    // An unclassified expense has one next step (classify it); its source
    // minor units never count as project-currency cost or revenue.
    expect(value.repository.projectFinance(finance, value.project.id)).toMatchObject({
      state: 'incomplete',
      approvedCostMinor: '0',
      revenueCandidateMinor: '0',
      reasons: [{ code: 'missing_expense_classification', sourceId: created.id }],
    });
    expect(value.v3.projectFinance(finance, value.project.id)).toMatchObject({
      state: 'incomplete',
      approvedCostMinor: '0',
      expenseRevenueMinor: '0',
      reasons: [{ code: 'missing_expense_classification', sourceId: created.id }],
    });
  });

  it('uses project currency for a fully converted foreign worker reimbursement and blocks partial conversions', () => {
    const value = expenseFixture();
    const finance = authenticatedFinance(value);
    const created = value.repository.createExpense(value.worker, {
      ...operationalExpenseInput(value),
      currency: 'USD',
      amountMinor: 12_345n,
    });
    value.repository.submitExpense(value.worker, created.id, created.version);
    value.repository.operationalApproveExpense(value.manager, created.id, 'approved');
    value.sqlite
      .prepare(
        `UPDATE expense SET commercial_classification_state='classified',
           client_treatment='reimbursable',billing_treatment='reimbursable_at_cost',
           project_currency_amount_minor=11111,billing_amount_minor=11111,
           reimbursement_amount_minor=12345,expense_policy_required=1,
           finance_approved_at='2026-08-21T00:00:00.000Z' WHERE id=?`,
      )
      .run(created.id);
    const converted = value.v3.projectFinance(finance, value.project.id);
    expect(converted.expenseEconomics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: created.id, actualCostMinor: '11111', costMinor: '11111' }),
      ]),
    );
    value.sqlite
      .prepare('UPDATE expense SET reimbursement_amount_minor=6000 WHERE id=?')
      .run(created.id);
    const unconverted = value.v3.projectFinance(finance, value.project.id);
    expect(unconverted.expenseEconomics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: created.id,
          actualCostMinor: null,
          costMinor: null,
          revenueMinor: '11111',
          financeProjectionState: 'incomplete',
        }),
      ]),
    );
    expect(unconverted.expenseRevenueMinor).toBe('11111');
    expect(unconverted.approvedUnbilledSources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sourceType: 'expense',
          sourceId: created.id,
          amountMinor: '11111',
        }),
      ]),
    );
    // The USD->EUR amount is confirmed (11111); what is missing is an exact
    // project-currency projection of the partial (6000 USD) reimbursement.
    expect(unconverted.reasons).toContainEqual({
      code: 'missing_expense_finance_projection',
      sourceId: created.id,
    });
    expect(() => value.v3.createAccountingPack(finance, '2026-08-01', '2026-08-31')).toThrow(
      /exact project-currency reimbursement projection/u,
    );
  });

  it('does not create a foreign-currency worker obligation without exact conversion', () => {
    const value = expenseFixture();
    const repository = expenseContract(value);
    const finance = authenticatedFinance(value);
    canonicalAuthority(value, finance, 'wp03:expense-classification:foreign-worker-block');
    const local = repository.createExpense(value.worker, operationalExpenseInput(value));
    const foreign = repository.createExpense(value.worker, {
      ...operationalExpenseInput(value),
      currency: 'USD',
      amountMinor: 20_001n,
      description: 'USD lodging awaiting Finance conversion',
    });
    const classified = repository.classifyExpenseCommercially(finance, {
      expenseId: local.id,
      expectedVersion: local.version,
      clientTreatment: 'reimbursable',
      billingTreatment: 'reimbursable_at_cost',
      markupBps: 0,
      taxBps: 0,
      reason: 'The EUR expense has exact configured reimbursement',
      idempotencyKey: 'wp03:expense-classification:foreign-worker-block:local',
    });
    repository.submitExpense(value.worker, local.id, classified.version);
    repository.operationalApproveExpense(value.manager, local.id, 'approved');
    expect(() =>
      repository.classifyExpenseCommercially(finance, {
        expenseId: foreign.id,
        expectedVersion: foreign.version,
        clientTreatment: 'reimbursable',
        billingTreatment: 'reimbursable_at_cost',
        markupBps: 0,
        taxBps: 0,
        reason: 'Foreign reimbursement lacks exact conversion',
        idempotencyKey: 'wp03:expense-classification:foreign-worker-block:foreign',
      }),
    ).toThrow(/exact currency conversion/u);
    // Browser review 2026-11-30: unsent drafts are not owed, so the claim is sent first.
    repository.submitExpense(value.worker, foreign.id, foreign.version);
    // T13: the worker's own statement still lists the unclassified claim as an
    // estimate in its own currency (never redenominated into EUR); it is not a
    // Finance reimbursement obligation until it is converted and classified.
    const statement = value.repository.listWorkerStatementExpenses(
      value.worker,
      '2026-08-01',
      '2026-08-31',
    );
    expect(statement.map((row) => row.id).sort()).toEqual([local.id, foreign.id].sort());
    expect(statement.find((row) => row.id === foreign.id)).toMatchObject({
      currency: 'USD',
      reimbursementAmountMinor: '20001',
    });
    expect(value.v3.listReimbursementQueue(finance, value.project.id).map((row) => row.id)).toEqual(
      [local.id],
    );
    expect(
      value.sqlite
        .prepare(
          'SELECT reimbursement_amount_minor,commercial_classification_state FROM expense WHERE id=?',
        )
        .get(foreign.id),
    ).toEqual({
      reimbursement_amount_minor: null,
      commercial_classification_state: 'unclassified',
    });
  });

  it('does not let a rejected foreign expense poison valid EUR Worker Pay', () => {
    const value = expenseFixture();
    const repository = expenseContract(value);
    value.v3.createCompensationRule(authenticatedFinance(value), {
      workerId: value.worker.userId,
      projectId: value.project.id,
      currency: 'EUR',
      ruleType: 'Hourly',
      rateMinor: 6_000n,
      rateBasis: 'hourly',
      effectiveFrom: '2026-01-01',
    });
    const time = value.repository.createTimeEntry(value.worker, {
      projectId: value.project.id,
      workDate: '2026-08-20',
      category: 'regular',
      minutes: 60,
      summary: 'Valid EUR-compensated commissioning work',
    });
    value.repository.submitTime(value.worker, time.id, time.version);
    value.repository.operationalApproveTime(value.manager, time.id, 'approved');

    const rejectedUsd = repository.createExpense(value.worker, {
      ...operationalExpenseInput(value),
      currency: 'USD',
      amountMinor: 99_999n,
      description: 'Rejected foreign-currency expense',
    });
    repository.submitExpense(value.worker, rejectedUsd.id, rejectedUsd.version);
    repository.operationalApproveExpense(
      value.manager,
      rejectedUsd.id,
      'rejected',
      'Receipt does not support the claimed operational expense',
    );

    expect(value.v3.workerPay(value.worker, '2026-08-01', '2026-08-31')).toMatchObject({
      currency: 'EUR',
      approvedMinutes: 60,
      estimatedApprovedMinor: '6000',
      approvedReimbursementMinor: '0',
      pendingReimbursementMinor: '0',
    });
  });

  it('keeps a valid closed-period expense locked against later classification', () => {
    const value = expenseFixture();
    const repository = expenseContract(value);
    const created = repository.createExpense(value.worker, operationalExpenseInput(value));
    const finance = authenticatedFinance(value);
    canonicalAuthority(value, finance, 'wp03:expense-classification:closed-period');
    const classified = repository.classifyExpenseCommercially(finance, {
      expenseId: created.id,
      expectedVersion: created.version,
      clientTreatment: 'reimbursable',
      billingTreatment: 'reimbursable_at_cost',
      markupBps: 0,
      taxBps: 0,
      reason: 'Finance classified the approved recovery source before period close',
      idempotencyKey: 'wp03:expense-classification:closed-period:v1',
    });
    const submitted = repository.submitExpense(value.worker, created.id, classified.version);
    repository.operationalApproveExpense(value.manager, created.id, 'approved');
    repository.financeApproveExpense(finance, created.id);

    const entity = value.repository.createLegalEntity(value.owner, {
      code: 'EXP-CLOSE',
      legalName: 'Expense Close Entity S.L.',
      currency: 'EUR',
      billingAddress: 'Calle Periodo Cerrado 1, Madrid',
      companyIdentifiers: 'ESB12345678',
    });
    const tax = value.repository.createTaxProfile(finance, {
      name: 'Expense close no tax',
      currency: 'EUR',
      effectiveFrom: '2026-01-01',
      components: [{ name: 'No tax', basisPoints: 0 }],
    });
    const rule = value.repository.createBillingRule(finance, {
      projectId: value.project.id,
      legalEntityId: entity.id,
      streamType: 'expense',
      cadenceType: 'monthly',
      taxProfileId: tax.id,
      currency: 'EUR',
      effectiveFrom: '2026-01-01',
    });
    expect(value.v3.closeBillingPeriod(finance, rule.id, '2026-08-01', '2026-08-31')).toMatchObject(
      { closed: true },
    );
    const locked = value.sqlite
      .prepare('SELECT version,billing_state,billing_lock_id FROM expense WHERE id=?')
      .get(created.id) as {
      version: number;
      billing_state: string;
      billing_lock_id: string | null;
    };
    expect(locked.billing_state).toBe('locked');
    expect(locked.billing_lock_id).toMatch(/\S/u);
    expect(locked.version).toBeGreaterThan(submitted.version);
    const beforeCounts = rowCounts(value, created.id);

    expect(() =>
      repository.classifyExpenseCommercially(finance, {
        expenseId: created.id,
        expectedVersion: locked.version,
        clientTreatment: 'non_billable',
        billingTreatment: 'internal_non_billable',
        markupBps: 0,
        taxBps: 0,
        reason: 'A closed-period source must remain immutable',
        idempotencyKey: 'wp03:expense-classification:closed-period:v2',
      }),
    ).toThrow(ConflictError);
    expect(rowCounts(value, created.id)).toEqual(beforeCounts);
    expect(
      value.sqlite
        .prepare(
          'SELECT version,billing_state,billing_lock_id,client_treatment,billing_treatment FROM expense WHERE id=?',
        )
        .get(created.id),
    ).toMatchObject({
      version: locked.version,
      billing_state: 'locked',
      billing_lock_id: locked.billing_lock_id,
      client_treatment: 'reimbursable',
      billing_treatment: 'reimbursable_at_cost',
    });
  });

  it('fails closed when no canonical project legal entity is assigned and creates no finance state', () => {
    const value = expenseFixture();
    const repository = expenseContract(value);
    const created = repository.createExpense(value.worker, operationalExpenseInput(value));
    const finance = authenticatedFinance(value);
    const beforeState = value.sqlite
      .prepare(
        `SELECT version,commercial_classification_state,client_treatment,billing_treatment,
                markup_bps,tax_amount_minor,fx_rate_bps
           FROM expense WHERE id=?`,
      )
      .get(created.id);
    const beforeCounts = rowCounts(value, created.id);

    expectControlledClassificationFailure(() =>
      repository.classifyExpenseCommercially(finance, {
        expenseId: created.id,
        expectedVersion: created.version,
        clientTreatment: 'reimbursable',
        billingTreatment: 'reimbursable_at_cost',
        markupBps: 0,
        taxBps: 0,
        reason: 'Classification must require canonical project legal-entity authority',
        idempotencyKey: 'wp03:expense-classification:missing-authority',
      }),
    );

    expect(rowCounts(value, created.id)).toEqual(beforeCounts);
    expect(
      value.sqlite
        .prepare(
          'SELECT version,commercial_classification_state,client_treatment,billing_treatment,markup_bps,tax_amount_minor,fx_rate_bps FROM expense WHERE id=?',
        )
        .get(created.id),
    ).toEqual(beforeState);
  });

  it('keeps Finance recovery and Worker reimbursement projections independent', () => {
    const value = fixture();
    const repository = expenseContract(value);
    const created = repository.createExpense(value.worker, operationalExpenseInput(value));
    value.sqlite
      .prepare(
        `UPDATE expense
            SET commercial_classification_state='classified',client_treatment='reimbursable',
                billing_treatment='reimbursable_at_cost',reimbursement_state='paid',
                expected_reimbursement_on='2026-09-05',reimbursed_at='2026-09-06',
                billing_state='collected',expected_recovery_on='2026-09-20'
          WHERE id=?`,
      )
      .run(created.id);

    const workerRow = repository
      .listExpensesForScope(value.worker)
      .find((row) => row.id === created.id);
    expect(workerRow).toBeDefined();
    if (!workerRow) return;
    expectOwnReimbursementOnly(workerRow);
    expect(workerRow.reimbursement_state).toBe('paid');
    expect(workerRow.reimbursed_at).toBe('2026-09-06');

    const financeRows = repository.listExpensesForScope(value.finance);
    const financeRow = financeRows.find((row) => row.id === created.id);
    expect(financeRow).toBeDefined();
    if (!financeRow) return;
    expect(financeRow).toHaveProperty('client_treatment', 'reimbursable');
    expect(financeRow).toHaveProperty('billing_treatment', 'reimbursable_at_cost');
    expect(financeRow).toHaveProperty('reimbursement_state', 'paid');
    expect(financeRow).toHaveProperty('expected_reimbursement_on', '2026-09-05');
    expect(financeRow).toHaveProperty('expected_recovery_on', '2026-09-20');
    expect(financeRow).toHaveProperty('billing_state', 'collected');
  });
});

describe('billing readiness and unclassified expenses', () => {
  function expenseRule(value: ExpenseFixture, finance: Principal) {
    const entity = value.repository.createLegalEntity(value.owner, {
      code: 'EXP-UNCLASSIFIED',
      legalName: 'Unclassified Expense Entity S.L.',
      currency: 'EUR',
      billingAddress: 'Calle Sin Clasificar 1, Madrid',
      companyIdentifiers: 'ESB99887766',
    });
    const tax = value.repository.createTaxProfile(finance, {
      name: 'Unclassified expense no tax',
      currency: 'EUR',
      effectiveFrom: '2026-01-01',
      components: [{ name: 'No tax', basisPoints: 0 }],
    });
    return value.repository.createBillingRule(finance, {
      projectId: value.project.id,
      legalEntityId: entity.id,
      streamType: 'expense',
      cadenceType: 'monthly',
      taxProfileId: tax.id,
      currency: 'EUR',
      effectiveFrom: '2026-01-01',
    });
  }

  it('does not report ready while a submitted or approved expense still awaits classification', () => {
    const value = expenseFixture();
    const repository = expenseContract(value);
    const finance = authenticatedFinance(value);
    const rule = expenseRule(value, finance);
    // New expenses are stored internal_non_billable + unclassified until Finance decides.
    const approved = repository.createExpense(value.worker, operationalExpenseInput(value));
    repository.submitExpense(value.worker, approved.id, approved.version);
    repository.operationalApproveExpense(value.manager, approved.id, 'approved');
    // Production holds approved + finance-approved rows that are still unclassified.
    value.sqlite
      .prepare('UPDATE expense SET finance_approved_at=?,finance_approved_by=? WHERE id=?')
      .run(new Date().toISOString(), finance.userId, approved.id);
    const submitted = repository.createExpense(value.worker, {
      ...operationalExpenseInput(value),
      spentOn: '2026-08-21',
    });
    repository.submitExpense(value.worker, submitted.id, submitted.version);
    // A worker's unsent draft does not block the period.
    repository.createExpense(value.worker, {
      ...operationalExpenseInput(value),
      spentOn: '2026-08-22',
    });
    expect(
      value.sqlite
        .prepare('SELECT DISTINCT billing_treatment,commercial_classification_state FROM expense')
        .all(),
    ).toEqual([
      {
        billing_treatment: 'internal_non_billable',
        commercial_classification_state: 'unclassified',
      },
    ]);

    const legacy = value.repository.billingReadiness(finance, rule.id, '2026-08-01', '2026-08-31');
    expect(legacy.state).toBe('incomplete');
    expect(legacy.reasons).toEqual(
      expect.arrayContaining([
        { code: 'missing_expense_classification', sourceId: approved.id },
        { code: 'missing_expense_classification', sourceId: submitted.id },
        { code: 'pending_expense_approval', sourceId: submitted.id },
      ]),
    );
    expect(legacy.reasons).toHaveLength(3);
    const v3 = value.v3.billingReadiness(finance, rule.id, '2026-08-01', '2026-08-31');
    expect(v3.state).toBe('incomplete');
    expect(v3.reasons).toEqual(
      expect.arrayContaining([
        { code: 'missing_expense_classification', sourceId: approved.id },
        { code: 'missing_expense_classification', sourceId: submitted.id },
        { code: 'pending_expense_approval', sourceId: submitted.id },
      ]),
    );
    expect(value.v3.closeBillingPeriod(finance, rule.id, '2026-08-01', '2026-08-31')).toMatchObject(
      { closed: false, state: 'incomplete' },
    );
    expect(() =>
      value.repository.createInvoiceDraft(finance, rule.id, '2026-08-01', '2026-08-31'),
    ).toThrow(ReadinessError);
  });

  it('keeps classified non-billable expenses out of readiness', () => {
    const value = expenseFixture();
    const repository = expenseContract(value);
    const finance = authenticatedFinance(value);
    canonicalAuthority(value, finance, 'expense-readiness:non-billable');
    const rule = expenseRule(value, finance);
    const created = repository.createExpense(value.worker, operationalExpenseInput(value));
    const classified = repository.classifyExpenseCommercially(finance, {
      expenseId: created.id,
      expectedVersion: created.version,
      clientTreatment: 'non_billable',
      billingTreatment: 'internal_non_billable',
      markupBps: 0,
      taxBps: 0,
      overrideExpensePolicy: true,
      reason: 'Internal cost, never recharged',
      idempotencyKey: 'expense-readiness:non-billable:v1',
    });
    repository.submitExpense(value.worker, created.id, classified.version);
    repository.operationalApproveExpense(value.manager, created.id, 'approved');
    value.repository.financeApproveExpense(finance, created.id);

    for (const readiness of [
      value.repository.billingReadiness(finance, rule.id, '2026-08-01', '2026-08-31'),
      value.v3.billingReadiness(finance, rule.id, '2026-08-01', '2026-08-31'),
    ])
      expect(
        (readiness.reasons as Array<{ sourceId?: string }>).filter(
          (reason) => reason.sourceId === created.id,
        ),
      ).toEqual([]);
  });
});
