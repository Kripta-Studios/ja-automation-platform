import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { isStrictIsoCalendarDate } from '@ja/billing-engine';
import { PERIOD_REPORT_TEMPLATE_VERSION, newId, type Principal } from '@ja/domain';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';
import { assertLiveSession } from '../../core/authorization.ts';
import {
  BACK_OFFICE_CANNOT,
  assertNotBackOffice,
  isBackOfficeUser,
  readBackOffice,
} from '../../core/back-office-read.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { V3Repository } from '../../v3-repository.ts';
import { validateEffectiveTimeEntry } from '../time/time-entry-repository.ts';
import { OwnerRecordManagement } from './owner-record-management.ts';
import {
  draftHolders,
  releaseFromDraftInvoices,
  type DraftHolder,
  type DraftReleaseCause,
  type DraftReleaseResult,
} from './owner-draft-release.ts';
import { EXTERNALLY_INVOICED_TIME_SQL } from './owner-time-external-mark.ts';
import {
  NO_ASSIGNMENT_EXTENSION,
  NO_ASSIGNMENT_MESSAGE,
  assignmentCovers,
  assignmentNeed,
  type OwnerAssignmentNeed,
  type OwnerEnsureAssignment,
} from './owner-assignment-cover.ts';
import { notifyWorkerOfOwnerEdit } from './owner-edit-notice.ts';
import {
  EXTERNAL_INCOME_SCHEMA_MISSING_MESSAGE,
  cleanExternalIncome,
  hasExternalIncomeSchema,
  readExternalIncome,
  removeExternalIncome,
  saveExternalIncome,
  splitByMinutes,
  type CleanExternalIncome,
  type ExternalIncome,
  type ExternalIncomeInput,
} from './external-invoice-income.ts';

export {
  EXTERNALLY_INVOICED_TIME_SQL,
  autoRevertExternalInvoiceMark,
  isExternallyInvoiced,
} from './owner-time-external-mark.ts';

/**
 * Owner request 2026-12-04 (BBS Mexico), extended by R2 "Owner fixes anything fast" (plan 06):
 * approved hours that were invoiced outside the platform leave the billing queue without
 * erasing the worker's time; the Owner corrects, reopens or deletes hours in any state that
 * money has not moved on, one by one or in bulk.
 *
 * "Invoiced outside the system" sets billability_state='non_billable' (every billing query
 * excludes it); the append-only audit event keeps the reason and the external reference.
 * The worker's hours, pay and reports are unchanged.
 *
 * Every refusal carries a stable block code (OWNER_TIME_BLOCK_CODES) next to the unchanged
 * English message, the blocking invoice when there is one, and the next step (`fix`: an
 * action and a portal path, without the base path) the UI turns into one button.
 *
 * Hours on a draft invoice are not a hard block: with the caller's consent (`releaseDraft`)
 * they leave the draft in the same transaction (owner-draft-release.ts). Without it the
 * answer is the block `on_draft_invoice`, which the UI turns into that question.
 *
 * Bulk changes (applyBatch) validate every entry first and write in one transaction: any
 * blocked, stale or failing entry leaves no row and no audit change.
 */

type TimeRow = {
  id: string;
  project_id: string;
  worker_id: string;
  work_date: string;
  category: string;
  minutes: number;
  activity_summary: string;
  start_time: string | null;
  end_time: string | null;
  break_minutes: number | null;
  approval_state: string;
  billability_state: string;
  invoice_id: string | null;
  billing_status: string;
  billing_lock_id: string | null;
  locked_at: string | null;
  finance_approved_by: string | null;
  finance_approved_at: string | null;
  version: number;
} & Record<string, string | number | null>;

export const OWNER_TIME_BLOCK_CODES = [
  'not_found',
  'stale',
  'not_approved',
  'not_editable',
  'already_draft',
  'void_entry',
  'locked',
  'on_invoice',
  'on_approved_invoice',
  'on_draft_invoice',
  'correction_open',
  'correction_history',
  'final_report',
  'settled_pay',
  'shared_receipt',
  'linked_request',
  'reimbursed',
  'no_assignment',
  'already_external',
  'already_non_billable',
  'not_external',
  'invalid_edit',
  'no_change',
  'owner_only',
  'record_blocked',
] as const;
export type OwnerTimeBlockCode = (typeof OWNER_TIME_BLOCK_CODES)[number];
export type OwnerTimeInvoiceRef = Readonly<{ id: string; number: string; state: string }>;

/** The one next step a block offers (plan 06, section 7). `href` has no base path. */
export const OWNER_TIME_FIX_ACTIONS = [
  'open_payment',
  'open_report',
  'open_invoice',
  'release_draft',
  'open_correction',
  'edit_instead',
  'open_receipt',
  'open_request',
  'open_refund',
  'extend_assignment',
  'reload',
] as const;
export type OwnerTimeFixAction = (typeof OWNER_TIME_FIX_ACTIONS)[number];
export type OwnerTimeFix = Readonly<{ action: OwnerTimeFixAction; href: string | null }>;

export type OwnerTimeBlock = Readonly<{
  code: OwnerTimeBlockCode;
  message: string;
  invoice: OwnerTimeInvoiceRef | null;
  fix: OwnerTimeFix | null;
  /** `no_assignment`: who, which project and which day (the "Extend the assignment" notice). */
  assignment?: OwnerAssignmentNeed | null;
}>;

/** A refusal of one entry; the message is the unchanged English sentence. */
export class OwnerTimeBlockedError extends ConflictError {
  readonly block: OwnerTimeBlock;
  constructor(block: OwnerTimeBlock) {
    super(block.message);
    this.block = block;
  }
}

export type OwnerTimeBatchOperation =
  | 'mark_external'
  | 'revert_external'
  | 'delete'
  | 'reopen'
  | 'edit';
export type OwnerTimeBatchChange =
  | Readonly<{ category: string }>
  | Readonly<{ minutes: number }>
  | Readonly<{ addMinutes: number }>;
export type OwnerTimeBatchBlockedItem = Readonly<{
  id: string;
  code: OwnerTimeBlockCode;
  message: string;
  invoice: OwnerTimeInvoiceRef | null;
  fix: OwnerTimeFix | null;
  workDate: string | null;
  workerName: string | null;
  minutes: number | null;
}>;

/** Thrown before any write when one or more entries of a batch cannot be changed. */
export class OwnerTimeBatchBlockedError extends ConflictError {
  readonly blocked: ReadonlyArray<OwnerTimeBatchBlockedItem>;
  constructor(blocked: ReadonlyArray<OwnerTimeBatchBlockedItem>) {
    super('Some of these hours cannot be changed. Nothing was changed.');
    this.blocked = blocked;
  }
  /** Draft invoices named by on_draft_invoice rows (the consent question lists them). */
  get drafts(): Array<{ id: string; label: string }> {
    const out = new Map<string, string>();
    for (const item of this.blocked)
      if (item.code === 'on_draft_invoice' && item.invoice)
        out.set(item.invoice.id, item.invoice.number);
    return [...out].map(([id, label]) => ({ id, label }));
  }
}

export type ExternalInvoiceMark = Readonly<{
  reason: string;
  reference: string | null;
  markedAt: string;
  markedByName: string | null;
}>;

export type OwnerTimeDraftInvoice = Readonly<{
  invoiceId: string;
  label: string;
  releasable: boolean;
}>;

export type OwnerTimeControlStatus = Readonly<{
  externalInvoice: ExternalInvoiceMark | null;
  /**
   * Open point 26: the amount typed as invoiced outside (income in Money), only while the mark
   * is live. Visible to every reader of the panel (income is not pay); typed by owner/finance.
   */
  externalIncome: ExternalIncome | null;
  /** The database has the table for the amount (else the field is hidden). */
  externalIncomeAvailable: boolean;
  canEditExternalIncome: boolean;
  /** Default currency of the amount. */
  projectCurrency: string;
  canMarkExternal: boolean;
  markExternalBlock: string | null;
  canRevertExternal: boolean;
  canOwnerEdit: boolean;
  ownerEditBlock: string | null;
  canOwnerManage: boolean;
  ownerManageBlock: string | null;
  version: number;
  minutes: number;
  markExternalCode: OwnerTimeBlockCode | null;
  revertExternalCode: OwnerTimeBlockCode | null;
  ownerEditCode: OwnerTimeBlockCode | null;
  ownerManageCode: OwnerTimeBlockCode | null;
  blockingInvoice: OwnerTimeInvoiceRef | null;
  /** Per operation: the block with its fix button, or null when allowed. */
  blocks: Readonly<Record<OwnerTimeBatchOperation, OwnerTimeBlock | null>>;
  /** The draft invoice holding the entry, when the change needs the release consent. */
  draftInvoice: OwnerTimeDraftInvoice | null;
  /**
   * R5: the viewer is the back office. With `backOfficeProposes` an edit of approved hours is
   * a proposal the owner approves (switch on); otherwise it is saved at once (switch off).
   */
  workerOptions?: Array<{ id: string; name: string }>;
  projectOptions?: Array<{ id: string; name: string; workers: Array<{
    id: string; name: string; assignments: Array<{ from: string; through: string | null }>;
  }> }>;
  backOffice?: boolean;
  backOfficeProposes?: boolean;
}>;

export type OwnerTimeListStatus = Readonly<{
  id: string;
  version: number;
  minutes: number;
  workDate: string;
  workerId: string;
  projectId: string;
  approvalState: string;
  billabilityState: string;
  external: Readonly<{ reference: string | null }> | null;
  draftInvoice: OwnerTimeDraftInvoice | null;
  ops: Readonly<Record<OwnerTimeBatchOperation, OwnerTimeBlock | null>>;
}>;

export type OwnerTimeBillingFact = Readonly<{
  held: boolean;
  replaced: boolean;
  external: Readonly<{ reference: string | null }> | null;
}>;

export type OwnerTimeEditInput = Readonly<{
  timeEntryId: string;
  projectId?: string;
  workerId?: string;
  version: number;
  reason: string;
  workDate: string;
  category: string;
  minutes: number;
  startTime: string | null;
  endTime: string | null;
  breakMinutes: number | null;
  summary: string;
  releaseDraft?: boolean;
  draftInvoiceId?: string;
  /** Extend (or create) the assignment when the hours land on a day it does not cover. */
  ensureAssignment?: boolean;
}>;

/** Per diem days of one person on one project over the dates a batch touched (section 9). */
export type OwnerTimeDaysChange = Readonly<{
  workerId: string;
  workerName: string | null;
  projectId: string;
  from: string;
  to: string;
  before: number;
  after: number;
}>;

export type OwnerTimeBatchResult = {
  batchId: string;
  operation: OwnerTimeBatchOperation;
  applied: Array<{ id: string; version: number | null }>;
  count: number;
  minutes: number;
  minutesAfter: number;
  releasedDrafts: DraftReleaseResult[];
  days: OwnerTimeDaysChange[];
};

type BatchExtra = { batch: { batchId: string; index: number; size: number } };
/** Internal: the batch already took the entries off their drafts. */
type ApplyExtra = BatchExtra & {
  releasedFrom?: string[];
  /** The entry's share of the batch's amount invoiced outside (split by hours). */
  income?: { value: CleanExternalIncome; totalMinor: bigint } | null;
};

type MarkEvent = {
  action: string;
  reason: string | null;
  metadata: Record<string, unknown>;
  occurredAt: string;
  actorName: string | null;
};

/** Everything the block rules read besides the row, loaded with grouped queries. */
type EntryFacts = {
  sourceInvoice: OwnerTimeInvoiceRef | null;
  rowInvoice: OwnerTimeInvoiceRef | null;
  holder: DraftHolder | null;
  openCorrection: boolean;
  openCorrectionId: string | null;
  replaced: boolean;
  correctionHistory: boolean;
  finalReportId: string | null;
  settlement: { id: string; periodStart: string; periodEnd: string } | null;
  receiptExpenseId: string | null;
  /** The expense sent together with these hours in one time + meal request. */
  linkedRequestExpenseId: string | null;
  recordedByDelegate: boolean;
  hasFieldReport: boolean;
  linkedExpenseId: string | null;
  /** A linked expense (same shift) already refunded to the worker. */
  refundedExpenseId: string | null;
  lastEvent: MarkEvent | null;
};

