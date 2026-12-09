import type { PortalLocale } from '$lib/portal-i18n';
import { documentEmailText, type DocumentEmailCopyKey } from './document-email-copy';

/**
 * Pure helpers for sending project files by e-mail (attach picker of the invoice send form).
 * The server re-checks everything (packages/database document-email.ts): who may send,
 * which files, sensitive ticks, the 20-file / 15 MB / 18 MB limits, and the preview
 * fingerprint. These helpers only keep the form honest before "Review".
 */

export type AttachableDocumentBlock = 'in_invoice_pdf' | 'unsupported_type' | 'too_large' | 'unavailable';
export type EmailDocumentGroup = 'report' | 'receipt' | 'other';

/** One row of `documents` from GET /app/api/invoices/[id]/send (AttachableDocument). */
export type AttachableDocumentOption = {
  id: string;
  projectId: string;
  filename: string;
  mediaType: string;
  byteLength: number;
  group: EmailDocumentGroup;
  uploaderName: string | null;
  createdAt: string;
  workDateFrom: string | null;
  workDateTo: string | null;
  sensitive: boolean;
  selectable: boolean;
  block: AttachableDocumentBlock | null;
  /** Invoice send form only: ticked when the dialog opens (billed report). */
  defaultSelected?: boolean;
  /** Invoice send form only: why it is (or is not) ticked by default (server reason code). */
  defaultReason?: string | null;
  /** `already_sent` / `sent_with`: the other invoice's number. */
  defaultInvoiceNumber?: string | null;
  /** A billed report that is new since this invoice was last e-mailed. */
  defaultNew?: boolean;
};

export type DocumentEmailLimits = { maxCount: number; maxBytes: number; messageMaxBytes: number };

/** Same values as the server (EMAIL_DOCUMENT_LIMITS); used only when the answer has none. */
export const DEFAULT_DOCUMENT_EMAIL_LIMITS: DocumentEmailLimits = {
  maxCount: 20,
  maxBytes: 15 * 1024 * 1024,
  messageMaxBytes: 18 * 1024 * 1024,
};

type Row = Record<string, unknown>;
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const BLOCKS: readonly AttachableDocumentBlock[] = ['in_invoice_pdf', 'unsupported_type', 'too_large', 'unavailable'];
const GROUPS: readonly EmailDocumentGroup[] = ['report', 'receipt', 'other'];

/** Reads `documents` of the send-form answer; anything malformed is left out. */
export function readAttachableDocuments(value: unknown): AttachableDocumentOption[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: AttachableDocumentOption[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Row;
    const id = text(row.id);
    const byteLength = Number(row.byteLength);
    if (!id || seen.has(id) || !Number.isSafeInteger(byteLength) || byteLength < 0) continue;
    seen.add(id);
    const block = BLOCKS.includes(row.block as AttachableDocumentBlock) ? (row.block as AttachableDocumentBlock) : null;
    out.push({
      id,
      projectId: text(row.projectId),
      filename: text(row.filename) || id,
      mediaType: text(row.mediaType),
      byteLength,
      group: GROUPS.includes(row.group as EmailDocumentGroup) ? (row.group as EmailDocumentGroup) : 'other',
      uploaderName: text(row.uploaderName) || null,
      createdAt: text(row.createdAt),
      workDateFrom: text(row.workDateFrom) || null,
      workDateTo: text(row.workDateTo) || null,
      sensitive: row.sensitive === true,
      // A blocked row is never selectable, whatever the flag says.
      selectable: row.selectable === true && block === null,
      block,
      defaultSelected: row.defaultSelected === true,
      defaultReason: text(row.defaultReason) || null,
      defaultInvoiceNumber: text(row.defaultInvoiceNumber) || null,
      defaultNew: row.defaultNew === true,
    });
  }
  return out;
}

export function readDocumentEmailLimits(value: unknown): DocumentEmailLimits {
  const row = value && typeof value === 'object' ? (value as Row) : {};
  const pick = (key: keyof DocumentEmailLimits) => {
    const number = Number(row[key]);
    return Number.isSafeInteger(number) && number > 0 ? number : DEFAULT_DOCUMENT_EMAIL_LIMITS[key];
  };
  return { maxCount: pick('maxCount'), maxBytes: pick('maxBytes'), messageMaxBytes: pick('messageMaxBytes') };
}

