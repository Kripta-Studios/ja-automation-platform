import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackOfficeAccess } from '@ja/database';
import { buildMissingList } from '../../apps/portal/src/lib/server/missing-list.ts';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { applyR5Schema } from '../fixtures/r5-schema.ts';

/**
 * R5 "Missing" list (plan 10 section 6; plan 16 ML1 = L2-L4). Built on expectedWorkDays, the
 * rule of the automatic missing-hours reminder.
 */
vi.setConfig({ testTimeout: 180_000 });
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

// Thursday 19 Nov 2026: the list covers 5-18 Nov (14 days up to yesterday).
const TODAY = '2026-11-19';

function setup() {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  applyR5Schema(f.sqlite);
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'missing-owner');
  const list = (principal = owner, extra: { projectId?: string | null; reports?: boolean } = {}) =>
    buildMissingList(f.sqlite, principal, {
      visibleProjectIds: [f.project.id],
      today: TODAY,
      ...extra,
    });
  const rowFor = (result: ReturnType<typeof list>) =>
    result.rows.find((row) => row.workerId === f.worker.userId && row.projectId === f.project.id);
  return { f, owner, list, rowFor };
}

describe('Missing list (L2, L3)', () => {
  it('lists scheduled days without sent hours, never Sunday, never today', () => {
    const { list, rowFor } = setup();
    const result = list();
    expect(result).toMatchObject({ from: '2026-11-05', to: '2026-11-18' });
    const row = rowFor(result);
    expect(row?.hoursDays).toContain('2026-11-16');
    expect(row?.hoursDays).toContain('2026-11-14'); // Saturday has schedule minutes
    expect(row?.hoursDays).not.toContain('2026-11-15'); // Sunday: 0 minutes
    expect(row?.hoursDays).not.toContain(TODAY);
    expect(row?.reportDays).toEqual([]);
  });

  it('a draft is still missing; submitted hours are not', () => {
    const { f, list, rowFor } = setup();
    const draft = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: '2026-11-16',
      category: 'regular',
      minutes: 480,
      summary: 'Work',
    });
    expect(rowFor(list())?.hoursDays).toContain('2026-11-16');
    f.repository.submitTime(f.worker, draft.id, draft.version);
    expect(rowFor(list())?.hoursDays).not.toContain('2026-11-16');
    // With the daily-report chip: hours sent, no report -> report missing that day.
    expect(rowFor(list(undefined, { reports: true }))?.reportDays).toEqual(['2026-11-16']);
  });

  it('a day off for the whole day is not missing', () => {
    const { f, list, rowFor } = setup();
    f.sqlite
      .prepare(
        `INSERT INTO worker_availability(id,worker_id,starts_at,ends_at,availability,note,version,created_at,updated_at)
         VALUES('off-1',?,?,?,'unavailable','Day off',1,?,?)`,
      )
      .run(f.worker.userId, '2026-11-17T00:00:00.000Z', '2026-11-18T00:00:00.000Z', TODAY, TODAY);
    expect(rowFor(list())?.hoursDays).not.toContain('2026-11-17');
  });
});

describe('Missing list dates in the project time zone (plan 10, 6.2)', () => {
  it('"yesterday" is the project\'s yesterday, not the server\'s', () => {
    const { f, owner } = setup();
    // 22:30 UTC on Thu 19 Nov is already Fri 20 Nov 01:30 in Riyadh (UTC+3).
    const now = new Date('2026-11-19T22:30:00.000Z');
    const build = () =>
      buildMissingList(f.sqlite, owner, { visibleProjectIds: [f.project.id], now });
    f.sqlite.prepare("UPDATE project SET timezone='Asia/Riyadh' WHERE id=?").run(f.project.id);
    const riyadh = build();
    expect(riyadh).toMatchObject({ from: '2026-11-06', to: '2026-11-19' });
    expect(riyadh.rows[0]?.hoursDays).toContain('2026-11-19');
    // The same instant in UTC: Thursday is still today, so it is not missing yet.
    f.sqlite.prepare("UPDATE project SET timezone='UTC' WHERE id=?").run(f.project.id);
    const utc = build();
    expect(utc).toMatchObject({ from: '2026-11-05', to: '2026-11-18' });
    expect(utc.rows[0]?.hoursDays).not.toContain('2026-11-19');
  });
});

