import { approvalDecisionSchema, financeDecisionSchema } from '@ja/schemas';
import { AccessDeniedError, ConflictError, ValidationError } from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import { actionFail, actionFailure, actionSuccess, type ActionMessageKey } from './action-message';
import { formObject, type PortalActionEvent } from '$lib/server/action-utils';
import { withAssignmentFinanceTransaction } from './assignment-finance';
import { clockHoursFromMinutes } from '$lib/portal/minute-hours';

const approvalValueFields = new Set(['id', 'type', 'decision', 'reason', 'billable']);

function approvalValues(object: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(object).filter(
      (entry): entry is [string, string] =>
        approvalValueFields.has(entry[0]) && typeof entry[1] === 'string',
    ),
  );
}

function decisionFieldErrors(
  errors: Record<string, string[] | undefined>,
  values: Record<string, string>,
  finance: boolean,
): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(errors).flatMap(([field, messages]) => {
      if (!messages?.length) return [];
      const key =
        field === 'reason'
          ? (values.reason?.trim().length ?? 0) > 0
            ? 'problem.approval.reasonInvalid'
            : 'problem.approval.reasonRequired'
          : finance && field === 'billable'
            ? 'problem.approval.financeTreatmentRequired'
            : finance
              ? 'problem.approval.financeFieldsInvalid'
              : 'problem.approval.decisionFieldsInvalid';
      return [[field, [key]]];
    }),
  );
}

function currentReviewStatus(
  context: ReturnType<typeof openPortalRepository>,
  type: 'time' | 'expense',
  id: string,
  scope: 'operational' | 'finance',
): string | undefined {
  const row = context.sqlite
    .prepare(
      type === 'time'
        ? 'SELECT approval_state,billability_state,billing_status,invoice_id FROM time_entry WHERE id=?'
        : 'SELECT approval_state,billing_state,finance_approved_at,invoice_id FROM expense WHERE id=?',
    )
    .get(id) as
    | {
        approval_state: string;
        billability_state?: string;
        billing_status?: string;
        billing_state?: string;
        finance_approved_at?: string | null;
        invoice_id?: string | null;
      }
    | undefined;
  if (!row) return undefined;
  if (scope === 'finance') {
    if (row.invoice_id || row.billing_status === 'locked' || row.billing_state === 'locked')
      return 'locked';
    if (type === 'time' && ['billable', 'non_billable'].includes(row.billability_state ?? ''))
      return row.billability_state;
    if (type === 'expense' && row.finance_approved_at) return 'finance_reviewed';
  }
  return row.approval_state;
}

