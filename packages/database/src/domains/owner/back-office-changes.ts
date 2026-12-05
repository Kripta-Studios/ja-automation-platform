import type { DatabaseSync } from 'node:sqlite';
import { isStrictIsoCalendarDate } from '@ja/billing-engine';
import { newId, type Principal } from '@ja/domain';
import {
  AccessDeniedError,
  ConflictError,
  PortalRepository,
  ValidationError,
} from '../../repository.ts';
import { assertLiveSession } from '../../core/authorization.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { BACK_OFFICE_CANNOT, readBackOffice } from '../../core/back-office-read.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { validateEffectiveTimeEntry } from '../time/time-entry-repository.ts';
import { OwnerTimeControls, type OwnerTimeEditInput } from './owner-time-controls.ts';
import { OwnerExpenseControls, type OwnerExpenseEditInput } from './owner-expense-controls.ts';
import type { DraftReleaseResult } from './owner-draft-release.ts';
import { QUANTITY_FORM_MAX, normalizeExpenseQuantity } from '../expenses/expense-quantity.ts';

/**
 * R5 back office (plan 10, sections 3 and 4.2). One entry point for "the back office edits
 * hours":
 *
 * - not approved (draft, waiting, sent back): saved directly with a reason; the state stays;
 *   the owner still approves the result (decision 14 holds);
 * - approved, switch "Changes to approved records need my approval" ON (default): a correction
 *   is created and sent for approval in the same step (`proposeApprovedChange`); the original
 *   stays billed until the owner decides; audit record.back_office_change_request;
 * - approved, switch OFF: the owner's direct path; the record stays approved; the owner gets an
 *   in-app notice of kind `back_office_change` (never an email).
 *
 * The switch never gives the right to approve: approval keeps canDecideOperationalApproval.
 *
 * Expenses (plan 10, 4.2) follow the same three outcomes through R2's owner expense path
 * (`OwnerExpenseControls`): unapproved: direct with a reason (`backOfficeEditExpense`); approved
 * + switch on: an expense correction created and sent for approval; approved + switch off: the
 * direct path, the expense stays approved, plus the `back_office_change` notice.
 */

const TIME_CATEGORIES = ['regular', 'overtime', 'travel', 'standby'];
const UNAPPROVED_STATES = ['draft', 'submitted', 'needs_changes'] as const;

export type BackOfficeTimeEditResult =
  | Readonly<{ outcome: 'saved'; id: string; version: number; changedFields: string[] }>
  | Readonly<{ outcome: 'proposed'; id: string; correctionId: string; changedFields: string[] }>
  | Readonly<{ outcome: 'saved_approved'; id: string; version: number; changedFields: string[] }>;

export type BackOfficeExpenseEditResult =
  | Readonly<{
      outcome: 'saved' | 'saved_approved';
      id: string;
      version: number;
      changedFields: string[];
      releasedDrafts?: DraftReleaseResult[];
    }>
  | Readonly<{ outcome: 'proposed'; id: string; correctionId: string; changedFields: string[] }>;

type ExpenseRow = {
  id: string;
  project_id: string;
  worker_id: string;
  spent_on: string;
  category: string;
  vendor: string | null;
  description: string | null;
  amount_minor: number;
  currency: string;
  quantity: number | null;
  unit_amount_minor: number | null;
  assignment_extra_item_id: string | null;
  client_treatment: string;
  approval_state: string;
  version: number;
};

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
  invoice_id: string | null;
  billing_status: string;
  billing_lock_id: string | null;
  locked_at: string | null;
  version: number;
};

function cleanReason(value: string): string {
  const reason = String(value ?? '').trim();
  if (reason.length > 2000)
    throw new ValidationError('The note must be 2000 characters or fewer');
  return reason;
}

const fail = (message: string): never => {
  throw new ValidationError(message);
};

export class BackOfficeChanges {
  private readonly sqlite: DatabaseSync;
  private readonly expenses: OwnerExpenseControls;
  /**
   * `expenses`: the owner expense path wired to the repository's classification (the portal
   * passes `ownerExpenseControls(context)`), used for direct expense edits.
   */
  constructor(sqlite: DatabaseSync, options: { expenses?: OwnerExpenseControls } = {}) {
    this.sqlite = sqlite;
    this.expenses = options.expenses ?? new OwnerExpenseControls(sqlite);
  }

