import { afterEach, describe, expect, it } from 'vitest';
import { recordCurrencyConversion } from '@ja/database';
import { projectHubData } from '../../apps/portal/src/lib/server/project-hub';
import {
  projectExpenseTotals,
  summarizeExpenseTotals,
} from '../../apps/portal/src/lib/server/project-expense-totals';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  liveB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture';

/** Item 26 (plan 06 section 10.5): two totals, never one mixed figure. */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

function seed(
  f: B5LifecycleSecurityFixture,
  id: string,
  input: {
    category: string;
    currency: string;
    amountMinor: number;
    charged: boolean;
    state?: string;
  },
) {
  const now = new Date().toISOString();
  f.sqlite
    .prepare(
      `INSERT INTO expense(id,project_id,worker_id,spent_on,category,currency,amount_minor,
         client_treatment,billing_treatment,who_paid,approval_state,created_at,updated_at,
         commercial_classification_state)
       VALUES(?,?,'b5-worker','2026-11-16',?,?,?,?,?,'worker',?,?,?,'classified')`,
    )
    .run(
      id,
      f.project.id,
      input.category,
      input.currency,
      input.amountMinor,
      input.charged ? 'reimbursable' : 'non_billable',
      input.charged ? 'reimbursable_at_cost' : 'internal_non_billable',
      input.state ?? 'approved',
      now,
      now,
    );
}

