import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AccessDeniedError,
  InvoiceEmailPairResendError,
  emailPreviewFingerprint,
  invoiceEmailPreview,
  listInvoiceAttachableDocuments,
  previewInvoiceEmail,
  previewInvoiceEmailPair,
  queueInvoiceEmail,
  queueInvoiceEmailPair,
  selectBilledDocumentCandidates,
  setAttachBilledDocuments,
  billedDocumentsSettings,
} from '@ja/database';
import { queueInvoiceEmailFromDialog } from '../../apps/portal/src/lib/server/invoice-email-form.ts';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * Owner decision 2026-12-08: every invoice e-mail includes, by default, the service reports of
 * what is billed (receipts already travel inside the PDF). The owner can untick. Sensitive files
 * are never ticked by default; nothing is sent on its own. KHS-like fixture: the worker billed
 * 08-10 November uploads his service report on 3 December (23 days after the period, before
 * the invoice is issued); the owner uploads a second copy.
 */
vi.setConfig({ testTimeout: 600_000 });
const fixtures: B5LifecycleSecurityFixture[] = [];
const restoreEnv: Array<() => void> = [];
afterEach(() => {
  for (const restore of restoreEnv.splice(0).reverse()) restore();
  fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture);
});

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const pdfBytes = (text: string) => Buffer.from(`%PDF-1.4\n${text}\n%%EOF`);

/** Run `change` with the triggers of `tables` removed (test-only shaping of issued rows). */
function withoutTriggers(f: B5LifecycleSecurityFixture, tables: string[], change: () => void) {
  const triggers = f.sqlite
    .prepare(
      `SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name IN (${tables.map(() => '?').join(',')})`,
    )
    .all(...tables) as Array<{ name: string; sql: string }>;
  for (const trigger of triggers) f.sqlite.exec(`DROP TRIGGER "${trigger.name}"`);
  try {
    change();
  } finally {
    for (const trigger of triggers) f.sqlite.exec(trigger.sql);
  }
}

function setup() {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const root = join(f.directory, 'documents');
  mkdirSync(root, { recursive: true });
  const previous = process.env.JA_DOCUMENT_ROOT;
  process.env.JA_DOCUMENT_ROOT = root;
  restoreEnv.push(() => {
    if (previous === undefined) delete process.env.JA_DOCUMENT_ROOT;
    else process.env.JA_DOCUMENT_ROOT = previous;
  });
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'billed-documents');
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'billed-documents');
  const project = f.project;
  f.v3.createClientLaborRate(finance, {
    projectId: project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 6000n,
    rateBasis: 'hourly',
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-11-01',
  });
  f.v3.createInternalCostRule(finance, {
    workerId: f.worker.userId,
    projectId: project.id,
    currency: 'EUR',
    hourlyRateMinor: 1500n,
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-11-01',
  });
  f.v3.createCompensationRule(finance, {
    workerId: f.worker.userId,
    projectId: project.id,
    currency: 'EUR',
    ruleType: 'Hourly',
    rateMinor: 2000n,
    overtimeMethod: 'NONE',
    travelMethod: 'BASE',
    effectiveFrom: '2026-11-01',
  });
  const entity = f.repository.createLegalEntity(owner, {
    code: 'KHSB',
    legalName: 'Billed documents issuer',
    currency: 'EUR',
    billingAddress: 'Test Street 1, Madrid',
    companyIdentifiers: 'ES-KHSB-TEST',
  });
  const revision = f.v3.createCanonicalLegalEntityRevision(finance, {
    legacyLegalEntityId: entity.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Billed documents issuer S.L.',
    taxIdentifier: 'ESB87654321',
    addressLine1: 'Test Street 1',
    locality: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR',
    timezone: 'Europe/Madrid',
    reason: 'Billed documents fixture',
    idempotencyKey: 'billed-documents:revision',
  });
  f.v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'Billed documents fixture',
    idempotencyKey: 'billed-documents:assignment',
  });
  const tax = f.repository.createTaxProfile(finance, {
    name: 'Zero tax',
    currency: 'EUR',
    effectiveFrom: '2026-01-01',
    components: [{ name: 'No tax', basisPoints: 0 }],
  });
  const rule = f.repository.createBillingRule(finance, {
    projectId: project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    includeExpenses: false,
    cadenceType: 'custom',
    taxProfileId: tax.id,
    currency: 'EUR',
    effectiveFrom: '2026-11-01',
  });
  f.repository.createInvoiceNumberPolicy(owner, {
    legalEntityId: entity.id,
    prefix: 'KHSB',
    digits: 6,
    effectiveFrom: '2026-01-01',
    accountantApprovedAt: '2026-01-01T00:00:00.000Z',
  });
  const timeIds: string[] = [];
  for (const date of ['2026-11-08', '2026-11-09', '2026-11-10']) {
    const row = f.repository.createTimeEntry(f.worker, {
      projectId: project.id,
      workDate: date,
      category: 'regular',
      minutes: 480,
      summary: `KHS Jedda ${date}`,
    });
    f.repository.submitTime(f.worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(finance, row.id, true);
    timeIds.push(row.id);
  }
  const draft = f.repository.createInvoiceDraft(finance, rule.id, '2026-11-08', '2026-11-10');
  f.repository.approveInvoiceDraft(finance, draft.id);
  f.repository.issueInvoice(finance, draft.id);
  const invoicePdf = pdfBytes('KHS hours invoice');
  mkdirSync(join(root, 'invoices'), { recursive: true });
  writeFileSync(join(root, 'invoices/khs-hours.pdf'), invoicePdf);
  f.v3.recordInvoicePdf(finance, draft.id, 'invoices/khs-hours.pdf', sha(invoicePdf), invoicePdf.length);
  const invoice = f.sqlite
    .prepare('SELECT invoice_number,issued_at FROM invoice WHERE id=?')
    .get(draft.id) as { invoice_number: string; issued_at: string };

  /** A committed project document with bytes on disk. */
  const doc = (
    filename: string,
    bytes: Buffer,
    options: {
      owner?: string;
      createdAt?: string;
      mediaType?: string;
      sensitive?: boolean;
      sensitivity?: string;
      classification?: string;
      artifactType?: string;
      metadata?: Record<string, string>;
      byteLength?: number;
    } = {},
  ) => {
    const id = randomUUID();
    const storageKey = `uploads/${id}`;
    mkdirSync(dirname(join(root, storageKey)), { recursive: true });
    writeFileSync(join(root, storageKey), bytes);
    const at = options.createdAt ?? '2026-12-03T20:16:58.937Z';
    f.sqlite
      .prepare(
        `INSERT INTO document(id,project_id,owner_id,sha256,media_type,byte_length,state,storage_key,
                              original_filename,safe_filename,sensitive,sensitivity,scan_status,artifact_type,
                              artifact_classification,classification_provenance,artifact_metadata_json,
                              created_at,updated_at)
         VALUES(?,?,?,?,?,?,'committed',?,?,?,?,?,'not_scanned',?,?,'native',?,?,?)`,
      )
      .run(
        id,
        project.id,
        options.owner ?? f.worker.userId,
        sha(bytes),
        options.mediaType ?? 'application/pdf',
        options.byteLength ?? bytes.length,
        storageKey,
        filename,
        filename.normalize('NFKD').replace(/[^\x20-\x7e]/gu, '_'),
        options.sensitive ? 1 : 0,
        options.sensitivity ?? 'internal',
        options.artifactType ?? 'receipt',
        options.classification ?? 'receipt',
        options.metadata ? JSON.stringify(options.metadata) : null,
        at,
        at,
      );
    return { id, bytes, storageKey };
  };

  /**
   * An expenses invoice of the same project and period (no own sources), issued with a PDF:
   * a copy of the hours invoice row shaped for the pair rule (test-only trigger bypass).
   */
  const expenseInvoice = () => {
    const id = randomUUID();
    const pdf = pdfBytes('KHS expenses invoice');
    writeFileSync(join(root, 'invoices/khs-expenses.pdf'), pdf);
    withoutTriggers(f, ['invoice'], () => {
      f.sqlite.exec('CREATE TEMP TABLE invoice_copy AS SELECT * FROM invoice WHERE 0');
      f.sqlite.prepare('INSERT INTO invoice_copy SELECT * FROM invoice WHERE id=?').run(draft.id);
      const columns = (
        f.sqlite.prepare("SELECT name FROM pragma_table_info('invoice')").all() as Array<{ name: string }>
      ).map((column) => column.name);
      const nullable = ['invoice_subject_hash', 'predecessor_subject_hash', 'sent_at', 'calculation_hash'].filter(
        (column) => columns.includes(column),
      );
      f.sqlite
        .prepare(
          `UPDATE invoice_copy SET id=?,invoice_number=?,stream_type='expense',pdf_storage_key=?,pdf_sha256=?,
                  pdf_byte_length=?${nullable.map((column) => `,${column}=NULL`).join('')}`,
        )
        .run(id, `${invoice.invoice_number}-E`, 'invoices/khs-expenses.pdf', sha(pdf), pdf.length);
      f.sqlite.exec('INSERT INTO invoice SELECT * FROM invoice_copy; DROP TABLE invoice_copy');
    });
    return { id, number: `${invoice.invoice_number}-E` };
  };

  return { f, root, owner, finance, project, rule, invoiceId: draft.id, invoice, invoicePdf, timeIds, doc, expenseInvoice };
}

