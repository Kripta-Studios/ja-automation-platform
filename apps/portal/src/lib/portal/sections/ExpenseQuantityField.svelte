<script lang="ts">
  /**
   * Plan 02 section 11: the "Quantity" box next to the amount, with the same texts and rule
   * as the Expenses form (1 to 999; empty or 1 is a single amount).
   */
  import type { PortalLocale } from '$lib/portal-i18n';
  import { expenseCopy } from './expense-copy';

  let {
    locale,
    name = 'quantity',
    value = $bindable('1'),
    ariaLabel,
    describedby,
    class: className = '',
    oninput,
    nights = false,
  }: {
    locale: PortalLocale;
    name?: string;
    value?: string;
    ariaLabel?: string;
    describedby?: string;
    class?: string;
    oninput?: (event: Event) => void;
    /** Hotel claims are counted in nights (owner decision 2026-12-05). */
    nights?: boolean;
  } = $props();
</script>

<label class={className}>
  <span>{expenseCopy(locale, nights ? 'nights' : 'quantity')}</span>
  <input
    {name}
    inputmode="numeric"
    autocomplete="off"
    pattern="[1-9][0-9]?[0-9]?"
    data-pattern-message={expenseCopy(locale, 'quantityBad')}
    title={expenseCopy(locale, nights ? 'nightsHelp' : 'quantityHelp')}
    aria-label={ariaLabel}
    aria-describedby={describedby}
    data-expense-quantity
    bind:value
    {oninput}
  />
</label>
