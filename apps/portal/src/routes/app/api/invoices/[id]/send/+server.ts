import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { invoiceEmailPreview, invoiceSendForm, queueInvoiceEmailToRecipients } from '@ja/database';
import { FINANCE_ROLES, deny, gate, headers, idSchema, readJson, withContext } from '../../lifecycle-http';

/**
 * Send form (plan 04, 9.3) under the owner rule of 2026-12-04: the app never sends an e-mail
 * on its own; every invoice e-mail is queued only after the confirmation dialog.
 *
 * GET: the prefilled form. "Send to" in the plan's order (invoice recipients -> project
 * billing contact -> billing-rule address -> client billing e-mail), CC, the client's active
 * contacts and the user's own address for "Send me a copy". The top-level `own`, `contacts`,
 * `clientBillingEmail`, `clientId`, `myEmail` and `canAddContact` keys feed the invoice-page
 * send panel (`own` is the server prefill, so the panel shows exactly that order).
 *
 * POST `{ to, cc?, copyMe?, preview: true }`: the confirmation dialog content (subject,
 * text, attachment file name, every To and CC address, `fingerprint`) as `{ preview }`.
 * Queues nothing.
 *
 * POST `{ to, cc?, copyMe?, emailConfirmed: true, fingerprint }`: queues the current
 * version to every address in one transaction, only when the fingerprint matches what the
 * dialog showed. Each address gets its own e-mail.
 */
const email = z.string().max(254);
const recipients = {
  to: z.array(email).min(1).max(5),
  cc: z.array(email).max(5).optional(),
  copyMe: z.boolean().optional(),
};
const previewSchema = z.object({ ...recipients, preview: z.literal(true) }).strict();
const fingerprint = z.string().regex(/^[0-9a-f]{64}$/u);
const sendSchema = z
  .object({
    ...recipients,
    emailConfirmed: z.literal(true),
    // The dialog sends `fingerprint`; `contentFingerprint` is accepted as the same thing.
    fingerprint: fingerprint.optional(),
    contentFingerprint: fingerprint.optional(),
  })
  .strict()
  .refine((body) => Boolean(body.fingerprint ?? body.contentFingerprint));

export const GET: RequestHandler = ({ locals, params }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, null);
  if (refused) return refused;
  const invoiceId = idSchema.safeParse(params.id);
  if (!invoiceId.success) return deny(400, correlationId);
  return withContext(locals, correlationId, 'Invoice send form', 'The send form could not be loaded.', (context) => {
    const form = invoiceSendForm(context.sqlite, context.principal, invoiceId.data);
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
      },
      { headers },
    );
  });
};

export const POST: RequestHandler = async ({ locals, params, request, url }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, { request, url });
  if (refused) return refused;
  const invoiceId = idSchema.safeParse(params.id);
  const read = await readJson(request, 10_000);
  if (!read.ok) return deny(read.status, correlationId);
  if (!invoiceId.success) return deny(400, correlationId);
  const preview = previewSchema.safeParse(read.body);
  if (preview.success) {
    const { preview: _preview, ...input } = preview.data;
    return withContext(locals, correlationId, 'Invoice email preview', 'The e-mail could not be prepared. Nothing was sent.', (context) =>
      json(
        { success: true, preview: invoiceEmailPreview(context.sqlite, context.principal, { invoiceId: invoiceId.data, ...input }) },
        { headers },
      ),
    );
  }
  const parsed = sendSchema.safeParse(read.body);
  if (!parsed.success)
    return deny(400, correlationId, 'Review the e-mail and confirm it before sending. Nothing was sent.');
  const { fingerprint: dialogFingerprint, contentFingerprint, ...input } = parsed.data;
  return withContext(locals, correlationId, 'Invoice send', 'The invoice could not be queued. Nothing was sent.', (context) =>
    json(
      {
        success: true,
        ...queueInvoiceEmailToRecipients(context.sqlite, context.principal, {
          invoiceId: invoiceId.data,
          ...input,
          contentFingerprint: dialogFingerprint ?? contentFingerprint,
        }),
      },
      { headers },
    ),
  );
};
