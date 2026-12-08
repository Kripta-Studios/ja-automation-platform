import type { DatabaseSync } from 'node:sqlite';
import { isEmailFingerprint } from './email-preview.ts';

/** Topics a person can confirm from a preview dialog. Nothing else is ever emailed. */
export const CONFIRMABLE_EMAIL_TOPICS = Object.freeze([
  'invitation.created',
  'invoice.email.requested',
  'public-inquiry.received',
  // R5: the e-mail copy of a typed message, previewed and accepted by the sender.
  'worker-message.email.requested',
  // Project files (and optionally an invoice PDF) sent by Finance or the owner, previewed first.
  'project-documents.email.requested',
] as const);

/**
 * Consent belongs to this specific user action, never to a notification or a
 * global default: the row must carry `emailConfirmed: true` and the
 * fingerprint of the preview the person accepted (see email-preview.ts).
 */
export function hasEmailConsent(topic: string, payload: unknown): boolean {
  if (!(CONFIRMABLE_EMAIL_TOPICS as readonly string[]).includes(topic)) return false;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const record = payload as Record<string, unknown>;
  return record.emailConfirmed === true && isEmailFingerprint(record.emailFingerprint);
}

/** Preserve historical rows and SMTP uncertainty; stop unconfirmed backlog before claiming work. */
export function quarantineUnconfirmedEmail(sqlite: DatabaseSync, now = new Date().toISOString()) {
  return sqlite
    .prepare(
      `UPDATE outbox_event SET failed_at=?,lease_until=NULL,last_error='EMAIL_NOT_CONFIRMED'
    WHERE delivered_at IS NULL AND failed_at IS NULL
      AND COALESCE(last_error,'') NOT LIKE 'DELIVERY_IN_PROGRESS:%'
      AND (topic NOT IN ('invitation.created','invoice.email.requested','public-inquiry.received','worker-message.email.requested','project-documents.email.requested')
        OR CASE WHEN json_valid(payload_json) THEN
             COALESCE(json_type(payload_json,'$.emailConfirmed'),'') != 'true'
             OR COALESCE(json_type(payload_json,'$.emailFingerprint'),'') != 'text'
             OR length(json_extract(payload_json,'$.emailFingerprint')) != 64
           ELSE 1 END)`,
    )
    .run(now);
}
