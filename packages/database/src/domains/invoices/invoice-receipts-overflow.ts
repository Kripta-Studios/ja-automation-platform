import type { DatabaseSync } from 'node:sqlite';
import { newId } from '@ja/domain';
import { assertPrivateStorageKey } from '../../core/private-file-read.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import {
  assertFencedJobExecution,
  type FencedJobExecution,
} from '../jobs/execution-authorization.ts';

/**
 * The receipts "second file" of an issued invoice (plan 04 §11.6). When the invoice PDF with its
 * receipts would be over the 15 MiB limit, the receipts go in a separate PDF and the invoice
 * prints "They are sent as <number>-receipts.pdf ... SHA-256 ...".
 *
 * That file is recorded as a `document` row of the invoice's project (no migration):
 * - artifact_type `invoice_receipts_overflow`, classification `finance` (owner, finance and
 *   auditor may download it through the normal document download API);
 * - artifact_metadata_json `{ invoiceId, invoiceNumber, invoicePdfSha256 }`: the invoice PDF
 *   that announces it. The mail worker only sends it next to exactly that PDF.
 * The invoice e-mail carries it as one more attachment (origin `receipts_overflow`).
 */

export const INVOICE_RECEIPTS_OVERFLOW_ARTIFACT_TYPE = 'invoice_receipts_overflow';
/** Largest second file recorded. It is e-mailed only when it fits the 18 MiB message budget. */
export const INVOICE_RECEIPTS_OVERFLOW_MAX_BYTES = 64 * 1024 * 1024;

const SHA256 = /^[a-f0-9]{64}$/u;

export type InvoiceReceiptsOverflowRecord = Readonly<{
  invoiceId: string;
  storageKey: string;
  sha256: string;
  byteLength: number;
  /** "<invoice number>-receipts.pdf", the name printed in the invoice PDF. */
  filename: string;
  /** sha256 of the invoice PDF that announces this file. */
  invoicePdfSha256: string;
}>;

export type InvoiceReceiptsOverflowDocument = Readonly<{
  documentId: string;
  filename: string;
  mediaType: 'application/pdf';
  byteLength: number;
  sha256: string;
  /** Part of the issued invoice: no per-file sensitive tick. */
  sensitive: false;
  sensitiveConfirmed: false;
  origin: 'receipts_overflow';
}>;

const cleanFilename = (value: string): string => {
  const name = value
    .normalize('NFC')
    .replace(/[\\/\0-\x1f\x7f]/gu, '_')
    .trim()
    .slice(0, 200);
  return name.toLowerCase().endsWith('.pdf') ? name : `${name || 'receipts'}.pdf`;
};

const safeFilename = (value: string): string =>
  value
    .replace(/[^A-Za-z0-9._ -]/gu, '_')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 180) || 'receipts.pdf';

/**
 * Record the second file from the claimed invoice-PDF job (same fence as the invoice PDF).
 * Idempotent: a re-render with the same bytes keeps the existing row.
 */
