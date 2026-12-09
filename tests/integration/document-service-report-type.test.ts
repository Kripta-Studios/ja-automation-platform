import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  V3AccessDeniedError,
  V3ConflictError,
  documentClassificationFacts,
  listServiceReportsForProject,
} from '@ja/database';
import type { Principal } from '@ja/domain';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  liveB5Principal,
  seedB5User,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';
import type { PortalActionEvent } from '../../apps/portal/src/lib/server/action-utils.js';

// Owner decision 2026-12-08: service reports uploaded as receipts (production: Izac's
// "Atendimento ..." PDFs) must be typed and dated, and re-typed by the owner with an audit entry.
const context = vi.hoisted(() => ({ current: undefined as unknown }));
vi.mock('../../apps/portal/src/lib/server/portal-repository.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  openPortalRepository: () => context.current,
}));
import { documentActions } from '../../apps/portal/src/lib/server/actions/document-actions.js';
import { expenseActions } from '../../apps/portal/src/lib/server/actions/expense-actions.js';
import { documentClassificationFor } from '../../apps/portal/src/lib/server/document-classification-load.js';

let value: B5LifecycleSecurityFixture;
const originalRoot = process.env.JA_DOCUMENT_ROOT;
afterEach(() => {
  vi.restoreAllMocks();
  if (value) closeB5LifecycleSecurityFixture(value);
  if (originalRoot === undefined) delete process.env.JA_DOCUMENT_ROOT;
  else process.env.JA_DOCUMENT_ROOT = originalRoot;
});

type Setup = { owner: Principal; worker: Principal; colleague: Principal };
function setup(): Setup {
  value = createB5LifecycleSecurityFixture();
  process.env.JA_DOCUMENT_ROOT = join(value.directory, 'files');
  vi.spyOn(value.sqlite, 'close').mockImplementation(() => undefined);
  seedB5User(value.sqlite, 'b5-colleague', 'worker');
  value.repository.assignWorker(value.owner, {
    projectId: value.project.id,
    workerId: 'b5-colleague',
    startsOn: '2026-01-01',
  });
  return {
    owner: liveB5Principal(value.sqlite, value.owner),
    worker: value.worker,
    colleague: liveB5Principal(value.sqlite, value.repository.principalFor('b5-colleague')),
  };
}

function act(principal: Principal) {
  context.current = { ...value, principal };
}

function pdf(label: string) {
  return Buffer.from(`%PDF-1.4\n${label}\n%%EOF\n`);
}

function uploadEvent(fields: Record<string, string>, file = pdf(fields.description ?? 'file')) {
  const form = new FormData();
  form.set('projectId', value.project.id);
  form.set('description', 'Field document');
  for (const [key, data] of Object.entries(fields)) form.set(key, data);
  form.set('file', new File([file], 'Atendimento KHS.pdf', { type: 'application/pdf' }));
  return {
    locals: {},
    params: { section: 'documents' },
    request: new Request('http://localhost/app/documents', { method: 'POST', body: form }),
  } as PortalActionEvent;
}

function formEvent(section: string, fields: Record<string, string>) {
  const form = new FormData();
  for (const [key, data] of Object.entries(fields)) form.set(key, data);
  return {
    locals: {},
    params: { section },
    request: new Request(`http://localhost/app/${section}`, { method: 'POST', body: form }),
  } as PortalActionEvent;
}

function documentRow(id: string) {
  return value.sqlite
    .prepare(
      'SELECT id,artifact_type,artifact_classification,artifact_metadata_json,sha256,byte_length,storage_key,media_type,version,owner_id FROM document WHERE id=?',
    )
    .get(id) as {
    id: string;
    artifact_type: string;
    artifact_classification: string;
    artifact_metadata_json: string | null;
    sha256: string;
    byte_length: number;
    storage_key: string;
    media_type: string;
    version: number;
    owner_id: string;
  };
}

