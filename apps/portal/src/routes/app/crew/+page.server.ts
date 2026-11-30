import { randomUUID } from 'node:crypto';
import { error, isRedirect, redirect } from '@sveltejs/kit';
import { parseMajorToMinor } from '@ja/billing-engine';
import {
  AccessDeniedError,
  CrewGrantMemberError,
  CrewLeaderRepository,
  CrewReceiptAmountError,
  CrewSharedExpenseAllocationRepository,
  ConflictError,
  type CrewWeekCellInput,
  type CrewWeekView,
  ValidationError,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import type { ProblemData } from '$lib/problem/contract';
import {
  actionFail,
  actionFailure,
  type ActionMessageKey,
} from '$lib/server/actions/action-message';
import type { Actions, PageServerLoad } from './$types';
import { parseHoursText } from '$lib/portal/sections/time-hours';

const shiftIsoDate = (date: string, days: number): string => {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};
/** Monday of the ISO week holding `date`. */
const crewWeekStart = (date: string): string => {
  const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return shiftIsoDate(date, -((day + 6) % 7));
};

type CrewOperation =
  | 'grant'
  | 'revoke'
  | 'createBatch'
  | 'submit'
  | 'allocateReceipt'
  | 'submitDrafts'
  | 'saveWeek';
type CrewProblem = {
  code: string;
  key: ActionMessageKey;
  message: string;
  field?: string;
  remedy: string;
  status: number;
};
const crewProblems: Record<string, CrewProblem> = {
  'Crew chief access required': {
    status: 403,
    code: 'CREW_CHIEF_ROLE_REQUIRED',
    key: 'problem.crew.chiefRoleRequired',
    message:
      'Crew time entry requires an active crew chief role. Contact the project owner to review access.',
    remedy: 'contact_project_owner',
  },
  'Owner administration required': {
    status: 403,
    code: 'CREW_OWNER_ROLE_REQUIRED',
    key: 'problem.crew.ownerRoleRequired',
    message:
      'Only the project owner can change crew delegations. Contact the owner for assistance.',
    remedy: 'contact_project_owner',
  },
  'Active account required': {
    status: 403,
    code: 'CREW_ACCOUNT_INACTIVE',
    key: 'problem.crew.accountInactive',
    message: 'Your account is no longer active for this action. Contact the project owner.',
    remedy: 'contact_project_owner',
  },
  'Live authenticated session required': {
    status: 401,
    code: 'CREW_SESSION_EXPIRED',
    key: 'problem.crew.sessionExpired',
    message: 'Your crew session ended. Sign in again, then review saved crew time before retrying.',
    remedy: 'sign_in_again',
  },
  'Crew time entry access required': {
    status: 403,
    code: 'CREW_TIME_ACCESS_REQUIRED',
    key: 'problem.crew.timeAccessRequired',
    message:
      'This crew time entry is unavailable under your current delegation. Review your crew entries or contact the project owner.',
    remedy: 'review_crew_day',
  },
  'Crew time entry delegation changed': {
    status: 403,
    code: 'CREW_DELEGATION_CHANGED',
    key: 'problem.crew.timeDelegationChanged',
    message:
      'The crew delegation changed after this form opened. Contact the project owner to review access.',
    remedy: 'contact_project_owner',
  },
  'Valid project timezone required for crew access': {
    status: 409,
    code: 'CREW_PROJECT_TIMEZONE_REQUIRED',
    key: 'problem.crew.projectTimezoneRequired',
    message:
      'The project needs a valid timezone before crew access can be checked. Contact the project owner.',
    remedy: 'contact_project_owner',
  },
  'Choose shared or individual hours': {
    status: 400,
    code: 'CREW_HOUR_MODE_REQUIRED',
    key: 'problem.crew.hourModeRequired',
    message: 'Choose shared hours or individual hours for this crew entry.',
    field: 'mode',
    remedy: 'review_crew_day',
  },
  'Batch request is too short': {
    status: 400,
    code: 'CREW_BATCH_REQUEST_INVALID',
    key: 'problem.crew.batchRequestInvalid',
    message:
      'Refresh this form before saving crew time. Your entered hours can be copied into the new form.',
    remedy: 'review_crew_day',
  },
  'Batch request is required': {
    status: 400,
    code: 'CREW_BATCH_REQUEST_REQUIRED',
    key: 'problem.crew.batchRequestRequired',
    message:
      'The crew batch request is missing or invalid. Review saved crew time, then start a new batch.',
    remedy: 'review_crew_day',
  },
  'Crew duration entries cannot include an inferred clock interval': {
    status: 400,
    code: 'CREW_INTERVAL_NOT_ALLOWED',
    key: 'problem.crew.intervalNotAllowed',
    message:
      'Crew batch hours cannot include a start or end time inferred from duration. Enter actual hours for each worker.',
    remedy: 'review_crew_day',
  },
  'Shared receipt request ID is invalid': {
    status: 400,
    code: 'CREW_RECEIPT_REQUEST_INVALID',
    key: 'problem.crew.receiptRequestInvalid',
    message:
      'Refresh this form before allocating the receipt. Review existing allocations before trying again.',
    remedy: 'review_receipts',
  },
  'Receipt access required': {
    status: 403,
    code: 'CREW_RECEIPT_ACCESS_REQUIRED',
    key: 'problem.crew.receiptAccessRequired',
    message: 'This receipt is unavailable under your current crew access. Review current receipts.',
    remedy: 'review_receipts',
  },
  'Shared receipt needs one worker or company payer': {
    status: 400,
    code: 'CREW_RECEIPT_PAYER_INVALID',
    key: 'problem.crew.receiptPayerInvalid',
    message:
      'A shared receipt must have one worker or the company as its payer. Review the receipt before allocation.',
    field: 'expenseId',
    remedy: 'review_receipts',
  },
  'Receipt amount is invalid': {
    status: 400,
    code: 'CREW_RECEIPT_AMOUNT_INVALID',
    key: 'problem.crew.receiptAmountInvalid',
    message: 'The receipt amount is invalid for allocation. Review the saved receipt.',
    field: 'expenseId',
    remedy: 'review_receipts',
  },
  'Enter a valid amount for each receipt allocation': {
    status: 400,
    code: 'CREW_RECEIPT_AMOUNT_FORMAT_INVALID',
    key: 'problem.crew.receiptAmountFormatInvalid',
    message:
      'Enter a positive amount in the receipt currency for each allocation. Use whole amounts for currencies without decimals.',
    field: 'timeEntryIds',
    remedy: 'review_receipts',
  },
  'Each receipt allocation must be positive': {
    status: 400,
    code: 'CREW_RECEIPT_AMOUNT_FORMAT_INVALID',
    key: 'problem.crew.receiptAmountFormatInvalid',
    message:
      'Enter a positive amount in the receipt currency for each allocation. Use whole amounts for currencies without decimals.',
    field: 'timeEntryIds',
    remedy: 'review_receipts',
  },
  'Choose at least one draft to send': {
    status: 400,
    code: 'CREW_DRAFTS_REQUIRED',
    key: 'problem.crew.draftsRequired',
    message: 'Choose at least one draft to send.',
    field: 'draft',
    remedy: 'review_crew_day',
  },
  'Confirm the crew drafts were checked': {
    status: 400,
    code: 'CREW_DRAFTS_REVIEW_REQUIRED',
    key: 'problem.crew.draftsReviewRequired',
    message: 'Check the hours in the table and tick “I checked these hours” before sending them.',
    field: 'reviewed',
    remedy: 'review_crew_day',
  },
  'Active crew delegation already exists': {
    status: 409,
    code: 'CREW_DELEGATION_EXISTS',
    key: 'problem.crew.delegationExists',
    message:
      'These workers already have an active crew delegation. Review it before adding another.',
    remedy: 'review_delegations',
  },
  'Both people must be assigned to the project on the start date': {
    status: 403,
    code: 'CREW_ASSIGNMENT_REQUIRED',
    key: 'problem.crew.assignmentRequired',
    message:
      'Both workers need active project assignments on the delegation start date. Contact the project owner to review assignments.',
    field: 'startsOn',
    remedy: 'contact_project_owner',
  },
  'Active project crew delegation required': {
    status: 403,
    code: 'CREW_DELEGATION_NOT_ACTIVE',
    key: 'problem.crew.delegationNotActive',
    message:
      'This crew delegation or a project assignment is no longer active for the selected date. Contact the project owner.',
    field: 'workDate',
    remedy: 'contact_project_owner',
  },
  'Active worker accounts required': {
    status: 403,
    code: 'CREW_WORKER_INACTIVE',
    key: 'problem.crew.workerInactive',
    message:
      'Both selected workers need active accounts. Contact the project owner to review access.',
    remedy: 'contact_project_owner',
  },
  'Chief and worker must be different people': {
    status: 400,
    code: 'CREW_SAME_PERSON',
    key: 'problem.crew.samePerson',
    message: 'Choose different people for the chief and team member.',
    field: 'workerUserId',
    remedy: 'review_delegations',
  },
  'End date must follow start date': {
    status: 400,
    code: 'CREW_DATE_ORDER_INVALID',
    key: 'problem.crew.dateOrderInvalid',
    message: 'The end date must follow the start date.',
    field: 'endsOn',
    remedy: 'review_delegations',
  },
  'Start date must be a date': {
    status: 400,
    code: 'CREW_GRANT_START_DATE_INVALID',
    key: 'problem.crew.grantStartDateInvalid',
    message: 'Enter a valid calendar start date for the crew delegation in YYYY-MM-DD format.',
    field: 'startsOn',
    remedy: 'review_delegations',
  },
  'Start date must be a real date': {
    status: 400,
    code: 'CREW_GRANT_START_DATE_INVALID',
    key: 'problem.crew.grantStartDateInvalid',
    message: 'Enter a valid calendar start date for the crew delegation in YYYY-MM-DD format.',
    field: 'startsOn',
    remedy: 'review_delegations',
  },
  'End date must be a date': {
    status: 400,
    code: 'CREW_GRANT_END_DATE_INVALID',
    key: 'problem.crew.grantEndDateInvalid',
    message: 'Enter a valid calendar end date for the crew delegation in YYYY-MM-DD format.',
    field: 'endsOn',
    remedy: 'review_delegations',
  },
  'End date must be a real date': {
    status: 400,
    code: 'CREW_GRANT_END_DATE_INVALID',
    key: 'problem.crew.grantEndDateInvalid',
    message: 'Enter a valid calendar end date for the crew delegation in YYYY-MM-DD format.',
    field: 'endsOn',
    remedy: 'review_delegations',
  },
  'Reverse crew delegation already exists': {
    status: 409,
    code: 'CREW_DELEGATION_REVERSE',
    key: 'problem.crew.reverseDelegation',
    message:
      'This team member is already the chief of the person you chose. Two people cannot be each other’s chief on the same project.',
    field: 'workerUserIds',
    remedy: 'review_delegations',
  },
  'Choose at least one team member': {
    status: 400,
    code: 'CREW_GRANT_MEMBERS_REQUIRED',
    key: 'problem.crew.grantMembersRequired',
    message: 'Choose at least one team member for this chief.',
    field: 'workerUserIds',
    remedy: 'review_delegations',
  },
  'Active crew delegation not found': {
    status: 409,
    code: 'CREW_DELEGATION_RECORD_CHANGED',
    key: 'problem.crew.delegationChanged',
    message: 'This delegation was already changed or revoked. Review current delegations.',
    remedy: 'review_delegations',
  },
  'Batch request was used with different values': {
    status: 409,
    code: 'CREW_BATCH_RETRY_CHANGED',
    key: 'problem.crew.batchRetryChanged',
    message:
      'This request ID was already used with different hours. Review saved crew time before submitting again.',
    remedy: 'review_crew_day',
  },
  'Select 1 to 100 crew members': {
    status: 400,
    code: 'CREW_MEMBERS_REQUIRED',
    key: 'problem.crew.membersRequired',
    message: 'Select between one and 100 assigned crew members.',
    field: 'workerIds',
    remedy: 'review_crew_day',
  },
  'Enter valid shared minutes': {
    status: 400,
    code: 'CREW_SHARED_HOURS_INVALID',
    key: 'problem.crew.sharedHoursInvalid',
    message: 'Enter shared hours greater than zero and no more than 24 for each selected worker.',
    field: 'sharedHours',
    remedy: 'review_crew_day',
  },
  'Enter valid minutes for each crew member': {
    status: 400,
    code: 'CREW_INDIVIDUAL_HOURS_INVALID',
    key: 'problem.crew.individualHoursInvalid',
    message: 'Enter valid hours for every selected worker.',
    field: 'workerIds',
    remedy: 'review_crew_day',
  },
  'Time entry changed or cannot be submitted': {
    status: 409,
    code: 'CREW_TIME_SUBMISSION_CHANGED',
    key: 'problem.crew.timeSubmissionChanged',
    message:
      'This crew time changed or is no longer a draft. Review the current entry before submitting.',
    remedy: 'review_crew_day',
  },
  'Shared receipt retry has changed': {
    status: 409,
    code: 'CREW_RECEIPT_RETRY_CHANGED',
    key: 'problem.crew.receiptRetryChanged',
    message:
      'This receipt allocation request was already used with different amounts. Review existing allocations.',
    remedy: 'review_receipts',
  },
  'Choose 2 to 100 crew time rows': {
    status: 400,
    code: 'CREW_RECEIPT_ROWS_REQUIRED',
    key: 'problem.crew.receiptRowsRequired',
    message: 'Select two to 100 crew time rows for this shared receipt.',
    field: 'timeEntryIds',
    remedy: 'review_receipts',
  },
  'Each selected crew time row needs a distinct positive amount': {
    status: 400,
    code: 'CREW_RECEIPT_AMOUNTS_INVALID',
    key: 'problem.crew.receiptAmountsInvalid',
    message: 'Enter a positive amount for each distinct crew time row.',
    field: 'timeEntryIds',
    remedy: 'review_receipts',
  },
  'Unallocated chief-entered receipt required': {
    status: 409,
    code: 'CREW_RECEIPT_UNAVAILABLE',
    key: 'problem.crew.receiptUnavailable',
    message: 'The receipt is no longer an unallocated draft you entered. Review current receipts.',
    field: 'expenseId',
    remedy: 'review_receipts',
  },
  'Crew time and receipt project/date must match': {
    status: 403,
    code: 'CREW_RECEIPT_SCOPE_MISMATCH',
    key: 'problem.crew.receiptScopeMismatch',
    message:
      'The selected time rows and receipt must belong to the same project and date. Review both records.',
    field: 'timeEntryIds',
    remedy: 'review_receipts',
  },
  'Crew allocations must equal the receipt amount exactly': {
    status: 400,
    code: 'CREW_RECEIPT_TOTAL_MISMATCH',
    key: 'problem.crew.receiptTotalMismatch',
    message: 'The allocation amounts must add up to the receipt amount exactly.',
    field: 'timeEntryIds',
    remedy: 'review_receipts',
  },
  'Allocate the shared receipt to at least two different workers': {
    status: 400,
    code: 'CREW_RECEIPT_WORKERS_REQUIRED',
    key: 'problem.crew.receiptWorkersRequired',
    message: 'Allocate the shared receipt to at least two different workers.',
    field: 'timeEntryIds',
    remedy: 'review_receipts',
  },
  'Include the receipt payer/attribution worker in the allocation': {
    status: 400,
    code: 'CREW_RECEIPT_PAYER_REQUIRED',
    key: 'problem.crew.receiptPayerRequired',
    message: 'Include the receipt’s payer or attributed worker in the allocation.',
    field: 'timeEntryIds',
    remedy: 'review_receipts',
  },
  'Include the time row already linked to this receipt': {
    status: 400,
    code: 'CREW_RECEIPT_LINKED_TIME_REQUIRED',
    key: 'problem.crew.receiptLinkedTimeRequired',
    message: 'Include the time row already linked to this receipt.',
    field: 'timeEntryIds',
    remedy: 'review_receipts',
  },
};

export function _crewPageActionFailure(
  error: unknown,
  operation: CrewOperation,
  values: Record<string, string>,
  workerIds: string[] = [],
  timeEntryIds: string[] = [],
) {
  const extras = { operation, actionName: operation, values, workerIds, timeEntryIds };
  // Review 2026-11-29 (#31): a multi-member grant names the member that failed.
  if (error instanceof CrewGrantMemberError) {
    const known = crewProblems[error.original.message];
    if (known)
      return actionFail(known.status, known.key, {}, known.message, {
        ...extras,
        code: known.code,
        remedies: [{ id: known.remedy }],
        fieldErrors: 'field' in known && known.field ? { [known.field]: [known.key] } : {},
        failedWorker: error.workerName,
      });
    return actionFailure(error.original, { ...extras, failedWorker: error.workerName });
  }
  // CC-3: the 24 h cap and other per-worker refusals name the worker (and the day).
  const blocked =
    (error instanceof ValidationError || error instanceof ConflictError) &&
    /^No crew time was saved\. (.+): ([^:]+)$/u.exec(error.message);
  if (blocked && blocked[2] === 'A worker cannot enter more than 1440 minutes per day')
    return actionFail(
      409,
      'problem.crew.dailyCapExceeded',
      { worker: blocked[1]!, date: values.workDate ?? '' },
      `No crew time was saved: ${blocked[1]} would have more than 24 hours on ${values.workDate ?? ''}. Check the hours already logged that day.`,
      {
        ...extras,
        code: 'CREW_DAILY_CAP_EXCEEDED',
        remedies: [{ id: 'review_crew_day' }],
        fieldErrors: {},
      },
    );
  if (blocked && blocked[2] !== 'Identical time entry already exists' && !crewProblems[blocked[2]!])
    return actionFail(
      409,
      'problem.crew.batchWorkerBlockedNamed',
      { worker: blocked[1]! },
      `No crew time was saved because ${blocked[1]} has a date, assignment, or existing time conflict. Review that worker and the current entries.`,
      {
        ...extras,
        code: 'CREW_BATCH_WORKER_BLOCKED',
        remedies: [{ id: 'review_crew_day' }],
        fieldErrors: {},
      },
    );
  if (
    error instanceof ValidationError ||
    error instanceof ConflictError ||
    error instanceof AccessDeniedError
  ) {
    const message = error.message;
    const known =
      crewProblems[message] ??
      (message.startsWith('No crew time was saved. ') &&
      message.endsWith(': Identical time entry already exists')
        ? {
            status: 409,
            code: 'CREW_DUPLICATE_TIME',
            key: 'problem.crew.duplicateTime' as ActionMessageKey,
            message:
              'A selected worker already has identical time for this date. Review the saved row. If this is separate work, confirm below and save again.',
            remedy: 'review_crew_day',
          }
        : message.startsWith('No crew time was saved. ')
          ? {
              status: 409,
              code: 'CREW_BATCH_WORKER_BLOCKED',
              key: 'problem.crew.batchWorkerBlocked' as ActionMessageKey,
              message:
                'No crew time was saved because a selected worker has a date, assignment, or existing time conflict. Review that worker and the current entries.',
              remedy: 'review_crew_day',
            }
          : message.startsWith('Crew member hours:')
            ? {
                status: 400,
                code: 'CREW_INDIVIDUAL_HOURS_INVALID',
                key: 'problem.crew.individualHoursInvalid' as ActionMessageKey,
                message: 'Enter valid hours for every selected worker.',
                field: 'workerIds',
                remedy: 'review_crew_day',
              }
            : message.startsWith('Shared hours:')
              ? crewProblems['Enter valid shared minutes']
              : null);
    if (known) {
      let fieldErrors = 'field' in known && known.field ? { [known.field]: [known.key] } : {};
      if (known.code === 'CREW_INDIVIDUAL_HOURS_INVALID') {
        fieldErrors = Object.fromEntries(
          workerIds.flatMap((id) => {
            try {
              // Browser review 2026-11-30: also pin a readable but impossible value
              // (0, or more than 24 h such as "25") to that member's field.
              const minutes = minutesFromHours(values[`hours_${id}`] ?? '', 'Crew member hours');
              return minutes > 0 && minutes <= 24 * 60 ? [] : [[`hours_${id}`, [known.key]]];
            } catch {
              return [[`hours_${id}`, [known.key]]];
            }
          }),
        );
      }
      if (
        ['CREW_RECEIPT_AMOUNT_FORMAT_INVALID', 'CREW_RECEIPT_AMOUNTS_INVALID'].includes(known.code)
      ) {
        const invalidIds =
          error instanceof CrewReceiptAmountError
            ? error.timeEntryIds
            : timeEntryIds.filter(
                (id) => (parseMajorToMinor(values[`amount_${id}`] ?? '', 'USD') ?? 0n) <= 0n,
              );
        fieldErrors = Object.fromEntries(invalidIds.map((id) => [`amount_${id}`, [known.key]]));
      }
      if (known.code === 'CREW_RECEIPT_TOTAL_MISMATCH')
        fieldErrors = Object.fromEntries(timeEntryIds.map((id) => [`amount_${id}`, [known.key]]));
      return actionFail(known.status, known.key, {}, known.message, {
        ...extras,
        code: known.code,
        remedies: [{ id: known.remedy }],
        fieldErrors,
      });
    }
  }
  return actionFailure(error, {
    ...extras,
    ...(operation === 'allocateReceipt' ? { remedies: [{ id: 'review_receipts' }] } : {}),
  });
}

function validDate(result: string): boolean {
  const parsed = new Date(`${result}T00:00:00.000Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/u.test(result) &&
    Number.isFinite(parsed.valueOf()) &&
    parsed.toISOString().slice(0, 10) === result
  );
}

function crewDayProblem(
  code: string,
  messageKey: ProblemData['messageKey'],
  message: string,
  fieldErrors: ProblemData['fieldErrors'],
  remedy: ProblemData['remedies'][number]['id'],
  correlationId?: string,
): ProblemData {
  return {
    code,
    messageKey,
    message,
    params: {},
    fieldErrors,
    remedies: [{ id: remedy }],
    correlationId: correlationId || randomUUID(),
  };
}

function resolveCrewDayFilter(
  url: URL,
  projects: readonly { id: string; name: string }[],
  owner: boolean,
  correlationId?: string,
) {
  const projectValues = url.searchParams.getAll('project');
  const dateValues = url.searchParams.getAll('date');
  // A missing filter may use a default. An explicitly empty or stale filter
  // remains visible so the user can correct it instead of losing the choice.
  const projectId = projectValues[0] ?? projects[0]?.id ?? '';
  const workDate = dateValues[0] ?? new Date().toISOString().slice(0, 10);
  const projectDuplicate = projectValues.length > 1;
  const dateDuplicate = dateValues.length > 1;
  const projectUnavailable = Boolean(
    projectId && !projects.some((project) => project.id === projectId),
  );
  const projectRequired = !projectId;
  const dateInvalid = !validDate(workDate);
  const fieldErrors: Record<string, string[]> = {};
  if (projectDuplicate || projectUnavailable || projectRequired)
    fieldErrors.project = [
      ...(projectDuplicate ? ['problem.crew.dayProjectDuplicate'] : []),
      ...(projectUnavailable
        ? [
            owner
              ? 'problem.crew.dayProjectUnavailableOwner'
              : 'problem.crew.dayProjectUnavailableChief',
          ]
        : []),
      ...(projectRequired
        ? [
            projects.length
              ? 'problem.crew.dayProjectSelectionRequired'
              : owner
                ? 'problem.crew.dayProjectRequiredOwner'
                : 'problem.crew.dayProjectRequiredChief',
          ]
        : []),
    ];
  if (dateDuplicate || dateInvalid)
    fieldErrors.date = [
      ...(dateDuplicate ? ['problem.crew.dayDateDuplicate'] : []),
      ...(dateInvalid ? ['problem.crew.dayDateInvalid'] : []),
    ];
  const primary = projectDuplicate
    ? {
        code: 'CREW_DAY_PROJECT_DUPLICATE',
        key: 'problem.crew.dayProjectDuplicate' as const,
        message: 'The project filter was supplied more than once. Keep one project selection.',
        remedy: 'correct_field',
      }
    : dateDuplicate
      ? {
          code: 'CREW_DAY_DATE_DUPLICATE',
          key: 'problem.crew.dayDateDuplicate' as const,
          message: 'The work date was supplied more than once. Keep one date.',
          remedy: 'correct_field',
        }
      : projectUnavailable
        ? {
            code: owner
              ? 'CREW_DAY_PROJECT_UNAVAILABLE_OWNER'
              : 'CREW_DAY_PROJECT_UNAVAILABLE_CHIEF',
            key: owner
              ? ('problem.crew.dayProjectUnavailableOwner' as const)
              : ('problem.crew.dayProjectUnavailableChief' as const),
            message: owner
              ? 'This project is no longer available for crew work. Choose an available project or review its current status.'
              : 'Your crew access to this project changed, or the project is no longer available for crew work. Choose an available project or contact the project owner.',
            remedy: owner ? 'review_projects' : 'contact_project_owner',
          }
        : projectRequired
          ? projects.length
            ? {
                code: 'CREW_DAY_PROJECT_SELECTION_REQUIRED',
                key: 'problem.crew.dayProjectSelectionRequired' as const,
                message: 'Choose an available project to view crew work.',
                remedy: 'correct_field',
              }
            : {
                code: owner ? 'CREW_DAY_PROJECT_REQUIRED_OWNER' : 'CREW_DAY_PROJECT_REQUIRED_CHIEF',
                key: owner
                  ? ('problem.crew.dayProjectRequiredOwner' as const)
                  : ('problem.crew.dayProjectRequiredChief' as const),
                message: owner
                  ? 'No project is available for crew work. Review project status and assignments before assigning a crew chief.'
                  : 'No active crew delegation is available. Contact the project owner to review your access.',
                remedy: owner ? 'review_projects' : 'contact_project_owner',
              }
          : dateInvalid
            ? {
                code: 'CREW_DAY_DATE_INVALID',
                key: 'problem.crew.dayDateInvalid' as const,
                message: 'Enter a real work date in YYYY-MM-DD format to view crew time.',
                remedy: 'correct_field',
              }
            : null;
  return {
    projectId,
    workDate,
    filterProblem: primary
      ? crewDayProblem(
          primary.code,
          primary.key,
          primary.message,
          fieldErrors,
          primary.remedy,
          correlationId,
        )
      : null,
  };
}

/** Same any-minute parser as the Time screen: "7.5", "7,5", "8:15", "7h30". */
function minutesFromHours(value: string, label: string): number {
  const minutes = parseHoursText(value);
  if (minutes === undefined) throw new ValidationError(`${label}: enter hours such as 7.5`);
  if (minutes === null || minutes < 1 || minutes > 1440)
    throw new ValidationError(`${label}: enter more than zero and no more than 24 hours`);
  return minutes;
}

type CrewCopySource = {
  date: string;
  category: string;
  rows: { workerId: string; minutes: number }[];
} | null;

/**
 * #51: the chief's most recent earlier day with crew hours (up to 14 days back),
 * limited to members who are still on the crew on the selected date. Hours and
 * category only; the activity text is not copied.
 */
function crewCopySource(
  crew: CrewLeaderRepository,
  principal: Parameters<CrewLeaderRepository['entries']>[0],
  projectId: string,
  workDate: string,
  assigned: readonly { id: string }[],
): CrewCopySource {
  if (!assigned.length) return null;
  const earlier = crew
    .entries(principal, projectId, shiftIsoDate(workDate, -14), shiftIsoDate(workDate, -1))
    .filter((entry) => entry.workDate < workDate);
  const date = earlier.reduce(
    (latest, entry) => (entry.workDate > latest ? entry.workDate : latest),
    '',
  );
  if (!date) return null;
  const onCrew = new Set(assigned.map((person) => person.id));
  const minutes = new Map<string, number>();
  const categories = new Map<string, number>();
  for (const entry of earlier) {
    if (entry.workDate !== date || !onCrew.has(entry.workerId)) continue;
    minutes.set(entry.workerId, (minutes.get(entry.workerId) ?? 0) + Number(entry.minutes));
    categories.set(entry.category, (categories.get(entry.category) ?? 0) + 1);
  }
  if (!minutes.size) return null;
  const category = [...categories].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'regular';
  return {
    date,
    category,
    rows: [...minutes].map(([workerId, total]) => ({ workerId, minutes: Math.min(total, 1440) })),
  };
}

export const load: PageServerLoad = ({ locals, url }) => {
  if (!locals.user || !locals.session) redirect(303, '/j-aautomation/app/login');
  const context = openPortalRepository(locals);
  try {
    const crew = new CrewLeaderRepository(context.sqlite);
    const owner = context.principal.role === 'owner_admin';
    // projects() checks live account, session, and role before URL filter facts
    // are returned. Only this authorized list may determine selected scope.
    const projects = crew.projects(context.principal);
    const resolved = resolveCrewDayFilter(url, projects, owner, locals.correlationId);
    const { projectId, workDate } = resolved;
    // Whole week is the default; an explicit date (existing links) opens One day.
    const mode: 'day' | 'week' =
      url.searchParams.get('mode') === 'week' ||
      (!url.searchParams.has('date') && !url.searchParams.has('mode'))
        ? 'week'
        : 'day';
    const weekParam = url.searchParams.get('week') ?? '';
    const gridWeekStart =
      validDate(weekParam) && crewWeekStart(weekParam) === weekParam
        ? weekParam
        : crewWeekStart(validDate(workDate) ? workDate : new Date().toISOString().slice(0, 10));
    // Delegations that start after today: hours can be entered from that day
    // (the domain requires an active delegation), so explain it instead of
    // showing an access error.
    const upcoming = owner ? [] : crew.upcomingDelegations(context.principal);
    const waitingForDelegation =
      upcoming.length > 0 &&
      (resolved.filterProblem?.code === 'CREW_DAY_PROJECT_REQUIRED_CHIEF' ||
        (resolved.filterProblem?.code === 'CREW_DAY_PROJECT_UNAVAILABLE_CHIEF' &&
          upcoming.some((delegation) => delegation.projectId === projectId)));
    const filterProblem = waitingForDelegation ? null : resolved.filterProblem;
    // R7: supplier coordinators record their team's hours on the supplier
    // page; without a crew delegation send them there instead of a dead end.
    if (
      filterProblem?.code === 'CREW_DAY_PROJECT_REQUIRED_CHIEF' &&
      !upcoming.length &&
      locals.user.workforceProfile === 'supplier_coordinator'
    )
      redirect(
        303,
        `/j-aautomation/app/supplier${url.searchParams.get('lang') ? `?lang=${encodeURIComponent(url.searchParams.get('lang')!)}` : ''}`,
      );
    // T44: Crew hours belongs to crew chiefs. A person with no current or
    // upcoming crew delegation gets the styled "not available" page, not an
    // invitation to ask for access to a feature they do not have. A chief whose
    // delegation ended while a project was selected keeps the specific
    // "project no longer available" problem below.
    if (
      !owner &&
      projects.length === 0 &&
      upcoming.length === 0 &&
      filterProblem?.code === 'CREW_DAY_PROJECT_REQUIRED_CHIEF'
    )
      error(403, 'crew.chief_required');
    const emptyRows = (
      currentProjects = projects,
      currentProblem: ProblemData | null = filterProblem,
    ) => ({
      owner,
      upcoming,
      projects: currentProjects,
      projectId,
      workDate,
      mode,
      gridWeekStart,
      weekView: null as CrewWeekView | null,
      returned: [] as ReturnType<CrewLeaderRepository['returnedEntries']>,
      filterProblem: currentProblem,
      requestId: randomUUID(),
      allocationRequestId: randomUUID(),
      candidates: [],
      grants: [],
      assigned: [],
      entries: [],
      weekEntries: [] as ReturnType<CrewLeaderRepository['entries']>,
      memberOwnWeek: [] as ReturnType<CrewLeaderRepository['memberOwnMinutes']>,
      copySource: null as CrewCopySource,
      weekStart: '',
      openDrafts: [] as ReturnType<CrewLeaderRepository['entries']>,
      receipts: [],
      allocatedReceipts: [],
    });
    if (filterProblem || waitingForDelegation) return emptyRows();
    let assigned: ReturnType<CrewLeaderRepository['assignedWorkers']> = [];
    if (!owner && projectId) {
      try {
        assigned = crew.assignedWorkers(context.principal, projectId, workDate);
      } catch (caught) {
        if (
          !(caught instanceof AccessDeniedError) ||
          caught.message !== 'Active project crew delegation required'
        )
          throw caught;
        // The project may have been revoked since projects() ran. Keep that
        // access failure distinct from a date outside the chief's assignment.
        const currentProjects = crew.projects(context.principal);
        if (!currentProjects.some((project) => project.id === projectId)) {
          const selectedUrl = new URL(url);
          selectedUrl.searchParams.set('project', projectId);
          return emptyRows(
            currentProjects,
            resolveCrewDayFilter(selectedUrl, currentProjects, owner, locals.correlationId)
              .filterProblem,
          );
        }
        return emptyRows(
          currentProjects,
          crewDayProblem(
            'CREW_DAY_OUTSIDE_ASSIGNMENT',
            'problem.crew.dayOutsideAssignment',
            'You are not assigned to this project on the selected work date. Choose a date within your assignment, or ask the project owner to review it.',
            { date: ['problem.crew.dayOutsideAssignment'] },
            'correct_field',
            locals.correlationId,
          ),
        );
      }
    }
    const receiptRepository = new CrewSharedExpenseAllocationRepository(context.sqlite);
    const allocatedReceipts =
      !owner && projectId
        ? receiptRepository.allocatedReceipts(context.principal, projectId, workDate)
        : [];
    const selectedReceiptId = url.searchParams.get('receipt');
    if (!owner && projectId && selectedReceiptId) {
      const selectedAllocation = receiptRepository.allocationForReceipt(
        context.principal,
        projectId,
        workDate,
        selectedReceiptId,
      );
      if (
        selectedAllocation &&
        !allocatedReceipts.some((receipt) => receipt.id === selectedAllocation.id)
      )
        allocatedReceipts.push(selectedAllocation);
    }
    const pageData = {
      owner,
      upcoming,
      projects,
      projectId,
      workDate,
      mode,
      gridWeekStart,
      // Whole week: one row per person (the chief, then his crew), Mon-Sun.
      weekView:
        !owner && projectId && mode === 'week'
          ? crew.weekView(context.principal, projectId, gridWeekStart)
          : null,
      // Hours sent back to the chief (crew entries he recorded, or his own), any week.
      returned: !owner && projectId ? crew.returnedEntries(context.principal, projectId) : [],
      filterProblem: null,
      requestId: randomUUID(),
      allocationRequestId: randomUUID(),
      candidates: owner && projectId ? crew.candidateWorkers(context.principal, projectId) : [],
      grants: crew.grants(context.principal, projectId || undefined),
      assigned,
      entries:
        !owner && projectId ? crew.entries(context.principal, projectId, workDate, workDate) : [],
      // T37: the chief's week at a glance (people x days) and every open crew draft
      // (any recent date) so nothing recorded is forgotten unsent.
      weekStart: crewWeekStart(workDate),
      weekEntries:
        !owner && projectId
          ? crew.entries(
              context.principal,
              projectId,
              crewWeekStart(workDate),
              shiftIsoDate(crewWeekStart(workDate), 6),
            )
          : [],
      // CC-3: hours members logged themselves (totals only) in the same week, so a
      // day is not logged twice without the chief knowing.
      memberOwnWeek:
        !owner && projectId
          ? crew.memberOwnMinutes(
              context.principal,
              projectId,
              crewWeekStart(workDate),
              shiftIsoDate(crewWeekStart(workDate), 6),
            )
          : [],
      // #51: "Copy yesterday" prefills from the chief's latest earlier crew day.
      copySource:
        !owner && projectId
          ? crewCopySource(crew, context.principal, projectId, workDate, assigned)
          : null,
      openDrafts:
        !owner && projectId
          ? crew
              .entries(
                context.principal,
                projectId,
                shiftIsoDate(workDate, -90),
                shiftIsoDate(workDate, 30),
              )
              .filter((entry) => entry.approvalState === 'draft')
          : [],
      receipts:
        !owner && projectId
          ? receiptRepository.eligibleReceipts(context.principal, projectId, workDate)
          : [],
      allocatedReceipts,
    };
    // A membership or delegation can be revoked between the initial list and
    // the row reads. Recheck before returning rows from the selected project.
    const currentProjects = crew.projects(context.principal);
    if (!currentProjects.some((project) => project.id === projectId)) {
      const selectedUrl = new URL(url);
      selectedUrl.searchParams.set('project', projectId);
      return emptyRows(
        currentProjects,
        resolveCrewDayFilter(selectedUrl, currentProjects, owner, locals.correlationId)
          .filterProblem,
      );
    }
    return pageData;
  } catch (caught) {
    if (caught instanceof AccessDeniedError) error(403, 'Project crew access denied');
    if (caught instanceof ValidationError) error(400, caught.message);
    throw caught;
  } finally {
    context.sqlite.close();
  }
};

function action(
  operation: 'grant' | 'revoke' | 'createBatch' | 'submit' | 'allocateReceipt' | 'submitDrafts',
): Actions[string] {
  return async ({ locals, request }) => {
    if (!locals.user) redirect(303, '/j-aautomation/app/login');
    const formData = await request.formData();
    const value = (name: string) => String(formData.get(name) || '');
    const values = Object.fromEntries(
      [...formData]
        .filter(([, entry]) => typeof entry === 'string')
        .map(([key, entry]) => [key, String(entry)]),
    );
    const context = openPortalRepository(locals);
    let notice:
      | {
          kind: 'saved' | 'savedSent' | 'sent' | 'allocated';
          n: number;
          minutes?: number;
          worker?: string;
        }
      | undefined;
    try {
      const crew = new CrewLeaderRepository(context.sqlite);
      if (operation === 'grant') {
        // Review 2026-11-29 (#31): one chief and several members per submit.
        const members = [
          ...formData.getAll('workerUserIds').map(String),
          ...(value('workerUserId') ? [value('workerUserId')] : []),
        ];
        crew.grantMany(context.principal, {
          projectId: value('projectId'),
          chiefUserId: value('chiefUserId'),
          workerUserIds: members,
          startsOn: value('startsOn'),
          endsOn: value('endsOn') || undefined,
        });
      } else if (operation === 'revoke') {
        crew.revoke(context.principal, value('id'));
      } else if (operation === 'submit') {
        crew.submit(context.principal, value('id'), Number(value('version')));
        notice = { kind: 'sent', n: 1 };
      } else if (operation === 'submitDrafts') {
        // T37: send several open crew drafts at once (each with its own version check).
        const picked = formData.getAll('draft').map(String);
        if (!picked.length) throw new ValidationError('Choose at least one draft to send');
        // B3: the drafts are sent only after the chief ticked "I checked these hours".
        if (value('reviewed') !== 'yes')
          throw new ValidationError('Confirm the crew drafts were checked');
        let sent = 0;
        for (const token of picked) {
          const [id, version] = token.split(':');
          crew.submit(context.principal, String(id), Number(version));
          sent += 1;
        }
        notice = { kind: 'sent', n: sent };
      } else if (operation === 'allocateReceipt') {
        const timeEntryIds = formData.getAll('timeEntryIds').map(String);
        new CrewSharedExpenseAllocationRepository(context.sqlite).createFromMajor(
          context.principal,
          {
            requestId: value('requestId'),
            expenseId: value('expenseId'),
            allocations: timeEntryIds.map((timeEntryId) => ({
              timeEntryId,
              amount: value(`amount_${timeEntryId}`),
            })),
          },
        );
        // Browser review 2026-11-30: confirm the saved split in the receipts card.
        notice = { kind: 'allocated', n: 1 };
      } else {
        const workerIds = formData.getAll('workerIds').map(String);
        const individual = value('mode') === 'individual';
        if (!individual && value('mode') !== 'shared')
          throw new ValidationError('Choose shared or individual hours');
        const workerMinutes = individual
          ? Object.fromEntries(
              workerIds.map((id) => [
                id,
                minutesFromHours(value(`hours_${id}`), 'Crew member hours'),
              ]),
            )
          : undefined;
        const batch = crew.createBatch(context.principal, {
          requestId: value('requestId'),
          projectId: value('projectId'),
          workDate: value('workDate'),
          category: value('category') || 'regular',
          summary: value('summary'),
          workerIds,
          minutes: individual ? 0 : minutesFromHours(value('sharedHours'), 'Shared hours'),
          workerMinutes,
          submit: value('submit') === 'yes',
          allowExactDuplicate: value('allowExactDuplicate') === 'on',
        });
        // T37: confirm what was saved ("Saved 8:00 h for Maico (draft)").
        const savedMinutes = workerMinutes
          ? Object.values(workerMinutes).reduce((sum, minutes) => sum + minutes, 0)
          : minutesFromHours(value('sharedHours'), 'Shared hours') * workerIds.length;
        notice = {
          kind: value('submit') === 'yes' ? 'savedSent' : 'saved',
          n: batch.created.length,
          minutes: savedMinutes,
          worker: workerIds.length === 1 ? workerIds[0] : undefined,
        };
      }
      const projectId = value('projectId');
      const workDate =
        operation === 'createBatch' ||
        operation === 'allocateReceipt' ||
        operation === 'submit' ||
        operation === 'submitDrafts'
          ? value('workDate')
          : '';
      const query = new URLSearchParams();
      if (projectId) query.set('project', projectId);
      if (notice) {
        query.set('notice', notice.kind);
        query.set('n', String(notice.n));
        if (notice.minutes !== undefined) query.set('minutes', String(notice.minutes));
        if (notice.worker) query.set('worker', notice.worker);
      }
      const actionUrl = new URL(request.url);
      const selectedDate = workDate || actionUrl.searchParams.get('date') || '';
      const weekParam = actionUrl.searchParams.get('week') ?? '';
      // Whole week stays on the week it was used from (no date = One day link).
      if (actionUrl.searchParams.get('mode') === 'week' && operation !== 'createBatch') {
        query.set('mode', 'week');
        if (validDate(weekParam)) query.set('week', weekParam);
      } else if (/^\d{4}-\d{2}-\d{2}$/u.test(selectedDate)) query.set('date', selectedDate);
      const selectedLocale = actionUrl.searchParams.get('lang');
      if (selectedLocale && ['en', 'es', 'pt'].includes(selectedLocale))
        query.set('lang', selectedLocale);
      const destination =
        operation === 'grant' || operation === 'revoke'
          ? 'crew-delegations'
          : operation === 'allocateReceipt'
            ? 'crew-receipts'
            : operation === 'submitDrafts'
              ? 'crew-open-drafts'
              : 'crew-entries';
      redirect(303, `/j-aautomation/app/crew?${query}#${destination}`);
    } catch (caught) {
      if (isRedirect(caught)) throw caught;
      if (
        operation === 'allocateReceipt' &&
        caught instanceof AccessDeniedError &&
        caught.message === 'Unallocated chief-entered receipt required'
      ) {
        const submittedRows = formData
          .getAll('timeEntryIds')
          .filter((entry): entry is string => typeof entry === 'string');
        let currentAllocation = null;
        try {
          currentAllocation = new CrewSharedExpenseAllocationRepository(
            context.sqlite,
          ).allocationForReceipt(
            context.principal,
            value('projectId'),
            value('workDate'),
            value('expenseId'),
          );
        } catch (lookupError) {
          if (!(lookupError instanceof AccessDeniedError))
            return _crewPageActionFailure(lookupError, operation, values, [], submittedRows);
        }
        if (currentAllocation)
          return actionFail(
            409,
            'problem.crew.receiptAlreadyAllocated',
            {},
            'This receipt is already allocated. Review the saved split before making another change.',
            {
              operation,
              actionName: operation,
              values,
              timeEntryIds: submittedRows,
              code: 'CREW_RECEIPT_ALREADY_ALLOCATED',
              fieldErrors: { expenseId: ['problem.crew.receiptAlreadyAllocated'] },
              currentAllocation,
              remedies: [{ id: 'review_saved_allocation', recordId: currentAllocation.id }],
            },
          );
      }
      return _crewPageActionFailure(
        caught,
        operation,
        values,
        formData
          .getAll(operation === 'grant' ? 'workerUserIds' : 'workerIds')
          .filter((entry): entry is string => typeof entry === 'string'),
        formData
          .getAll('timeEntryIds')
          .filter((entry): entry is string => typeof entry === 'string'),
      );
    } finally {
      context.sqlite.close();
    }
  };
}

