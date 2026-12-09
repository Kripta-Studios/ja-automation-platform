import {
  EMAIL_MESSAGE_ATTACHMENTS_MAX_BYTES,
  PrivateFileProofError,
  emailPreviewFingerprint,
  hasEmailConsent,
  invitationEmailPreview,
  invoiceEmailPreview,
  projectDocumentsEmailPreview,
  publicInquiryEmailPreview,
  readFrozenEmailDocumentsForDelivery,
  readVerifiedPrivateFile,
  workerMessageEmailPreview,
  type EmailPreview,
} from '@ja/database';
import { workerMessageEmail, type WorkerMessageTopic } from '@ja/domain';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  readFileSync,
  realpathSync,
  lstatSync,
  openSync,
  closeSync,
  fstatSync,
  constants,
} from 'node:fs';
import { resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openInvitationToken } from './invitation-mail-token.ts';
import net, { type Socket } from 'node:net';
import tls, { type TLSSocket } from 'node:tls';
import type { DatabaseSync } from 'node:sqlite';

const CORPORATE_DOMAIN = 'j-aautomation.com';
const MAX_WEBHOOK_BYTES = 256 * 1024;
const SMTP_TIMEOUT_MS = 15_000;
/**
 * Largest raw attachment total one message may carry: the same 18 MiB budget the queue side
 * checks (invoice PDF + project files + receipts second file). Base64 makes it about 24.9 MB
 * on the wire, under the usual 25 MB recipient limits.
 */
const MAX_MESSAGE_ATTACHMENT_BYTES = EMAIL_MESSAGE_ATTACHMENTS_MAX_BYTES;
/** Whole encoded message (base64 with CRLF every 76 characters, plus headers and text). */
const MAX_ENCODED_MESSAGE_BYTES = Math.ceil(MAX_MESSAGE_ATTACHMENT_BYTES / 57) * 78 + 512 * 1024;
const MAX_ATTACHMENTS = 22;
/** Matches INVOICE_RECEIPTS_OVERFLOW_ARTIFACT_TYPE (database invoices/invoice-receipts-overflow.ts). */
const RECEIPTS_OVERFLOW_ARTIFACT_TYPE = 'invoice_receipts_overflow';

type SmtpSocket = Socket | TLSSocket;

export type SignedOutboxRequest = Readonly<{
  eventId: string;
  topic:
    | 'notification.email.requested'
    | 'public-inquiry.received'
    | 'invitation.created'
    | 'invoice.issued'
    | 'invoice.email.requested'
    | 'worker-message.email.requested'
    | 'project-documents.email.requested';
  aggregateId: string;
  idempotencyKey: string;
  attempts: number;
  payload: Record<string, unknown>;
}>;

export type MailDelivery = Readonly<{
  recipient: string;
  subject: string;
  body: string;
  messageId: string;
  /** Where replies go (From stays the authenticated no-reply account). */
  replyTo?: string;
  /** In order: the invoice PDF (if any), then project files. Names are UTF-8 (NFC). */
  attachments?: ReadonlyArray<MailAttachment>;
}>;

/**
 * A failure that will fail the same way on every retry (the data no longer matches what was
 * confirmed, a voided invoice, a used invitation, an SMTP 5xx for this message). The outbox
 * row is failed at once instead of being retried for an hour.
 */
export class PermanentDeliveryError extends Error {
  readonly code: string;
  constructor(code: string, message: string = code) {
    super(message);
    this.name = 'PermanentDeliveryError';
    this.code = code;
  }
}

/** A complete negative SMTP reply, with the step it answered. */
export class SmtpRejectedError extends Error {
  readonly smtpCode: number;
  readonly stage: 'greeting' | 'ehlo' | 'starttls' | 'auth' | 'envelope' | 'data' | 'quit';
  constructor(smtpCode: number, stage: SmtpRejectedError['stage']) {
    super(`SMTP rejected command (${smtpCode})`);
    this.name = 'SmtpRejectedError';
    this.smtpCode = smtpCode;
    this.stage = stage;
  }
}

export type MailAttachment = Readonly<{ filename: string; mediaType: string; content: Buffer }>;

const requiredText = (value: unknown, field: string, maximum = 512): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum)
    throw new Error(`Invalid ${field}`);
  if (/\r|\n/u.test(value)) throw new Error(`Invalid ${field}`);
  return value.trim();
};

const recipientAddress = (value: unknown, field: string): string => {
  const address = requiredText(value, field, 254).toLowerCase();
  const parts = address.split('@');
  const local = parts[0] ?? '';
  const domain = parts[1] ?? '';
  if (
    parts.length !== 2 ||
    local.length > 64 ||
    !/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/u.test(local) ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(domain)
  )
    throw new Error(`Invalid ${field}`);
  return address;
};

export const corporateAddress = (value: unknown, field: string): string => {
  const address = requiredText(value, field, 320).toLowerCase();
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@j-aautomation\.com$/u.test(address))
    throw new Error(`${field} must be a corporate J&A mailbox`);
  return address;
};

export const verifyOutboxSignature = (
  body: string,
  signatureHeader: string | null,
  secret: string | undefined,
): boolean => {
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) return false;
  const match = /^sha256=([a-f0-9]{64})$/u.exec(signatureHeader ?? '');
  const suppliedHex = match?.[1];
  if (!suppliedHex) return false;
  const supplied = Buffer.from(suppliedHex, 'hex');
  const expected = createHmac('sha256', secret).update(body, 'utf8').digest();
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
};

export const parseSignedOutboxRequest = (body: string): SignedOutboxRequest => {
  if (Buffer.byteLength(body, 'utf8') > MAX_WEBHOOK_BYTES)
    throw new Error('Webhook body is too large');
  const value = JSON.parse(body) as Record<string, unknown>;
  const topic = requiredText(value.topic, 'topic', 128);
  if (
    ![
      'notification.email.requested',
      'public-inquiry.received',
      'invitation.created',
      'invoice.issued',
      'invoice.email.requested',
      'worker-message.email.requested',
      'project-documents.email.requested',
    ].includes(topic)
  )
    throw new Error('Unsupported outbox topic');
  if (
    !Number.isSafeInteger(value.attempts) ||
    Number(value.attempts) < 1 ||
    Number(value.attempts) > 1_000
  )
    throw new Error('Invalid attempts');
  if (!value.payload || typeof value.payload !== 'object' || Array.isArray(value.payload))
    throw new Error('Invalid payload');
  return {
    eventId: requiredText(value.eventId, 'eventId'),
    topic: topic as SignedOutboxRequest['topic'],
    aggregateId: requiredText(value.aggregateId, 'aggregateId'),
    idempotencyKey: requiredText(value.idempotencyKey, 'idempotencyKey'),
    attempts: Number(value.attempts),
    payload: value.payload as Record<string, unknown>,
  };
};

type DeliveryInvoicePdf = {
  invoiceNumber: string;
  /** The corrected version sent (2, 3 ...), or null for the issued invoice. */
  revisionNumber: number | null;
  projectId: string;
  pdfSha256: string;
  content: Buffer;
};

