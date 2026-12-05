<script lang="ts">
  /**
   * R5: open typed messages on the recipient's Home (plan 10, 5.1): "Message from {sender}",
   * the fixed sentence in his language, the typed text as written, one button that opens the
   * right screen and "Mark as done". A message closes by itself when he sends what was asked.
   */
  import { backOfficeText } from '../back-office-copy';
  import { page } from '$app/state';
  import { workerMessageAction, workerMessageText, type WorkerMessageTopic } from '@ja/domain';
  import WorkerMessageLines from './WorkerMessageLines.svelte';
  import { workerMessagesText } from '../worker-messages-copy';

  let { base, locale = 'en' }: { base: string; locale?: string } = $props();
  type Row = {
    id: string;
    topic: WorkerMessageTopic;
    projectName: string | null;
    dateFrom: string | null;
    dateTo: string | null;
    body: string | null;
    senderName: string;
    status: 'open' | 'done' | 'cancelled';
  };
  const messages = $derived(
    ((page.data as { workerMessages?: Row[] }).workerMessages ?? []).filter(
      (row) => row.status === 'open',
    ),
  );
  const pendingChanges = $derived((page.data as { pendingBackOfficeChanges?: number }).pendingBackOfficeChanges ?? 0);
  const missingCount = $derived((page.data as { missingCount?: number | null }).missingCount ?? null);
  const href = (row: Row) => {
    const target = workerMessageAction(row.topic, row.dateFrom).target;
    return `${base}${target}${target.includes('?') ? '&' : '?'}lang=${locale}`;
  };
</script>

{#if pendingChanges > 0}
  <p data-pending-back-office-count>{backOfficeText(locale, 'pendingChanges', { count: pendingChanges })}</p>
{/if}
{#if missingCount !== null}
  <!-- R5: the back office starts the day from the Missing list. -->
  <p class="home-missing">
    <a href={`${base}/app/time?view=missing&lang=${locale}`} data-home-missing
      >{workerMessagesText(locale, 'missing')}{missingCount ? ` (${missingCount})` : ''}</a
    >
  </p>
{/if}
{#if messages.length}
  <section class="home-messages" aria-label={workerMessageText(locale, 'title', { sender: '' }).trim()}>
    {#each messages as row (row.id)}
      <article class="home-message" data-home-worker-message={row.id}>
        <strong>{workerMessageText(locale, 'title', { sender: row.senderName })}</strong>
        <WorkerMessageLines message={{ ...row, messageId: row.id }} {locale} />
        <div class="home-message-actions">
          <a class="home-message-go" href={href(row)}
            >{workerMessageText(locale, workerMessageAction(row.topic, row.dateFrom).key)}</a
          >
          <WorkerMessageLines message={{ ...row, messageId: row.id }} {locale} doneButton />
        </div>
      </article>
    {/each}
  </section>
{/if}

<style>
  .home-missing {
    margin: 0 0 1rem;
  }
  .home-missing a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0.4rem 1rem;
    border: 1px solid var(--portal-border, #d6dce1);
    border-radius: 0.5rem;
    font-weight: 600;
    text-decoration: none;
    color: inherit;
  }
  .home-messages {
    display: grid;
    gap: 0.75rem;
    margin: 0 0 1rem;
  }
  .home-message {
    display: grid;
    gap: 0.5rem;
    padding: 0.9rem 1rem;
    border-radius: 0.75rem;
    border: 1px solid #f0c36d;
    background: #fff8e8;
    min-width: 0;
  }
  .home-message-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .home-message-go {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0.4rem 1rem;
    border-radius: 0.5rem;
    background: var(--portal-accent, #0b5cad);
    color: #fff;
    text-decoration: none;
    font-weight: 600;
  }
  @media (max-width: 420px) {
    .home-message-actions > :global(*) {
      flex: 1 1 100%;
      justify-content: center;
    }
  }
</style>
