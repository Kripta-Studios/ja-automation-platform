import { afterEach, describe, expect, it } from 'vitest';
import { AssignmentExtrasRepository, ValidationError } from '@ja/database';
import { groupInvoiceLinesByWorker } from '../../packages/invoice-templates/src/index.ts';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * Project overtime rules (owner request 2026-12-03, KHS / Middle East): hours above 40 per
 * worker and week are overtime, every Friday hour is double time, the client pays the
 * premiums and the worker is paid flat.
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
    owner: stepUpB5Principal(base.sqlite, base.owner, 'overtime-rules'),
    finance: stepUpB5Principal(base.sqlite, base.finance, 'overtime-rules'),
    worker: stepUpB5Principal(base.sqlite, base.worker, 'overtime-rules'),
  };
  // Like KHS in production: the rate card bills overtime at 1.0 × the regular rate.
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
  f.v3.createInternalCostRule(f.finance, {
    workerId: f.worker.userId,
    projectId: f.project.id,
    currency: 'EUR',
    hourlyRateMinor: 1500n,
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-07-01',
  });
  // The worker's own pay rule pays overtime double: flat pay must still not pick up the
  // client premiums (only time logged or derived daily as overtime uses this method).
  f.v3.createCompensationRule(f.finance, {
    workerId: f.worker.userId,
    projectId: f.project.id,
    currency: 'EUR',
    ruleType: 'Hourly',
    rateMinor: 3000n,
    overtimeMethod: 'BASE_RATE_MULTIPLIER',
    overtimeMultiplierBps: 20_000,
    travelMethod: 'BASE',
    effectiveFrom: '2026-07-01',
  });
  const entity = f.repository.createLegalEntity(f.owner, {
    code: 'OTR',
    legalName: 'Overtime rules issuer',
    currency: 'EUR',
    billingAddress: 'Test address',
    companyIdentifiers: 'OTR-1',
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
  const time = (date: string, minutes: number, category = 'regular') => {
    const row = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: date,
      category,
      minutes,
      summary: `Work ${date}`,
    });
    f.repository.submitTime(f.worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(f.finance, row.id, true);
    return row.id;
  };
  const policy = (
    effectiveFrom: string,
    extra: Partial<Parameters<typeof f.repository.createProjectCommercialPolicy>[1]> = {},
  ) =>
    f.repository.createProjectCommercialPolicy(f.owner, {
      projectId: f.project.id,
      effectiveFrom,
      overtimeEnabled: false,
      overtimeThresholdMinutes: null,
      travelClientBillable: true,
      customerSignoffRequired: false,
      ...extra,
    });
  const khs = (effectiveFrom: string) =>
    policy(effectiveFrom, {
      weeklyThresholdMinutes: 40 * 60,
      weekStartDay: SATURDAY,
      doubleTimeWeekdays: [FRIDAY],
      doubleTimeMultiplierBps: 20_000,
      clientOvertimeMethod: 'multiplier',
      clientOvertimeMultiplierBps: 15_000,
    });
  const dryRun = (start: string, end: string) => {
    const result = f.repository.invoiceDraftDryRun(f.finance, rule.id, start, end);
    if (!result.ok) throw new Error(`Dry run blocked: ${JSON.stringify(result.reasons)}`);
    return result;
  };
  const byCategory = (lines: ReadonlyArray<{ sourceType: string; snapshotJson: string | null; quantityNumerator: number; quantityDenominator: number; subtotalMinor: string; unitPriceMinor: string }>) => {
    const totals: Record<string, { minutes: number; amount: bigint; prices: Set<string> }> = {};
    for (const line of lines.filter((candidate) => candidate.sourceType === 'time')) {
      const snapshot = JSON.parse(line.snapshotJson ?? '{}') as { commercialCategory: string; commercialBilledMinutes: number };
      const bucket = (totals[snapshot.commercialCategory] ??= { minutes: 0, amount: 0n, prices: new Set() });
      bucket.minutes += snapshot.commercialBilledMinutes;
      bucket.amount += BigInt(line.subtotalMinor);
      bucket.prices.add(line.unitPriceMinor);
    }
    return Object.fromEntries(
      Object.entries(totals).map(([key, value]) => [
        key,
        { hours: value.minutes / 60, amountMinor: value.amount.toString(), prices: [...value.prices] },
      ]),
    );
  };
  /** A Saturday–Friday week of 50 h: 9 h Sat–Wed, nothing Thursday, 5 h on Friday. */
  const fiftyHourWeek = (saturday = '2026-08-01') => {
    const start = Date.parse(`${saturday}T00:00:00Z`);
    const day = (offset: number) => new Date(start + offset * 86_400_000).toISOString().slice(0, 10);
    for (let offset = 0; offset < 5; offset += 1) time(day(offset), 9 * 60);
    time(day(6), 5 * 60);
    return { start: saturday, end: day(6) };
  };
  const member = f.sqlite
    .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
    .get(f.project.id, f.worker.userId) as { id: string };
  return { ...f, rule, time, policy, khs, dryRun, byCategory, fiftyHourWeek, member: member.id };
}

