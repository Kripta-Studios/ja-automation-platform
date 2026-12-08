/**
 * Document type and work period (owner decision 2026-12-08): a project document says what it is
 * (service report, receipt, ...) and, for a service report, the day or period of the work it
 * reports. Invoice emails attach the service reports of the billed period, so the type and the
 * dates are typed fields, not free text.
 *
 * Storage: the type is `document.artifact_type`; the period lives in `artifact_metadata_json`
 * (`workDateFrom`, `workDateTo`, optional `timeEntryIds`). The access classification
 * (`artifact_classification`) is evidence and stays immutable after commit (migration 0019
 * trigger); bytes, hash, storage key and size are never touched.
 */
import type { DatabaseSync } from 'node:sqlite';
import type { Principal } from '@ja/domain';
import { assertActiveAccount, assertLiveSession } from '../../core/authorization.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { V3AccessDeniedError, V3ConflictError, V3NotFoundError, V3ValidationError } from '../../v3-repository.ts';

export const SERVICE_REPORT_ARTIFACT_TYPE = 'service_report';

/** The types a person chooses when uploading or re-typing a project document. */
export const DOCUMENT_KINDS = [
  'service_report',
  'receipt',
  'plc_backup',
  'technical_document',
  'other',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export function isDocumentKind(value: unknown): value is DocumentKind {
  return typeof value === 'string' && (DOCUMENT_KINDS as readonly string[]).includes(value);
}

/** Types written by dedicated workflows (signed sheets, sign-off evidence, report files). */
const WORKFLOW_ARTIFACT_TYPES = [
  'signed_timesheet',
  'customer_signoff_evidence',
  'report',
  'report_attachment',
  'legacy_private_artifact',
  'project_finance',
  'worker_compensation_statement',
  'invoice_collection_ledger',
] as const;

/** A service report may cover at most this many days (inclusive). */
export const MAX_WORK_PERIOD_DAYS = 92;
/** At most this many time entries are linked to one report. */
const MAX_LINKED_TIME_ENTRIES = 200;

export type DocumentWorkPeriod = Readonly<{ workDateFrom: string; workDateTo: string }>;

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Validate a work day (`to` empty) or an inclusive From–To period. */
export function parseWorkPeriod(from: unknown, to?: unknown): DocumentWorkPeriod {
  const workDateFrom = String(from ?? '').trim();
  const rawTo = String(to ?? '').trim();
  const workDateTo = rawTo || workDateFrom;
  if (!isIsoDate(workDateFrom)) throw new V3ValidationError('Work date is invalid');
  if (!isIsoDate(workDateTo)) throw new V3ValidationError('Work period end date is invalid');
  if (workDateTo < workDateFrom)
    throw new V3ValidationError('Work period end date must not be before its start date');
  const days =
    (Date.parse(`${workDateTo}T00:00:00Z`) - Date.parse(`${workDateFrom}T00:00:00Z`)) / 86_400_000 +
    1;
  if (days > MAX_WORK_PERIOD_DAYS) throw new V3ValidationError('Work period is too long');
  return { workDateFrom, workDateTo };
}

/** The stored artifact type for a chosen kind (`other` keeps the person's own short label). */
export function artifactTypeForKind(kind: DocumentKind, otherLabel?: string): string {
  if (kind !== 'other') return kind;
  const label = String(otherLabel ?? '').trim();
  if (!label) throw new V3ValidationError('Document type name is required');
  if (label.length > 100) throw new V3ValidationError('Document type name is too long');
  // "Other" must not smuggle in a listed kind (a service report without dates) or a workflow
  // type (which would make the file look like signed or sign-off evidence).
  const normalized = label.toLowerCase().replace(/[\s-]+/g, '_');
  if (
    (DOCUMENT_KINDS as readonly string[]).includes(normalized) ||
    (WORKFLOW_ARTIFACT_TYPES as readonly string[]).includes(normalized)
  )
    throw new V3ValidationError('Document type name is reserved; choose that type instead');
  return label;
}

/**
 * The uploader's own time entries on this project inside the period: the "obvious" link between
 * a service report and the hours it documents. Void entries are never linked.
 */
export function ownTimeEntryIdsForPeriod(
  sqlite: DatabaseSync,
  workerId: string,
  projectId: string,
  period: DocumentWorkPeriod,
): string[] {
  return (
    sqlite
      .prepare(
        `SELECT id FROM time_entry
          WHERE worker_id=? AND project_id=? AND work_date BETWEEN ? AND ? AND approval_state<>'void'
          ORDER BY work_date,id LIMIT ${MAX_LINKED_TIME_ENTRIES}`,
      )
      .all(workerId, projectId, period.workDateFrom, period.workDateTo) as Array<{ id: string }>
  ).map((row) => row.id);
}

/** `artifact_metadata_json` content for a service report (string values only). */
export function serviceReportMetadata(
  period: DocumentWorkPeriod,
  timeEntryIds: readonly string[] = [],
): Record<string, string> {
  return {
    workDateFrom: period.workDateFrom,
    workDateTo: period.workDateTo,
    ...(timeEntryIds.length ? { timeEntryIds: timeEntryIds.join(',') } : {}),
  };
}

type MetadataShape = { workDateFrom?: string; workDateTo?: string; timeEntryIds?: string };

function readMetadata(json: string | null): MetadataShape & Record<string, unknown> {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as MetadataShape & Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function periodOf(json: string | null): DocumentWorkPeriod | null {
  const metadata = readMetadata(json);
  const from = typeof metadata.workDateFrom === 'string' ? metadata.workDateFrom : '';
  const to = typeof metadata.workDateTo === 'string' ? metadata.workDateTo : from;
  return isIsoDate(from) && isIsoDate(to) && to >= from
    ? { workDateFrom: from, workDateTo: to }
    : null;
}

type DocumentRow = {
  id: string;
  project_id: string | null;
  owner_id: string;
  artifact_type: string | null;
  artifact_classification: string | null;
  artifact_metadata_json: string | null;
  storage_key: string;
  state: string;
  archived_at: string | null;
  version: number;
  safe_filename: string | null;
  original_filename: string | null;
};

/** Evidence bound to another workflow is re-typed only through that workflow. */
const BOUND_ELSEWHERE_SQL = `(
  d.storage_key NOT LIKE 'uploads/%'
  OR d.artifact_type IN (${WORKFLOW_ARTIFACT_TYPES.map((type) => `'${type}'`).join(',')})
  OR EXISTS (SELECT 1 FROM report_document_link WHERE document_id=d.id)
  OR EXISTS (SELECT 1 FROM customer_conformity WHERE signature_document_id=d.id)
  OR EXISTS (SELECT 1 FROM customer_conformity_evidence_attachment WHERE signature_document_id=d.id)
  OR EXISTS (SELECT 1 FROM project_closeout WHERE project_id=d.project_id AND instr(document_manifest_json,d.id)>0)
)`;

export type DocumentClassificationView = Readonly<{
  id: string;
  filename: string;
  projectId: string;
  version: number;
  artifactType: string;
  kind: DocumentKind;
  otherLabel: string;
  workDateFrom: string | null;
  workDateTo: string | null;
  linkedExpenses: ReadonlyArray<Readonly<{ id: string; spentOn: string; approvalState: string }>>;
  canReclassify: boolean;
  /** Why the type cannot change here (`null` when it can). */
  blockedReason: null | 'bound_elsewhere' | 'linked_expense_owner_only' | 'not_yours';
}>;

export type ReclassifyDocumentInput = Readonly<{
  documentId: string;
  expectedVersion: number;
  kind: string;
  otherLabel?: string;
  workDateFrom?: string;
  workDateTo?: string;
  linkTimeEntries?: boolean;
  /** Required when the file is the receipt of an expense. */
  confirmLinkedExpense?: boolean;
  reason?: string;
}>;

export type ServiceReportListing = Readonly<{
  documentId: string;
  projectId: string;
  sha256: string;
  filename: string;
  workDateFrom: string;
  workDateTo: string;
  /** `metadata`: typed work period; `uploaded`: no period stored, the upload day stands in. */
  dateSource: 'metadata' | 'uploaded';
  uploaderId: string;
  uploaderName: string;
  byteLength: number;
  mediaType: string;
  scanStatus: string;
  storageKey: string;
  timeEntryIds: readonly string[];
  createdAt: string;
}>;

const isAdministrator = (principal: Principal) =>
  principal.role === 'owner_admin' || principal.role === 'finance_admin';

/**
 * List one project's committed, current service reports with their work period and uploader.
 * Used by invoice emails to attach the reports of what is billed. `from`/`to` keep the reports
 * whose period overlaps that inclusive range. No access check: callers authorize first (the
 * repository method below does it for a principal).
 */
export function listServiceReportsForProject(
  sqlite: DatabaseSync,
  projectId: string,
  range: Readonly<{ from?: string; to?: string }> = {},
): ServiceReportListing[] {
  if (range.from && !isIsoDate(range.from)) throw new V3ValidationError('Range start is invalid');
  if (range.to && !isIsoDate(range.to)) throw new V3ValidationError('Range end is invalid');
  const rows = sqlite
    .prepare(
      `SELECT d.id,d.project_id,d.sha256,COALESCE(d.safe_filename,d.original_filename,d.id) filename,
              d.artifact_metadata_json,d.owner_id,u.name owner_name,d.byte_length,d.media_type,
              d.scan_status,d.storage_key,d.created_at
         FROM document d JOIN user u ON u.id=d.owner_id
        WHERE d.project_id=? AND d.artifact_type=? AND d.state='committed' AND d.archived_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM document child WHERE child.supersedes_id=d.id AND child.state='committed')
        ORDER BY d.created_at,d.id`,
    )
    .all(projectId, SERVICE_REPORT_ARTIFACT_TYPE) as Array<{
    id: string;
    project_id: string;
    sha256: string;
    filename: string;
    artifact_metadata_json: string | null;
    owner_id: string;
    owner_name: string;
    byte_length: number;
    media_type: string;
    scan_status: string;
    storage_key: string;
    created_at: string;
  }>;
  return rows
    .map((row): ServiceReportListing => {
      const period = periodOf(row.artifact_metadata_json);
      const uploaded = row.created_at.slice(0, 10);
      const ids = readMetadata(row.artifact_metadata_json).timeEntryIds;
      return {
        documentId: row.id,
        projectId: row.project_id,
        sha256: row.sha256,
        filename: row.filename,
        workDateFrom: period?.workDateFrom ?? uploaded,
        workDateTo: period?.workDateTo ?? uploaded,
        dateSource: period ? 'metadata' : 'uploaded',
        uploaderId: row.owner_id,
        uploaderName: row.owner_name,
        byteLength: row.byte_length,
        mediaType: row.media_type,
        scanStatus: row.scan_status,
        storageKey: row.storage_key,
        timeEntryIds: typeof ids === 'string' && ids ? ids.split(',') : [],
        createdAt: row.created_at,
      };
    })
    .filter(
      (report) =>
        (!range.to || report.workDateFrom <= range.to) &&
        (!range.from || report.workDateTo >= range.from),
    )
    .sort(
      (left, right) =>
        left.workDateFrom.localeCompare(right.workDateFrom) ||
        left.createdAt.localeCompare(right.createdAt) ||
        left.documentId.localeCompare(right.documentId),
    );
}

/** Work period and "Change type" availability for a page of Documents list rows. */
export function documentClassificationFacts(
  sqlite: DatabaseSync,
  principal: Principal,
  documentIds: readonly string[],
): Map<string, { workDateFrom: string | null; workDateTo: string | null; canReclassify: boolean }> {
  const facts = new Map<
    string,
    { workDateFrom: string | null; workDateTo: string | null; canReclassify: boolean }
  >();
  const ids = [...new Set(documentIds.filter(Boolean))].slice(0, 500);
  if (!ids.length) return facts;
  const rows = sqlite
    .prepare(
      `SELECT d.id,d.owner_id,d.artifact_classification,d.artifact_metadata_json,
              ${BOUND_ELSEWHERE_SQL} bound,
              EXISTS (SELECT 1 FROM expense WHERE receipt_document_id=d.id) linked
         FROM document d
        WHERE d.id IN (${ids.map(() => '?').join(',')}) AND d.state='committed' AND d.archived_at IS NULL
          AND d.project_id IS NOT NULL`,
    )
    .all(...ids) as Array<{
    id: string;
    owner_id: string;
    artifact_classification: string | null;
    artifact_metadata_json: string | null;
    bound: number;
    linked: number;
  }>;
  for (const row of rows) {
    const period = periodOf(row.artifact_metadata_json);
    facts.set(row.id, {
      workDateFrom: period?.workDateFrom ?? null,
      workDateTo: period?.workDateTo ?? null,
      canReclassify:
        principal.role !== 'auditor_read_only' &&
        !row.bound &&
        (isAdministrator(principal) ||
          (row.owner_id === principal.userId &&
            !row.linked &&
            row.artifact_classification !== 'finance')),
    });
  }
  return facts;
}

export class DocumentClassificationService {
  private readonly sqlite: DatabaseSync;
  constructor(sqlite: DatabaseSync) {
    this.sqlite = sqlite;
  }

  private load(documentId: string): DocumentRow & { bound: number } {
    const row = this.sqlite
      .prepare(
        `SELECT d.id,d.project_id,d.owner_id,d.artifact_type,d.artifact_classification,
                d.artifact_metadata_json,d.storage_key,d.state,d.archived_at,d.version,
                d.safe_filename,d.original_filename,${BOUND_ELSEWHERE_SQL} bound
           FROM document d WHERE d.id=?`,
      )
      .get(documentId) as (DocumentRow & { bound: number }) | undefined;
    if (!row || row.state !== 'committed' || row.archived_at || !row.project_id)
      throw new V3NotFoundError('Document not found');
    return row;
  }

  private assertCanRead(principal: Principal, row: DocumentRow): void {
    if (isAdministrator(principal) || principal.role === 'auditor_read_only') return;
    if (row.artifact_classification === 'finance' || row.owner_id !== principal.userId)
      throw new V3AccessDeniedError('Document type change requires the uploader, owner or finance');
    const today = new Date().toISOString().slice(0, 10);
    // The uploader keeps this only while still assigned to the project.
    if (
      !this.sqlite
        .prepare(
          "SELECT 1 FROM project_member WHERE project_id=? AND user_id=? AND status='active' AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?)",
        )
        .get(row.project_id, principal.userId, today, today)
    )
      throw new V3AccessDeniedError('Active project assignment required');
  }

  private linkedExpenses(documentId: string) {
    return (
      this.sqlite
        .prepare(
          'SELECT id,spent_on,approval_state FROM expense WHERE receipt_document_id=? ORDER BY spent_on,id',
        )
        .all(documentId) as Array<{ id: string; spent_on: string; approval_state: string }>
    ).map((row) => ({ id: row.id, spentOn: row.spent_on, approvalState: row.approval_state }));
  }

  private blockedReason(
    principal: Principal,
    row: DocumentRow & { bound: number },
    linkedCount: number,
  ): DocumentClassificationView['blockedReason'] {
    if (row.bound) return 'bound_elsewhere';
    if (isAdministrator(principal)) return null;
    if (row.owner_id !== principal.userId || row.artifact_classification === 'finance')
      return 'not_yours';
    if (linkedCount > 0) return 'linked_expense_owner_only';
    return null;
  }

  describe(principal: Principal, documentId: string): DocumentClassificationView {
    assertActiveAccount(this.sqlite, principal, V3AccessDeniedError);
    const row = this.load(documentId);
    this.assertCanRead(principal, row);
    const linkedExpenses = this.linkedExpenses(row.id);
    const artifactType = row.artifact_type ?? '';
    const kind: DocumentKind = isDocumentKind(artifactType) ? artifactType : 'other';
    const period = periodOf(row.artifact_metadata_json);
    const blockedReason =
      principal.role === 'auditor_read_only'
        ? 'not_yours'
        : this.blockedReason(principal, row, linkedExpenses.length);
    return {
      id: row.id,
      filename: row.safe_filename ?? row.original_filename ?? row.id,
      projectId: row.project_id!,
      version: row.version,
      artifactType,
      kind,
      otherLabel: kind === 'other' ? artifactType : '',
      workDateFrom: period?.workDateFrom ?? null,
      workDateTo: period?.workDateTo ?? null,
      linkedExpenses,
      canReclassify: blockedReason === null,
      blockedReason,
    };
  }

  /**
   * Change a committed project document's type and work period. Owner and finance may re-type
   * any ordinary upload; the uploader may re-type his own file while no expense uses it as its
   * receipt. A receipt linked to an expense needs an explicit confirmation. Audited with the
   * before and after values; bytes, hash, size, storage and access classification never change.
   */
  reclassify(principal: Principal, input: ReclassifyDocumentInput) {
    assertActiveAccount(this.sqlite, principal, V3AccessDeniedError);
    if (principal.role === 'auditor_read_only')
      throw new V3AccessDeniedError('Read-only auditors cannot change documents');
    assertLiveSession(this.sqlite, principal, V3AccessDeniedError);
    if (!isDocumentKind(input.kind)) throw new V3ValidationError('Document type is invalid');
    const reason = String(input.reason ?? '').trim();
    if (reason.length > 500) throw new V3ValidationError('Document type change reason is too long');
    const artifactType = artifactTypeForKind(input.kind, input.otherLabel);
    const period =
      input.kind === SERVICE_REPORT_ARTIFACT_TYPE
        ? parseWorkPeriod(input.workDateFrom, input.workDateTo)
        : null;
    return runImmediateTransaction(this.sqlite, 'document-classification', () => {
      const row = this.load(input.documentId);
      this.assertCanRead(principal, row);
      const linkedExpenses = this.linkedExpenses(row.id);
      const blocked = this.blockedReason(principal, row, linkedExpenses.length);
      if (blocked === 'bound_elsewhere')
        throw new V3ConflictError('Document type is set by its workflow and is immutable here');
      if (blocked === 'not_yours')
        throw new V3AccessDeniedError('Document type change requires the uploader, owner or finance');
      if (blocked === 'linked_expense_owner_only')
        throw new V3AccessDeniedError('Only an owner or finance may re-type an expense receipt');
      if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion !== row.version)
        throw new V3ConflictError('Document changed while the form was open');
      // A receipt keeps its immutable `receipt` classification; a file uploaded as anything else
      // cannot become a receipt (that would also expose it to the unreferenced-receipt cleanup).
      if (artifactType === 'receipt' && row.artifact_classification !== 'receipt')
        throw new V3ValidationError('Only a file uploaded as a receipt can be typed as a receipt');
      if (linkedExpenses.length && artifactType !== 'receipt' && input.confirmLinkedExpense !== true)
        throw new V3ConflictError('Document is the receipt of an expense; confirm the type change');

      const metadata = readMetadata(row.artifact_metadata_json);
      const beforePeriod = periodOf(row.artifact_metadata_json);
      const kept = Object.fromEntries(
        Object.entries(metadata).filter(
          ([key]) => !['workDateFrom', 'workDateTo', 'timeEntryIds'].includes(key),
        ),
      );
      const timeEntryIds =
        period && input.linkTimeEntries !== false
          ? ownTimeEntryIdsForPeriod(this.sqlite, row.owner_id, row.project_id!, period)
          : [];
      const nextMetadata = period ? { ...kept, ...serviceReportMetadata(period, timeEntryIds) } : kept;
      const nextJson = Object.keys(nextMetadata).length ? JSON.stringify(nextMetadata) : null;
      if (artifactType === row.artifact_type && nextJson === row.artifact_metadata_json)
        return { documentId: row.id, version: row.version, changed: false };

      const timestamp = new Date().toISOString();
      const updated = this.sqlite
        .prepare(
          `UPDATE document SET artifact_type=?,artifact_metadata_json=?,updated_at=?,version=version+1
            WHERE id=? AND version=? AND state='committed' AND archived_at IS NULL`,
        )
        .run(artifactType, nextJson, timestamp, row.id, row.version);
      if (updated.changes !== 1) throw new V3ConflictError('Document changed while the form was open');
      // The reviewed audit manifest's document metadata action (migration 0044); `change`
      // names this metadata edit so the history reads "type changed from → to".
      recordAuditEvent(this.sqlite, principal, 'owner.catalog.update', 'document', row.id, {
        change: 'document.reclassify',
        projectId: row.project_id,
        before: {
          artifactType: row.artifact_type,
          workDateFrom: beforePeriod?.workDateFrom ?? null,
          workDateTo: beforePeriod?.workDateTo ?? null,
        },
        after: {
          artifactType,
          workDateFrom: period?.workDateFrom ?? null,
          workDateTo: period?.workDateTo ?? null,
          linkedTimeEntries: timeEntryIds.length,
        },
        linkedExpenseIds: linkedExpenses.map((expense) => expense.id),
        confirmedLinkedExpense: linkedExpenses.length > 0 && input.confirmLinkedExpense === true,
        ...(reason ? { reason } : {}),
      });
      return { documentId: row.id, version: row.version + 1, changed: true };
    });
  }
}
