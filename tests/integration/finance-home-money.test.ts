import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearFinanceEngineCache,
  moneyFinanceSummary,
} from '../../apps/portal/src/lib/server/finance-engine-api.ts';
import {
  closeFinanceEngineFixture,
  createFinanceEngineFixture,
  type FinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

/**
 * R4 plan 08 10.5: Home never computes its own figure. "This month" on Home and the Money
 * page without a period read the same summary; every Home figure opens Money with the
 * matching tile and tab.
 */
const fixtures: FinanceEngineFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeFinanceEngineFixture));

describe('Home "This month" = Money', () => {
  it('returns the same summary for Home and for Money without a period', () => {
    clearFinanceEngineCache();
    const f = createFinanceEngineFixture({ r4Schema: true });
    fixtures.push(f);
    f.setup({ roundHoursUp: false });
    f.time('2026-12-01', 480);
    f.time('2026-12-02', 300);
    const context = { sqlite: f.sqlite, repository: f.repository, v3: f.v3, principal: f.owner } as never;
    const home = moneyFinanceSummary(context, 'this_month', '2026-12-04');
    const money = moneyFinanceSummary(context, null, '2026-12-04');
    expect(home).not.toBeNull();
    expect(home!.currencies[0]!.incomeMinor).not.toBe('0');
    expect(JSON.stringify(home)).toBe(JSON.stringify(money));
    const worker = moneyFinanceSummary({ ...(context as object), principal: f.worker } as never, 'this_month');
    expect(worker).toBeNull();
  });

  it('wires Home to that summary and links each figure to its Money tile and tab', () => {
    const load = readFileSync('apps/portal/src/routes/app/+page.server.ts', 'utf8');
    expect(load).toContain("financeMonth: moneyFinanceSummary(context, 'this_month')");
    const panel = readFileSync('apps/portal/src/lib/portal/sections/FinanceMonthPanel.svelte', 'utf8');
    for (const tile of ['income', 'cost', 'profit'])
      expect(panel).toContain(`data-finance-month-metric="${tile}"`);
    expect(panel).toContain('open: tile');
    expect(panel).toContain('by: TILE_TAB[tile]');
    expect(panel).toContain('data-finance-month-open');
    const money = readFileSync('apps/portal/src/lib/portal/sections/MoneyOverview.svelte', 'utf8');
    expect(money).toContain("initial.get('open')");
    expect(money).toContain("initial.get('by')");
  });
});
