/**
 * "Copy last week" for the Time week grid (consistency B2, 2026-11-30).
 * Same idea as the crew "Copy yesterday" (crewCopyPlan): a plan of what to put
 * in the form, nothing saved or sent. Here the grid is project/type rows x days,
 * so the plan is per cell: last week's hours of the same project, type and
 * weekday go into this week's cell only when that cell is empty and editable.
 * Cells with hours (typed, draft, sent, approved, returned) are never touched.
 */
export type LastWeekHours = Readonly<{
  projectId: string;
  category: string;
  /** 0 = Monday … 6 = Sunday. */
  dayIndex: number;
  minutes: number;
}>;

export type WeekCopyFill = LastWeekHours & Readonly<{ rowKey: string }>;

export function weekCopyPlan(
  source: readonly LastWeekHours[] | null | undefined,
  /** True when this week's cell can take hours and is still empty. */
  fillable: (projectId: string, category: string, dayIndex: number) => boolean,
): WeekCopyFill[] {
  const totals = new Map<string, LastWeekHours>();
  for (const row of source ?? []) {
    const minutes = Number(row.minutes);
    if (!Number.isInteger(row.dayIndex) || row.dayIndex < 0 || row.dayIndex > 6) continue;
    if (!Number.isInteger(minutes) || minutes <= 0) continue;
    const key = `${row.projectId}|${row.category}|${row.dayIndex}`;
    const prior = totals.get(key);
    totals.set(key, { ...row, minutes: (prior?.minutes ?? 0) + minutes });
  }
  const fills: WeekCopyFill[] = [];
  for (const row of totals.values()) {
    // One cell holds at most 24 h; a larger total is not a plan, it is a data problem.
    if (row.minutes > 1440) continue;
    if (!fillable(row.projectId, row.category, row.dayIndex)) continue;
    fills.push({ ...row, rowKey: `${row.projectId}|${row.category}` });
  }
  return fills.sort((a, b) => a.dayIndex - b.dayIndex || a.rowKey.localeCompare(b.rowKey));
}
