import type { DatabaseSync } from 'node:sqlite';
import { canManageBilling, type Principal } from '@ja/domain';
import { AccessDeniedError, ValidationError } from '../../repository.ts';
import { assertActiveAccount, assertLiveSession } from '../../core/authorization.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { malwareScannerRequired, scannerStatusAllowsPrivateDownload } from '../../v3-repository.ts';
import { latestInvoiceRevision } from '../billing/invoice-current-version.ts';
import {
  EMAIL_DOCUMENTS_MAX_BYTES,
  EMAIL_DOCUMENTS_MAX_COUNT,
  EMAIL_MESSAGE_ATTACHMENTS_MAX_BYTES,
  emailDocumentFilename,
  isSensitiveEmailDocument,
  listAttachableDocuments,
  type AttachableDocument,
  type EmailDocumentLimits,
  type FrozenEmailDocument,
} from '../documents/document-email.ts';
import { receiptsAppendixOfSnapshot } from './invoice-receipts-snapshot.ts';
import { INVOICE_RECEIPTS_OVERFLOW_ARTIFACT_TYPE } from './invoice-receipts-overflow.ts';

/**
 * Billed documents ticked by default on an invoice e-mail (owner decision 2026-12-08: "every
 * invoice e-mail includes, by default, the receipts (already in the PDF) and the service
 * reports of what is billed"). The person can untick any of them in the send dialog.
 *
 * Selection (auto-attach contract, section 1), for invoice I of project P with period [S, E]
 * and cut-off T = issued_at (now for a draft):
 * - B = billed (worker, date) pairs from invoice_source (time and expenses); W = billed workers.
 *   An expense invoice also counts the workers billed on a non-void hours invoice of P whose
 *   period overlaps [S, E] (owner answer 1: the reports go with the expenses invoice when it is
 *   sent alone; when both go together the pair rule keeps them on the hours invoice only).
 * - Tier B (linked, ticked): daily/technical report attachments for a pair in B, report time
 *   links to billed time, service reports linked to billed time or covering a billed day of
 *   their uploader, signed week sheets of a billed week, approved customer period reports.
 * - Tier C (inferred, ticked): any other upload of a billed worker, not of an excluded type or
 *   classification, not the receipt of a live expense, dated inside the window: its work
 *   period overlaps [S, E], or (no work period) it was uploaded in [S, T].
 * - Tier D (listed, not ticked): everything else, including owner/admin uploads.
 * A file typed Service report with a work period is a service report even when it is still the
 * receipt of an expense (owner decision 2026-12-09: uploaded as a receipt, re-typed by the owner):
 * it is Tier B for the invoice billing its uploader on a day of that period, and the
 * internal-cost-receipt sensitivity rule does not apply to it. If that same file is also a
 * receipt inside the invoice PDF it is not ticked (`in_invoice_pdf`): the PDF already carries it,
 * so the customer never gets it twice.
 * Never ticked by default: receipts already inside the invoice PDF (by id or sha256), files that
 * cannot be sent (type, scanner, size), sensitive files (owner answer 4), files already e-mailed
 * with another non-void invoice of P, and files over the e-mail size budget. Unscanned files are
 * fine while the scanner is off (owner answer 3; same rule as the download API).
 * Nothing here sends anything: the selection only pre-ticks the dialog and, when a caller posts
 * no file list at all, is the list used (owner answer 2: nothing automatic for sent invoices).
 */

export type BilledDocumentTier = 'B' | 'C' | 'D';

/** Why a file is in its tier. */
export type BilledDocumentTierReason =
  | 'daily_report'
  | 'technical_report'
  | 'report_time_link'
  | 'service_report'
  | 'signed_timesheet'
  | 'period_report'
  | 'billed_worker_upload'
  | 'other_project_document';

/**
 * `defaultReason` of a row: the tier reason when ticked by default (plus `previously_sent`
 * for a file e-mailed before with this same invoice), otherwise why it is not ticked.
 */
export type BilledDocumentDefaultReason =
  | Exclude<BilledDocumentTierReason, 'other_project_document'>
  | 'previously_sent'
  | 'setting_off'
  | 'in_invoice_pdf'
  | 'unsupported_type'
  | 'not_available'
  | 'too_large'
  | 'sensitive'
  | 'already_sent'
  | 'sent_with'
  | 'over_budget'
  | 'expense_receipt'
  | 'excluded_type'
  | 'outside_period'
  | 'not_billed_date'
  | 'not_billed_worker';

export type BilledDocumentNote =
  | null
  | Readonly<{ kind: 'already_sent' | 'sent_with'; invoiceNumber: string }>
  | Readonly<{ kind: 'sensitive' | 'over_budget' | 'new' }>;

export type BilledDocumentCandidate = Readonly<{
  documentId: string;
  sha256: string;
  byteLength: number;
  mediaType: string;
  filename: string;
  uploadedAt: string;
  uploaderId: string;
  uploaderName: string;
  tier: BilledDocumentTier;
  reason: BilledDocumentTierReason;
  defaultIncluded: boolean;
  defaultReason: BilledDocumentDefaultReason;
  disabled: null | 'unsupported_type' | 'not_available' | 'too_large';
  note: BilledDocumentNote;
}>;

