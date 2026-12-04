import type { DatabaseSync } from 'node:sqlite';
import { canManageBilling, type Principal } from '@ja/domain';
import { isCurrency } from '@ja/money';
import { assertActiveAccount, assertLiveSession } from '../../core/authorization.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';

/**
 * Pay currency (R1, migration 0102; plan 02 sections 1 and 7.3, plan 14 section 9.2).
 *
 * One currency per person per project: `project_member.pay_currency`, NULL = the project
 * currency (the meaning of every row saved before). The worker side (pay rules, internal cost
 * rules, worker extras, settlements, statements, My Pay) is in that currency; the client side
 * (client rates, invoices) stays in the project currency. Amounts in two currencies are never
 * added together and never converted.
 *
 * A person with several assignment rows on one project has one pay currency: a change is
 * written to every row of that person on that project. Once pay of that person on that
 * project is approved or settled the currency is fixed (trigger
 * project_member_pay_currency_guard; this module refuses first with a readable message).
 */

export type PayCurrencyView = Readonly<{
  projectMemberId: string;
  workerId: string;
  projectId: string;
  projectCurrency: string;
  /** The currency the person is paid in on this project (never null). */
  payCurrency: string;
  /** True when the stored value differs from the project currency. */
  differs: boolean;
  /** Fixed because pay of this person on this project is approved or settled. */
  locked: boolean;
}>;

type MemberCurrencyRow = {
  id: string;
  project_id: string;
  user_id: string;
  pay_currency: string | null;
  project_currency: string;
};

const MEMBER_SQL = `SELECT pm.id,pm.project_id,pm.user_id,pm.pay_currency,p.currency project_currency
  FROM project_member pm JOIN project p ON p.id=pm.project_id`;

/**
 * The currency the person of one assignment is paid in: `pay_currency`, else the project
 * currency. Used when saving Extras (assignment_extra.worker_currency is derived from it).
 */
export function payCurrencyFor(sqlite: DatabaseSync, projectMemberId: string): string {
  const row = sqlite.prepare(`${MEMBER_SQL} WHERE pm.id=?`).get(projectMemberId) as
    | MemberCurrencyRow
    | undefined;
  if (!row) throw new ValidationError('Assignment not found');
  return row.pay_currency ?? row.project_currency;
}

/**
 * The pay currency of a person on a project (any of his assignment rows; they are kept equal),
 * else the project currency. Null when the project does not exist.
 */
export function payCurrencyForWorker(
  sqlite: DatabaseSync,
  projectId: string,
  workerId: string,
): string | null {
  const row = sqlite
    .prepare(
      `SELECT p.currency project_currency,
              (SELECT pm.pay_currency FROM project_member pm
                WHERE pm.project_id=p.id AND pm.user_id=? AND pm.pay_currency IS NOT NULL
                ORDER BY pm.starts_on DESC,pm.id LIMIT 1) pay_currency
         FROM project p WHERE p.id=?`,
    )
    .get(workerId, projectId) as
    | { project_currency: string; pay_currency: string | null }
    | undefined;
  if (!row) return null;
  return row.pay_currency ?? row.project_currency;
}

/** The approved or settled settlement that fixes the pay currency, if any. */
function fixingSettlement(
  sqlite: DatabaseSync,
  projectId: string,
  workerId: string,
): { id: string; currency: string } | undefined {
  return sqlite
    .prepare(
      `SELECT id,currency FROM compensation_settlement
        WHERE worker_id=? AND project_id=? AND state IN ('approved','settled')
        ORDER BY period_start,id LIMIT 1`,
    )
    .get(workerId, projectId) as { id: string; currency: string } | undefined;
}

function view(sqlite: DatabaseSync, row: MemberCurrencyRow): PayCurrencyView {
  const payCurrency = row.pay_currency ?? row.project_currency;
  return {
    projectMemberId: row.id,
    workerId: row.user_id,
    projectId: row.project_id,
    projectCurrency: row.project_currency,
    payCurrency,
    differs: payCurrency !== row.project_currency,
    locked: Boolean(fixingSettlement(sqlite, row.project_id, row.user_id)),
  };
}

/** Owner / Finance: pay currency of every assignment of a project, by assignment id. */
export function projectPayCurrencies(
  sqlite: DatabaseSync,
  projectId: string,
): Record<string, PayCurrencyView> {
  const rows = sqlite
    .prepare(`${MEMBER_SQL} WHERE pm.project_id=? ORDER BY pm.starts_on,pm.id`)
    .all(projectId) as MemberCurrencyRow[];
  return Object.fromEntries(rows.map((row) => [row.id, view(sqlite, row)]));
}

