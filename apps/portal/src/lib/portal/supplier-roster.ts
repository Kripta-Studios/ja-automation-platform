type DatedTechnician = { id: string; startsOn: string; endsOn: string | null };

/** Blank dates allow native forms to show the schedule; the action still checks the work date. */
export function supplierRosterForDate<T extends DatedTechnician>(
  roster: readonly T[],
  workDate: string,
): T[] {
  const seen = new Set<string>();
  return roster.filter((row) => {
    if (workDate && (workDate < row.startsOn || (row.endsOn !== null && workDate > row.endsOn)))
      return false;
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
}

/**
 * Review 2026-11-29 (#47): technicians on the roster who are not on the team on
 * the chosen work date, with the date that explains it, so the list keeps them
 * (greyed out) instead of dropping them silently.
 */
export function supplierRosterOutsideDate<T extends DatedTechnician>(
  roster: readonly T[],
  workDate: string,
): Array<{ technician: T; reason: 'before' | 'after'; date: string }> {
  if (!workDate) return [];
  const eligible = new Set(supplierRosterForDate(roster, workDate).map((row) => row.id));
  const seen = new Set<string>();
  const outside: Array<{ technician: T; reason: 'before' | 'after'; date: string }> = [];
  for (const row of roster) {
    if (eligible.has(row.id) || seen.has(row.id)) continue;
    seen.add(row.id);
    // The nearest period of this person explains the date.
    const periods = roster.filter((candidate) => candidate.id === row.id);
    const next = periods
      .filter((candidate) => candidate.startsOn > workDate)
      .sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0];
    const previous = periods
      .filter((candidate) => candidate.endsOn !== null && candidate.endsOn < workDate)
      .sort((a, b) => (b.endsOn ?? '').localeCompare(a.endsOn ?? ''))[0];
    if (next) outside.push({ technician: next, reason: 'before', date: next.startsOn });
    else if (previous)
      outside.push({ technician: previous, reason: 'after', date: previous.endsOn ?? '' });
  }
  return outside;
}
