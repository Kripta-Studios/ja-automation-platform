import { json, type RequestHandler } from '@sveltejs/kit';
import { WorkerMessageRepository } from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import {
  failure,
  guardRequest,
  headers,
  messageInputSchema,
  readJson,
} from '$lib/server/worker-message-api';

/**
 * R5: what "Send" will do, for the confirmation dialog. Who gets it (and who is skipped), the
 * text, the channel and, with the e-mail tick, every e-mail exactly as it will leave (To, CC,
 * subject, text, attachments) with the fingerprint the send must carry. Writes nothing.
 */
export const POST: RequestHandler = async ({ locals, request, url }) => {
  const guard = guardRequest(locals, request, url, { mutation: true });
  if (!guard.ok) return guard.response;
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const parsed = messageInputSchema.safeParse(body);
  if (!parsed.success)
    return json(
      { success: false, message: 'Check the message.', correlationId: guard.correlationId },
      { status: 400, headers },
    );
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const preview = new WorkerMessageRepository(context.sqlite).preview(
      context.principal,
      parsed.data,
    );
    return json({ success: true, preview }, { headers });
  } catch (caught) {
    return failure(caught, guard.correlationId, 'Worker message preview');
  } finally {
    context?.sqlite.close();
  }
};
