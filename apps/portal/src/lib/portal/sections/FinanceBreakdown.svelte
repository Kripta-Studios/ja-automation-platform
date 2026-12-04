<script lang="ts">
  /**
   * R4 breakdown panel (plan 08 10.1 / 10.7): tabs By project · client · month · invoice ·
   * worker, rows Name · Income · Cost · Profit · Margin, and under each row "the calculation"
   * (grouped lines that open into their days). Loaded lazily from the finance endpoints, one
   * request at a time (the previous one is cancelled), cached for the session by query.
   * Owner / finance / auditor only: the server refuses everyone else.
   */
  import { base } from '$app/paths';
  import type { PortalLocale } from '../../portal-i18n';
  import { moneyText, type MoneyCopyKey } from '../money-copy';
  import {
    FINANCE_BREAKDOWN_TABS,
    type FinanceBreakdownBy,
    type FinanceBreakdownData,
    type FinanceBreakdownRowData,
    type FinanceLineData,
    type FinanceLineGroupData,
  } from '../finance-engine-types';

  let {
    currency,
    period,
    by = $bindable('project'),
    tabs = FINANCE_BREAKDOWN_TABS,
    projectId = null,
    locale = 'en',
    money,
    onTab,
  }: {
    currency: string;
    period: { key: string; from: string; to: string };
    by?: FinanceBreakdownBy;
    tabs?: readonly FinanceBreakdownBy[];
    projectId?: string | null;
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
    no_worker: 'rowNoWorker',
  };
  const kindLabel: Record<string, MoneyCopyKey> = {
    hours: 'kindRegular',
    overtime: 'kindOvertime',
    double_time: 'kindDoubleTime',
    travel: 'kindTravel',
    expense_recharge: 'kindExpense',
    company_expense: 'kindExpense',
    expense_refund: 'kindRefund',
    minimum_top_up: 'kindMinimum',
    milestone: 'kindMilestone',
    adjustment: 'kindAdjustment',
    credit_note: 'kindCreditNote',
    overhead: 'overheadLine',
    supplier_bill: 'kindExpense',
  };

  const cache = new Map<string, unknown>();
  let controller: AbortController | null = null;
  let breakdown = $state<FinanceBreakdownData | null>(null);
  let failed = $state(false);
  let loading = $state(false);
  let openRow = $state<string | null>(null);
  let groups = $state<FinanceLineGroupData[] | null>(null);
  let groupsFailed = $state(false);
  let openGroup = $state<string | null>(null);
  let days = $state<FinanceLineData[] | null>(null);

  const common = $derived(() => {
    const query = new URLSearchParams({ currency, period: period.key });
    if (period.key === 'custom') {
      query.set('from', period.from);
      query.set('to', period.to);
    }
    if (projectId) query.set('projectId', projectId);
    return query;
  });

  async function fetchJson<T>(path: string, query: URLSearchParams, cancel = true): Promise<T> {
    const url = `${base}/app/api/finance/${path}?${query.toString()}`;
    if (cache.has(url)) return cache.get(url) as T;
    if (cancel) {
      controller?.abort();
      controller = new AbortController();
    }
    const response = await fetch(url, { signal: cancel ? controller!.signal : undefined, headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error(String(response.status));
    const body = (await response.json()) as T;
    cache.set(url, body);
    return body;
  }

  async function loadTab(next: FinanceBreakdownBy) {
    loading = true;
    failed = false;
    openRow = null;
    groups = null;
    try {
      const query = common();
      query.set('by', next);
      query.set('limit', '100');
      breakdown = await fetchJson<FinanceBreakdownData>('breakdown', query);
    } catch (error) {
      if ((error as Error).name !== 'AbortError') failed = true;
    } finally {
      loading = false;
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

  async function toggleRow(row: FinanceBreakdownRowData) {
    if (openRow === row.key) {
      openRow = null;
      groups = null;
      return;
    }
    openRow = row.key;
    groups = null;
    groupsFailed = false;
    openGroup = null;
    days = null;
    try {
      const query = common();
      query.set('by', by);
      query.set('row', row.key);
      query.set('group', '1');
      const result = await fetchJson<{ groups: FinanceLineGroupData[] }>('lines', query, false);
      groups = result.groups;
    } catch {
      groupsFailed = true;
    }
  }

  async function toggleGroup(group: FinanceLineGroupData) {
    if (openGroup === group.key) {
      openGroup = null;
      days = null;
      return;
    }
    openGroup = group.key;
    days = null;
    const query = common();
    query.set('by', by);
    query.set('row', openRow ?? '');
    query.set('groupKey', group.key);
    try {
      const result = await fetchJson<{ lines: FinanceLineData[] }>('lines', query, false);
      days = result.lines;
    } catch {
      days = [];
    }
  }

  const downloadHref = (rowKey: string) => {
    const query = common();
    query.set('by', by);
    query.set('row', rowKey);
    query.set('format', 'csv');
    query.set('lang', locale);
    query.set('limit', '50');
    return `${base}/app/api/finance/lines?${query.toString()}`;
  };

  const percent = (bps: string | null) =>
    bps === null
      ? '—'
      : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(Number(bps) / 10_000);
  const big = (value: string | null | undefined) => BigInt(value ?? '0');
  const hours = (minutes: string) => {
    const value = Number(minutes);
    return value % 60 === 0 ? String(value / 60) : `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
  };
  const monthName = (key: string) =>
    /^\d{4}-\d{2}$/u.test(key)
      ? new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
          new Date(`${key}-01T00:00:00Z`),
        )
      : key;
  const rowName = (row: FinanceBreakdownRowData) =>
    row.fixed ? t(fixedLabel[row.key] ?? 'rowNotInvoiced') : by === 'month' ? monthName(row.key) : (row.label ?? '—');
  const dateText = (day: string | null) =>
    day
      ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
          new Date(`${day}T00:00:00Z`),
        )
      : '';

  function groupText(group: FinanceLineGroupData): string {
    const amount = money(group.amountMinor, group.currency);
    const name = group.workerName ?? '';
    if (group.side === 'cost' && ['hours', 'overtime', 'double_time', 'travel'].includes(group.kind) && group.unitMinor)
      return t('linePay', { name, hours: hours(group.quantity), rate: money(group.unitMinor, group.currency), amount });
    if (group.kind === 'pay_rounding' || group.kind === 'hours_rounding')
      return t('lineRounding', { time: hours(group.quantity), amount });
    if (group.kind === 'extra')
      return t('lineExtra', {
        item: t(group.extraKind === 'per_diem' ? 'kindPerDiem' : 'kindSafety'),
        name,
        qty: group.quantity,
        unit: money(group.unitMinor ?? '0', group.currency),
        amount,
      });
    if (group.kind === 'expense_refund')
      return t('lineRefund', { name, description: group.name ?? '', amount });
    const label = t(kindLabel[group.kind] ?? 'kindAdjustment');
    if (group.unit === 'minute' && group.unitMinor)
      return t('lineExtra', { item: label, name, qty: `${hours(group.quantity)} h`, unit: money(group.unitMinor, group.currency), amount });
    return [label, name || null, group.name, `= ${amount}`].filter(Boolean).join(' · ').replace(' · =', ' =');
  }

  function rateNote(group: { currency: string; convertedCurrency: string; convertedMinor: string | null; rateSource: string | null; rates: Array<{ rate: string; rateDate: string | null }> }) {
    if (group.currency === group.convertedCurrency || group.convertedMinor === null) return '';
    const converted = money(group.convertedMinor, group.convertedCurrency);
    if (group.rateSource === 'confirmed') return t('rateConfirmed', { amount: converted });
    const first = group.rates[0];
    if (!first) return '';
    return t('rateNote', {
      amount: converted,
      rate: group.rates.length > 1 ? `${first.rate} – ${group.rates.at(-1)!.rate}` : first.rate,
      date: group.rates.length > 1 ? `${dateText(first.rateDate)} – ${dateText(group.rates.at(-1)!.rateDate)}` : dateText(first.rateDate),
    });
  }

  /** "Client only: no cost" on income extras without a worker side for the same person. */
  const clientOnly = (group: FinanceLineGroupData, all: FinanceLineGroupData[]) =>
    group.side === 'income' &&
    group.kind === 'extra' &&
    !all.some((other) => other.side === 'cost' && other.kind === 'extra' && other.extraKind === group.extraKind && other.workerId === group.workerId);

  const recordHref = (line: FinanceLineData) =>
    line.source.kind === 'time'
      ? `${base}/app/time/${encodeURIComponent(line.source.id)}?lang=${locale}`
      : line.source.kind === 'expense'
        ? `${base}/app/expenses/${encodeURIComponent(line.source.id)}?lang=${locale}`
        : null;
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
            <tr class:fixed={row.fixed} data-finance-row={row.key}>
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
              <td class="num" data-label={t('income')}>{row.incomeMinor === null ? '—' : money(row.incomeMinor, currency)}</td>
              <td class="num" data-label={t('costTile')}>{money(row.costMinor, currency)}</td>
              <td class="num" class:neg={big(row.profitMinor) < 0n} data-label={t('profit')}
                >{row.profitMinor === null ? '—' : money(row.profitMinor, currency)}
                {#if row.state === 'estimate'}<small class="tag" title={t('estimateHelp')}>{t('estimate')}</small>{/if}</td
              >
              <td class="num" data-label={t('marginPct')}>{percent(row.marginBps)}</td>
            </tr>
            {#if openRow === row.key}
              <tr class="breakdown__calc-row">
                <td colspan="5">
                  {#if groupsFailed}
                    <p class="breakdown__error" role="alert">{t('loadFailed')}</p>
                  {:else if groups === null}
                    <p class="breakdown__muted" aria-live="polite">{t('loading')}</p>
                  {:else}
                    <ul class="breakdown__groups" data-finance-calculation={row.key}>
                      {#each groups as group (group.key)}
                        <li data-finance-group={group.kind} class:cost={group.side === 'cost'}>
                          <button type="button" class="breakdown__group" aria-expanded={openGroup === group.key} onclick={() => toggleGroup(group)}>
                            <span>{groupText(group)}</span>
                            {#if rateNote(group)}<small>{rateNote(group)}</small>{/if}
                            {#if clientOnly(group, groups)}<small>{t('lineClientOnly')}</small>{/if}
                            {#if group.state === 'estimate'}<small class="tag" title={t('estimateHelp')}>{t('estimate')}</small>{/if}
                            {#if group.flags.includes('to_decide')}<small class="tag" title={t('toDecideHelp')}>{t('rowToDecide')}</small>{/if}
                          </button>
                          {#if openGroup === group.key}
                            {#if days === null}
                              <p class="breakdown__muted">{t('loading')}</p>
                            {:else}
                              <ul class="breakdown__days">
                                {#each days as line (line.id)}
                                  {@const href = recordHref(line)}
                                  <li>
                                    {#if href}<a {href}>{dateText(line.date)}</a>{:else}<span>{dateText(line.date)}</span>{/if}
                                    <span>{money(line.amountMinor, line.currency)}</span>
                                    {#if line.rate}<small>{t('rateNote', { amount: money(line.convertedMinor, line.convertedCurrency), rate: line.rate, date: dateText(line.rateDate) })}</small>{/if}
                                  </li>
                                {/each}
                              </ul>
                            {/if}
                          {/if}
                        </li>
                      {/each}
                    </ul>
                    <a class="breakdown__download" href={downloadHref(row.key)} download data-finance-download>{t('download')}</a>
                  {/if}
                </td>
              </tr>
            {/if}
          {/each}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{currency}</th>
            <td class="num" data-label={t('income')}>{money(breakdown.total.incomeMinor, currency)}</td>
            <td class="num" data-label={t('costTile')}>{money(breakdown.total.costMinor, currency)}</td>
            <td class="num" data-label={t('profit')}>{money(breakdown.total.profitMinor, currency)}</td>
            <td class="num" data-label={t('marginPct')}>{percent(breakdown.total.marginBps)}</td>
          </tr>
        </tfoot>
      </table>
    {/if}
  {/if}
</section>

<style>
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
  .breakdown__table tr.fixed th,
  .breakdown__table tr.fixed td {
    background: var(--ja-surface, #f6f7f9);
  }
  .breakdown__table tfoot th,
  .breakdown__table tfoot td {
    font-weight: 700;
    border-bottom: 0;
  }
  .breakdown__row-button,
  .breakdown__group {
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
  .breakdown__row-button small,
  .breakdown__group small {
    color: var(--ja-steel, #5b6573);
    font-weight: 400;
  }
  .breakdown__open {
    color: var(--ja-link, #0b5cad) !important;
    text-decoration: underline;
  }
  .breakdown__row-button:focus-visible,
  .breakdown__group:focus-visible {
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
  .breakdown__groups,
  .breakdown__days {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.4rem;
  }
  .breakdown__groups > li {
    padding: 0.5rem 0.7rem;
    border-left: 3px solid #0f766e;
    background: var(--ja-surface, #f6f7f9);
    border-radius: 6px;
    overflow-wrap: anywhere;
  }
  .breakdown__groups > li.cost {
    border-left-color: #92400e;
  }
  .breakdown__days {
    margin-top: 0.4rem;
    padding-left: 0.8rem;
  }
  .breakdown__days li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem 1rem;
  }
  .breakdown__days li a {
    color: var(--ja-link, #0b5cad);
  }
  .breakdown__days small {
    flex-basis: 100%;
    color: var(--ja-steel, #5b6573);
  }
  .breakdown__download {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin-top: 0.4rem;
    color: var(--ja-link, #0b5cad);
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
  @media (max-width: 900px) {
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
