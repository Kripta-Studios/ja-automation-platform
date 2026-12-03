import { describe, expect, it } from 'vitest';
import {
  applyWeeklyOvertimeRules,
  weekStartOf,
  type WeeklyOvertimeRules,
} from '../../packages/database/src/domains/commercial/weekly-overtime.ts';

const khs: WeeklyOvertimeRules = { weeklyThresholdMinutes: 2400, weekStartDay: 6, doubleTimeWeekdays: 1 << 5 };
const slice = (workDate: string, minutes: number, category: 'regular' | 'overtime' = 'regular', eligible = true) => ({
  workerId: 'w1',
  workDate,
  category,
  minutes,
  eligible,
  payload: `${workDate}:${category}:${minutes}`,
});

describe('weekly overtime rules', () => {
  it('finds the week start for any start day', () => {
    expect(weekStartOf('2026-08-07', 6)).toBe('2026-08-01'); // Friday → Saturday before
    expect(weekStartOf('2026-08-01', 6)).toBe('2026-08-01');
    expect(weekStartOf('2026-08-07', 1)).toBe('2026-08-03'); // Monday weeks
    expect(weekStartOf('2026-08-02', 0)).toBe('2026-08-02'); // Sunday weeks
  });

  it('splits at the weekly limit, prices Friday as double time and never counts it toward 40', () => {
    const out = applyWeeklyOvertimeRules(
      [
        slice('2026-08-01', 540),
        slice('2026-08-02', 540),
        slice('2026-08-03', 540),
        slice('2026-08-04', 540),
        slice('2026-08-05', 540),
        slice('2026-08-07', 300),
        slice('2026-08-08', 60), // next week starts again at 0
      ],
      () => khs,
    );
    expect(out.map((item) => [item.payload.slice(0, 10), item.category, item.minutes])).toEqual([
      ['2026-08-01', 'regular', 540],
      ['2026-08-02', 'regular', 540],
      ['2026-08-03', 'regular', 540],
      ['2026-08-04', 'regular', 540],
      ['2026-08-05', 'regular', 240],
      ['2026-08-05', 'overtime', 300],
      ['2026-08-07', 'double_time', 300],
      ['2026-08-08', 'regular', 60],
    ]);
    expect(out.reduce((sum, item) => sum + item.minutes, 0)).toBe(540 * 5 + 300 + 60);
  });

  it('does not count daily or logged overtime again, and leaves travel alone', () => {
    const out = applyWeeklyOvertimeRules(
      [
        slice('2026-08-01', 2400),
        slice('2026-08-02', 120, 'overtime'),
        slice('2026-08-02', 60, 'regular', false),
        slice('2026-08-03', 30),
        slice('2026-08-07', 45, 'overtime'),
      ],
      () => khs,
    );
    expect(out.map((item) => [item.category, item.minutes])).toEqual([
      ['regular', 2400],
      ['overtime', 120],
      ['regular', 60],
      ['overtime', 30],
      ['double_time', 45],
    ]);
  });

  it('changes nothing without weekly rules', () => {
    const input = [slice('2026-08-07', 600), slice('2026-08-07', 60, 'overtime')];
    expect(applyWeeklyOvertimeRules(input, () => null).map((item) => [item.category, item.minutes])).toEqual([
      ['regular', 600],
      ['overtime', 60],
    ]);
  });
});
