import type { DatabaseSync } from 'node:sqlite';
import type { Principal } from '@ja/domain';
import {
  emailDocumentIdList,
  queueInvoiceEmail,
  queueInvoiceEmailToRecipients,
  type EmailDocumentSelection,
} from '@ja/database';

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
 */
export function queueInvoiceEmailFromDialog(
  sqlite: DatabaseSync,
  principal: Principal,
  invoiceId: string,
  object: Record<string, unknown>,
): { status: string; recipient: string; firstName?: string; more?: number } {
  const emailConfirmed = object.emailConfirmed === 'true';
  const emailFingerprint = String(object.emailFingerprint ?? '');
  const documents = invoiceEmailDocumentSelection(object);
  if (object.to === undefined)
    return queueInvoiceEmail(sqlite, principal, {
      invoiceId,
      recipient: String(object.recipient ?? ''),
      emailConfirmed,
      emailFingerprint,
      ...(documents ? { documents } : {}),
    });
  const sent = queueInvoiceEmailToRecipients(sqlite, principal, {
    invoiceId,
    to: addressList(object.to),
    cc: addressList(object.cc),
    emailConfirmed,
    emailFingerprint,
    ...(documents ? { documents } : {}),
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
  };
}
