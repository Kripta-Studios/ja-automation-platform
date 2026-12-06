<script lang="ts">
  import { base } from '$app/paths';
  import { moneyText, type MoneyCopyKey } from '$lib/portal/money-copy';
  import { paymentMoney } from '$lib/portal/payment-money';
  import type { PageData } from './$types';
  let { data }: { data: PageData } = $props();
  const locale = $derived(data.locale === 'pt' ? 'pt' : data.locale === 'es' ? 'es' : 'en');
  const t = (key: MoneyCopyKey) => moneyText(locale, key);
  const title = $derived(
    t(
      (
        {
          invoiced: 'invoiced',
          collected: 'collected',
          outstanding: 'outstanding',
          overdue: 'overdueLabel',
          credited: 'creditNotesLabel',
        } as const
      )[data.metric],
    ),
  );
  const periodBound = $derived(data.metric !== 'outstanding' && data.metric !== 'overdue');
  const money = (value: string) => paymentMoney(value, data.currency, locale);
  const back = $derived(
    base +
      '/app/finance?' +
      new URLSearchParams({ view: 'overview', period: data.period.key, lang: locale }),
  );
</script>

<svelte:head><title>{title} · {data.currency} · J&amp;A</title></svelte:head>
<section class="activity">
  <a href={back}>{t('moneyTitle')}</a>
  <h1>{title} · {data.currency}</h1>
  <p>{periodBound ? data.period.from + ' – ' + data.period.to : data.today}</p>
  <div id="activity-contributions" tabindex="-1">
  {#if data.rows.length}
    <ul>
      {#each data.rows as row}
        {@const link =
          base +
          '/app/billing/invoices/' +
          encodeURIComponent(row.invoiceId) +
          '?lang=' +
          locale +
          (data.metric === 'collected'
            ? '#invoice-payment-history'
            : periodBound
              ? '#invoice-line-items'
              : '#invoice-balance')}
        <li data-money-activity-row={row.invoiceId} data-amount-minor={row.amountMinor}>
          <div>
            <a href={link}>{row.invoiceNumber}</a><small>{row.clientName} · {row.projectName}</small
            >
            <small
              >{row.date}{#if row.kind === 'payment'}{' · '}{t('paidThisPeriod')}{:else if row.kind === 'reversal'}{' · '}{t('paymentReversals')}{:else if row.kind === 'credit'}{' · '}{t('creditNotesLabel')}{/if}{#if row.reference}{' · '}{row.reference}{/if}</small
            >
          </div>
          <a href={link} aria-label={row.invoiceNumber + ' · ' + money(row.amountMinor)}
            >{money(row.amountMinor)}</a
          >
        </li>
      {/each}
    </ul>
  {:else}<p>{t('nothingYet')}</p>{/if}
  </div>
  <p class="total" data-money-activity-total={data.totalMinor}>
    <a href="#activity-contributions">{t('total')} · {money(data.totalMinor)}</a>
  </p>
</section>

<style>
  .activity {
    max-width: 64rem;
    margin-inline: auto;
    padding: 1rem;
  }
  ul {
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    padding: 0.75rem 0;
    border-bottom: 1px solid var(--border, #d5dae0);
  }
  small {
    display: block;
    color: var(--text-muted, #4b5563);
  }
  li > a,
  .total {
    font-weight: 650;
    font-variant-numeric: tabular-nums;
  }
  .total {
    text-align: end;
  }
</style>
