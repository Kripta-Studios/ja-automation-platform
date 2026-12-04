<script lang="ts">
  import { base } from '$app/paths';
  import { invalidateAll } from '$app/navigation';
  import { tick } from 'svelte';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { invoiceActionsText, type InvoiceActionsCopyKey } from '../invoice-actions-copy';
  import {
    INVOICE_TITLE_MAX,
    invoiceTitleProblem,
    normalizeInvoiceTitle,
    readFix,
  } from './invoice-actions-logic';

  /**
   * Invoice title (plan 04 section 8): a snapshot-only field, no default. Empty = nothing is
   * printed and the invoice is exactly as today. On a draft it is saved through
   * PATCH /app/api/invoices/[id]/draft-presentation (with the draft version); on an issued
   * invoice it is a "Fix": POST .../fix with field `invoiceTitle` makes the next version, same
   * number. A fix never e-mails anyone; the notice says so and "Send to" stays the only way.
   */
  let {
    mode,
    value,
    locale,
    invoiceId,
    version,
    revision = 1,
    onsaved,
  }: {
    mode: 'draft' | 'issued';
    value: string;
    locale: PortalLocale;
    invoiceId: string;
    /** Draft concurrency version (`invoice.version`). */
    version: number | string;
    /** Current issued revision number; saving makes `revision + 1`. */
    revision?: number;
    onsaved?: (message: string) => void;
  } = $props();

  const t = (key: InvoiceActionsCopyKey, params: Record<string, string | number> = {}) =>
    invoiceActionsText(locale, key, params);

  let input = $state<HTMLInputElement>();
  let draft = $state('');
  let saving = $state(false);
  let failure = $state('');
  let notice = $state('');
  let fixLink = $state<{ label: string; href: string } | null>(null);
  let touched = $state(false);
  $effect(() => {
    if (!touched) draft = value;
  });

  const problem = $derived(invoiceTitleProblem(draft));
  const changed = $derived(normalizeInvoiceTitle(draft) !== normalizeInvoiceTitle(value));
  const length = $derived([...normalizeInvoiceTitle(draft)].length);
  const describedBy = $derived(
    ['invoice-title-help', problem ? 'invoice-title-problem' : '', mode === 'issued' ? 'invoice-title-issued' : '']
      .filter(Boolean)
      .join(' '),
  );

  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (saving || problem || !changed) {
      if (problem) input?.focus();
      return;
    }
    saving = true;
    failure = '';
    notice = '';
    fixLink = null;
    const title = normalizeInvoiceTitle(draft);
    const api = `${base}/app/api/invoices/${encodeURIComponent(invoiceId)}`;
    try {
      const response =
        mode === 'draft'
          ? await fetch(`${api}/draft-presentation`, {
              method: 'PATCH',
              credentials: 'same-origin',
              headers: { 'content-type': 'application/json', accept: 'application/json' },
              body: JSON.stringify({ expectedVersion: Number(version), title: title || null }),
            })
          : await fetch(`${api}/fix`, {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'content-type': 'application/json', accept: 'application/json' },
              body: JSON.stringify({
                expectedRevision: Number(revision),
                field: 'invoiceTitle',
                value: title,
                reason: t('fix'),
              }),
            });
      const answer = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (response.ok && answer?.success !== false) {
        await invalidateAll();
        await tick();
        // Truthful state: "saved" only when the reloaded snapshot carries the new title.
        if (normalizeInvoiceTitle(value) !== title) {
          failure = t('titleFailed');
          return;
        }
        touched = false;
        const saved = Number(answer?.revisionNumber);
        const previous = Number(answer?.previousRevisionNumber);
        const message =
          mode === 'issued'
            ? `${t('fixDone', {
                n: Number.isSafeInteger(saved) ? saved : revision + 1,
                previous: Number.isSafeInteger(previous) ? previous : revision,
              })} ${t('fixNotSent')}`
            : t('titleSaved');
        notice = message;
        onsaved?.(message);
      } else {
        const fix = readFix(answer, base);
        fixLink = fix ? { label: fix.code === 'CHANGED' ? t('blockChangedFix') : fix.label, href: fix.href } : null;
        failure =
          response.status === 409 && fix?.code === 'CHANGED'
            ? t('blockChanged')
            : (typeof answer?.message === 'string' && response.status === 400 && answer.message) || t('titleFailed');
      }
    } catch {
      failure = t('titleFailed');
    } finally {
      saving = false;
    }
  }
</script>

<form class="invoice-title-field no-print" onsubmit={save} novalidate data-invoice-title-field={mode}>
  <label for="invoice-title-input">{t('title')}</label>
  <div class="invoice-title-field__row">
    <input
      bind:this={input}
      id="invoice-title-input"
      name="invoiceTitle"
      type="text"
      autocomplete="off"
      maxlength={INVOICE_TITLE_MAX + 20}
      placeholder={t('titlePlaceholder')}
      bind:value={draft}
      oninput={() => {
        touched = true;
        notice = '';
        failure = '';
      }}
      aria-invalid={Boolean(problem)}
      aria-describedby={describedBy}
      data-invoice-title-input
    />
    <button
      type="submit"
      class="secondary-button"
      disabled={saving || !changed || Boolean(problem)}
      data-invoice-title-save>{saving ? t('titleSaving') : t('titleSave')}</button
    >
  </div>
  <p id="invoice-title-help" class="invoice-title-field__help">
    {t('titleHelp')}
    <span class="invoice-title-field__count" aria-hidden="true">{t('titleCount', { count: length })}</span>
  </p>
  {#if problem}
    <p id="invoice-title-problem" class="invoice-title-field__error" role="alert">{t(problem)}</p>
  {/if}
  {#if mode === 'issued'}
    <p id="invoice-title-issued" class="invoice-title-field__help">
      {t('titleIssued', { n: revision + 1 })}
    </p>
  {/if}
  {#if failure}
    <div class="invoice-title-field__error" role="alert">
      <p>{failure}</p>
      {#if fixLink}<a class="secondary-button" href={fixLink.href} data-invoice-title-fix>{fixLink.label}</a>{/if}
    </div>
  {/if}
  {#if notice}<p class="invoice-title-field__notice" role="status">{notice}</p>{/if}
</form>

<style>
  .invoice-title-field {
    display: grid;
    gap: 0.35rem;
    max-width: 70rem;
    margin: 0.75rem auto;
    min-width: 0;
  }
  .invoice-title-field label {
    font-weight: 600;
  }
  .invoice-title-field__row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .invoice-title-field__row input {
    flex: 1 1 16rem;
    min-width: 0;
    min-height: 2.75rem;
    box-sizing: border-box;
    font: inherit;
  }
  .invoice-title-field__row button {
    min-height: 2.75rem;
  }
  .invoice-title-field p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .invoice-title-field__help {
    color: var(--muted, #6b6a64);
    font-size: 0.9rem;
  }
  .invoice-title-field__count {
    margin-inline-start: 0.4rem;
    white-space: nowrap;
  }
  .invoice-title-field__error {
    display: grid;
    gap: 0.4rem;
    justify-items: start;
    color: var(--ja-danger, #a1261b);
  }
  .invoice-title-field__error a {
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
  }
  .invoice-title-field__notice {
    font-weight: 600;
  }
  @media (max-width: 420px) {
    .invoice-title-field__row button {
      flex: 1 1 100%;
    }
  }
</style>