function latestDocumentId(): string {
  return (
    value.sqlite.prepare('SELECT id FROM document ORDER BY created_at DESC, id DESC LIMIT 1').get() as {
      id: string;
    }
  ).id;
}

async function uploadAs(principal: Principal, fields: Record<string, string>, label: string) {
  act(principal);
  const result = await documentActions.uploadPrivateDocument(
    uploadEvent({ description: label, ...fields }, pdf(label)),
  );
  expect(result).toMatchObject({ success: true });
  return latestDocumentId();
}

describe('document type and work date on upload', () => {
  it('stores a service report with its period and links the uploader’s own hours of those days', async () => {
    const { worker, colleague } = setup();
    const inside = value.repository.createTimeEntry(worker, {
      projectId: value.project.id,
      workDate: '2026-08-20',
      category: 'regular',
      minutes: 480,
      summary: 'Overhaul',
    });
    value.repository.createTimeEntry(worker, {
      projectId: value.project.id,
      workDate: '2026-08-25',
      category: 'regular',
      minutes: 60,
      summary: 'Outside the period',
    });
    value.repository.createTimeEntry(colleague, {
      projectId: value.project.id,
      workDate: '2026-08-20',
      category: 'regular',
      minutes: 60,
      summary: 'Someone else',
    });
    const id = await uploadAs(
      worker,
      {
        documentKind: 'service_report',
        workDateMode: 'period',
        workDateFrom: '2026-08-19',
        workDateTo: '2026-08-21',
        linkTimeEntries: 'on',
      },
      'service-report-period',
    );
    const row = documentRow(id);
    expect(row).toMatchObject({ artifact_type: 'service_report', artifact_classification: 'standard' });
    expect(JSON.parse(row.artifact_metadata_json!)).toEqual({
      workDateFrom: '2026-08-19',
      workDateTo: '2026-08-21',
      timeEntryIds: inside.id,
    });
  });

  it('keeps a one-day report on one date and ignores a stale To date', async () => {
    const { worker } = setup();
    const id = await uploadAs(
      worker,
      {
        documentKind: 'service_report',
        workDateMode: 'day',
        workDateFrom: '2026-12-03',
        workDateTo: '2026-12-01',
      },
      'service-report-day',
    );
    expect(JSON.parse(documentRow(id).artifact_metadata_json!)).toEqual({
      workDateFrom: '2026-12-03',
      workDateTo: '2026-12-03',
    });
  });

  it('rejects an invalid period and an unknown type before storing anything', async () => {
    const { worker } = setup();
    act(worker);
    const reversed = await documentActions.uploadPrivateDocument(
      uploadEvent({
        documentKind: 'service_report',
        workDateMode: 'period',
        workDateFrom: '2026-12-05',
        workDateTo: '2026-12-01',
      }),
    );
    expect(reversed).toMatchObject({
      status: 400,
      data: {
        code: 'DOCUMENT_WORK_DATE_INVALID',
        fieldErrors: { workDateFrom: ['problem.document.workDateInvalid'] },
        values: { documentKind: 'service_report', workDateFrom: '2026-12-05' },
      },
    });
    const unknown = await documentActions.uploadPrivateDocument(
      uploadEvent({ documentKind: 'invoice' }),
    );
    expect(unknown).toMatchObject({ status: 400, data: { code: 'DOCUMENT_TYPE_INVALID' } });
    const otherWithoutName = await documentActions.uploadPrivateDocument(
      uploadEvent({ documentKind: 'other' }),
    );
    expect(otherWithoutName).toMatchObject({
      status: 400,
      data: { code: 'DOCUMENT_TYPE_INVALID', fieldErrors: { artifactType: expect.any(Array) } },
    });
    expect(value.sqlite.prepare('SELECT count(*) n FROM document').get()).toEqual({ n: 0 });
  });

  it('keeps the receipt type and the "Other" name as before', async () => {
    const { worker } = setup();
    const receipt = await uploadAs(worker, { documentKind: 'receipt' }, 'typed-receipt');
    expect(documentRow(receipt)).toMatchObject({
      artifact_type: 'receipt',
      artifact_classification: 'receipt',
      artifact_metadata_json: null,
    });
    const other = await uploadAs(
      worker,
      { documentKind: 'other', artifactType: 'Site photo set' },
      'other-type',
    );
    expect(documentRow(other)).toMatchObject({ artifact_type: 'Site photo set' });
  });
});