type CrewWeekCellProblem = {
  workerId: string;
  workerName: string;
  workDate: string;
  category: string;
};

/**
 * Whole week: refusals are named with the person and day (like Log time's
 * `weekCell`) and reuse the crew problem catalog. Nothing of the week is saved.
 */
export function _crewWeekFailure(error: unknown, values: Record<string, string>) {
  const cell = (error as { crewWeekCell?: CrewWeekCellProblem } | null)?.crewWeekCell;
  const extras = {
    operation: 'saveWeek',
    actionName: 'saveWeek',
    values,
    ...(cell ? { cell } : {}),
  };
  const message = error instanceof Error ? error.message : '';
  const known = (
    status: number,
    key: ActionMessageKey,
    code: string,
    english: string,
    params: Record<string, string> = {},
  ) =>
    actionFail(status, key, params, english, {
      ...extras,
      code,
      remedies: [{ id: 'review_crew_day' }],
      fieldErrors: {},
    });
  if (error instanceof ConflictError && message === 'Crew week changed. Reload it before saving.')
    return known(
      409,
      'problem.crew.weekChanged',
      'CREW_WEEK_CHANGED',
      'This week changed after you opened it. Nothing was saved. Reload the week and enter the hours again.',
    );
  if (error instanceof ValidationError && message === 'There are no draft hours to send this week')
    return known(
      400,
      'problem.crew.weekNothingToSend',
      'CREW_WEEK_NOTHING_TO_SEND',
      'There are no draft hours to send this week.',
    );
  if (cell && error instanceof ConflictError && message === 'Identical time entry already exists')
    return known(
      409,
      'problem.crew.weekDuplicate',
      'CREW_WEEK_DUPLICATE',
      `Nothing was saved: ${cell.workerName} already has the same hours on ${cell.workDate}. Check the hours already logged that day.`,
      { worker: cell.workerName, date: cell.workDate },
    );
  // Unknown per-cell refusals (24 h cap, locked or changed entry) name the person.
  if (
    cell &&
    (error instanceof ValidationError || error instanceof ConflictError) &&
    !crewProblems[message]
  )
    return withCell(
      _crewPageActionFailure(
        new ValidationError(`No crew time was saved. ${cell.workerName}: ${message}`),
        'saveWeek',
        { ...values, workDate: cell.workDate },
      ),
      cell,
    );
  return withCell(_crewPageActionFailure(error, 'saveWeek', values), cell);
}

