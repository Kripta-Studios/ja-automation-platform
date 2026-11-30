import { afterEach, describe, expect, it } from 'vitest';
import {
  AccessDeniedError,
  ConflictError,
  CrewLeaderRepository,
  ValidationError,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  seedB5User,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

/** A past week fully inside the delegations and assignments below. */
const weekStart = '2026-11-16';
const monday = '2026-11-16';
const tuesday = '2026-11-17';
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) closeB5LifecycleSecurityFixture(fixture);
});

function setup() {
  const fixture = createB5LifecycleSecurityFixture();
  fixtures.push(fixture);
  const owner = stepUpB5Principal(fixture.sqlite, fixture.owner, 'crew-week-owner');
  for (const workerId of [fixture.outsider.userId, 'b5-week-second', 'b5-week-nogrant']) {
    if (workerId !== fixture.outsider.userId) seedB5User(fixture.sqlite, workerId, 'worker');
    fixture.repository.assignWorker(fixture.owner, {
      projectId: fixture.project.id,
      workerId,
      startsOn: '2026-01-01',
    });
  }
  const crew = new CrewLeaderRepository(fixture.sqlite);
  const chief = stepUpB5Principal(fixture.sqlite, fixture.worker, 'crew-week-chief');
  const first = fixture.outsider.userId;
  const second = 'b5-week-second';
  for (const workerUserId of [first, second])
    crew.grant(owner, {
      projectId: fixture.project.id,
      chiefUserId: chief.userId,
      workerUserId,
      startsOn: '2026-01-01',
    });
  const projectId = fixture.project.id;
  const state = (id: string) =>
    (
      fixture.sqlite.prepare('SELECT approval_state FROM time_entry WHERE id=?').get(id) as
        | { approval_state: string }
        | undefined
    )?.approval_state;
  const count = () =>
    Number(
      (
        fixture.sqlite
          .prepare(
            "SELECT COUNT(*) n FROM time_entry WHERE project_id=? AND approval_state<>'void'",
          )
          .get(projectId) as { n: number }
      ).n,
    );
  return { fixture, crew, owner, chief, first, second, projectId, state, count };
}

const entryFor = (
  view: ReturnType<CrewLeaderRepository['weekView']>,
  workerId: string,
  workDate: string,
) => view.entries.find((entry) => entry.workerId === workerId && entry.workDate === workDate);