const MESSAGES = {
  notFound: 'Time entry not found',
  stale: 'These hours changed. Reload before continuing.',
  notApproved: 'Only approved hours can be changed here.',
  notEditable: 'Only waiting, sent back or approved hours can be edited here.',
  notWaiting: 'Only waiting hours can be edited and approved here.',
  alreadyDraft: 'This record is already a draft',
  voidEntry: 'These hours are void and cannot be changed.',
  onInvoice: 'These hours are on an invoice. Void the invoice first.',
  lockedDraft: 'These hours are locked in a billing draft. Discard or finish the draft first.',
  correctionOpen: 'A correction of these hours is open. Finish or withdraw it first.',
  finalReport: 'These hours are in a final period report. Manage the report first.',
  settledPay: 'These hours are in a worker pay settlement. Adjust the settlement first.',
  sharedReceipt: 'This crew time is linked to an allocated receipt; its work date cannot change',
  sharedReceiptDelete:
    'This crew time is linked to an allocated receipt. Manage the receipt first.',
  alreadyExternal: 'These hours are already marked as invoiced outside the system.',
  alreadyNonBillable: 'These hours are already non-billable.',
  notExternal: 'These hours are not marked as invoiced outside the system.',
  ownerOnly: 'Owner administration required',
  nothingChanged: 'Nothing changed',
  hoursRange: 'Enter hours greater than 0 and no more than 24',
  linkedRequest:
    'These hours were sent together with an expense. Withdraw or change the expense first.',
  reimbursed:
    'An expense of these hours was already refunded to the worker. Change the refund first.',
} as const;

const LIVE_INVOICE_EXCLUDED = new Set(['void', 'cancelled', 'superseded']);
const LIST_OPERATIONS: ReadonlyArray<OwnerTimeBatchOperation> = [
  'mark_external',
  'revert_external',
  'delete',
  'reopen',
  'edit',
];
const BATCH_LIMITS: Readonly<Record<OwnerTimeBatchOperation, number>> = {
  mark_external: 200,
  revert_external: 200,
  delete: 50,
  reopen: 50,
  edit: 50,
};
const EDITABLE_STATES = ['approved', 'submitted', 'needs_changes', 'draft'];
const CHUNK = 400;
const STATUS_MANY_LIMIT = 200;

const TIME_CATEGORIES = ['regular', 'overtime', 'travel', 'standby'];
const fail = (message: string): never => {
  throw new ValidationError(message);
};

function cleanReason(value: string): string {
  const reason = String(value ?? '').trim();
  if (reason.length > 2000)
    throw new ValidationError('The note must be 2000 characters or fewer');
  return reason;
}

function block(
  code: OwnerTimeBlockCode,
  message: string,
  invoice: OwnerTimeInvoiceRef | null = null,
): OwnerTimeBlock {
  return { code, message, invoice, fix: null };
}

/** R5: a back-office user never marks hours as invoiced outside the system or undoes it. */
function backOfficeOps(ops: Record<OwnerTimeBatchOperation, OwnerTimeBlock | null>): void {
  ops.mark_external = block('owner_only', BACK_OFFICE_CANNOT);
  ops.revert_external = block('owner_only', BACK_OFFICE_CANNOT);
}

function chunks<T>(values: ReadonlyArray<T>): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < values.length; index += CHUNK)
    out.push(values.slice(index, index + CHUNK));
  return out;
}

const marks = (count: number) => Array.from({ length: count }, () => '?').join(',');
const enc = encodeURIComponent;

function parseMetadata(value: string | null): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value ?? '{}') as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** Validates the one-field change of a batch edit (plan 06, section 5.5). */
function cleanChange(change: unknown): OwnerTimeBatchChange {
  if (!change || typeof change !== 'object' || Array.isArray(change))
    throw new ValidationError('Choose one change for the selected hours');
  const keys = Object.keys(change);
  if (keys.length !== 1) throw new ValidationError('Choose one change for the selected hours');
  const value = (change as Record<string, unknown>)[keys[0]!];
  if (keys[0] === 'category') {
    if (typeof value !== 'string' || !TIME_CATEGORIES.includes(value))
      throw new ValidationError('Choose a valid time category');
    return { category: value };
  }
  if (keys[0] === 'minutes') {
    if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 1440)
      throw new ValidationError(MESSAGES.hoursRange);
    return { minutes: value as number };
  }
  if (keys[0] === 'addMinutes') {
    if (
      !Number.isInteger(value) ||
      (value as number) < -600 ||
      (value as number) > 600 ||
      value === 0
    )
      throw new ValidationError('Add or remove between 1 minute and 10 hours');
    return { addMinutes: value as number };
  }
  throw new ValidationError('Choose one change for the selected hours');
}

export type OwnerTimeControlsDeps = Readonly<{
  /** The repository's Owner assignment extension ("Extend the assignment", plan 06 §11). */
  ensureAssignment?: OwnerEnsureAssignment;
}>;

export class OwnerTimeControls {
  private readonly sqlite: DatabaseSync;
  private readonly records: OwnerRecordManagement;
  private readonly deps: OwnerTimeControlsDeps;
  constructor(sqlite: DatabaseSync, deps: OwnerTimeControlsDeps = {}) {
    this.sqlite = sqlite;
    this.records = new OwnerRecordManagement(sqlite);
    this.deps = deps;
  }

  /**
   * Hours on a day the person's assignment does not cover: refused with `no_assignment`
   * (who, project, day) unless the Owner chose "Extend the assignment", which extends the
   * nearest assignment (or creates a one-day one) inside the caller's transaction.
   */
  private coverAssignment(
    principal: Principal,
    row: TimeRow,
    workDate: string,
    ensure: boolean,
  ): void {
    if (assignmentCovers(this.sqlite, row.project_id, row.worker_id, workDate)) return;
    if (!ensure)
      throw new OwnerTimeBlockedError({
        ...block('no_assignment', NO_ASSIGNMENT_MESSAGE),
        fix: { action: 'extend_assignment', href: null },
        assignment: assignmentNeed(this.sqlite, row.project_id, row.worker_id, workDate),
      });
    if (!this.deps.ensureAssignment) throw new ConflictError(NO_ASSIGNMENT_EXTENSION);
    this.deps.ensureAssignment(principal, {
      projectId: row.project_id,
      workerId: row.worker_id,
      date: workDate,
      reason: 'Owner changed hours to a day outside the assignment',
    });
  }

  private assertOwnerOrFinance(principal: Principal): void {
    const user = this.sqlite
      .prepare('SELECT role,status FROM user WHERE id=?')
      .get(principal.userId) as { role: string; status: string } | undefined;
    if (
      !['owner_admin', 'finance_admin'].includes(principal.role) ||
      user?.role !== principal.role ||
      user.status !== 'active'
    )
      throw new AccessDeniedError('Owner or Finance role required');
    assertLiveSession(this.sqlite, principal, AccessDeniedError);
  }

  /** R5: "invoiced outside the system" and its undo stay owner and plain finance (canMarkInvoicedOutside). */
  private assertCanMarkInvoicedOutside(principal: Principal): void {
    this.assertOwnerOrFinance(principal);
    assertNotBackOffice(this.sqlite, principal, AccessDeniedError);
  }

  private row(id: string): TimeRow {
    const row = this.sqlite.prepare('SELECT * FROM time_entry WHERE id=?').get(id) as
      | TimeRow
      | undefined;
    if (!row) throw new ValidationError(MESSAGES.notFound);
    return row;
  }

  private rows(ids: ReadonlyArray<string>): Map<string, TimeRow & { worker_name: string | null }> {
    const out = new Map<string, TimeRow & { worker_name: string | null }>();
    for (const chunk of chunks(ids)) {
      const found = this.sqlite
        .prepare(
          `SELECT t.*,u.name worker_name FROM time_entry t LEFT JOIN user u ON u.id=t.worker_id
            WHERE t.id IN (${marks(chunk.length)})`,
        )
        .all(...chunk) as Array<TimeRow & { worker_name: string | null }>;
      for (const row of found) out.set(row.id, row);
    }
    return out;
  }

  /** Latest mark/undo event per entry ('occurred_at DESC, rowid DESC', as one grouped query). */
  private lastEvents(ids: ReadonlyArray<string>): Map<string, MarkEvent> {
    const out = new Map<string, MarkEvent>();
    for (const chunk of chunks(ids)) {
      const found = this.sqlite
        .prepare(
          `SELECT entity_id,action,reason,metadata_json,occurred_at,actor_name FROM (
             SELECT e.entity_id,e.action,e.reason,e.metadata_json,e.occurred_at,u.name actor_name,
                    ROW_NUMBER() OVER (PARTITION BY e.entity_id ORDER BY e.occurred_at DESC, e.rowid DESC) position
               FROM audit_event e LEFT JOIN user u ON u.id=e.actor_id
              WHERE e.entity_type='time_entry' AND e.entity_id IN (${marks(chunk.length)})
                AND e.action IN ('time.external_invoice_mark','time.external_invoice_revert')
           ) WHERE position=1`,
        )
        .all(...chunk) as Array<{
        entity_id: string;
        action: string;
        reason: string | null;
        metadata_json: string | null;
        occurred_at: string;
        actor_name: string | null;
      }>;
      for (const event of found)
        out.set(event.entity_id, {
          action: event.action,
          reason: event.reason,
          metadata: parseMetadata(event.metadata_json),
          occurredAt: event.occurred_at,
          actorName: event.actor_name,
        });
    }
    return out;
  }

  /** The invoice holding each entry as an invoice source (at most one: UNIQUE source). */
  private sourceInvoices(ids: ReadonlyArray<string>): Map<string, OwnerTimeInvoiceRef> {
    const out = new Map<string, OwnerTimeInvoiceRef>();
    for (const chunk of chunks(ids)) {
      const found = this.sqlite
        .prepare(
          `SELECT source.source_id,invoice.id,invoice.invoice_number,invoice.state
             FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
            WHERE source.source_type='time' AND source.source_id IN (${marks(chunk.length)})`,
        )
        .all(...chunk) as Array<{
        source_id: string;
        id: string;
        invoice_number: string | null;
        state: string;
      }>;
      for (const item of found) {
        const current = out.get(item.source_id);
        // Prefer a live holder if the schema ever allows more than one link.
        if (current && !LIVE_INVOICE_EXCLUDED.has(current.state)) continue;
        out.set(item.source_id, {
          id: item.id,
          number: item.invoice_number ?? '',
          state: item.state,
        });
      }
    }
    return out;
  }

  private invoicesById(ids: ReadonlyArray<string>): Map<string, OwnerTimeInvoiceRef> {
    const out = new Map<string, OwnerTimeInvoiceRef>();
    for (const chunk of chunks([...new Set(ids)])) {
      const found = this.sqlite
        .prepare(`SELECT id,invoice_number,state FROM invoice WHERE id IN (${marks(chunk.length)})`)
        .all(...chunk) as Array<{ id: string; invoice_number: string | null; state: string }>;
      for (const item of found)
        out.set(item.id, { id: item.id, number: item.invoice_number ?? '', state: item.state });
    }
    return out;
  }

  /**
   * Corrections of each entry: open (not rejected/void, with its id for the fix button),
   * replacing (approved/locked), and any correction link in either direction (history).
   */
  private corrections(ids: ReadonlyArray<string>): {
    open: Map<string, string>;
    replaced: Set<string>;
    history: Set<string>;
  } {
    const open = new Map<string, string>();
    const replaced = new Set<string>();
    const history = new Set<string>();
    for (const chunk of chunks(ids)) {
      const found = this.sqlite
        .prepare(
          `SELECT link.original_id,link.correction_id,correction.approval_state FROM record_correction_link link
             JOIN time_entry correction ON correction.id=link.correction_id
            WHERE link.record_type='time_entry' AND link.original_id IN (${marks(chunk.length)})`,
        )
        .all(...chunk) as Array<{
        original_id: string;
        correction_id: string;
        approval_state: string;
      }>;
      for (const item of found) {
        history.add(item.original_id);
        if (!['rejected', 'void'].includes(item.approval_state))
          open.set(item.original_id, item.correction_id);
        if (['approved', 'locked'].includes(item.approval_state)) replaced.add(item.original_id);
      }
      for (const item of this.sqlite
        .prepare(
          `SELECT correction_id id FROM record_correction_link
            WHERE record_type='time_entry' AND correction_id IN (${marks(chunk.length)})`,
        )
        .all(...chunk) as Array<{ id: string }>)
        history.add(item.id);
    }
    return { open, replaced, history };
  }

