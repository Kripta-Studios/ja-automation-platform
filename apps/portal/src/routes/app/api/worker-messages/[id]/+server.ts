import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import { WorkerMessageRepository } from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import {
  failure,
  guardRequest,
  headers,
  messageIdSchema,
  readJson,
} from '$lib/server/worker-message-api';

/**
 * R5: close one message. "cancel": its sender or the owner. "done": its recipient.
 * A message the viewer may not see answers 404 (no enumeration).
 */
const bodySchema = z.object({ operation: z.enum(['cancel', 'done']) }).strict();

export const POST: RequestHandler = async ({ locals, request, url, params }) => {
  const guard = guardRequest(locals, request, url, { mutation: true });
  if (!guard.ok) return guard.response;
  const id = messageIdSchema.safeParse(params.id);
  const body = await readJson(request, 1_000);
  if (body instanceof Response) return body;
  const parsed = bodySchema.safeParse(body);
  if (!id.success || !parsed.success) return json({ success: false }, { status: 400, headers });
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const message = new WorkerMessageRepository(context.sqlite).close(
      context.principal,
      id.data,
      parsed.data.operation,
    );
    return json(
      { success: true, message: { id: message.id, status: message.status } },
      { headers },
    );
  } catch (caught) {
    return failure(caught, guard.correlationId, 'Worker message close');
  } finally {
    context?.sqlite.close();
  }
};
