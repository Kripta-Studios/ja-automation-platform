import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AccessDeniedError,
  BackOfficeAccess,
  BackOfficeChanges,
  ConflictError,
  OwnerTimeControls,
  R5SchemaMissingError,
  V3AccessDeniedError,
  ValidationError,
  readBackOffice,
} from '@ja/database';
import {
  canDecideOperationalApproval,
  canEditApprovedDirectly,
  canEditIssuer,
  canEditUnapprovedRecords,
  canMarkInvoicedOutside,
  canMessageWorkers,
  canProposeApprovedChange,
  canSeeProfit,
  canSeeWorkerPay,
  canVoidInvoice,
  isBackOffice,
  type Principal,
} from '@ja/domain';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  seedB5User,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * R5 back office (plan 10 sections 2-4, plan 16 R5-CM): a finance_admin with one capability row.
 * It edits hours, proposes changes to approved ones (switch on) or changes them directly
 * (switch off), and never approves, voids, marks invoiced outside or edits the issuer.
 */
vi.setConfig({ testTimeout: 180_000 });
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

/** A database from before migration 0106: the R5 tables and the role guard are not there yet. */
function withoutR5Schema(sqlite: { exec(sql: string): void }) {
  sqlite.exec(
    'DROP TRIGGER user_role_back_office_guard; DROP TABLE user_capability; DROP TABLE worker_message;',
  );
}

function setup(options: { schema?: boolean } = {}) {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  if (options.schema === false) withoutR5Schema(base.sqlite);
  seedB5User(base.sqlite, 'b5-plain-finance', 'finance_admin');
  const owner = stepUpB5Principal(base.sqlite, base.owner, 'r5-owner');
  const financeSession = stepUpB5Principal(base.sqlite, base.finance, 'r5-back-office');
  const plainFinance = stepUpB5Principal(
    base.sqlite,
    { userId: 'b5-plain-finance', role: 'finance_admin', projectIds: new Set() },
    'r5-plain-finance',
  );
  const access = new BackOfficeAccess(base.sqlite);
  const changes = new BackOfficeChanges(base.sqlite);
  /** The principal exactly as a request builds it (principalFor reads the capability row). */
  const backOffice = (): Principal =>
    base.repository.principalFor(base.finance.userId, financeSession.sessionId);
  const grant = (switches: { approvedEditsNeedOwner?: boolean; seesWorkerPay?: boolean } = {}) =>
    access.set(owner, {
      userId: base.finance.userId,
      enabled: true,
      approvedEditsNeedOwner: switches.approvedEditsNeedOwner ?? true,
      seesWorkerPay: switches.seesWorkerPay ?? false,
      expectedVersion: access.get(owner, base.finance.userId).version,
    });
  const timeRow = (id: string) =>
    base.sqlite
      .prepare('SELECT approval_state,minutes,version,work_date FROM time_entry WHERE id=?')
      .get(id) as { approval_state: string; minutes: number; version: number; work_date: string };
  const submittedTime = (date: string, minutes: number) => {
    const row = base.repository.createTimeEntry(base.worker, {
      projectId: base.project.id,
      workDate: date,
      category: 'regular',
      minutes,
      summary: `Work ${date}`,
    });
    base.repository.submitTime(base.worker, row.id, row.version);
    return row.id;
  };
  const approvedTime = (date: string, minutes: number) => {
    const id = submittedTime(date, minutes);
    base.repository.operationalApproveTime(base.manager, id, 'approved');
    return id;
  };
  const billableMinutes = () =>
    Number(
      (
        base.sqlite
          .prepare(
            `SELECT COALESCE(SUM(minutes),0) minutes FROM time_entry
              WHERE project_id=? AND approval_state IN ('approved','locked') AND invoice_id IS NULL
                AND billability_state IN ('pending','billable')
                -- Same rule as billing: an original with a live correction is not billed.
                AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl
                  JOIN time_entry correction ON correction.id=rcl.correction_id
                  WHERE rcl.record_type='time_entry' AND rcl.original_id=time_entry.id
                    AND correction.approval_state<>'rejected')`,
          )
          .get(base.project.id) as { minutes: number }
      ).minutes,
    );
  const edit = (id: string, patch: Partial<{ minutes: number; reason: string }> = {}) => {
    const row = timeRow(id);
    return {
      timeEntryId: id,
      version: row.version,
      reason: patch.reason ?? 'Client timesheet shows a different figure',
      workDate: row.work_date,
      category: 'regular',
      minutes: patch.minutes ?? row.minutes,
      startTime: null,
      endTime: null,
      breakMinutes: null,
      summary: `Work ${row.work_date}`,
    };
  };
  return {
    f: base,
    owner,
    plainFinance,
    access,
    changes,
    backOffice,
    grant,
    timeRow,
    submittedTime,
    approvedTime,
    billableMinutes,
    edit,
  };
}