describe('project expense totals in the project currency', () => {
  it('shows "Charge to client" in EUR from stored conversions and "Worker only" in USD (Alesayi)', () => {
    const f = createB5LifecycleSecurityFixture();
    fixtures.push(f);
    const owner = stepUpB5Principal(f.sqlite, f.owner, 'expense-totals');
    // EUR project; the worker typed every amount in USD (363.96 USD in all).
    seed(f, 'visa', { category: 'visa', currency: 'USD', amountMinor: 10533, charged: true });
    seed(f, 'taxi', { category: 'taxi', currency: 'USD', amountMinor: 5006, charged: true });
    seed(f, 'bags', { category: 'baggage', currency: 'USD', amountMinor: 8857, charged: true });
    seed(f, 'meals', { category: 'meals', currency: 'USD', amountMinor: 12000, charged: false });
    // Left out: an unsent draft and a rejected claim.
    seed(f, 'draft', {
      category: 'taxi',
      currency: 'EUR',
      amountMinor: 999,
      charged: true,
      state: 'draft',
    });
    seed(f, 'rejected', {
      category: 'taxi',
      currency: 'EUR',
      amountMinor: 777,
      charged: true,
      state: 'rejected',
    });
    const convert = (id: string) =>
      recordCurrencyConversion(f.sqlite, owner, {
        sourceKind: 'expense',
        sourceId: id,
        targetCurrency: 'EUR',
        rate: '0.9',
        rateSource: 'manual',
        idempotencyKey: `conv-${id}`,
        expectedCurrentId: null,
      });
    const converted = ['visa', 'taxi', 'bags'].map((id) => BigInt(convert(id).targetAmountMinor));

    const totals = projectExpenseTotals(f.sqlite, f.project.id);
    expect(totals).toEqual({
      currency: 'EUR',
      clientMinor: converted.reduce((sum, value) => sum + value, 0n).toString(),
      clientCount: 3,
      clientReceipts: expect.arrayContaining(['visa', 'taxi', 'bags'].map((id, i) => expect.objectContaining({
        id, currency: 'USD', projectAmountMinor: converted[i]!.toString(),
      }))),
      clientNoRate: { count: 0, amounts: [] },
      workerOnly: [{ currency: 'USD', amountMinor: '12000' }],
      workerOnlyCount: 1,
      workerReceipts: [{id:'meals',date:'2026-11-16',category:'meals',currency:'USD',amountMinor:'12000'}],
    });
    expect(totals.clientReceipts).toHaveLength(3);
    const worker = liveB5Principal(f.sqlite, f.worker);
    const operational = projectHubData(
      { sqlite: f.sqlite, principal: worker } as never, f.project.id,
      { timezone: 'UTC' }, { financeVisible: false },
    );
    expect(operational.expenses.totals).toBeNull();
    expect(operational.expenses.people.every(person => person.receipts.length === 0)).toBe(true);
    const listed = projectHubData(
      { sqlite: f.sqlite, principal: owner } as never, f.project.id,
      { timezone: 'UTC' }, { financeVisible: false },
    ).expenses.people.find(person => person.workerId === f.worker.userId)!;
    expect(listed.receipts.map(row => row.id).sort()).toEqual(['bags','draft','meals','taxi','visa']);
    expect(listed.receipts.filter(row => row.inMonth).map(row => row.id)).not.toContain('draft');
    const contributions = listed.receipts.filter(row => row.currency === 'USD');
    expect(contributions.reduce((sum,row) => sum + BigInt(row.amountMinor),0n).toString())
      .toBe(listed.total.find(row => row.currency === 'USD')?.amountMinor);
    // Never the old mixed figure.
    expect(totals.clientMinor).not.toBe('36396');
  });

  it('leaves a charged expense with no conversion out of the total and counts it', () => {
    const f = createB5LifecycleSecurityFixture();
    fixtures.push(f);
    const owner = stepUpB5Principal(f.sqlite, f.owner, 'expense-totals-no-rate');
    seed(f, 'visa', { category: 'visa', currency: 'USD', amountMinor: 10533, charged: true });
    seed(f, 'taxi', { category: 'taxi', currency: 'USD', amountMinor: 5006, charged: true });
    seed(f, 'hotel', { category: 'hotel', currency: 'EUR', amountMinor: 20000, charged: true });
    seed(f, 'fuel', { category: 'fuel', currency: 'GBP', amountMinor: 3000, charged: false });
    seed(f, 'meals', { category: 'meals', currency: 'USD', amountMinor: 12000, charged: false });
    const visa = recordCurrencyConversion(f.sqlite, owner, {
      sourceKind: 'expense',
      sourceId: 'visa',
      targetCurrency: 'EUR',
      rate: '0.9',
      rateSource: 'manual',
      idempotencyKey: 'conv-visa-only',
      expectedCurrentId: null,
    });

    const totals = projectExpenseTotals(f.sqlite, f.project.id);
    expect(totals.clientMinor).toBe((BigInt(visa.targetAmountMinor) + 20000n).toString());
    expect(totals.clientCount).toBe(2);
    expect(totals.clientReceipts.map(row => row.id).sort()).toEqual(['hotel', 'visa']);
    expect(totals.clientNoRate).toEqual({
      count: 1,
      amounts: [{ currency: 'USD', amountMinor: '5006' }],
    });
    // Worker only stays per original currency: GBP and USD are never added.
    expect(totals.workerOnly).toEqual([
      { currency: 'GBP', amountMinor: '3000' },
      { currency: 'USD', amountMinor: '12000' },
    ]);
  });

  it('sums exactly in minor units and treats a malformed amount as absent', () => {
    expect(
      summarizeExpenseTotals('EUR', [
        {
          currency: 'EUR',
          amountMinor: '9007199254740993',
          projectAmountMinor: '9007199254740993',
          billable: true,
        },
        { currency: 'EUR', amountMinor: '7', projectAmountMinor: '7', billable: true },
        { currency: 'EUR', amountMinor: 'x', projectAmountMinor: null, billable: false },
      ]),
    ).toEqual({
      currency: 'EUR',
      clientMinor: '9007199254741000',
      clientCount: 2,
      clientReceipts: [],
      clientNoRate: { count: 0, amounts: [] },
      workerOnly: [],
      workerOnlyCount: 0,
      workerReceipts: [],
    });
  });
});
