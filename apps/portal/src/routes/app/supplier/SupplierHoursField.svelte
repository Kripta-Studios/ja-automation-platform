<script lang="ts">
  /**
   * A3/B1 (local): one hours field for the supplier forms. Accepts 7.5, 7,5,
   * 7:30 or 7h30, shows the live "= 9 h 50 min" confirmation, switches to H:MM
   * when the field is left, and warns above 12 h / blocks above 24 h for the
   * person's day when `otherMinutes` is given.
   * Integration 2026-12-01: parsing and the hint come from the shared helpers
   * (parseHoursText / hoursHintText, also behind ui/HoursInput.svelte); this
   * wrapper only adds the label and the supplier day-level 12 h / 24 h check.
   */
  import { parseHoursText } from '$lib/portal/sections/time-hours';
  import { clockHoursFromMinutes } from '$lib/portal/minute-hours';
  import { supplierDayLevel, supplierHoursHint } from '$lib/portal/supplier-person-hours';

  let {
    label,
    name = undefined,
    value = $bindable(''),
    required = false,
    allowZero = false,
    maxMinutes = 1440,
    invalidMessage,
    placeholder = '0:00',
    minutesName = undefined,
    otherMinutes = undefined,
    dayWarnText = undefined,
    dayBlockText = undefined,
    ariaInvalid = false,
    testId = undefined,
  }: {
    label: string;
    name?: string;
    value?: string;
    required?: boolean;
    allowZero?: boolean;
    maxMinutes?: number;
    invalidMessage: string;
    placeholder?: string;
    /** Also post the parsed minutes in a hidden field with this name. */
    minutesName?: string;
    /** Minutes the person already has on that day (without this entry). */
    otherMinutes?: number;
    dayWarnText?: (totalMinutes: number) => string;
    dayBlockText?: (totalMinutes: number) => string;
    ariaInvalid?: boolean;
    testId?: string;
  } = $props();

  const parsed = $derived(parseHoursText(value));
  const minutes = $derived(typeof parsed === 'number' ? parsed : null);
  const invalid = $derived(
    String(value ?? '').trim() !== '' &&
      (parsed === undefined ||
        minutes === null ||
        minutes > maxMinutes ||
        (!allowZero && minutes < 1)),
  );
  const day = $derived(
    otherMinutes === undefined || invalid ? null : supplierDayLevel(otherMinutes, minutes),
  );
  const blocked = $derived(day?.level === 'block');
  const message = $derived(
    invalid ? invalidMessage : blocked && dayBlockText ? dayBlockText(day!.total) : '',
  );
  const hint = $derived(invalid ? '' : supplierHoursHint(value));
  let input = $state<HTMLInputElement>();
  $effect(() => {
    input?.setCustomValidity(message);
  });
  function normalize(): void {
    if (typeof minutes === 'number' && !invalid) value = clockHoursFromMinutes(minutes);
  }
</script>

<label data-ui="field" class="supplier-hours-field"
  >{label}<input
    bind:this={input}
    type="text"
    inputmode="decimal"
    autocomplete="off"
    maxlength="7"
    {name}
    {placeholder}
    {required}
    bind:value
    onblur={normalize}
    aria-invalid={invalid || blocked || ariaInvalid ? 'true' : undefined}
    data-testid={testId}
  />{#if minutesName}<input
      type="hidden"
      name={minutesName}
      value={typeof minutes === 'number' && !invalid
        ? String(minutes)
        : allowZero && !String(value ?? '').trim()
          ? '0'
          : ''}
    />{/if}
  {#if message}
    <small class="cell-error" role="alert">{message}</small>
  {:else if day?.level === 'warn' && dayWarnText}
    <small class="cell-warn" data-supplier-day-warn>{dayWarnText(day.total)}</small>
  {:else if hint}
    <small class="muted" data-supplier-hours-hint>{hint}</small>
  {/if}
</label>

<style>
  .cell-error {
    color: var(--ja-danger, #b42318);
  }
  .cell-warn {
    color: var(--ja-warning-text, #8a4b00);
  }
</style>