describe('permission helpers (plan 10, section 3)', () => {
  const owner = { role: 'owner_admin' as const };
  const finance = { role: 'finance_admin' as const };
  const backOfficeOn = {
    role: 'finance_admin' as const,
    backOffice: { approvedEditsNeedOwner: true, seesWorkerPay: false },
  };
  const backOfficeOff = {
    role: 'finance_admin' as const,
    backOffice: { approvedEditsNeedOwner: false, seesWorkerPay: true },
  };
  const others = [
    { role: 'project_manager' as const },
    { role: 'worker' as const },
    { role: 'auditor_read_only' as const },
  ];

  it('gives the back office the edit and message rights and removes the short list', () => {
    expect(isBackOffice(backOfficeOn)).toBe(true);
    expect(isBackOffice(finance)).toBe(false);
    // A capability object on a non-finance principal is ignored.
    expect(isBackOffice({ role: 'worker', backOffice: backOfficeOn.backOffice })).toBe(false);
    expect(canEditUnapprovedRecords(backOfficeOn)).toBe(true);
    expect(canEditUnapprovedRecords(finance)).toBe(false);
    expect(canEditApprovedDirectly(backOfficeOn)).toBe(false);
    expect(canEditApprovedDirectly(backOfficeOff)).toBe(true);
    expect(canProposeApprovedChange(backOfficeOn)).toBe(true);
    expect(canMessageWorkers(backOfficeOn)).toBe(true);
    expect(canMessageWorkers(finance)).toBe(false);
    for (const check of [canMarkInvoicedOutside, canVoidInvoice, canEditIssuer]) {
      expect(check(owner)).toBe(true);
      expect(check(finance)).toBe(true);
      expect(check(backOfficeOn)).toBe(false);
      expect(check(backOfficeOff)).toBe(false);
    }
    expect(canSeeWorkerPay(backOfficeOn)).toBe(false);
    expect(canSeeProfit(backOfficeOn)).toBe(false);
    expect(canSeeWorkerPay(backOfficeOff)).toBe(true);
    expect(canSeeProfit(backOfficeOff)).toBe(true);
    expect(canSeeWorkerPay(finance)).toBe(true);
    // The approved-edits switch never gives approval.
    expect(canDecideOperationalApproval(backOfficeOff)).toBe(false);
    for (const other of others) {
      expect(canEditUnapprovedRecords(other)).toBe(false);
      expect(canMessageWorkers(other)).toBe(false);
      expect(canVoidInvoice(other)).toBe(false);
      expect(canSeeWorkerPay(other)).toBe(false);
    }
  });
});

