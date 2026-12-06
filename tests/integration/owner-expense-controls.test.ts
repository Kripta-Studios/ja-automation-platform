import { afterEach, describe, expect, it } from 'vitest';
import { projectExpenseTotals } from '../../apps/portal/src/lib/server/project-expense-totals.ts';
import { readCashMovements } from '../../apps/portal/src/lib/server/cash-calendar.ts';
import { recordCurrencyConversion } from '../../packages/database/src/domains/fx/currency-conversion.ts';
import { currentInvoiceExpenseIds } from '../../packages/database/src/domains/billing/invoice-current-expense.ts';
import type { Principal } from '@ja/domain';
import { AssignmentExpensePolicyRepository } from '../../packages/database/src/domains/expenses/assignment-expense-policy-repository.ts';
import {
  OwnerExpenseBatchBlockedError,
  OwnerExpenseBlockedError,
  OwnerExpenseControls,
  OwnerTimeControls,
  AccessDeniedError,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  signInB5Principal,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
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
  const draft = (amount = 12_345) =>
    base.repository.createExpense(worker, {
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
  const submitted = (amount?: number) => {
    const id = draft(amount);
    base.repository.submitExpense(worker, id, version(id));
    return id;
  };
  const approved = (amount?: number) => {
    const id = submitted(amount);
    base.repository.operationalApproveExpense(manager, id, 'approved');
    return id;
  };
  const classified = (amount?: number) => {
    const id = approved(amount);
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

describe('Owner expense controls (R2, plan 06 section 3.2)', () => {
  it('marks an approved classified expense as invoiced outside and undoes it', () => {
    const f = setup();
    const id = f.classified();
    expect(f.controls.status(f.finance, id).blocks.mark_external).toBeNull();
    const marked = f.controls.markInvoicedExternally(f.finance, {
      expenseId: id,
      version: f.version(id),
      reason: 'Charged on invoice 2231',
      reference: '2231',
    });
    expect(marked.version).toBe(f.version(id));
    expect(f.row(id)).toMatchObject({
      billing_treatment: 'internal_non_billable',
      client_treatment: 'non_billable',
      approval_state: 'approved',
    });
    const status = f.controls.status(f.finance, id);
    expect(status.externalInvoice).toMatchObject({ reference: '2231' });
    expect(status.blocks.mark_external?.code).toBe('already_external');
    expect(f.audits('expense.external_invoice_mark')).toHaveLength(1);
    f.controls.revertInvoicedExternally(f.finance, {
      expenseId: id,
      version: f.version(id),
      reason: 'Marked by mistake',
    });
    expect(f.row(id)).toMatchObject({
      billing_treatment: 'reimbursable_at_cost',
      client_treatment: 'reimbursable',
    });
    expect(f.controls.status(f.finance, id).externalInvoice).toBeNull();
    // Two classification revisions were appended, never rewritten.
    expect(
      (
        f.sqlite
          .prepare('SELECT COUNT(*) count FROM expense_classification_revision WHERE expense_id=?')
          .get(id) as { count: number }
      ).count,
    ).toBe(3);
  });

  it('refuses invoiced outside on a not yet classified expense with its code', () => {
    const f = setup();
    const id = f.approved();
    expect(() =>
      f.controls.markInvoicedExternally(f.finance, {
        expenseId: id,
        version: f.version(id),
        reason: 'Charged outside',
      }),
    ).toThrow(OwnerExpenseBlockedError);
    expect(f.controls.status(f.owner, id).blocks.mark_external?.code).toBe('not_classified');
  });

  it('lets the owner edit and remove an unclassified approved expense and checks the version', () => {
    const f = setup();
    const id = f.approved();
    const status = f.controls.status(f.owner, id);
    expect([status.blocks.edit, status.blocks.delete]).toEqual([null, null]);
    f.controls.editExpense(f.owner, editOf(f, id, { amountMinor: 4_567 }));
    expect(f.row(id)).toMatchObject({ amount_minor: 4567, approval_state: 'approved' });
    const remove = {
      expenseId: id,
      operation: 'delete' as const,
      reason: 'Duplicate unclassified receipt',
    };
    expect(() =>
      f.controls.manageExpense(f.owner, { ...remove, version: status.version }),
    ).toThrow();
    expect(() =>
      f.controls.manageExpense(f.finance, { ...remove, version: f.version(id) }),
    ).toThrow(AccessDeniedError);
    f.controls.manageExpense(f.owner, { ...remove, version: f.version(id) });
    expect(f.row(id)).toBeUndefined();
  });

  it('revises and removes a paid source without changing the historical expense, payout or FX', () => {
    const f=setup();
    const id=f.classified();
    f.v3.recordReimbursement(f.finance,{expenseId:id,reference:'BANK-ORIGINAL'});
    const original=f.row(id)!;
    const input=editOf(f,id,{vendor:'Corrected lodging',description:'Reconciled',amountMinor:3400,quantity:2,unitAmountMinor:1700,currency:'USD'});
    const edit=f.controls.editExpense(f.owner,input);
    expect(edit.version).toBe(Number(original.version)+1);
    expect(f.row(id)).toEqual(original);
    expect(projectExpenseTotals(f.sqlite,f.project.id).clientNoRate.amounts).toContainEqual({currency:'USD',amountMinor:'3400'});
    expect(f.repository.expenseDetail(f.owner,id)).toMatchObject({currency:'USD',vendor:'Corrected lodging',amount_minor:3400,quantity:2,unit_amount_minor:1700,project_currency_amount_minor:null,reimbursement_amount_minor:12345});
    expect(f.repository.listExpensesForScope(f.owner).find(r=>r.id===id)).toMatchObject({amount_minor:3400,version:edit.version});
    expect(()=>f.controls.editExpense(f.owner,input)).toThrow();
    expect(()=>f.controls.manageExpense(f.finance,{expenseId:id,version:edit.version,operation:'delete',reason:''})).toThrow(AccessDeniedError);
    const removed=f.controls.manageExpense(f.owner,{expenseId:id,version:edit.version,operation:'delete',reason:'Duplicate'});
    expect(removed.voided).toBe(true);
    expect(currentInvoiceExpenseIds(f.sqlite, f.project.id, [id]).size).toBe(0);
    expect(f.row(id)).toEqual(original);
    expect(f.repository.listExpensesForScope(f.owner).some(r=>r.id===id)).toBe(false);
    expect(projectExpenseTotals(f.sqlite,f.project.id).clientNoRate.count).toBe(0);
    expect(f.repository.expenseDetail(f.owner,id)).toMatchObject({approval_state:'void',reimbursement_reference:'BANK-ORIGINAL'});
    expect(f.controls.status(f.owner,id).sourceCorrection).toMatchObject({removed:true,revisionCount:2,original:{currency:'EUR',amount_minor:12345}});
  });

  it('invoices the corrected receipt and its confirmed FX while retaining the historical payout', () => {
    const f = setup();
    const id = f.classified();
    if (!f.row(id)!.finance_approved_at) f.repository.financeApproveExpense(f.finance, id);
    f.v3.recordReimbursement(f.finance, { expenseId: id, reference: 'BANK-ORIGINAL' });
    const legalEntityId = String(f.sqlite.prepare("SELECT id FROM legal_entity WHERE code='OEC'").get()!.id);
    f.repository.createInvoiceNumberPolicy(f.owner, { legalEntityId, prefix: 'OEC', digits: 6,
      effectiveFrom: '2026-01-01', accountantApprovedAt: '2026-01-01T00:00:00.000Z' });
    const rule = f.repository.createBillingRule(f.finance, { projectId: f.project.id, legalEntityId,
      streamType: 'expense', cadenceType: 'custom', currency: 'EUR', effectiveFrom: '2026-01-01' });
    const scope = { projectId: f.project.id, billingRuleId: rule.id, periodStart: '2026-08-01', periodEnd: '2026-08-31' };
    const source = () => f.repository.invoiceCompositionSources(f.finance, scope).sources.find(row => row.id === id);
    const original = source()!;
    const edit = f.controls.editExpense(f.owner, editOf(f, id, { amountMinor: 5000, currency: 'USD' }));
    expect(source()).toMatchObject({ version: edit.version, originalAmountMinor: '5000', originalCurrency: 'USD' });
    expect(source()?.clientChargeMinor).toBeUndefined();
    const draft = (version: number, requestKey: string) => f.repository.createSelectedInvoiceDraft(f.finance,
      { ...scope, sources: [{ type: 'expense', id, version }], requestKey });
    expect(() => draft(original.version, 'original-version')).toThrow();
    expect(() => draft(edit.version, 'without-corrected-fx')).toThrow();
    recordCurrencyConversion(f.sqlite, f.finance, { sourceKind: 'expense', sourceId: id, targetCurrency: 'EUR',
      rate: '0.8', rateSource: 'manual', idempotencyKey: 'corrected-paid-receipt-fx', expectedCurrentId: null });
    expect(source()).toMatchObject({ version: edit.version + 1, clientChargeMinor: '4000' });
    expect(() => draft(edit.version, 'before-fx')).toThrow();
    expect(source()!.blockers).toEqual([]);
    const invoice = draft(edit.version + 1, 'corrected-fx');
    f.repository.approveInvoiceDraft(f.finance, invoice.id);
    f.repository.issueInvoice(f.finance, invoice.id);
    expect(f.sqlite.prepare("SELECT subtotal_minor FROM invoice_line WHERE invoice_id=? AND source_type='expense'").get(invoice.id))
      .toMatchObject({ subtotal_minor: 4000 });
    expect(f.row(id)).toMatchObject({ currency: 'EUR', amount_minor: 12345, reimbursement_amount_minor: 12345,
      reimbursement_reference: 'BANK-ORIGINAL' });
  });

  it('records a full bank return, permits correction and preserves both historical cash movements', () => {
    const f = setup();
    const id = f.classified();
    f.v3.recordReimbursement(f.finance, { expenseId: id, reference: 'BANK-PAID' });
    const status = f.controls.status(f.owner, id);
    expect(status.blocks.edit).toBeNull();
    expect(status.financialCorrection).toBe(true);
    expect(status.returnableReimbursement?.amountMinor).toBe('12345');
    const input = {
      expenseId: id,
      version: status.version,
      reference: 'BANK-RETURNED',
      returnedOn: status.returnableReimbursement!.paidOn,
      reason: 'Worker returned duplicate transfer',
    };
    expect(() => f.controls.recordReturnedReimbursement(f.finance, input)).toThrow(
      AccessDeniedError,
    );
    expect(() =>
      f.controls.recordReturnedReimbursement(f.owner, { ...input, returnedOn: '1999-01-01' }),
    ).toThrow();
    f.controls.recordReturnedReimbursement(f.owner, input);
    expect(() => f.controls.recordReturnedReimbursement(f.owner, input)).toThrow();
    expect(f.row(id)).toMatchObject({
      reimbursement_state: 'pending',
      reimbursement_reference: null,
    });
    expect(() =>
      f.v3.recordReimbursement(f.finance, { expenseId: id, reference: 'BANK-PAID' }),
    ).toThrow(/returned/);
    expect(f.controls.status(f.owner, id).blocks.edit).toBeNull();
    f.controls.manageExpense(f.owner, {
      expenseId: id,
      version: f.version(id),
      operation: 'delete',
      reason: 'Remove duplicate receipt',
    });
    const history = readCashMovements({ ...f, principal: f.owner }).filter(
      (row) => row.sourceId === id,
    );
    expect(history.map((row) => [row.reference, row.amountMinor])).toEqual([
      ['BANK-PAID', '-12345'],
      ['BANK-RETURNED', '12345'],
    ]);
  });

  it('reopens and deletes an expense with a classification history (delete voids)', () => {
    const f = setup();
    const reopened = f.classified();
    f.controls.manageExpense(f.owner, {
      expenseId: reopened,
      version: f.version(reopened),
      operation: 'reopen',
      reason: 'Wrong project',
    });
    expect(f.row(reopened)).toMatchObject({
      approval_state: 'draft',
      commercial_classification_state: 'unclassified',
    });
    const voided = f.classified();
    const result = f.controls.manageExpense(f.owner, {
      expenseId: voided,
      version: f.version(voided),
      operation: 'delete',
      reason: 'Duplicate receipt',
    });
    expect(result.voided).toBe(true);
    expect(f.row(voided)).toMatchObject({ approval_state: 'void' });
    expect(f.audits('expense.void').map((event) => event.entity_id)).toEqual([voided]);
    expect(f.controls.status(f.owner, voided).blocks.delete?.code).toBe('void_entry');
    const removed = f.submitted();
    expect(
      f.controls.manageExpense(f.owner, {
        expenseId: removed,
        version: f.version(removed),
        operation: 'delete',
        reason: 'Test data',
      }).voided,
    ).toBe(false);
    expect(f.row(removed)).toBeUndefined();
  });

  it('only lets the deleting owner session restore its current voided revision', () => {
    const f = setup();
    const id = f.classified();
    const before = f.row(id)!;
    const removed = f.controls.manageExpense(f.owner, {
      expenseId: id,
      version: f.version(id),
      operation: 'delete',
      reason: 'Duplicate expense under review',
    });
    expect(removed.voided).toBe(true);
    const input = { expenseId: id, version: f.version(id), reason: 'Original receipt was valid' };
    const otherOwnerSession = stepUpB5Principal(f.sqlite, f.owner, 'separate-owner-session');
    expect(f.controls.undoableExpenses(otherOwnerSession)).toEqual([]);
    expect(() => f.controls.undoDelete(otherOwnerSession, input)).toThrow();
    expect(() => f.controls.undoDelete(f.finance, input)).toThrow(AccessDeniedError);
    expect(f.controls.undoableExpenses(f.owner)).toMatchObject([{ id, version: input.version }]);
    expect(() =>
      f.controls.undoDelete(f.owner, { ...input, version: input.version - 1 }),
    ).toThrow();
    f.controls.undoDelete(f.owner, input);
    expect(f.row(id)).toMatchObject({
      approval_state: 'approved',
      commercial_classification_state: before.commercial_classification_state,
      billing_amount_minor: before.billing_amount_minor,
    });
    expect(f.controls.undoableExpenses(f.owner)).toEqual([]);
    expect(() => f.controls.undoDelete(f.owner, input)).toThrow();
    expect(
      f
        .audits('expense.owner_edit')
        .some((event) => JSON.parse(event.metadata_json).kind === 'undo_owner_delete'),
    ).toBe(true);
  });

  it('edits approved expenses: a new amount sends it back to classification, a category keeps it', () => {
    const f = setup();
    const id = f.classified();
    f.controls.editExpense(f.owner, editOf(f, id, { category: 'lodging' }));
    expect(f.row(id)).toMatchObject({
      category: 'lodging',
      commercial_classification_state: 'classified',
      approval_state: 'approved',
    });
    f.controls.editExpense(f.owner, editOf(f, id, { amountMinor: 10_000 }));
    expect(f.row(id)).toMatchObject({
      amount_minor: 10_000,
      commercial_classification_state: 'unclassified',
      billing_amount_minor: null,
      finance_approved_at: null,
      approval_state: 'approved',
    });
    expect(() => f.controls.editExpense(f.owner, editOf(f, id, {}))).toThrow('Nothing changed');
    expect(() => f.controls.editExpense(f.finance, editOf(f, id, { category: 'x' }))).toThrow(
      AccessDeniedError,
    );
    const events = f.audits('expense.owner_edit');
    expect(events).toHaveLength(2);
    expect(JSON.parse(events[1]!.metadata_json)).toMatchObject({
      changedFields: ['amount_minor'],
      classificationReset: true,
    });
  });

  it('edits and approves a waiting expense in one step, only when waiting', () => {
    const f = setup();
    const id = f.submitted();
    const result = f.controls.editAndApprove(f.owner, editOf(f, id, { amountMinor: 11_000 }));
    expect(result.approved).toBe(true);
    expect(f.row(id)).toMatchObject({ approval_state: 'approved', amount_minor: 11_000 });
    expect(f.audits('expense.owner_edit_approve')).toHaveLength(1);
    expect(() => f.controls.editAndApprove(f.owner, editOf(f, id, { amountMinor: 9_000 }))).toThrow(
      OwnerExpenseBlockedError,
    );
    expect(f.controls.status(f.owner, id).blocks.edit_and_approve?.code).toBe('not_waiting');
  });

  it('applies a bulk change to all or none, listing every blocked expense', () => {
    const f = setup();
    const first = f.approved();
    const second = f.approved();
    const waiting = f.submitted();
    const before = [first, second, waiting].map((id) => f.row(id));
    try {
      f.controls.applyBatch(f.finance, {
        operation: 'mark_external',
        reason: 'Charged outside',
        items: [first, second, waiting].map((id) => ({ id, version: f.version(id) })),
      });
      expect.unreachable();
    } catch (caught) {
      expect(caught).toBeInstanceOf(OwnerExpenseBatchBlockedError);
      expect(
        (caught as OwnerExpenseBatchBlockedError).blocked.map((item) => [item.id, item.code]),
      ).toEqual([
        [first, 'not_classified'],
        [second, 'not_classified'],
        [waiting, 'not_approved'],
      ]);
    }
    expect([first, second, waiting].map((id) => f.row(id))).toEqual(before);
    const result = f.controls.applyBatch(f.owner, {
      operation: 'edit',
      reason: 'All lodging',
      change: { category: 'lodging' },
      items: [first, second, waiting].map((id) => ({ id, version: f.version(id) })),
    });
    expect(result).toMatchObject({ count: 3, totals: [{ currency: 'EUR', amountMinor: 37_035 }] });
    expect([first, second, waiting].map((id) => f.row(id)!.category)).toEqual([
      'lodging',
      'lodging',
      'lodging',
    ]);
    const events = f.audits('expense.owner_edit').map((event) => JSON.parse(event.metadata_json));
    expect(new Set(events.map((event) => event.batch.batchId))).toEqual(new Set([result.batchId]));
    expect(() =>
      f.controls.applyBatch(f.finance, {
        operation: 'delete',
        reason: 'Remove',
        items: [{ id: first, version: f.version(first) }],
      }),
    ).toThrow(AccessDeniedError);
    const deleted = f.controls.applyBatch(f.owner, {
      operation: 'delete',
      reason: 'Duplicates',
      items: [first, second].map((id) => ({ id, version: f.version(id) })),
    });
    expect(deleted.applied).toEqual([
      { id: first, version: null },
      { id: second, version: null },
    ]);
  });
});

describe('Owner "Edit and approve" on waiting hours (R2, plan 06 section 5.5)', () => {
  it('edits and approves waiting hours in one step and refuses other states', () => {
    const f = setup();
    const entry = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: '2026-08-20',
      category: 'regular',
      minutes: 480,
      summary: 'Commissioning',
    });
    f.repository.submitTime(f.worker, entry.id, entry.version);
    const controls = new OwnerTimeControls(f.sqlite);
    const timeVersion = () =>
      Number(
        (
          f.sqlite.prepare('SELECT version FROM time_entry WHERE id=?').get(entry.id) as {
            version: number;
          }
        ).version,
      );
    const input = (minutes: number) => ({
      timeEntryId: entry.id,
      version: timeVersion(),
      reason: 'Worker forgot one hour',
      workDate: '2026-08-20',
      category: 'regular',
      minutes,
      startTime: null,
      endTime: null,
      breakMinutes: null,
      summary: 'Commissioning',
    });
    const approve = (id: string) =>
      f.repository.operationalApproveTime(f.owner as Principal, id, 'approved');
    const result = controls.editAndApprove(f.owner, input(540), approve);
    expect(result).toMatchObject({ approved: true, changedFields: ['minutes'] });
    expect(
      f.sqlite.prepare('SELECT approval_state,minutes FROM time_entry WHERE id=?').get(entry.id),
    ).toMatchObject({ approval_state: 'approved', minutes: 540 });
    expect(
      f.sqlite
        .prepare("SELECT COUNT(*) count FROM audit_event WHERE action='time.owner_edit_approve'")
        .get(),
    ).toMatchObject({ count: 1 });
    expect(() => controls.editAndApprove(f.owner, input(600), approve)).toThrow(
      'Only waiting hours can be edited and approved here.',
    );
  });
});
