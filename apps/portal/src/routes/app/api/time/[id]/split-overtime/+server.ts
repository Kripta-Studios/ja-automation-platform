import { randomUUID } from 'node:crypto';
import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import { AccessDeniedError, ConflictError, ValidationError } from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';

/**
 * "Split into overtime" on a time entry (owner request 2026-12-03): Owner and Finance move
 * part of the hours to overtime in one audited action (see splitTimeIntoOvertime).
 */
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u);
const bodySchema = z
  .object({
    version: z.number().int().min(1),
    overtimeMinutes: z.number().int().min(1).max(1439),
    reason: z.string().trim().max(2000).default(''),
    requestKey: z.string().regex(/^[A-Za-z0-9:._-]{8,200}$/u),
  })
  .strict();

export const POST: RequestHandler = async ({ locals, request, url, params }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session) return json({ success: false, correlationId }, { status: 401, headers });
  if (request.headers.get('origin') !== url.origin)
    return json({ success: false, correlationId }, { status: 403, headers });
  if (!['owner_admin', 'finance_admin'].includes(String(locals.user.role)))
    return json({ success: false, correlationId }, { status: 403, headers });
  const entry = id.safeParse(params.id);
  const text = await request.text();
  if (text.length > 5_000) return json({ success: false, correlationId }, { status: 413, headers });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ success: false, correlationId }, { status: 400, headers });
  }
  const parsed = bodySchema.safeParse(body);
  if (!entry.success || !parsed.success)
    return json({ success: false, message: 'Check the hours and the reason.', correlationId }, { status: 400, headers });
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const result = context.repository.splitTimeIntoOvertime(context.principal, {
      timeEntryId: entry.data,
      ...parsed.data,
    });
    return json({ success: true, result }, { headers });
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
      console.error('Split into overtime failed', {
        correlationId,
        cause: caught instanceof Error ? { name: caught.name, message: caught.message } : 'unknown',
      });
    return json(
      {
        success: false,
        message: status === 500 ? 'The split could not be saved. Nothing changed.' : (caught as Error).message,
        correlationId,
      },
      { status, headers },
    );
  } finally {
    context?.sqlite.close();
  }
};
