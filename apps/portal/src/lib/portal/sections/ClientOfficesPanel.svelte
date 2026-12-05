<script lang="ts">
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { onDestroy } from 'svelte';
  import { clientOfficesText, type ClientOfficesCopyKey } from '$lib/portal/client-offices-copy';

  /**
   * Client page "Offices" (R3, plan 04 section 10.3): name, invoice address, tax id and main
   * contact per office. Offices are archived (with Undo), never deleted. Posts to the client
   * page actions, which re-check authorization and audit every change.
   */
  type Row = Record<string, unknown>;
  let {
    offices,
    contacts,
    canEdit,
    locale,
  }: { offices: Row[]; contacts: Row[]; canEdit: boolean; locale: string } = $props();

  const c = (key: ClientOfficesCopyKey, params: Record<string, string | number> = {}) =>
    clientOfficesText(locale, key, params);
  const text = (row: Row | undefined | null, key: string): string => {
    const value = row?.[key];
    return value === null || value === undefined ? '' : String(value);
  };
  const active = $derived(offices.filter((office) => !office.archived_at));
  const archived = $derived(offices.filter((office) => office.archived_at));
  let showArchived = $state(false);
  /** 'new' or the id of the office being edited. */
  let editing = $state<string | null>(null);
  let message = $state('');
  let failed = $state(false);
  let undoOfficeId = $state<string | null>(null);
  let undoTimer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(undoTimer));

  function offerUndo(officeId: string) {
    clearTimeout(undoTimer);
    undoOfficeId = officeId;
    undoTimer = setTimeout(() => (undoOfficeId = null), 10_000);
  }

  function result(successKey: ClientOfficesCopyKey, after?: () => void) {
    return () =>
      async ({ result }: { result: { type: string; data?: Record<string, unknown> } }) => {
        if (result.type === 'success') {
          failed = false;
          message = c(successKey);
          after?.();
          await invalidateAll();
        } else {
          failed = true;
          const detail = result.data?.message;
          message = typeof detail === 'string' && detail ? detail : c('failed');
        }
      };
  }
</script>

