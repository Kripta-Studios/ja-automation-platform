import type { DatabaseSync } from 'node:sqlite';
import { canManageBilling, newId, type Principal } from '@ja/domain';
import { AccessDeniedError, ValidationError } from '../../repository.ts';
import { assertLiveSession } from '../../core/authorization.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import {
  PrivateFileProofError,
  privateDocumentRoot,
  readVerifiedPrivateFile,
} from '../../core/private-file-read.ts';
import {
  V3AccessDeniedError,
  V3Repository,
  malwareScannerRequired,
  scannerStatusAllowsPrivateDownload,
} from '../../v3-repository.ts';
import { receiptsAppendixOfSnapshot } from '../invoices/invoice-receipts-snapshot.ts';

/**
 * Project files sent by e-mail (owner request 2026-12-08: "send all attachments together with
 * the invoice"). Shared by the invoice e-mail and by "Send project files" from Documents.
 *
 * - Who: Finance or the owner only, active account, live session (same as invoice e-mail).
 * - Which files: exactly what the document download API would hand this person
 *   (`V3Repository.authorizeDocument`: role, project scope, finance class, scan status,
 *   committed), plus: not archived, same project, not superseded, an e-mail-safe media type.
 * - Frozen: each file is identified by id + sha256 + byte length at queue time; the mail worker
 *   re-reads the bytes (no symlinks) and refuses any change.
 * - Size: at most 20 files and 15 MiB of files (the receipts appendix "second file" limit), and
 *   18 MiB for the whole e-mail with the invoice PDF (under 25 MB after base64).
 * - Sensitive files (sensitive flag, sensitivity sensitive/customer_private, classification
 *   confidential/identity/hr/security/finance) need their own confirmation tick.
 * - Audited per file: `artifact.access` (document) + `document_access_event` 'email_queued'.
 */

export const EMAIL_DOCUMENTS_MAX_COUNT = 20;
/** Same as RECEIPTS_APPENDIX_MAX_BYTES (packages/reporting invoice-receipts-appendix.ts). */
export const EMAIL_DOCUMENTS_MAX_BYTES = 15 * 1024 * 1024;
/** Invoice PDF + project files in one message; about 24.9 MB once base64-encoded. */
export const EMAIL_MESSAGE_ATTACHMENTS_MAX_BYTES = 18 * 1024 * 1024;
export const EMAIL_DOCUMENT_MEDIA_TYPES: readonly string[] = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'text/plain',
];
export const EMAIL_SENSITIVE_CLASSIFICATIONS: readonly string[] = [
  'confidential',
  'identity',
  'hr',
  'security',
  'finance',
];
const SENSITIVE_SENSITIVITIES: readonly string[] = ['sensitive', 'customer_private'];
const DOCUMENT_ID = /^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u;
const SHA256 = /^[a-f0-9]{64}$/u;
const LIST_LIMIT = 500;

export type EmailDocumentLimits = Readonly<{
  maxCount: number;
  maxBytes: number;
  messageMaxBytes: number;
}>;

export const EMAIL_DOCUMENT_LIMITS: EmailDocumentLimits = Object.freeze({
  maxCount: EMAIL_DOCUMENTS_MAX_COUNT,
  maxBytes: EMAIL_DOCUMENTS_MAX_BYTES,
  messageMaxBytes: EMAIL_MESSAGE_ATTACHMENTS_MAX_BYTES,
});

export type EmailDocumentGroup = 'report' | 'receipt' | 'other';
export type AttachableDocumentBlock =
  | 'in_invoice_pdf'
  | 'unsupported_type'
  | 'too_large'
  | 'unavailable';

export type AttachableDocument = Readonly<{
  id: string;
  projectId: string;
  /** The name the client receives (original upload name, NFC). */
  filename: string;
  mediaType: string;
  byteLength: number;
  group: EmailDocumentGroup;
  artifactType: string | null;
  classification: string | null;
  sensitivity: string;
  uploaderId: string;
  uploaderName: string | null;
  createdAt: string;
  /** Service report work period (artifact_metadata_json), when stored. */
  workDateFrom: string | null;
  workDateTo: string | null;
  /** The file is the receipt of an expense of this project. */
  linkedToExpense: boolean;
  /** Needs the per-file "I checked this file can go to the client" tick. */
  sensitive: boolean;
  /** Already inside the issued invoice PDF (receipts appendix); never attached twice. */
  alreadyInReceiptsAppendix: boolean;
  selectable: boolean;
  block: AttachableDocumentBlock | null;
}>;