/**
 * The invoice PDF the person confirmed: the invoice must still be issued, the requester an
 * active owner/finance user, and the bytes (read without following symlinks) must match the
 * frozen sha256.
 */
const readInvoicePdfForDelivery = (
  sqlite: DatabaseSync,
  invoiceId: string,
  requestedBy: string,
  requestedRevision: unknown,
  pdfSha256: unknown,
  documentRoot: string | undefined,
): DeliveryInvoicePdf => {
  const invoice = sqlite
    .prepare(
      "SELECT i.project_id,i.invoice_number,i.pdf_storage_key,i.pdf_sha256,i.pdf_byte_length FROM invoice i JOIN user u ON u.id=? WHERE i.id=? AND i.state IN ('issued','sent','partially_paid','paid','overdue') AND i.pdf_status='ready' AND u.status='active' AND u.role IN ('owner_admin','finance_admin')",
    )
    .get(requestedBy, invoiceId) as
    | {
        project_id: string;
        invoice_number: string;
        pdf_storage_key: string;
        pdf_sha256: string;
        pdf_byte_length: number;
      }
    | undefined;
  // A corrected invoice (migration 0092) is sent as the version that was requested.
  const revisionNumber = Number(requestedRevision ?? 1);
  let corrected = false;
  if (invoice && Number.isSafeInteger(revisionNumber) && revisionNumber > 1) {
    const version = sqlite
      .prepare(
        `SELECT r.invoice_number,p.storage_key,p.sha256,p.byte_length FROM invoice_revision r
           JOIN invoice_revision_pdf p ON p.revision_id=r.id
          WHERE r.invoice_id=? AND r.revision_number=?`,
      )
      .get(invoiceId, revisionNumber) as
      | { invoice_number: string; storage_key: string; sha256: string; byte_length: number }
      | undefined;
    if (!version) throw new Error('Invoice PDF unavailable');
    invoice.invoice_number = version.invoice_number;
    invoice.pdf_storage_key = version.storage_key;
    invoice.pdf_sha256 = version.sha256;
    invoice.pdf_byte_length = version.byte_length;
    corrected = true;
  }
  if (
    !invoice ||
    invoice.pdf_sha256 !== pdfSha256 ||
    !documentRoot ||
    !/^[a-f0-9]{64}$/u.test(invoice.pdf_sha256)
  )
    throw new Error('Invoice PDF unavailable');
  const key = invoice.pdf_storage_key;
  if (
    !key ||
    key.includes('\\') ||
    key.startsWith('/') ||
    key.split('/').some((part) => !part || part === '.' || part === '..')
  )
    throw new Error('Invalid invoice storage key');
  const root = realpathSync(documentRoot);
  let path = root;
  for (const part of key.split('/')) {
    path = resolve(path, part);
    if (lstatSync(path).isSymbolicLink()) throw new Error('Invoice storage symlink rejected');
  }
  if (!realpathSync(path).startsWith(root + sep)) throw new Error('Invoice storage escape');
  const stat = lstatSync(path);
  if (
    !stat.isFile() ||
    stat.size !== invoice.pdf_byte_length ||
    stat.size <= 0 ||
    stat.size > MAX_MESSAGE_ATTACHMENT_BYTES
  )
    throw new Error('Invalid invoice PDF size');
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  let content: Buffer;
  try {
    const opened = fstatSync(descriptor);
    if (
      !opened.isFile() ||
      opened.size !== stat.size ||
      opened.dev !== stat.dev ||
      opened.ino !== stat.ino
    )
      throw new Error('Invoice PDF changed during read');
    content = readFileSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
  if (
    content.subarray(0, 5).toString() !== '%PDF-' ||
    createHash('sha256').update(content).digest('hex') !== invoice.pdf_sha256
  )
    throw new Error('Invoice PDF integrity mismatch');
  return {
    invoiceNumber: invoice.invoice_number,
    revisionNumber: corrected ? revisionNumber : null,
    projectId: invoice.project_id,
    pdfSha256: invoice.pdf_sha256,
    content,
  };
};

/** A usable Reply-To address, or undefined (never a no-reply mailbox). */
const replyAddress = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  try {
    const address = recipientAddress(value, 'reply-to');
    return /^(?:no-?reply|do-?not-?reply)@/u.test(address) ? undefined : address;
  } catch {
    return undefined;
  }
};

/**
 * Reply-To of an invoice e-mail: the company e-mail printed on the PDF being sent (issuer
 * settings, frozen in the issued or corrected snapshot), else the configured fallback.
 */
const invoiceReplyTo = (
  sqlite: DatabaseSync,
  invoiceId: string,
  revisionNumber: number | null,
  fallback: string | undefined,
): string | undefined => {
  const row = (
    revisionNumber
      ? sqlite
          .prepare('SELECT snapshot_json FROM invoice_revision WHERE invoice_id=? AND revision_number=?')
          .get(invoiceId, revisionNumber)
      : sqlite.prepare('SELECT snapshot_json FROM invoice WHERE id=?').get(invoiceId)
  ) as { snapshot_json: string | null } | undefined;
  let printed: unknown;
  try {
    const snapshot = JSON.parse(row?.snapshot_json ?? '{}') as Record<string, unknown>;
    const company = (snapshot.companyInfo ?? snapshot.company_info) as Record<string, unknown> | undefined;
    printed = company && typeof company === 'object' ? company.email : undefined;
  } catch {
    printed = undefined;
  }
  return replyAddress(printed) ?? replyAddress(fallback);
};

type DeliveryDocument = Readonly<{
  filename: string;
  byteLength: number;
  sha256: string;
  mediaType: string;
  content: Buffer;
  /** The invoice's receipts second file (not counted as a project file in the text). */
  receiptsOverflow?: boolean;
}>;


/**
 * Frozen files of an invoice e-mail, in payload order. The receipts second file of this exact
 * invoice PDF (origin receipts_overflow, see invoice-receipts-overflow.ts) is part of the
 * invoice: it is checked against its own record and read here; every other file goes through
 * the project-file rules.
 */