export function recordInvoiceReceiptsOverflowFromJob(
  sqlite: DatabaseSync,
  record: InvoiceReceiptsOverflowRecord,
  execution: FencedJobExecution,
): { documentId: string; created: boolean } {
  return runImmediateTransaction(sqlite, 'invoice-receipts-overflow', () => {
    assertFencedJobExecution(sqlite, execution, {
      kind: 'invoice_pdf',
      capability: 'artifact.invoice.render',
      payloadTarget: { invoiceId: record.invoiceId },
    });
    assertPrivateStorageKey(record.storageKey);
    if (
      !SHA256.test(record.sha256) ||
      !SHA256.test(record.invoicePdfSha256) ||
      !Number.isSafeInteger(record.byteLength) ||
      record.byteLength <= 0 ||
      record.byteLength > INVOICE_RECEIPTS_OVERFLOW_MAX_BYTES
    )
      throw new Error('Invoice receipts file metadata is invalid');
    const invoice = sqlite
      .prepare(
        "SELECT id,project_id,invoice_number FROM invoice WHERE id=? AND state IN ('issued','sent','partially_paid','paid','overdue','void','credited')",
      )
      .get(record.invoiceId) as
      | { id: string; project_id: string; invoice_number: string | null }
      | undefined;
    if (!invoice) throw new Error('Issued invoice required');
    const existing = sqlite
      .prepare(
        'SELECT id,artifact_type,project_id,storage_key,artifact_metadata_json FROM document WHERE sha256=? AND byte_length=?',
      )
      .get(record.sha256, record.byteLength) as
      | {
          id: string;
          artifact_type: string | null;
          project_id: string | null;
          storage_key: string;
          artifact_metadata_json: string | null;
        }
      | undefined;
    if (existing) {
      const metadata = JSON.parse(existing.artifact_metadata_json ?? '{}') as Record<string, unknown>;
      if (
        existing.artifact_type !== INVOICE_RECEIPTS_OVERFLOW_ARTIFACT_TYPE ||
        existing.project_id !== invoice.project_id ||
        existing.storage_key !== record.storageKey ||
        metadata.invoiceId !== record.invoiceId ||
        metadata.invoicePdfSha256 !== record.invoicePdfSha256
      )
        throw new Error('Invoice receipts file collides with another document');
      return { documentId: existing.id, created: false };
    }
    // The person who issued the invoice "owns" the file; otherwise the first active owner.
    const issuer = sqlite
      .prepare(
        `SELECT a.actor_id id FROM audit_event a JOIN user u ON u.id=a.actor_id
          WHERE a.action='invoice.issue' AND a.entity_type='invoice' AND a.entity_id=?
          ORDER BY a.occurred_at LIMIT 1`,
      )
      .get(record.invoiceId) as { id: string } | undefined;
    const owner =
      issuer ??
      (sqlite
        .prepare(
          "SELECT id FROM user WHERE role='owner_admin' AND status='active' ORDER BY created_at,id LIMIT 1",
        )
        .get() as { id: string } | undefined);
    if (!owner) throw new Error('No owner for the invoice receipts file');
    const filename = cleanFilename(record.filename);
    const now = new Date().toISOString();
    const documentId = newId();
    sqlite
      .prepare(
        `INSERT INTO document(
           id,project_id,owner_id,sha256,media_type,byte_length,state,storage_key,
           original_filename,safe_filename,description,sensitive,artifact_type,sensitivity,
           scan_status,created_at,updated_at,artifact_classification,classification_provenance,
           artifact_metadata_json
         ) VALUES(?,?,?,?,'application/pdf',?,'committed',?,?,?,?,0,?,'internal','not_scanned',?,?,'finance','native',?)`,
      )
      .run(
        documentId,
        invoice.project_id,
        owner.id,
        record.sha256,
        record.byteLength,
        record.storageKey,
        filename,
        safeFilename(filename),
        `Receipts of invoice ${invoice.invoice_number ?? record.invoiceId} (second file)`,
        INVOICE_RECEIPTS_OVERFLOW_ARTIFACT_TYPE,
        now,
        now,
        JSON.stringify({
          invoiceId: record.invoiceId,
          invoiceNumber: invoice.invoice_number ?? '',
          invoicePdfSha256: record.invoicePdfSha256,
        }),
      );
    return { documentId, created: true };
  });
}

/** Composition-root adapter for `runArtifactJobs({ invoiceReceiptsOverflow })`. */
export function invoiceReceiptsOverflowJobAdapter(sqlite: DatabaseSync): {
  recordFromJob: (record: InvoiceReceiptsOverflowRecord, execution: FencedJobExecution) => void;
} {
  return {
    recordFromJob: (record, execution) => {
      recordInvoiceReceiptsOverflowFromJob(sqlite, record, execution);
    },
  };
}

/**
 * The second file announced by this invoice PDF, ready to freeze into the invoice e-mail
 * payload (`documents`, after the project files or wherever the preview puts it). Null when
 * the invoice has no second file. `invoicePdfSha256` is the PDF being sent (issued or
 * corrected version): a second file only goes with the PDF that names it.
 */
export function invoiceReceiptsOverflowDocument(
  sqlite: DatabaseSync,
  invoiceId: string,
  invoicePdfSha256: string,
): InvoiceReceiptsOverflowDocument | null {
  const row = sqlite
    .prepare(
      `SELECT id,original_filename,sha256,byte_length FROM document
        WHERE artifact_type=? AND state='committed' AND media_type='application/pdf'
          AND json_extract(artifact_metadata_json,'$.invoiceId')=?
          AND json_extract(artifact_metadata_json,'$.invoicePdfSha256')=?
        ORDER BY created_at,id LIMIT 1`,
    )
    .get(INVOICE_RECEIPTS_OVERFLOW_ARTIFACT_TYPE, invoiceId, invoicePdfSha256) as
    | { id: string; original_filename: string | null; sha256: string; byte_length: number }
    | undefined;
  if (!row) return null;
  return {
    documentId: row.id,
    filename: cleanFilename(row.original_filename ?? 'receipts.pdf'),
    mediaType: 'application/pdf',
    byteLength: Number(row.byte_length),
    sha256: row.sha256,
    sensitive: false,
    sensitiveConfirmed: false,
    origin: 'receipts_overflow',
  };
}
