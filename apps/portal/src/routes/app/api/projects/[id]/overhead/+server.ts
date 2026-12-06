import { randomUUID } from 'node:crypto';
import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AccessDeniedError,
  ConflictError,
  R4_SCHEMA_MISSING_MESSAGE,
  ValidationError,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import { clearFinanceEngineCache } from '$lib/server/finance-engine-api';

/**
 * "Add overhead per hour" (plan 08 3.4), Project settings > Money. GET reads the switch;
 * POST turns it on or off from a date with a reason: a successor commercial policy that
 * copies every other rule, audited with before / after, reason and actor role. Owner and
 * Finance change it; the auditor reads it. 409 while the R4 database update is missing.
 */
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const projectId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u);
const bodySchema = z
  .object({
    enabled: z.boolean(),
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
    reason: z.string().trim().max(500).default(''),
  })
  .strict();

type Context = ReturnType<typeof openPortalRepository>;

function failure(caught: unknown, correlationId: string) {
  const status =
    caught instanceof AccessDeniedError
      ? 403
      : caught instanceof ConflictError
        ? 409
        : caught instanceof ValidationError
          ? 400
          : 500;
  if (status === 500)
    console.error('Project overhead switch failed', {
      correlationId,
      cause: caught instanceof Error ? { name: caught.name, message: caught.message } : 'unknown',
    });
  const message = status === 500 ? 'The overhead switch could not be saved. Nothing changed.' : (caught as Error).message;
  return json(
    {
      success: false,
      code: message === R4_SCHEMA_MISSING_MESSAGE ? 'R4_SCHEMA_MISSING' : undefined,
      message,
      correlationId,
    },
    { status, headers },
  );
}

function state(context: Context, id: string) {
  return {
    ...context.repository.projectOverheadState(context.principal, id),
    canEdit: ['owner_admin', 'finance_admin'].includes(context.principal.role),
    today: new Date().toISOString().slice(0, 10),
  };
}

export const GET: RequestHandler = ({ locals, params }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session) return json({ success: false, correlationId }, { status: 401, headers });
  if (!['owner_admin', 'finance_admin', 'auditor_read_only'].includes(String(locals.user.role)))
    return json({ success: false, correlationId }, { status: 403, headers });
  const id = projectId.safeParse(params.id);
  if (!id.success) return json({ success: false, correlationId }, { status: 400, headers });
  let context: Context | undefined;
  try {
    context = openPortalRepository(locals);
    return json({ success: true, ...state(context, id.data) }, { headers });
  } catch (caught) {
    return failure(caught, correlationId);
  } finally {
    context?.sqlite.close();
  }
};

export const POST: RequestHandler = async ({ locals, request, url, params }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session) return json({ success: false, correlationId }, { status: 401, headers });
  if (request.headers.get('origin') !== url.origin)
    return json({ success: false, correlationId }, { status: 403, headers });
  if (!['owner_admin', 'finance_admin'].includes(String(locals.user.role)))
    return json({ success: false, correlationId }, { status: 403, headers });
  const id = projectId.safeParse(params.id);
  const text = await request.text();
  if (text.length > 4_000) return json({ success: false, correlationId }, { status: 413, headers });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ success: false, correlationId }, { status: 400, headers });
  }
  const parsed = bodySchema.safeParse(body);
  if (!id.success || !parsed.success)
    return json(
      { success: false, message: 'Choose a date and write why you change it.', correlationId },
      { status: 400, headers },
    );
  let context: Context | undefined;
  try {
    context = openPortalRepository(locals);
    context.repository.setProjectOverhead(context.principal, { projectId: id.data, ...parsed.data });
    // Profit after overhead moves from that date: drop cached project figures.
    clearFinanceEngineCache();
    return json({ success: true, ...state(context, id.data) }, { headers });
  } catch (caught) {
    return failure(caught, correlationId);
  } finally {
    context?.sqlite.close();
  }
};
