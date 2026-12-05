import type { DatabaseSync } from 'node:sqlite';
import {
  claimCoverChoice,
  claimCoverFor,
  readExpenseQuantityFacts,
  type ClaimCoverChoice,
} from './expense-quantity.ts';

/**
 * Plan 02 section 10 / plan 08 rule 2, worker pay side: a claim and an Extras per diem that
 * cover the same day are never both paid.
 *
 * | Owner's choice on the claim | Claim                        | Item worker units that day |
 * |-----------------------------|------------------------------|----------------------------|
 * | "Pay the per diem"          | not reimbursed, no cost      | paid                       |
 * | "Pay the claim instead"     | reimbursed                   | skipped ('claim_chosen')   |
 * | not chosen, claim approved  | stands as the payment        | held ('choice_pending')    |
 *
 * Only day-counted items are held or skipped (a monthly allowance has no "day" to drop).
 * A day inside a settled compensation period keeps what was frozen when it was settled: the
 * holds recorded on its `compensation.settle` audit event (none for periods settled before
 * this rule), so a later choice never changes a settled period.
 */

export type ClaimCoverHoldReason = 'claim_chosen' | 'choice_pending';

export type ClaimCoverHold = Readonly<{
  expenseId: string;
  date: string;
  /** assignment_extra_item.id, or null for the per diem saved before named items. */
  itemId: string | null;
  itemKind: string;
  reason: ClaimCoverHoldReason;
}>;

/**
 * The worker-side item a hold drops: the named item, or (itemId null: the per diem amounts on
 * the Extras version itself) the per diem item of the version, named or 'legacy:per_diem'.
 */
export function holdMatchesItem(
  hold: ClaimCoverHold,
  item: Readonly<{ id: string; kind: string }>,
): boolean {
  return hold.itemId === null ? item.kind === hold.itemKind : item.id === hold.itemId;
}

/** Holds from today's claims and choices (no settled-period freeze). */
export function liveClaimCoverHolds(
  sqlite: DatabaseSync,
  input: Readonly<{ projectId: string; workerId: string }>,
): ClaimCoverHold[] {
  const rows = sqlite
    .prepare(
      `SELECT e.id FROM expense e
        WHERE e.project_id=? AND e.worker_id=? AND e.who_paid='worker'
          AND e.approval_state IN ('approved','locked')
          AND COALESCE(e.reimbursement_state,'pending') NOT IN ('rejected','void','not_applicable')
          AND NOT EXISTS (
            SELECT 1 FROM record_correction_link rcl
              JOIN expense correction ON correction.id=rcl.correction_id
             WHERE rcl.record_type='expense' AND rcl.original_id=e.id
               AND correction.approval_state='approved')
        ORDER BY e.spent_on,e.id`,
    )
    .all(input.projectId, input.workerId) as Array<{ id: string }>;
  const holds: ClaimCoverHold[] = [];
  for (const row of rows) {
    const facts = readExpenseQuantityFacts(sqlite, row.id);
    if (!facts) continue;
    const cover = claimCoverFor(sqlite, facts).worker;
    if (!cover) continue;
    const choice = claimCoverChoice(sqlite, row.id);
    if (choice === 'per_diem') continue;
    holds.push({
      expenseId: row.id,
      date: facts.spent_on,
      itemId: cover.itemId,
      itemKind: cover.itemKind,
      reason: choice === 'claim' ? 'claim_chosen' : 'choice_pending',
    });
  }
  return holds;
}

type SettledPeriod = { period_start: string; period_end: string };

function settledPeriods(
  sqlite: DatabaseSync,
  input: Readonly<{ projectId: string; workerId: string }>,
): SettledPeriod[] {
  return sqlite
    .prepare(
      `SELECT DISTINCT period_start,period_end FROM compensation_settlement
        WHERE project_id=? AND worker_id=? AND state='settled'`,
    )
    .all(input.projectId, input.workerId) as SettledPeriod[];
}

type FrozenSettle = Readonly<{
  held: ClaimCoverHold[];
  /** Day units of the worker extras paid with the period: `${itemKind}\u0000${date}`. */
  paid: ReadonlySet<string>;
}>;

