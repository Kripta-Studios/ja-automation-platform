<script lang="ts">
  import { untrack } from 'svelte';
  import { durationMinutes, endsNextDay, intervalMinutes } from './time-entry-clock';
  import { clockHoursText } from '../sections/time-hours';
  import HoursInput from './HoursInput.svelte';

  let {
    translate,
    initialStart = '',
    initialEnd = '',
    initialBreak = 0,
    legacyMinutes,
    currentMinutes = $bindable(null),
  }: {
    translate: (value: string) => string;
    initialStart?: string;
    initialEnd?: string;
    initialBreak?: number;
    legacyMinutes?: number;
    /** The minutes this form will save (null while incomplete or invalid), for day checks. */
    currentMinutes?: number | null;
  } = $props();
  const isLegacy = $derived(legacyMinutes !== undefined && !initialStart && !initialEnd);
  let useInterval = $state(untrack(() => !!initialStart || !!initialEnd));
  // A3: hours read as H:MM ("9:50"), never "9.8333"; the field still accepts 9.83 or 9,5.
  let hours = $state(
    untrack(() => (legacyMinutes === undefined ? '' : clockHoursText(legacyMinutes))),
  );
  let start = $state(untrack(() => initialStart));
  let end = $state(untrack(() => initialEnd));
  let pauseHours = $state(untrack(() => (initialBreak ? clockHoursText(initialBreak) : '')));
  let endInput = $state<HTMLInputElement>();
  const pauseMinutes = $derived(pauseHours.trim() === '' ? 0 : durationMinutes(pauseHours));
  const minutes = $derived(intervalMinutes(start, end, pauseMinutes ?? NaN));
  const enteredMinutes = $derived.by(() => {
    const value = durationMinutes(hours);
    return value !== null && value > 0 ? value : null;
  });
  const clockHours = (value: number): string => `${clockHoursText(value)} h`;
  $effect(() => {
    currentMinutes = useInterval ? minutes : enteredMinutes;
  });
  $effect(() => {
    endInput?.setCustomValidity(
      useInterval && start && end && minutes === null
        ? translate(
            'End time must differ from the start time, with a break shorter than the shift.',
          )
        : '',
    );
  });
</script>

{#if isLegacy}
  <p class="time-range-help">
    {translate('This record has a duration but no recorded start and end times.')}
  </p>
{/if}
<label class="time-range-choice">
  <input type="checkbox" bind:checked={useInterval} />
  <span>{translate('Add start and end times')}</span>
</label>
{#if useInterval}
  <fieldset class="time-range-fields">
    <legend>{translate('Time range')}</legend>
    <label
      ><span>{translate('Start time')}</span><input
        name="startTime"
        type="time"
        step="60"
        required
        bind:value={start}
      /></label
    >
    <label
      ><span>{translate('End time')}</span><input
        name="endTime"
        type="time"
        step="60"
        required
        bind:value={end}
        bind:this={endInput}
      /></label
    >
    <label
      ><span>{translate('Break (for example 0:30)')}</span><HoursInput
        name="breakHours"
        placeholder="0:00"
        maxMinutes={1439}
        invalidMessage={translate('Enter a valid break, for example 0:30, shorter than 24 hours.')}
        bind:value={pauseHours}
      /></label
    >
    <input name="breakMinutes" type="hidden" value={pauseMinutes ?? ''} />
    <div class="time-range-total">
      <span>{translate('Calculated duration')}</span><output aria-live="polite"
        >{minutes === null ? '—' : clockHours(minutes)}{minutes !== null &&
        endsNextDay(start, end)
          ? ` · ${translate('Ends the next day')}`
          : ''}</output
      >
    </div>
    <input name="minutes" type="hidden" value={minutes ?? ''} />
    <p class="time-range-help">
      {translate('The duration is calculated from the start and end times, less any break.')}
      {translate("Use the project's local time. An end time earlier than the start ends the next day.")}
    </p>
  </fieldset>
{:else}
  <label
    ><span>{translate('Actual hours')}</span><HoursInput
      name="durationHours"
      required
      placeholder="0:00"
      minMinutes={1}
      invalidMessage={translate('Enter a number of hours greater than 0 and no more than 24.')}
      bind:value={hours}
    /></label
  >
  <input name="minutes" type="hidden" value={enteredMinutes ?? ''} />
  <p class="time-range-help">
    {translate('Actual duration')}: {enteredMinutes === null ? '—' : clockHours(enteredMinutes)}
  </p>
  <p class="time-range-help">
    {translate('Enter hours, for example 7.5 or 7:30.')}
  </p>
{/if}

<style>
  .time-range-fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1rem;
    min-width: 0;
    padding: 1rem;
    border: 1px solid var(--ja-border, #d8d4cc);
    border-radius: 0.75rem;
  }
  .time-range-fields legend {
    padding: 0 0.35rem;
    font-weight: 600;
  }
  .time-range-fields label,
  .time-range-total {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    min-width: 0;
  }
  .time-range-fields input {
    min-width: 0;
    width: 100%;
    box-sizing: border-box;
  }
  .time-range-total output {
    padding: 0.7rem 0;
    font-size: 1.1rem;
    font-variant-numeric: tabular-nums;
  }
  .time-range-help {
    grid-column: 1 / -1;
    margin: 0;
    font-size: 0.875rem;
    line-height: 1.5;
    color: var(--ja-steel, #77756d);
  }
  .time-range-choice {
    display: flex;
    align-items: center;
    gap: 0.65rem;
  }
  .time-range-choice input {
    width: auto;
  }
  @media (max-width: 420px) {
    .time-range-fields {
      grid-template-columns: 1fr;
    }
  }
</style>
