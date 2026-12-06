<script lang="ts">
  import { tick } from 'svelte';
  import { base } from '$app/paths';
  import { deserialize } from '$app/forms';
  import type { PortalLocale } from '$lib/portal-i18n';
  import type { InvoiceAssignmentTerms } from '$lib/server/billing-quick-invoice';
  import ClientPaysWorkerGetsSheet from './ClientPaysWorkerGetsSheet.svelte';
  import {
    emptyExtras,
    extrasFields,
    extrasText,
    type ExtrasValues,
  } from '../assignment-extras-copy';
  import { invoiceExtraDaysText, type InvoiceExtraDaysCopyKey } from '../invoice-extra-days-copy';

  let {
    projectId,
    locale,
    periodStart,
    disabled,
    onSaving,
    onSaved,
  }: {
    projectId: string;
    locale: PortalLocale;
    periodStart: string;
    disabled: boolean;
    onSaving: (value: boolean) => void;
    onSaved: () => Promise<void>;
  } = $props();
  const copy = (key: InvoiceExtraDaysCopyKey) => invoiceExtraDaysText(locale, key);
  let inventory = $state<InvoiceAssignmentTerms | null>(null);
  let selected = $state('');
  let panel: HTMLDetailsElement;
  let workerSelect = $state<HTMLSelectElement>();
  let pendingLoad: Promise<void> | null = null;
  let requestHint = $state('');
  let draft = $state<ExtrasValues>(emptyExtras());
  let loading = $state(false);
  let saving = $state(false);
  let problem = $state('');
  const member = $derived(inventory?.people.find((row) => row.id === selected));

  function choose(id: string, effectiveDate?: string) {
    selected = id;
    requestHint = '';
    problem = '';
    const person = inventory?.people.find((row) => row.id === id);
    if (!person) return;
    const saved = person.values ?? emptyExtras();
    const date = effectiveDate || periodStart || new Date().toISOString().slice(0, 10);
    draft = {
      ...saved,
      items: (saved.items ?? []).map((item) => ({ ...item, replaces: [...item.replaces] })),
      effectiveFrom:
        (!effectiveDate && !saved.version) || date < person.startsOn
          ? person.startsOn
          : person.endsOn && date > person.endsOn
            ? person.endsOn
            : date,
    };
  }
  async function loadInventory() {
    loading = true;
    problem = '';
    try {
      const query = new URLSearchParams({ projectId, inventory: 'assignmentTerms' });
      const response = await fetch(base + '/app/api/billing/quick-invoice?' + query);
      if (!response.ok) throw new Error();
      inventory = (await response.json()) as InvoiceAssignmentTerms;
      choose(inventory.people.length === 1 ? inventory.people[0]!.id : '');
    } catch {
      problem = copy('loadError');
    } finally {
      loading = false;
    }
  }
  async function load() {
    if (inventory) return;
    if (!pendingLoad) pendingLoad = loadInventory().finally(() => (pendingLoad = null));
    await pendingLoad;
  }

  export async function openForWorker(workerId: string, serviceDate: string): Promise<void> {
    if (saving || disabled) return;
    panel.open = true;
    panel.scrollIntoView({ block: 'nearest' });
    await load();
    if (!inventory) return;
    const matches = inventory.people.filter(
      (person) =>
        person.workerId === workerId &&
        person.startsOn <= serviceDate &&
        (!person.endsOn || person.endsOn >= serviceDate),
    );
    if (matches.length === 1) choose(matches[0]!.id, serviceDate);
    else {
      choose('');
      requestHint = copy('noDatedAssignment');
    }
    await tick();
    workerSelect?.focus();
  }
  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving || disabled || !member) return;
    const id = member.id;
    const effectiveDate = draft.effectiveFrom;
    saving = true;
    onSaving(true);
    problem = '';
    try {
      const body = new FormData();
      for (const [k, v] of Object.entries(extrasFields(draft))) body.set(k, v);
      body.set('assignmentId', id);
      const response = await fetch(
        base + '/app/projects/' + encodeURIComponent(projectId) + '?/setAssignmentExtras',
        {
          method: 'POST',
          body,
          headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
        },
      );
      const result = deserialize(await response.text());
      if (result.type !== 'success') {
        problem =
          result.type === 'failure' && typeof result.data?.extrasMessage === 'string'
            ? result.data.extrasMessage
            : copy('saveTermsFailed');
        return;
      }
      const updated = result.data?.extrasValues as ExtrasValues | undefined;
      if (updated && inventory) {
        inventory = {
          ...inventory,
          people: inventory.people.map((row) =>
            row.id === id ? { ...row, values: updated } : row,
          ),
        } as InvoiceAssignmentTerms;
        choose(id, effectiveDate);
      }
      try {
        await onSaved();
      } catch {
        problem = copy('savedRefreshFailed');
      }
    } catch {
      problem = copy('saveTermsFailed');
    } finally {
      saving = false;
      onSaving(false);
    }
  }
