import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { listClientContactsByArchive } from '@ja/database';
import { CLIENT_ADMIN_ROLES, deny, gate, headers, idSchema, withContext } from '../lifecycle-http';

/** Contacts of a client: active (default) or `?archived=1` for "Show archived (n)". */
export const GET: RequestHandler = ({ locals, url }) => {
  const { correlationId, refused } = gate(locals, CLIENT_ADMIN_ROLES, null);
  if (refused) return refused;
  const clientId = idSchema.safeParse(url.searchParams.get('clientId'));
  if (!clientId.success) return deny(400, correlationId);
  const archived = url.searchParams.get('archived') === '1';
  return withContext(locals, correlationId, 'Client contacts', 'The contacts could not be loaded.', (context) =>
    json(
      { success: true, ...listClientContactsByArchive(context.sqlite, context.principal, clientId.data, { archived }) },
      { headers },
    ),
  );
};
