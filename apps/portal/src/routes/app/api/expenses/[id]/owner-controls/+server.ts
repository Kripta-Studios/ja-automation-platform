import { randomUUID } from 'node:crypto';
import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AccessDeniedError,
  ConflictError,
  OwnerExpenseBlockedError,
  ValidationError,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import { ownerExpenseControls } from '$lib/server/owner-expense-controls';

/**
 * Owner/Finance controls on one expense (R2 plan 06, section 3.2), the same verbs as hours:
 * - mark_external / revert_external: "Invoiced outside" and its undo (Owner, Finance)
 * - edit: Owner corrects a not sent, waiting, sent back or approved expense in place
 * - edit_and_approve: Owner fixes a waiting expense and approves it in one step
 * - delete / reopen: Owner; delete voids an expense with a classification history
 * `releaseDraft: true` is the consent to take the expense off its draft invoice in the same
 * transaction. Failures keep `message` and add `code`, the blocking `invoice` and `fix`.
 * No email is ever sent from here.
 */
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u);
const reason = z.string().trim().min(3).max(2000);
const version = z.number().int().min(1);
const releaseDraft = z.boolean().optional();
const editFields = {
  version,
  reason,
  spentOn: z.iso.date(),
  category: z.string().trim().min(1).max(80),
  vendor: z.string().trim().max(200),
  description: z.string().trim().max(5000),
  amountMinor: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
  // R1 quantity x unit (migration 0102): both numbers, or both null for a plain amount.
  quantity: z.number().int().min(1).max(999).nullable().optional(),
  unitAmountMinor: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).nullable().optional(),
  assignmentExtraItemId: id.nullable().optional(),
  clientTreatment: z.enum(['reimbursable', 'non_billable']).optional(),
};
const bodySchema = z.discriminatedUnion('operation', [
  z
    .object({
      operation: z.literal('mark_external'),
      version,
      reason,
      reference: z.string().trim().max(200).optional(),
      releaseDraft,
    })
    .strict(),
  z.object({ operation: z.literal('revert_external'), version, reason }).strict(),
  z.object({ operation: z.literal('delete'), version, reason, releaseDraft }).strict(),
  z.object({ operation: z.literal('reopen'), version, reason, releaseDraft }).strict(),
  z.object({ operation: z.literal('edit'), ...editFields, releaseDraft }).strict(),
  z.object({ operation: z.literal('edit_and_approve'), ...editFields }).strict(),
]);

const failure = (status: number, code: string, correlationId: string, message?: string) =>
  json(
    { success: false, code, message, invoice: null, fix: null, correlationId },
    { status, headers },
  );

export const POST: RequestHandler = async ({ locals, request, url, params }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session)
    return json({ success: false, correlationId }, { status: 401, headers });
  if (request.headers.get('origin') !== url.origin) return failure(403, 'forbidden', correlationId);
  const role = String(locals.user.role);
  if (!['owner_admin', 'finance_admin'].includes(role))
    return failure(403, 'forbidden', correlationId);
  const expense = id.safeParse(params.id);
  const text = await request.text();
  if (text.length > 10_000)
    return json({ success: false, correlationId }, { status: 413, headers });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return failure(400, 'validation', correlationId, 'Check the values and the reason.');
  }
  const parsed = bodySchema.safeParse(body);
  if (!expense.success || !parsed.success)
    return failure(400, 'validation', correlationId, 'Check the values and the reason.');
  const input = parsed.data;
  if (role !== 'owner_admin' && !['mark_external', 'revert_external'].includes(input.operation))
    return failure(403, 'forbidden', correlationId);
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const controls = ownerExpenseControls(context);
    const expenseId = expense.data;
    let result: unknown;
    if (input.operation === 'mark_external')
      result = controls.markInvoicedExternally(context.principal, {
        expenseId,
        version: input.version,
        reason: input.reason,
        reference: input.reference ?? null,
        releaseDraft: input.releaseDraft === true,
      });
    else if (input.operation === 'revert_external')
      result = controls.revertInvoicedExternally(context.principal, {
        expenseId,
        version: input.version,
        reason: input.reason,
      });
    else if (input.operation === 'edit' || input.operation === 'edit_and_approve') {
      const values = {
        expenseId,
        version: input.version,
        reason: input.reason,
        spentOn: input.spentOn,
        category: input.category,
        vendor: input.vendor,
        description: input.description,
        amountMinor: input.amountMinor,
        quantity: input.quantity,
        unitAmountMinor: input.unitAmountMinor,
        assignmentExtraItemId: input.assignmentExtraItemId,
        clientTreatment: input.clientTreatment,
      };
      result =
        input.operation === 'edit'
          ? controls.editExpense(context.principal, {
              ...values,
              releaseDraft: input.releaseDraft === true,
            })
          : controls.editAndApprove(context.principal, values);
    } else
      result = controls.manageExpense(context.principal, {
        expenseId,
        version: input.version,
        operation: input.operation,
        reason: input.reason,
        releaseDraft: input.releaseDraft === true,
      });
    return json({ success: true, operation: input.operation, result }, { headers });
  } catch (caught) {
    const status =
      caught instanceof AccessDeniedError
        ? 403
        : caught instanceof ConflictError
          ? 409
          : caught instanceof ValidationError
            ? 400
            : 500;
    if (status === 500)
      console.error('Owner expense control failed', {
        correlationId,
        operation: input.operation,
        cause: caught instanceof Error ? { name: caught.name, message: caught.message } : 'unknown',
      });
    const blocked = caught instanceof OwnerExpenseBlockedError ? caught.block : null;
    const code = blocked
      ? blocked.code
      : status === 403
        ? 'forbidden'
        : status === 400
          ? 'validation'
          : status === 409
            ? /changed/u.test((caught as Error).message)
              ? 'stale'
              : 'record_blocked'
            : 'error';
    return json(
      {
        success: false,
        message:
          status === 500
            ? 'The change could not be saved. Nothing changed.'
            : (caught as Error).message,
        code,
        invoice: blocked?.invoice ?? null,
        fix: blocked?.fix ?? null,
        correlationId,
      },
      { status, headers },
    );
  } finally {
    context?.sqlite.close();
  }
};
