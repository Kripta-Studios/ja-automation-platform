<script lang="ts">
  /**
   * Home "This month" (plan 08 10.5): Income · Cost · Profit per currency, the same summary and
   * cache as Money (Home never computes its own figure). Each figure opens Money with the
   * matching tile and tab already open.
   */
  import { homeText, type HomeCopyKey } from './home-copy';
  import { moneyText } from '../money-copy';
  import { TILE_TAB, type FinanceSummaryData } from '../finance-engine-types';

  let {
    summary,
    locale = 'en',
    base,
    money,
  }: {
    summary: FinanceSummaryData;
    locale?: 'en' | 'es' | 'pt';
    base: string;
    money: (minor: string | number | null | undefined, currency?: string) => string;
  } = $props();

  const h = (key: HomeCopyKey) => homeText(locale, key);
  const m = (key: Parameters<typeof moneyText>[1]) => moneyText(locale, key);
  const percent = (bps: string | null) =>
    bps === null
      ? ''
      : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(Number(bps) / 10_000);
  const href = (tile: 'income' | 'cost' | 'profit', currency: string) =>
    `${base}/app/finance?${new URLSearchParams({
      view: 'overview',
      period: 'this_month',
      open: tile,
      by: TILE_TAB[tile],
      currency,
      lang: locale,
    })}#finance-breakdown`;
</script>

<section class="finance-month" aria-labelledby="finance-month-title" data-finance-month>
  <header>
    <h2 id="finance-month-title">{h('homePanel')}</h2>
    <a href={href('profit', summary.currencies[0]?.currency ?? '')} data-finance-month-open>{h('homeOpen')}</a>
  </header>
  <div class="finance-month__rows">
    {#each summary.currencies as row (row.currency)}
      <div class="finance-month__row" data-finance-month-currency={row.currency}>
        {#if summary.currencies.length > 1}<h3>{row.currency}</h3>{/if}
        <a href={href('income', row.currency)} data-finance-month-metric="income"
          ><span>{m('income')}</span><strong><span class="ja-money">{money(row.incomeMinor, row.currency)}</span></strong></a
        >
        <a href={href('cost', row.currency)} data-finance-month-metric="cost"
          ><span>{m('costTile')}</span><strong><span class="ja-money">{money(row.costMinor, row.currency)}</span></strong></a
        >
        <a
          href={href('profit', row.currency)}
          class:negative={BigInt(row.profitMinor) < 0n}
          data-finance-month-metric="profit"
          ><span>{m('profit')}</span><strong
            ><span class="ja-money">{money(row.profitMinor, row.currency)}</span>
            {#if row.marginBps !== null}<em>{percent(row.marginBps)}</em>{/if}</strong
          >{#if row.estimate}<small>{m('estimate')}</small>{/if}</a
        >
      </div>
    {/each}
  </div>
</section>

<style>
  .finance-month {
    display: grid;
    gap: 0.75rem;
    margin: 1rem 0;
  }
  .finance-month header {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    align-items: baseline;
    justify-content: space-between;
  }
  .finance-month h2 {
    margin: 0;
    font-size: 1.2rem;
  }
  .finance-month h3 {
    grid-column: 1 / -1;
    margin: 0;
    font-size: 1rem;
  }
  .finance-month header a {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    color: var(--ja-link, #0b5cad);
  }
  .finance-month__rows {
    display: grid;
    gap: 0.75rem;
  }
  .finance-month__row {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.6rem;
  }
  .finance-month__row a {
    display: grid;
    gap: 0.2rem;
    padding: 0.8rem 1rem;
    border: 1px solid var(--ja-line, #d9dee5);
    border-radius: 12px;
    background: var(--ja-white, #fff);
    color: inherit;
    text-decoration: none;
    min-height: 44px;
    min-width: 0;
    /* Amounts never split: in a narrow tile the amount font shrinks instead. */
    container-type: inline-size;
  }
  .finance-month__row a:hover,
  .finance-month__row a:focus-visible {
    border-color: var(--ja-ink, #1c2430);
  }
  .finance-month__row a > span {
    font-weight: 600;
    color: var(--ja-steel, #5b6573);
  }
  .finance-month__row strong {
    font-size: clamp(0.95rem, 9cqi, 1.25rem);
    font-variant-numeric: tabular-nums;
  }
  .finance-month__row em {
    font-style: normal;
    font-size: 0.95rem;
    color: var(--ja-steel, #5b6573);
    margin-left: 0.3rem;
  }
  .finance-month__row small {
    justify-self: start;
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    background: #fff4e5;
    color: #8a4b00;
    font-size: 0.8rem;
    font-weight: 600;
  }
  .finance-month__row a.negative strong {
    color: #b42318;
  }
  @media (max-width: 600px) {
    .finance-month__row {
      grid-template-columns: 1fr;
    }
  }
</style>
