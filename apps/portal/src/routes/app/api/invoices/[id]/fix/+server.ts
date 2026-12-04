import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { REVISION_FIELDS_FOR_FIX, ValidationError, normalizeInvoiceTitle } from '@ja/database';
import { ensureInvoiceRevisionPdf } from '$lib/server/invoice-revision-pdf';
import { OWNER_ROLES, deny, gate, headers, idSchema, readJson, withContext } from '../../lifecycle-http';

/**
 * "Fix this invoice" (plan 04, 13.2): the existing correction of an issued invoice. Same
 * number, version + 1 with its own snapshot, hash and PDF; version 1 stays downloadable.
 * Owner only (as `correctIssuedInvoice`). Includes the R2 field `invoiceTitle`.
 */
const minor = z.string().regex(/^-?\d{1,18}$/u);
const bodySchema = z
  .object({
    expectedRevision: z.number().int().min(1),
    field: z.enum(REVISION_FIELDS_FOR_FIX),
    value: z.string().max(2000).optional(),
    lineId: z.string().max(200).optional(),
    description: z.string().max(2000).optional(),
    quantity: z.string().max(40).optional(),
    unitPriceMinor: minor.optional(),
    amountMinor: minor.optional(),
    reason: z.string().max(1000).optional(),
  })
  .strict();

export const POST: RequestHandler = async ({ locals, params, request, url }) => {
  const { correlationId, refused } = gate(locals, OWNER_ROLES, { request, url });
  if (refused) return refused;
  const invoiceId = idSchema.safeParse(params.id);
  const read = await readJson(request, 10_000);
  if (!read.ok) return deny(read.status, correlationId);
  const parsed = bodySchema.safeParse(read.body);
  if (!invoiceId.success || !parsed.success) return deny(400, correlationId, 'Reload the invoice and try again.');
  const input = parsed.data;
  return withContext(locals, correlationId, 'Fix this invoice', 'The correction could not be saved. Nothing changed.', async (context) => {
    let value = input.value;
    if (input.field === 'invoiceTitle') {
      const title = normalizeInvoiceTitle(value ?? '');
      if (!title.ok)
        throw new ValidationError(
          title.problem === 'too_long' ? 'Use 120 characters or fewer.' : 'The title must be one line of text.',
        );
      value = title.title ?? '';
    }
    const saved = context.repository.correctIssuedInvoice(context.principal, invoiceId.data, {
      expectedRevision: input.expectedRevision,
      field: input.field,
      value,
      lineId: input.lineId,
      description: input.description,
      quantity: input.quantity,
      unitPriceMinor: input.unitPriceMinor === undefined ? undefined : BigInt(input.unitPriceMinor),
      amountMinor: input.amountMinor === undefined ? undefined : BigInt(input.amountMinor),
      reason: input.reason,
    });
    let pdfReady = false;
    try {
      pdfReady = (await ensureInvoiceRevisionPdf(context, invoiceId.data, saved.revisionNumber)).ready;
    } catch (cause) {
      // The version is saved; its PDF is rendered again on the next save or download.
      console.error('Corrected invoice PDF render failed', { invoiceId: invoiceId.data, correlationId, cause });
    }
    return json(
      {
        success: true,
        revisionNumber: saved.revisionNumber,
        previousRevisionNumber: input.expectedRevision,
        invoiceNumber: saved.invoiceNumber,
        totalMinor: saved.totalMinor,
        state: saved.state,
        pdfReady,
      },
      { headers },
    );
  });
};
