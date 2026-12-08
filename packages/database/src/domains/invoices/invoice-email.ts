import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { canManageBilling, newId, type Principal } from '@ja/domain';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';
import { assertLiveSession } from '../../core/authorization.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { verifyPrivatePdfArtifact } from '../../core/private-pdf-proof.ts';
import { latestInvoiceRevision } from '../billing/invoice-current-version.ts';
import { INVOICE_RECIPIENTS_MAX } from './invoice-snapshot-presentation.ts';
import {
  EMAIL_MESSAGE_ATTACHMENTS_MAX_BYTES,
  emailDocumentAuditList,
  freezeEmailDocuments,
  invoiceReceiptsAppendixDocumentIds,
  recordEmailDocumentAccess,
  type EmailDocumentSelection,
  type FrozenEmailDocument,
} from '../documents/document-email.ts';
import {
  defaultInvoiceEmailDocumentIds,
  invoiceEmailAttachmentOrigins,
  type InvoiceEmailAttachmentOrigin,
} from './invoice-billed-documents.ts';
import { invoiceReceiptsOverflowDocument } from './invoice-receipts-overflow.ts';
import {
  EmailConfirmationError,
  assertEmailConfirmed,
  emailPreviewFingerprint,
  invoiceEmailPreview,
  isEmailFingerprint,
  withEmailFingerprint,
  type ConfirmedEmailPreview,
  type EmailPreview,
} from '../../core/email-preview.ts';

function authorize(sqlite: DatabaseSync, principal: Principal) {
  const user = sqlite.prepare('SELECT role,status FROM user WHERE id=?').get(principal.userId);
  if (!canManageBilling(principal) || user?.status !== 'active' || user.role !== principal.role)
    throw new AccessDeniedError('Active Finance or Owner account required');
  assertLiveSession(sqlite, principal, AccessDeniedError);
}

export function invoiceEmailRecipient(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > 254 ||
    [...value].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
  )
    throw new ValidationError('Valid invoice recipient required');
  const recipient = value.trim();
  if (
    !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}$/u.test(
      recipient,
    )
  )
    throw new ValidationError('Valid invoice recipient required');
  const [local, domain] = recipient.split('@');
  if (
    local!.length > 64 ||
    local!.startsWith('.') ||
    local!.endsWith('.') ||
    recipient.includes('..')
  )
    throw new ValidationError('Valid invoice recipient required');
  if (
    domain!
      .split('.')
      .some((label) => label.length > 63 || label.startsWith('-') || label.endsWith('-'))
  )
    throw new ValidationError('Valid invoice recipient required');
  return `${local}@${domain}`.toLowerCase();
}

function deliveryStatus(row: {
  delivered_at?: unknown;
  failed_at?: unknown;
  last_error?: unknown;
}) {
  if (String(row.last_error ?? '').startsWith('SMTP_DELIVERY_UNCERTAIN')) return 'uncertain';
  if (String(row.last_error ?? '').startsWith('DELIVERY_IN_PROGRESS:')) return 'sending';
  return row.delivered_at
    ? 'accepted'
    : row.failed_at
      ? 'failed'
      : row.last_error
        ? 'retrying'
        : 'queued';
}

export type SendableInvoice = {
  invoiceId: string;
  projectId: string;
  invoiceNumber: string;
  revisionNumber: number | null;
  pdfSha256: string;
  pdfByteLength: number;
};

