import { expect, it } from 'vitest';
import { snapshotHourLines } from '../../apps/portal/src/lib/portal/snapshot-hour-lines';

it('reconciles a frozen 72-hour customer total using the approved and locked rows only', () => {
  const customer = Object.freeze({
    timeSummary: [
      { date: '2026-01-02', workerDisplay: 'A', approvalState: 'locked', minutes: 3000 },
      { date: '2026-01-01', workerDisplay: 'B', approvalState: 'approved', minutes: 1320 },
      { approvalState: 'submitted', minutes: 480 },
    ],
    financialSummary: {
      timeEconomics: [{ workerName: 'Private', approved: true, actualMinutes: 10000 }],
    },
  });
  const rows = snapshotHourLines(customer, 'approved', false);
  expect(rows.map((r) => [r.worker, r.minutes])).toEqual([
    ['B', 1320],
    ['A', 3000],
  ]);
  expect(rows.reduce((sum, row) => sum + row.minutes, 0)).toBe(72 * 60);
});

it('keeps internal actual, approved and billable totals distinct from top-ups and pending work', () => {
  const report = {
    financialSummary: {
      timeEconomics: [
        {
          workDate: '2026-01-01',
          workerName: 'A',
          approved: true,
          actualMinutes: 420,
          clientBillableMinutes: 360,
        },
        {
          workDate: '2026-01-02',
          workerName: 'B',
          approved: true,
          actualMinutes: 240,
          clientBillableMinutes: 0,
        },
        {
          approved: false,
          approvalState: 'submitted',
          actualMinutes: 300,
          clientBillableMinutes: 300,
        },
      ],
      dailyMinimumAdjustments: [
        { workDate: '2026-01-01', workerName: 'A', adjustmentMinutes: 120 },
      ],
    },
  };
  expect(snapshotHourLines(report, 'actual', true).map((row) => row.minutes)).toEqual([420, 240]);
  expect(snapshotHourLines(report, 'approved', true).map((row) => row.minutes)).toEqual([420, 240]);
  expect(
    snapshotHourLines(report, 'billable', true).map((row) => [row.minimum, row.minutes]),
  ).toEqual([
    [false, 360],
    [true, 120],
  ]);
  expect(
    snapshotHourLines(
      { timeSummary: [{ approvalState: 'approved', minutes: 420 }] },
      'billable',
      true,
    ),
  ).toEqual([]);
});
