/**
 * Project overtime rules beyond the daily limit (owner request 2026-12-03, KHS / Middle East):
 * a weekly limit per worker and premium weekdays ("double time", e.g. every Friday hour).
 *
 * Pure and exact (integer minutes only). It reclassifies the commercial slices the daily rule
 * already produced; it never changes recorded actual minutes, money, or worker pay.
 *
 * Precedence for one worker on one project, in work-date order:
 *  1. A double-time weekday: every eligible minute of that day is double time. Those minutes
 *     are not counted toward the weekly limit (the limit counts the ordinary working days).
 *  2. Otherwise the daily limit (existing rule) splits the day into regular and overtime.
 *  3. Then the weekly limit: regular minutes are counted across the week (configurable start
 *     day); the regular minutes beyond the limit become overtime. Minutes that are already
 *     overtime (daily limit, or logged as overtime) are not counted again.
 * Eligible work is regular/commissioning time and time logged as overtime; travel and standby
 * keep their own treatment.
 */

export type WeeklyOvertimeRules = Readonly<{
  /** Weekly limit in minutes (null = no weekly limit). */
  weeklyThresholdMinutes: number | null;
  /** First day of the week: 0 = Sunday .. 6 = Saturday. */
  weekStartDay: number;
  /** Bit mask of double-time weekdays (bit d = weekday d; Friday = 1 << 5). */
  doubleTimeWeekdays: number;
}>;

export type WeeklySliceCategory = 'regular' | 'overtime' | 'double_time';

export type WeeklySliceInput<T> = Readonly<{
  workerId: string;
  workDate: string;
  category: 'regular' | 'overtime';
  minutes: number;
  /** Regular/commissioning or logged-overtime work (travel/standby are not eligible). */
  eligible: boolean;
  payload: T;
}>;

export type WeeklySliceOutput<T> = Readonly<{
  category: WeeklySliceCategory;
  minutes: number;
  /** Which rule produced a premium category (null for regular / unchanged slices). */
  premiumRule: 'daily' | 'weekly' | 'double_time' | 'logged' | null;
  payload: T;
}>;

const DAY_MS = 86_400_000;

/** 0 = Sunday .. 6 = Saturday for an ISO date (calendar date, no time zone). */
export function isoWeekday(date: string): number {
  return new Date(`${date}T00:00:00.000Z`).getUTCDay();
}

/** The first date of the week that contains `date`, for weeks starting on `weekStartDay`. */
export function weekStartOf(date: string, weekStartDay: number): string {
  const day = isoWeekday(date);
  const back = (day - weekStartDay + 7) % 7;
  return new Date(Date.parse(`${date}T00:00:00.000Z`) - back * DAY_MS).toISOString().slice(0, 10);
}

/** The date `days` before `date`. */
export function isoDateMinusDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00.000Z`) - days * DAY_MS).toISOString().slice(0, 10);
}

export function isDoubleTimeDay(rules: WeeklyOvertimeRules | null, date: string): boolean {
  return Boolean(rules && rules.doubleTimeWeekdays & (1 << isoWeekday(date)));
}

export function hasWeeklyRules(rules: WeeklyOvertimeRules | null): boolean {
  return Boolean(rules && (rules.weeklyThresholdMinutes !== null || rules.doubleTimeWeekdays !== 0));
}

/**
 * Reclassify slices (already in chronological order per worker) with the weekly limit and
 * double-time weekdays. Every input minute appears exactly once in the output; a slice that
 * crosses the weekly limit is split in two (regular, then overtime) with the same payload.
 */
export function applyWeeklyOvertimeRules<T>(
  slices: readonly WeeklySliceInput<T>[],
  rulesFor: (workDate: string) => WeeklyOvertimeRules | null,
): WeeklySliceOutput<T>[] {
  const consumed = new Map<string, number>();
  const output: WeeklySliceOutput<T>[] = [];
  for (const slice of slices) {
    if (!Number.isInteger(slice.minutes) || slice.minutes < 0)
      throw new Error('Slice minutes must be a non-negative integer');
    const rules = rulesFor(slice.workDate);
    const original: WeeklySliceOutput<T> = {
      category: slice.category,
      minutes: slice.minutes,
      premiumRule: slice.category === 'overtime' ? 'daily' : null,
      payload: slice.payload,
    };
    if (!slice.eligible || !rules || !hasWeeklyRules(rules)) {
      output.push(original);
      continue;
    }
    if (isDoubleTimeDay(rules, slice.workDate)) {
      output.push({ category: 'double_time', minutes: slice.minutes, premiumRule: 'double_time', payload: slice.payload });
      continue;
    }
    if (slice.category !== 'regular' || rules.weeklyThresholdMinutes === null) {
      output.push(original);
      continue;
    }
    const key = `${slice.workerId}\u0000${weekStartOf(slice.workDate, rules.weekStartDay)}`;
    const used = consumed.get(key) ?? 0;
    const regular = Math.max(0, Math.min(slice.minutes, rules.weeklyThresholdMinutes - used));
    consumed.set(key, used + regular);
    if (regular > 0 || slice.minutes === 0)
      output.push({ category: 'regular', minutes: regular, premiumRule: null, payload: slice.payload });
    if (slice.minutes - regular > 0)
      output.push({
        category: 'overtime',
        minutes: slice.minutes - regular,
        premiumRule: 'weekly',
        payload: slice.payload,
      });
  }
  return output;
}