/** The issued invoice (or its current corrected version) with a verified, ready PDF. */
export function loadSendableInvoice(sqlite: DatabaseSync, invoiceId: string): SendableInvoice {
  const invoice = sqlite
    .prepare(
      `SELECT id,project_id,invoice_number,pdf_status,pdf_storage_key,pdf_sha256,pdf_byte_length
    FROM invoice WHERE id=? AND state IN ('issued','sent','partially_paid','paid','overdue')`,
    )
    .get(invoiceId);
  // A corrected invoice is sent as its current version (migration 0092).
  const revision = invoice ? latestInvoiceRevision(sqlite, invoiceId) : null;
  if (revision && invoice) {
    if (!revision.pdf)
      throw new ValidationError('The PDF of the corrected version is not ready yet');
    Object.assign(invoice, {
      invoice_number: revision.invoiceNumber,
      pdf_status: 'ready',
      pdf_storage_key: revision.pdf.storageKey,
      pdf_sha256: revision.pdf.sha256,
      pdf_byte_length: revision.pdf.byteLength,
    });
  }
  if (!invoice?.invoice_number || invoice.pdf_status !== 'ready')
    throw new ValidationError('Issued invoice with ready PDF required');
  if (Number(invoice.pdf_byte_length) > EMAIL_MESSAGE_ATTACHMENTS_MAX_BYTES)
    throw new ValidationError('Invoice PDF exceeds email size limit');
  try {
    verifyPrivatePdfArtifact({
      storageKey: String(invoice.pdf_storage_key ?? ''),
      sha256: String(invoice.pdf_sha256 ?? ''),
      byteLength: Number(invoice.pdf_byte_length),
    });
  } catch {
    throw new ValidationError('Invoice PDF integrity verification failed');
  }
  return {
    invoiceId,
    projectId: String(invoice.project_id),
    invoiceNumber: String(invoice.invoice_number),
    revisionNumber: revision ? revision.revisionNumber : null,
    pdfSha256: String(invoice.pdf_sha256),
    pdfByteLength: Number(invoice.pdf_byte_length),
  };
}

/**
 * Project files chosen to travel with this invoice, frozen by sha256 (document-email.ts):
 * same project, not already in the invoice PDF, total size with the PDF within the limit.
 * `selection` absent (a caller that posts no file list): the billed documents ticked by
 * default (invoice-billed-documents.ts); a default file that fails its check is left out so
 * the preview and the queue agree. An explicit empty list sends the PDF only.
 */
export function freezeInvoiceEmailDocuments(
  sqlite: DatabaseSync,
  principal: Principal,
  invoice: SendableInvoice,
  selection: EmailDocumentSelection | undefined,
  options: Readonly<{ pairedInvoiceId?: string }> = {},
): FrozenEmailDocument[] {
  // The receipts "second file" announced by this exact PDF (invoice-receipts-overflow.ts) is
  // part of the invoice: always attached, right after the PDF, on every queue path. It is not
  // a project file (no 15 MiB project-file limit, no tick) but counts toward the 18 MiB message.
  const overflow = invoiceReceiptsOverflowDocument(sqlite, invoice.invoiceId, invoice.pdfSha256);
  const invoiceBytes = invoice.pdfByteLength + (overflow?.byteLength ?? 0);
  if (invoiceBytes > EMAIL_MESSAGE_ATTACHMENTS_MAX_BYTES)
    throw new ValidationError('The invoice and its receipts file are too large for one email');
  const withOverflow = (files: FrozenEmailDocument[]): FrozenEmailDocument[] =>
    overflow ? [overflow, ...files] : files;
  // A caller may post back the previewed list (pair queue): the second file is never a project file.
  const projectIds = (ids: readonly string[] | undefined) =>
    (ids ?? []).filter((id) => id !== overflow?.documentId);
  const freeze = (documentIds: readonly string[]) =>
    freezeEmailDocuments(sqlite, principal, {
      documentIds,
      sensitiveConfirmedIds: projectIds(selection?.sensitiveConfirmedIds),
      projectId: invoice.projectId,
      excludeDocumentIds: invoiceReceiptsAppendixDocumentIds(sqlite, invoice.invoiceId),
      otherAttachmentBytes: invoiceBytes,
    });
  if (selection === undefined) {
    const ids = defaultInvoiceEmailDocumentIds(sqlite, principal, invoice.invoiceId, {
      pdfByteLength: invoiceBytes,
      ...(options.pairedInvoiceId ? { pairedInvoiceId: options.pairedInvoiceId } : {}),
    });
    if (!ids.length) return withOverflow([]);
    try {
      return withOverflow(freeze(ids));
    } catch (cause) {
      if (!(cause instanceof ValidationError)) throw cause;
      const usable = ids.filter((id) => {
        try {
          freeze([id]);
          return true;
        } catch {
          return false;
        }
      });
      return withOverflow(usable.length ? freeze(usable) : []);
    }
  }
  const chosen = projectIds(selection.documentIds);
  if (!chosen.length) return withOverflow([]);
  return withOverflow(
    freezeEmailDocuments(sqlite, principal, {
      ...selection,
      documentIds: chosen,
      sensitiveConfirmedIds: projectIds(selection.sensitiveConfirmedIds),
      projectId: invoice.projectId,
      excludeDocumentIds: invoiceReceiptsAppendixDocumentIds(sqlite, invoice.invoiceId),
      otherAttachmentBytes: invoiceBytes,
    }),
  );
}

