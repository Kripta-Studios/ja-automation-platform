import type { DatabaseSync } from 'node:sqlite';
import type { Principal } from '@ja/domain';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';
import { assertLiveSession } from '../../core/authorization.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import {
  BACK_OFFICE_CANNOT,
  assertNotBackOffice as assertNotBackOfficeWith,
  backOfficeSchemaReady,
} from '../../core/back-office-read.ts';

export {
  BACK_OFFICE_CANNOT,
  backOfficeSchemaReady,
  isBackOfficeUser,
  r5TableExists,
  readBackOffice,
  withBackOffice,
} from '../../core/back-office-read.ts';

/**
 * R5 back office (plan 10, sections 2 and 4). A back-office user is a `finance_admin` with one
 * active `user_capability` row (capability 'back_office') and two owner switches. The table is
 * created by the R5 migration; until it exists every read answers "not back office" and every
 * write answers 409 with {@link R5_SCHEMA_MISSING}.
 */
export const R5_SCHEMA_MISSING = 'This needs the database update. Ask the administrator.';

/** Thrown when the R5 tables are missing; routes answer 409 and screens hide the feature. */
export class R5SchemaMissingError extends ConflictError {
  readonly code = 'R5_SCHEMA_MISSING';
  constructor() {
    super(R5_SCHEMA_MISSING);
  }
}

/** Server check for the removal list; the database decides, never the principal object. */
export function assertNotBackOffice(
  sqlite: DatabaseSync,
  principal: Pick<Principal, 'role' | 'userId'>,
  ErrorType: new (message: string) => Error = AccessDeniedError,
  message = BACK_OFFICE_CANNOT,
): void {
  assertNotBackOfficeWith(sqlite, principal, ErrorType, message);
}

export type BackOfficeAccessView = Readonly<{
  available: boolean;
  userId: string;
  eligible: boolean;
  enabled: boolean;
  approvedEditsNeedOwner: boolean;
  seesWorkerPay: boolean;
  version: number | null;
}>;

export type BackOfficeAccessInput = Readonly<{
  userId: string;
  enabled: boolean;
  approvedEditsNeedOwner: boolean;
  seesWorkerPay: boolean;
  /** Version the owner saw (null when no row existed yet). */
  expectedVersion: number | null;
}>;

type CapabilityRow = {
  approved_edits_need_owner: number;
  sees_worker_pay: number;
  status: 'active' | 'revoked';
  version: number;
};

/** Owner-only grant, switch and revoke of the back-office capability. */
export class BackOfficeAccess {
  private readonly sqlite: DatabaseSync;
  constructor(sqlite: DatabaseSync) {
    this.sqlite = sqlite;
  }

  private assertOwner(principal: Principal) {
    const user = this.sqlite
      .prepare('SELECT role,status FROM user WHERE id=?')
      .get(principal.userId);
    if (
      principal.role !== 'owner_admin' ||
      user?.role !== 'owner_admin' ||
      user.status !== 'active'
    )
      throw new AccessDeniedError('Owner administration required');
    assertLiveSession(this.sqlite, principal, AccessDeniedError);
  }

  private row(userId: string): CapabilityRow | undefined {
    return this.sqlite
      .prepare(
        `SELECT approved_edits_need_owner,sees_worker_pay,status,version FROM user_capability
          WHERE user_id=? AND capability='back_office'`,
      )
      .get(userId) as CapabilityRow | undefined;
  }

  get(principal: Principal, userId: string): BackOfficeAccessView {
    this.assertOwner(principal);
    const user = this.sqlite.prepare('SELECT role,status FROM user WHERE id=?').get(userId) as
      | { role: string; status: string }
      | undefined;
    if (!user) throw new ValidationError('Person not found');
    const ready = backOfficeSchemaReady(this.sqlite);
    const row = ready ? this.row(userId) : undefined;
    return {
      available: ready,
      userId,
      eligible: user.role === 'finance_admin',
      enabled: row?.status === 'active',
      approvedEditsNeedOwner: row ? Number(row.approved_edits_need_owner) === 1 : true,
      seesWorkerPay: row ? Number(row.sees_worker_pay) === 1 : false,
      version: row ? Number(row.version) : null,
    };
  }

