import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { looksLikeMoneyToken } from '../../apps/portal/src/lib/portal/money-token.ts';
import { paymentMoney } from '../../apps/portal/src/lib/portal/payment-money.ts';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** The CSS block of the first rule whose selector line is exactly `selector {`. */
function rule(source: string, selector: string): string {
  const start = source.indexOf(`${selector} {`);
  expect(start, `rule ${selector}`).toBeGreaterThanOrEqual(0);
  return source.slice(start, source.indexOf('}', start));
}

describe('amounts never wrap inside themselves', () => {
  it('detects whole formatted amounts only', () => {
    for (const value of [
      '$19,031.25',
      'EUR 1,080.00',
      'EUR 1,080.00',
      '1.080,00 €',
      '-US$ 70,00',
      'R$ 1.234,50',
      '1 234,50 CHF',
      '¥1,000',
    ])
      expect(looksLikeMoneyToken(value), value).toBe(true);
    for (const value of ['Paid', '2026-12-08', '3 projects', '$1.00 · €2.00', '12', '12:30', 'EUR'])
      expect(looksLikeMoneyToken(value), value).toBe(false);
  });

  it('formatter output keeps the currency glued to the number', () => {
    for (const [currency, locale] of [
      ['EUR', 'en-US'],
      ['EUR', 'es-ES'],
      ['USD', 'pt-BR'],
      ['CHF', 'fr-FR'],
    ] as const) {
      const text = paymentMoney('108000', currency, locale);
      expect(text, `${currency} ${locale}`).not.toMatch(/ /u);
    }
    expect(paymentMoney('x', 'EUR')).not.toMatch(/ /u);
  });

  it('ships a global .ja-money guard that beats break-anywhere rules', () => {
    const css = rule(read('apps/portal/src/styles/portal/primitives.css'), '[data-money]');
    expect(css).toContain('white-space: nowrap !important');
    expect(css).toContain('overflow-wrap: normal !important');
  });

  it('Home "Ready to invoice" amount is a whole token in its own grid column', () => {
    const source = read('apps/portal/src/lib/portal/sections/TodaySection.svelte');
    expect(rule(source, '  .home-inbox-value')).not.toMatch(/overflow-wrap:\s*anywhere/u);
    expect(source).toMatch(/class="home-inbox-value"[\s\S]{0,200}class="ja-money"/u);
    expect(rule(source, '  .home-inbox-source')).toContain('grid-template-columns');
    expect(rule(source, '  .home-inbox-copy')).not.toContain('grid-template-columns');
  });

  it('dedicated amount selectors do not break anywhere', () => {
    const sites: Array<[string, string]> = [
      ['apps/portal/src/lib/portal/sections/FinanceMonthPanel.svelte', '  .finance-month__row strong'],
      ['apps/portal/src/lib/portal/sections/OwnerFinanceDashboard.svelte', '  .overview-card strong'],
      ['apps/portal/src/lib/portal/sections/FinanceOverviewSection.svelte', '  .finance-overview__metric strong'],
      ['apps/portal/src/lib/portal/sections/ExpenseOverview.svelte', '  .ov-big'],
      ['apps/portal/src/routes/app/projects/[id]/+page.svelte', '  .hub-figure strong'],
      ['apps/portal/src/routes/app/projects/[id]/+page.svelte', '  .expense-totals dd'],
      ['apps/portal/src/routes/app/clients/[id]/+page.svelte', '  .client-figure strong'],
      ['apps/portal/src/lib/portal/ui/TableRegion.svelte', '  .ui-table-region-card-value'],
      ['apps/portal/src/styles/portal/dashboards.css', '.dashboard-currency-totals strong'],
    ];
    for (const [file, selector] of sites)
      expect(rule(read(file), selector), `${file} ${selector}`).not.toMatch(/overflow-wrap:\s*anywhere/u);
  });
});
