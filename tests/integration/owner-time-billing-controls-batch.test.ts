import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AccessDeniedError,
  OWNER_TIME_BLOCK_CODES,
  OwnerTimeBatchBlockedError,
  OwnerTimeBlockedError,
  OwnerTimeControls,
  ValidationError,
  type OwnerTimeBatchOperation,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * Owner request 2026-12-04 (BBS Mexico): bulk "Already invoiced outside" (and undo, delete,
 * send back) over many approved entries. A batch is all-or-nothing, writes one registered
 * audit event per entry that carries the batch id, and never needs a new audit action.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture);
});

function setup() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const f = {
    ...base,
    owner: stepUpB5Principal(base.sqlite, base.owner, 'owner-time-batch'),
    finance: stepUpB5Principal(base.sqlite, base.finance, 'owner-time-batch'),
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
        'SELECT approval_state,billability_state,finance_approved_by,finance_approved_at,version FROM time_entry WHERE id=?',
      )
      .get(id) as
      | {
          approval_state: string;
          billability_state: string;
          finance_approved_by: string | null;
          finance_approved_at: string | null;
          version: number;
        }
      | undefined;
  const item = (id: string) => ({ id, version: row(id)!.version });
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
  const audits = (action: string) =>
    f.sqlite
      .prepare(
        'SELECT entity_id,reason,metadata_json,correlation_id FROM audit_event WHERE action=? ORDER BY rowid',
      )
      .all(action) as Array<{
      entity_id: string;
      reason: string;
      metadata_json: string;
      correlation_id: string;
    }>;
  const auditCount = () =>
    Number(
      (f.sqlite.prepare('SELECT COUNT(*) count FROM audit_event').get() as { count: number }).count,
    );
  const snapshot = () =>
    f.sqlite.prepare('SELECT * FROM time_entry ORDER BY id').all() as Array<
      Record<string, unknown>
    >;
  const blockedOf = (run: () => unknown): OwnerTimeBatchBlockedError => {
    try {
      run();
    } catch (error) {
      expect(error).toBeInstanceOf(OwnerTimeBatchBlockedError);
      return error as OwnerTimeBatchBlockedError;
    }
    throw new Error('Expected OwnerTimeBatchBlockedError');
  };
  return {
    f,
    controls,
    approvedTime,
    row,
    item,
    billableMinutes,
    audits,
    auditCount,
    snapshot,
    blockedOf,
  };
}

