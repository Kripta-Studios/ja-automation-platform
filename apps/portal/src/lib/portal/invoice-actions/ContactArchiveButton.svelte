<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { contactsText, type ClientContactsCopyKey } from '../client-contacts-copy';
  import { changeContactArchiveResult } from './contact-archive';

  /** "Archive" on a contact row (replaces "Delete contact"); the section shows the Undo toast. */
  let {
    contactId,
    name,
    locale,
    onarchived,
  }: {
    contactId: string;
    name: string;
    locale: PortalLocale;
    onarchived?: (contact: { id: string; name: string; inUseProjects: number }) => void;
  } = $props();

  const t = (key: ClientContactsCopyKey, params: Record<string, string | number> = {}) =>
    contactsText(locale, key, params);
  let busy = $state(false);
  let failed = $state(false);

  async function archive(): Promise<void> {
    if (busy) return;
    busy = true;
    failed = false;
    const result = await changeContactArchiveResult('archiveClientContact', contactId);
    busy = false;
    if (!result.ok) {
      failed = true;
      return;
    }
    onarchived?.({ id: contactId, name, inUseProjects: result.inUseProjects });
    await invalidateAll();
  }
</script>

<button
  type="button"
  class="secondary-button contact-archive-button"
  disabled={busy}
  aria-label={`${t('archive')}: ${name}`}
  onclick={archive}
  data-contact-archive={contactId}>{t('archive')}</button
>
{#if failed}<p class="contact-archive-button__error" role="alert">{t('archiveFailed')}</p>{/if}

<style>
  .contact-archive-button {
    min-height: 2.75rem;
  }
  .contact-archive-button__error {
    flex-basis: 100%;
    margin: 0;
    color: var(--ja-danger, #a1261b);
  }
</style>
