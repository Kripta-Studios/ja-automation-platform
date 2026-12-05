<script lang="ts">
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
  let draft = $state<ExtrasValues>(emptyExtras());
  let loading = $state(false);
  let saving = $state(false);
  let problem = $state('');
  const member = $derived(inventory?.people.find((row) => row.id === selected));

  function choose(id: string) {
    selected = id;
    const person = inventory?.people.find((row) => row.id === id);
    if (!person) return;
    const saved = person.values ?? emptyExtras();
    const date = periodStart || new Date().toISOString().slice(0, 10);
    draft = {
      ...saved,
      items: (saved.items ?? []).map((item) => ({ ...item, replaces: [...item.replaces] })),
      effectiveFrom:
        !saved.version || date < person.startsOn
          ? person.startsOn
          : person.endsOn && date > person.endsOn
            ? person.endsOn
            : date,
    };
    problem = '';
  }
  async function load() {
    if (inventory || loading) return;
    loading = true;
    problem = '';
    try {
      const query = new URLSearchParams({ projectId, inventory: 'assignmentTerms' });
      const response = await fetch(base + '/app/api/billing/quick-invoice?' + query);
      if (!response.ok) throw new Error();
      inventory = (await response.json()) as InvoiceAssignmentTerms;
      choose(inventory.people[0]?.id ?? '');
    } catch {
      problem = copy('loadError');
    } finally {
      loading = false;
    }
  }
  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving || disabled || !member) return;
    const id = member.id;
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
        choose(id);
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
  data-invoice-assignment-extras
  ontoggle={(event) => {
    if (event.currentTarget.open) void load();
  }}
>
  <summary>{copy('changeTerms')}</summary>
  <p>{copy('scopeTerms')}</p>
  {#if inventory?.people.length}
    <form onsubmit={save}>
      <fieldset disabled={disabled || saving}>
        <label
          >{copy('assignment')}
          <select value={selected} onchange={(event) => choose(event.currentTarget.value)}>
            {#each inventory.people as person (person.id)}<option value={person.id}
                >{person.name} · {person.startsOn}{person.endsOn
                  ? ' – ' + person.endsOn
                  : ''}</option
              >{/each}
          </select>
        </label>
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
              minDate={member.startsOn}
              maxDate={member.endsOn ?? ''}
              clientDisabledNote={member.billable ? '' : copy('noCharge')}
            />
          {/key}
          <button type="submit" data-save-invoice-assignment-extras
            >{extrasText(locale, saving ? 'saving' : 'save')}</button
          >
        {/if}
      </fieldset>
    </form>
  {:else if inventory}<p>{copy('noEditableAssignments')}</p>{/if}
  {#if problem}<p role="alert">{problem}</p>
    {#if !inventory}<button type="button" onclick={load}>{copy('load')}</button>{/if}{/if}
</details>