const readInvoiceEmailDocuments = (
  sqlite: DatabaseSync,
  documentRoot: string | undefined,
  payloadDocuments: unknown,
  pdf: DeliveryInvoicePdf,
  invoiceId: string,
  requestedBy: string,
): DeliveryDocument[] => {
  if (payloadDocuments === undefined) return [];
  if (!Array.isArray(payloadDocuments)) throw new Error('Invalid frozen documents');
  const overflow = sqlite
    .prepare(
      `SELECT id,storage_key,sha256,byte_length,media_type,state FROM document
        WHERE artifact_type=? AND json_extract(artifact_metadata_json,'$.invoiceId')=?
          AND json_extract(artifact_metadata_json,'$.invoicePdfSha256')=?`,
    )
    .all(RECEIPTS_OVERFLOW_ARTIFACT_TYPE, invoiceId, pdf.pdfSha256) as Array<{
    id: string;
    storage_key: string;
    sha256: string;
    byte_length: number;
    media_type: string;
    state: string;
  }>;
  const overflowIds = new Set(overflow.map((row) => row.id));
  const isOverflow = (item: unknown): boolean =>
    Boolean(item) &&
    typeof item === 'object' &&
    overflowIds.has(String((item as Record<string, unknown>).documentId ?? ''));
  const overflowItems = payloadDocuments.filter(isOverflow) as Array<Record<string, unknown>>;
  const projectItems = payloadDocuments.filter((item) => !isOverflow(item));
  let overflowBytes = 0;
  const overflowFiles = new Map<string, DeliveryDocument>();
  for (const item of overflowItems) {
    const row = overflow.find((candidate) => candidate.id === item.documentId)!;
    const filename = item.filename;
    if (
      overflowFiles.has(row.id) ||
      typeof filename !== 'string' ||
      !filename.trim() ||
      filename.length > 255 ||
      /[\u0000-\u001f\u007f/\\]/u.test(filename) ||
      row.state !== 'committed' ||
      row.media_type !== 'application/pdf' ||
      item.mediaType !== 'application/pdf' ||
      item.sha256 !== row.sha256 ||
      Number(item.byteLength) !== Number(row.byte_length)
    )
      throw new PermanentDeliveryError('INVOICE_RECEIPTS_FILE_CHANGED', 'Invoice receipts file unavailable');
    if (!documentRoot) throw new Error('Invoice receipts file unavailable');
    let content: Buffer;
    try {
      content = readVerifiedPrivateFile(
        documentRoot,
        row.storage_key,
        row.sha256,
        Number(row.byte_length),
        MAX_MESSAGE_ATTACHMENT_BYTES,
      );
    } catch (cause) {
      if (cause instanceof PrivateFileProofError)
        throw new PermanentDeliveryError('INVOICE_RECEIPTS_FILE_CHANGED', 'Invoice receipts file integrity mismatch');
      throw cause;
    }
    if (content.subarray(0, 5).toString('latin1') !== '%PDF-')
      throw new PermanentDeliveryError('INVOICE_RECEIPTS_FILE_CHANGED', 'Invoice receipts file integrity mismatch');
    overflowBytes += content.length;
    overflowFiles.set(row.id, {
      // Not a project file: the invoice text names it separately (core/email-preview.ts).
      receiptsOverflow: true,
      filename,

      byteLength: content.length,
      sha256: row.sha256,
      mediaType: 'application/pdf',
      content,
    });
  }
  const projectFiles = readFrozenEmailDocumentsForDelivery(
    sqlite,
    documentRoot,
    payloadDocuments.length === projectItems.length ? payloadDocuments : projectItems,
    {
      projectId: pdf.projectId,
      requestedBy,
      otherAttachmentBytes: pdf.content.length + overflowBytes,
    },
  );
  if (pdf.content.length + overflowBytes > MAX_MESSAGE_ATTACHMENT_BYTES)
    throw new PermanentDeliveryError('MESSAGE_TOO_LARGE', 'Attachments exceed the message size limit');
  const byId = new Map<string, DeliveryDocument>(overflowFiles);
  for (const file of projectFiles) byId.set(file.documentId, file);
  return payloadDocuments.map(
    (item) => byId.get(String((item as Record<string, unknown>).documentId ?? ''))!,
  );
};

/** Pair each built attachment with the exact name the preview (and fingerprint) carries. */
const namedAttachments = (
  previewed: EmailPreview,
  files: ReadonlyArray<Readonly<{ mediaType: string; content: Buffer }>>,
): MailAttachment[] => {
  if (previewed.attachments.length !== files.length) throw new Error('EMAIL_PREVIEW_MISMATCH');
  return files.map((file, index) => ({
    filename: previewed.attachments[index]!.filename,
    mediaType: file.mediaType,
    content: file.content,
  }));
};

