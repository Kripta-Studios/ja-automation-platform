<script lang="ts">
  import type { ReceiptClientCorrection } from '@ja/database';
  import { proportionalReceiptTax } from '@ja/domain';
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
  let enteredTax = $state<string | null>(null);
  let reason = $state('');
  let saving = $state(false);
  let failed = $state('');
  let createdDrafts = $state<{ version: number; ids: string[] } | null>(null);
  $effect.pre(() => {
    void charge.invoiceVersion;
    entered = minorToInputText(charge.currentChargeMinor, charge.currency);
    enteredTax = null;
  });
  const corrected = $derived(inputTextToMinor(entered, charge.currency));
  const autoTax = $derived.by(() => {
    if (corrected === null || corrected < 0n) return 0n;
    const current = BigInt(charge.currentChargeMinor);
    return proportionalReceiptTax(corrected, current > 0n ? current : BigInt(charge.originalChargeMinor),
      BigInt((current > 0n ? charge.currentTaxMinor : charge.originalTaxMinor) ?? '0'));
  });
  const tax = $derived(enteredTax === null ? autoTax : inputTextToMinor(enteredTax, charge.currency));
  const taxChanged = $derived(charge.taxCanEdit && tax !== null && tax !== BigInt(charge.currentTaxMinor));
  const taxInvalid = $derived(charge.taxCanEdit && (tax === null || tax < 0n || (corrected !== null && tax > corrected)));
  const difference = $derived(
    corrected === null ? 0n : corrected - BigInt(charge.currentChargeMinor),
  );
  const pending = $derived(
    charge.pendingAdjustmentIds?.length
      ? charge.pendingAdjustmentIds
      : charge.pendingAdjustmentId
        ? [charge.pendingAdjustmentId]
        : createdDrafts?.version === charge.invoiceVersion ? createdDrafts.ids : [],
  );
  const valid = $derived(corrected !== null && corrected >= 0n &&
    !taxInvalid && (difference !== 0n || taxChanged));
  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (!valid || saving || pending.length || charge.blocked || corrected === null) return;
    const savedVersion = charge.invoiceVersion;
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
            ...(charge.taxCanEdit && enteredTax !== null && tax !== null ? { correctedTaxMinor: tax.toString() } : {}),
            reason: reason.trim(),
          }),
        },
      );
      const body = await response.json();
      if (!response.ok || !body.success || !body.result?.adjustmentInvoiceId) {
        failed = response.status === 409 ? c('refreshCorrection') : c('failedUnknown');
        return;
      }
      createdDrafts = { version: savedVersion, ids: body.result.adjustmentInvoiceIds?.length
        ? body.result.adjustmentInvoiceIds
        : [String(body.result.adjustmentInvoiceId)] };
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
  {#if charge.breakdown}
  <dl>
    <dt>{c('originalClientCharge')}</dt>
    <dd><details>
      <summary data-original-client-charge>{money(charge.originalChargeMinor)}</summary>
      <p>{c('receiptNetTax')}</p>
      {#each charge.breakdown.lines.filter(line => line.receipt) as line (line.id)}
        <p><a href={invoiceHref(charge.invoiceId) + '#invoice-line-items'}>{line.description} · {money(line.net)} + {money(line.tax)} = {money(line.gross)}</a></p>
      {/each}
    </details></dd>
    <dt>{c('currentClientCharge')}</dt>
    <dd><details>
      <summary data-current-client-charge>{money(charge.currentChargeMinor)}</summary>
      <p>{c('originalReceiptCharge')} · {money(charge.originalChargeMinor)}</p>
      {#each charge.breakdown.issuedAdjustments as note (note.id)}
        <p><a href={invoiceHref(note.id)}>{c('receiptAdjustments')} · {money(note.amount)}</a></p>
      {/each}
    </details></dd>
    <dt>{c('invoiceCollected')}</dt>
    <dd><details>
      <summary data-invoice-collected>{money(charge.collectedMinor)}</summary>
      <p>{c('postedCash')} · {money(charge.breakdown.grossPayments)}</p>
      <p>{c('reversedCash')} · {money(charge.breakdown.paymentReversals)}</p>
      <a href={invoiceHref(charge.invoiceId) + '#invoice-payment-history'}>{c('paymentLedger')}</a>
    </details></dd>
    <dt>{c('invoiceOutstanding')}</dt>
    <dd><details>
      <summary data-invoice-outstanding>{money(charge.outstandingMinor)}</summary>
      <p>{c('allInvoiceGross')} · {money(charge.breakdown.invoiceTotal)}</p>
      {#each charge.breakdown.lines as line (line.id)}
        <p><a href={invoiceHref(charge.invoiceId) + '#invoice-line-items'}>{line.description} · {money(line.gross)}</a></p>
      {/each}
      <p>{c('invoiceCollected')} · −{money(charge.collectedMinor)}</p>
      <p>{c('appliedCredits')} · −{money(charge.breakdown.appliedCredit)}</p>
    </details></dd>
  </dl>
  {:else}
    <dl>
      <dt>{c('originalClientCharge')}</dt><dd><a data-original-client-charge href={invoiceHref(charge.invoiceId) + '#invoice-line-items'}>{money(charge.originalChargeMinor)}</a></dd>
      <dt>{c('currentClientCharge')}</dt><dd><a data-current-client-charge href={invoiceHref(charge.invoiceId) + '#invoice-line-items'}>{money(charge.currentChargeMinor)}</a></dd>
      <dt>{c('invoiceCollected')}</dt><dd><a data-invoice-collected href={invoiceHref(charge.invoiceId) + '#invoice-payment-history'}>{money(charge.collectedMinor)}</a></dd>
      <dt>{c('invoiceOutstanding')}</dt><dd><a data-invoice-outstanding href={invoiceHref(charge.invoiceId) + '#invoice-payment-history'}>{money(charge.outstandingMinor)}</a></dd>
    </dl>
  {/if}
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
      {#if charge.taxCanEdit}
        <label>{c('correctedTax', { currency: charge.currency })}
          <input value={enteredTax ?? minorToInputText(autoTax.toString(), charge.currency)} oninput={(event) => enteredTax = event.currentTarget.value} inputmode="decimal" required aria-invalid={taxInvalid} data-correct-client-tax />
        </label>
      {/if}
      <button
        type="button"
        class="secondary-button"
        onclick={() => { entered = minorToInputText('0', charge.currency); enteredTax = null; }}
        data-clear-client-charge>{c('zeroCharge')}</button
      >
      {#if taxInvalid}
        <p role="alert">{c('taxRange')}</p>
      {:else if charge.taxCanEdit && corrected !== null && tax !== null}
        <output data-corrected-charge-calculation>{c('receiptNetTax')} · {money(corrected-tax)} + {money(tax)} = {money(corrected)}</output>
      {/if}
      {#if valid && difference === 0n && taxChanged}<p>{c('taxReclassification')}</p>{/if}
      {#if valid && difference !== 0n}<output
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
  summary { cursor: pointer; text-decoration: underline; text-underline-offset: .15em; }
  details[open] { text-align: start; }
  details[open] p { margin-block: .35rem; }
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
