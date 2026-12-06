<script lang="ts">
  import type { RepeatCharge } from '@ja/database';
  import { translateControlledValue } from '$lib/i18n/controlled-values';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { quickInvoiceFormat, quickInvoiceText, type QuickInvoiceCopyKey } from '../billing-quick-invoice-copy';
  import { journeyMoney } from '../project-invoice-journey';
  let { sourceName, sourceId, original, invoiceNumber, status, currency, locale, repeatCharges, onRepeatCharge, disabled = false }: {
    sourceName: string; sourceId: string; original: { invoiceId: string; revision: number; lineId: string; amountMinor: string };
    invoiceNumber: string | null; status: string; currency: string; locale: PortalLocale; repeatCharges: readonly RepeatCharge[];
    onRepeatCharge: (change: RepeatCharge, selected: boolean) => void; disabled?: boolean;
  } = $props();
  const t = (key: QuickInvoiceCopyKey) => quickInvoiceText(locale,key);
  const number = $derived(invoiceNumber ?? original.invoiceId);
  const selected = $derived(repeatCharges.find(item => item.invoiceId === original.invoiceId && item.lineId === original.lineId && !item.unit));
  let confirming = $state(false);
  let note = $state('');
</script>

<label>
  <input type="checkbox" checked={Boolean(selected)} {disabled} data-repeat-receipt={sourceId}
    onchange={event => {
      event.currentTarget.checked = Boolean(selected);
      if (selected) onRepeatCharge(selected, false);
      else { confirming = true; note = ''; }
    }} />
  {t('repeatReceipt')} · {sourceName}
</label>
{#if confirming}
  <fieldset data-confirm-repeat-receipt={sourceId} {disabled}>
    <legend>{t('confirmRepeat')}</legend>
    <p>{quickInvoiceFormat(locale, 'repeatReceiptWarning', {
      number, status: translateControlledValue(locale,'status',status), amount: journeyMoney(original.amountMinor, currency, locale),
    })}</p>
    <label>{t('repeatReason')}<input bind:value={note} maxlength="500" /></label>
    <button type="button" class="primary-button" onclick={() => {
      const reason = quickInvoiceFormat(locale,'repeatAuditReason',{number}) + (note.trim() ? ' · ' + note.trim() : '');
      confirming = false;
      onRepeatCharge({ invoiceId: original.invoiceId, revision: original.revision, lineId: original.lineId, confirmed: true, reason: reason.slice(0,500) },true);
    }}>{t('confirmRepeat')}</button>
    <button type="button" class="secondary-button" onclick={() => { confirming = false; note = ''; }}>{t('cancel')}</button>
  </fieldset>
{/if}

<style>
  label { display: inline-flex; gap: .45rem; align-items: center; flex-wrap: wrap; }
  fieldset { display: flex; flex-wrap: wrap; gap: .5rem; min-width: 0; }
  fieldset p, fieldset label { flex-basis: 100%; }
</style>