/** The groups in display order (reports first), each newest first as the server sent them. */
export function groupedDocuments(
  documents: readonly AttachableDocumentOption[],
): Array<{ group: EmailDocumentGroup; documents: AttachableDocumentOption[] }> {
  return GROUPS.map((group) => ({ group, documents: documents.filter((document) => document.group === group) })).filter(
    (entry) => entry.documents.length > 0,
  );
}

/**
 * The chosen ids in attachment order (the order shown on screen), keeping only rows that
 * still exist and can be sent. The preview, the dialog and the server all use this order.
 */
export function orderedSelection(
  documents: readonly AttachableDocumentOption[],
  selected: readonly string[],
): string[] {
  const chosen = new Set(selected);
  return groupedDocuments(documents)
    .flatMap((entry) => entry.documents)
    .filter((document) => document.selectable && chosen.has(document.id))
    .map((document) => document.id);
}

/** Ticked sensitive files, limited to chosen sensitive rows. */
export function confirmedSensitive(
  documents: readonly AttachableDocumentOption[],
  selected: readonly string[],
  sensitiveOk: readonly string[],
): string[] {
  const ok = new Set(sensitiveOk);
  const ids = new Set(orderedSelection(documents, selected));
  return documents.filter((document) => document.sensitive && ids.has(document.id) && ok.has(document.id)).map((document) => document.id);
}

export function selectionTotals(
  documents: readonly AttachableDocumentOption[],
  selected: readonly string[],
): { count: number; bytes: number } {
  const ids = new Set(orderedSelection(documents, selected));
  return documents.reduce(
    (sum, document) => (ids.has(document.id) ? { count: sum.count + 1, bytes: sum.bytes + document.byteLength } : sum),
    { count: 0, bytes: 0 },
  );
}

export type SelectionProblem = { key: DocumentEmailCopyKey; params: Record<string, string | number>; documentId?: string };

/** What stops "Review" in the browser (the server says the same again); null when fine. */
export function selectionProblem(
  documents: readonly AttachableDocumentOption[],
  selected: readonly string[],
  sensitiveOk: readonly string[],
  limits: DocumentEmailLimits,
  locale: PortalLocale | string = 'en',
): SelectionProblem | null {
  const totals = selectionTotals(documents, selected);
  if (totals.count > limits.maxCount) return { key: 'tooMany', params: { max: limits.maxCount } };
  if (totals.bytes > limits.maxBytes)
    return {
      key: 'overLimit',
      params: { used: formatBytes(totals.bytes, locale), limit: formatBytes(limits.maxBytes, locale) },
    };
  const ok = new Set(sensitiveOk);
  const ids = new Set(orderedSelection(documents, selected));
  const missing = documents.find((document) => document.sensitive && ids.has(document.id) && !ok.has(document.id));
  if (missing) return { key: 'sensitiveMissing', params: { file: missing.filename }, documentId: missing.id };
  return null;
}

/**
 * "Select all that fit": keeps the current choice and adds the selectable rows, in display
 * order, while the count and size stay under the limits. Never goes over a limit.
 */
export function selectAllThatFit(
  documents: readonly AttachableDocumentOption[],
  selected: readonly string[],
  limits: DocumentEmailLimits,
): string[] {
  const out = orderedSelection(documents, selected);
  let { count, bytes } = selectionTotals(documents, out);
  for (const document of groupedDocuments(documents).flatMap((entry) => entry.documents)) {
    if (!document.selectable || out.includes(document.id)) continue;
    if (count + 1 > limits.maxCount || bytes + document.byteLength > limits.maxBytes) continue;
    out.push(document.id);
    count += 1;
    bytes += document.byteLength;
  }
  return orderedSelection(documents, out);
}

/**
 * Appends repeated `doc` (attachment order) and `sensitiveOk` to an email-preview URL.
 * `chosen` (the picker was shown): also `docsChosen=1`, so an empty choice means "the invoice
 * PDF only" instead of the server's default ticks (review 2026-12-08).
 */
export function withDocumentPreviewQuery(
  url: string,
  documentIds: readonly string[],
  sensitiveConfirmedIds: readonly string[],
  chosen = false,
): string {
  if (!documentIds.length && !chosen) return url;
  const query = new URLSearchParams();
  if (chosen) query.set('docsChosen', '1');
  for (const id of documentIds) query.append('doc', id);
  for (const id of sensitiveConfirmedIds) query.append('sensitiveOk', id);
  return `${url}${url.includes('?') ? '&' : '?'}${query.toString()}`;
}

