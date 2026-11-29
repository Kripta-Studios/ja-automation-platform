import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  liveB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';
import {
  viewerWorkTimeZone,
  withResolvedMissingTime,
} from '../../apps/portal/src/lib/server/notification-reminders';
import { notificationTimestamp } from '../../apps/portal/src/lib/notifications/timestamp';

/** Review 2026-11-29 #37: resolved "Hours not sent" reminders; times in the person's zone. */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) closeB5LifecycleSecurityFixture(fixture);
});

describe('"Hours not sent" reminders', () => {
  it('are resolved once the day has sent hours, and only for the person’s own day', () => {
    const fixture = createB5LifecycleSecurityFixture();
    fixtures.push(fixture);
    const worker = liveB5Principal(fixture.sqlite, fixture.worker);
    const sentDay = '2026-11-23';
    const draftDay = '2026-11-24';
    for (const workDate of [sentDay, draftDay]) {
      const entry = fixture.repository.createTimeEntry(worker, {
        projectId: fixture.project.id,
        workDate,
        category: 'regular',
        minutes: 480,
        summary: 'Work',
      }) as { id: string; version: number };
      if (workDate === sentDay) fixture.repository.submitTime(worker, entry.id, entry.version);
    }
    const reminder = (day: string, userId = fixture.worker.userId) => ({
      id: `n-${day}-${userId}`,
      kind: 'missing_time',
      subject_id: `missing-time:${fixture.project.id}:${userId}:${day}`,
    });
    const rows = withResolvedMissingTime(fixture.sqlite, fixture.worker.userId, [
      reminder(sentDay),
      reminder(draftDay),
      reminder(sentDay, 'someone-else'),
      { id: 'other', kind: 'approval_returned_time', subject_id: 'time:x:v1' },
    ]);
    expect(rows.map((row) => row.missing_time_resolved)).toEqual([true, false, false, undefined]);
    fixture.sqlite
      .prepare('UPDATE project SET timezone=? WHERE id=?')
      .run('America/Mexico_City', fixture.project.id);
    expect(viewerWorkTimeZone(fixture.sqlite, fixture.worker.userId)).toBe('America/Mexico_City');
    expect(viewerWorkTimeZone(fixture.sqlite, 'nobody')).toBe('UTC');
  });

  it('show times in the person’s zone instead of UTC', () => {
    const at = '2026-11-24T06:00:00.000Z';
    const mexico = notificationTimestamp(at, 'en', 'America/Mexico_City');
    expect(mexico).toContain('12:00');
    expect(mexico).not.toContain('UTC');
    expect(notificationTimestamp(at, 'en', 'Not/AZone')).toMatch(/UTC$/u);
    expect(notificationTimestamp('nope', 'es', 'UTC')).toBe('—');
    const section = readFileSync(
      'apps/portal/src/lib/portal/sections/NotificationSection.svelte',
      'utf8',
    );
    expect(section).toContain('row.missing_time_resolved === true');
    expect(section).not.toMatch(/\}\)\.format\(date\)\} UTC`/u);
  });
});
