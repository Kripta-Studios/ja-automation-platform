<script lang="ts">
  import { base } from '$app/paths';
  import { invalidateAll } from '$app/navigation';
  import type { PortalLocale } from '$lib/portal-i18n';
  import type { PortalData } from './portal-data';
  import {
    expenseOwnerControlsText,
    expenseOwnerBlockText,
    expenseOwnerFixLabel,
  } from './expense-owner-controls-copy';
  import { paymentMoney } from './payment-money';

  let {
    items,
    locale,
  }: { items: NonNullable<PortalData['undoableExpenses']>; locale: PortalLocale } = $props();
  let active = $state('');
  let busy = $state(false);
  let reason = $state('');
  let message = $state('');
  let remedy = $state<{ action: string; href: string } | null>(null);
  const c = (key: Parameters<typeof expenseOwnerControlsText>[1]) =>
    expenseOwnerControlsText(locale, key);

  async function restore(e: SubmitEvent, id: string, version: number) {
    e.preventDefault();
    if (busy) return;
    busy = true;
    message = '';
    remedy = null;
    try {
      const response = await fetch(
        `${base}/app/api/expenses/${encodeURIComponent(id)}/owner-controls`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ operation: 'undo_delete', version, reason }),
        },
      );
      const result = await response.json();
      if (!response.ok || !result.success) {
        message =
          result.code && result.code !== 'record_blocked'
            ? expenseOwnerBlockText(locale, result.code)
            : c('undoBlocked');
        if (result.fix?.href) remedy = result.fix;
      } else {
        active = '';
        reason = '';
        message = c('undoDone');
      }
      await invalidateAll();
    } catch {
      message = c('failedUnknown');
    } finally {
      busy = false;
    }
  }
</script>

{#if items.length || message}
  <section class="detail-panel" aria-label={c('undoTitle')} id="expense-undo-list" data-expense-undo>
    <h2>{c('undoTitle')}</h2>
    {#if message}<p role="status">{message}</p>{/if}
    {#if remedy}<a href={`${base}${remedy.href}`}>{expenseOwnerFixLabel(locale, remedy.action)}</a
      >{/if}
    {#each items as item (item.id)}
      <p>
        {item.spentOn} · {item.vendor ?? '—'} · {paymentMoney(
          item.amountMinor,
          item.currency,
          locale,
        )}
      </p>
      {#if active === item.id}
        <form onsubmit={(e) => restore(e, item.id, item.version)}>
          <label
            >{c('reason')}
            <input bind:value={reason} minlength="3" maxlength="2000" required /></label
          >
          <button type="submit" disabled={busy}>{c('undoDelete')}</button>
        </form>
      {:else}
        <button
          type="button"
          class="secondary-button"
          disabled={busy}
          onclick={() => {
            active = item.id;
            reason = '';
            message = '';
            remedy = null;
          }}>{c('undoDelete')}</button
        >
      {/if}
    {/each}
  </section>
{/if}
