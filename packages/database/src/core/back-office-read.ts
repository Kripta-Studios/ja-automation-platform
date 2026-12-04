import type { DatabaseSync } from 'node:sqlite';
import type { BackOfficeSwitches, Principal } from '@ja/domain';

/**
 * R5 reads with no dependency on repository.ts (it imports this module): table detection and
 * the live back-office switches of a user. See domains/identity/back-office-capability.ts.
 */
const readyTables = new WeakMap<DatabaseSync, Set<string>>();

/** True when the table exists. Only a positive answer is cached (the schema only grows). */
export function r5TableExists(sqlite: DatabaseSync, table: 'user_capability' | 'worker_message') {
  const known = readyTables.get(sqlite);
  if (known?.has(table)) return true;
  const found = Boolean(
    sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table),
  );
  if (found) {
    const set = known ?? new Set<string>();
    set.add(table);
    readyTables.set(sqlite, set);
  }
  return found;
}

export const backOfficeSchemaReady = (sqlite: DatabaseSync) =>
  r5TableExists(sqlite, 'user_capability');

/**
 * The live back-office switches of a user, or undefined. Only an active row of an active
 * finance_admin counts, so a revoke or a suspension takes effect on the next request.
 */
export function readBackOffice(
  sqlite: DatabaseSync,
  userId: string,
): BackOfficeSwitches | undefined {
  if (!backOfficeSchemaReady(sqlite)) return undefined;
  const row = sqlite
    .prepare(
      `SELECT c.approved_edits_need_owner,c.sees_worker_pay FROM user_capability c
         JOIN user u ON u.id=c.user_id
        WHERE c.user_id=? AND c.capability='back_office' AND c.status='active'
          AND u.role='finance_admin' AND u.status='active'`,
    )
    .get(userId) as { approved_edits_need_owner: number; sees_worker_pay: number } | undefined;
  if (!row) return undefined;
  return {
    approvedEditsNeedOwner: Number(row.approved_edits_need_owner) === 1,
    seesWorkerPay: Number(row.sees_worker_pay) === 1,
  };
}

/** The principal with its back-office switches read from the database (never from the caller). */
export function withBackOffice(sqlite: DatabaseSync, principal: Principal): Principal {
  const { backOffice: _ignored, ...rest } = principal;
  if (principal.role !== 'finance_admin') return rest;
  const backOffice = readBackOffice(sqlite, principal.userId);
  return backOffice ? { ...rest, backOffice } : rest;
}

/** Server check for the removal list: the database decides, not the principal object. */
export function isBackOfficeUser(
  sqlite: DatabaseSync,
  principal: Pick<Principal, 'role' | 'userId'>,
) {
  return (
    principal.role === 'finance_admin' && readBackOffice(sqlite, principal.userId) !== undefined
  );
}

export const BACK_OFFICE_CANNOT = 'The back office cannot do this. Ask the owner.';

/** Refuse a right on the removal list (void, invoiced outside, issuer...) for a back-office user. */
export function assertNotBackOffice(
  sqlite: DatabaseSync,
  principal: Pick<Principal, 'role' | 'userId'>,
  ErrorType: new (message: string) => Error,
  message = BACK_OFFICE_CANNOT,
): void {
  if (isBackOfficeUser(sqlite, principal)) throw new ErrorType(message);
}
