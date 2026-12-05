import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { previewInvoiceCostRecalc, recalculateInvoiceCost } from '@ja/database';
import { clearFinanceEngineCache } from '$lib/server/finance-engine-api';
import { FINANCE_ROLES, deny, gate, headers, idSchema, readJson, withContext } from '../../lifecycle-http';

/**
 * "Recalculate cost with today's rules" on one invoice (plan 08 6.5, open point 25).
 * GET: old and new cost / profit / margin, and earlier recalculations. POST: writes a new
 * cost revision with a reason (idempotent per request key). Internal cost only: the invoice,
 * its snapshot and its PDF never change. Owner and finance; a back office with "sees worker
 * pay" off is refused (here by the domain check, and before by the route block list).
 */
const bodySchema = z
  .object({
    reason: z.string().max(1000),
    requestKey: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9:_.-]{7,119}$/u),
    expectedRevision: z.number().int().min(1).optional(),
  })
  .strict();

export const GET: RequestHandler = async ({ locals, params }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, null);
  if (refused) return refused;
  const invoiceId = idSchema.safeParse(params.id);
  if (!invoiceId.success) return deny(400, correlationId);
  return withContext(locals, correlationId, 'Cost recalculation preview', 'Could not load.', (context) =>
    json({ success: true, preview: previewInvoiceCostRecalc(context.sqlite, context.principal, invoiceId.data) }, { headers }),
  );
};

export const POST: RequestHandler = async ({ locals, params, request, url }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, { request, url });
  if (refused) return refused;
  const invoiceId = idSchema.safeParse(params.id);
  const read = await readJson(request, 4_000);
  if (!read.ok) return deny(read.status, correlationId);
  const parsed = bodySchema.safeParse(read.body);
  if (!invoiceId.success || !parsed.success) return deny(400, correlationId, 'Reload the invoice and try again.');
  return withContext(
    locals,
    correlationId,
    'Cost recalculation',
    'The cost could not be recalculated. Nothing changed.',
    (context) => {
      const result = recalculateInvoiceCost(context.sqlite, context.principal, {
        invoiceId: invoiceId.data,
        ...parsed.data,
      });
      clearFinanceEngineCache();
      return json({ success: true, result }, { headers });
    },
  );
};
