import type { DatabaseSync } from 'node:sqlite';
import { payCurrencyForWorker } from '../commercial/pay-currency.ts';

/**
 * The one place where the finance engine reads the worker side of the terms that R1 owns
 * (plan 02 sections 1.1, 2.6, 8.3). A cost line in a currency other than the project currency
 * is converted at the ECB rate of the work date, never added as is.
 */

/**
 * Pay currency of a person on a project (R1, migration 0102: `project_member.pay_currency`,
 * NULL = project currency). One currency per person per project (R1 keeps every assignment row
 * of that person equal), so the work date does not change the answer.
 */
export function costPayCurrency(
  sqlite: DatabaseSync,
  input: Readonly<{ projectId: string; workerId: string; date: string; projectCurrency: string }>,
): string {
  return payCurrencyForWorker(sqlite, input.projectId, input.workerId) ?? input.projectCurrency;
}

/**
 * "Also round up the hours you pay" (R1, billing setup revision key `roundPaidHoursUp`, the
 * same key `CommercialTerms.resolve(...).worker.roundHoursUp` reads; default off).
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
