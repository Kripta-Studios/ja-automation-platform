import { afterEach, describe, expect, it } from 'vitest';
import { AssignmentExpensePolicyRepository } from '../../packages/database/src/domains/expenses/assignment-expense-policy-repository.ts';
import { OwnerExpenseBlockedError, OwnerExpenseControls, ValidationError } from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  signInB5Principal,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * Reconciliation of R2 owner expense edits with R1 quantity x unit (migration 0102 trigger
 * amount_minor = quantity x unit_amount_minor). The original R2 suite text follows.
 *
 * R2 (plan 06, section 3.2): expenses get the hours verbs. Edit in any open state (an amount
 * or date change sends a classified expense back to classification), "Edit and approve" on a
 * waiting one, reopen and delete even with a classification history (delete then voids),
 * "invoiced outside" as a classification revision with its undo, and all-or-nothing bulk.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

function setup() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const owner = stepUpB5Principal(base.sqlite, base.owner, 'owner-expense');
  const finance = stepUpB5Principal(base.sqlite, base.finance, 'owner-expense');
  const worker = signInB5Principal(base.sqlite, base.worker, 'owner-expense');
  const manager = signInB5Principal(base.sqlite, base.manager, 'owner-expense');
  const legacy = base.repository.createLegalEntity(owner, {
    code: 'OEC',
    legalName: 'Owner expense controls',
    currency: 'EUR',
    billingAddress: 'Test address',
    companyIdentifiers: 'OEC',
  });
  const revision = (base.v3 as unknown as Record<string, (...args: unknown[]) => unknown>)[
    'createCanonicalLegalEntityRevision'
  ]!.call(base.v3, finance, {
    legacyLegalEntityId: legacy.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Owner Expense Controls S.L.',
    taxIdentifier: 'ESB12345678',
    registrationIdentifier: 'OEC-REG',
    addressLine1: 'Calle 1',
    addressLine2: '',
    locality: 'Madrid',
    region: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR',
    timezone: 'Europe/Madrid',
    reason: 'Canonical authority for owner expense controls',
    idempotencyKey: 'oec:revision',
  }) as { revisionId: string };
  (base.v3 as unknown as Record<string, (...args: unknown[]) => unknown>)[
    'assignCanonicalLegalEntityToProject'
  ]!.call(base.v3, finance, {
    projectId: base.project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'Bind project for owner expense controls',
    idempotencyKey: 'oec:assignment',
  });
  const member = base.sqlite
    .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
    .get(base.project.id, base.worker.userId) as { id: string };
  new AssignmentExpensePolicyRepository(base.sqlite).create(finance, {
    projectMemberId: member.id,
    payer: 'worker',
    category: 'hotel',
    effectiveFrom: '2026-01-01',
    workerReimbursement: 'at_cost',
    clientRecovery: 'at_cost',
    reason: 'Hotels are reimbursed and recovered at cost',
  });
  const controls = new OwnerExpenseControls(base.sqlite, {
    classify: (principal, input) => base.repository.classifyExpenseCommercially(principal, input),
    approve: (principal, id) =>
      base.repository.operationalApproveExpense(principal, id, 'approved'),
  });
  let keys = 0;
  const row = (id: string) =>
    base.sqlite.prepare('SELECT * FROM expense WHERE id=?').get(id) as
      | Record<string, string | number | null>
      | undefined;
  const version = (id: string) => Number(row(id)!.version);
  const draft = (amount = 12_345, extra: Record<string, unknown> = {}) =>
    base.repository.createExpense(worker, {
      ...extra,
      projectId: base.project.id,
      spentOn: '2026-08-20',
      vendor: 'Hotel',
      category: 'hotel',
      description: 'Lodging',
      currency: 'EUR',
      amountMinor: BigInt(amount),
      whoPaid: 'worker',
      receiptRequired: false,
    } as never).id;
  const submitted = (amount?: number, extra?: Record<string, unknown>) => {
    const id = draft(amount, extra);
    base.repository.submitExpense(worker, id, version(id));
    return id;
  };
  const approved = (amount?: number, extra?: Record<string, unknown>) => {
    const id = submitted(amount, extra);
    base.repository.operationalApproveExpense(manager, id, 'approved');
    return id;
  };
  const classified = (amount?: number, extra?: Record<string, unknown>) => {
    const id = approved(amount, extra);
    base.repository.classifyExpenseCommercially(finance, {
      expenseId: id,
      expectedVersion: version(id),
      clientTreatment: 'reimbursable',
      billingTreatment: 'reimbursable_at_cost',
      markupBps: 0,
      taxBps: 0,
      reason: 'Finance classified the hotel as recoverable',
      idempotencyKey: `oec:classify:${(keys += 1)}`,
    });
    return id;
  };
  const audits = (action: string) =>
    base.sqlite
      .prepare(
        'SELECT entity_id,reason,metadata_json FROM audit_event WHERE action=? ORDER BY rowid',
      )
      .all(action) as Array<{ entity_id: string; reason: string; metadata_json: string }>;
  return {
    ...base,
    legacy,
    owner,
    finance,
    worker,
    manager,
    controls,
    row,
    version,
    draft,
    submitted,
    approved,
    classified,
    audits,
  };
}