describe('Owner time batch: invoiced outside', () => {
  it('marks 16 hours in one batch with one audit event per entry sharing the batch id', () => {
    const { f, controls, approvedTime, item, row, billableMinutes, audits } = setup();
    const first = approvedTime('2026-11-07', 630);
    const second = approvedTime('2026-11-11', 330);
    expect(billableMinutes()).toBe(960);
    const result = controls.applyBatch(f.owner, {
      operation: 'mark_external',
      reason: 'Invoiced to the client outside the platform',
      reference: 'EXT-2026-11',
      items: [item(first), item(second)],
    });
    expect(result).toMatchObject({ operation: 'mark_external', count: 2, minutes: 960 });
    expect(result.applied).toEqual([
      { id: first, version: row(first)!.version },
      { id: second, version: row(second)!.version },
    ]);
    expect(billableMinutes()).toBe(0);
    const events = audits('time.external_invoice_mark');
    expect(events).toHaveLength(2);
    const metadata = events.map((event) => JSON.parse(event.metadata_json));
    expect(metadata.map((value) => value.batch)).toEqual([
      { batchId: result.batchId, index: 0, size: 2 },
      { batchId: result.batchId, index: 1, size: 2 },
    ]);
    expect(metadata.every((value) => value.reference === 'EXT-2026-11')).toBe(true);
    expect(new Set(events.map((event) => event.correlation_id)).size).toBe(1);
    expect(
      events.every((event) => event.reason === 'Invoiced to the client outside the platform'),
    ).toBe(true);
    expect(controls.billingFacts(f.finance, [first, second]).get(first)).toEqual({
      held: false,
      replaced: false,
      external: { reference: 'EXT-2026-11' },
    });
  });

  it('refuses the whole batch when one entry is stale and changes nothing', () => {
    const { f, controls, approvedTime, item, auditCount, snapshot, blockedOf } = setup();
    const ids = [
      approvedTime('2026-11-03', 120),
      approvedTime('2026-11-04', 120),
      approvedTime('2026-11-05', 120),
    ];
    const items = ids.map(item);
    items[1] = { ...items[1]!, version: items[1]!.version - 1 };
    const before = snapshot();
    const audits = auditCount();
    const error = blockedOf(() =>
      controls.applyBatch(f.owner, { operation: 'mark_external', reason: 'Outside', items }),
    );
    expect(error.blocked).toEqual([
      expect.objectContaining({ id: ids[1], code: 'stale', workDate: '2026-11-04', minutes: 120 }),
    ]);
    expect(error.blocked[0]?.workerName).toBeTruthy();
    expect(snapshot()).toEqual(before);
    expect(auditCount()).toBe(audits);
  });

  it('names the blocking invoice for hours on a live invoice', () => {
    const { f, controls, approvedTime, item, blockedOf } = setup();
    const free = approvedTime('2026-11-03', 60);
    const drafted = approvedTime('2026-11-04', 60);
    const invoiced = approvedTime('2026-11-05', 60);
    setupInvoice(f, drafted, 'draft', null);
    const issued = setupInvoice(f, invoiced, 'approved', 'CP-IMPC-001');
    const error = blockedOf(() =>
      controls.applyBatch(f.owner, {
        operation: 'mark_external',
        reason: 'Outside',
        items: [item(free), item(drafted), item(invoiced)],
      }),
    );
    expect(error.blocked.map((entry) => [entry.id, entry.code])).toEqual([
      [drafted, 'on_draft_invoice'],
      [invoiced, 'on_invoice'],
    ]);
    expect(error.blocked[1]?.invoice).toEqual({
      id: issued,
      number: 'CP-IMPC-001',
      state: 'approved',
    });
    expect(error.blocked[1]?.message).toBe(
      'These hours are on an invoice. Void the invoice first.',
    );
    // status() reports the same code and invoice for one entry.
    expect(controls.status(f.owner, invoiced)).toMatchObject({
      canMarkExternal: false,
      markExternalCode: 'on_invoice',
      blockingInvoice: { id: issued, number: 'CP-IMPC-001' },
    });
  });

  it('rolls back earlier entries when a later entry fails mid-batch', () => {
    const { f, controls, approvedTime, item, auditCount, snapshot } = setup();
    const first = approvedTime('2026-11-03', 60);
    const second = approvedTime('2026-11-04', 60);
    const before = snapshot();
    const audits = auditCount();
    const original = controls.markInvoicedExternally.bind(controls);
    let calls = 0;
    vi.spyOn(controls, 'markInvoicedExternally').mockImplementation((...args) => {
      calls += 1;
      if (calls === 2) throw new Error('disk full');
      return original(...args);
    });
    expect(() =>
      controls.applyBatch(f.owner, {
        operation: 'mark_external',
        reason: 'Outside',
        items: [item(first), item(second)],
      }),
    ).toThrow('disk full');
    expect(calls).toBe(2);
    expect(snapshot()).toEqual(before);
    expect(auditCount()).toBe(audits);
  });

  it('restores pending + no Finance stamp, or billable, as before the mark', () => {
    const { f, controls, approvedTime, item, row } = setup();
    const unreviewed = approvedTime('2026-11-03', 60, false);
    const reviewed = approvedTime('2026-11-04', 60, true);
    expect(row(unreviewed)).toMatchObject({
      billability_state: 'pending',
      finance_approved_at: null,
    });
    const reviewedStamp = row(reviewed)!.finance_approved_at;
    controls.applyBatch(f.finance, {
      operation: 'mark_external',
      reason: 'Outside',
      items: [item(unreviewed), item(reviewed)],
    });
    expect(row(unreviewed)?.finance_approved_at).not.toBeNull();
    const result = controls.applyBatch(f.finance, {
      operation: 'revert_external',
      reason: 'Undo: marked as invoiced outside by mistake',
      items: [item(unreviewed), item(reviewed)],
    });
    expect(result.count).toBe(2);
    expect(row(unreviewed)).toMatchObject({
      billability_state: 'pending',
      finance_approved_by: null,
      finance_approved_at: null,
    });
    expect(row(reviewed)).toMatchObject({
      billability_state: 'billable',
      finance_approved_at: reviewedStamp,
    });
    const revert = f.sqlite
      .prepare(
        "SELECT after_json FROM audit_event WHERE action='time.external_invoice_revert' AND entity_id=?",
      )
      .get(unreviewed) as { after_json: string };
    expect(JSON.parse(revert.after_json)).toMatchObject({
      billabilityState: 'pending',
      financeApprovedAt: null,
    });
  });
});