describe('project overtime rules (weekly limit, double-time weekday)', () => {
  it('bills a 50 h week with a Friday as 40 regular, 5 overtime and 5 double time, exactly', () => {
    const f = setup();
    f.khs('2026-07-01');
    const week = f.fiftyHourWeek();
    const result = f.dryRun(week.start, week.end);
    expect(f.byCategory(result.lines)).toEqual({
      regular: { hours: 40, amountMinor: '240000', prices: ['6000'] },
      // Client overtime price of the Overtime card: 60.00 × 1.5 = 90.00 (the rate card says 1.0).
      overtime: { hours: 5, amountMinor: '45000', prices: ['9000'] },
      // Friday: 60.00 × 2.0 = 120.00.
      double_time: { hours: 5, amountMinor: '60000', prices: ['12000'] },
    });
    expect(result.totals.subtotalMinor).toBe('345000');
    // The fifth day crosses the limit: 4 h regular + 5 h overtime on Wednesday.
    const wednesday = result.lines.filter((line) => line.description.startsWith('2026-08-05'));
    expect(wednesday.map((line) => [line.quantityNumerator, line.unitPriceMinor])).toEqual([
      [240, '6000'],
      [300, '9000'],
    ]);
    expect(result.lines.find((line) => line.description.startsWith('2026-08-07'))?.description).toContain(
      ' · DT Hours · ',
    );
  });

  it('prints overtime and double time as separate translated rows per worker', () => {
    const f = setup();
    f.khs('2026-07-01');
    const week = f.fiftyHourWeek();
    const lines = f.dryRun(week.start, week.end).lines.map((line) => ({
      source_type: line.sourceType,
      source_id: line.sourceId,
      description: line.description,
      quantity_numerator: line.quantityNumerator,
      quantity_denominator: line.quantityDenominator,
      unit_price_minor: line.unitPriceMinor,
      subtotal_minor: line.subtotalMinor,
      snapshot_json: line.snapshotJson,
    }));
    const grouped = groupInvoiceLinesByWorker(lines, 'en');
    expect(grouped).toHaveLength(3);
    expect(grouped.map((row) => [row.unit_price_minor, row.subtotal_minor])).toEqual([
      ['6000', '240000'],
      ['9000', '45000'],
      ['12000', '60000'],
    ]);
    expect(String(grouped[0]!.description)).toContain('Regular Hours');
    expect(String(grouped[1]!.description)).toContain('OT Hours');
    expect(String(grouped[2]!.description)).toContain('DT Hours');
  });

  it('keeps worker pay flat: the client premiums never reach the worker', () => {
    const f = setup();
    const week = f.fiftyHourWeek();
    const before = f.v3.workerPay(f.worker, week.start, week.end).estimatedApprovedMinor;
    f.khs('2026-07-01');
    const after = f.v3.workerPay(f.worker, week.start, week.end).estimatedApprovedMinor;
    // 50 h × 30.00, with and without the project rules.
    expect(before).toBe('150000');
    expect(after).toBe('150000');
    expect(f.v3.projectFinance(f.finance, f.project.id, week.start, week.end)).toMatchObject({
      workerCompensationMinor: '150000',
    });
    // Paying workers a multiplier from the project rules is refused, not stored silently.
    expect(() => f.policy('2026-09-01', { workerOvertimePay: 'multiplier', workerOvertimeMultiplierBps: 15_000 })).toThrow(
      ValidationError,
    );
  });

  it("lets a person's Extras overtime price win over the project rule (double time stays the project's)", () => {
    const f = setup();
    f.khs('2026-07-01');
    new AssignmentExtrasRepository(f.sqlite).set(f.owner, {
      projectMemberId: f.member,
      expectedVersion: 0,
      overtimeClient: { method: 'rate', value: '10000' },
    });
    const week = f.fiftyHourWeek();
    expect(f.byCategory(f.dryRun(week.start, week.end).lines)).toEqual({
      regular: { hours: 40, amountMinor: '240000', prices: ['6000'] },
      overtime: { hours: 5, amountMinor: '50000', prices: ['10000'] },
      double_time: { hours: 5, amountMinor: '60000', prices: ['12000'] },
    });
  });

  it('applies the rules only from their effective date, and the week before the period counts', () => {
    const f = setup();
    f.policy('2026-07-01');
    f.khs('2026-08-08');
    f.time('2026-08-07', 5 * 60); // Friday before the rules: regular.
    f.time('2026-08-14', 5 * 60); // Friday with the rules: double time.
    const result = f.dryRun('2026-08-01', '2026-08-31');
    expect(f.byCategory(result.lines)).toEqual({
      regular: { hours: 5, amountMinor: '30000', prices: ['6000'] },
      double_time: { hours: 5, amountMinor: '60000', prices: ['12000'] },
    });
    // A period that starts mid-week still counts the earlier days of that week.
    const g = setup();
    g.khs('2026-07-01');
    g.fiftyHourWeek();
    expect(g.byCategory(g.dryRun('2026-08-05', '2026-08-07').lines)).toEqual({
      regular: { hours: 4, amountMinor: '24000', prices: ['6000'] },
      overtime: { hours: 5, amountMinor: '45000', prices: ['9000'] },
      double_time: { hours: 5, amountMinor: '60000', prices: ['12000'] },
    });
  });

  it('carries the overtime rules over when the older commercial-policy form saves a successor', () => {
    const f = setup();
    f.khs('2026-07-01');
    const successor = f.policy('2026-07-15', { overtimeEnabled: true, overtimeThresholdMinutes: 600 });
    expect(successor).toMatchObject({
      overtimeThresholdMinutes: 600,
      weeklyThresholdMinutes: 2400,
      weekStartDay: SATURDAY,
      doubleTimeWeekdays: [FRIDAY],
      doubleTimeMultiplierBps: 20_000,
      clientOvertimeMethod: 'multiplier',
      clientOvertimeMultiplierBps: 15_000,
      workerOvertimePay: 'flat',
    });
    const audit = f.sqlite
      .prepare("SELECT details_json FROM audit_event WHERE action='project_commercial_policy.create' AND entity_id=?")
      .get(successor.id) as { details_json: string };
    expect(JSON.parse(audit.details_json)).toMatchObject({ weeklyOvertimeThresholdMinutes: 2400, doubleTimeWeekdays: [FRIDAY] });
  });

  it('warns "Overtime rate missing" for double time without a regular rate instead of billing $0', () => {
    const f = setup();
    f.khs('2026-07-01');
    // A second worker has no client rate at all.
    f.time('2026-08-07', 60);
    const other = f.sqlite
      .prepare("SELECT id FROM time_entry WHERE work_date='2026-08-07'")
      .get() as { id: string };
    f.sqlite.prepare('DELETE FROM client_labor_rate').run();
    const result = f.repository.invoiceDraftDryRun(f.finance, f.rule.id, '2026-08-01', '2026-08-07');
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.reasons).toContainEqual(
        expect.objectContaining({ code: 'missing_overtime_client_rate', sourceId: other.id }),
      );
  });
});

