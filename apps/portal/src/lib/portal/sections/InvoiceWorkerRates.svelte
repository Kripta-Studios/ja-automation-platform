<script lang="ts">
  import { base } from '$app/paths';
  import { untrack } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { deserialize } from '$app/forms';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { translateControlledValue } from '$lib/i18n/controlled-values';
  import { moneyText, type MoneyCopyKey } from '../money-copy';
  import { minorToInputText } from '../payment-money';
  import RateAssignmentDateHelp from './RateAssignmentDateHelp.svelte';
  import type { RateAssignmentWindow } from '../rate-assignment-window';

  type Kind = 'client' | 'pay' | 'cost';
  type Rate = {
    amount: string;
    currency: string;
    basis: string;
    type: string;
    from: string;
    percentageBps?: number | null;
  };
  type Terms = Record<Kind, Rate | null> & { currency: string; payCurrency: string };
  let {
    projectId,
    workers,
    locale = 'en',
    disabled = false,
    initiallyOpen = false,
    onSaving = () => {},
    onSaved,
  }: {
    projectId: string;
    workers: readonly { workerId: string; name: string; date: string; category?: string }[];
    locale?: PortalLocale;
    disabled?: boolean;
    initiallyOpen?: boolean;
    onSaving?: (saving: boolean) => void;
    onSaved: () => void | Promise<void>;
  } = $props();
  const t = (key: MoneyCopyKey) => moneyText(locale, key);
  const choices = $derived.by(() => {
    const seen = new SvelteMap<
      string,
      { key: string; workerId: string; name: string; date: string; category: string }
    >();
    for (const worker of workers) {
      if (!worker.workerId || !worker.date) continue;
      const category = worker.category || 'regular';
      const key = JSON.stringify([worker.workerId, worker.date, category]);
      if (!seen.has(key)) seen.set(key, { ...worker, key, category });
    }
    return [...seen.values()].sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        a.date.localeCompare(b.date) ||
        a.category.localeCompare(b.category),
    );
  });
  let expanded = $state(untrack(() => initiallyOpen));
  let picked = $state('');
  const entry = $derived(choices.find((row) => row.key === picked) ?? choices[0]);
  let kind = $state<Kind>('client');
  let loaded = $state<{ key: string; terms: Terms } | null>(null);
  const identity = $derived(JSON.stringify([projectId, entry?.key]));
  const terms = $derived(loaded?.key === identity ? loaded.terms : null);
  const current = $derived(terms?.[kind]);
  let revision = $state(0);
  let amount = $state('');
  let effectiveFrom = $state('');
  let basis = $state('hourly');
  let saving = $state(false);
  let problem = $state('');
  let assignment = $state<RateAssignmentWindow | null>(null);
  const labels = {
    client: 'rateClientCategory',
    pay: 'rateInternalPay',
    cost: 'rateInternalCost',
  } as const;
  const actions = {
    client: 'saveClientRate',
    pay: 'saveWorkerPay',
    cost: 'saveWorkerCost',
  } as const;
  $effect(() => {
    revision;
    const key = identity;
    if (!expanded || !entry) return;
    const params = new URLSearchParams({
      projectId,
      rateWorker: entry.workerId,
      category: entry.category,
      date: entry.date,
    });
    const controller = new AbortController();
    loaded = null;
    problem = '';
    assignment = null;
    void fetch(`${base}/app/api/billing/composer?${params}`, { signal: controller.signal })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.code);
        if (!controller.signal.aborted) loaded = { key, terms: data.terms };
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          problem = t(
            error.message === 'RATE_ASSIGNMENT_UNAVAILABLE' ? 'err_not_on_project' : 'err_failed',
          );
      });
    return () => controller.abort();
  });
  $effect(() => {
    const rate = current;
    amount =
      rate &&
      rate.currency === (kind === 'client' ? terms?.currency : terms?.payCurrency) &&
      (kind === 'cost' ||
        (kind === 'client' ? rate.basis === 'hourly' : ['Hourly', 'Daily'].includes(rate.type)))
        ? minorToInputText(rate.amount, rate.currency)
        : '';
    basis = kind === 'pay' && rate?.basis === 'daily' ? 'daily' : 'hourly';
    effectiveFrom = entry?.date ?? '';
  });

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (!entry || !terms || saving || disabled) return;
    const body = new FormData();
    for (const [k, v] of Object.entries({
      projectId,
      workerId: entry.workerId,
      amount,
      basis,
      effectiveFrom,
    }))
      body.set(k, v);
    if (kind === 'client') body.set('category', entry.category);
    saving = true;
    onSaving(true);
    problem = '';
    assignment = null;
    try {
      const res = await fetch(`${base}/app/finance?/${actions[kind]}`, {
        method: 'POST',
        body,
        headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
      });
      const result = deserialize(await res.text());
      const saved = (
        result.type === 'success' || result.type === 'failure' ? result.data?.rateSave : null
      ) as { code?: string; assignment?: RateAssignmentWindow } | null;
      if (result.type !== 'success' || saved?.code !== 'saved') {
        problem = t((saved?.code ? `err_${saved.code}` : 'err_failed') as MoneyCopyKey);
        assignment = saved?.assignment ?? null;
        return;
      }
      revision++;
      try {
        await onSaved();
      } catch {
        problem = t('ratePreviewFailed');
      }
    } catch {
      problem = t('err_failed');
    } finally {
      saving = false;
      onSaving(false);
    }
  }
