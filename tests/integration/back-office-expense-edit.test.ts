import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@ja/domain';
import { AssignmentExpensePolicyRepository } from '../../packages/database/src/domains/expenses/assignment-expense-policy-repository.ts';
import {
  AccessDeniedError,
  BackOfficeAccess,
  BackOfficeChanges,
  OwnerExpenseControls,
  ValidationError,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  signInB5Principal,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * R5 (plan 10, sections 3 and 4.2): the back office edits expenses through R2's owner expense
 * path. Not approved: saved in place with a reason, the state stays (B3). Approved, switch on:
 * a correction created and sent for approval, the original unchanged (B4). Approved, switch
 * off: saved directly, still approved, the owner gets a `back_office_change` notice (B6).
 * Never approves, never marks invoiced outside, never deletes or reopens (B1, B7, B9).
 */
vi.setConfig({ testTimeout: 180_000 });
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

function setup() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const owner = stepUpB5Principal(base.sqlite, base.owner, 'bo-expense');
  const financeSession = stepUpB5Principal(base.sqlite, base.finance, 'bo-expense');
  const worker = signInB5Principal(base.sqlite, base.worker, 'bo-expense');
  const manager = signInB5Principal(base.sqlite, base.manager, 'bo-expense');
  const legacy = base.repository.createLegalEntity(owner, {
    code: 'BOE',
    legalName: 'Back office expenses',
    currency: 'EUR',
    billingAddress: 'Test address',
    companyIdentifiers: 'BOE',
  });
  const v3 = base.v3 as unknown as Record<string, (...args: unknown[]) => unknown>;
  const revision = v3['createCanonicalLegalEntityRevision']!.call(base.v3, financeSession, {
    legacyLegalEntityId: legacy.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Back Office Expenses S.L.',
    taxIdentifier: 'ESB87654321',
    registrationIdentifier: 'BOE-REG',
    addressLine1: 'Calle 2',
    addressLine2: '',
    locality: 'Madrid',
    region: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR',
    timezone: 'Europe/Madrid',
    reason: 'Canonical authority for back-office expense edits',
    idempotencyKey: 'boe:revision',
  }) as { revisionId: string };
  v3['assignCanonicalLegalEntityToProject']!.call(base.v3, financeSession, {
    projectId: base.project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'Bind project for back-office expense edits',
    idempotencyKey: 'boe:assignment',
  });
  const member = base.sqlite
    .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
    .get(base.project.id, base.worker.userId) as { id: string };
  new AssignmentExpensePolicyRepository(base.sqlite).create(financeSession, {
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
  const access = new BackOfficeAccess(base.sqlite);
  let accessVersion: number | null = null;
  const grant = (approvedEditsNeedOwner: boolean) => {
    const result = access.set(owner, {
      userId: base.finance.userId,
      enabled: true,
      approvedEditsNeedOwner,
      seesWorkerPay: false,
      expectedVersion: accessVersion,
    }) as { version?: number } | undefined;
    accessVersion =
      result?.version ??
      Number(
        (
          base.sqlite
            .prepare("SELECT version FROM user_capability WHERE user_id=? AND capability='back_office'")
            .get(base.finance.userId) as { version: number }
        ).version,
      );
  };
  /** The principal exactly as a request builds it (principalFor reads the capability row). */
  const backOffice = (): Principal =>
    base.repository.principalFor(base.finance.userId, financeSession.sessionId);
  const changes = () => new BackOfficeChanges(base.sqlite, { expenses: controls });
  const row = (id: string) =>
    base.sqlite.prepare('SELECT * FROM expense WHERE id=?').get(id) as Record<
      string,
      string | number | null
    >;
  const version = (id: string) => Number(row(id).version);
  const submitted = (amount = 12_345) => {
    const id = base.repository.createExpense(worker, {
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
    base.repository.submitExpense(worker, id, version(id));
    return id;
  };
  const approved = (amount?: number) => {
    const id = submitted(amount);
    base.repository.operationalApproveExpense(manager, id, 'approved');
    return id;
  };
  const edit = (id: string, change: Record<string, unknown> = {}) => ({
    expenseId: id,
    version: version(id),
    reason: 'Receipt shows a different total',
    spentOn: String(row(id).spent_on),
    category: String(row(id).category),
    vendor: String(row(id).vendor ?? ''),
    description: String(row(id).description ?? ''),
    ...change,
  });
  const audits = (action: string) =>
    base.sqlite
      .prepare('SELECT entity_id,metadata_json FROM audit_event WHERE action=? ORDER BY rowid')
      .all(action) as Array<{ entity_id: string; metadata_json: string }>;
  return {
    ...base,
    owner,
    financeSession,
    controls,
    grant,
    backOffice,
    changes,
    row,
    version,
    submitted,
    approved,
    edit,
    audits,
  };
}

describe('back-office expense editing (R5 on R2)', () => {
  it('panel: plain finance cannot edit; the back office edits but never marks, approves or deletes', () => {
    const f = setup();
    const id = f.approved();
    const plain = f.controls.status(f.financeSession, id);
    expect(plain.blocks.edit?.code).toBe('owner_only');
    expect(plain.backOffice).toBeUndefined();
    f.grant(true);
    const status = f.controls.status(f.backOffice(), id);
    expect(status).toMatchObject({ backOffice: true, backOfficeProposes: true });
    expect(status.blocks.edit).toBeNull();
    for (const operation of [
      'mark_external',
      'revert_external',
      'delete',
      'reopen',
      'edit_and_approve',
    ] as const)
      expect(status.blocks[operation]?.code, operation).toBe('owner_only');
    const list = f.controls.statusMany(f.backOffice(), [id]).get(id)!;
    expect(Object.values(list.ops).every((block) => block?.code === 'owner_only')).toBe(true);
    // B9: the server refuses invoiced outside and its batch, edit-and-approve and batch edits.
    expect(() =>
      f.controls.markInvoicedExternally(f.backOffice(), {
        expenseId: id,
        version: f.version(id),
        reason: 'Invoiced by hand',
      }),
    ).toThrow(AccessDeniedError);
    expect(() =>
      f.controls.applyBatch(f.backOffice(), {
        operation: 'mark_external',
        reason: 'Invoiced by hand',
        items: [{ id, version: f.version(id) }],
      }),
    ).toThrow(AccessDeniedError);
    expect(() => f.controls.editAndApprove(f.backOffice(), f.edit(id))).toThrow(
      AccessDeniedError,
    );
    expect(() => f.controls.editExpense(f.backOffice(), f.edit(id))).toThrow(AccessDeniedError);
  });

  it('waiting expense: saved in place with the reason, still waiting (B3); no reason refused', () => {
    const f = setup();
    f.grant(true);
    const id = f.submitted();
    expect(() => f.changes().editExpense(f.backOffice(), f.edit(id, { reason: '' }))).toThrow(
      ValidationError,
    );
    const result = f.changes().editExpense(
      f.backOffice(),
      f.edit(id, { description: 'Lodging, two nights', amountMinor: 13_000 }),
    );
    expect(result.outcome).toBe('saved');
    expect(f.row(id)).toMatchObject({
      approval_state: 'submitted',
      amount_minor: 13_000,
      description: 'Lodging, two nights',
    });
    const [audit] = f.audits('record.back_office_edit');
    expect(audit?.entity_id).toBe(id);
    expect(JSON.parse(audit!.metadata_json)).toMatchObject({
      actorRole: 'back_office',
      approved: false,
      approvalState: 'submitted',
    });
    // B1/B7: the back office still cannot approve it.
    expect(() =>
      f.repository.operationalApproveExpense(f.backOffice(), id, 'approved'),
    ).toThrow();
    expect(f.row(id).approval_state).toBe('submitted');
  });

  it('approved expense, switch on: a submitted correction; the original is unchanged (B4)', () => {
    const f = setup();
    f.grant(true);
    const id = f.approved();
    const before = f.row(id);
    expect(() =>
      f.changes().editExpense(f.backOffice(), f.edit(id, { clientTreatment: 'non_billable' })),
    ).toThrow(ValidationError);
    const result = f.changes().editExpense(f.backOffice(), f.edit(id, { amountMinor: 13_000 }));
    expect(result.outcome).toBe('proposed');
    if (result.outcome !== 'proposed') throw new Error('expected a proposal');
    expect(f.row(id)).toMatchObject({
      approval_state: 'approved',
      amount_minor: before.amount_minor,
      version: before.version,
    });
    expect(f.row(result.correctionId)).toMatchObject({
      approval_state: 'submitted',
      amount_minor: 13_000,
    });
    expect(
      f.sqlite
        .prepare(
          "SELECT original_id FROM record_correction_link WHERE record_type='expense' AND correction_id=?",
        )
        .get(result.correctionId),
    ).toEqual({ original_id: id });
    const [audit] = f.audits('record.back_office_change_request');
    expect(audit?.entity_id).toBe(id);
    expect(JSON.parse(audit!.metadata_json)).toMatchObject({
      actorRole: 'back_office',
      correctionId: result.correctionId,
      changedFields: ['amount_minor'],
    });
    expect(f.repository.backOfficeProposalForReview(f.owner, 'expense', result.correctionId)?.changes).toEqual([
      { key: 'amount_minor', before: before.amount_minor, after: 13_000 },
    ]);
    expect(() => f.repository.operationalApproveExpense(f.manager, result.correctionId, 'approved')).toThrow(AccessDeniedError);
    expect(() => f.repository.backOfficeProposalForReview(f.manager, 'expense', result.correctionId)).toThrow(AccessDeniedError);
    expect(f.repository.listApprovalQueue(f.manager, {view:'pending'}).map(row => row.id)).not.toContain(result.correctionId);
    expect(f.repository.pendingBackOfficeChanges(f.owner)).toBe(1);
    expect(f.repository.pendingBackOfficeChanges(f.backOffice(), { type: 'expense', id })).toBe(1);
    expect(f.repository.pendingBackOfficeChanges(f.owner, { type: 'expense', id: result.correctionId })).toBe(1);
    expect(f.repository.pendingBackOfficeChanges(f.manager)).toBe(0);
    // The open proposal blocks a second change until the owner decides.
    expect(f.controls.status(f.backOffice(), id).blocks.edit?.code).toBe('correction_open');
    f.repository.operationalApproveExpense(f.owner, result.correctionId, 'rejected', 'Keep the original expense');
    expect(f.repository.pendingBackOfficeChanges(f.owner)).toBe(0);
    expect(f.row(id).approval_state).toBe('approved');
  });

  it('approved quantity expense, switch on: the proposal keeps amount = quantity x unit', () => {
    const f = setup();
    f.grant(true);
    const id = f.approved(3 * 4_000);
    f.sqlite
      .prepare('UPDATE expense SET quantity=3,unit_amount_minor=4000 WHERE id=?')
      .run(id);
    expect(() =>
      f.changes().editExpense(f.backOffice(), f.edit(id, { amountMinor: 13_000 })),
    ).toThrow(/quantity x unit/u);
    const result = f.changes().editExpense(f.backOffice(), f.edit(id, { quantity: 4 }));
    if (result.outcome !== 'proposed') throw new Error('expected a proposal');
    expect(f.row(result.correctionId)).toMatchObject({
      quantity: 4,
      unit_amount_minor: 4_000,
      amount_minor: 16_000,
      approval_state: 'submitted',
    });
  });

  it('approved expense, switch off: saved directly, still approved, the owner is notified (B6)', () => {
    const f = setup();
    f.grant(false);
    const id = f.approved();
    const result = f.changes().editExpense(
      f.backOffice(),
      f.edit(id, { description: 'Lodging, receipt corrected' }),
    );
    expect(result.outcome).toBe('saved_approved');
    expect(f.row(id)).toMatchObject({
      approval_state: 'approved',
      description: 'Lodging, receipt corrected',
    });
    expect(
      f.sqlite
        .prepare("SELECT user_id,subject_id FROM notification WHERE kind='back_office_change'")
        .all(),
    ).toEqual([
      {
        user_id: f.owner.userId,
        subject_id: `back-office-change:expense:${id}:v${f.version(id)}`,
      },
    ]);
    const [audit] = f.audits('record.back_office_edit');
    expect(JSON.parse(audit!.metadata_json)).toMatchObject({
      actorRole: 'back_office',
      approved: true,
    });
    // The direct path is only for the switch off: with it on the controls refuse.
    f.grant(true);
    expect(() =>
      f.controls.backOfficeEditExpense(f.backOffice(), f.edit(id, { description: 'Again' })),
    ).toThrow(AccessDeniedError);
  });

  it('plain finance (no capability) cannot use the back-office path (B15)', () => {
    const f = setup();
    const id = f.submitted();
    expect(() => f.changes().editExpense(f.financeSession, f.edit(id))).toThrow(
      AccessDeniedError,
    );
    expect(() => f.controls.backOfficeEditExpense(f.financeSession, f.edit(id))).toThrow(
      AccessDeniedError,
    );
  });
});