/** What a settled period froze (its latest `compensation.settle` event). */
function frozenSettle(
  sqlite: DatabaseSync,
  input: Readonly<{ projectId: string; workerId: string }>,
  period: SettledPeriod,
): FrozenSettle {
  const row = sqlite
    .prepare(
      `SELECT json_extract(details_json,'$.claimCoverHeld') held,
              json_extract(details_json,'$.assignmentExtras') extras
         FROM audit_event
        WHERE action='compensation.settle' AND entity_type='project' AND entity_id=?
          AND json_extract(details_json,'$.workerId')=?
          AND json_extract(details_json,'$.periodStart')=?
          AND json_extract(details_json,'$.periodEnd')=?
        ORDER BY occurred_at DESC,rowid DESC LIMIT 1`,
    )
    .get(input.projectId, input.workerId, period.period_start, period.period_end) as
    | { held: string | null; extras: string | null }
    | undefined;
  const parse = (text: string | null | undefined): unknown[] => {
    if (!text) return [];
    try {
      const parsed = JSON.parse(text) as unknown;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };
  const paid = new Set<string>();
  for (const entry of parse(row?.extras) as Array<{
    itemKind?: string;
    kind?: string;
    basis?: string;
    units?: unknown;
  }>) {
    if (entry.basis !== 'day' || !Array.isArray(entry.units)) continue;
    for (const unit of entry.units)
      paid.add(`${entry.itemKind ?? entry.kind ?? ''}\u0000${String(unit)}`);
  }
  return { held: parse(row?.held) as ClaimCoverHold[], paid };
}

/** The period settled for this worker and project that holds the day, if any. */
export function settledPeriodOf(
  sqlite: DatabaseSync,
  input: Readonly<{ projectId: string; workerId: string }>,
  date: string,
): SettledPeriod | null {
  return (
    settledPeriods(sqlite, input).find(
      (period) => period.period_start <= date && date <= period.period_end,
    ) ?? null
  );
}

/**
 * The holds that apply to the given days: frozen ones inside settled periods, live ones
 * elsewhere.
 */
export function claimCoverHoldsFor(
  sqlite: DatabaseSync,
  input: Readonly<{ projectId: string; workerId: string; days: readonly string[] }>,
): ClaimCoverHold[] {
  if (input.days.length === 0) return [];
  const periods = settledPeriods(sqlite, input);
  const frozen = new Map<SettledPeriod, ClaimCoverHold[]>();
  let live: ClaimCoverHold[] | null = null;
  const holds: ClaimCoverHold[] = [];
  for (const day of new Set(input.days)) {
    const period = periods.find((entry) => entry.period_start <= day && day <= entry.period_end);
    let source: ClaimCoverHold[];
    if (period) {
      source = frozen.get(period) ?? frozenSettle(sqlite, input, period).held;
      frozen.set(period, source);
    } else {
      live ??= liveClaimCoverHolds(sqlite, input);
      source = live;
    }
    holds.push(...source.filter((hold) => hold.date === day));
  }
  return holds;
}

/**
 * Refuses a choice that would change what a settled period already paid: once a day's pay is
 * settled with the per diem the claim cannot be paid too, and once it is settled with the
 * per diem held the claim is the payment. Null: the choice is free.
 */
export function settledChoiceConflict(
  sqlite: DatabaseSync,
  input: Readonly<{
    projectId: string;
    workerId: string;
    expenseId: string;
    date: string;
    itemKind: string;
    choice: ClaimCoverChoice;
  }>,
): string | null {
  const period = settledPeriodOf(sqlite, input, input.date);
  if (!period) return null;
  const frozen = frozenSettle(sqlite, input, period);
  const held = frozen.held.some(
    (hold) => hold.expenseId === input.expenseId && hold.date === input.date,
  );
  if (held && input.choice === 'per_diem')
    return `The pay of ${input.date} is already settled without the per diem: this claim stays the payment`;
  if (input.choice === 'claim' && frozen.paid.has(`${input.itemKind}\u0000${input.date}`))
    return `The pay of ${input.date} is already settled with the per diem: this claim cannot be paid too`;
  return null;
}

/** SQL: false when the owner chose "Pay the per diem" for the expense (alias `a`). */
export function notCoveredByPerDiemSql(alias = 'e'): string {
  return `COALESCE((SELECT json_extract(cc.details_json,'$.choice') FROM audit_event cc
      WHERE cc.action='expense.claim_cover_choice' AND cc.entity_type='expense' AND cc.entity_id=${alias}.id
      ORDER BY cc.occurred_at DESC,cc.rowid DESC LIMIT 1),'')<>'per_diem'`;
}
