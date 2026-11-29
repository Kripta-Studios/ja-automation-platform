import { afterEach, describe, expect, it } from 'vitest';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  liveB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';
import { projectHubData } from '../../apps/portal/src/lib/server/project-hub';

/** Review 2026-11-29 #44: the project Hours tab counts only submitted hours as "Waiting". */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) closeB5LifecycleSecurityFixture(fixture);
});

describe('project hub hours', () => {
  it('shows sent-back hours apart from Waiting', () => {
    const fixture = createB5LifecycleSecurityFixture();
    fixtures.push(fixture);
    const worker = liveB5Principal(fixture.sqlite, fixture.worker);
    const workDate = new Date().toISOString().slice(0, 10);
    const ids = [480, 120].map(
      (minutes, index) =>
        (
          fixture.repository.createTimeEntry(worker, {
            projectId: fixture.project.id,
            workDate,
            category: index ? 'travel' : 'regular',
            minutes,
            summary: `Work ${index}`,
          }) as { id: string }
        ).id,
    );
    const states = ['needs_changes', 'submitted'];
    ids.forEach((id, index) =>
      fixture.sqlite
        .prepare('UPDATE time_entry SET approval_state=? WHERE id=?')
        .run(states[index]!, id),
    );
    const owner = liveB5Principal(fixture.sqlite, fixture.owner);
    const hub = projectHubData(
      { sqlite: fixture.sqlite, principal: owner } as never,
      fixture.project.id,
      { timezone: 'UTC' },
      { financeVisible: false },
    );
    const row = hub.hours.people.find((person) => person.workerId === fixture.worker.userId)!;
    expect(row).toMatchObject({ waitingMinutes: 120, sentBackMinutes: 480 });
  });
});
