import { randomUUID } from 'node:crypto';
import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AccessDeniedError,
  ConflictError,
  OwnerTimeBatchBlockedError,
  OwnerTimeBlockedError,
  OwnerTimeControls,
  ValidationError,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import { externalIncomeBody } from '$lib/server/external-income-input';

/**
 * One change for many time entries (Owner request 2026-12-04, BBS Mexico; R2 plan 06 §5, §8):
 * - mark_external / revert_external: "Already invoiced outside" and its undo (Owner, Finance)
 * - delete / reopen: Owner only, in any state money has not moved on
 * - edit: Owner only, one change for every row (`change`: category, minutes or addMinutes)
 * Limits: 200 rows for mark/undo, 50 for delete, reopen and edit.
 * `releaseDraft: true` is the consent to take rows off draft invoices in the same transaction;
 * without it such rows answer code on_draft_invoice and `drafts` names the drafts.
 * `ensureAssignment: true` (edit) extends the assignments of rows on days they do not cover;
 * without it such rows answer code no_assignment ("Extend the assignments and continue").
 * All-or-nothing: if any entry is blocked or changed meanwhile, nothing is written and the
 * response lists every blocked entry (409 BATCH_BLOCKED) with its fix button. One audit event
 * per entry, sharing the batch id.
 */
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const BODY_LIMIT = 64_000;
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u);
const change = z.union([
  z.object({ category: z.enum(['regular', 'overtime', 'travel', 'standby']) }).strict(),
  z.object({ minutes: z.number().int().min(1).max(1440) }).strict(),
  z
    .object({
      addMinutes: z
        .number()
        .int()
        .min(-600)
        .max(600)
        .refine((value) => value !== 0),
    })
    .strict(),
]);
const LIMITS = { mark_external: 200, revert_external: 200, delete: 50, reopen: 50, edit: 50 };
const bodySchema = z
  .object({
    operation: z.enum(['mark_external', 'revert_external', 'delete', 'reopen', 'edit']),
    reason: z.string().trim().max(2000).default(''),
    reference: z.string().trim().max(200).optional(),
    /** mark_external: one total invoiced outside for the selection, split by hours. */
    income: externalIncomeBody.optional(),
    change: change.optional(),
    releaseDraft: z.boolean().optional(),
    ensureAssignment: z.boolean().optional(),
    items: z
      .array(z.object({ id, version: z.number().int().min(1), draftInvoiceId: id.nullable().optional() }).strict())
      .min(1)
      .max(200),
  })
  .strict()
  .refine((body) => body.reference === undefined || body.operation === 'mark_external', {
    message: 'reference is only allowed for mark_external',
    path: ['reference'],
  })
  .refine((body) => body.income === undefined || body.operation === 'mark_external', {
    message: 'income is only allowed for mark_external',
    path: ['income'],
  })
  .refine((body) => (body.operation === 'edit') === (body.change !== undefined), {
    message: 'change is required for edit and only allowed there',
    path: ['change'],
  })
  .refine((body) => body.ensureAssignment !== true || body.operation === 'edit', {
    message: 'ensureAssignment is only allowed for edit',
    path: ['ensureAssignment'],
  })
  .refine((body) => body.items.length <= LIMITS[body.operation], {
    message: 'too many items for this operation',
    path: ['items'],
  });

const forbidden = (correlationId: string) =>
  json(
    {
      success: false,
      code: 'forbidden',
      message: 'You do not have permission for this change.',
      correlationId,
    },
    { status: 403, headers },
  );

export const POST: RequestHandler = async ({ locals, request, url }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session)
    return json({ success: false, correlationId }, { status: 401, headers });
  if (request.headers.get('origin') !== url.origin) return forbidden(correlationId);
  const role = String(locals.user.role);
  if (!['owner_admin', 'finance_admin'].includes(role)) return forbidden(correlationId);
  const text = await request.text();
  if (text.length > BODY_LIMIT)
    return json({ success: false, correlationId }, { status: 413, headers });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(
      {
        success: false,
        code: 'validation',
        message: 'Check the values and the reason.',
        correlationId,
      },
      { status: 400, headers },
    );
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success)
    return json(
      {
        success: false,
        code: 'validation',
        message: 'Check the values and the reason.',
        correlationId,
      },
      { status: 400, headers },
    );
  const input = parsed.data;
  if (role !== 'owner_admin' && !['mark_external', 'revert_external'].includes(input.operation))
    return forbidden(correlationId);
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const repository = context.repository;
    const controls = new OwnerTimeControls(context.sqlite, {
      ensureAssignment: (principal, value) =>
        repository.ownerEnsureCoveringAssignment(principal, value),
    });
    const result = controls.applyBatch(context.principal, {
      operation: input.operation,
      reason: input.reason,
      reference: input.operation === 'mark_external' ? (input.reference ?? null) : undefined,
      income: input.operation === 'mark_external' ? (input.income ?? null) : undefined,
      change: input.operation === 'edit' ? input.change : undefined,
      releaseDraft: input.releaseDraft === true,
      ensureAssignment: input.operation === 'edit' && input.ensureAssignment === true,
      items: input.items,
    });
    return json(
      {
        success: true,
        operation: result.operation,
        batchId: result.batchId,
        applied: result.applied,
        count: result.count,
        minutes: result.minutes,
        minutesAfter: result.minutesAfter,
        releasedDrafts: result.releasedDrafts,
        days: result.days.map((day) => ({
          workerId: day.workerId,
          workerName: day.workerName,
          projectId: day.projectId,
          from: day.from,
          to: day.to,
          before: day.before,
          after: day.after,
        })),
      },
      { headers },
    );
  } catch (caught) {
    if (caught instanceof OwnerTimeBatchBlockedError)
      return json(
        {
          success: false,
          code: 'BATCH_BLOCKED',
          message: caught.message,
          blocked: caught.blocked.map((item) => ({
            id: item.id,
            code: item.code,
            message: item.message,
            invoice: item.invoice,
            fix: item.fix,
            workDate: item.workDate,
            workerName: item.workerName,
            minutes: item.minutes,
          })),
          drafts: caught.drafts,
          correlationId,
        },
        { status: 409, headers },
      );
    if (caught instanceof AccessDeniedError)
      return json(
        { success: false, code: 'forbidden', message: caught.message, correlationId },
        { status: 403, headers },
      );
    if (caught instanceof ValidationError)
      return json(
        { success: false, code: 'validation', message: caught.message, correlationId },
        { status: 400, headers },
      );
    if (caught instanceof ConflictError)
      return json(
        {
          success: false,
          code:
            caught instanceof OwnerTimeBlockedError
              ? caught.block.code
              : /changed\. Reload before continuing/u.test(caught.message)
                ? 'stale'
                : 'record_blocked',
          message: caught.message,
          invoice: caught instanceof OwnerTimeBlockedError ? caught.block.invoice : null,
          fix: caught instanceof OwnerTimeBlockedError ? caught.block.fix : null,
          correlationId,
        },
        { status: 409, headers },
      );
    console.error('Owner time batch failed', {
      correlationId,
      operation: input.operation,
      size: input.items.length,
      cause: caught instanceof Error ? { name: caught.name, message: caught.message } : 'unknown',
    });
    return json(
      {
        success: false,
        code: 'error',
        message: 'The change could not be saved. Nothing changed.',
        correlationId,
      },
      { status: 500, headers },
    );
  } finally {
    context?.sqlite.close();
  }
};
