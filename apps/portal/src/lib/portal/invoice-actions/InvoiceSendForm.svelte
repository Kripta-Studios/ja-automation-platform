<script lang="ts">
  import { base } from '$app/paths';
  import { invalidateAll } from '$app/navigation';
  import { tick } from 'svelte';
  import { portalText, type PortalLocale } from '$lib/portal-i18n';
  import { contactsText } from '../client-contacts-copy';
  import { invoiceActionsText } from '../invoice-actions-copy';
  import EmailConfirmDialog, {
    fetchEmailPreview,
    type EmailPreviewData,
  } from '../ui/EmailConfirmDialog.svelte';
  import InvoiceSendFields from './InvoiceSendFields.svelte';
  import { invoiceEmailPreviewUrl, sentSummary, type ContactOption } from './invoice-actions-logic';
  import DocumentAttachPicker from '../documents/DocumentAttachPicker.svelte';
  import { documentEmailText } from '../documents/document-email-copy';
  import { isUnclearDeliveryAnswer, reusedAddresses, sendAgainText } from './send-again-copy';
  import {
    DEFAULT_DOCUMENT_EMAIL_LIMITS,
    confirmedSensitive,
    documentEmailFields,
    orderedSelection,
    selectionProblem,
    withDocumentPreviewQuery,
    type AttachableDocumentOption,
    type DocumentEmailLimits,
  } from '../documents/document-email-logic';

  /**
   * The send form (invoice page and billing list). Pressing "Send" never sends (owner rule
   * 2026-12-04): it loads the exact e-mail from GET /app/api/invoices/[id]/email-preview for
   * the To / CC lists and opens the shared EmailConfirmDialog (recipients, subject, text,
   * attachments). Only the dialog's "Send email" posts `?/emailInvoice` with the previewed
   * lists, `emailConfirmed` and the preview fingerprint; each address gets its own e-mail.
   * Then "Sent to {name} and {count} more." is shown.
   */
  let {
    invoiceId,
    invoiceNumber = '',
    locale,
    contacts = [],
    prefill = { to: [], cc: [] },
    clientId = '',
    myEmail = '',
    pdfReady = true,
    canAddContact = false,
    alreadySentTo = [],
    idPrefix = 'invoice-send',
    documents = null,
    documentLimits = DEFAULT_DOCUMENT_EMAIL_LIMITS,
    documentProjectId = '',
    defaultDocumentIds = [],
    receiptsInPdf = 0,
    canSendAgainAfterUnclear = false,
    onsent,
  }: {
    invoiceId: string;
    invoiceNumber?: string;
    locale: PortalLocale;
    contacts?: ContactOption[];
    prefill?: { to: string[]; cc: string[] };
    clientId?: string;
    myEmail?: string;
    pdfReady?: boolean;
    canAddContact?: boolean;
    alreadySentTo?: string[];
    idPrefix?: string;
    /**
     * Project files that may go with the invoice (GET ../send `documents`); null = the list
     * is not offered (or could not be loaded), and only the invoice PDF is sent.
     */
    documents?: AttachableDocumentOption[] | null;
    documentLimits?: DocumentEmailLimits;
    documentProjectId?: string;
    /** Ticked when the list arrives (server default: the billed reports). */
    defaultDocumentIds?: string[];
    /** Receipts already inside the invoice PDF (one summary line in the picker). */
    receiptsInPdf?: number;
    /** Owner only: "Send again" is offered after an unclear delivery too (the server checks). */
    canSendAgainAfterUnclear?: boolean;
    onsent?: (message: string) => void;
  } = $props();

  /**
   * The same e-mail was already requested (nothing new queued), or the earlier delivery is
   * unclear: say so, and offer "Send again", which opens the confirmation once more and posts a
   * fresh `resendNonce` (one new delivery; the same nonce posted twice is still one).
   */
  let sendAgain = $state<{ kind: 'reused' | 'unclear'; list: string } | null>(null);
  let resendNonce = $state('');
  const newResendNonce = () =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;

  // Project files to attach (owner request 2026-12-08). Kept in attachment (screen) order.
  let attachSelected = $state<string[]>([]);
  let attachSensitiveOk = $state<string[]>([]);
  let attachOpen = $state(false);
  let attachProblem = $state('');
  let attachProblemId = $state('');
  /** The files of the open preview, exactly as previewed (posted with the fingerprint). */
  let previewDocuments = $state<{ ids: string[]; ok: string[]; chosen: boolean }>({ ids: [], ok: [], chosen: false });
  let attachDetails = $state<HTMLDetailsElement>();
  const attachList = $derived(documents ?? []);
  // Start from the server's default ticks once per loaded list; the person can untick them.
  let attachSeededFor: AttachableDocumentOption[] | null = null;
  $effect(() => {
    if (!documents || attachSeededFor === documents) return;
    attachSeededFor = documents;
    attachSelected = orderedSelection(documents, defaultDocumentIds);
    attachSensitiveOk = [];
    // Billed reports are ticked: show them open, so the person sees what goes with the invoice.
    if (attachSelected.length) attachOpen = true;
  });
  const attachChosen = $derived(orderedSelection(attachList, attachSelected).length);
  const attachAvailable = $derived(attachList.filter((document) => document.selectable).length);
  const attachSummary = $derived(
    !attachList.length
      ? documentEmailText(locale, 'attachSummaryEmpty')
      : attachChosen
        ? documentEmailText(locale, 'attachSummaryChosen', { chosen: attachChosen, count: attachAvailable })
        : documentEmailText(locale, 'attachSummary', { count: attachAvailable }),
  );

  const t = (key: string) => portalText(locale, key);

  let fields = $state<ReturnType<typeof InvoiceSendFields>>();
  let preview = $state<EmailPreviewData | null>(null);
  let loading = $state(false);
  let notice = $state('');

  const notes = $derived.by(() => {
    if (!preview) return [];
    const total = preview.to.length + preview.cc.length;
    const shown = [...preview.to, ...preview.cc].map((email) => email.toLowerCase());
    const repeated = alreadySentTo.filter((email) => shown.includes(email.toLowerCase()));
    return [
      `${invoiceActionsText(locale, total === 1 ? 'sendSeparateOne' : 'sendSeparate', { count: total })} ${invoiceActionsText(locale, 'ccHelp')}`,
      repeated.length ? invoiceActionsText(locale, 'sendAlready', { list: repeated.join(', ') }) : '',
    ];
  });

  async function review(event: SubmitEvent): Promise<void> {
    // The fields' capture-phase check already stopped an invalid submit.
    event.preventDefault();
    // A plain "Send" is never a re-send.
    resendNonce = '';
    sendAgain = null;
    await openReview();
  }

  /** "Send again": the same review, with a new nonce posted by the dialog. */
  async function reviewAgain(): Promise<void> {
    if (preview || loading) return;
    resendNonce = newResendNonce();
    await openReview();
  }

  async function openReview(): Promise<void> {
    if (!fields || preview || loading || !pdfReady) return;
    // "Send me a copy" is already in CC here, so the dialog shows that address too.
    const current = fields.recipients();
    notice = '';
    attachProblem = '';
    attachProblemId = '';
    const problem = documents
      ? selectionProblem(attachList, attachSelected, attachSensitiveOk, documentLimits, locale)
      : null;
    if (problem) {
      attachProblem = documentEmailText(locale, problem.key, problem.params);
      attachProblemId = problem.documentId ?? '';
      attachOpen = true;
      // Move to the row (or the list) that needs attention once the details are open.
      await tick();
      const target = problem.documentId
        ? attachDetails?.querySelector<HTMLInputElement>(`[data-document-attach-sensitive-ok="${CSS.escape(problem.documentId)}"]`)
        : attachDetails?.querySelector<HTMLElement>('[data-document-attach-check]:checked');
      target?.focus();
      return;
    }
    const ids = documents ? orderedSelection(attachList, attachSelected) : [];
    const ok = documents ? confirmedSensitive(attachList, ids, attachSensitiveOk) : [];
    loading = true;
    try {
      const loadedPreview = await fetchEmailPreview(
        withDocumentPreviewQuery(invoiceEmailPreviewUrl(base, invoiceId, current), ids, ok, Boolean(documents)),
      );
      previewDocuments = { ids, ok, chosen: Boolean(documents) };
      preview = loadedPreview;
    } catch (cause) {
      notice = `${t(cause instanceof Error ? cause.message : 'The email preview is unavailable.')} ${invoiceActionsText(locale, 'sendNothingSent')}`;
    } finally {
      loading = false;
    }
  }

  async function sent(answer: Record<string, unknown>, shown: EmailPreviewData): Promise<void> {
    const name = typeof answer.firstName === 'string' && answer.firstName ? answer.firstName : '';
    const reused = reusedAddresses(answer);
    const everyAddress = [...shown.to, ...shown.cc];
    const allReused = reused.length > 0 && everyAddress.every((address) => reused.includes(address.toLowerCase()) || reused.includes(address));
    notice = allReused
      ? ''
      : name
        ? Number(answer.more) > 0
          ? contactsText(locale, 'sentMore', { name, count: Number(answer.more) })
          : contactsText(locale, 'sent', { name })
        : sentSummary(locale, shown.to, shown.cc, contacts);
    resendNonce = '';
    sendAgain = reused.length ? { kind: 'reused', list: reused.join(', ') } : null;
    if (sendAgain) notice = `${notice ? `${notice} ` : ''}${sendAgainText(locale, 'alreadySent', { list: sendAgain.list })}`;

    // Say which project files went with the invoice (the e-mail history lists them too).
    const files = shown.attachments.filter((attachment) => attachment.documentId).map((attachment) => attachment.filename);
    if (files.length && !allReused) notice = `${notice} ${documentEmailText(locale, 'sentWithFiles', { list: files.join(', ') })}`;
    // Keep the files when nothing new went out, so "Send again" offers the same e-mail.
    if (!sendAgain) {
      attachSelected = [];
      attachSensitiveOk = [];
    }
    previewDocuments = { ids: [], ok: [], chosen: false };
    onsent?.(notice);
    await invalidateAll();
  }
