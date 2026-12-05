import { afterEach, describe, expect, it } from 'vitest';
import { AssignmentExtrasRepository, costPayCurrency, invoiceCostLines, quantityOf } from '@ja/database';
import {
  closeFinanceEngineFixture,
  createFinanceEngineFixture,
  type FinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

/**
 * R4 on R1 (plan 08 sections 3.2, 3.3, 4.2; plan 02 sections 1, 2.3, 10, 11): the engine reads
 * the pay currency, the named Extras items and the expense quantity that R1 stores.
 */
const fixtures: FinanceEngineFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeFinanceEngineFixture));

function setup() {
  const f = createFinanceEngineFixture({ weeklyRules: false });
  fixtures.push(f);
  return f;
}

describe('finance engine on the R1 terms', () => {
  it('reads the pay currency from project_member.pay_currency (NULL = project currency)', () => {
    const f = setup();
    const input = { projectId: f.project.id, workerId: f.worker.userId, date: '2026-11-10', projectCurrency: 'EUR' };
    expect(costPayCurrency(f.sqlite, input)).toBe('EUR');
    f.payCurrency('USD');
    expect(costPayCurrency(f.sqlite, input)).toBe('USD');
  });

  it('names each Extras item on its income and cost lines; a client-only item has no cost', () => {
    const f = setup();
    new AssignmentExtrasRepository(f.sqlite).set(f.owner, {
      projectMemberId: f.member.id,
      expectedVersion: 0,
      items: [
        { kind: 'hotel', counted: 'day', clientUnitMinor: '2000', workerUnitMinor: '1500' },
        { kind: 'other', name: 'Tools', counted: 'day', clientUnitMinor: '1000', workerUnitMinor: null },
      ],
    });
    f.time('2026-11-09', 480);
    f.time('2026-11-10', 480);
    const lines = f.engine().projectEconomics(f.project.id, '2026-11-09', '2026-11-10', f.finance).lines;
    const extras = lines
      .filter((line) => line.kind === 'extra')
      .map((line) => [line.side, line.extraKind, line.name, line.date, line.amountMinor])
      .sort((a, b) => String(a).localeCompare(String(b)));
    expect(extras).toEqual([
      ['cost', 'hotel', 'Hotel allowance', '2026-11-09', '1500'],
      ['cost', 'hotel', 'Hotel allowance', '2026-11-10', '1500'],
      ['income', 'hotel', 'Hotel allowance', '2026-11-09', '2000'],
      ['income', 'hotel', 'Hotel allowance', '2026-11-10', '2000'],
      ['income', 'other', 'Tools', '2026-11-09', '1000'],
      ['income', 'other', 'Tools', '2026-11-10', '1000'],
    ]);
    // Two items of the "allowance" invoice slot on one day are two lines, never one.
    const ids = lines.filter((line) => line.kind === 'extra').map((line) => `${line.side}:${line.source.id}`);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('carries the expense quantity x unit on the cost line and on the draft cost', () => {
    const f = setup();
    const row = f.repository.createExpense(f.worker, {
      projectId: f.project.id,
      spentOn: '2026-11-10',
      vendor: 'Canteen',
      category: 'meals',
      description: 'Lunches',
      currency: 'EUR',
      amountMinor: 4500n,
      quantity: 3,
      unitAmountMinor: 1500n,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    f.sqlite
      .prepare(
        `UPDATE expense SET approval_state='approved',finance_approved_at='2026-12-03T00:00:00Z',
           commercial_classification_state='legacy_classified',client_treatment='non_billable',
           billing_treatment='non_billable',billing_state='unlocked',
           project_currency_amount_minor=amount_minor,reimbursement_amount_minor=amount_minor
         WHERE id=?`,
      )
      .run(row.id);
    const lines = f.engine().projectEconomics(f.project.id, '2026-11-10', '2026-11-10', f.finance).lines;
    const cost = lines.find((line) => line.side === 'cost' && line.source.id === row.id);
    expect(cost).toMatchObject({ kind: 'expense_refund', quantity: '3', unit: 'unit', unitMinor: '1500', amountMinor: '4500' });
    expect(invoiceCostLines(f.sqlite, 'no-such-invoice')).toEqual([]);
  });

  it('splits an amount into quantity x unit only when it divides exactly (never rounded)', () => {
    expect(quantityOf(4500n, 3)).toEqual({ quantity: '3', unit: 'unit', unitMinor: '1500' });
    expect(quantityOf(1000n, 3)).toEqual({ quantity: '1', unit: 'unit', unitMinor: '1000' });
    expect(quantityOf(1000n, null)).toEqual({ quantity: '1', unit: 'unit', unitMinor: '1000' });
  });
});
