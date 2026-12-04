<script lang="ts">
  /**
   * "Add overhead per hour" (plan 08 3.4), Project settings > Money. Off by default. When on,
   * the project's internal cost per hour is added on top of pay as its own line, and Money
   * shows "Profit after overhead" next to Profit (Profit itself never changes meaning).
   * Owner and Finance turn it on or off from a date, with a reason kept in the history.
   */
  import { onMount } from 'svelte';
  import { base } from '$app/paths';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { moneyText, type MoneyCopyKey } from '../money-copy';
  import { financeDate } from '../finance-line-text';

  type State = {
    available: boolean;
    hasPolicy: boolean;
    enabled: boolean;
    effectiveFrom: string | null;
    earliestFrom: string | null;
    canEdit: boolean;
    today: string;
  };

  let { projectId, locale }: { projectId: string; locale: PortalLocale } = $props();
  const t = (key: MoneyCopyKey, params: Record<string, string | number> = {}) =>
    moneyText(locale, key, params);
  const api = $derived(`${base}/app/api/projects/${encodeURIComponent(projectId)}/overhead`);

  let data = $state<State | null>(null);
  let loadError = $state(false);
  let editing = $state(false);
  let saving = $state(false);
  let effectiveFrom = $state('');
  let reason = $state('');
  let message = $state('');
  let messageKind = $state<'success' | 'danger'>('success');

  const firstDay = $derived(
    data ? (data.earliestFrom && data.earliestFrom > data.today ? data.earliestFrom : data.today) : '',
  );

  async function load() {
    loadError = false;
    try {
      const response = await fetch(api, { headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error(String(response.status));
      data = (await response.json()) as State;
    } catch {
      loadError = true;
    }
  }
  onMount(load);

  function openEditor() {
    effectiveFrom = firstDay;
    reason = '';
    message = '';
    editing = true;
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving || !data) return;
    saving = true;
    message = '';
    try {
      const response = await fetch(api, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ enabled: !data.enabled, effectiveFrom, reason }),
      });
      const body = (await response.json().catch(() => ({}))) as Partial<State> & {
        success?: boolean;
        message?: string;
        code?: string;
      };
      if (!response.ok || !body.success) {
        messageKind = 'danger';
        message =
          body.code === 'R4_SCHEMA_MISSING'
            ? t('overheadNeedsUpdate')
            : t('overheadFailed', { reason: body.message ?? String(response.status) });
        return;
      }
      data = body as State;
      editing = false;
      messageKind = 'success';
      message = t('overheadSaved');
    } catch {
      messageKind = 'danger';
      message = t('overheadFailed', { reason: '—' });
    } finally {
      saving = false;
    }
  }
</script>

{#if data?.available !== false}
  <section
    class="project-surface overhead-card"
    aria-labelledby="project-overhead-title"
    id="project-overhead"
    data-project-overhead={data ? (data.enabled ? 'on' : 'off') : 'loading'}
  >
    <div class="surface-heading">
      <h2 id="project-overhead-title">{t('overheadSwitch')}</h2>
      {#if data && !data.canEdit}<span class="read-only-note">{t('overheadReadOnly')}</span>{/if}
    </div>
    <p class="overhead-muted">{t('overheadHelp')}</p>

    {#if loadError}
      <p class="overhead-message is-danger" role="alert">
        {t('loadFailed')}
        <button type="button" class="secondary-button" onclick={load}>{t('loadFailedFix')}</button>
      </p>
    {:else if !data}
      <p class="overhead-muted" aria-live="polite">{t('loading')}</p>
    {:else}
      <p class="overhead-state" data-overhead-state>
        <strong
          >{data.enabled
            ? t('overheadOn', { date: financeDate(locale, data.effectiveFrom) })
            : t('overheadOff')}</strong
        >
      </p>
      <p class="overhead-muted">{t('overheadRuleNote')}</p>
      {#if !data.hasPolicy}
        <p class="overhead-muted" data-overhead-no-policy>{t('overheadNoPolicy')}</p>
      {:else if data.canEdit && !editing}
        <button type="button" class="secondary-button" onclick={openEditor} data-overhead-edit
          >{data.enabled ? t('overheadTurnOff') : t('overheadTurnOn')}</button
        >
      {/if}
      {#if editing}
        <form class="overhead-form" onsubmit={save} data-overhead-form>
          <label>
            <span>{t('overheadFrom')}</span>
            <input type="date" bind:value={effectiveFrom} min={firstDay} required />
          </label>
          <label>
            <span>{t('overheadReason')}</span>
            <textarea bind:value={reason} maxlength="500" rows="2" required></textarea>
            <small>{t('overheadReasonHelp')}</small>
          </label>
          <div class="overhead-actions">
            <button type="submit" class="primary-button" disabled={saving || !reason.trim() || !effectiveFrom}
              >{saving ? t('overheadSaving') : data.enabled ? t('overheadTurnOff') : t('overheadTurnOn')}</button
            >
            <button type="button" class="secondary-button" onclick={() => (editing = false)} disabled={saving}
              >{t('overheadCancel')}</button
            >
          </div>
        </form>
      {/if}
      {#if message}
        <p class="overhead-message" class:is-danger={messageKind === 'danger'} role="status">{message}</p>
      {/if}
    {/if}
  </section>
{/if}

<style>
  .overhead-card {
    display: grid;
    gap: 0.6rem;
    min-width: 0;
  }
  .overhead-muted {
    margin: 0;
    color: var(--project-muted, #6b6a63);
    font-size: 0.9rem;
  }
  .overhead-state {
    margin: 0;
  }
  .overhead-form {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }
  .overhead-form label {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }
  .overhead-form input,
  .overhead-form textarea {
    min-height: 2.75rem;
    min-width: 0;
    width: 100%;
    box-sizing: border-box;
    font: inherit;
  }
  .overhead-form small {
    color: var(--project-muted, #6b6a63);
  }
  .overhead-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .overhead-actions button {
    min-height: 44px;
  }
  .overhead-message {
    margin: 0;
    color: #0f766e;
  }
  .overhead-message.is-danger {
    color: #b42318;
  }
</style>
