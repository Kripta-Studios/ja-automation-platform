import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createDatabase } from '@ja/database';
import { json, type RequestHandler } from '@sveltejs/kit';
import {
  classifyDeliveryFailure,
  claimOutboxDelivery,
  failOutboxEventPermanently,
  markOutboxDelivered,
  parseSignedOutboxRequest,
  failOutboxDelivery,
  resolveMailDelivery,
  sendStalwartMail,
  verifyOutboxSignature,
} from '$lib/server/outbox-mail-delivery';

const MAX_WEBHOOK_BYTES = 256 * 1024;

export const POST: RequestHandler = async ({ request }) => {
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_WEBHOOK_BYTES)
    return json({ error: 'Payload too large' }, { status: 413 });
  const body = await request.text().catch(() => '');
  if (
    !verifyOutboxSignature(
      body,
      request.headers.get('x-ja-signature'),
      process.env.JA_OUTBOX_WEBHOOK_SECRET,
    )
  )
    return json({ error: 'Unauthorized' }, { status: 401 });

  let parsed;
  try {
    parsed = parseSignedOutboxRequest(body);
  } catch {
    return json({ error: 'Invalid request' }, { status: 400 });
  }

  const path = process.env.JA_DATABASE_PATH;
  if (!path) return json({ error: 'Delivery service unavailable' }, { status: 503 });
  const { sqlite } = createDatabase(path);
  const claimId = randomUUID();
  let claimed = false;
  let smtpAccepted = false;
  let phase: 'configuration' | 'resolve' | 'send' = 'configuration';
  try {
    // Missing storage configuration is an operator problem: retry, never fail the e-mail.
    if (
      (parsed.topic === 'invoice.email.requested' ||
        parsed.topic === 'project-documents.email.requested') &&
      !process.env.JA_DOCUMENT_ROOT
    )
      throw new Error('JA_DOCUMENT_ROOT is required');
    phase = 'resolve';
    const delivery = resolveMailDelivery(sqlite, parsed, process.env.JA_FORM_RECIPIENT, {
      authSecret: process.env.JA_AUTH_SECRET,
      documentRoot: process.env.JA_DOCUMENT_ROOT,
      publicOrigin: process.env.ORIGIN,
      publicBasePath: process.env.JA_PUBLIC_BASE_PATH,
      replyTo: process.env.JA_MAIL_REPLY_TO,
    });
    phase = 'send';
    if (delivery === 'already-delivered') return new Response(null, { status: 204 });
    const claim = claimOutboxDelivery(sqlite, parsed, claimId);
    if (claim === 'already-delivered') return new Response(null, { status: 204 });
    claimed = true;
    const passwordFile = process.env.JA_SMTP_PASSWORD_FILE;
    if (!passwordFile) throw new Error('SMTP password file is unavailable');
    const smtpPassword = (await readFile(passwordFile, 'utf8')).trim();
    await sendStalwartMail(delivery, {
      smtpUrl: process.env.JA_SMTP_URL,
      username: process.env.JA_SMTP_USERNAME,
      password: smtpPassword,
      from: process.env.JA_SMTP_FROM,
    });
    smtpAccepted = true;
    markOutboxDelivered(sqlite, parsed, claimId);
    claimed = false;
    return new Response(null, { status: 204 });
  } catch (error) {
    const failure =
      phase === 'configuration'
        ? { code: 'DELIVERY_CONFIGURATION', permanent: false }
        : classifyDeliveryFailure(error, phase);
    let failedNow = false;
    if (claimed) {
      try {
        failOutboxDelivery(sqlite, parsed, claimId, error, smtpAccepted);
        failedNow = failure.permanent;
      } catch {
        // The worker owns retry recovery. Keep the public response generic if
        // a concurrent database failure prevents best-effort claim release.
      }
    } else if (failure.permanent) {
      try {
        failedNow = failOutboxEventPermanently(sqlite, parsed, failure.code);
      } catch {
        // Best effort: the worker still records the failure and retries.
      }
    }
    // Keep the cause for operators (no recipient, body or file content is logged).
    console.error('Outbox delivery failed', {
      eventId: parsed.eventId,
      topic: parsed.topic,
      attempts: parsed.attempts,
      claimed,
      smtpAccepted,
      code: failure.code,
      permanent: failure.permanent,
      error: error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 300) : 'unknown',
    });
    // 422 = will not succeed on retry (the row is already failed); 502 = retry later.
    return json(
      { error: 'Delivery failed', code: failure.code, permanent: failure.permanent, failed: failedNow },
      { status: failure.permanent ? 422 : 502 },
    );
  } finally {
    sqlite.close();
  }
};
