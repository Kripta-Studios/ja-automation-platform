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
      // Approved, not issued yet: its own code (plan 06, section 7), opened, never released.
      [invoiced, 'on_approved_invoice'],
    ]);
    expect(error.blocked[1]?.fix).toEqual({
      action: 'open_invoice',
      href: `/app/billing/invoices/${issued}`,
    });
    expect(error.blocked[0]?.fix).toEqual({
      action: 'release_draft',
      href: `/app/billing/invoices/inv-${drafted}`,
    });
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
      markExternalCode: 'on_approved_invoice',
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
      { operation: 'mark_external', reason: 'x'.repeat(2001), items: [item(id)] },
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
    expect(() => controls.applyBatch(f.owner, {operation:'mark_external',reason:'x',items:[item(id)]})).not.toThrow();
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
    for (const code of [marked.markExternalCode, fresh.revertExternalCode, fresh.ownerEditCode])
      expect(OWNER_TIME_BLOCK_CODES).toContain(code);
  });
});

describe('Owner time batch R2: all-or-nothing, every state, edit', () => {
  const entry = (
    f: B5LifecycleSecurityFixture,
    date: string,
    minutes: number,
    to: 'draft' | 'submitted' | 'needs_changes' | 'rejected' | 'approved',
  ) => {
    const row = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: date,
      category: 'regular',
      minutes,
      summary: `Work ${date}`,
    });
    if (to === 'draft') return row.id;
    f.repository.submitTime(f.worker, row.id, row.version);
    if (to === 'submitted') return row.id;
    if (to === 'approved') {
      f.repository.operationalApproveTime(f.manager, row.id, 'approved');
      f.repository.financeApproveTime(f.finance, row.id, true);
    } else f.repository.operationalApproveTime(f.manager, row.id, to, 'Please check the hours');
    return row.id;
  };
  const days = (count: number) =>
    Array.from({ length: count }, (_, index) => {
      const date = new Date(Date.UTC(2026, 5, 1 + index));
      return date.toISOString().slice(0, 10);
    });

  it('50 rows with one stale version: 0 rows and 0 audit events changed, the row is listed (BK1, BK8)', () => {
    const { f, controls, approvedTime, item, auditCount, snapshot, blockedOf } = setup();
    const ids = days(50).map((date) => approvedTime(date, 60));
    const items = ids.map(item);
    items[37] = { ...items[37]!, version: items[37]!.version + 5 };
    const before = snapshot();
    const audits = auditCount();
    const error = blockedOf(() =>
      controls.applyBatch(f.owner, { operation: 'delete', reason: 'Duplicate import', items }),
    );
    expect(error.blocked).toEqual([
      expect.objectContaining({
        id: ids[37],
        code: 'stale',
        fix: { action: 'reload', href: null },
      }),
    ]);
    expect(snapshot()).toEqual(before);
    expect(auditCount()).toBe(audits);
    // The same request again after a success fails on the stale versions (nothing twice).
    const fresh = ids.slice(0, 3).map(item);
    controls.applyBatch(f.owner, { operation: 'mark_external', reason: 'Outside', items: fresh });
    const again = blockedOf(() =>
      controls.applyBatch(f.owner, { operation: 'mark_external', reason: 'Outside', items: fresh }),
    );
    expect(again.blocked.map((entry) => entry.code)).toEqual(['stale', 'stale', 'stale']);
  });

  it('refuses 51 rows for edit and malformed changes (BK3)', () => {
    const { f, controls, approvedTime, item } = setup();
    const id = approvedTime('2026-11-03', 60);
    const many = Array.from({ length: 51 }, (_, index) => ({ id: `time-${index}`, version: 1 }));
    const cases: Array<Parameters<OwnerTimeControls['applyBatch']>[1]> = [
      { operation: 'edit', reason: 'Travel', change: { category: 'travel' }, items: many },
      { operation: 'edit', reason: 'Travel', items: [item(id)] },
      { operation: 'edit', reason: 'Travel', change: {}, items: [item(id)] },
      {
        operation: 'edit',
        reason: 'Travel',
        change: { category: 'travel', minutes: 60 },
        items: [item(id)],
      },
      { operation: 'edit', reason: 'Travel', change: { category: 'holiday' }, items: [item(id)] },
      { operation: 'edit', reason: 'Hours', change: { minutes: 0 }, items: [item(id)] },
      { operation: 'edit', reason: 'Hours', change: { minutes: 1441 }, items: [item(id)] },
      { operation: 'edit', reason: 'Hours', change: { addMinutes: 601 }, items: [item(id)] },
      { operation: 'edit', reason: 'Hours', change: { addMinutes: 0 }, items: [item(id)] },
      { operation: 'edit', reason: 'Hours', change: { startTime: '07:00' }, items: [item(id)] },
      { operation: 'delete', reason: 'Duplicate', change: { minutes: 60 }, items: [item(id)] },
    ];
    for (const input of cases)
      expect(() => controls.applyBatch(f.owner, input), JSON.stringify(input).slice(0, 90)).toThrow(
        ValidationError,
      );
    expect(() =>
      controls.applyBatch(f.finance, {
        operation: 'edit',
        reason: 'Travel',
        change: { category: 'travel' },
        items: [item(id)],
      }),
    ).toThrow(AccessDeniedError);
  });

  it('bulk "Edit hours": category on every row, one reason on every audit event (BK5)', () => {
    const { f, controls, approvedTime, item, audits } = setup();
    const ids = ['2026-11-02', '2026-11-03', '2026-11-04'].map((date) => approvedTime(date, 480));
    const waiting = entry(f, '2026-11-05', 300, 'submitted');
    const result = controls.applyBatch(f.owner, {
      operation: 'edit',
      reason: 'All travel, not regular',
      change: { category: 'travel' },
      items: [...ids, waiting].map(item),
    });
    expect(result).toMatchObject({
      operation: 'edit',
      count: 4,
      minutes: 1740,
      minutesAfter: 1740,
    });
    const rows = f.sqlite
      .prepare(
        `SELECT id,category,approval_state FROM time_entry WHERE id IN (?,?,?,?) ORDER BY id`,
      )
      .all(...ids, waiting) as Array<{ id: string; category: string; approval_state: string }>;
    expect(rows.every((row) => row.category === 'travel')).toBe(true);
    expect(rows.find((row) => row.id === waiting)?.approval_state).toBe('submitted');
    const events = audits('time.owner_edit');
    expect(events).toHaveLength(4);
    expect(events.every((event) => event.reason === 'All travel, not regular')).toBe(true);
    expect(
      events
        .map((event) => JSON.parse(event.metadata_json))
        .map((value) => [value.batch.batchId, value.changedFields, value.actorRole]),
    ).toEqual(Array.from({ length: 4 }, () => [result.batchId, ['category'], 'owner_admin']));
  });

  it('addMinutes or minutes that break a row or a day write nothing and list every row (BK6)', () => {
    const { f, controls, approvedTime, item, snapshot, auditCount, blockedOf } = setup();
    const long = approvedTime('2026-11-02', 1400);
    const short = approvedTime('2026-11-03', 30);
    const sameDayA = approvedTime('2026-11-04', 600);
    const sameDayB = approvedTime('2026-11-04', 610, false);
    const before = snapshot();
    const audits = auditCount();
    const add = blockedOf(() =>
      controls.applyBatch(f.owner, {
        operation: 'edit',
        reason: 'One more hour each',
        change: { addMinutes: 60 },
        items: [item(long), item(short)],
      }),
    );
    expect(add.blocked).toEqual([
      expect.objectContaining({
        id: long,
        code: 'invalid_edit',
        message: 'Enter hours greater than 0 and no more than 24',
      }),
    ]);
    const remove = blockedOf(() =>
      controls.applyBatch(f.owner, {
        operation: 'edit',
        reason: 'One hour less each',
        change: { addMinutes: -60 },
        items: [item(short)],
      }),
    );
    expect(remove.blocked.map((entry) => entry.code)).toEqual(['invalid_edit']);
    // Each row alone is fine; together the day passes 24 h: listed, nothing written.
    const day = blockedOf(() =>
      controls.applyBatch(f.owner, {
        operation: 'edit',
        reason: 'Twelve hours each',
        change: { minutes: 750 },
        items: [item(sameDayA), item(sameDayB)],
      }),
    );
    expect(day.blocked).toEqual([expect.objectContaining({ id: sameDayB, code: 'invalid_edit' })]);
    const same = blockedOf(() =>
      controls.applyBatch(f.owner, {
        operation: 'edit',
        reason: 'Regular',
        change: { category: 'regular' },
        items: [item(short)],
      }),
    );
    expect(same.blocked.map((entry) => entry.code)).toEqual(['no_change']);
    expect(snapshot()).toEqual(before);
    expect(auditCount()).toBe(audits);
  });

  it('deletes in every state and reopens waiting, sent back and rejected hours (gap 3)', () => {
    const { f, controls, item, row, audits } = setup();
    const states = ['draft', 'submitted', 'needs_changes', 'rejected', 'approved'] as const;
    const deleted = states.map((state, index) => entry(f, `2026-10-0${index + 1}`, 60, state));
    const result = controls.applyBatch(f.owner, {
      operation: 'delete',
      reason: 'Wrong project',
      items: deleted.map(item),
    });
    expect(result.count).toBe(5);
    for (const id of deleted) expect(row(id)).toBeUndefined();
    expect(
      audits('owner.record.delete').map((event) => JSON.parse(event.metadata_json).actorRole),
    ).toEqual(Array.from({ length: 5 }, () => 'owner_admin'));

    const reopened = (['submitted', 'needs_changes', 'rejected', 'approved'] as const).map(
      (state, index) => entry(f, `2026-10-1${index + 1}`, 60, state),
    );
    controls.applyBatch(f.owner, {
      operation: 'reopen',
      reason: 'Fix and send again',
      items: reopened.map(item),
    });
    for (const id of reopened) expect(row(id)?.approval_state).toBe('draft');

    const draft = entry(f, '2026-10-20', 60, 'draft');
    const statuses = controls.statusMany(f.owner, [draft]);
    expect(statuses.get(draft)?.ops).toMatchObject({
      delete: null,
      reopen: { code: 'already_draft' },
      edit: null,
      mark_external: { code: 'not_approved' },
    });
  });

  it('owner edit of waiting and sent-back hours keeps their state; rejected must be reopened first', () => {
    const { f, controls, row } = setup();
    const waiting = entry(f, '2026-10-05', 780, 'submitted');
    const sentBack = entry(f, '2026-10-06', 300, 'needs_changes');
    const rejected = entry(f, '2026-10-07', 300, 'rejected');
    const edit = (id: string, minutes: number) =>
      controls.editApprovedTime(f.owner, {
        timeEntryId: id,
        version: row(id)!.version,
        reason: 'Worker forgot one hour',
        workDate: (
          f.sqlite.prepare('SELECT work_date FROM time_entry WHERE id=?').get(id) as {
            work_date: string;
          }
        ).work_date,
        category: 'regular',
        minutes,
        startTime: null,
        endTime: null,
        breakMinutes: null,
        summary: 'Fixed',
      });
    edit(waiting, 840);
    edit(sentBack, 360);
    expect(row(waiting)?.approval_state).toBe('submitted');
    expect(row(sentBack)?.approval_state).toBe('needs_changes');
    let caught: unknown;
    try {
      edit(rejected, 360);
    } catch (error) {
      caught = error;
    }
    expect((caught as OwnerTimeBlockedError).block.code).toBe('not_editable');
  });

  it('reopens unpaid settlement for corrected hours, preserving reversed payment evidence and refusing stale requests', () => {
    const { f, controls, approvedTime, row } = setup();
    const scope = { projectId: f.project.id, workerId: f.worker.userId };
    f.v3.createCompensationRule(f.finance, {
      ...scope,
      ruleType: 'Hourly',
      rateMinor: 6000n,
      rateBasis: 'hourly',
      currency: 'EUR',
      effectiveFrom: '2026-01-01',
    });
    const id = approvedTime('2026-11-07', 60);
    const period = { ...scope, periodStart: '2026-11-01', periodEnd: '2026-11-07' };
    const [settled] = f.v3.settleCompensation(f.finance, period);
    expect(settled?.amountMinor).toBe('6000');
    const settlementId = settled!.id;
    const initial = controls.settlementReopenPreview(f.owner, settlementId);
    const command = {
      settlementId,
      fingerprint: initial.fingerprint,
      reason: 'Correct the recorded hours',
      confirmed: true,
    };
    expect(() => controls.reopenSettlement(f.finance, command)).toThrow(AccessDeniedError);
    expect(() => controls.reopenSettlement(f.owner, { ...command, confirmed: false })).toThrow();
    const payment = f.v3.recordCompensationPayment(f.finance, {
      settlementId,
      payeeKind: 'person',
      payeeId: f.worker.userId,
      amountMinor: 100n,
      currency: 'EUR',
      paidOn: '2026-11-09',
      reference: 'SYNTHETIC TRANSFER',
      idempotencyKey: 'owner-time-settlement-payment-1',
    });
    expect(controls.settlementReopenPreview(f.owner, settlementId).blocked).toBe('paid');
    expect(() => controls.reopenSettlement(f.owner, command)).toThrow();
    f.v3.reverseCompensationPayment(f.finance, {
      paymentEventId: payment.id,
      reversedOn: '2026-11-10',
      reason: 'Transfer returned',
      idempotencyKey: 'owner-time-settlement-reversal-1',
    });
    expect(() => controls.reopenSettlement(f.owner, command)).toThrow();
    const refreshed = controls.settlementReopenPreview(f.owner, settlementId);
    expect(refreshed).toMatchObject({ blocked: null, rows: [{ paid: '0', event_count: 2 }] });
    controls.reopenSettlement(f.owner, { ...command, fingerprint: refreshed.fingerprint });
    expect(() =>
      controls.reopenSettlement(f.owner, { ...command, fingerprint: refreshed.fingerprint }),
    ).toThrow();
    expect(controls.status(f.owner, id).canOwnerEdit).toBe(true);
    controls.editApprovedTime(f.owner, {
      timeEntryId: id,
      version: row(id)!.version,
      reason: command.reason,
      workDate: '2026-11-07',
      minutes: 90,
      category: 'regular',
      startTime: null,
      endTime: null,
      breakMinutes: null,
      summary: 'Updated duration',
    });
    expect(f.v3.settleCompensation(f.finance, period)).toMatchObject([
      { id: settlementId, amountMinor: '9000' },
    ]);
    expect(
      f.sqlite
        .prepare('SELECT count(*) n FROM worker_compensation_payment_event WHERE settlement_id=?')
        .get(settlementId)?.n,
    ).toBe(2);
    expect(
      f.sqlite
        .prepare(
          "SELECT reason FROM audit_event WHERE action='compensation.settle' AND json_extract(metadata_json,'$.operation')='reopen'",
        )
        .get()?.reason,
    ).toBe(command.reason);
  });

  it('blocked rows carry their fix button; Finance never gets the Owner-only pay target (section 7)', () => {
    const { f, controls, approvedTime, item, blockedOf } = setup();
    const settledId = approvedTime('2026-11-07', 60);
    const corrected = approvedTime('2026-11-08', 60);
    f.sqlite.exec('PRAGMA foreign_keys=OFF');
    f.sqlite
      .prepare(
        `INSERT INTO compensation_settlement(id,worker_id,project_id,compensation_rule_id,period_start,period_end,source_basis,source_amount_minor,amount_minor,currency,state,created_at,updated_at)
         VALUES('cs-batch',?,?,'rule-x','2026-11-01','2026-11-07','hours',0,0,'EUR','settled','2026-12-01','2026-12-01')`,
      )
      .run(f.worker.userId, f.project.id);
    f.sqlite.exec('PRAGMA foreign_keys=ON');
    const correction = f.repository.createCorrectionDraft(f.worker, {
      recordType: 'time_entry',
      originalId: corrected,
      requestId: 'owner-time-batch-fix-button-0001',
      reason: 'Fix the minutes',
      patch: { minutes: 45 },
    });
    const owner = blockedOf(() =>
      controls.applyBatch(f.owner, {
        operation: 'edit',
        reason: 'Travel',
        change: { category: 'travel' },
        items: [item(settledId), item(corrected)],
      }),
    );
    expect(owner.blocked).toEqual([
      expect.objectContaining({
        id: settledId,
        code: 'settled_pay',
        fix: {
          action: 'open_payment',
          href: `/app/finance/settlements/cs-batch?time=${settledId}`,
        },
      }),
      expect.objectContaining({
        id: corrected,
        code: 'correction_open',
        fix: { action: 'open_correction', href: `/app/time/${correction.correctionId}` },
      }),
    ]);
    const manage = blockedOf(() =>
      controls.applyBatch(f.owner, {
        operation: 'delete',
        reason: 'Duplicate',
        items: [item(settledId)],
      }),
    );
    expect(manage.blocked[0]).toMatchObject({ code: 'settled_pay' });
    const movable = approvedTime('2026-11-09', 60);
    let dateConflict: unknown;
    try {
      controls.editApprovedTime(f.owner, {
        timeEntryId: movable,
        version: item(movable).version,
        reason: 'Correct work date',
        workDate: '2026-11-06',
        category: 'regular',
        minutes: 60,
        startTime: null,
        endTime: null,
        breakMinutes: null,
        summary: 'Updated work day',
      });
    } catch (caught) {
      dateConflict = caught;
    }
    expect(dateConflict).toMatchObject({
      block: {
        code: 'settled_pay',
        fix: { action: 'open_payment', href: '/app/finance/settlements/cs-batch' },
      },
    });

    const finance = controls.statusMany(f.finance, [settledId]).get(settledId)!;
    expect(finance.ops.delete).toMatchObject({ code: 'owner_only', fix: null });
    expect(controls.status(f.finance, settledId).blocks.edit).toMatchObject({
      code: 'owner_only',
      fix: null,
    });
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