describe('back-office capability storage (B16-B19)', () => {
  it('without the R5 schema nobody is back office and a grant answers "needs the database update"', () => {
    const { f, owner, access, backOffice } = setup({ schema: false });
    expect(readBackOffice(f.sqlite, f.finance.userId)).toBeUndefined();
    expect(backOffice().backOffice).toBeUndefined();
    expect(access.get(owner, f.finance.userId)).toMatchObject({ available: false, enabled: false });
    expect(() =>
      access.set(owner, {
        userId: f.finance.userId,
        enabled: true,
        approvedEditsNeedOwner: true,
        seesWorkerPay: false,
        expectedVersion: null,
      }),
    ).toThrow(R5SchemaMissingError);
  });

  it('the owner grants with safe defaults, the next request carries them, and it is audited', () => {
    const { f, owner, grant, backOffice } = setup();
    expect(backOffice().backOffice).toBeUndefined();
    const view = grant();
    expect(view).toMatchObject({
      enabled: true,
      approvedEditsNeedOwner: true,
      seesWorkerPay: false,
      version: 1,
    });
    expect(backOffice().backOffice).toEqual({ approvedEditsNeedOwner: true, seesWorkerPay: false });
    const audit = f.sqlite
      .prepare(
        "SELECT actor_id,before_json,after_json FROM audit_event WHERE action='access.back_office_grant' AND entity_id=?",
      )
      .get(f.finance.userId) as {
      actor_id: string;
      before_json: string | null;
      after_json: string;
    };
    expect(audit.actor_id).toBe(owner.userId);
    expect(JSON.parse(audit.after_json)).toMatchObject({ status: 'active', seesWorkerPay: false });
  });

  it('only the owner grants, switches or revokes', () => {
    const { f, access, grant, plainFinance, backOffice, owner } = setup();
    const input = {
      userId: f.finance.userId,
      enabled: true,
      approvedEditsNeedOwner: false,
      seesWorkerPay: true,
      expectedVersion: null,
    };
    for (const actor of [plainFinance, f.manager, f.worker, backOffice()])
      expect(() => access.set(actor, input)).toThrow(AccessDeniedError);
    grant();
    // The back office cannot widen its own switches.
    expect(() => access.set(backOffice(), { ...input, expectedVersion: 1 })).toThrow(
      AccessDeniedError,
    );
    expect(() => access.get(plainFinance, f.finance.userId)).toThrow(AccessDeniedError);
    const switched = access.set(owner, { ...input, expectedVersion: 1 });
    expect(switched).toMatchObject({
      approvedEditsNeedOwner: false,
      seesWorkerPay: true,
      version: 2,
    });
    expect(
      f.sqlite
        .prepare("SELECT COUNT(*) n FROM audit_event WHERE action='access.back_office_switch'")
        .get(),
    ).toEqual({ n: 1 });
    // A stale page is refused.
    expect(() => access.set(owner, { ...input, seesWorkerPay: false, expectedVersion: 1 })).toThrow(
      ConflictError,
    );
  });

  it('a revoke takes effect on the very next request of an open session (B18)', () => {
    const { f, owner, access, grant, backOffice } = setup();
    grant();
    const session = backOffice();
    expect(session.backOffice).toBeDefined();
    access.set(owner, {
      userId: f.finance.userId,
      enabled: false,
      approvedEditsNeedOwner: true,
      seesWorkerPay: false,
      expectedVersion: 1,
    });
    expect(backOffice().backOffice).toBeUndefined();
    // Server checks read the database, so even the stale principal object loses the rights.
    expect(() => new BackOfficeChanges(f.sqlite).editTime(session, {} as never)).toThrow(
      AccessDeniedError,
    );
    expect(
      f.sqlite
        .prepare("SELECT COUNT(*) n FROM audit_event WHERE action='access.back_office_revoke'")
        .get(),
    ).toEqual({ n: 1 });
  });

  it('refuses the capability on a non-finance user, a forged grantor and a role change (B17, B19)', () => {
    const { f, owner, access, grant } = setup();
    expect(() =>
      access.set(owner, {
        userId: f.worker.userId,
        enabled: true,
        approvedEditsNeedOwner: true,
        seesWorkerPay: false,
        expectedVersion: null,
      }),
    ).toThrow(ValidationError);
    const now = new Date().toISOString();
    const insert = f.sqlite.prepare(
      `INSERT INTO user_capability(user_id,capability,granted_by,granted_at,updated_by,updated_at)
       VALUES(?,?,?,?,?,?)`,
    );
    expect(() =>
      insert.run(f.worker.userId, 'back_office', owner.userId, now, owner.userId, now),
    ).toThrow(/finance user, granted by the active owner/u);
    expect(() =>
      insert.run(f.finance.userId, 'back_office', 'b5-plain-finance', now, 'b5-plain-finance', now),
    ).toThrow(/finance user, granted by the active owner/u);
    expect(() =>
      insert.run(f.finance.userId, 'anything_else', owner.userId, now, owner.userId, now),
    ).toThrow(/finance user, granted by the active owner/u);
    grant();
    expect(() =>
      f.sqlite.prepare("UPDATE user SET role='worker' WHERE id=?").run(f.finance.userId),
    ).toThrow(/Remove the back-office access first/u);
    expect(() =>
      f.sqlite.prepare('DELETE FROM user_capability WHERE user_id=?').run(f.finance.userId),
    ).toThrow(/revoked, never deleted/u);
    // The owner guard triggers on `user` are still there and the role CHECK is unchanged.
    const triggers = (
      f.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='user'")
        .all() as Array<{ name: string }>
    ).map((row) => row.name);
    expect(triggers).toEqual(
      expect.arrayContaining([
        'user_canonical_owner_insert_guard',
        'user_canonical_owner_update_guard',
        'user_role_back_office_guard',
      ]),
    );
    const userSql = String(
      (f.sqlite.prepare("SELECT sql FROM sqlite_master WHERE name='user'").get() as { sql: string })
        .sql,
    );
    expect(userSql).toContain(
      "CHECK(role IN ('owner_admin','finance_admin','project_manager','worker','auditor_read_only'))",
    );
  });
});

