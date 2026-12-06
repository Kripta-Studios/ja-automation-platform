import { afterEach, describe, expect, it } from 'vitest';
import {
  AccessDeniedError,
  ConflictError,
  OwnerRecordManagement,
  OwnerTimeControls,
  ValidationError,
  isExternallyInvoiced,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * Owner request 2026-12-04 (BBS Mexico): 16 approved hours were invoiced outside the
 * platform. Owner/Finance mark them "invoiced outside the system" so they leave billing while
 * the worker keeps them; the Owner can also edit, reopen or delete approved hours that are
 * not on an invoice. Every action needs a reason and leaves an audit event.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

function setup() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const f = {
    ...base,
    owner: stepUpB5Principal(base.sqlite, base.owner, 'owner-time-controls'),
    finance: stepUpB5Principal(base.sqlite, base.finance, 'owner-time-controls'),
  };
  const controls = new OwnerTimeControls(f.sqlite);
  const approvedTime = (date: string, minutes: number, financeReview = true) => {
    const row = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: date,
      category: 'regular',
      minutes,
      summary: `Work ${date}`,
    });
    f.repository.submitTime(f.worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    if (financeReview) f.repository.financeApproveTime(f.finance, row.id, true);
    return row.id;
  };
  const row = (id: string) =>
    f.sqlite
      .prepare(
        'SELECT approval_state,billability_state,minutes,work_date,activity_summary,finance_approved_at,version FROM time_entry WHERE id=?',
      )
      .get(id) as {
      approval_state: string;
      billability_state: string;
      minutes: number;
      work_date: string;
      activity_summary: string;
      finance_approved_at: string | null;
      version: number;
    };
  // Same filter as the billing queue, dashboard and project hub "hours to invoice".
  const billableMinutes = () =>
    Number(
      (
        f.sqlite
          .prepare(
            `SELECT COALESCE(SUM(minutes),0) minutes FROM time_entry
              WHERE project_id=? AND approval_state IN ('approved','locked') AND invoice_id IS NULL
                AND billability_state IN ('pending','billable')`,
          )
          .get(f.project.id) as { minutes: number }
      ).minutes,
    );
  const audits = (id: string, action: string) =>
    f.sqlite
      .prepare(
        'SELECT reason,metadata_json,before_json,after_json FROM audit_event WHERE entity_type=? AND entity_id=? AND action=?',
      )
      .all('time_entry', id, action) as Array<{
      reason: string;
      metadata_json: string;
      before_json: string | null;
      after_json: string | null;
    }>;
  return { f, controls, approvedTime, row, billableMinutes, audits };
}