function withCell<T>(failure: T, cell: CrewWeekCellProblem | undefined): T {
  if (cell && failure && typeof failure === 'object' && 'data' in failure && failure.data)
    Object.assign(failure.data as object, { cell });
  return failure;
}

const saveWeekAction: Actions[string] = async ({ locals, request }) => {
  if (!locals.user) redirect(303, '/j-aautomation/app/login');
  const formData = await request.formData();
  const value = (name: string) => {
    const field = formData.get(name);
    return typeof field === 'string' ? field : '';
  };
  const values = {
    projectId: value('projectId'),
    weekStart: value('weekStart'),
    intent: value('intent'),
  };
  const invalid = () =>
    actionFail(
      400,
      'problem.crew.individualHoursInvalid',
      {},
      'Enter valid hours for every selected worker.',
      {
        operation: 'saveWeek',
        actionName: 'saveWeek',
        values,
        code: 'CREW_INDIVIDUAL_HOURS_INVALID',
        remedies: [{ id: 'review_crew_day' }],
        fieldErrors: {},
      },
    );
  let rawCells: unknown;
  let rawExpected: unknown;
  try {
    rawCells = JSON.parse(value('cells') || '[]');
    rawExpected = JSON.parse(value('expected') || '[]');
  } catch {
    return invalid();
  }
  if (!Array.isArray(rawCells) || rawCells.length > 300 || !Array.isArray(rawExpected))
    return invalid();
  const cells: CrewWeekCellInput[] = [];
  for (const raw of rawCells as unknown[]) {
    if (!raw || typeof raw !== 'object') return invalid();
    const cell = raw as Record<string, unknown>;
    const workerId = String(cell.workerId ?? '');
    const category = String(cell.category ?? '');
    const workDate = String(cell.workDate ?? '');
    // Same any-minute parser as the Time screen ("7.5", "7,5", "8:15").
    const minutes = parseHoursText(cell.hours);
    if (!workerId || workerId.length > 100 || !validDate(workDate) || minutes === undefined) {
      const failure = invalid();
      return withCell(failure, {
        workerId,
        workerName: '',
        workDate,
        category,
      });
    }
    const id = typeof cell.id === 'string' && cell.id ? cell.id : undefined;
    const version = Number(cell.version);
    if (id && (!Number.isInteger(version) || version < 1)) return invalid();
    cells.push({ workerId, category, workDate, minutes, ...(id ? { id, version } : {}) });
  }
  const expected = (rawExpected as unknown[]).flatMap((row) =>
    row &&
    typeof row === 'object' &&
    typeof (row as { id?: unknown }).id === 'string' &&
    Number.isInteger((row as { version?: unknown }).version)
      ? [{ id: (row as { id: string }).id, version: (row as { version: number }).version }]
      : [],
  );
  const context = openPortalRepository(locals);
  try {
    const result = new CrewLeaderRepository(context.sqlite).saveWeek(context.principal, {
      projectId: values.projectId,
      weekStart: values.weekStart,
      cells,
      expected,
      submit: values.intent === 'submit',
      correctionReason: value('reason') || undefined,
    });
    return { operation: 'saveWeek', actionName: 'saveWeek', success: true, ...result };
  } catch (caught) {
    return _crewWeekFailure(caught, values);
  } finally {
    context.sqlite.close();
  }
};

