import { json, type RequestHandler } from '@sveltejs/kit';
import { WorkerMessageRepository } from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import {
  failure,
  guardRequest,
  headers,
  messageIdSchema,
  messageInputSchema,
  readJson,
} from '$lib/server/worker-message-api';

/**
 * R5 typed messages to workers (plan 10, 5.4).
 * POST: send (owner or back office). An e-mail copy is queued only with `emailConfirmed: true`
 * and the fingerprint of the preview the sender accepted (POST ./preview); otherwise 409.
 * GET: messages sent (owner: all; back office: own), newest first, 50 per page.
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
    const result = new WorkerMessageRepository(context.sqlite).send(context.principal, parsed.data);
    return json({ success: true, ...result }, { status: result.replayed ? 200 : 201, headers });
  } catch (caught) {
    return failure(caught, guard.correlationId, 'Worker message send');
  } finally {
    context?.sqlite.close();
  }
};

export const GET: RequestHandler = async ({ locals, request, url }) => {
  const guard = guardRequest(locals, request, url, { mutation: false });
  if (!guard.ok) return guard.response;
  const project = url.searchParams.get('project');
  const recipient = url.searchParams.get('recipient');
  if (
    (project && !messageIdSchema.safeParse(project).success) ||
    (recipient && !messageIdSchema.safeParse(recipient).success)
  )
    return json({ success: false }, { status: 400, headers });
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const result = new WorkerMessageRepository(context.sqlite).listSent(context.principal, {
      projectId: project,
      recipientId: recipient,
      status: url.searchParams.get('status'),
      page: Number(url.searchParams.get('page') ?? 1),
    });
    return json({ success: true, ...result }, { headers });
  } catch (caught) {
    return failure(caught, guard.correlationId, 'Worker message list');
  } finally {
    context?.sqlite.close();
  }
};
