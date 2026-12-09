<script lang="ts">
  import { onMount } from 'svelte';
  import { base } from '$app/paths';
  import { page } from '$app/state';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { contactsText } from '../client-contacts-copy';
  import type { EmailPreviewData } from '../ui/EmailConfirmDialog.svelte';
  import DocumentAttachPicker from '../documents/DocumentAttachPicker.svelte';
  import { documentEmailText } from '../documents/document-email-copy';
  import { selectionProblem } from '../documents/document-email-logic';
  import { pairSendText } from './pair-send-copy';
  import { sendAgainText } from './send-again-copy';
  import {
    fileOnBothInvoices,
    pairSendAnswer,
    pairPreviewQuery,
    pairSendBody,
    pickerSelection,
    readPairDocuments,
    sameSelection,
    selectionFromPreview,
    type PairDocuments,
    type PairSelection,
  } from './pair-send-logic';

  /**
   * Hours invoice + expenses invoice sent together. Each email shows its recipients, subject,
   * text and attachments, and its own "Attach project files" list (the same picker as the
   * single send form): the billed reports come ticked (pair rule: they go once, with the hours
   * invoice) and the person can untick them. After a change, "Update the emails" rebuilds both
   * previews with exactly the ticked files; "Send both" posts those lists, so the server sends
   * exactly what was shown (an empty list = the invoice PDF only). Receipts already inside the
   * invoice PDF are never offered.
   */
  let { ids, locale, translate }: { ids: string[]; locale: PortalLocale; translate: (key: string) => string } = $props();
  type Preview = EmailPreviewData & {
    invoiceId: string;
    invoiceNumber: string;
    documents?: Array<{ documentId: string; sensitiveConfirmed?: boolean }>;
  };
  let previews = $state<Preview[]>([]);
  let lists = $state<PairDocuments[]>([]);
  /** Picker ticks per invoice (same order as `ids`). */
  let selected = $state<string[][]>([[], []]);
  let sensitiveOk = $state<string[][]>([[], []]);
  /** The files of the previews on screen, in preview order (posted with the fingerprints). */
  let previewed = $state<PairSelection[]>([]);
  let busy = $state(false);
  let error = $state<'preview' | 'send' | null>(null);
  let problem = $state<{ index: number; text: string; documentId: string } | null>(null);
  let completed = $state(false);
  const endpoint = base + '/app/api/invoices/email-pair';
  /**
   * Already sent / unclear (the server queued nothing for either invoice): say so and offer
   * "Send again", which rebuilds both e-mails for one more look and then posts a fresh
   * `resendNonce` with "Send both". After an unclear delivery only the owner may send again
   * (the server checks too; `ownerOnly` is its refusal for a finance user).
   */
  let sendAgain = $state<{ kind: 'reused' | 'unclear'; list: string; ownerOnly?: boolean } | null>(null);
  let resendNonce = $state('');
  /** Some addresses got the e-mail now, others had it already (shown with the "Send again" note). */
  let partlySent = $state(false);
  const isOwner = $derived((page.data as { user?: { role?: string } } | undefined)?.user?.role === 'owner_admin');
  const newResendNonce = () =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;

  const current = $derived(
    lists.map((list, index) => pickerSelection(list.documents, selected[index] ?? [], sensitiveOk[index] ?? [])),
  );
  const changed = $derived(
    previews.length === 2 &&
      previewed.length === 2 &&
      current.length === 2 &&
      current.some((selection, index) => !sameSelection(selection, previewed[index]!)),
  );

  async function load(selections: PairSelection[] | null) {
    busy = true;
    error = null;
    problem = null;
    try {
      const response = await fetch(`${endpoint}?${pairPreviewQuery(ids, selections)}`, {
        headers: { accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) throw new Error();
      const body = (await response.json()) as { previews: Preview[]; documents?: unknown };
      if (!Array.isArray(body.previews) || body.previews.length !== 2) throw new Error();
      const loadedLists = readPairDocuments(body.documents, ids);
      const shown = body.previews.map((preview, index) =>
        selectionFromPreview(
          loadedLists[index]!.documents,
          (preview.documents ?? []).map((document) => document.documentId),
          (preview.documents ?? []).filter((document) => document.sensitiveConfirmed).map((document) => document.documentId),
        ),
      );
      lists = loadedLists;
      previews = body.previews;
      previewed = shown;
      // First load: tick what the server attached by default. Later loads keep the person's ticks.
      if (!selections) {
        selected = shown.map((selection) => [...selection.ids]);
        sensitiveOk = shown.map((selection) => [...selection.ok]);
      }
    } catch {
      previews = [];
      error = 'preview';
    } finally {
      busy = false;
    }
  }

  function check(): PairSelection[] | null {
    for (const [index, list] of lists.entries()) {
      const found = selectionProblem(list.documents, selected[index] ?? [], sensitiveOk[index] ?? [], list.limits, locale);
      if (found) {
        problem = { index, text: documentEmailText(locale, found.key, found.params), documentId: found.documentId ?? '' };
        return null;
      }
    }
    const twice = fileOnBothInvoices(current);
    if (twice) {
      const file = lists.flatMap((list) => list.documents).find((document) => document.id === twice)?.filename ?? twice;
      problem = { index: 1, text: pairSendText(locale, 'sameFileTwice', { file }), documentId: '' };
      return null;
    }
    problem = null;
    return current;
  }

  async function update() {
    if (busy) return;
    const selections = check();
    if (selections) await load(selections);
  }

  async function send() {
    if (busy || completed || previews.length !== 2 || changed || sendAgain) return;
    busy = true;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ ...pairSendBody(previews, previewed), ...(resendNonce ? { resendNonce } : {}) }),
      });
      const answer = pairSendAnswer(response.status, await response.json().catch(() => null));
      resendNonce = '';
      if (answer.kind === 'sent') {
        // Addresses that already had this exact e-mail: said plainly, with "Send again".
        if (answer.reused.length) {
          sendAgain = { kind: 'reused', list: answer.reused.join(', ') };
          partlySent = answer.queued > 0;
        } else completed = true;
      } else if (answer.kind === 'failed') throw new Error();
      else sendAgain = { kind: answer.kind, list: answer.list.join(', '), ownerOnly: answer.ownerOnly };
    } catch {
      previews = [];
      error = 'send';
    } finally {
      busy = false;
    }
  }

  /** "Send again": both e-mails once more on screen (same ticks), then "Send both" re-sends. */
  async function reviewAgain() {
    if (busy) return;
    sendAgain = null;
    partlySent = false;
    await load(current);
    if (!error) resendNonce = newResendNonce();
  }

  function retry() {
    // After a failure keep the person's ticks when the lists were already shown.
    void load(lists.length === 2 ? current : null);
  }

  onMount(() => {
    void load(null);
  });
