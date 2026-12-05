<script lang="ts">
  import type { PortalLocale } from '$lib/portal-i18n';
  import { invoiceActionsText, type InvoiceActionsCopyKey } from '../invoice-actions-copy';
  import CancelInvoiceDialog from './CancelInvoiceDialog.svelte';
  import InvoiceDeleteForGood from './InvoiceDeleteForGood.svelte';
  import type { PaymentLine } from './invoice-actions-logic';

  /**
   * The three after-issue actions of plan 04 section 13: "Fix this invoice" and "Cancel and
   * make a new one" as main buttons, each with its help line; "Delete for good" (the owner's
   * existing purge, reworded, not widened) under "More", red, with the payments listed and
   * the typed number.
   */
  let {
    invoiceId,
    invoiceNumber,
    version,
    revision,
    locale,
    canFix = false,
    canCancel = false,
    canDeleteForGood = false,
    sentTo = null,
    paymentsHref,
    creditNoteHref,
    returnHref,
    payments = [],
    currency = '',
    onfix,
    oncancelled,
  }: {
    invoiceId: string;
    invoiceNumber: string;
    version: number | string;
    revision: number;
    locale: PortalLocale;
    canFix?: boolean;
    canCancel?: boolean;
    canDeleteForGood?: boolean;
    sentTo?: string | null;
    paymentsHref: string;
    creditNoteHref: string;
    returnHref: string;
    payments?: PaymentLine[];
    currency?: string;
    onfix?: () => void;
    oncancelled?: (message: string) => void;
  } = $props();

  const t = (key: InvoiceActionsCopyKey, params: Record<string, string | number> = {}) =>
    invoiceActionsText(locale, key, params);
  let cancelOpen = $state(false);
  let openReplacement = $state(false);
</script>

{#if canFix || canCancel || canDeleteForGood}
  <section class="invoice-after-issue no-print" aria-label={t('more')} data-invoice-after-issue>
    <div class="invoice-after-issue__main">
      {#if canFix}
        <div class="invoice-after-issue__action">
          <button
            type="button"
            class="secondary-button"
            aria-describedby="invoice-fix-help"
            onclick={() => onfix?.()}
            data-invoice-fix>{t('fix')}</button
          >
          <p id="invoice-fix-help">{t('fixHelp')}</p>
        </div>
      {/if}
      {#if canCancel}
        <div class="invoice-after-issue__action">
          <button
            type="button"
            class="secondary-button"
            aria-describedby="invoice-cancel-help"
            aria-haspopup="dialog"
            onclick={() => { openReplacement = true; cancelOpen = true; }}
            data-invoice-cancel-replace>{t('cancel')}</button
          >
          <p id="invoice-cancel-help">{t('cancelHelp')}</p>
        </div>
        <div class="invoice-after-issue__action">
          <button type="button" class="secondary-button" id="invoice-remove" aria-haspopup="dialog"
            onclick={() => { openReplacement = false; cancelOpen = true; }}
            data-invoice-cancel-only>{t('cancelOnly')}</button>
        </div>
      {/if}
    </div>
    {#if canDeleteForGood}
      <details class="invoice-after-issue__more" data-invoice-more>
        <summary>{t('more')}</summary>
        <p class="invoice-after-issue__danger-label">{t('deleteForGood')}</p>
        <InvoiceDeleteForGood
          {invoiceId}
          {invoiceNumber}
          {locale}
          {returnHref}
          {paymentsHref}
          {payments}
          {currency}
        />
      </details>
    {/if}
  </section>
  {#if canCancel}
    <CancelInvoiceDialog
      {invoiceId}
      {invoiceNumber}
      {version}
      {revision}
      {locale}
      {sentTo}
      {paymentsHref}
      {creditNoteHref}
      {openReplacement}
      bind:open={cancelOpen}
      ondone={(message) => oncancelled?.(message)}
    />
  {/if}
{/if}

<style>
  .invoice-after-issue {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
    margin-top: 0.75rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--line, #e7e5df);
  }
  .invoice-after-issue__main {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
    gap: 0.75rem;
  }
  .invoice-after-issue__action {
    display: grid;
    gap: 0.3rem;
    align-content: start;
    min-width: 0;
  }
  .invoice-after-issue__action button {
    min-height: 2.75rem;
    justify-self: start;
    max-width: 100%;
    white-space: normal;
    text-align: start;
  }
  .invoice-after-issue__action p {
    margin: 0;
    color: var(--muted, #6b6a64);
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }
  .invoice-after-issue__more > summary {
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
    padding: 0 0.25rem;
    cursor: pointer;
    font-weight: 600;
  }
  .invoice-after-issue__more > summary:focus-visible {
    outline: 2px solid var(--ja-focus, #2563eb);
    outline-offset: 2px;
  }
  .invoice-after-issue__danger-label {
    margin: 0.25rem 0 0;
    font-weight: 700;
    color: var(--ja-danger, #a1261b);
  }
  @media (max-width: 389px) {
    .invoice-after-issue__action button {
      justify-self: stretch;
      text-align: center;
    }
  }
</style>