  set(principal: Principal, input: BackOfficeAccessInput): BackOfficeAccessView {
    return runImmediateTransaction(this.sqlite, 'back-office-access', () => {
      this.assertOwner(principal);
      if (!backOfficeSchemaReady(this.sqlite)) throw new R5SchemaMissingError();
      if (typeof input.userId !== 'string' || !input.userId)
        throw new ValidationError('Person not found');
      const user = this.sqlite
        .prepare('SELECT role,status FROM user WHERE id=?')
        .get(input.userId) as { role: string; status: string } | undefined;
      if (!user) throw new ValidationError('Person not found');
      if (user.role !== 'finance_admin')
        throw new ValidationError('Only a finance person can be the back office.');
      const row = this.row(input.userId);
      const currentVersion = row ? Number(row.version) : null;
      if (currentVersion !== input.expectedVersion)
        throw new ConflictError('This access changed. Reload before continuing.');
      const next = {
        status: input.enabled ? ('active' as const) : ('revoked' as const),
        approvedEditsNeedOwner: input.approvedEditsNeedOwner !== false,
        seesWorkerPay: input.seesWorkerPay === true,
      };
      const timestamp = new Date().toISOString();
      if (!row) {
        if (!input.enabled) throw new ValidationError('Nothing changed');
        this.sqlite
          .prepare(
            `INSERT INTO user_capability(user_id,capability,approved_edits_need_owner,sees_worker_pay,status,
               granted_by,granted_at,updated_by,updated_at,version)
             VALUES(?,'back_office',?,?,'active',?,?,?,?,1)`,
          )
          .run(
            input.userId,
            next.approvedEditsNeedOwner ? 1 : 0,
            next.seesWorkerPay ? 1 : 0,
            principal.userId,
            timestamp,
            principal.userId,
            timestamp,
          );
        recordAuditEvent(
          this.sqlite,
          principal,
          'access.back_office_grant',
          'user_capability',
          input.userId,
          {
            userId: input.userId,
            before: null,
            after: next,
          },
        );
        return this.get(principal, input.userId);
      }
      const before = {
        status: row.status,
        approvedEditsNeedOwner: Number(row.approved_edits_need_owner) === 1,
        seesWorkerPay: Number(row.sees_worker_pay) === 1,
      };
      // A revoked row keeps its last switches; re-granting starts from the safe defaults
      // only when the owner does not choose otherwise in the same save.
      const changed =
        before.status !== next.status ||
        (next.status === 'active' &&
          (before.approvedEditsNeedOwner !== next.approvedEditsNeedOwner ||
            before.seesWorkerPay !== next.seesWorkerPay));
      if (!changed) throw new ValidationError('Nothing changed');
      const stored =
        next.status === 'active'
          ? next
          : {
              ...next,
              approvedEditsNeedOwner: before.approvedEditsNeedOwner,
              seesWorkerPay: before.seesWorkerPay,
            };
      const result = this.sqlite
        .prepare(
          `UPDATE user_capability SET status=?,approved_edits_need_owner=?,sees_worker_pay=?,
              updated_by=?,updated_at=?,version=version+1
            WHERE user_id=? AND capability='back_office' AND version=?`,
        )
        .run(
          stored.status,
          stored.approvedEditsNeedOwner ? 1 : 0,
          stored.seesWorkerPay ? 1 : 0,
          principal.userId,
          timestamp,
          input.userId,
          row.version,
        );
      if (Number(result.changes) !== 1)
        throw new ConflictError('This access changed. Reload before continuing.');
      const action =
        before.status === 'active' && stored.status === 'revoked'
          ? 'access.back_office_revoke'
          : before.status === 'revoked' && stored.status === 'active'
            ? 'access.back_office_grant'
            : 'access.back_office_switch';
      recordAuditEvent(this.sqlite, principal, action, 'user_capability', input.userId, {
        userId: input.userId,
        before,
        after: stored,
      });
      return this.get(principal, input.userId);
    });
  }
}
