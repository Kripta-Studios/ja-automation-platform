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
export type EmailPreviewKind = 'invoice' | 'invitation' | 'public-inquiry' | 'worker-message';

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

export function invoiceEmailPreview(input: {
  invoiceNumber: string;
  revisionNumber?: number | null;
  recipient: string;
  pdfSha256: string;
  pdfByteLength: number;
}): EmailPreview {
  return {
    kind: 'invoice',
    to: [input.recipient],
    cc: [],
    ...invoiceEmailCopy(input.invoiceNumber, input.revisionNumber),
    attachments: [
      {
        filename: invoiceAttachmentFilename(input.invoiceNumber),
        byteLength: input.pdfByteLength,
        sha256: input.pdfSha256,
      },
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
