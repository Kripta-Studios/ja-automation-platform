import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AccessDeniedError,
  V3AccessDeniedError,
  V3ConflictError,
  V3NotFoundError,
  V3ValidationError,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';

const headers = { 'cache-control': 'private, no-store' };
const failure = (status: number, code: string, message: string) =>
  json({ success: false, code, message }, { status, headers });
const minor = z
  .string()
  .regex(/^(?:0|[1-9][0-9]{0,15})$/u)
  .nullable()
  .optional();
const body = z
  .object({
    expectedVersion: z.number().int().positive(),
    clientRateMinor: minor,
    workerRateMinor: minor,
    expectedClientCurrency: z
      .string()
      .regex(/^[A-Z]{3}$/u)
      .optional(),
    expectedWorkerCurrency: z
      .string()
      .regex(/^[A-Z]{3}$/u)
      .optional(),
  })
  .strict();
const handle: RequestHandler = async ({ locals, params, request, url }) => {
  if (!locals.user || !locals.session) return failure(401, 'unauthorized', 'Sign in required.');
  if (!['owner_admin', 'finance_admin'].includes(String(locals.user.role)))
    return failure(403, 'forbidden', 'Finance access required.');
  const change = request.method === 'POST';
  if (change && request.headers.get('origin') !== url.origin)
    return failure(403, 'forbidden', 'Invalid request origin.');
  const input = change ? body.safeParse(await request.json().catch(() => null)) : null;
  if (input && !input.success)
    return failure(422, 'validation', 'Check the version and hourly rates.');
  const context = openPortalRepository(locals);
  try {
    const rates = input?.success
      ? context.v3.setTimeEntryHourlyRates(context.principal, params.id!, input.data)
      : context.v3.timeEntryHourlyRates(context.principal, params.id!);
    return json({ success: true, rates }, { headers });
  } catch (error) {
    if (error instanceof V3AccessDeniedError || error instanceof AccessDeniedError)
      return failure(403, 'forbidden', error.message);
    if (error instanceof V3NotFoundError) return failure(404, 'not_found', error.message);
    if (error instanceof V3ValidationError) return failure(422, 'validation', error.message);
    if (error instanceof V3ConflictError) return failure(409, 'conflict', error.message);
    throw error;
  } finally {
    context.sqlite.close();
  }
};
export const POST = handle;
export const GET = handle;
