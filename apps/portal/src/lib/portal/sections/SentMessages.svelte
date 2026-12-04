<script lang="ts">
  /**
   * R5 "Messages sent" (plan 10, 5.4 and 8.3 `show=messages`): the owner sees all, the back
   * office its own (server rule). Status Waiting / Done / "Done: {name} sent it on {date}" /
   * Cancelled, "e-mail not delivered" with the address check, and "Cancel message" while open.
   * Loaded when opened.
   */
  import { base } from '$app/paths';
  import { page } from '$app/state';
  import { workerMessagesText, type WorkerMessagesCopyKey } from '../worker-messages-copy';

  let { locale = 'en', projectId = null }: { locale?: string; projectId?: string | null } =
    $props();
  const t = (key: WorkerMessagesCopyKey, params: Record<string, string | number> = {}) =>
    workerMessagesText(locale, key, params);
  const tag = $derived(locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-GB');
  const shortDate = (iso: string) =>
    new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      new Date(iso),
    );

  type Row = {
    id: string;
    recipientName: string;
    projectName: string | null;
    topic: 'hours' | 'expenses' | 'daily_report' | 'other';
    status: 'open' | 'done' | 'cancelled';
    doneBy: 'auto' | 'worker' | 'sender' | null;
    doneAt: string | null;
    emailStatus: 'none' | 'queued' | 'sent' | 'failed';
    createdAt: string;
    readAt: string | null;
  };
  let open = $state(page.url.searchParams.get('show') === 'messages');
  let rows = $state<Row[] | null>(null);
  let busyId = $state('');
  let failed = $state(false);

  const topicKey: Record<Row['topic'], WorkerMessagesCopyKey> = {
    hours: 'topicHours',
    expenses: 'topicExpenses',
    daily_report: 'topicReport',
    other: 'topicOther',
  };

  async function load() {
    failed = false;
    try {
      const query = new URLSearchParams();
      if (projectId) query.set('project', projectId);
      const response = await fetch(`${base}/app/api/worker-messages?${query}`, {
        headers: { accept: 'application/json' },
      });
      const body = (await response.json().catch(() => ({}))) as { rows?: Row[] };
      rows = response.ok ? (body.rows ?? []) : [];
      failed = !response.ok;
    } catch {
      rows = [];
      failed = true;
    }
  }
  $effect(() => {
    if (open && rows === null) void load();
  });

  async function cancel(id: string) {
    if (busyId) return;
    busyId = id;
    try {
      await fetch(`${base}/app/api/worker-messages/${encodeURIComponent(id)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ operation: 'cancel' }),
      });
      await load();
    } finally {
      busyId = '';
    }
  }

  function status(row: Row): string {
    if (row.status === 'cancelled') return t('stCancelled');
    if (row.status === 'done' && row.doneBy === 'auto' && row.doneAt)
      return t('doneAuto', { name: row.recipientName, date: shortDate(row.doneAt) });
    if (row.status === 'done') return t('stDone');
    return row.readAt ? t('stRead') : t('stSent');
  }
</script>

<details class="sm" bind:open data-testid="sent-messages">
  <summary>{t('sentList')}</summary>
  {#if rows === null}
    <p class="sm-muted">…</p>
  {:else if failed}
    <p class="sm-muted">{t('failed')}</p>
  {:else if !rows.length}
    <p class="sm-muted">{t('messagesEmpty')}</p>
  {:else}
    <ul class="sm-rows">
      {#each rows as row (row.id)}
        <li class="sm-row" data-sent-message={row.id}>
          <div class="sm-text">
            <strong>{row.recipientName}</strong>
            <span class="sm-muted"
              >{t(topicKey[row.topic])}{row.projectName ? ` · ${row.projectName}` : ''} · {shortDate(
                row.createdAt,
              )}</span
            >
            <span>{status(row)}</span>
            {#if row.emailStatus === 'failed'}
              <span class="sm-warn">{t('emailFailed', { name: row.recipientName })}</span>
            {/if}
          </div>
          {#if row.status === 'open'}
            <button
              type="button"
              class="sm-cancel"
              onclick={() => cancel(row.id)}
              disabled={busyId === row.id}>{t('cancelMessage')}</button
            >
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</details>

<style>
  .sm {
    border-top: 1px solid var(--portal-border, #d6dce1);
    padding-top: 0.75rem;
  }
  .sm summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    font-weight: 600;
    cursor: pointer;
  }
  .sm-rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  .sm-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: space-between;
    align-items: center;
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--portal-border, #d6dce1);
    border-radius: 0.5rem;
  }
  .sm-text {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .sm-muted {
    color: var(--portal-muted, #5b6670);
    margin: 0;
  }
  .sm-warn {
    color: #8a1c1c;
  }
  .sm-cancel {
    min-height: 44px;
    padding: 0.4rem 0.9rem;
    border: 1px solid var(--portal-border, #d6dce1);
    border-radius: 0.5rem;
    background: transparent;
    font: inherit;
    cursor: pointer;
  }
  @media (max-width: 480px) {
    .sm-cancel {
      flex: 1 1 100%;
    }
  }
</style>
