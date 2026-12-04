import { json, type RequestHandler } from '@sveltejs/kit';
import {
  AccessDeniedError,
  assertLiveSession,
  invitationEmailPreview,
  withEmailFingerprint,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import { normalizeAccessEmail } from '$lib/portal/access-email';

/**
 * Read only: the exact invitation email the owner confirms before it is sent.
 * The single-use link itself is created only when the invitation is saved.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
  if (!locals.user || !locals.session)
    return json({ error: 'Sign in again.', code: 'SIGN_IN_REQUIRED' }, { status: 401 });
  const email = normalizeAccessEmail(url.searchParams.get('email') ?? '');
  const expiresInDays = Number(url.searchParams.get('expiresInDays') ?? 7);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email) || email.length > 254)
    return json(
      { error: 'Invitation email is invalid', code: 'EMAIL_PREVIEW_INVALID' },
      { status: 400 },
    );
  if (!Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 14)
    return json(
      { error: 'Invitation expiry must be 1 to 14 days', code: 'EMAIL_PREVIEW_INVALID' },
      { status: 400 },
    );
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    if (context.principal.role !== 'owner_admin')
      throw new AccessDeniedError('Owner role required to invite users');
    assertLiveSession(context.sqlite, context.principal, AccessDeniedError);
    const preview = withEmailFingerprint(invitationEmailPreview({ email, expiresInDays }));
    return json(
      {
        to: preview.to,
        cc: preview.cc,
        subject: preview.subject,
        body: preview.body,
        attachments: [],
        fingerprint: preview.fingerprint,
      },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch (cause) {
    if (cause instanceof AccessDeniedError)
      return json({ error: cause.message, code: 'ACCESS_DENIED' }, { status: 403 });
    return json(
      { error: 'The email preview is unavailable.', code: 'EMAIL_PREVIEW_FAILED' },
      { status: 500 },
    );
  } finally {
    context?.sqlite.close();
  }
};
