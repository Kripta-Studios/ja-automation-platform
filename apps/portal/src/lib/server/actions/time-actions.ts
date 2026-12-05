import { clockHoursFromMinutes } from '../../portal/minute-hours';
import { withOperationalActionNames } from './operational-action-context';
import { createHash } from 'node:crypto';
import { expenseInputSchema, timeInputSchema, versionedRecordSchema } from '@ja/schemas';
import { AccessDeniedError, ConflictError, ValidationError, recordAuditEvent } from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import {
  actionFail,
  actionFailure,
  actionSuccess,
  type ActionMessageKey,
  type ActionMessageParams,
} from './action-message';
import { decimalToMinor, formObject, type PortalActionEvent } from '$lib/server/action-utils';
import { mondayOf } from '$lib/server/portal-week';
import { withAssignmentFinanceTransaction } from './assignment-finance';
import {
  SignedSheetInputError,
  removeSignedWeekSheet,
  storeSignedWeekSheet,
} from '$lib/server/signed-week-sheets';
import { decimalHoursToMinutes, weekDates } from '$lib/portal/sections/time-entry-actions';
import { weeklyRecoveryFields } from '$lib/portal/sections/operational-recovery-fields';
import { parseCellDetail, parseHoursText, type CellDetail } from '$lib/portal/sections/time-hours';
import type { ZodError } from 'zod';

export const parseTimeUpdateForm = (input: Record<string, unknown>) =>
  timeInputSchema.and(versionedRecordSchema).safeParse(input);

const timeValueFields = new Set([
  'id',
  'version',
  'workerId',
  'projectId',
  'workDate',
  'category',
  'activityCode',
  'minutes',
  'summary',
  'site',
  'startTime',
  'endTime',
  'breakMinutes',
  'withExpense',
  'requestId',
  'expenseVendor',
  'expenseCategory',
  'expenseDescription',
  'expenseCurrency',
  'expenseAmount',
  'expenseWhoPaid',
  'expenseOccurredTimeLocal',
  'expensePaymentMethod',
  'sourceWeekStart',
  'targetWeekStart',
  'weekStart',
  'entries',
  'batchForm',
]);

function safeTimeValues(values: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) => {
      if (
        (!timeValueFields.has(key) && !/^(?:workDate|hours|category|summary)_[0-6]$/u.test(key)) ||
        typeof value !== 'string' ||
        (value.length > 5000 && key !== 'entries')
      )
        return [];
      if (key !== 'entries') return [[key, value]];
      try {
        const rows = JSON.parse(value) as unknown;
        if (!Array.isArray(rows) || rows.length > 200) return [];
        const allowed = new Set([
          'id',
          'version',
          'projectId',
          'workDate',
          'category',
          'activityCode',
          'minutes',
          'summary',
          'site',
          'startTime',
          'endTime',
          'breakMinutes',
        ]);
        const safeRows = rows.map((row) =>
          row && typeof row === 'object' && !Array.isArray(row)
            ? Object.fromEntries(
                Object.entries(row).filter(
                  ([field, entry]) =>
                    allowed.has(field) &&
                    (typeof entry === 'number' ||
                      (typeof entry === 'string' && entry.length <= 5000)),
                ),
              )
            : {},
        );
        return [['entries', JSON.stringify(safeRows)]];
      } catch {
        return [];
      }
    }),
  );
}

type TimeFieldProblem = Readonly<{ code: string; key: ActionMessageKey; message: string }>;
const timeFieldProblems: Record<string, TimeFieldProblem> = {
  projectId: {
    code: 'TIME_PROJECT_INVALID',
    key: 'problem.time.projectInvalid',
    message: 'Choose a valid project before saving time.',
  },
  workDate: {
    code: 'TIME_WORK_DATE_INVALID',
    key: 'problem.time.workDateInvalid',
    message: 'Enter a valid work date. An active assignment must cover that date.',
  },
  category: {
    code: 'TIME_CATEGORY_INVALID',
    key: 'problem.time.categoryInvalid',
    message: 'Choose a valid time category.',
  },
  summary: {
    code: 'TIME_SUMMARY_INVALID',
    key: 'problem.time.summaryInvalid',
    message: 'Describe the work in 3 to 5,000 characters.',
  },
  activityCode: {
    code: 'TIME_ACTIVITY_CODE_INVALID',
    key: 'problem.time.activityCodeInvalid',
    message: 'Enter an activity code of no more than 100 characters.',
  },
  minutes: {
    code: 'TIME_MINUTES_INVALID',
    key: 'problem.time.minutesInvalid',
    message: 'Enter actual hours between 0 and 24.',
  },
  startTime: {
    code: 'TIME_INTERVAL_INCOMPLETE',
    key: 'problem.time.intervalIncomplete',
    message: 'Enter both start and end time, or leave both empty.',
  },
  endTime: {
    code: 'TIME_INTERVAL_ORDER_INVALID',
    key: 'problem.time.intervalOrderInvalid',
    message: 'End time must be later than start time on the same day.',
  },
  breakMinutes: {
    code: 'TIME_BREAK_INVALID',
    key: 'problem.time.breakInvalid',
    message: 'Enter a valid break within the shift.',
  },
  id: {
    code: 'TIME_RECORD_INVALID',
    key: 'problem.time.recordInvalid',
    message:
      'The time record ID or version is invalid. Review the current entry before trying again.',
  },
  version: {
    code: 'TIME_RECORD_INVALID',
    key: 'problem.time.recordInvalid',
    message:
      'The time record ID or version is invalid. Review the current entry before trying again.',
  },
};

const clockProblem: TimeFieldProblem = {
  code: 'TIME_CLOCK_INVALID',
  key: 'problem.time.clockInvalid',
  message: 'Enter start and end times in HH:mm format.',
};

function timeProblemForIssue(
  field: string,
  messages: string[] | undefined,
): TimeFieldProblem | undefined {
  if (
    (field === 'startTime' || field === 'endTime') &&
    messages?.some((message) => /HH:mm/u.test(message))
  )
    return clockProblem;
  if (field === 'endTime' && messages?.some((message) => /required together/u.test(message)))
    return timeFieldProblems.startTime;
  return timeFieldProblems[field];
}

function timeSchemaFailure(
  error: ZodError,
  values: Record<string, unknown>,
  remedy: 'review_time' | 'review_week' = 'review_time',
) {
  const rawFields = error.flatten().fieldErrors as Record<string, string[] | undefined>;
  const firstField = Object.keys(rawFields)[0] ?? '';
  const known = timeProblemForIssue(firstField, rawFields[firstField]) ?? {
    code: 'TIME_FIELDS_INVALID',
    key: 'problem.time.fieldsInvalid' as ActionMessageKey,
    message: 'Review the highlighted time fields before saving.',
  };
  const fieldErrors = Object.fromEntries(
    Object.entries(rawFields).map(([field, messages]) => [
      field,
      [timeProblemForIssue(field, messages)?.key ?? 'problem.time.fieldsInvalid'],
    ]),
  );
  return actionFail(400, known.key, {}, known.message, {
    code: known.code,
    values: safeTimeValues(values),
    fieldErrors,
    remedies: [{ id: remedy }],
  });
}