describe('re-typing an existing document', () => {
  it('lets the owner re-type a worker receipt into a dated service report, audited, bytes unchanged', async () => {
    const { owner, worker } = setup();
    const id = await uploadAs(worker, { documentKind: 'receipt' }, 'misfiled-report');
    const before = documentRow(id);
    const result = value.repository.reclassifyDocument(owner, {
      documentId: id,
      expectedVersion: before.version,
      kind: 'service_report',
      workDateFrom: '2026-12-03',
      reason: 'Uploaded as receipt by mistake',
    });
    expect(result).toEqual({ documentId: id, version: before.version + 1, changed: true });
    const after = documentRow(id);
    expect(after).toMatchObject({
      artifact_type: 'service_report',
      // The access classification is evidence: immutable after commit (migration 0019).
      artifact_classification: 'receipt',
      sha256: before.sha256,
      byte_length: before.byte_length,
      storage_key: before.storage_key,
      media_type: before.media_type,
      owner_id: before.owner_id,
    });
    expect(JSON.parse(after.artifact_metadata_json!)).toEqual({
      workDateFrom: '2026-12-03',
      workDateTo: '2026-12-03',
    });
    const audit = value.sqlite
      .prepare(
        "SELECT actor_id,action,entity_type,before_json,after_json,reason,metadata_json,occurred_at FROM audit_event WHERE entity_id=? AND action='owner.catalog.update'",
      )
      .all(id) as Array<Record<string, string>>;
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actor_id: owner.userId,
      entity_type: 'document',
      reason: 'Uploaded as receipt by mistake',
    });
    expect(audit[0]!.occurred_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(JSON.parse(audit[0]!.before_json!)).toEqual({
      artifactType: 'receipt',
      workDateFrom: null,
      workDateTo: null,
    });
    expect(JSON.parse(audit[0]!.after_json!)).toMatchObject({
      artifactType: 'service_report',
      workDateFrom: '2026-12-03',
      workDateTo: '2026-12-03',
    });
    expect(JSON.parse(audit[0]!.metadata_json!)).toMatchObject({ change: 'document.reclassify' });
  });

  it('lets the uploader re-type his own file but never a colleague’s', async () => {
    const { worker, colleague } = setup();
    const own = await uploadAs(worker, { documentKind: 'receipt' }, 'own-file');
    const theirs = await uploadAs(colleague, { documentKind: 'receipt' }, 'colleague-file');
    expect(
      value.repository.reclassifyDocument(worker, {
        documentId: own,
        expectedVersion: documentRow(own).version,
        kind: 'service_report',
        workDateFrom: '2026-12-04',
      }),
    ).toMatchObject({ changed: true });
    expect(() =>
      value.repository.reclassifyDocument(worker, {
        documentId: theirs,
        expectedVersion: documentRow(theirs).version,
        kind: 'service_report',
        workDateFrom: '2026-12-04',
      }),
    ).toThrow(V3AccessDeniedError);
    expect(documentRow(theirs).artifact_type).toBe('receipt');
    expect(() =>
      value.repository.reclassifyDocument(value.outsider, {
        documentId: own,
        expectedVersion: documentRow(own).version,
        kind: 'receipt',
      }),
    ).toThrow(V3AccessDeniedError);
    const facts = documentClassificationFacts(value.sqlite, worker, [own, theirs]);
    expect(facts.get(own)).toMatchObject({ canReclassify: true, workDateFrom: '2026-12-04' });
    expect(facts.get(theirs)).toMatchObject({ canReclassify: false });
  });

  it('refuses a stale form and workflow-owned evidence', async () => {
    const { owner, worker } = setup();
    const id = await uploadAs(worker, { documentKind: 'receipt' }, 'stale-form');
    expect(() =>
      value.repository.reclassifyDocument(owner, {
        documentId: id,
        expectedVersion: documentRow(id).version + 5,
        kind: 'service_report',
        workDateFrom: '2026-12-04',
      }),
    ).toThrow(/changed while the form was open/);
    const sheet = value.v3.reserveUpload(owner, {
      projectId: value.project.id,
      originalFilename: 'signed-week.pdf',
      artifactType: 'signed_timesheet',
      artifactMetadata: { workerId: 'b5-worker', weekStart: '2026-11-30' },
    });
    const bytes = pdf('signed-sheet');
    value.v3.finalizeUpload(owner, sheet.reservationId, {
      sha256: createHash('sha256').update(bytes).digest('hex'),
      mediaType: 'application/pdf',
      byteLength: bytes.length,
    });
    expect(() =>
      value.repository.reclassifyDocument(owner, {
        documentId: sheet.reservationId,
        expectedVersion: documentRow(sheet.reservationId).version,
        kind: 'service_report',
        workDateFrom: '2026-12-01',
      }),
    ).toThrow(V3ConflictError);
    expect(documentRow(sheet.reservationId).artifact_type).toBe('signed_timesheet');
  });

  it('warns before re-typing an expense receipt and keeps the expense link', async () => {
    const { owner, worker } = setup();
    act(worker);
    const expenseForm = new FormData();
    for (const [key, data] of Object.entries({
      projectId: value.project.id,
      spentOn: new Date().toISOString().slice(0, 10),
      vendor: 'Receipt vendor',
      category: 'meals',
      description: 'Linked receipt',
      currency: 'EUR',
      amount: '12.34',
      whoPaid: 'worker',
    }))
      expenseForm.set(key, data);
    expenseForm.set(
      'receipt',
      new File([pdf('linked-receipt')], 'Atendimento Qassim.pdf', { type: 'application/pdf' }),
    );
    expect(
      await expenseActions.createExpense({
        locals: {},
        params: { section: 'expenses' },
        request: new Request('http://localhost/app/expenses', { method: 'POST', body: expenseForm }),
      } as PortalActionEvent),
    ).toMatchObject({ success: true });
    const expense = value.sqlite.prepare('SELECT id,receipt_document_id FROM expense').get() as {
      id: string;
      receipt_document_id: string;
    };
    const id = expense.receipt_document_id;
    const version = documentRow(id).version;

    // The uploader cannot re-type a file an expense uses as its receipt.
    expect(() =>
      value.repository.reclassifyDocument(worker, {
        documentId: id,
        expectedVersion: version,
        kind: 'service_report',
        workDateFrom: '2026-12-04',
      }),
    ).toThrow(V3AccessDeniedError);
    expect(value.repository.documentClassification(owner, id)).toMatchObject({
      canReclassify: true,
      linkedExpenses: [{ id: expense.id }],
    });

    act(owner);
    const fields = {
      documentId: id,
      version: String(version),
      documentKind: 'service_report',
      workDateMode: 'day',
      workDateFrom: '2026-12-04',
    };
    const unconfirmed = await documentActions.reclassifyDocument(formEvent('documents', fields));
    expect(unconfirmed).toMatchObject({
      status: 409,
      data: { code: 'DOCUMENT_RECLASSIFY_CONFIRM_EXPENSE', actionName: 'reclassifyDocument' },
    });
    expect(documentRow(id).artifact_type).toBe('receipt');
    const confirmed = await documentActions.reclassifyDocument(
      formEvent('documents', { ...fields, confirmLinkedExpense: 'on' }),
    );
    expect(confirmed).toMatchObject({
      success: true,
      messageKey: 'action.documents.reclassified',
    });
    expect(documentRow(id).artifact_type).toBe('service_report');
    expect(
      value.sqlite.prepare('SELECT receipt_document_id FROM expense WHERE id=?').get(expense.id),
    ).toEqual({ receipt_document_id: id });
    const audit = value.sqlite
      .prepare("SELECT metadata_json FROM audit_event WHERE entity_id=? AND action='owner.catalog.update'")
      .get(id) as { metadata_json: string };
    expect(JSON.parse(audit.metadata_json)).toMatchObject({
      linkedExpenseIds: [expense.id],
      confirmedLinkedExpense: true,
    });
  });

  it('owner "Change type" links the uploader’s hours of those days and the form names the uploader', async () => {
    const { owner, worker, colleague } = setup();
    const workerHours = value.repository.createTimeEntry(worker, {
      projectId: value.project.id,
      workDate: '2026-08-20',
      category: 'regular',
      minutes: 480,
      summary: 'Uploader hours',
    });
    value.repository.createTimeEntry(colleague, {
      projectId: value.project.id,
      workDate: '2026-08-20',
      category: 'regular',
      minutes: 60,
      summary: 'Someone else',
    });
    const id = await uploadAs(worker, { documentKind: 'receipt' }, 'misfiled-report-hours');
    act(owner);
    const ownerView = documentClassificationFor({ ...value, principal: owner }, id);
    const uploaderName = (
      value.sqlite.prepare('SELECT name FROM user WHERE id=?').get(worker.userId) as { name: string }
    ).name;
    expect(ownerView).toMatchObject({ id, uploaderIsYou: false, uploaderName });
    expect(documentClassificationFor({ ...value, principal: worker }, id)).toMatchObject({
      uploaderIsYou: true,
    });
    const result = await documentActions.reclassifyDocument(
      formEvent('documents', {
        documentId: id,
        version: String(documentRow(id).version),
        documentKind: 'service_report',
        workDateMode: 'day',
        workDateFrom: '2026-08-20',
        linkTimeEntries: 'on',
      }),
    );
    expect(result).toMatchObject({ success: true });
    expect(JSON.parse(documentRow(id).artifact_metadata_json!)).toEqual({
      workDateFrom: '2026-08-20',
      workDateTo: '2026-08-20',
      timeEntryIds: workerHours.id,
    });
  });

  it('does not offer the action outside the Documents section', async () => {
    const { owner } = setup();
    act(owner);
    expect(
      await documentActions.reclassifyDocument(formEvent('expenses', { documentId: 'x' })),
    ).toMatchObject({ status: 404 });
  });
});

