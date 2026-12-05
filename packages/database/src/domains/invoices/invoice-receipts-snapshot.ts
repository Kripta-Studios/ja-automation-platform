import type { DatabaseSync } from 'node:sqlite';
import { expenseCategoryLabel } from '../billing/invoice-line-labels.ts';

/**
 * Receipts appendix (plan 04 §11, owner answer 19): an invoice with expense lines carries the
 * receipts the workers sent, together at the end of the issued PDF.
 *
 * This module freezes *which* receipt files belong to the invoice when it is issued. The PDF job
 * later renders exactly these documents (checked by sha256), never "the current receipt of the
 * expense", so a receipt replaced after issue cannot change the issued file.
 *
 * Only expenses that are sources of this invoice are considered, and only their own receipt
 * document. Nothing here carries worker identity, reimbursement or cost data: each item holds the
 * category, the date and the amount billed to the client on this invoice.
 */

export const RECEIPTS_APPENDIX_SNAPSHOT_VERSION = 1;

/** Media types the PDF builder can attach. HEIC/HEIF and anything else are "cannot be attached". */
export const RECEIPTS_APPENDIX_MEDIA_TYPES: readonly string[] = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
];

/** Classifications that need the owner's tick before a receipt reaches the client (§11.4). */
const SENSITIVE_CLASSIFICATIONS: readonly string[] = ['confidential', 'identity', 'hr', 'security'];

export type ReceiptsAppendixExclusionReason =
  | 'missing'
  | 'unavailable'
  | 'unsupported_type'
  | 'sensitive'
  | 'duplicate';

export type ReceiptsAppendixItem = Readonly<{
  expenseId: string;
  documentId: string | null;
  sha256: string | null;
  byteLength: number | null;
  mediaType: string | null;
  category: string;
  spentOn: string;
  amountMinor: string;
  currency: string;
  sensitive: boolean;
  included: boolean;
  reason?: ReceiptsAppendixExclusionReason;
}>;

export type ReceiptsAppendixSnapshot = Readonly<{
  version: typeof RECEIPTS_APPENDIX_SNAPSHOT_VERSION;
  included: boolean;
  printMissingNote: boolean;
  items: readonly ReceiptsAppendixItem[];
}>;

export type ReceiptsAppendixSettings = Readonly<{
  included: boolean;
  printMissingNote: boolean;
  includeSensitiveDocumentIds: ReadonlySet<string>;
}>;

/**
 * Draft-level choices (one switch per invoice, one tick per sensitive receipt, the missing-note
 * tick). Absent settings mean the defaults of §11.1: on, note printed, sensitive receipts left out.
 */
export function receiptsAppendixSettingsOf(
  draftSnapshotJson: string | null,
): ReceiptsAppendixSettings {
  let stored: unknown;
  try {
    stored = draftSnapshotJson
      ? (JSON.parse(draftSnapshotJson) as Record<string, unknown>).receiptsAppendix
      : undefined;
  } catch {
    stored = undefined;
  }
  const value =
    typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {};
  const ids = Array.isArray(value.includeSensitiveDocumentIds)
    ? value.includeSensitiveDocumentIds.filter(
        (id): id is string => typeof id === 'string' && id.length > 0,
      )
    : [];
  return {
    included: value.included !== false,
    printMissingNote: value.printMissingNote !== false,
    includeSensitiveDocumentIds: new Set(ids),
  };
}

type ReceiptRow = {
  expense_id: string;
  expense_project_id: string;
  category: string;
  spent_on: string;
  amount_minor: string | null;
  document_id: string | null;
  document_project_id: string | null;
  sha256: string | null;
  byte_length: number | null;
  media_type: string | null;
  state: string | null;
  scan_status: string | null;
  sensitive: number | null;
  sensitivity: string | null;
  artifact_classification: string | null;
};

export type ReceiptsAppendixScanPolicy = (scanStatus: string | null) => boolean;

/**
 * Build the `receiptsAppendix` snapshot key for an invoice being issued, or `undefined` when the
 * invoice has no expense lines (hours/milestone invoices keep their snapshot unchanged).
 *
 * Order follows the invoice lines, then the expense date. A receipt shared by several expenses is
 * attached once.
 */
