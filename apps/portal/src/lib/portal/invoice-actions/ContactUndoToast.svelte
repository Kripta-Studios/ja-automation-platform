<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { contactsText, type ClientContactsCopyKey } from '../client-contacts-copy';
  import { changeContactArchive, UNDO_TOAST_MS } from './contact-archive';

  /**
   * "Contact archived. Undo" (catalogue rule 9): past tense, one line, Undo for 10 seconds.
   * Undo restores the contact (`restoreClientContact`). The toast is a polite live region and
   * the Undo button receives focus, so a keyboard user can undo at once with Enter.
   */
  let {
    contact = $bindable(null),
    locale,
  }: { contact?: { id: string; name: string; inUseProjects?: number } | null; locale: PortalLocale } = $props();

  const t = (key: ClientContactsCopyKey, params: Record<string, string | number> = {}) =>
    contactsText(locale, key, params);
  let message = $state('');
  let warning = $state('');
  let busy = $state(false);
  let undoButton = $state<HTMLButtonElement>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    if (!contact) return;
    message = t('archived');
    warning = contact.inUseProjects
      ? t('archiveInUse', { name: contact.name, count: contact.inUseProjects })
      : '';
    clearTimeout(timer);
    timer = setTimeout(() => {
      contact = null;
      message = '';
      warning = '';
    }, UNDO_TOAST_MS);
    queueMicrotask(() => undoButton?.focus());
    return () => clearTimeout(timer);
  });

  async function undo(): Promise<void> {
    if (!contact || busy) return;
    busy = true;
    const ok = await changeContactArchive('restoreClientContact', contact.id);
    busy = false;
    if (ok) {
      contact = null;
      warning = '';
      message = t('restored');
      await invalidateAll();
      setTimeout(() => (message = ''), 4000);
    } else message = t('archiveFailed');
  }
</script>

<div class="contact-undo-toast" role="status" aria-live="polite" data-contact-undo-toast>
  {#if contact || message}
    <p>{message}{#if warning}<br /><span class="contact-undo-toast__warning">{warning}</span>{/if}</p>
  {/if}
  {#if contact}
    <button type="button" class="secondary-button" bind:this={undoButton} disabled={busy} onclick={undo}
      >{t('undo')}</button
    >
  {/if}
</div>

<style>
  .contact-undo-toast {
    position: fixed;
    inset-inline: 1rem;
    bottom: max(1rem, env(safe-area-inset-bottom));
    z-index: 40;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    max-width: 32rem;
    margin-inline: auto;
    pointer-events: none;
  }
  .contact-undo-toast p,
  .contact-undo-toast button {
    pointer-events: auto;
  }
  .contact-undo-toast p {
    margin: 0;
    padding: 0.6rem 0.9rem;
    border-radius: 0.6rem;
    background: var(--ja-ink, #1f2937);
    color: var(--ja-on-ink, #fff);
  }
  .contact-undo-toast button {
    min-height: 2.75rem;
  }
</style>