describe('service reports for invoice auto-attach', () => {
  it('lists a project’s current service reports with period, uploader and file facts', async () => {
    const { owner, worker, colleague } = setup();
    const early = await uploadAs(
      worker,
      { documentKind: 'service_report', workDateMode: 'day', workDateFrom: '2026-11-10' },
      'report-early',
    );
    const late = await uploadAs(
      colleague,
      {
        documentKind: 'service_report',
        workDateMode: 'period',
        workDateFrom: '2026-12-01',
        workDateTo: '2026-12-05',
      },
      'report-late',
    );
    await uploadAs(worker, { documentKind: 'receipt' }, 'not-a-report');

    const all = value.repository.listProjectServiceReports(owner, value.project.id);
    expect(all.map((report) => report.documentId)).toEqual([early, late]);
    const lateRow = documentRow(late);
    expect(all[1]).toMatchObject({
      documentId: late,
      projectId: value.project.id,
      sha256: lateRow.sha256,
      filename: 'Atendimento KHS.pdf',
      workDateFrom: '2026-12-01',
      workDateTo: '2026-12-05',
      dateSource: 'metadata',
      uploaderId: 'b5-colleague',
      uploaderName: 'b5-colleague',
      byteLength: lateRow.byte_length,
      mediaType: 'application/pdf',
      storageKey: lateRow.storage_key,
    });

    // Overlap with the billed period: 2026-12-04..2026-12-31 keeps only the December report.
    expect(
      value.repository
        .listProjectServiceReports(value.finance, value.project.id, {
          from: '2026-12-04',
          to: '2026-12-31',
        })
        .map((report) => report.documentId),
    ).toEqual([late]);
    expect(
      listServiceReportsForProject(value.sqlite, value.project.id, { to: '2026-11-30' }).map(
        (report) => report.documentId,
      ),
    ).toEqual([early]);

    // Archived reports are no longer attached.
    value.v3.archiveDocument(owner, early, 'Wrong file');
    expect(
      value.repository.listProjectServiceReports(owner, value.project.id).map((r) => r.documentId),
    ).toEqual([late]);

    expect(() => value.repository.listProjectServiceReports(worker, value.project.id)).toThrow();
  });

  it('falls back to the upload day for a service report stored without a period', () => {
    const { owner } = setup();
    const reservation = value.v3.reserveUpload(owner, {
      projectId: value.project.id,
      originalFilename: 'legacy-report.pdf',
      artifactType: 'service_report',
    });
    const bytes = pdf('legacy-report');
    value.v3.finalizeUpload(owner, reservation.reservationId, {
      sha256: createHash('sha256').update(bytes).digest('hex'),
      mediaType: 'application/pdf',
      byteLength: bytes.length,
    });
    const [report] = value.repository.listProjectServiceReports(owner, value.project.id);
    const uploaded = new Date().toISOString().slice(0, 10);
    expect(report).toMatchObject({
      documentId: reservation.reservationId,
      dateSource: 'uploaded',
      workDateFrom: uploaded,
      workDateTo: uploaded,
      uploaderId: owner.userId,
    });
  });
});

