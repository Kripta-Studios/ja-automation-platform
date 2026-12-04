import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { setInvoiceDraftPresentation } from '@ja/database';
import { FINANCE_ROLES, deny, gate, headers, idSchema, readJson, withContext } from '../../lifecycle-http';

/**
 * Title on the invoice and Send to / CC of an unissued draft (plan 04, 8.1 and 14).
 * Snapshot only: no amount, rate or record changes; the draft never becomes stale.
 * On an issued invoice the title is changed with "Fix this invoice" (POST ../fix).
 */
const email = z.string().max(254);
const bodySchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    title: z.string().max(500).nullable().optional(),
    recipients: z
      .object({ to: z.array(email).max(5).optional(), cc: z.array(email).max(5).optional() })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();

export const PATCH: RequestHandler = async ({ locals, params, request, url }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, { request, url });
  if (refused) return refused;
  const invoiceId = idSchema.safeParse(params.id);
  const read = await readJson(request, 5_000);
  if (!read.ok) return deny(read.status, correlationId);
  const parsed = bodySchema.safeParse(read.body);
  if (!invoiceId.success || !parsed.success) return deny(400, correlationId, 'Check the invoice fields before saving.');
  return withContext(locals, correlationId, 'Invoice draft title', 'The draft could not be saved. Nothing changed.', (context) =>
    json(
      { success: true, ...setInvoiceDraftPresentation(context.sqlite, context.principal, invoiceId.data, parsed.data) },
      { headers },
    ),
  );
};
