import { workerEntitlementForEdit, recordSettledExpenseEntitlementCorrection, type SettledExpenseCorrection } from '../expenses/settled-expense-correction.ts';
import { expenseDecisionFacts, type ExpenseDecisionFacts } from '@ja/domain';
import { createHash } from 'node:crypto';
import {listReceiptClientCorrections, type ReceiptClientCorrection} from '../expenses/receipt-client-correction.ts';
import type { DatabaseSync } from 'node:sqlite';
import { isCurrency, isStrictIsoCalendarDate } from '@ja/billing-engine';
import { newId, type Principal } from '@ja/domain';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';
import { assertLiveSession } from '../../core/authorization.ts';
import {
  BACK_OFFICE_CANNOT,
  assertNotBackOffice,
  isBackOfficeUser,
  readBackOffice,
} from '../../core/back-office-read.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { currentExpenseSql, originalReceiptRevision, receiptSnapshot, recheckReceiptConversion, type ReceiptSnapshot } from '../expenses/current-expense.ts';
import { recordAuditEvent, redactAuditDetails } from '../../core/audit.ts';
import type {
  ExpenseCommercialClassificationInput,
  ExpenseCommercialClassificationResult,
} from '../finance/expense-commercial-classification-repository.ts';
import { OwnerRecordManagement } from './owner-record-management.ts';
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
  type ExternalIncome,
  type ExternalIncomeInput,
} from './external-invoice-income.ts';
import { policyClassificationPlan } from '../expenses/policy-auto-classification.ts';
import { QUANTITY_FORM_MAX, normalizeExpenseQuantity, claimCoverFor, claimCoverChoice, readExpenseQuantityFacts, clientUnitPricingFor } from '../expenses/expense-quantity.ts';
import {
  draftHolders,
  releaseFromDraftInvoices,
  type DraftHolder,
  type DraftReleaseCause,
  type DraftReleaseResult,
} from './owner-draft-release.ts';

/**
 * R2 "Owner fixes anything fast" (plan 06, section 3.2): expenses get the same verbs as hours.
 *
 * - Edit: the Owner corrects a not sent, waiting, sent back or approved expense in place. A
 *   change of amount or date on an approved expense clears the stored conversion and billing
 *   amounts and sends it back to classification and Finance review (section 9.4); category,
 *   vendor and description keep them.
 * - Edit and approve: single waiting expense, Owner only, through the regular approval.
 * - Reopen as draft: allowed with a classification history (the series stays; the next
 *   classification appends a revision).
 * - Delete: with a classification history the expense is voided (`expense.void`), never
 *   removed; without one the row is removed by OwnerRecordManagement as before.
 * - Invoiced outside / undo (Owner, Finance): "the client was charged for this outside the
 *   system". Written as a new classification revision (not billable), so the append-only
 *   classification history stays the authority; the undo reclassifies with what the mark
 *   recorded.
 *
 * Every refusal carries a stable code (OWNER_EXPENSE_BLOCK_CODES), the unchanged English
 * message, the blocking invoice and the next step (`fix`, a portal path without base path).
 * Expenses on a draft invoice leave it in the same transaction with `releaseDraft`.
 * Bulk changes validate every expense first and write in one transaction (all or nothing).
 */

type ExpenseRow = {
  id: string;
  project_id: string;
  worker_id: string;
  spent_on: string;
  category: string;
  currency: string;
  amount_minor: number;
  vendor: string | null;
  description: string | null;
  client_treatment: string;
  billing_treatment: string;
  markup_bps: number | null;
  approval_state: string;
  invoice_id: string | null;
  billing_state: string;
  billing_lock_id: string | null;
  commercial_classification_state: string;
  reimbursement_state: string | null;
  reimbursed_at: string | null;
  finance_approved_by: string | null;
  finance_approved_at: string | null;
  version: number;
} & Record<string, string | number | null>;

export const OWNER_EXPENSE_BLOCK_CODES = [
  'not_found',
  'stale',
  'not_approved',
  'not_editable',
  'not_waiting',
  'already_draft',
  'void_entry',
  'locked',
  'on_invoice',
  'on_approved_invoice',
  'on_draft_invoice',
  'correction_open',
  'correction_history',
  'final_report',
  'reimbursed',
  'shared_receipt',
  'linked_request',
  'no_assignment',
  'not_classified',
  'already_external',
  'already_non_billable',
  'not_external',
  'invalid_edit',
  'no_change',
  'owner_only',
  'record_blocked',
] as const;
export type OwnerExpenseBlockCode = (typeof OWNER_EXPENSE_BLOCK_CODES)[number];
export type OwnerExpenseInvoiceRef = Readonly<{ id: string; number: string; state: string }>;
export type OwnerExpenseFixAction =
  | 'open_report'
  | 'open_invoice'
  | 'release_draft'
  | 'open_correction'
  | 'edit_instead'
  | 'open_receipt'
  | 'open_refund'
  | 'open_request'
  | 'extend_assignment'
  | 'reload';
export type OwnerExpenseFix = Readonly<{ action: OwnerExpenseFixAction; href: string | null }>;
export type OwnerExpenseBlock = Readonly<{
  code: OwnerExpenseBlockCode;
  message: string;
  invoice: OwnerExpenseInvoiceRef | null;
  fix: OwnerExpenseFix | null;
  /** `no_assignment`: who, which project and which day (the "Extend the assignment" notice). */
  assignment?: OwnerAssignmentNeed | null;
}>;

export class OwnerExpenseBlockedError extends ConflictError {
  readonly block: OwnerExpenseBlock;
  constructor(block: OwnerExpenseBlock) {
    super(block.message);
    this.block = block;
  }
}

export type OwnerExpenseBatchOperation =
  | 'classify'
  | 'mark_external'
  | 'revert_external'
  | 'delete'
  | 'reopen'
  | 'edit';
export type OwnerExpenseBatchChange =
  | Readonly<{ category: string }>
  | Readonly<{ clientTreatment: 'reimbursable' | 'non_billable' }>;
export type OwnerExpenseBatchBlockedItem = Readonly<{
  id: string;
  code: OwnerExpenseBlockCode;
  message: string;
  invoice: OwnerExpenseInvoiceRef | null;
  fix: OwnerExpenseFix | null;
  spentOn: string | null;
  workerName: string | null;
  amountMinor: number | null;
  currency: string | null;
}>;

export class OwnerExpenseBatchBlockedError extends ConflictError {
  readonly blocked: ReadonlyArray<OwnerExpenseBatchBlockedItem>;
  constructor(blocked: ReadonlyArray<OwnerExpenseBatchBlockedItem>) {
    super('Some of these expenses cannot be changed. Nothing was changed.');
    this.blocked = blocked;
  }
  get drafts(): Array<{ id: string; label: string }> {
    const out = new Map<string, string>();
    for (const item of this.blocked)
      if (item.code === 'on_draft_invoice' && item.invoice)
        out.set(item.invoice.id, item.invoice.number);
    return [...out].map(([id, label]) => ({ id, label }));
  }
}

export type OwnerExpenseDraftInvoice = Readonly<{
  invoiceId: string;
  label: string;
  releasable: boolean;
}>;

export type OwnerExpenseExternalMark = Readonly<{
  reason: string;
  reference: string | null;
  markedAt: string;
  markedByName: string | null;
}>;

export type OwnerExpenseOperation = OwnerExpenseBatchOperation | 'edit_and_approve';

export type OwnerExpenseControlStatus = Readonly<{
  clientChargeCorrections?: ReceiptClientCorrection[];
  financialCorrection?: boolean;
  workerEntitlement?: SettledExpenseCorrection | null;
  sourceCorrection?: { original:ReceiptSnapshot; revisionCount:number; removed:boolean } | null;
  decisions?: ExpenseDecisionFacts;
  version: number;
  approvalState: string;
  classificationState?: string;
  amountMinor: number;
  currency: string;
  externalInvoice: OwnerExpenseExternalMark | null;
  /**
   * Open point 26: the amount typed as invoiced outside (income in Money), only while the mark
   * is live. Visible to every reader of the panel; typed by owner and plain finance.
   */
  externalIncome: ExternalIncome | null;
  externalIncomeAvailable: boolean;
  canEditExternalIncome: boolean;
  /** Default currency of the amount. */
  projectCurrency: string;
  /** Delete voids the expense (it has a classification history) instead of removing it. */
  deleteVoids: boolean;
  returnableReimbursement?: { amountMinor: string; paidOn: string; currency: string };
  blocks: Readonly<Record<OwnerExpenseOperation, OwnerExpenseBlock | null>>;
  draftInvoice: OwnerExpenseDraftInvoice | null;
  /**
   * R5: the viewer is the back office. With `backOfficeProposes` an edit of an approved expense
   * is a proposal the owner approves (switch on); otherwise it is saved at once (switch off).
   */
  backOffice?: boolean;
  backOfficeProposes?: boolean;
}>;

export type OwnerExpenseListStatus = Readonly<{
  id: string;
  version: number;
  amountMinor: number;
  currency: string;
  spentOn: string;
  workerId: string;
  projectId: string;
  approvalState: string;
  external: Readonly<{ reference: string | null }> | null;
  draftInvoice: OwnerExpenseDraftInvoice | null;
  ops: Readonly<Record<OwnerExpenseBatchOperation, OwnerExpenseBlock | null>>;
}>;

export type OwnerExpenseEditInput = Readonly<{
  expenseId: string;
  version: number;
  reason: string;
  spentOn: string;
  category: string;
  vendor: string;
  description: string;
  /**
   * The total. On a quantity expense (R1, migration 0102: amount = quantity x unit) a new
   * total is refused unless the quantity and unit amount are sent too (the total is then
   * computed) or both are cleared with null for a plain amount.
   */
  amountMinor?: number;
  currency?: string;
  /** R1 quantity x unit: undefined keeps both, null clears both (plain amount). */
  quantity?: number | null;
  unitAmountMinor?: number | null;
  /** The person's named Extras item this expense is billed by; null removes the link. */
  assignmentExtraItemId?: string | null;
  clientTreatment?: 'reimbursable' | 'non_billable';
  correctedReimbursementMinor?: string;
  reimburseWorker?: boolean;
  releaseDraft?: boolean;
  draftInvoiceId?: string;
  /** Extend (or create) the assignment when the expense lands on a day it does not cover. */
  ensureAssignment?: boolean;
}>;

export type OwnerExpenseBatchResult = {
  batchId: string;
  operation: OwnerExpenseBatchOperation;
  applied: Array<{ id: string; version: number | null }>;
  count: number;
  skipped: number;
  /** Per original currency, never summed across currencies. */
  totals: Array<{ currency: string; amountMinor: number }>;
  releasedDrafts: DraftReleaseResult[];
};

export type OwnerExpenseControlsDeps = Readonly<{
  /** The repository's commercial classification (append-only revision + projection). */
  classify?: (
    principal: Principal,
    input: ExpenseCommercialClassificationInput,
  ) => ExpenseCommercialClassificationResult;
  /** The repository's Owner operational approval of a waiting expense. */
  approve?: (principal: Principal, expenseId: string) => void;
  /** The repository's Owner assignment extension ("Extend the assignment", plan 06 §11). */
  ensureAssignment?: OwnerEnsureAssignment;
}>;

type ApplyExtra = {
  batch?: { batchId: string; index: number; size: number };
  releasedFrom?: string[];
};

type MarkEvent = {
  action: string;
  reason: string | null;
  metadata: Record<string, unknown>;
  occurredAt: string;
  actorName: string | null;
};