export type BilledDocumentSelection = Readonly<{
  invoiceId: string;
  projectId: string;
  /** billing_rule.invoice_preview_defaults_json.attachBilledDocuments (absent = true). */
  attachBilledDocuments: boolean;
  /** Receipts the invoice PDF already carries (shown as one summary line). */
  receiptsSummary: Readonly<{ count: number; inPdf: true }>;
  candidates: BilledDocumentCandidate[];
}>;

export type SelectBilledDocumentsOptions = Readonly<{
  /** Cut-off for a draft (default: the current time). */
  now?: Date | string;
  /** The other invoice of an hours + expenses pair sent together (pair rule). */
  pairedInvoiceId?: string;
  /** Invoice PDF size for the message budget (default: the stored PDF of the current version). */
  pdfByteLength?: number;
}>;

/** Media types ticked by default (HEIC/HEIF and text stay manual). */
const DEFAULT_MEDIA_TYPES: readonly string[] = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
];
/** Artifact types never inferred as a billed report (Tier C). */
const TIER_C_EXCLUDED_TYPES: readonly string[] = [
  'signed_timesheet',
  'customer_signoff_evidence',
  'worker_statement',
  'worker_compensation_statement',
  'project_finance',
  'localized_pdf',
  'legacy_private_artifact',
  'plc_backup',
  'invoice_collection_ledger',
  'report',
  'report_attachment',
];
const TIER_C_EXCLUDED_CLASSIFICATIONS: readonly string[] = ['finance', 'identity', 'hr', 'security'];
/** Uploaders whose files are never inferred as a billed report (Tier C). */
const TIER_C_EXCLUDED_UPLOADER_ROLES: readonly string[] = ['owner_admin', 'finance_admin', 'auditor_read_only'];
// Contract: only the receipt of a void (or deleted) expense counts as a report. A rejected
// expense's receipt stays a receipt (e.g. a personal expense finance refused to bill).
const DEAD_EXPENSE_STATES = `('void')`;
const NOT_LIVE_INVOICE_STATES = `('void','credited','superseded')`;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u;
const TIER_RANK: Record<BilledDocumentTier, number> = { B: 0, C: 1, D: 2 };

