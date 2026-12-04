import type { DatabaseSync } from 'node:sqlite';

/**
 * The one place where the finance engine reads the worker side of the terms that R1 owns
 * (plan 02 sections 1.1, 2.6, 8.3). R1 is built in parallel; until it lands these readers
 * answer with today's storage and the engine already treats the answers as "pay currency":
 * a cost line in a currency other than the project currency is converted at the ECB rate of
 * the work date, never added as is.
 *
 * TODO(R1): when `CommercialTerms.resolve(...).worker` exists, read `worker.currency` and
 * `worker.roundHoursUp` from it here and remove the column probing below.
 */

const columnCache = new WeakMap<DatabaseSync, Map<string, boolean>>();

function hasColumn(sqlite: DatabaseSync, table: string, column: string): boolean {
  let cache = columnCache.get(sqlite);
  if (!cache) {
    cache = new Map();
    columnCache.set(sqlite, cache);
  }
  const key = `${table}.${column}`;
  const known = cache.get(key);
  if (known === true) return true;
  let present = false;
  try {
    present = (sqlite.prepare('SELECT name FROM pragma_table_info(?)').all(table) as Array<{ name: string }>).some(
      (row) => row.name === column,
    );
  } catch {
    present = false;
  }
  cache.set(key, present);
  return present;
}

/**
 * Pay currency of a person on a project on a day (R1: `project_member.pay_currency`, NULL =
 * project currency). Today the column does not exist and pay is stored in the project
 * currency, so the answer is the project currency.
 */
export function payCurrencyFor(
  sqlite: DatabaseSync,
  input: Readonly<{ projectId: string; workerId: string; date: string; projectCurrency: string }>,
): string {
  if (!hasColumn(sqlite, 'project_member', 'pay_currency')) return input.projectCurrency;
  const row = sqlite
    .prepare(
      `SELECT pay_currency FROM project_member WHERE project_id=? AND user_id=? AND starts_on<=?
          AND (ends_on IS NULL OR ends_on>=?)
        ORDER BY (status='active') DESC,starts_on DESC,id LIMIT 1`,
    )
    .get(input.projectId, input.workerId, input.date, input.date) as { pay_currency: string | null } | undefined;
  return row?.pay_currency ?? input.projectCurrency;
}

/**
 * Currency of the worker side of an Extras version (R1: `assignment_extra.worker_currency`,
 * NULL = same as `currency`). Today: the version's `currency`.
 */
export function workerExtrasCurrencyFor(
  sqlite: DatabaseSync,
  extra: Readonly<{ id: string; currency: string }>,
): string {
  if (!hasColumn(sqlite, 'assignment_extra', 'worker_currency')) return extra.currency;
  const row = sqlite.prepare('SELECT worker_currency FROM assignment_extra WHERE id=?').get(extra.id) as
    | { worker_currency: string | null }
    | undefined;
  return row?.worker_currency ?? extra.currency;
}

/**
 * "Also round up the hours you pay" (R1, billing setup revision key `roundPaidHoursUp`, no
 * migration; default off until Antonny answers open point 6). The R1 switch writes the key;
 * the engine already reads it so the cost follows the setting the day it ships.
 */
export function payRoundingEnabled(sqlite: DatabaseSync, projectId: string): boolean {
  try {
    const row = sqlite
      .prepare(
        `SELECT json_extract(config_json,'$.roundPaidHoursUp') roundPaidHoursUp
           FROM project_billing_setup_revision WHERE project_id=? ORDER BY version DESC LIMIT 1`,
      )
      .get(projectId) as { roundPaidHoursUp: number | null } | undefined;
    return row?.roundPaidHoursUp === 1;
  } catch {
    return false;
  }
}
