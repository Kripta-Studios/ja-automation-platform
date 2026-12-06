import { afterEach, describe, expect, it } from 'vitest';
import { projectWeekFor, projectWeekOf } from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * Weekly overtime markers (owner call 2026-12-04, items 17 and 27): the project week follows the
 * project's own week start, the weekly classification is the invoice's own slices, travel never
 * counts toward the limit and workers see plain hours only (answer 8).
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

const FRIDAY = 5;
const SATURDAY = 6;

function setup() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const f = {
    ...base,
    owner: stepUpB5Principal(base.sqlite, base.owner, 'week-markers'),
    finance: stepUpB5Principal(base.sqlite, base.finance, 'week-markers'),
    worker: stepUpB5Principal(base.sqlite, base.worker, 'week-markers'),
  };
  f.v3.createClientLaborRate(f.finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 6000n,
    rateBasis: 'hourly',
    overtimeMethod: 'BASE_RATE_MULTIPLIER',
    overtimeMultiplierBps: 10_000,
    effectiveFrom: '2026-07-01',
  });
  const entity = f.repository.createLegalEntity(f.owner, {
    code: 'OTM',
    legalName: 'Overtime markers issuer',
    currency: 'EUR',
    billingAddress: 'Test address',
    companyIdentifiers: 'OTM-1',
  });
  const rule = f.repository.createBillingRule(f.finance, {
    projectId: f.project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    includeExpenses: false,
    cadenceType: 'custom',
    currency: 'EUR',
    effectiveFrom: '2026-07-01',
  });
  const time = (
    date: string,
    minutes: number,
    category = 'regular',
    options: { approve?: boolean; principal?: typeof f.worker } = {},
  ) => {
    const principal = options.principal ?? f.worker;
    const row = f.repository.createTimeEntry(principal, {
      projectId: f.project.id,
      workDate: date,
      category,
      minutes,
      summary: `Work ${date}`,
    });
    if (options.approve !== false) {
      f.repository.submitTime(principal, row.id, row.version);
      f.repository.operationalApproveTime(f.manager, row.id, 'approved');
      f.repository.financeApproveTime(f.finance, row.id, true);
    }
    return row.id;
  };
  // Like Al Jomaih / Arrow in production: 40 h, week from Saturday, Friday double time.
  const khs = (effectiveFrom = '2026-07-01') =>
    f.repository.createProjectCommercialPolicy(f.owner, {
      projectId: f.project.id,
      effectiveFrom,
      overtimeEnabled: false,
      overtimeThresholdMinutes: null,
      travelClientBillable: true,
      customerSignoffRequired: false,
      weeklyThresholdMinutes: 40 * 60,
      weekStartDay: SATURDAY,
      doubleTimeWeekdays: [FRIDAY],
      doubleTimeMultiplierBps: 20_000,
      clientOvertimeMethod: 'multiplier',
      clientOvertimeMultiplierBps: 15_000,
    });
  return { ...f, rule, time, khs };
}

/** Sat 2026-08-01 .. Fri 2026-08-07: 9 h Sat–Wed, 4 h travel Thursday, 5 h on Friday. */
function khsWeek(f: ReturnType<typeof setup>, approveFriday = true) {
  const ids = {
    work: ['2026-08-01', '2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05'].map((date) =>
      f.time(date, 9 * 60),
    ),
    travel: f.time('2026-08-06', 4 * 60, 'travel'),
    friday: f.time('2026-08-07', 5 * 60, 'regular', { approve: approveFriday }),
  };
  return ids;
}

describe('project week helper', () => {
  it('uses the project week start in force (Saturday), Monday without a policy', () => {
    const f = setup();
    // No policy yet: Monday weeks, as before.
    expect(projectWeekFor(f.sqlite, f.project.id, '2026-11-12')).toEqual({
      weekStart: '2026-11-09',
      weekEnd: '2026-11-15',
      weekStartDay: 1,
    });
    f.khs('2026-11-01');
    // Thursday 12 Nov belongs to Sat 7 Nov – Fri 13 Nov; Saturday starts the next week.
    expect(projectWeekFor(f.sqlite, f.project.id, '2026-11-12')).toEqual({
      weekStart: '2026-11-07',
      weekEnd: '2026-11-13',
      weekStartDay: SATURDAY,
    });
    expect(projectWeekFor(f.sqlite, f.project.id, '2026-11-14').weekStart).toBe('2026-11-14');
    expect(projectWeekFor(f.sqlite, f.project.id, '2026-11-13').weekEnd).toBe('2026-11-13');
    // Before the policy starts, the Monday week still applies.
    expect(projectWeekFor(f.sqlite, f.project.id, '2026-10-29').weekStart).toBe('2026-10-26');
    expect(projectWeekOf('2026-11-28', SATURDAY)).toEqual({
      weekStart: '2026-11-28',
      weekEnd: '2026-12-04',
      weekStartDay: SATURDAY,
    });
  });
});

