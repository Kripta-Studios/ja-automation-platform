import { randomUUID } from 'node:crypto';
import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AccessDeniedError,
  ConflictError,
  V3AccessDeniedError,
  V3ConflictError,
  V3ValidationError,
  ValidationError,
} from '@ja/database';
import { isCurrency } from '@ja/billing-engine';
import { openPortalRepository } from '$lib/server/portal-repository';
import { changeStreamCurrency, streamCurrencyCheck } from '$lib/server/billing-stream-currency';

/**
 * New invoice › currency: GET = pre-flight (what changes, what blocks), POST = change the
 * project's invoice currency (project, enabled billing streams, issuer, tax profile).
 * Finance or Owner with a live session only; same-origin JSON writes. A project that already
 * has money recorded changes only for the owner with `confirmed: true` and the project version.
 */
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const idSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/u);
const currencySchema = z.string().refine((value) => isCurrency(value));
const querySchema = z.object({ projectId: idSchema, currency: currencySchema }).strict();
const bodySchema = z
  .object({
    projectId: idSchema,
    currency: currencySchema,
    expectedProjectVersion: z.number().int().min(0).max(1_000_000_000),
    legalEntityId: idSchema.nullable().optional(),
    taxProfileId: idSchema.nullable().optional(),
    /** Required (true) when the project already has money recorded; owner only. */
    confirmed: z.boolean().optional(),
  })
  .strict();

function denied(status: number, code: string, correlationId: string, detail?: string) {
  return json({ success: false, code, correlationId, ...(detail ? { detail } : {}) }, { status, headers });
}

function failure(caught: unknown, correlationId: string) {
  if (caught instanceof AccessDeniedError || caught instanceof V3AccessDeniedError)
    return denied(403, 'STREAM_CURRENCY_ACCESS_REQUIRED', correlationId);
  if (caught instanceof ConflictError || caught instanceof V3ConflictError)
    return denied(409, 'STREAM_CURRENCY_CONFLICT', correlationId, caught.message.slice(0, 300));
  if (caught instanceof ValidationError || caught instanceof V3ValidationError)
    return denied(400, 'STREAM_CURRENCY_INVALID', correlationId, caught.message.slice(0, 300));
  console.error('Stream currency change failed', {
    correlationId,
    cause: caught instanceof Error ? caught.name : 'unknown',
  });
  return denied(500, 'STREAM_CURRENCY_UNAVAILABLE', correlationId);
}

export const GET: RequestHandler = async ({ locals, url }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session) return denied(401, 'STREAM_CURRENCY_SIGN_IN', correlationId);
  const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return denied(400, 'STREAM_CURRENCY_INVALID', correlationId);
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    return json({ success: true, check: streamCurrencyCheck(context, parsed.data) }, { headers });
  } catch (caught) {
    return failure(caught, correlationId);
  } finally {
    context?.sqlite.close();
  }
};

export const POST: RequestHandler = async ({ locals, request, url }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session) return denied(401, 'STREAM_CURRENCY_SIGN_IN', correlationId);
  if (request.headers.get('origin') !== url.origin)
    return denied(403, 'STREAM_CURRENCY_ORIGIN', correlationId);
  const raw = await request.text();
  if (raw.length > 4_000) return denied(413, 'STREAM_CURRENCY_INVALID', correlationId);
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return denied(400, 'STREAM_CURRENCY_INVALID', correlationId);
  }
  const parsed = bodySchema.safeParse(value);
  if (!parsed.success) return denied(400, 'STREAM_CURRENCY_INVALID', correlationId);
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const result = changeStreamCurrency(context, parsed.data);
    return json({ success: true, result }, { headers });
  } catch (caught) {
    return failure(caught, correlationId);
  } finally {
    context?.sqlite.close();
  }
};
