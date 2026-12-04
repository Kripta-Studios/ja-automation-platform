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

/**
 * One change for many approved time entries (Owner request 2026-12-04, BBS Mexico):
 * - mark_external / revert_external: "Already invoiced outside" and its undo (Owner, Finance)
 * - delete / reopen: Owner only
 * All-or-nothing: if any entry is blocked or changed meanwhile, nothing is written and the
 * response lists every blocked entry (409 BATCH_BLOCKED). One audit event per entry, sharing
 * the batch id.
 */
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const BODY_LIMIT = 64_000;
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u);
const bodySchema = z
  .object({
    operation: z.enum(['mark_external', 'revert_external', 'delete', 'reopen']),
    reason: z.string().trim().min(3).max(2000),
    reference: z.string().trim().max(200).optional(),
    items: z
      .array(z.object({ id, version: z.number().int().min(1) }).strict())
      .min(1)
      .max(200),
  })
  .strict()
  .refine((body) => body.reference === undefined || body.operation === 'mark_external', {
    message: 'reference is only allowed for mark_external',
    path: ['reference'],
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
    const result = new OwnerTimeControls(context.sqlite).applyBatch(context.principal, {
      operation: input.operation,
      reason: input.reason,
      reference: input.operation === 'mark_external' ? (input.reference ?? null) : undefined,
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
            workDate: item.workDate,
            workerName: item.workerName,
            minutes: item.minutes,
          })),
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