describe('Owner time batch: authorization and limits', () => {
  it('lets Finance mark/revert but never delete or reopen; other roles and revoked sessions are denied', () => {
    const { f, controls, approvedTime, item, row } = setup();
    const id = approvedTime('2026-11-03', 60);
    controls.applyBatch(f.finance, {
      operation: 'mark_external',
      reason: 'Outside',
      items: [item(id)],
    });
    controls.applyBatch(f.finance, {
      operation: 'revert_external',
      reason: 'Mistake',
      items: [item(id)],
    });
    for (const operation of ['delete', 'reopen'] as const)
      expect(() =>
        controls.applyBatch(f.finance, { operation, reason: 'Not needed', items: [item(id)] }),
      ).toThrow(AccessDeniedError);
    for (const principal of [f.manager, f.worker])
      expect(() =>
        controls.applyBatch(principal, {
          operation: 'mark_external',
          reason: 'Outside',
          items: [item(id)],
        }),
      ).toThrow(AccessDeniedError);
    expect(() => controls.statusMany(f.worker, [id])).toThrow(AccessDeniedError);
    expect(() => controls.billingFacts(f.manager, [id])).toThrow(AccessDeniedError);
    f.sqlite.prepare('DELETE FROM session WHERE id=?').run(f.owner.sessionId);
    expect(() =>
      controls.applyBatch(f.owner, {
        operation: 'mark_external',
        reason: 'Outside',
        items: [item(id)],
      }),
    ).toThrow(AccessDeniedError);
    expect(row(id)?.billability_state).toBe('billable');
  });

  it('validates limits, unique ids, reason and reference', () => {
    const { f, controls, approvedTime, item } = setup();
    const id = approvedTime('2026-11-03', 60);
    const many = (count: number) =>
      Array.from({ length: count }, (_, index) => ({ id: `time-${index}`, version: 1 }));
    const cases: Array<Parameters<OwnerTimeControls['applyBatch']>[1]> = [
      { operation: 'mark_external', reason: 'Outside', items: [] },
      { operation: 'mark_external', reason: 'Outside', items: many(201) },
      { operation: 'delete', reason: 'Duplicate entry', items: many(51) },
      { operation: 'reopen', reason: 'Wrong hours', items: many(51) },
      { operation: 'mark_external', reason: 'Outside', items: [item(id), item(id)] },
      { operation: 'mark_external', reason: 'x', items: [item(id)] },
      {
        operation: 'mark_external',
        reason: 'Outside',
        reference: 'x'.repeat(201),
        items: [item(id)],
      },
      { operation: 'revert_external', reason: 'Mistake', reference: 'EXT-1', items: [item(id)] },
      { operation: 'delete', reason: 'Duplicate entry', reference: 'EXT-1', items: [item(id)] },
      { operation: 'bogus' as OwnerTimeBatchOperation, reason: 'Outside', items: [item(id)] },
    ];
    for (const input of cases)
      expect(() => controls.applyBatch(f.owner, input), JSON.stringify(input).slice(0, 80)).toThrow(
        ValidationError,
      );
    expect(() =>
      controls.statusMany(
        f.owner,
        many(201).map((entry) => entry.id),
      ),
    ).toThrow(ValidationError);
  });
});