  /** The live capability of the caller, read from the database (never from the principal). */
  private assertBackOffice(principal: Principal) {
    const user = this.sqlite
      .prepare('SELECT role,status FROM user WHERE id=?')
      .get(principal.userId) as { role: string; status: string } | undefined;
    const switches = readBackOffice(this.sqlite, principal.userId);
    if (principal.role !== 'finance_admin' || user?.role !== 'finance_admin' || !switches)
      throw new AccessDeniedError(BACK_OFFICE_CANNOT);
    assertLiveSession(this.sqlite, principal, AccessDeniedError);
    return switches;
  }

  private row(id: string): TimeRow {
    const row = this.sqlite.prepare('SELECT * FROM time_entry WHERE id=?').get(id) as
      | TimeRow
      | undefined;
    if (!row) throw new ValidationError('Time entry not found');
    return row;
  }

  /** What the edit form may change, normalised and validated as for the owner's edit. */
  private next(row: TimeRow, input: OwnerTimeEditInput) {
    if (!isStrictIsoCalendarDate(input.workDate)) throw new ValidationError('Enter a valid date');
    if (!TIME_CATEGORIES.includes(input.category) && input.category !== row.category)
      throw new ValidationError('Choose a valid time category');
    if (!Number.isInteger(input.minutes) || input.minutes < 1 || input.minutes > 1440)
      throw new ValidationError('Enter hours greater than 0 and no more than 24');
    const summary = String(input.summary ?? '').trim();
    if (summary.length > 5000)
      throw new ValidationError('Enter a summary of up to 5000 characters');
    const startTime = input.startTime || null;
    const endTime = input.endTime || null;
    const breakMinutes = startTime && endTime ? (input.breakMinutes ?? 0) : null;
    const after = {
      work_date: input.workDate,
      category: input.category,
      minutes: input.minutes,
      start_time: startTime,
      end_time: endTime,
      break_minutes: breakMinutes,
      activity_summary: summary,
    };
    const before = {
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
    if (!changedFields.length) throw new ValidationError('Nothing changed');
    return { after, before, changedFields };
  }

  /** The person must be assigned to the project on the new date (no owner bypass here). */
  private assertAssigned(row: TimeRow, workDate: string) {
    const assigned = this.sqlite
      .prepare(
        `SELECT 1 FROM project_member WHERE project_id=? AND user_id=? AND status='active'
          AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?) LIMIT 1`,
      )
      .get(row.project_id, row.worker_id, workDate, workDate);
    if (!assigned)
      throw new ConflictError('This person is not assigned to the project on that day.');
  }

  editTime(principal: Principal, input: OwnerTimeEditInput): BackOfficeTimeEditResult {
    const switches = this.assertBackOffice(principal);
    const row = this.row(input.timeEntryId);
    if (row.version !== input.version)
      throw new ConflictError('These hours changed. Reload before continuing.');
    if ((UNAPPROVED_STATES as readonly string[]).includes(row.approval_state))
      return this.editUnapprovedTime(principal, input);
    if (row.approval_state !== 'approved')
      throw new ConflictError('These hours cannot be changed in their current state.');
    if (!switches.approvedEditsNeedOwner) {
      const saved = new OwnerTimeControls(this.sqlite).backOfficeEditApprovedTime(principal, input);
      this.notifyOwner('time_entry', saved.id, saved.version);
      return { outcome: 'saved_approved', ...saved };
    }
    return this.proposeApprovedChange(principal, input);
  }

  /** Draft, waiting or sent-back hours: saved in place with a reason; the state stays. */
  private editUnapprovedTime(
    principal: Principal,
    input: OwnerTimeEditInput,
  ): BackOfficeTimeEditResult {
    return runImmediateTransaction(this.sqlite, 'back-office-changes', () => {
      const reason = cleanReason(input.reason);
      const row = this.row(input.timeEntryId);
      if (row.version !== input.version)
        throw new ConflictError('These hours changed. Reload before continuing.');
      if (!(UNAPPROVED_STATES as readonly string[]).includes(row.approval_state))
        throw new ConflictError('These hours changed. Reload before continuing.');
      if (
        row.invoice_id ||
        row.billing_lock_id ||
        row.billing_status !== 'unlocked' ||
        row.locked_at
      )
        throw new ConflictError(
          'These hours are locked in a billing draft. Discard or finish the draft first.',
        );
      if (
        this.sqlite
          .prepare('SELECT 1 FROM operational_time_expense_request WHERE time_entry_id=? LIMIT 1')
          .get(row.id)
      )
        throw new ConflictError('Linked time and meal drafts must be withdrawn before editing');
      const { after, before, changedFields } = this.next(row, input);
      if (after.work_date !== row.work_date) this.assertAssigned(row, after.work_date);
      validateEffectiveTimeEntry(this.sqlite, fail, {
        id: row.id,
        workerId: row.worker_id,
        workDate: after.work_date,
        minutes: after.minutes,
        startTime: after.start_time,
        endTime: after.end_time,
        breakMinutes: after.break_minutes,
      });
      if (
        after.work_date !== before.work_date &&
        this.sqlite
          .prepare('SELECT 1 FROM crew_shared_expense_allocation WHERE time_entry_id=? LIMIT 1')
          .get(row.id)
      )
        throw new ConflictError(
          'This crew time is linked to an allocated receipt; its work date cannot change',
        );
      const result = this.sqlite
        .prepare(
          `UPDATE time_entry SET work_date=?,category=?,minutes=?,start_time=?,end_time=?,break_minutes=?,
              activity_summary=?,billable_minutes=NULL,client_rate_minor=NULL,compensation_amount_minor=NULL,
              internal_cost_minor=NULL,updated_at=?,version=version+1
            WHERE id=? AND version=? AND approval_state IN ('draft','submitted','needs_changes')
              AND invoice_id IS NULL AND billing_status='unlocked' AND billing_lock_id IS NULL AND locked_at IS NULL`,
        )
        .run(
          after.work_date,
          after.category,
          after.minutes,
          after.start_time,
          after.end_time,
          after.break_minutes,
          after.activity_summary,
          new Date().toISOString(),
          row.id,
          row.version,
        );
      if (Number(result.changes) !== 1)
        throw new ConflictError('These hours changed. Reload before continuing.');
      recordAuditEvent(this.sqlite, principal, 'record.back_office_edit', 'time_entry', row.id, {
        actorRole: 'back_office',
        approved: false,
        approvalState: row.approval_state,
        projectId: row.project_id,
        workerId: row.worker_id,
        reason,
        changedFields,
        before: { ...before, version: row.version },
        after: { ...after, version: row.version + 1 },
      });
      return { outcome: 'saved', id: row.id, version: row.version + 1, changedFields };
    });
  }

  /**
   * Switch on: a correction of the approved hours, created and sent for approval in one step
   * (existing record_correction_link flow). The original stays as it is, and leaves "Ready to
   * invoice" while the proposal waits; approved -> replaces, rejected -> the original stands.
   */
  proposeApprovedChange(principal: Principal, input: OwnerTimeEditInput): BackOfficeTimeEditResult {
    return runImmediateTransaction(this.sqlite, 'back-office-changes', () => {
      this.assertBackOffice(principal);
      const reason = cleanReason(input.reason);
      const row = this.row(input.timeEntryId);
      if (row.version !== input.version)
        throw new ConflictError('These hours changed. Reload before continuing.');
      if (row.approval_state !== 'approved')
        throw new ConflictError('These hours changed. Reload before continuing.');
      const { after, before, changedFields } = this.next(row, input);
      if (after.work_date !== row.work_date) this.assertAssigned(row, after.work_date);
      const patch = Object.fromEntries(changedFields.map((field) => [field, after[field]]));
      // Interval fields travel together so the correction is checked as one shift.
      if (
        changedFields.some((field) => ['start_time', 'end_time', 'break_minutes'].includes(field))
      )
        Object.assign(patch, {
          start_time: after.start_time,
          end_time: after.end_time,
          break_minutes: after.break_minutes,
        });
      const repository = new PortalRepository(this.sqlite);
      const draft = repository.createCorrectionDraft(principal, {
        recordType: 'time_entry',
        originalId: row.id,
        requestId: `back-office-${row.id}-v${row.version}`,
        reason,
        patch,
      });
      const correction = this.sqlite
        .prepare('SELECT approval_state,version FROM time_entry WHERE id=?')
        .get(draft.correctionId) as { approval_state: string; version: number };
      if (correction.approval_state === 'draft')
        repository.submitTime(principal, draft.correctionId, Number(correction.version));
      recordAuditEvent(
        this.sqlite,
        principal,
        'record.back_office_change_request',
        'time_entry',
        row.id,
        {
          actorRole: 'back_office',
          projectId: row.project_id,
          workerId: row.worker_id,
          correctionId: draft.correctionId,
          reason,
          changedFields,
          before: { ...before, version: row.version },
          after,
        },
      );
      return { outcome: 'proposed', id: row.id, correctionId: draft.correctionId, changedFields };
    });
  }

  private expenseRow(id: string): ExpenseRow {
    const row = this.sqlite
      .prepare(
        `SELECT id,project_id,worker_id,spent_on,category,vendor,description,amount_minor,currency,quantity,
                unit_amount_minor,assignment_extra_item_id,client_treatment,approval_state,version
           FROM expense WHERE id=?`,
      )
      .get(id) as ExpenseRow | undefined;
    if (!row) throw new ValidationError('Expense not found');
    return row;
  }

  /**
   * The back office edits one expense (plan 10, 4.2). Not approved: saved in place with the
   * reason, the state stays. Approved: a proposal the owner approves (switch on, default) or a
   * direct change with an owner notice (switch off). Never approves.
   */
  editExpense(principal: Principal, input: OwnerExpenseEditInput): BackOfficeExpenseEditResult {
    const switches = this.assertBackOffice(principal);
    const row = this.expenseRow(input.expenseId);
    if (row.version !== input.version)
      throw new ConflictError('This expense changed. Reload before continuing.');
    if ((UNAPPROVED_STATES as readonly string[]).includes(row.approval_state))
      return { outcome: 'saved', ...this.expenses.backOfficeEditExpense(principal, input) };
    if (row.approval_state !== 'approved')
      throw new ConflictError('This expense cannot be changed in its current state.');
    if (!switches.approvedEditsNeedOwner)
      return runImmediateTransaction(this.sqlite, 'back-office-changes', () => {
        const saved = this.expenses.backOfficeEditExpense(principal, input);
        this.notifyOwner('expense', saved.id, saved.version);
        return { outcome: 'saved_approved' as const, ...saved };
      });
    return this.proposeApprovedExpenseChange(principal, input);
  }

  /**
   * Switch on: a correction of the approved expense, created and sent for approval in one step
   * (record_correction_link flow). The original stays billed as it is until the owner decides;
   * approved -> the correction replaces it, rejected -> the original stands. A correction is
   * classified again on approval, so "charge to client" and the Extras item are not part of a
   * proposal.
   */
  proposeApprovedExpenseChange(
    principal: Principal,
    input: OwnerExpenseEditInput,
  ): BackOfficeExpenseEditResult {
    return runImmediateTransaction(this.sqlite, 'back-office-changes', () => {
      this.assertBackOffice(principal);
      const reason = cleanReason(input.reason);
      const row = this.expenseRow(input.expenseId);
      if (row.version !== input.version || row.approval_state !== 'approved')
        throw new ConflictError('This expense changed. Reload before continuing.');
      if (
        (input.clientTreatment !== undefined && input.clientTreatment !== row.client_treatment) ||
        (input.assignmentExtraItemId !== undefined &&
          input.assignmentExtraItemId !== row.assignment_extra_item_id)
      )
        throw new ValidationError(
          'Charge to client and the Extras item of an approved expense are set when the owner approves the change.',
        );
      if (!isStrictIsoCalendarDate(input.spentOn)) throw new ValidationError('Enter a valid date');
      if (input.currency !== undefined && input.currency !== row.currency && input.amountMinor === undefined && input.unitAmountMinor == null)
        throw new ValidationError('Enter the receipt amount in the selected currency');
      const amounts = this.proposedAmounts(row, input);
      const after = {
        spent_on: input.spentOn,
        category: String(input.category ?? '').trim(),
        vendor: String(input.vendor ?? '').trim(),
        description: String(input.description ?? '').trim(),
        currency: input.currency ?? row.currency,
        amount_minor: amounts.amountMinor,
        quantity: amounts.quantity,
        unit_amount_minor: amounts.unitAmountMinor,
      };
      const before = {
        spent_on: row.spent_on,
        category: row.category,
        vendor: row.vendor ?? '',
        description: row.description ?? '',
        currency: row.currency,
        amount_minor: Number(row.amount_minor),
        quantity: row.quantity == null ? null : Number(row.quantity),
        unit_amount_minor: row.unit_amount_minor == null ? null : Number(row.unit_amount_minor),
      };
      const changedFields = (Object.keys(after) as Array<keyof typeof after>).filter(
        (key) => after[key] !== before[key],
      );
      if (!changedFields.length) throw new ValidationError('Nothing changed');
      const patch: Record<string, unknown> = Object.fromEntries(
        changedFields.map((field) => [field, after[field]]),
      );
      // Total, quantity and unit travel together so the correction keeps amount = quantity x unit.
      if (
        changedFields.some((field) =>
          ['currency', 'amount_minor', 'quantity', 'unit_amount_minor'].includes(field),
        )
      )
        Object.assign(patch, {
          amount_minor: after.amount_minor,
          quantity: after.quantity,
          unit_amount_minor: after.unit_amount_minor,
        });
      const repository = new PortalRepository(this.sqlite);
      const draft = repository.createCorrectionDraft(principal, {
        recordType: 'expense',
        originalId: row.id,
        requestId: `back-office-${row.id}-v${row.version}`,
        reason,
        patch,
      });
      const correction = this.sqlite
        .prepare('SELECT approval_state,version FROM expense WHERE id=?')
        .get(draft.correctionId) as { approval_state: string; version: number };
      if (correction.approval_state === 'draft')
        repository.submitExpense(principal, draft.correctionId, Number(correction.version));
      recordAuditEvent(
        this.sqlite,
        principal,
        'record.back_office_change_request',
        'expense',
        row.id,
        {
          actorRole: 'back_office',
          projectId: row.project_id,
          workerId: row.worker_id,
          correctionId: draft.correctionId,
          reason,
          changedFields,
          before: { ...before, version: row.version },
          after,
        },
      );
      return { outcome: 'proposed', id: row.id, correctionId: draft.correctionId, changedFields };
    });
  }

  /** Total, quantity and unit of a proposal, with the owner edit's quantity x unit rule. */
  private proposedAmounts(
    row: ExpenseRow,
    input: OwnerExpenseEditInput,
  ): { amountMinor: number; quantity: number | null; unitAmountMinor: number | null } {
    const currentAmount = Number(row.amount_minor);
    const currentQuantity = row.quantity == null ? null : Number(row.quantity);
    const currentUnit = row.unit_amount_minor == null ? null : Number(row.unit_amount_minor);
    if (
      input.amountMinor !== undefined &&
      (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0)
    )
      throw new ValidationError('Enter an amount greater than 0');
    if (input.quantity === undefined && input.unitAmountMinor === undefined) {
      const amountMinor = input.amountMinor ?? currentAmount;
      if (currentQuantity !== null && amountMinor !== currentAmount)
        throw new ValidationError(
          'This expense is a quantity x unit amount. Change the quantity or the unit amount, or clear both for a plain amount.',
        );
      return { amountMinor, quantity: currentQuantity, unitAmountMinor: currentUnit };
    }
    const quantity = input.quantity === undefined ? currentQuantity : input.quantity;
    const unit = input.unitAmountMinor === undefined ? currentUnit : input.unitAmountMinor;
    if (quantity === null && unit === null)
      return {
        amountMinor: input.amountMinor ?? currentAmount,
        quantity: null,
        unitAmountMinor: null,
      };
    if (quantity === null || unit === null)
      throw new ValidationError('Expense amount must equal quantity x unit amount');
    if (!Number.isSafeInteger(unit) || unit <= 0)
      throw new ValidationError('Enter an amount greater than 0');
    if (!Number.isSafeInteger(quantity))
      throw new ValidationError(
        `Expense quantity must be a whole number from 1 to ${QUANTITY_FORM_MAX}`,
      );
    const total = BigInt(quantity) * BigInt(unit);
    if (input.amountMinor !== undefined && BigInt(input.amountMinor) !== total)
      throw new ValidationError('Expense amount must equal quantity x unit amount');
    if (total > BigInt(Number.MAX_SAFE_INTEGER))
      throw new ValidationError('Enter an amount greater than 0');
    const normalized = normalizeExpenseQuantity(total, quantity, BigInt(unit), QUANTITY_FORM_MAX)!;
    return {
      amountMinor: Number(total),
      quantity: normalized.quantity,
      unitAmountMinor: Number(normalized.unitAmountMinor),
    };
  }

  /** One in-app notice per direct change for every active owner. Never an email. */
  private notifyOwner(recordType: 'time_entry' | 'expense', id: string, version: number) {
    const owners = this.sqlite
      .prepare("SELECT id FROM user WHERE role='owner_admin' AND status='active'")
      .all() as Array<{ id: string }>;
    for (const owner of owners)
      this.sqlite
        .prepare(
          'INSERT OR IGNORE INTO notification(id,user_id,kind,subject_id,created_at) VALUES(?,?,?,?,?)',
        )
        .run(
          newId(),
          owner.id,
          'back_office_change',
          `back-office-change:${recordType}:${id}:v${version}`,
          new Date().toISOString(),
        );
  }
}
