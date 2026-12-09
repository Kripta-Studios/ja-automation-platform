<script lang="ts">
  import { readyDetailHref, readyDetailCopy } from '$lib/portal/ready-detail';
  /**
   * Owner "Money" view: one period selector, five numbers per currency and a
   * per-project table with one-click drill-down. All amounts are exact minor-unit
   * strings computed server-side; currencies are never combined.
   */
  import { base } from '$app/paths';
  import type { PortalLocale } from '../../portal-i18n';
  import type { MoneyOverview } from '../money-overview-types';
  import { moneyPeriodKeys } from '../money-overview-types';
  import { readyToInvoiceHoursHref } from '../ready-to-invoice-link';
  import { moneyText, type MoneyCopyKey } from '../money-copy';
  import { page } from '$app/stores';
  import { pushState } from '$app/navigation';
  import MetricExplanation from '../ui/MetricExplanation.svelte';
  import FinanceBreakdown from './FinanceBreakdown.svelte';
  import {
    FINANCE_BREAKDOWN_TABS,
    TILE_TAB,
    type FinanceBreakdownBy,
    type FinanceOneCurrencyData,
    type FinanceSummaryData,
  } from '../finance-engine-types';
  import { base as appBase } from '$app/paths';
  import { financeDate } from '../finance-line-text';

  let {
    overview,
    locale = 'en',
    money,
    includeArchived = false,
    canEdit = true,
    finance = null,
  }: {
    overview: MoneyOverview;
    locale?: PortalLocale;
    money: (minor: unknown, currency?: string) => string;
    includeArchived?: boolean;
    /** Read-only roles (auditor) see facts only: no "Set rate" / "Invoice" actions. */
    canEdit?: boolean;
    /** R4 finance engine summary (Income / Cost / Profit); absent for viewers without it. */
    finance?: FinanceSummaryData | null;
  } = $props();

  type Tile = 'income' | 'cost' | 'profit';
  const tiles: readonly Tile[] = ['income', 'cost', 'profit'];
  const initial = $page.url.searchParams;
  let openTile = $state<Tile | null>(
    tiles.includes(initial.get('open') as Tile) ? (initial.get('open') as Tile) : null,
  );
  let openCurrency = $state<string | null>(initial.get('currency'));
  let openBy = $state<FinanceBreakdownBy>(
    FINANCE_BREAKDOWN_TABS.includes(initial.get('by') as FinanceBreakdownBy)
      ? (initial.get('by') as FinanceBreakdownBy)
      : 'project',
  );
  /** Row opened on arrival (`&row=`), e.g. an invoice opened from the invoice list. */
  const initialRow = initial.get('row');
  const engineFor = (currency: string) =>
    finance?.currencies.find((item) => item.currency === currency) ?? null;
  /** The URL keeps the open tile and tab (`&open=profit&by=project`) so Back and links work. */
  function remember() {
    const url = new URL($page.url);
    url.searchParams.delete('row');
    if (openTile) {
      url.searchParams.set('open', openTile);
      url.searchParams.set('by', openBy);
      if (openCurrency) url.searchParams.set('currency', openCurrency);
    } else {
      url.searchParams.delete('open');
      url.searchParams.delete('by');
      url.searchParams.delete('currency');
    }
    try {
      pushState(url, {});
    } catch {
      /* shallow routing unavailable (tests): the state still works */
    }
  }
  function chooseTile(tile: Tile, currency: string) {
    if (openTile === tile && openCurrency === currency) {
      openTile = null;
    } else {
      openTile = tile;
      openCurrency = currency;
      openBy = TILE_TAB[tile];
    }
    remember();
  }

  const t = (key: MoneyCopyKey, params: Record<string, string | number> = {}) =>
    moneyText(locale, key, params);

  // "Show everything in {currency} at today's rate" (plan 08 4.3): display only, estimate.
  const engineCurrencies = $derived(finance?.currencies.map((row) => row.currency) ?? []);
  let oneCurrency = $state('');
  let oneView = $state<FinanceOneCurrencyData | null>(null);
  let oneLoading = $state(false);
  let oneFailed = $state(false);
  async function showOneCurrency() {
    if (!finance) return;
    const target = oneCurrency || engineCurrencies[0] || '';
    if (!target) return;
    oneLoading = true;
    oneFailed = false;
    try {
      const query = new URLSearchParams({ period: finance.period.key, in: target });
      if (finance.period.key === 'custom') {
        query.set('from', finance.period.from);
        query.set('to', finance.period.to);
      }
      const response = await fetch(`${appBase}/app/api/finance/summary?${query}`, {
        headers: { accept: 'application/json' },
      });
      if (!response.ok) throw new Error(String(response.status));
      oneView = ((await response.json()) as { oneCurrency: FinanceOneCurrencyData }).oneCurrency;
    } catch {
      oneFailed = true;
    } finally {
      oneLoading = false;
    }
  }
  const lang = $derived(`lang=${locale}`);
  const big = (value: string | null | undefined) => BigInt(value ?? '0');
  const periodHref = (key: string) =>
    `${base}/app/finance?view=overview&period=${key}${includeArchived ? '&includeArchived=1' : ''}&${lang}`;
  const draftRegisterHref = (id: string) => base + '/app/billing?' + new URLSearchParams({project: id, stage: 'drafts', lang: locale});
  const projectHref = (id: string) => `${base}/app/projects/${encodeURIComponent(id)}?${lang}`;
  const invoiceHref = (id: string) =>
    `${base}/app/billing?project=${encodeURIComponent(id)}&assistantSurface=invoice-create&mode=whole-period&${lang}`;
  const rateHref = (id: string) =>
    `${base}/app/finance?view=commercial&project=${encodeURIComponent(id)}&${lang}#rates-people`;
  const percent = (bps: string | null | undefined) =>
    bps === null || bps === undefined
      ? '—'
      : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(
          Number(bps) / 10_000,
        );
  const dateRange = $derived(
    `${new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${overview.period.from}T00:00:00Z`))} – ${new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${overview.period.to}T00:00:00Z`))}`,
  );
  const hasMoney = (row: MoneyOverview['currencies'][number]) =>
    [
      row.invoicedMinor,
      row.collectedMinor,
      row.outstandingMinor,
      row.costsMinor,
      row.workValueMinor,
      row.readyToInvoiceMinor,
      row.inDraftMinor,
      row.expensesWaitingMinor,
    ].some((value) => big(value) !== 0n) ||
    row.expensesWaitingCount > 0 ||
    Boolean(engineFor(row.currency));
  /** Same words as Home: "8 approved expenses · $384.00" (receipt amounts, priced on New invoice). */
  const expensesNote = (count: number, amount: string) =>
    count > 0 ? (count === 1 ? t('expensesWaitingOne', { amount }) : t('expensesWaiting', { count, amount })) : '';
  const projectExpensesNote = (project: MoneyOverview['projects'][number]) =>
    expensesNote(
      project.expensesWaiting.count,
      project.expensesWaiting.totals.map((total) => money(total.minor, total.currency)).join(' + '),
    );
  const currencies = $derived(overview.currencies.filter(hasMoney));
  /** H:MM, the hours format used everywhere else. */
  const hoursText = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
  // The server sends one page of projects with activity (most money waiting first).
  const active = $derived(overview.projects);
  const list = $derived(overview.projectList);
  const quiet = $derived(list.quiet);
  const activityHref = (metric: string,currency:string,project?:string) =>
    base+'/app/finance/activity?'+new URLSearchParams({metric,currency,period:overview.period.key,lang:locale,...(project?{project}:{})});
  const projectCalculation = (id:string) => base+'/app/projects/'+encodeURIComponent(id)+'/calculation?'+
    new URLSearchParams({periodStart:overview.period.from,periodEnd:overview.period.to,lang:locale});
  const listHref = (show: number) => {
    const query = new URLSearchParams({ view: 'overview', period: overview.period.key });
    if (includeArchived) query.set('includeArchived', '1');
    if (list.search) query.set('find', list.search);
    query.set('show', String(show));
    query.set('lang', locale);
    return `${base}/app/finance?${query.toString()}#money-projects-title`;
  };
  const metricDates = $derived({
    from: financeDate(locale, overview.period.from),
    to: financeDate(locale, overview.period.to),
    today: financeDate(locale, overview.period.today),
  });
