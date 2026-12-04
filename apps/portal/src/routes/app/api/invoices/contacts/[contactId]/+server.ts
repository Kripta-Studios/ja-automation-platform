import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { archiveClientContact, restoreClientContact } from '@ja/database';
import { CLIENT_ADMIN_ROLES, deny, gate, headers, idSchema, readJson, withContext } from '../../lifecycle-http';

/**
 * Contact "Archive" (no confirmation; the toast offers "Undo" for 10 s) and "Restore"
 * (plan 04, 9.2). The row is never deleted; audit `client_contact.archive` keeps the full
 * before row, `client_contact.restore` the undo.
 */
const bodySchema = z.object({ action: z.enum(['archive', 'restore']) }).strict();

export const POST: RequestHandler = async ({ locals, params, request, url }) => {
  const { correlationId, refused } = gate(locals, CLIENT_ADMIN_ROLES, { request, url });
  if (refused) return refused;
  const contactId = idSchema.safeParse(params.contactId);
  const read = await readJson(request, 1_000);
  if (!read.ok) return deny(read.status, correlationId);
  const parsed = bodySchema.safeParse(read.body);
  if (!contactId.success || !parsed.success) return deny(400, correlationId);
  return withContext(locals, correlationId, 'Client contact archive', 'The contact could not be changed.', (context) =>
    json(
      {
        success: true,
        ...(parsed.data.action === 'archive'
          ? archiveClientContact(context.sqlite, context.principal, contactId.data)
          : restoreClientContact(context.sqlite, context.principal, contactId.data)),
      },
      { headers },
    ),
  );
};
