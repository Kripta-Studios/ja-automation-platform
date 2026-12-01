<script lang="ts">
  /**
   * Shared "send back" note: the same rule (required, 3 to 2,000 characters) and the
   * same copy wherever a reviewer returns hours, expenses or reports for correction.
   */
  import type { PortalLocale } from '../../portal-i18n';
  import {
    SEND_BACK_REASON_MAX,
    SEND_BACK_REASON_MIN,
    sendBackReasonCopy,
  } from '../send-back-reason';

  let {
    locale,
    value = '',
    name = 'reason',
    id = undefined,
    label = undefined,
    hint = undefined,
    required = true,
    rows = 2,
    autofocus = false,
  }: {
    locale: PortalLocale;
    value?: string;
    name?: string;
    id?: string;
    /** Override the shared label only where the context really differs. */
    label?: string;
    /** Override the shared hint; pass an empty string to hide it. */
    hint?: string;
    /** Period reports need the note only for some events (returned / disputed). */
    required?: boolean;
    rows?: number;
    autofocus?: boolean;
  } = $props();

  const copy = $derived(sendBackReasonCopy(locale));
  const uid = $props.id();
  const fieldId = $derived(id ?? `send-back-reason-${uid}`);
  const hintText = $derived(hint ?? copy.hint);

  function focusOnMount(node: HTMLTextAreaElement, enabled: boolean) {
    if (enabled) queueMicrotask(() => node.focus({ preventScroll: true }));
  }
</script>

<div class="send-back-reason" data-send-back-reason>
  <label for={fieldId}>{label ?? copy.label}</label>
  <textarea
    id={fieldId}
    {name}
    {rows}
    minlength={SEND_BACK_REASON_MIN}
    maxlength={SEND_BACK_REASON_MAX}
    {required}
    autocomplete="off"
    aria-describedby={hintText ? `${fieldId}-hint` : undefined}
    use:focusOnMount={autofocus}>{value}</textarea
  >
  {#if hintText}
    <small id={`${fieldId}-hint`}>{hintText}</small>
  {/if}
</div>

<style>
  .send-back-reason {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }
  label {
    font-weight: 600;
  }
  textarea {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    box-sizing: border-box;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--ja-control-border, #b8c0cc);
    border-radius: var(--ja-control-radius, 8px);
    background: var(--ja-white, #fff);
    font: inherit;
    resize: vertical;
  }
  small {
    color: var(--ja-steel, #5b6573);
    font-weight: 400;
  }
</style>