describe('crew week grid (saveWeek)', () => {
  it('lists the chief first, then his crew, and creates drafts with crew provenance', () => {
    const { fixture, crew, chief, first, second, projectId } = setup();
    const before = crew.weekView(chief, projectId, weekStart);
    expect(before.people.map((person) => person.id)).toEqual([chief.userId, first, second]);
    expect(before.people[0]).toMatchObject({ own: true });
    expect(before.people.some((person) => person.id === 'b5-week-nogrant')).toBe(false);
    expect(before.people[1]!.days).toHaveLength(7);

    const saved = crew.saveWeek(chief, {
      projectId,
      weekStart,
      cells: [
        { workerId: chief.userId, category: 'regular', workDate: monday, minutes: 240 },
        { workerId: first, category: 'regular', workDate: monday, minutes: 450 },
        { workerId: second, category: 'travel', workDate: tuesday, minutes: 90 },
        { workerId: second, category: 'regular', workDate: tuesday, minutes: null },
      ],
    });
    expect(saved).toEqual({ created: 3, updated: 0, removed: 0, corrected: 0, submitted: 0 });
    const view = crew.weekView(chief, projectId, weekStart);
    expect(view.entries).toHaveLength(3);
    const member = entryFor(view, first, monday)!;
    expect(member).toMatchObject({ minutes: 450, approvalState: 'draft', editable: true });
    expect(
      fixture.sqlite
        .prepare('SELECT recorded_by_user_id FROM crew_time_entry_recorder WHERE time_entry_id=?')
        .get(member.id),
    ).toMatchObject({ recorded_by_user_id: chief.userId });
    const own = entryFor(view, chief.userId, monday)!;
    expect(own).toMatchObject({ minutes: 240, editable: true, sendable: true });
    expect(
      fixture.sqlite
        .prepare('SELECT 1 FROM crew_time_entry_recorder WHERE time_entry_id=?')
        .get(own.id),
    ).toBeUndefined();
    expect(entryFor(view, second, tuesday)).toMatchObject({ category: 'travel', minutes: 90 });
  });

  it('updates and clears drafts, then sends the whole week in one call', () => {
    const { crew, chief, first, second, projectId, state } = setup();
    crew.saveWeek(chief, {
      projectId,
      weekStart,
      cells: [
        { workerId: chief.userId, category: 'regular', workDate: monday, minutes: 240 },
        { workerId: first, category: 'regular', workDate: monday, minutes: 450 },
        { workerId: second, category: 'regular', workDate: tuesday, minutes: 480 },
      ],
    });
    const view = crew.weekView(chief, projectId, weekStart);
    const own = entryFor(view, chief.userId, monday)!;
    const member = entryFor(view, first, monday)!;
    const cleared = entryFor(view, second, tuesday)!;
    const expected = view.entries.map(({ id, version }) => ({ id, version }));

    const result = crew.saveWeek(chief, {
      projectId,
      weekStart,
      expected,
      submit: true,
      cells: [
        { ...pick(own), minutes: 300 },
        { ...pick(member), minutes: 510 },
        { ...pick(cleared), minutes: null },
      ],
    });
    expect(result).toEqual({ created: 0, updated: 2, removed: 1, corrected: 0, submitted: 2 });
    // A member's cleared draft is discarded (provenance kept); the chief's own is sent.
    expect(state(cleared.id)).toBe('void');
    expect(state(member.id)).toBe('submitted');
    expect(state(own.id)).toBe('submitted');
    const after = crew.weekView(chief, projectId, weekStart);
    expect(entryFor(after, first, monday)).toMatchObject({ minutes: 510, editable: false });
    expect(entryFor(after, chief.userId, monday)).toMatchObject({ minutes: 300 });
  });

  it('refuses to send a week whose drafts changed since the page was shown', () => {
    const { crew, chief, first, projectId, state } = setup();
    crew.saveWeek(chief, {
      projectId,
      weekStart,
      cells: [{ workerId: first, category: 'regular', workDate: monday, minutes: 450 }],
    });
    const draft = entryFor(crew.weekView(chief, projectId, weekStart), first, monday)!;
    expect(() =>
      crew.saveWeek(chief, { projectId, weekStart, cells: [], expected: [], submit: true }),
    ).toThrow(ConflictError);
    expect(state(draft.id)).toBe('draft');
    expect(() =>
      crew.saveWeek(chief, { projectId, weekStart, cells: [], submit: false }),
    ).not.toThrow();
  });

  it('refuses a member without an active delegation and rolls back the whole week', () => {
    const { crew, chief, first, projectId, count } = setup();
    let caught: unknown;
    try {
      crew.saveWeek(chief, {
        projectId,
        weekStart,
        cells: [
          { workerId: first, category: 'regular', workDate: monday, minutes: 450 },
          { workerId: 'b5-week-nogrant', category: 'regular', workDate: monday, minutes: 450 },
        ],
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AccessDeniedError);
    expect((caught as Error).message).toBe('Active project crew delegation required');
    expect((caught as { crewWeekCell?: unknown }).crewWeekCell).toMatchObject({
      workerId: 'b5-week-nogrant',
      workDate: monday,
    });
    expect(count()).toBe(0);
  });

  it('rolls back every cell when one day goes over 24 hours and names the person and day', () => {
    const { crew, chief, first, second, projectId, count } = setup();
    let caught: unknown;
    try {
      crew.saveWeek(chief, {
        projectId,
        weekStart,
        cells: [
          { workerId: first, category: 'regular', workDate: monday, minutes: 450 },
          { workerId: second, category: 'regular', workDate: tuesday, minutes: 1000 },
          { workerId: second, category: 'overtime', workDate: tuesday, minutes: 500 },
        ],
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as { crewWeekCell?: unknown }).crewWeekCell).toMatchObject({
      workerId: second,
      workDate: tuesday,
      category: 'overtime',
    });
    expect(count()).toBe(0);
  });

  it('keeps submitted cells read-only and corrects returned hours with a new draft', () => {
    const { fixture, crew, owner, chief, first, projectId, state } = setup();
    crew.saveWeek(chief, {
      projectId,
      weekStart,
      submit: true,
      expected: [],
      cells: [
        { workerId: chief.userId, category: 'regular', workDate: monday, minutes: 240 },
        { workerId: first, category: 'regular', workDate: monday, minutes: 450 },
      ],
    });
    const view = crew.weekView(chief, projectId, weekStart);
    const member = entryFor(view, first, monday)!;
    const own = entryFor(view, chief.userId, monday)!;
    expect(member.approvalState).toBe('submitted');
    let caught: unknown;
    try {
      crew.saveWeek(chief, { projectId, weekStart, cells: [{ ...pick(member), minutes: 300 }] });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ConflictError);
    expect((caught as { crewWeekCell?: unknown }).crewWeekCell).toMatchObject({ workerId: first });
    expect(state(member.id)).toBe('submitted');

    fixture.repository.operationalApproveTime(owner, member.id, 'needs_changes', 'Check hours');
    fixture.repository.operationalApproveTime(owner, own.id, 'needs_changes', 'Check hours');
    const returned = crew.weekView(chief, projectId, weekStart);
    // The reviewer's note reaches the chief, in the grid and in the any-week list.
    expect(entryFor(returned, first, monday)).toMatchObject({
      approvalState: 'needs_changes',
      reviewReason: 'Check hours',
    });
    expect(
      crew
        .returnedEntries(chief, projectId)
        .map((entry) => entry.id)
        .sort(),
    ).toEqual([member.id, own.id].sort());
    expect(crew.returnedEntries(chief, projectId)).toContainEqual(
      expect.objectContaining({ id: own.id, own: true, reviewReason: 'Check hours', minutes: 240 }),
    );
    const result = crew.saveWeek(chief, {
      projectId,
      weekStart,
      cells: [
        { ...pick(entryFor(returned, first, monday)!), minutes: 420 },
        { ...pick(entryFor(returned, chief.userId, monday)!), minutes: 200 },
      ],
    });
    expect(result.corrected).toBe(2);
    expect(crew.returnedEntries(chief, projectId)).toEqual([]);
    expect(state(member.id)).toBe('needs_changes');
    const corrected = crew.weekView(chief, projectId, weekStart);
    // The returned originals are replaced by their correction drafts (counted once).
    expect(entryFor(corrected, first, monday)).toMatchObject({
      minutes: 420,
      approvalState: 'draft',
    });
    expect(entryFor(corrected, chief.userId, monday)).toMatchObject({
      minutes: 200,
      approvalState: 'draft',
    });
    const sent = crew.saveWeek(chief, {
      projectId,
      weekStart,
      cells: [],
      submit: true,
      expected: corrected.entries.map(({ id, version }) => ({ id, version })),
    });
    expect(sent.submitted).toBe(2);
  });

  it('cannot change a member entry the chief did not record', () => {
    const { fixture, crew, chief, first, projectId } = setup();
    const member = stepUpB5Principal(fixture.sqlite, fixture.outsider, 'crew-week-member');
    const own = fixture.repository.createTimeEntry(member, {
      projectId,
      workDate: monday,
      category: 'regular',
      minutes: 300,
      summary: 'Own hours',
    });
    expect(() =>
      crew.saveWeek(chief, {
        projectId,
        weekStart,
        cells: [
          {
            workerId: first,
            category: 'regular',
            workDate: monday,
            minutes: 60,
            id: own.id,
            version: own.version,
          },
        ],
      }),
    ).toThrow(AccessDeniedError);
    // His own hours are shown as totals only, never as an editable grid entry.
    const view = crew.weekView(chief, projectId, weekStart);
    expect(view.entries.some((entry) => entry.id === own.id)).toBe(false);
    expect(view.memberOwn).toContainEqual({ workerId: first, workDate: monday, minutes: 300 });
  });
});

function pick(entry: {
  id: string;
  version: number;
  workerId: string;
  workDate: string;
  category: string;
}) {
  return {
    id: entry.id,
    version: entry.version,
    workerId: entry.workerId,
    workDate: entry.workDate,
    category: entry.category,
  };
}
