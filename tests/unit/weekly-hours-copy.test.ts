import { describe, expect, it } from 'vitest';
import {
  showWeeklyMarker,
  weeklyHoursMarkerText,
  type WeeklyHoursCommercialMarker,
  type WeeklyHoursNeutralMarker,
} from '../../apps/portal/src/lib/portal/sections/weekly-hours-copy';

/** Weekly hours marker copy (owner call 2026-12-04, items 17/27 and answer 8). */
const commercial: WeeklyHoursCommercialMarker = {
  kind: 'commercial',
  projectId: 'p1',
  workerId: 'w1',
  weekStart: '2026-11-08',
  weekEnd: '2026-11-14',
  weeklyThresholdMinutes: 2400,
  hasWeeklyRules: true,
  totalMinutes: 59 * 60,
  countedMinutes: 46 * 60,
  regularMinutes: 40 * 60,
  overtimeMinutes: 6 * 60,
  doubleTimeMinutes: 9 * 60,
  travelMinutes: 4 * 60,
  standbyMinutes: 0,
  unapprovedEntryIds: [],
};
const neutral: WeeklyHoursNeutralMarker = {
  kind: 'neutral',
  projectId: 'p1',
  workerId: 'w1',
  weekStart: '2026-11-08',
  weekEnd: '2026-11-14',
  totalMinutes: 59 * 60,
  travelMinutes: 4 * 60,
  standbyMinutes: 0,
  unapprovedEntries: 0,
};

describe('weekly hours marker copy', () => {
  it('shows Owner/Finance/PM the Regular / OT / DT / Travel breakdown', () => {
    expect(weeklyHoursMarkerText('en', commercial)).toBe(
      'Sun 8 Nov – Sat 14 Nov: 46 h · Regular 40 · OT 6 · DT 9 · Travel 4 (not counted)',
    );
    expect(weeklyHoursMarkerText('es', { ...commercial, overtimeMinutes: 536 })).toContain('Extra 8:56');
    expect(weeklyHoursMarkerText('pt', commercial)).toContain('Viagem 4 (não conta)');
  });

  it('shows workers plain hours only, in every language', () => {
    for (const locale of ['en', 'es', 'pt'] as const) {
      const text = weeklyHoursMarkerText(locale, neutral).toLowerCase();
      expect(text).toContain('59 h');
      for (const word of ['regular', 'ot ', 'dt ', 'over', 'extra', 'normal', 'dobl', 'dobrad', 'limit', 'límite'])
        expect(text).not.toContain(word);
    }
    expect(showWeeklyMarker(neutral)).toBe(true);
    expect(showWeeklyMarker({ ...commercial, hasWeeklyRules: false, overtimeMinutes: 0, doubleTimeMinutes: 0 })).toBe(false);
  });
});