export type EmailDocumentSelection = Readonly<{
  documentIds: readonly string[];
  sensitiveConfirmedIds?: readonly string[];
}>;

export type FrozenEmailDocument = Readonly<{
  documentId: string;
  filename: string;
  mediaType: string;
  byteLength: number;
  sha256: string;
  sensitive: boolean;
  sensitiveConfirmed: boolean;
}>;

type DocumentRow = {
  id: string;
  project_id: string | null;
  owner_id: string;
  owner_name: string | null;
  storage_key: string;
  media_type: string;
  original_filename: string | null;
  safe_filename: string | null;
  sensitivity: string;
  sensitive: number;
  sha256: string;
  byte_length: number;
  state: string;
  scan_status: string;
  artifact_type: string | null;
  artifact_classification: string | null;
  artifact_metadata_json: string | null;
  archived_at: string | null;
  created_at: string;
  superseded: number;
  linked_expense: number;
  internal_cost_receipt?: number;
};

const DOCUMENT_COLUMNS = `d.id,d.project_id,d.owner_id,u.name owner_name,d.storage_key,d.media_type,
  d.original_filename,d.safe_filename,d.sensitivity,d.sensitive,d.sha256,d.byte_length,d.state,
  d.scan_status,d.artifact_type,d.artifact_classification,d.artifact_metadata_json,d.archived_at,
  d.created_at,
  EXISTS(SELECT 1 FROM document child WHERE child.supersedes_id=d.id AND child.state='committed') superseded,
  EXISTS(SELECT 1 FROM expense e WHERE e.receipt_document_id=d.id) linked_expense,
  EXISTS(SELECT 1 FROM expense e WHERE e.receipt_document_id=d.id AND e.invoice_id IS NULL AND e.approval_state<>'void') internal_cost_receipt`;

/** Control characters, quotes and path separators never appear in an attachment name. */
const isUnsafeNameCharacter = (character: string): boolean => {
  const code = character.charCodeAt(0);
  return code < 32 || code === 127 || character === '"' || character === '\\' || character === '/';
};

/** Finance or owner, active, same role as stored, live session. */
export function assertCanEmailDocuments(sqlite: DatabaseSync, principal: Principal): void {
  const user = sqlite.prepare('SELECT role,status FROM user WHERE id=?').get(principal.userId) as
    | { role?: string; status?: string }
    | undefined;
  if (!canManageBilling(principal) || user?.status !== 'active' || user.role !== principal.role)
    throw new AccessDeniedError('Active Finance or Owner account required');
  assertLiveSession(sqlite, principal, AccessDeniedError);
}

/**
 * The receipts-appendix predicate plus finance and customer-private files, and receipts of
 * expenses not billed on any invoice (internal costs, maybe a worker's card or personal data;
 * review 2026-12-08), so each needs its own confirmation tick.
 * A file typed as a service report is not an internal-cost receipt even when an expense still
 * points at it (owner decision 2026-12-09: Izac's service reports uploaded as receipts, re-typed
 * by Antonny); the other rules (flag, sensitivity, classification) still apply.
 */
export function isSensitiveEmailDocument(row: {
  sensitive: number | boolean | null;
  sensitivity: string | null;
  artifact_classification: string | null;
  artifact_type?: string | null;
  internal_cost_receipt?: number | boolean | null;
}): boolean {
  return (
    row.sensitive === 1 ||
    row.sensitive === true ||
    (Number(row.internal_cost_receipt ?? 0) === 1 && !isServiceReportType(row.artifact_type)) ||
    SENSITIVE_SENSITIVITIES.includes(row.sensitivity ?? '') ||
    EMAIL_SENSITIVE_CLASSIFICATIONS.includes(row.artifact_classification ?? '')
  );
}

