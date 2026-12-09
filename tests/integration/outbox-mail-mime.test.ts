import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import tls from 'node:tls';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDatabase, emailPreviewFingerprint, invoiceEmailPreview } from '@ja/database';
import {
  PermanentDeliveryError,
  SmtpDeliveryUncertainError,
  SmtpRejectedError,
  claimOutboxDelivery,
  classifyDeliveryFailure,
  failOutboxDelivery,
  failOutboxEventPermanently,
  parseSignedOutboxRequest,
  resolveMailDelivery,
  rfc5322Date,
  sendStalwartMail,
  type MailDelivery,
} from '../../apps/portal/src/lib/server/outbox-mail-delivery.ts';
import {
  INVOICE_RECEIPTS_OVERFLOW_ARTIFACT_TYPE,
  invoiceReceiptsOverflowDocument,
} from '../../packages/database/src/domains/invoices/invoice-receipts-overflow.ts';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { installB5TestDeploymentIdentity } from '../fixtures/b5-test-environment.js';

/**
 * Production e-mail audit 2026-12-08: MIME building (RFC 2231 names, RFC 2047 folding, one
 * part per attachment with its own type, Reply-To, numeric Date zone), permanent vs retryable
 * failures, the 18 MiB message budget and the receipts "second file" as an invoice attachment.
 * Only a local fake SMTP server on 127.0.0.1 is used.
 */
vi.setConfig({ testTimeout: 180_000 });

const roots: string[] = [];
const fixtures: B5LifecycleSecurityFixture[] = [];
const smtpUsername = 'no-reply@j-aautomation.com';
const smtpPassword = 'test-only-password-with-adequate-length';
let restoreDeploymentIdentity: (() => void) | undefined;
beforeAll(() => {
  restoreDeploymentIdentity = installB5TestDeploymentIdentity();
});
afterAll(() => restoreDeploymentIdentity?.());
afterEach(() => {
  fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture);
  roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true }));
});

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const pdfBytes = (text: string) => Buffer.from(`%PDF-1.4\n${text}\n%%EOF`);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 8, 7, 6, 5]);

/** STARTTLS fake SMTP on 127.0.0.1 that keeps the raw messages and can refuse RCPT. */
async function startFakeSmtp(options: Readonly<{ rcptReply?: string }> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ja-mime-smtp-'));
  roots.push(root);
  const keyPath = join(root, 'key.pem');
  const certificatePath = join(root, 'cert.pem');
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
  const messages: string[] = [];
  let connections = 0;
  const server = net.createServer((plain) => {
    connections += 1;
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
              messages.push(current.join('\r\n'));
              current = [];
              socket.write('250 2.0.0 queued\r\n');
            } else current.push(line.startsWith('..') ? line.slice(1) : line);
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
          else if (command.startsWith('MAIL FROM:')) socket.write('250 ok\r\n');
          else if (command.startsWith('RCPT TO:')) socket.write(options.rcptReply ?? '250 ok\r\n');
          else if (command === 'DATA') {
            data = true;
            socket.write('354 go\r\n');
          } else if (command === 'QUIT') socket.end('221 bye\r\n');
          else socket.write('500 unsupported\r\n');
        }
      };
      socket.on('data', onData);
    };
    plain.write('220 localhost fake\r\n');
    attach(plain, false);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Fake SMTP address unavailable');
  return {
    port: address.port,
    messages: () => [...messages],
    connections: () => connections,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const send = (delivery: MailDelivery, port: number) =>
  sendStalwartMail(delivery, {
    smtpUrl: `smtp://127.0.0.1:${port}`,
    username: smtpUsername,
    password: smtpPassword,
    rejectUnauthorized: false,
  });

/** Top-level headers, unfolded. */
const headersOf = (raw: string) => raw.split('\r\n\r\n')[0]!;
const unfold = (value: string) => value.replace(/\r\n[ \t]+/gu, ' ');

/** RFC 2047 decode of a (folded) header value made only of B encoded-words. */
const decodeEncodedWords = (value: string) =>
  Buffer.concat(
    [...value.matchAll(/=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=/gu)].map((match) =>
      Buffer.from(match[1]!, 'base64'),
    ),
  ).toString('utf8');

function mimeParts(raw: string) {
  const boundary = /boundary="([^"]+)"/u.exec(raw)?.[1];
  if (!boundary) return [];
  return raw
    .split(`--${boundary}`)
    .slice(1, -1)
    .map((part) => {
      const [head = '', ...rest] = part.replace(/^\r\n/u, '').split('\r\n\r\n');
      const headers = unfold(head);
      const star = /filename\*=UTF-8''([^;\r\n]+)/u.exec(headers)?.[1];
      const continued = [...headers.matchAll(/filename\*\d+\*=(?:UTF-8'')?([^;\r\n]+)/gu)]
        .map((match) => match[1])
        .join('');
      return {
        rawHead: head,
        headers,
        contentType: /^Content-Type: ([^;\r\n]+)/imu.exec(headers)?.[1] ?? '',
        fallback: /filename="([^"]*)"/u.exec(headers)?.[1] ?? null,
        name: star || continued ? decodeURIComponent(star ?? continued) : null,
        content: Buffer.from(rest.join('\r\n\r\n').trim().replace(/\r\n/gu, ''), 'base64'),
      };
    });
}

