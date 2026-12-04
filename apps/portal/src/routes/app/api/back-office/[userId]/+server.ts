import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import { BackOfficeAccess } from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import {
  failure,
  guardRequest,
  headers,
  messageIdSchema,
  readJson,
} from '$lib/server/worker-message-api';

/**
 * R5 back-office card on Team > person (plan 10, 2.2 and 4). Owner only, enforced in
 * BackOfficeAccess (live owner row and session). GET reads the card; POST saves the main
 * switch and the two owner switches with the version the owner saw (409 when it changed or
 * while the database update is missing).
 */
const bodySchema = z
  .object({
    enabled: z.boolean(),
    approvedEditsNeedOwner: z.boolean(),
    seesWorkerPay: z.boolean(),
    expectedVersion: z.number().int().positive().nullable(),
  })
  .strict();

export const GET: RequestHandler = async ({ locals, request, url, params }) => {
  const guard = guardRequest(locals, request, url, { mutation: false });
  if (!guard.ok) return guard.response;
  const userId = messageIdSchema.safeParse(params.userId);
  if (!userId.success) return json({ success: false }, { status: 400, headers });
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const access = new BackOfficeAccess(context.sqlite).get(context.principal, userId.data);
    return json({ success: true, access }, { headers });
  } catch (caught) {
    return failure(caught, guard.correlationId, 'Back-office access read');
  } finally {
    context?.sqlite.close();
  }
};

export const POST: RequestHandler = async ({ locals, request, url, params }) => {
  const guard = guardRequest(locals, request, url, { mutation: true });
  if (!guard.ok) return guard.response;
  const userId = messageIdSchema.safeParse(params.userId);
  const body = await readJson(request, 1_000);
  if (body instanceof Response) return body;
  const parsed = bodySchema.safeParse(body);
  if (!userId.success || !parsed.success) return json({ success: false }, { status: 400, headers });
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const access = new BackOfficeAccess(context.sqlite).set(context.principal, {
      userId: userId.data,
      ...parsed.data,
    });
    return json({ success: true, access }, { headers });
  } catch (caught) {
    return failure(caught, guard.correlationId, 'Back-office access save');
  } finally {
    context?.sqlite.close();
  }
};
