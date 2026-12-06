import { error, isRedirect, redirect } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import {
  AccessDeniedError,
  ConflictError,
  CrewLeaderRepository,
  ValidationError,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import {
  actionFail,
  actionFailure,
  type ActionMessageKey,
} from '$lib/server/actions/action-message';
import type { Actions, PageServerLoad } from './$types';

type CrewTimeOperation = 'update' | 'discard' | 'correct' | 'submit';
type CrewTimeProblem = {
  status: number;
  code: string;
  key: ActionMessageKey;
  message: string;
  field?: string;
  remedy: string;
};
const crewTimeProblems: Record<string, CrewTimeProblem> = {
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
  'Valid project timezone required for crew access': {
    status: 409,
    code: 'CREW_PROJECT_TIMEZONE_REQUIRED',
    key: 'problem.crew.projectTimezoneRequired',
    message:
      'The project needs a valid timezone before crew access can be checked. Contact the project owner.',
    remedy: 'contact_project_owner',
  },
  'Work date must be a date': {
    status: 400,
    code: 'CREW_WORK_DATE_INVALID',
    key: 'problem.crew.workDateInvalid',
    message: 'Enter a valid calendar work date in YYYY-MM-DD format.',
    field: 'workDate',
    remedy: 'review_time',
  },
  'Work date must be a real date': {
    status: 400,
    code: 'CREW_WORK_DATE_INVALID',
    key: 'problem.crew.workDateInvalid',
    message: 'Enter a valid calendar work date in YYYY-MM-DD format.',
    field: 'workDate',
    remedy: 'review_time',
  },
  'Work performed is required': {
    status: 400,
    code: 'CREW_SUMMARY_REQUIRED',
    key: 'problem.crew.summaryRequired',
    message: 'Enter a work summary of 5,000 characters or fewer before saving.',
    field: 'summary',
    remedy: 'review_time',
  },
  'Correction reason is required': {
    status: 400,
    code: 'CREW_CORRECTION_REASON_REQUIRED',
    key: 'problem.crew.correctionReasonRequired',
    message: 'Explain the correction in 2,000 characters or fewer before creating the draft.',
    field: 'reason',
    remedy: 'review_time',
  },
  'A valid draft version is required': {
    status: 400,
    code: 'CREW_DRAFT_VERSION_INVALID',
    key: 'problem.crew.draftVersionInvalid',
    message: 'This form has no valid draft version. Review the current entry before saving.',
    remedy: 'review_time',
  },
  'Crew time entry access required': {
    status: 403,
    code: 'CREW_TIME_ACCESS_REQUIRED',
    key: 'problem.crew.timeAccessRequired',
    message:
      'This crew time entry is unavailable under your current delegation. Review your crew entries or contact the project owner.',
    remedy: 'contact_project_owner',
  },
  'Crew chief access required': {
    status: 403,
    code: 'CREW_CHIEF_ROLE_REQUIRED',
    key: 'problem.crew.chiefRoleRequired',
    message:
      'Crew time entry requires an active crew chief role. Contact the project owner to review access.',
    remedy: 'contact_project_owner',
  },
  'Time intervals cannot overlap for the same worker and date': {
    status: 400,
    code: 'CREW_TIME_INTERVAL_OVERLAP',
    key: 'problem.crew.timeIntervalOverlap',
    message:
      'This worker already has time recorded in the selected interval. Adjust the time or date.',
    field: 'workDate',
    remedy: 'review_time',
  },
  'A worker cannot enter more than 1440 minutes per day': {
    status: 400,
    code: 'CREW_TIME_DAILY_LIMIT',
    key: 'problem.crew.timeDailyLimit',
    message: 'This worker already has time on the selected day. Total time cannot exceed 24 hours.',
    field: 'workDate',
    remedy: 'review_time',
  },
  'This crew draft changed. Reload it before saving.': {
    status: 409,
    code: 'CREW_DRAFT_CHANGED',
    key: 'problem.crew.draftChanged',
    message:
      'This crew draft changed while you were editing. Review the current version before saving.',
    remedy: 'review_time',
  },
  'This crew draft changed. Reload it before discarding.': {
    status: 409,
    code: 'CREW_DRAFT_CHANGED',
    key: 'problem.crew.draftChanged',
    message:
      'This crew draft changed while you were editing. Review the current version before saving.',
    remedy: 'review_time',
  },
  'Only a never-submitted crew draft can change': {
    status: 409,
    code: 'CREW_DRAFT_NOT_EDITABLE',
    key: 'problem.crew.draftNotEditable',
    message:
      'Only a crew draft that has never been submitted can be edited or discarded. Review the record.',
    remedy: 'review_time',
  },
  'This crew draft is linked to an expense, receipt, report, correction, or billing record and cannot change':
    {
      status: 409,
      code: 'CREW_DRAFT_LINKED_EVIDENCE',
      key: 'problem.crew.draftLinkedEvidence',
      message:
        'This crew draft is linked to another record and cannot be changed here. Review the linked record and request a documented correction.',
      remedy: 'review_time',
    },
  'This crew time changed. Reload it before correcting.': {
    status: 409,
    code: 'CREW_CORRECTION_STALE',
    key: 'problem.crew.correctionStale',
    message:
      'This crew time changed before the correction. Review the current record before creating a new draft.',
    remedy: 'review_time',
  },
  'Only reviewer-returned crew time can be corrected here': {
    status: 409,
    code: 'CREW_CORRECTION_STATE_BLOCKED',
    key: 'problem.crew.correctionStateBlocked',
    message:
      'A corrected draft can be created here only after a reviewer returns this crew time for changes.',
    remedy: 'review_time',
  },
  'Crew time entry delegation changed': {
    status: 403,
    code: 'CREW_DELEGATION_CHANGED',
    key: 'problem.crew.timeDelegationChanged',
    message:
      'The crew delegation changed after this form opened. Contact the project owner to review access.',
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
  'Choose a valid time category': {
    status: 400,
    code: 'CREW_CATEGORY_INVALID',
    key: 'problem.crew.categoryInvalid',
    message: 'Choose a valid operational time category.',
    field: 'category',
    remedy: 'review_time',
  },
  'Enter 1 to 1440 minutes': {
    status: 400,
    code: 'CREW_DURATION_INVALID',
    key: 'problem.crew.durationInvalid',
    message: 'Enter more than zero and no more than 24 hours.',
    field: 'durationHours',
    remedy: 'review_time',
  },
  // B1: start/end/break on a draft edit use the canonical Time checks and wording.
  'Start and end time must be provided together': {
    status: 400,
    code: 'CREW_TIME_INTERVAL_INCOMPLETE',
    key: 'problem.time.intervalIncomplete',
    message: 'Enter both start and end time, or leave both empty.',
    field: 'startTime',
    remedy: 'review_time',
  },
  'End time must be later on the same day': {
    status: 400,
    code: 'CREW_TIME_INTERVAL_ORDER_INVALID',
    key: 'problem.time.intervalOrderInvalid',
    message: 'End time must be later than start time on the same day.',
    field: 'endTime',
    remedy: 'review_time',
  },
  'Break minutes must be an integer within the shift': {
    status: 400,
    code: 'CREW_TIME_BREAK_INVALID',
    key: 'problem.time.breakInvalid',
    message: 'Enter a valid break within the shift.',
    field: 'breakHours',
    remedy: 'review_time',
  },
  'Break minutes are invalid': {
    status: 400,
    code: 'CREW_TIME_BREAK_INVALID',
    key: 'problem.time.breakInvalid',
    message: 'Enter a valid break within the shift.',
    field: 'breakHours',
    remedy: 'review_time',
  },
  'Minutes must equal elapsed time less break minutes': {
    status: 400,
    code: 'CREW_TIME_DURATION_MISMATCH',
    key: 'problem.time.durationMismatch',
    message: 'Recorded hours must equal the time between start and end, less the break.',
    field: 'endTime',
    remedy: 'review_time',
  },
  'Time entry changed or cannot be submitted': {
    status: 409,
    code: 'CREW_TIME_SUBMISSION_CHANGED',
    key: 'problem.crew.timeSubmissionChanged',
    message:
      'This crew time changed or is no longer a draft. Review the current entry before submitting.',
    remedy: 'review_time',
  },
};

function crewTimeActionFailure(
  error: unknown,
  operation: CrewTimeOperation,
  values: Record<string, string>,
) {
  const extras = { operation, actionName: operation, values };
  if (
    error instanceof ValidationError ||
    error instanceof ConflictError ||
    error instanceof AccessDeniedError
  ) {
    const known = crewTimeProblems[error.message];
    if (known)
      return actionFail(known.status, known.key, {}, known.message, {
        ...extras,
        code: known.code,
        remedies: [{ id: known.remedy }],
        ...(known.field ? { fieldErrors: { [known.field]: [known.key] } } : {}),
      });
  }
  return actionFailure(error, extras);
}

export const load: PageServerLoad = ({ locals, params, url }) => {
  if (!locals.user) redirect(303, '/j-aautomation/app/login');
  const context = openPortalRepository(locals);
  try {
    if (context.principal.role === 'owner_admin') {
      context.repository.timeDetail(context.principal, params.id);
      const lang = url.searchParams.get('lang');
      const query = lang && ['en', 'es', 'pt'].includes(lang) ? `?lang=${lang}` : '';
      redirect(303, `/j-aautomation/app/time/${encodeURIComponent(params.id)}${query}`);
    }
    const crew = new CrewLeaderRepository(context.sqlite);
    // entryDetail is the access check: everything below is read only after it passed.
    const record = crew.entryDetail(context.principal, params.id);
    return {
      record,
      correctionRequestId: randomUUID(),
      ...crewEntryContext(context.sqlite, crew, context.principal, record),
    };
  } catch (caught) {
    if (caught instanceof AccessDeniedError || caught instanceof ValidationError)
      error(404, 'Crew time entry not found');
    throw caught;
  } finally {
    context.sqlite.close();
  }
};

type Sqlite = ReturnType<typeof openPortalRepository>['sqlite'];
type CrewPrincipal = ReturnType<typeof openPortalRepository>['principal'];

const shiftDate = (iso: string, days: number): string => {
  const date = new Date(`${iso}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

/**
 * Consistency B1 (2026-11-30): what the own Time entry page shows and the crew page
 * lacked: submitted/approved times, the state history, the corrected original, why
 * the entry cannot change, and the person's hours on nearby days (this project,
 * the chief's delegation) for the 12 h warning / 24 h block. Totals only.
 */
function crewEntryContext(
  sqlite: Sqlite,
  crew: CrewLeaderRepository,
  principal: CrewPrincipal,
  record: ReturnType<CrewLeaderRepository['entryDetail']>,
) {
  const facts = sqlite
    .prepare(
      `SELECT created_at createdAt,submitted_at submittedAt,approved_at approvedAt,
              project_timezone projectTimezone,invoice_id IS NOT NULL invoiced,
              (billing_status<>'unlocked' OR billing_lock_id IS NOT NULL OR locked_at IS NOT NULL) billingLocked
         FROM time_entry WHERE id=?`,
    )
    .get(record.id) as
    | {
        createdAt: string | null;
        submittedAt: string | null;
        approvedAt: string | null;
        projectTimezone: string | null;
        invoiced: number;
        billingLocked: number;
      }
    | undefined;
  const history = (
    sqlite
      .prepare(
        `SELECT to_state state,occurred_at at,
                (reason LIKE 'Superseded by %') superseded
           FROM approval_event
          WHERE entity_type IN ('time','time_entry') AND entity_id=?
          ORDER BY occurred_at,id LIMIT 50`,
      )
      .all(record.id) as Array<{ state: string; at: string; superseded: number }>
  ).map((row) => ({ state: row.state, at: row.at, superseded: Boolean(row.superseded) }));
  const link = sqlite
    .prepare(
      `SELECT l.original_id originalId,l.reason,
              EXISTS(SELECT 1 FROM crew_time_entry_recorder r
                      WHERE r.time_entry_id=l.original_id AND r.recorded_by_user_id=?) mine
         FROM record_correction_link l
        WHERE l.record_type='time_entry' AND l.correction_id=? LIMIT 1`,
    )
    .get(principal.userId, record.id) as
    | { originalId: string; reason: string; mine: number }
    | undefined;
  // The original opens here only when this chief recorded it; otherwise only the reason shows.
  const correctionOrigin = link
    ? { id: link.mine ? link.originalId : null, reason: link.reason }
    : null;
  const from = shiftDate(record.workDate, -7);
  const to = shiftDate(record.workDate, 7);
  const dayMinutes: Record<string, number> = {};
  const add = (date: string, minutes: number) => {
    dayMinutes[date] = (dayMinutes[date] ?? 0) + Number(minutes || 0);
  };
  try {
    for (const row of crew.entries(principal, record.projectId, from, to))
      if (row.workerId === record.workerId && row.id !== record.id && !row.replaced)
        add(row.workDate, row.minutes);
    for (const row of crew.memberOwnMinutes(principal, record.projectId, from, to))
      if (row.workerId === record.workerId) add(row.workDate, row.minutes);
  } catch (caught) {
    // The day check is guidance; the repository still enforces the 24 h limit on save.
    if (!(caught instanceof AccessDeniedError || caught instanceof ValidationError)) throw caught;
  }
  return {
    facts: facts
      ? {
          createdAt: facts.createdAt,
          submittedAt: facts.submittedAt,
          approvedAt: facts.approvedAt,
          projectTimezone: facts.projectTimezone,
          invoiced: Boolean(facts.invoiced),
          billingLocked: Boolean(facts.billingLocked),
        }
      : null,
    history,
    correctionOrigin,
    dayMinutes,
  };
}

/** Browser review 2026-11-30: confirm the save on the page the chief lands on. */
function detailWithNotice(id: string, notice: string, request: Request): string {
  const query = new URLSearchParams({ notice });
  const language = new URL(request.url).searchParams.get('lang');
  if (language && ['en', 'es', 'pt'].includes(language)) query.set('lang', language);
  return `/j-aautomation/app/crew/time/${encodeURIComponent(id)}?${query}`;
}

function action(operation: 'update' | 'discard' | 'correct' | 'submit'): Actions[string] {
  return async ({ locals, params, request }) => {
    if (!locals.user) redirect(303, '/j-aautomation/app/login');
    const formData = await request.formData();
    const value = (name: string) => String(formData.get(name) || '');
    const context = openPortalRepository(locals);
    try {
      const crew = new CrewLeaderRepository(context.sqlite);
      const version = Number(value('version'));
      if (operation === 'correct') {
        const corrected = crew.createCorrectedDraft(context.principal, {
          originalId: params.id,
          version,
          requestId: value('requestId'),
          reason: value('reason'),
          workDate: value('workDate'),
          category: value('category'),
          minutes: Number(value('minutes')),
          summary: value('summary'),
          ...(value('startTime') ? { startTime: value('startTime') } : {}),
          ...(value('endTime') ? { endTime: value('endTime') } : {}),
          ...(value('breakMinutes') ? { breakMinutes: Number(value('breakMinutes')) } : {}),
        });
        redirect(303, detailWithNotice(corrected.id, 'corrected', request));
      }
      if (operation === 'submit') {
        crew.submit(context.principal, params.id, version);
        redirect(303, detailWithNotice(params.id, 'sent', request));
      }
      if (operation === 'update') {
        crew.updateDraft(context.principal, {
          id: params.id,
          version,
          workDate: value('workDate'),
          category: value('category'),
          minutes: Number(value('minutes')),
          summary: value('summary'),
          // B1: the draft edit saves start/end/break like the own Time path; without
          // them ("Add start and end times" off) the entry keeps a duration only.
          startTime: value('startTime') || null,
          endTime: value('endTime') || null,
          breakMinutes:
            value('startTime') || value('endTime')
              ? value('breakMinutes')
                ? Number(value('breakMinutes'))
                : 0
              : null,
        });
        redirect(303, detailWithNotice(params.id, 'saved', request));
      }
      const record = crew.entryDetail(context.principal, params.id);
      crew.discardDraft(context.principal, params.id, version);
      // T37: keep the language and confirm the discard on the crew page.
      const back = new URLSearchParams({
        project: record.projectId,
        date: record.workDate,
        notice: 'discarded',
      });
      const language = new URL(request.url).searchParams.get('lang');
      if (language && ['en', 'es', 'pt'].includes(language)) back.set('lang', language);
      redirect(303, `/j-aautomation/app/crew?${back}#crew-entries`);
    } catch (caught) {
      if (isRedirect(caught)) throw caught;
      return crewTimeActionFailure(
        caught,
        operation,
        Object.fromEntries(
          [...formData]
            .filter(([, entry]) => typeof entry === 'string')
            .map(([key, entry]) => [key, String(entry)]),
        ),
      );
    } finally {
      context.sqlite.close();
    }
  };
}

export const actions: Actions = {
  update: action('update'),
  discard: action('discard'),
  correct: action('correct'),
  submit: action('submit'),
};
