import { json, type RequestHandler } from '@sveltejs/kit';
import { previewInvoiceEmailPair, queueInvoiceEmailPair } from '@ja/database';
import { z } from 'zod';
import { deny, FINANCE_ROLES, gate, headers, idSchema, readJson, withContext } from '../lifecycle-http';

export const GET: RequestHandler = ({ locals, url }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, null);
  if (refused) return refused;
  const ids = z.array(idSchema).length(2).safeParse(url.searchParams.getAll('id'));
  if (!ids.success) return deny(400, correlationId);
  return withContext(locals, correlationId, 'Invoice email pair preview', 'Check the two invoices and try again.', context =>
    json({ previews: previewInvoiceEmailPair(context.sqlite, context.principal, ids.data) }, { headers }),
  );
};

export const POST: RequestHandler = async ({ locals, request, url }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, { request, url });
  if (refused) return refused;
  const body = await readJson(request, 3000);
  if (!body.ok) return deny(body.status, correlationId);
  const input = z.object({
    emailConfirmed: z.literal(true),
    invoices: z.array(z.object({ invoiceId: idSchema, fingerprint: z.string().regex(/^[0-9a-f]{64}$/u) })).length(2),
  }).safeParse(body.body);
  if (!input.success) return deny(400, correlationId);
  return withContext(locals, correlationId, 'Invoice email pair', 'Check the two invoices and try again.', context =>
    json({ deliveries: queueInvoiceEmailPair(context.sqlite, context.principal, input.data) }, { headers }),
  );
};