export const resolveMailDelivery = (
  sqlite: DatabaseSync,
  request: SignedOutboxRequest,
  formRecipient: string | undefined,
  options: Readonly<{
    authSecret?: string | undefined;
    documentRoot?: string | undefined;
    publicOrigin?: string | undefined;
    publicBasePath?: string | undefined;
    /** JA_MAIL_REPLY_TO: Reply-To for invoice / project-file e-mails with no company e-mail. */
    replyTo?: string | undefined;
  }> = {},
): MailDelivery | 'already-delivered' => {
  const event = sqlite
    .prepare(
      `SELECT topic,aggregate_id,idempotency_key,delivered_at,failed_at,payload_json
         FROM outbox_event
        WHERE id=?`,
    )
    .get(request.eventId) as
    | {
        payload_json: string;
        topic: string;
        aggregate_id: string;
        idempotency_key: string;
        delivered_at: string | null;
        failed_at: string | null;
      }
    | undefined;
  if (
    !event ||
    event.topic !== request.topic ||
    event.aggregate_id !== request.aggregateId ||
    event.idempotency_key !== request.idempotencyKey
  )
    throw new Error('Outbox event does not match the signed request');
  if (event.delivered_at) return 'already-delivered';
  if (event.failed_at) throw new Error('Outbox event is not deliverable');

  const payload = JSON.parse(event.payload_json) as Record<string, unknown>;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    throw new Error('Invalid stored event payload');
  if (!hasEmailConsent(request.topic, payload)) throw new Error('EMAIL_NOT_CONFIRMED');
  // The worker may enrich an inquiry request; mail content and identity always
  // come from the database, never from a signed caller's substituted values.
  let attachments: MailAttachment[] = [];
  let replyTo: string | undefined;
  let recipient: string;
  let copy: { subject: string; body: string };
  // What the person saw and accepted in the confirmation dialog; recomputed
  // from the database below and compared with the stored fingerprint.
  let previewed: EmailPreview | undefined;
  if (request.topic === 'notification.email.requested' || request.topic === 'invoice.issued') {
    // In-app notices only: the app never emails these by itself.
    throw new Error('EMAIL_NOT_CONFIRMED');
  } else if (request.topic === 'invitation.created') {
    const invitation = sqlite
      .prepare('SELECT email,token_hash,role,expires_at,used_at FROM invitation WHERE id=?')
      .get(request.aggregateId) as
      | {
          email: string;
          token_hash: string;
          role: string;
          expires_at: string;
          used_at: string | null;
        }
      | undefined;
    if (
      !invitation ||
      invitation.used_at ||
      !Number.isFinite(Date.parse(invitation.expires_at)) ||
      Date.parse(invitation.expires_at) <= Date.now() ||
      payload.invitationId !== request.aggregateId ||
      payload.email !== invitation.email ||
      payload.role !== invitation.role ||
      payload.expiresAt !== invitation.expires_at
    )
      throw new Error('Invitation is unavailable');
    const token = openInvitationToken(
      requiredText(payload.encryptedToken, 'encryptedToken', 1024),
      request.aggregateId,
      options.authSecret,
    );
    if (
      !/^[A-Za-z0-9_-]{43}$/u.test(token) ||
      createHash('sha256').update(token).digest('hex') !== invitation.token_hash
    )
      throw new Error('Invitation token mismatch');
    const origin = new URL(options.publicOrigin ?? 'https://j-aautomation.com');
    if (
      origin.protocol !== 'https:' ||
      origin.username ||
      origin.password ||
      origin.pathname !== '/' ||
      origin.search ||
      origin.hash
    )
      throw new Error('Invalid public origin');
    const base = options.publicBasePath ?? '/j-aautomation';
    if (!/^(?:\/[a-zA-Z0-9_-]+)*$/u.test(base)) throw new Error('Invalid public base path');
    recipient = recipientAddress(invitation.email, 'invitation recipient');
    const expiresInDays = Number(payload.expiresInDays);
    if (!Number.isSafeInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 14)
      throw new Error('Invitation is unavailable');
    previewed = invitationEmailPreview({ email: recipient, expiresInDays });
    const sent = invitationEmailPreview({
      email: recipient,
      expiresInDays,
      link: `${origin.origin}${base}/app/invite/${token}`,
    });
    copy = { subject: sent.subject, body: sent.body };
  } else if (request.topic === 'invoice.email.requested') {
    if (payload.invoiceId !== request.aggregateId) throw new Error('Invoice identity mismatch');
    const requestedBy = requiredText(payload.requestedBy, 'requestedBy');
    const pdf = readInvoicePdfForDelivery(
      sqlite,
      request.aggregateId,
      requestedBy,
      payload.revisionNumber,
      payload.pdfSha256,
      options.documentRoot,
    );
    recipient = recipientAddress(payload.recipient, 'invoice recipient');
    // Project files (and the receipts second file) frozen with this invoice e-mail (none on
    // older rows).
    if (payload.documents !== undefined && payload.projectId !== pdf.projectId)
      throw new Error('Project identity mismatch');
    const documents = readInvoiceEmailDocuments(
      sqlite,
      options.documentRoot,
      payload.documents,
      pdf,
      request.aggregateId,
      requestedBy,
    );
    replyTo = invoiceReplyTo(sqlite, request.aggregateId, pdf.revisionNumber, options.replyTo);
    previewed = invoiceEmailPreview({
      invoiceNumber: pdf.invoiceNumber,
      revisionNumber: pdf.revisionNumber,
      recipient,
      pdfSha256: pdf.pdfSha256,
      pdfByteLength: pdf.content.length,
      ...(documents.length ? { documents } : {}),
    });
    // Same name as the portal download: "<invoice number>.pdf", then the project files.
    attachments = namedAttachments(previewed, [
      { mediaType: 'application/pdf', content: pdf.content },
      ...documents,
    ]);
    copy = { subject: previewed.subject, body: previewed.body };
  } else if (request.topic === 'project-documents.email.requested') {
    // Project files (and optionally one invoice PDF) the sender previewed and accepted.
    if (payload.projectId !== request.aggregateId) throw new Error('Project identity mismatch');
    const requestedBy = requiredText(payload.requestedBy, 'requestedBy');
    const requester = sqlite
      .prepare('SELECT role,status FROM user WHERE id=?')
      .get(requestedBy) as { role?: string; status?: string } | undefined;
    if (
      requester?.status !== 'active' ||
      (requester.role !== 'owner_admin' && requester.role !== 'finance_admin')
    )
      throw new Error('Project files requester is no longer allowed');
    if (!sqlite.prepare('SELECT 1 FROM project WHERE id=?').get(request.aggregateId))
      throw new Error('Project is unavailable');
    let pdf: DeliveryInvoicePdf | null = null;
    if (payload.invoice !== undefined) {
      const invoice = payload.invoice as Record<string, unknown> | null;
      if (!invoice || typeof invoice !== 'object' || Array.isArray(invoice))
        throw new Error('Invalid invoice reference');
      pdf = readInvoicePdfForDelivery(
        sqlite,
        requiredText(invoice.invoiceId, 'invoiceId'),
        requestedBy,
        invoice.revisionNumber,
        invoice.pdfSha256,
        options.documentRoot,
      );
      if (pdf.projectId !== request.aggregateId) throw new Error('Invoice belongs to another project');
    }
    recipient = recipientAddress(payload.recipient, 'project files recipient');
    const documents = readFrozenEmailDocumentsForDelivery(
      sqlite,
      options.documentRoot,
      payload.documents,
      { projectId: request.aggregateId, requestedBy, otherAttachmentBytes: pdf?.content.length ?? 0 },
    );
    if (!documents.length) throw new Error('Project files are missing');
    replyTo = pdf
      ? invoiceReplyTo(
          sqlite,
          requiredText((payload.invoice as Record<string, unknown>).invoiceId, 'invoiceId'),
          pdf.revisionNumber,
          options.replyTo,
        )
      : replyAddress(options.replyTo);
    previewed = projectDocumentsEmailPreview({
      recipient,
      subject: typeof payload.subject === 'string' ? payload.subject : '',
      body: typeof payload.body === 'string' ? payload.body : '',
      documents,
      invoice: pdf
        ? {
            invoiceNumber: pdf.invoiceNumber,
            pdfSha256: pdf.pdfSha256,
            pdfByteLength: pdf.content.length,
          }
        : null,
    });
    attachments = namedAttachments(previewed, [
      ...(pdf ? [{ mediaType: 'application/pdf', content: pdf.content }] : []),
      ...documents,
    ]);
    copy = { subject: previewed.subject, body: previewed.body };
  } else if (request.topic === 'worker-message.email.requested') {
    // R5: the e-mail copy of a typed message. Sent only because the sender previewed and
    // accepted this exact text; recipient and text are read again from the database and must
    // give the same preview (and fingerprint) the sender accepted, or nothing is sent.
    const messageId = requiredText(payload.messageId, 'payload.messageId');
    if (messageId !== request.aggregateId)
      throw new Error('Worker message identity does not match the outbox event');
    const row = sqlite
      .prepare(
        `SELECT m.topic,m.date_from,m.date_to,m.body,u.email,s.name sender_name,p.name project_name
           FROM worker_message m
           JOIN user u ON u.id=m.recipient_user_id
           JOIN user s ON s.id=m.sender_user_id
           LEFT JOIN project p ON p.id=m.project_id
          WHERE m.id=? AND m.recipient_user_id=? AND m.status='open' AND m.email_copy=1
            AND u.status='active' AND u.email_verified=1`,
      )
      .get(messageId, requiredText(payload.userId, 'payload.userId')) as
      | {
          topic: WorkerMessageTopic;
          date_from: string | null;
          date_to: string | null;
          body: string | null;
          email: string;
          sender_name: string;
          project_name: string | null;
        }
      | undefined;
    if (!row) throw new Error('Worker message recipient is unavailable');
    recipient = recipientAddress(row.email, 'worker message recipient');
    const email = workerMessageEmail(String(payload.locale ?? 'en'), {
      topic: row.topic,
      projectName: row.project_name,
      dateFrom: row.date_from,
      dateTo: row.date_to,
      body: row.body,
      senderName: row.sender_name?.trim() || 'J&A Automation',
    });
    previewed = workerMessageEmailPreview({
      to: recipient,
      subject: email.subject,
      body: email.text,
    });
    copy = { subject: previewed.subject, body: previewed.body };
  } else {
    recipient = corporateAddress(formRecipient, 'JA_FORM_RECIPIENT');
    if (payload.inquiryId !== request.aggregateId)
      throw new Error('Inquiry identity does not match the stored event');
    const row = sqlite
      .prepare('SELECT kind,payload_json FROM public_inquiry WHERE id=?')
      .get(request.aggregateId) as { kind: string; payload_json: string } | undefined;
    if (!row) throw new Error('Inquiry is unavailable');
    const inquiry = JSON.parse(row.payload_json) as Record<string, unknown>;
    previewed = publicInquiryEmailPreview({ kind: row.kind, payload: inquiry, recipient });
    // Replies to the notice go to the visitor who wrote it.
    replyTo = replyAddress(inquiry.email);
    copy = { subject: previewed.subject, body: previewed.body };
  }
  // Only what was previewed and accepted is ever sent.
  if (!previewed || emailPreviewFingerprint(previewed) !== payload.emailFingerprint)
    throw new Error('EMAIL_PREVIEW_MISMATCH');

  const digest = createHash('sha256').update(request.idempotencyKey).digest('hex').slice(0, 40);
  return {
    recipient,
    ...(replyTo && replyTo !== recipient ? { replyTo } : {}),
    ...(attachments.length ? { attachments } : {}),
    subject: copy.subject,
    body: copy.body,
    messageId: `<ja-${digest}@${CORPORATE_DOMAIN}>`,
  };
};