const rowOf = (list: ReturnType<typeof listInvoiceAttachableDocuments>, id: string) =>
  list.documents.find((document) => document.id === id);

describe('billed documents ticked by default on invoice e-mails', () => {
  it('KHS: the billed worker report is ticked; owner copy, sensitive and out-of-window files are not', () => {
    const { f, owner, invoiceId, doc } = setup();
    // The worker's report, uploaded through the expense-receipt flow; the expense was then
    // rejected and hard-deleted, so it is no longer a receipt (23 days after period end).
    const jedda = doc('Atendimento J-A - KHS Jedda.pdf', pdfBytes('KHS Jedda report'));
    const ownerCopy = doc('Atendimento J-A - KHS Jedda.pdf', pdfBytes('KHS Jedda report, owner copy'), {
      owner: f.owner.userId,
      createdAt: '2026-12-04T10:00:00.000Z',
    });
    const sensitive = doc('Passport.pdf', pdfBytes('passport'), { sensitive: true, sensitivity: 'sensitive' });
    const beforePeriod = doc('Old.pdf', pdfBytes('old'), { createdAt: '2026-11-01T08:00:00.000Z' });
    const serviceReport = doc('Service report 9 Nov.pdf', pdfBytes('service report'), {
      artifactType: 'service_report',
      classification: 'standard',
      metadata: { workDateFrom: '2026-11-09', workDateTo: '2026-11-09' },
      createdAt: '2026-12-07T08:00:00.000Z',
    });
    const otherWork = doc('Service report October.pdf', pdfBytes('october'), {
      artifactType: 'service_report',
      classification: 'standard',
      metadata: { workDateFrom: '2026-10-01', workDateTo: '2026-10-02' },
      createdAt: '2026-11-09T08:00:00.000Z',
    });
    const plc = doc('backup.pdf', pdfBytes('plc'), { artifactType: 'plc_backup', classification: 'standard' });
    const heic = doc('photo.heic', Buffer.from('heic-bytes'), { mediaType: 'image/heic' });
    const late = doc('After issue.pdf', pdfBytes('late'), { createdAt: '2027-01-15T08:00:00.000Z' });

    const list = listInvoiceAttachableDocuments(f.sqlite, owner, invoiceId);
    expect(rowOf(list, jedda.id)).toMatchObject({
      defaultSelected: true,
      defaultReason: 'billed_worker_upload',
      defaultTier: 'C',
      selectable: true,
    });
    expect(rowOf(list, serviceReport.id)).toMatchObject({
      defaultSelected: true,
      defaultReason: 'service_report',
      defaultTier: 'B',
    });
    expect(rowOf(list, ownerCopy.id)).toMatchObject({ defaultSelected: false, defaultReason: 'not_billed_worker' });
    expect(rowOf(list, sensitive.id)).toMatchObject({ defaultSelected: false, defaultReason: 'sensitive' });
    expect(rowOf(list, beforePeriod.id)).toMatchObject({ defaultSelected: false, defaultReason: 'outside_period' });
    expect(rowOf(list, otherWork.id)).toMatchObject({ defaultSelected: false, defaultReason: 'outside_period' });
    expect(rowOf(list, plc.id)).toMatchObject({ defaultSelected: false, defaultReason: 'excluded_type' });
    expect(rowOf(list, heic.id)).toMatchObject({ defaultSelected: false, defaultReason: 'unsupported_type' });
    expect(rowOf(list, late.id)).toMatchObject({ defaultSelected: false, defaultReason: 'outside_period' });
    // Tier B first, then upload order.
    expect(list.defaultDocumentIds).toEqual([serviceReport.id, jedda.id]);
    expect(list.attachBilledDocuments).toBe(true);
  });

  it('a draft cuts off at now; a live expense receipt and a receipt in the PDF are never ticked', () => {
    const { f, owner, invoiceId, doc } = setup();
    const inPdf = doc('Hotel.pdf', pdfBytes('hotel receipt'));
    // document has UNIQUE(sha256, byte_length), so "the same bytes" means a snapshot item that
    // names another (e.g. replaced) document id with this file's sha256.
    const sameBytes = doc('Hotel copy.pdf', pdfBytes('hotel receipt copy'), { createdAt: '2026-12-02T08:00:00.000Z' });
    const report = doc('Report.pdf', pdfBytes('report'));
    withoutTriggers(f, ['invoice'], () => {
      const snapshot = JSON.parse(
        String(f.sqlite.prepare('SELECT snapshot_json FROM invoice WHERE id=?').get(invoiceId)?.snapshot_json),
      ) as Record<string, unknown>;
      snapshot.receiptsAppendix = {
        version: 1,
        included: true,
        printMissingNote: true,
        items: [
          {
            expenseId: 'e1',
            documentId: inPdf.id,
            sha256: sha(inPdf.bytes),
            byteLength: inPdf.bytes.length,
            mediaType: 'application/pdf',
            category: 'Hotel',
            spentOn: '2026-11-09',
            amountMinor: '100',
            currency: 'EUR',
            sensitive: false,
            included: true,
          },
          {
            expenseId: 'e2',
            documentId: randomUUID(),
            sha256: sha(sameBytes.bytes),
            byteLength: sameBytes.bytes.length,
            mediaType: 'application/pdf',
            category: 'Hotel',
            spentOn: '2026-11-09',
            amountMinor: '100',
            currency: 'EUR',
            sensitive: false,
            included: true,
          },
        ],
      };
      f.sqlite.prepare('UPDATE invoice SET snapshot_json=? WHERE id=?').run(JSON.stringify(snapshot), invoiceId);
    });
    const list = listInvoiceAttachableDocuments(f.sqlite, owner, invoiceId);
    expect(rowOf(list, inPdf.id)).toMatchObject({ defaultSelected: false, defaultReason: 'in_invoice_pdf' });
    // Same bytes under another id: excluded by sha256 too.
    expect(rowOf(list, sameBytes.id)).toMatchObject({ defaultSelected: false, defaultReason: 'in_invoice_pdf' });
    expect(list.receiptsSummary).toEqual({ count: 2, inPdf: true });
    expect(rowOf(list, report.id)?.defaultSelected).toBe(true);

    // A draft: T = now, so an upload "tomorrow" is outside the window.
    const selection = selectBilledDocumentCandidates(f.sqlite, invoiceId, { now: '2026-12-01T00:00:00.000Z' });
    expect(selection.candidates.find((row) => row.documentId === report.id)?.defaultIncluded).toBe(true);
    withoutTriggers(f, ['invoice'], () => {
      f.sqlite.prepare("UPDATE invoice SET state='draft',issued_at=NULL WHERE id=?").run(invoiceId);
    });
    const draftSelection = selectBilledDocumentCandidates(f.sqlite, invoiceId, { now: '2026-12-01T00:00:00.000Z' });
    expect(draftSelection.candidates.find((row) => row.documentId === report.id)).toMatchObject({
      defaultIncluded: false,
      defaultReason: 'outside_period',
    });
  });

  it('daily report attachments for a billed day are Tier B; for another day Tier D', () => {
    const { f, invoiceId, doc, project } = setup();
    const billedDay = doc('Daily 9 Nov.pdf', pdfBytes('daily 9'), { classification: 'standard', artifactType: 'report_attachment' });
    const otherDay = doc('Daily 20 Nov.pdf', pdfBytes('daily 20'), { classification: 'standard', artifactType: 'report_attachment' });
    const at = '2026-11-20T08:00:00.000Z';
    withoutTriggers(f, ['report_document_link', 'daily_report'], () => {
      for (const [reportId, date, documentId] of [
        ['dr-9', '2026-11-09', billedDay.id],
        ['dr-20', '2026-11-20', otherDay.id],
      ] as const) {
        f.sqlite
          .prepare(
            `INSERT INTO daily_report(id,project_id,worker_id,work_date,summary,approval_state,created_at,updated_at)
             VALUES(?,?,?,?,?,'approved',?,?)`,
          )
          .run(reportId, project.id, f.worker.userId, date, 'Daily', at, at);
        f.sqlite
          .prepare(
            `INSERT INTO report_document_link(id,report_type,report_id,document_id,project_id,attachment_kind,created_by,created_at)
             VALUES(?,'daily',?,?,?,'daily_attachment',?,?)`,
          )
          .run(randomUUID(), reportId, documentId, project.id, f.worker.userId, at);
      }
    });
    const { candidates } = selectBilledDocumentCandidates(f.sqlite, invoiceId);
    expect(candidates.find((row) => row.documentId === billedDay.id)).toMatchObject({
      tier: 'B',
      reason: 'daily_report',
      defaultIncluded: true,
    });
    expect(candidates.find((row) => row.documentId === otherDay.id)).toMatchObject({
      tier: 'D',
      defaultIncluded: false,
      defaultReason: 'not_billed_date',
    });
  });

  it('PLC backups of a billed technical report, admin uploaders and the project time zone window', () => {
    const { f, invoiceId, doc, project } = setup();
    withoutTriggers(f, ['project'], () => {
      f.sqlite.prepare("UPDATE project SET timezone='Asia/Riyadh' WHERE id=?").run(project.id);
    });
    // 07 Nov 22:30 UTC is 08 Nov 01:30 in Riyadh: inside a period that starts on 08 Nov.
    const earlyLocal = doc('Early.pdf', pdfBytes('early local'), { createdAt: '2026-11-07T22:30:00.000Z' });
    // 07 Nov 20:00 UTC is still 07 Nov (23:00) in Riyadh: outside.
    const dayBefore = doc('Day before.pdf', pdfBytes('day before'), { createdAt: '2026-11-07T20:00:00.000Z' });
    const technical = doc('Technical 9 Nov.pdf', pdfBytes('technical'), {
      classification: 'standard',
      artifactType: 'report_attachment',
    });
    const plcBackup = doc('PLC before.pdf', pdfBytes('plc before'), {
      classification: 'standard',
      artifactType: 'report_attachment',
    });
    const at = '2026-11-20T08:00:00.000Z';
    withoutTriggers(f, ['report_document_link', 'technical_report'], () => {
      f.sqlite
        .prepare(
          `INSERT INTO technical_report(id,project_id,author_id,system_name,change_summary,approval_state,
                                        created_at,updated_at,report_date)
           VALUES('tr-9',?,?,'Line 1','Change','approved',?,?,'2026-11-09')`,
        )
        .run(project.id, f.worker.userId, at, at);
      for (const [documentId, kind] of [
        [technical.id, 'technical_attachment'],
        [plcBackup.id, 'plc_backup_before'],
      ] as const)
        f.sqlite
          .prepare(
            `INSERT INTO report_document_link(id,report_type,report_id,document_id,project_id,attachment_kind,
                                              system_reference_snapshot,created_by,created_at)
             VALUES(?,'technical','tr-9',?,?,?,'PLC-1',?,?)`,
          )
          .run(randomUUID(), documentId, project.id, kind, f.worker.userId, at);
    });
    const byId = (id: string) =>
      selectBilledDocumentCandidates(f.sqlite, invoiceId).candidates.find((row) => row.documentId === id);
    expect(byId(technical.id)).toMatchObject({ tier: 'B', reason: 'technical_report', defaultIncluded: true });
    expect(byId(plcBackup.id)).toMatchObject({ tier: 'D', defaultIncluded: false, defaultReason: 'excluded_type' });
    expect(byId(earlyLocal.id)).toMatchObject({ tier: 'C', defaultIncluded: true });
    expect(byId(dayBefore.id)).toMatchObject({ tier: 'D', defaultReason: 'outside_period' });
    // An owner/finance uploader is never inferred as a billed report, even when billed.
    withoutTriggers(f, ['user'], () => {
      f.sqlite.prepare("UPDATE user SET role='finance_admin' WHERE id=?").run(f.worker.userId);
    });
    expect(byId(earlyLocal.id)).toMatchObject({ tier: 'D', defaultReason: 'not_billed_worker' });
  });

  it('a send without a file list attaches the defaults; an explicit empty list sends the PDF only', () => {
    const { f, owner, invoiceId, invoice, invoicePdf, doc } = setup();
    const jedda = doc('Atendimento J-A - KHS Jedda.pdf', pdfBytes('KHS Jedda report'));
    doc('Owner copy.pdf', pdfBytes('owner copy'), { owner: f.owner.userId });

    // Explicit empty list: byte-identical to the historical preview (pending rows still verify).
    const plain = previewInvoiceEmail(f.sqlite, owner, {
      invoiceId,
      recipient: 'client@example.test',
      documents: { documentIds: [] },
    });
    expect(plain.documents).toEqual([]);
    expect(plain.fingerprint).toBe(
      emailPreviewFingerprint(
        invoiceEmailPreview({
          invoiceNumber: invoice.invoice_number,
          recipient: 'client@example.test',
          pdfSha256: sha(invoicePdf),
          pdfByteLength: invoicePdf.length,
        }),
      ),
    );

    // No list: the dialog's default ticks.
    const preview = previewInvoiceEmail(f.sqlite, owner, { invoiceId, recipient: 'client@example.test' });
    expect(preview.documents.map((document) => document.documentId)).toEqual([jedda.id]);
    expect(preview.fingerprint).not.toBe(plain.fingerprint);
    const queued = queueInvoiceEmail(f.sqlite, owner, {
      invoiceId,
      recipient: 'client@example.test',
      emailConfirmed: true,
      emailFingerprint: preview.fingerprint,
    });
    const row = f.sqlite.prepare('SELECT payload_json FROM outbox_event WHERE id=?').get(queued.id) as {
      payload_json: string;
    };
    const payload = JSON.parse(row.payload_json) as { documents: Array<{ documentId: string; sha256: string }> };
    expect(payload.documents).toMatchObject([{ documentId: jedda.id, sha256: sha(jedda.bytes) }]);
    const audit = f.sqlite
      .prepare("SELECT details_json FROM audit_event WHERE action='invoice.send' AND entity_id=? ORDER BY rowid DESC LIMIT 1")
      .get(invoiceId) as { details_json: string };
    expect(JSON.parse(audit.details_json).attachmentOrigins).toEqual([
      {
        documentId: jedda.id,
        filename: 'Atendimento J-A - KHS Jedda.pdf',
        sha256: sha(jedda.bytes),
        origin: 'billed_auto',
        tier: 'C',
        reason: 'billed_worker_upload',
      },
    ]);
    // The preview fingerprint and a fingerprint for a different selection do not match.
    expect(() =>
      queueInvoiceEmail(f.sqlite, owner, {
        invoiceId,
        recipient: 'other@example.test',
        emailConfirmed: true,
        emailFingerprint: plain.fingerprint,
      }),
    ).toThrow();

    // The dialog form: `attachDocumentIds` present but empty = PDF only; absent = defaults.
    const dialogPlain = previewInvoiceEmail(f.sqlite, owner, {
      invoiceId,
      recipient: 'second@example.test',
      documents: { documentIds: [] },
    });
    queueInvoiceEmailFromDialog(f.sqlite, owner, invoiceId, {
      recipient: 'second@example.test',
      emailConfirmed: 'true',
      emailFingerprint: dialogPlain.fingerprint,
      attachDocumentIds: '',
      sensitiveConfirmedDocumentIds: '',
    });
    const dialogDefault = previewInvoiceEmail(f.sqlite, owner, { invoiceId, recipient: 'third@example.test' });
    queueInvoiceEmailFromDialog(f.sqlite, owner, invoiceId, {
      recipient: 'third@example.test',
      emailConfirmed: 'true',
      emailFingerprint: dialogDefault.fingerprint,
    });
    const byRecipient = Object.fromEntries(
      (
        f.sqlite
          .prepare("SELECT payload_json FROM outbox_event WHERE topic='invoice.email.requested' AND aggregate_id=?")
          .all(invoiceId) as Array<{ payload_json: string }>
      ).map((item) => {
        const value = JSON.parse(item.payload_json) as { recipient: string; documents?: unknown[] };
        return [value.recipient, value.documents?.length ?? 0];
      }),
    );
    expect(byRecipient).toEqual({ 'client@example.test': 1, 'second@example.test': 0, 'third@example.test': 1 });

    // Re-send of the same invoice: the previously sent report stays ticked (not "already sent").
    expect(rowOf(listInvoiceAttachableDocuments(f.sqlite, owner, invoiceId), jedda.id)).toMatchObject({
      defaultSelected: true,
    });
  });

  it('per-stream setting: off lists the same files with nothing ticked (audited)', () => {
    const { f, owner, project, invoiceId, rule, doc } = setup();
    const jedda = doc('Report.pdf', pdfBytes('report'));
    expect(billedDocumentsSettings(f.sqlite, project.id)).toEqual({ labor: true, expense: null });
    expect(setAttachBilledDocuments(f.sqlite, owner, { projectId: project.id, streamType: 'labor', attach: false })).toEqual({
      changed: true,
      attachBilledDocuments: false,
    });
    expect(
      JSON.parse(
        String(f.sqlite.prepare('SELECT invoice_preview_defaults_json j FROM billing_rule WHERE id=?').get(rule.id)?.j),
      ),
    ).toEqual({ attachBilledDocuments: false });
    const off = listInvoiceAttachableDocuments(f.sqlite, owner, invoiceId);
    expect(off.attachBilledDocuments).toBe(false);
    expect(rowOf(off, jedda.id)).toMatchObject({ defaultSelected: false, defaultReason: 'setting_off', defaultTier: 'C' });
    expect(off.defaultDocumentIds).toEqual([]);
    expect(
      f.sqlite
        .prepare("SELECT COUNT(*) n FROM audit_event WHERE action='billing_rule.update' AND entity_id=?")
        .get(rule.id),
    ).toMatchObject({ n: 1 });
    setAttachBilledDocuments(f.sqlite, owner, { projectId: project.id, streamType: 'labor', attach: true });
    expect(f.sqlite.prepare('SELECT invoice_preview_defaults_json j FROM billing_rule WHERE id=?').get(rule.id)).toMatchObject({
      j: null,
    });
    expect(listInvoiceAttachableDocuments(f.sqlite, owner, invoiceId).defaultDocumentIds).toEqual([jedda.id]);
    expect(() =>
      setAttachBilledDocuments(f.sqlite, f.worker, { projectId: project.id, streamType: 'labor', attach: false }),
    ).toThrow();
  });

  it('pair rule: the expenses invoice alone carries the sibling report; sent together only the hours invoice does', () => {
    const { f, owner, invoiceId, invoice, doc, expenseInvoice } = setup();
    const jedda = doc('Atendimento J-A - KHS Jedda.pdf', pdfBytes('KHS Jedda report'));
    const expense = expenseInvoice();

    // Sent alone (owner answer 1): the hours worker's report goes with the expenses invoice.
    expect(rowOf(listInvoiceAttachableDocuments(f.sqlite, owner, expense.id), jedda.id)).toMatchObject({
      defaultSelected: true,
      defaultReason: 'billed_worker_upload',
    });
    // Sent together: unticked on the expenses invoice, with the hours invoice number.
    expect(
      rowOf(listInvoiceAttachableDocuments(f.sqlite, owner, expense.id, { pairedInvoiceId: invoiceId }), jedda.id),
    ).toMatchObject({ defaultSelected: false, defaultReason: 'sent_with', defaultInvoiceNumber: invoice.invoice_number });

    const previews = previewInvoiceEmailPair(f.sqlite, owner, [expense.id, invoiceId]);
    expect(previews.map((preview) => preview.documents.map((document) => document.documentId))).toEqual([[], [jedda.id]]);
    queueInvoiceEmailPair(f.sqlite, owner, {
      emailConfirmed: true,
      invoices: previews.map((preview) => ({ invoiceId: preview.invoiceId, fingerprint: preview.fingerprint })),
    });
    const sent = f.sqlite
      .prepare("SELECT aggregate_id,payload_json FROM outbox_event WHERE topic='invoice.email.requested'")
      .all() as Array<{ aggregate_id: string; payload_json: string }>;
    const documentsOf = (id: string) =>
      sent
        .filter((row) => row.aggregate_id === id)
        .flatMap((row) => ((JSON.parse(row.payload_json) as { documents?: Array<{ documentId: string }> }).documents ?? []))
        .map((document) => document.documentId);
    expect(documentsOf(invoiceId).length).toBeGreaterThan(0);
    expect(new Set(documentsOf(invoiceId))).toEqual(new Set([jedda.id]));
    expect(documentsOf(expense.id)).toEqual([]);

    // Afterwards the expenses invoice alone no longer re-sends it: already sent with the hours invoice.
    expect(rowOf(listInvoiceAttachableDocuments(f.sqlite, owner, expense.id), jedda.id)).toMatchObject({
      defaultSelected: false,
      defaultReason: 'already_sent',
      defaultInvoiceNumber: invoice.invoice_number,
    });
  });

  it('pair send: an unclear earlier e-mail queues nothing for both; "Send again" (owner only) re-sends both', () => {
    const { f, owner, finance, invoiceId, expenseInvoice } = setup();
    const expense = expenseInvoice();
    const count = () =>
      (f.sqlite.prepare("SELECT COUNT(*) n FROM outbox_event WHERE topic='invoice.email.requested'").get() as { n: number }).n;
    const previews = previewInvoiceEmailPair(f.sqlite, owner, [expense.id, invoiceId]);
    const invoices = previews.map((preview) => ({ invoiceId: preview.invoiceId, fingerprint: preview.fingerprint }));
    const sent = queueInvoiceEmailPair(f.sqlite, owner, { emailConfirmed: true, invoices });
    const total = count();
    expect(total).toBeGreaterThanOrEqual(2);
    // Unchanged again: nothing new, every delivery flagged as reused (the review offers "Send again").
    const again = queueInvoiceEmailPair(f.sqlite, owner, { emailConfirmed: true, invoices });
    expect(again.flatMap((item) => item.deliveries).every((delivery) => delivery.reused === true)).toBe(true);
    expect(count()).toBe(total);
    // The hours e-mail's delivery became unclear: nothing is queued for either invoice.
    const hoursDelivery = sent.find((item) => item.invoiceId === invoiceId)!.deliveries[0]!;
    f.sqlite
      .prepare("UPDATE outbox_event SET failed_at=?,last_error='SMTP_DELIVERY_UNCERTAIN' WHERE id=?")
      .run(new Date().toISOString(), hoursDelivery.id);
    let refusal: unknown;
    try {
      queueInvoiceEmailPair(f.sqlite, owner, { emailConfirmed: true, invoices });
    } catch (caught) {
      refusal = caught;
    }
    expect(refusal).toBeInstanceOf(InvoiceEmailPairResendError);
    expect(refusal).toMatchObject({ code: 'INVOICE_EMAIL_PAIR_UNCLEAR', reason: 'unclear', reusedTo: [hoursDelivery.recipient] });
    expect(count()).toBe(total);
    // Finance may not send again after an unclear delivery; the owner may (one new row per address).
    expect(() =>
      queueInvoiceEmailPair(f.sqlite, finance, { emailConfirmed: true, invoices, resendNonce: 'p'.repeat(24) }),
    ).toThrow(new AccessDeniedError('Only the owner can send again after an unclear delivery.'));
    expect(count()).toBe(total);
    const resent = queueInvoiceEmailPair(f.sqlite, owner, { emailConfirmed: true, invoices, resendNonce: 'q'.repeat(24) });
    expect(resent.flatMap((item) => item.deliveries).every((delivery) => delivery.status === 'queued' && !delivery.reused)).toBe(true);
    expect(count()).toBe(total * 2);
  });

  it('pair send: an explicit choice wins for both e-mails (unticking all sends the PDFs only)', () => {
    const { f, owner, invoiceId, doc, expenseInvoice } = setup();
    const jedda = doc('Atendimento J-A - KHS Jedda.pdf', pdfBytes('KHS Jedda report'));
    const expense = expenseInvoice();
    const ids = [expense.id, invoiceId];
    // The dialog unticked the billed report: docsChosen with two empty lists.
    const none = previewInvoiceEmailPair(f.sqlite, owner, ids, [
      { documentIds: [], sensitiveConfirmedIds: [] },
      { documentIds: [], sensitiveConfirmedIds: [] },
    ]);
    expect(none.map((preview) => preview.documents.map((document) => document.documentId))).toEqual([[], []]);
    expect(none.every((preview) => !preview.body.includes('Also attached'))).toBe(true);
    // The fingerprint of the empty choice is not the default one (a stale dialog is refused).
    const defaults = previewInvoiceEmailPair(f.sqlite, owner, ids);
    expect(none[1]!.fingerprint).not.toBe(defaults[1]!.fingerprint);
    expect(() =>
      queueInvoiceEmailPair(f.sqlite, owner, {
        emailConfirmed: true,
        invoices: defaults.map((preview) => ({ invoiceId: preview.invoiceId, fingerprint: preview.fingerprint, documentIds: [] })),
      }),
    ).toThrow(/changed|confirm/i);
    expect(f.sqlite.prepare("SELECT COUNT(*) n FROM outbox_event WHERE topic='invoice.email.requested'").get()).toMatchObject({ n: 0 });
    queueInvoiceEmailPair(f.sqlite, owner, {
      emailConfirmed: true,
      invoices: none.map((preview) => ({ invoiceId: preview.invoiceId, fingerprint: preview.fingerprint, documentIds: [] })),
    });
    const rows = f.sqlite
      .prepare("SELECT aggregate_id,payload_json FROM outbox_event WHERE topic='invoice.email.requested'")
      .all() as Array<{ aggregate_id: string; payload_json: string }>;
    expect(rows.some((row) => row.aggregate_id === invoiceId)).toBe(true);
    expect(rows.some((row) => row.aggregate_id === expense.id)).toBe(true);
    expect(rows.every((row) => JSON.parse(row.payload_json).documents === undefined)).toBe(true);

    // Moving the report to the expenses invoice: honoured on that e-mail, the hours one goes alone.
    const moved = previewInvoiceEmailPair(f.sqlite, owner, ids, [
      { documentIds: [jedda.id], sensitiveConfirmedIds: [] },
      { documentIds: [], sensitiveConfirmedIds: [] },
    ]);
    expect(moved.map((preview) => preview.documents.map((document) => document.documentId))).toEqual([[jedda.id], []]);
    expect(moved[0]!.body).toContain('Also attached: 1 project file.');
    // One file on both invoices is refused.
    expect(() =>
      previewInvoiceEmailPair(f.sqlite, owner, ids, [
        { documentIds: [jedda.id], sensitiveConfirmedIds: [] },
        { documentIds: [jedda.id], sensitiveConfirmedIds: [] },
      ]),
    ).toThrow(/one of the two invoices/);
  });

  it('a void expense receipt is a report; a live one is not; excluded kinds and classifications never tick', () => {

    const { f, owner, project, invoiceId, doc } = setup();
    const expense = (receiptId: string, state: string) => {
      const id = randomUUID();
      const now = new Date().toISOString();
      f.sqlite
        .prepare(
          `INSERT INTO expense(id,project_id,worker_id,spent_on,category,currency,amount_minor,client_treatment,created_at,updated_at)
           VALUES(?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(id, project.id, f.worker.userId, '2026-11-09', 'hotel', 'EUR', 9000, 'reimbursable', now, now);
      withoutTriggers(f, ['expense'], () => {
        f.sqlite.prepare('UPDATE expense SET receipt_document_id=?,approval_state=? WHERE id=?').run(receiptId, state, id);
      });
    };
    // Izac's case: the report went up as a "receipt" and the expense was then discarded (void).
    const voidReceipt = doc('Erbil report.pdf', pdfBytes('erbil report'));
    expense(voidReceipt.id, 'void');
    const liveReceipt = doc('Taxi.pdf', pdfBytes('taxi'));
    expense(liveReceipt.id, 'submitted');
    const statement = doc('Statement.pdf', pdfBytes('statement'), { artifactType: 'worker_statement', classification: 'standard' });
    const finance = doc('Costs.pdf', pdfBytes('costs'), { artifactType: 'other', classification: 'finance' });
    const outsideWork = doc('Visit.pdf', pdfBytes('visit'), {
      artifactType: 'other',
      classification: 'standard',
      metadata: { workDate: '2026-11-20' },
      createdAt: '2026-11-09T08:00:00.000Z',
    });

    const list = listInvoiceAttachableDocuments(f.sqlite, owner, invoiceId);
    expect(rowOf(list, voidReceipt.id)).toMatchObject({
      defaultSelected: true,
      defaultTier: 'C',
      defaultReason: 'billed_worker_upload',
      sensitive: false,
    });
    expect(rowOf(list, liveReceipt.id)).toMatchObject({ defaultSelected: false });
    expect(rowOf(list, statement.id)).toMatchObject({ defaultSelected: false, defaultReason: 'excluded_type' });
    expect(rowOf(list, finance.id)).toMatchObject({ defaultSelected: false });
    // workDate outside [S, E] wins over an upload date inside the window.
    expect(rowOf(list, outsideWork.id)).toMatchObject({ defaultSelected: false, defaultReason: 'outside_period' });
    expect(list.defaultDocumentIds).toEqual([voidReceipt.id]);
  });

  it('a receipt re-typed as a service report is a report and ticked even while still an expense receipt', () => {
    // Owner decision 2026-12-09 (Izac): service reports uploaded as "receipt", one of them also
    // the receipt of an expense; Antonny changes the type to Service report with the work date.
    const { f, owner, project, invoiceId, doc } = setup();
    const unbilledExpense = (receiptId: string) => {
      const id = randomUUID();
      const now = new Date().toISOString();
      f.sqlite
        .prepare(
          `INSERT INTO expense(id,project_id,worker_id,spent_on,category,currency,amount_minor,client_treatment,created_at,updated_at)
           VALUES(?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(id, project.id, f.worker.userId, '2026-11-09', 'hotel', 'EUR', 9000, 'reimbursable', now, now);
      withoutTriggers(f, ['expense'], () => {
        f.sqlite
          .prepare("UPDATE expense SET receipt_document_id=?,approval_state='submitted',invoice_id=NULL WHERE id=?")
          .run(receiptId, id);
      });
    };
    const retyped = doc('Atendimento KHS 9 Nov.pdf', pdfBytes('izac service report 9 nov'));
    unbilledExpense(retyped.id);
    const plainReceipt = doc('Taxi.pdf', pdfBytes('taxi receipt'));
    unbilledExpense(plainReceipt.id);

    // Before the change of type: an internal-cost receipt (sensitive, never ticked).
    let list = listInvoiceAttachableDocuments(f.sqlite, owner, invoiceId);
    expect(rowOf(list, retyped.id)).toMatchObject({ group: 'receipt', sensitive: true, defaultSelected: false });

    // Documents -> Change type: Service report, work date 9 Nov (billed for this worker).
    // (Shaped directly here; the owner's change-type action is covered by its own tests.)
    const retype = (from: string) =>
      withoutTriggers(f, ['document'], () => {
        f.sqlite
          .prepare(
            "UPDATE document SET artifact_type='service_report',artifact_classification='standard',artifact_metadata_json=? WHERE id=?",
          )
          .run(JSON.stringify({ workDateFrom: from, workDateTo: from }), retyped.id);
      });
    retype('2026-11-09');
    list = listInvoiceAttachableDocuments(f.sqlite, owner, invoiceId);
    expect(rowOf(list, retyped.id)).toMatchObject({
      group: 'report',
      linkedToExpense: true,
      sensitive: false,
      selectable: true,
      defaultSelected: true,
      defaultTier: 'B',
      defaultReason: 'service_report',
    });
    // The other receipt of an unbilled expense keeps the internal-cost rule.
    expect(rowOf(list, plainReceipt.id)).toMatchObject({ group: 'receipt', sensitive: true, defaultSelected: false });
    expect(list.defaultDocumentIds).toEqual([retyped.id]);
    // A send without a file list attaches it, without a sensitive confirmation.
    const preview = previewInvoiceEmail(f.sqlite, owner, { invoiceId, recipient: 'client@example.test' });
    expect(preview.documents.map((document) => document.documentId)).toEqual([retyped.id]);

    // Work date outside the invoice: listed with the reports, not ticked.
    retype('2026-10-01');
    list = listInvoiceAttachableDocuments(f.sqlite, owner, invoiceId);
    expect(rowOf(list, retyped.id)).toMatchObject({ group: 'report', sensitive: false, defaultSelected: false });
  });

  it('a service report that is also a receipt inside the invoice PDF is not attached a second time', () => {
    const { f, owner, invoiceId, doc } = setup();
    const both = doc('Atendimento KHS 10 Nov.pdf', pdfBytes('service report and receipt'), {
      artifactType: 'service_report',
      classification: 'standard',
      metadata: { workDateFrom: '2026-11-10', workDateTo: '2026-11-10' },
    });
    withoutTriggers(f, ['invoice'], () => {
      const snapshot = JSON.parse(
        String(f.sqlite.prepare('SELECT snapshot_json FROM invoice WHERE id=?').get(invoiceId)?.snapshot_json),
      ) as Record<string, unknown>;
      snapshot.receiptsAppendix = {
        version: 1,
        included: true,
        printMissingNote: true,
        items: [
          {
            expenseId: 'e1',
            documentId: both.id,
            sha256: sha(both.bytes),
            byteLength: both.bytes.length,
            mediaType: 'application/pdf',
            category: 'Hotel',
            spentOn: '2026-11-10',
            amountMinor: '100',
            currency: 'EUR',
            sensitive: false,
            included: true,
          },
        ],
      };
      f.sqlite.prepare('UPDATE invoice SET snapshot_json=? WHERE id=?').run(JSON.stringify(snapshot), invoiceId);
    });
    const list = listInvoiceAttachableDocuments(f.sqlite, owner, invoiceId);
    // The PDF already carries it: shown with the reports, not ticked, cannot be chosen.
    expect(rowOf(list, both.id)).toMatchObject({
      group: 'report',
      alreadyInReceiptsAppendix: true,
      selectable: false,
      block: 'in_invoice_pdf',
      defaultSelected: false,
      defaultReason: 'in_invoice_pdf',
    });
    expect(list.defaultDocumentIds).toEqual([]);
    expect(previewInvoiceEmail(f.sqlite, owner, { invoiceId, recipient: 'client@example.test' }).documents).toEqual([]);
    expect(() =>
      previewInvoiceEmail(f.sqlite, owner, {
        invoiceId,
        recipient: 'client@example.test',
        documents: { documentIds: [both.id] },
      }),
    ).toThrow(/already in the invoice PDF/u);
  });

  it('already sent: another live invoice of the project counts, a void one does not', () => {
    const { f, owner, invoiceId, doc, expenseInvoice } = setup();
    const report = doc('Report.pdf', pdfBytes('report'));
    const other = expenseInvoice();
    const outbox = (aggregateId: string) =>
      withoutTriggers(f, ['outbox_event'], () => {
        const columns = new Set(
          (f.sqlite.prepare("SELECT name FROM pragma_table_info('outbox_event')").all() as Array<{ name: string }>).map(
            (column) => column.name,
          ),
        );
        const now = new Date().toISOString();
        const values: Record<string, unknown> = {
          id: randomUUID(),
          topic: 'invoice.email.requested',
          aggregate_id: aggregateId,
          payload_json: JSON.stringify({
            recipient: 'client@example.test',
            documents: [{ documentId: report.id, sha256: sha(report.bytes) }],
          }),
          status: 'accepted',
          attempts: 1,
          idempotency_key: randomUUID(),
          created_at: now,
          updated_at: now,
          available_at: now,
        };
        const keys = Object.keys(values).filter((key) => columns.has(key));
        f.sqlite
          .prepare(`INSERT INTO outbox_event(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`)
          .run(...(keys.map((key) => values[key]) as Array<string | number>));
      });
    outbox(other.id);
    withoutTriggers(f, ['invoice'], () => {
      f.sqlite.prepare("UPDATE invoice SET state='void' WHERE id=?").run(other.id);
    });
    expect(rowOf(listInvoiceAttachableDocuments(f.sqlite, owner, invoiceId), report.id)?.defaultSelected).toBe(true);
    withoutTriggers(f, ['invoice'], () => {
      f.sqlite.prepare("UPDATE invoice SET state='issued' WHERE id=?").run(other.id);
    });
    expect(rowOf(listInvoiceAttachableDocuments(f.sqlite, owner, invoiceId), report.id)).toMatchObject({
      defaultSelected: false,
      defaultReason: 'already_sent',
      defaultInvoiceNumber: other.number,
    });
  });

  it('the receipts second file goes with its invoice PDF on every path; never offered as a file', () => {
    const { f, root, owner, project, invoiceId, invoice, invoicePdf, doc, expenseInvoice } = setup();
    const jedda = doc('Atendimento J-A - KHS Jedda.pdf', pdfBytes('KHS Jedda report'));
    const expense = expenseInvoice();
    // Without a second file nothing changes (no extra attachment).
    expect(previewInvoiceEmail(f.sqlite, owner, { invoiceId, recipient: 'a@example.test' }).documents.map((d) => d.documentId)).toEqual([
      jedda.id,
    ]);
    // The row recordInvoiceReceiptsOverflowFromJob writes (its job fence is tested elsewhere).
    const second = pdfBytes('receipts second file');
    const overflowId = randomUUID();
    writeFileSync(join(root, `uploads/${overflowId}`), second);
    const at = new Date().toISOString();
    f.sqlite
      .prepare(
        `INSERT INTO document(id,project_id,owner_id,sha256,media_type,byte_length,state,storage_key,original_filename,
                              safe_filename,sensitive,sensitivity,scan_status,artifact_type,artifact_classification,
                              classification_provenance,artifact_metadata_json,created_at,updated_at)
         VALUES(?,?,?,?,'application/pdf',?,'committed',?,?,?,0,'internal','not_scanned','invoice_receipts_overflow',
                'finance','native',?,?,?)`,
      )
      .run(
        overflowId,
        project.id,
        f.owner.userId,
        sha(second),
        second.length,
        `uploads/${overflowId}`,
        `${invoice.invoice_number}-receipts.pdf`,
        `${invoice.invoice_number}-receipts.pdf`,
        JSON.stringify({ invoiceId, invoiceNumber: invoice.invoice_number, invoicePdfSha256: sha(invoicePdf) }),
        at,
        at,
      );

    // Not in the attach list, not a default tick, not a candidate.
    const list = listInvoiceAttachableDocuments(f.sqlite, owner, invoiceId);
    expect(rowOf(list, overflowId)).toBeUndefined();
    expect(list.defaultDocumentIds).toEqual([jedda.id]);
    expect(selectBilledDocumentCandidates(f.sqlite, invoiceId).candidates.some((c) => c.documentId === overflowId)).toBe(false);

    // Defaults: right after the invoice PDF, then the billed report.
    const preview = previewInvoiceEmail(f.sqlite, owner, { invoiceId, recipient: 'client@example.test' });
    expect(preview.documents.map((d) => d.documentId)).toEqual([overflowId, jedda.id]);
    expect(preview.attachments.map((a) => a.filename)).toEqual([
      `${invoice.invoice_number}.pdf`,
      `${invoice.invoice_number}-receipts.pdf`,
      'Atendimento J-A - KHS Jedda.pdf',
    ]);
    // The text counts only the chosen project file; the receipts file has its own sentence.
    expect(preview.body).toContain('Also attached: 1 project file.');
    expect(preview.body).not.toContain('2 project files');
    expect(preview.body).toContain('Receipts that did not fit in the invoice PDF are attached as a separate file.');
    // "Invoice PDF only" still carries the second file (it is part of the invoice).
    const pdfOnly = previewInvoiceEmail(f.sqlite, owner, {
      invoiceId,
      recipient: 'client@example.test',
      documents: { documentIds: [] },
    });
    expect(pdfOnly.documents.map((d) => d.documentId)).toEqual([overflowId]);
    expect(pdfOnly.body).not.toContain('Also attached');
    expect(pdfOnly.body).toBe(
      'Please find your J&A Automation invoice attached.\n\nReceipts that did not fit in the invoice PDF are attached as a separate file.',
    );

    // Posting the previewed ids back (as the pair queue does) does not freeze it twice.
    const echoed = previewInvoiceEmail(f.sqlite, owner, {
      invoiceId,
      recipient: 'client@example.test',
      documents: { documentIds: [overflowId, jedda.id] },
    });
    expect(echoed.fingerprint).toBe(preview.fingerprint);

    // Single-recipient queue: frozen in payload.documents with its origin; audited.
    const queued = queueInvoiceEmail(f.sqlite, owner, {
      invoiceId,
      recipient: 'client@example.test',
      emailConfirmed: true,
      emailFingerprint: preview.fingerprint,
    });
    const payload = JSON.parse(
      String((f.sqlite.prepare('SELECT payload_json FROM outbox_event WHERE id=?').get(queued.id) as { payload_json: string }).payload_json),
    ) as { documents: Array<Record<string, unknown>> };
    expect(payload.documents[0]).toMatchObject({
      documentId: overflowId,
      sha256: sha(second),
      byteLength: second.length,
      mediaType: 'application/pdf',
      origin: 'receipts_overflow',
    });
    const audit = f.sqlite
      .prepare("SELECT details_json FROM audit_event WHERE action='invoice.send' AND entity_id=? ORDER BY rowid DESC LIMIT 1")
      .get(invoiceId) as { details_json: string };
    expect(JSON.parse(audit.details_json).attachmentOrigins[0]).toMatchObject({ documentId: overflowId, origin: 'receipts_overflow' });

    // Pair (To/CC path): the hours invoice carries its second file; the expenses invoice has none.
    const previews = previewInvoiceEmailPair(f.sqlite, owner, [expense.id, invoiceId]);
    expect(previews.map((p) => p.documents.map((d) => d.documentId))).toEqual([[], [overflowId, jedda.id]]);
    queueInvoiceEmailPair(f.sqlite, owner, {
      emailConfirmed: true,
      invoices: previews.map((p) => ({ invoiceId: p.invoiceId, fingerprint: p.fingerprint })),
    });
    const pairRows = (
      f.sqlite
        .prepare("SELECT aggregate_id,payload_json FROM outbox_event WHERE topic='invoice.email.requested' AND id<>?")
        .all(queued.id) as Array<{ aggregate_id: string; payload_json: string }>
    ).map((row) => [row.aggregate_id, ((JSON.parse(row.payload_json).documents ?? []) as Array<{ documentId: string }>).map((d) => d.documentId)]);
    expect(pairRows.filter(([id]) => id === invoiceId).every(([, docs]) => (docs as string[]).includes(overflowId))).toBe(true);
    expect(pairRows.filter(([id]) => id === expense.id).every(([, docs]) => !(docs as string[]).includes(overflowId))).toBe(true);
    expect(pairRows.some(([id]) => id === invoiceId)).toBe(true);
  });

  it('the size budget unticks the last defaults', () => {
    const { f, owner, invoiceId, doc } = setup();
    const first = doc('First.pdf', pdfBytes('first'), { createdAt: '2026-11-09T08:00:00.000Z', byteLength: 9 * 1024 * 1024 });
    const second = doc('Second.pdf', pdfBytes('second'), { createdAt: '2026-11-10T08:00:00.000Z', byteLength: 9 * 1024 * 1024 });
    const { candidates } = selectBilledDocumentCandidates(f.sqlite, invoiceId);
    expect(candidates.find((row) => row.documentId === first.id)?.defaultIncluded).toBe(true);
    expect(candidates.find((row) => row.documentId === second.id)).toMatchObject({
      defaultIncluded: false,
      defaultReason: 'over_budget',
      note: { kind: 'over_budget' },
    });
    expect(listInvoiceAttachableDocuments(f.sqlite, owner, invoiceId).defaultDocumentIds).toEqual([first.id]);
  });
});
