import { durationMinutes } from './ui/time-entry-clock';
import {
  DAY_MAX_MINUTES,
  DAY_WARN_MINUTES,
  hoursAndMinutesText,
  parseHoursText,
} from './sections/time-hours';
import { weekStartForDate } from './sections/time-entry-actions';

/**
 * T70: per-person hours in the supplier "Record team hours" form accept
 * 7.5, 7,5 or 7:30 — more than 0 and at most 24 hours. The browser marks the
 * exact input that fails instead of a generic batch error.
 */
export function validSupplierPersonHours(text: string): boolean {
  const minutes = durationMinutes(text);
  return minutes !== null && minutes > 0 && minutes <= 1440;
}

/**
 * A3: the live "= 9 h 50 min" confirmation under a supplier hours field, the
 * same rule as the Time screen's One day field: shown for any valid value that
 * is not a whole or half hour ("9.83", "7:20"), empty otherwise.
 * TODO(merge): switch to the shared hours input component once it lands.
 */
export function supplierHoursHint(text: string): string {
  const minutes = parseHoursText(text);
  return typeof minutes === 'number' && minutes % 30 !== 0
    ? `= ${hoursAndMinutesText(minutes)}`
    : '';
}

type CountedRow = {
  workerId?: unknown;
  workDate?: unknown;
  minutes?: unknown;
  state?: unknown;
  isSuperseded?: unknown;
};

/** Hours that count toward a person's day and the report total (same rule as the repository). */
export function countsTowardDay(row: CountedRow): boolean {
  return !['rejected', 'void'].includes(String(row.state ?? '')) && !Number(row.isSuperseded ?? 0);
}

const dayKey = (workerId: unknown, workDate: unknown) => `${String(workerId)}|${String(workDate)}`;

/** Minutes already recorded per technician and day ("workerId|YYYY-MM-DD" → minutes). */
export function supplierDayMinutes(rows: readonly CountedRow[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const row of rows) {
    if (!countsTowardDay(row) || !row.workerId || !row.workDate) continue;
    const key = dayKey(row.workerId, row.workDate);
    totals[key] = (totals[key] ?? 0) + Number(row.minutes ?? 0);
  }
  return totals;
}

export function supplierRecordedMinutes(
  dayMinutes: Readonly<Record<string, number>>,
  workerId: string,
  workDate: string,
): number {
  return dayMinutes[dayKey(workerId, workDate)] ?? 0;
}

export type SupplierDayCheck = { workerId: string; minutes: number };

/**
 * B1: day totals per person, like TimeSection: above 12 h asks "Are you
 * sure?", above 24 h blocks. `additions` are the minutes about to be saved;
 * the repository re-checks the 24 h limit across all projects on save.
 */
export function supplierDayChecks(
  dayMinutes: Readonly<Record<string, number>>,
  workDate: string,
  additions: readonly { workerId: string; minutes: number | null | undefined }[],
): { warn: SupplierDayCheck[]; block: SupplierDayCheck[] } {
  const warn: SupplierDayCheck[] = [];
  const block: SupplierDayCheck[] = [];
  for (const { workerId, minutes } of additions) {
    if (typeof minutes !== 'number' || minutes <= 0) continue;
    const total = supplierRecordedMinutes(dayMinutes, workerId, workDate) + minutes;
    if (total > DAY_MAX_MINUTES) block.push({ workerId, minutes: total });
    else if (total > DAY_WARN_MINUTES) warn.push({ workerId, minutes: total });
  }
  return { warn, block };
}

/** One day total check for a single edited entry (its own minutes already excluded). */
export function supplierDayLevel(otherMinutes: number, minutes: number | null | undefined) {
  if (typeof minutes !== 'number' || minutes <= 0)
    return { level: 'ok' as const, total: otherMinutes };
  const total = otherMinutes + minutes;
  return {
    level:
      total > DAY_MAX_MINUTES
        ? ('block' as const)
        : total > DAY_WARN_MINUTES
          ? ('warn' as const)
          : ('ok' as const),
    total,
  };
}

export type SupplierWeekTotal = {
  workerId: string;
  workerName: string;
  weekStart: string;
  minutes: number;
  count: number;
};

/**
 * A6: per person-week totals, like the approval queue's groups. Rows that do
 * not count (rejected, superseded) are left out, as in the report total.
 */
export function supplierWeekTotals(
  rows: readonly (CountedRow & { workerName?: unknown })[],
): SupplierWeekTotal[] {
  const groups = new Map<string, SupplierWeekTotal>();
  for (const row of rows) {
    if (!countsTowardDay(row)) continue;
    const weekStart = weekStartForDate(String(row.workDate ?? ''));
    if (!weekStart) continue;
    const workerId = String(row.workerId ?? row.workerName ?? '');
    const key = `${weekStart}|${workerId}`;
    const group = groups.get(key) ?? {
      workerId,
      workerName: String(row.workerName ?? ''),
      weekStart,
      minutes: 0,
      count: 0,
    };
    group.minutes += Number(row.minutes ?? 0);
    group.count += 1;
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) => a.weekStart.localeCompare(b.weekStart) || a.workerName.localeCompare(b.workerName),
  );
}

/** ISO date `days` away from `iso` (UTC calendar arithmetic). */
export function shiftIsoDate(iso: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(iso)) return '';
  const date = new Date(`${iso}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return '';
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * B2: "Copy last week" for Record team hours. For the chosen date it takes the
 * hours each technician on the team had on the same weekday one week earlier
 * and fills ONLY empty places: a technician who already has hours recorded on
 * the chosen date is skipped, and a typed hours field is never overwritten.
 * Nothing is saved or sent; the coordinator still checks and saves.
 */
export function supplierCopyLastWeek(input: {
  dayMinutes: Readonly<Record<string, number>>;
  workDate: string;
  eligibleIds: readonly string[];
  selectedIds: readonly string[];
  workerHours: Readonly<Record<string, string>>;
  hoursText: (minutes: number) => string;
  limit?: number;
}): {
  sourceDate: string;
  selectedIds: string[];
  workerHours: Record<string, string>;
  filled: string[];
} {
  const sourceDate = shiftIsoDate(input.workDate, -7);
  const selected = [...input.selectedIds];
  const workerHours = { ...input.workerHours };
  const filled: string[] = [];
  const limit = input.limit ?? 100;
  if (!sourceDate) return { sourceDate, selectedIds: selected, workerHours, filled };
  for (const workerId of input.eligibleIds) {
    const previous = supplierRecordedMinutes(input.dayMinutes, workerId, sourceDate);
    if (previous <= 0 || previous > DAY_MAX_MINUTES) continue;
    if (supplierRecordedMinutes(input.dayMinutes, workerId, input.workDate) > 0) continue;
    if (String(workerHours[workerId] ?? '').trim()) continue;
    if (!selected.includes(workerId)) {
      if (selected.length >= limit) continue;
      selected.push(workerId);
    }
    workerHours[workerId] = input.hoursText(previous);
    filled.push(workerId);
  }
  return { sourceDate, selectedIds: selected, workerHours, filled };
}