export function approvalFailure(
  error: unknown,
  type: 'time' | 'expense',
  id: string,
  values: Record<string, unknown> = {},
  scope: 'operational' | 'finance' = 'operational',
  currentStatus?: string,
) {
  if (error instanceof AccessDeniedError) {
    if (error.message === 'Sign in required')
      return actionFail(401, 'action.error.unauthenticated', {}, 'Sign in again to continue.', {
        code: 'APPROVAL_SIGN_IN_REQUIRED',
        remedies: [{ id: 'sign_in_again' }],
        values,
      });
    if (error.message === 'Active account required')
      return actionFail(
        403,
        'problem.approval.accountInactive',
        {},
        'Your account is no longer active. Contact a project owner to review access.',
        {
          code: 'APPROVAL_ACCOUNT_INACTIVE',
          remedies: [{ id: 'contact_project_owner' }],
          values,
        },
      );
    if (error.message === 'Read-only role')
      return actionFail(
        403,
        'problem.approval.readOnlyRole',
        {},
        'Your role cannot record review decisions. Contact an authorized reviewer.',
        {
          code: 'APPROVAL_READ_ONLY_ROLE',
          remedies: [
            { id: scope === 'finance' ? 'contact_finance_owner' : 'contact_project_reviewer' },
          ],
          values,
        },
      );
    if (error.message === 'Finance role required')
      return actionFail(
        403,
        'problem.finance.roleRequired',
        {},
        'Finance access is required for this review.',
        { code: 'FINANCE_ROLE_REQUIRED', remedies: [{ id: 'contact_finance_owner' }], values },
      );
    if (error.message === 'Supplier workforce time can only be reviewed by an Owner')
      return actionFail(
        403,
        'problem.approval.ownerReviewRequired',
        {},
        'This supplier time requires Owner review. Contact an Owner to decide it.',
        {
          code: 'APPROVAL_OWNER_REVIEW_REQUIRED',
          remedies: [{ id: 'contact_project_owner' }],
          values,
        },
      );
    if (error.message === 'Own record review not allowed')
      return actionFail(
        403,
        'problem.approval.ownRecord',
        {},
        'You cannot approve your own time or expenses. Another reviewer must decide it.',
        {
          code: 'APPROVAL_OWN_RECORD',
          remedies: [{ id: 'contact_project_reviewer' }],
          values,
        },
      );
    if (error.message === 'Project review required')
      return actionFail(
        403,
        'problem.approval.reviewPermissionRequired',
        {},
        'You no longer have review access to this project. Contact a project reviewer.',
        {
          code: 'APPROVAL_REVIEW_PERMISSION_REQUIRED',
          remedies: [{ id: 'contact_project_reviewer' }],
          values,
        },
      );
  }
  if (!(error instanceof ConflictError) && !(error instanceof ValidationError))
    return actionFailure(error, { values });
  const message = error.message;
  const review = [{ id: 'review_updated_record', recordId: id }] as const;
  const statusParams = { recordType: type, ...(currentStatus ? { currentStatus } : {}) };
  if (message === 'Expense not found' || message === 'Time entry not found')
    return actionFail(
      404,
      'problem.approval.recordUnavailable',
      statusParams,
      'This record is no longer available in the review queue. Refresh the queue before deciding.',
      {
        code: 'APPROVAL_RECORD_UNAVAILABLE',
        remedies: [{ id: 'review_approval_queue' }],
        values,
      },
    );
  if (message === 'Expense is not submitted' || message === 'Time entry is not submitted')
    return actionFail(
      409,
      'problem.approval.recordNotSubmitted',
      statusParams,
      'This record is no longer submitted. Review its current status before deciding.',
      { code: 'APPROVAL_RECORD_NOT_SUBMITTED', remedies: review, values },
    );
  if (
    message === 'Expense changed before approval' ||
    message === 'Time entry changed or is not submitted'
  )
    return actionFail(
      409,
      'problem.approval.recordChanged',
      statusParams,
      'This record changed while you were reviewing it. Review the updated record before deciding.',
      { code: 'APPROVAL_RECORD_CHANGED', remedies: review, values },
    );
  if (
    message === 'Approved unlocked time required' ||
    message === 'Approved, classified, unlocked expense required'
  )
    return actionFail(
      409,
      'problem.approval.financeReviewUnavailable',
      statusParams,
      'Finance review is no longer available for this record. Review its current approval and billing status.',
      { code: 'FINANCE_REVIEW_UNAVAILABLE', remedies: review, values },
    );
  if (message === 'A reason is required')
    return actionFail(
      400,
      'problem.approval.reasonRequired',
      {},
      'Enter a reason before returning or rejecting this record.',
      {
        code: 'APPROVAL_REASON_REQUIRED',
        fieldErrors: { reason: ['problem.approval.reasonRequired'] },
        remedies: [{ id: 'enter_reason' }],
        values,
      },
    );
  return actionFailure(error, { values });
}

const batchItemPattern =
  /^(time|expense):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(\d{1,9})$/iu;
export const APPROVAL_BATCH_LIMIT = 200;

type BatchItem = { type: 'time' | 'expense'; id: string; version: number };