export class PayCurrencyRepository {
  constructor(private readonly sqlite: DatabaseSync) {}

  private assertFinance(principal: Principal): void {
    assertActiveAccount(this.sqlite, principal, AccessDeniedError);
    assertLiveSession(this.sqlite, principal, AccessDeniedError);
    const current = this.sqlite
      .prepare('SELECT role,status FROM user WHERE id=?')
      .get(principal.userId) as { role: string; status: string } | undefined;
    if (
      !canManageBilling(principal) ||
      !current ||
      current.status !== 'active' ||
      !['owner_admin', 'finance_admin'].includes(current.role)
    )
      throw new AccessDeniedError('Owner or Finance role required');
  }

  get(principal: Principal, projectMemberId: string): PayCurrencyView {
    this.assertFinance(principal);
    const row = this.sqlite.prepare(`${MEMBER_SQL} WHERE pm.id=?`).get(projectMemberId) as
      | MemberCurrencyRow
      | undefined;
    if (!row) throw new ValidationError('Assignment not found');
    return view(this.sqlite, row);
  }

  /**
   * Set the currency the person of this assignment is paid in on its project (audited
   * `assignment.pay_currency_set`). Null or the project currency stores NULL (= project
   * currency). Unchanged writes nothing. Refused once pay is approved or settled.
   */
  set(
    principal: Principal,
    input: Readonly<{
      projectMemberId: string;
      payCurrency: string | null;
      reason?: string | null;
    }>,
  ): PayCurrencyView {
    this.assertFinance(principal);
    const requested =
      input.payCurrency === null || input.payCurrency.trim() === ''
        ? null
        : input.payCurrency.trim().toUpperCase();
    if (requested !== null && !isCurrency(requested))
      throw new ValidationError('Choose a supported pay currency');
    const reason =
      typeof input.reason === 'string' && input.reason.trim()
        ? input.reason.trim().slice(0, 2000)
        : null;
    return runImmediateTransaction(this.sqlite, 'pay-currency', () => {
      const member = this.sqlite
        .prepare(`${MEMBER_SQL} WHERE pm.id=?`)
        .get(input.projectMemberId) as MemberCurrencyRow | undefined;
      if (!member) throw new ValidationError('Assignment not found');
      const stored = requested === null || requested === member.project_currency ? null : requested;
      const rows = this.sqlite
        .prepare(`${MEMBER_SQL} WHERE pm.project_id=? AND pm.user_id=? ORDER BY pm.starts_on,pm.id`)
        .all(member.project_id, member.user_id) as MemberCurrencyRow[];
      const before = payCurrencyForWorker(this.sqlite, member.project_id, member.user_id)!;
      const after = stored ?? member.project_currency;
      const changed = rows.filter((row) => (row.pay_currency ?? null) !== stored);
      if (!changed.length) return view(this.sqlite, member);
      if (before !== after) {
        const fixed = fixingSettlement(this.sqlite, member.project_id, member.user_id);
        if (fixed)
          throw new ConflictError(
            `The pay currency is fixed at ${before}: pay of this person on this project is already approved or settled (settlement ${fixed.id}), and one settlement is one currency. Keep ${before} as this person's pay currency on this project.`,
          );
      }
      const update = this.sqlite.prepare(
        'UPDATE project_member SET pay_currency=?,updated_at=? WHERE id=?',
      );
      const now = new Date().toISOString();
      try {
        for (const row of changed) update.run(stored, now, row.id);
      } catch (cause) {
        if (cause instanceof Error && cause.message.includes('pay currency is fixed'))
          throw new ConflictError(
            `The pay currency is fixed at ${before}: pay of this person on this project is already approved or settled.`,
          );
        throw cause;
      }
      recordAuditEvent(
        this.sqlite,
        principal,
        'assignment.pay_currency_set',
        'project_member',
        member.id,
        {
          projectId: member.project_id,
          workerId: member.user_id,
          projectCurrency: member.project_currency,
          projectMemberIds: changed.map((row) => row.id),
          before: { payCurrency: before },
          after: { payCurrency: after },
          ...(reason ? { reason } : {}),
        },
      );
      const updated = this.sqlite
        .prepare(`${MEMBER_SQL} WHERE pm.id=?`)
        .get(member.id) as MemberCurrencyRow;
      return view(this.sqlite, updated);
    });
  }
}
