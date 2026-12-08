import {
  AccessDeniedError,
  ConflictError,
  PROJECT_DOCUMENTS_EMAIL_RATE_LIMITED,
  ValidationError,
  queueProjectDocumentsEmail,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import { projectDocumentsEmailInput } from '$lib/server/project-documents-email-form';
import { actionFail, actionFailure, actionSuccess } from './action-message';
import { formObject, type PortalActionEvent } from '$lib/server/action-utils';

const PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u;

/**
 * `?/emailProjectDocuments` (Documents section): queue the "Send project files" e-mail the
 * person just accepted in EmailConfirmDialog. Fields: `projectId`, `to`, `cc`, `copyMe`,
 * `subject`, `body`, `invoiceId`, `attachDocumentIds`, `sensitiveConfirmedDocumentIds`,
 * `emailConfirmed`, `emailFingerprint` (see project-documents-email-form.ts). The database
 * refuses anything that does not match the preview.
 */
export const documentEmailActions = {
  emailProjectDocuments: async ({ locals, request, params }: PortalActionEvent) => {
    const extra = { actionName: 'emailProjectDocuments', correlationId: locals.correlationId };
    const fail = (status: number, message: string, code: string) =>
      actionFail(status, 'action.error.invalid', {}, message, {
        ...extra,
        code,
        inlineMessage: message,
      });
    if (params.section !== 'documents')
      return actionFail(404, 'action.navigation.wrongSection', {}, 'Wrong section');
    if (!locals.user) return fail(401, 'Sign in again to send.', 'DOCUMENT_EMAIL_SIGN_IN_REQUIRED');
    const object = await formObject(request).catch(() => null);
    const projectId = String(object?.projectId ?? '');
    if (!object || !PROJECT_ID.test(projectId))
      return fail(400, 'Reload the page and try again.', 'DOCUMENT_EMAIL_INVALID');
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const result = queueProjectDocumentsEmail(
        context.sqlite,
        context.principal,
        projectDocumentsEmailInput(projectId, object),
      );
      // New requests were queued (re-used ones are listed with `reused`). With nothing new:
      // an uncertain earlier request blocks, an accepted one is "already sent", otherwise the
      // earlier request's status (queued, sending, retrying) is reported.
      const fresh = result.deliveries.filter((delivery) => !delivery.reused);
      const statuses = result.deliveries.map((delivery) => delivery.status);
      const status = fresh.length
        ? 'queued'
        : statuses.includes('uncertain')
          ? 'uncertain'
          : statuses.includes('accepted')
            ? 'accepted'
            : (statuses[0] ?? 'queued');
      if (status === 'accepted')
        return fail(
          409,
          'This email was already sent to these addresses. Change the files or the text to send it again.',
          'DOCUMENT_EMAIL_ALREADY_SENT',
        );
      if (status === 'uncertain')
        return fail(
          409,
          'A delivery request for these files and this address is already uncertain. Check the mail server before sending again.',
          'DOCUMENT_EMAIL_DELIVERY_UNCERTAIN',
        );
      return {
        ...(status === 'queued'
          ? actionSuccess('action.documents.email.queued', {}, 'Email request recorded')
          : actionSuccess(`action.documents.email.${status}`, {}, 'Email request recorded')),
        ...extra,
        email: status,
        deliveries: result.deliveries,
        firstName: result.firstName,
        more: result.more,
      };
    } catch (caught) {
      if (caught instanceof AccessDeniedError)
        return fail(403, 'Only finance or the owner can email project files.', 'DOCUMENT_EMAIL_FORBIDDEN');
      if (caught instanceof ConflictError) return fail(409, caught.message, 'DOCUMENT_EMAIL_CONFLICT');
      if (caught instanceof ValidationError) {
        const message = caught.message;
        if (message === PROJECT_DOCUMENTS_EMAIL_RATE_LIMITED)
          return fail(429, message, 'DOCUMENT_EMAIL_RATE_LIMITED');
        const code = /too large/u.test(message)
          ? 'DOCUMENT_EMAIL_TOO_LARGE'
          : /sensitive/u.test(message)
            ? 'DOCUMENT_EMAIL_SENSITIVE_UNCONFIRMED'
            : 'DOCUMENT_EMAIL_INVALID';
        return fail(400, message, code);
      }
      return actionFailure(caught, { actionName: 'emailProjectDocuments' });
    } finally {
      context?.sqlite.close();
    }
  },
};
