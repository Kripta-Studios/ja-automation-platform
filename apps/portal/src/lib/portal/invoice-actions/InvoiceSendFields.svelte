<script lang="ts">
  import { base } from '$app/paths';
  import { onMount, type Snippet } from 'svelte';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { contactsText, type ClientContactsCopyKey } from '../client-contacts-copy';
  import { invoiceActionsText } from '../invoice-actions-copy';
  import {
    MAX_RECIPIENTS_PER_BOX,
    addRecipient,
    emailLooksValid,
    removeRecipient,
    sendFormProblem,
    type ContactOption,
  } from './invoice-actions-logic';

  /**
   * Fields of the send form (plan 04 section 9.3), inside the parent `<form>` of
   * InvoiceSendForm: "Send to" and "Copy to (CC)" chips, prefilled; the client's active
   * contacts to tick; "Add contact" inline (POST /app/api/invoices/[id]/contacts, the
   * existing audited create path); "Send me a copy". On submit it only checks the lists; the
   * parent then opens the confirmation dialog. Pressing "Send" here never sends anything.
   * Each address gets its own e-mail (CC addresses are separate deliveries).
   */
  let {
    invoiceId,
    locale,
    contacts = [],
    prefill = { to: [], cc: [] },
    clientId = '',
    myEmail = '',
    pdfReady = true,
    canAddContact = false,
    idPrefix = 'invoice-send',
    sending = false,
    failure = '',
    notice = '',
    extra,
  }: {
    invoiceId: string;
    locale: PortalLocale;
    contacts?: ContactOption[];
    prefill?: { to: string[]; cc: string[] };
    clientId?: string;
    myEmail?: string;
    pdfReady?: boolean;
    canAddContact?: boolean;
    idPrefix?: string;
    sending?: boolean;
    failure?: string;
    notice?: string;
    /** More fields before the problems and "Send" (e.g. the project files picker). */
    extra?: Snippet;
  } = $props();

  const t = (key: ClientContactsCopyKey, params: Record<string, string | number> = {}) =>
    contactsText(locale, key, params);

  let to = $state<string[]>([]);
  let cc = $state<string[]>([]);
  let edited = $state(false);
  $effect(() => {
    if (edited) return;
    to = [...prefill.to];
    cc = [...prefill.cc];
  });
  let typedTo = $state('');
  let typedCc = $state('');
  let copyMe = $state(false);
  let problem = $state<ClientContactsCopyKey | null>(null);
  let root = $state<HTMLDivElement>();
  let added = $state<ContactOption[]>([]);
  let addOpen = $state(false);
  let newName = $state('');
  let newEmail = $state('');
  let newRole = $state('');
  let addBusy = $state(false);
  let addFailure = $state('');
  let addNotice = $state('');
  let addNameInput = $state<HTMLInputElement>();

  const allContacts = $derived([
    ...contacts,
    ...added.filter((item) => !contacts.some((contact) => same(contact.email, item.email))),
  ]);
  const ccWithMe = $derived(
    copyMe && myEmail && emailLooksValid(myEmail) ? addRecipient(cc, myEmail) : cc,
  );
  const ids = $derived({
    to: `${idPrefix}-to-${invoiceId}`,
    cc: `${idPrefix}-cc-${invoiceId}`,
    help: `${idPrefix}-help-${invoiceId}`,
    problem: `${idPrefix}-problem-${invoiceId}`,
    add: `${idPrefix}-add-${invoiceId}`,
    ccHelp: `${idPrefix}-cc-help-${invoiceId}`,
  });

  function same(a: string, b: string): boolean {
    return a.trim().toLowerCase() === b.trim().toLowerCase();
  }
  function nameFor(email: string): string {
    return allContacts.find((contact) => same(contact.email, email))?.name || email;
  }
  function touch(): void {
    edited = true;
    problem = null;
  }
  function toggle(box: 'to' | 'cc', email: string, checked: boolean): void {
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
    touch();
    if (box === 'to') {
      to = addRecipient(to, value);
      typedTo = '';
    } else {
      cc = addRecipient(cc, value);
      typedCc = '';
    }
    return true;
  }
  function addOnEnter(event: KeyboardEvent): void {
    if (event.key === 'Enter') void addContact(event);
  }
  function onTypedKey(event: KeyboardEvent, box: 'to' | 'cc'): void {
    if (event.key === 'Enter' || event.key === ',' || event.key === ';') {
      event.preventDefault();
      commitTyped(box);
    } else if (event.key === 'Backspace' && !(box === 'to' ? typedTo : typedCc)) {
      const list = box === 'to' ? to : cc;
      if (list.length) {
        touch();
        if (box === 'to') to = list.slice(0, -1);
        else cc = list.slice(0, -1);
      }
    }
  }

  async function addContact(event: Event): Promise<void> {
    event.preventDefault();
    if (addBusy) return;
    addFailure = '';
    addNotice = '';
    if (newName.trim().length < 2 || !emailLooksValid(newEmail)) {
      addFailure = t('contactNotSaved');
      return;
    }
    addBusy = true;
    try {
      const response = await fetch(`${base}/app/api/invoices/${encodeURIComponent(invoiceId)}/contacts`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          name: newName.trim(),
          email: newEmail.trim(),
          ...(newRole.trim() ? { role: newRole.trim() } : {}),
        }),
      });
      const answer = (await response.json().catch(() => null)) as { contact?: Record<string, unknown> } | null;
      if (!response.ok || !answer?.contact) {
        addFailure = t('contactNotSaved');
        return;
      }
      const saved = answer.contact;
      const email = typeof saved.email === 'string' && saved.email ? saved.email : newEmail.trim();
      added = [
        ...added,
        {
          id: typeof saved.id === 'string' && saved.id ? saved.id : `new:${email}`,
          name: typeof saved.name === 'string' ? saved.name : newName.trim(),
          email,
          role: typeof saved.role === 'string' ? saved.role : newRole.trim(),
          isBilling: false,
          isPrimary: false,
        },
      ];
      touch();
      to = addRecipient(to, email);
      addNotice = t('contactSaved');
      newName = '';
      newEmail = '';
      newRole = '';
      addOpen = false;
    } catch {
      addFailure = t('contactNotSaved');
    } finally {
      addBusy = false;
    }
  }

  /** The lists as they will be sent: CC without the "Send to" addresses, plus "me" if ticked. */
  export function recipients(): { to: string[]; cc: string[] } {
    return { to: [...to], cc: ccWithMe.filter((email) => !to.some((item) => same(item, email))) };
  }

  onMount(() => {
    const form = root?.closest('form');
    if (!form) return;
    // Capture phase: runs before the parent's own submit handlers (recovery, enhance, fetch).
    const onSubmit = (event: SubmitEvent) => {
      if (!commitTyped('to') || !commitTyped('cc')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      const lists = recipients();
      const found = sendFormProblem(lists.to, lists.cc);
      if (found) {
        problem = found;
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    form.addEventListener('submit', onSubmit, { capture: true });
    return () => form.removeEventListener('submit', onSubmit, { capture: true });
  });
</script>

<div class="invoice-send-form" bind:this={root} data-invoice-send-form={invoiceId}>
  <p id={ids.help} class="invoice-send-form__help">{t('sendToHelp')}</p>
  {#each [{ box: 'to' as const, label: t('sendTo'), list: to, id: ids.to }, { box: 'cc' as const, label: t('cc'), list: cc, id: ids.cc }] as group (group.box)}
    <div class="invoice-send-form__group" role="group" aria-labelledby={`${group.id}-label`}>
      <label id={`${group.id}-label`} for={group.id} class="invoice-send-form__label">{group.label}</label>
      {#if group.box === 'cc'}
        <p id={ids.ccHelp} class="invoice-send-form__help" data-invoice-send-cc-help>{invoiceActionsText(locale, 'ccHelp')}</p>
      {/if}
      <div class="invoice-send-form__chips">
        {#each group.list as email (email)}
          <span class="invoice-send-form__chip" data-invoice-send-chip={group.box}>
            <span>{nameFor(email)}{#if nameFor(email) !== email}<small>{email}</small>{/if}</span>
            <button
              type="button"
              aria-label={t('remove', { name: nameFor(email) })}
              onclick={() => toggle(group.box, email, false)}>×</button
            >
          </span>
        {/each}
        {#if group.list.length < MAX_RECIPIENTS_PER_BOX}
          {#if group.box === 'to'}
            <input
              id={group.id}
              type="email"
              inputmode="email"
              autocomplete="email"
              placeholder={t('typeEmail')}
              bind:value={typedTo}
              onkeydown={(event) => onTypedKey(event, 'to')}
              onblur={() => commitTyped('to')}
              aria-describedby={problem ? `${ids.help} ${ids.problem}` : ids.help}
              aria-invalid={problem === 'noRecipient' || problem === 'emailBad'}
              data-invoice-send-input="to"
            />
          {:else}
            <input
              id={group.id}
              type="email"
              inputmode="email"
              autocomplete="email"
              placeholder={t('typeEmail')}
              bind:value={typedCc}
              onkeydown={(event) => onTypedKey(event, 'cc')}
              onblur={() => commitTyped('cc')}
              aria-describedby={ids.ccHelp}
              data-invoice-send-input="cc"
            />
          {/if}
        {/if}
      </div>
    </div>
  {/each}

  {#if allContacts.length}
    <ul class="invoice-send-form__contacts" data-invoice-send-contacts>
      {#each allContacts as contact (contact.id)}
        <li>
          <span class="invoice-send-form__contact">
            <strong>{contact.name || contact.email}</strong>
            <small>{[contact.role, contact.email].filter(Boolean).join(' · ')}</small>
          </span>
          <label class="invoice-send-form__tick">
            <input
              type="checkbox"
              checked={to.some((email) => same(email, contact.email))}
              onchange={(event) => toggle('to', contact.email, event.currentTarget.checked)}
            />
            <span>{t('sendTo')}</span>
          </label>
          <label class="invoice-send-form__tick">
            <input
              type="checkbox"
              checked={cc.some((email) => same(email, contact.email))}
              onchange={(event) => toggle('cc', contact.email, event.currentTarget.checked)}
            />
            <span>{t('cc')}</span>
          </label>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="invoice-send-form__help">{t('contactsEmpty')}</p>
  {/if}

  {#if canAddContact && clientId}
    <div class="invoice-send-form__add">
      <button
        type="button"
        class="secondary-button"
        aria-expanded={addOpen}
        aria-controls={ids.add}
        onclick={async () => {
          addOpen = !addOpen;
          if (addOpen) {
            await Promise.resolve();
            addNameInput?.focus();
          }
        }}
        data-invoice-send-add-contact>{t('addContact')}</button
      >
      {#if addOpen}
        <div id={ids.add} class="invoice-send-form__add-fields" role="group" aria-label={t('addContact')}>
          <label
            ><span>{t('fieldName')}</span><input
              bind:this={addNameInput}
              bind:value={newName}
              autocomplete="name" onkeydown={addOnEnter}
              maxlength="160"
              required
            /></label
          >
          <label
            ><span>{t('fieldEmail')}</span><input
              type="email"
              inputmode="email"
              autocomplete="email"
              bind:value={newEmail} onkeydown={addOnEnter}
              maxlength="254"
              required
            /></label
          >
          <label
            ><span>{t('fieldRole')}</span><input bind:value={newRole} autocomplete="organization-title" onkeydown={addOnEnter} maxlength="120" /></label
          >
          <div class="invoice-send-form__add-actions">
            <button type="button" class="primary-button" disabled={addBusy} onclick={addContact}
              >{t('saveContact')}</button
            >
            <button type="button" class="secondary-button" onclick={() => (addOpen = false)}>{t('close')}</button>
          </div>
        </div>
      {/if}
      {#if addFailure}<p class="invoice-send-form__error" role="alert">{addFailure}</p>{/if}
      {#if addNotice}<p class="invoice-send-form__notice" role="status">{addNotice}</p>{/if}
    </div>
  {/if}

  {#if myEmail}
    <label class="invoice-send-form__tick invoice-send-form__copy-me">
      <input type="checkbox" bind:checked={copyMe} onchange={touch} data-invoice-send-copy-me />
      <span>{t('copyMe')}</span>
    </label>
  {/if}
  {@render extra?.()}

  {#if problem}
    <div id={ids.problem} class="invoice-send-form__error" role="alert" data-invoice-send-problem={problem}>
      <p>{t(problem)}</p>
      {#if problem === 'noRecipient' && canAddContact && clientId}
        <button type="button" class="secondary-button" onclick={() => (addOpen = true)}>{t('noRecipientFix')}</button>
      {/if}
    </div>
  {/if}
  {#if !pdfReady}<p class="invoice-send-form__help" role="status">{t('pdfWaiting')}</p>{/if}
  {#if failure}<p class="invoice-send-form__error" role="alert">{failure}</p>{/if}
  {#if notice}<p class="invoice-send-form__notice" role="status" data-invoice-send-done>{notice}</p>{/if}
  <button type="submit" class="primary-button invoice-send-form__submit" disabled={sending || !pdfReady} data-invoice-send
    >{sending ? t('sending') : t('send')}</button
  >
</div>

<style>
  .invoice-send-form {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }
  .invoice-send-form p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .invoice-send-form__help {
    color: var(--muted, #6b6a64);
    font-size: 0.9rem;
  }
  .invoice-send-form__group {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }
  .invoice-send-form__label {
    font-weight: 600;
  }
  .invoice-send-form__chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    min-height: 2.75rem;
    padding: 0.25rem;
    border: 1px solid var(--line, #d8d6cf);
    border-radius: 0.6rem;
    background: var(--ja-surface, #fff);
  }
  .invoice-send-form__chips:focus-within {
    outline: 2px solid var(--ja-focus, #2563eb);
    outline-offset: 1px;
  }
  .invoice-send-form__chips input {
    flex: 1 1 12rem;
    min-width: 0;
    min-height: 2.5rem;
    border: 0;
    background: transparent;
    font: inherit;
    color: inherit;
  }
  .invoice-send-form__chips input:focus {
    outline: none;
  }
  .invoice-send-form__chip {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    max-width: 100%;
    padding: 0 0 0 0.6rem;
    border-radius: 999px;
    background: var(--ja-accent-soft, #eef2ff);
    overflow-wrap: anywhere;
  }
  .invoice-send-form__chip > span {
    display: grid;
    min-width: 0;
    line-height: 1.2;
  }
  .invoice-send-form__chip small,
  .invoice-send-form__contact small {
    color: var(--muted, #6b6a64);
    overflow-wrap: anywhere;
  }
  .invoice-send-form__chip button {
    min-width: 2.75rem;
    min-height: 2.75rem;
    border: 0;
    border-radius: 999px;
    background: transparent;
    font-size: 1.1rem;
    cursor: pointer;
    color: inherit;
  }
  .invoice-send-form__chip button:focus-visible,
  .invoice-send-form__tick input:focus-visible {
    outline: 2px solid var(--ja-focus, #2563eb);
    outline-offset: 2px;
  }
  .invoice-send-form__contacts {
    display: grid;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .invoice-send-form__contacts li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 0.5rem;
    padding: 0.25rem 0;
    border-bottom: 1px solid var(--line, #eeece6);
  }
  .invoice-send-form__contact {
    display: grid;
    min-width: 0;
  }
  .invoice-send-form__tick {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 2.75rem;
    cursor: pointer;
  }
  .invoice-send-form__tick input {
    width: 1.25rem;
    height: 1.25rem;
    flex: none;
  }
  .invoice-send-form__add {
    display: grid;
    gap: 0.5rem;
    justify-items: start;
  }
  .invoice-send-form__add > button,
  .invoice-send-form__add-actions button,
  .invoice-send-form__error button,
  .invoice-send-form__submit {
    min-height: 2.75rem;
  }
  .invoice-send-form__add-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
    gap: 0.5rem;
    width: 100%;
  }
  .invoice-send-form__add-fields label {
    display: grid;
    gap: 0.25rem;
  }
  .invoice-send-form__add-fields input {
    min-height: 2.75rem;
    width: 100%;
    box-sizing: border-box;
    font: inherit;
  }
  .invoice-send-form__add-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: end;
  }
  .invoice-send-form__error {
    display: grid;
    gap: 0.4rem;
    justify-items: start;
    color: var(--ja-danger, #a1261b);
  }
  .invoice-send-form__notice {
    font-weight: 600;
  }
  .invoice-send-form__submit {
    justify-self: start;
  }
  @media (max-width: 420px) {
    .invoice-send-form__contacts li {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .invoice-send-form__contact {
      grid-column: 1 / -1;
    }
    .invoice-send-form__submit {
      justify-self: stretch;
    }
  }
</style>
