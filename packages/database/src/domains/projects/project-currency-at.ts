import type { DatabaseSync } from 'node:sqlite';

const hasEnds = new WeakMap<DatabaseSync, boolean>();

/**
 * SQL for a project's currency on a business date. An owner-confirmed currency change
 * (migration 0111) ends the old currency's issuing authority on the day before the new
 * currency applies and records `from_currency`; work on or before that day keeps the old
 * currency (its invoices, rates and accounting stay in it). Projects that never changed
 * currency, and databases before 0111, read `project.currency` exactly as before.
 */
export function projectCurrencyAtSql(sqlite: DatabaseSync, projectAlias: string, dateSql: string): string {
  let present = hasEnds.get(sqlite);
  if (present === undefined) {
    present = Boolean(
      sqlite
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name='project_legal_entity_assignment_end'",
        )
        .get(),
    );
    hasEnds.set(sqlite, present);
  }
  if (!present) return `${projectAlias}.currency`;
  return `COALESCE((SELECT x.from_currency FROM project_legal_entity_assignment_end x
     WHERE x.project_id=${projectAlias}.id AND x.effective_to>=substr(${dateSql},1,10)
     ORDER BY x.effective_to ASC LIMIT 1),${projectAlias}.currency)`;
}
