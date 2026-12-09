/**
 * Snapshot-only presentation keys of an invoice (plan 04, sections 8 and 9.3, R2).
 *
 * - `invoiceTitle`: optional text printed under the document heading. It is NOT a
 *   PRESENTATION_FIELDS entry (it has no source record), never enters the calculation
 *   fingerprint and never changes an amount. Absent or empty = no key at all, so an invoice
 *   without a title has exactly today's snapshot, HTML and PDF.
 * - `recipients`: `{ to: string[], cc: string[] }` chosen on the draft for the send form.
 *
 * This file has no imports from the repository so the repository can use it without a
 * module cycle.
 */

export const INVOICE_TITLE_MAX = 120;
export const INVOICE_RECIPIENTS_MAX = 5;

/**
 * Antonny (owner) is prefilled in "Copy to (CC)" of every invoice send, so he gets each e-mail the
 * client gets (owner decision 2026-12-09). It shows in the confirmation and can be removed for
 * one send. Same address as the portal's Reply-To (outbox-mail-delivery DEFAULT_MAIL_REPLY_TO).
 */
export const OWNER_COPY_ADDRESS = 'antonny.luty@j-aautomation.com';

export type InvoiceRecipients = Readonly<{ to: readonly string[]; cc: readonly string[] }>;

type Row = Record<string, unknown>;

const objectOf = (value: unknown): Row => {
  if (typeof value === 'string') {
    try {
      return objectOf(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};
};

export type InvoiceTitleProblem = 'too_long' | 'line_break' | 'not_text';

/**
 * Normalizes a typed title: trimmed, one line, at most 120 characters. Empty -> null
 * (no title). Returns the problem instead of throwing so each caller uses its own errors.
 */
export function normalizeInvoiceTitle(
  value: unknown,
): { ok: true; title: string | null } | { ok: false; problem: InvoiceTitleProblem } {
  if (value === null || value === undefined) return { ok: true, title: null };
  if (typeof value !== 'string') return { ok: false, problem: 'not_text' };
  const title = value.trim();
  if (!title) return { ok: true, title: null };
  if (/[\r\n\u2028\u2029]/u.test(title)) return { ok: false, problem: 'line_break' };
  if ([...title].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127))
    return { ok: false, problem: 'not_text' };
  if ([...title].length > INVOICE_TITLE_MAX) return { ok: false, problem: 'too_long' };
  return { ok: true, title };
}

/** The stored title of a snapshot (object or JSON text), or null. */
export function invoiceTitleOf(snapshot: unknown): string | null {
  const value = objectOf(snapshot).invoiceTitle;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** The stored recipients of a snapshot, or null when the snapshot has none. */
export function invoiceRecipientsOf(snapshot: unknown): InvoiceRecipients | null {
  const value = objectOf(objectOf(snapshot).recipients);
  const list = (items: unknown) =>
    Array.isArray(items)
      ? items.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : [];
  const to = list(value.to);
  const cc = list(value.cc);
  return to.length || cc.length ? { to, cc } : null;
}

/**
 * The snapshot-only keys a draft carries into its rebuilt draft and into the issued
 * snapshot. Keys that are absent or empty are left out, so old snapshots are unchanged.
 */
export function invoiceSnapshotPresentationEntries(snapshot: unknown): {
  invoiceTitle?: string;
  recipients?: InvoiceRecipients;
} {
  const title = invoiceTitleOf(snapshot);
  const recipients = invoiceRecipientsOf(snapshot);
  return {
    ...(title ? { invoiceTitle: title } : {}),
    ...(recipients ? { recipients: { to: [...recipients.to], cc: [...recipients.cc] } } : {}),
  };
}

/** Keys of `invoiceSnapshotPresentationEntries`, for the draft refresh carry-over list. */
export const INVOICE_SNAPSHOT_PRESENTATION_KEYS = ['invoiceTitle', 'recipients'] as const;