/** Parse `type:id:version` tokens; returns undefined when any token is malformed or repeated. */
export function parseApprovalBatchItems(values: readonly unknown[]): BatchItem[] | undefined {
  if (values.length === 0 || values.length > APPROVAL_BATCH_LIMIT) return undefined;
  const seen = new Set<string>();
  const items: BatchItem[] = [];
  for (const value of values) {
    const match = typeof value === 'string' ? batchItemPattern.exec(value.trim()) : null;
    if (!match) return undefined;
    const type = match[1]!.toLowerCase() as 'time' | 'expense';
    const id = match[2]!.toLowerCase();
    if (seen.has(`${type}:${id}`)) return undefined;
    seen.add(`${type}:${id}`);
    items.push({ type, id, version: Number(match[3]) });
  }
  return items;
}

/**
 * Reviewers other than the Owner never decide their own submitted time or expenses.
 * Throws the same access error the UI maps to a clear "own record" message.
 */
function assertNotOwnRecord(
  context: ReturnType<typeof openPortalRepository>,
  type: 'time' | 'expense',
  id: string,
): void {
  if (context.principal.role === 'owner_admin') return;
  const row = context.sqlite
    .prepare(`SELECT worker_id FROM ${type === 'time' ? 'time_entry' : 'expense'} WHERE id=?`)
    .get(id) as { worker_id: string } | undefined;
  if (row && row.worker_id === context.principal.userId)
    throw new AccessDeniedError('Own record review not allowed');
}

/**
 * Optional owner-only fields of the approval dialog. Null when one is malformed (nothing is
 * guessed); the repository refuses them for anyone but the owner approving.
 */
function ownerApprovalOptions(object: Record<string, unknown>): {
  confirmation: { rate: string; rateSource: 'ECB' | 'manual' } | null;
  claimCover: 'per_diem' | 'claim' | null;
} | null {
  const rate =
    typeof object.confirmRate === 'string' ? object.confirmRate.trim().replace(',', '.') : '';
  const proposed = typeof object.proposedRate === 'string' ? object.proposedRate.trim() : '';
  // The ECB proposal kept as shown is an ECB confirmation; a typed rate is a manual one. The
  // server re-checks an ECB claim against the stored rate (a stale one refuses the approval).
  const source =
    typeof object.rateSource === 'string' && object.rateSource
      ? object.rateSource
      : rate && proposed && rate === proposed
        ? 'ECB'
        : rate
          ? 'manual'
          : '';
  const cover = typeof object.claimCover === 'string' ? object.claimCover : '';
  if (rate && !/^\d{1,6}(?:\.\d{1,12})?$/u.test(rate)) return null;
  if (rate && source !== 'ECB' && source !== 'manual') return null;
  if (cover && cover !== 'per_diem' && cover !== 'claim') return null;
  return {
    confirmation: rate ? { rate, rateSource: source as 'ECB' | 'manual' } : null,
    claimCover: cover ? (cover as 'per_diem' | 'claim') : null,
  };
}