  private idMap(
    sql: (placeholders: string) => string,
    ids: ReadonlyArray<string>,
  ): Map<string, Record<string, string>> {
    const out = new Map<string, Record<string, string>>();
    for (const chunk of chunks(ids))
      for (const item of this.sqlite.prepare(sql(marks(chunk.length))).all(...chunk) as Array<
        Record<string, string>
      >)
        if (!out.has(item.id!)) out.set(item.id!, item);
    return out;
  }

  private idSet(sql: (placeholders: string) => string, ids: ReadonlyArray<string>): Set<string> {
    return new Set(this.idMap(sql, ids).keys());
  }

  private facts(rows: ReadonlyArray<TimeRow>): Map<string, EntryFacts> {
    const ids = rows.map((row) => row.id);
    const sources = this.sourceInvoices(ids);
    const holders = draftHolders(this.sqlite, 'time', ids);
    const rowInvoices = this.invoicesById(
      rows.map((row) => row.invoice_id).filter((id): id is string => Boolean(id)),
    );
    const corrections = this.corrections(ids);
    const finalReports = this.idMap(
      (placeholders) =>
        `SELECT rs.source_id id,pr.id report_id FROM report_source rs JOIN period_report pr ON pr.id=rs.report_id
          WHERE rs.source_type='time_entry' AND rs.source_id IN (${placeholders}) AND pr.state='final'
          ORDER BY pr.period_end DESC,pr.id`,
      ids,
    );
    const settled = this.idMap(
      (placeholders) =>
        `SELECT t.id,cs.id settlement_id,cs.period_start,cs.period_end FROM time_entry t JOIN compensation_settlement cs
            ON cs.worker_id=t.worker_id AND cs.project_id=t.project_id
           AND cs.period_start<=t.work_date AND cs.period_end>=t.work_date
           AND cs.state IN ('settled','paid')
          WHERE t.id IN (${placeholders}) ORDER BY cs.period_start,cs.id`,
      ids,
    );
    const receipts = this.idMap(
      (placeholders) =>
        `SELECT a.time_entry_id id,g.expense_id FROM crew_shared_expense_allocation a
           JOIN crew_shared_expense_allocation_group g ON g.id=a.group_id
          WHERE a.time_entry_id IN (${placeholders})`,
      ids,
    );
    const linkedRequests = this.idMap(
      (placeholders) =>
        `SELECT time_entry_id id,expense_id FROM operational_time_expense_request
          WHERE time_entry_id IN (${placeholders})`,
      ids,
    );
    const sourceLinks = this.idMap(
      (placeholders) =>
        `SELECT t.id,
                EXISTS(SELECT 1 FROM report_time_link rl WHERE rl.time_entry_id=t.id) field_report,
                (EXISTS (SELECT 1 FROM crew_time_entry_recorder c WHERE c.time_entry_id=t.id)
                 OR EXISTS (SELECT 1 FROM supplier_time_entry_recorder s WHERE s.time_entry_id=t.id)) delegated,
                (SELECT e.id FROM expense e WHERE e.time_entry_id=t.id ORDER BY e.id LIMIT 1) expense_id
           FROM time_entry t WHERE t.id IN (${placeholders})`,
      ids,
    );
    const refunded = this.idMap(
      (placeholders) =>
        `SELECT e.time_entry_id id,e.id expense_id FROM expense e
          WHERE e.time_entry_id IN (${placeholders}) AND e.approval_state<>'void'
            AND (e.reimbursed_at IS NOT NULL OR e.reimbursement_state IN ('paid','reimbursed')
              OR EXISTS(SELECT 1 FROM reimbursement_principal_series r WHERE r.expense_id=e.id))
          ORDER BY e.id`,
      ids,
    );
    const events = this.lastEvents(ids);
    const out = new Map<string, EntryFacts>();
    for (const row of rows) {
      const settlement = settled.get(row.id);
      out.set(row.id, {
        sourceInvoice: sources.get(row.id) ?? null,
        rowInvoice: row.invoice_id ? (rowInvoices.get(row.invoice_id) ?? null) : null,
        holder: holders.get(row.id) ?? null,
        openCorrection: corrections.open.has(row.id),
        openCorrectionId: corrections.open.get(row.id) ?? null,
        replaced: corrections.replaced.has(row.id),
        correctionHistory: corrections.history.has(row.id),
        finalReportId: finalReports.get(row.id)?.report_id ?? null,
        settlement: settlement
          ? {
              id: settlement.settlement_id!,
              periodStart: settlement.period_start!,
              periodEnd: settlement.period_end!,
            }
          : null,
        receiptExpenseId: receipts.get(row.id)?.expense_id ?? null,
        linkedRequestExpenseId: linkedRequests.get(row.id)?.expense_id ?? null,
        recordedByDelegate: Number(sourceLinks.get(row.id)?.delegated) === 1,
        hasFieldReport: Number(sourceLinks.get(row.id)?.field_report) === 1,
        linkedExpenseId: sourceLinks.get(row.id)?.expense_id ?? null,
        refundedExpenseId: refunded.get(row.id)?.expense_id ?? null,
        lastEvent: events.get(row.id) ?? null,
      });
    }
    return out;
  }

  private factsOf(row: TimeRow): EntryFacts {
    return this.facts([row]).get(row.id)!;
  }

  /** The next step of a block (plan 06, section 7). Owner-only targets are not offered to Finance. */
  private fixFor(
    found: OwnerTimeBlock,
    row: TimeRow | undefined,
    facts: EntryFacts | undefined,
    isOwner: boolean,
  ): OwnerTimeFix | null {
    const invoiceHref = found.invoice ? `/app/billing/invoices/${enc(found.invoice.id)}` : null;
    switch (found.code) {
      case 'stale':
        return { action: 'reload', href: null };
      case 'on_draft_invoice': {
        const releasable = facts?.holder?.releasable ?? false;
        return releasable
          ? { action: 'release_draft', href: invoiceHref }
          : invoiceHref
            ? { action: 'open_invoice', href: invoiceHref }
            : null;
      }
      case 'on_invoice':
      case 'on_approved_invoice':
      case 'locked':
        return invoiceHref ? { action: 'open_invoice', href: invoiceHref } : null;
      case 'final_report':
        return facts?.finalReportId
          ? { action: 'open_report', href: `/app/reports/period/${enc(facts.finalReportId)}` }
          : null;
      case 'settled_pay':
        return isOwner && facts?.settlement
          ? {
              action: 'open_payment',
              href: `/app/finance/settlements/${enc(facts.settlement.id)}${row ? `?time=${enc(row.id)}` : ''}`,
            }
          : null;
      case 'correction_open':
        return facts?.openCorrectionId
          ? { action: 'open_correction', href: `/app/time/${enc(facts.openCorrectionId)}` }
          : null;
      case 'correction_history':
        return isOwner && row ? { action: 'edit_instead', href: `/app/time/${enc(row.id)}` } : null;
      case 'shared_receipt':
        return facts?.receiptExpenseId
          ? { action: 'open_receipt', href: `/app/expenses/${enc(facts.receiptExpenseId)}` }
          : null;
      case 'linked_request':
        return facts?.linkedRequestExpenseId
          ? { action: 'open_request', href: `/app/expenses/${enc(facts.linkedRequestExpenseId)}` }
          : null;
      case 'reimbursed':
        return facts?.refundedExpenseId
          ? { action: 'open_refund', href: `/app/expenses/${enc(facts.refundedExpenseId)}` }
          : null;
      case 'no_assignment':
        return isOwner ? { action: 'extend_assignment', href: null } : null;
      default:
        return null;
    }
  }

  private finish(
    found: OwnerTimeBlock | null,
    row: TimeRow | undefined,
    facts: EntryFacts | undefined,
    isOwner: boolean,
  ): OwnerTimeBlock | null {
    if (!found) return null;
    return {
      ...found,
      fix: (isOwner ? found.fix : null) ?? this.fixFor(found, row, facts, isOwner),
    };
  }

  private blockedError(
    found: OwnerTimeBlock,
    row: TimeRow | undefined,
    facts: EntryFacts | undefined,
    principal: Principal,
  ): OwnerTimeBlockedError {
    return new OwnerTimeBlockedError(
      this.finish(found, row, facts, principal.role === 'owner_admin')!,
    );
  }

  private staleError(): OwnerTimeBlockedError {
    return new OwnerTimeBlockedError({
      ...block('stale', MESSAGES.stale),
      fix: { action: 'reload', href: null },
    });
  }

  /** The latest mark/undo decides; a mark counts only while the entry is still non-billable. */
  private externalMark(row: TimeRow, facts: EntryFacts): ExternalInvoiceMark | null {
    const event = facts.lastEvent;
    if (!event || event.action !== 'time.external_invoice_mark') return null;
    if (
      row.billability_state !== 'non_billable' ||
      !['approved', 'locked'].includes(row.approval_state)
    )
      return null;
    const reference =
      typeof event.metadata.reference === 'string' && event.metadata.reference
        ? event.metadata.reference
        : null;
    return {
      reason: event.reason ?? '',
      reference,
      markedAt: event.occurredAt,
      markedByName: event.actorName,
    };
  }

  private liveSourceInvoice(facts: EntryFacts): OwnerTimeInvoiceRef | null {
    return facts.sourceInvoice && !LIVE_INVOICE_EXCLUDED.has(facts.sourceInvoice.state)
      ? facts.sourceInvoice
      : null;
  }

  /** True when the entry sits on a draft the change may take it off (with consent). */
  private releasable(facts: EntryFacts): boolean {
    return Boolean(facts.holder?.releasable);
  }

  private invoiceStateCode(invoice: OwnerTimeInvoiceRef): OwnerTimeBlockCode {
    if (invoice.state === 'draft') return 'on_draft_invoice';
    if (invoice.state === 'approved') return 'on_approved_invoice';
    return 'on_invoice';
  }

  /**
   * Invoice links and billing locks. A releasable draft is not a block when the caller gave
   * the consent; it answers on_draft_invoice otherwise. An approved (not issued) invoice is
   * on_approved_invoice, an issued one on_invoice: both are opened, never changed from here.
   */
  private invoiceBlockInfo(
    row: TimeRow,
    facts: EntryFacts,
    releaseDraft: boolean,
  ): OwnerTimeBlock | null {
    if (row.invoice_id) {
      const invoice = facts.rowInvoice ?? this.liveSourceInvoice(facts);
      return block(
        invoice && invoice.state === 'approved' ? 'on_approved_invoice' : 'on_invoice',
        MESSAGES.onInvoice,
        invoice,
      );
    }
    const live = this.liveSourceInvoice(facts);
    const locked = Boolean(
      row.billing_lock_id || row.billing_status !== 'unlocked' || row.locked_at,
    );
    if (live) {
      if (live.state === 'draft') {
        if (this.releasable(facts)) {
          if (releaseDraft) return null;
          return block(
            'on_draft_invoice',
            locked ? MESSAGES.lockedDraft : MESSAGES.onInvoice,
            { ...live, number: live.number || facts.holder?.label || live.id },
          );
        }
        // A draft with finalized evidence (PDF variant, locked link) is opened, not released.
        return block('locked', locked ? MESSAGES.lockedDraft : MESSAGES.onInvoice, live);
      }
      return block(this.invoiceStateCode(live), MESSAGES.onInvoice, live);
    }
    if (locked) return block('locked', MESSAGES.lockedDraft);
    return null;
  }

  /** Billing links that keep approved time out of reach of mark / undo. */
  private billingBlockInfo(
    row: TimeRow,
    facts: EntryFacts,
    releaseDraft = false,
  ): OwnerTimeBlock | null {
    if (row.approval_state !== 'approved') return block('not_approved', MESSAGES.notApproved);
    const invoice = this.invoiceBlockInfo(row, facts, releaseDraft);
    if (invoice) return invoice;
    if (facts.openCorrection) return block('correction_open', MESSAGES.correctionOpen);
    return null;
  }

