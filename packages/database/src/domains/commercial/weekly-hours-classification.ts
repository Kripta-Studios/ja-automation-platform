/**
 * Read-only weekly classification of hours (owner call 2026-12-04, items 17 and 27): per project,
 * worker and project week, how many minutes are regular, overtime, double time, travel and
 * standby, and which entries are not approved yet.
 *
 * It aggregates the SAME commercial slices the invoice prices (repository `billingTimeSlices`,
 * which applies the daily limit and then `applyWeeklyOvertimeRules`), so the weekly figures and
 * the invoice can never disagree. Minutes only: no rates, prices or amounts.
 *
 * Travel and standby keep their own bucket and never count toward the weekly limit.
 */
import { hasWeeklyRules, type WeeklyOvertimeRules } from './weekly-overtime.ts';

export type WeeklyClassificationSlice = Readonly<{
  row: Readonly<{
    id: string;
    worker_id: string;
    work_date: string;
    category: string;
    activity_summary: string;
    approval_state: string;
  }>;
  category: 'regular' | 'overtime' | 'double_time';
  minutes: number;
}>;

export type WeeklyEntry = {
  id: string;
  workDate: string;
  category: string;
  summary: string;
  approvalState: string;
  totalMinutes: number;
};

export type WeeklyCommercialEntry = WeeklyEntry & {
  regularMinutes: number;
  overtimeMinutes: number;
  doubleTimeMinutes: number;
  travelMinutes: number;
  standbyMinutes: number;
};

/** Full (commercial) weekly classification: Owner, Finance, PM, Auditor. Minutes only. */
export type WeeklyHoursClassification = {
  kind: 'commercial';
  projectId: string;
  workerId: string;
  weekStart: string;
  weekEnd: string;
  weekStartDay: number;
  weeklyThresholdMinutes: number | null;
  /** Bit mask of double-time weekdays (bit d = weekday d). */
  doubleTimeWeekdays: number;
  hasWeeklyRules: boolean;
  /** Every recorded minute of the week (all categories). */
  totalMinutes: number;
  /** Regular + overtime: the minutes the weekly limit looks at (travel/standby/double time apart). */
  countedMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  doubleTimeMinutes: number;
  travelMinutes: number;
  standbyMinutes: number;
  unapprovedEntryIds: string[];
  unapprovedMinutes: number;
  entries: WeeklyCommercialEntry[];
};

/**
 * Worker / crew projection (owner decision 2026-12-04, answer 8): workers and crew leaders do
 * not see overtime at all. Plain hours of their own week only, with the travel and standby they
 * logged themselves; no limit, no overtime, no double time, nothing derived from the rules.
 */
export type WeeklyHoursNeutral = {
  kind: 'neutral';
  projectId: string;
  workerId: string;
  weekStart: string;
  weekEnd: string;
  totalMinutes: number;
  travelMinutes: number;
  standbyMinutes: number;
  unapprovedEntries: number;
  entries: WeeklyEntry[];
};

export type WeeklyHoursMarker = WeeklyHoursClassification | WeeklyHoursNeutral;

const APPROVED = new Set(['approved', 'locked']);

/** Aggregate the invoice slices of one project week into one classification per worker. */
export function classifyWeeklySlices(
  slices: readonly WeeklyClassificationSlice[],
  week: Readonly<{ projectId: string; weekStart: string; weekEnd: string; weekStartDay: number }>,
  rules: WeeklyOvertimeRules | null,
  workerIds?: ReadonlySet<string>,
): WeeklyHoursClassification[] {
  const byWorker = new Map<
    string,
    WeeklyHoursClassification & { byEntry: Map<string, WeeklyCommercialEntry> }
  >();
  for (const slice of slices) {
    const { row } = slice;
    if (row.work_date < week.weekStart || row.work_date > week.weekEnd) continue;
    if (workerIds && !workerIds.has(row.worker_id)) continue;
    let item = byWorker.get(row.worker_id);
    if (!item) {
      item = {
        kind: 'commercial',
        projectId: week.projectId,
        workerId: row.worker_id,
        weekStart: week.weekStart,
        weekEnd: week.weekEnd,
        weekStartDay: week.weekStartDay,
        weeklyThresholdMinutes: rules?.weeklyThresholdMinutes ?? null,
        doubleTimeWeekdays: rules?.doubleTimeWeekdays ?? 0,
        hasWeeklyRules: hasWeeklyRules(rules),
        totalMinutes: 0,
        countedMinutes: 0,
        regularMinutes: 0,
        overtimeMinutes: 0,
        doubleTimeMinutes: 0,
        travelMinutes: 0,
        standbyMinutes: 0,
        unapprovedEntryIds: [],
        unapprovedMinutes: 0,
        entries: [],
        byEntry: new Map(),
      };
      byWorker.set(row.worker_id, item);
    }
    let entry = item.byEntry.get(row.id);
    if (!entry) {
      entry = {
        id: row.id,
        workDate: row.work_date,
        category: row.category,
        summary: row.activity_summary,
        approvalState: row.approval_state,
        totalMinutes: 0,
        regularMinutes: 0,
        overtimeMinutes: 0,
        doubleTimeMinutes: 0,
        travelMinutes: 0,
        standbyMinutes: 0,
      };
      item.entries.push(entry);
      item.byEntry.set(row.id, entry);
      if (!APPROVED.has(row.approval_state)) item.unapprovedEntryIds.push(row.id);
    }
    const bucket =
      row.category === 'travel'
        ? 'travelMinutes'
        : row.category === 'standby'
          ? 'standbyMinutes'
          : slice.category === 'double_time'
            ? 'doubleTimeMinutes'
            : slice.category === 'overtime'
              ? 'overtimeMinutes'
              : 'regularMinutes';
    item.totalMinutes += slice.minutes;
    entry.totalMinutes += slice.minutes;
    item[bucket] += slice.minutes;
    entry[bucket] += slice.minutes;
    if (!APPROVED.has(row.approval_state)) item.unapprovedMinutes += slice.minutes;
  }
  return [...byWorker.values()].map(({ byEntry: _byEntry, ...item }) => ({
    ...item,
    countedMinutes: item.regularMinutes + item.overtimeMinutes,
  }));
}

/** The worker-safe projection of one classification: plain hours, nothing commercial. */
export function neutralWeeklyHours(item: WeeklyHoursClassification): WeeklyHoursNeutral {
  return {
    kind: 'neutral',
    projectId: item.projectId,
    workerId: item.workerId,
    weekStart: item.weekStart,
    weekEnd: item.weekEnd,
    totalMinutes: item.totalMinutes,
    travelMinutes: item.travelMinutes,
    standbyMinutes: item.standbyMinutes,
    unapprovedEntries: item.unapprovedEntryIds.length,
    entries: item.entries.map(
      ({ id, workDate, category, summary, approvalState, totalMinutes }) => ({
        id,
        workDate,
        category: category === 'travel' || category === 'standby' ? category : 'work',
        summary,
        approvalState,
        totalMinutes,
      }),
    ),
  };
}
