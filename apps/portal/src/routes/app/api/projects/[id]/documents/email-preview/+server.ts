import { json, type RequestHandler } from '@sveltejs/kit';
import { AccessDeniedError, ValidationError, previewProjectDocumentsEmail } from '@ja/database';
import { projectDocumentsEmailInput } from '$lib/server/project-documents-email-form';
import { FINANCE_ROLES, deny, gate, headers, idSchema, readJson, withContext } from '../../../../invoices/lifecycle-http';

/**
 * Read only: the exact e-mail "Send project files" will queue (recipients, subject, message,
 * attachments) and its fingerprint, for EmailConfirmDialog. POST so the subject and message stay
 * out of URLs; nothing is queued here.
 */
export const POST: RequestHandler = async ({ locals, params, request, url }) => {
  const { correlationId, refused } = gate(locals, FINANCE_ROLES, { request, url });
  if (refused) return refused;
  const projectId = idSchema.safeParse(params.id);
  if (!projectId.success) return deny(400, correlationId);
  const body = await readJson(request, 24_000);
  if (!body.ok) return deny(body.status, correlationId);
  if (!body.body || typeof body.body !== 'object' || Array.isArray(body.body)) return deny(400, correlationId);
  return withContext(locals, correlationId, 'Project files email preview', 'The email preview is unavailable.', (context) => {
    try {
      const input = projectDocumentsEmailInput(projectId.data, body.body as Record<string, unknown>);
      const preview = previewProjectDocumentsEmail(context.sqlite, context.principal, {
        ...input,
        emailConfirmed: undefined,
        emailFingerprint: undefined,
      });
      const offset = preview.attachments.length - preview.documents.length;
      return json(
        {
          to: preview.to,
          cc: preview.cc,
          subject: preview.subject,
          body: preview.body,
          attachments: preview.attachments.map(({ filename, byteLength }, index) => {
            const document = index >= offset ? preview.documents[index - offset] : undefined;
            return document
              ? { filename, byteLength, documentId: document.documentId, sensitive: document.sensitive }
              : { filename, byteLength };
          }),
          totalBytes: preview.attachments.reduce((sum, item) => sum + item.byteLength, 0),
          invoiceId: preview.invoiceId,
          separateDeliveries: true,
          fingerprint: preview.fingerprint,
        },
        { headers },
      );
    } catch (cause) {
      if (cause instanceof AccessDeniedError)
        return json({ error: cause.message, code: 'ACCESS_DENIED', correlationId }, { status: 403, headers });
      if (cause instanceof ValidationError)
        return json({ error: cause.message, code: 'EMAIL_PREVIEW_INVALID', correlationId }, { status: 400, headers });
      throw cause;
    }
  });
};
