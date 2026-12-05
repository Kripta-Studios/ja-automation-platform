<script lang="ts">
  /**
   * Open point 26: the optional "Amount invoiced outside" fields (amount, currency, invoice
   * date) inside the "Invoiced outside the system" forms (hours, expense, bulk) and its later
   * edit. Empty amount = nothing is sent (the record stays out of profit).
   */
  import type { PortalLocale } from '$lib/portal-i18n';
  import { CURRENCIES } from '$lib/portal/currencies';
  import { externalIncomeText, type ExternalIncomeCopyKey } from './external-income-copy';

  let {
    locale,
    amount = $bindable(''),
    currency = $bindable('USD'),
    date = $bindable(''),
    help = 'help',
    invalid = false,
    optional = true,
    idPrefix = 'eif',
  }: {
    locale: PortalLocale;
    amount?: string;
    currency?: string;
    date?: string;
    help?: ExternalIncomeCopyKey;
    invalid?: boolean;
    /** False inside the edit form (the amount is the point of the form). */
    optional?: boolean;
    idPrefix?: string;
  } = $props();

  const ei = (key: ExternalIncomeCopyKey) => externalIncomeText(locale, key);
</script>

<fieldset class="eif" data-external-income-fields>
  <legend>{optional ? ei('title') : ei('amount')}</legend>
  <p class="eif-help" id={`${idPrefix}-help`}>{ei(help)}</p>
  <div class="eif-grid">
    <label>
      <span>{ei('amount')}</span>
      <input
        name="incomeAmount"
        inputmode="decimal"
        autocomplete="off"
        maxlength="20"
        placeholder="0.00"
        aria-describedby={`${idPrefix}-help`}
        aria-invalid={invalid || undefined}
        bind:value={amount}
        data-external-income-amount
      />
    </label>
    <label>
      <span>{ei('currency')}</span>
      <select
        name="incomeCurrency"
        bind:value={currency}
        aria-invalid={(invalid && !currency) || undefined}
        data-external-income-currency
      >
        {#if !currency}<option value="" disabled>—</option>{/if}
        {#each CURRENCIES as code (code)}<option value={code}>{code}</option>{/each}
      </select>
    </label>
    <label>
      <span>{ei('date')}</span>
      <input
        type="date"
        name="incomeDate"
        aria-invalid={invalid || undefined}
        bind:value={date}
        data-external-income-date
      />
    </label>
  </div>
</fieldset>

<style>
  .eif {
    display: grid;
    gap: 0.4rem;
    min-width: 0;
    margin: 0;
    padding: 0.6rem 0.75rem 0.75rem;
    border: 1px solid var(--project-line, #e4e4e2);
    border-radius: 0.5rem;
  }
  .eif legend {
    padding: 0 0.25rem;
    font-weight: 600;
  }
  .eif-help {
    margin: 0;
    color: var(--project-muted, #5f5e57);
    font-size: 0.9rem;
  }
  .eif-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
    gap: 0.6rem;
  }
  .eif label {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }
  .eif input,
  .eif select {
    min-height: 2.75rem;
    width: 100%;
    box-sizing: border-box;
  }
  .eif input[aria-invalid='true'],
  .eif select[aria-invalid='true'] {
    border-color: var(--ja-danger, #a40f18);
    outline: 1px solid var(--ja-danger, #a40f18);
  }
</style>
