/**
 * Review 2026-11-29 (#16, #31): facts a reviewer needs before approving hours
 * in bulk. Hours only, never money or another person's activity text.
 *
 * - `entered_by_name`: the crew chief who entered the row for the worker.
 * - `day_flag`: the worker's day on that project was logged by two different
 *   people (the worker and a crew chief, or two chiefs) and/or adds up to more
 *   than 12 hours. Flagged rows stay out of "Approve week", "Approve selected"
 *   and "Approve all" until the reviewer approves them one by one.
 */
import type { DatabaseSync } from 'node:sqlite';

type Row = Record<string, unknown>;
const text = (value: unknown): string => (value == null ? '' : String(value));

/** A day over this many minutes is flagged for a look before bulk approval. */
export const LONG_DAY_MINUTES = 12 * 60;

export type TimeDayFacts = {
  enteredByName: string;
  flag: '' | 'two_recorders' | 'over_12h' | 'two_recorders_over_12h';
  dayMinutes: number;
};

export function timeDayFacts(
  sqlite: Pick<DatabaseSync, 'prepare'>,
  rows: readonly Row[],
): Map<string, TimeDayFacts> {
  const facts = new Map<string, TimeDayFacts>();
  const timeRows = rows.filter((row) => row.type === 'time' && text(row.id));
  if (!timeRows.length) return facts;
  const recorderOf = sqlite.prepare(
    `SELECT u.name,u.email FROM crew_time_entry_recorder rec JOIN user u ON u.id=rec.recorded_by_user_id
      WHERE rec.time_entry_id=? LIMIT 1`,
  );
  const dayRows = sqlite.prepare(
    `SELECT t.id,t.minutes,
            COALESCE((SELECT rec.recorded_by_user_id FROM crew_time_entry_recorder rec WHERE rec.time_entry_id=t.id LIMIT 1),
                     t.worker_id) recorder
       FROM time_entry t
      WHERE t.project_id=? AND t.worker_id=? AND t.work_date=?
        AND t.approval_state NOT IN ('void','rejected')`,
  );
  const days = new Map<string, { minutes: number; recorders: number }>();
  for (const row of timeRows) {
    const id = text(row.id);
    const key = `${text(row.project_id)}|${text(row.worker_id)}|${text(row.date)}`;
    let day = days.get(key);
    if (!day) {
      const entries = dayRows.all(
        text(row.project_id),
        text(row.worker_id),
        text(row.date),
      ) as Array<{ id: string; minutes: number; recorder: string }>;
      day = {
        minutes: entries.reduce((sum, entry) => sum + Number(entry.minutes || 0), 0),
        recorders: new Set(entries.map((entry) => text(entry.recorder))).size,
      };
      days.set(key, day);
    }
    const recorder = recorderOf.get(id) as
      | { name: string | null; email: string | null }
      | undefined;
    const two = day.recorders > 1;
    const long = day.minutes > LONG_DAY_MINUTES;
    facts.set(id, {
      enteredByName: recorder ? text(recorder.name) || text(recorder.email) : '',
      flag: two && long ? 'two_recorders_over_12h' : two ? 'two_recorders' : long ? 'over_12h' : '',
      dayMinutes: day.minutes,
    });
  }
  return facts;
}
