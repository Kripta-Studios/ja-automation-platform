<script lang="ts">
  import type { PortalLocale } from '$lib/portal-i18n';
  import { documentSendCopy } from './document-send-copy';
  import { documentSendSelection, type SelectableRow } from './document-send-selection.svelte';

  /** The row's own "Send": opens the send dialog with this one file (ticked rows stay ticked). */
  let { row, locale }: { row: SelectableRow; locale: PortalLocale } = $props();
</script>

<button
  type="button"
  class="preview-link"
  data-document-send-one={row.id}
  aria-label={documentSendCopy(locale, 'sendRowLabel', { name: row.filename })}
  onclick={() => documentSendSelection.sendOne(row)}>{documentSendCopy(locale, 'sendRow')}</button
>
