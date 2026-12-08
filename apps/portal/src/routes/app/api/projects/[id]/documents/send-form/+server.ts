import { json, type RequestHandler } from '@sveltejs/kit';
import { projectDocumentsSendForm } from '@ja/database';
import { FINANCE_ROLES, deny, gate, headers, idSchema, withContext } from '../../../../invoices/lifecycle-http';

/**
 * Prefill of the Documents "Send" dialog (Finance or the owner): the project's people
 * (billing contact, client contacts, on-site contact, team), the issued invoices whose PDF can
 * go first, the attach list with why a file cannot be chosen, and the limits. Read only;
 * sending is done only from EmailConfirmDialog (`?/emailProjectDocuments`).
 */
export const GET: RequestHandler = ({ locals, params }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, null);
  if (refused) return refused;
  const projectId = idSchema.safeParse(params.id);
  if (!projectId.success) return deny(400, correlationId);
  return withContext(locals, correlationId, 'Project files send form', 'The send form could not be loaded.', (context) =>
    json({ success: true, form: projectDocumentsSendForm(context.sqlite, context.principal, projectId.data) }, { headers }),
  );
};
