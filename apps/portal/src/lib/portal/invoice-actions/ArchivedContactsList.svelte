<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { contactsText, type ClientContactsCopyKey } from '../client-contacts-copy';
  import { changeContactArchive, contactArchiveVersion, loadArchivedContacts } from './contact-archive';

  /**
   * "Show archived (1)" under a client's contacts, each with "Restore" (plan 04 section 9.2).
   * The page's contact lists only hold active contacts, so with a `clientId` the archived ones
   * are read from GET /app/api/invoices/contacts?archived=1, again after every archive or
   * restore. Rows passed in `contacts` that carry `archived_at` are the fallback.
   */
  type Row = Record<string, unknown>;
  let {
    contacts = [],
    clientId = '',
    locale,
  }: { contacts?: Row[]; clientId?: string; locale: PortalLocale } = $props();

  const t = (key: ClientContactsCopyKey, params: Record<string, string | number> = {}) =>
    contactsText(locale, key, params);
  let loaded = $state<Row[] | null>(null);
  let busyId = $state('');
  let failed = $state(false);
  const rows = $derived(loaded ?? contacts.filter((row) => Boolean(row.archived_at ?? row.archivedAt)));

  $effect(() => {
    if (!clientId) return;
    const id = clientId;
    return contactArchiveVersion.subscribe(() => {
      void loadArchivedContacts(id).then((result) => {
        if (result && id === clientId) loaded = result.contacts;
      });
    });
  });

  async function restore(id: string): Promise<void> {
    if (busyId) return;
    busyId = id;
    failed = false;
    const ok = await changeContactArchive('restoreClientContact', id);
    busyId = '';
    if (ok) await invalidateAll();
    else failed = true;
  }
</script>

{#if rows.length}
  <details class="archived-contacts" data-archived-contacts>
    <summary>{t('showArchived', { count: rows.length })}</summary>
    <ul>
      {#each rows as contact (String(contact.id))}
        <li>
          <span
            ><strong>{String(contact.name ?? '')}</strong>{#if contact.email}<small>{String(contact.email)}</small>{/if}</span
          >
          <button
            type="button"
            class="secondary-button"
            disabled={busyId === String(contact.id)}
            aria-label={`${t('restore')}: ${String(contact.name ?? '')}`}
            onclick={() => restore(String(contact.id))}
            data-contact-restore={String(contact.id)}>{t('restore')}</button
          >
        </li>
      {/each}
    </ul>
    {#if failed}<p class="archived-contacts__error" role="alert">{t('archiveFailed')}</p>{/if}
  </details>
{/if}

<style>
  .archived-contacts {
    min-width: 0;
  }
  .archived-contacts summary {
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
    cursor: pointer;
    font-weight: 600;
  }
  .archived-contacts summary:focus-visible {
    outline: 2px solid var(--ja-focus, #2563eb);
    outline-offset: 2px;
  }
  .archived-contacts ul {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .archived-contacts li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    color: var(--muted, #6b6a64);
  }
  .archived-contacts li > span {
    display: grid;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .archived-contacts button {
    min-height: 2.75rem;
  }
  .archived-contacts__error {
    margin: 0.4rem 0 0;
    color: var(--ja-danger, #a1261b);
  }
</style>
