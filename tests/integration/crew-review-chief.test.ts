import { afterEach, describe, expect, it } from 'vitest';
import {
  ConflictError,
  CrewGrantMemberError,
  CrewLeaderRepository,
  ValidationError,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  liveB5Principal,
  seedB5User,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';
import { readFileSync } from 'node:fs';
import { timeDayFacts } from '../../apps/portal/src/lib/server/time-day-review';

/** Review 2026-11-29: crew chief items CC-3 (members' own hours) and #31 (grant form). */
const fixtures: B5LifecycleSecurityFixture[] = [];
const workDate = new Date().toISOString().slice(0, 10);
afterEach(() => {
  for (const fixture of fixtures.splice(0)) closeB5LifecycleSecurityFixture(fixture);
});

function setup() {
  const fixture = createB5LifecycleSecurityFixture();
  fixtures.push(fixture);
  const owner = stepUpB5Principal(fixture.sqlite, fixture.owner, 'crew-review-owner');
  fixture.repository.assignWorker(fixture.owner, {
    projectId: fixture.project.id,
    workerId: fixture.outsider.userId,
    startsOn: '2026-01-01',
  });
  for (const id of ['crew-review-third', 'crew-review-fourth']) {
    seedB5User(fixture.sqlite, id, 'worker');
    fixture.repository.assignWorker(fixture.owner, {
      projectId: fixture.project.id,
      workerId: id,
      startsOn: '2026-01-01',
    });
  }
  const crew = new CrewLeaderRepository(fixture.sqlite);
  const chief = stepUpB5Principal(fixture.sqlite, fixture.worker, 'crew-review-chief');
  return {
    fixture,
    crew,
    owner,
    chief,
    first: fixture.outsider.userId,
    second: 'crew-review-third',
    third: 'crew-review-fourth',
  };
}

describe('crew delegations: one chief, several members (#31)', () => {
  it('saves every member in one submit', () => {
    const { fixture, crew, owner, chief, first, second } = setup();
    const result = crew.grantMany(owner, {
      projectId: fixture.project.id,
      chiefUserId: chief.userId,
      workerUserIds: [first, second, first],
      startsOn: '2026-01-01',
    });
    expect(result.ids).toHaveLength(2);
    expect(
      crew
        .assignedWorkers(chief, fixture.project.id, workDate)
        .map((p) => p.id)
        .sort(),
    ).toEqual([first, second].sort());
  });

  it('rejects the reverse pair and saves nothing from a failing submit, naming the member', () => {
    const { fixture, crew, owner, chief, first, second } = setup();
    crew.grant(owner, {
      projectId: fixture.project.id,
      chiefUserId: chief.userId,
      workerUserId: first,
      startsOn: '2026-01-01',
    });
    expect(() =>
      crew.grant(owner, {
        projectId: fixture.project.id,
        chiefUserId: first,
        workerUserId: chief.userId,
        startsOn: '2026-01-01',
      }),
    ).toThrow(new ConflictError('Reverse crew delegation already exists'));
    const before = fixture.sqlite.prepare('SELECT COUNT(*) total FROM crew_leader_grant').get();
    let caught: unknown;
    try {
      crew.grantMany(owner, {
        projectId: fixture.project.id,
        chiefUserId: first,
        workerUserIds: [second, chief.userId],
        startsOn: '2026-01-01',
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CrewGrantMemberError);
    expect((caught as CrewGrantMemberError).original.message).toBe(
      'Reverse crew delegation already exists',
    );
    expect((caught as CrewGrantMemberError).workerName).toBeTruthy();
    expect(fixture.sqlite.prepare('SELECT COUNT(*) total FROM crew_leader_grant').get()).toEqual(
      before,
    );
    expect(() =>
      crew.grantMany(owner, {
        projectId: fixture.project.id,
        chiefUserId: first,
        workerUserIds: [],
        startsOn: '2026-01-01',
      }),
    ).toThrow(ValidationError);
  });
});

describe("members' own hours for the chief (CC-3)", () => {
  it('returns only totals of hours the chief did not enter, for his delegated members', () => {
    const { fixture, crew, owner, chief, first, second, third } = setup();
    for (const workerUserId of [first, second])
      crew.grant(owner, {
        projectId: fixture.project.id,
        chiefUserId: chief.userId,
        workerUserId,
        startsOn: '2026-01-01',
      });
    const member = liveB5Principal(fixture.sqlite, fixture.repository.principalFor(first));
    fixture.repository.createTimeEntry(member, {
      projectId: fixture.project.id,
      workDate,
      category: 'regular',
      minutes: 630,
      summary: 'Private description written by the member',
    });
    // Not delegated to this chief: never shown.
    const stranger = liveB5Principal(fixture.sqlite, fixture.repository.principalFor(third));
    fixture.repository.createTimeEntry(stranger, {
      projectId: fixture.project.id,
      workDate,
      category: 'regular',
      minutes: 480,
      summary: 'Someone else',
    });
    crew.createBatch(chief, {
      requestId: 'crew-review-own-hours-0001',
      projectId: fixture.project.id,
      workDate,
      category: 'regular',
      workerIds: [first, second],
      minutes: 120,
      summary: '',
    });
    const own = crew.memberOwnMinutes(chief, fixture.project.id, workDate, workDate);
    expect(own).toEqual([{ workerId: first, workDate, minutes: 630 }]);
    expect(JSON.stringify(own)).not.toContain('Private description');
  });

  it('names the worker when the 24 h cap refuses a crew save', () => {
    const { fixture, crew, owner, chief, first } = setup();
    crew.grant(owner, {
      projectId: fixture.project.id,
      chiefUserId: chief.userId,
      workerUserId: first,
      startsOn: '2026-01-01',
    });
    const member = liveB5Principal(fixture.sqlite, fixture.repository.principalFor(first));
    fixture.repository.createTimeEntry(member, {
      projectId: fixture.project.id,
      workDate,
      category: 'regular',
      minutes: 630,
      summary: 'Own day',
    });
    const name = (
      fixture.sqlite.prepare('SELECT name FROM user WHERE id=?').get(first) as { name: string }
    ).name;
    expect(() =>
      crew.createBatch(chief, {
        requestId: 'crew-review-cap-000001',
        projectId: fixture.project.id,
        workDate,
        category: 'regular',
        workerIds: [first],
        minutes: 900,
        summary: '',
      }),
    ).toThrow(
      `No crew time was saved. ${name}: A worker cannot enter more than 1440 minutes per day`,
    );
  });
});

describe('approval queue day checks (#16) and "Entered by" (#31)', () => {
  it('flags a day logged by the worker and a chief, over 12 h, and names the chief', () => {
    const { fixture, crew, owner, chief, first, second } = setup();
    for (const workerUserId of [first, second])
      crew.grant(owner, {
        projectId: fixture.project.id,
        chiefUserId: chief.userId,
        workerUserId,
        startsOn: '2026-01-01',
      });
    const member = liveB5Principal(fixture.sqlite, fixture.repository.principalFor(first));
    const own = fixture.repository.createTimeEntry(member, {
      projectId: fixture.project.id,
      workDate,
      category: 'regular',
      minutes: 630,
      summary: 'Own day',
    }) as { id: string };
    const batch = crew.createBatch(chief, {
      requestId: 'crew-review-flags-00001',
      projectId: fixture.project.id,
      workDate,
      category: 'regular',
      workerIds: [first, second],
      minutes: 630,
      summary: '',
      submit: true,
    });
    const rows = [own.id, ...batch.created.map((row) => row.id)].map((id) => {
      const entry = fixture.sqlite
        .prepare('SELECT id,project_id,worker_id,work_date date FROM time_entry WHERE id=?')
        .get(id) as Record<string, unknown>;
      return { ...entry, type: 'time' };
    });
    const facts = timeDayFacts(fixture.sqlite, rows);
    const chiefName = (
      fixture.sqlite.prepare('SELECT name FROM user WHERE id=?').get(chief.userId) as {
        name: string;
      }
    ).name;
    expect(facts.get(own.id)).toEqual({
      enteredByName: '',
      flag: 'two_recorders_over_12h',
      dayMinutes: 1260,
    });
    const firstCrewRow = rows.find((row) => row.worker_id === first && row.id !== own.id)!;
    expect(facts.get(String(firstCrewRow.id))).toMatchObject({
      enteredByName: chiefName,
      flag: 'two_recorders_over_12h',
    });
    // One recorder and 10:30 h: nothing to check, but the chief is still named.
    const secondRow = rows.find((row) => row.worker_id === second)!;
    expect(facts.get(String(secondRow.id))).toEqual({
      enteredByName: chiefName,
      flag: '',
      dayMinutes: 630,
    });
  });

  it('keeps flagged days out of every bulk approval', () => {
    const server = readFileSync('apps/portal/src/lib/server/approval-queue.ts', 'utf8');
    expect(server).toContain('const actionable = decidableAll.filter((row) => !flagged(row));');
    const section = readFileSync(
      'apps/portal/src/lib/portal/sections/ApprovalSection.svelte',
      'utf8',
    );
    expect(section).toContain('!item.own && item.version && !item.flag');
    expect(section).toContain('data-testid="aq-entered-by"');
  });
});