  /** Owner edit: waiting, sent back or approved hours that money has not moved on. */
  private ownerEditBlockInfo(
    row: TimeRow,
    facts: EntryFacts,
    releaseDraft = false,
  ): OwnerTimeBlock | null {
    if (row.approval_state === 'void') return block('void_entry', MESSAGES.voidEntry);
    const invoice = this.invoiceBlockInfo(row, facts, releaseDraft);
    if (invoice) return invoice;
    if (!EDITABLE_STATES.includes(row.approval_state))
      return block('not_editable', MESSAGES.notEditable);
    if (facts.openCorrection) return block('correction_open', MESSAGES.correctionOpen);
    if (facts.finalReportId) return block('final_report', MESSAGES.finalReport);
    if (facts.settlement) return block('settled_pay', MESSAGES.settledPay);
    return null;
  }

  /** Hours moved to another day must not land in a closed report or a settled pay period. */
  private newDateBlockInfo(row: TimeRow, workDate: string): OwnerTimeBlock | null {
    const report = this.sqlite
      .prepare(
        `
      SELECT id FROM period_report WHERE project_id=? AND state='final'
        AND period_start<=? AND period_end>=? ORDER BY period_end DESC,id LIMIT 1`,
      )
      .get(row.project_id, workDate, workDate);
    if (report)
      return {
        ...block('final_report', MESSAGES.finalReport),
        fix: { action: 'open_report', href: `/app/reports/period/${enc(String(report.id))}` },
      };
    const settlement = this.sqlite
      .prepare(
        `
      SELECT id FROM compensation_settlement WHERE worker_id=? AND project_id=?
        AND period_start<=? AND period_end>=? AND state IN ('settled','paid')
        ORDER BY period_start,id LIMIT 1`,
      )
      .get(row.worker_id, row.project_id, workDate, workDate);
    if (settlement)
      return {
        ...block('settled_pay', MESSAGES.settledPay),
        fix: {
          action: 'open_payment',
          href: `/app/finance/settlements/${enc(String(settlement.id))}`,
        },
      };
    return null;
  }

  private markBlockInfo(
    row: TimeRow,
    facts: EntryFacts,
    external: ExternalInvoiceMark | null,
    releaseDraft = false,
  ): OwnerTimeBlock | null {
    const billing = this.billingBlockInfo(row, facts, releaseDraft);
    if (billing) return billing;
    if (row.billability_state === 'non_billable')
      return external
        ? block('already_external', MESSAGES.alreadyExternal)
        : block('already_non_billable', MESSAGES.alreadyNonBillable);
    return null;
  }

  private revertBlockInfo(
    row: TimeRow,
    facts: EntryFacts,
    external: ExternalInvoiceMark | null,
  ): OwnerTimeBlock | null {
    if (!external) return block('not_external', MESSAGES.notExternal);
    return this.billingBlockInfo(row, facts);
  }

  /**
   * Why the Owner cannot delete or reopen these hours, in any approval state (record
   * management blocks). Hours marked as invoiced outside can be deleted or reopened; a reopen
   * ends the mark (autoRevertExternalInvoiceMark in OwnerRecordManagement.mutate).
   */
  private manageBlockInfo(
    row: TimeRow,
    facts: EntryFacts,
    operation: 'delete' | 'reopen',
    releaseDraft = false,
  ): OwnerTimeBlock | null {
    if (row.approval_state === 'void') return block('void_entry', MESSAGES.voidEntry);
    if (operation === 'reopen' && row.approval_state === 'draft')
      return block('already_draft', MESSAGES.alreadyDraft);
    const invoice = this.invoiceBlockInfo(row, facts, releaseDraft);
    const skipDraftBilling = releaseDraft && this.releasable(facts);
    const message = this.records.managementBlock('time_entry', row, { skipDraftBilling });
    if (invoice) return { ...invoice, message: message ?? invoice.message };
    if (message) {
      if (message.startsWith('This record belongs to a correction history'))
        return block('correction_history', message);
      if (message.startsWith('This record is included in a period report'))
        return block('final_report', message);
      if (message.startsWith('This time is included in a settlement'))
        return block('settled_pay', message);
      if (message.startsWith('This record is linked to billing')) return block('locked', message);
      if (message.startsWith('This record is an invoice source'))
        return block('on_invoice', message, facts.sourceInvoice);
      return block('record_blocked', message);
    }
    if (facts.refundedExpenseId) return block('reimbursed', MESSAGES.reimbursed);
    if (facts.linkedRequestExpenseId) return block('linked_request', MESSAGES.linkedRequest);
    if (operation === 'delete' && facts.receiptExpenseId)
      return block('shared_receipt', MESSAGES.sharedReceiptDelete);
    if (operation === 'delete' && facts.linkedExpenseId)
      return { ...block('locked', 'Unlink the receipt before deleting these hours.'), fix: { action: 'open_receipt', href: `/app/expenses/${enc(facts.linkedExpenseId)}` } };
    if (operation === 'delete' && facts.recordedByDelegate)
      return block('locked', 'These hours have an immutable recorder grant. Reopen the record to remove it from billing.');
    if (operation === 'delete' && facts.hasFieldReport)
      return block('locked', 'Remove the link in the daily or technical report before moving or deleting these hours.');
    return null;
  }

  /** Eligibility of one batch operation; shared by status, statusMany and applyBatch. */
  private operationBlock(
    operation: OwnerTimeBatchOperation,
    row: TimeRow,
    facts: EntryFacts,
    isOwner: boolean,
    releaseDraft = false,
  ): OwnerTimeBlock | null {
    const external = this.externalMark(row, facts);
    if (operation === 'mark_external')
      return this.markBlockInfo(row, facts, external, releaseDraft);
    if (operation === 'revert_external') return this.revertBlockInfo(row, facts, external);
    if (!isOwner) return block('owner_only', MESSAGES.ownerOnly);
    if (operation === 'edit') return this.ownerEditBlockInfo(row, facts, releaseDraft);
    return this.manageBlockInfo(row, facts, operation, releaseDraft);
  }

  private draftInvoiceOf(facts: EntryFacts): OwnerTimeDraftInvoice | null {
    const holder = facts.holder;
    if (!holder || holder.state !== 'draft') return null;
    return { invoiceId: holder.invoiceId, label: holder.label, releasable: holder.releasable };
  }