type Facts = {
  sourceInvoice: OwnerExpenseInvoiceRef | null;
  rowInvoice: OwnerExpenseInvoiceRef | null;
  holder: DraftHolder | null;
  openCorrectionId: string | null;
  isCorrection: boolean;
  correctionHistory: boolean;
  finalReportId: string | null;
  reimbursed: boolean;
  classificationHistory: boolean;
  returnedPayment: boolean;
  returnable: boolean;
  financialHistory: boolean;
  sharedReceipt: boolean;
  linkedRequestTimeId: string | null;
  supplierRecovery: boolean;
  lastEvent: MarkEvent | null;
};

const MESSAGES = {
  notFound: 'Expense not found',
  stale: 'This expense changed. Reload before continuing.',
  notApproved: 'Only approved expenses can be changed here.',
  notEditable: 'Only not sent, waiting, sent back or approved expenses can be edited here.',
  notWaiting: 'Only waiting expenses can be edited and approved here.',
  alreadyDraft: 'This expense is already a draft.',
  voidEntry: 'This expense is void and cannot be changed.',
  onInvoice: 'This expense is on an invoice. Fix or cancel the invoice first.',
  locked: 'This expense is locked in a billing draft. Discard or finish the draft first.',
  correctionOpen: 'A correction of this expense is waiting. Finish or withdraw it first.',
  correctionHistory: 'This expense has a correction history. You can edit it, not delete it.',
  isCorrection: 'This expense is a correction of another one. Manage it from the correction.',
  finalReport: 'This expense is in a final period report. Manage the report first.',
  reimbursed: 'This expense was already refunded to the worker. Change the refund first.',
  sharedReceipt: 'This receipt is shared across crew shifts. Manage the receipt first.',
  linkedRequest: 'This expense is linked to a time and meal draft. Withdraw it first.',
  notClassified: 'Classify this expense before marking it as invoiced outside.',
  financialHistory: 'This expense has financial history. Use a financial correction.',
  supplierRecovery: 'This expense is recharged to a supplier. Manage that invoice first.',
  alreadyExternal: 'This expense is already marked as invoiced outside the system.',
  alreadyNonBillable: 'This expense is already not charged to the client.',
  notExternal: 'This expense is not marked as invoiced outside the system.',
  ownerOnly: 'Owner administration required',
  nothingChanged: 'Nothing changed',
  amount: 'Enter an amount greater than 0',
  quantityAmount:
    'This expense is a quantity x unit amount. Change the quantity or the unit amount, or clear both for a plain amount.',
  quantityPair: 'Expense amount must equal quantity x unit amount',
  extraItem: 'Choose an Extras item of this person on this project',
  classifyMissing: 'Expense classification is not available here',
} as const;

const LIVE_INVOICE_EXCLUDED = new Set(['void', 'cancelled', 'superseded']);
const BATCH_OPERATIONS: ReadonlyArray<OwnerExpenseBatchOperation> = [
  'classify',
  'mark_external',
  'revert_external',
  'delete',
  'reopen',
  'edit',
];
const BATCH_LIMITS: Readonly<Record<OwnerExpenseBatchOperation, number>> = {
  classify: 50,
  mark_external: 200,
  revert_external: 200,
  delete: 50,
  reopen: 50,
  edit: 50,
};
const EDITABLE_STATES = ['draft', 'submitted', 'needs_changes', 'approved'];
const CHUNK = 400;
const STATUS_MANY_LIMIT = 200;
const CLASSIFIED = ['classified', 'legacy_classified'];
const enc = encodeURIComponent;
const marks = (count: number) => Array.from({ length: count }, () => '?').join(',');

function chunks<T>(values: ReadonlyArray<T>): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < values.length; index += CHUNK)
    out.push(values.slice(index, index + CHUNK));
  return out;
}

function cleanReason(value: string): string {
  const reason = String(value ?? '').trim();
  if (reason.length > 2000)
    throw new ValidationError('The note must be 2000 characters or fewer');
  return reason;
}

function block(
  code: OwnerExpenseBlockCode,
  message: string,
  invoice: OwnerExpenseInvoiceRef | null = null,
): OwnerExpenseBlock {
  return { code, message, invoice, fix: null };
}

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

function billable(row: { billing_treatment: string }): boolean {
  return (
    String(row.billing_treatment).startsWith('reimbursable') ||
    row.billing_treatment === 'allowance_per_diem'
  );
}

function cleanChange(change: unknown): OwnerExpenseBatchChange {
  if (!change || typeof change !== 'object' || Array.isArray(change))
    throw new ValidationError('Choose one change for the selected expenses');
  const keys = Object.keys(change);
  if (keys.length !== 1) throw new ValidationError('Choose one change for the selected expenses');
  const value = (change as Record<string, unknown>)[keys[0]!];
  if (keys[0] === 'category') {
    const category = typeof value === 'string' ? value.trim() : '';
    if (!category || category.length > 80) throw new ValidationError('Choose a valid category');
    return { category };
  }
  if (keys[0] === 'clientTreatment') {
    if (value !== 'reimbursable' && value !== 'non_billable')
      throw new ValidationError('Choose whether the client is charged');
    return { clientTreatment: value };
  }
  throw new ValidationError('Choose one change for the selected expenses');
}

export class OwnerExpenseControls {
  private readonly sqlite: DatabaseSync;
  private readonly records: OwnerRecordManagement;
  private readonly deps: OwnerExpenseControlsDeps;
  constructor(sqlite: DatabaseSync, deps: OwnerExpenseControlsDeps = {}) {
    this.sqlite = sqlite;
    this.records = new OwnerRecordManagement(sqlite);
    this.deps = deps;
  }

