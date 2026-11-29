import type { DatabaseSync } from 'node:sqlite';

const MISSING_TIME = /^missing-time:([^:]+):([^:]+):(\d{4}-\d{2}-\d{2})$/u;

/**
 * Review 2026-11-29 (#37): a "Hours not sent for <day>" reminder stays in the
 * inbox history, but once that person, project and day has sent hours
 * (submitted, approved, locked or sent back) it is marked resolved, so the
 * inbox no longer offers "Log hours" for it.
 */
export function withResolvedMissingTime<T extends Record<string, unknown>>(
  sqlite: Pick<DatabaseSync, 'prepare'>,
  userId: string,
  rows: readonly T[],
): Array<T & { missing_time_resolved?: boolean }> {
  const sent = sqlite.prepare(
    `SELECT 1 FROM time_entry WHERE project_id=? AND worker_id=? AND work_date=?
        AND approval_state IN ('submitted','approved','locked','needs_changes') LIMIT 1`,
  );
  return rows.map((row) => {
    if (row.kind !== 'missing_time') return row;
    const match = MISSING_TIME.exec(String(row.subject_id ?? ''));
    return {
      ...row,
      missing_time_resolved: Boolean(
        match && match[2] === userId && sent.get(match[1]!, match[2]!, match[3]!),
      ),
    };
  });
}

/** The person's working time zone: the project of their current (or latest) assignment. */
export function viewerWorkTimeZone(sqlite: Pick<DatabaseSync, 'prepare'>, userId: string): string {
  const row = sqlite
    .prepare(
      `SELECT p.timezone FROM project_member pm JOIN project p ON p.id=pm.project_id
        WHERE pm.user_id=? AND pm.status='active'
        ORDER BY (pm.ends_on IS NULL OR pm.ends_on>=date('now')) DESC, pm.starts_on DESC LIMIT 1`,
    )
    .get(userId) as { timezone?: string } | undefined;
  return row?.timezone || 'UTC';
}
