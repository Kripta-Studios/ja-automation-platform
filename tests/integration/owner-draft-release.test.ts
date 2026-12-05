import { afterEach, describe, expect, it } from 'vitest';
import {
  OwnerTimeBatchBlockedError,
  OwnerTimeBlockedError,
  OwnerTimeControls,
  ValidationError,
  type InvoiceCompositionSourceRef,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * R2 (plan 06, section 6): hours the Owner corrects while they sit on a draft invoice leave
 * the draft in the same transaction, only with consent (`releaseDraft`). The draft keeps its
 * id and cannot be approved until "Refresh draft"; a draft with nothing left is removed with
 * the "Delete draft" audit. Approved and issued invoices are never touched.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

function setup() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const f = {
    ...base,
    owner: stepUpB5Principal(base.sqlite, base.owner, 'owner-draft-release'),
    finance: stepUpB5Principal(base.sqlite, base.finance, 'owner-draft-release'),
  };
  f.v3.createClientLaborRate(f.finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 6000n,
    rateBasis: 'hourly',
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-08-01',
  });
  const entity = f.repository.createLegalEntity(f.owner, {
    code: 'ODR',
    legalName: 'Draft release issuer',
    currency: 'EUR',
    billingAddress: 'Test address',
    companyIdentifiers: 'ODR',
  });
  const rule = f.repository.createBillingRule(f.finance, {
    projectId: f.project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    includeExpenses: false,
    cadenceType: 'custom',
    currency: 'EUR',
    effectiveFrom: '2026-08-01',
  });
  const controls = new OwnerTimeControls(f.sqlite);
  const approved = (date: string, minutes = 480) => {
    const row = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: date,
      category: 'regular',
      minutes,
      summary: `Work ${date}`,
    });
    f.repository.submitTime(f.worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(f.finance, row.id, true);
    return row.id;
  };
  const version = (id: string) =>
    Number(
      (f.sqlite.prepare('SELECT version FROM time_entry WHERE id=?').get(id) as { version: number })
        .version,
    );
  const ref = (id: string): InvoiceCompositionSourceRef => ({
    type: 'time',
    id,
    version: version(id),
  });
  const scope = {
    projectId: f.project.id,
    billingRuleId: rule.id,
    periodStart: '2026-08-01',
    periodEnd: '2026-08-31',
  };
  let requests = 0;
  const selectedDraft = (ids: string[]) =>
    f.repository.createSelectedInvoiceDraft(f.finance, {
      ...scope,
      sources: ids.map(ref),
      requestKey: `owner-draft-release-${(requests += 1)}`,
    });
  const periodDraft = () =>
    f.repository.createInvoiceDraft(f.finance, rule.id, '2026-08-01', '2026-08-31');
  const sourcesOf = (invoiceId: string) =>
    (
      f.sqlite
        .prepare("SELECT source_id FROM invoice_source WHERE invoice_id=? AND source_type='time'")
        .all(invoiceId) as Array<{ source_id: string }>
    )
      .map((row) => row.source_id)
      .sort();
  const invoice = (id: string) =>
    f.sqlite
      .prepare('SELECT id,state,version,source_selection_json,pdf_status FROM invoice WHERE id=?')
      .get(id) as
      | {
          id: string;
          state: string;
          version: number;
          source_selection_json: string | null;
          pdf_status: string | null;
        }
      | undefined;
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
  const state = () => ({
    time: f.sqlite.prepare('SELECT * FROM time_entry ORDER BY id').all(),
    sources: f.sqlite.prepare('SELECT * FROM invoice_source ORDER BY source_link_id').all(),
    manifest: f.sqlite
      .prepare('SELECT * FROM invoice_commercial_source_manifest ORDER BY manifest_id')
      .all(),
    invoices: f.sqlite.prepare('SELECT * FROM invoice ORDER BY id').all(),
    audits: f.sqlite.prepare('SELECT COUNT(*) count FROM audit_event').get(),
  });
  const edit = (id: string, minutes: number, releaseDraft?: boolean, date = '') =>
    controls.editApprovedTime(f.owner, {
      timeEntryId: id,
      version: version(id),
      reason: 'Worker forgot one hour',
      workDate:
        date ||
        String(
          (
            f.sqlite.prepare('SELECT work_date FROM time_entry WHERE id=?').get(id) as {
              work_date: string;
            }
          ).work_date,
        ),
      category: 'regular',
      minutes,
      startTime: null,
      endTime: null,
      breakMinutes: null,
      summary: 'Fixed by the owner',
      releaseDraft,
    });
  return {
    f,
    rule,
    controls,
    approved,
    version,
    selectedDraft,
    periodDraft,
    sourcesOf,
    invoice,
    audits,
    state,
    edit,
  };
}