</script>

{#snippet metricHelp(metric: MoneyCopyKey, detail: MoneyCopyKey, currency: string, values: Record<string, string> = {})}
  <div class="money__metric-help">
    <MetricExplanation
      label={t('explainMetric', { metric: t(metric), currency })}
      text={t(detail, { ...metricDates, ...values })}
    />
  </div>
{/snippet}

<section class="money" aria-labelledby="money-title" data-money-overview>
  <header class="money__head">
    <div>
      <h2 id="money-title" class="page-title-hidden">{t('moneyTitle')}</h2>
      <p class="money__muted">{t('moneyIntro')}</p>
    </div>
    <nav class="money__links" aria-label={t('moneyTitle')}>
      <a class="secondary-button" href={`${base}/app/ledger?${lang}`}>{t('payments')}</a>
      <a class="secondary-button" href={`${base}/app/finance?view=commercial&${lang}`}
        >{t('rates')}</a
      >
    </nav>
  </header>

  <nav class="money__periods" aria-label={t('period')}>
    {#each moneyPeriodKeys as key (key)}
      <a
        href={periodHref(key)}
        aria-current={overview.period.key === key ? 'page' : undefined}
        data-money-period={key}>{t(key)}</a
      >
    {/each}
    <span class="money__muted money__range">{dateRange}</span>
  </nav>

  {#if currencies.length === 0}
    <p class="money__empty" data-money-empty>{t('nothingYet')}</p>
  {/if}

  {#if engineCurrencies.length > 1}
    <section class="money__one" aria-labelledby="money-one-title" data-money-one-currency>
      <div class="money__one-controls">
        <label>
          <span class="sr-only" id="money-one-title"
            >{t('oneCurrency', { currency: oneCurrency || engineCurrencies[0]! })}</span
          >
          <select bind:value={oneCurrency} disabled={oneLoading} onchange={() => (oneView = null)} aria-labelledby="money-one-title">
            {#each engineCurrencies as code (code)}<option value={code}>{code}</option>{/each}
          </select>
        </label>
        <button type="button" class="secondary-button" onclick={showOneCurrency} disabled={oneLoading}
          >{oneLoading ? t('loading') : t('oneCurrency', { currency: oneCurrency || engineCurrencies[0]! })}</button
        >
      </div>
      {#if oneFailed}
        <p class="money__warn" role="alert">{t('loadFailed')}</p>
      {:else if oneView}
        <dl class="money__one-totals" data-money-one-view={oneView.currency}>
          {#each tiles as metric (metric)}
            {@const label = metric === 'cost' ? 'costTile' : metric}
            {@const key = metric === 'income' ? 'incomeMinor' : metric === 'cost' ? 'costMinor' : 'profitMinor'}
            <div><dt>{t(label)}</dt><dd>
              <details>
                <summary aria-label={t(label) + ' · ' + money(oneView[key], oneView.currency)}>
                  {money(oneView[key], oneView.currency)}
                  {#if metric === 'profit' && oneView.marginBps !== null}<em>{percent(oneView.marginBps)}</em>{/if}
                </summary>
                <ul>
                  {#each finance?.currencies ?? [] as native (native.currency)}
                    {@const rate = oneView.rates.find((item) => item.currency === native.currency)}
                    <li>
                      <a data-sveltekit-reload href={periodHref(overview.period.key) + '&open=' + metric + '&currency=' + native.currency + '&by=project#finance-breakdown'}>
                        {native.currency} · {money(native[key], native.currency)}
                      </a>
                      {#if oneView.missing.includes(native.currency)}
                        <small>{t('groupNoRate', { amount: native.currency })}</small>
                      {:else if rate}
                        <small>{t('rateNote', { amount: native.currency, rate: rate.rate, date: financeDate(locale, rate.rateDate) })}</small>
                      {/if}
                    </li>
                  {/each}
                </ul>
                {#if metric === 'profit'}
                  <p>{t('income')} {money(oneView.incomeMinor, oneView.currency)} − {t('costTile')} {money(oneView.costMinor, oneView.currency)} = {money(oneView.profitMinor, oneView.currency)}</p>
                {/if}
              </details>
            </dd></div>
          {/each}
        </dl>
        <p class="money__muted">
          <span class="money__tag">{t('estimate')}</span>
          {t('oneCurrencyNote')}
        </p>
        {#each oneView.rates as rate (rate.currency)}<p class="money__muted">
            {t('rateNote', { amount: rate.currency, rate: rate.rate, date: financeDate(locale, rate.rateDate) })}
          </p>{/each}
        {#each oneView.missing as code (code)}<p class="money__warn">{t('groupNoRate', { amount: code })}</p>{/each}
      {/if}
    </section>
  {/if}

  {#each currencies as row (row.currency)}
    {@const engine = engineFor(row.currency)}
    {@const notes = engine}
    <section class="money__currency" aria-label={row.currency} data-money-currency={row.currency}>
      {#if currencies.length > 1}<h3>{row.currency}</h3>{/if}
      <div class="money__cards">
        <div class="money__metric">
          <a class="money__card" href={activityHref('invoiced', row.currency)} data-money-metric="invoiced">
            <span>{t('invoiced')}</span>
            <strong>{money(row.invoicedMinor, row.currency)}</strong>
            <small>{t('invoicedHelp')}</small>
          </a>
          {#if big(row.creditedMinor) < 0n}
            <a data-money-credited href={activityHref('credited', row.currency)}>{t('invoicedCredited', { amount: money((-big(row.creditedMinor)).toString(), row.currency) })}</a>
          {/if}
          {@render metricHelp('invoiced', 'invoicedDetail', row.currency)}
        </div>
        <div class="money__metric">
          <a class="money__card" href={activityHref('collected', row.currency)} data-money-metric="collected">
            <span>{t('collected')}</span>
            <strong>{money(row.collectedMinor, row.currency)}</strong>
            <small>{t('collectedHelp')}</small>
          </a>
          {@render metricHelp('collected', 'collectedDetail', row.currency)}
        </div>
        <div class="money__metric">
          <a
            class="money__card"
            class:money__card--alert={big(row.overdueMinor) > 0n}
            href={activityHref('outstanding', row.currency)}
            data-money-metric="outstanding"
          >
            <span>{t('outstanding')}</span>
            <strong>{money(row.outstandingMinor, row.currency)}</strong>
            <small>
              {row.openCount === 1 ? t('outstandingHelpOne') : t('outstandingHelp', { count: row.openCount })}
            </small>
          </a>
          {#if big(row.overdueMinor) > 0n}
            <a class="money__overdue" href={activityHref('overdue', row.currency)}>{t('overdue', { amount: money(row.overdueMinor, row.currency) })}</a>
          {/if}
          {@render metricHelp('outstanding', 'outstandingDetail', row.currency)}
        </div>
        {#if engine && !overview.payHidden}
          {#each tiles as tile (tile)}
            <div class="money__metric">
              <button
                type="button"
                class="money__card money__card--button"
                class:money__card--selected={openTile === tile && (openCurrency ?? row.currency) === row.currency}
                class:money__card--negative={tile === 'profit' && big(engine.profitMinor) < 0n}
                aria-expanded={openTile === tile && (openCurrency ?? row.currency) === row.currency}
                aria-controls="finance-breakdown"
                title={t(tile === 'income' ? 'incomeHelp' : tile === 'cost' ? 'costHelp' : 'profitHelp')}
                onclick={() => chooseTile(tile, row.currency)}
                data-money-metric={tile}
              >
                <span>{t(tile === 'income' ? 'income' : tile === 'cost' ? 'costTile' : 'profit')}</span>
                {#if tile === 'income'}
                  <strong>{money(engine.incomeMinor, row.currency)}</strong>
                  <small
                    >{t('incomeSplit', {
                      invoiced: money(engine.invoicedIncomeMinor, row.currency),
                      pending: money(engine.notInvoicedIncomeMinor, row.currency),
                    })}</small
                  >
                {:else if tile === 'cost'}
                  <strong>{money(engine.costMinor, row.currency)}</strong>
                  <small
                    >{t('costSplit', {
                      pay: money(engine.payCostMinor, row.currency),
                      extras: money(engine.extrasCostMinor, row.currency),
                      expenses: money(engine.expenseCostMinor, row.currency),
                    })}</small
                  >
                  {#if engine.noPayCount > 0}<small class="money__warn" data-money-no-pay
                      >{t('costIncomplete', { count: engine.noPayCount })}</small
                    >{/if}
                {:else}
                  <strong
                    >{money(engine.profitMinor, row.currency)}
                    {#if engine.marginBps !== null}<em>{percent(engine.marginBps)}</em>{/if}</strong
                  >
                  <small>{big(engine.incomeMinor) === 0n ? t('noIncome') : t('profitHelp')}</small>
                  {#if engine.overheadMinor !== null && engine.profitAfterOverheadMinor !== null}<small
                      >{t('profitAfterOverhead')}: {money(engine.profitAfterOverheadMinor, row.currency)}</small
                    >{/if}
                {/if}
                {#if engine.estimate && tile !== 'income'}<small class="money__tag" data-money-estimate
                    >{t('estimate')}</small
                  >{/if}
                {#if tile === 'profit' && engine.toDecide.count > 0}<small data-money-to-decide
                    >{t('groupToDecide', {
                      count: engine.toDecide.count,
                      amount: money(engine.toDecide.costMinor, row.currency),
                    })}</small
                  >{/if}
              </button>
              {#if tile === 'income'}
                {@render metricHelp('income', 'incomeDetail', row.currency, {
                  billed: money(engine.invoicedIncomeMinor, row.currency), pending: money(engine.notInvoicedIncomeMinor, row.currency),
                })}
              {:else if tile === 'cost'}
                {@render metricHelp('costTile', 'costDetail', row.currency, {
                  pay: money(engine.payCostMinor, row.currency), extras: money(engine.extrasCostMinor, row.currency),
                  expenses: money(engine.expenseCostMinor, row.currency),
                })}
              {:else}
                {@render metricHelp('profit', 'profitDetail', row.currency, {
                  income: money(engine.incomeMinor, row.currency), cost: money(engine.costMinor, row.currency),
                })}
              {/if}
            </div>
          {/each}
        {:else if !overview.payHidden}
        <article class="money__card" data-money-metric="costs">
          {@render metricHelp('costs', 'portfolioCostDetail', row.currency, {
            labor: money(row.laborCostMinor, row.currency), expenses: money(row.expenseCostMinor, row.currency),
          })}
          <span>{t('costs')}</span>
          <strong>{money(row.costsMinor, row.currency)}</strong>
          <small
            >{t('costsHelp', {
              labor: money(row.laborCostMinor, row.currency),
              expenses: money(row.expenseCostMinor, row.currency),
            })}</small
          >
        </article>
        <article
          class="money__card"
          class:money__card--negative={big(row.marginMinor) < 0n}
          data-money-metric="margin"
        >
          {@render metricHelp('margin', 'portfolioMarginDetail', row.currency, {
            value: money(row.workValueMinor, row.currency), cost: money(row.costsMinor, row.currency),
          })}
          <span>{t('margin')}</span>
          <strong
            >{money(row.marginMinor, row.currency)}
            {#if row.marginBps !== null}<em>{percent(row.marginBps)}</em>{/if}</strong
          >
          <small
            >{big(row.workValueMinor) === 0n
              ? t('marginNone')
              : t('marginHelp', { value: money(row.workValueMinor, row.currency) })}</small
          >
          {#if row.billingDecisionMinutes > 0}<small data-money-billing-decision
              >{t('marginDecision', { hours: hoursText(row.billingDecisionMinutes) })}</small
            >{/if}
        </article>
        {/if}
        {#if big(row.readyToInvoiceMinor) > 0n || big(row.inDraftMinor) > 0n || row.expensesWaitingCount > 0}
          {@const waitingNote = expensesNote(row.expensesWaitingCount, money(row.expensesWaitingMinor, row.currency))}
          <article class="money__card" data-money-metric="ready">
          <a class="ready-action"
            href={readyDetailHref(base, locale, { currency: row.currency, includeArchived: includeArchived ? '1' : '0' })}>
            <span>{t('readyToInvoice')}</span>
            {#if big(row.readyToInvoiceMinor) === 0n && waitingNote}
              <strong class="money__card-note" data-money-expenses-waiting>{waitingNote}</strong>
              <small>{t('expensesWaitingHelp')}</small>
            {:else}
              <strong>{money(row.readyToInvoiceMinor, row.currency)}</strong>
              <small>{t('readyToInvoiceHelp')}</small>
              {#if waitingNote}<small data-money-expenses-waiting>+ {waitingNote}</small>{/if}
            {/if}
            <span class="ready-link">{readyDetailCopy[locale].link}</span>
          </a>
          {#if big(row.inDraftMinor) > 0n}
            <details data-money-in-draft>
              <summary>{t('inDraft', { amount: money(row.inDraftMinor, row.currency) })}</summary>
              <ul>
                {#each overview.projects.filter(project => project.currency === row.currency && big(project.inDraftMinor) !== 0n) as project}
                  <li><a href={draftRegisterHref(project.projectId)}>{project.projectName} · {money(project.inDraftMinor, row.currency)}</a></li>
                {/each}
              </ul>
            </details>
          {/if}
          </article>
        {/if}
      </div>
      {#if notes}
        <div class="money__notes">
          {#if notes.estimate}<p class="money__muted" data-money-estimate-help>
              <span class="money__tag">{t('estimate')}</span> {t('estimateHelp')}
            </p>{/if}
          {#if notes.waitingApproval.timeCount + notes.waitingApproval.expenseCount > 0}<p class="money__muted" data-money-waiting>
              {t('waiting', { count: notes.waitingApproval.timeCount + notes.waitingApproval.expenseCount })}
            </p>{/if}
          {#if notes.toDecide.count > 0}<p class="money__muted" data-money-to-decide-help>
              {t('toDecideHelp')}
            </p>{/if}
          {#each notes.unconverted as item (item.currency)}<p class="money__muted" data-money-no-rate>
              {t('groupNoRate', { amount: money(item.amountMinor, item.currency) })}
            </p>{/each}
          {#if big(notes.outside.costMinor) > 0n}<p class="money__muted" data-money-outside>
              {t('rowOutside')}: {t('outsideHelp', { amount: money(notes.outside.costMinor, row.currency) })}
              {t('outsideHelpFix')}
            </p>{/if}
          {#if big(notes.outside.incomeMinor) > 0n}<p class="money__muted" data-money-outside-income>
              {t('outsideIncomeNote', { amount: money(notes.outside.incomeMinor ?? '0', row.currency) })}
            </p>{/if}
          {#if notes.oldCostRule}<p class="money__muted" data-money-old-rule>
              <span class="money__tag">{t('costOld')}</span> {t('costOldHelp')}
            </p>{/if}
        </div>
        {#if openTile && (openCurrency ?? row.currency) === row.currency}
          <FinanceBreakdown
            currency={row.currency}
            period={finance!.period}
            bind:by={openBy}
            {initialRow}
            {locale}
            {money}
            onTab={() => remember()}
          />
        {/if}
      {/if}
    </section>
  {/each}

  <section class="money__projects" aria-labelledby="money-projects-title">
    <h3 id="money-projects-title">{t('projectsTitle')}</h3>
    {#if list.active > 0}
      <form
        class="money__search"
        method="GET"
        action={`${base}/app/finance#money-projects-title`}
        role="search"
        data-money-search
      >
        <input type="hidden" name="view" value="overview" />
        <input type="hidden" name="period" value={overview.period.key} />
        {#if includeArchived}<input type="hidden" name="includeArchived" value="1" />{/if}
        <input type="hidden" name="lang" value={locale} />
        <label
          ><span>{t('searchLabel')}</span>
          <input
            type="search"
            name="find"
            value={list.search}
            placeholder={t('moneySearchPlaceholder')}
            autocomplete="off"
            data-money-find
          /></label
        >
        <button type="submit" class="secondary-button">{t('searchButton')}</button>
        {#if list.search}
          <a class="money__clear" href={periodHref(overview.period.key)}>{t('clearSearch')}</a>
        {/if}
      </form>
      <p class="money__muted money__scope" data-money-scope>
        {t('showingProjects', { shown: active.length, total: list.matches })} · {t('moneyScope')}
      </p>
    {/if}
    {#if active.length === 0}
      <p class="money__muted">{list.search ? t('noMatches') : t('noProjects')}</p>
    {:else}
      <div class="money__table-wrap">
        <table class="money__table" data-money-projects>
          <thead>
            <tr>
              <th scope="col">{t('project')}</th>
              <th scope="col" class="num">{t('workValue')}</th>
              {#if !overview.payHidden}
                <th scope="col" class="num">{t('cost')}</th>
                <th scope="col" class="num">{t('marginPct')}</th>
              {/if}
              <th scope="col" class="num">{t('readyToInvoice')}</th>
              <th scope="col" class="num">{t('unpaid')}</th>
              <th scope="col"><span class="sr-only">{t('actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {#each active as project (project.projectId)}
              <tr data-money-project={project.projectId}>
                <th scope="row">
                  <a class="money__project" href={projectHref(project.projectId)}
                    ><strong>{project.projectName}</strong>
                    <small>{project.clientName} · {project.projectNumber}</small></a
                  >
                  {#if project.missingRates > 0 && canEdit}
                    <a
                      class="money__badge"
                      href={rateHref(project.projectId)}
                      data-money-rate-missing>{t('rateMissing')} · {t('setRate')}</a
                    >
                  {:else if project.missingRates > 0}
                    <span class="money__badge" data-money-rate-missing>{t('rateMissing')}</span>
                  {/if}
                </th>
                <td class="num" data-label={t('workValue')}
                  ><a href={projectCalculation(project.projectId)}>{money(project.workValueMinor, project.currency)}</a></td
                >
                {#if !overview.payHidden}
                <td class="num" data-label={t('cost')}
                  ><a href={projectCalculation(project.projectId)}>{money(project.costMinor, project.currency)}</a></td
                >
                <td
                  class="num"
                  class:neg={big(project.marginMinor) < 0n}
                  data-label={t('marginPct')}
                  ><a href={projectCalculation(project.projectId)}>{percent(project.marginBps)}</a>{#if project.billingDecisionMinutes > 0}<small
                      class="money__draft"
                      data-money-billing-decision
                      >{t('marginDecisionShort', { hours: hoursText(project.billingDecisionMinutes) })}</small
                    >{/if}</td
                >
                {/if}
                <td class="num" data-label={t('readyToInvoice')}
                  ><a class="money__ready-link"
                      href={readyDetailHref(base, locale, {project:project.projectId})}
                      data-money-ready-sources={project.projectId}>{money(project.readyToInvoiceMinor, project.currency)}</a>
                  <small><a href={readyToInvoiceHoursHref(base,project.projectId,locale)} data-money-ready-hours={project.projectId}>{t('reviewHours')}</a></small>
                  {#if big(project.inDraftMinor) > 0n}<small class="money__draft">
                    <a data-project-draft-amount={project.projectId} href={draftRegisterHref(project.projectId)}>{t('inDraft', {amount: money(project.inDraftMinor, project.currency)})}</a>
                  </small>{/if}{#if project.expensesWaiting.count > 0}<small
                      class="money__draft"
                      data-money-expenses-waiting>+ {projectExpensesNote(project)}</small
                    >{/if}</td
                >
                <td class="num" data-label={t('unpaid')}>
                  <a href={activityHref('outstanding', project.currency, project.projectId)}>{money(project.outstandingMinor, project.currency)}</a>
                  {#if big(project.overdueMinor) > 0n}<small class="money__overdue"
                      ><a href={activityHref('overdue',project.currency,project.projectId)}>{money(project.overdueMinor, project.currency)} {t('overdueBadge')}</a></small
                    >{/if}
                </td>
                <td class="money__row-actions">
                  <a class="secondary-button" href={projectHref(project.projectId)}>{t('open')}</a>
                  {#if (big(project.readyToInvoiceMinor) > 0n || project.expensesWaiting.count > 0) && canEdit}
                    <a
                      class="primary-button"
                      href={big(project.readyToInvoiceMinor) > 0n
                        ? invoiceHref(project.projectId)
                        : `${invoiceHref(project.projectId)}&tab=expenses`}
                      data-money-invoice={project.projectId}>{t('invoiceNow')}</a
                    >
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
    {#if list.matches > active.length}
      <a
        class="secondary-button money__more"
        href={listHref(list.limit + 20)}
        data-sveltekit-noscroll
        data-money-show-more>{t('showMore')}</a
      >
    {/if}
    {#if quiet > 0}<p class="money__muted">{quiet === 1 ? t('inactiveProjectsOne') : t('inactiveProjects', { count: quiet })}</p>{/if}
    {#if currencies.length === 1}
      <p class="money__muted">{t('currencyNote', { currency: currencies[0]!.currency })}</p>
    {/if}
  </section>

  <a class="money__detailed" href={`${base}/app/finance?view=economic&${lang}`} data-money-detailed>
    <strong>{t('detailed')} →</strong>
    <small>{t('detailedHelp')}</small>
  </a>
</section>

<style>
  .ready-action { display: grid; gap: .25rem; color: inherit; text-decoration: none; }
  .money__ready-link {
    color: inherit;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 0.15em;
  }
  /* The portal header already shows the page title. */
  .page-title-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .money {
    display: grid;
    /* minmax(0, 1fr): a wide child must not stretch the column past the page. */
    grid-template-columns: minmax(0, 1fr);
    gap: 1.25rem;
    max-width: 82rem;
  }
  .money h2 {
    margin: 0;
    font-size: clamp(1.6rem, 3vw, 2.1rem);
  }
  .money h3 {
    margin: 0 0 0.5rem;
    font-size: 1.15rem;
  }
  .money__muted {
    color: var(--ja-steel, #5b6573);
    margin: 0.25rem 0 0;
  }
  .money__head {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    justify-content: space-between;
    align-items: flex-end;
  }
  .money__links {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .money__periods {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
  }
  .money__periods a {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    padding: 0 1rem;
    border-radius: 999px;
    border: 1px solid var(--ja-control-border, #b8c0cc);
    text-decoration: none;
    color: var(--ja-ink, #1c2430);
    font-weight: 600;
    background: var(--ja-white, #fff);
  }
  .money__periods a[aria-current='page'] {
    background: var(--ja-ink, #1c2430);
    border-color: var(--ja-ink, #1c2430);
    color: #fff;
  }
  .money__range {
    margin-left: 0.5rem;
  }
  .money__cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
    gap: 0.75rem;
  }
  .money__metric {
    position: relative;
    display: grid;
    min-inline-size: 0;
  }
  .money__metric-help {
    position: absolute;
    inset-block-start: 0.6rem;
    inset-inline-end: 0.45rem;
  }
  .money__metric .money__card > span:first-child,
  .money__card:has(> .money__metric-help) > span {
    padding-inline-end: 1.65rem;
  }
  .money__card {
    position: relative;
    min-inline-size: 0;
    container-type: inline-size;
    display: grid;
    gap: 0.3rem;
    align-content: start;
    padding: 1rem 1.1rem;
    border: 1px solid var(--ja-line, #d9dee5);
    border-radius: 12px;
    background: var(--ja-white, #fff);
    color: inherit;
    text-decoration: none;
  }
  a.money__card:hover,
  a.money__card:focus-visible {
    border-color: var(--ja-ink, #1c2430);
  }
  .money__card span {
    font-weight: 600;
    color: var(--ja-steel, #5b6573);
  }
  .money__card strong {
    font-size: min(1.5rem, max(1rem, 9cqi));
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .money__card strong.money__card-note {
    font-size: 1.15rem;
    line-height: 1.3;
  }
  .money__card strong em {
    font-style: normal;
    font-size: 1rem;
    margin-left: 0.35rem;
    color: var(--ja-steel, #5b6573);
  }
  .money__card small {
    color: var(--ja-steel, #5b6573);
    line-height: 1.35;
  }
  .money__card--alert {
    border-color: #f2b8b5;
    background: #fff6f5;
  }
  .money__card--negative strong {
    color: #b42318;
  }
  .money__card--button {
    font: inherit;
    text-align: left;
    cursor: pointer;
    min-height: 44px;
  }
  .money__card--button:hover,
  .money__card--button:focus-visible {
    border-color: var(--ja-ink, #1c2430);
  }
  .money__card--selected {
    border-color: var(--ja-ink, #1c2430);
    box-shadow: inset 0 -3px 0 var(--ja-ink, #1c2430);
  }
  .money__tag {
    display: inline-block;
    justify-self: start;
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    background: #fff4e5;
    color: #8a4b00 !important;
    font-size: 0.8rem;
    font-weight: 600;
  }
  .money__warn {
    color: #8a4b00 !important;
    font-weight: 600;
  }
  .money__one {
    display: grid;
    gap: 0.4rem;
    padding: 0.75rem;
    border: 1px dashed var(--ja-control-border, #b8c0cc);
    border-radius: 12px;
    min-width: 0;
  }
  .money__one-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .money__one-controls select {
    min-height: 44px;
    font: inherit;
    border-radius: 8px;
    border: 1px solid var(--ja-control-border, #b8c0cc);
    padding: 0 0.6rem;
    background: var(--ja-white, #fff);
  }
  .money__one-controls button {
    min-height: 44px;
    white-space: normal;
    text-align: left;
  }
  .money__one-totals {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.5rem;
    margin: 0;
  }
  .money__one-totals dt {
    font-size: 0.85rem;
    color: var(--ja-steel, #5b6573);
  }
  .money__one-totals dd {
    margin: 0;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .money__one-totals em {
    font-style: normal;
    font-weight: 600;
    margin-left: 0.35rem;
    color: var(--ja-steel, #5b6573);
  }
  .money__notes {
    display: grid;
    gap: 0.2rem;
    margin-top: 0.5rem;
  }
  .ready-action .ready-link { color: var(--ja-link, #075e57); text-decoration: underline; }
  .money__overdue {
    color: #b42318;
    font-weight: 700;
  }
  .money__draft {
    display: block;
    color: var(--ja-muted, #5b6472);
    font-weight: 400;
  }
  .money__empty {
    padding: 1rem;
    border: 1px dashed var(--ja-line, #d9dee5);
    border-radius: 12px;
    margin: 0;
  }
  .money__search {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem 1rem;
    align-items: flex-end;
    margin-bottom: 0.4rem;
  }
  .money__search label {
    display: grid;
    gap: 0.25rem;
    flex: 1 1 16rem;
    max-width: 26rem;
    font-weight: 600;
  }
  .money__search input {
    min-height: 44px;
    border: 1px solid var(--ja-control-border, #b8c0cc);
    border-radius: 8px;
    padding: 0 0.7rem;
    font: inherit;
    background: var(--ja-white, #fff);
  }
  .money__search button,
  .money__clear {
    min-height: 44px;
  }
  .money__clear {
    display: inline-flex;
    align-items: center;
    color: var(--ja-link, #0b5cad);
  }
  .money__scope {
    margin: 0 0 0.6rem;
  }
  .money__more {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin-top: 0.8rem;
  }
  .money__table-wrap {
    overflow-x: auto;
  }
  .money__table {
    width: 100%;
    border-collapse: collapse;
    background: var(--ja-white, #fff);
    border: 1px solid var(--ja-line, #d9dee5);
    border-radius: 12px;
  }
  .money__table th,
  .money__table td {
    padding: 0.7rem 0.8rem;
    border-bottom: 1px solid var(--ja-line, #e5e8ee);
    text-align: left;
    vertical-align: top;
  }
  .money__table thead th {
    font-size: 0.85rem;
    color: var(--ja-steel, #5b6573);
    font-weight: 600;
  }
  .money__table .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .money__table td.num small {
    display: block;
  }
  .money__table .neg {
    color: #b42318;
    font-weight: 700;
  }
  .money__project {
    display: grid;
    color: inherit;
    text-decoration: none;
  }
  .money__project:hover strong {
    text-decoration: underline;
  }
  .money__project small {
    color: var(--ja-steel, #5b6573);
    font-weight: 400;
  }
  .money__badge {
    display: inline-block;
    margin-top: 0.35rem;
    padding: 0.15rem 0.55rem;
    border-radius: 999px;
    background: #fff4e5;
    color: #8a4b00;
    font-size: 0.8rem;
    font-weight: 600;
  }
  .money__row-actions {
    display: flex;
    gap: 0.4rem;
    justify-content: flex-end;
    white-space: nowrap;
  }
  .money__row-actions a {
    min-height: 40px;
  }
  .money__detailed {
    display: grid;
    gap: 0.2rem;
    padding: 1rem 1.1rem;
    border: 1px solid var(--ja-line, #d9dee5);
    border-radius: 12px;
    text-decoration: none;
    color: inherit;
    background: var(--ja-white, #fff);
  }
  .money__detailed small {
    color: var(--ja-steel, #5b6573);
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  @media (max-width: 900px) {
    .money__card strong {
      font-size: 1.3rem;
    }
    .money__range {
      flex-basis: 100%;
      margin: 0;
    }
    .money__table,
    .money__table tbody,
    .money__table tr,
    .money__table th,
    .money__table td {
      display: block;
      width: 100%;
      box-sizing: border-box;
    }
    .money__table thead {
      display: none;
    }
    .money__table {
      border: 0;
      background: none;
    }
    .money__table tr {
      border: 1px solid var(--ja-line, #d9dee5);
      border-radius: 12px;
      background: var(--ja-white, #fff);
      margin-bottom: 0.75rem;
      padding: 0.4rem 0;
    }
    .money__table td,
    .money__table th {
      border: 0;
      padding: 0.35rem 0.9rem;
    }
    .money__table td.num {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
      text-align: right;
    }
    .money__table td.num::before {
      content: attr(data-label);
      color: var(--ja-steel, #5b6573);
      text-align: left;
    }
    .money__table td.num small {
      flex-basis: 100%;
    }
    .money__row-actions {
      justify-content: stretch;
      padding-top: 0.6rem !important;
    }
    .money__row-actions a {
      flex: 1;
      justify-content: center;
    }
  }
</style>
