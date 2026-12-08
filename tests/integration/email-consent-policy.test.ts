import { describe, expect, it } from 'vitest';
import { hasEmailConsent, quarantineUnconfirmedEmail } from '@ja/database';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

describe('email consent cutover', () => {
  it('quarantines old and automated mail, preserves accepted/uncertain history, and processes only confirmed mail', async () => {
    const f = createB5LifecycleSecurityFixture();
    try {
      const now = new Date().toISOString();
      const rows = [
        ['notice', 'notification.email.requested', '{"emailConfirmed":true}', null, null],
        ['issue', 'invoice.issued', '{"emailConfirmed":true}', null, null],
        ['legacy', 'invitation.created', '{}', null, null],
        ['string', 'invoice.email.requested', '{"emailConfirmed":"true"}', null, null],
        ['bad', 'public-inquiry.received', 'bad-json', null, null],
        ['accepted', 'notification.email.requested', '{}', now, null],
        ['uncertain', 'invitation.created', '{}', null, 'DELIVERY_IN_PROGRESS:old'],
        ['nofp', 'public-inquiry.received', '{"emailConfirmed":true}', null, null],
        [
          'shortfp',
          'invoice.email.requested',
          '{"emailConfirmed":true,"emailFingerprint":"abc"}',
          null,
          null,
        ],
        [
          'unknown',
          'worker.statement.email',
          '{"emailConfirmed":true,"emailFingerprint":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}',
          null,
          null,
        ],
        [
          'confirmed',
          'public-inquiry.received',
          '{"emailConfirmed":true,"emailFingerprint":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}',
          null,
          null,
        ],
      ];
      for (const [id, topic, payload, delivered, error] of rows)
        f.sqlite
          .prepare(
            'INSERT INTO outbox_event(id,topic,aggregate_id,idempotency_key,payload_json,available_at,created_at,delivered_at,last_error) VALUES(?,?,?,?,?,?,?,?,?)',
          )
          .run(id!, topic!, id!, id!, payload!, now, now, delivered!, error!);
      expect(Number(quarantineUnconfirmedEmail(f.sqlite).changes)).toBe(8);
      expect(Number(quarantineUnconfirmedEmail(f.sqlite).changes)).toBe(0);
      expect(
        f.sqlite
          .prepare("SELECT delivered_at,last_error FROM outbox_event WHERE id='accepted'")
          .get(),
      ).toEqual({ delivered_at: now, last_error: null });
      expect(
        f.sqlite.prepare("SELECT last_error FROM outbox_event WHERE id='uncertain'").get(),
      ).toEqual({ last_error: 'DELIVERY_IN_PROGRESS:old' });
      const processed: string[] = [];
      await f.v3.runDueOutbox(20, async (event) => {
        processed.push(event.id);
      });
      expect(processed).toEqual(['confirmed']);
      expect(
        f.sqlite.prepare("SELECT last_error FROM outbox_event WHERE id='uncertain'").get(),
      ).toEqual({ last_error: 'SMTP_DELIVERY_UNCERTAIN' });
      expect(hasEmailConsent('notification.email.requested', { emailConfirmed: true })).toBe(false);
      expect(hasEmailConsent('invitation.created', { emailConfirmed: 'true' })).toBe(false);
      // Confirmation alone is not enough: the accepted preview's fingerprint is required.
      expect(hasEmailConsent('invoice.email.requested', { emailConfirmed: true })).toBe(false);
      expect(
        hasEmailConsent('invoice.email.requested', {
          emailConfirmed: true,
          emailFingerprint: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
        }),
      ).toBe(true);
      expect(
        hasEmailConsent('notification.email.requested', {
          emailConfirmed: true,
          emailFingerprint: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
        }),
      ).toBe(false);
      // Project files sent from Documents follow the same rule.
      expect(hasEmailConsent('project-documents.email.requested', { emailConfirmed: true })).toBe(false);
      expect(
        hasEmailConsent('project-documents.email.requested', {
          emailConfirmed: true,
          emailFingerprint: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
        }),
      ).toBe(true);
      const later = new Date().toISOString();
      for (const [id, payload] of [
        ['docs-unconfirmed', '{"emailConfirmed":true}'],
        ['docs-confirmed', '{"emailConfirmed":true,"emailFingerprint":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}'],
      ])
        f.sqlite
          .prepare(
            "INSERT INTO outbox_event(id,topic,aggregate_id,idempotency_key,payload_json,available_at,created_at) VALUES(?,'project-documents.email.requested',?,?,?,?,?)",
          )
          .run(id!, id!, id!, payload!, later, later);
      expect(Number(quarantineUnconfirmedEmail(f.sqlite).changes)).toBe(1);
      expect(
        f.sqlite.prepare("SELECT id FROM outbox_event WHERE id LIKE 'docs-%' AND failed_at IS NULL").all(),
      ).toEqual([{ id: 'docs-confirmed' }]);
    } finally {
      closeB5LifecycleSecurityFixture(f);
    }
  });

  it('background jobs (reminders, overdue, notifications, auto drafts) never queue an email', () => {
    const f = createB5LifecycleSecurityFixture();
    try {
      f.v3.scheduleCoreJobs();
      const ran = f.v3.runDueJobs(50);
      expect(ran.processed).toBeGreaterThan(0);
      expect(f.sqlite.prepare('SELECT count(*) n FROM outbox_event').get()).toEqual({ n: 0 });
    } finally {
      closeB5LifecycleSecurityFixture(f);
    }
  });
});
