import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { invoiceSendForm, listInvoiceAttachableDocuments } from '@ja/database';
import { FINANCE_ROLES, deny, gate, headers, idSchema, withContext } from '../../lifecycle-http';

/**
 * Send form prefill (plan 04, 9.3). "Send to" in the plan's order (invoice recipients ->
 * project billing contact -> billing-rule address -> client billing e-mail), CC, the
 * client's active contacts and the user's own address for "Send me a copy". The top-level
 * `own`, `contacts`, `clientBillingEmail`, `clientId`, `myEmail` and `canAddContact` keys
 * feed the invoice-page send panel (`own` is the server prefill, so the panel shows exactly
 * that order).
 *
 * Read only. Sending is never done here (owner rule 2026-12-04): the form previews the
 * e-mail with GET ../email-preview and queues it only from EmailConfirmDialog
 * (`?/emailInvoice` with `emailConfirmed` and the preview fingerprint).
 */
export const GET: RequestHandler = ({ locals, params }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, null);
  if (refused) return refused;
  const invoiceId = idSchema.safeParse(params.id);
  if (!invoiceId.success) return deny(400, correlationId);
  return withContext(locals, correlationId, 'Invoice send form', 'The send form could not be loaded.', (context) => {
    const form = invoiceSendForm(context.sqlite, context.principal, invoiceId.data);
    // Project files that can travel with the invoice (receipts already in its PDF are blocked),
    // each with `defaultSelected` / `defaultReason`: the billed reports the dialog ticks on open.
    // If that list cannot be built, the invoice can still be sent with its PDF alone: an empty
    // list (the form then posts "PDF only") and `documentsUnavailable` (review 2026-12-08).
    let attachable: ReturnType<typeof listInvoiceAttachableDocuments> | null = null;
    try {
      attachable = listInvoiceAttachableDocuments(context.sqlite, context.principal, invoiceId.data);
    } catch (cause) {
      console.warn(
        JSON.stringify({
          level: 'warn',
          event: 'invoice.send_form.documents_unavailable',
          correlationId,
          error: cause instanceof Error ? cause.name : 'unknown',
        }),
      );
    }
    return json(
      {
        success: true,
        form,
        clientId: form.clientId,
        own: { to: form.to.map((recipient) => recipient.email), cc: form.cc.map((recipient) => recipient.email) },
        contacts: form.contacts,
        clientBillingEmail: form.clientBillingEmail ?? '',
        myEmail: form.ownCopyAddress ?? '',
        canAddContact: true,
        documents: attachable?.documents ?? [],
        documentsUnavailable: attachable === null,
        ...(attachable ? { documentLimits: attachable.limits } : {}),
        // The ticked list in attachment order, the per-stream setting and the receipts line.
        documentDefaults: {
          documentIds: attachable?.defaultDocumentIds ?? [],
          attachBilledDocuments: attachable?.attachBilledDocuments ?? false,
          receiptsSummary: attachable?.receiptsSummary ?? { count: 0, inPdf: true },
        },
        // For "Open Documents" (filtered by this project) in the attach picker.
        documentProjectId: attachable?.projectId ?? form.projectId,
      },
      { headers },
    );
  });
};
