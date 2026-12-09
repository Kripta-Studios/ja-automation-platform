import type { DatabaseSync } from 'node:sqlite';
import type { Principal } from '@ja/domain';
import {
  emailDocumentIdList,
  queueInvoiceEmail,
  queueInvoiceEmailToRecipients,
  type EmailDocumentSelection,
} from '@ja/database';

/**
 * The database refusal (AccessDeniedError) when someone other than the owner presses "Send
 * again" after an unclear delivery (packages/database invoice-email.ts). Actions show it as is.
 */
export const UNCLEAR_RESEND_OWNER_ONLY = 'Only the owner can send again after an unclear delivery.';

/** "a@x.example,b@x.example" as posted by the confirmation dialog (no address contains a comma). */

const addressList = (value: unknown): string[] =>
  String(value ?? '')
    .split(/[,\n]/u)
    .map((address) => address.trim())
    .filter(Boolean);

/**
 * Project files chosen in the send form, exactly as previewed. The dialog posts one hidden
 * field each (comma-separated ids, at most 20): `attachDocumentIds` and
 * `sensitiveConfirmedDocumentIds` (the sensitive files the person ticked). `...[]` names are
 * accepted too.
 * - Field present, even empty: exactly that list (empty = the invoice PDF only).
 * - Field absent (legacy or programmatic caller): undefined, so the server attaches the billed
 *   documents ticked by default (invoice-billed-documents.ts), the same list the email-preview
 *   GET without `doc` / `docsChosen` shows.
 */
export function invoiceEmailDocumentSelection(
  object: Record<string, unknown>,
): EmailDocumentSelection | undefined {
  const field = Object.hasOwn(object, 'attachDocumentIds')
    ? object.attachDocumentIds
    : Object.hasOwn(object, 'attachDocumentIds[]')
      ? object['attachDocumentIds[]']
      : undefined;
  if (field === undefined) return undefined;
  const documentIds = emailDocumentIdList(field);
  return {
    documentIds,
    sensitiveConfirmedIds: emailDocumentIdList(
      object.sensitiveConfirmedDocumentIds ?? object['sensitiveConfirmedDocumentIds[]'],
    ),
  };
}

/**
 * Queues the invoice e-mail the person just accepted in EmailConfirmDialog (owner rule
 * 2026-12-04). Only the dialog's "Send email" button posts `emailConfirmed` and
 * `emailFingerprint`; the database refuses anything that does not match the preview.
 *
 * - `recipient`: one address (billing list, corrected invoice).
 * - `to` / `cc`: the send form's lists (comma separated, exactly as previewed); each
 *   address is queued as its own delivery in one transaction.
 * - `resendNonce` (only from "Send again", after the person confirmed the e-mail once more):
 *   a new delivery even for an address that already had this exact e-mail. Without it, the
 *   same e-mail is not queued twice and its address comes back in `reusedTo`.
 */
export function queueInvoiceEmailFromDialog(
  sqlite: DatabaseSync,
  principal: Principal,
  invoiceId: string,
  object: Record<string, unknown>,
): { status: string; recipient: string; firstName?: string; more?: number; reusedTo: string[] } {
  const emailConfirmed = object.emailConfirmed === 'true';
  const emailFingerprint = String(object.emailFingerprint ?? '');
  const documents = invoiceEmailDocumentSelection(object);
  const resendNonce =
    typeof object.resendNonce === 'string' && object.resendNonce ? object.resendNonce : undefined;
  if (object.to === undefined) {
    const one = queueInvoiceEmail(sqlite, principal, {
      invoiceId,
      recipient: String(object.recipient ?? ''),
      emailConfirmed,
      emailFingerprint,
      ...(documents ? { documents } : {}),
      ...(resendNonce ? { resendNonce } : {}),
    });
    return { status: one.status, recipient: one.recipient, reusedTo: one.reused ? [one.recipient] : [] };
  }
  const sent = queueInvoiceEmailToRecipients(sqlite, principal, {
    invoiceId,
    to: addressList(object.to),
    cc: addressList(object.cc),
    emailConfirmed,
    emailFingerprint,
    ...(documents ? { documents } : {}),
    ...(resendNonce ? { resendNonce } : {}),
  });
  const statuses = sent.deliveries.map((delivery) => delivery.status);
  return {
    status: statuses.includes('uncertain')
      ? 'uncertain'
      : statuses.includes('queued')
        ? 'queued'
        : (statuses[0] ?? 'queued'),
    recipient: sent.deliveries[0]?.recipient ?? '',
    firstName: sent.firstName,
    more: sent.more,
    reusedTo: sent.reusedTo,
  };

}