function timePrecheckFailure(
  code: string,
  key: ActionMessageKey,
  message: string,
  values: Record<string, unknown>,
  field: string,
  remedy: string,
  status = 400,
) {
  return actionFail(status, key, {}, message, {
    code,
    values: safeTimeValues(values),
    fieldErrors: field ? { [field]: [key] } : {},
    remedies: [{ id: remedy }],
  });
}

function realIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

type TimeProblem = {
  status: number;
  code: string;
  key: ActionMessageKey;
  message: string;
  field?: string;
  remedy: string;
};

const timeProblems: Record<string, TimeProblem> = {
  'Time save retry has changed': {
    status: 409,
    code: 'TIME_SAVE_RETRY_CHANGED',
    key: 'problem.time.saveRetryChanged',
    message:
      'This save request already created time with different details. Review the saved entry before starting a new time form.',
    remedy: 'review_time',
  },
  'Active account required': {
    status: 403,
    code: 'TIME_ACCOUNT_INACTIVE',
    key: 'problem.time.accountInactive',
    message:
      'Your account is no longer active. Contact an owner to review access before saving time.',
    remedy: 'contact_owner',
  },
  'Read-only role': {
    status: 403,
    code: 'TIME_READ_ONLY_ROLE',
    key: 'problem.time.readOnlyRole',
    message:
      'Your read-only role cannot change time entries. Contact the project owner to review access.',
    remedy: 'contact_project_owner',
  },
  'Time entry not found': {
    status: 404,
    code: 'TIME_RECORD_UNAVAILABLE',
    key: 'problem.time.recordUnavailable',
    message: 'This time entry is no longer available. Review the current time entries.',
    remedy: 'review_time',
  },
  'Owner administration required': {
    status: 403,
    code: 'TIME_OWNER_ENTRY_REQUIRED',
    key: 'problem.time.ownerEntryRequired',
    message: 'Only an active owner can record time for another worker. Contact the project owner.',
    remedy: 'contact_project_owner',
  },
  'Owner administration required to record for another worker': {
    status: 403,
    code: 'TIME_OTHER_WORKER_OWNER_REQUIRED',
    key: 'problem.time.otherWorkerOwnerRequired',
    message:
      'Only an owner can record time for another worker here. Contact the project owner to review access.',
    remedy: 'contact_project_owner',
  },
  'Only the owner can submit another worker’s week': {
    status: 403,
    code: 'TIME_OTHER_WORKER_WEEK_OWNER_REQUIRED',
    key: 'problem.time.otherWorkerWeekOwnerRequired',
    message:
      'Only an owner can submit another worker’s week. Contact the project owner to review access.',
    remedy: 'contact_project_owner',
  },
  'Live authenticated session required': {
    status: 401,
    code: 'TIME_SESSION_ENDED',
    key: 'problem.time.sessionEnded',
    message: 'Your session ended. Sign in again, then review the time entry before saving.',
    remedy: 'sign_in_again',
  },
  // Office review 2026-11-30: a PM cannot change, delete or send someone's own draft.
  'Only the person can change their own draft': {
    status: 403,
    code: 'TIME_OTHERS_OWN_DRAFT',
    key: 'problem.time.othersOwnDraft',
    message:
      'These are hours the person saved themselves. Only they (or the owner) can change, delete or send them.',
    remedy: 'review_week',
  },
  'Time entry ownership required': {
    status: 403,
    code: 'TIME_OWNERSHIP_REQUIRED',
    key: 'problem.time.ownershipRequired',
    message: 'You cannot record time for this worker. Contact the project owner to review access.',
    field: 'workerId',
    remedy: 'contact_project_owner',
  },
  'Correction drafts are immutable and cannot be deleted': {
    status: 409,
    code: 'TIME_CORRECTION_DRAFT_IMMUTABLE',
    key: 'problem.time.correctionDraftImmutable',
    message:
      'This time correction draft is part of the audit history and cannot be deleted. Review its current record.',
    remedy: 'review_time',
  },
  'Week changed. Refresh and review its drafts before submitting': {
    status: 409,
    code: 'TIME_WEEK_CHANGED',
    key: 'problem.time.weekChanged',
    message: 'The week changed after you opened it. Review its current drafts before submitting.',
    remedy: 'review_week',
  },
  'Linked meal no longer matches its time entry': {
    status: 409,
    code: 'TIME_LINKED_MEAL_CHANGED',
    key: 'problem.time.linkedMealChanged',
    message:
      'A linked meal no longer matches its time entry. Review both drafts before submitting the week.',
    remedy: 'review_week',
  },
  'Time entry changed before submission': {
    status: 409,
    code: 'TIME_SUBMISSION_CHANGED',
    key: 'problem.time.submissionChanged',
    message:
      'This draft changed since you opened it. Review the updated time entry before submitting.',
    remedy: 'review_time',
  },
  'Time entry is not a draft for submission': {
    status: 409,
    code: 'TIME_SUBMISSION_NOT_DRAFT',
    key: 'problem.time.submissionNotDraft',
    message:
      'This time entry is no longer a draft. Review its current status before taking another action.',
    remedy: 'review_time',
  },
  'Time entry locked before submission': {
    status: 409,
    code: 'TIME_SUBMISSION_LOCKED',
    key: 'problem.time.submissionLocked',
    message:
      'This time entry is locked. Contact the project owner or designated administrator before changing or submitting it.',
    remedy: 'contact_finance',
  },
  'Time entry changed or cannot be edited': {
    status: 409,
    code: 'TIME_DRAFT_CHANGED',
    key: 'problem.time.draftChanged',
    message:
      'This time entry changed while you were editing. Review the current draft before saving.',
    remedy: 'review_time',
  },
  'Only an unlocked never-submitted time draft can change': {
    status: 409,
    code: 'TIME_NOT_EDITABLE_DRAFT',
    key: 'problem.time.notEditableDraft',
    message:
      'Only an unlocked time draft that has never been submitted can be edited. Review the record or request a correction.',
    remedy: 'review_time',
  },
  'Active project assignment required': {
    status: 403,
    code: 'TIME_ASSIGNMENT_REQUIRED',
    key: 'problem.time.assignmentRequired',
    message:
      'Your current project access and assignment for this work date must both allow this entry. Contact the project owner to review access.',
    field: 'workDate',
    remedy: 'contact_project_owner',
  },
  'Project assignment access required': {
    status: 403,
    code: 'TIME_ASSIGNMENT_REQUIRED',
    key: 'problem.time.assignmentRequired',
    message:
      'Your current project access and assignment for this work date must both allow this entry. Contact the project owner to review access.',
    field: 'workDate',
    remedy: 'contact_project_owner',
  },
  'Operational project access required': {
    status: 403,
    code: 'TIME_PROJECT_NOT_OPERATIONAL',
    key: 'problem.time.projectNotOperational',
    message:
      'This project is no longer available for new time entries. Contact the project owner to review its status.',
    field: 'projectId',
    remedy: 'contact_project_owner',
  },
  'Current supplier project grant required': {
    status: 403,
    code: 'TIME_SUPPLIER_GRANT_EXPIRED',
    key: 'problem.time.supplierGrantExpired',
    message:
      'Your supplier project access changed while this form was open. Contact an owner to renew access before saving time.',
    remedy: 'contact_owner',
  },
  'Active worker assignment required': {
    status: 403,
    code: 'TIME_WORKER_ASSIGNMENT_REQUIRED',
    key: 'problem.time.workerAssignmentRequired',
    message:
      'The selected worker has no active assignment covering this work date. Review the worker and date.',
    field: 'workerId',
    remedy: 'review_worker_assignment',
  },
  'Time intervals cannot overlap for the same worker and date': {
    status: 400,
    code: 'TIME_INTERVAL_OVERLAP',
    key: 'problem.time.intervalOverlap',
    message:
      'This worker already has time recorded in the selected interval. Adjust the start or end time.',
    field: 'startTime',
    remedy: 'review_time',
  },
  'Identical time entry already exists': {
    status: 409,
    code: 'TIME_DUPLICATE_ENTRY',
    key: 'problem.time.duplicateEntry',
    message:
      'An identical time entry already exists for this worker and date. Review the saved time. If this is separate work, confirm below and save again.',
    field: 'summary',
    remedy: 'review_time',
  },
  'Time and expense retry has changed': {
    status: 409,
    code: 'TIME_EXPENSE_RETRY_CHANGED',
    key: 'problem.time.expenseRetryChanged',
    message:
      'This time and meal request was already used with different details. Review the saved drafts before trying again.',
    remedy: 'review_time',
  },
  'Time and expense request was withdrawn': {
    status: 409,
    code: 'TIME_EXPENSE_RETRY_WITHDRAWN',
    key: 'problem.time.expenseRetryWithdrawn',
    message:
      'This time and meal pair was withdrawn. Start a new entry if you need to record the work again.',
    remedy: 'review_time',
  },
  'Linked time and meal drafts must be submitted together': {
    status: 409,
    code: 'LINKED_DRAFT_SUBMIT_TOGETHER',
    key: 'problem.linkedDraft.submitTogether',
    message: 'Submit the linked time and meal drafts together from the weekly time review.',
    remedy: 'review_week',
  },
  'Linked time and meal drafts must be withdrawn before editing': {
    status: 409,
    code: 'LINKED_DRAFT_EDIT_TOGETHER',
    key: 'problem.linkedDraft.editTogether',
    message:
      'Withdraw both linked drafts, then create a new time and meal entry with the correct details.',
    remedy: 'review_time',
  },
  'A linked correction draft cannot be edited': {
    status: 409,
    code: 'TIME_CORRECTION_DRAFT_LOCKED',
    key: 'problem.time.correctionDraftLocked',
    message: 'This linked correction draft cannot be edited here. Review its correction record.',
    remedy: 'review_time',
  },
  'Returned, submitted, or approved time requires the reviewed correction path': {
    status: 409,
    code: 'TIME_CORRECTION_REQUIRED',
    key: 'problem.time.correctionRequired',
    message: 'Reviewed time cannot be deleted. Open the record and request an audited correction.',
    remedy: 'review_time',
  },
  'Locked or invoiced time is immutable and cannot be voided': {
    status: 409,
    code: 'TIME_LOCKED_OR_INVOICED',
    key: 'problem.time.lockedOrInvoiced',
    message:
      'This time entry cannot be withdrawn here. Contact the project owner or designated administrator.',
    remedy: 'contact_finance',
  },
  'This crew time is linked to an allocated receipt and cannot be deleted': {
    status: 409,
    code: 'TIME_ALLOCATED_RECEIPT',
    key: 'problem.time.allocatedReceipt',
    message:
      'This crew time is linked to an allocated receipt. Review the allocation and request a documented correction.',
    remedy: 'review_time',
  },
  'This crew time is linked to an allocated receipt; its work date cannot change': {
    status: 409,
    code: 'TIME_ALLOCATED_RECEIPT_DATE_LOCKED',
    key: 'problem.time.allocatedReceiptDateLocked',
    message:
      'The work date cannot change while this crew time is linked to an allocated receipt. Review the allocation and request a documented correction.',
    field: 'workDate',
    remedy: 'review_time',
  },
  'Time entry changed or cannot be deleted': {
    status: 409,
    code: 'TIME_DELETE_CHANGED',
    key: 'problem.time.deleteChanged',
    message: 'This time entry changed before deletion. Review its current state.',
    remedy: 'review_time',
  },
  'Time entry changed or cannot be discarded': {
    status: 409,
    code: 'TIME_DELETE_CHANGED',
    key: 'problem.time.deleteChanged',
    message: 'This time entry changed before deletion. Review its current state.',
    remedy: 'review_time',
  },
  'A time batch can contain only one entry per day': {
    status: 400,
    code: 'TIME_BATCH_DUPLICATE_DAY',
    key: 'problem.time.batchDuplicateDay',
    message:
      'The batch contains more than one entry for a day. Keep one entry per day and save again.',
    field: 'entries',
    remedy: 'review_week',
  },
  'Week start must be a Monday': {
    status: 400,
    code: 'TIME_WEEK_START_INVALID',
    key: 'problem.time.weekStartInvalid',
    message: 'Select a week that starts on Monday, then review its drafts before submitting.',
    field: 'weekStart',
    remedy: 'review_week',
  },
  'Minutes must be an integer from 0 to 1440': {
    status: 400,
    code: 'TIME_MINUTES_INVALID',
    key: 'problem.time.minutesInvalid',
    message: 'Enter actual hours between 0 and 24.',
    field: 'minutes',
    remedy: 'review_time',
  },
  'A worker cannot enter more than 1440 minutes per day': {
    status: 400,
    code: 'TIME_DAILY_LIMIT',
    key: 'problem.time.dailyLimit',
    message: 'This worker already has time on the selected day. Total time cannot exceed 24 hours.',
    field: 'workDate',
    remedy: 'review_time',
  },
  'Start and end time must be provided together': {
    status: 400,
    code: 'TIME_INTERVAL_INCOMPLETE',
    key: 'problem.time.intervalIncomplete',
    message: 'Enter both start and end time, or leave both empty.',
    field: 'startTime',
    remedy: 'review_time',
  },
  'End time must be later on the same day': {
    status: 400,
    code: 'TIME_INTERVAL_ORDER_INVALID',
    key: 'problem.time.intervalOrderInvalid',
    message: 'End time must be later than start time on the same day.',
    field: 'endTime',
    remedy: 'review_time',
  },
  'Break minutes must be an integer within the shift': {
    status: 400,
    code: 'TIME_BREAK_INVALID',
    key: 'problem.time.breakInvalid',
    message: 'Enter a valid break within the shift.',
    field: 'breakMinutes',
    remedy: 'review_time',
  },
  'Break minutes are invalid': {
    status: 400,
    code: 'TIME_BREAK_INVALID',
    key: 'problem.time.breakInvalid',
    message: 'Enter a valid break within the shift.',
    field: 'breakMinutes',
    remedy: 'review_time',
  },
  // Correction paths (sent-back entries fixed from the week/day sheet, /time/<id>).
  'Correction duration is invalid': {
    status: 400,
    code: 'TIME_CORRECTION_DURATION_INVALID',
    key: 'problem.time.correctionDurationInvalid',
    message: 'Enter hours between 0 and 24 and, with start and end times, a break shorter than the shift.',
    field: 'minutes',
    remedy: 'review_time',
  },
  'Change at least one operational field before creating a correction': {
    status: 400,
    code: 'TIME_CORRECTION_NO_CHANGE',
    key: 'problem.time.correctionNoChange',
    message: 'Change the hours, times or note before sending the correction.',
    field: 'minutes',
    remedy: 'review_time',
  },
  'A correction draft already exists for this original record': {
    status: 409,
    code: 'TIME_CORRECTION_EXISTS',
    key: 'problem.time.correctionExists',
    message: 'A correction for this entry already exists. Open it from the day to continue.',
    remedy: 'review_time',
  },
  'Correction field is not allowed': {
    status: 400,
    code: 'TIME_CORRECTION_FIELD_INVALID',
    key: 'problem.time.correctionFieldInvalid',
    message: 'This change cannot be made on a sent-back entry. Change only the hours, times or note.',
    remedy: 'review_time',
  },
  'Minutes must equal elapsed time less break minutes': {
    status: 400,
    code: 'TIME_DURATION_MISMATCH',
    key: 'problem.time.durationMismatch',
    message: 'Recorded hours must equal the time between start and end, less the break.',
    field: 'minutes',
    remedy: 'review_time',
  },
};