</script>

<form onsubmit={review} novalidate data-invoice-send-review data-invoice-number={invoiceNumber}>
  <InvoiceSendFields
    bind:this={fields}
    {invoiceId}
    {locale}
    {contacts}
    {prefill}
    {clientId}
    {myEmail}
    pdfReady={pdfReady && !loading}
    {canAddContact}
    {idPrefix}
    {notice}
    extra={documents ? attachFiles : undefined}
  />
</form>
{#snippet attachFiles()}
  <details class="invoice-send-attach" bind:this={attachDetails} bind:open={attachOpen} data-invoice-send-attach>
    <summary data-invoice-send-attach-summary>{attachSummary}</summary>
    <DocumentAttachPicker
      documents={attachList}
      limits={documentLimits}
      {locale}
      projectId={documentProjectId}
      idPrefix={`${idPrefix}-${invoiceId}`}
      bind:selected={attachSelected}
      bind:sensitiveOk={attachSensitiveOk}
      problem={attachProblem}
      problemDocumentId={attachProblemId}
      {receiptsInPdf}
      disabled={loading || Boolean(preview)}
      onchange={() => {
        attachProblem = '';
        attachProblemId = '';
      }}
    />
  </details>
{/snippet}
<EmailConfirmDialog
  {preview}
  action="?/emailInvoice"
  fields={preview
    ? {
        invoiceId,
        to: preview.to.join(','),
        cc: preview.cc.join(','),
        emailChoice: 'yes',
        ...documentEmailFields(previewDocuments.ids, previewDocuments.ok, previewDocuments.chosen),
        ...(resendNonce ? { resendNonce } : {}),
      }
    : {}}
  {notes}
  {t}
  onclose={() => {
    preview = null;
    // Closing without sending drops the "Send again" token; a later Send is a plain send.
    resendNonce = '';
  }}
  onresult={(result) => {
    const shown = preview;
    if (result.type === 'success' && shown) void sent(result.data ?? {}, shown);
    else if (result.type === 'failure' && isUnclearDeliveryAnswer(result.data)) {
      sendAgain = { kind: 'unclear', list: shown ? [...shown.to, ...shown.cc].join(', ') : '' };
      preview = null;
    }
  }}
/>
{#if sendAgain && !preview}
  <div class="invoice-send-again" role="status" data-invoice-send-again={sendAgain.kind}>
    {#if sendAgain.kind === 'unclear'}
      <p>{sendAgainText(locale, 'unclear')}</p>
    {/if}
    {#if sendAgain.kind === 'reused' || canSendAgainAfterUnclear}
      <p class="invoice-send-again__help">{sendAgainText(locale, 'sendAgainHelp')}</p>
      <button type="button" class="secondary-button" data-invoice-send-again-button disabled={loading} onclick={reviewAgain}>
        {sendAgainText(locale, 'sendAgain')}
      </button>
    {:else}
      <p class="invoice-send-again__help">{sendAgainText(locale, 'unclearOwner')}</p>
    {/if}
  </div>
{/if}

<style>
  .invoice-send-again {
    display: grid;
    gap: 0.5rem;
    margin-top: 0.75rem;
    padding: 0.75rem;
    border: 1px solid var(--line, #e7e5df);
    border-radius: 0.6rem;
    overflow-wrap: anywhere;
  }
  .invoice-send-again p {
    margin: 0;
  }
  .invoice-send-again__help {
    color: var(--muted, #57534e);
  }
  .invoice-send-again > button {
    justify-self: start;
    min-height: 2.75rem;
  }
  .invoice-send-attach {

    min-width: 0;
    padding: 0 0.75rem;
    border: 1px solid var(--line, #e7e5df);
    border-radius: 0.6rem;
  }
  .invoice-send-attach[open] {
    padding-bottom: 0.75rem;
  }
  .invoice-send-attach > summary {
    display: flex;
    align-items: center;
    min-height: 2.75rem;
    cursor: pointer;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .invoice-send-attach > summary:focus-visible {
    outline: 2px solid var(--ja-focus, #2563eb);
    outline-offset: 2px;
  }
</style>