export const actions: Actions = {
  refreshFilter: async ({ locals, request }) => {
    if (!locals.user || !locals.session) redirect(303, '/j-aautomation/app/login');
    const fields = await request.formData();
    const value = (name: string): string => {
      const field = fields.get(name);
      return typeof field === 'string' ? field : '';
    };
    const query = new URLSearchParams({
      project: value('project'),
      date: value('date'),
      filterRefresh: randomUUID(),
    });
    const locale = value('lang');
    if (['en', 'es', 'pt'].includes(locale)) query.set('lang', locale);
    const scroll = value('viewportScrollY');
    if (/^\d{1,7}$/u.test(scroll)) query.set('viewportScrollY', scroll);
    const target = value('filterTarget') === 'crew-assign' ? 'crew-assign' : 'crew-hours';
    // Whole week keeps its mode and week when the project changes.
    if (value('mode') === 'week') {
      query.delete('date');
      query.set('mode', 'week');
      if (validDate(value('week'))) query.set('week', value('week'));
      redirect(303, `/j-aautomation/app/crew?${query}#crew-week-grid`);
    }
    redirect(303, `/j-aautomation/app/crew?${query}#${target}`);
  },
  grant: action('grant'),
  revoke: action('revoke'),
  createBatch: action('createBatch'),
  submit: action('submit'),
  submitDrafts: action('submitDrafts'),
  allocateReceipt: action('allocateReceipt'),
  saveWeek: saveWeekAction,
};
