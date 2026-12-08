<script lang="ts">
  import type { PortalLocale } from '$lib/portal-i18n';
  import { documentSendCopy } from './document-send-copy';
  import { DOCUMENT_SEND_HINT_ID, DOCUMENT_SEND_MAX_COUNT, documentSendSelection } from './document-send-selection.svelte';
  import ProjectDocumentsSendDialog from './ProjectDocumentsSendDialog.svelte';

  /**
   * Documents list (owner and finance): the sticky "Send selected (N)" bar while rows are
   * ticked, and the send dialog (opened from the bar or a row's own "Send"). Closing the
   * native dialog returns focus to the button that opened it.
   */
  let { locale, senderName = '' }: { locale: PortalLocale; senderName?: string } = $props();

  const selection = documentSendSelection;
</script>

{#if selection.ids.length}
  <div class="document-send-bar no-print" role="region" aria-label={documentSendCopy(locale, 'title')} data-document-send-bar>
    <p aria-live="polite">
      <strong>{documentSendCopy(locale, 'barSelected', { count: selection.ids.length, project: selection.projectLabel })}</strong>
      <small id={DOCUMENT_SEND_HINT_ID} data-document-send-hint
        >{selection.ids.length >= DOCUMENT_SEND_MAX_COUNT
          ? documentSendCopy(locale, 'maxCount', { count: DOCUMENT_SEND_MAX_COUNT })
          : documentSendCopy(locale, 'otherProject', { project: selection.projectLabel })}</small
      >
    </p>
    <div class="document-send-bar__actions">
      <button type="button" class="primary-button" onclick={() => selection.openSelected()} data-document-send-selected
        >{documentSendCopy(locale, 'sendSelected', { count: selection.ids.length })}</button
      >
      <button type="button" class="secondary-button" onclick={() => selection.reset()} data-document-send-clear
        >{documentSendCopy(locale, 'clear')}</button
      >
    </div>
  </div>
{/if}

{#if selection.dialog}
  {#key selection.dialog}
    <ProjectDocumentsSendDialog
      projectId={selection.dialog.projectId}
      projectLabel={selection.dialog.projectLabel}
      chosenIds={selection.dialog.ids}
      {locale}
      {senderName}
      onclose={() => selection.close()}
      onsent={(ids) => selection.sent(ids)}
    />
  {/key}
{/if}

<style>
  .document-send-bar {
    position: sticky;
    /* Below the portal's sticky header (4.35–4.8rem high, z-index 15), never under it. */
    top: 5.25rem;
    z-index: 5;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    margin: 0 0 0.75rem;
    padding: 0.6rem 0.75rem;
    border: 1px solid var(--line, #d8d6cf);
    border-radius: 0.75rem;
    background: var(--ja-surface, #fff);
    box-shadow: 0 4px 14px rgb(15 23 42 / 12%);
    min-width: 0;
  }
  .document-send-bar p {
    display: grid;
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .document-send-bar small {
    color: var(--muted, #6b6a64);
  }
  .document-send-bar__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .document-send-bar__actions button {
    min-height: 44px;
  }
</style>
