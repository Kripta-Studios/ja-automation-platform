/**
 * Crew hours form helpers (review 2026-11-29). Kept framework-free so the
 * defaults, the "already has hours" warning and "Copy yesterday" can be tested
 * without a browser.
 */

/** The parts of a form control the reset touches (HTMLInputElement and friends fit). */
export type CrewFormControl = {
  tagName: string;
  name: string;
  value: string;
  type?: string;
  checked?: boolean;
};

/**
 * #6: after another crew action (send drafts, receipt allocation, a redirect)
 * the "Log team hours" form returns to its defaults: everyone ticked (the
 * caller resets its `selected` state), "Send for approval now" ticked, shared
 * hours, regular category, empty hours and note, a fresh request id. Every
 * other checkbox (duplicate / separate-work confirmations) is unticked.
 */
export function resetCrewEntryControls(
  controls: Iterable<CrewFormControl>,
  newRequestId: () => string,
): void {
  for (const control of controls) {
    const tag = control.tagName.toUpperCase();
    if (tag === 'TEXTAREA') control.value = '';
    else if (tag === 'SELECT') {
      if (control.name === 'category') control.value = 'regular';
    } else if (tag === 'INPUT') {
      if (control.type === 'checkbox') {
        // workerIds follow the bound `selected` state; only "send now" defaults to on.
        if (control.name === 'submit') control.checked = true;
        else if (control.name !== 'workerIds') control.checked = false;
      } else if (control.type === 'radio') {
        if (control.name === 'mode') control.checked = control.value === 'shared';
      } else if (control.name === 'sharedHours' || control.name.startsWith('hours_'))
        control.value = '';
      else if (control.name === 'requestId') control.value = newRequestId();
    }
  }
}

export type CrewDayEntry = { workerId: string; workDate: string; minutes: number | string };

/** One selected member who already has hours on the work date (minutes only). */
export type CrewDayWarning = { workerId: string; minutes: number };

/**
 * CC-3 / #16: selected members who already have hours on the work date, from
 * the chief's own crew rows and the hours members logged themselves. Totals
 * only: nothing about what the member wrote.
 */
export function crewDayWarnings(
  selected: readonly string[],
  workDate: string,
  chiefEntries: readonly CrewDayEntry[],
  memberOwn: readonly CrewDayEntry[],
): CrewDayWarning[] {
  const totals = new Map<string, number>();
  for (const row of [...chiefEntries, ...memberOwn])
    if (row.workDate === workDate)
      totals.set(row.workerId, (totals.get(row.workerId) ?? 0) + Number(row.minutes || 0));
  return selected
    .filter((id, index) => selected.indexOf(id) === index)
    .map((workerId) => ({ workerId, minutes: totals.get(workerId) ?? 0 }))
    .filter((warning) => warning.minutes > 0);
}

export type CrewCopySource = {
  date: string;
  category: string;
  rows: readonly { workerId: string; minutes: number }[];
};

export type CrewCopyPlan = {
  selected: string[];
  mode: 'shared' | 'individual';
  sharedMinutes: number | null;
  minutesByWorker: Record<string, number>;
  category: string;
};

/**
 * #51: "Copy yesterday" plan. Members still on the crew are ticked with the
 * same hours; one shared value when everybody worked the same, otherwise one
 * value per member. Send for approval stays ticked (the caller keeps it).
 */
export function crewCopyPlan(
  source: CrewCopySource | null | undefined,
  assignedIds: readonly string[],
): CrewCopyPlan | null {
  if (!source) return null;
  const onCrew = new Set(assignedIds);
  const rows = source.rows.filter(
    (row) => onCrew.has(row.workerId) && Number.isInteger(row.minutes) && row.minutes > 0,
  );
  if (!rows.length) return null;
  const distinct = new Set(rows.map((row) => row.minutes));
  const minutesByWorker = Object.fromEntries(rows.map((row) => [row.workerId, row.minutes]));
  return {
    selected: assignedIds.filter((id) => id in minutesByWorker),
    mode: distinct.size === 1 ? 'shared' : 'individual',
    sharedMinutes: distinct.size === 1 ? rows[0]!.minutes : null,
    minutesByWorker,
    category: source.category || 'regular',
  };
}

/** Minutes as the hours text the form accepts ("7:30"). */
export function crewHoursInput(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}
