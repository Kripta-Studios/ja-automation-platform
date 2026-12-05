import { randomUUID } from 'node:crypto';
import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AccessDeniedError,
  ConflictError,
  OwnerExpenseBatchBlockedError,
  OwnerExpenseBlockedError,
  ValidationError,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import { ownerExpenseControls } from '$lib/server/owner-expense-controls';

/**
 * One change for many expenses (R2 plan 06, sections 5.5 and 8), same shape as the hours batch:
 * - mark_external / revert_external: Owner, Finance (200 rows)
 * - delete / reopen / edit: Owner only (50 rows); `change` for edit is one of `category` or
 *   `clientTreatment` (charge to client or not). Amounts are never bulk-edited.
 * `releaseDraft: true` takes rows off draft invoices in the same transaction. All or nothing:
 * 409 BATCH_BLOCKED lists every blocked expense with its fix. Totals are per currency.
 */
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const BODY_LIMIT = 64_000;
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u);
const change = z.union([
  z.object({ category: z.string().trim().min(1).max(80) }).strict(),
  z.object({ clientTreatment: z.enum(['reimbursable', 'non_billable']) }).strict(),
]);
const LIMITS = { classify: 50, mark_external: 200, revert_external: 200, delete: 50, reopen: 50, edit: 50 };
const bodySchema = z
  .object({
    operation: z.enum(['classify', 'mark_external', 'revert_external', 'delete', 'reopen', 'edit']),
    reason: z.string().trim().max(2000).default(''),
    reference: z.string().trim().max(200).optional(),
    change: change.optional(),
    fillMissingRefundOnly: z.boolean().optional(),
    classification: z.object({ chargeClient: z.boolean().optional(), reimburseWorker: z.boolean().optional() }).strict().refine(value => value.chargeClient !== undefined || value.reimburseWorker !== undefined).optional(),
    releaseDraft: z.boolean().optional(),
    items: z
      .array(z.object({ id, version: z.number().int().min(1), draftInvoiceId: id.nullable().optional() }).strict())
      .min(1)
      .max(200),
  })
  .strict()
  .refine((body) => (body.operation === 'classify') === (body.classification !== undefined), { path: ['classification'] })
  .refine((body) => body.reference === undefined || body.operation === 'mark_external', {
    path: ['reference'],
  })
  .refine((body) => (body.operation === 'edit') === (body.change !== undefined), {
    path: ['change'],
  })
  .refine((body) => body.items.length <= LIMITS[body.operation], { path: ['items'] });

const reply = (status: number, body: Record<string, unknown>) =>
  json({ success: false, ...body }, { status, headers });

export const POST: RequestHandler = async ({ locals, request, url }) => {
  const correlationId = locals.correlationId || randomUUID();
  const forbidden = () =>
    reply(403, {
      code: 'forbidden',
      message: 'You do not have permission for this change.',
      correlationId,
    });
  const invalid = () =>
    reply(400, { code: 'validation', message: 'Check the values and the reason.', correlationId });
  if (!locals.user || !locals.session) return reply(401, { correlationId });
  if (request.headers.get('origin') !== url.origin) return forbidden();
  const role = String(locals.user.role);
  if (!['owner_admin', 'finance_admin'].includes(role)) return forbidden();
  const text = await request.text();
  if (text.length > BODY_LIMIT) return reply(413, { correlationId });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return invalid();
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return invalid();
  const input = parsed.data;
  if (role !== 'owner_admin' && !['classify', 'mark_external', 'revert_external'].includes(input.operation))
    return forbidden();
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const result = ownerExpenseControls(context).applyBatch(context.principal, {
      operation: input.operation,
      reason: input.reason,
      reference: input.operation === 'mark_external' ? (input.reference ?? null) : undefined,
      classification: input.classification,
      fillMissingRefundOnly: input.fillMissingRefundOnly,
      change: input.operation === 'edit' ? input.change : undefined,
      releaseDraft: input.releaseDraft === true,
      items: input.items,
    });
    return json(
      {
        success: true,
        operation: result.operation,
        batchId: result.batchId,
        applied: result.applied,
        count: result.count,
        skipped: result.skipped,
        totals: result.totals,
        releasedDrafts: result.releasedDrafts,
      },
      { headers },
    );
  } catch (caught) {
    if (caught instanceof OwnerExpenseBatchBlockedError)
      return reply(409, {
        code: 'BATCH_BLOCKED',
        message: caught.message,
        blocked: caught.blocked.map((item) => ({
          id: item.id,
          code: item.code,
          message: item.message,
          invoice: item.invoice,
          fix: item.fix,
          spentOn: item.spentOn,
          workerName: item.workerName,
          amountMinor: item.amountMinor,
          currency: item.currency,
        })),
        drafts: caught.drafts,
        correlationId,
      });
    if (caught instanceof AccessDeniedError)
      return reply(403, { code: 'forbidden', message: caught.message, correlationId });
    if (caught instanceof ValidationError)
      return reply(400, { code: 'validation', message: caught.message, correlationId });
    if (caught instanceof ConflictError) {
      const blocked = caught instanceof OwnerExpenseBlockedError ? caught.block : null;
      return reply(409, {
        code: blocked?.code ?? (/changed/u.test(caught.message) ? 'stale' : 'record_blocked'),
        message: caught.message,
        invoice: blocked?.invoice ?? null,
        fix: blocked?.fix ?? null,
        correlationId,
      });
    }
    console.error('Owner expense batch failed', {
      correlationId,
      operation: input.operation,
      size: input.items.length,
      cause: caught instanceof Error ? { name: caught.name, message: caught.message } : 'unknown',
    });
    return reply(500, {
      code: 'error',
      message: 'The change could not be saved. Nothing changed.',
      correlationId,
    });
  } finally {
    context?.sqlite.close();
  }
};
