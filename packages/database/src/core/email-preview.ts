import { createHash } from 'node:crypto';
import { canonicalJobJson } from '../domains/jobs/job-contract.ts';

/**
 * Firm rule (owner, 2026-12-04): the app never sends an email by itself. Every
 * email is first shown to the person who asked for it (exact subject and text,
 * attachment names, every recipient) and is queued only after they accept.
 *
 * The preview shown in the confirmation dialog and the message the delivery
 * worker sends are built by the same functions in this file. The dialog hands
 * back the fingerprint of what it showed; the queueing function recomputes the
 * preview and refuses when the fingerprints differ, and the worker checks it
 * once more before talking to SMTP.
 */
export type EmailPreviewKind =
  | 'invoice'
  | 'invitation'
  | 'public-inquiry'
  | 'worker-message'
  | 'project-documents';

export type EmailPreviewAttachment = Readonly<{
  filename: string;
  byteLength: number;
  sha256: string;
}>;

export type EmailPreview = Readonly<{
  kind: EmailPreviewKind;
  to: readonly string[];
  cc: readonly string[];
  subject: string;
  body: string;
  attachments: readonly EmailPreviewAttachment[];
}>;

export type ConfirmedEmailPreview = EmailPreview & Readonly<{ fingerprint: string }>;

export class EmailConfirmationError extends Error {
  readonly code: 'EMAIL_CONFIRMATION_REQUIRED' | 'EMAIL_PREVIEW_CHANGED';
  constructor(code: EmailConfirmationError['code']) {
    super(
      code === 'EMAIL_CONFIRMATION_REQUIRED'
        ? 'Email confirmation required'
        : 'The email changed after it was previewed. Review it again before sending.',
    );
    this.name = 'EmailConfirmationError';
    this.code = code;
  }
}

const FINGERPRINT = /^[a-f0-9]{64}$/u;

export function emailPreviewFingerprint(preview: EmailPreview): string {
  return createHash('sha256')
    .update(
      canonicalJobJson({
        version: 1,
        kind: preview.kind,
        to: [...preview.to],
        cc: [...preview.cc],
        subject: preview.subject,
        body: preview.body,
        attachments: preview.attachments.map((attachment) => ({
          filename: attachment.filename,
          byteLength: attachment.byteLength,
          sha256: attachment.sha256,
        })),
      }),
    )
    .digest('hex');
}

export function withEmailFingerprint(preview: EmailPreview): ConfirmedEmailPreview {
  return { ...preview, fingerprint: emailPreviewFingerprint(preview) };
}

export function isEmailFingerprint(value: unknown): value is string {
  return typeof value === 'string' && FINGERPRINT.test(value);
}

/**
 * Server-side gate used by every queueing function: an explicit
 * `emailConfirmed: true` plus the fingerprint of the exact preview the user
 * accepted. Returns the fingerprint to store with the outbox row.
 */
export function assertEmailConfirmed(
  preview: EmailPreview,
  input: Readonly<{ emailConfirmed?: unknown; emailFingerprint?: unknown }>,
): string {
  if (input.emailConfirmed !== true || !isEmailFingerprint(input.emailFingerprint))
    throw new EmailConfirmationError('EMAIL_CONFIRMATION_REQUIRED');
  const fingerprint = emailPreviewFingerprint(preview);
  if (fingerprint !== input.emailFingerprint)
    throw new EmailConfirmationError('EMAIL_PREVIEW_CHANGED');
  return fingerprint;
}

/** Same name as the portal download: "<invoice number>.pdf". */
export function invoiceAttachmentFilename(invoiceNumber: string): string {
  return `${invoiceNumber.replace(/[^a-zA-Z0-9_-]/gu, '_')}.pdf`;
}

export function invoiceEmailCopy(
  invoiceNumber: string,
  revisionNumber?: number | null,
): { subject: string; body: string } {
  return revisionNumber && revisionNumber > 1
    ? {
        subject: `J&A Automation corrected invoice ${invoiceNumber}`,
        body: `Please find the corrected J&A Automation invoice ${invoiceNumber} (version ${revisionNumber}) attached. It replaces the earlier version.`,
      }
    : {
        subject: `J&A Automation invoice ${invoiceNumber}`,
        body: 'Please find your J&A Automation invoice attached.',
      };
}

/**
 * A file frozen for an e-mail: the name shown and sent, its size and sha256. The receipts
 * "second file" of an invoice (origin `receipts_overflow`, see invoice-receipts-overflow.ts)
 * travels in the same list but is not a project file; it is marked by `origin` (queue path) or
 * `receiptsOverflow` (mail worker).
 */
export type EmailDocumentAttachmentInput = Readonly<{
  filename: string;
  byteLength: number;
  sha256: string;
  documentId?: string;
  origin?: string;
  receiptsOverflow?: boolean;
}>;

/**
 * True for the invoice's receipts second file. The mail worker builds that file without a
 * `documentId` (project files always carry one) and with its bytes in `content`; that shape is
 * accepted too, so the worker's rebuilt preview matches the queued one even before it sets
 * `receiptsOverflow` itself.
 */
