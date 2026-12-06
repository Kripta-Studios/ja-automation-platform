<script lang="ts">
  import type { ReceiptClientCorrection } from '@ja/database';
  import { base } from '$app/paths';
  import { invalidateAll } from '$app/navigation';
  import { portalText, type PortalLocale } from '$lib/portal-i18n';
  import { translateControlledValue } from '$lib/i18n/controlled-values';
  import {
    expenseOwnerControlsText,
    type ExpenseOwnerControlsCopyKey,
  } from './expense-owner-controls-copy';
  import { inputTextToMinor, minorToInputText, paymentMoney } from './payment-money';

  let {
    id,
    version,
    charge,
    locale,
  }: { id: string; version: number; charge: ReceiptClientCorrection; locale: PortalLocale } =
    $props();
  const c = (key: ExpenseOwnerControlsCopyKey, params: Record<string, string> = {}) =>
    expenseOwnerControlsText(locale, key, params);
  const money = (minor: string | bigint) => paymentMoney(minor, charge.currency, locale);
  const invoiceHref = (invoiceId: string) =>
    `${base}/app/billing/invoices/${encodeURIComponent(invoiceId)}?lang=${locale}`;
  let entered = $state('');
  let reason = $state('');
  let saving = $state(false);
  let failed = $state('');
  let createdDrafts = $state<string[]>([]);
  $effect.pre(() => {
    void charge.invoiceVersion;
    entered = minorToInputText(charge.currentChargeMinor, charge.currency);
  });
  const corrected = $derived(inputTextToMinor(entered, charge.currency));
  const difference = $derived(
    corrected === null ? 0n : corrected - BigInt(charge.currentChargeMinor),
  );
  const pending = $derived(
    charge.pendingAdjustmentIds?.length
      ? charge.pendingAdjustmentIds
      : charge.pendingAdjustmentId
        ? [charge.pendingAdjustmentId]
        : createdDrafts,
  );
  const valid = $derived(corrected !== null && corrected >= 0n && difference !== 0n);
  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (!valid || saving || pending.length || charge.blocked || corrected === null) return;
    saving = true;
    failed = '';
    try {
      const response = await fetch(
        `${base}/app/api/expenses/${encodeURIComponent(id)}/owner-controls`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            operation: 'correct_invoice_charge',
            version,
            invoiceId: charge.invoiceId,
            invoiceVersion: charge.invoiceVersion,
            correctedChargeMinor: corrected.toString(),
            reason: reason.trim(),
          }),
        },
      );
      const body = await response.json();
      if (!response.ok || !body.success || !body.result?.adjustmentInvoiceId) {
        failed = response.status === 409 ? c('refreshCorrection') : c('failedUnknown');
        return;
      }
      createdDrafts = body.result.adjustmentInvoiceIds?.length
        ? body.result.adjustmentInvoiceIds
        : [String(body.result.adjustmentInvoiceId)];
      await invalidateAll();
    } catch {
      failed = c('failedUnknown');
    } finally {
      saving = false;
    }
  }
</script>

<section class="charge" data-expense-client-correction={charge.invoiceId}>
  <h4>
    <a href={invoiceHref(charge.invoiceId)}
      >{portalText(locale, 'Invoice')} {charge.invoiceNumber || charge.invoiceId}</a
    >
    <small>{translateControlledValue(locale, 'status', charge.invoiceState)}</small>
  </h4>
  <dl>
    <dt>{c('originalClientCharge')}</dt>
    <dd data-original-client-charge>{money(charge.originalChargeMinor)}</dd>
    <dt>{c('currentClientCharge')}</dt>
    <dd data-current-client-charge>{money(charge.currentChargeMinor)}</dd>
    <dt>{c('invoiceCollected')}</dt>
    <dd data-invoice-collected>{money(charge.collectedMinor)}</dd>
    <dt>{c('invoiceOutstanding')}</dt>
    <dd data-invoice-outstanding>{money(charge.outstandingMinor)}</dd>
  </dl>
  {#if pending.length}
    {#each pending as draftId, index (draftId)}
      <a class="secondary-button" data-expense-adjustment-draft href={invoiceHref(draftId)}
        >{c('openAdjustment')}{#if pending.length > 1}
          ({index + 1}/{pending.length}){/if}</a
      >
    {/each}
  {:else if charge.blocked}
    <p>
      {c(
        charge.blockedReason === 'taxed_receipt'
          ? 'taxedReceipt'
          : charge.blockedReason === 'unallocated_adjustment'
            ? 'unallocatedAdjustment'
            : 'adjustmentUnavailable',
      )}
    </p>
  {:else}
    <form onsubmit={save}>
      <label
        >{c('newClientCharge', { currency: charge.currency })}
        <input bind:value={entered} inputmode="decimal" required data-correct-client-charge />
      </label>
      <button
        type="button"
        class="secondary-button"
        onclick={() => (entered = minorToInputText('0', charge.currency))}
        data-clear-client-charge>{c('zeroCharge')}</button
      >
      {#if valid}<output
          >{difference < 0n ? c('creditDelta') : c('debitDelta')} ·
          <strong>{money(difference < 0n ? -difference : difference)}</strong></output
        >{/if}
      <label>{c('reason')}<input bind:value={reason} maxlength="2000" /></label>
      <p>{c('adjustmentHelp')}</p>
      {#if failed}<p role="alert">{failed}</p>{/if}
      <button
        type="submit"
        class="primary-button"
        disabled={!valid || saving}
        data-create-expense-adjustment>{c('makeAdjustment')}</button
      >
    </form>
  {/if}
</section>

<style>
  .charge {
    border-block-start: 1px solid var(--ja-border, #d6dae0);
    padding-block: 0.6rem;
  }
  h4 {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.6rem;
    margin: 0.3rem 0;
  }
  dl {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.4rem 1rem;
  }
  dd {
    margin: 0;
    text-align: end;
    font-variant-numeric: tabular-nums;
  }
  form,
  label {
    display: grid;
    gap: 0.4rem;
  }
  form {
    gap: 0.7rem;
  }
  button {
    justify-self: start;
  }
  p {
    margin: 0;
  }
</style>
