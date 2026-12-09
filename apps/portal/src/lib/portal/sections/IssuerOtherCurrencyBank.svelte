<script lang="ts">
  /**
   * Bank details of one issuing company for invoices printed in ANOTHER currency (per-invoice
   * currency conversion, fx-contract section 6): one settings row per (company, currency), for
   * example JA-EUR + AED. An AED invoice of this company can be issued once its AED account is
   * here. Owner only (bank and payee details); finance sees them read-only.
   */
  import { enhance } from '$app/forms';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { CURRENCIES, currencyOptionLabel } from '$lib/portal/currencies';
  import { invoiceFxFormat, type InvoiceFxCopyKey } from '$lib/portal/invoice-fx-copy';

  type Settings = {
    currency: string;
    version: number;
    bankSwiftNumber?: string;
    bankAccountNumber?: string;
    bankName?: string;
    beneficiary?: string;
  };

  let { locale, entityId, entityCurrency, settings = [], canEdit, disabled = false, initialCurrency = '' }: {
    locale: PortalLocale;
    entityId: string;
    /** The company's own currency (its bank details are in the form above). */
    entityCurrency: string;
    /** Saved rows for other currencies (listLegalEntities other_currency_settings). */
    settings?: readonly Settings[];
    canEdit: boolean;
    disabled?: boolean;
    /** Opened from a "bank details missing for AED" link: start on that currency. */
    initialCurrency?: string;
  } = $props();

  const id = $props.id();
  const f = (key: InvoiceFxCopyKey, params: Record<string, string | number> = {}) => invoiceFxFormat(locale, key, params);
  const fields = [
    ['bankAccountNumber', 'otherBankAccount', 160],
    ['bankName', 'otherBankName', 300],
    ['bankSwiftNumber', 'otherBankSwift', 160],
    ['beneficiary', 'otherBankBeneficiary', 300],
  ] as const;
  const payeeFields = [
    'bankSwiftNumber',
    'bankAccountNumber',
    'bankName',
    'beneficiary',
    'bankAchRouting',
    'bankWireRouting',
    'bankSwiftEur',
  ] as const;

  /** Rows that still carry an account (a removed row keeps its version but no account). */
  const saved = $derived(settings.filter((row) => String(row.bankAccountNumber ?? '').trim()));
  const versionOf = (currency: string) => settings.find((row) => row.currency === currency)?.version ?? 0;
  const choices = $derived(
    CURRENCIES.filter((code) => code !== entityCurrency && !saved.some((row) => row.currency === code)),
  );
  // svelte-ignore state_referenced_locally
  const startSaved = canEdit && settings.some((row) => row.currency === initialCurrency && String(row.bankAccountNumber ?? '').trim());
  // svelte-ignore state_referenced_locally
  const startNew = canEdit && !startSaved && Boolean(initialCurrency) && initialCurrency !== entityCurrency && (CURRENCIES as readonly string[]).includes(initialCurrency);
  let adding = $state(startNew);
  let newCurrency = $state(startNew ? initialCurrency : '');
  let editingCurrency = $state(startSaved ? initialCurrency : '');
  let busy = $state(false);

  const submit = () => {
    busy = true;
    return async ({ update, result }: { update: (options?: { reset?: boolean }) => Promise<void>; result: { type: string } }) => {
      try {
        await update({ reset: false });
        if (result.type === 'success') {
          adding = false;
          newCurrency = '';
          editingCurrency = '';
        }
      } finally {
        busy = false;
      }
    };
  };
</script>

