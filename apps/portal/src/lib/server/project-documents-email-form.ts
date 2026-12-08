import { emailDocumentIdList, type ProjectDocumentsEmailInput } from '@ja/database';

/** "a@x.example,b@x.example" or a list (no address contains a comma). */
const addressList = (value: unknown): string[] =>
  (Array.isArray(value) ? value.map(String) : String(value ?? '').split(/[,\n]/u))
    .map((address) => address.trim())
    .filter(Boolean);

const ID = /^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u;

/**
 * The "Send project files" fields, from the preview JSON body or the confirmation form
 * (EmailConfirmDialog hidden fields). Field names (both shapes):
 * - `to`, `cc`: lists or comma-separated strings; `copyMe`: true / "true" / "1";
 * - `subject`, `body`: what the person typed (body = the message);
 * - `invoiceId`: optional issued invoice of the project whose PDF goes first;
 * - `attachDocumentIds`, `sensitiveConfirmedDocumentIds`: lists or comma-separated ids;
 * - `emailConfirmed` ("true") and `emailFingerprint` (only from the dialog's Send button).
 */
export function projectDocumentsEmailInput(
  projectId: string,
  object: Record<string, unknown>,
): ProjectDocumentsEmailInput {
  const invoiceId = String(object.invoiceId ?? '').trim();
  const flag = (value: unknown) => value === true || value === 'true' || value === '1' || value === 'on';
  return {
    projectId,
    to: addressList(object.to),
    cc: addressList(object.cc),
    copyMe: flag(object.copyMe),
    subject: typeof object.subject === 'string' ? object.subject : '',
    body: typeof object.body === 'string' ? object.body : '',
    invoiceId: invoiceId && ID.test(invoiceId) ? invoiceId : null,
    documents: {
      documentIds: emailDocumentIdList(object.attachDocumentIds ?? object['attachDocumentIds[]']),
      sensitiveConfirmedIds: emailDocumentIdList(
        object.sensitiveConfirmedDocumentIds ?? object['sensitiveConfirmedDocumentIds[]'],
      ),
    },
    emailConfirmed: object.emailConfirmed === true || object.emailConfirmed === 'true',
    emailFingerprint: typeof object.emailFingerprint === 'string' ? object.emailFingerprint : undefined,
  };
}
