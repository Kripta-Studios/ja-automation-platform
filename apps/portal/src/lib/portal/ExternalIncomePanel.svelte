<script lang="ts">
  /**
   * Open point 26: on hours or an expense marked "invoiced outside the system", shows the
   * amount invoiced outside (or "No amount typed: not in profit") and, for owner and plain
   * finance, adds, changes or removes it with a reason (audited server-side). The amount is
   * income, not pay: the back office sees it read-only.
   */
  import { base } from '$app/paths';
  import { invalidateAll } from '$app/navigation';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { money } from '$lib/portal/portal-format';
  import { timeOwnerControlsDate } from '$lib/portal/time-owner-controls-copy';
  import ExternalIncomeFields from './ExternalIncomeFields.svelte';
  import {
    externalIncomeServerText,
    externalIncomeText,
    type ExternalIncomeCopyKey,
  } from './external-income-copy';

  type Income = {
    amountMinor: string;
    currency: string;
    invoiceDate: string;
    reference: string | null;
    version: number;
    batchTotalMinor: string | null;
  };
  let {
    locale,
    kind,
    id,
    income,
    canEdit,
    projectCurrency,
    onchanged,
  }: {
    locale: PortalLocale;
    kind: 'time' | 'expense';
    id: string;
    income: Income | null;
    canEdit: boolean;
    projectCurrency: string;
    onchanged?: () => void;
  } = $props();

  const ei = (key: ExternalIncomeCopyKey, params: Record<string, string | number> = {}) =>
    externalIncomeText(locale, key, params);
  const language = $derived(locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-US');
  const show = (minor: string, currency: string) => money(minor, currency, language);

  let editing = $state(false);
  let amount = $state('');
  let currency = $state('USD');
  let date = $state('');
  let reason = $state('');
  let busy = $state(false);
  let message = $state('');
  let failed = $state(false);
  let invalid = $state(false);

  function plain(minor: string, code: string): string {
    const digits = code === 'JPY' ? 0 : 2;
    const value = BigInt(minor);
    if (digits === 0) return value.toString();
    const scale = 100n;
    return `${value / scale}.${(value % scale).toString().padStart(2, '0')}`;
  }

  function startEdit() {
    amount = income ? plain(income.amountMinor, income.currency) : '';
    currency = income?.currency ?? projectCurrency;
    date = income?.invoiceDate ?? new Date().toISOString().slice(0, 10);
    reason = '';
    message = '';
    failed = false;
    invalid = false;
    editing = true;
  }

  async function send(remove: boolean) {
    if (busy) return;
    invalid = false;
    failed = false;
    if (reason.trim().length < 3) {
      failed = true;
      message = ei('reasonRequired');
      return;
    }
    if (!remove && (!/^\d{1,12}(?:[.,]\d{1,2})?$/u.test(amount.trim()) || !date)) {
      failed = true;
      invalid = true;
      message = ei('invalid');
      return;
    }
    busy = true;
    message = ei('saving');
    try {
      const response = await fetch(
        `${base}/app/api/${kind === 'time' ? 'time' : 'expenses'}/${encodeURIComponent(id)}/owner-controls`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            operation: 'external_income',
            reason: reason.trim(),
            income: remove
              ? null
              : {
                  amount: amount.trim(),
                  currency,
                  invoiceDate: date,
                  ...(income?.reference ? { reference: income.reference } : {}),
                },
            incomeVersion: income?.version ?? null,
          }),
        },
      );
      const body = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };
      if (!response.ok || !body.success) {
        failed = true;
        message = ei('failed', {
          reason: body.message
            ? (externalIncomeServerText(locale, body.message) ?? body.message)
            : ei('failedUnknown'),
        });
        return;
      }
      editing = false;
      message = ei('saved');
      if (onchanged) onchanged();
      else await invalidateAll();
    } catch {
      failed = true;
      message = ei('failed', { reason: ei('failedUnknown') });
    } finally {
      busy = false;
    }
  }
</script>

<div class="eip" data-external-income>
  {#if income}
    <p data-external-income-amount-shown>
      {ei('shown', {
        amount: show(income.amountMinor, income.currency),
        date: timeOwnerControlsDate(locale, `${income.invoiceDate}T12:00:00Z`),
      })}
    </p>
    {#if income.batchTotalMinor}<p class="eip-muted">
        {ei('part', { total: show(income.batchTotalMinor, income.currency) })}
      </p>{/if}
  {:else}
    <p class="eip-muted" data-external-income-none>{ei('none')}</p>
  {/if}
  {#if canEdit && !editing}
    <div class="eip-actions">
      <button type="button" class="secondary-button" onclick={startEdit} data-external-income-edit
        >{income ? ei('change') : ei('add')}</button
      >
    </div>
  {/if}
  {#if canEdit && editing}
    <form
      class="eip-form"
      novalidate
      onsubmit={(event) => {
        event.preventDefault();
        void send(false);
      }}
    >
      <ExternalIncomeFields
        {locale}
        bind:amount
        bind:currency
        bind:date
        help={kind === 'time' ? 'help' : 'helpExpense'}
        optional={false}
        {invalid}
        idPrefix={`eip-${kind}`}
      />
      <label>
        <span>{ei('reason')}</span>
        <input
          name="incomeReason"
          maxlength="2000"
          minlength="3"
          required
          autocomplete="off"
          bind:value={reason}
          data-external-income-reason
        />
      </label>
      <div class="eip-actions">
        <button type="submit" class="primary-button" disabled={busy} data-external-income-save
          >{ei('save')}</button
        >
        {#if income}<button
            type="button"
            class="secondary-button"
            disabled={busy}
            onclick={() => void send(true)}
            data-external-income-remove>{ei('remove')}</button
          >{/if}
      </div>
    </form>
  {/if}
  {#if message}<p class="eip-message" class:is-danger={failed} role={failed ? 'alert' : 'status'}>
      {message}
    </p>{/if}
</div>

<style>
  .eip {
    display: grid;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }
  .eip p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .eip-muted {
    color: var(--project-muted, #5f5e57);
    font-size: 0.9rem;
  }
  .eip-form {
    display: grid;
    gap: 0.6rem;
    max-width: 34rem;
  }
  .eip-form label {
    display: grid;
    gap: 0.25rem;
  }
  .eip-form input {
    min-height: 2.75rem;
    width: 100%;
    box-sizing: border-box;
  }
  .eip-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .eip-actions button {
    min-height: 2.75rem;
  }
  .eip-message {
    padding: 0.45rem 0.7rem;
    border-radius: 0.4rem;
    background: #e8f5ec;
  }
  .eip-message.is-danger {
    background: #fdecec;
  }
</style>