<section class="other-bank" data-issuer-other-currency-bank={entityId} aria-labelledby={`${id}-title`}>
  <h5 id={`${id}-title`}>{f('otherBankTitle')}</h5>
  <p class="other-bank__muted">{f('otherBankHelp')}</p>
  {#if !canEdit}<p class="other-bank__muted" data-other-bank-owner-only>{f('otherBankOwnerOnly')}</p>{/if}

  {#if saved.length}
    <ul class="other-bank__list">
      {#each saved as row (row.currency)}
        <li data-other-bank-currency={row.currency}>
          {#if editingCurrency === row.currency && canEdit}
            <form method="POST" action="?/updateIssuerDocumentSettings" class="other-bank__form" use:enhance={submit}>
              <input type="hidden" name="legalEntityId" value={entityId} />
              <input type="hidden" name="currency" value={row.currency} />
              <input type="hidden" name="expectedVersion" value={row.version} />
              <strong>{currencyOptionLabel(row.currency, locale)}</strong>
              {#each fields as [name, label, max] (name)}
                <label
                  ><span>{f(label)}</span><input
                    {name}
                    value={String(row[name] ?? '')}
                    maxlength={max}
                    required={name === 'bankAccountNumber'}
                    disabled={busy || disabled}
                  /></label
                >
              {/each}
              <div class="other-bank__actions">
                <button type="submit" disabled={busy || disabled}>{f('otherBankSave', { currency: row.currency })}</button>
                <button type="button" class="secondary-button" onclick={() => (editingCurrency = '')} disabled={busy}
                  >{f('cancel')}</button
                >
              </div>
            </form>
            <form method="POST" action="?/updateIssuerDocumentSettings" use:enhance={submit}>
              <input type="hidden" name="legalEntityId" value={entityId} />
              <input type="hidden" name="currency" value={row.currency} />
              <input type="hidden" name="expectedVersion" value={row.version} />
              {#each payeeFields as name (name)}<input type="hidden" {name} value="" />{/each}
              <button type="submit" class="danger" disabled={busy || disabled} data-other-bank-remove
                >{f('otherBankRemove', { currency: row.currency })}</button
              >
            </form>
          {:else}
            <span
              ><strong>{row.currency}</strong> · {row.bankName || '—'} · <span class="other-bank__account"
                >{row.bankAccountNumber}</span
              ></span
            >
            {#if canEdit}
              <button
                type="button"
                class="secondary-button"
                onclick={() => (editingCurrency = row.currency)}
                disabled={busy || disabled}
                data-other-bank-edit={row.currency}>{f('otherBankEdit')}</button
              >
            {/if}
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="other-bank__muted" data-other-bank-none>{f('otherBankNone')}</p>
  {/if}

  {#if canEdit}
    {#if adding}
      <form method="POST" action="?/updateIssuerDocumentSettings" class="other-bank__form" use:enhance={submit} data-other-bank-add-form>
        <input type="hidden" name="legalEntityId" value={entityId} />
        <input type="hidden" name="expectedVersion" value={newCurrency ? versionOf(newCurrency) : 0} />
        <label for={`${id}-currency`}
          ><span>{f('otherBankCurrency')}</span>
          <select id={`${id}-currency`} name="currency" bind:value={newCurrency} required disabled={busy || disabled} data-other-bank-new-currency>
            <option value="">{f('otherBankPick')}</option>
            {#each choices as code (code)}<option value={code}>{currencyOptionLabel(code, locale)}</option>{/each}
          </select></label
        >
        {#each fields as [name, label, max] (name)}
          <label><span>{f(label)}</span><input {name} maxlength={max} required={name === 'bankAccountNumber'} disabled={busy || disabled} /></label>
        {/each}
        <div class="other-bank__actions">
          <button type="submit" disabled={busy || disabled || !newCurrency}
            >{f('otherBankSave', { currency: newCurrency || '…' })}</button
          >
          <button
            type="button"
            class="secondary-button"
            onclick={() => {
              adding = false;
              newCurrency = '';
            }}
            disabled={busy}>{f('cancel')}</button
          >
        </div>
      </form>
    {:else}
      <button type="button" class="secondary-button" onclick={() => (adding = true)} disabled={disabled || !choices.length} data-other-bank-add
        >{f('otherBankAdd')}</button
      >
    {/if}
  {/if}
</section>

<style>
  .other-bank {
    display: grid;
    gap: 0.5rem;
    margin-top: 1rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--border, #d6dae1);
  }
  .other-bank h5 {
    margin: 0;
    font-size: 1rem;
  }
  .other-bank__muted {
    margin: 0;
    color: var(--muted, #5b6472);
  }
  .other-bank__list {
    display: grid;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .other-bank__list li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .other-bank__account {
    overflow-wrap: anywhere;
  }
  .other-bank__form {
    display: grid;
    gap: 0.5rem;
    max-width: 36rem;
  }
  .other-bank__form label {
    display: grid;
    gap: 0.25rem;
  }
  .other-bank__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
</style>