/**
 * The attachment name: the original upload name (NFC, accents kept), without path separators,
 * quotes or control characters, at most 180 characters with its extension kept.
 */
export function emailDocumentFilename(row: {
  original_filename: string | null;
  safe_filename: string | null;
}): string {
  const clean = (value: string | null) =>
    (value ?? '')
      .normalize('NFC')
      .split('')
      .map((character) => (isUnsafeNameCharacter(character) ? '_' : character))
      .join('')
      .replace(/\s+/gu, ' ')
      .trim();
  let name = clean(row.original_filename) || clean(row.safe_filename) || 'document';
  if (name.startsWith('.')) name = `document${name}`;
  if ([...name].length > 180) {
    const dot = name.lastIndexOf('.');
    const extension = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : '';
    name = [...name.slice(0, name.length - extension.length)].slice(0, 180 - extension.length).join('') + extension;
  }
  return name;
}

/** The "Service report" document type (upload form or Documents -> Change type). */
export function isServiceReportType(type: string | null | undefined): boolean {
  return (type ?? '').toLowerCase() === 'service_report';
}

/**
 * The attach-list group. The Service report type wins over an expense link: a service report
 * uploaded as a receipt (and still the receipt of an expense) is shown with the reports once
 * re-typed (owner decision 2026-12-09). A receipt already inside the invoice PDF stays blocked
 * (`in_invoice_pdf`) whatever its group, so it is never attached a second time.
 */
function groupOf(row: Pick<DocumentRow, 'artifact_type' | 'linked_expense'>): EmailDocumentGroup {
  const type = (row.artifact_type ?? '').toLowerCase();
  if (isServiceReportType(type)) return 'report';
  if (type === 'receipt' || Number(row.linked_expense) === 1) return 'receipt';
  if (/report|service|technical|signed_timesheet/u.test(type)) return 'report';
  return 'other';
}

function workPeriodOf(json: string | null): { from: string | null; to: string | null } {
  try {
    const value = json ? (JSON.parse(json) as Record<string, unknown>) : {};
    const date = (item: unknown) =>
      typeof item === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(item) ? item : null;
    const from = date(value.workDateFrom);
    return { from, to: date(value.workDateTo) ?? from };
  } catch {
    return { from: null, to: null };
  }
}

