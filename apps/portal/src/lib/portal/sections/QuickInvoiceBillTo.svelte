<script lang="ts" module>
  /** What New invoice receives from the server (see quick-invoice-bill-to.ts). */
  export type BillToOptions = {
    clientName: string;
    projectOfficeId: string | null;
    offices: Array<{ id: string; name: string; address: string; archived: boolean }>;
    contacts: Array<{ id: string; name: string; email: string; officeId: string | null }>;
    defaults: Record<string, { officeName: string | null; address: string | null; to: string[]; names: string[] }>;
  };
  /** 'project' = follow the project; '' = no office (client address); otherwise an office id. */
  export type OfficeChoice = string;
  /** null = the default recipients; a list (possibly empty) = these people for this invoice only. */
  export type RecipientChoice = { to: string[]; cc: string[] } | null;
</script>

<script lang="ts">
  import { contactsText } from '$lib/portal/client-contacts-copy';
  import { contactsText } from '$lib/portal/client-contacts-copy';
  import { clientOfficesText, billToLine, type ClientOfficesCopyKey } from '$lib/portal/client-offices-copy';

  /**
   * "Bill to: KHS · Middle East · Clarissa" with "Change" (R3, plan 04 section 10.3).
   * The office and the recipients are this invoice's own choice; nothing is sent from here.
   */
  let {
    options,
    locale,
    disabled = false,
    officeChoice = $bindable('project'),
    recipientChoice = $bindable(null),
    onAddContact,
  }: {
    options: BillToOptions;
    locale: import('$lib/portal-i18n').PortalLocale;
    disabled?: boolean;
    officeChoice?: OfficeChoice;
    recipientChoice?: RecipientChoice;
    /** Saves a real client contact (audited) and resolves with its e-mail, or null on failure. */
    onAddContact: (input: { name: string; email: string; officeId: string | null }) => Promise<string | null>;
  } = $props();

  const c = (key: ClientOfficesCopyKey, params: Record<string, string | number> = {}) =>
    clientOfficesText(locale, key, params);
  let open = $state(false);
  let adding = $state(false);
  let newName = $state('');
  let newEmail = $state('');
  let addError = $state('');
  let busy = $state(false);

  const resolved = $derived(options.defaults[officeChoice] ?? options.defaults.project);
  const chosenOfficeId = $derived(
    officeChoice === 'project' ? options.projectOfficeId : officeChoice || null,
  );
  const recipients = $derived(recipientChoice ?? { to: resolved?.to ?? [], cc: [] });
  const recipientNames = $derived(
    recipientChoice === null
      ? (resolved?.names ?? [])
      : [...recipientChoice.to, ...recipientChoice.cc].map(
          (email) => options.contacts.find((contact) => contact.email === email)?.name ?? email,
        ),
  );
  const archivedChosen = $derived(
    options.offices.some((office) => office.id === chosenOfficeId && office.archived),
  );
  const projectOfficeName = $derived(
    options.offices.find((office) => office.id === options.projectOfficeId)?.name ?? '',
  );
  // The chosen office's people first, then the others.
  const sortedContacts = $derived(
    [...options.contacts].sort(
      (a, b) =>
        Number(b.officeId === chosenOfficeId) - Number(a.officeId === chosenOfficeId) ||
        a.name.localeCompare(b.name),
    ),
  );
  const line = $derived(
    billToLine([
      options.clientName,
      resolved?.officeName,
      recipientNames.length
        ? recipientNames.length > 2
          ? `${recipientNames.slice(0, 2).join(', ')} +${recipientNames.length - 2}`
          : recipientNames.join(', ')
        : c('sendToNobodyLine'),
    ]),
  );

  const recipientBoxes = ['to', 'cc'] as const;
  const displayedEmails = $derived([...new Set([
    ...sortedContacts.map((contact) => contact.email), ...recipients.to, ...recipients.cc,
  ])]);
  function toggle(box: 'to' | 'cc', email: string, checked: boolean) {
    const other = box === 'to' ? 'cc' : 'to';
    const current = recipients[box];
    if (checked && current.length >= 5) return;
    recipientChoice = {
      ...recipients,
      [box]: checked ? [...new Set([...current, email])] : current.filter((item) => item !== email),
      [other]: checked ? recipients[other].filter((item) => item !== email) : recipients[other],
    };
  }

  async function addContact() {
    addError = '';
    if (newName.trim().length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(newEmail.trim())) {
      addError = c('failed');
      return;
    }
    busy = true;
    try {
      const email = await onAddContact({
        name: newName.trim(),
        email: newEmail.trim(),
        officeId: chosenOfficeId,
      });
      if (!email) {
        addError = c('failed');
        return;
      }
      toggle('to', email.toLowerCase(), true);
      newName = '';
      newEmail = '';
      adding = false;
    } finally {
      busy = false;
    }
  }
</script>

