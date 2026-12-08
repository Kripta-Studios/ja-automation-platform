import { json, type RequestHandler } from '@sveltejs/kit';
import {
  AccessDeniedError,
  ValidationError,
  emailDocumentIdList,
  previewInvoiceEmail,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import { ensureInvoiceRevisionPdf } from '$lib/server/invoice-revision-pdf';

/**
 * Read only: the exact email (recipients, subject, text, attachment) that the
 * confirmation dialog shows before an invoice is emailed. Nothing is queued here.
 */
export const GET: RequestHandler = async ({ locals, params, url }) => {
  if (!locals.user || !locals.session)
    return json({ error: 'Sign in again.', code: 'SIGN_IN_REQUIRED' }, { status: 401 });
  const invoiceId = String(params.id ?? '');
  const recipient = url.searchParams.get('recipient') ?? '';
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const latest = context.sqlite
      .prepare('SELECT MAX(revision_number) n FROM invoice_revision WHERE invoice_id=?')
      .get(invoiceId) as { n: number | null } | undefined;
    // A corrected version whose PDF was not rendered on save is rendered now.
    if (
      Number(latest?.n ?? 1) >= 2 &&
      ['owner_admin', 'finance_admin'].includes(context.principal.role)
    )
      await ensureInvoiceRevisionPdf(context, invoiceId, Number(latest!.n)).catch(() => undefined);
    // The send form previews its To / CC lists (repeated `to` / `cc`, `copyMe=1`);
    // the billing list and corrected invoice preview one `recipient`.
    // Project files: repeated `doc` (in attachment order) and `sensitiveOk` (ticked ones).
    const to = url.searchParams.getAll('to');
    // No `doc` and no `docsChosen=1`: the billed documents ticked by default (the same list a
    // `?/emailInvoice` post without `attachDocumentIds` attaches). `docsChosen=1` with no `doc`:
    // the invoice PDF only.
    const documentIds = emailDocumentIdList(url.searchParams.getAll('doc'));
    const documents = documentIds.length || url.searchParams.get('docsChosen') === '1'
      ? {
          documentIds,
          sensitiveConfirmedIds: emailDocumentIdList(url.searchParams.getAll('sensitiveOk')),
        }
      : undefined;
    const preview = previewInvoiceEmail(
      context.sqlite,
      context.principal,
      to.length
        ? {
            invoiceId,
            to,
            cc: url.searchParams.getAll('cc'),
            copyMe: url.searchParams.get('copyMe') === '1',
            ...(documents ? { documents } : {}),
          }
        : { invoiceId, recipient, ...(documents ? { documents } : {}) },
    );
    return json(
      {
        to: preview.to,
        cc: preview.cc,
        subject: preview.subject,
        body: preview.body,
        // [0] is the invoice PDF; then the project files in the order chosen.
        attachments: preview.attachments.map(({ filename, byteLength }, index) => {
          const document = index > 0 ? preview.documents[index - 1] : undefined;
          return document
            ? { filename, byteLength, documentId: document.documentId, sensitive: document.sensitive }
            : { filename, byteLength };
        }),
        totalBytes: preview.attachments.reduce((sum, item) => sum + item.byteLength, 0),
        fingerprint: preview.fingerprint,
      },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch (cause) {
    if (cause instanceof AccessDeniedError)
      return json({ error: cause.message, code: 'ACCESS_DENIED' }, { status: 403 });
    if (cause instanceof ValidationError)
      return json({ error: cause.message, code: 'EMAIL_PREVIEW_INVALID' }, { status: 400 });
    console.error('Invoice email preview failed', { invoiceId, cause });
    return json(
      { error: 'The email preview is unavailable.', code: 'EMAIL_PREVIEW_FAILED' },
      { status: 500 },
    );
  } finally {
    context?.sqlite.close();
  }
};