const parseJson = (value: unknown): Record<string, unknown> | null => {
  try {
    const parsed = typeof value === 'string' ? (JSON.parse(value) as unknown) : null;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

/**
 * Receipts the issued invoice PDF already carries (receipts appendix of the issued snapshot and
 * of every corrected version). These are never attached a second time.
 */
export function invoiceReceiptsAppendixDocumentIds(
  sqlite: DatabaseSync,
  invoiceId: string,
): Set<string> {
  const ids = new Set<string>();
  const snapshots: unknown[] = [
    (sqlite.prepare('SELECT snapshot_json FROM invoice WHERE id=?').get(invoiceId) as
      | { snapshot_json?: unknown }
      | undefined)?.snapshot_json,
  ];
  if (
    sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='invoice_revision'").get()
  )
    for (const row of sqlite
      .prepare('SELECT snapshot_json FROM invoice_revision WHERE invoice_id=?')
      .all(invoiceId) as Array<{ snapshot_json?: unknown }>)
      snapshots.push(row.snapshot_json);
  for (const json of snapshots) {
    const snapshot = parseJson(json);
    if (!snapshot) continue;
    let appendix;
    try {
      appendix = receiptsAppendixOfSnapshot(snapshot);
    } catch {
      appendix = undefined;
    }
    if (!appendix?.included) continue;
    for (const item of appendix.items) if (item.included && item.documentId) ids.add(item.documentId);
  }
  return ids;
}

/**
 * Loader for the attach list (invoice send form and Documents "Send"): this project's committed,
 * current, not archived files, newest first, each with why it cannot be chosen (if so).
 * With `invoiceId` the project is the invoice's, and receipts already in its PDF are blocked.
 */
export function listAttachableDocuments(
  sqlite: DatabaseSync,
  principal: Principal,
  input: Readonly<{ projectId?: string; invoiceId?: string }>,
): { projectId: string; invoiceId: string | null; documents: AttachableDocument[]; limits: EmailDocumentLimits } {
  assertCanEmailDocuments(sqlite, principal);
  let projectId = input.projectId ?? '';
  let inInvoice = new Set<string>();
  if (input.invoiceId) {
    const invoice = sqlite.prepare('SELECT project_id FROM invoice WHERE id=?').get(input.invoiceId) as
      | { project_id?: string }
      | undefined;
    if (!invoice?.project_id) throw new ValidationError('Invoice not found');
    if (projectId && projectId !== invoice.project_id)
      throw new ValidationError('The invoice belongs to another project.');
    projectId = invoice.project_id;
    inInvoice = invoiceReceiptsAppendixDocumentIds(sqlite, input.invoiceId);
  }
  if (!projectId || !sqlite.prepare('SELECT 1 FROM project WHERE id=?').get(projectId))
    throw new ValidationError('Project not found');
  const scannerRequired = malwareScannerRequired();
  const v3 = new V3Repository(sqlite);
  const rows = sqlite
    .prepare(
      `SELECT ${DOCUMENT_COLUMNS} FROM document d LEFT JOIN user u ON u.id=d.owner_id
        WHERE d.project_id=? AND d.state='committed' AND d.archived_at IS NULL
          AND COALESCE(d.artifact_type,'')<>'invoice_receipts_overflow'
        ORDER BY d.created_at DESC,d.id DESC LIMIT ${LIST_LIMIT}`,
    )
    // The receipts second file of an invoice (invoice-receipts-overflow.ts) goes with that
    // invoice's e-mail automatically; it is never offered as a project file to tick.
    .all(projectId) as DocumentRow[];
  const documents: AttachableDocument[] = [];
  for (const row of rows) {
    if (Number(row.superseded) === 1) continue;
    // Same gate as the download API; a file this person may not open is not listed at all.
    let block: AttachableDocumentBlock | null = null;
    try {
      v3.authorizeDocument(principal, row.id, { rejectArchived: true });
    } catch (cause) {
      if (cause instanceof V3AccessDeniedError) continue;
      block = 'unavailable';
    }
    if (!block && !scannerStatusAllowsPrivateDownload(row.scan_status, scannerRequired))
      block = 'unavailable';
    const alreadyInReceiptsAppendix = inInvoice.has(row.id);
    if (!block && alreadyInReceiptsAppendix) block = 'in_invoice_pdf';
    if (!block && !EMAIL_DOCUMENT_MEDIA_TYPES.includes(row.media_type)) block = 'unsupported_type';
    if (!block && Number(row.byte_length) > EMAIL_DOCUMENTS_MAX_BYTES) block = 'too_large';
    const period = workPeriodOf(row.artifact_metadata_json);
    documents.push({
      id: row.id,
      projectId,
      filename: emailDocumentFilename(row),
      mediaType: row.media_type,
      byteLength: Number(row.byte_length),
      group: groupOf(row),
      artifactType: row.artifact_type,
      classification: row.artifact_classification,
      sensitivity: row.sensitivity,
      uploaderId: row.owner_id,
      uploaderName: row.owner_name,
      createdAt: row.created_at,
      workDateFrom: period.from,
      workDateTo: period.to,
      linkedToExpense: Number(row.linked_expense) === 1,
      sensitive: isSensitiveEmailDocument(row),
      alreadyInReceiptsAppendix,
      selectable: block === null,
      block,
    });
  }
  return { projectId, invoiceId: input.invoiceId ?? null, documents, limits: EMAIL_DOCUMENT_LIMITS };
}

/** Ids posted by a form or JSON: a list or one comma/newline separated string. */
export function emailDocumentIdList(value: unknown): string[] {
  const items = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/[,\n]/u)
      : value === undefined || value === null
        ? []
        : [value];
  const ids = items.map((item) => String(item ?? '').trim()).filter(Boolean);
  if (ids.length > EMAIL_DOCUMENTS_MAX_COUNT * 2)
    throw new ValidationError(`Choose at most ${EMAIL_DOCUMENTS_MAX_COUNT} files.`);
  for (const id of ids) if (!DOCUMENT_ID.test(id)) throw new ValidationError('Choose the files again.');
  return ids;
}

export const EMAIL_DOCUMENTS_TOO_LARGE_MESSAGE =
  'The files are too large for one email. Keep them under 15 MB.';
export const EMAIL_MESSAGE_TOO_LARGE_MESSAGE =
  'The invoice PDF and the files are too large for one email. Keep them under 18 MB.';

/**
 * Check the chosen files and freeze them (id + sha256 + size + name) for one e-mail. Keeps the
 * order chosen. Reads every file once to prove its bytes. Throws ValidationError /
 * AccessDeniedError with a message the dialog can show.
 */
export function freezeEmailDocuments(
  sqlite: DatabaseSync,
  principal: Principal,
  input: EmailDocumentSelection &
    Readonly<{
      projectId: string;
      excludeDocumentIds?: ReadonlySet<string>;
      otherAttachmentBytes?: number;
      documentRoot?: string;
    }>,
): FrozenEmailDocument[] {
  const ids = emailDocumentIdList(input.documentIds);
  if (!ids.length) return [];
  assertCanEmailDocuments(sqlite, principal);
  if (new Set(ids).size !== ids.length) throw new ValidationError('A file is chosen twice.');
  if (ids.length > EMAIL_DOCUMENTS_MAX_COUNT)
    throw new ValidationError(`Choose at most ${EMAIL_DOCUMENTS_MAX_COUNT} files.`);
  const confirmed = new Set(emailDocumentIdList(input.sensitiveConfirmedIds ?? []));
  const v3 = new V3Repository(sqlite);
  const root = input.documentRoot ?? privateDocumentRoot();
  const frozen: FrozenEmailDocument[] = [];
  let total = 0;
  for (const id of ids) {
    let proof: ReturnType<V3Repository['authorizeDocument']>;
    try {
      proof = v3.authorizeDocument(principal, id, { rejectArchived: true });
    } catch (cause) {
      if (cause instanceof V3AccessDeniedError)
        throw new AccessDeniedError('You cannot send one of the chosen files.');
      throw new ValidationError('A chosen file is no longer available. Reload and choose again.');
    }
    const row = sqlite
      .prepare(`SELECT ${DOCUMENT_COLUMNS} FROM document d LEFT JOIN user u ON u.id=d.owner_id WHERE d.id=?`)
      .get(id) as DocumentRow | undefined;
    if (
      !row ||
      row.state !== 'committed' ||
      row.archived_at ||
      Number(row.superseded) === 1 ||
      row.sha256 !== proof.sha256 ||
      Number(row.byte_length) !== proof.byteLength
    )
      throw new ValidationError('A chosen file is no longer available. Reload and choose again.');
    if (row.project_id !== input.projectId)
      throw new ValidationError('Choose files of this project only.');
    if (input.excludeDocumentIds?.has(id))
      throw new ValidationError('A chosen receipt is already in the invoice PDF.');
    if (!EMAIL_DOCUMENT_MEDIA_TYPES.includes(row.media_type))
      throw new ValidationError('A chosen file type cannot be sent by email.');
    const sensitive = isSensitiveEmailDocument(row);
    if (sensitive && !confirmed.has(id))
      throw new ValidationError('Confirm each sensitive file before sending.');
    total += Number(row.byte_length);
    frozen.push({
      documentId: id,
      filename: emailDocumentFilename(row),
      mediaType: row.media_type,
      byteLength: Number(row.byte_length),
      sha256: row.sha256,
      sensitive,
      sensitiveConfirmed: sensitive,
    });
  }
  if (total > EMAIL_DOCUMENTS_MAX_BYTES) throw new ValidationError(EMAIL_DOCUMENTS_TOO_LARGE_MESSAGE);
  const message = total + Math.max(0, Number(input.otherAttachmentBytes ?? 0));
  if (message > EMAIL_MESSAGE_ATTACHMENTS_MAX_BYTES)
    throw new ValidationError(EMAIL_MESSAGE_TOO_LARGE_MESSAGE);
  for (const document of frozen) {
    const row = sqlite.prepare('SELECT storage_key FROM document WHERE id=?').get(document.documentId) as {
      storage_key: string;
    };
    try {
      readVerifiedPrivateFile(root, row.storage_key, document.sha256, document.byteLength, EMAIL_DOCUMENTS_MAX_BYTES);
    } catch {
      throw new ValidationError('A chosen file failed its integrity check. Ask support.');
    }
  }
  return frozen;
}

/** Validate the `documents` key of a stored outbox payload (written by this module). */
export function parseFrozenEmailDocuments(value: unknown): FrozenEmailDocument[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > EMAIL_DOCUMENTS_MAX_COUNT)
    throw new Error('Invalid frozen documents');
  const seen = new Set<string>();
  return value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Invalid frozen document');
    const record = item as Record<string, unknown>;
    const documentId = String(record.documentId ?? '');
    const filename = record.filename;
    if (
      !DOCUMENT_ID.test(documentId) ||
      seen.has(documentId) ||
      typeof filename !== 'string' ||
      !filename ||
      filename.length > 255 ||
      filename.split('').some(isUnsafeNameCharacter) ||
      typeof record.mediaType !== 'string' ||
      !EMAIL_DOCUMENT_MEDIA_TYPES.includes(record.mediaType) ||
      !Number.isSafeInteger(record.byteLength) ||
      Number(record.byteLength) <= 0 ||
      Number(record.byteLength) > EMAIL_DOCUMENTS_MAX_BYTES ||
      typeof record.sha256 !== 'string' ||
      !SHA256.test(record.sha256) ||
      typeof record.sensitive !== 'boolean' ||
      typeof record.sensitiveConfirmed !== 'boolean' ||
      (record.sensitive && !record.sensitiveConfirmed)
    )
      throw new Error('Invalid frozen document');
    seen.add(documentId);
    return {
      documentId,
      filename,
      mediaType: record.mediaType,
      byteLength: Number(record.byteLength),
      sha256: record.sha256,
      sensitive: record.sensitive,
      sensitiveConfirmed: record.sensitiveConfirmed,
    };
  });
}