describe('the removal list is enforced on the server (B1, B9, B10, B15)', () => {
  it('refuses approve, void, invoiced outside and issuer writes for the back office; plain finance keeps them', () => {
    const { f, grant, backOffice, plainFinance, submittedTime, approvedTime, timeRow } = setup();
    grant({ approvedEditsNeedOwner: false });
    const bo = backOffice();
    // B1: approve hours (switch off does not give approval).
    const waiting = submittedTime('2026-11-02', 480);
    expect(() => f.repository.operationalApproveTime(bo, waiting, 'approved')).toThrow(
      AccessDeniedError,
    );
    // B9: void an invoice (both repositories), before any invoice lookup.
    expect(() =>
      f.repository.voidInvoice(bo, 'no-such-invoice', 'Wrong client', 'void-key-0001'),
    ).toThrow(/Only the owner or finance can cancel an invoice/u);
    expect(() => f.v3.voidInvoice(bo, 'no-such-invoice', 'Wrong client', 'void-key-0002')).toThrow(
      V3AccessDeniedError,
    );
    // Plain finance reaches the invoice check (B15: finance unchanged).
    expect(() =>
      f.repository.voidInvoice(plainFinance, 'no-such-invoice', 'Wrong client', 'void-key-0003'),
    ).toThrow(ValidationError);
    // B9: invoiced outside the system.
    const approved = approvedTime('2026-11-03', 480);
    const controls = new OwnerTimeControls(f.sqlite);
    expect(() =>
      controls.markInvoicedExternally(bo, {
        timeEntryId: approved,
        version: timeRow(approved).version,
        reason: 'Invoiced by email',
      }),
    ).toThrow(AccessDeniedError);
    expect(controls.status(bo, approved)).toMatchObject({
      canMarkExternal: false,
      canRevertExternal: false,
    });
    const marked = controls.markInvoicedExternally(plainFinance, {
      timeEntryId: approved,
      version: timeRow(approved).version,
      reason: 'Invoiced by email',
    });
    expect(marked.version).toBeGreaterThan(0);
    expect(() =>
      controls.revertInvoicedExternally(bo, {
        timeEntryId: approved,
        version: timeRow(approved).version,
        reason: 'Undo',
      }),
    ).toThrow(AccessDeniedError);
    // B10: issuer writes.
    const entity = f.sqlite
      .prepare("SELECT id,currency FROM legal_entity WHERE status='active' ORDER BY id LIMIT 1")
      .get() as { id: string; currency: string };
    expect(() =>
      f.repository.updateIssuerDocumentSettings(bo, {
        legalEntityId: entity.id,
        currency: entity.currency,
        expectedVersion: 0,
        companyPhone: '+1 512 555 0100',
      }),
    ).toThrow(AccessDeniedError);
    expect(
      f.repository.updateIssuerDocumentSettings(plainFinance, {
        legalEntityId: entity.id,
        currency: entity.currency,
        expectedVersion: 0,
        companyPhone: '+1 512 555 0100',
      }).changedFields,
    ).toEqual(['companyPhone']);
    expect(() =>
      f.v3.createCanonicalLegalEntityRevision(bo, {
        legacyLegalEntityId: entity.id,
      } as never),
    ).toThrow(/back office cannot do this/u);
  });
});

