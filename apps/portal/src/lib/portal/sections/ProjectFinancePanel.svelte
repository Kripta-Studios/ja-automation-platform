<script lang="ts">
  /**
   * Project page breakdown (plan 08 10.7): the same breakdown component as Money, with the
   * project fixed and the tabs By month · By invoice · By worker. Nothing loads until it is
   * opened (plan 08 11). Owner / finance / auditor only; the endpoints refuse everyone else.
   */
  import type { PortalLocale } from '../../portal-i18n';
  import { moneyText, type MoneyCopyKey } from '../money-copy';
  import { moneyPeriodKeys } from '../money-overview-types';
  import type { FinanceBreakdownBy } from '../finance-engine-types';
  import FinanceBreakdown from './FinanceBreakdown.svelte';

  let {
    projectId,
    currency,
    locale = 'en',
    money,
  }: {
    projectId: string;
    currency: string;
    locale?: PortalLocale;
    money: (minor: unknown, currency?: string) => string;
  } = $props();

  const t = (key: MoneyCopyKey) => moneyText(locale, key);
  const tabs: readonly FinanceBreakdownBy[] = ['month', 'invoice', 'worker'];
  let open = $state(false);
  let periodKey = $state<(typeof moneyPeriodKeys)[number]>('this_year');
  let by = $state<FinanceBreakdownBy>('month');
</script>

<section class="project-surface project-finance" aria-labelledby="project-finance-title" data-project-finance>
  <div class="surface-heading">
    <h2 id="project-finance-title">{t('income')} · {t('costTile')} · {t('profit')}</h2>
    <button
      type="button"
      class="secondary-button"
      aria-expanded={open}
      aria-controls="project-finance-body"
      onclick={() => (open = !open)}
      data-project-finance-toggle>{open ? t('hideCalc') : t('seeCalc')}</button
    >
  </div>
  {#if open}
    <div id="project-finance-body" class="project-finance__body">
      <div class="project-finance__periods" role="group" aria-label={t('period')}>
        {#each moneyPeriodKeys as key (key)}
          <button
            type="button"
            aria-pressed={periodKey === key}
            onclick={() => (periodKey = key)}
            data-project-finance-period={key}>{t(key)}</button
          >
        {/each}
      </div>
      {#key periodKey}
        <FinanceBreakdown
          {currency}
          period={{ key: periodKey, from: '', to: '' }}
          bind:by
          {tabs}
          {projectId}
          {locale}
          {money}
        />
      {/key}
    </div>
  {/if}
</section>

<style>
  .project-finance {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }
  .project-finance .surface-heading {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    align-items: center;
    justify-content: space-between;
  }
  .project-finance__body {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }
  .project-finance__periods {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .project-finance__periods button {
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
  .project-finance__periods button[aria-pressed='true'] {
    background: var(--ja-ink, #1c2430);
    border-color: var(--ja-ink, #1c2430);
    color: #fff;
  }
</style>