const parseObject = (value: unknown): Record<string, unknown> | null => {
  try {
    const parsed = typeof value === 'string' ? (JSON.parse(value) as unknown) : null;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

const isoDate = (value: unknown): string | null =>
  typeof value === 'string' && ISO_DATE.test(value) ? value : null;

/** `invoice_preview_defaults_json.attachBilledDocuments` of a billing rule (absent = true). */
export function billedDocumentsSettingOf(
  rule: Readonly<{ invoice_preview_defaults_json?: unknown }> | null | undefined,
): boolean {
  return parseObject(rule?.invoice_preview_defaults_json)?.attachBilledDocuments !== false;
}

/** The work period stored on a document (`workDateFrom`/`workDateTo`, or one `workDate`). */
function documentWorkPeriod(json: string | null): { from: string; to: string } | null {
  const metadata = parseObject(json);
  if (!metadata) return null;
  const from = isoDate(metadata.workDateFrom) ?? isoDate(metadata.workDate);
  if (!from) return null;
  const to = isoDate(metadata.workDateTo) ?? from;
  return to >= from ? { from, to } : null;
}

const timeEntryIdsOf = (json: string | null): string[] => {
  const value = parseObject(json)?.timeEntryIds;
  return typeof value === 'string' && value ? value.split(',').filter(Boolean) : [];
};

const shiftDate = (date: string, days: number) => {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};

/** Receipts frozen in the invoice PDF (issued snapshot and every corrected version). */
function receiptsInInvoicePdf(sqlite: DatabaseSync, invoiceId: string) {
  const ids = new Set<string>();
  const shas = new Set<string>();
  const snapshots: unknown[] = [
    (sqlite.prepare('SELECT snapshot_json FROM invoice WHERE id=?').get(invoiceId) as
      | { snapshot_json?: unknown }
      | undefined)?.snapshot_json,
  ];
  if (sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='invoice_revision'").get())
    for (const row of sqlite
      .prepare('SELECT snapshot_json FROM invoice_revision WHERE invoice_id=?')
      .all(invoiceId) as Array<{ snapshot_json?: unknown }>)
      snapshots.push(row.snapshot_json);
  for (const json of snapshots) {
    const snapshot = parseObject(json);
    if (!snapshot) continue;
    let appendix;
    try {
      appendix = receiptsAppendixOfSnapshot(snapshot);
    } catch {
      appendix = undefined;
    }
    if (!appendix?.included) continue;
    for (const item of appendix.items) {
      if (!item.included) continue;
      if (item.documentId) ids.add(item.documentId);
      if (item.sha256) shas.add(item.sha256);
    }
  }
  return { ids, shas };
}

/**
 * Files already e-mailed with an invoice of this project: `payload.documents` of
 * `invoice.email.requested` rows. `other` maps id and sha256 to the number of another non-void
 * invoice; `same` holds the ids frozen for `invoiceId` itself (any revision).
 */
export function alreadySentDocumentIndex(
  sqlite: DatabaseSync,
  projectId: string,
  invoiceId: string,
): { other: Map<string, string>; same: Set<string> } {
  const rows = sqlite
    .prepare(
      `SELECT o.aggregate_id invoice_id,i.invoice_number,i.state,
              json_extract(j.value,'$.documentId') document_id,json_extract(j.value,'$.sha256') sha256
         FROM outbox_event o JOIN invoice i ON i.id=o.aggregate_id,
              json_each(CASE WHEN json_valid(o.payload_json) THEN o.payload_json ELSE '{}' END,'$.documents') j
        WHERE o.topic='invoice.email.requested' AND i.project_id=?`,
    )
    .all(projectId) as Array<{
    invoice_id: string;
    invoice_number: string | null;
    state: string;
    document_id: unknown;
    sha256: unknown;
  }>;
  const other = new Map<string, string>();
  const same = new Set<string>();
  for (const row of rows) {
    if (typeof row.document_id !== 'string') continue;
    if (row.invoice_id === invoiceId) {
      same.add(row.document_id);
      continue;
    }
    if (row.state === 'void') continue;
    const number = row.invoice_number ?? row.invoice_id;
    if (!other.has(row.document_id)) other.set(row.document_id, number);
    if (typeof row.sha256 === 'string' && !other.has(`sha:${row.sha256}`))
      other.set(`sha:${row.sha256}`, number);
  }
  return { other, same };
}

type InvoiceRow = {
  id: string;
  project_id: string;
  invoice_number: string | null;
  stream_type: string;
  state: string;
  period_start: string | null;
  period_end: string | null;
  issued_at: string | null;
  pdf_byte_length: number | null;
  project_timezone: string | null;
  invoice_preview_defaults_json: string | null;
};

/** Calendar date of an instant in the project's time zone (UTC if unknown or invalid). */
function projectDateOf(timeZone: string | null): (iso: string) => string {
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    return (iso) => iso.slice(0, 10);
  }
  return (iso) => {
    const at = new Date(iso);
    return Number.isNaN(at.getTime()) ? iso.slice(0, 10) : format.format(at);
  };
}

type DocumentRow = {
  id: string;
  owner_id: string;
  owner_name: string | null;
  owner_role: string | null;
  sha256: string;
  media_type: string;
  byte_length: number;
  original_filename: string | null;
  safe_filename: string | null;
  sensitive: number;
  sensitivity: string;
  scan_status: string;
  storage_key: string;
  artifact_type: string | null;
  artifact_classification: string | null;
  artifact_metadata_json: string | null;
  created_at: string;
  live_receipt: number;
  internal_cost_receipt?: number;
};

function loadInvoice(sqlite: DatabaseSync, invoiceId: string): InvoiceRow {
  const invoice = sqlite
    .prepare(
      // The setting of the stream's open rule (billing setup today), else the invoice's rule.
      `SELECT i.id,i.project_id,i.invoice_number,i.stream_type,i.state,i.period_start,i.period_end,
              i.issued_at,i.pdf_byte_length,(SELECT p.timezone FROM project p WHERE p.id=i.project_id) project_timezone,
              COALESCE((SELECT COALESCE(cur.invoice_preview_defaults_json,'{}') FROM billing_rule cur
                         WHERE cur.project_id=i.project_id AND cur.stream_type=i.stream_type
                           AND cur.enabled=1 AND cur.effective_to IS NULL
                         ORDER BY cur.effective_from DESC LIMIT 1),
                       br.invoice_preview_defaults_json) invoice_preview_defaults_json
         FROM invoice i LEFT JOIN billing_rule br ON br.id=i.billing_rule_id WHERE i.id=?`,
    )
    .get(invoiceId) as InvoiceRow | undefined;
  if (!invoice) throw new ValidationError('Invoice not found');
  return invoice;
}

/** (worker, date) pairs and time entry ids billed on one invoice. */
function billedSources(sqlite: DatabaseSync, invoiceId: string) {
  return sqlite
    .prepare(
      `SELECT s.source_type,s.source_id,COALESCE(t.worker_id,e.worker_id) worker_id,
              COALESCE(t.work_date,e.spent_on) work_date
         FROM invoice_source s
         LEFT JOIN time_entry t ON s.source_type='time' AND t.id=s.source_id
         LEFT JOIN expense e ON s.source_type='expense' AND e.id=s.source_id
        WHERE s.invoice_id=? AND s.source_type IN ('time','expense')`,
    )
    .all(invoiceId) as Array<{
    source_type: 'time' | 'expense';
    source_id: string;
    worker_id: string | null;
    work_date: string | null;
  }>;
}

/**
 * The billed-documents selection for one invoice: every current file of its project with its
 * tier and whether it is ticked by default. No access check (callers authorize; see
 * `listInvoiceAttachableDocuments`).
 */
export function selectBilledDocumentCandidates(
  sqlite: DatabaseSync,
  invoiceId: string,
  options: SelectBilledDocumentsOptions = {},
): BilledDocumentSelection {
  const invoice = loadInvoice(sqlite, invoiceId);
  const projectId = invoice.project_id;
  const nowIso =
    options.now instanceof Date ? options.now.toISOString() : (options.now ?? new Date().toISOString());
  const sources = billedSources(sqlite, invoiceId);
  const billedDates = sources.map((row) => row.work_date).filter((date): date is string => Boolean(date)).sort();
  const S = isoDate(invoice.period_start) ?? billedDates[0] ?? nowIso.slice(0, 10);
  const E = isoDate(invoice.period_end) ?? billedDates.at(-1) ?? S;
  // Upload window [S, T]: S as a calendar day of the project's time zone (an upload at 00:30
  // local time on S is inside even when it is still S-1 in UTC); T is the issue instant
  // itself (now for a draft), so an upload later on the issue day is outside.
  const projectDate = projectDateOf(invoice.project_timezone);
  const cutoffMs = Date.parse(invoice.issued_at ?? nowIso);
  const uploadedInWindow = (createdAt: string) => {
    const at = Date.parse(createdAt);
    return projectDate(createdAt) >= S && (Number.isNaN(at) || Number.isNaN(cutoffMs) || at <= cutoffMs);
  };

  const datesByWorker = new Map<string, Set<string>>();
  const addPair = (worker: string | null, date: string | null) => {
    if (!worker || !date) return;
    const dates = datesByWorker.get(worker) ?? new Set<string>();
    dates.add(date);
    datesByWorker.set(worker, dates);
  };
  const timeIds = new Set<string>();
  for (const row of sources) {
    addPair(row.worker_id, row.work_date);
    if (row.source_type === 'time') timeIds.add(row.source_id);
  }
  // Expense invoice: the workers (and days) billed on the matching hours invoice(s).
  if (invoice.stream_type === 'expense')
    for (const row of sqlite
      .prepare(
        `SELECT t.worker_id,t.work_date FROM invoice i
           JOIN invoice_source s ON s.invoice_id=i.id AND s.source_type='time'
           JOIN time_entry t ON t.id=s.source_id
          WHERE i.project_id=? AND i.id<>? AND i.stream_type='labor'
            AND i.state NOT IN ${NOT_LIVE_INVOICE_STATES}
            AND i.period_start<=? AND i.period_end>=?`,
      )
      .all(projectId, invoiceId, E, S) as Array<{ worker_id: string; work_date: string }>)
      addPair(row.worker_id, row.work_date);
  const billedPair = (worker: string | null | undefined, date: string | null | undefined) =>
    Boolean(worker && date && datesByWorker.get(worker)?.has(date));
  const workerDatesIn = (worker: string, from: string, to: string) =>
    [...(datesByWorker.get(worker) ?? [])].some((date) => date >= from && date <= to);

  const receipts = receiptsInInvoicePdf(sqlite, invoiceId);
  const sent = alreadySentDocumentIndex(sqlite, projectId, invoiceId);
  const attachBilledDocuments = billedDocumentsSettingOf(invoice);

  // Report attachments (daily / technical) and the reports linked to billed time.
  const reportLinks = new Map<
    string,
    { type: string; kind: string; reportId: string; worker: string | null; date: string | null }
  >();
  for (const row of sqlite
    .prepare(
      `SELECT l.document_id,l.report_type,l.report_id,l.attachment_kind,
              COALESCE(dr.worker_id,tr.author_id) worker_id,COALESCE(dr.work_date,tr.report_date) work_date
         FROM report_document_link l
         LEFT JOIN daily_report dr ON l.report_type='daily' AND dr.id=l.report_id AND dr.project_id=l.project_id
         LEFT JOIN technical_report tr ON l.report_type='technical' AND tr.id=l.report_id AND tr.project_id=l.project_id
        WHERE l.project_id=?`,
    )
    .all(projectId) as Array<{
    document_id: string;
    report_type: string;
    report_id: string;
    attachment_kind: string;
    worker_id: string | null;
    work_date: string | null;
  }>)
    reportLinks.set(row.document_id, {
      type: row.report_type,
      kind: row.attachment_kind,
      reportId: row.report_id,
      worker: row.worker_id,
      date: row.work_date,
    });
  const timeLinkedReports = new Set<string>();
  if (timeIds.size)
    for (const row of sqlite
      .prepare(
        `SELECT DISTINCT r.report_type,r.report_id FROM report_time_link r JOIN invoice_source s
            ON s.invoice_id=? AND s.source_type='time' AND s.source_id=r.time_entry_id`,
      )
      .all(invoiceId) as Array<{ report_type: string; report_id: string }>)
      timeLinkedReports.add(`${row.report_type}:${row.report_id}`);

  // Approved customer period reports overlapping the invoice period.
  const periodReports = sqlite
    .prepare(
      `SELECT pdf_storage_key,pdf_sha256 FROM period_report
        WHERE project_id=? AND audience='customer' AND state IN ('approved','final')
          AND period_start<=? AND period_end>=? AND pdf_storage_key IS NOT NULL`,
    )
    .all(projectId, E, S) as Array<{ pdf_storage_key: string; pdf_sha256: string | null }>;
  const periodReportKeys = new Set(periodReports.map((row) => row.pdf_storage_key));
  const periodReportShas = new Set(periodReports.map((row) => row.pdf_sha256).filter(Boolean));

  const rows = sqlite
    .prepare(
      `SELECT d.id,d.owner_id,u.name owner_name,u.role owner_role,d.sha256,d.media_type,d.byte_length,d.original_filename,
              d.safe_filename,d.sensitive,d.sensitivity,d.scan_status,d.storage_key,d.artifact_type,
              d.artifact_classification,d.artifact_metadata_json,d.created_at,0 live_receipt,
              EXISTS(SELECT 1 FROM expense e WHERE e.receipt_document_id=d.id AND e.invoice_id IS NULL AND e.approval_state<>'void') internal_cost_receipt
         FROM document d LEFT JOIN user u ON u.id=d.owner_id
        WHERE d.project_id=? AND d.state='committed' AND d.archived_at IS NULL
          AND COALESCE(d.artifact_type,'')<>?
          AND NOT EXISTS(SELECT 1 FROM document child WHERE child.supersedes_id=d.id AND child.state='committed')
        ORDER BY d.created_at DESC,d.id DESC LIMIT 500`,
    )
    // The receipts second file of an invoice is attached with that invoice only, never offered.
    .all(projectId, INVOICE_RECEIPTS_OVERFLOW_ARTIFACT_TYPE) as DocumentRow[];
  // Receipts of live expenses of P (one query; expense.receipt_document_id has no index), by
  // id and by sha256 so a second upload of the same receipt is not offered as a report either.
  const liveReceiptIds = new Set<string>();
  const liveReceiptShas = new Set<string>();
  for (const receipt of sqlite
    .prepare(
      `SELECT e.receipt_document_id id,r.sha256 FROM expense e
         LEFT JOIN document r ON r.id=e.receipt_document_id
        WHERE e.project_id=? AND e.receipt_document_id IS NOT NULL
          AND e.approval_state NOT IN ${DEAD_EXPENSE_STATES}`,
    )
    .all(projectId) as Array<{ id: string; sha256: string | null }>) {
    liveReceiptIds.add(receipt.id);
    if (receipt.sha256) liveReceiptShas.add(receipt.sha256);
  }
  for (const row of rows)
    row.live_receipt = liveReceiptIds.has(row.id) || liveReceiptShas.has(row.sha256) ? 1 : 0;
  const scannerRequired = malwareScannerRequired();

  const candidates = rows.map((row): BilledDocumentCandidate & { rank: number } => {
    const type = row.artifact_type ?? '';
    const link = reportLinks.get(row.id);
    const period = documentWorkPeriod(row.artifact_metadata_json);
    const metadata = parseObject(row.artifact_metadata_json);
    let tier: BilledDocumentTier = 'D';
    let reason: BilledDocumentTierReason = 'other_project_document';
    let notTicked: BilledDocumentDefaultReason = 'not_billed_worker';
    if (link) {
      // PLC program backups (before/after) attached to a technical report are not reports.
      if (link.kind !== 'daily_attachment' && link.kind !== 'technical_attachment') notTicked = 'excluded_type';
      else if (timeLinkedReports.has(`${link.type}:${link.reportId}`)) {
        tier = 'B';
        reason = 'report_time_link';
      } else if (billedPair(link.worker, link.date)) {
        tier = 'B';
        reason = link.type === 'technical' ? 'technical_report' : 'daily_report';
      } else notTicked = 'not_billed_date';
    } else if (type === 'signed_timesheet') {
      const worker = typeof metadata?.workerId === 'string' ? metadata.workerId : '';
      const weekStart = isoDate(metadata?.weekStart);
      if (worker && weekStart && workerDatesIn(worker, weekStart, shiftDate(weekStart, 6))) {
        tier = 'B';
        reason = 'signed_timesheet';
      } else notTicked = 'not_billed_date';
    } else if (type === 'report') {
      if (periodReportKeys.has(row.storage_key) || periodReportShas.has(row.sha256)) {
        tier = 'B';
        reason = 'period_report';
      } else notTicked = 'excluded_type';
    } else if (timeEntryIdsOf(row.artifact_metadata_json).some((id) => timeIds.has(id))) {
      tier = 'B';
      reason = 'report_time_link';
    } else if (type === 'service_report' && period && workerDatesIn(row.owner_id, period.from, period.to)) {
      tier = 'B';
      reason = 'service_report';
    } else if (!datesByWorker.has(row.owner_id) || TIER_C_EXCLUDED_UPLOADER_ROLES.includes(row.owner_role ?? ''))
      // Owner/finance uploads are never inferred as reports, even when their own expense is
      // billed (e.g. the owner's hotel on an expenses invoice): quotes, contracts, copies.
      notTicked = 'not_billed_worker';
    else if (TIER_C_EXCLUDED_TYPES.includes(type) || /export/u.test(type)) notTicked = 'excluded_type';
    else if (TIER_C_EXCLUDED_CLASSIFICATIONS.includes(row.artifact_classification ?? ''))
      notTicked = 'excluded_type';
    else if (Number(row.live_receipt) === 1) notTicked = 'expense_receipt';
    else if (period ? period.from <= E && period.to >= S : uploadedInWindow(row.created_at)) {
      tier = 'C';
      reason = 'billed_worker_upload';
    } else notTicked = 'outside_period';

    const disabled: BilledDocumentCandidate['disabled'] = !scannerStatusAllowsPrivateDownload(
      row.scan_status,
      scannerRequired,
    )
      ? 'not_available'
      : !DEFAULT_MEDIA_TYPES.includes(row.media_type)
        ? 'unsupported_type'
        : Number(row.byte_length) > EMAIL_DOCUMENTS_MAX_BYTES
          ? 'too_large'
          : null;
    const sensitive = isSensitiveEmailDocument(row);
    const alreadySent = sent.other.get(row.id) ?? sent.other.get(`sha:${row.sha256}`) ?? null;
    let note: BilledDocumentNote = null;
    let defaultIncluded = tier !== 'D';
    let defaultReason: BilledDocumentDefaultReason =
      tier === 'D' ? notTicked : (reason as BilledDocumentDefaultReason);
    // Re-send of this invoice: the files frozen before are ticked again.
    if (!defaultIncluded && sent.same.has(row.id)) {
      defaultIncluded = true;
      defaultReason = 'previously_sent';
    } else if (defaultIncluded && sent.same.size && !sent.same.has(row.id)) note = { kind: 'new' };
    const untick = (why: BilledDocumentDefaultReason, nextNote: BilledDocumentNote = note) => {
      if (!defaultIncluded) return;
      defaultIncluded = false;
      defaultReason = why;
      note = nextNote;
    };
    if (receipts.ids.has(row.id) || receipts.shas.has(row.sha256)) {
      defaultIncluded = false;
      defaultReason = 'in_invoice_pdf';
      note = null;
    }
    if (!attachBilledDocuments) untick('setting_off', null);
    if (disabled) untick(disabled, null);
    if (sensitive) untick('sensitive', { kind: 'sensitive' });
    if (alreadySent && !sent.same.has(row.id)) {
      untick('already_sent', { kind: 'already_sent', invoiceNumber: alreadySent });
      if (tier !== 'D') tier = 'D';
    }
    return {
      documentId: row.id,
      sha256: row.sha256,
      byteLength: Number(row.byte_length),
      mediaType: row.media_type,
      filename: emailDocumentFilename(row),
      uploadedAt: row.created_at,
      uploaderId: row.owner_id,
      uploaderName: row.owner_name ?? '',
      tier,
      reason,
      defaultIncluded,
      defaultReason,
      disabled,
      note,
      rank: TIER_RANK[tier],
    };
  });

  // Pair rule: sent together, the hours invoice carries the reports and the expenses invoice
  // does not repeat them.
  let pairedNumber: string | null = null;
  const pairedTicks = new Set<string>();
  if (options.pairedInvoiceId && options.pairedInvoiceId !== invoiceId && invoice.stream_type !== 'labor') {
    const paired = loadInvoice(sqlite, options.pairedInvoiceId);
    if (paired.project_id === projectId && paired.stream_type === 'labor') {
      pairedNumber = latestInvoiceRevision(sqlite, paired.id)?.invoiceNumber ?? paired.invoice_number ?? paired.id;
      for (const candidate of selectBilledDocumentCandidates(sqlite, paired.id, { now: nowIso }).candidates)
        if (candidate.defaultIncluded) pairedTicks.add(candidate.documentId);
    }
  }

  // Budget: ticks in tier order, then upload order; the invoice PDF counts toward the message.
  const pdfBytes = Math.max(
    0,
    Number(
      options.pdfByteLength ??
        latestInvoiceRevision(sqlite, invoiceId)?.pdf?.byteLength ??
        invoice.pdf_byte_length ??
        0,
    ),
  );
  const ordered = [...candidates].sort(
    (left, right) =>
      left.rank - right.rank ||
      left.uploadedAt.localeCompare(right.uploadedAt) ||
      left.documentId.localeCompare(right.documentId),
  );
  let count = 0;
  let bytes = 0;
  const result = ordered.map(({ rank: _rank, ...candidate }): BilledDocumentCandidate => {
    if (!candidate.defaultIncluded) return candidate;
    if (pairedTicks.has(candidate.documentId))
      return {
        ...candidate,
        defaultIncluded: false,
        defaultReason: 'sent_with',
        note: { kind: 'sent_with', invoiceNumber: pairedNumber ?? '' },
      };
    if (
      count + 1 > EMAIL_DOCUMENTS_MAX_COUNT ||
      bytes + candidate.byteLength > EMAIL_DOCUMENTS_MAX_BYTES ||
      pdfBytes + bytes + candidate.byteLength > EMAIL_MESSAGE_ATTACHMENTS_MAX_BYTES
    )
      return { ...candidate, defaultIncluded: false, defaultReason: 'over_budget', note: { kind: 'over_budget' } };
    count += 1;
    bytes += candidate.byteLength;
    return candidate;
  });
  return {
    invoiceId,
    projectId,
    attachBilledDocuments,
    receiptsSummary: { count: receipts.ids.size, inPdf: true },
    candidates: result,
  };
}

/** An attach-list row of an invoice e-mail, with whether the dialog ticks it on open. */
export type InvoiceAttachableDocument = AttachableDocument &
  Readonly<{
    /** Tick this row when the send dialog opens. */
    defaultSelected: boolean;
    /** Why it is (or is not) ticked by default; see BilledDocumentDefaultReason. */
    defaultReason: BilledDocumentDefaultReason;
    defaultTier: BilledDocumentTier;
    /** `already_sent` / `sent_with`: the other invoice's number; else null. */
    defaultInvoiceNumber: string | null;
    /** A billed report new since this invoice was last e-mailed. */
    defaultNew: boolean;
  }>;

/**
 * `listAttachableDocuments` for an invoice, each row with `defaultSelected` / `defaultReason`.
 * Rows ticked by default are always selectable and never sensitive. `defaultDocumentIds` is the
 * ticked list in attachment order (the list a caller that posts no files gets).
 */
export function listInvoiceAttachableDocuments(
  sqlite: DatabaseSync,
  principal: Principal,
  invoiceId: string,
  options: SelectBilledDocumentsOptions = {},
): {
  projectId: string;
  invoiceId: string;
  documents: InvoiceAttachableDocument[];
  limits: EmailDocumentLimits;
  defaultDocumentIds: string[];
  attachBilledDocuments: boolean;
  receiptsSummary: Readonly<{ count: number; inPdf: true }>;
} {
  const listed = listAttachableDocuments(sqlite, principal, { invoiceId });
  const selection = selectBilledDocumentCandidates(sqlite, invoiceId, options);
  const byId = new Map(selection.candidates.map((candidate) => [candidate.documentId, candidate]));
  const documents = listed.documents.map((document): InvoiceAttachableDocument => {
    const candidate = byId.get(document.id);
    const blockedReason: BilledDocumentDefaultReason | null =
      document.block === 'in_invoice_pdf'
        ? 'in_invoice_pdf'
        : document.block === 'unsupported_type'
          ? 'unsupported_type'
          : document.block === 'too_large'
            ? 'too_large'
            : document.block
              ? 'not_available'
              : document.sensitive
                ? 'sensitive'
                : null;
    const defaultSelected = Boolean(candidate?.defaultIncluded) && document.selectable && !document.sensitive;
    const note = candidate?.note;
    return {
      ...document,
      defaultSelected,
      defaultReason: defaultSelected
        ? candidate!.defaultReason
        : candidate?.defaultIncluded
          ? (blockedReason ?? 'not_available')
          : (candidate?.defaultReason ?? blockedReason ?? 'not_available'),
      defaultTier: candidate?.tier ?? 'D',
      defaultInvoiceNumber:
        note && 'invoiceNumber' in note ? note.invoiceNumber : null,
      defaultNew: defaultSelected && note?.kind === 'new',
    };
  });
  const selectedIds = new Set(documents.filter((document) => document.defaultSelected).map((document) => document.id));
  return {
    projectId: listed.projectId,
    invoiceId,
    documents,
    limits: listed.limits,
    defaultDocumentIds: selection.candidates
      .map((candidate) => candidate.documentId)
      .filter((id) => selectedIds.has(id)),
    attachBilledDocuments: selection.attachBilledDocuments,
    receiptsSummary: selection.receiptsSummary,
  };
}

/** The files a send without a file list attaches (the dialog's default ticks). */
export function defaultInvoiceEmailDocumentIds(
  sqlite: DatabaseSync,
  principal: Principal,
  invoiceId: string,
  options: SelectBilledDocumentsOptions = {},
): string[] {
  return listInvoiceAttachableDocuments(sqlite, principal, invoiceId, options).defaultDocumentIds;
}

export type InvoiceEmailAttachmentOrigin = Readonly<{
  documentId: string;
  filename: string;
  sha256: string;
  /**
   * `billed_auto`: ticked by default and kept; `manual`: chosen by the person;
   * `receipts_overflow`: the receipts second file of this invoice PDF (always attached).
   */
  origin: 'billed_auto' | 'manual' | 'receipts_overflow';
  tier: BilledDocumentTier | null;
  reason: BilledDocumentDefaultReason | null;
}>;

/** Where each frozen file came from, for the `invoice.send` audit. */
export function invoiceEmailAttachmentOrigins(
  sqlite: DatabaseSync,
  invoiceId: string,
  documents: readonly FrozenEmailDocument[],
  options: SelectBilledDocumentsOptions = {},
): InvoiceEmailAttachmentOrigin[] {
  if (!documents.length) return [];
  const byId = new Map(
    selectBilledDocumentCandidates(sqlite, invoiceId, options).candidates.map((candidate) => [
      candidate.documentId,
      candidate,
    ]),
  );
  return documents.map((document) => {
    const candidate = byId.get(document.documentId);
    const overflow = (document as { origin?: unknown }).origin === 'receipts_overflow';
    return {
      documentId: document.documentId,
      filename: document.filename,
      sha256: document.sha256,
      origin: overflow ? 'receipts_overflow' : candidate?.defaultIncluded ? 'billed_auto' : 'manual',
      tier: candidate?.tier ?? null,
      reason: candidate?.defaultReason ?? null,
    };
  });
}

export type BilledDocumentsStream = 'labor' | 'expense';

/** The setting of the project's open hours and expenses rules (`null`: no open rule). */
export function billedDocumentsSettings(
  sqlite: DatabaseSync,
  projectId: string,
): Record<BilledDocumentsStream, boolean | null> {
  const rows = sqlite
    .prepare(
      `SELECT stream_type,invoice_preview_defaults_json FROM billing_rule
        WHERE project_id=? AND enabled=1 AND effective_to IS NULL AND stream_type IN ('labor','expense')
        ORDER BY effective_from DESC`,
    )
    .all(projectId) as Array<{ stream_type: BilledDocumentsStream; invoice_preview_defaults_json: string | null }>;
  const of = (stream: BilledDocumentsStream) => {
    const row = rows.find((item) => item.stream_type === stream);
    return row ? billedDocumentsSettingOf(row) : null;
  };
  return { labor: of('labor'), expense: of('expense') };
}

/**
 * Billing setup "Attach billed reports automatically" for one stream (hours or expenses) of a
 * project: stored in the open rule's `invoice_preview_defaults_json.attachBilledDocuments`
 * (written only when false; absent = true). Presentation only: it is not a calculation input
 * (excluded from the draft fingerprint), so drafts stay valid. Audited as `billing_rule.update`.
 */
export function setAttachBilledDocuments(
  sqlite: DatabaseSync,
  principal: Principal,
  input: Readonly<{ projectId: string; streamType: string; attach: boolean }>,
): { changed: boolean; attachBilledDocuments: boolean } {
  if (input.streamType !== 'labor' && input.streamType !== 'expense')
    throw new ValidationError('Choose the hours or the expenses invoice');
  if (typeof input.attach !== 'boolean') throw new ValidationError('Choose on or off');
  return runImmediateTransaction(sqlite, 'billed-documents-setting', () => {
    assertActiveAccount(sqlite, principal, AccessDeniedError);
    const user = sqlite.prepare('SELECT role FROM user WHERE id=?').get(principal.userId) as
      | { role?: string }
      | undefined;
    if (!canManageBilling(principal) || user?.role !== principal.role)
      throw new AccessDeniedError('Active Finance or Owner account required');
    assertLiveSession(sqlite, principal, AccessDeniedError);
    const rules = sqlite
      .prepare(
        `SELECT id,invoice_preview_defaults_json FROM billing_rule
          WHERE project_id=? AND stream_type=? AND enabled=1 AND effective_to IS NULL`,
      )
      .all(input.projectId, input.streamType) as Array<{ id: string; invoice_preview_defaults_json: string | null }>;
    if (!rules.length) throw new ValidationError('Set up billing for this project first');
    const timestamp = new Date().toISOString();
    let changed = false;
    for (const rule of rules) {
      const before = billedDocumentsSettingOf(rule);
      if (before === input.attach) continue;
      const { attachBilledDocuments: _previous, ...kept } = parseObject(rule.invoice_preview_defaults_json) ?? {};
      const next = input.attach ? kept : { ...kept, attachBilledDocuments: false };
      sqlite
        .prepare('UPDATE billing_rule SET invoice_preview_defaults_json=?,updated_at=? WHERE id=?')
        .run(Object.keys(next).length ? JSON.stringify(next) : null, timestamp, rule.id);
      recordAuditEvent(sqlite, principal, 'billing_rule.update', 'billing_rule', rule.id, {
        projectId: input.projectId,
        field: 'invoicePreviewDefaults.attachBilledDocuments',
        streamType: input.streamType,
        before: { attachBilledDocuments: before },
        after: { attachBilledDocuments: input.attach },
      });
      changed = true;
    }
    return { changed, attachBilledDocuments: input.attach };
  });
}