describe('Missing list access (L4)', () => {
  it('a project outside the viewer scope answers an empty list, never data', () => {
    const { f, owner } = setup();
    const result = buildMissingList(f.sqlite, owner, {
      visibleProjectIds: [],
      projectId: f.project.id,
      today: TODAY,
    });
    expect(result.rows).toEqual([]);
    expect(result.projectId).toBeNull();
  });

  it('a worker gets nothing; plain finance reads without messaging; back office messages', () => {
    const { f, owner, list } = setup();
    expect(list(f.worker).rows).toEqual([]);
    const finance = stepUpB5Principal(f.sqlite, f.finance, 'missing-finance');
    const plain = list(finance);
    expect(plain.rows.length).toBeGreaterThan(0);
    expect(plain.canMessage).toBe(false);
    expect(list(owner).canMessage).toBe(true);
    new BackOfficeAccess(f.sqlite).set(owner, {
      userId: f.finance.userId,
      enabled: true,
      approvedEditsNeedOwner: true,
      seesWorkerPay: false,
      expectedVersion: null,
    });
    const backOffice = f.repository.principalFor(f.finance.userId, finance.sessionId);
    expect(list(backOffice).canMessage).toBe(true);
  });

  it('the payload carries names and dates only, no money keys', () => {
    const { list } = setup();
    const keys = new Set(list().rows.flatMap((row) => Object.keys(row)));
    expect([...keys].sort()).toEqual(
      ['askedOn', 'hoursDays', 'key', 'projectId', 'projectName', 'reportDays', 'workerId', 'workerName'].sort(),
    );
  });
});

describe('"Add hours for this person" (plan 10, 6.2)', () => {
  it('owner and back office get the action; the back office records a draft for an assigned day only', () => {
    const { f, owner, list } = setup();
    const finance = stepUpB5Principal(f.sqlite, f.finance, 'missing-add-finance');
    expect(list(owner).canAddHours).toBe(true);
    expect(list(finance).canAddHours).toBe(false);
    const input = {
      projectId: f.project.id,
      workDate: '2026-11-16',
      category: 'regular',
      minutes: 480,
      summary: 'Added from Missing',
    };
    // Plain finance never records for another person.
    expect(() => f.repository.createTimeEntry(finance, input, f.worker.userId)).toThrow(
      /Owner administration required/u,
    );
    new BackOfficeAccess(f.sqlite).set(owner, {
      userId: f.finance.userId,
      enabled: true,
      approvedEditsNeedOwner: true,
      seesWorkerPay: false,
      expectedVersion: null,
    });
    const backOffice = f.repository.principalFor(f.finance.userId, finance.sessionId);
    expect(list(backOffice).canAddHours).toBe(true);
    const created = f.repository.createTimeEntry(backOffice, input, f.worker.userId);
    expect(
      f.sqlite
        .prepare('SELECT worker_id,approval_state,minutes FROM time_entry WHERE id=?')
        .get(created.id),
    ).toEqual({ worker_id: f.worker.userId, approval_state: 'draft', minutes: 480 });
    // Outside the assignment is the owner's power, not the back office's.
    const start = (
      f.sqlite
        .prepare('SELECT starts_on FROM project_member WHERE project_id=? AND user_id=?')
        .get(f.project.id, f.worker.userId) as { starts_on: string }
    ).starts_on;
    const before = new Date(`${start}T00:00:00Z`);
    before.setUTCDate(before.getUTCDate() - 3);
    expect(() =>
      f.repository.createTimeEntry(
        backOffice,
        { ...input, workDate: before.toISOString().slice(0, 10) },
        f.worker.userId,
      ),
    ).toThrow(/assignment/iu);
  });
});
