import { json, type RequestHandler } from '@sveltejs/kit';
import {
  InvoiceEmailPairResendError,
  emailDocumentIdList,
  listInvoiceAttachableDocuments,
  previewInvoiceEmailPair,
  queueInvoiceEmailPair,
} from '@ja/database';
import { z } from 'zod';
import { deny, FINANCE_ROLES, gate, headers, idSchema, readJson, withContext } from '../lifecycle-http';

export const GET: RequestHandler = ({ locals, url }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, null);
  if (refused) return refused;
  const ids = z.array(idSchema).length(2).safeParse(url.searchParams.getAll('id'));
  if (!ids.success) return deny(400, correlationId);
  // Project files per invoice: repeated `doc0` / `sensitiveOk0` for the first id, `doc1` /
  // `sensitiveOk1` for the second.
  const documents = z.array(z.array(idSchema).max(20)).safeParse(
    [0, 1].flatMap(index => [url.searchParams.getAll(`doc${index}`), url.searchParams.getAll(`sensitiveOk${index}`)]),
  );
  if (!documents.success) return deny(400, correlationId);
  // No `doc0`/`doc1` and no `docsChosen=1`: each invoice gets its default ticks (pair rule: the
  // reports go once, on the hours invoice). `docsChosen=1`: exactly the listed files (maybe none).
  const chosen = url.searchParams.get('docsChosen') === '1' || documents.data.some(list => list.length);
  const selections = [0, 1].map(index => ({
    documentIds: documents.data[index * 2]!,
    sensitiveConfirmedIds: documents.data[index * 2 + 1]!,
  }));
  return withContext(locals, correlationId, 'Invoice email pair preview', 'Check the two invoices and try again.', context =>
    json({
      previews: previewInvoiceEmailPair(context.sqlite, context.principal, ids.data, chosen ? selections.map(selection => ({
        documentIds: emailDocumentIdList(selection.documentIds),
        sensitiveConfirmedIds: emailDocumentIdList(selection.sensitiveConfirmedIds),
      })) : []),
      // Per invoice (same order as `id`): the attach list with `defaultSelected` / `defaultReason`
      // under the pair rule, and the default ticked ids.
      documents: ids.data.map((invoiceId, index) => {
        const attachable = listInvoiceAttachableDocuments(context.sqlite, context.principal, invoiceId, {
          pairedInvoiceId: ids.data[1 - index]!,
        });
        return {
          invoiceId,
          documents: attachable.documents,
          defaultDocumentIds: attachable.defaultDocumentIds,
          attachBilledDocuments: attachable.attachBilledDocuments,
          receiptsSummary: attachable.receiptsSummary,
          limits: attachable.limits,
        };
      }),
    }, { headers }),
  );
};

export const POST: RequestHandler = async ({ locals, request, url }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, { request, url });
  if (refused) return refused;
  const body = await readJson(request, 12000);
  if (!body.ok) return deny(body.status, correlationId);
  const input = z.object({
    emailConfirmed: z.literal(true),
    invoices: z.array(z.object({
      invoiceId: idSchema,
      fingerprint: z.string().regex(/^[0-9a-f]{64}$/u),
      documentIds: z.array(idSchema).max(20).optional(),
      sensitiveConfirmedIds: z.array(idSchema).max(20).optional(),
    })).length(2),
    // "Send again" (after the person saw both e-mails once more): a fresh token per re-send.
    resendNonce: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/u).optional(),
  }).safeParse(body.body);
  if (!input.success) return deny(400, correlationId);
  return withContext(locals, correlationId, 'Invoice email pair', 'Check the two invoices and try again.', context => {
    try {
      return json({ deliveries: queueInvoiceEmailPair(context.sqlite, context.principal, input.data) }, { headers });
    } catch (caught) {
      // Already sent / unclear: nothing was queued; the review offers "Send again".
      if (caught instanceof InvoiceEmailPairResendError)
        return json(
          {
            success: false,
            code: caught.code,
            reason: caught.reason,
            reusedTo: caught.reusedTo,
            message: caught.message,
            correlationId,
          },
          { status: 409, headers },
        );
      throw caught;
    }
  });
};