type ResponseReader = Readonly<{
  read: () => Promise<{ code: number; lines: string[] }>;
  detach: () => void;
  attach: (socket: SmtpSocket) => void;
}>;

const responseReader = (initialSocket: SmtpSocket): ResponseReader => {
  type Response = { code: number; lines: string[] };
  type Pending = { resolve: (response: Response) => void; reject: (error: Error) => void };
  let socket: SmtpSocket | undefined;
  let buffered = '';
  let currentLines: string[] = [];
  let terminalError: Error | undefined;
  const queued: Response[] = [];
  const pending: Pending[] = [];
  const dispatch = (response: Response) => {
    const waiter = pending.shift();
    if (waiter) waiter.resolve(response);
    else queued.push(response);
  };
  const consume = () => {
    for (;;) {
      const newline = buffered.indexOf('\n');
      if (newline < 0) return;
      const line = buffered.slice(0, newline).replace(/\r$/u, '');
      buffered = buffered.slice(newline + 1);
      if (!/^\d{3}[ -]/u.test(line)) continue;
      currentLines.push(line);
      if (line[3] === ' ') {
        dispatch({ code: Number(line.slice(0, 3)), lines: currentLines });
        currentLines = [];
      }
    }
  };
  const fail = (message: string) => {
    terminalError ??= new Error(message);
    for (const waiter of pending.splice(0)) waiter.reject(terminalError);
  };
  const onData = (chunk: Buffer | string) => {
    buffered += chunk.toString();
    consume();
  };
  const onError = () => fail('SMTP connection failed');
  const onTimeout = () => fail('SMTP connection timed out');
  const onClose = () => fail('SMTP connection closed unexpectedly');
  const detach = () => {
    if (socket) {
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('timeout', onTimeout);
      socket.off('close', onClose);
    }
    socket = undefined;
    buffered = '';
    currentLines = [];
    queued.splice(0);
    terminalError = undefined;
  };
  const attach = (nextSocket: SmtpSocket) => {
    detach();
    socket = nextSocket;
    nextSocket.on('data', onData);
    nextSocket.on('error', onError);
    nextSocket.on('timeout', onTimeout);
    nextSocket.on('close', onClose);
  };
  const read = (): Promise<Response> => {
    const response = queued.shift();
    if (response) return Promise.resolve(response);
    if (terminalError) return Promise.reject(terminalError);
    if (!socket) return Promise.reject(new Error('SMTP response reader is detached'));
    return new Promise((resolve, reject) => pending.push({ resolve, reject }));
  };
  attach(initialSocket);
  return { read, detach, attach };
};

const expectCode = async (
  reader: ResponseReader,
  allowed: readonly number[],
  stage: SmtpRejectedError['stage'],
) => {
  const response = await reader.read();
  if (!allowed.includes(response.code)) throw new SmtpRejectedError(response.code, stage);
  return response;
};

/** RFC 5322 date with a numeric zone: "Tue, 08 Dec 2026 19:05:00 +0000". */
export const rfc5322Date = (date: Date = new Date()): string =>
  date.toUTCString().replace(/ GMT$/u, ' +0000');

const writeLine = (socket: SmtpSocket, line: string): Promise<void> =>
  new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      socket.off('error', onError);
      socket.off('timeout', onTimeout);
      socket.off('close', onClose);
    };
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    };
    const onError = () => fail('SMTP write failed');
    const onTimeout = () => fail('SMTP write timed out');
    const onClose = () => fail('SMTP connection closed during write');
    socket.once('error', onError);
    socket.once('timeout', onTimeout);
    socket.once('close', onClose);
    socket.write(`${line}\r\n`, (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(new Error('SMTP write failed'));
      else resolve();
    });
  });

const quotedPrintableBody = (value: string): string =>
  value
    .replace(/\r\n|\r/gu, '\n')
    .split('\n')
    .flatMap((line) => {
      const tokens = [...Buffer.from(line, 'utf8')].map((byte) =>
        (byte >= 33 && byte <= 60) || (byte >= 62 && byte <= 126)
          ? String.fromCharCode(byte)
          : `=${byte.toString(16).toUpperCase().padStart(2, '0')}`,
      );
      if (tokens.length === 0) return [''];
      const encoded: string[] = [];
      let current = '';
      for (const token of tokens) {
        if (current.length + token.length > 75) {
          encoded.push(`${current}=`);
          current = '';
        }
        current += token;
      }
      encoded.push(current);
      return encoded;
    })
    .map((line) => (line.startsWith('.') ? `.${line}` : line))
    .join('\r\n');

/**
 * RFC 2047: non-ASCII subjects as encoded-words of at most 75 characters, split on character
 * boundaries (45 UTF-8 bytes each, 39 for the first) and folded with CRLF + space, so no header
 * line is over 76 characters.
 */
const encodedSubject = (value: string): string => {
  if (/^[\x20-\x7E]+$/u.test(value)) return value;
  const words: string[] = [];
  let current = '';
  for (const character of value) {
    // The first word shares its line with "Subject: " (39 bytes -> 64 characters, 73 per line).
    if (Buffer.byteLength(current + character, 'utf8') > (words.length ? 45 : 39)) {
      words.push(current);
      current = '';
    }
    current += character;
  }
  if (current) words.push(current);
  return words
    .map((word) => `=?UTF-8?B?${Buffer.from(word, 'utf8').toString('base64')}?=`)
    .join('\r\n ');
};

/**
 * ASCII fallback for old mail readers: accents dropped, anything else unsafe becomes "_", at
 * most 60 characters (extension kept) so its header line stays short. The full name travels
 * in `filename*`.
 */
const asciiFilename = (value: string): string => {
  const ascii =
    value
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/gu, '')
      .replace(/[^A-Za-z0-9._ ()-]/gu, '_')
      .replace(/\s+/gu, ' ')
      .trim() || 'attachment';
  if (ascii.length <= 60) return ascii;
  const extension = /\.[A-Za-z0-9]{1,8}$/u.exec(ascii)?.[0] ?? '';
  return `${ascii.slice(0, 60 - extension.length).trimEnd()}${extension}`;
};

