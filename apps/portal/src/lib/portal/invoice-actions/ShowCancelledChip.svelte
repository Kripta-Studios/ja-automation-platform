<script lang="ts">
  import type { PortalLocale } from '$lib/portal-i18n';
  import { invoiceActionsText, type InvoiceActionsCopyKey } from '../invoice-actions-copy';

  /**
   * "Show cancelled" filter chip (plan 04 section 13.3): cancelled invoices are hidden by
   * default in every list; the chip brings them back. A toggle button, so screen readers
   * hear its state; the count of hidden invoices is shown when there are any.
   */
  let {
    locale,
    pressed = $bindable(false),
    count = 0,
  }: { locale: PortalLocale; pressed?: boolean; count?: number } = $props();

  const t = (key: InvoiceActionsCopyKey, params: Record<string, string | number> = {}) =>
    invoiceActionsText(locale, key, params);
</script>

{#if count > 0 || pressed}
  <button
    type="button"
    class="show-cancelled-chip"
    aria-pressed={pressed}
    onclick={() => (pressed = !pressed)}
    data-invoice-show-cancelled
    >{t('showCancelled')}{#if count > 0}<span class="show-cancelled-chip__count">{count}</span>{/if}</button
  >
{/if}

<style>
  .show-cancelled-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 2.75rem;
    padding: 0 0.9rem;
    border: 1px solid var(--line, #d8d6cf);
    border-radius: 999px;
    background: var(--ja-surface, #fff);
    color: inherit;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    white-space: normal;
  }
  .show-cancelled-chip[aria-pressed='true'] {
    border-color: var(--ja-accent, #1d4ed8);
    background: var(--ja-accent-soft, #eef2ff);
  }
  .show-cancelled-chip:focus-visible {
    outline: 2px solid var(--ja-focus, #2563eb);
    outline-offset: 2px;
  }
  .show-cancelled-chip__count {
    min-width: 1.5rem;
    padding: 0 0.35rem;
    border-radius: 999px;
    background: var(--ja-surface-muted, #f1f0ec);
    font-size: 0.85rem;
    text-align: center;
  }
</style>