function previewFor(
  invoice: SendableInvoice,
  recipient: string,
  documents: readonly FrozenEmailDocument[] = [],
): EmailPreview {
  return invoiceEmailPreview({
    invoiceNumber: invoice.invoiceNumber,
    revisionNumber: invoice.revisionNumber,
    recipient,
    pdfSha256: invoice.pdfSha256,
    pdfByteLength: invoice.pdfByteLength,
    ...(documents.length ? { documents } : {}),
  });
}

const recipientList = (value: unknown, label: string) => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ValidationError(`${label} must be a list`);
  return [...new Set(value.map((item) => invoiceEmailRecipient(item)))];
};

/** To and CC as they will be sent: valid, de-duplicated, CC without To, "Send me a copy" added. */
export function normalizeInvoiceEmailRecipients(
  sqlite: DatabaseSync,
  principal: Principal,
  input: Readonly<{ to: unknown; cc?: unknown; copyMe?: boolean }>,
): { to: string[]; cc: string[] } {
  const to = recipientList(input.to, 'Send to');
  let cc = recipientList(input.cc, 'Copy to').filter((address) => !to.includes(address));
  if (!to.length) throw new ValidationError('Add at least one person.');
  if (input.copyMe) {
    let own: string | null = null;
    try {
      own = invoiceEmailRecipient(
        (
          sqlite.prepare('SELECT email FROM user WHERE id=?').get(principal.userId) as
            | { email?: string }
            | undefined
        )?.email,
      );
    } catch {
      own = null;
    }
    if (!own) throw new ValidationError('Your account has no e-mail address for a copy.');
    if (!to.includes(own) && !cc.includes(own)) cc = [...cc, own];
  }
  if (to.length > INVOICE_RECIPIENTS_MAX || cc.length > INVOICE_RECIPIENTS_MAX)
    throw new ValidationError(`Use at most ${INVOICE_RECIPIENTS_MAX} addresses in each list.`);
  return { to, cc };
}

/**
 * The preview for several addresses (send form: To and CC). The mail worker sends one
 * message per address, each identical to `previewFor(invoice, address)`; with one To and
 * no CC this is exactly `previewFor`, so both paths share one fingerprint.
 */
function recipientsPreviewFor(
  invoice: SendableInvoice,
  to: readonly string[],
  cc: readonly string[],
  documents: readonly FrozenEmailDocument[] = [],
): EmailPreview {
  return { ...previewFor(invoice, to[0]!, documents), to: [...to], cc: [...cc] };
}

type InvoiceEmailPreviewInput = Readonly<{
  invoiceId: string;
  /** One address (billing list, corrected invoice). */
  recipient?: string;
  /** The send form: 1..5 "To", 0..5 "CC", "Send me a copy". */
  to?: unknown;
  cc?: unknown;
  copyMe?: boolean;
  /** Project files to attach (ids + the sensitive ones the person ticked); absent = defaults. */
  documents?: EmailDocumentSelection;
  /** The other invoice of an hours + expenses pair sent together (default ticks, pair rule). */
  pairedInvoiceId?: string;
}>;

