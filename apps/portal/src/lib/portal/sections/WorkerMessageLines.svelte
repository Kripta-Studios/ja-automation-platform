<script lang="ts">
  /**
   * R5: what the worker reads in a typed message (inbox and Home). The fixed sentence is
   * rendered here in the reader's language; the typed text is shown exactly as written, as
   * plain text (Svelte escapes it; no link is made clickable). With `doneButton` it renders
   * only the "Mark as done" button of an open message.
   */
  import { base } from '$app/paths';
  import { invalidateAll } from '$app/navigation';
  import {
    workerMessageSentence,
    workerMessageText,
    type WorkerMessageTopic,
  } from '@ja/domain';

  type Message = {
    messageId: string;
    topic: WorkerMessageTopic;
    projectName: string | null;
    dateFrom: string | null;
    dateTo: string | null;
    body: string | null;
    status: 'open' | 'done' | 'cancelled';
  };
  let {
    message,
    locale = 'en',
    doneButton = false,
  }: { message: Message; locale?: string; doneButton?: boolean } = $props();
  const sentence = $derived(workerMessageSentence(locale, message));
  let busy = $state(false);
  let failed = $state(false);

  async function markDone() {
    if (busy) return;
    busy = true;
    failed = false;
    try {
      const response = await fetch(
        `${base}/app/api/worker-messages/${encodeURIComponent(message.messageId)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ operation: 'done' }),
        },
      );
      if (!response.ok) failed = true;
      else await invalidateAll();
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }
</script>

{#if doneButton}
  {#if message.status === 'open'}
    <button type="button" class="wm-done" onclick={markDone} disabled={busy} data-worker-message-done
      >{workerMessageText(locale, 'markDone')}</button
    >
    {#if failed}<span class="wm-failed" role="status">!</span>{/if}
  {/if}
{:else}
  <span class="wm-lines" data-worker-message={message.messageId}>
    {#if sentence}<span class="wm-sentence">{sentence}</span>{/if}
    {#if message.body}<span class="wm-body">{message.body}</span>{/if}
    {#if message.status === 'done'}<span class="wm-state">{workerMessageText(locale, 'stDone')}</span
      >{/if}
  </span>
{/if}

<style>
  .wm-lines {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }
  .wm-sentence {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .wm-body {
    white-space: pre-line;
    overflow-wrap: anywhere;
    unicode-bidi: plaintext;
  }
  .wm-state {
    color: var(--portal-muted, #5b6670);
    font-size: 0.9rem;
  }
  .wm-done {
    min-height: 44px;
    padding: 0.4rem 0.9rem;
    border: 1px solid var(--portal-border, #d6dce1);
    border-radius: 0.5rem;
    background: transparent;
    font: inherit;
    cursor: pointer;
  }
  .wm-failed {
    color: #8a1c1c;
    font-weight: 700;
  }
</style>