describe('back-office edits of hours (B2-B8)', () => {
  it('edits waiting hours in place with a reason; the state stays and the audit names the back office', () => {
    const { f, grant, backOffice, changes, submittedTime, timeRow, edit } = setup();
    grant();
    const id = submittedTime('2026-11-04', 480);
    expect(() => changes.editTime(backOffice(), edit(id, { minutes: 540, reason: ' ' }))).toThrow(
      ValidationError,
    );
    const result = changes.editTime(backOffice(), edit(id, { minutes: 540 }));
    expect(result).toMatchObject({ outcome: 'saved', changedFields: ['minutes'] });
    expect(timeRow(id)).toMatchObject({ approval_state: 'submitted', minutes: 540 });
    const audit = f.sqlite
      .prepare(
        "SELECT actor_id,metadata_json,before_json,after_json FROM audit_event WHERE action='record.back_office_edit' AND entity_id=?",
      )
      .get(id) as {
      actor_id: string;
      metadata_json: string;
      before_json: string;
      after_json: string;
    };
    expect(audit.actor_id).toBe(f.finance.userId);
    expect(JSON.parse(audit.metadata_json)).toMatchObject({
      actorRole: 'back_office',
      approved: false,
    });
    expect(JSON.parse(audit.before_json)).toMatchObject({ minutes: 480 });
    expect(JSON.parse(audit.after_json)).toMatchObject({ minutes: 540 });
  });

  it('edits a worker draft ("Not sent") and sent-back hours', () => {
    const { f, grant, backOffice, changes, timeRow, edit, submittedTime } = setup();
    grant();
    const draft = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: '2026-11-05',
      category: 'regular',
      minutes: 300,
      summary: 'Work 2026-11-05',
    });
    changes.editTime(backOffice(), edit(draft.id, { minutes: 360 }));
    expect(timeRow(draft.id)).toMatchObject({ approval_state: 'draft', minutes: 360 });
    const returned = submittedTime('2026-11-06', 480);
    f.repository.operationalApproveTime(f.manager, returned, 'needs_changes', 'Check the hours');
    changes.editTime(backOffice(), edit(returned, { minutes: 420 }));
    expect(timeRow(returned)).toMatchObject({ approval_state: 'needs_changes', minutes: 420 });
  });

  it('switch on: an approved change is a proposal; the owner decides; billed once either way (B4, B5)', () => {
    const { f, owner, grant, backOffice, changes, approvedTime, timeRow, edit, billableMinutes } =
      setup();
    grant();
    const approved = approvedTime('2026-11-09', 480);
    expect(billableMinutes()).toBe(480);
    const proposal = changes.editTime(backOffice(), edit(approved, { minutes: 600 }));
    expect(proposal.outcome).toBe('proposed');
    const correctionId = (proposal as { correctionId: string }).correctionId;
    expect(timeRow(approved)).toMatchObject({ approval_state: 'approved', minutes: 480 });
    expect(timeRow(correctionId)).toMatchObject({ approval_state: 'submitted', minutes: 600 });
    // While the proposal waits, those hours are not ready to invoice.
    expect(billableMinutes()).toBe(0);
    expect(
      f.sqlite
        .prepare(
          "SELECT COUNT(*) n FROM audit_event WHERE action='record.back_office_change_request' AND entity_id=?",
        )
        .get(approved),
    ).toEqual({ n: 1 });
    expect(f.repository.backOfficeProposalForReview(owner, 'time_entry', correctionId)?.changes).toEqual([
      { key: 'minutes', before: 480, after: 600 },
    ]);
    expect(() => f.repository.operationalApproveTime(f.manager, correctionId, 'approved')).toThrow(AccessDeniedError);
    // Only the owner decides on a change proposed by the back office.
    expect(() =>
      f.repository.operationalApproveTime(backOffice(), correctionId, 'approved'),
    ).toThrow(AccessDeniedError);
    f.repository.operationalApproveTime(owner, correctionId, 'approved');
    expect(billableMinutes()).toBe(600);
  });

  it('switch on, owner rejects: the original stays billed once (B5)', () => {
    const { f, owner, grant, backOffice, changes, approvedTime, edit, billableMinutes } = setup();
    grant();
    const approved = approvedTime('2026-11-10', 480);
    const proposal = changes.editTime(backOffice(), edit(approved, { minutes: 600 })) as {
      correctionId: string;
    };
    f.repository.operationalApproveTime(owner, proposal.correctionId, 'rejected', 'Keep 8 h');
    expect(billableMinutes()).toBe(480);
  });

  it('switch off: saved directly, stays approved, the owner gets an in-app notice and no email (B6, B7)', () => {
    const { f, owner, grant, backOffice, changes, approvedTime, timeRow, edit, billableMinutes } =
      setup();
    grant({ approvedEditsNeedOwner: false });
    const approved = approvedTime('2026-11-11', 480);
    const saved = changes.editTime(backOffice(), edit(approved, { minutes: 510 }));
    expect(saved.outcome).toBe('saved_approved');
    expect(timeRow(approved)).toMatchObject({ approval_state: 'approved', minutes: 510 });
    expect(billableMinutes()).toBe(510);
    expect(
      f.sqlite
        .prepare("SELECT user_id,subject_id FROM notification WHERE kind='back_office_change'")
        .all(),
    ).toEqual([
      {
        user_id: owner.userId,
        subject_id: `back-office-change:time_entry:${approved}:v${timeRow(approved).version}`,
      },
    ]);
    expect(f.sqlite.prepare('SELECT COUNT(*) n FROM outbox_event').get()).toEqual({ n: 0 });
    const audit = f.sqlite
      .prepare(
        "SELECT metadata_json FROM audit_event WHERE action='record.back_office_edit' AND entity_id=?",
      )
      .get(approved) as { metadata_json: string };
    expect(JSON.parse(audit.metadata_json)).toMatchObject({
      actorRole: 'back_office',
      approved: true,
    });
  });

  it('a plain finance user cannot use the back-office edits (B15)', () => {
    const { plainFinance, changes, submittedTime, edit } = setup();
    const id = submittedTime('2026-11-12', 480);
    expect(() => changes.editTime(plainFinance, edit(id, { minutes: 500 }))).toThrow(
      AccessDeniedError,
    );
  });
});
