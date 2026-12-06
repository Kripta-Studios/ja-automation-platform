import { randomUUID } from 'node:crypto';
import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AccessDeniedError,
  BackOfficeChanges,
  ConflictError,
  OwnerExpenseBlockedError,
  stageReceiptClientCorrection,
  currentExpenseSql,
  saveReceiptWithClientCorrections,
  ValidationError,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import { ownerExpenseControls } from '$lib/server/owner-expense-controls';
import { externalIncomeBody, externalIncomeEdit } from '$lib/server/external-income-input';

/**
 * Owner/Finance controls on one expense (R2 plan 06, section 3.2), the same verbs as hours:
 * - mark_external / revert_external: "Invoiced outside" and its undo (Owner, Finance)
 * - external_income: type, change or remove the amount invoiced outside (Owner, Finance;
 *   open point 26); mark_external takes it too, as `income`
 * - edit: Owner corrects a not sent, waiting, sent back or approved expense in place
 * - edit_and_approve: Owner fixes a waiting expense and approves it in one step
 * - delete / reopen: Owner; delete voids an expense with a classification history
 * - R5 back office: edit only (not approved: saved in place with the reason; approved: a
 *   proposal the owner approves with the switch on, a direct change with an owner notice with
 *   it off; never approves). The capability is re-read from the database in BackOfficeChanges.
 * `releaseDraft: true` is the consent to take the expense off its draft invoice in the same
 * transaction. Failures keep `message` and add `code`, the blocking `invoice` and `fix`.
 * `ensureAssignment: true` (edit, edit_and_approve) extends the assignment to the expense day;
 * without it a day outside the assignment answers 409 no_assignment with `assignment`.
 * GET answers the panel data ({ status, record }) for the project tab's edit sheet.
 * No email is ever sent from here.
 */
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u);
const reason = z.string().trim().max(2000).default('');
const version = z.number().int().min(1);
const releaseDraft = z.boolean().optional();
const draftInvoiceId = id.optional();
const clientChargeCorrections = z.array(z.object({
  invoiceId:id,invoiceVersion:version,correctedChargeMinor:z.string().regex(/^(?:0|[1-9]\d{0,15})$/u),correctedTaxMinor:z.string().regex(/^(?:0|[1-9]\d{0,15})$/u).optional(),
}).strict()).max(50).optional();
const editFields = {
  version,
  reason,
  spentOn: z.iso.date(),
  category: z.string().trim().min(1).max(80),
  vendor: z.string().trim().max(200),
  description: z.string().trim().max(5000),
  currency: z.string().length(3).optional(),
  amountMinor: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
  // R1 quantity x unit (migration 0102): both numbers, or both null for a plain amount.
  quantity: z.number().int().min(1).max(999).nullable().optional(),
  unitAmountMinor: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).nullable().optional(),
  assignmentExtraItemId: id.nullable().optional(),
  clientTreatment: z.enum(['reimbursable', 'non_billable']).optional(),
  correctedReimbursementMinor: z.string().regex(/^(?:0|[1-9]\d{0,15})$/u).optional(),
  reimburseWorker: z.boolean().optional(),
  /** Plan 06 §11: extend (or create) the assignment when the day is outside it. */
  ensureAssignment: z.boolean().optional(),
};
const bodySchema = z.discriminatedUnion('operation', [
  z
    .object({
      operation: z.literal('mark_external'),
      version,
      reason,
      reference: z.string().trim().max(200).optional(),
      releaseDraft,
      draftInvoiceId,
      income: externalIncomeBody.optional(),
    })
    .strict(),
  z.object({ operation: z.literal('revert_external'), version, reason }).strict(),
  z.object({ operation: z.literal('external_income'), ...externalIncomeEdit }).strict(),
  z
    .object({
      operation: z.literal('return_reimbursement'),
      version,
      reason,
      reference: z.string().trim().min(1).max(200),
      returnedOn: z.iso.date(),
    })
    .strict(),
  z.object({operation:z.literal('correct_invoice_charge'),version,invoiceId:id,invoiceVersion:version,
    correctedChargeMinor:z.string().regex(/^(?:0|[1-9]\d{0,15})$/u),correctedTaxMinor:z.string().regex(/^(?:0|[1-9]\d{0,15})$/u).optional(),reason}).strict(),
  z.object({ operation: z.literal('undo_delete'), version, reason }).strict(),
  z.object({ operation: z.literal('delete'), version, reason, releaseDraft, draftInvoiceId, clientChargeCorrections, correctedReimbursementMinor:editFields.correctedReimbursementMinor }).strict(),
  z.object({ operation: z.literal('reopen'), version, reason, releaseDraft, draftInvoiceId }).strict(),
  z.object({ operation: z.literal('edit'), ...editFields, releaseDraft, draftInvoiceId, clientChargeCorrections }).strict(),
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
  const backOffice = role === 'finance_admin' && Boolean(locals.user.backOffice);
  if (
    role !== 'owner_admin' &&
    !['mark_external', 'revert_external', 'external_income'].includes(input.operation) &&
    !(backOffice && input.operation === 'edit')
  )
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
        draftInvoiceId: input.draftInvoiceId, releaseDraft: input.releaseDraft === true,
        income: input.income ?? null,
      });
    else if (input.operation === 'undo_delete')
      result = controls.undoDelete(context.principal, { expenseId, ...input });
    else if (input.operation === 'correct_invoice_charge')
      result = stageReceiptClientCorrection(context.sqlite, context.repository, context.principal, {...input,expenseId});
    else if (input.operation === 'return_reimbursement')
      result = controls.recordReturnedReimbursement(context.principal, { expenseId, ...input });
    else if (input.operation === 'external_income')
      result = controls.setExternalIncome(context.principal, {
        expenseId,
        reason: input.reason,
        income: input.income,
        incomeVersion: input.incomeVersion,
      });
    else if (input.operation === 'revert_external')
      result = controls.revertInvoicedExternally(context.principal, {
        expenseId,
        version: input.version,
        reason: input.reason,
      });
    else if (input.operation === 'edit' || input.operation === 'edit_and_approve') {
      if (input.operation === 'edit' && input.clientChargeCorrections?.length && (backOffice || context.principal.role !== 'owner_admin')) throw new AccessDeniedError('Owner required');
      if ((input.reimburseWorker !== undefined || input.correctedReimbursementMinor !== undefined) && (backOffice || input.operation !== 'edit' || context.principal.role !== 'owner_admin')) throw new AccessDeniedError('Owner required');
      const values = {
        expenseId,
        version: input.version,
        reason: input.reason,
        spentOn: input.spentOn,
        category: input.category,
        vendor: input.vendor,
        description: input.description,
        amountMinor: input.amountMinor,
        currency: input.currency,
        quantity: input.quantity,
        unitAmountMinor: input.unitAmountMinor,
        assignmentExtraItemId: input.assignmentExtraItemId,
        clientTreatment: input.clientTreatment,
        correctedReimbursementMinor: input.correctedReimbursementMinor,
        reimburseWorker: input.reimburseWorker,
        ensureAssignment: input.ensureAssignment === true,
      };
      result =
        input.operation === 'edit' && backOffice
          ? new BackOfficeChanges(context.sqlite, { expenses: controls }).editExpense(
              context.principal,
              { ...values, draftInvoiceId: input.draftInvoiceId, releaseDraft: input.releaseDraft === true },
            )
          : input.operation === 'edit'
            ? saveReceiptWithClientCorrections(context.sqlite,context.repository,context.principal,values,input.clientChargeCorrections??[],(changed)=>
                controls.editExpense(context!.principal, {
                  ...values,draftInvoiceId: input.draftInvoiceId, releaseDraft: input.releaseDraft === true,
                },changed))
            : controls.editAndApprove(context.principal, values);
    } else
      result = saveReceiptWithClientCorrections(context.sqlite,context.repository,context.principal,{expenseId,version:input.version,reason:input.reason},
        input.operation==='delete' ? input.clientChargeCorrections??[] : [],()=>controls.manageExpense(context!.principal, {
        expenseId,
        correctedReimbursementMinor:input.operation==='delete' ? input.correctedReimbursementMinor : undefined,
        version: input.version,
        operation: input.operation,
        reason: input.reason,
        draftInvoiceId: input.draftInvoiceId, releaseDraft: input.releaseDraft === true,
      }));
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
        assignment: blocked?.assignment ?? null,
        correlationId,
      },
      { status, headers },
    );
  } finally {
    context?.sqlite.close();
  }
};

