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
 * TODO(R5 after R2, plan 10 4.2): expenses. The same three outcomes apply to expenses, but the
 * owner's expense edit path (R2, `editApprovedExpense` / the expense owner-controls route) is
 * not on this base. When R2 lands: add `editExpense` here with the same split (unapproved:
 * direct with reason; approved + switch on: createCorrectionDraft for the expense and submit;
 * approved + switch off: R2's direct path + `back_office_change` notice). The audit registry
 * row `record.back_office_change_request` for `expense` is already in
 * docs/r-migrations/r5-schema.sql; `record.back_office_edit` exists for `time_entry` only and
 * needs an `expense` row then.
 */

const TIME_CATEGORIES = ['regular', 'overtime', 'travel', 'standby'];
const UNAPPROVED_STATES = ['draft', 'submitted', 'needs_changes'] as const;

export type BackOfficeTimeEditResult =
  | Readonly<{ outcome: 'saved'; id: string; version: number; changedFields: string[] }>
  | Readonly<{ outcome: 'proposed'; id: string; correctionId: string; changedFields: string[] }>
  | Readonly<{ outcome: 'saved_approved'; id: string; version: number; changedFields: string[] }>;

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
  if (reason.length < 3 || reason.length > 2000)
    throw new ValidationError('A reason between 3 and 2000 characters is required');
  return reason;
}

const fail = (message: string): never => {
  throw new ValidationError(message);
};

export class BackOfficeChanges {
  private readonly sqlite: DatabaseSync;
  constructor(sqlite: DatabaseSync) {
    this.sqlite = sqlite;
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
