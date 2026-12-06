<script lang="ts">
  import { base } from '$app/paths';
  import { translateControlledValue } from '$lib/i18n/controlled-values';
  import type { PortalLocale } from '$lib/portal-i18n';
  import type { InvoiceCompositionSource } from '@ja/database';
  import { quickInvoiceText, type QuickInvoiceCopyKey } from '../billing-quick-invoice-copy';
  import ProjectRecordEditSheet from './ProjectRecordEditSheet.svelte';
  import InvoiceWorkerRates from './InvoiceWorkerRates.svelte';

  type Hour = Pick<
    InvoiceCompositionSource,
    | 'id'
    | 'workerId'
    | 'workerName'
    | 'date'
    | 'category'
    | 'financeAccepted'
    | 'approvalState'
    | 'billingState'
    | 'billabilityState'
    | 'invoicedOutside'
    | 'containingInvoice'
  >;
  let {
    projectId,
    source,
    role,
    locale,
    disabled = false,
    onSaving,
    onSaved,
  }: {
    projectId: string;
    source: Hour;
    role: string;
    locale: PortalLocale;
    disabled?: boolean;
    onSaving: (value: boolean) => void;
    onSaved: () => void | Promise<void>;
  } = $props();
  const t = (key: QuickInvoiceCopyKey) => quickInvoiceText(locale, key);
  const label = (state: string) => translateControlledValue(locale, 'status', state);
  const held = $derived(
    Boolean(
      source.containingInvoice ||
      source.invoicedOutside ||
      source.approvalState === 'locked' ||
      ['invoiced', 'reserved', 'locked'].includes(source.billingState),
    ),
  );
  let editing = $state(false);
  let rates = $state(false);
</script>

<div class="hour-actions" data-invoice-hour-actions={source.id}>
  <span>{label(source.approvalState)}</span>
  {#if source.approvalState === 'approved' && !source.financeAccepted}<span>{t('hourFinancePending')}</span>{/if}
  {#if source.invoicedOutside}<span>{t('outsideHourRecord')}</span>
  {:else if source.containingInvoice}
    <a
      href={`${base}/app/billing/invoices/${encodeURIComponent(source.containingInvoice.id)}?lang=${locale}`}
      target="_blank"
      rel="noopener"
    >
      {t('insideHourInvoice')}
      {source.containingInvoice.number ?? ''} · {label(source.containingInvoice.state)}
    </a>
  {:else if source.billabilityState === 'non_billable'}<span>{label('non_billable')}</span>
  {:else}<span
      >{source.billingState === 'unlocked'
        ? t('hourRecordNotInvoiced')
        : source.billingState === 'locked'
          ? t('hourRecordHeld')
          : label(source.billingState)}</span
    >{/if}
  {#if held || ['void', 'rejected'].includes(source.approvalState) || !['owner_admin', 'finance_admin'].includes(role)}
    <a
      href={`${base}/app/time/${encodeURIComponent(source.id)}?lang=${locale}`}
      target="_blank"
      rel="noopener">{t('openHourRecord')}</a
    >
  {:else}
    <button type="button" class="link-button" {disabled} onclick={() => (editing = true)}
      >{t('editHourRecord')}</button
    >
    <button
      type="button"
      class="link-button"
      {disabled}
      aria-expanded={rates}
      onclick={() => (rates = !rates)}>{t('hourRecordRate')}</button
    >
  {/if}
</div>
{#if editing}
  <ProjectRecordEditSheet
    kind="hours"
    target={source}
    {locale}
    {role}
    onclose={() => (editing = false)}
    onchanged={async () => {
      onSaving(true);
      try {
        await onSaved();
      } finally {
        onSaving(false);
      }
    }}
  />
{/if}
{#if rates}
  <InvoiceWorkerRates
    {projectId}
    {locale}
    {disabled}
    initiallyOpen={true}
    workers={[
      {
        workerId: source.workerId,
        name: source.workerName,
        date: source.date,
        category: source.category,
      },
    ]}
    {onSaving}
    {onSaved}
  />
{/if}

<style>
  .hour-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem 0.9rem;
    align-items: center;
  }
</style>