<section class="client-card" aria-labelledby="client-offices-title" data-client-offices>
  <div class="client-card__head">
    <h2 id="client-offices-title">{c('section')} · {active.length}</h2>
    {#if canEdit && editing !== 'new'}
      <button
        type="button"
        class="client-secondary"
        data-client-office-add
        onclick={() => {
          editing = 'new';
          message = '';
        }}>{c('add')}</button
      >
    {/if}
  </div>
  <p class="client-muted">{c('help')}</p>
  {#if message}
    <div class:client-interval__error={failed} role="status" data-client-office-message>
      {message}
      {#if undoOfficeId && !failed}
        <form
          method="POST"
          action="?/restoreClientOffice"
          class="client-office__inline"
          use:enhance={result('restored', () => (undoOfficeId = null))}
        >
          <input type="hidden" name="officeId" value={undoOfficeId} />
          <button type="submit" class="client-secondary" data-client-office-undo>{c('undo')}</button>
        </form>
      {/if}
    </div>
  {/if}

  {#snippet officeForm(office: Row | null)}
    <form
      method="POST"
      action="?/saveClientOffice"
      class="client-office__form"
      data-client-office-form={office ? text(office, 'id') : 'new'}
      use:enhance={result('saved', () => (editing = null))}
    >
      {#if office}
        <input type="hidden" name="officeId" value={text(office, 'id')} />
        <input type="hidden" name="expectedVersion" value={text(office, 'version')} />
      {/if}
      <label
        ><span>{c('name')}</span><input
          name="name"
          required
          maxlength="120"
          autocomplete="off"
          value={text(office, 'name')}
        /></label
      >
      <label
        ><span>{c('address')}</span><textarea name="billingAddress" required maxlength="2000" rows="3"
          >{text(office, 'billing_address')}</textarea
        ></label
      >
      <label
        ><span>{c('taxId')}</span><input
          name="taxId"
          maxlength="64"
          autocomplete="off"
          value={text(office, 'tax_id')}
        /></label
      >
      <label
        ><span>{c('mainContact')}</span><select
          name="defaultContactId"
          value={text(office, 'default_contact_id')}
        >
          <option value="">{c('noMainContact')}</option>
          {#each contacts as contact (text(contact, 'id'))}
            <option value={text(contact, 'id')}
              >{text(contact, 'name')}{text(contact, 'email') ? ` · ${text(contact, 'email')}` : ''}</option
            >
          {/each}
        </select></label
      >
      <div class="client-interval__actions">
        <button type="button" class="client-secondary" onclick={() => (editing = null)}
          >{c('cancel')}</button
        >
        <button type="submit" class="client-primary" data-client-office-save>{c('save')}</button>
      </div>
    </form>
  {/snippet}

  {#if editing === 'new'}
    {@render officeForm(null)}
  {/if}

  {#if active.length === 0 && editing !== 'new'}
    <p class="client-muted" data-client-offices-empty>{c('none')}</p>
  {:else}
    <ul class="client-list" data-client-office-list>
      {#each active as office (text(office, 'id'))}
        <li data-client-office={text(office, 'id')}>
          {#if editing === text(office, 'id')}
            {@render officeForm(office)}
          {:else}
            <strong>{text(office, 'name')}</strong>
            <span class="client-muted client-office__address">{text(office, 'billing_address')}</span>
            <span class="client-muted"
              >{[
                text(office, 'tax_id'),
                text(office, 'default_contact_name')
                  ? `${c('mainContact')}: ${text(office, 'default_contact_name')}`
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')}</span
            >
            {#if canEdit}
              <span class="client-office__actions">
                <button
                  type="button"
                  class="client-secondary"
                  onclick={() => {
                    editing = text(office, 'id');
                    message = '';
                  }}>{c('edit')}</button
                >
                <form
                  method="POST"
                  action="?/archiveClientOffice"
                  class="client-office__inline"
                  use:enhance={result('archived', () => offerUndo(text(office, 'id')))}
                >
                  <input type="hidden" name="officeId" value={text(office, 'id')} />
                  <button type="submit" class="client-secondary" data-client-office-archive
                    >{c('archive')}</button
                  >
                </form>
              </span>
            {/if}
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if archived.length}
    <button
      type="button"
      class="client-link-button"
      aria-expanded={showArchived}
      onclick={() => (showArchived = !showArchived)}
      >{showArchived ? c('hideArchived') : c('showArchived', { count: archived.length })}</button
    >
    {#if showArchived}
      <ul class="client-list" data-client-office-archived>
        {#each archived as office (text(office, 'id'))}
          <li>
            <strong>{text(office, 'name')}</strong>
            <span class="client-tags"><span>{c('archivedBadge')}</span></span>
            <span class="client-muted client-office__address">{text(office, 'billing_address')}</span>
            {#if canEdit}
              <form
                method="POST"
                action="?/restoreClientOffice"
                class="client-office__inline"
                use:enhance={result('restored')}
              >
                <input type="hidden" name="officeId" value={text(office, 'id')} />
                <button type="submit" class="client-secondary">{c('restore')}</button>
              </form>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</section>

<style>
  .client-office__form {
    display: grid;
    gap: 0.75rem;
    margin-block: 0.75rem;
  }
  .client-office__form label {
    display: grid;
    gap: 0.25rem;
  }
  .client-office__form input,
  .client-office__form textarea,
  .client-office__form select {
    width: 100%;
    min-height: 2.75rem;
    box-sizing: border-box;
  }
  .client-office__address {
    white-space: pre-line;
  }
  .client-office__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .client-office__inline {
    display: inline;
  }
  .client-link-button {
    background: none;
    border: 0;
    padding: 0.5rem 0;
    min-height: 2.75rem;
    color: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
</style>
