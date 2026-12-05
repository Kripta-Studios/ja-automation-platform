import { afterEach, describe, expect, it } from 'vitest';
import { workerExtraCharges, workerExtraChargesWithHolds } from '@ja/database';
import {
  closeFinanceEngineFixture,
  createFinanceEngineFixture,
  type FinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

/**
 * Plan 02 section 10 / plan 08 rule 3.3 #2, worker pay side: a meals claim and the Extras per
 * diem that cover the same day are never both paid. "Pay the per diem": the claim is not
 * reimbursed and is no cost. "Pay the claim instead": the per diem worker unit of the day is
 * skipped. Not chosen yet: the approved claim stands, the per diem day is held and the claim
 * waits in "To decide". A settled period keeps what it paid.
 */
const fixtures: FinanceEngineFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeFinanceEngineFixture));

const A = '2026-11-09'; // "Pay the per diem"
const B = '2026-11-10'; // "Pay the claim instead"
const C = '2026-11-11'; // not chosen yet
const D = '2026-11-12'; // no claim

function setup() {
  const f = createFinanceEngineFixture({ weeklyRules: false });
  fixtures.push(f);
  f.perDiem('5000', '4000');
  for (const day of [A, B, C, D]) f.time(day, 480);
  const meals = (day: string, amount: bigint) =>
    f.expense(day, 'EUR', amount, { category: 'meals' });
  const claims = { a: meals(A, 3000n), b: meals(B, 4500n), c: meals(C, 3500n) };
  f.repository.chooseClaimCover(f.owner, claims.a, 'per_diem');
  f.repository.chooseClaimCover(f.owner, claims.b, 'claim');
  const workerDays = () =>
    workerExtraCharges(f.sqlite, {
      projectId: f.project.id,
      workerId: f.worker.userId,
      days: [A, B, C, D],
    }).flatMap((charge) => charge.units);
  const pay = () =>
    (
      f.v3.workerPay(f.worker, '2026-11-01', '2026-11-30') as {
        currencyBreakdown: Array<{
          currency: string;
          estimatedApprovedMinor: string;
          approvedReimbursementMinor: string;
        }>;
      }
    ).currencyBreakdown.find((row) => row.currency === 'EUR')!;
  const costLines = () =>
    f
      .engine()
      .projectEconomics(f.project.id, '2026-11-01', '2026-11-30', f.finance)
      .lines.filter(
        (line) => line.side === 'cost' && line.kind !== 'pay' && line.kind !== 'pay_rounding',
      );
  return { ...f, claims, workerDays, pay, costLines };
}

describe('worker pay honours the claim cover choice', { timeout: 240_000 }, () => {
  it('pays the per diem or the claim for each day, never both, and holds an undecided day', () => {
    const f = setup();
    // Per diem worker units: A (per diem chosen) and D (no claim). B skipped, C held.
    expect(f.workerDays()).toEqual([A, D]);
    const { held } = workerExtraChargesWithHolds(f.sqlite, {
      projectId: f.project.id,
      workerId: f.worker.userId,
      days: [A, B, C, D],
    });
    expect(held.map((hold) => [hold.date, hold.expenseId, hold.reason])).toEqual([
      [B, f.claims.b, 'claim_chosen'],
      [C, f.claims.c, 'choice_pending'],
    ]);

    // My Pay: hours 4 x 8 h x 30.00 + per diem 2 x 40.00; claims B and C, never A.
    expect(f.pay()).toMatchObject({
      estimatedApprovedMinor: String(4 * 8 * 3000 + 2 * 4000),
      approvedReimbursementMinor: String(4500 + 3500),
    });
    // Finance can no longer record a refund of the claim covered by the per diem.
    expect(() =>
      f.v3.recordReimbursement(f.finance, { expenseId: f.claims.a, reference: 'REF-A' }),
    ).toThrow(/per diem/u);

    // Finance engine cost lines follow the same rule.
    const lines = f.costLines();
    expect(
      lines
        .filter((line) => line.kind === 'extra')
        .map((line) => [line.date, line.amountMinor])
        .sort(),
    ).toEqual([
      [A, '4000'],
      [D, '4000'],
    ]);
    const claimLines = lines.filter((line) => line.kind === 'expense_refund');
    expect(claimLines.map((line) => line.source.id).sort()).toEqual(
      [f.claims.b, f.claims.c].sort(),
    );
    expect(claimLines.find((line) => line.source.id === f.claims.b)!.flags).not.toContain(
      'claim_replaced',
    );
    expect(claimLines.find((line) => line.source.id === f.claims.c)!.flags).toEqual(
      expect.arrayContaining(['claim_replaced', 'to_decide']),
    );

    // The owner decides C: pay the per diem. The day is released and the claim drops out.
    f.repository.chooseClaimCover(f.owner, f.claims.c, 'per_diem');
    expect(f.workerDays()).toEqual([A, C, D]);
    expect(f.pay()).toMatchObject({
      estimatedApprovedMinor: String(4 * 8 * 3000 + 3 * 4000),
      approvedReimbursementMinor: '4500',
    });
    expect(
      f
        .costLines()
        .filter((line) => line.kind === 'expense_refund')
        .map((line) => line.source.id),
    ).toEqual([f.claims.b]);
  });

  it('keeps a settled period as it was paid and refuses a choice that would change it', () => {
    const f = setup();
    const period = {
      workerId: f.worker.userId,
      projectId: f.project.id,
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
    };
    const settled = f.v3.settleCompensation(f.finance, period);
    const total = settled.reduce((sum, row) => sum + BigInt(row.amountMinor), 0n);
    // Hours + per diem A and D only (B skipped, C held), frozen with the period.
    expect(total).toBe(BigInt(4 * 8 * 3000 + 2 * 4000));
    const audit = f.sqlite
      .prepare(
        "SELECT details_json FROM audit_event WHERE action='compensation.settle' ORDER BY rowid DESC LIMIT 1",
      )
      .get() as { details_json: string };
    expect(
      (
        JSON.parse(audit.details_json).claimCoverHeld as Array<{ date: string; reason: string }>
      ).map((hold) => [hold.date, hold.reason]),
    ).toEqual([
      [B, 'claim_chosen'],
      [C, 'choice_pending'],
    ]);

    // C was settled without its per diem: the claim stays the payment.
    expect(() => f.repository.chooseClaimCover(f.owner, f.claims.c, 'per_diem')).toThrow(
      /already settled without the per diem/u,
    );
    // A was settled with its per diem: its claim cannot be paid too.
    expect(() => f.repository.chooseClaimCover(f.owner, f.claims.a, 'claim')).toThrow(
      /already settled with the per diem/u,
    );
    // A new claim on a settled day the per diem already paid: still undecided, the per
    // diem stays paid (frozen), and the claim cannot be chosen on top.
    const late = f.expense(D, 'EUR', 2000n, { category: 'meals' });
    expect(f.workerDays()).toEqual([A, D]);
    expect(() => f.repository.chooseClaimCover(f.owner, late, 'claim')).toThrow(
      /already settled with the per diem/u,
    );

    // Same days, same pay; a retry of the settlement is idempotent.
    const again = f.v3.settleCompensation(f.finance, period);
    expect(again.map((row) => [row.id, row.amountMinor])).toEqual(
      settled.map((row) => [row.id, row.amountMinor]),
    );
    expect(
      f
        .costLines()
        .filter((line) => line.kind === 'extra')
        .map((line) => line.date)
        .sort(),
    ).toEqual([A, D]);
  });
});