/** Domain-specific repository verdicts keep the same contract as other SvelteKit actions. */
export type OwnerAssignmentExtension = {
  projectId: string;
  workerId: string;
  date: string;
  projectLabel: string;
  personName: string;
  projectOpen: boolean;
};

/** The Owner-only "no assignment covers this day" problem raised by the repository. */
export function ownerAssignmentExtension(error: unknown): OwnerAssignmentExtension | null {
  if (!(error instanceof AccessDeniedError)) return null;
  const candidate = error as AccessDeniedError & {
    code?: unknown;
    ownerAssignment?: Partial<OwnerAssignmentExtension>;
  };
  const detail = candidate.ownerAssignment;
  if (candidate.code !== 'OWNER_ASSIGNMENT_EXTENSION_AVAILABLE' || !detail) return null;
  return {
    projectId: String(detail.projectId ?? ''),
    workerId: String(detail.workerId ?? ''),
    date: String(detail.date ?? ''),
    projectLabel: String(detail.projectLabel ?? ''),
    personName: String(detail.personName ?? ''),
    projectOpen: detail.projectOpen === true,
  };
}

export function timeActionFailure(
  error: unknown,
  values: Record<string, unknown> = {},
  params: ActionMessageParams = {},
) {
  const savedValues = safeTimeValues(values);
  const ownerAssignment = ownerAssignmentExtension(error);
  if (ownerAssignment)
    // Owner powers: the day is outside the person's assignment. The screen offers the
    // one-step "Extend/create the assignment and save" (resubmit with ensureAssignment).
    return actionFail(
      409,
      'problem.time.ownerAssignmentExtension',
      params,
      'This person has no assignment on this project for that day. Extend or create the assignment and save, or choose another day.',
      {
        code: 'OWNER_ASSIGNMENT_EXTENSION_AVAILABLE',
        values: savedValues,
        ownerAssignment,
        remedies: [{ id: 'review_time' }],
      },
    );
  if (
    error instanceof ValidationError ||
    error instanceof ConflictError ||
    error instanceof AccessDeniedError
  ) {
    const known = timeProblems[error.message];
    if (known) {
      const duplicateDate =
        error.message === 'Identical time entry already exists' &&
        typeof (error as ConflictError & { duplicateDate?: unknown }).duplicateDate === 'string'
          ? (error as ConflictError & { duplicateDate: string }).duplicateDate
          : undefined;
      return actionFail(
        known.status,
        known.key,
        {
          ...params,
          ...(duplicateDate ? { duplicateDate } : {}),
        },
        known.message,
        {
          code: known.code,
          values: savedValues,
          ...(known.field && Object.hasOwn(savedValues, known.field)
            ? { fields: { [known.field]: [known.key] } }
            : {}),
          remedies: [{ id: known.remedy }],
        },
      );
    }
  }
  return actionFailure(error, { values: savedValues });
}

