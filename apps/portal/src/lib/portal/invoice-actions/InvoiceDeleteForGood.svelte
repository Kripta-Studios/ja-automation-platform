<script lang="ts">
  import { base } from '$app/paths';
  import { goto } from '$app/navigation';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { invoiceActionsText, type InvoiceActionsCopyKey } from '../invoice-actions-copy';
  import { ownerTestDataText, type OwnerTestDataCopyKey } from '../owner-test-data-copy';
  import {
    cancelBodyText,
    deleteConfirmationMatches,
    readDeleteForGood,
    readFix,
    type DeleteForGoodPreview,
    type PaymentLine,
  } from './invoice-actions-logic';

  /**
   * More > "Delete for good" (plan 04 section 13.4) through GET/POST
   * /app/api/invoices/[id]/delete-for-good: the existing owner purge, reworded, not widened.
   * Álvaro 2026-12-04: it stays possible when the invoice has payments (mistakes happen), but
   * the payments are shown first (count, each date and amount, total) and the owner types the
   * invoice number. The payments go with the invoice in the same audited purge.
   */
  let {
    invoiceId,
    invoiceNumber,
    locale,
    returnHref,
    paymentsHref,
    payments = [],
    currency = '',
  }: {
    invoiceId: string;
    invoiceNumber: string;
    locale: PortalLocale;
    returnHref: string;
    paymentsHref: string;
    /** The payments the invoice page already shows (date + amount), used when the server gives none. */
    payments?: PaymentLine[];
    currency?: string;
  } = $props();

  const t = (key: InvoiceActionsCopyKey, params: Record<string, string | number> = {}) =>
    invoiceActionsText(locale, key, params);
  const w = (key: OwnerTestDataCopyKey, params: Record<string, string | number> = {}) =>
    ownerTestDataText(locale, key, params);
  const uid = $props.id();
  const api = $derived(`${base}/app/api/invoices/${encodeURIComponent(invoiceId)}/delete-for-good`);
  const tag = $derived(locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-US');

  let preview = $state<DeleteForGoodPreview | null>(null);
  let loading = $state(false);
  let deleting = $state(false);
  let reason = $state('');
  let typed = $state('');
  let failure = $state('');
  let done = $state('');
  let reasonInput = $state<HTMLInputElement>();

  const plan = $derived(preview?.mode === 'purge' ? preview : null);
  const money = $derived(plan?.currency || currency);
  const typedOk = $derived(plan ? deleteConfirmationMatches(plan, typed) : true);
  const canDelete = $derived(
    Boolean(preview) &&
      !deleting &&
      !done &&
      reason.trim().length >= 3 &&
      (!plan || (typedOk && !plan.blockers.length && !plan.blocked)),
  );

  function formatMoney(minor: string, code: string): string {
    try {
      const digits =
        new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions()
          .maximumFractionDigits ?? 2;
      return new Intl.NumberFormat(tag, { style: 'currency', currency: code }).format(
        Number(minor) / 10 ** digits,
      );
    } catch {
      return `${code} ${minor}`.trim();
    }
  }
  function formatDate(value: string): string {
    const date = /^\d{4}-\d{2}-\d{2}$/u.test(value) ? new Date(`${value}T00:00:00Z`) : null;
    if (!date || Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat(tag, { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
  }

  async function review(): Promise<void> {
    loading = true;
    failure = '';
    typed = '';
    preview = null;
    try {
      const response = await fetch(api, {
        headers: { accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const body = await response.json().catch(() => null);
      preview = response.ok ? readDeleteForGood(body, base, payments) : null;
      if (!preview) failure = w('failed');
    } catch {
      failure = w('failed');
    } finally {
      loading = false;
    }
  }

  async function remove(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!preview || !canDelete) {
      if (reason.trim().length < 3) reasonInput?.focus();
      return;
    }
    deleting = true;
    failure = '';
    try {
      const response = await fetch(api, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          reason: reason.trim(),
          ...(preview.version ? { expectedVersion: preview.version } : {}),
          ...(plan ? { confirmation: typed.trim(), fingerprint: plan.fingerprint } : {}),
        }),
      });
      const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (response.ok && body?.success !== false) {
        done = preview.mode === 'draft' ? t('deleteDraftDone') : t('deleteForGoodDone', { number: invoiceNumber });
        setTimeout(() => void goto(returnHref, { invalidateAll: true }), 900);
        return;
      }
      if (response.status === 409) {
        // The plan or the invoice changed: show the new plan, never delete what was not shown.
        const fix = readFix(body, base);
        failure = `${fix?.code === 'CHANGED' ? t('blockChanged') : w('changed')} ${w('failed')}`;
        await review();
        return;
      }
      failure = [typeof body?.message === 'string' && response.status === 400 ? body.message : '', w('failed')]
        .filter(Boolean)
        .join(' ');
    } catch {
      failure = w('failed');
    } finally {
      deleting = false;
    }
  }

  function close(): void {
    preview = null;
    typed = '';
    failure = '';
  }
</script>

<div class="invoice-delete-for-good" data-invoice-delete-for-good>
  <p class="invoice-delete-for-good__help">{t('deleteForGoodHelp')}</p>
  {#if !preview}
    <button
      type="button"
      class="secondary-button"
      disabled={loading}
      onclick={review}
      data-invoice-delete-review>{loading ? w('loading') : w('review')}</button
    >
  {:else}
    <form class="invoice-delete-for-good__plan" onsubmit={remove} novalidate aria-labelledby={`${uid}-title`}>
      <h3 id={`${uid}-title`}>
        {preview.mode === 'draft' ? t('deleteDraftConfirm') : t('deleteForGoodTitle', { number: invoiceNumber })}
      </h3>

      {#if plan}
        {#if plan.payments.count}
          <div class="invoice-delete-for-good__payments" role="alert" data-invoice-delete-payments={plan.payments.count}>
            <p><strong>{t('deleteForGoodPayments', { count: plan.payments.count })}</strong></p>
            {#if plan.payments.lines.length}
              <ul>
                {#each plan.payments.lines as line, index (`${line.date}-${line.amountMinor}-${index}`)}
                  <li data-invoice-delete-payment>
                    <span>{formatDate(line.date)}</span>
                    <strong>{money ? formatMoney(line.amountMinor, money) : line.amountMinor}</strong>
                  </li>
                {/each}
              </ul>
            {/if}
            {#if money}
              <p>{t('deleteForGoodPaymentsTotal', { amount: formatMoney(plan.payments.totalMinor, money) })}</p>
            {/if}
            <p>{t('deleteForGoodPaymentsCheck')}</p>
            <a class="secondary-button" href={paymentsHref} data-invoice-delete-payments-fix>{t('blockPaymentsFix')}</a>
          </div>
        {/if}

        {#if plan.blocked}
          <div class="invoice-delete-for-good__blocked" role="alert" data-invoice-delete-blocked>
            <p>{t('blockPayments')}</p>
            <a class="secondary-button" href={plan.blocked.href || paymentsHref}>{t('blockPaymentsFix')}</a>
          </div>
        {/if}
        {#if plan.blockers.length}
          <div class="invoice-delete-for-good__blocked" role="alert">
            <p><strong>{w('blocked')}</strong></p>
            <ul>{#each plan.blockers as blocker (blocker)}<li>{blocker}</li>{/each}</ul>
          </div>
        {/if}

        <section class="invoice-delete-for-good__what" aria-label={w('willDelete')}>
          <h4>{w('willDelete')}</h4>
          <ul>
            {#each plan.invoices as item (item.id)}
              <li>
                <strong>{item.number || w('draft')}</strong>
                {#if item.client}· {item.client}{/if}
                {#if item.currency}· {formatMoney(item.totalMinor, item.currency)}{/if}
              </li>
            {/each}
            {#if plan.timeEntries}<li>{w('hours')} · {plan.timeEntries}</li>{/if}
            {#if plan.expenses}<li>{w('expenses')} · {plan.expenses}</li>{/if}
            {#if plan.settlements}<li>{w('settlements')} · {plan.settlements}</li>{/if}
            {#if plan.files}<li>{w('files', { count: plan.files })}</li>{/if}
          </ul>
          {#if cancelBodyText(locale, { time: plan.released.time, expense: plan.released.expense, extraDays: 0 })}
            <p>{cancelBodyText(locale, { time: plan.released.time, expense: plan.released.expense, extraDays: 0 })}</p>
          {/if}
          {#each plan.freedNumbers as number (number)}
            <p class="invoice-delete-for-good__freed">{w('freed', { number })}</p>
          {/each}
        </section>
      {/if}

      <label class="invoice-delete-for-good__field">
        <span>{w('reason')}</span>
        <input
          bind:this={reasonInput}
          bind:value={reason}
          maxlength="2000"
          autocomplete="off"
          placeholder={w('reasonPlaceholder')}
          required
          data-invoice-delete-reason
        />
      </label>
      {#if plan}
        <label class="invoice-delete-for-good__field">
          <span>{t('deleteForGoodType', { number: plan.confirmation })}</span>
          <input
            bind:value={typed}
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            required
            aria-invalid={typed.trim() !== '' && !typedOk}
            aria-describedby={`${uid}-type-help`}
            data-invoice-delete-confirm
          />
          <small id={`${uid}-type-help`}>{t('deleteForGoodTypeHelp')}</small>
        </label>
      {/if}

      {#if failure}<p class="invoice-delete-for-good__error" role="alert">{failure}</p>{/if}
      {#if done}<p class="invoice-delete-for-good__done" role="status">{done}</p>{/if}

      <div class="invoice-delete-for-good__actions">
        <button type="button" class="secondary-button" onclick={close} data-invoice-delete-keep
          >{t('cancelNo')}</button
        >
        <button type="submit" class="danger-button" disabled={!canDelete} data-invoice-delete-yes
          >{deleting ? w('deleting') : preview.mode === 'draft' ? t('deleteDraft') : t('deleteForGoodYes')}</button
        >
      </div>
    </form>
  {/if}
  {#if failure && !preview}<p class="invoice-delete-for-good__error" role="alert">{failure}</p>{/if}
</div>

<style>
  .invoice-delete-for-good {
    display: grid;
    gap: 0.6rem;
    min-width: 0;
    padding-top: 0.5rem;
  }
  .invoice-delete-for-good p,
  .invoice-delete-for-good h3,
  .invoice-delete-for-good h4 {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .invoice-delete-for-good h3 {
    font-size: 1.05rem;
    color: var(--ja-danger, #a1261b);
  }
  .invoice-delete-for-good h4 {
    font-size: 0.95rem;
  }
  .invoice-delete-for-good__help {
    color: var(--muted, #6b6a64);
    font-size: 0.9rem;
  }
  .invoice-delete-for-good > button,
  .invoice-delete-for-good__actions button,
  .invoice-delete-for-good a {
    min-height: 2.75rem;
    justify-self: start;
  }
  .invoice-delete-for-good a {
    display: inline-flex;
    align-items: center;
  }
  .invoice-delete-for-good__plan {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
    padding: 0.9rem;
    border: 1px solid var(--ja-status-danger, #dc2626);
    border-radius: 0.75rem;
  }
  .invoice-delete-for-good__payments,
  .invoice-delete-for-good__blocked {
    display: grid;
    gap: 0.45rem;
    justify-items: start;
    padding: 0.75rem;
    border-radius: 0.6rem;
    background: var(--ja-danger-soft, #fdf1ef);
    color: var(--ja-danger, #a1261b);
  }
  .invoice-delete-for-good ul {
    display: grid;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .invoice-delete-for-good__payments ul {
    width: 100%;
  }
  .invoice-delete-for-good__payments li {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.2rem 0;
    border-bottom: 1px solid currentColor;
    border-bottom-color: rgb(161 38 27 / 0.2);
  }
  .invoice-delete-for-good__what {
    display: grid;
    gap: 0.4rem;
  }
  .invoice-delete-for-good__field {
    display: grid;
    gap: 0.3rem;
    font-weight: 600;
  }
  .invoice-delete-for-good__field input {
    width: 100%;
    min-height: 2.75rem;
    box-sizing: border-box;
    font: inherit;
    font-weight: 400;
  }
  .invoice-delete-for-good__field small {
    font-weight: 400;
    color: var(--muted, #6b6a64);
  }
  .invoice-delete-for-good__error {
    color: var(--ja-danger, #a1261b);
  }
  .invoice-delete-for-good__done {
    font-weight: 600;
  }
  .invoice-delete-for-good__actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.6rem;
  }
  .invoice-delete-for-good button:focus-visible,
  .invoice-delete-for-good a:focus-visible {
    outline: 2px solid var(--ja-focus, #2563eb);
    outline-offset: 2px;
  }
  @media (max-width: 480px) {
    .invoice-delete-for-good__actions {
      flex-direction: column-reverse;
      align-items: stretch;
    }
    .invoice-delete-for-good > button,
    .invoice-delete-for-good a {
      justify-self: stretch;
      justify-content: center;
    }
  }
</style>