/**
 * Hidden fields for `?/emailInvoice`: one comma-separated field each (formObject keeps only
 * the last copy of a repeated field, so repeated fields would fail the fingerprint check).
 * `chosen` (the picker was shown): the fields are posted even when empty, which the server
 * reads as "the invoice PDF only".
 */
export function documentEmailFields(
  documentIds: readonly string[],
  sensitiveConfirmedIds: readonly string[],
  chosen = false,
): Record<string, string> {
  return documentIds.length || chosen
    ? {
        attachDocumentIds: documentIds.join(','),
        sensitiveConfirmedDocumentIds: sensitiveConfirmedIds.join(','),
      }
    : {};
}

const localeTag = (locale: PortalLocale | string) => (locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-GB');

/** "4.2 MB", "380 KB" (same 1024 steps as the confirmation dialog). */
export function formatBytes(bytes: number, locale: PortalLocale | string = 'en'): string {
  const value = Math.max(0, Number(bytes) || 0);
  if (value >= 1024 * 1024) {
    const mb = value / (1024 * 1024);
    return `${new Intl.NumberFormat(localeTag(locale), { maximumFractionDigits: Number.isInteger(mb) ? 0 : 1, minimumFractionDigits: 0 }).format(mb)} MB`;
  }
  return `${value === 0 ? 0 : Math.max(1, Math.round(value / 1024))} KB`;
}

/** "PDF", "JPEG", "Text" for the row meta line. */
export function mediaTypeLabel(mediaType: string): string {
  if (mediaType === 'application/pdf') return 'PDF';
  if (mediaType === 'text/plain') return 'TXT';
  const [, sub = ''] = mediaType.split('/');
  return sub ? sub.toUpperCase() : '—';
}

export function blockText(locale: PortalLocale | string, block: AttachableDocumentBlock): string {
  const key: Record<AttachableDocumentBlock, DocumentEmailCopyKey> = {
    in_invoice_pdf: 'blockInInvoicePdf',
    unsupported_type: 'blockUnsupportedType',
    too_large: 'blockTooLarge',
    unavailable: 'blockUnavailable',
  };
  return documentEmailText(locale, key[block]);
}

/** The Documents section filtered by this project. */
export function projectDocumentsHref(basePath: string, projectId: string, locale: PortalLocale | string): string {
  const query = new URLSearchParams();
  if (projectId) query.set('project', projectId);
  query.set('lang', String(locale || 'en'));
  return `${basePath}/app/documents?${query.toString()}#document-list`;
}

/** Ticked-by-default reasons of a billed report (server BilledDocumentDefaultReason). */
const BILLED_REASONS: readonly string[] = [
  'daily_report',
  'technical_report',
  'report_time_link',
  'service_report',
  'signed_timesheet',
  'period_report',
  'billed_worker_upload',
];

/**
 * The short note next to a row of the invoice send form: why a billed report is ticked, or
 * why a report is not ticked (already sent, goes with the other invoice, does not fit).
 * Empty when there is nothing useful to say (blocked and sensitive rows have their own text).
 * `checked` is the row's current tick (defaults to the server's default): once the owner
 * unticks a billed report the note no longer says "already ticked" (browser check 2026-12-09),
 * and a row the owner ticks by hand no longer says "Not ticked".
 */
export function defaultNoteText(
  document: AttachableDocumentOption,
  locale: PortalLocale | string,
  checked: boolean = document.defaultSelected === true,
): string {
  const reason = document.defaultReason ?? '';
  const number = document.defaultInvoiceNumber ?? '';
  if (document.defaultSelected) {
    if (reason === 'previously_sent')
      return documentEmailText(locale, checked ? 'notePreviouslySent' : 'notePreviouslySentUnticked');
    if (BILLED_REASONS.includes(reason)) {
      if (checked) return documentEmailText(locale, document.defaultNew ? 'noteBilledNew' : 'noteBilled');
      return documentEmailText(locale, document.defaultNew ? 'noteBilledNewUnticked' : 'noteBilledUnticked');
    }
    return '';
  }
  if (reason === 'already_sent' && number) return documentEmailText(locale, 'noteAlreadySent', { number });
  if (reason === 'sent_with' && number) return documentEmailText(locale, 'noteSentWith', { number });
  if (reason === 'over_budget' && !checked) return documentEmailText(locale, 'noteOverBudget');
  return '';
}