describe('Invoiced outside the system', () => {
  it('takes approved hours out of billing, keeps them for the worker and audits the reason', () => {
    const { f, controls, approvedTime, row, billableMinutes, audits } = setup();
    const first = approvedTime('2026-11-07', 630);
    const second = approvedTime('2026-11-11', 330);
    expect(billableMinutes()).toBe(960);
    expect(controls.status(f.owner, first)).toMatchObject({
      externalInvoice: null,
      canMarkExternal: true,
      canOwnerEdit: true,
      canOwnerManage: true,
    });

    const result = controls.markInvoicedExternally(f.owner, {
      timeEntryId: first,
      version: row(first).version,
      reason: 'Invoiced by email in November',
      reference: 'EXT-2026-11',
    });
    expect(result.version).toBe(row(first).version);
    expect(row(first)).toMatchObject({
      approval_state: 'approved',
      billability_state: 'non_billable',
      minutes: 630,
    });
    expect(billableMinutes()).toBe(330);
    const [event] = audits(first, 'time.external_invoice_mark');
    expect(event?.reason).toBe('Invoiced by email in November');
    expect(JSON.parse(event!.metadata_json)).toMatchObject({ reference: 'EXT-2026-11' });
    expect(controls.status(f.owner, first)).toMatchObject({
      externalInvoice: { reason: 'Invoiced by email in November', reference: 'EXT-2026-11' },
      canMarkExternal: false,
      canRevertExternal: true,
    });

    // Finance can do the same; a second mark of the same hours is refused.
    controls.markInvoicedExternally(f.finance, {
      timeEntryId: second,
      version: row(second).version,
      reason: 'Same external invoice',
    });
    expect(billableMinutes()).toBe(0);
    expect(() =>
      controls.markInvoicedExternally(f.owner, {
        timeEntryId: second,
        version: row(second).version,
        reason: 'Again',
      }),
    ).toThrow(ConflictError);
  });

  it('can be undone without a note, making the hours billable again', () => {
    const { f, controls, approvedTime, row, billableMinutes, audits } = setup();
    const id = approvedTime('2026-11-07', 630);
    controls.markInvoicedExternally(f.owner, {
      timeEntryId: id,
      version: row(id).version,
      reason: 'Invoiced outside',
    });
    expect(isExternallyInvoiced(f.sqlite, id)).toBe(true);
    controls.revertInvoicedExternally(f.finance, {
      timeEntryId: id,
      version: row(id).version,
      reason: '',
    });
    expect(row(id).billability_state).toBe('billable');
    expect(isExternallyInvoiced(f.sqlite, id)).toBe(false);
    expect(billableMinutes()).toBe(630);
    expect(audits(id, 'time.external_invoice_revert')).toHaveLength(1);
    expect(audits(id, 'time.external_invoice_revert')[0]?.reason || '').toBe('');
    expect(controls.status(f.owner, id)).toMatchObject({
      externalInvoice: null,
      canMarkExternal: true,
    });
  });

  it('closes the Finance review of hours that were still pending it', () => {
    const { f, controls, approvedTime, row } = setup();
    const id = approvedTime('2026-11-07', 480, false);
    expect(row(id).finance_approved_at).toBeNull();
    controls.markInvoicedExternally(f.owner, {
      timeEntryId: id,
      version: row(id).version,
      reason: 'Invoiced outside',
    });
    expect(row(id).billability_state).toBe('non_billable');
    expect(row(id).finance_approved_at).not.toBeNull();
    // Undo restores the pre-mark state: still pending Finance review, no Finance stamp.
    controls.revertInvoicedExternally(f.owner, {
      timeEntryId: id,
      version: row(id).version,
      reason: 'Marked by mistake',
    });
    expect(row(id)).toMatchObject({ billability_state: 'pending', finance_approved_at: null });
  });

  it('keeps role, note length, version and invoiced-hour guards', () => {
    const { f, controls, approvedTime, row } = setup();
    const id = approvedTime('2026-11-07', 480);
    const version = row(id).version;
    expect(() =>
      controls.markInvoicedExternally(f.manager, { timeEntryId: id, version, reason: 'Outside' }),
    ).toThrow(AccessDeniedError);
    expect(() =>
      controls.markInvoicedExternally(f.worker, { timeEntryId: id, version, reason: 'Outside' }),
    ).toThrow(AccessDeniedError);
    expect(() => controls.status(f.worker, id)).toThrow(AccessDeniedError);
    expect(() =>
      controls.markInvoicedExternally(f.owner, { timeEntryId: id, version, reason: 'x'.repeat(2001) }),
    ).toThrow(ValidationError);
    expect(() =>
      controls.markInvoicedExternally(f.owner, {
        timeEntryId: id,
        version: version - 1,
        reason: 'Outside',
      }),
    ).toThrow(ConflictError);
    f.sqlite.prepare("UPDATE time_entry SET billing_status='locked' WHERE id=?").run(id);
    expect(controls.status(f.owner, id)).toMatchObject({
      canMarkExternal: false,
      canOwnerEdit: false,
    });
    expect(() =>
      controls.markInvoicedExternally(f.owner, { timeEntryId: id, version, reason: 'Outside' }),
    ).toThrow(ConflictError);
    expect(row(id).billability_state).toBe('billable');
  });
});

