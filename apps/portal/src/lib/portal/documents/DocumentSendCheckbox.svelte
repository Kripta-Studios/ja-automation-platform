<script lang="ts">
  import type { PortalLocale } from '$lib/portal-i18n';
  import { documentSendCopy } from './document-send-copy';
  import { DOCUMENT_SEND_HINT_ID, documentSendSelection, type SelectableRow } from './document-send-selection.svelte';

  /**
   * The "select to send" tick of one Documents row (owner and finance only; the parent
   * decides). Rows of another project than the ticked ones (or past the limit) are disabled;
   * the reason is written once, in the "Send selected" bar, and each disabled tick points to it
   * (a per-row copy repeated the same sentence down the whole list for screen readers).
   */
  let { row, locale }: { row: SelectableRow; locale: PortalLocale } = $props();

  const selection = documentSendSelection;
  const checked = $derived(selection.ids.includes(row.id));
  const blocked = $derived(selection.blocked(row));
</script>

<span class="document-send-tick" data-document-send-tick={row.id}>
  <label title={documentSendCopy(locale, 'selectFile', { name: row.filename })}>
    <input
      type="checkbox"
      {checked}
      disabled={!checked && blocked !== null}
      aria-label={documentSendCopy(locale, 'selectFile', { name: row.filename })}
      aria-describedby={blocked ? DOCUMENT_SEND_HINT_ID : undefined}
      onchange={(event) => selection.toggle(row, event.currentTarget.checked)}
    />
    <span class="document-send-tick__text" aria-hidden="true">{documentSendCopy(locale, 'selectShort')}</span>
  </label>
</span>

<style>
  .document-send-tick {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.5rem;
    min-width: 0;
  }
  .document-send-tick label {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 44px;
    min-width: 44px;
    cursor: pointer;
    font-size: 0.9rem;
  }
  .document-send-tick input {
    width: 1.25rem;
    height: 1.25rem;
    margin: 0;
  }
  .document-send-tick input:disabled + .document-send-tick__text {
    opacity: 0.55;
  }
</style>
