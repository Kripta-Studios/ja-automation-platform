import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  COST_RECALC_BULK_LIMIT,
  previewInvoiceCostRecalcBulk,
  recalculateInvoiceCostBulk,
} from '@ja/database';
import { clearFinanceEngineCache } from '$lib/server/finance-engine-api';
import { FINANCE_ROLES, deny, gate, headers, idSchema, readJson, withContext } from '../lifecycle-http';

/**
 * Bulk "Recalculate cost with today's rules" for the invoices selected in the billing list
 * (plan 08 6.5). GET ?ids=a,b previews each one; POST recalculates the ones that qualify in
 * one transaction and lists the others as skipped. Same access as the single action.
 */
const bodySchema = z
  .object({
    invoiceIds: z.array(idSchema).min(1).max(COST_RECALC_BULK_LIMIT),
    reason: z.string().max(1000),
    requestKey: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9:_.-]{7,109}$/u),
  })
  .strict();

export const GET: RequestHandler = async ({ locals, url }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, null);
  if (refused) return refused;
  const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean);
  if (ids.length === 0 || ids.length > COST_RECALC_BULK_LIMIT || ids.some((id) => !idSchema.safeParse(id).success))
    return deny(400, correlationId);
  return withContext(locals, correlationId, 'Bulk cost recalculation preview', 'Could not load.', (context) =>
    json({ success: true, previews: previewInvoiceCostRecalcBulk(context.sqlite, context.principal, ids) }, { headers }),
  );
};

export const POST: RequestHandler = async ({ locals, request, url }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, { request, url });
  if (refused) return refused;
  const read = await readJson(request, 20_000);
  if (!read.ok) return deny(read.status, correlationId);
  const parsed = bodySchema.safeParse(read.body);
  if (!parsed.success) return deny(400, correlationId, 'Reload the list and try again.');
  return withContext(
    locals,
    correlationId,
    'Bulk cost recalculation',
    'The cost could not be recalculated. Nothing changed.',
    (context) => {
      const result = recalculateInvoiceCostBulk(context.sqlite, context.principal, parsed.data);
      clearFinanceEngineCache();
      return json({ success: true, ...result }, { headers });
    },
  );
};