describe('Owner edit, reopen and delete of approved hours', () => {
  it('moves approved hours only to an assigned project and recalculates its billable and pay basis', () => {
    const { f, controls, approvedTime, row, audits } = setup();
    const day = '2026-11-07';
    const id = approvedTime(day, 90);
    const destination = f.repository.createProject(f.owner, {
      clientId: f.client.id, name: 'Destination', costCenterCode: 'MOVE-DEST',
      timezone: 'Asia/Tokyo', currency: 'USD', billingModel: 'tm', startDate: '2026-01-01',
    });
    const input = {
      timeEntryId: id, projectId: destination.id, version: row(id).version, reason: '',
      workDate: day, category: 'regular', minutes: 120, startTime: null,
      endTime: null, breakMinutes: null, summary: 'On site at destination',
    };
    expect(controls.status(f.finance, id).projectOptions).toBeUndefined();
    expect(() => controls.editApprovedTime(f.finance, input)).toThrow(AccessDeniedError);
    expect(() => controls.editApprovedTime(f.owner, input)).toThrow(/destination project/);
    f.repository.assignWorker(f.owner, { projectId: destination.id, workerId: f.worker.userId, startsOn: day });
    expect(() => controls.editApprovedTime(f.owner, { ...input, workDate: '2026-11-06' })).toThrow(/destination project/);
    expect(controls.status(f.owner, id).projectOptions?.find((p) => p.id === destination.id)?.workers)
      .toContainEqual(expect.objectContaining({ id: f.worker.userId, assignments: [{from: day, through: null}] }));
    f.sqlite.prepare("INSERT INTO report_time_link(report_type,report_id,time_entry_id) VALUES('daily',?,?)")
      .run('linked-field-report', id);
    expect(() => controls.editApprovedTime(f.owner, input)).toThrow(/daily or technical report/);
    expect(() => controls.editApprovedTime(f.owner, { ...input, projectId: f.project.id, workDate: '2026-11-08' })).toThrow(/daily or technical report/);
    f.sqlite.prepare('DELETE FROM report_time_link WHERE report_id=? AND time_entry_id=?').run('linked-field-report', id);
    controls.markInvoicedExternally(f.owner, { timeEntryId: id, version: input.version, reference: 'external', reason: '' });
    expect(() => controls.editApprovedTime(f.owner, { ...input, version: row(id).version })).toThrow(/external invoice mark/);
    expect(row(id).billability_state).toBe('non_billable');
    expect(f.sqlite.prepare('SELECT project_id FROM time_entry WHERE id=?').get(id)?.project_id).toBe(f.project.id);
    controls.revertInvoicedExternally(f.owner, { timeEntryId: id, version: row(id).version, reason: '' });
    input.version = row(id).version;
    f.sqlite.prepare(`UPDATE time_entry SET client_hourly_override_minor=3000,client_hourly_override_currency='EUR',
      worker_hourly_override_minor=1200,worker_hourly_override_currency='EUR' WHERE id=?`).run(id);
    const saved = controls.editApprovedTime(f.owner, input);
    expect(saved.changedFields).toContain('project_id');
    expect(f.sqlite.prepare('SELECT * FROM time_entry WHERE id=?').get(id)).toMatchObject({
      project_id: destination.id, project_timezone: 'Asia/Tokyo', worker_id: f.worker.userId,
      minutes: 120, activity_summary: input.summary, approval_state: 'approved', billability_state: 'pending',
      finance_approved_at: null, finance_approved_by: null, client_hourly_override_minor: null,
      worker_hourly_override_minor: null, version: input.version + 1,
    });
    expect(audits(id, 'time.owner_edit')).toHaveLength(1);
    expect(() => controls.editApprovedTime(f.owner, input)).toThrow(ConflictError);
  });

  it('moves approved Ready hours between assigned workers and removes the surviving record when deleted', () => {
    const { f, controls, approvedTime, row, audits } = setup();
    const day = '2026-11-07';
    const id = approvedTime(day, 90);
    const original = row(id);
    const input = {
      timeEntryId: id, version: original.version, workerId: f.manager.userId,
      reason: '', workDate: day, category: 'regular', minutes: 90, startTime: null,
      endTime: null, breakMinutes: null, summary: 'Work ' + day,
    };
    expect(controls.status(f.owner, id).workerOptions?.map((person) => person.id)).toContain(f.manager.userId);
    expect(controls.status(f.finance, id).workerOptions).toBeUndefined();
    expect(() => controls.editApprovedTime(f.finance, input)).toThrow(AccessDeniedError);
    expect(() => controls.editApprovedTime(f.owner, { ...input, workerId: 'absent-worker' })).toThrow();
    const idsFor = (person: typeof f.worker) => f.repository.listWorkerStatementTime(person, day, day).map((entry) => entry.id);
    expect(idsFor(f.worker)).toContain(id);
    const saved = controls.editApprovedTime(f.owner, input);
    expect(saved).toMatchObject({ id, version: original.version + 1, changedFields: ['worker_id'] });
    expect(row(id)).toMatchObject({ approval_state: 'approved', finance_approved_at: original.finance_approved_at });
    expect(idsFor(f.worker)).not.toContain(id);
    expect(idsFor(f.manager)).toContain(id);
    expect(() => controls.editApprovedTime(f.owner, input)).toThrow();
    expect(JSON.stringify(audits(id, 'time.owner_edit'))).toContain(f.manager.userId);
    controls.manageApprovedTime(f.owner, { timeEntryId: id, version: saved.version, operation: 'delete', reason: '' });
    expect(idsFor(f.manager)).not.toContain(id);
    expect(f.sqlite.prepare('SELECT id FROM time_entry WHERE id=?').get(id)).toBeUndefined();
  });

  it('retains the current inactive worker in the editor without making inactive workers reassignment targets', () => {
    const { f, controls, approvedTime, row } = setup();
    const day = '2026-11-07';
    const id = approvedTime(day, 90);
    f.sqlite.prepare("UPDATE user SET status='suspended' WHERE id IN (?,?)").run(f.worker.userId, f.manager.userId);
    const options = controls.status(f.owner, id).workerOptions!.map((person) => person.id);
    expect(options).toContain(f.worker.userId);
    expect(options).not.toContain(f.manager.userId);
    const input = {
      timeEntryId: id, version: row(id).version, reason: '', workDate: day, category: 'regular',
      minutes: 95, startTime: null, endTime: null, breakMinutes: null, summary: 'Original worker',
    };
    expect(() => controls.editApprovedTime(f.owner, { ...input, workerId: f.manager.userId })).toThrow();
    expect(controls.editApprovedTime(f.owner, { ...input, workerId: f.worker.userId }).id).toBe(id);
  });

  it('does not move another person’s approved hours into a settled pay period', () => {
    const { f, controls, approvedTime, row } = setup();
    const day = '2026-11-07';
    const sourceId = approvedTime(day, 90);
    const target = { projectId: f.project.id, workerId: f.manager.userId };
    f.v3.createCompensationRule(f.finance, {
      ...target, ruleType: 'Hourly', rateMinor: 6000n, rateBasis: 'hourly',
      currency: 'EUR', effectiveFrom: '2026-01-01',
    });
    const targetTime = f.repository.createTimeEntry(f.manager, {
      projectId: f.project.id, workDate: day, category: 'regular', minutes: 60, summary: 'Paid shift',
    });
    f.repository.submitTime(f.manager, targetTime.id, targetTime.version);
    f.repository.operationalApproveTime(f.owner, targetTime.id, 'approved');
    if (!row(targetTime.id).finance_approved_at) f.repository.financeApproveTime(f.finance, targetTime.id, true);
    const [settled] = f.v3.settleCompensation(f.finance, { ...target, periodStart: day, periodEnd: day });
    expect(settled?.amountMinor).toBe('6000');
    expect(() => controls.editApprovedTime(f.owner, {
      timeEntryId: sourceId, version: row(sourceId).version, workerId: target.workerId,
      reason: '', workDate: day, category: 'regular', minutes: 90, startTime: null,
      endTime: null, breakMinutes: null, summary: 'Transfer to settled worker',
    })).toThrow(/settlement/i);
    expect(f.sqlite.prepare('SELECT worker_id FROM time_entry WHERE id=?').get(sourceId)?.worker_id).toBe(f.worker.userId);
  });

  it('rejects a reassignment that would exceed the new worker’s daily limit and leaves the original intact', () => {
    const { f, controls, approvedTime, row } = setup();
    const day = '2026-11-07';
    const id = approvedTime(day, 90);
    f.repository.createTimeEntry(f.manager, { projectId: f.project.id, workDate: day, category: 'regular', minutes: 1400, summary: 'Existing shift' });
    const version = row(id).version;
    expect(() => controls.editApprovedTime(f.owner, {
      timeEntryId: id, version, workerId: f.manager.userId, reason: '', workDate: day,
      category: 'regular', minutes: 90, startTime: null, endTime: null, breakMinutes: null, summary: 'Move shift',
    })).toThrow();
    expect(f.sqlite.prepare('SELECT worker_id,version FROM time_entry WHERE id=?').get(id)).toMatchObject({ worker_id: f.worker.userId, version });
  });

  it('allows the owner to edit a worker draft while retaining its state and audit history', () => {
    const { f, controls, row, audits } = setup();
    const draft = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id, workDate: '2026-11-07', category: 'regular',
      minutes: 60, summary: 'Initial hours',
    });
    const input = {
      timeEntryId: draft.id, version: draft.version, reason: 'Correct recorded duration',
      workDate: '2026-11-07', category: 'regular' as const, minutes: 75,
      startTime: null, endTime: null, breakMinutes: null, summary: 'Corrected hours',
    };
    expect(controls.status(f.owner, draft.id).canOwnerEdit).toBe(true);
    expect(() => controls.editApprovedTime(f.finance, input)).toThrow(AccessDeniedError);
    controls.editApprovedTime(f.owner, input);
    expect(row(draft.id)).toMatchObject({ approval_state: 'draft', minutes: 75 });
    expect(audits(draft.id, 'time.owner_edit')).toHaveLength(1);
    expect(() => controls.editApprovedTime(f.owner, input)).toThrow(ConflictError);
  });

  it('edits approved hours in place, keeps approval and records before/after', () => {
    const { f, controls, approvedTime, row, billableMinutes, audits } = setup();
    const id = approvedTime('2026-11-07', 630);
    const version = row(id).version;
    const result = controls.editApprovedTime(f.owner, {
      timeEntryId: id,
      version,
      reason: 'Worker logged the wrong day',
      workDate: '2026-11-08',
      category: 'regular',
      minutes: 600,
      startTime: null,
      endTime: null,
      breakMinutes: null,
      summary: 'Work Completed',
    });
    expect(result.changedFields).toEqual(['work_date', 'minutes', 'activity_summary']);
    expect(row(id)).toMatchObject({
      approval_state: 'approved',
      billability_state: 'billable',
      work_date: '2026-11-08',
      minutes: 600,
      version: version + 1,
    });
    expect(billableMinutes()).toBe(600);
    const [event] = audits(id, 'time.owner_edit');
    expect(event?.reason).toBe('Worker logged the wrong day');
    expect(JSON.parse(event!.before_json!)).toMatchObject({
      minutes: 630,
      work_date: '2026-11-07',
    });
    expect(JSON.parse(event!.after_json!)).toMatchObject({ minutes: 600, work_date: '2026-11-08' });
  });

  it('validates the edit and is Owner-only', () => {
    const { f, controls, approvedTime, row } = setup();
    const id = approvedTime('2026-11-07', 630);
    approvedTime('2026-11-09', 1000);
    const edit = {
      timeEntryId: id,
      version: row(id).version,
      reason: 'Fix',
      workDate: '2026-11-07',
      category: 'regular',
      minutes: 630,
      startTime: null,
      endTime: null,
      breakMinutes: null,
      summary: 'Work 2026-11-07',
    };
    expect(() => controls.editApprovedTime(f.owner, edit)).toThrow(ValidationError); // nothing changed
    expect(() => controls.editApprovedTime(f.finance, { ...edit, minutes: 600 })).toThrow(
      AccessDeniedError,
    );
    expect(() => controls.editApprovedTime(f.owner, { ...edit, minutes: 0 })).toThrow(
      ValidationError,
    );
    // More than 24 hours on one day for the worker.
    expect(() =>
      controls.editApprovedTime(f.owner, { ...edit, workDate: '2026-11-09', minutes: 600 }),
    ).toThrow(ValidationError);
    // Start/end must match the hours.
    expect(() =>
      controls.editApprovedTime(f.owner, {
        ...edit,
        startTime: '08:00',
        endTime: '16:00',
        breakMinutes: 0,
        minutes: 600,
      }),
    ).toThrow(ValidationError);
    controls.editApprovedTime(f.owner, {
      ...edit,
      startTime: '08:00',
      endTime: '16:30',
      breakMinutes: 30,
      minutes: 480,
    });
    expect(row(id).minutes).toBe(480);
  });

  it('lets the Owner reopen or delete approved, not-invoiced hours with a reason', () => {
    const { f, controls, approvedTime, row } = setup();
    const reopened = approvedTime('2026-11-07', 630);
    const deleted = approvedTime('2026-11-11', 330);
    const records = new OwnerRecordManagement(f.sqlite);
    records.mutate(f.owner, {
      recordType: 'time_entry',
      id: reopened,
      version: row(reopened).version,
      operation: 'reopen',
      reason: 'Owner will correct it',
    });
    expect(row(reopened).approval_state).toBe('draft');
    expect(controls.status(f.owner, deleted).canOwnerManage).toBe(true);
    records.mutate(f.owner, {
      recordType: 'time_entry',
      id: deleted,
      version: row(deleted).version,
      operation: 'delete',
      reason: 'Invoiced outside, not needed here',
    });
    expect(f.sqlite.prepare('SELECT 1 FROM time_entry WHERE id=?').get(deleted)).toBeUndefined();
    expect(controls.status(f.finance, reopened)).toMatchObject({
      canOwnerEdit: false,
      canOwnerManage: false,
    });
  });

  it('deletes hours marked as invoiced outside without an undo first', () => {
    const { f, controls, approvedTime, row } = setup();
    const id = approvedTime('2026-11-07', 630);
    controls.markInvoicedExternally(f.owner, {
      timeEntryId: id,
      version: row(id).version,
      reason: 'Invoiced outside',
    });
    expect(controls.status(f.owner, id)).toMatchObject({
      canOwnerManage: true,
      ownerManageCode: null,
    });
    controls.manageApprovedTime(f.owner, {
      timeEntryId: id,
      version: row(id).version,
      operation: 'delete',
      reason: 'Duplicate entry',
    });
    expect(f.sqlite.prepare('SELECT 1 FROM time_entry WHERE id=?').get(id)).toBeUndefined();
  });
});
