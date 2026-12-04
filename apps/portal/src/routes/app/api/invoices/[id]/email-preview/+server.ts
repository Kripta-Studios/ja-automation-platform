import { json, type RequestHandler } from '@sveltejs/kit';
import { AccessDeniedError, ValidationError, previewInvoiceEmail } from '@ja/database';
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
    const to = url.searchParams.getAll('to');
    const preview = previewInvoiceEmail(
      context.sqlite,
      context.principal,
      to.length
        ? {
            invoiceId,
            to,
            cc: url.searchParams.getAll('cc'),
            copyMe: url.searchParams.get('copyMe') === '1',
          }
        : { invoiceId, recipient },
    );
    return json(
      {
        to: preview.to,
        cc: preview.cc,
        subject: preview.subject,
        body: preview.body,
        attachments: preview.attachments.map(({ filename, byteLength }) => ({
          filename,
          byteLength,
        })),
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