function previewRecipients(
  sqlite: DatabaseSync,
  principal: Principal,
  input: InvoiceEmailPreviewInput,
): { to: string[]; cc: string[] } {
  return input.to === undefined
    ? { to: [invoiceEmailRecipient(input.recipient)], cc: [] }
    : normalizeInvoiceEmailRecipients(sqlite, principal, {
        to: input.to,
        cc: input.cc,
        copyMe: input.copyMe,
      });
}

/**
 * What the confirmation dialog shows: exact subject, text, attachment name and
 * recipients. Read only; nothing is queued.
 */
export function previewInvoiceEmail(
  sqlite: DatabaseSync,
  principal: Principal,
  input: InvoiceEmailPreviewInput,
): ConfirmedEmailPreview & {
  invoiceId: string;
  invoiceNumber: string;
  revisionNumber: number | null;
  /** Each address gets its own e-mail (the mail worker sends one message per address). */
  separateDeliveries: true;
  /** The project files frozen for this preview, in attachment order after the invoice PDF. */
  documents: FrozenEmailDocument[];
} {
  authorize(sqlite, principal);
  const { to, cc } = previewRecipients(sqlite, principal, input);
  const invoice = loadSendableInvoice(sqlite, input.invoiceId);
  const documents = freezeInvoiceEmailDocuments(sqlite, principal, invoice, input.documents, {
    pairedInvoiceId: input.pairedInvoiceId,
  });
  return {
    ...withEmailFingerprint(recipientsPreviewFor(invoice, to, cc, documents)),
    invoiceId: input.invoiceId,
    invoiceNumber: invoice.invoiceNumber,
    revisionNumber: invoice.revisionNumber,
    separateDeliveries: true,
    documents,
  };
}

type InvoiceEmailDelivery = { id: string; status: string; recipient: string; inserted?: boolean };

/**
 * Inserts one confirmed delivery. `emailFingerprint` is the single-address preview the
 * worker recomputes before SMTP; `confirmedFingerprint` is what the dialog showed (the
 * same value when the dialog had one address). Call inside the queueing transaction,
 * after `assertEmailConfirmed`.
 */