const contentMatchesMediaType = (mediaType: string, bytes: Buffer): boolean => {
  switch (mediaType) {
    case 'application/pdf':
      return bytes.subarray(0, 5).toString('latin1') === '%PDF-';
    case 'image/jpeg':
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case 'image/png':
      return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case 'image/webp':
      return (
        bytes.subarray(0, 4).toString('latin1') === 'RIFF' &&
        bytes.subarray(8, 12).toString('latin1') === 'WEBP'
      );
    case 'image/heic':
    case 'image/heif':
      return (
        bytes.subarray(4, 8).toString('latin1') === 'ftyp' &&
        ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(
          bytes.subarray(8, 12).toString('latin1').toLowerCase(),
        )
      );
    case 'text/plain':
      if (bytes.includes(0)) return false;
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        return true;
      } catch {
        return false;
      }
    default:
      return false;
  }
};

/**
 * Mail worker: re-check every frozen file for the person who asked (still allowed by the
 * download rules, not archived, same project, same bytes) and read it without following
 * symlinks. Rows queued before project files existed have no `documents` key and give [].
 */
export function readFrozenEmailDocumentsForDelivery(
  sqlite: DatabaseSync,
  documentRoot: string | undefined,
  payloadDocuments: unknown,
  context: Readonly<{ projectId: string; requestedBy: string; otherAttachmentBytes?: number }>,
): Array<FrozenEmailDocument & { content: Buffer }> {
  const frozen = parseFrozenEmailDocuments(payloadDocuments);
  if (!frozen.length) return [];
  if (!documentRoot) throw new Error('Project file unavailable');
  const requester = sqlite.prepare('SELECT role,status FROM user WHERE id=?').get(context.requestedBy) as
    | { role?: string; status?: string }
    | undefined;
  if (
    requester?.status !== 'active' ||
    (requester.role !== 'owner_admin' && requester.role !== 'finance_admin')
  )
    throw new Error('Project file requester is no longer allowed');
  const principal = {
    userId: context.requestedBy,
    role: requester.role,
    projectIds: new Set<string>(),
  } as Principal;
  const v3 = new V3Repository(sqlite);
  let total = 0;
  const result = frozen.map((document) => {
    try {
      v3.authorizeDocument(principal, document.documentId, { rejectArchived: true });
    } catch {
      throw new Error('Project file unavailable');
    }
    const row = sqlite
      .prepare(`SELECT ${DOCUMENT_COLUMNS} FROM document d LEFT JOIN user u ON u.id=d.owner_id WHERE d.id=?`)
      .get(document.documentId) as DocumentRow | undefined;
    if (
      !row ||
      row.state !== 'committed' ||
      row.archived_at ||
      // A file corrected (replaced) after queueing is not sent in its old version.
      Number(row.superseded) === 1 ||
      row.project_id !== context.projectId ||
      row.sha256 !== document.sha256 ||
      Number(row.byte_length) !== document.byteLength ||
      row.media_type !== document.mediaType
    )
      throw new Error('Project file unavailable');
    if (isSensitiveEmailDocument(row) && !document.sensitiveConfirmed)
      throw new Error('Project file sensitivity changed');
    let content: Buffer;
    try {
      content = readVerifiedPrivateFile(
        documentRoot,
        row.storage_key,
        document.sha256,
        document.byteLength,
        EMAIL_DOCUMENTS_MAX_BYTES,
      );
    } catch (cause) {
      if (cause instanceof PrivateFileProofError) throw new Error('Project file integrity mismatch');
      throw new Error('Project file unavailable');
    }
    if (!contentMatchesMediaType(document.mediaType, content))
      throw new Error('Project file integrity mismatch');
    total += content.length;
    return { ...document, content };
  });
  if (
    total > EMAIL_DOCUMENTS_MAX_BYTES ||
    total + Math.max(0, Number(context.otherAttachmentBytes ?? 0)) > EMAIL_MESSAGE_ATTACHMENTS_MAX_BYTES
  )
    throw new Error('Project files exceed the email size limit');
  return result;
}