describe('Owner time batch: delete and send back', () => {
  it('reopens marked hours in a batch and ends the mark, as the single-entry reopen does', () => {
    const { f, controls, approvedTime, item, row, audits } = setup();
    const id = approvedTime('2026-11-03', 60);
    controls.markInvoicedExternally(f.owner, { ...item(id), timeEntryId: id, reason: 'Outside' });
    expect(controls.status(f.owner, id)).toMatchObject({
      canOwnerManage: true,
      ownerManageCode: null,
      ownerManageBlock: null,
    });
    expect(controls.statusMany(f.owner, [id]).get(id)?.ops).toMatchObject({
      delete: null,
      reopen: null,
    });
    controls.applyBatch(f.owner, { operation: 'reopen', reason: 'Fix it', items: [item(id)] });
    expect(row(id)).toMatchObject({ approval_state: 'draft', billability_state: 'pending' });
    const reverts = audits('time.external_invoice_revert');
    expect(reverts).toHaveLength(1);
    expect(reverts[0]?.reason).toBe('Reopened as draft: Fix it');
  });

  it('deletes N entries with N owner.record.delete events and leaves the rest untouched', () => {
    const { f, controls, approvedTime, item, row, audits } = setup();
    const a = approvedTime('2026-11-03', 60);
    const b = approvedTime('2026-11-04', 90);
    const keep = approvedTime('2026-11-05', 30);
    const keepBefore = row(keep);
    const result = controls.applyBatch(f.owner, {
      operation: 'delete',
      reason: 'Duplicate entry',
      items: [item(a), item(b)],
    });
    expect(result).toMatchObject({ count: 2, minutes: 150 });
    expect(result.applied).toEqual([
      { id: a, version: null },
      { id: b, version: null },
    ]);
    expect(row(a)).toBeUndefined();
    expect(row(b)).toBeUndefined();
    expect(row(keep)).toEqual(keepBefore);
    const events = audits('owner.record.delete');
    expect(events.map((event) => event.entity_id).sort()).toEqual([a, b].sort());
    expect(events.map((event) => JSON.parse(event.metadata_json).batch.batchId)).toEqual([
      result.batchId,
      result.batchId,
    ]);
    expect(events.every((event) => event.reason === 'Duplicate entry')).toBe(true);
  });

  it('sends entries back to draft with new versions', () => {
    const { f, controls, approvedTime, item, row } = setup();
    const a = approvedTime('2026-11-03', 60);
    const version = row(a)!.version;
    const result = controls.applyBatch(f.owner, {
      operation: 'reopen',
      reason: 'Wrong hours entered',
      items: [item(a)],
    });
    expect(result.applied).toEqual([{ id: a, version: version + 1 }]);
    expect(row(a)).toMatchObject({ approval_state: 'draft', version: version + 1 });
  });
});