function insertConfirmedInvoiceEmail(
  sqlite: DatabaseSync,
  principal: Principal,
  invoiceId: string,
  invoice: SendableInvoice,
  recipient: string,
  confirmedFingerprint: string,
  kind?: 'to' | 'cc',
  documents: readonly FrozenEmailDocument[] = [],
  origins: readonly InvoiceEmailAttachmentOrigin[] = [],
): InvoiceEmailDelivery {
  const preview = previewFor(invoice, recipient, documents);
  const emailFingerprint = emailPreviewFingerprint(preview);
  const { pdfSha256, revisionNumber } = invoice;
  const key = `invoice-email:v2:${createHash('sha256')
    .update(JSON.stringify([invoiceId, recipient, pdfSha256, emailFingerprint]))
    .digest('hex')}`;
  const existing = sqlite.prepare('SELECT * FROM outbox_event WHERE idempotency_key=?').get(key);
  if (existing) {
    const payload = JSON.parse(String(existing.payload_json));
    if (
      existing.topic !== 'invoice.email.requested' ||
      existing.aggregate_id !== invoiceId ||
      payload.invoiceId !== invoiceId ||
      payload.recipient !== recipient ||
      payload.pdfSha256 !== pdfSha256 ||
      payload.emailFingerprint !== emailFingerprint
    )
      throw new ConflictError('Invoice email idempotency conflict');
    return { id: String(existing.id), status: deliveryStatus(existing), recipient };
  }
  const id = newId();
  const timestamp = new Date().toISOString();
  const batch = confirmedFingerprint !== emailFingerprint;
  sqlite
    .prepare(
      'INSERT INTO outbox_event(id,topic,aggregate_id,idempotency_key,payload_json,available_at,created_at) VALUES(?,?,?,?,?,?,?)',
    )
    .run(
      id,
      'invoice.email.requested',
      invoiceId,
      key,
      JSON.stringify({
        emailConfirmed: true,
        emailFingerprint,
        invoiceId,
        recipient,
        requestedBy: principal.userId,
        pdfSha256,
        ...(revisionNumber ? { revisionNumber } : {}),
        ...(batch ? { confirmedPreviewFingerprint: confirmedFingerprint } : {}),
        ...(kind ? { recipientKind: kind } : {}),
        // Frozen project files (document-email.ts); absent on rows without files.
        ...(documents.length ? { projectId: invoice.projectId, documents } : {}),
      }),
      timestamp,
      timestamp,
    );
  recordAuditEvent(sqlite, principal, 'invoice.send', 'invoice', invoiceId, {
    deliveryMethod: 'email',
    deliveryStatus: 'queued',
    outboxEventId: id,
    recipient,
    pdfSha256,
    emailFingerprint,
    ...(revisionNumber ? { revisionNumber } : {}),
    // What the person saw and accepted in the confirmation dialog.
    emailConfirmed: true,
    confirmedPreviewFingerprint: confirmedFingerprint,
    subject: preview.subject,
    attachment: preview.attachments[0]?.filename ?? null,
    ...(kind ? { recipientKind: kind } : {}),
    ...(documents.length
      ? {
          projectId: invoice.projectId,
          attachments: preview.attachments.map((attachment) => attachment.filename),
          documents: emailDocumentAuditList(documents),
          // Ticked by default (billed reports) or chosen by the person, with tier and reason.
          ...(origins.length ? { attachmentOrigins: origins } : {}),
        }
      : {}),
  });
  return { id, status: 'queued', recipient, inserted: true };
}

function assertConfirmed(preview: EmailPreview, input: Readonly<{ emailConfirmed?: unknown; emailFingerprint?: unknown }>) {
  if (input.emailConfirmed !== true || !isEmailFingerprint(input.emailFingerprint))
    throw new ValidationError('Email confirmation required');
  try {
    return assertEmailConfirmed(preview, input);
  } catch (cause) {
    if (cause instanceof EmailConfirmationError) throw new ValidationError(cause.message);
    throw cause;
  }
}

/**
 * Explicit user command only: the caller must pass `emailConfirmed: true` and
 * the fingerprint of the preview the user accepted. Enqueueing never asserts
 * that mail has been transmitted.
 */
export function queueInvoiceEmail(
  sqlite: DatabaseSync,
  principal: Principal,
  input: {
    invoiceId: string;
    recipient: string;
    emailConfirmed?: boolean;
    emailFingerprint?: string;
    /** Absent: the billed documents ticked by default. */
    documents?: EmailDocumentSelection;
    pairedInvoiceId?: string;
  },
) {
  return runImmediateTransaction(sqlite, 'invoice-email', () => {
    authorize(sqlite, principal);
    if (input.emailConfirmed !== true || !isEmailFingerprint(input.emailFingerprint))
      throw new ValidationError('Email confirmation required');
    const recipient = invoiceEmailRecipient(input.recipient);
    const invoice = loadSendableInvoice(sqlite, input.invoiceId);
    const pairing = { pairedInvoiceId: input.pairedInvoiceId };
    const documents = freezeInvoiceEmailDocuments(sqlite, principal, invoice, input.documents, pairing);
    const emailFingerprint = assertConfirmed(previewFor(invoice, recipient, documents), input);
    const origins = invoiceEmailAttachmentOrigins(sqlite, input.invoiceId, documents, pairing);
    const { inserted, ...delivery } = insertConfirmedInvoiceEmail(
      sqlite,
      principal,
      input.invoiceId,
      invoice,
      recipient,
      emailFingerprint,
      undefined,
      documents,
      origins,
    );
    if (inserted)
      recordEmailDocumentAccess(sqlite, principal, documents, {
        projectId: invoice.projectId,
        invoiceId: input.invoiceId,
        topic: 'invoice.email.requested',
        to: [recipient],
        cc: [],
        outboxEventIds: [delivery.id],
        confirmedPreviewFingerprint: emailFingerprint,
      });
    return delivery;
  });
}

