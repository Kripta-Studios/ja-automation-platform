import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { dirname, join } from 'node:path';
import tls from 'node:tls';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AccessDeniedError,
  EMAIL_DOCUMENTS_MAX_BYTES,
  V3Repository,

  ValidationError,
  emailPreviewFingerprint,
  freezeEmailDocuments,
  invoiceEmailPreview,
  listAttachableDocuments,
  listInvoiceEmailHistory,
  previewInvoiceEmail,
  previewInvoiceEmailPair,
  listInvoiceEmailDeliveries,
  previewProjectDocumentsEmail,
  projectDocumentsSendForm,
  queueInvoiceEmail,

  queueInvoiceEmailToRecipients,
  queueProjectDocumentsEmail,
} from '@ja/database';
import {
  claimOutboxDelivery,
  markOutboxDelivered,
  parseSignedOutboxRequest,
  resolveMailDelivery,
  sendStalwartMail,
  type MailDelivery,
} from '../../apps/portal/src/lib/server/outbox-mail-delivery.ts';
import { queueInvoiceEmailFromDialog } from '../../apps/portal/src/lib/server/invoice-email-form.ts';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  seedB5User,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * Owner request 2026-12-08 ("send all attachments together with the invoice"): project files
 * travel as separate attachments of the invoice e-mail, or from Documents with an optional
 * invoice. Same rules as the download API, frozen by sha256, size-limited, audited, and the
 * sensitive ones need their own tick.
 */
// Each case issues a real invoice on a fresh database; the shared VPS can be slow.
vi.setConfig({ testTimeout: 180_000 });
const fixtures: B5LifecycleSecurityFixture[] = [];
const restoreEnv: Array<() => void> = [];
afterEach(() => {
  for (const restore of restoreEnv.splice(0).reverse()) restore();
  fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture);
});

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const pdfBytes = (text: string) => Buffer.from(`%PDF-1.4\n${text}\n%%EOF`);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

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
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'document-email');
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'document-email');
  seedB5User(f.sqlite, 'b5-auditor', 'auditor_read_only');
  const auditor = stepUpB5Principal(
    f.sqlite,
    { userId: 'b5-auditor', role: 'auditor_read_only', projectIds: new Set() },
    'document-email',
  );
  const project = f.repository.createProject(owner, {
    costCenterCode: 'QA-DOCUMENT-EMAIL-1',
    clientId: f.client.id,
    name: 'Qassim service',
    timezone: 'UTC',
    currency: 'EUR',
    billingModel: 'all_in',
    fixedPriceMinor: 10_000n,
  });
  const entity = f.repository.createLegalEntity(owner, {
    code: 'DOCM',
    legalName: 'Document email issuer',
    currency: 'EUR',
    billingAddress: 'Configured address',
    companyIdentifiers: 'Configured identifiers',
  });
  const revision = f.v3.createCanonicalLegalEntityRevision(finance, {
    legacyLegalEntityId: entity.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Document email issuer',
    taxIdentifier: 'ESDOCEMAIL001',
    addressLine1: 'Configured address',
    locality: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR',
    timezone: 'UTC',
    reason: 'Document email fixture authority',
    idempotencyKey: 'document-email:legal-entity-revision',
  });
  f.v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'Document email fixture authority',
    idempotencyKey: 'document-email:legal-entity-assignment',
  });
  f.repository.createInvoiceNumberPolicy(owner, {
    legalEntityId: entity.id,
    prefix: 'DOCM',
    digits: 6,
    effectiveFrom: '2026-01-01',
    accountantApprovedAt: '2026-01-01T00:00:00.000Z',
  });
  const tax = f.repository.createTaxProfile(finance, {
    name: 'No tax',
    currency: 'EUR',
    effectiveFrom: '2026-01-01',
    components: [{ name: 'No tax', basisPoints: 0 }],
  });
  const rule = f.repository.createBillingRule(finance, {
    projectId: project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    cadenceType: 'custom',
    taxProfileId: tax.id,
    currency: 'EUR',
    effectiveFrom: '2026-01-01',
  });
  const draft = f.repository.createInvoiceDraft(finance, rule.id, '2026-08-01', '2026-08-31');
  f.repository.approveInvoiceDraft(finance, draft.id);
  f.repository.issueInvoice(finance, draft.id);
  const invoicePdf = pdfBytes('Invoice for Qassim');
  mkdirSync(join(root, 'invoices'), { recursive: true });
  writeFileSync(join(root, 'invoices/doc-email.pdf'), invoicePdf);
  f.v3.recordInvoicePdf(finance, draft.id, 'invoices/doc-email.pdf', sha(invoicePdf), invoicePdf.length);
  const invoiceNumber = String(
    f.sqlite.prepare('SELECT invoice_number FROM invoice WHERE id=?').get(draft.id)?.invoice_number,
  );

  /** A stored project document (bytes on disk unless `byteLength` fakes a size). */
  const doc = (
    filename: string,
    bytes: Buffer,
    options: {
      projectId?: string;
      mediaType?: string;
      sensitive?: boolean;
      sensitivity?: string;
      classification?: string;
      artifactType?: string;
      state?: string;
      scanStatus?: string;
      byteLength?: number;
      owner?: string;
    } = {},
  ) => {
    const id = randomUUID();
    const storageKey = `uploads/${id}`;
    mkdirSync(dirname(join(root, storageKey)), { recursive: true });
    writeFileSync(join(root, storageKey), bytes);
    const now = new Date(Date.now() + fixtures.length).toISOString();
    f.sqlite
      .prepare(
        `INSERT INTO document(id,project_id,owner_id,sha256,media_type,byte_length,state,storage_key,
                              original_filename,safe_filename,sensitive,sensitivity,scan_status,artifact_type,
                              artifact_classification,classification_provenance,created_at,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'native',?,?)`,
      )
      .run(
        id,
        options.projectId ?? project.id,
        options.owner ?? f.worker.userId,
        sha(bytes),
        options.mediaType ?? 'application/pdf',
        options.byteLength ?? bytes.length,
        options.state ?? 'committed',
        storageKey,
        filename,
        filename.normalize('NFKD').replace(/[^\x20-\x7e]/gu, '_'),
        options.sensitive ? 1 : 0,
        options.sensitivity ?? 'internal',
        options.scanStatus ?? 'not_scanned',
        options.artifactType ?? 'receipt',
        options.classification ?? 'receipt',
        now,
        now,
      );
    return { id, bytes, storageKey };
  };
  return { f, root, owner, finance, auditor, project, invoiceId: draft.id, invoiceNumber, invoicePdf, doc };
}

const signed = (sqlite: B5LifecycleSecurityFixture['sqlite'], id: string) => {
  const row = sqlite.prepare('SELECT * FROM outbox_event WHERE id=?').get(id)!;
  sqlite.prepare('UPDATE outbox_event SET attempts=1 WHERE id=?').run(id);
  return parseSignedOutboxRequest(
    JSON.stringify({
      eventId: row.id,
      topic: row.topic,
      aggregateId: row.aggregate_id,
      idempotencyKey: row.idempotency_key,
      attempts: 1,
      payload: JSON.parse(String(row.payload_json)),
    }),
  );
};

