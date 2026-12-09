<script lang="ts">
  import { base } from '$app/paths';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { contactsText, type ClientContactsCopyKey } from '../client-contacts-copy';
  import { invoiceActionsText } from '../invoice-actions-copy';
  import InvoiceSendForm from './InvoiceSendForm.svelte';
  import { readSendFormData, type SendFormData } from './invoice-actions-logic';
  import {
    readAttachableDocuments,
    readDocumentEmailLimits,
    type AttachableDocumentOption,
    type DocumentEmailLimits,
  } from '../documents/document-email-logic';

  /**
   * The send form on the invoice page: loads the client's active contacts once it is opened
   * (GET /app/api/invoices/[id]/send, `{ form }`, To prefilled by the server in the plan's
   * order). Sending always goes through the confirmation dialog of InvoiceSendForm.
   */
  let {
    invoiceId,
    invoiceNumber = '',
    locale,
    pdfReady,
    open = $bindable(false),
    inline = false,
    canSendAgainAfterUnclear = false,
    onsent,
  }: {
    invoiceId: string;
    invoiceNumber?: string;
    locale: PortalLocale;
    pdfReady: boolean;
    /** Opened from outside too ("Send this version" after a fix). */
    open?: boolean;
    inline?: boolean;
    /** Owner only: offer "Send again" after an unclear delivery (the server checks the role). */
    canSendAgainAfterUnclear?: boolean;
    onsent?: (message: string) => void;
  } = $props();

  const t = (key: ClientContactsCopyKey, params: Record<string, string | number> = {}) =>
    contactsText(locale, key, params);

  let loaded = $state<SendFormData | null>(null);
  /** Project files that may go with the invoice (owner / finance only; null = not offered). */
  let attach = $state<{
    documents: AttachableDocumentOption[];
    limits: DocumentEmailLimits;
    projectId: string;
    /** Files the server ticks on open (billed reports), in attachment order. */
    defaults: string[];
    /** Receipts already inside the invoice PDF (summary line). */
    receiptsInPdf: number;
  } | null>(null);
  let loadedFor = '';
  let loadFailed = $state(false);

  async function load(): Promise<void> {
    if (loadedFor === invoiceId) return;
    loadedFor = invoiceId;
    const requested = invoiceId;
    loaded = null;
    attach = null;
    loadFailed = false;
    try {
      const response = await fetch(
        `${base}/app/api/invoices/${encodeURIComponent(invoiceId)}/send`,
        { headers: { accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' },
      );
      const body = await response.json().catch(() => null);
      if (requested !== invoiceId) return;
      loaded = response.ok ? readSendFormData(body) : null;
      const row = (body ?? {}) as Record<string, unknown>;
      attach =
        loaded && Array.isArray(row.documents)
          ? {
              documents: readAttachableDocuments(row.documents),
              limits: readDocumentEmailLimits(row.documentLimits),
              projectId: typeof row.documentProjectId === 'string' ? row.documentProjectId : '',
              defaults: Array.isArray((row.documentDefaults as Record<string, unknown> | undefined)?.documentIds)
                ? ((row.documentDefaults as Record<string, unknown>).documentIds as unknown[]).filter(
                    (id): id is string => typeof id === 'string',
                  )
                : [],
              receiptsInPdf: Math.max(
                0,
                Number(
                  ((row.documentDefaults as Record<string, unknown> | undefined)?.receiptsSummary as
                    | Record<string, unknown>
                    | undefined)?.count ?? 0,
                ) || 0,
              ),
            }
          : null;
      loadFailed = !loaded;
    } catch {
      if (requested === invoiceId) loadFailed = true;
    }
  }
  $effect(() => {
    if (open || inline) void load();
  });
</script>

{#snippet sendFields()}
  {#if loaded}
    <InvoiceSendForm
      {invoiceId}
      {invoiceNumber}
      {locale}
      {pdfReady}
      contacts={loaded.contacts}
      prefill={loaded.prefill}
      clientId={loaded.clientId}
      myEmail={loaded.myEmail}
      canAddContact={loaded.canAddContact}
      alreadySentTo={loaded.alreadySentTo}
      idPrefix={inline ? 'billing-send' : 'invoice-page-send'}
      documents={attach?.documents ?? null}
      documentLimits={attach?.limits}
      documentProjectId={attach?.projectId ?? ''}
      defaultDocumentIds={attach?.defaults ?? []}
      receiptsInPdf={attach?.receiptsInPdf ?? 0}
      {canSendAgainAfterUnclear}
      {onsent}

    />
  {:else if loadFailed}
    <p role="alert">{t('recipientsUnavailable')}</p>
    <button type="button" class="secondary-button" onclick={() => { loadedFor = ''; void load(); }}>{t('retry')}</button>
  {:else if open || inline}
    <p class="invoice-send-panel__loading" role="status" aria-busy="true">{invoiceActionsText(locale, 'sendPreparing')}</p>
  {/if}
{/snippet}

{#if inline}
  {@render sendFields()}
{:else}
  <details id={`invoice-send-panel-${invoiceId}`} class="invoice-send-panel no-print" bind:open data-invoice-send-panel>
    <summary>{t('sendTo')}</summary>
    {@render sendFields()}
  </details>
{/if}

<style>
  .invoice-send-panel {
    min-width: 0;
    margin-top: 0.75rem;
    padding: 0 0.9rem;
    border: 1px solid var(--line, #e7e5df);
    border-radius: 0.75rem;
    background: var(--ja-surface, #fff);
  }
  .invoice-send-panel[open] {
    padding-bottom: 0.9rem;
  }
  .invoice-send-panel > summary {
    display: flex;
    align-items: center;
    min-height: 2.75rem;
    cursor: pointer;
    font-weight: 700;
  }
  .invoice-send-panel > summary:focus-visible {
    outline: 2px solid var(--ja-focus, #2563eb);
    outline-offset: 2px;
  }
  .invoice-send-panel__loading {
    margin: 0;
  }
</style>