describe('re-typing guards', () => {
  it('refuses reserved "Other" names and turning a non-receipt into a receipt', async () => {
    const { owner, worker } = setup();
    const report = await uploadAs(
      worker,
      { documentKind: 'service_report', workDateFrom: '2026-12-02' },
      'guard-report',
    );
    for (const label of ['service_report', 'Signed timesheet', 'customer-signoff-evidence'])
      expect(() =>
        value.repository.reclassifyDocument(owner, {
          documentId: report,
          expectedVersion: documentRow(report).version,
          kind: 'other',
          otherLabel: label,
        }),
      ).toThrow(/reserved/);
    expect(() =>
      value.repository.reclassifyDocument(owner, {
        documentId: report,
        expectedVersion: documentRow(report).version,
        kind: 'receipt',
      }),
    ).toThrow(/typed as a receipt/);
    expect(documentRow(report).artifact_type).toBe('service_report');
    act(worker);
    const upload = await documentActions.uploadPrivateDocument(
      uploadEvent({ documentKind: 'other', artifactType: 'signed_timesheet' }, pdf('reserved')),
    );
    expect(upload).toMatchObject({ status: 400 });
  });

  it('keeps a re-typed receipt out of the unreferenced-receipt cleanup', async () => {
    const { owner, worker } = setup();
    const id = await uploadAs(worker, { documentKind: 'receipt' }, 'round-trip');
    value.repository.reclassifyDocument(owner, {
      documentId: id,
      expectedVersion: documentRow(id).version,
      kind: 'service_report',
      workDateFrom: '2026-12-02',
    });
    value.repository.reclassifyDocument(worker, {
      documentId: id,
      expectedVersion: documentRow(id).version,
      kind: 'receipt',
    });
    expect(documentRow(id).artifact_type).toBe('receipt');
    expect(value.repository.removeUnreferencedReceipt(worker, id)).toBeNull();
    expect(documentRow(id)).toBeTruthy();
  });
});
