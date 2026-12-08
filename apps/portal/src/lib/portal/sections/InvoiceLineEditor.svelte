<script lang="ts" module>
  /** What the editor hands back on Apply (absolute values; the parent diffs them). */
  export type InvoiceLineEditorResult = {
    description: string;
    /** Billed minutes (hourly rows); for other units the unchanged quantity × 60. */
    minutes: number;
    rateMinor: string;
  };
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { invoiceLineEditFormat, type InvoiceLineEditCopyKey } from '$lib/portal/invoice-line-edit-copy';
  import { amountMinorFor, parseHoursMinutes, parseMoneyMinor, rateFromAmount } from '$lib/portal/invoice-line-edits';

  let {
    locale = 'en',
    idPrefix,
    name,
    currency,
    unitLabel = '',
    hourly = true,
    description,
    minutes,
    rateMinor,
    workerCount = 1,
    allowDescription = true,
    workedText = '',
    saving = false,
    disabled = false,
    error = '',
    money,
    onApply,
    onCancel,
    children,
  }: {
    locale?: PortalLocale;
    /** Unique per row, for ids. */
    idPrefix: string;
    /** Row name for the accessible label. */
    name: string;
    currency: string;
    /** Unit name for non-hourly rows ("day"). */
    unitLabel?: string;
    /** Hourly rows edit hours; other units keep their quantity (rate and amount only). */
    hourly?: boolean;
    description: string;
    /** Current billed minutes (hourly) or quantity × 60. */
    minutes: number;
    rateMinor: string;
    /** People behind the row (hour-type rows can add up several workers). */
    workerCount?: number;
    /** False when the engine cannot print another description for this row. */
    allowDescription?: boolean;
    /** "Worked 37:30 h" under Hours when the billed hours differ. */
    workedText?: string;
    saving?: boolean;
    disabled?: boolean;
    /** Error from the engine after Apply (e.g. too many hours). */
    error?: string;
    money: (minor: string) => string;
    onApply: (result: InvoiceLineEditorResult) => void;
    onCancel: () => void;
    /** Extra content above the actions (e.g. scope choice). */
    children?: import('svelte').Snippet;
  } = $props();

  const c = (key: InvoiceLineEditCopyKey, params: Record<string, string | number> = {}) =>
    invoiceLineEditFormat(locale, key, params);
  const decimal = (minor: string) =>
    new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }).format(
      Number(minor) / 100,
    );
  const hoursInput = (value: number) => {
    const h = Math.floor(value / 60);
    const m = value % 60;
    return m === 0 ? String(h) : `${h}:${String(m).padStart(2, '0')}`;
  };

  // Seeded once from the row when the editor opens (the editor is re-created per row).
  // svelte-ignore state_referenced_locally
  let descriptionText = $state(description);
  // svelte-ignore state_referenced_locally
  let hoursText = $state(hourly ? hoursInput(minutes) : String(minutes / 60));
  // svelte-ignore state_referenced_locally
  let rateText = $state(decimal(rateMinor));
  // svelte-ignore state_referenced_locally
  let amountText = $state(decimal(amountMinorFor(minutes, rateMinor)));
  /** Which of rate / amount the user typed last: the other one is derived. */
  let driver = $state<'rate' | 'amount'>('rate');
  let submitted = $state(false);
  let unchanged = $state(false);

  // svelte-ignore state_referenced_locally
  const fixedMinutes = minutes;
  const parsedMinutes = $derived(hourly ? parseHoursMinutes(hoursText) : fixedMinutes);
  const minutesValid = $derived(parsedMinutes !== null && parsedMinutes > 0 && parsedMinutes <= 99_999 * 60);
  const amountMinor = $derived(parseMoneyMinor(amountText));
  const fromAmount = $derived(
    driver === 'amount' && minutesValid && amountMinor !== null ? rateFromAmount(parsedMinutes!, amountMinor) : null,
  );
  const typedRate = $derived(parseMoneyMinor(rateText));
  const effectiveRate = $derived(driver === 'amount' ? (fromAmount?.rateMinor ?? null) : typedRate);

  const errors = $derived({
    description: allowDescription && (descriptionText.trim().length < 1 || descriptionText.trim().length > 500) ? c('descriptionInvalid') : '',
    hours: hourly && !minutesValid ? c('hoursInvalid') : '',
    rate: driver === 'rate' && typedRate === null ? c('rateInvalid') : '',
    amount: driver === 'amount' && amountMinor === null ? c('amountInvalid') : '',
  });
  const hasErrors = $derived(Object.values(errors).some(Boolean));
  const shownError = (field: keyof typeof errors) => (submitted ? errors[field] : '');
  const rateUnit = $derived(hourly ? c('perHour', { currency }) : c('perUnit', { currency, unit: unitLabel }));

  function onRateOrHours(): void {
    unchanged = false;
    if (driver === 'amount') {
      // Hours changed while the amount leads: keep the amount, the rate follows (shown below).
      if (fromAmount) rateText = decimal(fromAmount.rateMinor);
      return;
    }
    if (minutesValid && typedRate !== null) amountText = decimal(amountMinorFor(parsedMinutes!, typedRate));
  }
  function onRate(): void {
    driver = 'rate';
    onRateOrHours();
  }
  function onAmount(): void {
    unchanged = false;
    driver = 'amount';
    if (fromAmount) rateText = decimal(fromAmount.rateMinor);
  }

  function apply(): void {
    submitted = true;
    if (hasErrors || effectiveRate === null || parsedMinutes === null) {
      const first = Object.entries(errors).find(([, message]) => message)?.[0];
      if (first) document.getElementById(`${idPrefix}-${first}`)?.focus();
      return;
    }
    const result = { description: descriptionText.trim(), minutes: parsedMinutes, rateMinor: effectiveRate };
    if (result.description === description.trim() && result.minutes === minutes && result.rateMinor === rateMinor) {
      unchanged = true;
      return;
    }
    onApply(result);
  }

  function keydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      apply();
    }
  }

  let root: HTMLDivElement;
  let errorBox = $state<HTMLParagraphElement | null>(null);
  // An engine refusal arrives while the fields are disabled (re-pricing): keep focus inside the
  // editor (on the message) so it is read out and Escape still cancels.
  $effect(() => {
    if (error && errorBox && !root?.contains(document.activeElement)) errorBox.focus();
  });
  onMount(() => {
    root?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
    // The composer's sticky Total / Issue bar covers the bottom of the viewport (phones): bring
    // the whole editor, down to Apply, into view above it.
    const bar = (root?.closest('[data-quick-invoice]') ?? document).querySelector<HTMLElement>('.quick-invoice__actionbar');
    const covered = bar ? Math.ceil(bar.getBoundingClientRect().height) + 12 : 12;
    root?.style.setProperty('--line-editor-covered', `${covered}px`);
    root?.querySelector<HTMLElement>('.line-editor__actions')?.scrollIntoView?.({ block: 'nearest' });
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="line-editor"
  id={idPrefix}
  role="group"
  aria-label={c('editLine', { name })}
  bind:this={root}
  onkeydown={keydown}
  data-quick-invoice-line-editor
>
  {#if children}{@render children()}{/if}
  <div class="line-editor__fields">
    {#if allowDescription}
    <label class="line-editor__field line-editor__field--wide">
      <span>{c('description')}</span>
      <input
        id={`${idPrefix}-description`}
        type="text"
        maxlength="500"
        autocomplete="off"
        bind:value={descriptionText}
        oninput={() => (unchanged = false)}
        aria-invalid={shownError('description') ? 'true' : undefined}
        aria-describedby={`${idPrefix}-description-help`}
        {disabled}
        data-line-edit-description
      />
      {#if shownError('description')}
        <small class="line-editor__error" id={`${idPrefix}-description-help`}>{shownError('description')}</small>
      {:else}
        <small id={`${idPrefix}-description-help`}>{c('descriptionHelp')}</small>
      {/if}
    </label>
    {/if}
    <label class="line-editor__field">
      <span>{hourly ? c('hours') : c('quantity')}</span>
      <input
        id={`${idPrefix}-hours`}
        type="text"
        inputmode="decimal"
        autocomplete="off"
        bind:value={hoursText}
        oninput={onRateOrHours}
        readonly={!hourly}
        aria-invalid={shownError('hours') ? 'true' : undefined}
        aria-describedby={`${idPrefix}-hours-help`}
        {disabled}
        data-line-edit-hours
      />
      <small id={`${idPrefix}-hours-help`} class:line-editor__error={Boolean(shownError('hours'))}>
        {#if shownError('hours')}{shownError('hours')}{:else if hourly}{c('hoursHelp')}{/if}
        {#if workedText}<span class="line-editor__note">{workedText}</span>{/if}
        {#if hourly && workerCount > 1}<span class="line-editor__note" data-line-edit-spread>{c('spread', { count: workerCount })}</span>{/if}
      </small>
    </label>
    <label class="line-editor__field">
      <span>{c('rate', { unit: rateUnit })}</span>
      <input
        id={`${idPrefix}-rate`}
        type="text"
        inputmode="decimal"
        autocomplete="off"
        bind:value={rateText}
        oninput={onRate}
        aria-invalid={shownError('rate') ? 'true' : undefined}
        aria-describedby={`${idPrefix}-rate-help`}
        {disabled}
        data-line-edit-rate
      />
      <small id={`${idPrefix}-rate-help`} class:line-editor__error={Boolean(shownError('rate'))}>
        {#if shownError('rate')}{shownError('rate')}{/if}
      </small>
    </label>
    <label class="line-editor__field">
      <span>{c('amount', { currency })}</span>
      <input
        id={`${idPrefix}-amount`}
        type="text"
        inputmode="decimal"
        autocomplete="off"
        bind:value={amountText}
        oninput={onAmount}
        aria-invalid={shownError('amount') ? 'true' : undefined}
        aria-describedby={`${idPrefix}-amount-help`}
        {disabled}
        data-line-edit-amount
      />
      <small id={`${idPrefix}-amount-help`} class:line-editor__error={Boolean(shownError('amount'))} aria-live="polite">
        {#if shownError('amount')}
          {shownError('amount')}
        {:else if driver === 'amount' && fromAmount}
          <span data-line-edit-rate-becomes>{c('rateBecomes', { rate: `${money(fromAmount.rateMinor)}${hourly ? '/h' : ''}` })}</span>
          {#if !fromAmount.exact}
            <span class="line-editor__note" data-line-edit-real-amount
              >{c('realAmount', { amount: money(amountMinorFor(parsedMinutes!, fromAmount.rateMinor)) })}</span
            >
          {/if}
        {:else}
          {c('amountHelp')}
        {/if}
      </small>
    </label>
  </div>
  {#if submitted && hasErrors}
    <p class="line-editor__error" role="alert">{c('errorSummary')}</p>
  {:else if error}
    <p class="line-editor__error" role="alert" tabindex="-1" bind:this={errorBox} data-line-edit-error>{error}</p>
  {:else if unchanged}
    <p class="line-editor__muted" role="status">{c('noChange')}</p>
  {/if}
  <div class="line-editor__actions">
    <button type="button" class="primary-button" disabled={disabled || saving} onclick={apply} data-line-edit-apply
      >{saving ? c('applying') : c('apply')}</button
    >
    <button type="button" class="secondary-button" disabled={saving} onclick={onCancel} data-line-edit-cancel>{c('cancel')}</button>
  </div>
</div>

<style>
  .line-editor {
    display: grid;
    gap: 0.75rem;
    padding: 0.75rem;
    border: 1px solid var(--ja-border, #d8d6cc);
    border-radius: 10px;
    background: var(--ja-surface-muted, #f7f6f1);
  }
  .line-editor__fields {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
  }
  .line-editor__field {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
    align-content: start;
  }
  .line-editor__field--wide {
    grid-column: 1 / -1;
  }
  .line-editor__field > span {
    font-weight: 700;
    font-size: 0.85rem;
  }
  .line-editor__field input {
    width: 100%;
    min-height: 2.75rem;
    min-width: 0;
  }
  .line-editor__field input[readonly] {
    background: transparent;
    color: var(--ja-text-secondary, #57574f);
  }
  .line-editor__field input[aria-invalid='true'] {
    border-color: var(--ja-danger, #b42318);
    outline-color: var(--ja-danger, #b42318);
  }
  .line-editor__field small {
    display: grid;
    gap: 0.2rem;
    color: var(--ja-text-secondary, #57574f);
    font-size: 0.8rem;
  }
  .line-editor__note {
    color: var(--ja-text-secondary, #57574f);
    font-style: italic;
  }
  .line-editor__error,
  .line-editor__field small.line-editor__error {
    margin: 0;
    color: var(--ja-danger, #b42318);
  }
  .line-editor__muted {
    margin: 0;
    color: var(--ja-text-muted, #6b6b62);
    font-size: 0.85rem;
  }
  .line-editor__actions {
    scroll-margin-bottom: var(--line-editor-covered, 7rem);
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .line-editor__actions button {
    min-height: 44px;
  }
</style>
