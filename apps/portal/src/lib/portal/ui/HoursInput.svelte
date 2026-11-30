<script lang="ts">
  /**
   * The one hours field of the capture screens (consistency A3, 2026-11-30).
   * Accepts "8", "7.5", "7,5", "7:30", "7h30" (parseHoursText, any whole minute)
   * and shows a visible live hint under the field ("9.83" -> "= 9 h 50 min"), so a
   * decimal is never misread; the hint is text, not a tooltip, so it shows on phones.
   *
   * With `minutesName` it also posts the canonical minutes in a hidden field and
   * reports invalid text through the browser's form validation (`invalidMessage`).
   * Any other attribute (class, data-testid, aria-*, readonly, title, onblur…) is
   * passed to the visible input.
   */
  import type { HTMLInputAttributes } from 'svelte/elements';
  import { hoursHintText, parseHoursText } from '../sections/time-hours';

  let {
    value = $bindable(''),
    minutesName,
    minMinutes = 0,
    maxMinutes = 1440,
    invalidMessage,
    showHint = true,
    hintClass = '',
    oninput,
    'aria-describedby': describedBy,
    ...rest
  }: Omit<HTMLInputAttributes, 'value' | 'type'> & {
    value?: string;
    /** Name of a hidden field that posts the whole minutes ('' while invalid). */
    minutesName?: string;
    minMinutes?: number;
    maxMinutes?: number;
    /** Browser validation message for invalid or out-of-range hours (forms only). */
    invalidMessage?: string;
    /** false while the caller shows an error or warning in the hint's place. */
    showHint?: boolean;
    hintClass?: string;
  } = $props();

  const uid = $props.id();
  const hintId = `hours-hint-${uid}`;
  let input = $state<HTMLInputElement>();
  const minutes = $derived(parseHoursText(value));
  const inRange = $derived(
    typeof minutes === 'number' && minutes >= minMinutes && minutes <= maxMinutes,
  );
  const hint = $derived(showHint && inRange ? hoursHintText(minutes) : '');
  $effect(() => {
    if (!invalidMessage || !input) return;
    input.setCustomValidity(String(value ?? '').trim() !== '' && !inRange ? invalidMessage : '');
  });
</script>

<input
  bind:this={input}
  type="text"
  inputmode="decimal"
  autocomplete="off"
  {...rest}
  {value}
  aria-describedby={[describedBy, hint ? hintId : ''].filter(Boolean).join(' ') || undefined}
  oninput={(event) => {
    value = event.currentTarget.value;
    // Validity follows the same keystroke, so a form error summary clears while typing.
    if (invalidMessage) {
      const typed = parseHoursText(value);
      event.currentTarget.setCustomValidity(
        value.trim() !== '' &&
          !(typeof typed === 'number' && typed >= minMinutes && typed <= maxMinutes)
          ? invalidMessage
          : '',
      );
    }
    oninput?.(event);
  }}
/>
{#if minutesName}
  <input type="hidden" name={minutesName} value={inRange ? String(minutes) : ''} />
{/if}
{#if hint}
  <small class={`hours-hint ${hintClass}`.trim()} id={hintId} data-hours-hint aria-live="polite"
    >{hint}</small
  >
{/if}

<style>
  .hours-hint {
    display: block;
    margin-top: 0.15rem;
    color: var(--ja-steel, #5f5d57);
    font-size: 0.78rem;
    font-weight: 500;
    line-height: 1.25;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
</style>
