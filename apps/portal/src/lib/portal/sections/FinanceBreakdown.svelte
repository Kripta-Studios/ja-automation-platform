<script lang="ts">
  /**
   * R4 breakdown panel (plan 08 10.1 / 10.7): tabs By project · client · month · invoice ·
   * worker, rows Name · Income · Cost · Profit · Margin, and under each row "the calculation"
   * (grouped lines that open into their days). Loaded lazily from the finance endpoints, one
   * request at a time (the previous one is cancelled), cached for the session by query.
   * Owner / finance / auditor only: the server refuses everyone else.
   */
  import { base } from '$app/paths';
  import { untrack } from 'svelte';
  import type { PortalLocale } from '../../portal-i18n';
  import { moneyText, type MoneyCopyKey } from '../money-copy';
  import {
    FINANCE_BREAKDOWN_TABS,
    type FinanceBreakdownBy,
    type FinanceBreakdownData,
    type FinanceBreakdownRowData,
  } from '../finance-engine-types';
  import { financePercent } from '../finance-line-text';
  import FinanceCalculation from './FinanceCalculation.svelte';

  let {
    currency,
    period,
    by = $bindable('project'),
    tabs = FINANCE_BREAKDOWN_TABS,
    projectId = null,
    initialRow = null,
    locale = 'en',
    money,
    onTab,
  }: {
    currency: string;
    period: { key: string; from: string; to: string };
    by?: FinanceBreakdownBy;
    tabs?: readonly FinanceBreakdownBy[];
    projectId?: string | null;
    /** Row opened on first load (`&row=` in the URL, e.g. an invoice from the invoice list). */
    initialRow?: string | null;
    locale?: PortalLocale;
    money: (minor: unknown, currency?: string) => string;
    onTab?: (by: FinanceBreakdownBy) => void;
  } = $props();

  const t = (key: MoneyCopyKey, params: Record<string, string | number> = {}) =>
    moneyText(locale, key, params);
  const tabKey: Record<FinanceBreakdownBy, MoneyCopyKey> = {
    project: 'tabProject',
    client: 'tabClient',
    month: 'tabMonth',
    invoice: 'tabInvoice',
    worker: 'tabWorker',
  };
  const fixedLabel: Record<string, MoneyCopyKey> = {
    not_invoiced: 'rowNotInvoiced',
    not_billable: 'rowNotBilled',
    outside: 'rowOutside',
    invoiced_outside: 'rowOutsideIncome',
    no_worker: 'rowNoWorker',
  };

  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- request cache, not state
  const cache = new Map<string, unknown>();
  let controller: AbortController | null = null;
  let breakdown = $state<FinanceBreakdownData | null>(null);
  let failed = $state(false);
  let loading = $state(false);
  let openRow = $state<string | null>(null);
  type Figure = 'income' | 'cost' | 'profit' | 'margin';
  let figure = $state<Figure | null>(null);
  let pendingRow: string | null = untrack(() => initialRow);

  const common = $derived(() => {
    const query = new URLSearchParams({ currency, period: period.key });
    if (period.key === 'custom') {
      query.set('from', period.from);
      query.set('to', period.to);
    }
    if (projectId) query.set('projectId', projectId);
    return query;
  });

  async function fetchJson<T>(path: string, query: URLSearchParams): Promise<T> {
    const url = `${base}/app/api/finance/${path}?${query.toString()}`;
    if (cache.has(url)) return cache.get(url) as T;
    controller?.abort();
    controller = new AbortController();
    const response = await fetch(url, { signal: controller.signal, headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error(String(response.status));
    const body = (await response.json()) as T;
    cache.set(url, body);
    return body;
  }

  let loadId = 0;
  async function loadTab(next: FinanceBreakdownBy) {
    const requestId = ++loadId;
    loading = true;
    failed = false;
    openRow = null;
    figure = null;
    try {
      const query = common();
      query.set('by', next);
      query.set('limit', '100');
      const result = await fetchJson<FinanceBreakdownData>('breakdown', query);
      if (requestId !== loadId) return;
      breakdown = result;
      if (pendingRow && breakdown.rows.some((row) => row.key === pendingRow)) openRow = pendingRow;
      pendingRow = null;
    } catch (error) {
      if (requestId === loadId && (error as Error).name !== 'AbortError') failed = true;
    } finally {
      if (requestId === loadId) loading = false;
    }
  }

  $effect(() => {
    void loadTab(by);
  });

  function chooseTab(next: FinanceBreakdownBy) {
    if (next === by) return;
    by = next;
    onTab?.(next);
  }

  function toggleRow(row: FinanceBreakdownRowData, next:Figure|null=null) {
    openRow = openRow === row.key && figure === next ? null : row.key;
    figure = next;
  }

  const calculationQuery = (rowKey: string) => {
    const query = common();
    if (rowKey) {
      query.set('by', by);
      query.set('row', rowKey);
    }
    if (figure === 'income' || figure === 'cost') query.set('side',figure);
    return query;
  };

  const percent = (bps: string | null) => financePercent(locale, bps);
  const big = (value: string | null | undefined) => BigInt(value ?? '0');
  const monthName = (key: string) =>
    /^\d{4}-\d{2}$/u.test(key)
      ? new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
          new Date(`${key}-01T00:00:00Z`),
        )
      : key;
  const rowName = (row: FinanceBreakdownRowData) =>
    row.fixed ? t(fixedLabel[row.key] ?? 'rowNotInvoiced') : by === 'month' ? monthName(row.key) : (row.label ?? '—');
</script>

<section class="breakdown" id="finance-breakdown" aria-labelledby="finance-breakdown-title" data-finance-breakdown>
  <h3 id="finance-breakdown-title" class="sr-only">{t(tabKey[by])}</h3>
  <div class="breakdown__tabs" role="tablist" aria-label={currency}>
    {#each tabs as tab (tab)}
      <button
        type="button"
        role="tab"
        aria-selected={by === tab}
        class:active={by === tab}
        onclick={() => chooseTab(tab)}
        data-finance-tab={tab}>{t(tabKey[tab])}</button
      >
    {/each}
  </div>
  <label class="breakdown__select">
    <span class="sr-only">{t(tabKey[by])}</span>
    <select value={by} onchange={(event) => chooseTab(event.currentTarget.value as FinanceBreakdownBy)} data-finance-tab-select>
      {#each tabs as tab (tab)}<option value={tab}>{t(tabKey[tab])}</option>{/each}
    </select>
  </label>

  {#if loading && !breakdown}
    <p class="breakdown__muted" aria-live="polite">{t('loading')}</p>
  {:else if failed}
    <p class="breakdown__error" role="alert">
      {t('loadFailed')}
      <button type="button" class="secondary-button" onclick={() => loadTab(by)}>{t('loadFailedFix')}</button>
    </p>
  {:else if breakdown}
    {#if breakdown.rows.length === 0}
      <p class="breakdown__muted">{t('noIncome')}</p>
    {:else}
      <table class="breakdown__table" data-finance-breakdown-table={breakdown.by}>
        <thead>
          <tr>
            <th scope="col">{t('colName')}</th>
            <th scope="col" class="num">{t('income')}</th>
            <th scope="col" class="num">{t('costTile')}</th>
            <th scope="col" class="num">{t('profit')}</th>
            <th scope="col" class="num">{t('marginPct')}</th>
          </tr>
        </thead>
        <tbody>
          {#each breakdown.rows as row (row.key)}
            <tr class:breakdown__summary-row={row.fixed} data-finance-row={row.key}>
              <th scope="row">
                <button
                  type="button"
                  class="breakdown__row-button"
                  aria-expanded={openRow === row.key}
                  onclick={() => toggleRow(row)}
                  ><strong>{rowName(row)}</strong>
                  {#if row.sublabel}<small>{row.sublabel}</small>{/if}
                  {#if row.excludedFromProfit}<small>{t('outsideHelp', { amount: money(row.costMinor, currency) })}</small>{/if}
                  {#if row.flags.includes('old_cost_rule')}<small class="tag" title={t('costOldHelp')}>{t('costOld')}</small>{/if}
                  <small class="breakdown__open">{openRow === row.key ? t('hideCalc') : t('seeCalc')}</small></button
                >
              </th>
              {#each (['income','cost','profit','margin'] as const) as metric}
                {@const value = metric === 'income' ? row.incomeMinor : metric === 'cost' ? row.costMinor : metric === 'profit' ? row.profitMinor : row.marginBps}
                {@const label = t(metric === 'cost' ? 'costTile' : metric === 'margin' ? 'marginPct' : metric)}
                {@const formatted = metric === 'margin' ? percent(value) : money(value, currency)}
                <td class="num" class:neg={metric === 'profit' && big(value)<0n} data-label={label}>
                  {#if value === null}—{:else}
                    <button class="breakdown__value" type="button" aria-expanded={openRow===row.key && figure===metric}
                      aria-label={rowName(row)+' · '+label+' · '+formatted} data-finance-value={metric}
                      onclick={() => toggleRow(row,metric)}>{formatted}</button>
                  {/if}
                  {#if metric === 'profit' && row.state === 'estimate'}<small class="tag" title={t('estimateHelp')}>{t('estimate')}</small>{/if}
                </td>
              {/each}
            </tr>
            {#if openRow === row.key}
              <tr class="breakdown__calc-row">
                <td colspan="5">
                  {#if (figure==='margin' || figure==='profit') && row.incomeMinor!==null && row.profitMinor!==null}
                    <p data-row-calculation>{t('income')} {money(row.incomeMinor,currency)} − {t('costTile')} {money(row.costMinor,currency)} = {t('profit')} {money(row.profitMinor,currency)}{#if figure==='margin' && row.marginBps!==null}{' · '}{t('marginPct')} {percent(row.marginBps)}{/if}</p>
                  {/if}
                  <FinanceCalculation query={calculationQuery(row.key)} {locale} {money} id={row.key} />
                </td>
              </tr>
            {/if}
          {/each}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{currency}</th>
            {#each (['income', 'cost', 'profit', 'margin'] as const) as metric}
              {@const value = metric === 'income' ? breakdown.total.incomeMinor : metric === 'cost' ? breakdown.total.costMinor : metric === 'profit' ? breakdown.total.profitMinor : breakdown.total.marginBps}
              {@const label = t(metric === 'cost' ? 'costTile' : metric === 'margin' ? 'marginPct' : metric)}
              <td class="num" data-label={label}>{#if value === null}—{:else}
                <button class="breakdown__value" type="button" aria-label={currency + ' · ' + label}
                  aria-expanded={openRow === '' && figure === metric} data-finance-total={metric}
                  onclick={() => { openRow = openRow === '' && figure === metric ? null : ''; figure = metric; }}>
                  {metric === 'margin' ? percent(value) : money(value, currency)}
                </button>{/if}</td>
            {/each}
          </tr>
        </tfoot>
      </table>
      {#if openRow === ''}
        {#if figure === 'profit' || figure === 'margin'}
          <p>{t('income')} {money(breakdown.total.incomeMinor, currency)} − {t('costTile')} {money(breakdown.total.costMinor, currency)} = {t('profit')} {money(breakdown.total.profitMinor, currency)}</p>
          {#if figure === 'margin'}<p>{t('profit')} ÷ {t('income')} × 100 = {percent(breakdown.total.marginBps)}</p>{/if}
        {/if}
        <FinanceCalculation query={calculationQuery('')} {locale} {money} id="total" />
      {/if}
    {/if}
  {/if}
</section>

<style>
  .breakdown__value { font:inherit; color:inherit; background:none; border:0; padding:.25rem; cursor:pointer; text-decoration:underline; text-underline-offset:.2em; }
  .breakdown {
    display: grid;
    gap: 0.75rem;
    padding: 1rem;
    border: 1px solid var(--ja-line, #d9dee5);
    border-radius: 12px;
    background: var(--ja-white, #fff);
    min-width: 0;
  }
  .breakdown__tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .breakdown__tabs button {
    min-height: 44px;
    padding: 0 1rem;
    border-radius: 999px;
    border: 1px solid var(--ja-control-border, #b8c0cc);
    background: var(--ja-white, #fff);
    color: var(--ja-ink, #1c2430);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .breakdown__tabs button.active {
    background: var(--ja-ink, #1c2430);
    border-color: var(--ja-ink, #1c2430);
    color: #fff;
  }
  .breakdown__select {
    display: none;
  }
  .breakdown__select select {
    min-height: 44px;
    width: 100%;
    font: inherit;
    border-radius: 8px;
    border: 1px solid var(--ja-control-border, #b8c0cc);
    padding: 0 0.7rem;
    background: var(--ja-white, #fff);
  }
  .breakdown__muted {
    color: var(--ja-steel, #5b6573);
    margin: 0;
  }
  .breakdown__error {
    color: #b42318;
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    align-items: center;
    margin: 0;
  }
  .breakdown__table {
    width: 100%;
    border-collapse: collapse;
  }
  .breakdown__table th,
  .breakdown__table td {
    padding: 0.6rem 0.7rem;
    border-bottom: 1px solid var(--ja-line, #e5e8ee);
    text-align: left;
    vertical-align: top;
  }
  .breakdown__table thead th {
    font-size: 0.85rem;
    color: var(--ja-steel, #5b6573);
    font-weight: 600;
  }
  .breakdown__table .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .breakdown__table .neg {
    color: #b42318;
    font-weight: 700;
  }
  .breakdown__summary-row th,
  .breakdown__summary-row td {
    background: var(--ja-surface, #f6f7f9);
  }
  .breakdown__table tfoot th,
  .breakdown__table tfoot td {
    font-weight: 700;
    border-bottom: 0;
  }
  .breakdown__row-button {
    display: grid;
    gap: 0.15rem;
    width: 100%;
    text-align: left;
    background: none;
    border: 0;
    padding: 0;
    font: inherit;
    color: inherit;
    cursor: pointer;
    min-height: 44px;
  }
  .breakdown__row-button small {
    color: var(--ja-steel, #5b6573);
    font-weight: 400;
  }
  .breakdown__open {
    color: var(--ja-link, #0b5cad) !important;
    text-decoration: underline;
  }
  .breakdown__row-button:focus-visible {
    outline: 2px solid var(--ja-ink, #1c2430);
    outline-offset: 2px;
  }
  .tag {
    display: inline-block;
    justify-self: start;
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    background: #fff4e5;
    color: #8a4b00 !important;
    font-size: 0.8rem;
    font-weight: 600 !important;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  @media (max-width: 480px) {
    .breakdown__tabs {
      display: none;
    }
    .breakdown__select {
      display: block;
    }
  }
  @media (max-width: 767px) {
    .breakdown {
      padding: 0.75rem;
    }
    .breakdown__table,
    .breakdown__table tbody,
    .breakdown__table tfoot,
    .breakdown__table tr,
    .breakdown__table th,
    .breakdown__table td {
      display: block;
      width: 100%;
      box-sizing: border-box;
    }
    .breakdown__table thead {
      display: none;
    }
    .breakdown__table tbody tr:not(.breakdown__calc-row),
    .breakdown__table tfoot tr {
      display: grid;
      grid-template-columns: 1fr 1fr;
      border: 1px solid var(--ja-line, #d9dee5);
      border-radius: 12px;
      margin-bottom: 0.6rem;
      padding: 0.3rem 0;
    }
    .breakdown__table tbody tr th,
    .breakdown__table tfoot tr th {
      grid-column: 1 / -1;
    }
    .breakdown__table th,
    .breakdown__table td {
      border: 0;
      padding: 0.3rem 0.8rem;
    }
    .breakdown__table td.num {
      display: grid;
      text-align: left;
      white-space: normal;
    }
    .breakdown__table td.num::before {
      content: attr(data-label);
      color: var(--ja-steel, #5b6573);
      font-size: 0.85rem;
    }
    .breakdown__calc-row td {
      padding: 0 0 0.6rem;
    }
  }
</style>
