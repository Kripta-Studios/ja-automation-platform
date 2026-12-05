import { datedPolicyTable } from './policy-dates.ts';
/**
 * "Project week" (owner call 2026-12-04, items 17 and 27): the week that contains a date for one
 * project, using the week start day of that project's overtime rules in force on that date
 * (`project_commercial_policy.week_start_day`, 0 = Sunday .. 6 = Saturday). Without a policy
 * the week starts on Monday, as before. The same week the weekly overtime engine counts.
 *
 * Minutes only. Nothing here reads or produces money.
 */
import type { DatabaseSync } from 'node:sqlite';
import { weekStartOf } from './weekly-overtime.ts';

export const DEFAULT_WEEK_START_DAY = 1;

const DAY_MS = 86_400_000;

export type ProjectWeek = Readonly<{ weekStart: string; weekEnd: string; weekStartDay: number }>;

const validDay = (value: unknown): number =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 6
    ? Number(value)
    : DEFAULT_WEEK_START_DAY;

/** The week (start, end) that contains `date` for weeks starting on `weekStartDay`. */
export function projectWeekOf(date: string, weekStartDay: number = DEFAULT_WEEK_START_DAY): ProjectWeek {
  const day = validDay(weekStartDay);
  const weekStart = weekStartOf(date, day);
  const weekEnd = new Date(Date.parse(`${weekStart}T00:00:00.000Z`) + 6 * DAY_MS)
    .toISOString()
    .slice(0, 10);
  return { weekStart, weekEnd, weekStartDay: day };
}

/** Week start day of the project's commercial policy in force on `date` (Monday without one). */
export function projectWeekStartDay(sqlite: DatabaseSync, projectId: string, date: string): number {
  const row = sqlite
    .prepare(
      `SELECT week_start_day FROM ${datedPolicyTable(sqlite)}
        WHERE project_id=? AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?)
        ORDER BY effective_from DESC,version DESC,id DESC LIMIT 1`,
    )
    .get(projectId, date, date) as { week_start_day: number | null } | undefined;
  return validDay(row?.week_start_day);
}

/** The project week that contains `date` for `projectId`. */
export function projectWeekFor(sqlite: DatabaseSync, projectId: string, date: string): ProjectWeek {
  return projectWeekOf(date, projectWeekStartDay(sqlite, projectId, date));
}

/** Per-call cache of project week start days (`projectId|date` → day). */
export function projectWeekStartDayLookup(sqlite: DatabaseSync) {
  const cache = new Map<string, number>();
  return (projectId: string, date: string): number => {
    const key = `${projectId}|${date}`;
    let day = cache.get(key);
    if (day === undefined) cache.set(key, (day = projectWeekStartDay(sqlite, projectId, date)));
    return day;
  };
}