export function buildReceiptsAppendixSnapshot(
  sqlite: DatabaseSync,
  invoiceId: string,
  currency: string,
  settings: ReceiptsAppendixSettings,
  scanAllowsUse: ReceiptsAppendixScanPolicy,
): ReceiptsAppendixSnapshot | undefined {
  const rows = sqlite
    .prepare(
      `SELECT source.source_id expense_id,expense.project_id expense_project_id,
              expense.category,expense.spent_on,
              CAST(COALESCE(source.allocated_gross_minor,expense.billing_amount_minor,expense.amount_minor) AS TEXT) amount_minor,
              document.id document_id,document.project_id document_project_id,
              document.sha256,document.byte_length,document.media_type,document.state,
              document.scan_status,document.sensitive,document.sensitivity,
              document.artifact_classification
         FROM invoice_source source
         JOIN expense ON expense.id=source.source_id
         LEFT JOIN invoice_line line ON line.id=source.invoice_line_id
         LEFT JOIN document ON document.id=expense.receipt_document_id
        WHERE source.invoice_id=? AND source.source_type='expense'
        ORDER BY COALESCE(line.rowid,9223372036854775807),expense.spent_on,expense.id`,
    )
    .all(invoiceId) as ReceiptRow[];
  if (rows.length === 0) return undefined;
  if (!settings.included)
    return {
      version: RECEIPTS_APPENDIX_SNAPSHOT_VERSION,
      included: false,
      printMissingNote: settings.printMissingNote,
      items: [],
    };
  const seenDocuments = new Set<string>();
  const items = rows.map((row): ReceiptsAppendixItem => {
    const sensitive =
      row.sensitive === 1 ||
      row.sensitivity === 'sensitive' ||
      SENSITIVE_CLASSIFICATIONS.includes(row.artifact_classification ?? '');
    const base = {
      expenseId: row.expense_id,
      category: expenseCategoryLabel(row.category) || 'Other',
      spentOn: row.spent_on,
      amountMinor: row.amount_minor ?? '0',
      currency,
      sensitive,
    };
    if (!row.document_id || !row.sha256 || row.byte_length === null || !row.media_type)
      return {
        ...base,
        documentId: null,
        sha256: null,
        byteLength: null,
        mediaType: null,
        included: false,
        reason: 'missing',
      };
    const file = {
      ...base,
      documentId: row.document_id,
      sha256: row.sha256,
      byteLength: Number(row.byte_length),
      mediaType: row.media_type,
    };
    const reason: ReceiptsAppendixExclusionReason | undefined =
      row.state !== 'committed' ||
      !scanAllowsUse(row.scan_status) ||
      (row.document_project_id !== null && row.document_project_id !== row.expense_project_id)
        ? 'unavailable'
        : !RECEIPTS_APPENDIX_MEDIA_TYPES.includes(row.media_type)
          ? 'unsupported_type'
          : sensitive && !settings.includeSensitiveDocumentIds.has(row.document_id)
            ? 'sensitive'
            : seenDocuments.has(row.document_id)
              ? 'duplicate'
              : undefined;
    if (reason) return { ...file, included: false, reason };
    seenDocuments.add(row.document_id);
    return { ...file, included: true };
  });
  return {
    version: RECEIPTS_APPENDIX_SNAPSHOT_VERSION,
    included: true,
    printMissingNote: settings.printMissingNote,
    items,
  };
}

/** Parse the frozen key back from an issued snapshot; `undefined` for invoices issued before R3. */
export function receiptsAppendixOfSnapshot(
  snapshot: Readonly<Record<string, unknown>>,
): ReceiptsAppendixSnapshot | undefined {
  const value = snapshot.receiptsAppendix;
  if (typeof value !== 'object' || value === null) return undefined;
  const appendix = value as ReceiptsAppendixSnapshot;
  if (appendix.version !== RECEIPTS_APPENDIX_SNAPSHOT_VERSION || !Array.isArray(appendix.items))
    throw new Error('Unsupported receipts appendix snapshot');
  return appendix;
}

/**
 * One receipt file the invoice-PDF job may read: the storage key comes from the document row
 * frozen in the invoice snapshot (server-owned), never from browser input.
 */
export type InvoiceReceiptFile = Readonly<{
  documentId: string;
  storageKey: string;
  sha256: string;
  byteLength: number;
  mediaType: string;
}>;
