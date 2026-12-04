<script lang="ts">
  /**
   * R1 pay currency (plan 02 sections 1 and 13.4; owner answer 13): the one currency a person
   * is paid in on this project, next to the pay interval on the Team row. Owner / Finance only.
   * Client rates and invoices stay in the project currency.
   */
  import { deserialize } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { currencyChoices, currencyOptionLabel } from '$lib/portal/currencies';
  import { payCurrencyCopy, type PayCurrencyCopyKey } from '$lib/portal/pay-currency-copy';

  let {
    projectHref,
    assignmentId,
    workerId,
    name,
    locale,
    value,
    describe,
    notify,
  }: {
    projectHref: string;
    assignmentId: string;
    workerId: string;
    name: string;
    locale: string;
    value: { projectCurrency: string; payCurrency: string; differs: boolean; locked: boolean };
    describe: (result: unknown) => string;
    notify: (message: string, variant: 'success' | 'danger') => void;
  } = $props();

  const pc = (key: PayCurrencyCopyKey, params: Record<string, string | number> = {}) =>
    payCurrencyCopy(locale, key, params);

  let open = $state(false);
  let choice = $state('');
  let error = $state('');
  let busy = $state(false);

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    try {
      const body = new FormData();
      body.set('assignmentId', assignmentId);
      body.set('payCurrency', choice === value.projectCurrency ? '' : choice);
      const response = await fetch(`${projectHref}?/setAssignmentPayCurrency`, {
        method: 'POST',
        body,
        headers: { 'x-sveltekit-action': 'true', accept: 'application/json' },
      });
      const result = deserialize(await response.text());
      if (result.type === 'success') {
        notify(pc('saved'), 'success');
        open = false;
        await invalidateAll();
      } else {
        const data = result.type === 'failure' ? result.data : null;
        const reason =
          data &&
          typeof data === 'object' &&
          typeof (data as Record<string, unknown>).payCurrencyMessage === 'string'
            ? String((data as Record<string, unknown>).payCurrencyMessage)
            : '';
        error = reason || describe(data);
      }
    } catch {
      error = describe(null);
    } finally {
      busy = false;
    }
  }
</script>

<div class="pay-currency-row" data-hub-pay-currency={workerId}>
  <span class="pay-currency-label">{pc('label')}</span>
  <span
    >{value.differs
      ? value.payCurrency
      : pc('sameAsProject', { currency: value.projectCurrency })}{#if value.locked}<small
        class="pay-currency-note"
        data-hub-pay-currency-locked>{pc('locked')}</small
      >{/if}</span
  >
  {#if !value.locked}
    <button
      type="button"
      class="quiet-button"
      aria-expanded={open}
      onclick={() => {
        open = !open;
        choice = value.payCurrency;
        error = '';
      }}
      data-hub-pay-currency-edit={workerId}>{pc('change')}</button
    >
  {/if}
</div>
{#if open && !value.locked}
  <div class="pay-currency-panel" data-hub-pay-currency-panel={workerId}>
    <form class="pay-currency-form" onsubmit={save}>
      <label
        >{pc('label')} · {name}<select bind:value={choice} data-hub-pay-currency-select>
          {#each currencyChoices(value.payCurrency) as code (code)}
            <option value={code}
              >{code === value.projectCurrency
                ? pc('sameAsProject', { currency: code })
                : currencyOptionLabel(code, locale)}</option
            >
          {/each}
        </select></label
      >
      <small class="surface-intro">{pc('intro', { project: value.projectCurrency })}</small>
      {#if error}<p class="pay-currency-warn" role="alert">{error}</p>{/if}
      <div class="pay-currency-actions">
        <button type="button" class="secondary-button" onclick={() => (open = false)}
          >{pc('cancel')}</button
        >
        <button type="submit" class="primary-button" disabled={busy} data-hub-pay-currency-save
          >{pc('save')}</button
        >
      </div>
    </form>
  </div>
{/if}

<style>
  .pay-currency-row {
    display: grid;
    justify-items: end;
    gap: 0.1rem;
  }
  .pay-currency-label,
  .pay-currency-note {
    color: var(--project-muted, #77756d);
    font-size: 0.85rem;
  }
  .pay-currency-note {
    display: block;
  }
  .pay-currency-panel {
    grid-column: 1 / -1;
    display: grid;
    gap: 0.5rem;
    padding: 0.75rem;
    border-radius: 0.5rem;
    background: var(--project-soft, #f8f8f7);
  }
  .pay-currency-form {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    gap: 0.75rem;
    align-items: end;
  }
  .pay-currency-form label {
    display: grid;
    gap: 0.3rem;
    font-weight: 600;
  }
  .pay-currency-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: flex-end;
  }
  .pay-currency-warn {
    margin: 0;
    color: #b42318;
    font-weight: 600;
  }
  @media (max-width: 640px) {
    .pay-currency-row {
      justify-items: start;
    }
  }
</style>