describe('outbox MIME building', () => {
  it('sends N parts with real types, UTF-8 names (RFC 2231), folded subject and Reply-To', async () => {
    const smtp = await startFakeSmtp();
    try {
      const pdf = pdfBytes('invoice');
      const report = pdfBytes('service report');
      const longName = `Relatório técnico de manutenção preventiva — subestação ${'Ç'.repeat(40)}.pdf`;
      const subject = `Fatura CP-009-3001 — Atendimento Qassim, Saúde Arábia ${'é'.repeat(60)}`;
      await send(
        {
          recipient: 'client@example.test',
          replyTo: 'billing@j-aautomation.com',
          subject,
          body: 'Olá,\nsegue a fatura.',
          messageId: '<ja-mime-1@j-aautomation.com>',
          attachments: [
            { filename: 'CP-009-3001.pdf', mediaType: 'application/pdf', content: pdf },
            { filename: 'Atendimento Qassim - Saúde Arábia.pdf', mediaType: 'application/pdf', content: report },
            { filename: 'foto.png', mediaType: 'image/png', content: PNG },
            { filename: longName, mediaType: 'application/pdf', content: report },
          ],
        },
        smtp.port,
      );
      const [raw] = smtp.messages();
      expect(raw).toBeDefined();
      const head = headersOf(raw!);
      // Every physical line stays short (RFC 5322 recommends 78, requires 998).
      for (const line of raw!.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(998);
      for (const line of head.split('\r\n')) expect(line.length).toBeLessThanOrEqual(78);
      expect(head).toMatch(/^Reply-To: <billing@j-aautomation\.com>$/mu);
      expect(head).toMatch(/^From: J&A Automation <no-reply@j-aautomation\.com>$/mu);
      expect(head).toMatch(/^Date: [A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} \+0000$/mu);
      // Subject: several encoded-words, each at most 75 characters, folded with CRLF SP.
      const subjectHeader = /^Subject: (.*(?:\r\n[ \t].*)*)/mu.exec(head)![1]!;
      const words = subjectHeader.match(/=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=/gu) ?? [];
      expect(words.length).toBeGreaterThan(1);
      for (const word of words) expect(word.length).toBeLessThanOrEqual(75);
      expect(subjectHeader).toContain('\r\n ');
      expect(decodeEncodedWords(subjectHeader)).toBe(subject);

      const parts = mimeParts(raw!);
      expect(parts).toHaveLength(5);
      expect(parts[0]!.contentType).toBe('text/plain');
      expect(parts.slice(1).map((part) => part.contentType)).toEqual([
        'application/pdf',
        'application/pdf',
        'image/png',
        'application/pdf',
      ]);
      expect(parts[1]!.content.equals(pdf)).toBe(true);
      expect(parts[2]!.content.equals(report)).toBe(true);
      expect(parts[3]!.content.equals(PNG)).toBe(true);
      // The accented name arrives intact (filename*), with an ASCII fallback for old readers.
      expect(parts[2]!.name).toBe('Atendimento Qassim - Saúde Arábia.pdf');
      expect(parts[2]!.fallback).toBe('Atendimento Qassim - Saude Arabia.pdf');
      expect(parts[2]!.headers).toContain("filename*=UTF-8''Atendimento%20Qassim%20-%20Sa%C3%BAde%20Ar%C3%A1bia.pdf");
      expect(parts[2]!.headers).toMatch(/Content-Type: application\/pdf; name="Atendimento Qassim - Saude Arabia\.pdf"/u);
      // A long name is split into RFC 2231 continuations and still decodes to the original.
      expect(parts[4]!.headers).toMatch(/filename\*0\*=UTF-8''/u);
      expect(parts[4]!.name).toBe(longName.normalize('NFC'));
      for (const line of parts[4]!.rawHead.split('\r\n')) expect(line.length).toBeLessThanOrEqual(78);
    } finally {
      await smtp.close();
    }
  });

  it('omits Reply-To when none is given and refuses a header-injecting Reply-To', async () => {
    const smtp = await startFakeSmtp();
    try {
      await send(
        { recipient: 'client@example.test', subject: 'Plain', body: 'x', messageId: '<ja-mime-2@j-aautomation.com>' },
        smtp.port,
      );
      expect(headersOf(smtp.messages()[0]!)).not.toMatch(/^Reply-To:/imu);
      await expect(
        send(
          {
            recipient: 'client@example.test',
            replyTo: 'a@example.test>\r\nBcc: <victim@example.test',
            subject: 'Plain',
            body: 'x',
            messageId: '<ja-mime-3@j-aautomation.com>',
          },
          smtp.port,
        ),
      ).rejects.toThrow(/reply-to/u);
      expect(smtp.messages()).toHaveLength(1);
    } finally {
      await smtp.close();
    }
  });

  it('formats Date with a numeric zone', () => {
    expect(rfc5322Date(new Date('2026-12-08T19:05:00.000Z'))).toBe('Tue, 08 Dec 2026 19:05:00 +0000');
  });

  it('refuses attachments over the 18 MiB message budget before connecting', async () => {
    const smtp = await startFakeSmtp();
    try {
      const big = Buffer.alloc(9 * 1024 * 1024 + 1, 0x41);
      const error = await send(
        {
          recipient: 'client@example.test',
          subject: 'Too big',
          body: 'x',
          messageId: '<ja-mime-4@j-aautomation.com>',
          attachments: [
            { filename: 'a.pdf', mediaType: 'application/pdf', content: Buffer.concat([Buffer.from('%PDF-'), big]) },
            { filename: 'b.pdf', mediaType: 'application/pdf', content: Buffer.concat([Buffer.from('%PDF-'), big]) },
          ],
        },
        smtp.port,
      ).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(PermanentDeliveryError);
      expect((error as PermanentDeliveryError).code).toBe('MESSAGE_TOO_LARGE');
      expect(smtp.connections()).toBe(0);
    } finally {
      await smtp.close();
    }
  });
});

describe('permanent versus retryable delivery failures', () => {
  it.each([
    ['550 5.1.1 no such user\r\n', 550, true],
    ['451 4.3.0 try later\r\n', 451, false],
  ] as const)('RCPT reply %s: permanent=%s', async (reply, code, permanent) => {
    const smtp = await startFakeSmtp({ rcptReply: reply });
    try {
      const error = await send(
        { recipient: 'client@example.test', subject: 'x', body: 'x', messageId: '<ja-mime-5@j-aautomation.com>' },
        smtp.port,
      ).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(SmtpRejectedError);
      expect((error as SmtpRejectedError).stage).toBe('envelope');
      expect(classifyDeliveryFailure(error, 'send')).toEqual({ code: `SMTP_REJECTED_${code}`, permanent });
      expect(smtp.messages()).toHaveLength(0);
    } finally {
      await smtp.close();
    }
  });

  it('sorts the other causes', () => {
    const storage = Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' });
    expect(classifyDeliveryFailure(new Error('EMAIL_PREVIEW_MISMATCH'), 'resolve')).toEqual({ code: 'EMAIL_PREVIEW_MISMATCH', permanent: true });
    expect(classifyDeliveryFailure(new Error('Invoice PDF unavailable'), 'resolve')).toEqual({ code: 'DELIVERY_DATA_REJECTED', permanent: true });
    expect(classifyDeliveryFailure(new Error('Invitation is unavailable'), 'resolve').permanent).toBe(true);
    expect(classifyDeliveryFailure(storage, 'resolve')).toEqual({ code: 'STORAGE_UNAVAILABLE', permanent: false });
    expect(classifyDeliveryFailure(new Error('database is locked'), 'resolve').permanent).toBe(false);
    expect(classifyDeliveryFailure(new Error('JA_FORM_RECIPIENT must be a corporate J&A mailbox'), 'resolve').permanent).toBe(false);
    expect(classifyDeliveryFailure(new SmtpRejectedError(535, 'auth'), 'send')).toEqual({ code: 'SMTP_REJECTED_535', permanent: false });
    expect(classifyDeliveryFailure(new SmtpRejectedError(554, 'data'), 'send')).toEqual({ code: 'SMTP_REJECTED_554', permanent: true });
    expect(classifyDeliveryFailure(new Error('SMTP connection timed out'), 'send').permanent).toBe(false);
    expect(classifyDeliveryFailure(new Error('JA_SMTP_URL is required'), 'send').permanent).toBe(false);
    expect(classifyDeliveryFailure(new Error('SMTP password file is unavailable'), 'send').permanent).toBe(false);
    expect(classifyDeliveryFailure(new SmtpDeliveryUncertainError(), 'send').code).toBe('SMTP_DELIVERY_UNCERTAIN');
  });

  it('fails a row at once only for the current attempt, and a claimed 5xx ends the claim', () => {
    const root = mkdtempSync(join(tmpdir(), 'ja-mime-db-'));
    roots.push(root);
    const { sqlite } = createDatabase(join(root, 'app.db'));
    try {
      const now = new Date().toISOString();
      const insert = sqlite.prepare(
        "INSERT INTO outbox_event(id,topic,aggregate_id,idempotency_key,payload_json,available_at,created_at,attempts) VALUES(?,'notification.email.requested','n-1',?,'{}',?,?,2)",
      );
      insert.run('event-a', 'key-a', now, now);
      insert.run('event-b', 'key-b', now, now);
      const request = (id: string, key: string, attempts: number) =>
        parseSignedOutboxRequest(
          JSON.stringify({ eventId: id, topic: 'notification.email.requested', aggregateId: 'n-1', idempotencyKey: key, attempts, payload: {} }),
        );
      const row = (id: string) =>
        sqlite.prepare('SELECT failed_at,last_error FROM outbox_event WHERE id=?').get(id) as {
          failed_at: string | null;
          last_error: string | null;
        };
      // A stale attempt cannot fail the row.
      expect(failOutboxEventPermanently(sqlite, request('event-a', 'key-a', 1), 'EMAIL_PREVIEW_MISMATCH')).toBe(false);
      expect(row('event-a').failed_at).toBeNull();
      expect(failOutboxEventPermanently(sqlite, request('event-a', 'key-a', 2), 'EMAIL_PREVIEW_MISMATCH')).toBe(true);
      expect(row('event-a')).toMatchObject({ last_error: 'PERMANENT:EMAIL_PREVIEW_MISMATCH' });
      expect(row('event-a').failed_at).toEqual(expect.any(String));

      const claimed = request('event-b', 'key-b', 2);
      claimOutboxDelivery(sqlite, claimed, 'claim-b');
      failOutboxDelivery(sqlite, claimed, 'claim-b', new SmtpRejectedError(550, 'envelope'), false);
      expect(row('event-b')).toMatchObject({ last_error: 'PERMANENT:SMTP_REJECTED_550' });
      expect(row('event-b').failed_at).toEqual(expect.any(String));
    } finally {
      sqlite.close();
    }
  });
});

describe('invoice e-mail: Reply-To and the receipts second file', () => {
  function issuedInvoice(companyEmail: string) {
    const f = createB5LifecycleSecurityFixture();
    fixtures.push(f);
    const root = join(f.directory, 'documents');
    mkdirSync(root, { recursive: true });
    const owner = stepUpB5Principal(f.sqlite, f.owner, 'mime');
    const finance = stepUpB5Principal(f.sqlite, f.finance, 'mime');
    const project = f.repository.createProject(owner, {
      costCenterCode: 'QA-MIME-1',
      clientId: f.client.id,
      name: 'Qassim service',
      timezone: 'UTC',
      currency: 'EUR',
      billingModel: 'all_in',
      fixedPriceMinor: 10_000n,
    });
    const entity = f.repository.createLegalEntity(owner, {
      code: 'MIME',
      legalName: 'Mime issuer',
      currency: 'EUR',
      billingAddress: 'Configured address',
      companyIdentifiers: 'Configured identifiers',
    });
    const revision = f.v3.createCanonicalLegalEntityRevision(finance, {
      legacyLegalEntityId: entity.id,
      effectiveFrom: '2026-01-01',
      legalName: 'Mime issuer',
      taxIdentifier: 'ESMIME0000001',
      addressLine1: 'Configured address',
      locality: 'Madrid',
      postalCode: '28001',
      countryCode: 'ES',
      baseCurrency: 'EUR',
      timezone: 'UTC',
      reason: 'Mime fixture authority',
      idempotencyKey: 'mime:legal-entity-revision',
    });
    f.v3.assignCanonicalLegalEntityToProject(finance, {
      projectId: project.id,
      legalEntityRevisionId: revision.revisionId,
      effectiveFrom: '2026-01-01',
      reason: 'Mime fixture authority',
      idempotencyKey: 'mime:legal-entity-assignment',
    });
    // The company e-mail printed on the invoice (issuer settings), frozen at issue.
    const identity = f.sqlite
      .prepare('SELECT tenant_id,deployment_id FROM deployment_identity WHERE singleton=1')
      .get() as { tenant_id: string; deployment_id: string };
    const now = new Date().toISOString();
    f.sqlite
      .prepare(
        `INSERT INTO issuer_document_settings(tenant_id,deployment_id,legal_entity_id,currency,company_email,created_at,updated_at,updated_by)
         VALUES(?,?,?,?,?,?,?,?)
         ON CONFLICT(tenant_id,deployment_id,legal_entity_id,currency) DO UPDATE SET company_email=excluded.company_email`,
      )
      .run(identity.tenant_id, identity.deployment_id, entity.id, 'EUR', companyEmail, now, now, f.owner.userId);
    f.repository.createInvoiceNumberPolicy(owner, {
      legalEntityId: entity.id,
      prefix: 'MIME',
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
    const invoicePdf = pdfBytes('Invoice; receipts are sent as a separate file');
    mkdirSync(join(root, 'invoices'), { recursive: true });
    writeFileSync(join(root, 'invoices/mime.pdf'), invoicePdf);
    f.v3.recordInvoicePdf(finance, draft.id, 'invoices/mime.pdf', sha(invoicePdf), invoicePdf.length);
    const invoiceNumber = String(
      f.sqlite.prepare('SELECT invoice_number FROM invoice WHERE id=?').get(draft.id)?.invoice_number,
    );
    return { f, root, project, invoiceId: draft.id, invoiceNumber, invoicePdf };
  }

  /** The row recordInvoiceReceiptsOverflowFromJob writes (the job fence is covered elsewhere). */
  function recordOverflow(
    context: ReturnType<typeof issuedInvoice>,
    bytes: Buffer,
    invoicePdfSha256 = sha(context.invoicePdf),
  ) {
    const id = randomUUID();
    const storageKey = `invoices/${context.invoiceId}/${id}-receipts.pdf`;
    mkdirSync(dirname(join(context.root, storageKey)), { recursive: true });
    writeFileSync(join(context.root, storageKey), bytes);
    const now = new Date().toISOString();
    context.f.sqlite
      .prepare(
        `INSERT INTO document(id,project_id,owner_id,sha256,media_type,byte_length,state,storage_key,original_filename,
           safe_filename,sensitive,artifact_type,sensitivity,scan_status,created_at,updated_at,artifact_classification,
           classification_provenance,artifact_metadata_json)
         VALUES(?,?,?,?,'application/pdf',?,'committed',?,?,?,0,?,'internal','not_scanned',?,?,'finance','native',?)`,
      )
      .run(
        id,
        context.project.id,
        context.f.owner.userId,
        sha(bytes),
        bytes.length,
        storageKey,
        `${context.invoiceNumber}-receipts.pdf`,
        `${context.invoiceNumber}-receipts.pdf`,
        INVOICE_RECEIPTS_OVERFLOW_ARTIFACT_TYPE,
        now,
        now,
        JSON.stringify({ invoiceId: context.invoiceId, invoiceNumber: context.invoiceNumber, invoicePdfSha256 }),
      );
    return { id, storageKey };
  }

  function queue(context: ReturnType<typeof issuedInvoice>, documents: readonly Record<string, unknown>[]) {
    const recipient = 'client@example.test';
    const preview = invoiceEmailPreview({
      invoiceNumber: context.invoiceNumber,
      recipient,
      pdfSha256: sha(context.invoicePdf),
      pdfByteLength: context.invoicePdf.length,
      ...(documents.length
        ? { documents: documents as unknown as Parameters<typeof invoiceEmailPreview>[0]['documents'] }
        : {}),
    });
    const id = randomUUID();
    const now = new Date().toISOString();
    const payload = {
      emailConfirmed: true,
      emailFingerprint: emailPreviewFingerprint(preview),
      invoiceId: context.invoiceId,
      recipient,
      requestedBy: context.f.finance.userId,
      pdfSha256: sha(context.invoicePdf),
      ...(documents.length ? { projectId: context.project.id, documents } : {}),
    };
    context.f.sqlite
      .prepare(
        "INSERT INTO outbox_event(id,topic,aggregate_id,idempotency_key,payload_json,available_at,created_at,attempts) VALUES(?,'invoice.email.requested',?,?,?,?,?,1)",
      )
      .run(id, context.invoiceId, `invoice-email:test:${id}`, JSON.stringify(payload), now, now);
    return parseSignedOutboxRequest(
      JSON.stringify({
        eventId: id,
        topic: 'invoice.email.requested',
        aggregateId: context.invoiceId,
        idempotencyKey: `invoice-email:test:${id}`,
        attempts: 1,
        payload,
      }),
    );
  }

  it("sets Reply-To to Antonny's mailbox whatever the invoice prints, unless JA_MAIL_REPLY_TO overrides it", () => {
    const context = issuedInvoice('Billing@J-AAutomation.com');
    expect(
      resolveMailDelivery(context.f.sqlite, queue(context, []), undefined, { documentRoot: context.root }),
    ).toMatchObject({ replyTo: 'antonny.luty@j-aautomation.com' });
    const none = issuedInvoice('no-reply@j-aautomation.com');
    expect(
      resolveMailDelivery(none.f.sqlite, queue(none, []), undefined, {
        documentRoot: none.root,
        replyTo: 'no-reply@j-aautomation.com',
      }),
    ).toMatchObject({ replyTo: 'antonny.luty@j-aautomation.com' });
    expect(
      resolveMailDelivery(none.f.sqlite, queue(none, []), undefined, {
        documentRoot: none.root,
        replyTo: 'finance@j-aautomation.com',
      }),
    ).toMatchObject({ replyTo: 'finance@j-aautomation.com' });
  });

  it('attaches the recorded receipts second file of this exact PDF, larger than the project-file limit', async () => {
    const context = issuedInvoice('billing@j-aautomation.com');
    // 16 MiB: over the 15 MiB project-file limit, inside the 18 MiB message budget.
    const second = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(16 * 1024 * 1024, 0x20)]);
    const { id: documentId, storageKey } = recordOverflow(context, second);
    // Another PDF's second file is never offered with this one.
    recordOverflow(context, Buffer.concat([Buffer.from('%PDF-1.7\nother')]), 'f'.repeat(64));
    const frozen = invoiceReceiptsOverflowDocument(context.f.sqlite, context.invoiceId, sha(context.invoicePdf));
    expect(frozen).toMatchObject({
      documentId,
      filename: `${context.invoiceNumber}-receipts.pdf`,
      byteLength: second.length,
      sha256: sha(second),
      origin: 'receipts_overflow',
    });
    expect(invoiceReceiptsOverflowDocument(context.f.sqlite, context.invoiceId, '0'.repeat(64))).toBeNull();
    const request = queue(context, [frozen!]);
    const delivery = resolveMailDelivery(context.f.sqlite, request, undefined, { documentRoot: context.root });
    if (delivery === 'already-delivered') throw new Error('unexpected');
    expect(delivery.attachments?.map((attachment) => [attachment.filename, attachment.mediaType])).toEqual([
      [`${context.invoiceNumber}.pdf`, 'application/pdf'],
      [`${context.invoiceNumber}-receipts.pdf`, 'application/pdf'],
    ]);
    expect(delivery.attachments?.[1]?.content.equals(second)).toBe(true);
    // The sent text matches the preview: no "project file" count for the receipts file.
    expect(delivery.body).not.toContain('project file');
    expect(delivery.body).toContain('Receipts that did not fit in the invoice PDF are attached as a separate file.');

    const smtp = await startFakeSmtp();
    try {
      await send(delivery, smtp.port);
      const parts = mimeParts(smtp.messages()[0]!);
      expect(parts.map((part) => part.name)).toEqual([null, `${context.invoiceNumber}.pdf`, `${context.invoiceNumber}-receipts.pdf`]);
      expect(sha(parts[2]!.content)).toBe(sha(second));
    } finally {
      await smtp.close();
    }

    // Changed bytes on disk: refused for good, nothing sent.
    writeFileSync(
      join(context.root, storageKey),
      Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(16 * 1024 * 1024, 0x21)]),
    );
    const changed = (() => {
      try {
        resolveMailDelivery(context.f.sqlite, queue(context, [frozen!]), undefined, { documentRoot: context.root });
        return null;
      } catch (error) {
        return error;
      }
    })();
    expect(changed).toBeInstanceOf(PermanentDeliveryError);
    expect(classifyDeliveryFailure(changed, 'resolve')).toEqual({ code: 'INVOICE_RECEIPTS_FILE_CHANGED', permanent: true });
  });

  it('refuses a second file that would push the message over 18 MiB', () => {
    const context = issuedInvoice('billing@j-aautomation.com');
    const second = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(18 * 1024 * 1024, 0x20)]);
    recordOverflow(context, second);
    const frozen = invoiceReceiptsOverflowDocument(context.f.sqlite, context.invoiceId, sha(context.invoicePdf));
    expect(() =>
      resolveMailDelivery(context.f.sqlite, queue(context, [frozen!]), undefined, { documentRoot: context.root }),
    ).toThrow();
  });
});