describe('Owner correction of hours on a draft invoice', () => {
  it('without consent answers on_draft_invoice with the draft and changes nothing (DR2)', () => {
    const { f, controls, approved, periodDraft, state, edit } = setup();
    const id = approved('2026-08-10', 780);
    approved('2026-08-11');
    const draft = periodDraft();
    const before = state();
    let caught: unknown;
    try {
      edit(id, 840);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(OwnerTimeBlockedError);
    const blocked = (caught as OwnerTimeBlockedError).block;
    expect(blocked).toMatchObject({
      code: 'on_draft_invoice',
      invoice: { id: draft.id, state: 'draft' },
      fix: { action: 'release_draft', href: `/app/billing/invoices/${draft.id}` },
    });
    expect(state()).toEqual(before);
    expect(controls.status(f.owner, id)).toMatchObject({
      canOwnerEdit: false,
      ownerEditCode: 'on_draft_invoice',
      draftInvoice: { invoiceId: draft.id, releasable: true },
    });
  });

  it('edits a 13 h entry to 14 h on a period draft with consent; the draft needs a refresh (DR1, DR4)', () => {
    const { f, approved, periodDraft, sourcesOf, invoice, audits, edit, version } = setup();
    const id = approved('2026-08-10', 780);
    const other = approved('2026-08-11');
    const draft = periodDraft();
    expect(sourcesOf(draft.id)).toEqual([id, other].sort());
    const draftVersion = invoice(draft.id)!.version;
    expect(f.repository.invoiceDraftNeedsRefresh(f.finance, draft.id)).toBe(false);

    const result = edit(id, 840, true);
    expect(result).toMatchObject({
      changedFields: ['minutes', 'activity_summary'],
      releasedDrafts: [{ invoiceId: draft.id, removedSources: 1, emptied: false }],
    });
    expect(sourcesOf(draft.id)).toEqual([other]);
    expect(invoice(draft.id)).toMatchObject({ state: 'draft', pdf_status: 'pending' });
    expect(invoice(draft.id)!.version).toBeGreaterThan(draftVersion);
    expect(f.repository.invoiceDraftNeedsRefresh(f.finance, draft.id)).toBe(true);
    expect(() => f.repository.approveInvoiceDraft(f.finance, draft.id)).toThrow();

    const release = audits('invoice.draft_source_release');
    expect(release).toHaveLength(1);
    expect(release[0]!.entity_id).toBe(draft.id);
    expect(JSON.parse(release[0]!.metadata_json)).toMatchObject({
      cause: 'edit',
      sourceType: 'time',
      sourceIds: [id],
      emptied: false,
      actorRole: 'owner_admin',
    });
    const editEvent = audits('time.owner_edit')[0]!;
    expect(JSON.parse(editEvent.metadata_json)).toMatchObject({
      releasedFrom: [draft.id],
      actorRole: 'owner_admin',
    });

    const refreshed = f.repository.refreshInvoiceDraft(
      f.finance,
      draft.id,
      invoice(draft.id)!.version,
    );
    expect(sourcesOf(refreshed.id)).toEqual([id, other].sort());
    expect(f.repository.invoiceDraftNeedsRefresh(f.finance, refreshed.id)).toBe(false);
    const minutes = f.sqlite
      .prepare(
        "SELECT source_version FROM invoice_source WHERE invoice_id=? AND source_id=? AND source_type='time'",
      )
      .get(refreshed.id, id) as { source_version: number };
    expect(minutes.source_version).toBe(version(id));
  });

  it('deletes one entry of a selected draft of three; the draft keeps its id with two (6.5 test 2)', () => {
    const { f, controls, approved, selectedDraft, sourcesOf, invoice, version } = setup();
    const ids = [approved('2026-08-03'), approved('2026-08-04'), approved('2026-08-05')];
    const draft = selectedDraft(ids);
    const input = {
      timeEntryId: ids[1]!,
      version: version(ids[1]!),
      operation: 'delete' as const,
      reason: 'Duplicate',
      releaseDraft: true,
    };
    expect(() => controls.manageApprovedTime(f.owner, { ...input, draftInvoiceId: 'old-draft' })).toThrow();
    expect(sourcesOf(draft.id)).toEqual([...ids].sort());
    const result = controls.manageApprovedTime(f.owner, { ...input, draftInvoiceId: draft.id });
    expect(result.releasedDrafts).toEqual([
      expect.objectContaining({ invoiceId: draft.id, emptied: false }),
    ]);
    expect(f.sqlite.prepare('SELECT 1 FROM time_entry WHERE id=?').get(ids[1]!)).toBeUndefined();
    const selection = JSON.parse(invoice(draft.id)!.source_selection_json!) as Array<{
      id: string;
    }>;
    expect(selection.map((ref) => ref.id).sort()).toEqual([ids[0], ids[2]].sort());
    const refreshed = f.repository.refreshInvoiceDraft(
      f.finance,
      draft.id,
      invoice(draft.id)!.version,
    );
    expect(refreshed.id).toBe(draft.id);
    expect(sourcesOf(draft.id)).toEqual([ids[0], ids[2]].sort());
    const deleteEvent = f.sqlite
      .prepare("SELECT metadata_json FROM audit_event WHERE action='owner.record.delete'")
      .get() as { metadata_json: string };
    expect(JSON.parse(deleteEvent.metadata_json)).toMatchObject({
      releasedFrom: [draft.id],
      actorRole: 'owner_admin',
    });
  });

  it('removes a draft left with nothing, with the delete-draft audit (6.5 test 3)', () => {
    const { f, controls, approved, selectedDraft, invoice, audits, version } = setup();
    const id = approved('2026-08-03');
    const draft = selectedDraft([id]);
    const result = controls.manageApprovedTime(f.owner, {
      timeEntryId: id,
      version: version(id),
      operation: 'reopen',
      reason: 'Wrong project',
      releaseDraft: true,
    });
    expect(result.releasedDrafts).toEqual([
      expect.objectContaining({ invoiceId: draft.id, removedSources: 1, emptied: true }),
    ]);
    expect(invoice(draft.id)).toBeUndefined();
    expect(audits('invoice.delete_draft').map((event) => event.entity_id)).toEqual([draft.id]);
    expect(JSON.parse(audits('invoice.draft_source_release')[0]!.metadata_json)).toMatchObject({
      emptied: true,
      cause: 'reopen',
    });
    expect(f.sqlite.prepare('SELECT approval_state FROM time_entry WHERE id=?').get(id)).toEqual({
      approval_state: 'draft',
    });
  });

  it('never releases from an approved invoice, even with consent (4 / DR8)', () => {
    const { f, controls, approved, selectedDraft, state, version } = setup();
    const id = approved('2026-08-03');
    const draft = selectedDraft([id]);
    f.repository.approveInvoiceDraft(f.finance, draft.id);
    const before = state();
    for (const run of [
      () =>
        controls.manageApprovedTime(f.owner, {
          timeEntryId: id,
          version: version(id),
          operation: 'delete',
          reason: 'Duplicate',
          releaseDraft: true,
        }),
      () =>
        controls.markInvoicedExternally(f.finance, {
          timeEntryId: id,
          version: version(id),
          reason: 'Outside',
          releaseDraft: true,
        }),
    ]) {
      let caught: unknown;
      try {
        run();
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(OwnerTimeBlockedError);
      expect((caught as OwnerTimeBlockedError).block).toMatchObject({
        code: 'on_approved_invoice',
        invoice: { id: draft.id, state: 'approved' },
        fix: { action: 'open_invoice', href: `/app/billing/invoices/${draft.id}` },
      });
    }
    expect(state()).toEqual(before);
  });

  it('rolls the release back when the correction fails afterwards (5 / DR5)', () => {
    const { approved, periodDraft, state, edit } = setup();
    const id = approved('2026-08-10', 600);
    approved('2026-08-10', 800);
    periodDraft();
    const before = state();
    // 600 -> 700 would make the day 1500 minutes: refused after the release step ran.
    expect(() => edit(id, 700, true)).toThrow(ValidationError);
    expect(state()).toEqual(before);
  });

  it('keeps the database guards: a linked entry cannot be changed directly (DR7)', () => {
    const { f, approved, selectedDraft, invoice } = setup();
    const ids = [approved('2026-08-03'), approved('2026-08-04')];
    const draft = selectedDraft(ids);
    expect(() =>
      f.sqlite.prepare('UPDATE time_entry SET minutes=minutes+1 WHERE id=?').run(ids[0]!),
    ).toThrow();
    expect(() => f.sqlite.prepare('DELETE FROM time_entry WHERE id=?').run(ids[0]!)).toThrow();
    // The selection may only shrink on a draft: a new source is still refused.
    const selection = JSON.parse(invoice(draft.id)!.source_selection_json!) as unknown[];
    expect(() =>
      f.sqlite
        .prepare('UPDATE invoice SET source_selection_json=? WHERE id=?')
        .run(
          JSON.stringify([...selection, { type: 'time', id: 'other-entry', version: 1 }]),
          draft.id,
        ),
    ).toThrow(/selection is immutable/u);
    expect(() =>
      f.sqlite
        .prepare('UPDATE invoice SET source_selection_json=? WHERE id=?')
        .run(JSON.stringify([]), draft.id),
    ).toThrow(/selection is immutable/u);
    f.sqlite
      .prepare('UPDATE invoice SET source_selection_json=? WHERE id=?')
      .run(JSON.stringify(selection.slice(0, 1)), draft.id);
    // Approved invoices keep the old rule.
    const approvedIds = [approved('2026-08-05'), approved('2026-08-06')];
    const approvedDraft = selectedDraft(approvedIds);
    f.repository.approveInvoiceDraft(f.finance, approvedDraft.id);
    const approvedSelection = JSON.parse(
      invoice(approvedDraft.id)!.source_selection_json!,
    ) as unknown[];
    expect(() =>
      f.sqlite
        .prepare('UPDATE invoice SET source_selection_json=? WHERE id=?')
        .run(JSON.stringify(approvedSelection.slice(0, 1)), approvedDraft.id),
    ).toThrow();
  });
});

describe('Bulk correction of hours on drafts', () => {
  it('marks 10 entries over two drafts: one release event per draft, ten record events, one batch id (6.5 test 7)', () => {
    const { f, controls, approved, selectedDraft, sourcesOf, audits, version } = setup();
    const first = Array.from({ length: 6 }, (_, index) =>
      approved(`2026-08-${String(index + 3).padStart(2, '0')}`),
    );
    const second = Array.from({ length: 6 }, (_, index) =>
      approved(`2026-08-${String(index + 13).padStart(2, '0')}`),
    );
    const draftA = selectedDraft(first);
    const draftB = selectedDraft(second);
    const chosen = [...first.slice(0, 5), ...second.slice(0, 5)];
    const items = chosen.map((id) => ({ id, version: version(id) }));
    const refused = (() => {
      try {
        controls.applyBatch(f.owner, { operation: 'mark_external', reason: 'Outside', items });
      } catch (error) {
        return error as OwnerTimeBatchBlockedError;
      }
      throw new Error('expected a refusal');
    })();
    expect(refused).toBeInstanceOf(OwnerTimeBatchBlockedError);
    expect(refused.blocked).toHaveLength(10);
    expect(new Set(refused.blocked.map((item) => item.code))).toEqual(
      new Set(['on_draft_invoice']),
    );
    expect(refused.drafts.map((draft) => draft.id).sort()).toEqual([draftA.id, draftB.id].sort());

    const confirmedItems = items.map(item => ({
      ...item, draftInvoiceId: first.includes(item.id) ? draftA.id : draftB.id,
    }));
    expect(() => controls.applyBatch(f.owner, {
      operation: 'mark_external', reason: 'Outside', releaseDraft: true,
      items: confirmedItems.map((item, index) => index ? item : { ...item, draftInvoiceId: draftB.id }),
    })).toThrow(OwnerTimeBatchBlockedError);
    expect(sourcesOf(draftA.id)).toHaveLength(first.length);
    const result = controls.applyBatch(f.owner, {
      operation: 'mark_external',
      reason: 'Invoiced outside',
      reference: 'EXT-77',
      releaseDraft: true,
      items: confirmedItems,
    });
    expect(result.count).toBe(10);
    expect(
      result.releasedDrafts.map((draft) => [draft.invoiceId, draft.removedSources]).sort(),
    ).toEqual(
      [
        [draftA.id, 5],
        [draftB.id, 5],
      ].sort(),
    );
    expect(sourcesOf(draftA.id)).toEqual([first[5]]);
    expect(sourcesOf(draftB.id)).toEqual([second[5]]);
    const releases = audits('invoice.draft_source_release');
    expect(releases).toHaveLength(2);
    const marks = audits('time.external_invoice_mark');
    expect(marks).toHaveLength(10);
    const batchIds = new Set(
      [...releases, ...marks].map((event) => JSON.parse(event.metadata_json).batch.batchId),
    );
    expect(batchIds).toEqual(new Set([result.batchId]));
    expect(new Set([...releases, ...marks].map((event) => event.correlation_id)).size).toBe(1);
    for (const event of marks) expect(JSON.parse(event.metadata_json).releasedFrom).toHaveLength(1);
    // Days marked outside leave the client per diem count (section 9.1); the range runs from
    // the first to the last touched date, so 8 Aug (not marked) still counts.
    expect(result.days).toEqual([
      {
        workerId: f.worker.userId,
        workerName: expect.any(String),
        projectId: f.project.id,
        from: '2026-08-03',
        to: '2026-08-17',
        before: 11,
        after: 1,
      },
    ]);
  });

  it('Finance may take hours off a draft to mark them, but never deletes the emptied draft', () => {
    const { f, controls, approved, selectedDraft, invoice, sourcesOf, version } = setup();
    const id = approved('2026-08-03');
    const draft = selectedDraft([id]);
    const result = controls.applyBatch(f.finance, {
      operation: 'mark_external',
      reason: 'Outside',
      releaseDraft: true,
      items: [{ id, version: version(id), draftInvoiceId: draft.id }],
    });
    expect(result.releasedDrafts).toEqual([
      expect.objectContaining({ invoiceId: draft.id, emptied: false }),
    ]);
    expect(invoice(draft.id)?.state).toBe('draft');
    expect(sourcesOf(draft.id)).toEqual([]);
    expect(f.repository.invoiceDraftNeedsRefresh(f.finance, draft.id)).toBe(true);
  });
});