/** A STARTTLS SMTP sink on 127.0.0.1:47xxx that keeps every accepted message. */
async function startSmtpSink(directory: string) {
  const keyPath = join(directory, 'sink-key.pem');
  const certificatePath = join(directory, 'sink-cert.pem');
  const generated = spawnSync(
    'openssl',
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyPath, '-out', certificatePath, '-subj', '/CN=localhost', '-days', '1'],
    { encoding: 'utf8' },
  );
  if (generated.status !== 0) throw new Error('Unable to create test TLS certificate');
  const secureContext = tls.createSecureContext({
    key: readFileSync(keyPath),
    cert: readFileSync(certificatePath),
  });
  const messages: string[][] = [];
  let maximumLine = 0;
  const server = net.createServer((plain) => {
    let data = false;
    let buffered = '';
    let current: string[] = [];
    const attach = (socket: net.Socket, secure: boolean) => {
      socket.setEncoding('utf8');
      const onData = (chunk: string | Buffer) => {
        buffered += chunk.toString();
        for (;;) {
          const newline = buffered.indexOf('\n');
          if (newline < 0) return;
          const line = buffered.slice(0, newline).replace(/\r$/u, '');
          buffered = buffered.slice(newline + 1);
          if (data) {
            if (line === '.') {
              data = false;
              messages.push(current);
              current = [];
              socket.write('250 2.0.0 queued\r\n');
            } else {
              maximumLine = Math.max(maximumLine, Buffer.byteLength(line));
              current.push(line.startsWith('..') ? line.slice(1) : line);
            }
            continue;
          }
          const command = line.toUpperCase();
          if (command.startsWith('EHLO '))
            socket.write(secure ? '250-localhost\r\n250 AUTH PLAIN\r\n' : '250-localhost\r\n250 STARTTLS\r\n');
          else if (command === 'STARTTLS')
            socket.write('220 ready\r\n', () => {
              socket.off('data', onData);
              buffered = '';
              attach(new tls.TLSSocket(socket, { isServer: true, secureContext }), true);
            });
          else if (command.startsWith('AUTH PLAIN ')) socket.write('235 ok\r\n');
          else if (command.startsWith('MAIL FROM:') || command.startsWith('RCPT TO:')) socket.write('250 ok\r\n');
          else if (command === 'DATA') {
            data = true;
            socket.write('354 go\r\n');
          } else if (command === 'QUIT') socket.end('221 bye\r\n');
          else socket.write('500 unsupported\r\n');
        }
      };
      socket.on('data', onData);
    };
    plain.write('220 localhost sink\r\n');
    attach(plain, false);
  });
  let port = 0;
  for (let attempt = 0; attempt < 20 && !port; attempt += 1) {
    const candidate = 47_000 + Math.floor(Math.random() * 1000);
    port = await new Promise<number>((resolve) => {
      server.once('error', () => resolve(0));
      server.listen(candidate, '127.0.0.1', () => resolve(candidate));
    });
  }
  if (!port) throw new Error('No free 47xxx port for the SMTP sink');
  return {
    port,
    messages: () => messages.map((lines) => lines.join('\r\n')),
    maximumLine: () => maximumLine,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const send = (delivery: MailDelivery, port: number) =>
  sendStalwartMail(delivery, {
    smtpUrl: `smtp://127.0.0.1:${port}`,
    username: 'no-reply@j-aautomation.com',
    password: 'test-only-password-with-adequate-length',
    rejectUnauthorized: false,
  });

/** Split a raw multipart message into parts with unfolded headers and decoded bodies. */
function mimeParts(raw: string) {
  const boundary = /boundary="([^"]+)"/u.exec(raw)?.[1];
  if (!boundary) return [];
  return raw
    .split(`--${boundary}`)
    .slice(1, -1)
    .map((part) => {
      const [head = '', ...rest] = part.replace(/^\r\n/u, '').split('\r\n\r\n');
      const headers = head.replace(/\r\n[ \t]+/gu, ' ');
      const body = rest.join('\r\n\r\n').trim();
      return {
        headers,
        contentType: /^Content-Type: ([^;\r\n]+)/imu.exec(headers)?.[1] ?? '',
        filenameStar: /filename\*=UTF-8''([^;\r\n]+)/u.exec(headers)?.[1] ?? null,
        filenameStarParts: [...headers.matchAll(/filename\*\d+\*=(?:UTF-8'')?([^;\r\n]+)/gu)].map((m) => m[1]).join(''),
        content: Buffer.from(body.replace(/\r\n/gu, ''), 'base64'),
      };
    });
}