/**
 * RFC 2231 `filename*` (UTF-8, percent-encoded): one parameter up to 60 characters, else
 * continuations of at most 50 characters, never inside a %XX escape, so every header line stays short.
 */
const extendedFilenameParameters = (value: string): string[] => {
  const encoded = encodeURIComponent(value.normalize('NFC')).replace(
    /[!'()*]/gu,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  if (encoded.length <= 60) return [`filename*=UTF-8''${encoded}`];
  const tokens = encoded.match(/%[0-9A-F]{2}|[^%]/gu) ?? [];
  const chunks: string[] = [];
  let current = '';
  for (const token of tokens) {
    if (current.length + token.length > 50) {
      chunks.push(current);
      current = '';
    }
    current += token;
  }
  if (current) chunks.push(current);
  return chunks.map((chunk, index) => `filename*${index}*=${index === 0 ? "UTF-8''" : ''}${chunk}`);
};

const MEDIA_TYPE = /^(?:application|image|text)\/[a-z0-9][a-z0-9.+-]{0,80}$/u;

/** One base64 MIME part per attachment, with its own media type and UTF-8 name. */
export const attachmentPartLines = (attachment: MailAttachment, boundary: string): string[] => {
  const fallback = asciiFilename(attachment.filename).replace(/"/gu, '_');
  return [
    `--${boundary}`,
    `Content-Type: ${attachment.mediaType};\r\n name="${fallback}"`,
    `Content-Disposition: attachment;\r\n filename="${fallback}";\r\n ${extendedFilenameParameters(
      attachment.filename,
    ).join(';\r\n ')}`,
    'Content-Transfer-Encoding: base64',
    '',
    attachment.content.toString('base64').match(/.{1,76}/gu)?.join('\r\n') ?? '',
  ];
};

const validAttachments = (attachments: ReadonlyArray<MailAttachment>): ReadonlyArray<MailAttachment> => {
  if (attachments.length > MAX_ATTACHMENTS) throw new Error('Too many attachments');
  let total = 0;
  for (const attachment of attachments) {
    if (
      typeof attachment.filename !== 'string' ||
      !attachment.filename.trim() ||
      attachment.filename.length > 255 ||
      [...attachment.filename].some((character) => {
        const code = character.codePointAt(0) ?? 0;
        return code < 32 || code === 127;
      }) ||
      !MEDIA_TYPE.test(attachment.mediaType) ||
      !Buffer.isBuffer(attachment.content) ||
      attachment.content.length === 0
    )
      throw new Error('Invalid attachment');
    total += attachment.content.length;
  }
  if (total > MAX_MESSAGE_ATTACHMENT_BYTES)
    throw new PermanentDeliveryError('MESSAGE_TOO_LARGE', 'Attachments exceed the message size limit');
  return attachments;
};

const smtpCredential = (value: string | undefined, field: string, maximum: number): string => {
  if (
    !value ||
    Buffer.byteLength(value, 'utf8') < 16 ||
    value.length > maximum ||
    /[\0\r\n]/u.test(value)
  )
    throw new Error(`${field} is required`);
  return value;
};

export class SmtpDeliveryUncertainError extends Error {
  constructor() {
    super('SMTP_DELIVERY_UNCERTAIN');
  }
}

export const sendStalwartMail = async (
  delivery: MailDelivery,
  options: Readonly<{
    smtpUrl: string | undefined;
    username?: string | undefined;
    password?: string | undefined;
    from?: string | undefined;
    rejectUnauthorized?: boolean | undefined;
    timeoutMs?: number | undefined;
  }>,
): Promise<void> => {
  if (!options.smtpUrl) throw new Error('JA_SMTP_URL is required');
  const url = new URL(options.smtpUrl);
  if (
    url.protocol !== 'smtp:' ||
    url.username ||
    url.password ||
    (url.pathname && url.pathname !== '/') ||
    url.search ||
    url.hash
  )
    throw new Error('JA_SMTP_URL must be an uncredentialed smtp:// host URL');
  if (!['mx1.j-aautomation.com', '127.0.0.1', 'localhost'].includes(url.hostname))
    throw new Error('JA_SMTP_URL must target the local Stalwart service');
  const port = url.port ? Number(url.port) : 587;
  if (port !== 587 && options.rejectUnauthorized !== false)
    throw new Error('Local Stalwart submission must use SMTP port 587');
  const timeoutMs = options.timeoutMs ?? SMTP_TIMEOUT_MS;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60_000)
    throw new Error('Invalid SMTP timeout');
  const recipient = recipientAddress(delivery.recipient, 'recipient');
  const replyTo =
    delivery.replyTo === undefined ? undefined : recipientAddress(delivery.replyTo, 'reply-to');
  requiredText(delivery.subject, 'subject', 512);
  const attachments = validAttachments(delivery.attachments ?? []);
  if (
    !/^<ja-[a-z0-9-]+@j-aautomation\.com>$/u.test(delivery.messageId) &&
    !/^<[a-z0-9-]+@j-aautomation\.com>$/u.test(delivery.messageId)
  )
    throw new Error('Invalid message ID');
  const from = corporateAddress(options.from ?? 'no-reply@j-aautomation.com', 'sender');
  const username = corporateAddress(options.username, 'SMTP username');
  const password = smtpCredential(options.password, 'SMTP password', 4_096);
  if (from !== username) throw new Error('SMTP sender must match the authenticated account');
  const socketRef: { current: SmtpSocket } = {
    current: net.connect({ host: url.hostname, port }),
  };
  socketRef.current.setTimeout(timeoutMs);
  const reader = responseReader(socketRef.current);
  const deadline = setTimeout(() => socketRef.current.destroy(), timeoutMs);
  let dataMayHaveBeenAccepted = false;
  try {
    await expectCode(reader, [220], 'greeting');
    await writeLine(socketRef.current, 'EHLO portal.j-aautomation.com');
    const hello = await expectCode(reader, [250], 'ehlo');
    if (!hello.lines.some((line) => /^250[ -]STARTTLS$/iu.test(line)))
      throw new Error('Local Stalwart SMTP does not advertise STARTTLS');
    await writeLine(socketRef.current, 'STARTTLS');
    await expectCode(reader, [220], 'starttls');
    reader.detach();
    socketRef.current = await new Promise<TLSSocket>((resolve, reject) => {
      const secure = tls.connect({
        socket: socketRef.current,
        servername:
          url.hostname === '127.0.0.1' || url.hostname === 'localhost' ? undefined : url.hostname,
        rejectUnauthorized: options.rejectUnauthorized ?? true,
      });
      secure.setTimeout(timeoutMs);
      let settled = false;
      const cleanup = () => {
        secure.off('secureConnect', onSecure);
        secure.off('error', onError);
        secure.off('timeout', onTimeout);
        secure.off('close', onClose);
      };
      const fail = (message: string) => {
        if (settled) return;
        settled = true;
        cleanup();
        secure.destroy();
        reject(new Error(message));
      };
      const onSecure = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(secure);
      };
      const onError = () => fail('SMTP STARTTLS validation failed');
      const onTimeout = () => fail('SMTP STARTTLS validation timed out');
      const onClose = () => fail('SMTP STARTTLS connection closed unexpectedly');
      secure.once('secureConnect', onSecure);
      secure.once('error', onError);
      secure.once('timeout', onTimeout);
      secure.once('close', onClose);
    });
    reader.attach(socketRef.current);
    await writeLine(socketRef.current, 'EHLO portal.j-aautomation.com');
    const secureHello = await expectCode(reader, [250], 'ehlo');
    if (!secureHello.lines.some((line) => /^250[ -]AUTH(?:\s|$)/iu.test(line)))
      throw new Error('Local Stalwart SMTP does not advertise authentication');
    const authentication = Buffer.from(`\0${username}\0${password}`, 'utf8').toString('base64');
    await writeLine(socketRef.current, `AUTH PLAIN ${authentication}`);
    await expectCode(reader, [235], 'auth');
    await writeLine(socketRef.current, `MAIL FROM:<${from}>`);
    await expectCode(reader, [250], 'envelope');
    await writeLine(socketRef.current, `RCPT TO:<${recipient}>`);
    await expectCode(reader, [250, 251], 'envelope');
    await writeLine(socketRef.current, 'DATA');
    await expectCode(reader, [354], 'data');
    const boundary = `ja-${createHash('sha256').update(delivery.messageId).digest('hex').slice(0, 40)}`;
    const contentLines = attachments.length
      ? [
          `Content-Type: multipart/mixed;\r\n boundary="${boundary}"`,
          '',
          `--${boundary}`,
          'Content-Type: text/plain; charset=UTF-8',
          'Content-Transfer-Encoding: quoted-printable',
          '',
          quotedPrintableBody(delivery.body),
          ...attachments.flatMap((attachment) => attachmentPartLines(attachment, boundary)),
          `--${boundary}--`,
        ]
      : [
          'Content-Type: text/plain; charset=UTF-8',
          'Content-Transfer-Encoding: quoted-printable',
          '',
          quotedPrintableBody(delivery.body),
        ];
    const message = [
      `Date: ${rfc5322Date()}`,
      `Message-ID: ${delivery.messageId}`,
      `From: J&A Automation <${from}>`,
      ...(replyTo ? [`Reply-To: <${replyTo}>`] : []),
      `To: <${recipient}>`,
      `Subject: ${encodedSubject(delivery.subject)}`,
      'MIME-Version: 1.0',
      ...contentLines,
    ].join('\r\n');
    if (Buffer.byteLength(message, 'utf8') > MAX_ENCODED_MESSAGE_BYTES)
      throw new PermanentDeliveryError('MESSAGE_TOO_LARGE', 'Message exceeds the size limit');
    dataMayHaveBeenAccepted = true;
    await writeLine(socketRef.current, `${message}\r\n.`);
    const dataResponse = await reader.read();
    if (dataResponse.code >= 400 && dataResponse.code <= 599) {
      // A complete negative final reply proves the server did not accept DATA.
      dataMayHaveBeenAccepted = false;
      throw new SmtpRejectedError(dataResponse.code, 'data');
    }
    if (dataResponse.code !== 250) throw new SmtpDeliveryUncertainError();
    // SMTP DATA 250 is the authoritative queue acceptance point. QUIT is only
    // connection hygiene: a peer may close immediately after accepting DATA,
    // and treating that close as a failed delivery would retry the same mail.
    await writeLine(socketRef.current, 'QUIT')
      .then(() => expectCode(reader, [221], 'quit'))
      .catch(() => undefined);
  } catch (error) {
    if (dataMayHaveBeenAccepted) throw new SmtpDeliveryUncertainError();
    throw error;
  } finally {
    clearTimeout(deadline);
    reader.detach();
    socketRef.current.destroy();
  }
};

const deliveryClaim = (claimId: string): string =>
  `DELIVERY_IN_PROGRESS:${requiredText(claimId, 'claimId', 128)}`;

export const claimOutboxDelivery = (
  sqlite: DatabaseSync,
  request: SignedOutboxRequest,
  claimId: string,
): 'claimed' | 'already-delivered' => {
  const marker = deliveryClaim(claimId);
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    const event = sqlite
      .prepare('SELECT delivered_at,failed_at,last_error,attempts FROM outbox_event WHERE id=?')
      .get(request.eventId) as
      | {
          delivered_at: string | null;
          failed_at: string | null;
          last_error: string | null;
          attempts: number;
        }
      | undefined;
    if (event?.delivered_at) {
      sqlite.exec('COMMIT');
      return 'already-delivered';
    }
    if (
      !event ||
      event.failed_at ||
      event.attempts !== request.attempts ||
      event.last_error !== null
    )
      throw new Error('Outbox event cannot be claimed for delivery');
    const result = sqlite
      .prepare(
        `UPDATE outbox_event SET last_error=?,lease_until=COALESCE(lease_until,?)
          WHERE id=? AND delivered_at IS NULL AND failed_at IS NULL
            AND attempts=? AND last_error IS NULL`,
      )
      .run(marker, new Date(Date.now() + 60000).toISOString(), request.eventId, request.attempts);
    if (Number(result.changes) !== 1) throw new Error('Outbox delivery claim failed');
    sqlite.exec('COMMIT');
    return 'claimed';
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw error;
  }
};