const editOf = (f: ReturnType<typeof setup>, id: string, change: Record<string, unknown>) => {
  const current = f.row(id)!;
  return {
    expenseId: id,
    version: Number(current.version),
    reason: 'Owner correction',
    spentOn: String(current.spent_on),
    category: String(current.category),
    vendor: String(current.vendor ?? ''),
    description: String(current.description ?? ''),
    amountMinor: Number(current.amount_minor),
    ...change,
  };
};

const QTY = { quantity: 3, unitAmountMinor: 4_000n };
const pick = (row: Record<string, unknown> | undefined) => ({
  amount_minor: Number(row?.amount_minor),
  quantity: row?.quantity == null ? null : Number(row.quantity),
  unit_amount_minor: row?.unit_amount_minor == null ? null : Number(row.unit_amount_minor),
});

describe('Owner expense edit and R1 quantity x unit (migration 0102)', () => {
  it('records a worker refund choice on a submitted receipt independently of client treatment and payment', () => {
    const f = setup();
    const id = f.submitted();
    const original = f.row(id)!;
    for (const reimburseWorker of [true, false]) {
      f.controls.editExpense(f.owner, editOf(f, id, { reimburseWorker }));
      expect(f.row(id)).toMatchObject({
        approval_state: 'submitted',
        reimbursement_override: Number(reimburseWorker),
        client_treatment: original.client_treatment,
        billing_treatment: original.billing_treatment,
        reimbursed_at: null,
      });
    }
  });

  it('changes an approved receipt currency and clears the old conversion and financial amounts', () => {
    const f = setup();
    const id = f.approved(12000);
    f.controls.editExpense(f.owner,editOf(f,id,{currency:'GBP',amountMinor:12000,reason:'x'}));
    f.repository.classifyExpenseCommercially(f.finance,{
      expenseId:id,expectedVersion:f.version(id),clientTreatment:'reimbursable',
      billingTreatment:'reimbursable_at_cost',markupBps:0,taxBps:0,
      conversion:{projectCurrencyAmountMinor:14400,rate:'1.2',rateBps:12000},
      reason:'Verify original GBP receipt in EUR',idempotencyKey:'receipt:gbp:verification',
    });
    expect(f.row(id)).toMatchObject({currency:'GBP',project_currency_amount_minor:14400,fx_rate_bps:12000});
    const edit = editOf(f,id,{currency:'USD',amountMinor:12000,vendor:'New vendor',description:'Taxi receipt',reason:''});
    expect(() => f.controls.editExpense(f.worker,edit)).toThrow();
    expect(() => f.controls.editExpense(f.owner,{...edit,currency:'???'})).toThrow();
    const saved = f.controls.editExpense(f.owner,edit);
    expect(saved.changedFields).toContain('currency');
    expect(f.row(id)).toMatchObject({
      currency:'USD',amount_minor:12000,vendor:'New vendor',description:'Taxi receipt',
      commercial_classification_state:'unclassified',finance_approved_at:null,
      project_currency_amount_minor:null,fx_rate_bps:null,billing_amount_minor:null,tax_amount_minor:null,
    });
    expect(() => f.controls.editExpense(f.owner,edit)).toThrow();
    const review = f.audits('expense.owner_edit').at(-1)!;
    const metadata = JSON.parse(review.metadata_json);
    expect(metadata.before.currency).toBe('GBP');
    expect(metadata.after.currency).toBe('USD');
    expect(metadata.classificationReset).toBe(true);
  });

  it('refuses a bare new total on a quantity expense and changes nothing', () => {
    const f = setup();
    const id = f.approved(12_000, QTY);
    expect(pick(f.row(id))).toEqual({
      amount_minor: 12_000,
      quantity: 3,
      unit_amount_minor: 4_000,
    });
    const before = f.row(id);
    expect(() => f.controls.editExpense(f.owner, editOf(f, id, { amountMinor: 13_000 }))).toThrow(
      ValidationError,
    );
    expect(() => f.controls.editExpense(f.owner, editOf(f, id, { amountMinor: 13_000 }))).toThrow(
      /quantity x unit amount/u,
    );
    expect(f.row(id)).toEqual(before);
  });

  it('edits quantity and unit amount and computes the total', () => {
    const f = setup();
    const id = f.approved(12_000, QTY);
    f.controls.editExpense(f.owner, editOf(f, id, { amountMinor: undefined, quantity: 4 }));
    expect(pick(f.row(id))).toEqual({
      amount_minor: 16_000,
      quantity: 4,
      unit_amount_minor: 4_000,
    });
    f.controls.editExpense(
      f.owner,
      editOf(f, id, { amountMinor: undefined, quantity: 2, unitAmountMinor: 5_500 }),
    );
    expect(pick(f.row(id))).toEqual({
      amount_minor: 11_000,
      quantity: 2,
      unit_amount_minor: 5_500,
    });
    // A total sent with them must agree.
    expect(() =>
      f.controls.editExpense(
        f.owner,
        editOf(f, id, { amountMinor: 9_999, quantity: 2, unitAmountMinor: 5_000 }),
      ),
    ).toThrow(/quantity x unit amount/u);
    f.controls.editExpense(
      f.owner,
      editOf(f, id, { amountMinor: 10_000, quantity: 2, unitAmountMinor: 5_000 }),
    );
    expect(pick(f.row(id))).toEqual({
      amount_minor: 10_000,
      quantity: 2,
      unit_amount_minor: 5_000,
    });
    // Only one of the two cleared, or out of range, is refused.
    expect(() =>
      f.controls.editExpense(f.owner, editOf(f, id, { amountMinor: undefined, quantity: null })),
    ).toThrow(/quantity x unit amount/u);
    expect(() =>
      f.controls.editExpense(f.owner, editOf(f, id, { amountMinor: undefined, quantity: 1000 })),
    ).toThrow(/whole number from 1 to 999/u);
    expect(() =>
      f.controls.editExpense(f.owner, editOf(f, id, { amountMinor: undefined, quantity: 1.5 })),
    ).toThrow(ValidationError);
    expect(() =>
      f.controls.editExpense(
        f.owner,
        editOf(f, id, { amountMinor: undefined, unitAmountMinor: 0 }),
      ),
    ).toThrow(ValidationError);
    const events = f.audits('expense.owner_edit');
    expect(JSON.parse(events.at(-1)!.metadata_json)).toMatchObject({
      changedFields: ['amount_minor', 'unit_amount_minor'],
      after: { quantity: 2, unit_amount_minor: 5_000, amount_minor: 10_000 },
    });
  });

  it('clears both for a plain amount, and a plain expense can become quantity x unit', () => {
    const f = setup();
    const id = f.approved(12_000, QTY);
    f.controls.editExpense(
      f.owner,
      editOf(f, id, { amountMinor: 11_111, quantity: null, unitAmountMinor: null }),
    );
    expect(pick(f.row(id))).toEqual({
      amount_minor: 11_111,
      quantity: null,
      unit_amount_minor: null,
    });
    // Plain expense: a new total alone is an ordinary edit.
    f.controls.editExpense(f.owner, editOf(f, id, { amountMinor: 12_222 }));
    expect(pick(f.row(id))).toEqual({
      amount_minor: 12_222,
      quantity: null,
      unit_amount_minor: null,
    });
    f.controls.editExpense(
      f.owner,
      editOf(f, id, { amountMinor: undefined, quantity: 5, unitAmountMinor: 2_000 }),
    );
    expect(pick(f.row(id))).toEqual({
      amount_minor: 10_000,
      quantity: 5,
      unit_amount_minor: 2_000,
    });
  });

  it('keeps the quantity on edits that do not touch the total (single and bulk)', () => {
    const f = setup();
    const id = f.approved(12_000, QTY);
    f.controls.editExpense(f.owner, editOf(f, id, { description: 'Three nights' }));
    expect(pick(f.row(id))).toEqual({
      amount_minor: 12_000,
      quantity: 3,
      unit_amount_minor: 4_000,
    });
    f.controls.editExpense(f.owner, editOf(f, id, { amountMinor: undefined, category: 'lodging' }));
    expect(f.row(id)).toMatchObject({ category: 'lodging', quantity: 3, unit_amount_minor: 4_000 });
    f.controls.applyBatch(f.owner, {
      operation: 'edit',
      items: [{ id, version: f.version(id) }],
      reason: 'Bulk category fix',
      change: { category: 'hotel' },
    } as never);
    expect(f.row(id)).toMatchObject({ category: 'hotel', quantity: 3, unit_amount_minor: 4_000 });
  });

  it('shows original quantity and unit next to the recoverable client charge and removes a stale approved amount', () => {
    const f = setup();
    const id = f.classified(12_000, QTY);
    if (!f.row(id)?.finance_approved_at) f.repository.financeApproveExpense(f.finance, id);
    const ready = () => f.v3.projectFinance(f.owner, f.project.id, undefined, undefined, {
      includeReadyDetails: true,
    }).approvedUnbilledSources.find(source => source.sourceId === id);
    expect(ready()).toMatchObject({
      sourceType: 'expense', amountMinor: '12000', quantity: 3, unitAmountMinor: '4000',
      receiptAmountMinor: '12000', receiptCurrency: 'EUR', category: 'hotel',
    });
    f.controls.editExpense(f.owner, editOf(f, id, { amountMinor: undefined, quantity: 2 }));
    expect(ready()).toBeUndefined();
  });

  it('a new quantity on a classified expense sends it back to classification', () => {
    const f = setup();
    const id = f.classified(12_000, QTY);
    expect(f.row(id)).toMatchObject({ commercial_classification_state: 'classified' });
    f.controls.editExpense(f.owner, editOf(f, id, { amountMinor: undefined, quantity: 2 }));
    expect(f.row(id)).toMatchObject({
      amount_minor: 8_000,
      quantity: 2,
      commercial_classification_state: 'unclassified',
      billing_amount_minor: null,
      finance_approved_at: null,
      assignment_extra_item_id: null,
    });
    // Same total, different split: still a money change for the client line.
    const again = f.classified(12_000, QTY);
    f.controls.editExpense(
      f.owner,
      editOf(f, again, { amountMinor: undefined, quantity: 6, unitAmountMinor: 2_000 }),
    );
    expect(f.row(again)).toMatchObject({
      amount_minor: 12_000,
      quantity: 6,
      commercial_classification_state: 'unclassified',
    });
  });

  it('links the Extras item only to one of the person on this project', () => {
    const f = setup();
    const id = f.approved(12_000, QTY);
    const member = f.sqlite
      .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
      .get(f.project.id, f.worker.userId) as { id: string };
    const now = new Date().toISOString();
    f.sqlite
      .prepare(
        `INSERT INTO assignment_extra(id,project_member_id,version,currency,created_by,created_at)
         VALUES('oeq-extra',?,1,'EUR',?,?)`,
      )
      .run(member.id, f.owner.userId, now);
    f.sqlite
      .prepare(
        `INSERT INTO assignment_extra_item(id,assignment_extra_id,position,kind,counted,client_unit_minor,worker_unit_minor,replaces_categories_json)
         VALUES('oeq-item','oeq-extra',1,'hotel','quantity',5000,4000,'["hotel"]')`,
      )
      .run();
    expect(() =>
      f.controls.editExpense(f.owner, editOf(f, id, { assignmentExtraItemId: 'missing-item' })),
    ).toThrow(/Extras item of this person/u);
    f.controls.editExpense(f.owner, editOf(f, id, { assignmentExtraItemId: 'oeq-item' }));
    expect(f.row(id)).toMatchObject({ assignment_extra_item_id: 'oeq-item', quantity: 3 });
    f.controls.editExpense(f.owner, editOf(f, id, { assignmentExtraItemId: null }));
    expect(f.row(id)).toMatchObject({ assignment_extra_item_id: null });
    const events = f.audits('expense.owner_edit');
    expect(JSON.parse(events.at(-1)!.metadata_json)).toMatchObject({
      changedFields: ['assignment_extra_item_id'],
    });
  });

  it('on a draft invoice: refused without consent, released and edited with it', () => {
    const f = setup();
    const id = f.classified(12_000, QTY);
    f.repository.financeApproveExpense(f.finance, id);
    const rule = f.repository.createBillingRule(f.finance, {
      projectId: f.project.id,
      legalEntityId: f.legacy.id,
      streamType: 'expense',
      cadenceType: 'custom',
      currency: 'EUR',
      effectiveFrom: '2026-08-01',
    } as never) as { id: string };
    const draft = f.repository.createInvoiceDraft(
      f.finance,
      rule.id,
      '2026-08-01',
      '2026-08-31',
    ) as {
      id: string;
    };
    const onDraft = () =>
      f.sqlite
        .prepare(
          "SELECT invoice_id FROM invoice_source WHERE source_type='expense' AND source_id=?",
        )
        .all(id) as Array<{ invoice_id: string }>;
    expect(onDraft().map((row) => row.invoice_id)).toEqual([draft.id]);
    const before = f.row(id);
    let caught: unknown;
    try {
      f.controls.editExpense(f.owner, editOf(f, id, { amountMinor: undefined, quantity: 2 }));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(OwnerExpenseBlockedError);
    expect((caught as OwnerExpenseBlockedError).block.code).toBe('on_draft_invoice');
    expect(f.row(id)).toEqual(before);
    // The 0102 draft trigger also refuses a direct write while the draft holds it.
    expect(() =>
      f.sqlite.prepare('UPDATE expense SET quantity=2,amount_minor=8000 WHERE id=?').run(id),
    ).toThrow(/immutable/u);
    const confirmed = { amountMinor: undefined, quantity: 2, releaseDraft: true };
    expect(() => f.controls.editExpense(f.owner, editOf(f, id, { ...confirmed, draftInvoiceId: 'other-draft' }))).toThrow(/changed/i);
    const batch = { operation: 'delete' as const, reason: 'Remove incorrect expense', releaseDraft: true };
    expect(() => f.controls.applyBatch(f.owner, { ...batch, items: [{ id, version: f.version(id), draftInvoiceId:  'other-draft' }] })).toThrow();
    expect(onDraft().map(row => row.invoice_id)).toEqual([draft.id]);
    expect(f.row(id)).toEqual(before);
    const result = f.controls.editExpense(
      f.owner,
      editOf(f, id, { ...confirmed, draftInvoiceId: draft.id }),
    ) as { releasedDrafts?: Array<{ invoiceId: string }> };
    expect(result.releasedDrafts?.map((entry) => entry.invoiceId)).toEqual([draft.id]);
    expect(onDraft()).toEqual([]);
    expect(f.row(id)).toMatchObject({
      amount_minor: 8_000,
      quantity: 2,
      unit_amount_minor: 4_000,
      commercial_classification_state: 'unclassified',
    });
  });

  it('never edits quantity, unit or item on an invoiced expense (trigger and block)', () => {
    const f = setup();
    const id = f.classified(12_000, QTY);
    // Simulate a live invoice holding it: the code refuses before the 0102 trigger would.
    f.sqlite.exec('PRAGMA foreign_keys=OFF');
    f.sqlite.prepare("UPDATE expense SET invoice_id='oeq-live-invoice' WHERE id=?").run(id);
    f.sqlite.exec('PRAGMA foreign_keys=ON');
    const before = f.row(id);
    expect(() =>
      f.controls.editExpense(f.owner, editOf(f, id, { amountMinor: undefined, quantity: 2 })),
    ).toThrow();
    expect(f.row(id)).toEqual(before);
    expect(() =>
      f.sqlite.prepare('UPDATE expense SET quantity=2,amount_minor=8000 WHERE id=?').run(id),
    ).toThrow(/invoiced expense is immutable/u);
  });
});
