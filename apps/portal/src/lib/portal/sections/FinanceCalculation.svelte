<script lang="ts" module>
  /** Session cache of calculation requests, keyed by the full URL (plan 08 11). */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- request cache, not state
  const calculationCache = new Map<string, unknown>();
</script>

<script lang="ts">
  /**
   * "The calculation" behind one figure (plan 08 10.1): grouped lines that open into their
   * days, each day linking to its time entry or expense, plus "Download this list". Used by
   * the Money breakdown, the project page and the invoice lists. `query` names the scope
   * (currency, period, and a row, project or invoice); the server refuses everyone without
   * finance access.
   */
  import { base } from '$app/paths';
  import type { PortalLocale } from '../../portal-i18n';
  import { moneyText, type MoneyCopyKey } from '../money-copy';
  import type { FinanceLineData, FinanceLineGroupData } from '../finance-engine-types';
  import { financeDate, financeLineText, financeRecordHref } from '../finance-line-text';

  let {
    query,
    locale = 'en',
    money,
    id = '',
  }: {
    query: URLSearchParams;
    locale?: PortalLocale;
    money: (minor: unknown, currency?: string) => string;
    id?: string;
  } = $props();

  const t = (key: MoneyCopyKey, params: Record<string, string | number> = {}) =>
    moneyText(locale, key, params);
  const text = $derived(financeLineText(locale, money));

  let groups = $state<FinanceLineGroupData[] | null>(null);
  let failed = $state(false);
  let loadId = 0;
  let daysFailed = $state(false);
  let openGroup = $state<string | null>(null);
  let days = $state<FinanceLineData[] | null>(null);

  async function fetchJson<T>(params: URLSearchParams): Promise<T> {
    const url = `${base}/app/api/finance/lines?${params.toString()}`;
    if (calculationCache.has(url)) return calculationCache.get(url) as T;
    const response = await fetch(url, { headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error(String(response.status));
    const body = (await response.json()) as T;
    calculationCache.set(url, body);
    return body;
  }

  async function load() {
    const requestId = ++loadId;
    groups = null;
    failed = false;
    openGroup = null;
    days = null;
    try {
      const params = new URLSearchParams(query);
      params.set('group', '1');
      const result = await fetchJson<{ groups: FinanceLineGroupData[] }>(params);
      if (requestId === loadId) groups=result.groups;
    } catch {
      if (requestId===loadId) failed = true;
    }
  }

  $effect(() => {
    void query.toString();
    void load();
  });

  async function toggleGroup(group: FinanceLineGroupData) {
    if (openGroup === group.key) {
      openGroup = null;
      days = null;
      return;
    }
    openGroup = group.key;
    days = null;
    const params = new URLSearchParams(query);
    params.set('groupKey', group.key);
    const requestId = loadId;
    daysFailed=false;
    try {
      const result = await fetchJson<{ lines: FinanceLineData[] }>(params);
      if (openGroup===group.key && requestId===loadId) days=result.lines;
    } catch {
      if (openGroup===group.key && requestId===loadId) daysFailed=true;
    }
  }

  const downloadHref = $derived.by(() => {
    const params = new URLSearchParams(query);
    params.set('format', 'csv');
    params.set('lang', locale);
    params.set('limit', '50');
    return `${base}/app/api/finance/lines?${params.toString()}`;
  });
</script>

<div class="calculation" data-finance-calculation={id}>
  {#if failed}
    <p class="calculation__error" role="alert">
      {t('loadFailed')}
      <button type="button" class="secondary-button" onclick={load}>{t('loadFailedFix')}</button>
    </p>
  {:else if groups === null}
    <p class="calculation__muted" aria-live="polite">{t('loading')}</p>
  {:else}
    <ul class="calculation__groups">
      {#each groups as group (group.key)}
        <li data-finance-group={group.kind} class:cost={group.side === 'cost'}>
          <button
            type="button"
            class="calculation__group"
            aria-expanded={openGroup === group.key}
            onclick={() => toggleGroup(group)}
          >
            <span>{text.groupText(group)}</span>
            {#if text.rateNote(group)}<small>{text.rateNote(group)}</small>{/if}
            {#if text.clientOnly(group, groups)}<small>{t('lineClientOnly')}</small>{/if}
            {#if group.state === 'estimate'}<small class="tag" title={t('estimateHelp')}
                >{t('estimate')}</small
              >{/if}
            {#if group.flags.includes('to_decide')}<small class="tag" title={t('toDecideHelp')}
                >{t('rowToDecide')}</small
              >{/if}
          </button>
          {#if openGroup === group.key}
            {#if daysFailed}<p role="alert">{t('loadFailed')}</p>{:else if days === null}
              <p class="calculation__muted">{t('loading')}</p>
            {:else}
              <ul class="calculation__days">
                {#each days as line (line.id)}
                  {@const href = financeRecordHref(base, locale, line)}
                  <li>
                    {#if href}<a {href}>{financeDate(locale, line.date)}</a>{:else}<span
                        >{financeDate(locale, line.date)}</span
                      >{/if}
                    {#if href}<a href={href} aria-label={financeDate(locale,line.date)+' · '+money(line.amountMinor,line.currency)}>{money(line.amountMinor, line.currency)}</a>{:else}<span>{money(line.amountMinor, line.currency)}</span>{/if}
                    {#if line.rate}<small
                        >{t('rateNote', {
                          amount: money(line.convertedMinor, line.convertedCurrency),
                          rate: line.rate,
                          date: financeDate(locale, line.rateDate),
                        })}</small
                      >{/if}
                  </li>
                {/each}
              </ul>
            {/if}
          {/if}
        </li>
      {/each}
    </ul>
    <a class="calculation__download" href={downloadHref} download data-finance-download
      >{t('download')}</a
    >
  {/if}
</div>

<style>
  .calculation {
    display: grid;
    gap: 0.4rem;
    min-width: 0;
  }
  .calculation__muted {
    color: var(--ja-steel, #5b6573);
    margin: 0;
  }
  .calculation__error {
    color: #b42318;
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    align-items: center;
    margin: 0;
  }
  .calculation__groups,
  .calculation__days {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.4rem;
  }
  .calculation__groups > li {
    padding: 0.5rem 0.7rem;
    border-left: 3px solid #0f766e;
    background: var(--ja-surface, #f6f7f9);
    border-radius: 6px;
    overflow-wrap: anywhere;
  }
  .calculation__groups > li.cost {
    border-left-color: #92400e;
  }
  .calculation__group {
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
  .calculation__group small {
    color: var(--ja-steel, #5b6573);
    font-weight: 400;
  }
  .calculation__group:focus-visible {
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
  .calculation__days {
    margin-top: 0.4rem;
    padding-left: 0.8rem;
  }
  .calculation__days li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem 1rem;
  }
  .calculation__days li a {
    color: var(--ja-link, #0b5cad);
  }
  .calculation__days small {
    flex-basis: 100%;
    color: var(--ja-steel, #5b6573);
  }
  .calculation__download {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--ja-link, #0b5cad);
  }
</style>