export const releaseOutboxDeliveryClaim = (
  sqlite: DatabaseSync,
  request: SignedOutboxRequest,
  claimId: string,
): void => {
  sqlite
    .prepare(
      `UPDATE outbox_event SET last_error=NULL
        WHERE id=? AND delivered_at IS NULL AND failed_at IS NULL AND last_error=?`,
    )
    .run(request.eventId, deliveryClaim(claimId));
};

export const markOutboxDelivered = (
  sqlite: DatabaseSync,
  request: SignedOutboxRequest,
  claimId: string,
  deliveredAt = new Date().toISOString(),
): void => {
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    const result = sqlite
      .prepare(
        `UPDATE outbox_event
            SET delivered_at=COALESCE(delivered_at,?),lease_until=NULL,last_error=NULL
          WHERE id=? AND topic=? AND aggregate_id=? AND idempotency_key=?
            AND failed_at IS NULL AND last_error=?`,
      )
      .run(
        deliveredAt,
        request.eventId,
        request.topic,
        request.aggregateId,
        request.idempotencyKey,
        deliveryClaim(claimId),
      );
    if (Number(result.changes) !== 1) throw new Error('Outbox delivery acknowledgement failed');
    const sentPayload =
      request.topic === 'invoice.email.requested' ||
      request.topic === 'project-documents.email.requested'
        ? (JSON.parse(
            (
              sqlite.prepare('SELECT payload_json FROM outbox_event WHERE id=?').get(request.eventId) as {
                payload_json: string;
              }
            ).payload_json,
          ) as {
            requestedBy: string;
            recipient: string;
            recipientInternal?: unknown;
            invoice?: { invoiceId?: unknown };
          })
        : null;
    // The invoice was handed to the mail server: by its own e-mail, or inside a project-files
    // e-mail that carried its PDF to a client address. A project-files copy to a portal
    // account (own copy) does not make the invoice "sent" (review 2026-12-08).
    const internalCopy =
      request.topic === 'project-documents.email.requested' &&
      (sentPayload?.recipientInternal === true ||
        Boolean(
          sqlite
            .prepare('SELECT 1 FROM user WHERE email IS NOT NULL AND LOWER(email)=LOWER(?) LIMIT 1')
            .get(String(sentPayload?.recipient ?? '')),
        ));
    const sentInvoiceId =
      request.topic === 'invoice.email.requested'
        ? request.aggregateId
        : typeof sentPayload?.invoice?.invoiceId === 'string' && !internalCopy
          ? sentPayload.invoice.invoiceId
          : null;
    if (sentPayload && sentInvoiceId) {
      const payload = sentPayload;
      sqlite
        .prepare(
          "INSERT INTO invoice_event(id,invoice_id,event_type,reason,actor_id,occurred_at,idempotency_key) VALUES(?,?,'sent',?,?,?,?)",
        )
        .run(
          randomUUID(),
          sentInvoiceId,
          `SMTP queue accepted for ${recipientAddress(payload.recipient, 'invoice recipient')}`,
          payload.requestedBy,
          deliveredAt,
          `smtp:${request.eventId}`,
        );
      sqlite
        .prepare(
          "UPDATE invoice SET state=CASE WHEN state='issued' THEN 'sent' ELSE state END,sent_at=COALESCE(sent_at,?),updated_at=?,version=version+1 WHERE id=? AND state IN ('issued','sent','partially_paid','paid','overdue')",
        )
        .run(deliveredAt, deliveredAt, sentInvoiceId);
    }
    if (request.topic === 'public-inquiry.received')
      sqlite
        .prepare('UPDATE public_inquiry SET delivered_at=COALESCE(delivered_at,?) WHERE id=?')
        .run(deliveredAt, request.aggregateId);
    sqlite.exec('COMMIT');
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw error;
  }
};