</script>

{#if choices.length}
  <details bind:open={expanded} data-invoice-worker-rates>
    <summary>{t('invoiceWorkerRates')}</summary>
    {#if expanded}
      <form onsubmit={save}>
        <fieldset disabled={saving || disabled}>
          <label
            >{t('rateSelectedWork')}
            <select
              name="rateEntry"
              value={entry?.key}
              onchange={(event) => (picked = event.currentTarget.value)}
            >
              {#each choices as row (row.key)}<option value={row.key}
                  >{row.name} · {row.date} · {translateControlledValue(
                    locale,
                    'timeCategory',
                    row.category,
                  )}</option
                >{/each}
            </select>
          </label>
          <label
            >{t('rateToEdit')}
            <select name="rateKind" bind:value={kind}>
              {#each ['client', 'pay', 'cost'] as key}<option value={key}
                  >{t(labels[key as Kind])}</option
                >{/each}
            </select></label
          >
          {#if terms}
            {#if current}<p>
                {t('rateAppliesFrom')}
                {current.from} ·
                {#if current.type === 'PercentageOfEligibleClientLabor'}{current.percentageBps ==
                  null
                    ? ''
                    : new Intl.NumberFormat(locale).format(current.percentageBps / 100)}{t(
                    'payPercent',
                  )}{:else}
                  {minorToInputText(current.amount, current.currency)}
                  {current.currency}{current.type === 'FixedProjectAmount'
                    ? t('fixedProject')
                    : current.type === 'FixedPerBillingPeriod'
                      ? t('perPeriod')
                      : current.basis === 'daily'
                        ? t('perDay')
                        : current.basis === 'weekly'
                          ? t('perWeek')
                          : t('perHour')}
                {/if}
              </p>{/if}
            <label
              >{t('rateAmount')} ({kind === 'client' ? terms.currency : terms.payCurrency})
              <input name="amount" inputmode="decimal" bind:value={amount} required />
            </label>
            <label
              >{t('unit')}
              <select name="basis" bind:value={basis}>
                <option value="hourly">{t('hour')}</option>{#if kind === 'pay'}<option value="daily"
                    >{t('day')}</option
                  >{/if}
              </select></label
            >
            <label
              >{t('rateNewFrom')}
              <input name="effectiveFrom" type="date" bind:value={effectiveFrom} required /></label
            >
            <button type="submit" class="primary-button" data-invoice-rate-save
              >{t('saveRate')}</button
            >
          {/if}
          {#if !terms && !problem}<p role="status">{t('loading')}</p>{/if}
          {#if problem}<p role="alert">{problem}</p>{/if}
          {#if assignment}<RateAssignmentDateHelp
              {locale}
              {assignment}
              onuse={(date, button) => {
                effectiveFrom = date;
                assignment = null;
                problem = '';
                button
                  .closest('form')
                  ?.querySelector<HTMLInputElement>('[name=effectiveFrom]')
                  ?.focus();
              }}
            />{/if}
        </fieldset>
      </form>
    {/if}
  </details>
{/if}

<style>
  details {
    margin-block: 1rem;
  }
  summary {
    cursor: pointer;
    font-weight: 600;
  }
  fieldset {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.75rem;
    border: 0;
    padding: 1rem 0;
  }
  label {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
    max-width: 100%;
  }
  select,
  input {
    max-width: 100%;
  }
  p {
    flex-basis: 100%;
    margin: 0;
  }
</style>