/**
 * Audit who sent which files to whom: one `artifact.access` (document) and one
 * `document_access_event` ('email_queued') per file per confirmed send. Call inside the
 * queueing transaction, after the outbox rows exist.
 */
export function recordEmailDocumentAccess(
  sqlite: DatabaseSync,
  principal: Principal,
  documents: readonly FrozenEmailDocument[],
  context: Readonly<{
    projectId: string;
    invoiceId: string | null;
    topic: string;
    to: readonly string[];
    cc: readonly string[];
    outboxEventIds: readonly string[];
    confirmedPreviewFingerprint: string;
  }>,
): void {
  if (!documents.length || !context.outboxEventIds.length) return;
  const occurredAt = new Date().toISOString();
  for (const document of documents) {
    sqlite
      .prepare(
        'INSERT INTO document_access_event(id,document_id,user_id,action,occurred_at) VALUES(?,?,?,?,?)',
      )
      .run(newId(), document.documentId, principal.userId, 'email_queued', occurredAt);
    recordAuditEvent(sqlite, principal, 'artifact.access', 'document', document.documentId, {
      artifactType: 'project_document',
      kind: 'email_attachment',
      accessMethod: 'email',
      outcome: 'authorized',
      topic: context.topic,
      projectId: context.projectId,
      invoiceId: context.invoiceId,
      filename: document.filename,
      mediaType: document.mediaType,
      sha256: document.sha256,
      byteLength: document.byteLength,
      sensitive: document.sensitive,
      sensitiveConfirmed: document.sensitiveConfirmed,
      recipients: { to: [...context.to], cc: [...context.cc] },
      outboxEventIds: [...context.outboxEventIds],
      confirmedPreviewFingerprint: context.confirmedPreviewFingerprint,
    });
  }
}

/** Short audit form of frozen files (used in `invoice.send` details). */
export function emailDocumentAuditList(documents: readonly FrozenEmailDocument[]) {
  return documents.map((document) => ({
    documentId: document.documentId,
    filename: document.filename,
    sha256: document.sha256,
    byteLength: document.byteLength,
    sensitiveConfirmed: document.sensitiveConfirmed,
  }));
}
