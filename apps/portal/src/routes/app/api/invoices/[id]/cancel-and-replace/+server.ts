import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { cancelInvoiceAndPrepareReplacement, cancelInvoicePreview } from '@ja/database';
import { FINANCE_ROLES, deny, gate, headers, idSchema, readJson, withContext } from '../../lifecycle-http';

/**
 * "Cancel and make a new one" (plan 04, 13.3). Owner and Finance (the roles that may void).
 * GET: what goes back to "ready to invoice", who it was sent to, blocks, the prefill.
 * POST: void + release in one transaction; the answer opens New invoice prefilled.
 */
const bodySchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    expectedRevision: z.number().int().min(1).optional(),
    reason: z.string().trim().max(2000).optional(),
    idempotencyKey: z.string().regex(/^[A-Za-z0-9:._-]{8,180}$/u),
  })
  .strict();

export const GET: RequestHandler = ({ locals, params, url }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, null);
  if (refused) return refused;
  const invoiceId = idSchema.safeParse(params.id);
  if (!invoiceId.success) return deny(400, correlationId);
  const expected = url.searchParams.get('expectedVersion');
  const expectedVersion = expected === null ? null : Number(expected);
  const revision = url.searchParams.get('expectedRevision');
  const expectedRevision = revision === null ? null : Number(revision);
  if ([expectedVersion, expectedRevision].some((value) => value !== null && (!Number.isSafeInteger(value) || value < 1)))
    return deny(400, correlationId);
  return withContext(locals, correlationId, 'Cancel preview', 'The invoice could not be read.', (context) => {
    const preview = cancelInvoicePreview(context.sqlite, context.principal, invoiceId.data);
    // A block (or a version the page no longer shows) answers 409 with its fix, like the POST.
    const blocked =
      preview.blocked ??
      ((expectedVersion !== null && expectedVersion !== preview.version) ||
       (expectedRevision !== null && expectedRevision !== preview.revision)
        ? {
            code: 'CHANGED' as const,
            message: 'This invoice changed in another session. Refresh the page and try again.',
            fix: { label: 'Refresh', href: `/app/billing/invoices/${encodeURIComponent(invoiceId.data)}` },
          }
        : null);
    if (blocked) return json({ success: false, ...blocked, correlationId }, { status: 409, headers });
    return json(
      {
        success: true,
        invoiceId: preview.invoiceId,
        number: preview.number,
        version: preview.version,
        revision: preview.revision,
        released: preview.willRelease,
        sentTo: preview.sentTo[0] ?? null,
        sentToAll: preview.sentTo,
        reasonDefault: preview.reasonDefault,
        newInvoice: preview.newInvoice,
      },
      { headers },
    );
  });
};

export const POST: RequestHandler = async ({ locals, params, request, url }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, { request, url });
  if (refused) return refused;
  const invoiceId = idSchema.safeParse(params.id);
  const read = await readJson(request, 5_000);
  if (!read.ok) return deny(read.status, correlationId);
  const parsed = bodySchema.safeParse(read.body);
  if (!invoiceId.success || !parsed.success) return deny(400, correlationId, 'Reload the invoice and try again.');
  return withContext(
    locals,
    correlationId,
    'Cancel and replace',
    'The invoice could not be cancelled. Nothing was changed.',
    (context) => {
      const result = cancelInvoiceAndPrepareReplacement(context.sqlite, context.principal, invoiceId.data, parsed.data);
      return json({ success: true, ...result }, { headers });
    },
  );
};