export function isReceiptsOverflowAttachment(document: EmailDocumentAttachmentInput): boolean {
  if (document.origin === 'receipts_overflow' || document.receiptsOverflow === true) return true;
  return document.documentId === undefined && 'content' in (document as object);
}

/**
 * Attachment names as sent: each project file keeps its own name, and a name already used in
 * the same e-mail (compared without case) becomes "name (2).ext", "name (3).ext", ...
 */
export function uniqueAttachmentNames(
  filenames: readonly string[],
  taken: readonly string[] = [],
): string[] {
  const used = new Set(taken.map((name) => name.toLowerCase()));
  return filenames.map((filename) => {
    const dot = filename.lastIndexOf('.');
    const stem = dot > 0 ? filename.slice(0, dot) : filename;
    const extension = dot > 0 ? filename.slice(dot) : '';
    let candidate = filename;
    for (let index = 2; used.has(candidate.toLowerCase()); index += 1)
      candidate = `${stem} (${index})${extension}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

function documentAttachments(
  documents: readonly EmailDocumentAttachmentInput[],
  taken: readonly string[],
): EmailPreviewAttachment[] {
  const names = uniqueAttachmentNames(
    documents.map((document) => document.filename),
    taken,
  );
  return documents.map((document, index) => ({
    filename: names[index]!,
    byteLength: document.byteLength,
    sha256: document.sha256,
  }));
}

/** The line added to the invoice text when project files travel with it. */
export function invoiceDocumentsLine(count: number): string {
  return count === 1 ? 'Also attached: 1 project file.' : `Also attached: ${count} project files.`;
}

/** The line added when the receipts did not fit in the invoice PDF and go as their own file. */
export const INVOICE_RECEIPTS_OVERFLOW_LINE =
  'Receipts that did not fit in the invoice PDF are attached as a separate file.';

/**
 * The extra lines of the invoice text: the count of project files the sender chose (never the
 * receipts second file), then the receipts line when that file is attached. Empty when neither.
 */
export function invoiceAttachmentLines(documents: readonly EmailDocumentAttachmentInput[]): string[] {
  const overflow = documents.some(isReceiptsOverflowAttachment);
  const projectFiles = documents.filter((document) => !isReceiptsOverflowAttachment(document)).length;
  return [
    ...(projectFiles ? [invoiceDocumentsLine(projectFiles)] : []),
    ...(overflow ? [INVOICE_RECEIPTS_OVERFLOW_LINE] : []),
  ];
}

/**
 * The invoice e-mail. Without `documents` the result is exactly the historical preview, so
 * fingerprints of rows queued before project files existed stay valid.
 */
export function invoiceEmailPreview(input: {
  invoiceNumber: string;
  revisionNumber?: number | null;
  recipient: string;
  pdfSha256: string;
  pdfByteLength: number;
  documents?: readonly EmailDocumentAttachmentInput[];
}): EmailPreview {
  const copy = invoiceEmailCopy(input.invoiceNumber, input.revisionNumber);
  const pdf: EmailPreviewAttachment = {
    filename: invoiceAttachmentFilename(input.invoiceNumber),
    byteLength: input.pdfByteLength,
    sha256: input.pdfSha256,
  };
  const documents = input.documents ?? [];
  const lines = invoiceAttachmentLines(documents);
  return {
    kind: 'invoice',
    to: [input.recipient],
    cc: [],
    subject: copy.subject,
    body: lines.length ? `${copy.body}\n\n${lines.join('\n')}` : copy.body,

    attachments: [pdf, ...documentAttachments(documents, [pdf.filename])],
  };
}

export const PROJECT_DOCUMENTS_SUBJECT_MAX = 200;
export const PROJECT_DOCUMENTS_BODY_MAX = 5000;

/**
 * The subject and text the sender typed for "Send project files". Subject: 1..200 characters,
 * one line. Text: 1..5000 characters, line endings normalised to "\n", no other control
 * characters except tab.
 */
export function projectDocumentsEmailCopy(input: {
  subject: unknown;
  body: unknown;
}): { subject: string; body: string } {
  const subject = typeof input.subject === 'string' ? input.subject.normalize('NFC').trim() : '';
  if (
    !subject ||
    subject.length > PROJECT_DOCUMENTS_SUBJECT_MAX ||
    [...subject].some((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code < 32 || code === 127;
    })
  )
    throw new Error(`Write a subject of 1 to ${PROJECT_DOCUMENTS_SUBJECT_MAX} characters on one line.`);
  const body =
    typeof input.body === 'string'
      ? input.body.normalize('NFC').replace(/\r\n|\r/gu, '\n').replace(/\s+$/u, '').replace(/^\n+/u, '')
      : '';
  if (
    !body.trim() ||
    body.length > PROJECT_DOCUMENTS_BODY_MAX ||
    [...body].some((character) => {
      const code = character.codePointAt(0) ?? 0;
      return (code < 32 && code !== 10 && code !== 9) || code === 127;
    })
  )
    throw new Error(`Write a message of 1 to ${PROJECT_DOCUMENTS_BODY_MAX} characters.`);
  return { subject, body };
}

/**
 * "Send project files": the sender's own subject and text, an optional invoice PDF first,
 * then the chosen project files in the order chosen.
 */
export function projectDocumentsEmailPreview(input: {
  recipient: string;
  subject: string;
  body: string;
  documents: readonly EmailDocumentAttachmentInput[];
  invoice?: Readonly<{ invoiceNumber: string; pdfSha256: string; pdfByteLength: number }> | null;
}): EmailPreview {
  const copy = projectDocumentsEmailCopy(input);
  const pdf: EmailPreviewAttachment[] = input.invoice
    ? [
        {
          filename: invoiceAttachmentFilename(input.invoice.invoiceNumber),
          byteLength: input.invoice.pdfByteLength,
          sha256: input.invoice.pdfSha256,
        },
      ]
    : [];
  return {
    kind: 'project-documents',
    to: [input.recipient],
    cc: [],
    subject: copy.subject,
    body: copy.body,
    attachments: [
      ...pdf,
      ...documentAttachments(
        input.documents,
        pdf.map((attachment) => attachment.filename),
      ),
    ],
  };
}

/** The secret link is never part of a preview or a fingerprint. */
export const INVITATION_LINK_PLACEHOLDER = '[single-use activation link]';

export function invitationEmailPreview(input: {
  email: string;
  expiresInDays: number;
  link?: string;
}): EmailPreview {
  const days = input.expiresInDays === 1 ? '1 day' : `${input.expiresInDays} days`;
  return {
    kind: 'invitation',
    to: [input.email],
    cc: [],
    subject: 'J&A Automation invitation',
    body: `You have been invited to J&A Automation. Open this single-use link within ${days} to choose your name and password:\n${input.link ?? INVITATION_LINK_PLACEHOLDER}`,
    attachments: [],
  };
}

const PUBLIC_INQUIRY_SUBJECTS: Readonly<Record<string, string>> = {
  contact: 'New website contact request',
  support: 'New website support request',
  'project-inquiry': 'New project inquiry',
  'technical-support': 'New technical support request',
  'career-interest': 'New career inquiry',
  aquarex: 'New Aquarex inquiry',
};

/** Consent bookkeeping is not part of what the visitor wrote. */
const PUBLIC_INQUIRY_INTERNAL_KEYS = new Set([
  'emailConfirmed',
  'emailFingerprint',
  'emailChoice',
  'emailPreview',
  'website',
]);

export function publicInquiryEmailPreview(input: {
  kind: string;
  payload: Record<string, unknown>;
  recipient: string;
}): EmailPreview {
  const safePayload = Object.fromEntries(
    Object.entries(input.payload)
      .filter(([key]) => !PUBLIC_INQUIRY_INTERNAL_KEYS.has(key))
      .map(([key, value]) => [
        key.slice(0, 80),
        typeof value === 'string' ? value.slice(0, 8_000) : value,
      ]),
  );
  return {
    kind: 'public-inquiry',
    to: [input.recipient],
    cc: [],
    subject: PUBLIC_INQUIRY_SUBJECTS[input.kind] ?? 'New J&A Automation website inquiry',
    body: `A new ${input.kind} request was submitted through j-aautomation.com.\n\n${JSON.stringify(safePayload, null, 2)}`,
    attachments: [],
  };
}

/**
 * R5: the e-mail copy of a typed message to one worker. The text is built by
 * `workerMessageEmail` (@ja/domain) from the stored message; no attachments.
 */
export function workerMessageEmailPreview(input: {
  to: string;
  subject: string;
  body: string;
}): EmailPreview {
  return {
    kind: 'worker-message',
    to: [input.to],
    cc: [],
    subject: input.subject,
    body: input.body,
    attachments: [],
  };
}

/**
 * One confirmation can cover several e-mails (a message to many workers). The
 * dialog shows each of them; the batch fingerprint is the hash of the sorted
 * per-e-mail fingerprints, and each outbox row stores its own fingerprint so
 * the delivery worker checks it like any other e-mail.
 */
export function emailBatchFingerprint(previews: readonly EmailPreview[]): string {
  return createHash('sha256')
    .update(
      canonicalJobJson({
        version: 1,
        batch: previews.map((preview) => emailPreviewFingerprint(preview)).sort(),
      }),
    )
    .digest('hex');
}

/**
 * `assertEmailConfirmed` for one confirmation that covers several e-mails.
 * Returns the batch fingerprint; throws EmailConfirmationError otherwise.
 */
export function assertEmailBatchConfirmed(
  previews: readonly EmailPreview[],
  input: Readonly<{ emailConfirmed?: unknown; emailFingerprint?: unknown }>,
): string {
  if (input.emailConfirmed !== true || !isEmailFingerprint(input.emailFingerprint))
    throw new EmailConfirmationError('EMAIL_CONFIRMATION_REQUIRED');
  const fingerprint = emailBatchFingerprint(previews);
  if (fingerprint !== input.emailFingerprint)
    throw new EmailConfirmationError('EMAIL_PREVIEW_CHANGED');
  return fingerprint;
}
