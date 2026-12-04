import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { invoiceClientId, invoiceEmailRecipient } from '@ja/database';
import { FINANCE_ROLES, deny, gate, headers, idSchema, readJson, withContext } from '../../lifecycle-http';

/**
 * "Add contact" inline on the send form (plan 04, 9.3 step 3): saves a real client contact of
 * the invoice's client through the existing audited create path (`client_contact.create`)
 * and returns it so the form adds the chip.
 */
const bodySchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    email: z.string().trim().min(3).max(254),
    role: z.string().trim().max(120).optional(),
  })
  .strict();

export const POST: RequestHandler = async ({ locals, params, request, url }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, { request, url });
  if (refused) return refused;
  const invoiceId = idSchema.safeParse(params.id);
  const read = await readJson(request, 5_000);
  if (!read.ok) return deny(read.status, correlationId);
  const parsed = bodySchema.safeParse(read.body);
  if (!invoiceId.success || !parsed.success) return deny(400, correlationId, 'Check the name and the e-mail.');
  return withContext(locals, correlationId, 'Invoice add contact', 'The contact could not be saved.', (context) => {
    const email = invoiceEmailRecipient(parsed.data.email);
    const clientId = invoiceClientId(context.sqlite, context.principal, invoiceId.data);
    const created = context.repository.createClientContact(context.principal, {
      clientId,
      name: parsed.data.name,
      email,
      ...(parsed.data.role ? { role: parsed.data.role } : {}),
    });
    return json(
      { success: true, contact: { id: created.id, clientId, name: parsed.data.name, email, role: parsed.data.role ?? null } },
      { status: 201, headers },
    );
  });
};
