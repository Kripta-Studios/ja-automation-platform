<script lang="ts" module>
  /** One row of `listInvoiceEmailHistory` (invoice page load, owner / finance only). */
  export type InvoiceEmailHistoryEntry = {
    outboxEventId: string;
    topic: string;
    recipient: string;
    kind: 'to' | 'cc' | null;
    status: string;
    requestedAt: string;
    acceptedAt: string | null;
    requestedByName: string | null;
    attachments: Array<{ filename: string; byteLength: number | null; documentId: string | null }>;
  };
</script>

<script lang="ts">
  import type { PortalLocale } from '$lib/portal-i18n';
  import { documentEmailText, type DocumentEmailCopyKey } from '../documents/document-email-copy';
  import { formatBytes } from '../documents/document-email-logic';

  /**
   * Who got this invoice by e-mail and with which files: one row per address (each address
   * gets its own e-mail), newest first, with the delivery status, who asked for it and the
   * attachment names (invoice PDF and any project files).
   */
  let { entries = [], locale }: { entries?: InvoiceEmailHistoryEntry[]; locale: PortalLocale } = $props();

  const t = (key: DocumentEmailCopyKey, params: Record<string, string | number> = {}) =>
    documentEmailText(locale, key, params);
  const SHOWN = 5;
  let showAll = $state(false);
  const visible = $derived(showAll ? entries : entries.slice(0, SHOWN));

  const statusKey: Record<string, DocumentEmailCopyKey> = {
    queued: 'statusQueued',
    sending: 'statusSending',
    retrying: 'statusRetrying',
    accepted: 'statusAccepted',
    failed: 'statusFailed',
    uncertain: 'statusUncertain',
  };
  const statusText = (status: string) => {
    const key = statusKey[status];
    return key ? t(key) : status;
  };
  const tone = (status: string) =>
    status === 'accepted' ? 'ok' : status === 'failed' || status === 'uncertain' ? 'bad' : 'wait';
  /** "2026-12-08 14:05" in UTC, as stored. */
  const when = (value: string | null) => (value ? value.replace('T', ' ').slice(0, 16) : '');
</script>

{#if entries.length}
  <section class="invoice-email-history no-print" aria-labelledby="invoice-email-history-title" data-invoice-email-history>
    <h3 id="invoice-email-history-title">{t('historyTitle')}</h3>
    <p class="invoice-email-history__help">{t('historyHelp')}</p>
    <ul class="invoice-email-history__list">
      {#each visible as entry (entry.outboxEventId)}
        <li class="invoice-email-history__item" data-invoice-email-history-row={entry.outboxEventId} data-status={entry.status}>
          <div class="invoice-email-history__head">
            <span class="invoice-email-history__recipient">
              {entry.recipient}{#if entry.kind === 'cc'}<span class="invoice-email-history__cc">{' '}· {t('historyCc')}</span>{/if}
            </span>
            <span class={`invoice-email-history__status invoice-email-history__status--${tone(entry.status)}`}>{statusText(entry.status)}</span>
          </div>
          <p class="invoice-email-history__meta">
            <time datetime={entry.requestedAt}>{when(entry.requestedAt)}</time>{#if entry.requestedByName}
              {' '}· {t('historyBy', { name: entry.requestedByName })}{/if}{#if entry.topic === 'project-documents.email.requested'}
              {' '}· {t('historyWithFiles')}{/if}
          </p>
          {#if entry.attachments.length}
            <div class="invoice-email-history__files">
              <ul aria-label={t('historyAttachments')} data-invoice-email-history-attachments>
                {#each entry.attachments as attachment, index (`${index}:${attachment.documentId ?? attachment.filename}`)}
                  <li data-document-id={attachment.documentId ?? undefined}>
                    {attachment.filename}{#if attachment.byteLength}<span class="invoice-email-history__size">
                        ({formatBytes(attachment.byteLength, locale)})</span
                      >{/if}
                  </li>
                {/each}
              </ul>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if entries.length > SHOWN}
      <button type="button" class="secondary-button invoice-email-history__more" aria-expanded={showAll} onclick={() => (showAll = !showAll)}>
        {showAll ? t('historyShowFewer') : t('historyShowAll', { count: entries.length })}
      </button>
    {/if}
  </section>
{/if}

<style>
  .invoice-email-history {
    display: grid;
    gap: 0.5rem;
    min-width: 0;
    margin-top: 0.75rem;
    padding: 0.75rem 0.9rem;
    border: 1px solid var(--line, #e7e5df);
    border-radius: 0.75rem;
    background: var(--ja-surface, #fff);
  }
  .invoice-email-history h3 {
    margin: 0;
    font-size: 1rem;
  }
  .invoice-email-history p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .invoice-email-history__help,
  .invoice-email-history__meta {
    color: var(--muted, #6b6a64);
    font-size: 0.85rem;
  }
  .invoice-email-history__list {
    display: grid;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .invoice-email-history__item {
    display: grid;
    gap: 0.2rem;
    min-width: 0;
    padding-top: 0.5rem;
    border-top: 1px solid var(--line, #e7e5df);
  }
  .invoice-email-history__item:first-child {
    padding-top: 0;
    border-top: 0;
  }
  .invoice-email-history__head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.25rem 0.75rem;
    min-width: 0;
  }
  .invoice-email-history__recipient {
    font-weight: 600;
    overflow-wrap: anywhere;
    min-width: 0;
  }
  .invoice-email-history__cc {
    font-weight: 400;
  }
  .invoice-email-history__status {
    font-size: 0.85rem;
    font-weight: 600;
  }
  .invoice-email-history__status--ok {
    color: var(--ja-status-success, #067647);
  }
  .invoice-email-history__status--bad {
    color: var(--danger, #b42318);
  }
  .invoice-email-history__files ul {
    margin: 0;
    padding-left: 1.1rem;
    font-size: 0.9rem;
  }
  .invoice-email-history__files li {
    overflow-wrap: anywhere;
  }
  .invoice-email-history__size {
    color: var(--muted, #6b6a64);
  }
  .invoice-email-history__more {
    justify-self: start;
    min-height: 2.75rem;
  }
</style>