  /**
   * An expense on a day the person's assignment does not cover: refused with `no_assignment`
   * unless the Owner chose "Extend the assignment" (same transaction as the change).
   */
  private coverAssignment(
    principal: Principal,
    row: ExpenseRow,
    spentOn: string,
    ensure: boolean,
  ): void {
    if (assignmentCovers(this.sqlite, row.project_id, row.worker_id, spentOn)) return;
    if (!ensure)
      throw new OwnerExpenseBlockedError({
        ...block('no_assignment', NO_ASSIGNMENT_MESSAGE),
        fix: { action: 'extend_assignment', href: null },
        assignment: assignmentNeed(this.sqlite, row.project_id, row.worker_id, spentOn),
      });
    if (!this.deps.ensureAssignment) throw new ConflictError(NO_ASSIGNMENT_EXTENSION);
    this.deps.ensureAssignment(principal, {
      projectId: row.project_id,
      workerId: row.worker_id,
      date: spentOn,
      reason: 'Owner changed an expense to a day outside the assignment',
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

  /** R5: "invoiced outside the system" and its undo stay owner and plain finance. */
  private assertCanMarkInvoicedOutside(principal: Principal): void {
    this.assertOwnerOrFinance(principal);
    assertNotBackOffice(this.sqlite, principal, AccessDeniedError);
  }

  /**
   * R5: the back office's verbs on one expense. Never invoiced outside, its undo, edit and
   * approve, delete or reopen; edit with the owner's blocks (the server decides proposal or
   * direct change from the live switch, see BackOfficeChanges).
   */
  private backOfficeBlocks(
    blocks: Record<string, OwnerExpenseBlock | null>,
    row: ExpenseRow,
    facts: Facts,
  ): void {
    const cannot = block('owner_only', BACK_OFFICE_CANNOT);
    for (const operation of Object.keys(blocks))
      if (operation !== 'edit') blocks[operation] = cannot;
    if ('edit' in blocks)
      blocks.edit = this.finish(this.editBlock(row, facts, false), row, facts, false);
  }

  private row(id: string): ExpenseRow {
    const row = this.sqlite.prepare(`SELECT * FROM ${currentExpenseSql(this.sqlite)} WHERE id=?`).get(id) as
      | ExpenseRow
      | undefined;
    if (!row) throw new ValidationError(MESSAGES.notFound);
    return row;
  }

  private rows(
    ids: ReadonlyArray<string>,
  ): Map<string, ExpenseRow & { worker_name: string | null }> {
    const out = new Map<string, ExpenseRow & { worker_name: string | null }>();
    for (const chunk of chunks(ids))
      for (const row of this.sqlite
        .prepare(
          `SELECT e.*,u.name worker_name FROM ${currentExpenseSql(this.sqlite)} e LEFT JOIN user u ON u.id=e.worker_id
            WHERE e.id IN (${marks(chunk.length)})`,
        )
        .all(...chunk) as Array<ExpenseRow & { worker_name: string | null }>)
        out.set(row.id, row);
    return out;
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

  private lastEvents(ids: ReadonlyArray<string>): Map<string, MarkEvent> {
    const out = new Map<string, MarkEvent>();
    for (const chunk of chunks(ids))
      for (const event of this.sqlite
        .prepare(
          `SELECT entity_id,action,reason,metadata_json,occurred_at,actor_name FROM (
             SELECT e.entity_id,e.action,e.reason,e.metadata_json,e.occurred_at,u.name actor_name,
                    ROW_NUMBER() OVER (PARTITION BY e.entity_id ORDER BY e.occurred_at DESC, e.rowid DESC) position
               FROM audit_event e LEFT JOIN user u ON u.id=e.actor_id
              WHERE e.entity_type='expense' AND e.entity_id IN (${marks(chunk.length)})
                AND e.action IN ('expense.external_invoice_mark','expense.external_invoice_revert')
           ) WHERE position=1`,
        )
        .all(...chunk) as Array<{
        entity_id: string;
        action: string;
        reason: string | null;
        metadata_json: string | null;
        occurred_at: string;
        actor_name: string | null;
      }>)
        out.set(event.entity_id, {
          action: event.action,
          reason: event.reason,
          metadata: parseMetadata(event.metadata_json),
          occurredAt: event.occurred_at,
          actorName: event.actor_name,
        });
    return out;
  }

  private facts(rows: ReadonlyArray<ExpenseRow>): Map<string, Facts> {
    const ids = rows.map((row) => row.id);
    const holders = draftHolders(this.sqlite, 'expense', ids);
    const sources = new Map<string, OwnerExpenseInvoiceRef>();
    for (const chunk of chunks(ids))
      for (const item of this.sqlite
        .prepare(
          `SELECT source.source_id,invoice.id,invoice.invoice_number,invoice.state
             FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
            WHERE source.source_type='expense' AND source.source_id IN (${marks(chunk.length)})`,
        )
        .all(...chunk) as Array<{
        source_id: string;
        id: string;
        invoice_number: string | null;
        state: string;
      }>) {
        const current = sources.get(item.source_id);
        if (current && !LIVE_INVOICE_EXCLUDED.has(current.state)) continue;
        sources.set(item.source_id, {
          id: item.id,
          number: item.invoice_number ?? '',
          state: item.state,
        });
      }
    const rowInvoices = this.idMap(
      (placeholders) => `SELECT id,invoice_number,state FROM invoice WHERE id IN (${placeholders})`,
      [...new Set(rows.map((row) => row.invoice_id).filter((id): id is string => Boolean(id)))],
    );
    const openCorrections = this.idMap(
      (placeholders) =>
        `SELECT link.original_id id,link.correction_id FROM record_correction_link link
           JOIN expense correction ON correction.id=link.correction_id
          WHERE link.record_type='expense' AND link.original_id IN (${placeholders})
            AND correction.approval_state NOT IN ('rejected','void')`,
      ids,
    );
    const history = this.idMap(
      (placeholders) =>
        `SELECT original_id id FROM record_correction_link WHERE record_type='expense' AND original_id IN (${placeholders})
         UNION SELECT correction_id id FROM record_correction_link WHERE record_type='expense' AND correction_id IN (${placeholders})`,
      ids,
    );
    const corrections = this.idMap(
      (placeholders) =>
        `SELECT correction_id id FROM record_correction_link WHERE record_type='expense' AND correction_id IN (${placeholders})`,
      ids,
    );
    const finalReports = this.idMap(
      (placeholders) =>
        `SELECT rs.source_id id,pr.id report_id FROM report_source rs JOIN period_report pr ON pr.id=rs.report_id
          WHERE rs.source_type='expense' AND rs.source_id IN (${placeholders}) AND pr.state='final'
          ORDER BY pr.period_end DESC,pr.id`,
      ids,
    );
    const classified = this.idMap(
      (placeholders) =>
        `SELECT expense_id id FROM expense_classification_series WHERE expense_id IN (${placeholders})`,
      ids,
    );
    const returns = this.idMap(
      (placeholders) => `SELECT entity_id id FROM audit_event WHERE entity_type='expense'
        AND action='expense.owner_edit' AND entity_id IN (${placeholders})
        AND json_extract(details_json,'$.kind')='returned_reimbursement'`,
      ids,
    );
    const principalSeries = this.idMap(
      (placeholders) =>
        `SELECT expense_id id FROM reimbursement_principal_series WHERE expense_id IN (${placeholders})`,
      ids,
    );
    const directCost = this.idMap(
      (placeholders) =>
        `SELECT source_id id FROM direct_cost_series WHERE source_id IN (${placeholders})`,
      ids,
    );
    const shared = this.idMap(
      (placeholders) =>
        `SELECT expense_id id FROM crew_shared_expense_allocation_group WHERE expense_id IN (${placeholders})`,
      ids,
    );
    const linked = this.idMap(
      (placeholders) =>
        `SELECT expense_id id,time_entry_id FROM operational_time_expense_request WHERE expense_id IN (${placeholders})`,
      ids,
    );
    const recovered = this.idMap(
      (placeholders) =>
        `SELECT r.expense_id id FROM supplier_expense_recovery r JOIN invoice i ON i.id=r.invoice_id
          WHERE r.expense_id IN (${placeholders}) AND i.state NOT IN ('void','cancelled','superseded')`,
      ids,
    );
    const events = this.lastEvents(ids);
    const out = new Map<string, Facts>();
    for (const row of rows) {
      const rowInvoice = row.invoice_id ? rowInvoices.get(row.invoice_id) : undefined;
      out.set(row.id, {
        sourceInvoice: sources.get(row.id) ?? null,
        rowInvoice: rowInvoice
          ? {
              id: rowInvoice.id!,
              number: rowInvoice.invoice_number ?? '',
              state: rowInvoice.state!,
            }
          : null,
        holder: holders.get(row.id) ?? null,
        openCorrectionId: openCorrections.get(row.id)?.correction_id ?? null,
        isCorrection: corrections.has(row.id),
        correctionHistory: history.has(row.id),
        finalReportId: finalReports.get(row.id)?.report_id ?? null,
        reimbursed:
          Boolean(row.reimbursed_at) ||
          ['paid', 'reimbursed'].includes(String(row.reimbursement_state)) ||
          principalSeries.has(row.id),
        classificationHistory: classified.has(row.id),
        returnedPayment: returns.has(row.id),
        returnable:
          row.reimbursement_state === 'reimbursed' &&
          Boolean(row.reimbursed_at && row.reimbursement_reference) &&
          Number(row.reimbursement_amount_minor) > 0 &&
          !principalSeries.has(row.id),
        financialHistory: directCost.has(row.id),
        sharedReceipt: shared.has(row.id),
        linkedRequestTimeId: linked.has(row.id)
          ? String(linked.get(row.id)?.time_entry_id ?? '') || null
          : null,
        supplierRecovery: recovered.has(row.id),
        lastEvent: events.get(row.id) ?? null,
      });
    }
    return out;
  }

  private factsOf(row: ExpenseRow): Facts {
    return this.facts([row]).get(row.id)!;
  }

  private fixFor(
    found: OwnerExpenseBlock,
    row: ExpenseRow | undefined,
    facts: Facts | undefined,
    isOwner: boolean,
  ): OwnerExpenseFix | null {
    const invoiceHref = found.invoice ? `/app/billing/invoices/${enc(found.invoice.id)}` : null;
    switch (found.code) {
      case 'stale':
        return { action: 'reload', href: null };
      case 'on_draft_invoice':
        return facts?.holder?.releasable
          ? { action: 'release_draft', href: invoiceHref }
          : invoiceHref
            ? { action: 'open_invoice', href: invoiceHref }
            : null;
      case 'on_invoice':
      case 'on_approved_invoice':
      case 'locked':
        return invoiceHref ? { action: 'open_invoice', href: invoiceHref } : null;
      case 'final_report':
        return facts?.finalReportId
          ? { action: 'open_report', href: `/app/reports/period/${enc(facts.finalReportId)}` }
          : null;
      case 'correction_open':
        return facts?.openCorrectionId
          ? { action: 'open_correction', href: `/app/expenses/${enc(facts.openCorrectionId)}` }
          : null;
      case 'correction_history':
        return isOwner && row
          ? { action: 'edit_instead', href: `/app/expenses/${enc(row.id)}` }
          : null;
      case 'reimbursed':
        return row
          ? {
              action: 'open_refund',
              href:
                isOwner && facts?.returnable
                  ? `/app/expenses/${enc(row.id)}#expense-reimbursement-return`
                  : `/app/finance/cash?project=${enc(row.project_id)}`,
            }
          : null;
      case 'shared_receipt':
        return row ? { action: 'open_receipt', href: `/app/expenses/${enc(row.id)}` } : null;
      case 'linked_request':
        return facts?.linkedRequestTimeId
          ? { action: 'open_request', href: `/app/time/${enc(facts.linkedRequestTimeId)}` }
          : null;
      case 'no_assignment':
        return isOwner ? { action: 'extend_assignment', href: null } : null;
      default:
        return null;
    }
  }

  private finish(
    found: OwnerExpenseBlock | null,
    row: ExpenseRow | undefined,
    facts: Facts | undefined,
    isOwner: boolean,
  ): OwnerExpenseBlock | null {
    return found ? { ...found, fix: this.fixFor(found, row, facts, isOwner) } : null;
  }

  private blockedError(
    found: OwnerExpenseBlock,
    row: ExpenseRow | undefined,
    facts: Facts | undefined,
    principal: Principal,
  ): OwnerExpenseBlockedError {
    return new OwnerExpenseBlockedError(
      this.finish(found, row, facts, principal.role === 'owner_admin')!,
    );
  }

  private staleError(): OwnerExpenseBlockedError {
    return new OwnerExpenseBlockedError({
      ...block('stale', MESSAGES.stale),
      fix: { action: 'reload', href: null },
    });
  }

  private externalMark(row: ExpenseRow, facts: Facts): OwnerExpenseExternalMark | null {
    const event = facts.lastEvent;
    if (!event || event.action !== 'expense.external_invoice_mark') return null;
    if (billable(row) || !['approved', 'locked'].includes(row.approval_state)) return null;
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

  private live(facts: Facts): OwnerExpenseInvoiceRef | null {
    return facts.sourceInvoice && !LIVE_INVOICE_EXCLUDED.has(facts.sourceInvoice.state)
      ? facts.sourceInvoice
      : null;
  }

  private invoiceBlock(row: ExpenseRow, facts: Facts, releaseDraft: boolean) {
    if (row.invoice_id) {
      const invoice = facts.rowInvoice ?? this.live(facts);
      return block(
        invoice?.state === 'approved' ? 'on_approved_invoice' : 'on_invoice',
        MESSAGES.onInvoice,
        invoice,
      );
    }
    const live = this.live(facts);
    const locked = Boolean(row.billing_lock_id || row.billing_state !== 'unlocked');
    if (live) {
      if (live.state === 'draft') {
        if (facts.holder?.releasable) {
          if (releaseDraft) return null;
          return block('on_draft_invoice', locked ? MESSAGES.locked : MESSAGES.onInvoice, {
            ...live, number: live.number || facts.holder.label,
          });
        }
        return block('locked', MESSAGES.locked, live);
      }
      return block(
        live.state === 'approved' ? 'on_approved_invoice' : 'on_invoice',
        MESSAGES.onInvoice,
        live,
      );
    }
    if (locked) return block('locked', MESSAGES.locked);
    if (facts.supplierRecovery) return block('record_blocked', MESSAGES.supplierRecovery);
    return null;
  }

  private canCorrectLinked(row: ExpenseRow, facts: Facts): boolean {
    const invoice = facts.rowInvoice ?? this.live(facts);
    if (invoice && !['issued','sent','partially_paid','paid','overdue','credited','partially_credited'].includes(invoice.state)) return false;
    if (row.approval_state === 'void' || facts.openCorrectionId || facts.isCorrection || facts.linkedRequestTimeId ||
      facts.supplierRecovery || facts.sharedReceipt || facts.finalReportId || facts.holder?.state === 'draft') return false;
    return Boolean(invoice || facts.reimbursed || originalReceiptRevision(this.sqlite,row.id));
  }

  private appendSourceCorrection(principal:Principal,row:ExpenseRow,after:ReceiptSnapshot,reason:string) {
    if (JSON.stringify(after)!==JSON.stringify(redactAuditDetails(after)))
      throw new ValidationError('Remove credentials from the receipt text before saving.');
    const revisionCount=(originalReceiptRevision(this.sqlite,row.id)?.revisionCount ?? 0)+1;
    recordAuditEvent(this.sqlite,principal,'expense.owner_edit','expense',row.id,{
      kind:'linked_receipt_revision',projectId:row.project_id,workerId:row.worker_id,reason,
      revisionCount,before:receiptSnapshot(row),after
    });
  }

  private editBlock(row: ExpenseRow, facts: Facts, releaseDraft: boolean) {
    if (row.approval_state === 'void') return block('void_entry', MESSAGES.voidEntry);
    const invoice = this.invoiceBlock(row, facts, releaseDraft);
    if (invoice) return invoice;
    if (!EDITABLE_STATES.includes(row.approval_state))
      return block('not_editable', MESSAGES.notEditable);
    if (facts.isCorrection) return block('record_blocked', MESSAGES.isCorrection);
    if (facts.openCorrectionId) return block('correction_open', MESSAGES.correctionOpen);
    if (facts.finalReportId) return block('final_report', MESSAGES.finalReport);
    if (facts.reimbursed) return block('reimbursed', MESSAGES.reimbursed);
    if (facts.linkedRequestTimeId !== null || this.linked(row.id))
      return block('linked_request', MESSAGES.linkedRequest);
    return null;
  }

  private linked(id: string): boolean {
    return Boolean(
      this.sqlite
        .prepare('SELECT 1 FROM operational_time_expense_request WHERE expense_id=? LIMIT 1')
        .get(id),
    );
  }

  private manageBlock(
    row: ExpenseRow,
    facts: Facts,
    operation: 'delete' | 'reopen',
    releaseDraft: boolean,
  ) {
    if (row.approval_state === 'void') return block('void_entry', MESSAGES.voidEntry);
    if (operation === 'reopen' && row.approval_state === 'draft')
      return block('already_draft', MESSAGES.alreadyDraft);
    const invoice = this.invoiceBlock(row, facts, releaseDraft);
    if (invoice) return invoice;
    if (facts.correctionHistory) return block('correction_history', MESSAGES.correctionHistory);
    if (facts.finalReportId) return block('final_report', MESSAGES.finalReport);
    if (facts.reimbursed) return block('reimbursed', MESSAGES.reimbursed);
    if (facts.financialHistory) return block('record_blocked', MESSAGES.financialHistory);
    if (facts.linkedRequestTimeId !== null || this.linked(row.id))
      return block('linked_request', MESSAGES.linkedRequest);
    if (operation === 'delete' && facts.sharedReceipt)
      return block('shared_receipt', MESSAGES.sharedReceipt);
    return null;
  }

  private markBlock(row: ExpenseRow, facts: Facts, releaseDraft: boolean) {
    if (row.approval_state !== 'approved') return block('not_approved', MESSAGES.notApproved);
    const invoice = this.invoiceBlock(row, facts, releaseDraft);
    if (invoice) return invoice;
    if (facts.openCorrectionId) return block('correction_open', MESSAGES.correctionOpen);
    if (!CLASSIFIED.includes(row.commercial_classification_state))
      return block('not_classified', MESSAGES.notClassified);
    if (!billable(row))
      return this.externalMark(row, facts)
        ? block('already_external', MESSAGES.alreadyExternal)
        : block('already_non_billable', MESSAGES.alreadyNonBillable);
    return null;
  }

  private revertBlock(row: ExpenseRow, facts: Facts) {
    if (!this.externalMark(row, facts)) return block('not_external', MESSAGES.notExternal);
    if (row.approval_state !== 'approved') return block('not_approved', MESSAGES.notApproved);
    const invoice = this.invoiceBlock(row, facts, false);
    if (invoice) return invoice;
    if (facts.openCorrectionId) return block('correction_open', MESSAGES.correctionOpen);
    return null;
  }

  private operationBlock(
    operation: OwnerExpenseOperation,
    row: ExpenseRow,
    facts: Facts,
    isOwner: boolean,
    releaseDraft = false,
  ): OwnerExpenseBlock | null {
    if (operation === 'mark_external') return this.markBlock(row, facts, releaseDraft);
    if (operation === 'revert_external') return this.revertBlock(row, facts);
    if (operation === 'classify') {
      if (row.approval_state !== 'approved') return block('not_approved', MESSAGES.notApproved);
      if (this.externalMark(row, facts)) return block('already_external', MESSAGES.alreadyExternal);
      const blocked = this.editBlock(row, facts, false);
      return blocked?.code === 'reimbursed' ? null : blocked;
    }
    if (!isOwner) return block('owner_only', MESSAGES.ownerOnly);
    if ((operation === 'edit' || operation === 'delete') && this.canCorrectLinked(row,facts)) return null;
    if (operation === 'edit') return this.editBlock(row, facts, releaseDraft);
    if (operation === 'edit_and_approve')
      return row.approval_state === 'submitted'
        ? this.editBlock(row, facts, false)
        : row.approval_state === 'void'
          ? block('void_entry', MESSAGES.voidEntry)
          : block('not_waiting', MESSAGES.notWaiting);
    return this.manageBlock(row, facts, operation, releaseDraft);
  }

  private draftInvoiceOf(facts: Facts): OwnerExpenseDraftInvoice | null {
    const holder = facts.holder;
    if (!holder || holder.state !== 'draft') return null;
    return { invoiceId: holder.invoiceId, label: holder.label, releasable: holder.releasable };
  }

  status(principal: Principal, expenseId: string): OwnerExpenseControlStatus {
    this.assertOwnerOrFinance(principal);
    const row = this.row(expenseId);
    const facts = this.factsOf(row);
    const isOwner = principal.role === 'owner_admin';
    const operations: OwnerExpenseOperation[] = [...BATCH_OPERATIONS, 'edit_and_approve'];
    const blocks = Object.fromEntries(
      operations.map((operation) => [
        operation,
        this.finish(this.operationBlock(operation, row, facts, isOwner), row, facts, isOwner),
      ]),
    ) as Record<OwnerExpenseOperation, OwnerExpenseBlock | null>;
    const backOffice = isBackOfficeUser(this.sqlite, principal);
    if (backOffice) this.backOfficeBlocks(blocks, row, facts);
    const externalInvoice = this.externalMark(row, facts);
    const incomeAvailable = hasExternalIncomeSchema(this.sqlite);
    const project = this.sqlite
      .prepare('SELECT currency FROM project WHERE id=?')
      .get(row.project_id) as { currency: string } | undefined;
    const original = isOwner ? originalReceiptRevision(this.sqlite,row.id) : null;
    return {
      financialCorrection: isOwner && this.canCorrectLinked(row,facts),
      ...(isOwner && this.canCorrectLinked(row,facts) ? {workerEntitlement:workerEntitlementForEdit(this.sqlite,row.id)} : {}),
      sourceCorrection: original ? {...original, removed:row.approval_state==='void'} : null,
      version: row.version,
      ...(isOwner ? {clientChargeCorrections: listReceiptClientCorrections(this.sqlite, principal, row.id)} : {}),
      ...(backOffice ? {} : {decisions: expenseDecisionFacts(row)}),
      classificationState: row.commercial_classification_state,
      approvalState: row.approval_state,
      amountMinor: Number(row.amount_minor),
      currency: row.currency,
      externalInvoice,
      externalIncome:
        externalInvoice && incomeAvailable
          ? (readExternalIncome(this.sqlite, 'expense', [row.id]).get(row.id) ?? null)
          : null,
      externalIncomeAvailable: incomeAvailable,
      canEditExternalIncome: incomeAvailable && !backOffice && Boolean(externalInvoice),
      projectCurrency: project?.currency ?? row.currency,
      deleteVoids: facts.classificationHistory || facts.returnedPayment || this.canCorrectLinked(row,facts),
      ...(isOwner && facts.returnable
        ? {
            returnableReimbursement: {
              amountMinor: String(row.reimbursement_amount_minor),
              currency: String(this.sqlite.prepare('SELECT currency FROM expense WHERE id=?').get(row.id)!.currency),
              paidOn: String(row.reimbursed_at).slice(0, 10),
            },
          }
        : {}),
      blocks,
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

  statusMany(
    principal: Principal,
    ids: ReadonlyArray<string>,
  ): Map<string, OwnerExpenseListStatus> {
    this.assertOwnerOrFinance(principal);
    const unique = [...new Set(ids.map(String))];
    if (unique.length > STATUS_MANY_LIMIT) throw new ValidationError('Choose up to 200 expenses');
    const out = new Map<string, OwnerExpenseListStatus>();
    if (!unique.length) return out;
    const rows = this.rows(unique);
    const facts = this.facts([...rows.values()]);
    const isOwner = principal.role === 'owner_admin';
    const backOffice = isBackOfficeUser(this.sqlite, principal);
    for (const id of unique) {
      const row = rows.get(id);
      if (!row) continue;
      const rowFacts = facts.get(id)!;
      const external = this.externalMark(row, rowFacts);
      const ops = Object.fromEntries(
        BATCH_OPERATIONS.map((operation) => [
          operation,
          this.finish(
            this.operationBlock(operation, row, rowFacts, isOwner),
            row,
            rowFacts,
            isOwner,
          ),
        ]),
      ) as Record<OwnerExpenseBatchOperation, OwnerExpenseBlock | null>;
      // Batch edits stay with the owner: the back office edits one expense at a time.
      if (backOffice)
        for (const operation of BATCH_OPERATIONS)
          ops[operation] = block('owner_only', BACK_OFFICE_CANNOT);
      out.set(id, {
        id,
        version: row.version,
        amountMinor: Number(row.amount_minor),
        currency: row.currency,
        spentOn: row.spent_on,
        workerId: row.worker_id,
        projectId: row.project_id,
        approvalState: row.approval_state,
        external: external ? { reference: external.reference } : null,
        draftInvoice: this.draftInvoiceOf(rowFacts),
        ops,
      });
    }
    return out;
  }

  private batchAudit(principal: Principal, extra?: ApplyExtra): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (extra?.releasedFrom?.length) out.releasedFrom = extra.releasedFrom;
    if (!extra?.batch) return out;
    return {
      ...out,
      batch: { ...extra.batch },
      correlationId: principal.correlationId ?? extra.batch.batchId,
    };
  }

  private confirmDraft(input: { releaseDraft?: boolean; draftInvoiceId?: string }, facts: Facts): boolean {
    if (!input.releaseDraft) return false;
    if (!input.draftInvoiceId || facts.holder?.invoiceId !== input.draftInvoiceId) throw this.staleError();
    return true;
  }

  private release(
    principal: Principal,
    row: ExpenseRow,
    facts: Facts,
    releaseDraft: boolean,
    cause: DraftReleaseCause,
    reason: string,
  ): { row: ExpenseRow; facts: Facts; released: DraftReleaseResult[] } {
    if (!releaseDraft || !facts.holder?.releasable || row.invoice_id)
      return { row, facts, released: [] };
    const released = releaseFromDraftInvoices(this.sqlite, principal, {
      sourceType: 'expense',
      sourceIds: [row.id],
      cause,
      reason,
    });
    const fresh = this.row(row.id);
    return { row: fresh, facts: this.factsOf(fresh), released };
  }

  private applyClassification(
    principal: Principal,
    row: ExpenseRow,
    decision: { chargeClient?: boolean; reimburseWorker?: boolean },
    reason: string,
  ) {
    const facts = readExpenseQuantityFacts(this.sqlite, row.id);
    if (!facts) throw new ConflictError(MESSAGES.notFound);
    const cover = claimCoverFor(this.sqlite, facts);
    if (decision.chargeClient && (row.who_paid === 'client' || cover.client))
      throw new ConflictError('The client already covers this expense');
    if (decision.reimburseWorker && cover.worker && claimCoverChoice(this.sqlite, row.id) !== 'claim')
      throw new ConflictError('Choose the claim or the per diem for this worker before reimbursing the expense');
    const plan = !CLASSIFIED.includes(row.commercial_classification_state)
      ? policyClassificationPlan(this.sqlite, row.id).plan
      : null;
    const previousClient = (plan?.clientTreatment ?? row.client_treatment) as ExpenseCommercialClassificationInput['clientTreatment'];
    const previousBilling = (plan?.billingTreatment ?? row.billing_treatment) as ExpenseCommercialClassificationInput['billingTreatment'];
    const clientTreatment = decision.chargeClient === undefined ? previousClient
      : decision.chargeClient ? 'reimbursable' : 'non_billable';
    const pricing = clientTreatment === 'reimbursable' ? clientUnitPricingFor(this.sqlite, facts) : null;
    const priorConversion = facts.project_currency !== row.currency && row.project_currency_amount_minor != null
      ? { projectCurrencyAmountMinor: Number(row.project_currency_amount_minor), rate: null, rateBps: row.fx_rate_bps == null ? null : Number(row.fx_rate_bps) }
      : null;
    const billingTreatment = decision.chargeClient === undefined ? previousBilling
      : !decision.chargeClient ? 'internal_non_billable' : pricing ? 'allowance_per_diem'
      : previousBilling === 'reimbursable_plus_markup' ? previousBilling : 'reimbursable_at_cost';
    return this.classify(principal, {
      expenseId: row.id,
      expectedVersion: row.version,
      clientTreatment,
      billingTreatment,
      markupBps: billingTreatment === 'reimbursable_plus_markup' ? (plan?.markupBps ?? Number(row.markup_bps)) : 0,
      taxBps: this.currentTaxBps(row.id, Number(row.tax_amount_minor ?? 0)),
      reason,
      idempotencyKey: `expense-decisions:${row.id}:${row.version}`,
      overrideExpensePolicy: true,
      receiptDecision: true,
      keepClientAmounts: decision.chargeClient === undefined && CLASSIFIED.includes(row.commercial_classification_state),
      reimburseWorker: decision.reimburseWorker,
      conversion: priorConversion,
      ...(pricing ? { clientUnitPricing: { assignmentExtraItemId: pricing.assignmentExtraItemId, quantity: pricing.quantity, unitMinor: Number(pricing.unitMinor) } } : {}),
    });
  }

  private classify(principal: Principal, input: ExpenseCommercialClassificationInput) {
    if (!this.deps.classify) throw new ConflictError(MESSAGES.classifyMissing);
    return this.deps.classify(principal, input);
  }

  /** The tax rate of the current classification revision (0 for legacy classifications). */
  private currentTaxBps(expenseId: string, existingTaxMinor = 0): number {
    const row = this.sqlite
      .prepare(
        `SELECT r.tax_bps FROM expense_classification_series s
           JOIN expense_classification_revision r ON r.id=s.tail_revision_id WHERE s.expense_id=?`,
      )
      .get(expenseId) as { tax_bps: number } | undefined;
    if (!row && existingTaxMinor !== 0) throw new ValidationError('Review the existing expense tax classification in Finance first.');
    return Number(row?.tax_bps ?? 0);
  }

  markInvoicedExternally(
    principal: Principal,
    input: {
      expenseId: string;
      version: number;
      reason: string;
      reference?: string | null;
      releaseDraft?: boolean;
      draftInvoiceId?: string;
      /** Optional: what the client was invoiced outside for this expense (income in Money). */
      income?: ExternalIncomeInput | null;
    },
    extra?: ApplyExtra,
  ): { id: string; version: number; releasedDrafts?: DraftReleaseResult[] } {
    return runImmediateTransaction(this.sqlite, 'owner-expense-controls', () => {
      this.assertCanMarkInvoicedOutside(principal);
      const reason = cleanReason(input.reason);
      const reference = String(input.reference ?? '').trim();
      if (reference.length > 200)
        throw new ValidationError('The external invoice reference can have up to 200 characters');
      const income = input.income
        ? cleanExternalIncome({ ...input.income, reference: input.income.reference ?? reference })
        : null;
      if (income && !hasExternalIncomeSchema(this.sqlite))
        throw new ConflictError(EXTERNAL_INCOME_SCHEMA_MISSING_MESSAGE);
      let row = this.row(input.expenseId);
      if (row.version !== input.version) throw this.staleError();
      let facts = this.factsOf(row);
      const releaseDraft = this.confirmDraft(input, facts);
      const blocked = this.markBlock(row, facts, releaseDraft);
      if (blocked) throw this.blockedError(blocked, row, facts, principal);
      const release = this.release(principal, row, facts, releaseDraft, 'mark_external', reason);
      ({ row, facts } = release);
      const before = {
        clientTreatment: row.client_treatment,
        billingTreatment: row.billing_treatment,
        markupBps: Number(row.markup_bps ?? 0),
        taxBps: this.currentTaxBps(row.id),
        version: row.version,
      };
      this.classify(principal, {
        expenseId: row.id,
        expectedVersion: row.version,
        clientTreatment: 'non_billable',
        billingTreatment: 'internal_non_billable',
        markupBps: 0,
        taxBps: before.taxBps,
        reason: `Invoiced outside the system: ${reason}`.slice(0, 2000),
        idempotencyKey: `owner-expense-mark:${row.id}:${row.version}`,
        overrideExpensePolicy: true,
      });
      const after = this.row(row.id);
      const releasedFrom = [
        ...(extra?.releasedFrom ?? []),
        ...release.released.map((draft) => draft.invoiceId),
      ];
      recordAuditEvent(this.sqlite, principal, 'expense.external_invoice_mark', 'expense', row.id, {
        projectId: row.project_id,
        workerId: row.worker_id,
        spentOn: row.spent_on,
        amountMinor: Number(row.amount_minor),
        currency: row.currency,
        reason,
        reference: reference || null,
        actorRole: principal.role,
        before,
        after: {
          clientTreatment: 'non_billable',
          billingTreatment: 'internal_non_billable',
          version: after.version,
        },
        ...this.batchAudit(principal, { ...(extra ?? {}), releasedFrom }),
      });
      if (income)
        saveExternalIncome(this.sqlite, principal, 'expense', row.id, income, {
          projectId: row.project_id,
          workerId: row.worker_id,
          reason,
          expectedVersion: null,
          extra: this.batchAudit(principal, extra),
        });
      return release.released.length
        ? { id: row.id, version: after.version, releasedDrafts: release.released }
        : { id: row.id, version: after.version };
    });
  }

  revertInvoicedExternally(
    principal: Principal,
    input: { expenseId: string; version: number; reason: string },
    extra?: ApplyExtra,
  ): { id: string; version: number } {
    return runImmediateTransaction(this.sqlite, 'owner-expense-controls', () => {
      this.assertCanMarkInvoicedOutside(principal);
      const reason = cleanReason(input.reason);
      const row = this.row(input.expenseId);
      if (row.version !== input.version) throw this.staleError();
      const facts = this.factsOf(row);
      const blocked = this.revertBlock(row, facts);
      if (blocked) throw this.blockedError(blocked, row, facts, principal);
      const recorded = (facts.lastEvent?.metadata.before ?? {}) as Record<string, unknown>;
      // A mark is only made on a billable expense, so the undo restores a reimbursable one.
      const clientTreatment = 'reimbursable' as const;
      const billingTreatment =
        typeof recorded.billingTreatment === 'string' &&
        ['reimbursable_at_cost', 'reimbursable_plus_markup', 'allowance_per_diem'].includes(
          recorded.billingTreatment,
        )
          ? (recorded.billingTreatment as ExpenseCommercialClassificationInput['billingTreatment'])
          : 'reimbursable_at_cost';
      const markupBps =
        billingTreatment === 'reimbursable_plus_markup' && Number(recorded.markupBps) > 0
          ? Number(recorded.markupBps)
          : 0;
      const taxBps = Number.isSafeInteger(Number(recorded.taxBps))
        ? Number(recorded.taxBps)
        : this.currentTaxBps(row.id);
      this.classify(principal, {
        expenseId: row.id,
        expectedVersion: row.version,
        clientTreatment,
        billingTreatment,
        markupBps,
        taxBps,
        reason: `Invoiced outside undone: ${reason}`.slice(0, 2000),
        idempotencyKey: `owner-expense-revert:${row.id}:${row.version}`,
        overrideExpensePolicy: true,
      });
      const after = this.row(row.id);
      // The amount typed as invoiced outside ends with the mark.
      removeExternalIncome(this.sqlite, principal, 'expense', row.id, {
        projectId: row.project_id,
        workerId: row.worker_id,
        reason: `Invoiced outside undone: ${reason}`.slice(0, 2000),
        extra: this.batchAudit(principal, extra),
      });
      recordAuditEvent(
        this.sqlite,
        principal,
        'expense.external_invoice_revert',
        'expense',
        row.id,
        {
          projectId: row.project_id,
          workerId: row.worker_id,
          spentOn: row.spent_on,
          reason,
          actorRole: principal.role,
          before: {
            clientTreatment: row.client_treatment,
            billingTreatment: row.billing_treatment,
            version: row.version,
          },
          after: { clientTreatment, billingTreatment, markupBps, taxBps, version: after.version },
          ...this.batchAudit(principal, extra),
        },
      );
      return { id: row.id, version: after.version };
    });
  }

  /**
   * Open point 26: type, change or remove the amount the client was invoiced outside for an
   * expense marked "invoiced outside the system" (owner and plain finance). `income: null`
   * removes it. `incomeVersion` is the amount's own version (null when there is none yet).
   */
  setExternalIncome(
    principal: Principal,
    input: {
      expenseId: string;
      reason: string;
      income: ExternalIncomeInput | null;
      incomeVersion: number | null;
    },
  ): { id: string; externalIncome: ExternalIncome | null } {
    return runImmediateTransaction(this.sqlite, 'owner-expense-controls', () => {
      this.assertCanMarkInvoicedOutside(principal);
      const reason = cleanReason(input.reason);
      if (!hasExternalIncomeSchema(this.sqlite))
        throw new ConflictError(EXTERNAL_INCOME_SCHEMA_MISSING_MESSAGE);
      const row = this.row(input.expenseId);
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
        removeExternalIncome(this.sqlite, principal, 'expense', row.id, context);
        return { id: row.id, externalIncome: null };
      }
      const value = cleanExternalIncome({
        ...input.income,
        reference: input.income.reference ?? mark.reference,
      });
      return {
        id: row.id,
        externalIncome: saveExternalIncome(
          this.sqlite,
          principal,
          'expense',
          row.id,
          value,
          context,
        ),
      };
    });
  }

  /** A returned bank transfer reopens the worker's balance. Keep its outgoing and incoming cash facts. */
  recordReturnedReimbursement(
    principal: Principal,
    input: {
      expenseId: string;
      version: number;
      reason: string;
      reference: string;
      returnedOn: string;
    },
  ) {
    return runImmediateTransaction(this.sqlite, 'owner-expense-return', () => {
      this.records.assertOwner(principal);
      const reason = cleanReason(input.reason);
      const reference = input.reference.trim();
      const row = this.row(input.expenseId);
      if (row.version !== input.version) throw this.staleError();
      if (!this.factsOf(row).returnable)
        throw new ConflictError('No confirmed reimbursement available to return');
      const original=this.sqlite.prepare('SELECT currency,spent_on,version FROM expense WHERE id=?').get(row.id) as {currency:string;spent_on:string;version:number};
      const paidOn = String(row.reimbursed_at).slice(0, 10);
      const timestamp = new Date().toISOString();
      if (
        !reference ||
        reference.length > 200 ||
        !isStrictIsoCalendarDate(input.returnedOn) ||
        input.returnedOn < paidOn ||
        input.returnedOn > timestamp.slice(0, 10)
      )
        throw new ValidationError('Check the return date and bank reference');
      const changed = this.sqlite
        .prepare(
          "UPDATE expense SET reimbursement_state='pending',reimbursed_at=NULL,reimbursement_reference=NULL,updated_at=?,version=version+1 WHERE id=? AND version=? AND reimbursement_state='reimbursed'",
        )
        .run(timestamp, row.id, original.version);
      if (changed.changes !== 1) throw this.staleError();
      recordAuditEvent(this.sqlite, principal, 'expense.owner_edit', 'expense', row.id, {
        kind: 'returned_reimbursement',
        projectId: row.project_id,
        workerId: row.worker_id,
        spentOn: original.spent_on,
        currency: original.currency,
        amountMinor: String(row.reimbursement_amount_minor),
        paidOn,
        paidReference: row.reimbursement_reference,
        paidReferenceHash: createHash('sha256')
          .update(String(row.reimbursement_reference))
          .digest('hex'),
        returnedOn: input.returnedOn,
        returnReference: reference,
        reason,
        before: { reimbursementState: 'reimbursed', version: row.version },
        after: { reimbursementState: 'pending', version: row.version + 1 },
      });
      return { id: row.id, version: row.version + 1 };
    });
  }

  /** Only the owner who voided the expense in this live session can undo that exact revision. */
  undoableExpenses(principal: Principal) {
    this.records.assertOwner(principal);
    if (!principal.sessionId) return [];
    return this.sqlite
      .prepare(
        `SELECT e.id,e.version,e.spent_on spentOn,e.vendor,e.amount_minor amountMinor,e.currency,
              json_extract(a.before_json,'$.approval_state') previousState
         FROM audit_event a JOIN expense e ON e.id=a.entity_id
        WHERE a.action='expense.void' AND a.entity_type='expense' AND a.actor_id=?
          AND e.approval_state='void' AND json_extract(a.after_json,'$.version')=e.version
          AND json_extract(a.details_json,'$.ownerSessionHash')=?
        ORDER BY a.occurred_at DESC,a.rowid DESC`,
      )
      .all(
        principal.userId,
        createHash('sha256').update(principal.sessionId).digest('hex'),
      ) as Array<{
      id: string;
      version: number;
      spentOn: string;
      vendor: string | null;
      amountMinor: number;
      currency: string;
      previousState: string;
    }>;
  }

  undoDelete(principal: Principal, input: { expenseId: string; version: number; reason: string }) {
    return runImmediateTransaction(this.sqlite, 'owner-expense-undo', () => {
      const undo = this.undoableExpenses(principal).find((item) => item.id === input.expenseId);
      const reason = cleanReason(input.reason);
      if (!undo || undo.version !== input.version) throw this.staleError();
      const row = this.row(undo.id);
      if (
        !['draft', 'submitted', 'needs_changes', 'rejected', 'approved'].includes(
          undo.previousState,
        )
      )
        throw this.staleError();
      const facts = this.factsOf(row);
      const invoice = this.invoiceBlock(row, facts, false);
      if (invoice) throw this.blockedError(invoice, row, facts, principal);
      // A report or payroll could have been finalized between deletion and undo.
      const closed = this.sqlite
        .prepare(
          "SELECT id FROM period_report WHERE project_id=? AND state='final' AND period_start<=? AND period_end>=? LIMIT 1",
        )
        .get(row.project_id, row.spent_on, row.spent_on);
      if (closed)
        throw this.blockedError(
          block('final_report', MESSAGES.finalReport),
          row,
          { ...facts, finalReportId: String(closed.id) },
          principal,
        );
      if (
        facts.reimbursed ||
        facts.financialHistory ||
        facts.correctionHistory ||
        this.sqlite
          .prepare(
            "SELECT 1 FROM compensation_settlement WHERE project_id=? AND worker_id=? AND period_start<=? AND period_end>=? AND state IN ('paid','settled') LIMIT 1",
          )
          .get(row.project_id, row.worker_id, row.spent_on, row.spent_on)
      )
        throw new ConflictError('Review the financial history before restoring this expense');
      const now = new Date().toISOString();
      const changed = this.sqlite
        .prepare(
          "UPDATE expense SET approval_state=?,updated_at=?,version=version+1 WHERE id=? AND version=? AND approval_state='void'",
        )
        .run(undo.previousState, now, undo.id, input.version);
      if (changed.changes !== 1) throw this.staleError();
      this.sqlite
        .prepare(
          'INSERT INTO approval_event(id,entity_type,entity_id,from_state,to_state,actor_id,reason,occurred_at) VALUES(?,?,?,?,?,?,?,?)',
        )
        .run(
          newId(),
          'expense',
          undo.id,
          'void',
          undo.previousState,
          principal.userId,
          reason,
          now,
        );
      recordAuditEvent(this.sqlite, principal, 'expense.owner_edit', 'expense', undo.id, {
        kind: 'undo_owner_delete',
        reason,
        projectId: row.project_id,
        actorRole: principal.role,
        before: { approval_state: 'void', version: row.version },
        after: { approval_state: undo.previousState, version: row.version + 1 },
      });
      return { id: undo.id, version: row.version + 1 };
    });
  }

  /** Keep classification and returned-payment history when deleting an expense. */
  manageExpense(
    principal: Principal,
    input: {
      expenseId: string;
      version: number;
      operation: 'delete' | 'reopen';
      reason: string;
      releaseDraft?: boolean;
      draftInvoiceId?: string;
      correctedReimbursementMinor?: string;
    },
    extra?: ApplyExtra,
  ): {
    id: string;
    version: number | null;
    voided: boolean;
    releasedDrafts?: DraftReleaseResult[];
  } {
    return runImmediateTransaction(this.sqlite, 'owner-expense-controls', () => {
      this.records.assertOwner(principal);
      if (!['delete', 'reopen'].includes(input.operation))
        throw new ValidationError('Invalid management operation');
      const reason = cleanReason(input.reason);
      let row = this.row(input.expenseId);
      if (row.version !== input.version) throw this.staleError();
      let facts = this.factsOf(row);
      const releaseDraft = this.confirmDraft(input, facts);
      if (input.correctedReimbursementMinor !== undefined && (input.operation!=='delete' || !this.canCorrectLinked(row,facts)))
        throw new ValidationError('Only a financially linked expense can correct a settled reimbursement.');
      if (input.operation==='delete' && this.canCorrectLinked(row,facts)) {
        const workerAdjustment=input.correctedReimbursementMinor === undefined ? undefined :
          recordSettledExpenseEntitlementCorrection(this.sqlite,{expenseId:row.id,expectedVersion:row.version,
            correctedMinor:input.correctedReimbursementMinor,actorUserId:principal.userId,correlationId:principal.correlationId,reason});

        const after=receiptSnapshot(row);
        after.approval_state='void';
        this.appendSourceCorrection(principal,row,after,reason);
        return {id:row.id,version:row.version+1,voided:true,...(workerAdjustment ? {workerAdjustment} : {})};
      }
      const blocked = this.manageBlock(row, facts, input.operation, releaseDraft);
      if (blocked) throw this.blockedError(blocked, row, facts, principal);
      const release = this.release(principal, row, facts, releaseDraft, input.operation, reason);
      ({ row, facts } = release);
      const releasedFrom = [
        ...(extra?.releasedFrom ?? []),
        ...release.released.map((draft) => draft.invoiceId),
      ];
      const audit = this.batchAudit(principal, { ...(extra ?? {}), releasedFrom });
      const withDrafts = <T extends object>(result: T) =>
        release.released.length ? { ...result, releasedDrafts: release.released } : result;
      if (input.operation === 'delete' && (facts.classificationHistory || facts.returnedPayment)) {
        const timestamp = new Date().toISOString();
        const changed = this.sqlite
          .prepare(
            `UPDATE expense SET approval_state='void',updated_at=?,version=version+1
              WHERE id=? AND version=? AND invoice_id IS NULL AND billing_state='unlocked'
                AND billing_lock_id IS NULL AND approval_state<>'void'`,
          )
          .run(timestamp, row.id, row.version);
        if (changed.changes !== 1) throw this.staleError();
        this.sqlite
          .prepare(
            'INSERT INTO approval_event(id,entity_type,entity_id,from_state,to_state,actor_id,reason,occurred_at) VALUES(?,?,?,?,?,?,?,?)',
          )
          .run(
            newId(),
            'expense',
            row.id,
            row.approval_state,
            'void',
            principal.userId,
            reason,
            timestamp,
          );
        recordAuditEvent(this.sqlite, principal, 'expense.void', 'expense', row.id, {
          ...audit,
          projectId: row.project_id,
          before: row,
          after: { ...row, approval_state: 'void', version: row.version + 1 },
          reason,
          actorRole: principal.role,
          ownerDelete: true,
          ownerSessionHash: principal.sessionId
            ? createHash('sha256').update(principal.sessionId).digest('hex')
            : null,
        });
        return withDrafts({ id: row.id, version: row.version + 1, voided: true });
      }
      this.records.mutate(
        principal,
        {
          recordType: 'expense',
          id: row.id,
          version: row.version,
          operation: input.operation,
          reason,
        },
        { audit, allowExpenseClassificationHistory: true },
      );
      return withDrafts({
        id: row.id,
        version: input.operation === 'delete' ? null : row.version + 1,
        voided: false,
      });
    });
  }

  /** Writes the corrected fields of one expense; validation as for any expense. */
  private applyEdit(
    principal: Principal,
    row: ExpenseRow,
    facts: Facts,
    values: {
      spentOn: string;
      category: string;
      vendor: string;
      description: string;
      currency?: string;
      amountMinor?: number;
      quantity?: number | null;
      unitAmountMinor?: number | null;
      assignmentExtraItemId?: string | null;
      clientTreatment?: 'reimbursable' | 'non_billable';
  correctedReimbursementMinor?: string;
  reimburseWorker?: boolean;
    },
    reason: string,
    extra: ApplyExtra | undefined,
    auditAction:
      | 'expense.owner_edit'
      | 'expense.owner_edit_approve'
      | 'record.back_office_edit' = 'expense.owner_edit',
    allowNoChange = false,
    ensureAssignment = false,
    auditExtra: Record<string, unknown> = {},
  ): { id: string; version: number; changedFields: string[] } {
    if (!isStrictIsoCalendarDate(values.spentOn)) throw new ValidationError('Enter a valid date');
    // Plan 06 §11: a day outside the assignment has no rates or extras. Checked when the date
    // moves, and always for "Edit and approve".
    if (values.spentOn !== row.spent_on || auditAction === 'expense.owner_edit_approve')
      this.coverAssignment(principal, row, values.spentOn, ensureAssignment);
    const category = String(values.category ?? '').trim();
    if (!category || category.length > 80) throw new ValidationError('Choose a valid category');
    const vendor = String(values.vendor ?? '').trim();
    if (vendor.length > 200) throw new ValidationError('Vendor must be 200 characters or fewer');
    const description = String(values.description ?? '').trim();
    if (description.length > 5000)
      throw new ValidationError('Enter a description of up to 5000 characters');
    const currency = values.currency ?? row.currency;
    if (!isCurrency(currency)) throw new ValidationError('Choose a supported currency');
    if (currency !== row.currency && values.amountMinor === undefined && values.unitAmountMinor == null)
      throw new ValidationError('Enter the receipt amount in the selected currency');
    const amounts = this.editAmounts(row, values);
    const before = {
      spent_on: row.spent_on,
      category: row.category,
      vendor: row.vendor ?? '',
      description: row.description ?? '',
      amount_minor: Number(row.amount_minor),
      currency: row.currency,
      quantity: row.quantity == null ? null : Number(row.quantity),
      unit_amount_minor: row.unit_amount_minor == null ? null : Number(row.unit_amount_minor),
      assignment_extra_item_id: (row.assignment_extra_item_id as string | null) ?? null,
      client_treatment: row.client_treatment,
      reimbursement_override: row.reimbursement_override ?? null,
    };
    const after = {
      spent_on: values.spentOn,
      category,
      vendor,
      description,
      amount_minor: amounts.amountMinor,
      currency,
      quantity: amounts.quantity,
      unit_amount_minor: amounts.unitAmountMinor,
      assignment_extra_item_id: amounts.assignmentExtraItemId,
      client_treatment: values.clientTreatment ?? row.client_treatment,
      reimbursement_override: row.approval_state !== 'approved' && values.reimburseWorker !== undefined
        ? Number(values.reimburseWorker) : row.reimbursement_override ?? null,
    };
    const changedFields: string[] = (Object.keys(after) as Array<keyof typeof after>).filter(
      (key) => after[key] !== before[key],
    );
    if (values.reimburseWorker !== undefined && (principal.role !== 'owner_admin' || !['draft','needs_changes','submitted','approved'].includes(row.approval_state)))
      throw new ValidationError('Worker reimbursement cannot be changed here');
    if (values.reimburseWorker && row.who_paid !== 'worker') throw new ValidationError('Only worker-paid expenses can be reimbursed');
    const explicitClassification = row.approval_state === 'approved' && principal.role === 'owner_admin' &&
      (values.reimburseWorker !== undefined || (values.clientTreatment !== undefined && !CLASSIFIED.includes(row.commercial_classification_state)));
    if (explicitClassification && !changedFields.includes('client_treatment')) changedFields.push('client_treatment');
    if (values.correctedReimbursementMinor !== undefined) {
      if (auditAction !== 'expense.owner_edit' || principal.role !== 'owner_admin' || !this.canCorrectLinked(row,facts))
        throw new AccessDeniedError('Owner correction of a settled reimbursement required');
      const prior=workerEntitlementForEdit(this.sqlite,row.id);
      if (!prior) throw new ValidationError('Confirmed worker reimbursement required');
      const corrected=recordSettledExpenseEntitlementCorrection(this.sqlite,{expenseId:row.id,expectedVersion:row.version,
        correctedMinor:values.correctedReimbursementMinor,actorUserId:principal.userId,correlationId:principal.correlationId,reason});
      if (corrected.entitlementMinor!==prior.entitlementMinor) changedFields.push('worker_reimbursement_entitlement');
    }
    if (!changedFields.length && !allowNoChange) throw new ValidationError(MESSAGES.nothingChanged);
    if (!changedFields.length) {
      recordAuditEvent(this.sqlite, principal, auditAction, 'expense', row.id, {
        projectId: row.project_id,
        workerId: row.worker_id,
        reason,
        actorRole: principal.role,
        approvalState: row.approval_state,
        changedFields,
        before: { version: row.version },
        after: { version: row.version },
        ...this.batchAudit(principal, extra),
      });
      return { id: row.id, version: row.version, changedFields };
    }
    // Quantity, unit and the Extras item set the client line (quantity x client unit): a
    // change is a money change like the total.
    const moneyOrDate = changedFields.some(
      (field) =>
        field === 'currency' ||
        field === 'amount_minor' ||
        field === 'spent_on' ||
        field === 'quantity' ||
        field === 'unit_amount_minor' ||
        field === 'assignment_extra_item_id',
    );
    if (moneyOrDate && facts.sharedReceipt)
      throw this.blockedError(
        block('shared_receipt', MESSAGES.sharedReceipt),
        row,
        facts,
        principal,
      );
    if (
      after.spent_on !== before.spent_on &&
      this.sqlite
        .prepare(
          `SELECT 1 FROM period_report WHERE project_id=? AND state='final'
            AND period_start<=? AND period_end>=? LIMIT 1`,
        )
        .get(row.project_id, after.spent_on, after.spent_on)
    )
      throw this.blockedError(block('final_report', MESSAGES.finalReport), row, facts, principal);
    if (auditAction === 'expense.owner_edit' && principal.role === 'owner_admin' && this.canCorrectLinked(row,facts)) {
      if ((values.clientTreatment !== undefined && values.clientTreatment !== row.client_treatment) || values.reimburseWorker !== undefined)
        throw new ValidationError('Use a financial correction to change the client charge or worker reimbursement.');
      const snapshot=receiptSnapshot({...row,...after});
      if (snapshot.spent_on!==row.spent_on || snapshot.currency!==row.currency || snapshot.amount_minor!==Number(row.amount_minor) || snapshot.quantity!==row.quantity || snapshot.assignment_extra_item_id!==row.assignment_extra_item_id)
        recheckReceiptConversion(this.sqlite,row.id,row.project_id,snapshot);
      this.appendSourceCorrection(principal,row,snapshot,reason);
      return {id:row.id,version:row.version+1,changedFields};
    }
    const classified = CLASSIFIED.includes(row.commercial_classification_state);
    // A new amount or date makes the stored conversion and billing amounts wrong: they are
    // cleared and the expense goes back to classification and Finance review (section 9.4).
    const currencyChanged = after.currency !== before.currency;
    const resetClassification = (moneyOrDate && classified) || currencyChanged;
    const treatmentChanged = after.client_treatment !== before.client_treatment;
    // The Extras item link is a product of the classification: a reset clears it unless the
    // Owner chose the item in this edit.
    if (resetClassification && values.assignmentExtraItemId === undefined)
      after.assignment_extra_item_id = null;
    const timestamp = new Date().toISOString();
    const result = this.sqlite
      .prepare(
        `UPDATE expense SET spent_on=?,category=?,vendor=?,description=?,amount_minor=?,currency=?,
            quantity=?,unit_amount_minor=?,assignment_extra_item_id=?,reimbursement_override=?,
            client_treatment=CASE WHEN ?=1 THEN ? ELSE client_treatment END,
            reimbursement_amount_minor=CASE
              WHEN ?=0 THEN reimbursement_amount_minor
              WHEN reimbursement_override=1 THEN ?
              WHEN reimbursement_override=0 THEN 0
              WHEN ?=1 THEN CASE WHEN who_paid='worker' AND expense_policy_required=0 AND ?=(SELECT currency FROM project WHERE id=expense.project_id) THEN ? ELSE NULL END
              WHEN expense_policy_required=1 THEN reimbursement_amount_minor
              WHEN who_paid='worker'
                AND currency=(SELECT currency FROM project WHERE id=expense.project_id)
                THEN ?
              ELSE reimbursement_amount_minor
            END,
            billing_amount_minor=CASE WHEN ?=1 THEN NULL ELSE billing_amount_minor END,
            project_currency_amount_minor=CASE WHEN ?=1 THEN NULL ELSE project_currency_amount_minor END,
            tax_amount_minor=CASE WHEN ?=1 THEN NULL ELSE tax_amount_minor END,
            fx_rate_bps=CASE WHEN ?=1 THEN NULL ELSE fx_rate_bps END,
            commercial_classification_state=CASE WHEN ?=1 THEN 'unclassified' ELSE commercial_classification_state END,
            finance_approved_by=CASE WHEN ?=1 THEN NULL ELSE finance_approved_by END,
            finance_approved_at=CASE WHEN ?=1 THEN NULL ELSE finance_approved_at END,
            updated_at=?,version=version+1
          WHERE id=? AND version=? AND approval_state IN ('draft','submitted','needs_changes','approved')
            AND invoice_id IS NULL AND billing_state='unlocked' AND billing_lock_id IS NULL`,
      )
      .run(
        after.spent_on,
        after.category,
        after.vendor,
        after.description,
        after.amount_minor,
        after.currency,
        after.quantity,
        after.unit_amount_minor,
        after.assignment_extra_item_id,
        after.reimbursement_override,
        treatmentChanged && !classified ? 1 : 0,
        after.client_treatment,
        after.amount_minor !== before.amount_minor || currencyChanged ? 1 : 0,
        after.amount_minor,
        currencyChanged ? 1 : 0,
        after.currency,
        after.amount_minor,
        after.amount_minor,
        resetClassification ? 1 : 0,
        resetClassification ? 1 : 0,
        resetClassification ? 1 : 0,
        resetClassification ? 1 : 0,
        resetClassification ? 1 : 0,
        resetClassification ? 1 : 0,
        resetClassification ? 1 : 0,
        timestamp,
        row.id,
        row.version,
      );
    if (result.changes !== 1) throw this.staleError();
    let version = row.version + 1;
    // On a classified expense "charge to client" is a classification: a new revision.
    if (explicitClassification) {
      version = this.applyClassification(principal, this.row(row.id), { chargeClient: values.clientTreatment === undefined ? undefined : values.clientTreatment === 'reimbursable', reimburseWorker: values.reimburseWorker }, reason).version;
    } else if (treatmentChanged && classified && !resetClassification) {
      const charged = after.client_treatment === 'reimbursable';
      this.classify(principal, {
        expenseId: row.id,
        expectedVersion: version,
        clientTreatment: charged ? 'reimbursable' : 'non_billable',
        billingTreatment: charged ? 'reimbursable_at_cost' : 'internal_non_billable',
        markupBps: 0,
        taxBps: this.currentTaxBps(row.id),
        reason:
          `${auditAction === 'record.back_office_edit' ? 'Back office edit' : 'Owner edit'}: ${reason}`.slice(
            0,
            2000,
          ),
        idempotencyKey: `owner-expense-edit:${row.id}:${version}`,
        overrideExpensePolicy: true,
      });
      version = this.row(row.id).version;
    }
    recordAuditEvent(this.sqlite, principal, auditAction, 'expense', row.id, {
      projectId: row.project_id,
      workerId: row.worker_id,
      reason,
      actorRole: principal.role,
      approvalState: row.approval_state,
      changedFields,
      classificationReset: resetClassification,
      before: {
        ...before,
        billingAmountMinor: row.billing_amount_minor ?? null,
        projectCurrencyAmountMinor: row.project_currency_amount_minor ?? null,
        fxRateBps: row.fx_rate_bps ?? null,
        version: row.version,
      },
      after: { ...after, version },
      ...this.batchAudit(principal, extra),
      ...auditExtra,
    });
    return { id: row.id, version, changedFields };
  }

  /**
   * Total, quantity, unit amount and Extras item after an edit (R1 quantity rule, migration
   * 0102: amount = quantity x unit exactly, or neither is set).
   * - quantity/unit sent: both set (total computed; a different total is refused) or both null
   *   (plain amount, the total sent).
   * - not sent: a quantity expense keeps its quantity only while the total is unchanged; a new
   *   bare total is refused (never a silent drop of the quantity).
   */
  private editAmounts(
    row: ExpenseRow,
    values: {
      amountMinor?: number;
      quantity?: number | null;
      unitAmountMinor?: number | null;
      assignmentExtraItemId?: string | null;
    },
  ): {
    amountMinor: number;
    quantity: number | null;
    unitAmountMinor: number | null;
    assignmentExtraItemId: string | null;
  } {
    const currentAmount = Number(row.amount_minor);
    const currentQuantity = row.quantity == null ? null : Number(row.quantity);
    const currentUnit = row.unit_amount_minor == null ? null : Number(row.unit_amount_minor);
    const positive = (value: number | undefined) =>
      value === undefined || (Number.isSafeInteger(value) && value > 0);
    if (!positive(values.amountMinor)) throw new ValidationError(MESSAGES.amount);
    let amountMinor = values.amountMinor ?? currentAmount;
    let quantity = currentQuantity;
    let unitAmountMinor = currentUnit;
    if (values.quantity !== undefined || values.unitAmountMinor !== undefined) {
      const nextQuantity = values.quantity === undefined ? currentQuantity : values.quantity;
      const nextUnit = values.unitAmountMinor === undefined ? currentUnit : values.unitAmountMinor;
      if (nextQuantity === null && nextUnit === null) {
        quantity = null;
        unitAmountMinor = null;
      } else {
        if (nextQuantity === null || nextUnit === null)
          throw new ValidationError(MESSAGES.quantityPair);
        if (!Number.isSafeInteger(nextUnit) || nextUnit <= 0)
          throw new ValidationError(MESSAGES.amount);
        if (!Number.isSafeInteger(nextQuantity))
          throw new ValidationError(
            `Expense quantity must be a whole number from 1 to ${QUANTITY_FORM_MAX}`,
          );
        const total = BigInt(nextQuantity) * BigInt(nextUnit);
        if (values.amountMinor !== undefined && BigInt(values.amountMinor) !== total)
          throw new ValidationError(MESSAGES.quantityPair);
        const normalized = normalizeExpenseQuantity(
          total,
          nextQuantity,
          BigInt(nextUnit),
          QUANTITY_FORM_MAX,
        )!;
        if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw new ValidationError(MESSAGES.amount);
        quantity = normalized.quantity;
        unitAmountMinor = Number(normalized.unitAmountMinor);
        amountMinor = Number(total);
      }
    } else if (currentQuantity !== null && amountMinor !== currentAmount)
      throw new ValidationError(MESSAGES.quantityAmount);
    let assignmentExtraItemId = (row.assignment_extra_item_id as string | null) ?? null;
    if (values.assignmentExtraItemId !== undefined) {
      const itemId = values.assignmentExtraItemId;
      if (
        itemId !== null &&
        !this.sqlite
          .prepare(
            `SELECT 1 FROM assignment_extra_item i
               JOIN assignment_extra a ON a.id=i.assignment_extra_id
               JOIN project_member m ON m.id=a.project_member_id
              WHERE i.id=? AND m.project_id=? AND m.user_id=?`,
          )
          .get(itemId, row.project_id, row.worker_id)
      )
        throw new ValidationError(MESSAGES.extraItem);
      assignmentExtraItemId = itemId;
    }
    return { amountMinor, quantity, unitAmountMinor, assignmentExtraItemId };
  }

  /** Owner edit of a not sent, waiting, sent back or approved expense, in place. */
  editExpense(principal: Principal, input: OwnerExpenseEditInput, hasClientAdjustments = false) {
    return runImmediateTransaction(this.sqlite, 'owner-expense-controls', () => {
      this.records.assertOwner(principal);
      const reason = cleanReason(input.reason);
      let row = this.row(input.expenseId);
      if (row.version !== input.version) throw this.staleError();
      let facts = this.factsOf(row);
      const releaseDraft = this.confirmDraft(input, facts);
      const blocked = this.operationBlock('edit',row,facts,true,releaseDraft);
      if (blocked) throw this.blockedError(blocked, row, facts, principal);
      const release = this.release(principal, row, facts, releaseDraft, 'edit', reason);
      ({ row, facts } = release);
      const result = this.applyEdit(
        principal,
        row,
        facts,
        input,
        reason,
        { releasedFrom: release.released.map((draft) => draft.invoiceId) },
        'expense.owner_edit',
        hasClientAdjustments,
        input.ensureAssignment === true,
      );
      return release.released.length ? { ...result, releasedDrafts: release.released } : result;
    });
  }

  /**
   * R5 (plan 10, sections 3 and 4.2): the back office edits an expense in place, with the
   * owner's blocks (live invoice, final report, refund, open correction; a draft invoice only
   * with `releaseDraft`). Not approved (not sent, waiting, sent back): always, the state stays
   * and the owner still approves it. Approved: only with "Changes to approved records need my
   * approval" switched off (canEditApprovedDirectly); the expense stays approved. Never
   * approves. Audited as record.back_office_edit with actorRole 'back_office'. The caller
   * (BackOfficeChanges) checks the capability, sends proposals and notifies the owner.
   */
  backOfficeEditExpense(principal: Principal, input: OwnerExpenseEditInput) {
    return runImmediateTransaction(this.sqlite, 'owner-expense-controls', () => {
      const switches = readBackOffice(this.sqlite, principal.userId);
      if (principal.role !== 'finance_admin' || !switches)
        throw new AccessDeniedError(BACK_OFFICE_CANNOT);
      assertLiveSession(this.sqlite, principal, AccessDeniedError);
      const reason = cleanReason(input.reason);
      let row = this.row(input.expenseId);
      if (row.version !== input.version) throw this.staleError();
      const approved = row.approval_state === 'approved';
      if (approved && switches.approvedEditsNeedOwner)
        throw new AccessDeniedError(BACK_OFFICE_CANNOT);
      let facts = this.factsOf(row);
      const releaseDraft = this.confirmDraft(input, facts);
      const blocked = this.editBlock(row, facts, releaseDraft);
      if (blocked) throw this.blockedError(blocked, row, facts, principal);
      const release = this.release(principal, row, facts, releaseDraft, 'edit', reason);
      ({ row, facts } = release);
      const result = this.applyEdit(
        principal,
        row,
        facts,
        input,
        reason,
        { releasedFrom: release.released.map((draft) => draft.invoiceId) },
        'record.back_office_edit',
        false,
        // Extending an assignment stays with the Owner.
        false,
        { actorRole: 'back_office', approved },
      );
      return release.released.length ? { ...result, releasedDrafts: release.released } : result;
    });
  }

  /**
   * "Edit and approve" a waiting expense (single record, Owner only). The approval is the
   * repository's regular Owner approval run in this transaction: a refusal rolls back the edit.
   */
  editAndApprove(principal: Principal, input: OwnerExpenseEditInput) {
    return runImmediateTransaction(this.sqlite, 'owner-expense-controls', () => {
      this.records.assertOwner(principal);
      if (!this.deps.approve) throw new ConflictError('Expense approval is not available here');
      const reason = cleanReason(input.reason);
      const row = this.row(input.expenseId);
      if (row.version !== input.version) throw this.staleError();
      const facts = this.factsOf(row);
      const blocked = this.operationBlock('edit_and_approve', row, facts, true);
      if (blocked) throw this.blockedError(blocked, row, facts, principal);
      const result = this.applyEdit(
        principal,
        row,
        facts,
        input,
        reason,
        undefined,
        'expense.owner_edit_approve',
        true,
        input.ensureAssignment === true,
      );
      this.deps.approve(principal, row.id);
      const after = this.row(row.id);
      if (after.approval_state !== 'approved') throw this.staleError();
      // The worker is told what changed: one in-app notice, never an email.
      notifyWorkerOfOwnerEdit(this.sqlite, principal, {
        record: 'expense',
        id: row.id,
        workerId: row.worker_id,
        version: after.version,
        changedFields: result.changedFields,
      });
      return { ...result, version: after.version, approved: true as const };
    });
  }

  applyBatch(
    principal: Principal,
    input: {
      operation: OwnerExpenseBatchOperation;
      reason: string;
      reference?: string | null;
      change?: unknown;
      classification?: { chargeClient?: boolean; reimburseWorker?: boolean };
      fillMissingRefundOnly?: boolean;
      releaseDraft?: boolean;
      items: ReadonlyArray<{ id: string; version: number; draftInvoiceId?: string | null }>;
    },
  ): OwnerExpenseBatchResult {
    const operation = input?.operation;
    if (!BATCH_OPERATIONS.includes(operation)) throw new ValidationError('Invalid batch operation');
    const items = Array.isArray(input.items) ? input.items : [];
    const limit = BATCH_LIMITS[operation];
    if (items.length < 1 || items.length > limit)
      throw new ValidationError(`Choose between 1 and ${limit} expenses`);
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
        throw new ValidationError('Invalid expense in the selection');
      if (seen.has(item.id)) throw new ValidationError('Each expense can be chosen only once');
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
      throw new ValidationError('A change is only used to edit expenses');
    const change = operation === 'edit' ? cleanChange(input.change) : null;
    const classification = input.classification;
    if (operation === 'classify' ? !classification ||
      ![classification.chargeClient, classification.reimburseWorker].some(value => typeof value === 'boolean') ||
      Object.values(classification).some(value => value !== undefined && typeof value !== 'boolean') : classification !== undefined)
      throw new ValidationError('Choose the client charge and the worker reimbursement');
    if (input.fillMissingRefundOnly && (classification?.chargeClient === undefined || classification.reimburseWorker === undefined))
      throw new ValidationError('Choose both the client charge and the missing worker decision');
    const releaseDraft = input.releaseDraft === true && operation !== 'revert_external' && operation !== 'classify';

    return runImmediateTransaction(this.sqlite, 'owner-expense-batch', () => {
      this.assertOwnerOrFinance(principal);
      if (operation === 'mark_external' || operation === 'revert_external' || operation === 'classify')
        assertNotBackOffice(this.sqlite, principal, AccessDeniedError);
      if (operation === 'delete' || operation === 'reopen' || operation === 'edit')
        this.records.assertOwner(principal);
      const isOwner = principal.role === 'owner_admin';
      const rows = this.rows(items.map((item) => item.id));
      const facts = this.facts([...rows.values()]);
      const skipped = new Set<string>();
      const decisions = new Map<string, NonNullable<typeof classification>>();
      const blocked: OwnerExpenseBatchBlockedItem[] = [];
      const push = (
        id: string,
        found: OwnerExpenseBlock,
        row: (ExpenseRow & { worker_name: string | null }) | undefined,
      ) =>
        blocked.push({
          id,
          code: found.code,
          message: found.message,
          invoice: found.invoice,
          fix: found.fix,
          spentOn: row?.spent_on ?? null,
          workerName: row?.worker_name ?? null,
          amountMinor: row ? Number(row.amount_minor) : null,
          currency: row?.currency ?? null,
        });
      for (const item of items) {
        const row = rows.get(item.id);
        const rowFacts = row ? facts.get(row.id) : undefined;
        let found = !row
          ? block('not_found', MESSAGES.notFound)
          : row.version !== item.version || (releaseDraft && (rowFacts?.holder?.invoiceId ?? null) !== (item.draftInvoiceId ?? null))
            ? block('stale', MESSAGES.stale)
            : this.operationBlock(operation, row, rowFacts!, isOwner, releaseDraft);
        let decision = classification;
        if (!found && row && classification && input.fillMissingRefundOnly) {
          const needsRefund = row.who_paid === 'worker' && row.reimbursement_amount_minor == null &&
            !CLASSIFIED.includes(row.commercial_classification_state) && !policyClassificationPlan(this.sqlite, row.id).plan;
          if (!needsRefund) decision = { chargeClient: classification.chargeClient };
        }
        if (decision) decisions.set(item.id, decision);
        if (!found && row && decision && CLASSIFIED.includes(row.commercial_classification_state)) {
          const sameCharge = decision.chargeClient === undefined ||
            (decision.chargeClient === billable(row) &&
              row.client_treatment === (decision.chargeClient ? 'reimbursable' : 'non_billable'));
          const sameRefund = decision.reimburseWorker === undefined ||
            row.reimbursement_override === Number(decision.reimburseWorker);
          if (sameCharge && sameRefund) skipped.add(row.id);
        }
        if (!found && !skipped.has(item.id) && decision?.reimburseWorker !== undefined && (rowFacts?.returnedPayment || rowFacts?.reimbursed))
          found = block('reimbursed', MESSAGES.reimbursed);
        if (!found && row && change) {
          if ('clientTreatment' in change && !CLASSIFIED.includes(row.commercial_classification_state) &&
              row.approval_state !== 'approved' && change.clientTreatment === row.client_treatment)
            found = block('not_approved', MESSAGES.notApproved);
          if ('category' in change && change.category === row.category)
            found = block('no_change', MESSAGES.nothingChanged);
          if ('clientTreatment' in change && CLASSIFIED.includes(row.commercial_classification_state) &&
              (change.clientTreatment === 'reimbursable') === billable(row) && change.clientTreatment === row.client_treatment)
            skipped.add(row.id);
        }
        if (found) push(item.id, this.finish(found, row, rowFacts, isOwner)!, row);
      }
      if (blocked.length) throw new OwnerExpenseBatchBlockedError(blocked);

      const batchId = newId();
      const size = items.length;
      const releasable = releaseDraft
        ? items.filter((item) => !skipped.has(item.id) && facts.get(item.id)!.holder?.releasable).map((item) => item.id)
        : [];
      const releasedDrafts = releasable.length
        ? releaseFromDraftInvoices(this.sqlite, principal, {
            sourceType: 'expense',
            sourceIds: releasable,
            cause: operation === 'revert_external' ? 'edit' : (operation as DraftReleaseCause),
            reason,
            batch: { batchId, size },
          })
        : [];
      const releasedFromOf = new Map(
        releasable.map((id) => [id, [facts.get(id)!.holder!.invoiceId]]),
      );
      const applied: Array<{ id: string; version: number | null }> = [];
      const totals = new Map<string, number>();
      items.forEach((item, index) => {
        if (skipped.has(item.id)) return;
        const row = rows.get(item.id)!;
        const extra: ApplyExtra = {
          batch: { batchId, index, size },
          releasedFrom: releasedFromOf.get(item.id),
        };
        totals.set(row.currency, (totals.get(row.currency) ?? 0) + Number(row.amount_minor));
        if (operation === 'classify' && classification) {
          const result = this.applyClassification(principal, row, decisions.get(item.id)!, reason);
          applied.push({id: row.id, version: result.version});
        } else if (operation === 'mark_external')
          applied.push(
            this.markInvoicedExternally(
              principal,
              { expenseId: item.id, version: item.version, reason, reference },
              extra,
            ),
          );
        else if (operation === 'revert_external')
          applied.push(
            this.revertInvoicedExternally(
              principal,
              { expenseId: item.id, version: item.version, reason },
              extra,
            ),
          );
        else if (operation === 'edit') {
          const fresh = this.row(item.id);
          const result = this.applyEdit(
            principal,
            fresh,
            this.factsOf(fresh),
            {
              spentOn: fresh.spent_on,
              category: change && 'category' in change ? change.category : fresh.category,
              vendor: fresh.vendor ?? '',
              description: fresh.description ?? '',
              amountMinor: Number(fresh.amount_minor),
              clientTreatment:
                change && 'clientTreatment' in change ? change.clientTreatment : undefined,
            },
            reason,
            extra,
          );
          applied.push({ id: result.id, version: result.version });
        } else if (operation === 'reopen' || operation === 'delete') {
          const result = this.manageExpense(
            principal,
            { expenseId: item.id, version: item.version, operation, reason },
            extra,
          );
          applied.push({ id: result.id, version: result.version });
        }
      });
      return {
        batchId,
        operation,
        applied,
        count: applied.length,
        skipped: skipped.size,
        totals: [...totals]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([currency, amountMinor]) => ({ currency, amountMinor })),
        releasedDrafts,
      };
    });
  }
}