export type DeliveryFailure = Readonly<{ code: string; permanent: boolean }>;

const CONFIGURATION_ERROR =
  /^(?:JA_SMTP_URL|SMTP password|SMTP username|SMTP sender|sender must|Invalid SMTP timeout|Local Stalwart submission|SMTP password file|JA_FORM_RECIPIENT|Invalid public origin|Invalid public base path)/u;

/**
 * Sort a delivery failure: retry what can get better (network, 4xx, storage, configuration,
 * a busy database), fail at once what cannot (the stored data no longer matches what was
 * confirmed, a 5xx from the mail server for this message's sender, recipient or content).
 * `phase` is where it happened: `resolve` = rebuilding the confirmed e-mail from the database.
 */
export const classifyDeliveryFailure = (
  error: unknown,
  phase: 'resolve' | 'send',
): DeliveryFailure => {
  if (error instanceof SmtpDeliveryUncertainError)
    return { code: 'SMTP_DELIVERY_UNCERTAIN', permanent: true };
  if (error instanceof PermanentDeliveryError) return { code: error.code, permanent: true };
  if (error instanceof SmtpRejectedError) {
    if (error.smtpCode >= 500 && (error.stage === 'envelope' || error.stage === 'data'))
      return { code: `SMTP_REJECTED_${error.smtpCode}`, permanent: true };
    // 4xx, and 5xx to EHLO/STARTTLS/AUTH (our own account or server setup): retry.
    return { code: `SMTP_REJECTED_${error.smtpCode}`, permanent: false };
  }
  const message = error instanceof Error ? error.message : '';
  const systemCode = (error as { code?: unknown } | null)?.code;
  if (typeof systemCode === 'string' && /^(?:E[A-Z]+|SQLITE_)/u.test(systemCode))
    return { code: systemCode.startsWith('SQLITE_') ? 'DATABASE_UNAVAILABLE' : 'STORAGE_UNAVAILABLE', permanent: false };
  if (/database is locked|SQLITE_BUSY/iu.test(message)) return { code: 'DATABASE_UNAVAILABLE', permanent: false };
  if (CONFIGURATION_ERROR.test(message)) return { code: 'DELIVERY_CONFIGURATION', permanent: false };
  if (message === 'EMAIL_PREVIEW_MISMATCH' || message === 'EMAIL_NOT_CONFIRMED')
    return { code: message, permanent: true };
  if (phase === 'resolve') return { code: 'DELIVERY_DATA_REJECTED', permanent: true };
  if (/^(?:Invalid attachment|Too many attachments|Invalid message ID|Invalid recipient|Invalid subject|Invalid reply-to)/u.test(message))
    return { code: 'MESSAGE_INVALID', permanent: true };
  if (/^SMTP |^Local Stalwart SMTP/u.test(message)) return { code: 'SMTP_UNAVAILABLE', permanent: false };
  return { code: 'DELIVERY_FAILED', permanent: false };
};

/**
 * Fail an outbox row at once (permanent failure found before the SMTP claim). Only the
 * worker's current attempt may do it: same attempt count, no claim and not finished.
 */
export const failOutboxEventPermanently = (
  sqlite: DatabaseSync,
  request: SignedOutboxRequest,
  code: string,
): boolean =>
  Number(
    sqlite
      .prepare(
        `UPDATE outbox_event SET failed_at=?,lease_until=NULL,last_error=?
          WHERE id=? AND topic=? AND aggregate_id=? AND idempotency_key=? AND attempts=?
            AND delivered_at IS NULL AND failed_at IS NULL AND last_error IS NULL`,
      )
      .run(
        new Date().toISOString(),
        `PERMANENT:${code}`.slice(0, 200),
        request.eventId,
        request.topic,
        request.aggregateId,
        request.idempotencyKey,
        request.attempts,
      ).changes,
  ) === 1;

/**
 * Never release a claim if SMTP acceptance is known or ambiguous. A permanent failure (a 5xx
 * for this message, invalid content) ends the row instead of releasing it for a retry.
 */
export const failOutboxDelivery = (
  sqlite: DatabaseSync,
  request: SignedOutboxRequest,
  claimId: string,
  error: unknown,
  smtpAccepted: boolean,
): void => {
  if (smtpAccepted || error instanceof SmtpDeliveryUncertainError) {
    sqlite
      .prepare(
        "UPDATE outbox_event SET failed_at=?,lease_until=NULL,last_error='SMTP_DELIVERY_UNCERTAIN' WHERE id=? AND delivered_at IS NULL AND failed_at IS NULL AND last_error=?",
      )
      .run(new Date().toISOString(), request.eventId, deliveryClaim(claimId));
    return;
  }
  const failure = classifyDeliveryFailure(error, 'send');
  if (failure.permanent)
    sqlite
      .prepare(
        'UPDATE outbox_event SET failed_at=?,lease_until=NULL,last_error=? WHERE id=? AND delivered_at IS NULL AND failed_at IS NULL AND last_error=?',
      )
      .run(
        new Date().toISOString(),
        `PERMANENT:${failure.code}`.slice(0, 200),
        request.eventId,
        deliveryClaim(claimId),
      );
  else releaseOutboxDeliveryClaim(sqlite, request, claimId);
};