</script>

<section data-quick-invoice-email-pair aria-busy={busy}>
  {#if completed}
    <p role="status">{contactsText(locale, 'pairRecorded')}</p>
  {:else}
    <h3>{translate('Check the email before sending')}</h3>
    {#each previews as email, index (email.invoiceId)}
      <details open>
        <summary>{email.invoiceNumber}</summary>
        <dl>
          <dt>{translate('Recipients (To)')}</dt><dd>{email.to.join(', ')}</dd>
          <dt>{translate('Copy (CC)')}</dt><dd>{email.cc.join(', ') || translate('None')}</dd>
          <dt>{translate('Subject')}</dt><dd>{email.subject}</dd>
          <dt>{translate('Message text')}</dt><dd class="message">{email.body}</dd>
          <dt>{translate('Attachments')}</dt><dd>{email.attachments.map(item => item.filename).join(', ')}</dd>
        </dl>
        {#if lists[index]}
          <div class="pair-attach" data-invoice-pair-attach={email.invoiceId}>
            <p class="pair-attach__title">{pairSendText(locale, 'filesFor', { number: email.invoiceNumber })}</p>
            <DocumentAttachPicker
              documents={lists[index].documents}
              limits={lists[index].limits}
              {locale}
              idPrefix={`invoice-pair-${index}`}
              bind:selected={selected[index]}
              bind:sensitiveOk={sensitiveOk[index]}
              problem={problem?.index === index ? problem.text : ''}
              problemDocumentId={problem?.index === index ? problem.documentId : ''}
              receiptsInPdf={lists[index].receiptsInPdf}
              disabled={busy}
              onchange={() => (problem = null)}
            />
          </div>
        {/if}
      </details>
    {/each}
    {#if error}
      <p role="alert">{contactsText(locale, error === 'preview' ? 'pairPreviewFailed' : 'pairSendFailed')}</p>
      <button type="button" disabled={busy} onclick={retry}>{translate('Try again')}</button>
    {:else if sendAgain}
      <div class="pair-send-again" role="status" data-invoice-pair-send-again={sendAgain.kind}>
        {#if partlySent}<p>{contactsText(locale, 'pairRecorded')}</p>{/if}
        {#if sendAgain.kind === 'unclear'}
          <p>{sendAgainText(locale, 'unclear')}</p>
        {:else}
          <p>{sendAgainText(locale, 'alreadySent', { list: sendAgain.list })}</p>
        {/if}
        {#if !sendAgain.ownerOnly && (sendAgain.kind === 'reused' || isOwner)}
          <p class="pair-send-again__help">{sendAgainText(locale, 'sendAgainHelp')}</p>
          <button type="button" class="secondary-button" data-invoice-pair-send-again-button disabled={busy} onclick={reviewAgain}>
            {sendAgainText(locale, 'sendAgain')}
          </button>
        {:else}
          <p class="pair-send-again__help">{sendAgainText(locale, 'unclearOwner')}</p>
        {/if}
      </div>
    {:else if previews.length === 2 && changed}
      <p role="status">{pairSendText(locale, 'changedHelp')}</p>
      <button type="button" data-invoice-pair-update disabled={busy} onclick={update}>
        {pairSendText(locale, 'update')}
      </button>
    {:else if previews.length === 2}
      <p>{contactsText(locale, 'pairConfirmHelp')}</p>
      <button type="button" data-quick-invoice-send-both disabled={busy} onclick={send}>
        {contactsText(locale, busy ? 'sending' : 'sendBoth')}
      </button>
    {/if}
  {/if}
</section>

<style>
  dd { margin-inline-start: 0; overflow-wrap: anywhere; }
  dt { font-weight: 600; margin-top: .5rem; }
  details { margin-block: .75rem; }
  .message { white-space: pre-wrap; }
  .pair-attach { margin-top: .75rem; min-width: 0; }
  .pair-attach__title { font-weight: 600; margin: 0 0 .25rem; }
  .pair-send-again { display: grid; gap: .5rem; justify-items: start; }
  .pair-send-again p { margin: 0; overflow-wrap: anywhere; }
  .pair-send-again__help { color: var(--muted, #6b6a64); font-size: .9rem; }
  .pair-send-again button { min-height: 2.75rem; }
</style>
