<script lang="ts">
  import { base } from '$app/paths';
  import { onMount, tick } from 'svelte';
  import { portalText, type PortalLocale } from '$lib/portal-i18n';
  import { contactsText } from '../client-contacts-copy';
  import { humanFileSize } from '../document-labels';
  import {
    addRecipient,
    emailLooksValid,
    removeRecipient,
    sendFormProblem,
  } from '../invoice-actions/invoice-actions-logic';
  import EmailConfirmDialog, { type EmailPreviewData } from '../ui/EmailConfirmDialog.svelte';
  import { documentSendCopy, type DocumentSendCopyKey } from './document-send-copy';
  import {
    DOCUMENT_GROUPS,
    defaultBody,
    defaultSubject,
    documentSendProblem,
    groupRecipients,
    idField,
    initialSelection,
    readSendForm,
    selectionBytes,
    sentWhat,
    type SendFormData,
    type SendProblem,
    type SendableDocument,
  } from './document-send-logic';

  /**
   * "Send project files" (Documents list, owner and finance only). Loads
   * GET /app/api/projects/[id]/documents/send-form, lets the person pick the people of the
   * project (client billing, client contacts, on-site contact, team) or type addresses, edit
   * the subject and message, optionally put an issued invoice PDF first, and check the files
   * (sensitive ones need their own tick). "Check the email" only previews
   * (POST .../email-preview); the shared EmailConfirmDialog then posts
   * `?/emailProjectDocuments` with the preview fingerprint. The server re-checks everything.
   */
  let {
    projectId,
    projectLabel = '',
    chosenIds = [],
    locale,
    senderName = '',
    onclose,
    onsent,
  }: {
    projectId: string;
    projectLabel?: string;
    chosenIds?: string[];
    locale: PortalLocale;
    senderName?: string;
    onclose?: () => void;
    onsent?: (sentIds: string[]) => void;
  } = $props();

  const c = (key: DocumentSendCopyKey, params: Record<string, string | number> = {}) =>
    documentSendCopy(locale, key, params);
  const t = (key: string) => portalText(locale, key);
  const size = (bytes: number) => humanFileSize(bytes, locale);
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const uid = `document-send-${Math.random().toString(36).slice(2, 9)}`;

  let dialog = $state<HTMLDialogElement | null>(null);
  let loading = $state(true);
  let loadError = $state('');
  let form = $state<SendFormData | null>(null);

  let to = $state<string[]>([]);
  let cc = $state<string[]>([]);
  let typedTo = $state('');
  let typedCc = $state('');
  let copyMe = $state(false);
  let subject = $state('');
  let body = $state('');
  let subjectEdited = $state(false);
  let bodyEdited = $state(false);
  let invoiceId = $state('');
  let invoiceBlocked = $state<string[]>([]);
  let selected = $state<string[]>([]);
  let sensitiveOk = $state<string[]>([]);
  let leftOut = $state<string[]>([]);
  let problem = $state<SendProblem | null>(null);
  let serverError = $state('');
  let previewing = $state(false);
  let preview = $state<(EmailPreviewData & { totalBytes?: number }) | null>(null);
  let previewFields = $state<Record<string, string>>({});
  let done = $state<{ message: string; files: string } | null>(null);

  const documents = $derived<SendableDocument[]>(
    (form?.documents ?? []).map((document) =>
      invoiceBlocked.includes(document.id)
        ? { ...document, selectable: false, block: 'in_invoice_pdf' as const }
        : document,
    ),
  );
  const byId = $derived(new Map(documents.map((document) => [document.id, document])));
  const limits = $derived(form?.limits ?? { maxCount: 20, maxBytes: 15 * 1024 * 1024, messageMaxBytes: 18 * 1024 * 1024 });
  const totalBytes = $derived(selectionBytes(selected, documents));
  const over = $derived(totalBytes > limits.maxBytes);
  const chosenDocuments = $derived(
    selected.map((id) => byId.get(id)).filter((document): document is SendableDocument => Boolean(document)),
  );
  const otherDocuments = $derived(documents.filter((document) => !selected.includes(document.id)));
  // An invoice goes to client addresses only (review 2026-12-08): the team is hidden then.
  const people = $derived(
    groupRecipients(
      (form?.recipients ?? []).filter((person) => !invoiceId || person.group !== 'team_member'),
    ),
  );
  const teamHidden = $derived(Boolean(invoiceId) && (form?.recipients ?? []).some((person) => person.group === 'team_member'));
  const invoice = $derived(form?.invoices.find((item) => item.id === invoiceId) ?? null);
  const ownCopy = $derived(form?.ownCopyAddress && emailLooksValid(form.ownCopyAddress) ? form.ownCopyAddress : '');
  const ccWithMe = $derived(
    (copyMe && ownCopy ? addRecipient(cc, ownCopy) : cc).filter((email) => !to.some((item) => same(item, email))),
  );
  const title = $derived(
    form ? [form.projectNumber, form.projectName].filter(Boolean).join(' — ') : projectLabel,
  );
  const ids = {
    title: `${uid}-title`,
    to: `${uid}-to`,
    cc: `${uid}-cc`,
    subject: `${uid}-subject`,
    body: `${uid}-body`,
    invoice: `${uid}-invoice`,
    meter: `${uid}-meter`,
    problem: `${uid}-problem`,
  };

  // Subject and message follow the choice until the person edits them.
  $effect(() => {
    if (!form) return;
    const groups = chosenDocuments.map((document) => document.group);
    const input = {
      groups,
      projectNumber: form.projectNumber,
      projectName: form.projectName,
      invoiceNumber: invoice?.invoiceNumber ?? null,
      sender: senderName,
    };
    if (!subjectEdited) subject = defaultSubject(locale, input);
    if (!bodyEdited) body = defaultBody(locale, input);
  });

  function nameFor(email: string): string {
    return form?.recipients.find((person) => same(person.email, email))?.name || email;
  }

  function touch(): void {
    problem = null;
    serverError = '';
  }

  function toggleRecipient(box: 'to' | 'cc', email: string, checked: boolean): void {
    touch();
    if (box === 'to') {
      to = checked ? addRecipient(to, email) : removeRecipient(to, email);
      if (checked) cc = removeRecipient(cc, email);
    } else {
      cc = checked ? addRecipient(cc, email) : removeRecipient(cc, email);
      if (checked) to = removeRecipient(to, email);
    }
  }

  function commitTyped(box: 'to' | 'cc'): boolean {
    const value = (box === 'to' ? typedTo : typedCc).trim().replace(/[,;]+$/u, '');
    if (!value) return true;
    if (!emailLooksValid(value)) {
      problem = 'emailBad';
      return false;
    }
    toggleRecipient(box, value, true);
    if (box === 'to') typedTo = '';
    else typedCc = '';
    return true;
  }

  function onTypedKey(event: KeyboardEvent, box: 'to' | 'cc'): void {
    if (event.key === 'Enter' || event.key === ',' || event.key === ';') {
      event.preventDefault();
      commitTyped(box);
    }
  }

  function toggleDocument(id: string, checked: boolean): void {
    touch();
    selected = checked ? (selected.includes(id) ? selected : [...selected, id]) : selected.filter((item) => item !== id);
    if (!checked) sensitiveOk = sensitiveOk.filter((item) => item !== id);
  }

  function toggleSensitive(id: string, checked: boolean): void {
    touch();
    sensitiveOk = checked ? [...sensitiveOk.filter((item) => item !== id), id] : sensitiveOk.filter((item) => item !== id);
  }

  async function load(): Promise<void> {
    loading = true;
    loadError = '';
    try {
      const response = await fetch(`${base}/app/api/projects/${encodeURIComponent(projectId)}/documents/send-form`, {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      });
      const data = readSendForm(await response.json().catch(() => null));
      if (!response.ok || !data) throw new Error('load');
      form = data;
      const start = initialSelection(chosenIds, data.documents, data.limits);
      selected = start.selected;
      leftOut = start.leftOut;
      to = data.prefillTo.filter(emailLooksValid).slice(0, data.maxPerList);
      cc = data.prefillCc
        .filter((email) => emailLooksValid(email) && !to.some((item) => same(item, email)))
        .slice(0, data.maxPerList);
    } catch {
      loadError = c('loadFailed');
    } finally {
      loading = false;
    }
  }

  /** Receipts already inside the chosen invoice's PDF cannot go again (the server refuses them too). */
  async function chooseInvoice(value: string): Promise<void> {
    touch();
    invoiceId = value;
    invoiceBlocked = [];
    if (!value) return;
    try {
      const response = await fetch(`${base}/app/api/invoices/${encodeURIComponent(value)}/send`, {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      });
      const data = (await response.json().catch(() => null)) as { documents?: SendableDocument[] } | null;
      if (!response.ok || invoiceId !== value) return;
      invoiceBlocked = (data?.documents ?? [])
        .filter((document) => document.block === 'in_invoice_pdf')
        .map((document) => document.id);
      const removed = selected.filter((id) => invoiceBlocked.includes(id));
      if (removed.length) {
        selected = selected.filter((id) => !removed.includes(id));
        leftOut = [...leftOut, ...removed.filter((id) => !leftOut.includes(id))];
      }
    } catch {
      // The preview reports it when a chosen receipt is already in the invoice PDF.
    }
  }

  async function review(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!form || previewing || preview) return;
    serverError = '';
    if (!commitTyped('to') || !commitTyped('cc')) return focusProblem();
    const confirmed = sensitiveOk.filter((id) => selected.includes(id));
    problem = documentSendProblem({
      recipientProblem: sendFormProblem(to, ccWithMe),
      selected,
      sensitiveOk: confirmed,
      documents,
      limits,
      subject,
      body,
    });
    if (problem) return focusProblem();
    const request = {
      to: [...to],
      cc: [...ccWithMe],
      subject,
      body,
      invoiceId: invoiceId || null,
      attachDocumentIds: [...selected],
      sensitiveConfirmedDocumentIds: confirmed,
    };
    previewing = true;
    try {
      const response = await fetch(`${base}/app/api/projects/${encodeURIComponent(projectId)}/documents/email-preview`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(request),
      });
      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok || typeof data.fingerprint !== 'string') {
        serverError = `${t(typeof data.error === 'string' ? data.error : 'The email preview is unavailable.')} ${c('nothingSent')}`;
        return;
      }
      const shown = data as unknown as EmailPreviewData & { totalBytes?: number };
      previewFields = {
        projectId,
        to: shown.to.join(','),
        cc: shown.cc.join(','),
        subject,
        body,
        invoiceId: invoiceId || '',
        attachDocumentIds: idField(request.attachDocumentIds),
        sensitiveConfirmedDocumentIds: idField(request.sensitiveConfirmedDocumentIds),
      };
      preview = shown;
    } catch {
      serverError = `${t('The email preview is unavailable.')} ${c('nothingSent')}`;
    } finally {
      previewing = false;
    }
  }

  async function focusProblem(): Promise<void> {
    await tick();
    dialog?.querySelector<HTMLElement>(`#${ids.problem}`)?.focus();
  }

  function sent(answer: Record<string, unknown>, shown: EmailPreviewData): void {
    const deliveries = Array.isArray(answer.deliveries)
      ? (answer.deliveries as Array<{ recipient?: unknown; status?: unknown; reused?: unknown }>)
      : [];
    // Re-used requests (the same e-mail asked for earlier) are named apart, not as new sends.
    const fresh = deliveries.filter((delivery) => delivery.reused !== true);
    const reused = deliveries.filter((delivery) => delivery.reused === true);
    const addresses = deliveries.length
      ? (fresh.length ? fresh : reused).map((delivery) => String(delivery.recipient ?? ''))
      : [...shown.to, ...shown.cc];
    const allAccepted = fresh.length > 0 && fresh.every((delivery) => delivery.status === 'accepted');
    const fileNames = chosenDocuments.map((document) => document.filename);
    const already = fresh.length && reused.length
      ? ` ${c('doneAlready', { people: reused.map((delivery) => String(delivery.recipient ?? '')).join(', ') })}`
      : '';
    done = {
      message: `${c(allAccepted ? 'doneSent' : 'doneQueued', {
        what: sentWhat(locale, fileNames.length, invoice?.invoiceNumber ?? null),
        people: addresses.filter(Boolean).join(', '),
      })}${already}`,
      files: c('doneFiles', {
        names: [...(invoice ? [shown.attachments[0]?.filename ?? invoice.invoiceNumber] : []), ...fileNames].join(', '),
      }),
    };
    onsent?.([...selected]);
    preview = null;
  }

  onMount(() => {
    if (dialog && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    void load();
  });

  const problemText = (value: SendProblem): string =>
    value === 'noRecipient' || value === 'emailBad' || value === 'tooMany'
      ? contactsText(locale, value)
      : value === 'meterOver'
        ? c('meterOver', { limit: size(limits.maxBytes) })
        : value === 'tooManyFiles'
          ? c('tooManyFiles', { count: limits.maxCount })
          : c(value);
</script>

<dialog
  bind:this={dialog}
  class="document-send no-print"
  aria-labelledby={ids.title}
  data-document-send-dialog={projectId}
  onclose={() => onclose?.()}
>
  <div class="document-send__head">
    <h2 id={ids.title}>{c('title')}</h2>
    <button type="button" class="secondary-button" onclick={() => dialog?.close()}>{c('close')}</button>
  </div>
  {#if title}<p class="document-send__project">{title}{#if form?.clientName}{' '}· {form.clientName}{/if}</p>{/if}

  {#if done}
    <div class="document-send__done" role="status" data-document-send-done>
      <p>{done.message}</p>
      <p>{done.files}</p>
      <p>{c('separate')}</p>
    </div>
    <button type="button" class="primary-button" onclick={() => dialog?.close()}>{c('close')}</button>
  {:else if loading}
    <p role="status">{c('loading')}</p>
  {:else if loadError || !form}
    <p class="document-send__error" role="alert">{loadError || c('loadFailed')}</p>
    <button type="button" class="secondary-button" onclick={() => void load()}>{c('retry')}</button>
  {:else}
    <form onsubmit={review} novalidate data-document-send-form>
      <p class="document-send__help">{c('lead')}</p>

      <fieldset class="document-send__box">
        <legend>{c('recipients')}</legend>
        <p class="document-send__help">{c('recipientsHelp')}</p>
        {#each [{ box: 'to' as const, label: contactsText(locale, 'sendTo'), list: to, id: ids.to }, { box: 'cc' as const, label: contactsText(locale, 'cc'), list: cc, id: ids.cc }] as group (group.box)}
          <div class="document-send__field">
            <label for={group.id}>{group.label}</label>
            <div class="document-send__chips">
              {#each group.list as email (email)}
                <span class="document-send__chip" data-document-send-chip={group.box}>
                  <span>{nameFor(email)}{#if nameFor(email) !== email}<small>{email}</small>{/if}</span>
                  <button
                    type="button"
                    aria-label={contactsText(locale, 'remove', { name: nameFor(email) })}
                    onclick={() => toggleRecipient(group.box, email, false)}>×</button
                  >
                </span>
              {/each}
              {#if group.list.length < (form?.maxPerList ?? 5)}
                {#if group.box === 'to'}
                  <input
                    id={group.id}
                    type="email"
                    inputmode="email"
                    autocomplete="email"
                    placeholder={contactsText(locale, 'typeEmail')}
                    bind:value={typedTo}
                    onkeydown={(event) => onTypedKey(event, 'to')}
                    onblur={() => commitTyped('to')}
                    aria-invalid={problem === 'noRecipient' || problem === 'emailBad'}
                    data-document-send-input="to"
                  />
                {:else}
                  <input
                    id={group.id}
                    type="email"
                    inputmode="email"
                    autocomplete="email"
                    placeholder={contactsText(locale, 'typeEmail')}
                    bind:value={typedCc}
                    onkeydown={(event) => onTypedKey(event, 'cc')}
                    onblur={() => commitTyped('cc')}
                    data-document-send-input="cc"
                  />
                {/if}
              {/if}
            </div>
          </div>
        {/each}

        {#if teamHidden}<p class="document-send__help" data-document-send-team-hidden>{c('teamHiddenInvoice')}</p>{/if}
        {#if people.length}
          {#each people as section (section.group)}
            <div class="document-send__people" data-document-send-people={section.group}>
              <h3>{c(`group_${section.group}`)}</h3>
              <ul>
                {#each section.people as person (person.email)}
                  <li>
                    <span class="document-send__person">
                      <strong>{person.name || person.email}</strong>
                      <small>{[person.role, person.email].filter(Boolean).join(' · ')}</small>
                    </span>
                    <label class="document-send__tick">
                      <input
                        type="checkbox"
                        checked={to.some((email) => same(email, person.email))}
                        aria-label={`${contactsText(locale, 'sendTo')}: ${person.name || person.email}`}
                        onchange={(event) => toggleRecipient('to', person.email, event.currentTarget.checked)}
                      />
                      <span>{contactsText(locale, 'sendTo')}</span>
                    </label>
                    <label class="document-send__tick">
                      <input
                        type="checkbox"
                        checked={cc.some((email) => same(email, person.email))}
                        aria-label={`${contactsText(locale, 'cc')}: ${person.name || person.email}`}
                        onchange={(event) => toggleRecipient('cc', person.email, event.currentTarget.checked)}
                      />
                      <span>{contactsText(locale, 'cc')}</span>
                    </label>
                  </li>
                {/each}
              </ul>
            </div>
          {/each}
        {:else}
          <p class="document-send__help">{c('noPeople')}</p>
        {/if}
        {#if ownCopy}
          <label class="document-send__tick">
            <input type="checkbox" bind:checked={copyMe} onchange={touch} data-document-send-copy-me />
            <span>{contactsText(locale, 'copyMe')}</span>
          </label>
        {/if}
      </fieldset>

      <div class="document-send__field">
        <label for={ids.subject}>{c('subject')}</label>
        <input
          id={ids.subject}
          maxlength="200"
          bind:value={subject}
          oninput={() => {
            subjectEdited = true;
            touch();
          }}
          aria-invalid={problem === 'subjectBad'}
          data-document-send-subject
        />
      </div>
      <div class="document-send__field">
        <label for={ids.body}>{c('message')}</label>
        <textarea
          id={ids.body}
          rows="7"
          maxlength="5000"
          bind:value={body}
          oninput={() => {
            bodyEdited = true;
            touch();
          }}
          aria-invalid={problem === 'bodyBad'}
          data-document-send-body
        ></textarea>
      </div>

      <div class="document-send__field">
        <label for={ids.invoice}>{c('invoice')}</label>
        {#if form.invoices.length}
          <select
            id={ids.invoice}
            value={invoiceId}
            onchange={(event) => void chooseInvoice(event.currentTarget.value)}
            aria-describedby={`${ids.invoice}-help`}
            data-document-send-invoice
          >
            <option value="">{c('invoiceNone')}</option>
            {#each form.invoices as item (item.id)}
              <option value={item.id}
                >{item.invoiceNumber}{item.periodStart ? ` · ${item.periodStart}${item.periodEnd && item.periodEnd !== item.periodStart ? ` – ${item.periodEnd}` : ''}` : ''}</option
              >
            {/each}
          </select>
          <p id={`${ids.invoice}-help`} class="document-send__help">{c('invoiceHelp')}</p>
        {:else}
          <p class="document-send__help">{c('invoiceNoneAvailable')}</p>
        {/if}
      </div>

      <fieldset class="document-send__box" data-document-send-files>
        <legend>{c('files')}</legend>
        {#if leftOut.length}
          <p class="document-send__warn" data-document-send-left-out>
            {c('leftOut', {
              count: leftOut.length,
              names: leftOut.map((id) => byId.get(id)?.filename ?? c('block_unavailable')).join(', '),
            })}
          </p>
        {/if}
        {#if chosenDocuments.length}
          <ul class="document-send__files">
            {#each chosenDocuments as document (document.id)}
              {@render fileRow(document, true)}
            {/each}
          </ul>
        {:else}
          <p class="document-send__help">{c('filesNone')}</p>
        {/if}
        <div class="document-send__meter">
          <label for={ids.meter}>{c('meterLabel')}</label>
          <meter id={ids.meter} min="0" max={limits.maxBytes} value={Math.min(totalBytes, limits.maxBytes)}></meter>
          <span aria-live="polite" data-document-send-size class:document-send__over={over}
            >{c('meter', { used: size(totalBytes), limit: size(limits.maxBytes) })}{#if over}
              {' '}· {c('meterOver', { limit: size(limits.maxBytes) })}{/if}</span
          >
          {#if invoiceId}<small>{c('meterInvoice', { limit: size(limits.messageMaxBytes) })}</small>{/if}
        </div>
        {#if otherDocuments.length}
          <details class="document-send__more">
            <summary>{c('addMore', { count: otherDocuments.length })}</summary>
            {#each DOCUMENT_GROUPS as group (group)}
              {@const rows = otherDocuments.filter((document) => document.group === group)}
              {#if rows.length}
                <h3>{c(`group_${group}`)}</h3>
                <ul class="document-send__files">
                  {#each rows as document (document.id)}
                    {@render fileRow(document, false)}
                  {/each}
                </ul>
              {/if}
            {/each}
          </details>
        {/if}
      </fieldset>

      {#if problem}
        <p id={ids.problem} class="document-send__error" role="alert" tabindex="-1" data-document-send-problem={problem}>
          {problemText(problem)}
        </p>
      {/if}
      {#if serverError}
        <p class="document-send__error" role="alert" data-document-send-error>{serverError}</p>
      {/if}
      <div class="document-send__actions">
        <button type="submit" class="primary-button" disabled={previewing} data-document-send-review
          >{previewing ? c('reviewing') : c('review')}</button
        >
        <button type="button" class="secondary-button" onclick={() => dialog?.close()}>{t('Cancel')}</button>
      </div>
    </form>
  {/if}
</dialog>

{#snippet fileRow(document: SendableDocument, chosen: boolean)}
  {@const fileId = `${uid}-file-${document.id}`}
  <li class="document-send__file" data-document-send-file={document.id}>
    <label class="document-send__tick document-send__file-main">
      <input
        id={fileId}
        type="checkbox"
        checked={chosen}
        disabled={!chosen && (!document.selectable || selected.length >= limits.maxCount)}
        onchange={(event) => toggleDocument(document.id, event.currentTarget.checked)}
      />
      <span class="document-send__file-text">
        <strong>{document.filename}</strong>
        <small
          >{[size(document.byteLength), document.uploaderName, document.createdAt.slice(0, 10)]
            .filter(Boolean)
            .join(' · ')}{#if document.sensitive}
            {' '}· <span class="document-send__tag">{c('sensitive')}</span>{/if}{#if !document.selectable && document.block}
            {' '}· <span data-document-send-block={document.block}>{c(`block_${document.block}`)}</span>{/if}</small
        >
      </span>
    </label>
    {#if chosen && document.sensitive}
      <label class="document-send__tick document-send__sensitive">
        <input
          type="checkbox"
          checked={sensitiveOk.includes(document.id)}
          onchange={(event) => toggleSensitive(document.id, event.currentTarget.checked)}
          aria-invalid={problem === 'sensitiveMissing' && !sensitiveOk.includes(document.id)}
          data-document-send-sensitive-ok={document.id}
        />
        <span>{c('sensitiveTick')}</span>
      </label>
    {/if}
  </li>
{/snippet}

<EmailConfirmDialog
  {preview}
  action="?/emailProjectDocuments"
  fields={preview ? previewFields : {}}
  notes={preview ? [c('separate')] : []}
  {t}
  onclose={() => (preview = null)}
  onresult={(result) => {
    const shown = preview;
    if (result.type === 'success' && shown) sent(result.data ?? {}, shown);
    else if (result.type === 'failure') {
      const data = result.data ?? {};
      const message = typeof data.inlineMessage === 'string' ? data.inlineMessage : 'The email was not sent.';
      serverError = `${t(message)} ${c('nothingSent')}`;
    }
  }}
/>

<style>
  .document-send {
    width: min(44rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    overflow: auto;
    border: 1px solid var(--border, #d0d5dd);
    border-radius: 12px;
    padding: 1rem;
    background: var(--surface, #fff);
    color: inherit;
    box-sizing: border-box;
  }
  .document-send::backdrop {
    background: rgb(15 23 42 / 45%);
  }
  .document-send form {
    display: grid;
    gap: 0.9rem;
    min-width: 0;
  }
  .document-send p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .document-send__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .document-send__head h2 {
    margin: 0;
    font-size: 1.15rem;
  }
  .document-send__head button,
  .document-send__actions button,
  .document-send > button {
    min-height: 44px;
  }
  .document-send__project {
    margin: 0.25rem 0 0.75rem !important;
    font-weight: 600;
  }
  .document-send__help,
  .document-send small {
    color: var(--muted, #6b6a64);
    font-size: 0.9rem;
  }
  .document-send__box {
    display: grid;
    gap: 0.6rem;
    min-width: 0;
    margin: 0;
    padding: 0.75rem;
    border: 1px solid var(--line, #d8d6cf);
    border-radius: 0.6rem;
  }
  .document-send__box legend {
    font-weight: 600;
    padding: 0 0.25rem;
  }
  .document-send__field {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }
  .document-send__field > label {
    font-weight: 600;
  }
  .document-send__field input:not([type='checkbox']),
  .document-send__field textarea,
  .document-send__field select {
    width: 100%;
    min-height: 44px;
    box-sizing: border-box;
    font: inherit;
  }
  .document-send__chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    min-height: 2.75rem;
    padding: 0.25rem;
    border: 1px solid var(--line, #d8d6cf);
    border-radius: 0.6rem;
    min-width: 0;
  }
  .document-send__chips input {
    flex: 1 1 10rem;
    min-width: 0;
    border: 0;
    min-height: 2.25rem;
    font: inherit;
    background: transparent;
  }
  .document-send__chip {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    max-width: 100%;
    padding: 0.15rem 0.2rem 0.15rem 0.6rem;
    border-radius: 999px;
    background: var(--ja-surface-muted, #f1f0ec);
  }
  .document-send__chip > span {
    display: grid;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .document-send__chip button {
    min-width: 44px;
    min-height: 44px;
    border: 0;
    background: transparent;
    font-size: 1.1rem;
    cursor: pointer;
  }
  .document-send__people h3,
  .document-send__more h3 {
    margin: 0.4rem 0 0.2rem;
    font-size: 0.95rem;
  }
  .document-send__people ul,
  .document-send__files {
    display: grid;
    gap: 0.35rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .document-send__people li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.75rem;
    min-width: 0;
  }
  .document-send__person {
    display: grid;
    flex: 1 1 12rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .document-send__tick {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    min-height: 44px;
    cursor: pointer;
  }
  .document-send__tick input {
    width: 1.2rem;
    height: 1.2rem;
    margin: 0;
    flex: none;
  }
  .document-send__file {
    display: grid;
    gap: 0.1rem;
    padding: 0.35rem 0.5rem;
    border: 1px solid var(--line, #d8d6cf);
    border-radius: 0.5rem;
    min-width: 0;
  }
  .document-send__file-main {
    align-items: flex-start;
    padding-top: 0.6rem;
  }
  .document-send__file-text {
    display: grid;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .document-send__sensitive {
    padding-left: 1.65rem;
    font-weight: 600;
  }
  .document-send__tag {
    font-weight: 600;
    color: var(--warning, #9a5b00);
  }
  .document-send__meter {
    display: grid;
    gap: 0.25rem;
  }
  .document-send__meter meter {
    width: 100%;
    height: 0.75rem;
  }
  .document-send__over,
  .document-send__error {
    color: var(--danger, #b42318);
    font-weight: 600;
  }
  .document-send__warn {
    color: var(--warning, #9a5b00);
  }
  .document-send__more summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    cursor: pointer;
    font-weight: 600;
  }
  .document-send__done {
    display: grid;
    gap: 0.4rem;
    margin-bottom: 0.75rem;
    padding: 0.75rem;
    border-radius: 0.6rem;
    background: var(--success-surface, #ecfdf3);
  }
  .document-send__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
</style>