/** The expense's panel data for the project tab's edit sheet (same DTO as the expense page). */
export const GET: RequestHandler = async ({ locals, params }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session)
    return json({ success: false, correlationId }, { status: 401, headers });
  if (!['owner_admin', 'finance_admin'].includes(String(locals.user.role)))
    return failure(403, 'forbidden', correlationId);
  const expense = id.safeParse(params.id);
  if (!expense.success) return failure(400, 'validation', correlationId);
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const status = ownerExpenseControls(context).status(context.principal, expense.data);
    const row = context.sqlite
      .prepare(
        `SELECT e.id,e.spent_on,e.category,e.vendor,e.description,e.amount_minor,e.currency,
                e.client_treatment,e.quantity,e.unit_amount_minor,u.name worker_name
           FROM ${currentExpenseSql(context.sqlite)} e LEFT JOIN user u ON u.id=e.worker_id WHERE e.id=?`,
      )
      .get(expense.data) as Record<string, string | number | null> | undefined;
    if (!row) return failure(404, 'not_found', correlationId);
    return json(
      {
        success: true,
        status,
        workerName: String(row.worker_name ?? ''),
        record: {
          spent_on: String(row.spent_on),
          category: String(row.category),
          vendor: String(row.vendor ?? ''),
          description: String(row.description ?? ''),
          amount_minor: Number(row.amount_minor),
          currency: String(row.currency),
          client_treatment: String(row.client_treatment),
          quantity: row.quantity == null ? null : Number(row.quantity),
          unit_amount_minor: row.unit_amount_minor == null ? null : Number(row.unit_amount_minor),
        },
      },
      { headers },
    );
  } catch (caught) {
    const status =
      caught instanceof AccessDeniedError ? 403 : caught instanceof ValidationError ? 404 : 500;
    if (status === 500)
      console.error('Owner expense panel unavailable', {
        correlationId,
        cause: caught instanceof Error ? { name: caught.name, message: caught.message } : 'unknown',
      });
    return failure(
      status,
      status === 403 ? 'forbidden' : status === 404 ? 'not_found' : 'error',
      correlationId,
    );
  } finally {
    context?.sqlite.close();
  }
};