describe('project files sent by e-mail', () => {
  it('lists only files the download rules allow, with why a file cannot be chosen', () => {
    const { f, owner, finance, auditor, project, invoiceId, doc } = setup();
    const report = doc('Atendimento Qassim - Saúde Arábia.pdf', pdfBytes('report 1'), {
      artifactType: 'service_report',
      classification: 'standard',
    });
    const sensitive = doc('Passport.png', PNG, { mediaType: 'image/png', classification: 'identity' });
    const zip = doc('backup.zip', Buffer.from([0x50, 0x4b, 3, 4, 0]), { mediaType: 'application/zip', classification: 'standard' });
    const rejected = doc('rejected.pdf', pdfBytes('rejected'), { scanStatus: 'rejected' });
    const archived = doc('archived.pdf', pdfBytes('archived'));
    f.sqlite.prepare('UPDATE document SET archived_at=? WHERE id=?').run(new Date().toISOString(), archived.id);
    const temporary = doc('temporary.pdf', pdfBytes('temporary'), { state: 'temporary' });
    const foreign = doc('other-project.pdf', pdfBytes('foreign'), { projectId: f.project.id });

    const listed = listAttachableDocuments(f.sqlite, owner, { invoiceId });
    expect(listed.projectId).toBe(project.id);
    expect(listed.limits).toEqual({ maxCount: 20, maxBytes: 15 * 1024 * 1024, messageMaxBytes: 18 * 1024 * 1024 });
    const byId = new Map(listed.documents.map((item) => [item.id, item]));
    expect(byId.get(report.id)).toMatchObject({
      filename: 'Atendimento Qassim - Saúde Arábia.pdf',
      group: 'report',
      sensitive: false,
      selectable: true,
      block: null,
      alreadyInReceiptsAppendix: false,
      uploaderId: f.worker.userId,
    });
    expect(byId.get(sensitive.id)).toMatchObject({ sensitive: true, selectable: true, group: 'receipt' });
    expect(byId.get(zip.id)).toMatchObject({ selectable: false, block: 'unsupported_type' });
    expect(byId.get(rejected.id)).toMatchObject({ selectable: false, block: 'unavailable' });
    for (const hidden of [archived, temporary, foreign]) expect(byId.has(hidden.id)).toBe(false);
    expect(listAttachableDocuments(f.sqlite, finance, { projectId: project.id }).documents.length).toBe(
      listed.documents.length,
    );
    // Project managers, workers and auditors cannot email files.
    for (const principal of [f.manager, f.worker, auditor])
      expect(() => listAttachableDocuments(f.sqlite, principal, { projectId: project.id })).toThrow(
        AccessDeniedError,
      );
    // Without a live session nothing is listed.
    expect(() =>
      listAttachableDocuments(f.sqlite, { ...owner, sessionId: undefined }, { projectId: project.id }),
    ).toThrow(/session/);
  });

  it('marks receipts already inside the invoice PDF and never attaches them again', () => {
    const { f, owner, invoiceId, project, doc } = setup();
    const inPdf = doc('hotel.pdf', pdfBytes('hotel'));
    // Freeze the receipt in the issued snapshot's receipts appendix (test-only trigger bypass).
    const triggers = f.sqlite
      .prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name='invoice'")
      .all() as Array<{ name: string; sql: string }>;
    for (const trigger of triggers) f.sqlite.exec(`DROP TRIGGER "${trigger.name}"`);
    const snapshot = JSON.parse(
      String(f.sqlite.prepare('SELECT snapshot_json FROM invoice WHERE id=?').get(invoiceId)?.snapshot_json),
    ) as Record<string, unknown>;
    snapshot.receiptsAppendix = {
      version: 1,
      included: true,
      printMissingNote: true,
      items: [{ expenseId: 'e1', documentId: inPdf.id, sha256: sha(inPdf.bytes), byteLength: inPdf.bytes.length, mediaType: 'application/pdf', category: 'Hotel', spentOn: '2026-08-02', amountMinor: '100', currency: 'EUR', sensitive: false, included: true }],
    };
    f.sqlite.prepare('UPDATE invoice SET snapshot_json=? WHERE id=?').run(JSON.stringify(snapshot), invoiceId);
    for (const trigger of triggers) f.sqlite.exec(trigger.sql);

    const item = listAttachableDocuments(f.sqlite, owner, { invoiceId }).documents.find((row) => row.id === inPdf.id);
    expect(item).toMatchObject({ alreadyInReceiptsAppendix: true, selectable: false, block: 'in_invoice_pdf' });
    // Without the invoice the same receipt can be sent from Documents.
    expect(
      listAttachableDocuments(f.sqlite, owner, { projectId: project.id }).documents.find((row) => row.id === inPdf.id)
        ?.selectable,
    ).toBe(true);
    expect(() =>
      previewInvoiceEmail(f.sqlite, owner, {
        invoiceId,
        recipient: 'client@example.test',
        documents: { documentIds: [inPdf.id] },
      }),
    ).toThrow(/already in the invoice PDF/);
  });

  it('refuses foreign, archived, unavailable, duplicate, unconfirmed sensitive and oversized files', () => {
    const { f, owner, project, doc } = setup();
    const ok = doc('report.pdf', pdfBytes('ok'));
    const foreign = doc('foreign.pdf', pdfBytes('foreign'), { projectId: f.project.id });
    const archived = doc('archived.pdf', pdfBytes('archived'));
    f.sqlite.prepare('UPDATE document SET archived_at=? WHERE id=?').run(new Date().toISOString(), archived.id);
    const rejected = doc('rejected.pdf', pdfBytes('rejected'), { scanStatus: 'rejected' });
    const zip = doc('backup.zip', Buffer.from([0x50, 0x4b, 3, 4, 0]), { mediaType: 'application/zip' });
    const hr = doc('contract.pdf', pdfBytes('hr'), { classification: 'hr' });
    const customerPrivate = doc('drawing.pdf', pdfBytes('private'), { sensitivity: 'customer_private' });
    const freeze = (documentIds: string[], extra: Record<string, unknown> = {}) =>
      freezeEmailDocuments(f.sqlite, owner, { projectId: project.id, documentIds, ...extra });

    expect(() => freeze([foreign.id])).toThrow(/this project only/);
    expect(() => freeze([archived.id])).toThrow(/no longer available/);
    expect(() => freeze([rejected.id])).toThrow(/no longer available/);
    expect(() => freeze([zip.id])).toThrow(/cannot be sent by email/);
    expect(() => freeze([ok.id, ok.id])).toThrow(/chosen twice/);
    expect(() => freeze(['not a valid id!'])).toThrow(ValidationError);
    expect(() => freeze([hr.id])).toThrow(/Confirm each sensitive file/);
    expect(() => freeze([customerPrivate.id])).toThrow(/Confirm each sensitive file/);
    expect(freeze([hr.id, customerPrivate.id], { sensitiveConfirmedIds: [hr.id, customerPrivate.id] })).toMatchObject([
      { documentId: hr.id, sensitive: true, sensitiveConfirmed: true },
      { documentId: customerPrivate.id, sensitive: true, sensitiveConfirmed: true },
    ]);
    // A worker may download its own receipt, but never email it.
    expect(() =>
      freezeEmailDocuments(f.sqlite, f.worker, { projectId: project.id, documentIds: [ok.id] }),
    ).toThrow(AccessDeniedError);
    // Count and size limits (sizes are checked before any byte is read).
    const many = Array.from({ length: 21 }, (_, index) => doc(`r${index}.pdf`, pdfBytes(`r${index}`)).id);
    expect(() => freeze(many)).toThrow(/at most 20 files/);
    const big = doc('big.pdf', pdfBytes('big'), { byteLength: EMAIL_DOCUMENTS_MAX_BYTES - 10 });
    const big2 = doc('big2.pdf', pdfBytes('big2'), { byteLength: 1024 });
    expect(() => freeze([big.id, big2.id])).toThrow(/Keep them under 15 MB/);
    const medium = doc('medium.pdf', pdfBytes('medium'), { byteLength: 14 * 1024 * 1024 });
    expect(() => freeze([medium.id], { otherAttachmentBytes: 5 * 1024 * 1024 })).toThrow(
      /invoice PDF and the files are too large/,
    );
    // The bytes on disk must still be the frozen ones.
    writeFileSync(join(process.env.JA_DOCUMENT_ROOT!, ok.storageKey), pdfBytes('swapped!!'));
    expect(() => freeze([ok.id])).toThrow(/integrity/);
  });

  it('sends the invoice with chosen files: frozen, fingerprinted, audited and built into MIME', async () => {
    const { f, owner, project, invoiceId, invoiceNumber, invoicePdf, doc } = setup();
    const report = doc('Atendimento Qassim - Saúde Arábia.pdf', pdfBytes('service report'), {
      artifactType: 'service_report',
      classification: 'standard',
    });
    const photo = doc('Photo.png', PNG, { mediaType: 'image/png', sensitive: true, sensitivity: 'sensitive' });
    const plain = previewInvoiceEmail(f.sqlite, owner, { invoiceId, recipient: 'client@example.test' });
    // Without files the preview (and so every fingerprint queued before this feature) is unchanged.
    expect(plain.fingerprint).toBe(
      emailPreviewFingerprint(
        invoiceEmailPreview({
          invoiceNumber,
          recipient: 'client@example.test',
          pdfSha256: sha(invoicePdf),
          pdfByteLength: invoicePdf.length,
        }),
      ),
    );
    const documents = { documentIds: [report.id, photo.id], sensitiveConfirmedIds: [photo.id] };
    expect(() =>
      previewInvoiceEmail(f.sqlite, owner, {
        invoiceId,
        to: ['client@example.test'],
        documents: { documentIds: [report.id, photo.id] },
      }),
    ).toThrow(/sensitive/);
    const preview = previewInvoiceEmail(f.sqlite, owner, {
      invoiceId,
      to: ['client@example.test'],
      cc: ['site@example.test'],
      documents,
    });
    expect(preview.attachments.map((item) => item.filename)).toEqual([
      `${invoiceNumber}.pdf`,
      'Atendimento Qassim - Saúde Arábia.pdf',
      'Photo.png',
    ]);
    expect(preview.body).toContain('Also attached: 2 project files.');
    expect(preview.fingerprint).not.toBe(plain.fingerprint);
    // A stale fingerprint (other selection) is refused; nothing is queued.
    expect(() =>
      queueInvoiceEmailToRecipients(f.sqlite, owner, {
        invoiceId,
        to: ['client@example.test'],
        cc: ['site@example.test'],
        documents: { documentIds: [report.id] },
        emailConfirmed: true,
        emailFingerprint: preview.fingerprint,
      }),
    ).toThrow(/changed after it was previewed/);
    expect(f.sqlite.prepare('SELECT count(*) n FROM outbox_event').get()?.n).toBe(0);

    // The portal form path (one hidden field each, comma separated), as EmailConfirmDialog posts it.
    const queued = queueInvoiceEmailFromDialog(f.sqlite, owner, invoiceId, {
      to: 'client@example.test',
      cc: 'site@example.test',
      attachDocumentIds: `${report.id},${photo.id}`,
      sensitiveConfirmedDocumentIds: photo.id,
      emailConfirmed: 'true',
      emailFingerprint: preview.fingerprint,
    });
    expect(queued.status).toBe('queued');
    const rows = f.sqlite
      .prepare("SELECT id,payload_json FROM outbox_event WHERE topic='invoice.email.requested' ORDER BY created_at,id")
      .all() as Array<{ id: string; payload_json: string }>;
    expect(rows).toHaveLength(2);
    const payload = JSON.parse(rows[0]!.payload_json);
    expect(payload).toMatchObject({
      projectId: project.id,
      documents: [
        { documentId: report.id, sha256: sha(report.bytes), byteLength: report.bytes.length, sensitiveConfirmed: false },
        { documentId: photo.id, sha256: sha(PNG), mediaType: 'image/png', sensitive: true, sensitiveConfirmed: true },
      ],
    });
    // Audit: who sent which files to whom.
    const sends = f.sqlite
      .prepare("SELECT details_json FROM audit_event WHERE action='invoice.send' AND entity_id=?")
      .all(invoiceId)
      .map((row) => JSON.parse(String((row as { details_json?: string }).details_json ?? '{}')));
    expect(sends).toHaveLength(2);
    expect(sends[0].documents.map((item: { documentId: string }) => item.documentId)).toEqual([report.id, photo.id]);
    const access = f.sqlite
      .prepare("SELECT entity_id,details_json,actor_id FROM audit_event WHERE action='artifact.access' AND entity_type='document'")
      .all() as Array<{ entity_id: string; details_json: string; actor_id: string }>;
    expect(access.map((row) => row.entity_id).sort()).toEqual([report.id, photo.id].sort());
    const photoAudit = JSON.parse(access.find((row) => row.entity_id === photo.id)!.details_json);
    expect(photoAudit).toMatchObject({
      accessMethod: 'email',
      invoiceId,
      sha256: sha(PNG),
      sensitive: true,
      sensitiveConfirmed: true,
      recipients: { to: ['client@example.test'], cc: ['site@example.test'] },
    });
    expect(photoAudit.outboxEventIds.sort()).toEqual(rows.map((row) => row.id).sort());
    expect(
      f.sqlite.prepare("SELECT count(*) n FROM document_access_event WHERE action='email_queued'").get()?.n,
    ).toBe(2);
    // Sending again is idempotent and audits nothing new.
    queueInvoiceEmailToRecipients(f.sqlite, owner, {
      invoiceId,
      to: ['client@example.test'],
      cc: ['site@example.test'],
      documents,
      emailConfirmed: true,
      emailFingerprint: preview.fingerprint,
    });
    expect(f.sqlite.prepare("SELECT count(*) n FROM audit_event WHERE action='artifact.access'").get()?.n).toBe(2);
    expect(listInvoiceEmailHistory(f.sqlite, owner, invoiceId)[0]?.attachments.map((item) => item.filename)).toEqual([
      `${invoiceNumber}.pdf`,
      'Atendimento Qassim - Saúde Arábia.pdf',
      'Photo.png',
    ]);

    // Mail worker: rebuilds the same preview from the database and reads the frozen bytes.
    const request = signed(f.sqlite, rows[0]!.id);
    const delivery = resolveMailDelivery(f.sqlite, request, undefined, { documentRoot: process.env.JA_DOCUMENT_ROOT });
    if (delivery === 'already-delivered') throw new Error('unexpected');
    expect(delivery.attachments?.map((item) => [item.filename, item.mediaType])).toEqual([
      [`${invoiceNumber}.pdf`, 'application/pdf'],
      ['Atendimento Qassim - Saúde Arábia.pdf', 'application/pdf'],
      ['Photo.png', 'image/png'],
    ]);
    const sink = await startSmtpSink(f.directory);
    try {
      await send(delivery, sink.port);
      const [raw] = sink.messages();
      expect(sink.maximumLine()).toBeLessThanOrEqual(998);
      const parts = mimeParts(raw!);
      expect(parts.map((part) => part.contentType)).toEqual(['text/plain', 'application/pdf', 'application/pdf', 'image/png']);
      expect(parts[1]!.content.equals(invoicePdf)).toBe(true);
      expect(parts[2]!.content.equals(report.bytes)).toBe(true);
      expect(parts[3]!.content.equals(PNG)).toBe(true);
      expect(parts[2]!.headers).toContain('filename="Atendimento Qassim - Saude Arabia.pdf"');
      expect(decodeURIComponent(parts[2]!.filenameStar!)).toBe('Atendimento Qassim - Saúde Arábia.pdf');
    } finally {
      await sink.close();
    }
    // Any change after queueing stops the e-mail before SMTP.
    writeFileSync(join(process.env.JA_DOCUMENT_ROOT!, report.storageKey), pdfBytes('service rep0rt'));
    expect(() => resolveMailDelivery(f.sqlite, request, undefined, { documentRoot: process.env.JA_DOCUMENT_ROOT })).toThrow(
      /integrity/,
    );
    writeFileSync(join(process.env.JA_DOCUMENT_ROOT!, report.storageKey), report.bytes);
    f.sqlite.prepare('UPDATE document SET archived_at=? WHERE id=?').run(new Date().toISOString(), photo.id);
    expect(() => resolveMailDelivery(f.sqlite, request, undefined, { documentRoot: process.env.JA_DOCUMENT_ROOT })).toThrow(
      /unavailable/,
    );
    f.sqlite.prepare('UPDATE document SET archived_at=NULL WHERE id=?').run(photo.id);
    f.sqlite.prepare("UPDATE outbox_event SET payload_json=json_set(payload_json,'$.documents[1].sensitiveConfirmed',json('false'),'$.documents[1].sensitive',json('false')) WHERE id=?").run(rows[0]!.id);
    expect(() => resolveMailDelivery(f.sqlite, request, undefined, { documentRoot: process.env.JA_DOCUMENT_ROOT })).toThrow();
  });

  it('keeps hours/expenses pair sends and single-recipient sends working with files', () => {
    const { f, owner, invoiceId, doc } = setup();
    const report = doc('report.pdf', pdfBytes('pair report'));
    const preview = previewInvoiceEmail(f.sqlite, owner, {
      invoiceId,
      recipient: 'client@example.test',
      documents: { documentIds: [report.id] },
    });
    const queued = queueInvoiceEmail(f.sqlite, owner, {
      invoiceId,
      recipient: 'client@example.test',
      documents: { documentIds: [report.id] },
      emailConfirmed: true,
      emailFingerprint: preview.fingerprint,
    });
    expect(queued.status).toBe('queued');
    expect(JSON.parse(String(f.sqlite.prepare('SELECT payload_json FROM outbox_event WHERE id=?').get(queued.id)?.payload_json)).documents).toHaveLength(1);
    // A file can travel with one of the two companion invoices only.
    expect(() =>
      previewInvoiceEmailPair(f.sqlite, owner, [invoiceId, 'other'], [
        { documentIds: [report.id] },
        { documentIds: [report.id] },
      ]),
    ).toThrow(/one of the two invoices/);
  });

  it('sends chosen files from Documents to chosen people, with an optional invoice', async () => {
    const { f, owner, finance, project, invoiceId, invoiceNumber, invoicePdf, doc } = setup();
    const report = doc('Relatório técnico.pdf', pdfBytes('technical'), { artifactType: 'service_report' });
    const notes = doc('notes.txt', Buffer.from('Visit notes: all good.\n'), { mediaType: 'text/plain', artifactType: 'other', classification: 'standard' });
    const form = projectDocumentsSendForm(f.sqlite, finance, project.id);
    expect(form).toMatchObject({ projectId: project.id, projectName: 'Qassim service', limits: { maxCount: 20 } });
    expect(form.invoices.map((invoice) => invoice.id)).toEqual([invoiceId]);
    expect(form.documents.map((item) => item.id).sort()).toEqual([report.id, notes.id].sort());
    expect(() => projectDocumentsSendForm(f.sqlite, f.manager, project.id)).toThrow(AccessDeniedError);

    const input = {
      projectId: project.id,
      to: ['client@example.test'],
      cc: ['Other@Example.Test'],
      subject: 'Service reports — Qassim',
      body: 'Hello,\r\nplease find the service reports attached.\r\n',
      invoiceId,
      documents: { documentIds: [report.id, notes.id] },
    };
    expect(() => previewProjectDocumentsEmail(f.sqlite, owner, { ...input, subject: 'Bad\nsubject' })).toThrow(/subject/);
    expect(() => previewProjectDocumentsEmail(f.sqlite, owner, { ...input, documents: { documentIds: [] } })).toThrow(
      /at least one file/,
    );
    expect(() => previewProjectDocumentsEmail(f.sqlite, owner, { ...input, invoiceId: 'missing' })).toThrow();
    const preview = previewProjectDocumentsEmail(f.sqlite, owner, input);
    expect(preview).toMatchObject({
      kind: 'project-documents',
      to: ['client@example.test'],
      cc: ['other@example.test'],
      subject: 'Service reports — Qassim',
      body: 'Hello,\nplease find the service reports attached.',
    });
    expect(preview.attachments.map((item) => item.filename)).toEqual([
      `${invoiceNumber}.pdf`,
      'Relatório técnico.pdf',
      'notes.txt',
    ]);
    expect(() =>
      queueProjectDocumentsEmail(f.sqlite, owner, { ...input, emailConfirmed: true, emailFingerprint: 'a'.repeat(64) }),
    ).toThrow(/changed after it was previewed/);
    expect(() => queueProjectDocumentsEmail(f.sqlite, f.worker, { ...input, emailConfirmed: true, emailFingerprint: preview.fingerprint })).toThrow(
      AccessDeniedError,
    );
    const sent = queueProjectDocumentsEmail(f.sqlite, owner, {
      ...input,
      emailConfirmed: true,
      emailFingerprint: preview.fingerprint,
    });
    expect(sent.deliveries.map((item) => [item.recipient, item.kind, item.status])).toEqual([
      ['client@example.test', 'to', 'queued'],
      ['other@example.test', 'cc', 'queued'],
    ]);
    const row = f.sqlite.prepare('SELECT * FROM outbox_event WHERE id=?').get(sent.deliveries[0]!.id)!;
    expect(row.topic).toBe('project-documents.email.requested');
    expect(JSON.parse(String(row.payload_json))).toMatchObject({
      projectId: project.id,
      requestedBy: owner.userId,
      invoice: { invoiceId, pdfSha256: sha(invoicePdf) },
      documents: [{ documentId: report.id }, { documentId: notes.id, mediaType: 'text/plain' }],
    });
    expect(
      f.sqlite
        .prepare("SELECT count(*) n FROM audit_event WHERE action='invoice.send' AND entity_id=? AND json_extract(details_json,'$.deliveryMethod')='email_with_documents'")
        .get(invoiceId)?.n,
    ).toBe(2);
    expect(
      f.sqlite.prepare("SELECT count(*) n FROM audit_event WHERE action='artifact.access' AND entity_type='document' AND json_extract(details_json,'$.kind')='email_attachment'").get()?.n,
    ).toBe(2);
    // One aggregate row per send (on the first file: the audit action list is closed): subject, body hash, recipients and files.
    const aggregate = f.sqlite
      .prepare("SELECT details_json FROM audit_event WHERE action='artifact.access' AND entity_type='document' AND entity_id=? AND json_extract(details_json,'$.kind')='project_documents_email'")
      .all(report.id);
    expect(aggregate).toHaveLength(1);
    expect(JSON.parse(String(aggregate[0]!.details_json))).toMatchObject({
      kind: 'project_documents_email',
      subject: 'Service reports — Qassim',
      bodySha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
      recipients: { to: ['client@example.test'], cc: ['other@example.test'] },
      documents: [{ documentId: report.id }, { documentId: notes.id }],
    });
    expect(listInvoiceEmailHistory(f.sqlite, owner, invoiceId).map((item) => item.topic)).toContain(
      'project-documents.email.requested',
    );

    const request = signed(f.sqlite, sent.deliveries[0]!.id);
    const delivery = resolveMailDelivery(f.sqlite, request, undefined, { documentRoot: process.env.JA_DOCUMENT_ROOT });
    if (delivery === 'already-delivered') throw new Error('unexpected');
    expect(delivery.subject).toBe('Service reports — Qassim');
    expect(delivery.attachments?.map((item) => item.mediaType)).toEqual(['application/pdf', 'application/pdf', 'text/plain']);
    const sink = await startSmtpSink(f.directory);
    try {
      await send(delivery, sink.port);
      const parts = mimeParts(sink.messages()[0]!);
      expect(parts.slice(1).map((part) => part.content.length)).toEqual([invoicePdf.length, report.bytes.length, notes.bytes.length]);
      expect(sink.messages()[0]).toMatch(/^Subject: =\?UTF-8\?B\?/mu);
    } finally {
      await sink.close();
    }
    // SMTP acceptance of a project-files e-mail that carried the invoice marks the invoice sent.
    expect(claimOutboxDelivery(f.sqlite, request, 'documents-claim')).toBe('claimed');
    markOutboxDelivered(f.sqlite, request, 'documents-claim');
    expect(f.sqlite.prepare('SELECT state FROM invoice WHERE id=?').get(invoiceId)?.state).toBe('sent');

    // Without an invoice: files only, the invoice is untouched.
    const filesOnly = { ...input, invoiceId: null, cc: [], to: ['lead@example.test'] };
    const filesPreview = previewProjectDocumentsEmail(f.sqlite, finance, filesOnly);
    expect(filesPreview.attachments).toHaveLength(2);
    const filesSent = queueProjectDocumentsEmail(f.sqlite, finance, {
      ...filesOnly,
      emailConfirmed: true,
      emailFingerprint: filesPreview.fingerprint,
    });
    const filesRequest = signed(f.sqlite, filesSent.deliveries[0]!.id);
    expect(resolveMailDelivery(f.sqlite, filesRequest, undefined, { documentRoot: process.env.JA_DOCUMENT_ROOT })).toMatchObject({
      recipient: 'lead@example.test',
    });
    // A requester who lost the role cannot have the queued e-mail delivered.
    f.sqlite.prepare("UPDATE user SET role='project_manager' WHERE id=?").run(finance.userId);
    expect(() =>
      resolveMailDelivery(f.sqlite, filesRequest, undefined, { documentRoot: process.env.JA_DOCUMENT_ROOT }),
    ).toThrow(/no longer allowed/);
  });
  it('keeps invoices away from team members, does not mark own copies sent, caps sends and allows a resend after a failure', () => {
    const { f, owner, project, invoiceId, doc } = setup();
    const report = doc('Service report.pdf', pdfBytes('report'), { artifactType: 'service_report' });
    const workerEmail = String(f.sqlite.prepare('SELECT email FROM user WHERE id=?').get(f.worker.userId)?.email);
    const base = {
      projectId: project.id,
      subject: 'Service reports',
      body: 'Attached.',
      documents: { documentIds: [report.id] },
    };
    // An invoice never goes to a portal account other than the sender.
    expect(() =>
      previewProjectDocumentsEmail(f.sqlite, owner, { ...base, to: ['client@example.test'], cc: [workerEmail], invoiceId }),
    ).toThrow(/only be emailed to client addresses/);
    // Files only: a team member can receive them.
    expect(previewProjectDocumentsEmail(f.sqlite, owner, { ...base, to: [workerEmail], invoiceId: null }).to).toEqual([
      workerEmail.toLowerCase(),
    ]);

    // The sender's own copy is allowed with an invoice but does not make the invoice "sent".
    const withCopy = { ...base, to: ['client@example.test'], copyMe: true, invoiceId };
    const preview = previewProjectDocumentsEmail(f.sqlite, owner, withCopy);
    const sent = queueProjectDocumentsEmail(f.sqlite, owner, {
      ...withCopy,
      emailConfirmed: true,
      emailFingerprint: preview.fingerprint,
    });
    const copy = sent.deliveries.find((delivery) => delivery.kind === 'cc')!;
    expect(
      JSON.parse(String(f.sqlite.prepare('SELECT payload_json FROM outbox_event WHERE id=?').get(copy.id)?.payload_json)),
    ).toMatchObject({ recipientInternal: true });
    const copyRequest = signed(f.sqlite, copy.id);
    expect(claimOutboxDelivery(f.sqlite, copyRequest, 'copy-claim')).toBe('claimed');
    markOutboxDelivered(f.sqlite, copyRequest, 'copy-claim');
    expect(f.sqlite.prepare('SELECT state FROM invoice WHERE id=?').get(invoiceId)?.state).toBe('issued');

    // The same e-mail again re-uses the earlier requests (and says so); no second audit row.
    const again = queueProjectDocumentsEmail(f.sqlite, owner, {
      ...withCopy,
      emailConfirmed: true,
      emailFingerprint: preview.fingerprint,
    });
    expect(again.deliveries.every((delivery) => delivery.reused === true)).toBe(true);
    expect(
      f.sqlite.prepare("SELECT count(*) n FROM audit_event WHERE action='artifact.access' AND json_extract(details_json,'$.kind')='project_documents_email'").get()?.n,
    ).toBe(1);

    // After a failed delivery the same e-mail can be requested again (new row, new key); the
    // audit then lists only that address.
    const client = sent.deliveries.find((delivery) => delivery.kind === 'to')!;
    f.sqlite
      .prepare("UPDATE outbox_event SET failed_at=?,last_error='SMTP 550 rejected' WHERE id=?")
      .run(new Date().toISOString(), client.id);
    const retry = queueProjectDocumentsEmail(f.sqlite, owner, {
      ...withCopy,
      emailConfirmed: true,
      emailFingerprint: preview.fingerprint,
    });
    const retried = retry.deliveries.find((delivery) => delivery.kind === 'to')!;
    expect(retried.reused).toBeUndefined();
    expect(retried.id).not.toBe(client.id);
    const audits = f.sqlite
      .prepare("SELECT details_json FROM audit_event WHERE action='artifact.access' AND json_extract(details_json,'$.kind')='project_documents_email' ORDER BY occurred_at,rowid")
      .all();
    expect(JSON.parse(String(audits.at(-1)!.details_json)).recipients).toEqual({ to: ['client@example.test'], cc: [] });

    // Per-sender cap: rows of the last hour count against the hourly limit.
    const insert = f.sqlite.prepare(
      'INSERT INTO outbox_event(id,topic,aggregate_id,idempotency_key,payload_json,available_at,created_at) VALUES(?,?,?,?,?,?,?)',
    );
    const now = new Date().toISOString();
    for (let index = 0; index < 30; index += 1)
      insert.run(
        randomUUID(),
        'project-documents.email.requested',
        project.id,
        `cap:${index}`,
        JSON.stringify({ requestedBy: owner.userId }),
        now,
        now,
      );
    const capped = { ...base, to: ['someone-new@example.test'], invoiceId: null };
    const cappedPreview = previewProjectDocumentsEmail(f.sqlite, owner, capped);
    expect(() =>
      queueProjectDocumentsEmail(f.sqlite, owner, {
        ...capped,
        emailConfirmed: true,
        emailFingerprint: cappedPreview.fingerprint,
      }),
    ).toThrow(/sent many project-file emails recently/);
  });

  it('asks for a tick on receipts of expenses not billed on any invoice', () => {
    const { f, owner, project, doc } = setup();
    const receipt = doc('Hotel receipt.pdf', pdfBytes('hotel'), { artifactType: 'receipt', classification: 'receipt' });
    const expenseId = randomUUID();
    const now = new Date().toISOString();
    f.sqlite
      .prepare(
        `INSERT INTO expense(id,project_id,worker_id,spent_on,category,currency,amount_minor,client_treatment,created_at,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(expenseId, project.id, f.worker.userId, '2026-08-10', 'hotel', 'EUR', 9000, 'non_billable', now, now);
    f.sqlite.prepare('UPDATE expense SET receipt_document_id=? WHERE id=?').run(receipt.id, expenseId);
    const listed = listAttachableDocuments(f.sqlite, owner, { projectId: project.id }).documents.find(
      (item) => item.id === receipt.id,
    );
    expect(listed).toMatchObject({ sensitive: true, linkedToExpense: true });
    expect(() => freezeEmailDocuments(f.sqlite, owner, { documentIds: [receipt.id], projectId: project.id })).toThrow(
      /sensitive/,
    );
    expect(
      freezeEmailDocuments(f.sqlite, owner, {
        documentIds: [receipt.id],
        sensitiveConfirmedIds: [receipt.id],
        projectId: project.id,
      }),
    ).toHaveLength(1);
  });

  it('a file typed Service report is a report, not an internal-cost receipt, even while an expense points at it', () => {
    // Owner decision 2026-12-09: Izac's service reports uploaded as receipts, re-typed by Antonny.
    const { f, owner, project, doc } = setup();
    const expense = (receiptId: string) => {
      const expenseId = randomUUID();
      const now = new Date().toISOString();
      f.sqlite
        .prepare(
          `INSERT INTO expense(id,project_id,worker_id,spent_on,category,currency,amount_minor,client_treatment,created_at,updated_at)
           VALUES(?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(expenseId, project.id, f.worker.userId, '2026-08-10', 'hotel', 'EUR', 9000, 'non_billable', now, now);
      f.sqlite.prepare('UPDATE expense SET receipt_document_id=? WHERE id=?').run(receiptId, expenseId);
    };
    const report = doc('Atendimento KHS.pdf', pdfBytes('service report'), {
      artifactType: 'service_report',
      classification: 'standard',
    });
    expense(report.id);
    // The other sensitivity rules still apply to a service report.
    const flagged = doc('Atendimento private.pdf', pdfBytes('flagged service report'), {
      artifactType: 'service_report',
      classification: 'standard',
      sensitive: true,
      sensitivity: 'sensitive',
    });
    expense(flagged.id);
    const documents = listAttachableDocuments(f.sqlite, owner, { projectId: project.id }).documents;
    expect(documents.find((item) => item.id === report.id)).toMatchObject({
      group: 'report',
      linkedToExpense: true,
      sensitive: false,
      selectable: true,
    });
    expect(documents.find((item) => item.id === flagged.id)).toMatchObject({ group: 'report', sensitive: true });
    expect(
      freezeEmailDocuments(f.sqlite, owner, { documentIds: [report.id], projectId: project.id }),
    ).toMatchObject([{ documentId: report.id, sensitive: false, sensitiveConfirmed: false }]);
    expect(() => freezeEmailDocuments(f.sqlite, owner, { documentIds: [flagged.id], projectId: project.id })).toThrow(
      /sensitive/,
    );
  });
});
describe('re-sending an invoice e-mail, unclear deliveries, delivery list, archived files', () => {
  const nonce = (letter: string) => letter.repeat(24);
  const auditOf = (f: B5LifecycleSecurityFixture, outboxId: string) =>
    JSON.parse(
      String(
        (
          f.sqlite
            .prepare("SELECT details_json FROM audit_event WHERE action='invoice.send' AND details_json LIKE ? ORDER BY rowid DESC LIMIT 1")
            .get(`%${outboxId}%`) as { details_json: string }
        ).details_json,
      ),
    ) as Record<string, unknown>;

  it('the same e-mail again is reported as reused; "Send again" with a nonce queues one new delivery', () => {
    const { f, owner, invoiceId } = setup();
    const recipient = 'client@example.test';
    const preview = previewInvoiceEmail(f.sqlite, owner, { invoiceId, recipient, documents: { documentIds: [] } });
    const send = (extra: Record<string, unknown> = {}) =>
      queueInvoiceEmail(f.sqlite, owner, {
        invoiceId,
        recipient,
        emailConfirmed: true,
        emailFingerprint: preview.fingerprint,
        documents: { documentIds: [] },
        ...extra,
      });
    const first = send();
    expect(first.reused).toBeUndefined();
    const again = send();
    expect(again).toMatchObject({ id: first.id, reused: true });
    // To/CC path: the address is listed as reused.
    const viaForm = queueInvoiceEmailToRecipients(f.sqlite, owner, {
      invoiceId,
      to: [recipient],
      emailConfirmed: true,
      emailFingerprint: preview.fingerprint,
      documents: { documentIds: [] },
    });
    expect(viaForm.reusedTo).toEqual([recipient]);
    expect(viaForm.deliveries[0]!.id).toBe(first.id);

    const resent = send({ resendNonce: nonce('a') });
    expect(resent.id).not.toBe(first.id);
    expect(resent.reused).toBeUndefined();
    // Double click on the same "Send again": still one new row.
    expect(send({ resendNonce: nonce('a') })).toMatchObject({ id: resent.id, reused: true });
    expect(
      f.sqlite.prepare("SELECT COUNT(*) n FROM outbox_event WHERE topic='invoice.email.requested'").get(),
    ).toMatchObject({ n: 2 });
    expect(auditOf(f, resent.id)).toMatchObject({ resend: true, previousOutboxEventId: first.id });
    // Same nonce through the To/CC path for a second address: a new row, not a conflict.
    const both = queueInvoiceEmailToRecipients(f.sqlite, owner, {
      invoiceId,
      to: [recipient],
      emailConfirmed: true,
      emailFingerprint: preview.fingerprint,
      documents: { documentIds: [] },
      resendNonce: nonce('b'),
    });
    expect(both.reusedTo).toEqual([]);
    expect(() => send({ resendNonce: 'short' })).toThrow(ValidationError);
  });

  it('an unclear delivery: only the owner can send again, and it is audited', () => {
    const { f, owner, finance, invoiceId } = setup();
    const recipient = 'site@example.test';
    const preview = previewInvoiceEmail(f.sqlite, owner, { invoiceId, recipient, documents: { documentIds: [] } });
    const send = (who: typeof owner, extra: Record<string, unknown> = {}) =>
      queueInvoiceEmail(f.sqlite, who, {
        invoiceId,
        recipient,
        emailConfirmed: true,
        emailFingerprint: preview.fingerprint,
        documents: { documentIds: [] },
        ...extra,
      });
    const first = send(owner);
    f.sqlite
      .prepare("UPDATE outbox_event SET failed_at=?,last_error='SMTP_DELIVERY_UNCERTAIN' WHERE id=?")
      .run(new Date().toISOString(), first.id);
    expect(send(owner)).toMatchObject({ id: first.id, status: 'uncertain', reused: true });
    expect(() => send(finance, { resendNonce: nonce('c') })).toThrow(AccessDeniedError);
    const resent = send(owner, { resendNonce: nonce('c') });
    expect(resent).toMatchObject({ status: 'queued' });
    expect(resent.id).not.toBe(first.id);
    expect(auditOf(f, resent.id)).toMatchObject({
      resend: true,
      previousOutboxEventId: first.id,
      previousDeliveryStatus: 'uncertain',
    });
  });

  it('send form: the same e-mail comes back as reusedTo; resendNonce from "Send again" queues it once more', () => {
    const { f, owner, invoiceId } = setup();
    const to = 'client@example.test';
    const preview = previewInvoiceEmail(f.sqlite, owner, { invoiceId, to: [to], documents: { documentIds: [] } });
    const post = (extra: Record<string, string> = {}) =>
      queueInvoiceEmailFromDialog(f.sqlite, owner, invoiceId, {
        to,
        cc: '',
        emailConfirmed: 'true',
        emailFingerprint: preview.fingerprint,
        attachDocumentIds: '',
        sensitiveConfirmedDocumentIds: '',
        ...extra,
      });
    const count = () =>
      (f.sqlite.prepare("SELECT COUNT(*) n FROM outbox_event WHERE topic='invoice.email.requested'").get() as { n: number }).n;
    expect(post()).toMatchObject({ status: 'queued', reusedTo: [] });
    expect(post()).toMatchObject({ reusedTo: [to] });
    expect(count()).toBe(1);
    expect(post({ resendNonce: nonce('d') })).toMatchObject({ status: 'queued', reusedTo: [] });
    expect(post({ resendNonce: nonce('d') })).toMatchObject({ reusedTo: [to] });
    expect(count()).toBe(2);
    // Single-recipient path (billing list).
    const single = (extra: Record<string, string> = {}) =>
      queueInvoiceEmailFromDialog(f.sqlite, owner, invoiceId, {
        recipient: to,
        emailConfirmed: 'true',
        emailFingerprint: preview.fingerprint,
        attachDocumentIds: '',
        ...extra,
      });
    expect(single()).toMatchObject({ reusedTo: [to] });
    expect(single({ resendNonce: nonce('e') })).toMatchObject({ status: 'queued', reusedTo: [] });
    expect(count()).toBe(3);
    expect(() => single({ resendNonce: 'bad nonce' })).toThrow(ValidationError);
  });

  it('send form To/CC: one unclear address queues nothing for the others (all or nothing)', () => {
    const { f, owner, finance, invoiceId } = setup();
    const unclear = 'site@example.test';
    const fresh = 'new@example.test';
    const count = () =>
      (f.sqlite.prepare("SELECT COUNT(*) n FROM outbox_event WHERE topic='invoice.email.requested'").get() as { n: number }).n;
    const one = previewInvoiceEmail(f.sqlite, owner, { invoiceId, to: [unclear], documents: { documentIds: [] } });
    const first = queueInvoiceEmailToRecipients(f.sqlite, owner, {
      invoiceId,
      to: [unclear],
      emailConfirmed: true,
      emailFingerprint: one.fingerprint,
      documents: { documentIds: [] },
    });
    f.sqlite
      .prepare("UPDATE outbox_event SET failed_at=?,last_error='SMTP_DELIVERY_UNCERTAIN' WHERE id=?")
      .run(new Date().toISOString(), first.deliveries[0]!.id);
    expect(count()).toBe(1);
    const both = previewInvoiceEmail(f.sqlite, owner, { invoiceId, to: [unclear, fresh], documents: { documentIds: [] } });
    const post = (who: typeof owner, extra: Record<string, string> = {}) =>
      queueInvoiceEmailFromDialog(f.sqlite, who, invoiceId, {
        to: `${unclear},${fresh}`,
        cc: '',
        emailConfirmed: 'true',
        emailFingerprint: both.fingerprint,
        attachDocumentIds: '',
        sensitiveConfirmedDocumentIds: '',
        ...extra,
      });
    // The form says "unclear": and indeed nothing was queued, not even for the new address.
    expect(post(owner)).toMatchObject({ status: 'uncertain', reusedTo: [unclear] });
    expect(count()).toBe(1);
    const viaDatabase = queueInvoiceEmailToRecipients(f.sqlite, owner, {
      invoiceId,
      to: [unclear, fresh],
      emailConfirmed: true,
      emailFingerprint: both.fingerprint,
      documents: { documentIds: [] },
    });
    expect(viaDatabase).toMatchObject({ uncertainTo: [unclear], deliveries: [{ recipient: unclear, status: 'uncertain' }] });
    expect(viaDatabase.deliveries).toHaveLength(1);
    expect(count()).toBe(1);
    // Finance cannot "Send again" after an unclear delivery; nothing is queued either.
    expect(() => post(finance, { resendNonce: nonce('f') })).toThrow(
      new AccessDeniedError('Only the owner can send again after an unclear delivery.'),
    );
    expect(count()).toBe(1);
    // The owner's "Send again": both addresses, one new delivery each.
    expect(post(owner, { resendNonce: nonce('g') })).toMatchObject({ status: 'queued', reusedTo: [] });
    expect(count()).toBe(3);
  });

  it('lists deliveries per invoice or project, newest first, with a limit', () => {

    const { f, owner, invoiceId, project } = setup();
    for (const recipient of ['a@example.test', 'b@example.test', 'c@example.test']) {
      const preview = previewInvoiceEmail(f.sqlite, owner, { invoiceId, recipient, documents: { documentIds: [] } });
      queueInvoiceEmail(f.sqlite, owner, {
        invoiceId,
        recipient,
        emailConfirmed: true,
        emailFingerprint: preview.fingerprint,
        documents: { documentIds: [] },
      });
    }
    expect(listInvoiceEmailDeliveries(f.sqlite, owner)).toHaveLength(3);
    expect(listInvoiceEmailDeliveries(f.sqlite, owner, { invoiceId }).map((row) => row.recipient)).toEqual([
      'c@example.test',
      'b@example.test',
      'a@example.test',
    ]);
    expect(listInvoiceEmailDeliveries(f.sqlite, owner, { invoiceId: randomUUID() })).toEqual([]);
    expect(listInvoiceEmailDeliveries(f.sqlite, owner, { invoiceIds: [] })).toEqual([]);
    expect(listInvoiceEmailDeliveries(f.sqlite, owner, { invoiceIds: [invoiceId] })).toHaveLength(3);
    expect(listInvoiceEmailDeliveries(f.sqlite, owner, { projectId: project.id })).toHaveLength(3);
    expect(listInvoiceEmailDeliveries(f.sqlite, owner, { projectId: randomUUID() })).toEqual([]);
    expect(listInvoiceEmailDeliveries(f.sqlite, owner, { limit: 2 })).toHaveLength(2);
    expect(listInvoiceEmailDeliveries(f.sqlite, owner, { limit: -1 })).toHaveLength(3);
  });

  it('archived files: still downloadable, never attachable', () => {
    const { f, owner, project, invoiceId, doc } = setup();
    const report = doc('Old report.pdf', pdfBytes('old report'), { artifactType: 'service_report', classification: 'standard' });
    f.sqlite.prepare('UPDATE document SET archived_at=? WHERE id=?').run(new Date().toISOString(), report.id);
    const v3 = new V3Repository(f.sqlite);
    expect(v3.authorizeDocument(owner, report.id).sha256).toBe(sha(report.bytes));
    expect(() => v3.authorizeDocument(owner, report.id, { rejectArchived: true })).toThrow(/not found/);
    expect(() => freezeEmailDocuments(f.sqlite, owner, { documentIds: [report.id], projectId: project.id })).toThrow(
      /no longer available/,
    );
    expect(() =>
      previewInvoiceEmail(f.sqlite, owner, {
        invoiceId,
        recipient: 'client@example.test',
        documents: { documentIds: [report.id] },
      }),
    ).toThrow(/no longer available/);
  });
});