describe('split into overtime', () => {
  it('replaces an approved entry with 8 h work + 2.5 h overtime in one audited action (Owner)', () => {
    const f = setup();
    const id = f.time('2026-08-03', 630);
    const version = (f.sqlite.prepare('SELECT version FROM time_entry WHERE id=?').get(id) as { version: number }).version;
    const result = f.repository.splitTimeIntoOvertime(f.owner, {
      timeEntryId: id,
      version,
      overtimeMinutes: 150,
      reason: 'Client agreed 2.5 h overtime',
      requestKey: 'split-test-0001',
    });
    expect(result).toMatchObject({ regularMinutes: 480, overtimeMinutes: 150, state: 'approved', replayed: false });
    const rows = f.sqlite
      .prepare(
        "SELECT id,category,minutes,approval_state,billability_state FROM time_entry WHERE work_date='2026-08-03' ORDER BY minutes DESC",
      )
      .all();
    expect(rows).toEqual([
      { id, category: 'regular', minutes: 630, approval_state: 'approved', billability_state: 'billable' },
      { id: result.regularEntryId, category: 'regular', minutes: 480, approval_state: 'approved', billability_state: 'billable' },
      { id: result.overtimeEntryId, category: 'overtime', minutes: 150, approval_state: 'approved', billability_state: 'billable' },
    ]);
    // The correction link replaces the original on invoices; overtime is priced as overtime.
    expect(
      f.sqlite.prepare("SELECT original_id,correction_id FROM record_correction_link WHERE record_type='time_entry'").all(),
    ).toEqual([{ original_id: id, correction_id: result.regularEntryId }]);
    expect(f.byCategory(f.dryRun('2026-08-01', '2026-08-07').lines)).toEqual({
      regular: { hours: 8, amountMinor: '48000', prices: ['6000'] },
      overtime: { hours: 2.5, amountMinor: '15000', prices: ['6000'] },
    });
    const audit = f.sqlite
      .prepare("SELECT actor_id,details_json FROM audit_event WHERE action='time.split_overtime' AND entity_id=?")
      .all(id) as Array<{ actor_id: string; details_json: string }>;
    expect(audit).toHaveLength(1);
    expect(JSON.parse(audit[0]!.details_json)).toMatchObject({
      fromMinutes: 630,
      regularMinutes: 480,
      overtimeMinutes: 150,
      regularEntryId: result.regularEntryId,
      overtimeEntryId: result.overtimeEntryId,
      reason: 'Client agreed 2.5 h overtime',
      requestKey: 'split-test-0001',
    });
    // The same request replays; a second split of the replaced entry is refused.
    expect(
      f.repository.splitTimeIntoOvertime(f.owner, {
        timeEntryId: id,
        version,
        overtimeMinutes: 150,
        reason: 'Client agreed 2.5 h overtime',
        requestKey: 'split-test-0001',
      }),
    ).toMatchObject({ replayed: true, overtimeEntryId: result.overtimeEntryId });
    expect(() =>
      f.repository.splitTimeIntoOvertime(f.owner, {
        timeEntryId: id,
        version,
        overtimeMinutes: 60,
        reason: 'Again',
        requestKey: 'split-test-0002',
      }),
    ).toThrow();
  });

  it('splits a timed draft in place and keeps the clock (Finance), refuses workers', () => {
    const f = setup();
    const row = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: '2026-08-04',
      category: 'regular',
      minutes: 630,
      startTime: '07:00',
      endTime: '18:00',
      breakMinutes: 30,
      summary: 'Long day',
    });
    expect(() =>
      f.repository.splitTimeIntoOvertime(f.worker, {
        timeEntryId: row.id,
        version: row.version,
        overtimeMinutes: 150,
        reason: 'No',
        requestKey: 'split-test-0003',
      }),
    ).toThrow('Owner or Finance required');
    const result = f.repository.splitTimeIntoOvertime(f.finance, {
      timeEntryId: row.id,
      version: row.version,
      overtimeMinutes: 150,
      reason: 'Split before submitting',
      requestKey: 'split-test-0004',
    });
    expect(result).toMatchObject({ regularEntryId: row.id, state: 'draft' });
    expect(
      f.sqlite
        .prepare(
          "SELECT category,minutes,start_time,end_time,break_minutes,approval_state FROM time_entry WHERE work_date='2026-08-04' ORDER BY start_time",
        )
        .all(),
    ).toEqual([
      { category: 'regular', minutes: 480, start_time: '07:00', end_time: '15:30', break_minutes: 30, approval_state: 'draft' },
      { category: 'overtime', minutes: 150, start_time: '15:30', end_time: '18:00', break_minutes: 0, approval_state: 'draft' },
    ]);
  });

  it('leaves a Finance split of approved hours waiting for the operational approval', () => {
    const f = setup();
    const id = f.time('2026-08-05', 600);
    const version = (f.sqlite.prepare('SELECT version FROM time_entry WHERE id=?').get(id) as { version: number }).version;
    const result = f.repository.splitTimeIntoOvertime(f.finance, {
      timeEntryId: id,
      version,
      overtimeMinutes: 120,
      reason: 'Overtime agreed with the client',
      requestKey: 'split-test-0005',
    });
    expect(result.state).toBe('submitted');
    expect(
      f.sqlite.prepare('SELECT approval_state FROM time_entry WHERE id IN (?,?) ORDER BY minutes').all(
        result.overtimeEntryId,
        result.regularEntryId,
      ),
    ).toEqual([{ approval_state: 'submitted' }, { approval_state: 'submitted' }]);
  });
});