</script>

<details
  bind:this={panel}
  class="assignment-rates"
  data-invoice-assignment-extras
  ontoggle={(event) => {
    if (event.currentTarget.open) void load();
  }}
>
  <summary
    ><span>{copy('changeTerms')}</span><span class="chevron" aria-hidden="true"></span></summary
  >
  <div class="editor-body">
    {#if inventory}<p class="project" data-extra-rate-project>
        {inventory.projectNumber} · {inventory.projectName}
      </p>{/if}
    <p class="scope">{copy('scopeTerms')}</p>
    {#if loading}<p role="status">{copy('loadingTerms')}</p>{/if}
    {#if inventory?.people.length}
      <form onsubmit={save}>
        <fieldset disabled={disabled || saving}>
          <label class="worker"
            >{copy('rateWorker')}
            <select
              bind:this={workerSelect}
              data-extra-rate-worker
              value={selected}
              onchange={(event) => choose(event.currentTarget.value)}
            >
              <option value="" disabled>{copy('chooseAssignment')}</option>
              {#each inventory.people as person (person.id)}<option value={person.id}
                  >{person.name} · {person.startsOn}{person.endsOn
                    ? ' – ' + person.endsOn
                    : ''}</option
                >{/each}
            </select>
          </label>
          {#if requestHint}<p role="status">{requestHint}</p>{/if}
          {#if member}
            {#key member.id}
              <ClientPaysWorkerGetsSheet
                bind:values={draft}
                currency={inventory.currency}
                workerCurrency={draft.workerCurrency ?? inventory.currency}
                {locale}
                idPrefix={'invoice-terms-' + member.id}
                showEffectiveFrom
                showExpenses={false}
                showHours={false}
                minDate={member.startsOn}
                maxDate={member.endsOn ?? ''}
                clientDisabledNote={member.billable ? '' : copy('noCharge')}
              />
            {/key}
            <button type="submit" class="primary-button" data-save-invoice-assignment-extras
              >{saving ? extrasText(locale, 'saving') : copy('saveRates')}</button
            >
          {/if}
        </fieldset>
      </form>
    {:else if inventory}<p>{copy('noEditableAssignments')}</p>{/if}
    {#if problem}<p role="alert">{problem}</p>
      {#if !inventory}<button type="button" onclick={load}>{copy('load')}</button>{/if}{/if}
  </div>
</details>

<style>
  .assignment-rates {
    border: 1px solid var(--project-line, #bbc5d1);
    border-radius: 0.55rem;
    background: var(--project-surface, white);
    margin-block: 0.75rem;
  }
  summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    min-height: 44px;
    padding: 0.6rem 0.9rem;
    list-style: none;
    cursor: pointer;
    font-weight: 650;
    color: var(--project-ink, #20354a);
    border-radius: inherit;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  summary:hover,
  details[open] > summary {
    background: var(--project-tint, #edf3f7);
  }
  summary:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 2px;
  }
  .chevron {
    flex: none;
    width: 0.6rem;
    height: 0.6rem;
    margin-inline-end: 0.25rem;
    border-right: 2px solid currentColor;
    border-bottom: 2px solid currentColor;
    transform: translateY(-2px) rotate(45deg);
  }
  details[open] .chevron {
    transform: translateY(2px) rotate(225deg);
  }
  .editor-body {
    padding: 0.9rem;
    border-top: 1px solid var(--project-line, #bbc5d1);
  }
  .project {
    font-weight: 650;
    margin: 0 0 0.4rem;
    overflow-wrap: anywhere;
  }
  .scope {
    margin: 0 0 0.8rem;
  }
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
    min-width: 0;
  }
  .worker {
    display: grid;
    gap: 0.3rem;
    margin-bottom: 0.85rem;
    font-weight: 600;
  }
  .worker select {
    width: 100%;
    max-width: 34rem;
    min-width: 0;
    min-height: 44px;
  }
  button[type='submit'] {
    margin-top: 0.75rem;
    min-height: 44px;
  }
</style>