export const approvalActions = {
  approveRecord: async ({ locals, request, params }: PortalActionEvent) => {
    if (params.section !== 'approvals')
      return actionFail(404, 'action.navigation.wrongSection', {}, 'Wrong section');
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, 'Sign in again to continue.', {
        code: 'APPROVAL_SIGN_IN_REQUIRED',
        actionName: 'approveRecord',
        remedies: [{ id: 'sign_in_again' }],
      });
    const object = await formObject(request).catch(() => null);
    if (!object)
      return actionFail(400, 'problem.approval.formUnreadable', {}, undefined, {
        code: 'APPROVAL_FORM_UNREADABLE',
        actionName: 'approveRecord',
        remedies: [{ id: 'review_approval_queue' }],
      });
    const values = approvalValues(object);
    const parsed = approvalDecisionSchema.safeParse(object);
    if (!parsed.success) {
      const fields = decisionFieldErrors(parsed.error.flatten().fieldErrors, values, false);
      const reasonError = fields.reason?.[0];
      return actionFail(
        400,
        (reasonError ?? 'problem.approval.decisionFieldsInvalid') as ActionMessageKey,
        {},
        reasonError === 'problem.approval.reasonRequired'
          ? 'Enter a reason before returning or rejecting this record.'
          : reasonError === 'problem.approval.reasonInvalid'
            ? 'Write a review reason of 3 to 2,000 characters.'
            : 'Review the decision fields before recording this decision.',
        {
          code:
            reasonError === 'problem.approval.reasonRequired'
              ? 'APPROVAL_REASON_REQUIRED'
              : reasonError === 'problem.approval.reasonInvalid'
                ? 'APPROVAL_REASON_INVALID'
                : 'APPROVAL_DECISION_FIELDS_INVALID',
          actionName: 'approveRecord',
          values,
          fields,
          remedies: [{ id: reasonError ? 'enter_reason' : 'review_approval_queue' }],
        },
      );
    }
    // Owner approval dialog (plan 04 section 7.2, plan 02 section 10): the rate he confirmed for
    // a foreign receipt, and "Pay the per diem" / "Pay the claim instead".
    const ownerOptions = ownerApprovalOptions(object);
    if (ownerOptions === null)
      return actionFail(
        400,
        'problem.approval.decisionFieldsInvalid',
        {},
        'Review the decision fields before recording this decision.',
        {
          code: 'APPROVAL_DECISION_FIELDS_INVALID',
          actionName: 'approveRecord',
          values,
          remedies: [{ id: 'review_approval_queue' }],
        },
      );
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      assertNotOwnRecord(context, parsed.data.type, parsed.data.id);
      if (parsed.data.type === 'time')
        context.repository.operationalApproveTime(
          context.principal,
          parsed.data.id,
          parsed.data.decision,
          parsed.data.reason,
        );
      else {
        const { ownerClassification } = context.repository.operationalApproveExpense(
          context.principal,
          parsed.data.id,
          parsed.data.decision,
          parsed.data.reason,
          ownerOptions,
        );
        if (ownerClassification?.state === 'needs_confirmation')
          return actionSuccess(
            'action.approval.ownerExpenseNeedsConfirmation',
            {
              rate: ownerClassification.proposedRate,
              from: ownerClassification.sourceCurrency,
              to: ownerClassification.projectCurrency,
              date: ownerClassification.rateDate,
            },
            `Approved. The expense is not billed yet: confirm the ECB rate ${ownerClassification.proposedRate} (${ownerClassification.sourceCurrency} to ${ownerClassification.projectCurrency}, ${ownerClassification.rateDate}) to charge it to the client.`,
          );
        if (ownerOptions.claimCover)
          return actionSuccess(
            'action.approval.claimCoverRecorded',
            {},
            'Choice saved. The worker is not paid twice.',
          );
        if (ownerClassification?.state === 'classified' && !ownerClassification.perDiemCovered) {
          const charged = context.sqlite
            .prepare(
              "SELECT client_treatment FROM expense WHERE id=? AND client_treatment='reimbursable'",
            )
            .get(parsed.data.id);
          if (charged)
            return actionSuccess(
              'action.approval.ownerExpenseCharged',
              {},
              'Approved and charged to the client.',
            );
        }
        // Approved, but a foreign receipt without a stored ECB rate stays unclassified.
        if (ownerClassification?.state === 'needs_rate')
          return actionSuccess(
            'action.approval.ownerExpenseNeedsRate',
            {
              from: ownerClassification.sourceCurrency,
              to: ownerClassification.projectCurrency,
              date: ownerClassification.spentOn,
            },
            `Approved. The expense is not billed yet: no ECB rate is stored for ${ownerClassification.sourceCurrency} to ${ownerClassification.projectCurrency} on ${ownerClassification.spentOn}. Enter the conversion in Money › Currency conversions.`,
          );
      }
      if (parsed.data.decision === 'needs_changes')
        return actionSuccess(
          'action.approval.sentBack',
          {},
          'Sent back to the worker with your note.',
        );
      if (parsed.data.decision === 'rejected')
        return actionSuccess(
          'action.approval.rejected',
          {},
          'Rejected. The worker can see your reason.',
        );
      return context.principal.role === 'owner_admin' && parsed.data.decision === 'approved'
        ? actionSuccess(
            'action.approval.ownerDecisionRecorded',
            {},
            'Owner approval recorded, including financial review. Sale rates and expense classification still follow Finance configuration.',
          )
        : actionSuccess('action.approval.decisionRecorded', {}, 'Decision recorded');
    } catch (error) {
      return approvalFailure(
        error,
        parsed.data.type,
        parsed.data.id,
        values,
        'operational',
        context && error instanceof ConflictError
          ? currentReviewStatus(context, parsed.data.type, parsed.data.id, 'operational')
          : undefined,
      );
    } finally {
      context?.sqlite.close();
    }
  },
  /**
   * Approve a reviewed group (for example one worker's week) in one transaction.
   * Every item carries the version the reviewer saw; any changed, missing,
   * unauthorized or no-longer-submitted item rolls the whole batch back and the
   * failing record is reported, so nothing is half-approved.
   */
  approveBatch: async ({ locals, request, params }: PortalActionEvent) => {
    if (params.section !== 'approvals')
      return actionFail(404, 'action.navigation.wrongSection', {}, 'Wrong section');
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, 'Sign in again to continue.', {
        code: 'APPROVAL_SIGN_IN_REQUIRED',
        actionName: 'approveBatch',
        remedies: [{ id: 'sign_in_again' }],
      });
    const form = await request.formData().catch(() => null);
    if (!form)
      return actionFail(400, 'problem.approval.formUnreadable', {}, undefined, {
        code: 'APPROVAL_FORM_UNREADABLE',
        actionName: 'approveBatch',
        remedies: [{ id: 'review_approval_queue' }],
      });
    const items = parseApprovalBatchItems(form.getAll('item'));
    if (!items)
      return actionFail(
        400,
        'problem.approval.decisionFieldsInvalid',
        {},
        'Review the decision fields before recording this decision.',
        {
          code: 'APPROVAL_DECISION_FIELDS_INVALID',
          actionName: 'approveBatch',
          remedies: [{ id: 'review_approval_queue' }],
        },
      );
    let context: ReturnType<typeof openPortalRepository> | undefined;
    let current: BatchItem | undefined;
    try {
      context = openPortalRepository(locals);
      const opened = context;
      let minutes = 0;
      // Open point 22: a project manager's batch is one notice for the owner.
      opened.repository.withPmApprovalBatch(() =>
        withAssignmentFinanceTransaction(opened.sqlite, () => {
          for (const item of items) {
            current = item;
            const row = opened.sqlite
              .prepare(
                item.type === 'time'
                  ? 'SELECT version,minutes FROM time_entry WHERE id=?'
                  : 'SELECT version,0 minutes FROM expense WHERE id=?',
              )
              .get(item.id) as { version: number; minutes: number } | undefined;
            if (!row)
              throw new ValidationError(
                item.type === 'time' ? 'Time entry not found' : 'Expense not found',
              );
            // Optimistic concurrency: approve exactly the version the reviewer saw.
            if (Number(row.version) !== item.version)
              throw new ConflictError(
                item.type === 'time'
                  ? 'Time entry changed or is not submitted'
                  : 'Expense changed before approval',
              );
            assertNotOwnRecord(opened, item.type, item.id);
            if (item.type === 'time') {
              opened.repository.operationalApproveTime(opened.principal, item.id, 'approved');
              minutes += Number(row.minutes) || 0;
            } else
              opened.repository.operationalApproveExpense(opened.principal, item.id, 'approved');
          }
        }),
      );
      const timeOnly = items.every((item) => item.type === 'time');
      const hours = clockHoursFromMinutes(minutes);
      const one = items.length === 1;
      return timeOnly
        ? actionSuccess(
            one ? 'action.approval.batchTimeApprovedOne' : 'action.approval.batchTimeApproved',
            { count: items.length, hours },
            one
              ? `Approved 1 time entry (${hours} h).`
              : `Approved ${items.length} time entries (${hours} h).`,
          )
        : actionSuccess(
            one ? 'action.approval.batchApprovedOne' : 'action.approval.batchApproved',
            { count: items.length },
            one ? 'Approved 1 record.' : `Approved ${items.length} records.`,
          );
    } catch (error) {
      const failed = current ?? items[0]!;
      const values = { id: failed.id, type: failed.type, decision: 'approved' };
      return approvalFailure(
        error,
        failed.type,
        failed.id,
        values,
        'operational',
        context && error instanceof ConflictError
          ? currentReviewStatus(context, failed.type, failed.id, 'operational')
          : undefined,
      );
    } finally {
      context?.sqlite.close();
    }
  },
  financeApprove: async ({ locals, request, params }: PortalActionEvent) => {
    if (params.section !== 'approvals')
      return actionFail(404, 'action.navigation.wrongSection', {}, 'Wrong section');
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, 'Sign in again to continue.', {
        code: 'FINANCE_REVIEW_SIGN_IN_REQUIRED',
        actionName: 'financeApprove',
        remedies: [{ id: 'sign_in_again' }],
      });
    const object = await formObject(request).catch(() => null);
    if (!object)
      return actionFail(400, 'problem.approval.formUnreadable', {}, undefined, {
        code: 'FINANCE_REVIEW_FORM_UNREADABLE',
        actionName: 'financeApprove',
        remedies: [{ id: 'review_approval_queue' }],
      });
    const values = approvalValues(object);
    const parsed = financeDecisionSchema.safeParse(object);
    if (!parsed.success)
      return actionFail(
        400,
        'problem.approval.financeFieldsInvalid',
        {},
        'Choose a valid record and Finance treatment before recording the review.',
        {
          code: 'FINANCE_REVIEW_FIELDS_INVALID',
          actionName: 'financeApprove',
          values,
          fields: decisionFieldErrors(parsed.error.flatten().fieldErrors, values, true),
          remedies: [{ id: 'review_approval_queue' }],
        },
      );
    if (parsed.data.type === 'time' && parsed.data.billable === undefined)
      return actionFail(
        400,
        'problem.approval.financeTreatmentRequired',
        { recordType: 'time' },
        'Choose billable or non-billable treatment for approved time before recording Finance review.',
        {
          code: 'FINANCE_REVIEW_TREATMENT_REQUIRED',
          actionName: 'financeApprove',
          values,
          fields: { billable: ['problem.approval.financeTreatmentRequired'] },
          remedies: [{ id: 'review_updated_record', recordId: parsed.data.id }],
        },
      );
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      if (parsed.data.type === 'expense') {
        // A stale page can still submit after classification changes. Keep the
        // prerequisite explicit at the action boundary as well as in the UI.
        if (!['owner_admin', 'finance_admin'].includes(context.principal.role))
          return actionFail(
            403,
            'problem.finance.roleRequired',
            {},
            'Finance access is required for this review.',
            {
              code: 'FINANCE_ROLE_REQUIRED',
              remedies: [{ id: 'contact_finance_owner' }],
              values,
            },
          );
        const expense = context.sqlite
          .prepare(
            "SELECT commercial_classification_state FROM expense WHERE id=? AND approval_state='approved' AND finance_approved_at IS NULL AND invoice_id IS NULL AND billing_state='unlocked' AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl JOIN expense correction ON correction.id=rcl.correction_id WHERE rcl.record_type='expense' AND rcl.original_id=expense.id AND correction.approval_state<>'rejected')",
          )
          .get(parsed.data.id) as { commercial_classification_state: string } | undefined;
        if (expense && expense.commercial_classification_state !== 'classified')
          return actionFail(
            409,
            'problem.approval.expenseClassificationRequired',
            {},
            'Classify this expense in Finance before recording Finance review.',
            {
              code: 'EXPENSE_CLASSIFICATION_REQUIRED',
              remedies: [{ id: 'classify_expense', recordId: parsed.data.id }],
              values,
            },
          );
      }
      if (parsed.data.type === 'time') {
        if (!['owner_admin', 'finance_admin'].includes(context.principal.role))
          return actionFail(
            403,
            'problem.finance.roleRequired',
            {},
            'Finance access is required for this review.',
            {
              code: 'FINANCE_ROLE_REQUIRED',
              actionName: 'financeApprove',
              remedies: [{ id: 'contact_finance_owner' }],
              values,
            },
          );
        const openedContext = context;
        const decision = withAssignmentFinanceTransaction(openedContext.sqlite, () => {
          const source = openedContext.sqlite
            .prepare(
              `SELECT te.project_id projectId,te.worker_id workerId,te.work_date workDate,
                      p.currency,p.name projectName,u.name workerName
                 FROM time_entry te
                 JOIN project p ON p.id=te.project_id
                 JOIN user u ON u.id=te.worker_id
                WHERE te.id=? AND te.approval_state='approved'
                  AND te.billability_state='pending' AND te.finance_approved_at IS NULL
                  AND te.invoice_id IS NULL AND te.billing_status='unlocked'`,
            )
            .get(parsed.data.id) as
            | {
                projectId: string;
                workerId: string;
                workDate: string;
                currency: string;
                projectName: string;
                workerName: string;
              }
            | undefined;
          if (source) {
            const covered = (table: 'internal_cost_rule' | 'compensation_rule'): boolean =>
              Boolean(
                openedContext.sqlite
                  .prepare(
                    `SELECT 1 FROM ${table} WHERE worker_id=? AND currency=?
                      AND (project_id=? OR project_id IS NULL)
                      AND effective_from<=?
                      AND (effective_to IS NULL OR effective_to>=?) LIMIT 1`,
                  )
                  .get(
                    source.workerId,
                    source.currency,
                    source.projectId,
                    source.workDate,
                    source.workDate,
                  ),
              );
            const costMissing = !covered('internal_cost_rule');
            const compensationMissing = !covered('compensation_rule');
            if (costMissing || compensationMissing) {
              const messageKey = costMissing
                ? compensationMissing
                  ? 'problem.approval.timeCostAndCompensationRequired'
                  : 'problem.approval.timeCostRequired'
                : 'problem.approval.timeCompensationRequired';
              const code = costMissing
                ? compensationMissing
                  ? 'FINANCE_REVIEW_COST_AND_COMPENSATION_REQUIRED'
                  : 'FINANCE_REVIEW_INTERNAL_COST_REQUIRED'
                : 'FINANCE_REVIEW_COMPENSATION_REQUIRED';
              const fallback = costMissing
                ? compensationMissing
                  ? 'Internal cost and worker compensation are missing for this approved time. Set both before Finance review.'
                  : 'Internal cost is missing for this approved time. Set it before Finance review.'
                : 'Worker compensation is missing for this approved time. Set it before Finance review.';
              return actionFail(
                409,
                messageKey,
                {
                  workerName: source.workerName,
                  projectName: source.projectName,
                  workDate: source.workDate,
                },
                fallback,
                {
                  code,
                  actionName: 'financeApprove',
                  values,
                  remedies: [{ id: 'review_finance_rules', projectId: source.projectId }],
                  correlationId: locals.correlationId,
                },
              );
            }
          }
          openedContext.repository.financeApproveTime(
            openedContext.principal,
            parsed.data.id,
            parsed.data.billable === 'yes',
          );
          return null;
        });
        if (decision) return decision;
      } else context.repository.financeApproveExpense(context.principal, parsed.data.id);
      return actionSuccess('action.approval.financeReviewRecorded', {}, 'Finance review recorded');
    } catch (error) {
      return approvalFailure(
        error,
        parsed.data.type,
        parsed.data.id,
        values,
        'finance',
        context && error instanceof ConflictError
          ? currentReviewStatus(context, parsed.data.type, parsed.data.id, 'finance')
          : undefined,
      );
    } finally {
      context?.sqlite.close();
    }
  },
};