  /** The finance screen previews every rule covering this person's exact settlement period. */
  settlementReopenPreview(principal: Principal, settlementId: string) {
    this.records.assertOwner(principal);
    const target = this.sqlite
      .prepare(
        'SELECT worker_id,project_id,period_start,period_end,state FROM compensation_settlement WHERE id=?',
      )
      .get(settlementId) as
      | {
          worker_id: string;
          project_id: string;
          period_start: string;
          period_end: string;
          state: string;
        }
      | undefined;
    if (!target) throw new ValidationError('Settlement not found');
    const args = [target.worker_id, target.project_id, target.period_start, target.period_end];
    const rows = this.sqlite
      .prepare(
        `
      SELECT s.id,s.compensation_rule_id,s.state,s.currency,s.source_basis,s.percentage_bps,
             CAST(s.amount_minor AS TEXT) amount,CAST(s.source_amount_minor AS TEXT) source,
             s.settled_at,s.updated_at,s.expected_payment_on,
             (SELECT count(*) FROM worker_compensation_payment_event e WHERE e.settlement_id=s.id) event_count,
             CAST(COALESCE((SELECT SUM(CASE WHEN e.event_type='payment' THEN e.amount_minor ELSE -e.amount_minor END)
                   FROM worker_compensation_payment_event e WHERE e.settlement_id=s.id),0) AS TEXT) paid
      FROM compensation_settlement s WHERE s.worker_id=? AND s.project_id=? AND s.period_start=? AND s.period_end=?
        AND s.state IN ('settled','paid') ORDER BY s.id`,
      )
      .all(...args) as Array<{
      id: string;
      amount: string;
      paid: string;
      currency: string;
      event_count: number;
      state: string;
    }>;
    const finalizedRevision =
      Boolean(
        this.sqlite
          .prepare(
            `
      SELECT 1 FROM compensation_settlement_revision_v2 r
      JOIN compensation_settlement_authority_event_v2 a ON a.revision_id=r.id
      WHERE r.worker_id=? AND r.project_id=? AND r.period_end>=? AND r.period_start<=? LIMIT 1`,
          )
          .get(...args),
      ) ||
      rows.some((row) =>
        Boolean(
          this.sqlite
            .prepare(
              `
      SELECT 1 FROM finance_source_cut_item i
      JOIN accounting_pack_source_cut_item pi ON pi.source_cut_item_id=i.id
      JOIN accounting_pack_source_cut_batch b ON b.id=pi.batch_id
      JOIN accounting_pack_authority_event a ON a.revision_id=b.revision_id
      WHERE i.item_kind='compensation_settlement' AND i.item_id=? LIMIT 1`,
            )
            .get(row.id),
        ),
      );
    const paid = rows.some((row) => row.state === 'paid' || BigInt(row.paid) !== 0n);
    const blocked =
      !['settled', 'paid'].includes(target.state)
        ? 'inactive'
        : finalizedRevision
          ? 'finalized'
          : paid
            ? 'paid'
            : null;
    const person = this.sqlite.prepare('SELECT name FROM user WHERE id=?').get(target.worker_id);
    const project = this.sqlite
      .prepare('SELECT name FROM project WHERE id=?')
      .get(target.project_id);
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([target, rows, finalizedRevision]))
      .digest('hex');
    return {
      target,
      rows,
      blocked,
      fingerprint,
      workerName: String(person?.name ?? ''),
      projectName: String(project?.name ?? ''),
    };
  }

  reopenSettlement(
    principal: Principal,
    input: { settlementId: string; fingerprint: string; reason: string; confirmed: boolean },
  ) {
    return runImmediateTransaction(this.sqlite, 'owner-settlement-reopen', () => {
      const current = this.settlementReopenPreview(principal, input.settlementId);
      const reason = cleanReason(input.reason);
      if (!input.confirmed) throw new ValidationError('Confirmation required');
      if (current.fingerprint !== input.fingerprint || current.blocked)
        throw new ConflictError('Settlement changed or cannot be reopened');
      const now = new Date().toISOString();
      const cancel = this.sqlite
        .prepare(`UPDATE compensation_settlement SET state='cancelled',expected_payment_on=NULL,updated_at=?
          WHERE id=? AND state='settled'`);
      for (const row of current.rows) {
        if (cancel.run(now, row.id).changes !== 1) throw new ConflictError('Settlement changed');
      }
      recordAuditEvent(
        this.sqlite,
        principal,
        'compensation.settle',
        'project',
        current.target.project_id,
        {
          projectId: current.target.project_id,
          operation: 'reopen',
          reason,
          before: { period: current.target, settlements: current.rows },
          after: { state: 'cancelled', settlementIds: current.rows.map((row) => row.id) },
        },
      );
      return { count: current.rows.length };
    });
  }

  private projectWorkers(projectId: string, workDate?: string): Array<{ id: string; name: string }> {
    return this.sqlite.prepare(
      `SELECT DISTINCT u.id, u.name FROM project_member pm JOIN user u ON u.id=pm.user_id
         WHERE pm.project_id=? AND (pm.status='active' OR pm.ends_on IS NOT NULL) AND u.status='active'
           AND (? IS NULL OR (pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?)))
           AND u.role IN ('worker','owner_admin','finance_admin','project_manager')
           AND NOT EXISTS (SELECT 1 FROM supplier_user_profile sp
                           WHERE sp.user_id=u.id AND sp.profile<>'external_technician')
         ORDER BY u.name COLLATE NOCASE,u.id`,
    ).all(projectId, workDate ?? null, workDate ?? null, workDate ?? null) as Array<{ id: string; name: string }>;
  }

  private editWorkerOptions(row: TimeRow): Array<{ id: string; name: string }> {
    const people = this.projectWorkers(row.project_id);
    if (!people.some((person) => person.id === row.worker_id)) {
      const current = this.sqlite.prepare('SELECT id,name FROM user WHERE id=?').get(row.worker_id) as
        | { id: string; name: string }
        | undefined;
      if (current) people.unshift(current);
    }
    return people;
  }

  private editProjectOptions(row: TimeRow): NonNullable<OwnerTimeControlStatus['projectOptions']> {
    const rows = this.sqlite.prepare(
      `SELECT DISTINCT p.id, p.name, u.id AS workerId, u.name AS workerName, pm.starts_on AS startsOn, pm.ends_on AS endsOn
        FROM project p LEFT JOIN project_member pm ON pm.project_id=p.id
          AND (pm.status='active' OR pm.ends_on IS NOT NULL)
        LEFT JOIN user u ON u.id=pm.user_id AND (u.status='active' OR (p.id=? AND u.id=?))
          AND u.role IN ('worker','owner_admin','finance_admin','project_manager')
          AND NOT EXISTS (SELECT 1 FROM supplier_user_profile sp
                          WHERE sp.user_id=u.id AND sp.profile<>'external_technician')
        WHERE p.id=? OR (p.status IN ('active','planned','paused') AND u.id IS NOT NULL)
        ORDER BY p.name COLLATE NOCASE,p.id,u.name COLLATE NOCASE,u.id,pm.starts_on,pm.ends_on`,
    ).all(row.project_id, row.worker_id, row.project_id) as Array<{id:string; name:string; workerId:string|null; workerName:string|null; startsOn:string|null; endsOn:string|null}>;
    const projects = new Map<string, NonNullable<OwnerTimeControlStatus['projectOptions']>[number]>();
    for (const item of rows) {
      let project = projects.get(item.id);
      if (!project) {
        project = { id: item.id, name: item.name, workers: [] };
        projects.set(item.id, project);
      }
      if (!item.workerId || !item.workerName || !item.startsOn) continue;
      let worker = project.workers.at(-1);
      if (!worker || worker.id !== item.workerId) {
        worker = { id: item.workerId, name: item.workerName, assignments: [] };
        project.workers.push(worker);
      }
      worker.assignments.push({ from: item.startsOn, through: item.endsOn });
    }
    return [...projects.values()];
  }

  status(principal: Principal, timeEntryId: string): OwnerTimeControlStatus {
    this.assertOwnerOrFinance(principal);
    const row = this.row(timeEntryId);
    const facts = this.factsOf(row);
    const backOffice = isBackOfficeUser(this.sqlite, principal);
    const isOwner = principal.role === 'owner_admin';
    const externalInvoice = this.externalMark(row, facts);
    const billing = this.billingBlockInfo(row, facts);
    const ops = Object.fromEntries(
      LIST_OPERATIONS.map((operation) => [
        operation,
        this.finish(this.operationBlock(operation, row, facts, isOwner), row, facts, isOwner),
      ]),
    ) as Record<OwnerTimeBatchOperation, OwnerTimeBlock | null>;
    if (backOffice) {
      backOfficeOps(ops);
      // R5: the back office edits hours too (same blocks); unapproved hours are only blocked
      // by a billing lock. BackOfficeChanges decides proposal or direct change from the live
      // switch.
      const unapproved = ['draft', 'submitted', 'needs_changes'].includes(row.approval_state);
      ops.edit = unapproved
        ? row.invoice_id ||
          row.billing_lock_id ||
          row.billing_status !== 'unlocked' ||
          row.locked_at
          ? block(
              'locked',
              'These hours are locked in a billing draft. Discard or finish the draft first.',
            )
          : null
        : this.finish(this.ownerEditBlockInfo(row, facts), row, facts, false);
    }
    const mark = ops.mark_external;
    const revert = ops.revert_external;
    const edit = ops.edit;
    // The panel's "Delete or reopen" is offered when either verb is possible.
    const manage = ops.delete && ops.reopen ? ops.delete : null;
    const incomeAvailable = hasExternalIncomeSchema(this.sqlite);
    const project = this.sqlite
      .prepare('SELECT currency FROM project WHERE id=?')
      .get(row.project_id) as { currency: string } | undefined;
    return {
      ...(isOwner ? { workerOptions: this.editWorkerOptions(row), projectOptions: this.editProjectOptions(row) } : {}),
      externalInvoice,
      externalIncome:
        externalInvoice && incomeAvailable
          ? (readExternalIncome(this.sqlite, 'time', [row.id]).get(row.id) ?? null)
          : null,
      externalIncomeAvailable: incomeAvailable,
      canEditExternalIncome: incomeAvailable && !backOffice && Boolean(externalInvoice),
      projectCurrency: project?.currency ?? 'USD',
      canMarkExternal: mark === null,
      markExternalBlock: mark?.message ?? null,
      canRevertExternal: !backOffice && Boolean(externalInvoice) && billing === null,
      canOwnerEdit: (isOwner || backOffice) && edit === null,
      ownerEditBlock: edit?.message ?? null,
      canOwnerManage: isOwner && manage === null && row.approval_state !== 'void',
      ownerManageBlock: manage?.message ?? null,
      version: row.version,
      minutes: row.minutes,
      markExternalCode: mark?.code ?? null,
      revertExternalCode: revert?.code ?? null,
      ownerEditCode: edit?.code ?? null,
      ownerManageCode: manage?.code ?? null,
      blockingInvoice:
        billing?.invoice ?? mark?.invoice ?? edit?.invoice ?? manage?.invoice ?? null,
      blocks: ops,
      draftInvoice: this.draftInvoiceOf(facts),
      ...(backOffice
        ? {
            backOffice: true,
            backOfficeProposes:
              readBackOffice(this.sqlite, principal.userId)?.approvedEditsNeedOwner !== false,
          }
        : {}),
    };
  }

  /** Per-operation eligibility of up to 200 list rows for this principal. */
  statusMany(principal: Principal, ids: ReadonlyArray<string>): Map<string, OwnerTimeListStatus> {
    this.assertOwnerOrFinance(principal);
    const unique = [...new Set(ids.map(String))];
    if (unique.length > STATUS_MANY_LIMIT)
      throw new ValidationError('Choose up to 200 time entries');
    const out = new Map<string, OwnerTimeListStatus>();
    if (!unique.length) return out;
    const rows = this.rows(unique);
    const facts = this.facts([...rows.values()]);
    const isOwner = principal.role === 'owner_admin';
    const backOffice = isBackOfficeUser(this.sqlite, principal);
    for (const id of unique) {
      const row = rows.get(id);
      if (!row) continue;
      const entryFacts = facts.get(id)!;
      const external = this.externalMark(row, entryFacts);
      const ops = Object.fromEntries(
        LIST_OPERATIONS.map((operation) => [
          operation,
          this.finish(
            this.operationBlock(operation, row, entryFacts, isOwner),
            row,
            entryFacts,
            isOwner,
          ),
        ]),
      ) as Record<OwnerTimeBatchOperation, OwnerTimeBlock | null>;
      if (backOffice) backOfficeOps(ops);
      out.set(id, {
        id,
        version: row.version,
        minutes: row.minutes,
        workDate: row.work_date,
        workerId: row.worker_id,
        projectId: row.project_id,
        approvalState: row.approval_state,
        billabilityState: row.billability_state,
        external: external ? { reference: external.reference } : null,
        draftInvoice: this.draftInvoiceOf(entryFacts),
        ops,
      });
    }
    return out;
  }

  /** Billing facts for filtering and badges; any number of ids, chunked grouped queries. */
  billingFacts(
    principal: Principal,
    ids: ReadonlyArray<string>,
  ): Map<string, OwnerTimeBillingFact> {
    this.assertOwnerOrFinance(principal);
    const unique = [...new Set(ids.map(String))];
    const out = new Map<string, OwnerTimeBillingFact>();
    if (!unique.length) return out;
    const billability = new Map<string, string>();
    for (const chunk of chunks(unique))
      for (const row of this.sqlite
        .prepare(`SELECT id,billability_state FROM time_entry WHERE id IN (${marks(chunk.length)})`)
        .all(...chunk) as Array<{ id: string; billability_state: string }>)
        billability.set(row.id, row.billability_state);
    const present = unique.filter((id) => billability.has(id));
    const held = this.idSet(
      (placeholders) =>
        `SELECT DISTINCT source.source_id id FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
          WHERE source.source_type='time' AND source.source_id IN (${placeholders})
            AND invoice.state NOT IN ('void','cancelled','superseded')`,
      present,
    );
    const { replaced } = this.corrections(present);
    const events = this.lastEvents(present);
    for (const id of present) {
      const event = events.get(id);
      const external =
        event?.action === 'time.external_invoice_mark' && billability.get(id) === 'non_billable'
          ? {
              reference:
                typeof event.metadata.reference === 'string' && event.metadata.reference
                  ? event.metadata.reference
                  : null,
            }
          : null;
      out.set(id, { held: held.has(id), replaced: replaced.has(id), external });
    }
    return out;
  }

  private batchAudit(principal: Principal, extra?: ApplyExtra): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (extra?.releasedFrom?.length) out.releasedFrom = extra.releasedFrom;
    if (!extra?.batch) return out;
    return {
      ...out,
      batch: {
        batchId: extra.batch.batchId,
        index: extra.batch.index,
        size: extra.batch.size,
      },
      correlationId: principal.correlationId ?? extra.batch.batchId,
    };
  }

  /**
   * With consent, takes the entry off its draft invoice inside the open transaction and
   * returns the re-read row and facts; without a releasable draft nothing happens.
   */
  private releaseIfConsented(
    principal: Principal,
    row: TimeRow,
    facts: EntryFacts,
    releaseDraft: boolean,
    cause: DraftReleaseCause,
    reason: string,
    draftInvoiceId?: string,
  ): { row: TimeRow; facts: EntryFacts; released: DraftReleaseResult[] } {
    if (draftInvoiceId && this.draftInvoiceOf(facts)?.invoiceId !== draftInvoiceId)
      throw this.staleError();
    if (!releaseDraft || !this.releasable(facts) || row.invoice_id)
      return { row, facts, released: [] };
    const released = releaseFromDraftInvoices(this.sqlite, principal, {
      sourceType: 'time',
      sourceIds: [row.id],
      cause,
      reason,
    });
    const fresh = this.row(row.id);
    return { row: fresh, facts: this.factsOf(fresh), released };
  }

  markInvoicedExternally(
    principal: Principal,
    input: {
      timeEntryId: string;
      version: number;
      reason: string;
      reference?: string | null;
      releaseDraft?: boolean;
      draftInvoiceId?: string;
      /** Optional: what the client was invoiced outside (income in Money). */
      income?: ExternalIncomeInput | null;
    },
    extra?: ApplyExtra,
  ): { id: string; version: number; releasedDrafts?: DraftReleaseResult[] } {
    return runImmediateTransaction(this.sqlite, 'owner-time-controls', () => {
      this.assertCanMarkInvoicedOutside(principal);
      const reason = cleanReason(input.reason);
      const reference = String(input.reference ?? '').trim();
      if (reference.length > 200)
        throw new ValidationError('The external invoice reference can have up to 200 characters');
      const income = extra?.income
        ? extra.income.value
        : input.income
          ? cleanExternalIncome({ ...input.income, reference: input.income.reference ?? reference })
          : null;
      if (income && !hasExternalIncomeSchema(this.sqlite))
        throw new ConflictError(EXTERNAL_INCOME_SCHEMA_MISSING_MESSAGE);
      let row = this.row(input.timeEntryId);
      if (row.version !== input.version) throw this.staleError();
      let facts = this.factsOf(row);
      const releaseDraft = input.releaseDraft === true;
      const blocked = this.markBlockInfo(row, facts, this.externalMark(row, facts), releaseDraft);
      if (blocked) throw this.blockedError(blocked, row, facts, principal);
      const release = this.releaseIfConsented(
        principal,
        row,
        facts,
        releaseDraft,
        'mark_external',
        reason,
        input.draftInvoiceId,
      );
      ({ row, facts } = release);
      const releasedFrom = [
        ...(extra?.releasedFrom ?? []),
        ...release.released.map((draft) => draft.invoiceId),
      ];
      const timestamp = new Date().toISOString();
      const changed = this.sqlite
        .prepare(
          `UPDATE time_entry SET billability_state='non_billable',
              finance_approved_by=COALESCE(finance_approved_by,?),
              finance_approved_at=COALESCE(finance_approved_at,?),
              billable_minutes=NULL,client_rate_minor=NULL,
              updated_at=?,version=version+1
            WHERE id=? AND version=? AND approval_state='approved' AND invoice_id IS NULL
              AND billing_status='unlocked' AND billing_lock_id IS NULL AND locked_at IS NULL`,
        )
        .run(principal.userId, timestamp, timestamp, row.id, row.version);
      if (changed.changes !== 1) throw this.staleError();
      recordAuditEvent(this.sqlite, principal, 'time.external_invoice_mark', 'time_entry', row.id, {
        projectId: row.project_id,
        workerId: row.worker_id,
        workDate: row.work_date,
        minutes: row.minutes,
        reason,
        reference: reference || null,
        actorRole: principal.role,
        // The undo restores these: the billability and whether this mark closed Finance review.
        setFinanceApprovedBy: row.finance_approved_by === null,
        setFinanceApprovedAt: row.finance_approved_at === null,
        before: {
          billabilityState: row.billability_state,
          financeApprovedBy: row.finance_approved_by,
          financeApprovedAt: row.finance_approved_at,
          version: row.version,
        },
        after: { billabilityState: 'non_billable', version: row.version + 1 },
        ...this.batchAudit(principal, { ...(extra ?? ({} as ApplyExtra)), releasedFrom }),
      });
      if (income)
        saveExternalIncome(this.sqlite, principal, 'time', row.id, income, {
          projectId: row.project_id,
          workerId: row.worker_id,
          reason,
          expectedVersion: null,
          batch:
            extra?.income && extra.batch.size > 1
              ? { batchId: extra.batch.batchId, totalMinor: extra.income.totalMinor }
              : null,
          extra: this.batchAudit(principal, extra),
        });
      return release.released.length
        ? { id: row.id, version: row.version + 1, releasedDrafts: release.released }
        : { id: row.id, version: row.version + 1 };
    });
  }

  revertInvoicedExternally(
    principal: Principal,
    input: { timeEntryId: string; version: number; reason: string },
    extra?: ApplyExtra,
  ): { id: string; version: number } {
    return runImmediateTransaction(this.sqlite, 'owner-time-controls', () => {
      this.assertCanMarkInvoicedOutside(principal);
      const reason = cleanReason(input.reason);
      const row = this.row(input.timeEntryId);
      if (row.version !== input.version) throw this.staleError();
      const facts = this.factsOf(row);
      const blocked = this.revertBlockInfo(row, facts, this.externalMark(row, facts));
      if (blocked) throw this.blockedError(blocked, row, facts, principal);
      const restore = this.markRestore(row.id);
      const timestamp = new Date().toISOString();
      const changed = this.sqlite
        .prepare(
          `UPDATE time_entry SET billability_state=?,
              finance_approved_by=CASE WHEN ? THEN NULL ELSE finance_approved_by END,
              finance_approved_at=CASE WHEN ? THEN NULL ELSE finance_approved_at END,
              updated_at=?,version=version+1
            WHERE id=? AND version=? AND billability_state='non_billable' AND invoice_id IS NULL
              AND billing_status='unlocked' AND billing_lock_id IS NULL AND locked_at IS NULL`,
        )
        .run(
          restore.billabilityState,
          restore.clearFinanceApprovedBy ? 1 : 0,
          restore.clearFinanceApprovedAt ? 1 : 0,
          timestamp,
          row.id,
          row.version,
        );
      if (changed.changes !== 1) throw this.staleError();
      // The amount typed as invoiced outside ends with the mark.
      removeExternalIncome(this.sqlite, principal, 'time', row.id, {
        projectId: row.project_id,
        workerId: row.worker_id,
        reason: `Invoiced outside undone: ${reason}`.slice(0, 2000),
        extra: this.batchAudit(principal, extra),
      });
      recordAuditEvent(
        this.sqlite,
        principal,
        'time.external_invoice_revert',
        'time_entry',
        row.id,
        {
          projectId: row.project_id,
          workerId: row.worker_id,
          workDate: row.work_date,
          minutes: row.minutes,
          reason,
          actorRole: principal.role,
          before: {
            billabilityState: 'non_billable',
            financeApprovedBy: row.finance_approved_by,
            financeApprovedAt: row.finance_approved_at,
            version: row.version,
          },
          after: {
            billabilityState: restore.billabilityState,
            financeApprovedBy: restore.clearFinanceApprovedBy ? null : row.finance_approved_by,
            financeApprovedAt: restore.clearFinanceApprovedAt ? null : row.finance_approved_at,
            version: row.version + 1,
          },
          ...this.batchAudit(principal, extra),
        },
      );
      return { id: row.id, version: row.version + 1 };
    });
  }

  /**
   * Open point 26: type, change or remove the amount the client was invoiced outside for hours
   * marked "invoiced outside the system" (owner and plain finance). `income: null` removes it
   * (the hours go back to "not in profit"). `incomeVersion` is the amount's own version (null
   * when there is none yet); the entry itself does not change.
   */
  setExternalIncome(
    principal: Principal,
    input: {
      timeEntryId: string;
      reason: string;
      income: ExternalIncomeInput | null;
      incomeVersion: number | null;
    },
  ): { id: string; externalIncome: ExternalIncome | null } {
    return runImmediateTransaction(this.sqlite, 'owner-time-controls', () => {
      this.assertCanMarkInvoicedOutside(principal);
      const reason = cleanReason(input.reason);
      if (!hasExternalIncomeSchema(this.sqlite))
        throw new ConflictError(EXTERNAL_INCOME_SCHEMA_MISSING_MESSAGE);
      const row = this.row(input.timeEntryId);
      const facts = this.factsOf(row);
      const mark = this.externalMark(row, facts);
      if (!mark)
        throw this.blockedError(block('not_external', MESSAGES.notExternal), row, facts, principal);
      const context = {
        projectId: row.project_id,
        workerId: row.worker_id,
        reason,
        expectedVersion: input.incomeVersion,
      };
      if (input.income === null) {
        removeExternalIncome(this.sqlite, principal, 'time', row.id, context);
        return { id: row.id, externalIncome: null };
      }
      const value = cleanExternalIncome({
        ...input.income,
        reference: input.income.reference ?? mark.reference,
      });
      return {
        id: row.id,
        externalIncome: saveExternalIncome(this.sqlite, principal, 'time', row.id, value, context),
      };
    });
  }

  /**
   * What the undo restores, from the latest mark's audit event: the billability before the
   * mark (pending or billable) and whether the mark itself closed the Finance review. Marks
   * recorded before these fields existed fall back to billable with Finance review kept.
   */
  private markRestore(timeEntryId: string): {
    billabilityState: 'pending' | 'billable';
    clearFinanceApprovedBy: boolean;
    clearFinanceApprovedAt: boolean;
  } {
    const event = this.sqlite
      .prepare(
        `SELECT metadata_json FROM audit_event
          WHERE entity_type='time_entry' AND entity_id=? AND action='time.external_invoice_mark'
          ORDER BY occurred_at DESC, rowid DESC LIMIT 1`,
      )
      .get(timeEntryId) as { metadata_json: string | null } | undefined;
    let metadata: {
      before?: { billabilityState?: unknown };
      setFinanceApprovedBy?: unknown;
      setFinanceApprovedAt?: unknown;
    } = {};
    try {
      const parsed = JSON.parse(event?.metadata_json ?? '{}') as unknown;
      if (parsed && typeof parsed === 'object') metadata = parsed as typeof metadata;
    } catch {
      metadata = {};
    }
    return {
      billabilityState: metadata.before?.billabilityState === 'pending' ? 'pending' : 'billable',
      clearFinanceApprovedBy: metadata.setFinanceApprovedBy === true,
      clearFinanceApprovedAt: metadata.setFinanceApprovedAt === true,
    };
  }

  /**
   * Owner delete/reopen of hours in any state, through OwnerRecordManagement (same blocks,
   * approval event and owner.record.* audit). With `releaseDraft` hours on a draft invoice
   * leave the draft first, in the same transaction.
   */
  manageApprovedTime(
    principal: Principal,
    input: {
      timeEntryId: string;
      version: number;
      operation: 'delete' | 'reopen';
      reason: string;
      releaseDraft?: boolean;
      draftInvoiceId?: string;
    },
    extra?: ApplyExtra,
  ): ReturnType<OwnerRecordManagement['mutate']> & { releasedDrafts?: DraftReleaseResult[] } {
    return runImmediateTransaction(this.sqlite, 'owner-time-controls', () => {
      this.records.assertOwner(principal);
      if (!['delete', 'reopen'].includes(input.operation))
        throw new ValidationError('Invalid management operation');
      const reason = cleanReason(input.reason);
      let row = this.row(input.timeEntryId);
      if (row.version !== input.version) throw this.staleError();
      let facts = this.factsOf(row);
      const releaseDraft = input.releaseDraft === true;
      const blocked = this.manageBlockInfo(row, facts, input.operation, releaseDraft);
      if (blocked) throw this.blockedError(blocked, row, facts, principal);
      const release = this.releaseIfConsented(
        principal,
        row,
        facts,
        releaseDraft,
        input.operation,
        reason,
        input.draftInvoiceId,
      );
      ({ row, facts } = release);
      const releasedFrom = [
        ...(extra?.releasedFrom ?? []),
        ...release.released.map((draft) => draft.invoiceId),
      ];
      const audit = this.batchAudit(principal, {
        ...(extra ?? ({} as ApplyExtra)),
        releasedFrom,
      });
      const result = this.records.mutate(
        principal,
        {
          recordType: 'time_entry',
          id: row.id,
          version: row.version,
          operation: input.operation,
          reason,
        },
        Object.keys(audit).length ? { audit } : undefined,
      );
      return release.released.length ? { ...result, releasedDrafts: release.released } : result;
    });
  }

  /** The values an edit writes, validated like any time entry (24 h per day, no overlaps). */
  private applyEdit(
    principal: Principal,
    row: TimeRow,
    facts: EntryFacts,
    values: {
      workerId?: string;
      projectId?: string;
      workDate: string;
      category: string;
      minutes: number;
      startTime: string | null;
      endTime: string | null;
      breakMinutes: number | null;
      summary: string;
    },
    reason: string,
    extra: ApplyExtra | undefined,
    auditAction:
      | 'time.owner_edit'
      | 'time.owner_edit_approve'
      | 'record.back_office_edit' = 'time.owner_edit',
    assignment: { check?: boolean; ensure?: boolean } = {},
    auditExtra: Record<string, unknown> = {},
  ): { id: string; version: number; changedFields: string[] } {
    const workerId = values.workerId ?? row.worker_id;
    const projectId = values.projectId ?? row.project_id;
    const projectChanged = projectId !== row.project_id;
    const reassigned = workerId !== row.worker_id || projectChanged;
    if (projectChanged) {
      this.records.assertOwner(principal);
      if (!this.sqlite.prepare("SELECT 1 FROM project WHERE id=? AND status IN ('active','planned','paused')").get(projectId))
        throw new ValidationError('Choose an active project.');
      if (!this.projectWorkers(projectId, values.workDate).some((person) => person.id === workerId))
        throw new ValidationError('Choose a person assigned to the destination project on this date.');
    }
    if (reassigned) {
      this.records.assertOwner(principal);
      if (!this.projectWorkers(projectId).some((person) => person.id === workerId))
        throw new ValidationError('Choose an active person assigned to this project.');
      if (facts.correctionHistory) throw this.blockedError(block('correction_history', 'These hours belong to a correction history.'), row, facts, principal);
      // Recorder grants and linked receipts identify the original beneficiary.
      if (facts.recordedByDelegate || facts.linkedExpenseId) {
        throw new ValidationError('Hours linked to a recorder grant or receipt cannot be reassigned.');
      }
    }
    const target = reassigned ? { ...row, worker_id: workerId, project_id: projectId } : row;
    if (reassigned || values.workDate !== row.work_date) {
      if (this.externalMark(row, facts))
        throw this.blockedError(block('locked', 'Undo the external invoice mark before moving these hours.'), row, facts, principal);
      if (facts.hasFieldReport)
        throw this.blockedError(block('locked', 'Remove the link in the daily or technical report before moving or deleting these hours.'), row, facts, principal);
      const dateBlocked = this.newDateBlockInfo(target, values.workDate);
      if (dateBlocked) throw this.blockedError(dateBlocked, row, facts, principal);
      // The day of a refunded or jointly sent expense moves with these hours: change it there.
      if (facts.refundedExpenseId)
        throw this.blockedError(block('reimbursed', MESSAGES.reimbursed), row, facts, principal);
      if (facts.linkedRequestExpenseId)
        throw this.blockedError(
          block('linked_request', MESSAGES.linkedRequest),
          row,
          facts,
          principal,
        );
    }
    // Plan 06 §11: a day outside the assignment has no rates or extras.
    if (
      isStrictIsoCalendarDate(values.workDate) &&
      (reassigned || values.workDate !== row.work_date || assignment.check === true) &&
      !(reassigned && this.projectWorkers(projectId, values.workDate).some((person) => person.id === workerId))
    ) {
      this.coverAssignment(principal, target, values.workDate, assignment.ensure === true);
    }
    if (!TIME_CATEGORIES.includes(values.category) && values.category !== row.category)
      throw new ValidationError('Choose a valid time category');
    if (!Number.isInteger(values.minutes) || values.minutes < 1 || values.minutes > 1440)
      throw new ValidationError(MESSAGES.hoursRange);
    const summary = String(values.summary ?? '').trim();
    if (summary.length > 5000)
      throw new ValidationError('Enter a summary of up to 5000 characters');
    const startTime = values.startTime || null;
    const endTime = values.endTime || null;
    const breakMinutes = startTime && endTime ? (values.breakMinutes ?? 0) : null;
    validateEffectiveTimeEntry(this.sqlite, fail, {
      id: row.id,
      workerId,
      workDate: values.workDate,
      minutes: values.minutes,
      startTime,
      endTime,
      breakMinutes,
    });
    const after = {
      project_id: projectId,
      worker_id: workerId,
      work_date: values.workDate,
      category: values.category,
      minutes: values.minutes,
      start_time: startTime,
      end_time: endTime,
      break_minutes: breakMinutes,
      activity_summary: summary,
    };
    const before = {
      project_id: row.project_id,
      worker_id: row.worker_id,
      work_date: row.work_date,
      category: row.category,
      minutes: row.minutes,
      start_time: row.start_time,
      end_time: row.end_time,
      break_minutes: row.break_minutes,
      activity_summary: row.activity_summary,
    };
    const changedFields = (Object.keys(after) as Array<keyof typeof after>).filter(
      (key) => (after[key] ?? null) !== (before[key] ?? null),
    );
    if (!changedFields.length) throw new ValidationError(MESSAGES.nothingChanged);
    if ((reassigned || after.work_date !== before.work_date) && facts.receiptExpenseId)
      throw this.blockedError(
        block('shared_receipt', MESSAGES.sharedReceipt),
        row,
        facts,
        principal,
      );
    const timestamp = new Date().toISOString();
    const result = this.sqlite
      .prepare(
        `UPDATE time_entry SET project_timezone=CASE WHEN project_id<>:project_id THEN (SELECT timezone FROM project WHERE id=:project_id) ELSE project_timezone END,
            finance_approved_by=CASE WHEN project_id=:project_id THEN finance_approved_by END,
            finance_approved_at=CASE WHEN project_id=:project_id THEN finance_approved_at END,
            billability_state=CASE WHEN project_id=:project_id THEN billability_state ELSE 'pending' END,
            project_id=:project_id,worker_id=:worker_id,work_date=:work_date,category=:category,
            minutes=:minutes,start_time=:start_time,end_time=:end_time,break_minutes=:break_minutes,
            activity_summary=:activity_summary,billable_minutes=NULL,client_rate_minor=NULL,compensation_amount_minor=NULL,
            internal_cost_minor=NULL,updated_at=:timestamp,version=version+1
          WHERE id=:id AND version=:version AND approval_state IN ('approved','submitted','needs_changes','draft')
            AND invoice_id IS NULL
            AND billing_status='unlocked' AND billing_lock_id IS NULL AND locked_at IS NULL`,
      )
      .run({ ...after, timestamp, id: row.id, version: row.version });
    if (result.changes !== 1) throw this.staleError();
    // Draft period reports that include these hours, or cover their new date, are rebuilt,
    // as for other Owner changes.
    const reports = this.sqlite
      .prepare(
        `SELECT DISTINCT pr.project_id,pr.period_start,pr.period_end
           FROM report_source rs JOIN period_report pr ON pr.id=rs.report_id
          WHERE rs.source_type='time_entry' AND rs.source_id=? AND pr.state<>'final'
         UNION
         SELECT DISTINCT pr.project_id,pr.period_start,pr.period_end FROM period_report pr
          WHERE pr.project_id=? AND pr.state<>'final' AND pr.period_start<=? AND pr.period_end>=?`,
      )
      .all(row.id, projectId, after.work_date, after.work_date) as Array<{
      project_id: string;
      period_start: string;
      period_end: string;
    }>;
    const v3 = new V3Repository(this.sqlite);
    for (const report of reports) {
      const period = {
        projectId: String(report.project_id),
        periodStart: String(report.period_start),
        periodEnd: String(report.period_end),
        templateVersion: PERIOD_REPORT_TEMPLATE_VERSION,
      };
      v3.refreshPeriodReports(principal, period);
      v3.enqueueJob(
        'period_close_report',
        `owner-time-edit:${row.id}:${row.version}:${report.project_id}:${report.period_start}:${report.period_end}`,
        period,
      );
    }
    recordAuditEvent(this.sqlite, principal, auditAction, 'time_entry', row.id, {
      projectId: row.project_id,
      workerId: row.worker_id,
      reason,
      actorRole: principal.role,
      approvalState: row.approval_state,
      changedFields,
      before: { ...before, version: row.version },
      after: { ...after, version: row.version + 1 },
      refreshedReports: reports,
      ...this.batchAudit(principal, extra),
      ...auditExtra,
    });
    return { id: row.id, version: row.version + 1, changedFields };
  }

  /**
   * Owner edits waiting, sent back or approved hours that are not invoiced, in place; the
   * approval state and billability stay. With `releaseDraft` hours on a draft invoice leave
   * the draft in the same transaction (the draft keeps them in its selection and takes them
   * again, at the new values, on refresh).
   */
  editApprovedTime(principal: Principal, input: OwnerTimeEditInput) {
    return runImmediateTransaction(this.sqlite, 'owner-time-controls', () => {
      this.records.assertOwner(principal);
      return this.applyApprovedEdit(principal, input, 'time.owner_edit', {});
    });
  }

  /**
   * R5: a back-office user with "Changes to approved records need my approval" switched off
   * changes approved hours directly (canEditApprovedDirectly). Same blocks as the owner; the
   * record stays approved; audited as record.back_office_edit with actorRole 'back_office'.
   * The caller (BackOfficeChanges) checks the capability and notifies the owner.
   */
  backOfficeEditApprovedTime(principal: Principal, input: OwnerTimeEditInput) {
    return runImmediateTransaction(this.sqlite, 'owner-time-controls', () => {
      const backOffice = readBackOffice(this.sqlite, principal.userId);
      if (principal.role !== 'finance_admin' || !backOffice || backOffice.approvedEditsNeedOwner)
        throw new AccessDeniedError(BACK_OFFICE_CANNOT);
      assertLiveSession(this.sqlite, principal, AccessDeniedError);
      return this.applyApprovedEdit(principal, input, 'record.back_office_edit', {
        actorRole: 'back_office',
        approved: true,
      });
    });
  }

  private applyApprovedEdit(
    principal: Principal,
    input: OwnerTimeEditInput,
    action: 'time.owner_edit' | 'record.back_office_edit',
    auditExtra: Record<string, unknown>,
  ) {
    {
      const reason = cleanReason(input.reason);
      let row = this.row(input.timeEntryId);
      if (row.version !== input.version) throw this.staleError();
      let facts = this.factsOf(row);
      const releaseDraft = input.releaseDraft === true;
      if (row.approval_state === 'draft' && principal.role !== 'owner_admin')
        throw new AccessDeniedError(BACK_OFFICE_CANNOT);
      const blocked = this.ownerEditBlockInfo(row, facts, releaseDraft);
      if (blocked) throw this.blockedError(blocked, row, facts, principal);
      if (!isStrictIsoCalendarDate(input.workDate)) throw new ValidationError('Enter a valid date');
      // The Owner may move hours outside the worker's assignment window, as in the regular
      // Owner time edit (updateTimeEntry: assertEffectiveMembership with the Owner bypass).
      const release = this.releaseIfConsented(
        principal,
        row,
        facts,
        releaseDraft,
        'edit',
        reason,
        input.draftInvoiceId,
      );
      ({ row, facts } = release);
      const result = this.applyEdit(
        principal,
        row,
        facts,
        input,
        reason,
        { releasedFrom: release.released.map((draft) => draft.invoiceId) } as ApplyExtra,
        action,
        // Extending an assignment stays with the Owner.
        { ensure: action === 'time.owner_edit' && input.ensureAssignment === true },
        auditExtra,
      );
      return release.released.length ? { ...result, releasedDrafts: release.released } : result;
    }
  }

  /**
   * "Edit and approve" (plan 06, sections 3.1 and 5.5): the Owner fixes waiting hours and
   * approves them in one step. Single entry only; bulk approval stays in Approvals. The
   * approval itself is the regular Owner approval (`approve`, the repository's operational
   * approval with the combined Finance acceptance), run inside this transaction, so a refused
   * approval rolls the edit back. With no field changed the hours are only approved. One
   * `time.owner_edit_approve` audit event records the edit and the approval.
   */
  editAndApprove(
    principal: Principal,
    input: OwnerTimeEditInput,
    approve: (timeEntryId: string) => void,
  ): { id: string; version: number; changedFields: string[]; approved: true } {
    return runImmediateTransaction(this.sqlite, 'owner-time-controls', () => {
      this.records.assertOwner(principal);
      const reason = cleanReason(input.reason);
      const row = this.row(input.timeEntryId);
      if (row.version !== input.version) throw this.staleError();
      const facts = this.factsOf(row);
      if (row.approval_state !== 'submitted')
        throw this.blockedError(block('not_editable', MESSAGES.notWaiting), row, facts, principal);
      const blocked = this.ownerEditBlockInfo(row, facts);
      if (blocked) throw this.blockedError(blocked, row, facts, principal);
      if (!isStrictIsoCalendarDate(input.workDate)) throw new ValidationError('Enter a valid date');
      let changedFields: string[] = [];
      try {
        changedFields = this.applyEdit(
          principal,
          row,
          facts,
          input,
          reason,
          undefined,
          'time.owner_edit_approve',
          { check: true, ensure: input.ensureAssignment === true },
        ).changedFields;
      } catch (caught) {
        if (!(caught instanceof ValidationError && caught.message === MESSAGES.nothingChanged))
          throw caught;
        // Nothing changed: the hours are only approved, still on a covered day.
        this.coverAssignment(principal, row, row.work_date, input.ensureAssignment === true);
        recordAuditEvent(this.sqlite, principal, 'time.owner_edit_approve', 'time_entry', row.id, {
          projectId: row.project_id,
          workerId: row.worker_id,
          reason,
          actorRole: principal.role,
          approvalState: row.approval_state,
          changedFields: [],
          before: { version: row.version },
          after: { version: row.version },
        });
      }
      approve(row.id);
      const after = this.row(row.id);
      if (after.approval_state !== 'approved') throw this.staleError();
      // The worker is told what changed: one in-app notice, never an email.
      notifyWorkerOfOwnerEdit(this.sqlite, principal, {
        record: 'time',
        id: row.id,
        workerId: row.worker_id,
        version: after.version,
        changedFields,
      });
      return { id: row.id, version: after.version, changedFields, approved: true };
    });
  }

  /** The per diem day count of section 9.1 for one person, project and date range. */
  private perDiemDays(workerId: string, projectId: string, from: string, to: string): number {
    return Number(
      (
        this.sqlite
          .prepare(
            `SELECT COUNT(DISTINCT t.work_date) days FROM time_entry t
              WHERE t.worker_id=? AND t.project_id=? AND t.work_date BETWEEN ? AND ?
                AND t.approval_state IN ('approved','locked') AND t.minutes>0
                AND NOT ${EXTERNALLY_INVOICED_TIME_SQL}`,
          )
          .get(workerId, projectId, from, to) as { days: number }
      ).days,
    );
  }

  /** The values a batch edit writes for one row, or the block that stops it. */
  private batchEditValues(
    row: TimeRow,
    change: OwnerTimeBatchChange,
  ):
    | {
        values: {
          workDate: string;
          category: string;
          minutes: number;
          startTime: string | null;
          endTime: string | null;
          breakMinutes: number | null;
          summary: string;
        };
      }
    | { block: OwnerTimeBlock } {
    const base = {
      workDate: row.work_date,
      category: row.category,
      minutes: row.minutes,
      startTime: row.start_time,
      endTime: row.end_time,
      breakMinutes: row.break_minutes,
      summary: row.activity_summary ?? '',
    };
    if ('category' in change) {
      if (change.category === row.category)
        return { block: block('no_change', MESSAGES.nothingChanged) };
      return { values: { ...base, category: change.category } };
    }
    const minutes = 'minutes' in change ? change.minutes : row.minutes + change.addMinutes;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)
      return { block: block('invalid_edit', MESSAGES.hoursRange) };
    if (minutes === row.minutes) return { block: block('no_change', MESSAGES.nothingChanged) };
    // A new duration no longer matches the clock times: start, end and break are cleared.
    return {
      values: { ...base, minutes, startTime: null, endTime: null, breakMinutes: null },
    };
  }

  /**
   * One change for many entries. Validates every entry before writing and throws
   * OwnerTimeBatchBlockedError listing all blocked entries; otherwise takes the entries off
   * their draft invoices (with `releaseDraft`; one release event per draft) and applies the
   * single-entry operation to each (one registered audit event per entry with batch
   * metadata) inside one transaction, so any failure rolls back every entry.
   */
  applyBatch(
    principal: Principal,
    input: {
      operation: OwnerTimeBatchOperation;
      reason: string;
      reference?: string | null;
      change?: unknown;
      releaseDraft?: boolean;
      /** Edit: extend the assignments of rows on days they do not cover (plan 06 §11). */
      ensureAssignment?: boolean;
      /**
       * mark_external, optional (open point 26): ONE total invoiced outside for the whole
       * selection (one project), split over the entries by their hours.
       */
      income?: ExternalIncomeInput | null;
      items: ReadonlyArray<{ id: string; version: number; draftInvoiceId?: string | null }>;
    },
  ): OwnerTimeBatchResult {
    const operation = input?.operation;
    if (!LIST_OPERATIONS.includes(operation)) throw new ValidationError('Invalid batch operation');
    const items = Array.isArray(input.items) ? input.items : [];
    const limit = BATCH_LIMITS[operation];
    if (items.length < 1 || items.length > limit)
      throw new ValidationError(`Choose between 1 and ${limit} time entries`);
    const seen = new Set<string>();
    for (const item of items) {
      if (
        !item ||
        typeof item.id !== 'string' ||
        !item.id ||
        item.id.length > 200 ||
        !Number.isSafeInteger(item.version) ||
        item.version < 1
      )
        throw new ValidationError('Invalid time entry in the selection');
      if (seen.has(item.id)) throw new ValidationError('Each time entry can be chosen only once');
      seen.add(item.id);
    }
    const reason = cleanReason(input.reason);
    if (operation !== 'mark_external' && input.reference !== undefined && input.reference !== null)
      throw new ValidationError('An external invoice reference is only used for invoiced outside');
    const reference =
      operation === 'mark_external' ? String(input.reference ?? '').trim() || null : null;
    if (reference && reference.length > 200)
      throw new ValidationError('The external invoice reference can have up to 200 characters');
    if (operation !== 'edit' && input.change !== undefined && input.change !== null)
      throw new ValidationError('A change is only used to edit hours');
    const change = operation === 'edit' ? cleanChange(input.change) : null;
    const releaseDraft = input.releaseDraft === true && operation !== 'revert_external';
    if (operation !== 'mark_external' && input.income !== undefined && input.income !== null)
      throw new ValidationError('An amount invoiced outside is only used for invoiced outside');
    const income =
      operation === 'mark_external' && input.income
        ? cleanExternalIncome({ ...input.income, reference: input.income.reference ?? reference })
        : null;

    return runImmediateTransaction(this.sqlite, 'owner-time-batch', () => {
      this.assertOwnerOrFinance(principal);
      if (operation === 'mark_external' || operation === 'revert_external')
        assertNotBackOffice(this.sqlite, principal, AccessDeniedError);
      if (operation === 'delete' || operation === 'reopen' || operation === 'edit')
        this.records.assertOwner(principal);
      const isOwner = principal.role === 'owner_admin';
      const rows = this.rows(items.map((item) => item.id));
      const facts = this.facts([...rows.values()]);
      const blocked: OwnerTimeBatchBlockedItem[] = [];
      const pushBlocked = (
        id: string,
        found: OwnerTimeBlock,
        row: (TimeRow & { worker_name: string | null }) | undefined,
      ) =>
        blocked.push({
          id,
          code: found.code,
          message: found.message,
          invoice: found.invoice,
          fix: found.fix,
          workDate: row?.work_date ?? null,
          workerName: row?.worker_name ?? null,
          minutes: row?.minutes ?? null,
        });
      const editValues = new Map<string, ReturnType<OwnerTimeControls['batchEditValues']>>();
      for (const item of items) {
        const row = rows.get(item.id);
        const entryFacts = row ? facts.get(row.id) : undefined;
        let found = !row
          ? block('not_found', MESSAGES.notFound)
          : row.version !== item.version || (releaseDraft && (this.draftInvoiceOf(entryFacts!)?.invoiceId ?? null) !== (item.draftInvoiceId ?? null))
            ? block('stale', MESSAGES.stale)
            : this.operationBlock(operation, row, entryFacts!, isOwner, releaseDraft);
        if (!found && row && change) {
          const values = this.batchEditValues(row, change);
          if ('block' in values) found = values.block;
          else editValues.set(row.id, values);
        }
        if (
          !found &&
          row &&
          change &&
          input.ensureAssignment !== true &&
          !assignmentCovers(this.sqlite, row.project_id, row.worker_id, row.work_date)
        )
          found = block('no_assignment', NO_ASSIGNMENT_MESSAGE);
        if (found) pushBlocked(item.id, this.finish(found, row, entryFacts, isOwner)!, row);
      }
      if (blocked.length) throw new OwnerTimeBatchBlockedError(blocked);

      const batchId = newId();
      const size = items.length;
      // One total invoiced outside, split by hours (largest remainder: the parts add up).
      let shares: Map<string, bigint> | null = null;
      if (income) {
        if (!hasExternalIncomeSchema(this.sqlite))
          throw new ConflictError(EXTERNAL_INCOME_SCHEMA_MISSING_MESSAGE);
        const projects = new Set(items.map((item) => rows.get(item.id)!.project_id));
        if (projects.size > 1)
          throw new ValidationError('Type the amount invoiced outside for one project at a time');
        shares = splitByMinutes(
          income.amountMinor,
          items.map((item) => ({ id: item.id, minutes: Number(rows.get(item.id)!.minutes) })),
        );
        if ([...shares.values()].some((share) => share <= 0n))
          throw new ValidationError('The amount is too small to split over these hours');
      }
      // Per diem days before the change, per person and project, over the touched dates.
      const ranges = new Map<
        string,
        { workerId: string; workerName: string | null; projectId: string; from: string; to: string }
      >();
      for (const item of items) {
        const row = rows.get(item.id)!;
        const key = `${row.worker_id}\u0000${row.project_id}`;
        const range = ranges.get(key) ?? {
          workerId: row.worker_id,
          workerName: row.worker_name,
          projectId: row.project_id,
          from: row.work_date,
          to: row.work_date,
        };
        if (row.work_date < range.from) range.from = row.work_date;
        if (row.work_date > range.to) range.to = row.work_date;
        ranges.set(key, range);
      }
      const daysBefore = new Map(
        [...ranges].map(([key, range]) => [
          key,
          this.perDiemDays(range.workerId, range.projectId, range.from, range.to),
        ]),
      );
      // Entries on drafts leave them first: one release event per draft, before any record write.
      const releasable = releaseDraft
        ? items.filter((item) => this.releasable(facts.get(item.id)!)).map((item) => item.id)
        : [];
      const releasedDrafts = releasable.length
        ? releaseFromDraftInvoices(this.sqlite, principal, {
            sourceType: 'time',
            sourceIds: releasable,
            cause: operation === 'revert_external' ? 'edit' : (operation as DraftReleaseCause),
            reason,
            batch: { batchId, size },
          })
        : [];
      const releasedFromOf = new Map<string, string[]>();
      for (const id of releasable) {
        const holder = facts.get(id)!.holder!;
        releasedFromOf.set(id, [holder.invoiceId]);
      }

      const applied: Array<{ id: string; version: number | null }> = [];
      let minutes = 0;
      let minutesAfter = 0;
      const editFailures: OwnerTimeBatchBlockedItem[] = [];
      items.forEach((item, index) => {
        const row = rows.get(item.id)!;
        const extra: ApplyExtra = {
          batch: { batchId, index, size },
          releasedFrom: releasedFromOf.get(item.id),
          income:
            income && shares
              ? {
                  value: { ...income, amountMinor: shares.get(item.id)! },
                  totalMinor: income.amountMinor,
                }
              : null,
        };
        minutes += Number(row.minutes);
        if (operation === 'mark_external') {
          const result = this.markInvoicedExternally(
            principal,
            { timeEntryId: item.id, version: item.version, reason, reference },
            extra,
          );
          applied.push({ id: result.id, version: result.version });
          minutesAfter += Number(row.minutes);
        } else if (operation === 'revert_external') {
          applied.push(
            this.revertInvoicedExternally(
              principal,
              { timeEntryId: item.id, version: item.version, reason },
              extra,
            ),
          );
          minutesAfter += Number(row.minutes);
        } else if (operation === 'edit') {
          const values = editValues.get(item.id)!;
          if ('block' in values) return;
          // Rows are validated against each other as they are written (24 h per day, no
          // overlaps): every failing row is listed, then the whole batch is rolled back.
          try {
            const fresh = this.row(item.id);
            if (input.ensureAssignment === true)
              this.coverAssignment(principal, fresh, fresh.work_date, true);
            const result = this.applyEdit(
              principal,
              fresh,
              this.factsOf(fresh),
              values.values,
              reason,
              extra,
            );
            applied.push({ id: result.id, version: result.version });
            minutesAfter += values.values.minutes;
          } catch (caught) {
            if (!(caught instanceof ValidationError || caught instanceof ConflictError))
              throw caught;
            const found =
              caught instanceof OwnerTimeBlockedError
                ? caught.block
                : block('invalid_edit', caught.message);
            editFailures.push({
              id: item.id,
              code: found.code,
              message: found.message,
              invoice: found.invoice,
              fix: found.fix,
              workDate: row.work_date,
              workerName: row.worker_name,
              minutes: row.minutes,
            });
          }
        } else {
          this.manageApprovedTime(
            principal,
            { timeEntryId: item.id, version: item.version, operation, reason },
            extra,
          );
          applied.push({
            id: item.id,
            version: operation === 'delete' ? null : item.version + 1,
          });
        }
      });
      if (editFailures.length) throw new OwnerTimeBatchBlockedError(editFailures);
      const days = [...ranges].map(([key, range]) => ({
        ...range,
        before: daysBefore.get(key)!,
        after: this.perDiemDays(range.workerId, range.projectId, range.from, range.to),
      }));
      return {
        batchId,
        operation,
        applied,
        count: applied.length,
        minutes,
        minutesAfter,
        releasedDrafts,
        days,
      };
    });
  }
}