/**
 * The send form: every "To" and "CC" address the dialog showed, each as its own delivery,
 * in one transaction (all or none). Same rule as `queueInvoiceEmail`: `emailConfirmed:
 * true` plus the fingerprint of `previewInvoiceEmail` for exactly these addresses.
 * Call inside a transaction (see `queueInvoiceEmailToRecipients`).
 */
export function queueConfirmedInvoiceEmailRecipients(
  sqlite: DatabaseSync,
  principal: Principal,
  input: Readonly<{
    invoiceId: string;
    to: readonly string[];
    cc: readonly string[];
    emailConfirmed?: boolean;
    emailFingerprint?: unknown;
    /** Absent: the billed documents ticked by default. */
    documents?: EmailDocumentSelection;
    pairedInvoiceId?: string;
  }>,
): Array<InvoiceEmailDelivery & { kind: 'to' | 'cc' }> {
  authorize(sqlite, principal);
  if (input.emailConfirmed !== true || !isEmailFingerprint(input.emailFingerprint))
    throw new ValidationError('Email confirmation required');
  if (!input.to.length) throw new ValidationError('Add at least one person.');
  const invoice = loadSendableInvoice(sqlite, input.invoiceId);
  const pairing = { pairedInvoiceId: input.pairedInvoiceId };
  const documents = freezeInvoiceEmailDocuments(sqlite, principal, invoice, input.documents, pairing);
  const confirmed = assertConfirmed(
    recipientsPreviewFor(invoice, input.to, input.cc, documents),
    input,
  );
  const origins = invoiceEmailAttachmentOrigins(sqlite, input.invoiceId, documents, pairing);
  const deliveries: Array<InvoiceEmailDelivery & { kind: 'to' | 'cc' }> = [];
  const insertedIds: string[] = [];
  const queued = { to: [] as string[], cc: [] as string[] };
  for (const [kind, addresses] of [
    ['to', input.to],
    ['cc', input.cc],
  ] as const)
    for (const recipient of addresses) {
      const { inserted, ...delivery } = insertConfirmedInvoiceEmail(
        sqlite,
        principal,
        input.invoiceId,
        invoice,
        recipient,
        confirmed,
        kind,
        documents,
        origins,
      );
      if (inserted) {
        insertedIds.push(delivery.id);
        queued[kind].push(recipient);
      }
      deliveries.push({ ...delivery, kind });
    }
  recordEmailDocumentAccess(sqlite, principal, documents, {
    projectId: invoice.projectId,
    invoiceId: input.invoiceId,
    topic: 'invoice.email.requested',
    // Only the addresses queued now (an earlier identical request is not counted again).
    to: queued.to,
    cc: queued.cc,
    outboxEventIds: insertedIds,
    confirmedPreviewFingerprint: confirmed,
  });
  return deliveries;
}

export function listInvoiceEmailDeliveries(sqlite: DatabaseSync, principal: Principal) {
  authorize(sqlite, principal);
  return sqlite
    .prepare(
      "SELECT aggregate_id,payload_json,delivered_at,failed_at,last_error,created_at FROM outbox_event WHERE topic='invoice.email.requested' ORDER BY created_at DESC",
    )
    .all()
    .map((row) => ({
      invoiceId: String(row.aggregate_id),
      recipient: String(JSON.parse(String(row.payload_json)).recipient),
      status: deliveryStatus(row),
      acceptedAt: row.delivered_at,
      requestedAt: row.created_at,
    }));
}
