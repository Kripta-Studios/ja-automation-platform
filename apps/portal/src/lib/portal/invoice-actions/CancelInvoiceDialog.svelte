<script lang="ts">
  import { base } from '$app/paths';
  import { goto, invalidateAll } from '$app/navigation';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { invoiceActionsText, type InvoiceActionsCopyKey } from '../invoice-actions-copy';
  import {
    cancelBlock,
    cancelBodyText,
    cancelIdempotencyKey,
    readCancelAndReplace,
    readReleasedCounts,
    replacementHref,
    type CancelBlock,
    type ReleasedCounts,
  } from './invoice-actions-logic';

  /**
   * "Cancel and make a new one" (plan 04 section 13.3). One confirmation names the invoice
   * and the effect; its two buttons are "Cancel the invoice" and "Keep the invoice" (never a
   * bare "Cancel", catalogue rule 1.3). The server voids, releases the sources and links the
   * replacement in one transaction; this dialog only asks and then opens New invoice.
   */
  let {
    invoiceId,
    invoiceNumber,
    version,
    revision,
    locale,
    sentTo = null,
    paymentsHref,
    creditNoteHref,
    open = $bindable(false),
    ondone,
  }: {
    invoiceId: string;
    invoiceNumber: string;
    version: number | string;
    revision: number;
    locale: PortalLocale;
    sentTo?: string | null;
    paymentsHref: string;
    creditNoteHref: string;
    open?: boolean;
    ondone?: (message: string) => void;
  } = $props();

  const t = (key: InvoiceActionsCopyKey, params: Record<string, string | number> = {}) =>
    invoiceActionsText(locale, key, params);
  const api = $derived(`${base}/app/api/invoices/${encodeURIComponent(invoiceId)}/cancel-and-replace`);

  let dialog = $state<HTMLDialogElement>();
  let reasonInput = $state<HTMLTextAreaElement>();
  let reason = $state('');
  let released = $state<ReleasedCounts | null>(null);
  let previewSentTo = $state<string | null>(null);
  let busy = $state(false);
  let block = $state<CancelBlock | null>(null);
  let failure = $state('');
  let reasonError = $state(false);
  let idempotencyKey = '';

  const body = $derived(cancelBodyText(locale, released));
  const recipient = $derived(previewSentTo || sentTo);

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) {
      reason = t('cancelReasonDefault');
      block = null;
      failure = '';
      reasonError = false;
      released = null;
      previewSentTo = null;
      idempotencyKey = cancelIdempotencyKey(invoiceId, version);
      dialog.showModal();
      void loadPreview();
    } else if (!open && dialog.open) dialog.close();
  });

  /** Dry run: what goes back to "ready to invoice", and who received the invoice. */
  async function loadPreview(): Promise<void> {
    try {
      const response = await fetch(`${api}?expectedVersion=${encodeURIComponent(String(version))}&expectedRevision=${revision}`, {
        headers: { accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!response.ok) {
        if (response.status === 409) block = blockFrom(await response.json().catch(() => null));
        return;
      }
      const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      released = readReleasedCounts(payload?.released);
      previewSentTo = typeof payload?.sentTo === 'string' && payload.sentTo ? payload.sentTo : null;
    } catch {
      // The counts are a courtesy; the confirmation still works without them.
    }
  }

  function blockFrom(payload: unknown): CancelBlock | null {
    return cancelBlock(locale, payload, {
      paymentsHref,
      creditNoteHref,
      reloadHref: `${base}/app/billing/invoices/${encodeURIComponent(invoiceId)}?lang=${locale}`,
    }, base);
  }

  async function confirm(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    if (reason.trim().length < 3) {
      reasonError = true;
      reasonInput?.focus();
      return;
    }
    busy = true;
    failure = '';
    block = null;
    try {
      const response = await fetch(api, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          expectedVersion: Number(version),
          expectedRevision: revision,
          reason: reason.trim(),
          idempotencyKey,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (response.status === 409) {
        block = blockFrom(payload);
        if (!block) failure = t('cancelFailed');
        return;
      }
      const result = response.ok ? readCancelAndReplace(payload) : null;
      if (!result) {
        failure = t('cancelFailed');
        return;
      }
      const message = t('cancelledDone', { number: result.cancelledNumber || invoiceNumber });
      ondone?.(message);
      open = false;
      if (result.newInvoice) await goto(replacementHref(base, locale, result.newInvoice));
      else await invalidateAll();
    } catch {
      failure = t('cancelFailed');
    } finally {
      busy = false;
    }
  }
</script>

<dialog
  bind:this={dialog}
  class="cancel-invoice-dialog no-print"
  aria-labelledby="cancel-invoice-title"
  aria-describedby="cancel-invoice-body"
  onclose={() => (open = false)}
  data-invoice-cancel-dialog
>
  <form method="dialog" onsubmit={confirm} novalidate>
    <h2 id="cancel-invoice-title">{t('cancelConfirm', { number: invoiceNumber })}</h2>
    <p id="cancel-invoice-body" data-invoice-cancel-body>{body ?? t('cancelHelp')}</p>
    {#if recipient}
      <p class="cancel-invoice-dialog__warning" data-invoice-cancel-sent>
        {t('cancelSent', { name: recipient })}
      </p>
    {/if}
    <label class="cancel-invoice-dialog__field">
      <span>{t('cancelReason')}</span>
      <textarea
        bind:this={reasonInput}
        bind:value={reason}
        name="reason"
        rows="2"
        maxlength="2000"
        required
        aria-invalid={reasonError}
        aria-describedby={reasonError ? 'cancel-invoice-reason-error' : undefined}
        oninput={() => (reasonError = false)}
        data-invoice-cancel-reason
      ></textarea>
    </label>
    {#if reasonError}
      <p id="cancel-invoice-reason-error" class="cancel-invoice-dialog__error" role="alert">
        {t('cancelReasonEmpty')}
      </p>
    {/if}
    {#if block}
      <div class="cancel-invoice-dialog__block" role="alert" data-invoice-cancel-block={block.code}>
        <p>{block.message}</p>
        <a class="secondary-button" href={block.fixHref}>{block.fixLabel}</a>
      </div>
    {/if}
    {#if failure}<p class="cancel-invoice-dialog__error" role="alert">{failure}</p>{/if}
    <div class="cancel-invoice-dialog__actions">
      <button type="button" class="secondary-button" onclick={() => (open = false)} data-invoice-cancel-keep
        >{t('cancelNo')}</button
      >
      <button
        type="submit"
        class="danger-button"
        disabled={busy || Boolean(block)}
        data-invoice-cancel-confirm>{busy ? t('cancelling') : t('cancelYes')}</button
      >
    </div>
  </form>
</dialog>

<style>
  .cancel-invoice-dialog {
    width: min(34rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    overflow: auto;
    border: 1px solid var(--line, #d8d6cf);
    border-radius: var(--ja-radius, 1rem);
    padding: 0;
    background: var(--ja-surface, #fff);
    color: inherit;
  }
  .cancel-invoice-dialog::backdrop {
    background: rgb(15 23 42 / 0.45);
  }
  .cancel-invoice-dialog form {
    display: grid;
    gap: 0.75rem;
    padding: 1.1rem;
    min-width: 0;
  }
  .cancel-invoice-dialog h2 {
    margin: 0;
    font-size: 1.15rem;
    overflow-wrap: anywhere;
  }
  .cancel-invoice-dialog p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .cancel-invoice-dialog__warning {
    padding: 0.6rem 0.75rem;
    border-radius: 0.6rem;
    background: var(--ja-warning-soft, #fff7e6);
  }
  .cancel-invoice-dialog__field {
    display: grid;
    gap: 0.3rem;
    font-weight: 600;
  }
  .cancel-invoice-dialog__field textarea {
    width: 100%;
    box-sizing: border-box;
    min-height: 2.75rem;
    font: inherit;
    font-weight: 400;
  }
  .cancel-invoice-dialog__error {
    color: var(--ja-danger, #a1261b);
  }
  .cancel-invoice-dialog__block {
    display: grid;
    gap: 0.5rem;
    justify-items: start;
    padding: 0.75rem;
    border-radius: 0.6rem;
    background: var(--ja-danger-soft, #fdf1ef);
    color: var(--ja-danger, #a1261b);
  }
  .cancel-invoice-dialog__actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.6rem;
  }
  .cancel-invoice-dialog__actions button,
  .cancel-invoice-dialog__block a {
    min-height: 2.75rem;
  }
  @media (max-width: 420px) {
    .cancel-invoice-dialog__actions {
      flex-direction: column-reverse;
      align-items: stretch;
    }
  }
</style>