const weekCategories = new Set([
  'regular',
  'commissioning',
  'overtime',
  'weekend_holiday',
  'travel',
  'standby',
  'remote_support',
  'training',
  'internal',
]);

/**
 * Hours text -> minutes. Accepts "8", "7.5", "7,5", "7:30", "7h30", "7h".
 * null = empty; undefined = invalid. Shared rules with the browser sheet.
 */
export { parseHoursText as weekCellMinutes } from '$lib/portal/sections/time-hours';

const invalidSheet = () =>
  actionFail(400, 'problem.time.sheetFile', {}, 'Use a PDF or photo of the signed sheet (up to 20 MB).', {
    code: 'TIME_SHEET_INVALID',
    remedies: [{ id: 'review_week' }],
  });

type WeekCellInput = {
  projectId: string;
  category: string;
  workDate: string;
  minutes: number | null;
  id?: string;
  version?: number;
  detail?: CellDetail;
};

export const timeActions = withOperationalActionNames({
  createTimeBatch: async ({ locals, request, params }: PortalActionEvent) => {
    if (params.section !== 'time')
      return actionFail(404, 'action.navigation.wrongSection', {}, 'Wrong section');
    const object = await formObject(request);
    const workerId = String(object.workerId ?? '');
    let rawEntries: unknown;
    if (object.batchForm === 'week_table') {
      const weekStart = object.weekStart;
      if (!realIsoDate(weekStart) || mondayOf(weekStart) !== weekStart)
        return timePrecheckFailure(
          'TIME_WEEK_START_INVALID',
          'problem.time.weekStartInvalid',
          'Select a week that starts on Monday, then review its drafts before submitting.',
          object,
          'weekStart',
          'review_week',
        );
      const dates = weekDates(weekStart);
      if (dates.some((date, index) => object[`workDate_${index}`] !== date))
        return timePrecheckFailure(
          'TIME_BATCH_ENTRIES_INVALID',
          'problem.time.batchEntriesInvalid',
          'The batch dates changed. Review the selected week and daily drafts before saving.',
          object,
          'entries',
          'review_week',
        );
      if (typeof object.entries === 'string' && object.entries) {
        try {
          rawEntries = JSON.parse(object.entries);
        } catch {
          return timePrecheckFailure(
            'TIME_BATCH_ENTRIES_INVALID',
            'problem.time.batchEntriesInvalid',
            'The batch entries could not be read. Review the daily drafts and save again.',
            object,
            'entries',
            'review_week',
          );
        }
      } else {
        const entries: Array<Record<string, unknown>> = [];
        for (const [index, date] of dates.entries()) {
          const hours = String(object[`hours_${index}`] ?? '').trim();
          const summary = String(object[`summary_${index}`] ?? '').trim();
          if (!hours && !summary) continue;
          const minutes = decimalHoursToMinutes(hours);
          if (minutes === null)
            return timePrecheckFailure(
              'TIME_BATCH_ENTRY_INVALID',
              'problem.time.batchEntryInvalid',
              'Enter valid decimal hours for each filled day before saving the batch.',
              object,
              `hours_${index}`,
              'review_week',
            );
          entries.push({
            projectId: object.projectId,
            workDate: date,
            category: object[`category_${index}`] ?? 'regular',
            minutes,
            summary,
          });
        }
        rawEntries = entries;
      }
      if (
        Array.isArray(rawEntries) &&
        rawEntries.some(
          (entry) =>
            !entry ||
            typeof entry !== 'object' ||
            !dates.includes(String((entry as Record<string, unknown>).workDate ?? '')),
        )
      )
        return timePrecheckFailure(
          'TIME_BATCH_ENTRY_INVALID',
          'problem.time.batchEntryInvalid',
          'A daily entry is outside the selected week. Review the dates before saving.',
          object,
          'entries',
          'review_week',
        );
    } else {
      try {
        rawEntries = JSON.parse(String(object.entries ?? ''));
      } catch {
        return timePrecheckFailure(
          'TIME_BATCH_ENTRIES_INVALID',
          'problem.time.batchEntriesInvalid',
          'The batch entries could not be read. Review the daily drafts and save again.',
          object,
          'entries',
          'review_week',
        );
      }
    }
    if (!Array.isArray(rawEntries) || rawEntries.length < 1 || rawEntries.length > 31)
      return timePrecheckFailure(
        'TIME_BATCH_COUNT_INVALID',
        'problem.time.batchCountInvalid',
        'Choose between 1 and 31 daily entries for this batch.',
        object,
        'entries',
        'review_week',
      );
    const parsed = rawEntries.map((entry) => timeInputSchema.safeParse(entry));
    if (parsed.some((entry) => !entry.success)) {
      const dates = object.batchForm === 'week_table' ? weekDates(String(object.weekStart)) : [];
      const fields = Object.assign(
        {},
        ...parsed.flatMap((entry, index) =>
          entry.success
            ? []
            : [
                weeklyRecoveryFields(
                  timeSchemaFailure(entry.error, object).data.fieldErrors,
                  String((rawEntries[index] as Record<string, unknown>)?.workDate ?? ''),
                  dates,
                  'time',
                ),
              ],
        ),
      );
      return actionFail(
        400,
        'problem.time.batchEntryInvalid',
        {},
        'A daily entry has invalid project, date, category, duration, or work details. Review the batch before saving.',
        {
          code: 'TIME_BATCH_ENTRY_INVALID',
          values: safeTimeValues(object),
          fieldErrors: fields,
          remedies: [{ id: 'review_week' }],
        },
      );
    }
    const context = openPortalRepository(locals);
    try {
      if (context.principal.role !== 'owner_admin')
        return timePrecheckFailure(
          'TIME_BATCH_OWNER_REQUIRED',
          'problem.time.batchOwnerRequired',
          'Only an owner can create time drafts for another worker. Contact the project owner to review access.',
          object,
          '',
          'contact_project_owner',
          403,
        );
      const result = context.repository.createTimeBatch(
        context.principal,
        workerId,
        parsed.map((entry) => entry.data!),
        { allowExactDuplicate: object.allowExactDuplicate === 'on' },
      );
      return actionSuccess(
        'action.time.batchDraftsSaved',
        { count: result.created.length },
        'Hours saved. Not sent for approval yet.',
      );
    } catch (error) {
      return timeActionFailure(error, object);
    } finally {
      context.sqlite.close();
    }
  },
  /** One timesheet for one worker and ISO week: save drafts, optionally submit. */
  saveTimeWeek: async ({ locals, request, params }: PortalActionEvent) => {
    if (params.section !== 'time')
      return actionFail(404, 'action.navigation.wrongSection', {}, 'Wrong section');
    const object = await formObject(request);
    const values = {
      weekStart: String(object.weekStart ?? ''),
      workerId: String(object.workerId ?? ''),
    };
    const weekStart = object.weekStart;
    if (!realIsoDate(weekStart) || mondayOf(weekStart) !== weekStart)
      return timePrecheckFailure(
        'TIME_WEEK_START_INVALID',
        'problem.time.weekStartInvalid',
        'Select a week that starts on Monday, then review its drafts before submitting.',
        values,
        'weekStart',
        'review_week',
      );
    const dates = new Set(weekDates(weekStart));
    let rawCells: unknown;
    let rawExpected: unknown;
    try {
      rawCells = JSON.parse(String(object.cells ?? '[]'));
      rawExpected = JSON.parse(String(object.expected ?? '[]'));
    } catch {
      rawCells = undefined;
    }
    const invalidBatch = () =>
      timePrecheckFailure(
        'TIME_BATCH_ENTRIES_INVALID',
        'problem.time.batchEntriesInvalid',
        'The batch entries could not be read. Review the daily drafts and save again.',
        values,
        'entries',
        'review_week',
      );
    if (!Array.isArray(rawCells) || rawCells.length > 300 || !Array.isArray(rawExpected))
      return invalidBatch();
    const cells: WeekCellInput[] = [];
    for (const raw of rawCells as unknown[]) {
      if (!raw || typeof raw !== 'object') return invalidBatch();
      const cell = raw as Record<string, unknown>;
      const projectId = String(cell.projectId ?? '');
      const category = String(cell.category ?? '');
      const workDate = String(cell.workDate ?? '');
      if (!projectId || projectId.length > 100 || !weekCategories.has(category) || !dates.has(workDate))
        return invalidBatch();
      const parsedDetail = parseCellDetail(cell.detail);
      if (!parsedDetail.ok)
        return actionFail(
          400,
          'problem.time.cellDetailInvalid',
          {},
          'Check the start, end and break of this day. Leave start and end empty to type hours only.',
          {
            code: 'TIME_CELL_DETAIL_INVALID',
            values,
            cell: { projectId, category, workDate },
            fieldErrors: { [`cell:${projectId}:${category}:${workDate}`]: ['problem.time.cellDetailInvalid'] },
            remedies: [{ id: 'review_week' }],
          },
        );
      // Start/end given: hours are computed (end - start - break), never typed twice.
      const minutes = parsedDetail.minutes ?? parseHoursText(cell.hours);
      if (minutes === undefined)
        return actionFail(
          400,
          'problem.time.batchEntryInvalid',
          {},
          'Enter valid decimal hours for each filled day before saving the batch.',
          {
            code: 'TIME_BATCH_ENTRY_INVALID',
            values,
            cell: { projectId, category, workDate },
            fieldErrors: { [`cell:${projectId}:${category}:${workDate}`]: ['problem.time.batchEntryInvalid'] },
            remedies: [{ id: 'review_week' }],
          },
        );
      const id = typeof cell.id === 'string' && cell.id ? cell.id : undefined;
      const version = Number(cell.version);
      if (id && (!Number.isInteger(version) || version < 1)) return invalidBatch();
      cells.push({
        projectId,
        category,
        workDate,
        minutes,
        ...(id ? { id, version } : {}),
        ...(parsedDetail.detail ? { detail: parsedDetail.detail } : {}),
      });
    }
    const expected = (rawExpected as unknown[]).flatMap((row) =>
      row &&
      typeof row === 'object' &&
      typeof (row as { id?: unknown }).id === 'string' &&
      Number.isInteger((row as { version?: unknown }).version)
        ? [{ id: (row as { id: string }).id, version: (row as { version: number }).version }]
        : [],
    );
    // "Save & approve" (owner logging for someone else): same save + submit,
    // then the standard operational approval of exactly those entries.
    const approve = object.intent === 'submit_approve' || object.intent === 'submit_day_approve';
    const submit = object.intent === 'submit' || object.intent === 'submit_approve';
    // One day "Save & send": save the day's cells, then submit that day's drafts.
    const dayIntent = object.intent === 'submit_day' || object.intent === 'submit_day_approve';
    const submitDay =
      dayIntent && realIsoDate(object.day) && dates.has(String(object.day))
        ? String(object.day)
        : undefined;
    if (dayIntent && !submitDay) return invalidBatch();
    const context = openPortalRepository(locals);
    const workerId = values.workerId || context.principal.userId;
    // Owner powers (2026-11-25): the Owner may approve any person's hours, his own included.
    if (approve && context.principal.role !== 'owner_admin') {
      context.sqlite.close();
      return actionFail(
        403,
        'problem.time.saveApproveOwnerOnly',
        {},
        'Only the owner can approve hours while logging them for another person.',
        { code: 'TIME_SAVE_APPROVE_OWNER_ONLY', values, remedies: [{ id: 'review_week' }] },
      );
    }
    // Ids already waiting before this request, so the result can say exactly
    // what this request sent or approved (never other pending entries).
    const submittedBefore = approve || submit
      ? new Set(
          (
            context.sqlite
              .prepare(
                `SELECT id FROM time_entry WHERE worker_id=? AND work_date BETWEEN ? AND ? AND approval_state='submitted'`,
              )
              .all(workerId, weekStart, [...dates].sort().at(-1)!) as Array<{ id: string }>
          ).map((row) => row.id),
        )
      : new Set<string>();
    try {
      const result = context.repository.saveTimeWeek(context.principal, {
        workerId,
        weekStart,
        cells,
        expected,
        submit,
        submitDay,
        correctionReason: typeof object.reason === 'string' ? object.reason : undefined,
        // Owner only (the repository refuses it for every other role).
        ensureAssignment:
          object.ensureAssignment === '1' && context.principal.role === 'owner_admin',
      });
      const saved = result.created + result.updated + result.removed + result.corrected;
      if (approve) {
        // Approve only what this request just sent (never other pending weeks).
        const sent = (
          context.sqlite
            .prepare(
              `SELECT id,minutes FROM time_entry WHERE worker_id=? AND work_date BETWEEN ? AND ? AND approval_state='submitted'${submitDay ? ' AND work_date=?' : ''}`,
            )
            .all(
              workerId,
              weekStart,
              [...dates].sort().at(-1)!,
              ...(submitDay ? [submitDay] : []),
            ) as Array<{ id: string; minutes: number }>
        ).filter((row) => !submittedBefore.has(row.id));
        let approvedMinutes = 0;
        try {
          // All or nothing, exactly like the Approvals bulk action.
          context.repository.withPmApprovalBatch(() =>
            withAssignmentFinanceTransaction(context.sqlite, () => {
              for (const row of sent) {
                context.repository.operationalApproveTime(context.principal, row.id, 'approved');
                approvedMinutes += Number(row.minutes) || 0;
              }
            }),
          );
        } catch (error) {
          approvedMinutes = 0;
          const failure = timeActionFailure(error, values);
          if (failure && typeof failure === 'object' && 'data' in failure && failure.data)
            Object.assign(failure.data as object, {
              messageKey: 'problem.time.sentNotApproved',
              message: 'Hours were saved and sent, but could not be approved here. Approve them in Approvals.',
            });
          return failure;
        }
        const hours = Math.round((approvedMinutes / 60) * 100) / 100;
        return actionSuccess(
          'action.time.savedAndApproved',
          { count: sent.length, hours },
          `${sent.length} time entries approved (${hours} h).`,
        );
      }
      if (submitDay)
        return actionSuccess('action.time.submitted', {}, 'Time submitted.');
      if (submit) {
        // Plain summary for the worker: "Week sent: 3 days, 24 h".
        const sent = (
          context.sqlite
            .prepare(
              `SELECT id,work_date,minutes FROM time_entry WHERE worker_id=? AND work_date BETWEEN ? AND ? AND approval_state='submitted'`,
            )
            .all(workerId, weekStart, [...dates].sort().at(-1)!) as Array<{
            id: string;
            work_date: string;
            minutes: number;
          }>
        ).filter((row) => !submittedBefore.has(row.id));
        const days = new Set(sent.map((row) => row.work_date)).size;
        const minutes = sent.reduce((sum, row) => sum + (Number(row.minutes) || 0), 0);
        const hours = clockHoursFromMinutes(minutes);
        return actionSuccess(
          days === 1 ? 'action.time.weekSentOneDay' : 'action.time.weekSent',
          { days, hours, timeSubmitted: result.submitted },
          days === 1 ? `Week sent: 1 day, ${hours} h.` : `Week sent: ${days} days, ${hours} h.`,
        );
      }
      // Only deletions (X2): say so instead of "Hours saved", which would sit
      // next to the screen's own "Deleted" confirmation.
      if (result.removed > 0 && result.created + result.updated + result.corrected === 0)
        return actionSuccess('action.time.hoursDeleted', { count: result.removed }, 'Hours deleted.');
      return actionSuccess(
        'action.time.batchDraftsSaved',
        { count: saved },
        'Hours saved. Not sent for approval yet.',
      );
    } catch (error) {
      const failure = timeActionFailure(error, values);
      const cell = (error as { weekCell?: unknown } | null)?.weekCell;
      if (cell && failure && typeof failure === 'object' && 'data' in failure && failure.data)
        Object.assign(failure.data as object, { cell });
      return failure;
    } finally {
      context.sqlite.close();
    }
  },
  /** Optional signed activity sheet (PDF/photo) for one worker's week on one project. */
  attachWeekSheet: async ({ locals, request, params }: PortalActionEvent) => {
    if (params.section !== 'time')
      return actionFail(404, 'action.navigation.wrongSection', {}, 'Wrong section');
    const object = await formObject(request);
    const weekStart = object.weekStart;
    const projectId = String(object.projectId ?? '').trim();
    const values = { weekStart: String(weekStart ?? ''), projectId };
    const sheetFail = (status: number, key: `problem.${string}`, message: string, code: string) =>
      actionFail(status, key, {}, message, {
        code,
        values,
        fieldErrors: { sheet: [key] },
        remedies: [{ id: 'review_week' }],
      });
    if (!realIsoDate(weekStart) || mondayOf(weekStart) !== weekStart || !projectId || projectId.length > 100)
      return invalidSheet();
    const context = openPortalRepository(locals);
    try {
      const workerId = String(object.workerId ?? '') || context.principal.userId;
      const worker = context.sqlite.prepare('SELECT name,email FROM user WHERE id=?').get(workerId) as
        | { name: string | null; email: string }
        | undefined;
      if (!worker) return invalidSheet();
      await storeSignedWeekSheet(context, {
        projectId,
        workerId,
        weekStart,
        file: object.sheet as File,
        workerName: worker.name || worker.email,
      });
      return actionSuccess('action.time.sheetAttached', {}, 'Signed sheet attached to the week.');
    } catch (error) {
      if (error instanceof SignedSheetInputError)
        return error.code === 'scope'
          ? sheetFail(403, 'problem.time.sheetScope', error.message, 'TIME_SHEET_SCOPE')
          : sheetFail(400, 'problem.time.sheetFile', 'Use a PDF or photo of the signed sheet (up to 20 MB).', 'TIME_SHEET_FILE');
      if (error instanceof ConflictError || (error instanceof Error && /existing content/i.test(error.message)))
        return sheetFail(409, 'problem.time.sheetDuplicate', 'This file is already stored. Choose the signed sheet for this week.', 'TIME_SHEET_DUPLICATE');
      return timeActionFailure(error, values);
    } finally {
      context.sqlite.close();
    }
  },
  /** Remove a signed sheet attached by mistake to a week not yet sent (T38). */
  removeWeekSheet: async ({ locals, request, params }: PortalActionEvent) => {
    if (params.section !== 'time')
      return actionFail(404, 'action.navigation.wrongSection', {}, 'Wrong section');
    const object = await formObject(request);
    const documentId = String(object.documentId ?? '').trim();
    if (!documentId || documentId.length > 100) return invalidSheet();
    const context = openPortalRepository(locals);
    try {
      removeSignedWeekSheet(context, documentId);
      return actionSuccess('action.time.sheetRemoved', {}, 'Signed sheet removed from the week.');
    } catch (error) {
      if (error instanceof SignedSheetInputError)
        return actionFail(
          error.code === 'sent' ? 409 : 403,
          error.code === 'sent' ? 'problem.time.sheetWeekSent' : 'problem.time.sheetRemoveScope',
          {},
          error.message,
          {
            code: error.code === 'sent' ? 'TIME_SHEET_WEEK_SENT' : 'TIME_SHEET_REMOVE_SCOPE',
            values: { documentId },
            fieldErrors: {},
            remedies: [{ id: 'review_week' }],
          },
        );
      return timeActionFailure(error, { documentId });
    } finally {
      context.sqlite.close();
    }
  },
  createTime: async ({ locals, request, params }: PortalActionEvent) => {
    if (params.section !== 'time')
      return actionFail(404, 'action.navigation.wrongSection', {}, 'Wrong section');
    const object = await formObject(request);
    const values = safeTimeValues(object);
    const workerId =
      typeof object.workerId === 'string' && object.workerId ? object.workerId : undefined;
    delete object.workerId;
    const withExpense = object.withExpense === 'on';
    delete object.withExpense;
    const requestId = typeof object.requestId === 'string' ? object.requestId : '';
    delete object.requestId;
    const expenseFields = {
      vendor: object.expenseVendor,
      category: object.expenseCategory,
      description: object.expenseDescription,
      currency: object.expenseCurrency,
      amountMinor: decimalToMinor(object.expenseAmount),
      whoPaid: object.expenseWhoPaid,
      occurredTimeLocal: object.expenseOccurredTimeLocal,
      paymentMethod: object.expensePaymentMethod,
    };
    for (const key of [
      'expenseVendor',
      'expenseCategory',
      'expenseDescription',
      'expenseCurrency',
      'expenseAmount',
      'expenseWhoPaid',
      'expenseOccurredTimeLocal',
      'expensePaymentMethod',
    ])
      delete object[key];
    const parsed = timeInputSchema.safeParse(object);
    if (!parsed.success) return timeSchemaFailure(parsed.error, values);
    const parsedExpense = withExpense
      ? expenseInputSchema.safeParse({
          ...expenseFields,
          projectId: parsed.data.projectId,
          spentOn: parsed.data.workDate,
          receiptRequired: false,
          paymentMethod: expenseFields.paymentMethod || undefined,
        })
      : null;
    if (withExpense && expenseFields.category !== 'meals')
      return actionFail(
        400,
        'problem.time.linkedExpenseMealsOnly',
        {},
        'Only meals can be added in Log time',
        {
          code: 'TIME_LINKED_EXPENSE_MEALS_ONLY',
          values,
          fieldErrors: { expenseCategory: ['problem.time.linkedExpenseMealsOnly'] },
          remedies: [{ id: 'review_time' }],
        },
      );
    if (withExpense && !/^[a-zA-Z0-9_-]{16,200}$/u.test(requestId))
      return timePrecheckFailure(
        'TIME_LINKED_MEAL_REQUEST_INVALID',
        'problem.time.linkedMealRequestInvalid',
        'The time and meal request ID is missing or invalid. Refresh the form, then review the entries before saving.',
        values,
        'requestId',
        'review_time',
      );
    if (!withExpense && !/^[a-zA-Z0-9_-]{16,200}$/u.test(requestId))
      return timePrecheckFailure(
        'TIME_SAVE_REQUEST_INVALID',
        'problem.time.saveRequestInvalid',
        'The time save request ID is missing or invalid. Reopen the form and review the details before saving.',
        values,
        'requestId',
        'review_time',
      );
    if (parsedExpense && !parsedExpense.success) {
      const fields = Object.fromEntries(
        Object.entries(parsedExpense.error.flatten().fieldErrors).map(([key, errors]) => [
          `expense${key[0]!.toUpperCase()}${key.slice(1).replace(/Minor$/u, '')}`,
          errors,
        ]),
      );
      return actionFail(
        400,
        'problem.time.linkedMealFieldsInvalid',
        {},
        'Review the highlighted meal details before saving the time and expense drafts.',
        {
          code: 'TIME_LINKED_MEAL_FIELDS_INVALID',
          values,
          fieldErrors: Object.fromEntries(
            Object.keys(fields).map((field) => [field, ['problem.time.linkedMealFieldsInvalid']]),
          ),
          remedies: [{ id: 'review_time' }],
        },
      );
    }
    const context = openPortalRepository(locals);
    try {
      if (parsedExpense?.success) {
        context.repository.createTimeWithExpense(
          context.principal,
          parsed.data,
          parsedExpense.data,
          requestId,
          workerId,
          { allowExactDuplicate: object.allowExactDuplicate === 'on' },
        );
        return actionSuccess('action.time.expenseDraftsSaved', {}, 'Time and expense drafts saved');
      }
      if (context.principal.role === 'auditor_read_only')
        throw new AccessDeniedError('Read-only role');
      const payloadHash = createHash('sha256')
        .update(
          JSON.stringify({
            workerId: workerId || context.principal.userId,
            entry: parsed.data,
          }),
        )
        .digest('hex');
      let began = false;
      let replayed = false;
      try {
        context.sqlite.exec('BEGIN IMMEDIATE');
        began = true;
        const prior = context.sqlite
          .prepare(
            "SELECT entity_id,details_json FROM audit_event WHERE actor_id=? AND action='time.create' AND json_extract(details_json,'$.timeRequestId')=? LIMIT 1",
          )
          .get(context.principal.userId, requestId) as
          | { entity_id: string; details_json: string }
          | undefined;
        if (prior) {
          const details = JSON.parse(prior.details_json) as { timePayloadHash: string };
          if (details.timePayloadHash !== payloadHash)
            throw new ConflictError('Time save retry has changed');
          // Replay returns existing operational truth only after current object
          // authorization; it never creates another row or changes its lifecycle.
          context.repository.timeDetail(context.principal, prior.entity_id);
          replayed = true;
        } else {
          const created = context.repository.createTimeEntry(
            context.principal,
            parsed.data,
            workerId,
            { allowExactDuplicate: object.allowExactDuplicate === 'on' },
          );
          recordAuditEvent(
            context.sqlite,
            context.principal,
            'time.create',
            'time_entry',
            created.id,
            {
              projectId: parsed.data.projectId,
              timeRequestId: requestId,
              timePayloadHash: payloadHash,
            },
          );
        }
        context.sqlite.exec('COMMIT');
        began = false;
      } catch (error) {
        if (began) context.sqlite.exec('ROLLBACK');
        throw error;
      }
      return actionSuccess(
        replayed ? 'action.time.draftAlreadySaved' : 'action.time.draftSaved',
        {},
        replayed ? 'Time draft already saved. No duplicate was created.' : 'Time draft saved',
      );
    } catch (error) {
      return timeActionFailure(error, values);
    } finally {
      context.sqlite.close();
    }
  },
  copyTimeLayout: async ({ locals, request, params }: PortalActionEvent) => {
    if (params.section !== 'time')
      return actionFail(404, 'action.navigation.wrongSection', {}, 'Wrong section');
    const object = await formObject(request);
    for (const field of ['sourceWeekStart', 'targetWeekStart'] as const)
      if (!realIsoDate(object[field]))
        return timePrecheckFailure(
          'TIME_COPY_WEEK_INVALID',
          'problem.time.copyWeekInvalid',
          'Select valid source and destination dates before copying a week layout.',
          object,
          field,
          'review_week',
        );
    const targetWeekStart = mondayOf(
      typeof object.targetWeekStart === 'string' ? object.targetWeekStart : null,
    );
    const sourceWeekStart = mondayOf(
      typeof object.sourceWeekStart === 'string' ? object.sourceWeekStart : null,
    );
    if (sourceWeekStart === targetWeekStart)
      return actionFail(400, 'problem.time.sourceWeekSame', {}, 'Choose a different source week', {
        code: 'TIME_SOURCE_WEEK_SAME',
        values: safeTimeValues(object),
        fieldErrors: { sourceWeekStart: ['problem.time.sourceWeekSame'] },
        remedies: [{ id: 'review_week' }],
      });
    const context = openPortalRepository(locals);
    try {
      const result = context.repository.copyOwnTimeLayout(
        context.principal,
        sourceWeekStart,
        targetWeekStart,
      );
      if (result.created === 0)
        return actionSuccess(
          'action.time.layoutNothingAdded',
          { sourceWeekStart, targetWeekStart },
          `No eligible entries from ${sourceWeekStart} were copied into ${targetWeekStart}. Check assignments and existing drafts.`,
        );
      return actionSuccess(
        'action.time.layoutCopied',
        { created: result.created, targetWeekStart },
        `${result.created} layout draft${result.created === 1 ? '' : 's'} added for ${targetWeekStart}; hours remain 0.`,
      );
    } catch (error) {
      return timeActionFailure(error, object);
    } finally {
      context.sqlite.close();
    }
  },
  updateTime: async ({ locals, request, params }: PortalActionEvent) => {
    if (params.section !== 'time')
      return actionFail(404, 'action.navigation.wrongSection', {}, 'Wrong section');
    const object = await formObject(request);
    const parsed = parseTimeUpdateForm(object);
    if (!parsed.success) return timeSchemaFailure(parsed.error, object);
    const context = openPortalRepository(locals);
    try {
      const interval =
        parsed.data.startTime !== undefined && parsed.data.endTime !== undefined
          ? {
              startTime: parsed.data.startTime,
              endTime: parsed.data.endTime,
              breakMinutes: parsed.data.breakMinutes ?? 0,
            }
          : {};
      context.repository.updateTimeEntry(context.principal, {
        id: parsed.data.id,
        version: parsed.data.version,
        workDate: parsed.data.workDate,
        category: parsed.data.category,
        activityCode: parsed.data.activityCode,
        minutes: parsed.data.minutes,
        summary: parsed.data.summary,
        ...interval,
      });
      return actionSuccess('action.time.draftUpdated', {}, 'Time draft updated');
    } catch (error) {
      return timeActionFailure(error, object);
    } finally {
      context.sqlite.close();
    }
  },
  submitTime: async ({ locals, request, params }: PortalActionEvent) => {
    if (params.section !== 'time')
      return actionFail(404, 'action.navigation.wrongSection', {}, 'Wrong section');
    const object = await formObject(request);
    const parsed = versionedRecordSchema.safeParse(object);
    if (!parsed.success) return timeSchemaFailure(parsed.error, object);
    const context = openPortalRepository(locals);
    try {
      context.repository.submitTime(context.principal, parsed.data.id, parsed.data.version);
      return actionSuccess('action.time.submitted', {}, 'Time submitted');
    } catch (error) {
      const status =
        error instanceof ConflictError &&
        error.message === 'Time entry is not a draft for submission'
          ? (
              context.sqlite
                .prepare('SELECT approval_state FROM time_entry WHERE id=?')
                .get(parsed.data.id) as { approval_state: string } | undefined
            )?.approval_state
          : undefined;
      return timeActionFailure(error, object, status ? { status } : {});
    } finally {
      context.sqlite.close();
    }
  },
  submitTimeWeek: async ({ locals, request, params }: PortalActionEvent) => {
    if (params.section !== 'time')
      return actionFail(404, 'action.navigation.wrongSection', {}, 'Wrong section');
    const object = await formObject(request);
    const workerId = String(object.workerId ?? '');
    const weekStart = String(object.weekStart ?? '');
    if (!realIsoDate(weekStart) || mondayOf(weekStart) !== weekStart)
      return timePrecheckFailure(
        'TIME_WEEK_START_INVALID',
        'problem.time.weekStartInvalid',
        'Select a week that starts on Monday, then review its drafts before submitting.',
        object,
        'weekStart',
        'review_week',
      );
    let expected: unknown;
    try {
      expected = JSON.parse(String(object.entries ?? ''));
    } catch {
      return timePrecheckFailure(
        'TIME_WEEK_SELECTION_INVALID',
        'problem.time.weekSelectionInvalid',
        'The selected week drafts are invalid. Review the current week and try again.',
        object,
        'entries',
        'review_week',
      );
    }
    if (
      !Array.isArray(expected) ||
      expected.length < 1 ||
      expected.length > 200 ||
      expected.some(
        (row) =>
          !row ||
          typeof row !== 'object' ||
          typeof row.id !== 'string' ||
          !Number.isInteger(row.version) ||
          row.version < 1,
      )
    )
      return timePrecheckFailure(
        'TIME_WEEK_SELECTION_INVALID',
        'problem.time.weekSelectionInvalid',
        'The selected week drafts are invalid. Review the current week and try again.',
        object,
        'entries',
        'review_week',
      );
    const context = openPortalRepository(locals);
    try {
      const result = context.repository.submitTimeWeek(
        context.principal,
        workerId,
        weekStart,
        expected as Array<{ id: string; version: number }>,
      );
      // Linked meals are mentioned only when there were some.
      return result.mealsSubmitted
        ? actionSuccess(
            'action.time.weekSubmitted',
            result,
            `Week sent for approval: ${result.timeSubmitted} hour entries and ${result.mealsSubmitted} meal expenses.`,
          )
        : actionSuccess('action.time.weekSentPlain', result, 'Week sent for approval.');
    } catch (error) {
      return timeActionFailure(error, object);
    } finally {
      context.sqlite.close();
    }
  },
  deleteTime: async ({ locals, request, params }: PortalActionEvent) => {
    if (params.section !== 'time' && params.section !== 'approvals')
      return actionFail(404, 'action.navigation.wrongSection', {}, 'Wrong section');
    const object = await formObject(request);
    const parsed = versionedRecordSchema.safeParse(object);
    if (!parsed.success) return timeSchemaFailure(parsed.error, object);
    const context = openPortalRepository(locals);
    try {
      context.repository.deleteTime(context.principal, parsed.data.id, parsed.data.version);
      return actionSuccess('action.time.removedOrVoided', {}, 'Time entry removed/voided');
    } catch (error) {
      return timeActionFailure(error, object);
    } finally {
      context.sqlite.close();
    }
  },
});
