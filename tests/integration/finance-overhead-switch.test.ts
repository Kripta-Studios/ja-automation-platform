import { afterEach, describe, expect, it } from 'vitest';
import { ConflictError, R4_SCHEMA_MISSING_MESSAGE, financePeriod, financeSummary } from '@ja/database';
import {
  closeFinanceEngineFixture,
  createFinanceEngineFixture,
  type FinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

/**
 * R4 plan 08 3.4: "Add overhead per hour" in Project settings > Money. Off by default, an
 * effective-dated successor policy that changes nothing else, audited with before / after,
 * reason and actor role; Profit keeps its meaning and "Profit after overhead" appears.
 */
const fixtures: FinanceEngineFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeFinanceEngineFixture));

function setup(options: Parameters<typeof createFinanceEngineFixture>[0] = { r4Schema: true }) {
  const f = createFinanceEngineFixture(options);
  fixtures.push(f);
  f.setup({ roundHoursUp: false });
  f.v3.createInternalCostRule(f.finance, {
    workerId: f.worker.userId,
    projectId: f.project.id,
    currency: 'EUR',
    hourlyRateMinor: 500n,
    effectiveFrom: '2026-07-01',
  });
  return f;
}

const period = financePeriod('custom', '2026-12-04', '2026-11-01', '2026-11-30');
const eur = (f: FinanceEngineFixture) =>
  financeSummary(f.engine(), f.owner, period).currencies.find((row) => row.currency === 'EUR')!;

describe('Add overhead per hour', () => {
  it('is off by default; on from a date it adds overhead without changing Profit', () => {
    const f = setup();
    f.time('2026-11-10', 600);
    f.time('2026-11-20', 600);
    expect(f.repository.projectOverheadState(f.owner, f.project.id)).toMatchObject({
      available: true,
      hasPolicy: true,
      enabled: false,
      earliestFrom: '2026-07-02',
    });
    const before = eur(f);
    expect(before.overheadMinor).toBeNull();
    expect(before.profitAfterOverheadMinor).toBeNull();

    const state = f.repository.setProjectOverhead(f.owner, {
      projectId: f.project.id,
      enabled: true,
      effectiveFrom: '2026-11-15',
      reason: 'Insurance and tools',
    });
    expect(state).toMatchObject({ enabled: true, effectiveFrom: '2026-11-15' });

    const after = eur(f);
    // Profit never changes meaning; only the 20th (10 h x 5.00 EUR) carries overhead.
    expect(after.profitMinor).toBe(before.profitMinor);
    expect(after.costMinor).toBe(before.costMinor);
    expect(after.overheadMinor).toBe('5000');
    expect(after.profitAfterOverheadMinor).toBe((BigInt(before.profitMinor) - 5000n).toString());

    const audit = f.sqlite
      .prepare(
        `SELECT details_json FROM audit_event WHERE action='project_commercial_policy.create'
          ORDER BY rowid DESC LIMIT 1`,
      )
      .get() as { details_json: string };
    expect(JSON.parse(audit.details_json)).toMatchObject({
      change: 'overhead_enabled',
      before: { overheadEnabled: false },
      after: { overheadEnabled: true },
      reason: 'Insurance and tools',
      actorRole: 'owner_admin',
      effectiveFrom: '2026-11-15',
    });

    // Every other rule of the tail is copied unchanged.
    const [old, next] = f.sqlite
      .prepare(
        `SELECT weekly_overtime_threshold_minutes w,week_start_day d,double_time_weekdays x,
                client_overtime_method m,travel_client_billable t,overhead_enabled o
           FROM project_commercial_policy WHERE project_id=? ORDER BY version`,
      )
      .all(f.project.id) as Array<Record<string, unknown>>;
    expect({ ...next, o: undefined }).toEqual({ ...old, o: undefined });
    expect(old!.o).toBeNull();
    expect(next!.o).toBe(1);
  });

  it('keeps the switch when another form saves a new policy', () => {
    const f = setup();
    f.repository.setProjectOverhead(f.finance, {
      projectId: f.project.id,
      enabled: true,
      effectiveFrom: '2026-10-01',
      reason: 'Overhead',
    });
    f.repository.createProjectCommercialPolicy(f.owner, {
      projectId: f.project.id,
      effectiveFrom: '2026-11-01',
      overtimeEnabled: false,
      overtimeThresholdMinutes: null,
      travelClientBillable: true,
      customerSignoffRequired: false,
    });
    expect(f.repository.projectOverheadState(f.owner, f.project.id)).toMatchObject({
      enabled: true,
      effectiveFrom: '2026-11-01',
    });
  });

  it('refuses a missing reason, a date before the tail, the same state and other roles', () => {
    const f = setup();
    const input = { projectId: f.project.id, enabled: true, effectiveFrom: '2026-11-15', reason: 'x' };
    expect(() => f.repository.setProjectOverhead(f.owner, { ...input, reason: '  ' })).toThrow(/why/);
    expect(() =>
      f.repository.setProjectOverhead(f.owner, { ...input, effectiveFrom: '2026-07-01' }),
    ).toThrow(ConflictError);
    expect(() => f.repository.setProjectOverhead(f.owner, { ...input, enabled: false })).toThrow(
      /already off/,
    );
    expect(() => f.repository.setProjectOverhead(f.manager, input)).toThrow();
    expect(() => f.repository.setProjectOverhead(f.worker, input)).toThrow();
    expect(
      f.sqlite.prepare('SELECT COUNT(*) n FROM project_commercial_policy WHERE project_id=?').get(f.project.id),
    ).toEqual({ n: 1 });
  });

  it('answers the R4 schema message while the database update is missing', () => {
    const f = setup({ r4Schema: false });
    expect(f.repository.projectOverheadState(f.owner, f.project.id).available).toBe(false);
    expect(() =>
      f.repository.setProjectOverhead(f.owner, {
        projectId: f.project.id,
        enabled: true,
        effectiveFrom: '2026-11-15',
        reason: 'x',
      }),
    ).toThrow(R4_SCHEMA_MISSING_MESSAGE);
  });

  it('does not create a first policy (that would end the legacy time rules)', () => {
    const f = setup({ r4Schema: true, weeklyRules: false });
    expect(f.repository.projectOverheadState(f.owner, f.project.id)).toMatchObject({ hasPolicy: false });
    expect(() =>
      f.repository.setProjectOverhead(f.owner, {
        projectId: f.project.id,
        enabled: true,
        effectiveFrom: '2026-11-15',
        reason: 'x',
      }),
    ).toThrow(/no time rules/);
  });
});