describe('weekly hours classification', () => {
  it('equals the invoice slices for the same week; travel is never counted', () => {
    const f = setup();
    f.khs();
    const ids = khsWeek(f);
    const [week, ...rest] = f.repository.listWeeklyHours(f.owner, {
      from: '2026-08-01',
      to: '2026-08-07',
    });
    expect(rest).toEqual([]);
    expect(week).toMatchObject({
      kind: 'commercial',
      projectId: f.project.id,
      workerId: f.worker.userId,
      weekStart: '2026-08-01',
      weekEnd: '2026-08-07',
      weekStartDay: SATURDAY,
      weeklyThresholdMinutes: 2400,
      totalMinutes: 50 * 60 + 4 * 60,
      // 45 h of work Sat–Wed: 40 regular + 5 overtime; Friday is double time apart.
      countedMinutes: 45 * 60,
      regularMinutes: 40 * 60,
      overtimeMinutes: 5 * 60,
      doubleTimeMinutes: 5 * 60,
      travelMinutes: 4 * 60,
      standbyMinutes: 0,
      unapprovedEntryIds: [],
    });

    if (week?.kind !== 'commercial') throw new Error('Expected commercial projection');
    expect(week.entries).toHaveLength(7);
    expect(week.entries.find((entry) => entry.id === ids.work[4])).toMatchObject({
      workDate: '2026-08-05',
      summary: 'Work 2026-08-05',
      totalMinutes: 540,
      regularMinutes: 240,
      overtimeMinutes: 300,
    });
    expect(week.entries.find((entry) => entry.id === ids.travel)).toMatchObject({
      category: 'travel',
      totalMinutes: 240,
      regularMinutes: 0,
      overtimeMinutes: 0,
      travelMinutes: 240,
      doubleTimeMinutes: 0,
    });
    expect(week.entries.find((entry) => entry.id === ids.friday)).toMatchObject({
      totalMinutes: 300,
      regularMinutes: 0,
      overtimeMinutes: 0,
      doubleTimeMinutes: 300,
    });
    for (const bucket of [
      'totalMinutes',
      'regularMinutes',
      'overtimeMinutes',
      'doubleTimeMinutes',
      'travelMinutes',
      'standbyMinutes',
    ] as const)
      expect(week.entries.reduce((sum, entry) => sum + entry[bucket], 0)).toEqual(week[bucket]);

    // Parity with the invoice: the dry run prices exactly the same minutes per category.
    const result = f.repository.invoiceDraftDryRun(
      f.finance,
      f.rule.id,
      '2026-08-01',
      '2026-08-07',
    );
    if (!result.ok) throw new Error(JSON.stringify(result.reasons));
    const invoiced: Record<string, number> = {};
    for (const line of result.lines.filter((candidate) => candidate.sourceType === 'time')) {
      const snapshot = JSON.parse(line.snapshotJson ?? '{}') as {
        commercialCategory: string;
        commercialBilledMinutes: number;
      };
      const bucket = line.sourceId === ids.travel ? 'travel' : snapshot.commercialCategory;
      invoiced[bucket] = (invoiced[bucket] ?? 0) + snapshot.commercialBilledMinutes;
    }
    expect(invoiced).toEqual({
      regular: week!.kind === 'commercial' ? week!.regularMinutes : -1,
      overtime: week!.kind === 'commercial' ? week!.overtimeMinutes : -1,
      double_time: week!.kind === 'commercial' ? week!.doubleTimeMinutes : -1,
      travel: week!.kind === 'commercial' ? week!.travelMinutes : -1,
    });

    // And with the engine's private slices for a period that starts mid-week.
    const slices = (
      f.repository as unknown as {
        billingTimeSlices: (
          projectId: string,
          from: string,
          to: string,
        ) => Array<{ category: string; minutes: number; row: { category: string } }>;
      }
    ).billingTimeSlices(f.project.id, '2026-08-01', '2026-08-07');
    const sum = (predicate: (slice: (typeof slices)[number]) => boolean) =>
      slices.filter(predicate).reduce((total, slice) => total + slice.minutes, 0);
    expect(sum((slice) => slice.row.category !== 'travel' && slice.category === 'overtime')).toBe(
      5 * 60,
    );
    expect(sum((slice) => slice.row.category === 'travel')).toBe(4 * 60);
  });

  it('Al Jomaih case (items 17/27): 48:56 of work from Sat 28 Nov is 40:00 + 8:56; travel stays out', () => {
    const f = setup();
    f.khs();
    // Friday 27 Nov travel (previous week; a Friday, but travel is never double time) and
    // Saturday travel + 300 min of work, then 659 min Sunday to Wednesday.
    f.time('2026-11-27', 600, 'travel');
    f.time('2026-11-28', 180, 'travel');
    f.time('2026-11-28', 300);
    for (const date of ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']) f.time(date, 659);
    const weeks = f.repository.listWeeklyHours(f.owner, { from: '2026-11-27', to: '2026-12-04' });
    expect(weeks).toMatchObject([
      {
        weekStart: '2026-11-21',
        weekEnd: '2026-11-27',
        regularMinutes: 0,
        overtimeMinutes: 0,
        doubleTimeMinutes: 0,
        travelMinutes: 600,
      },
      {
        weekStart: '2026-11-28',
        weekEnd: '2026-12-04',
        countedMinutes: 2936,
        regularMinutes: 2400,
        overtimeMinutes: 536,
        doubleTimeMinutes: 0,
        travelMinutes: 180,
      },
    ]);
  });

  it('keeps the complete double-time record when no minutes count toward the threshold', () => {
    const f = setup();
    f.khs();
    const id = f.time('2026-08-07', 720);
    expect(
      f.repository.listWeeklyHours(f.owner, { from: '2026-08-07', to: '2026-08-07' }),
    ).toMatchObject([
      {
        totalMinutes: 720,
        countedMinutes: 0,
        doubleTimeMinutes: 720,
        regularMinutes: 0,
        overtimeMinutes: 0,
        entries: [{ id, totalMinutes: 720, doubleTimeMinutes: 720 }],
      },
    ]);
  });

  it('includes other authorized days of a partial week while withholding days outside the assignment', () => {
    const f = setup();
    f.khs();
    const ids = khsWeek(f);
    f.sqlite
      .prepare('UPDATE project_member SET starts_on=? WHERE project_id=? AND user_id=?')
      .run('2026-08-05', f.project.id, f.worker.userId);
    const [week] = f.repository.listWeeklyHours(f.worker, { from: '2026-08-05', to: '2026-08-05' });
    expect(week?.entries.map((entry) => entry.id)).toEqual([ids.work[4], ids.travel, ids.friday]);
    expect(week?.totalMinutes).toBe(18 * 60);
  });

  it('lists entries that still wait for approval and keeps them in the weekly count', () => {
    const f = setup();
    f.khs();
    const ids = khsWeek(f, false);
    const [week] = f.repository.listWeeklyHours(f.finance, {
      from: '2026-08-01',
      to: '2026-08-07',
    });
    expect(week).toMatchObject({
      kind: 'commercial',
      doubleTimeMinutes: 5 * 60,
      unapprovedEntryIds: [ids.friday],
      unapprovedMinutes: 5 * 60,
    });
  });

  it('gives a worker plain hours of their own weeks only: no overtime, no other workers', () => {
    const f = setup();
    f.khs();
    khsWeek(f);
    f.repository.assignWorker(f.owner, {
      projectId: f.project.id,
      workerId: f.outsider.userId,
      startsOn: '2026-01-01',
    });
    const other = f.repository.principalFor(f.outsider.userId);
    const outsider = stepUpB5Principal(
      f.sqlite,
      { ...f.outsider, projectIds: other.projectIds },
      'week-markers-2',
    );
    f.time('2026-08-03', 6 * 60, 'regular', { approve: false, principal: outsider });

    const owner = f.repository.listWeeklyHours(f.owner, { from: '2026-08-01', to: '2026-08-07' });
    expect(owner.map((item) => item.workerId).sort()).toEqual(
      [f.outsider.userId, f.worker.userId].sort(),
    );

    const mine = f.repository.listWeeklyHours(f.worker, { from: '2026-08-01', to: '2026-08-07' });
    expect(mine).toMatchObject([
      {
        kind: 'neutral',
        projectId: f.project.id,
        workerId: f.worker.userId,
        weekStart: '2026-08-01',
        weekEnd: '2026-08-07',
        totalMinutes: 54 * 60,
        travelMinutes: 4 * 60,
        standbyMinutes: 0,
        unapprovedEntries: 0,
      },
    ]);
    expect(mine[0]?.entries).toHaveLength(7);
    for (const entry of mine[0]!.entries)
      expect(Object.keys(entry).sort()).toEqual([
        'approvalState',
        'category',
        'id',
        'summary',
        'totalMinutes',
        'workDate',
      ]);
    const serialized = JSON.stringify(mine);
    for (const word of [
      'regular',
      'overtime',
      'double',
      'Threshold',
      'limit',
      'counted',
      outsider.userId,
    ])
      expect(serialized).not.toContain(word);
    // Asking for another worker returns nothing for a worker.
    expect(
      f.repository.listWeeklyHours(f.worker, {
        from: '2026-08-01',
        to: '2026-08-07',
        workerId: f.outsider.userId,
      }),
    ).toEqual([]);
  });
});