<fieldset class="quick-invoice__expchoice bill-to" data-quick-invoice-bill-to {disabled}>
  <legend>{c('billTo')}</legend>
  <p class="bill-to__line">
    <strong data-quick-invoice-bill-to-line>{line}</strong>
    <button
      type="button"
      class="secondary-button bill-to__change"
      aria-expanded={open}
      data-quick-invoice-bill-to-change
      onclick={() => (open = !open)}>{c('change')}</button
    >
  </p>
  {#if resolved?.address}
    <p class="quick-invoice__muted bill-to__address">{resolved.address}</p>
  {/if}
  {#if archivedChosen}
    <p class="quick-invoice__amber">{c('archivedOfficeWarning')}</p>
  {/if}
  {#if open}
    <div class="bill-to__editor">
      {#if options.offices.length}
        <label
          ><span>{c('projectField')}</span><select bind:value={officeChoice} data-quick-invoice-office>
            {#if options.projectOfficeId}
              <option value="project">{c('officeOfProject', { name: projectOfficeName })}</option>
            {:else}
              <option value="project">{c('projectNone')}</option>
            {/if}
            {#each options.offices as office (office.id)}
              {#if office.id !== options.projectOfficeId}
                <option value={office.id}>{office.name}</option>
              {/if}
            {/each}
            {#if options.projectOfficeId}
              <option value="">{c('projectNone')}</option>
            {/if}
          </select></label
        >
      {/if}
      <fieldset class="bill-to__recipients">
        <legend>{c('sendTo')}</legend>
        <label class="bill-to__option"
          ><input
            type="radio"
            name="bill-to-recipients"
            checked={recipientChoice === null}
            onchange={() => (recipientChoice = null)}
          /><span
            >{c('sendToDefault', {
              names: (resolved?.names ?? []).join(', ') || c('sendToNobodyLine'),
            })}</span
          ></label
        >
        <label class="bill-to__option"
          ><input
            type="radio"
            name="bill-to-recipients"
            checked={recipientChoice !== null && !recipientChoice.to.length && !recipientChoice.cc.length}
            onchange={() => (recipientChoice = { to: [], cc: [] })}
            data-quick-invoice-recipients-none
          /><span>{c('sendToNobody')}</span></label
        >
        {#each recipientBoxes as box (box)}
          <fieldset class="bill-to__recipients">
            <legend>{contactsText(locale, box === 'to' ? 'sendTo' : 'cc')}</legend>
            {#each displayedEmails as email (email)}
              {@const contact = sortedContacts.find((person) => person.email === email)}
              <label class="bill-to__option">
                <input type="checkbox" checked={recipients[box].includes(email)}
                  disabled={!recipients[box].includes(email) && recipients[box].length >= 5}
                  onchange={(event) => toggle(box, email, event.currentTarget.checked)}
                  data-quick-invoice-recipient={box === 'to' ? email : undefined}
                  data-quick-invoice-cc={box === 'cc' ? email : undefined} />
                <span>{contact ? contact.name + ' · ' : ''}{email}</span>
              </label>
            {/each}
          </fieldset>
        {/each}
        {#if adding}
          <div class="bill-to__add">
            <label
              ><span>{c('recipientName')}</span><input bind:value={newName} maxlength="160" autocomplete="name" /></label
            >
            <label
              ><span>{c('recipientEmail')}</span><input
                bind:value={newEmail}
                type="email"
                maxlength="254"
                autocomplete="email"
              /></label
            >
            {#if addError}<p class="quick-invoice__amber" role="alert">{addError}</p>{/if}
            <div class="bill-to__actions">
              <button type="button" class="secondary-button" onclick={() => (adding = false)}
                >{c('cancel')}</button
              >
              <button type="button" class="primary-button" disabled={busy} onclick={addContact}
                >{c('addRecipient')}</button
              >
            </div>
          </div>
        {:else}
          <button type="button" class="secondary-button" onclick={() => (adding = true)}
            >{c('addRecipient')}</button
          >
        {/if}
      </fieldset>
      <p class="quick-invoice__muted">{c('frozenNote')} {c('noEmailSent')}</p>
    </div>
  {/if}
</fieldset>

<style>
  .bill-to__line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1rem;
    margin: 0;
  }
  .bill-to__change {
    min-height: 2.75rem;
  }
  .bill-to__address {
    white-space: pre-line;
    margin: 0.25rem 0 0;
  }
  .bill-to__editor {
    display: grid;
    gap: 0.75rem;
    margin-top: 0.75rem;
  }
  .bill-to__editor label {
    display: grid;
    gap: 0.25rem;
  }
  .bill-to__editor select,
  .bill-to__editor input:not([type='checkbox']):not([type='radio']) {
    min-height: 2.75rem;
    width: 100%;
    box-sizing: border-box;
  }
  .bill-to__recipients {
    display: grid;
    gap: 0.4rem;
    border: 0;
    padding: 0;
    margin: 0;
  }
  .bill-to__editor .bill-to__option {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    min-height: 2.75rem;
    overflow-wrap: anywhere;
  }
  .bill-to__add {
    display: grid;
    gap: 0.5rem;
  }
  .bill-to__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
</style>