describe('Owner time batch: list status and billing facts', () => {
  it('statusMany ops match what a single-entry batch can do', () => {
    const { f, controls, approvedTime, item, row } = setup();
    const free = approvedTime('2026-11-03', 60);
    const marked = approvedTime('2026-11-04', 60);
    const drafted = approvedTime('2026-11-05', 60);
    const locked = approvedTime('2026-11-06', 60);
    controls.markInvoicedExternally(f.owner, {
      timeEntryId: marked,
      version: row(marked)!.version,
      reason: 'Outside',
      reference: 'EXT-9',
    });
    setupInvoice(f, drafted, 'draft', null);
    f.sqlite.prepare("UPDATE time_entry SET billing_status='locked' WHERE id=?").run(locked);
    const ids = [free, marked, drafted, locked, 'missing-entry'];
    for (const principal of [f.owner, f.finance]) {
      const statuses = controls.statusMany(principal, ids);
      expect(statuses.has('missing-entry')).toBe(false);
      expect(statuses.get(marked)?.external).toEqual({ reference: 'EXT-9' });
      expect(statuses.get(locked)?.ops.mark_external?.code).toBe('locked');
      expect(statuses.get(drafted)?.ops.mark_external).toMatchObject({
        code: 'on_draft_invoice',
        invoice: { id: `inv-${drafted}`, state: 'draft' },
      });
      if (principal === f.finance) expect(statuses.get(free)?.ops.delete?.code).toBe('owner_only');
      for (const id of [free, marked, drafted, locked])
        for (const operation of ['mark_external', 'revert_external', 'delete', 'reopen'] as const) {
          const allowed = statuses.get(id)!.ops[operation] === null;
          const savepoint = `parity_${operation}`;
          f.sqlite.exec(`SAVEPOINT ${savepoint}`);
          let succeeded = true;
          try {
            controls.applyBatch(principal, {
              operation,
              reason: 'Parity check',
              items: [item(id)],
            });
          } catch (error) {
            succeeded = false;
            if (allowed) throw error;
            if (operation === 'delete' || operation === 'reopen')
              if (principal === f.finance) expect(error).toBeInstanceOf(AccessDeniedError);
          } finally {
            f.sqlite.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
            f.sqlite.exec(`RELEASE SAVEPOINT ${savepoint}`);
          }
          expect(succeeded, `${principal.role} ${operation} ${id}`).toBe(allowed);
        }
    }
  });

  it('billingFacts reports held, replaced and external per entry', () => {
    const { f, controls, approvedTime, row } = setup();
    const held = approvedTime('2026-11-03', 60);
    const voided = approvedTime('2026-11-04', 60);
    const replaced = approvedTime('2026-11-05', 60);
    const marked = approvedTime('2026-11-06', 60);
    const unmarked = approvedTime('2026-11-07', 60);
    setupInvoice(f, held, 'draft', null);
    setupInvoice(f, voided, 'cancelled', null);
    const correction = f.repository.createCorrectionDraft(f.worker, {
      recordType: 'time_entry',
      originalId: replaced,
      requestId: 'owner-time-batch-replaced-0001',
      reason: 'Fix the minutes',
      patch: { minutes: 45 },
    });
    f.repository.submitTime(f.worker, correction.correctionId, 1);
    f.repository.operationalApproveTime(f.manager, correction.correctionId, 'approved');
    for (const id of [marked, unmarked])
      controls.markInvoicedExternally(f.owner, {
        timeEntryId: id,
        version: row(id)!.version,
        reason: 'Outside',
      });
    controls.revertInvoicedExternally(f.owner, {
      timeEntryId: unmarked,
      version: row(unmarked)!.version,
      reason: 'Mistake',
    });
    const facts = controls.billingFacts(f.owner, [
      held,
      voided,
      replaced,
      marked,
      unmarked,
      'nope',
    ]);
    expect(facts.has('nope')).toBe(false);
    expect(facts.get(held)).toEqual({ held: true, replaced: false, external: null });
    expect(facts.get(voided)).toEqual({ held: false, replaced: false, external: null });
    expect(facts.get(replaced)).toEqual({ held: false, replaced: true, external: null });
    expect(facts.get(marked)).toEqual({
      held: false,
      replaced: false,
      external: { reference: null },
    });
    expect(facts.get(unmarked)).toEqual({ held: false, replaced: false, external: null });
  });

  it('status codes go with their messages and cover only known codes', () => {
    const { f, controls, approvedTime, row } = setup();
    const id = approvedTime('2026-11-03', 60);
    const fresh = controls.status(f.finance, id);
    expect(fresh).toMatchObject({
      version: row(id)!.version,
      minutes: 60,
      markExternalCode: null,
      revertExternalCode: 'not_external',
      ownerEditCode: 'owner_only',
      ownerEditBlock: 'Owner administration required',
      ownerManageCode: 'owner_only',
      blockingInvoice: null,
    });
    controls.markInvoicedExternally(f.owner, {
      timeEntryId: id,
      version: row(id)!.version,
      reason: 'Outside',
    });
    const marked = controls.status(f.owner, id);
    expect(marked).toMatchObject({
      markExternalCode: 'already_external',
      markExternalBlock: 'These hours are already marked as invoiced outside the system.',
      revertExternalCode: null,
      canRevertExternal: true,
      ownerEditCode: null,
      ownerManageCode: null,
    });
    for (const code of [
      marked.markExternalCode,
      fresh.revertExternalCode,
      fresh.ownerEditCode,
    ])
      expect(OWNER_TIME_BLOCK_CODES).toContain(code);
  });
});

function setupInvoice(
  f: B5LifecycleSecurityFixture,
  timeId: string,
  state: string,
  number: string | null,
): string {
  const invoiceId = `inv-${timeId}`;
  const timestamp = new Date().toISOString();
  f.sqlite
    .prepare(
      `INSERT INTO invoice(id,project_id,invoice_number,stream_type,state,currency,created_at,updated_at)
       VALUES(?,?,?,'labor',?,'EUR',?,?)`,
    )
    .run(invoiceId, f.project.id, number, state, timestamp, timestamp);
  f.sqlite
    .prepare(
      `INSERT INTO invoice_source(source_link_id,invoice_id,source_type,source_id,source_version)
       VALUES(?,?,'time',?,1)`,
    )
    .run(`src-${timeId}`, invoiceId, timeId);
  return invoiceId;
}
