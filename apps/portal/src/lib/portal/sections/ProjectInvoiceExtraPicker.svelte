<script lang="ts">
  import { onMount } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';
  import { base } from '$app/paths';
  import type { PortalLocale } from '$lib/portal-i18n';
  import type { InvoiceProjectExtras } from '$lib/server/billing-quick-invoice';
  import { extraItemDisplayName, termsText } from '../client-worker-terms-copy';
  import { journeyMoney } from '../project-invoice-journey';
  import { invoiceExtraDaysText, type InvoiceExtraDaysCopyKey } from '../invoice-extra-days-copy';

  type Item = { itemKind: string; itemName?: string };
  type Change = { add: string[]; remove: string[]; reason: string };
  let {
    projectId,
    locale,
    termsRevision,
    includedUnits,
    adjustment,
    applyDays,
    receipt,
    chooseReceipt,
    applyNights,
    applyLabel,
    busy,
  }: {
    projectId: string;
    locale: PortalLocale;
    termsRevision: number;
    includedUnits: (workerId: string, key: string) => string[];
    adjustment: (
      workerId: string,
      key: string,
    ) => { addDays?: string[]; removeDays?: string[]; reason: string } | undefined;
    applyDays: (workerId: string, item: Item, change: Change) => Promise<string>;
    receipt: (id: string) => { selected: boolean; eligible: boolean } | null;
    chooseReceipt: (id: string, excluded: boolean) => void;
    applyNights: (workerId: string, change: number, reason: string) => Promise<string>;
    applyLabel: string;
    busy: boolean;
  } = $props();

  const extraCopy = (key: InvoiceExtraDaysCopyKey, params: Record<string, string | number> = {}) =>
    invoiceExtraDaysText(locale, key, params);
  let people = $state<InvoiceProjectExtras | null>(null);
  let loading = $state(false);
  let applying = $state(false);
  let directError = $state('');
  onMount(() => { void load(); });
  let loadError = $state(false);
  let memberId = $state('');
  let termIndex = $state(0);
  let changes = $state<Record<string, boolean>>({});
  let reason = $state('');
  let manual = $state('');
  let nights = $state<number | undefined>();
  let error = $state('');
  const person = $derived(people?.find((row) => row.id === memberId));
  const term = $derived(person?.terms[termIndex]);
  const counted = $derived(
    new SvelteSet(person && term ? includedUnits(person.workerId, term.key) : []),
  );
  const previous = $derived(person && term ? adjustment(person.workerId, term.key) : undefined);
  const rows = $derived.by(() => {
    if (!person || !term || term.counted === 'quantity') return [];
    const result = new SvelteMap<
      string,
      { unit: string; minor: string | null; held: string | null; approved: boolean }
    >();
    for (const day of person.days) {
      const match = day.items.find(
        (item) => item.key === term.key && item.counted === term.counted,
      );
      const unit = term.counted === 'month' ? day.date.slice(0, 7) : day.date;
      if (!match && result.has(unit)) continue;
      result.set(unit, {
        unit,
        minor: match?.clientMinor ?? null,
        held: match?.invoiced ?? null,
        approved: day.status === 'approved',
      });
    }
    return [...result.values()];
  });
  type Member = InvoiceProjectExtras[number];
  type Unit = Member['units'][number];
  const directRows = $derived.by(() => {
    return (people ?? []).flatMap(member => {
      const byUnit = new SvelteMap(member.units.map(unit => [unit.key + ':' + unit.unit, unit]));
      // Explicit manual additions have no time entry. Keep them available to deselect after applying.
      for (const item of member.terms) {
        for (const unit of includedUnits(member.workerId,item.key)) {
          const key = item.key + ':' + unit;
          if (!byUnit.has(key) && item.counted === (unit.length === 7 ? 'month' : 'day')
              && unit >= member.from.slice(0,unit.length) && (!member.to || unit <= member.to.slice(0,unit.length)))
            byUnit.set(key,{...item, unit, status:'manual',clientMinor:null,invoice:null,invoiceId:null});
        }
      }
      return [...byUnit.values()].map(unit => ({member, unit}));
    }).sort((a,b) => a.unit.unit.localeCompare(b.unit.unit) || a.member.name.localeCompare(b.member.name) || a.unit.key.localeCompare(b.unit.key));
  });
  async function pickUnit(member: Member, unit: Unit, checked: boolean) {
    if (busy || applying || unit.invoice) return;
    applying = true;
    directError = '';
    try {
      const previous = adjustment(member.workerId,unit.key);
      const add = new SvelteSet(previous?.addDays ?? []);
      const remove = new SvelteSet(previous?.removeDays ?? []);
      if (checked) {
        remove.delete(unit.unit);
        add.add(unit.unit);
      } else {
        add.delete(unit.unit);
        remove.add(unit.unit);
      }
      directError = await applyDays(member.workerId,{itemKind:unit.kind,itemName:unit.name ?? undefined},{
        add:[...add],remove:[...remove], reason: extraCopy('pickReason',{unit:unit.unit}),
      });
    } catch { directError = extraCopy('saveChoiceError'); }
    finally { applying = false; }
  }
  async function load(force = false) {
    if ((!force && people) || loading) return;
    loading = true;
    loadError = false;
    try {
      const query = new URLSearchParams({ projectId, inventory: 'extras' });
      const response = await fetch(base + '/app/api/billing/quick-invoice?' + query);
      if (!response.ok) throw new Error();
      const body = (await response.json()) as { people: InvoiceProjectExtras };
      people = body.people;
      if (!people.some((row) => row.id === memberId))
        memberId = (people.find((row) => row.terms.length) ?? people[0])?.id ?? '';
    } catch {
      loadError = true;
    } finally {
      loading = false;
    }
  }
  let lastRevision = 0;
  $effect(() => {
    const next = termsRevision;
    if (next !== lastRevision) {
      lastRevision = next;
      if (people) void load(true);
    }
  });
  function clear() {
    changes = {};
    manual = '';
    nights = undefined;
    reason = '';
    error = '';
  }
  async function save() {
    if (!term || !person) return;
    if (reason.trim().length < 3) {
      error = extraCopy('reasonNeeded');
      return;
    }
    const add = new SvelteSet(previous?.addDays ?? []);
    const remove = new SvelteSet(previous?.removeDays ?? []);
    for (const [unit, checked] of Object.entries(changes)) {
      if (checked) {
        remove.delete(unit);
        add.add(unit);
      } else {
        add.delete(unit);
        remove.add(unit);
      }
    }
    if (manual) {
      remove.delete(manual);
      add.add(manual);
    }
    error = await applyDays(
      person.workerId,
      { itemKind: term.kind, itemName: term.name ?? undefined },
      { add: [...add], remove: [...remove], reason },
    );
    if (!error) clear();
  }
</script>

<section aria-label={extraCopy('listHeading')} data-project-allowances>
  <h4>{extraCopy('listHeading')}</h4>
  {#if loading && !people}<p role="status">{extraCopy('loadingItems')}</p>{/if}
  {#if loadError}<p role="alert">{extraCopy('loadError')}</p><button type="button" onclick={() => load(true)}>{extraCopy('load')}</button>{/if}
  {#if directError}<p role="alert">{directError}</p>{/if}
  {#each directRows as {member,unit} (member.id + ':' + unit.key + ':' + unit.unit)}
    {@const included = !unit.invoice && includedUnits(member.workerId,unit.key).includes(unit.unit)}
    {@const reason = unit.invoice ? extraCopy('held',{invoice:unit.invoice})
      : !member.billable ? extraCopy('noCharge') : unit.status === 'manual' ? extraCopy('additional')
      : unit.status === 'draft' ? extraCopy('draftHours') : unit.status === 'sent_back' ? extraCopy('returnedHours')
      : unit.status !== 'approved' ? extraCopy('unapproved') : !unit.clientMinor || unit.clientMinor === '0' ? extraCopy('noRate') : ''}
    <div data-project-allowance-unit data-worker-id={member.workerId} data-unit={unit.unit} data-item-key={unit.key}>
      <label><input type="checkbox" checked={included} disabled={busy || applying || Boolean(unit.invoice)
          || !member.billable || (!included && (unit.status !== 'approved' || !unit.clientMinor || unit.clientMinor === '0'))}
        onchange={e => void pickUnit(member,unit,e.currentTarget.checked)} />
        {member.name} · {extraItemDisplayName(locale,unit.kind,unit.name)} · {unit.unit}
        {#if unit.clientMinor} · {journeyMoney(unit.clientMinor,member.currency,locale)}{/if}
      </label>
      {#if unit.invoiceId}<a href={base + '/app/billing/invoices/' + encodeURIComponent(unit.invoiceId) + '?lang=' + locale}>{reason}</a>
      {:else if reason}<small>{reason}</small>{/if}
    </div>
  {/each}
  {#each people ?? [] as member (member.id)}
    {#each member.nights as night (night.id)}
      {@const choice = receipt(night.id)}
      {@const item = member.terms.find(row => row.key === night.key)}
      <div data-project-hotel-unit={night.id} data-worker-id={member.workerId}>
        <label><input type="checkbox" checked={Boolean(!night.invoiced && choice?.selected)}
          disabled={busy || applying || Boolean(night.invoiced) || !choice?.eligible}
          onchange={e => chooseReceipt(night.id,!e.currentTarget.checked)} />
          {member.name} · {extraItemDisplayName(locale,item?.kind ?? 'hotel',item?.name ?? null)} · {night.date} · {night.quantity} ×
          {night.unitMinor ? journeyMoney(night.unitMinor,member.currency,locale) : extraCopy('noRate')}
        </label>
        {#if night.invoiced}<small>{extraCopy('held',{invoice:night.invoiced})}</small>
        {:else if !choice?.eligible}<small>{extraCopy('hotelDecision')}</small>{/if}
      </div>
    {/each}
  {/each}
  {#if people && !directRows.length && !people.some(row => row.nights.length)}<p>{extraCopy('emptyProjectUnits')}</p>{/if}
</section>

<details
  data-project-extra-picker
  ontoggle={(e) => {
    if (e.currentTarget.open) void load();
  }}
>
  <summary>{extraCopy('projectPicker')}</summary>
  {#if loadError}<p role="alert">{extraCopy('loadError')}</p>
    <button type="button" onclick={() => load()}>{extraCopy('load')}</button>{/if}
  {#if people}
    <label
      >{extraCopy('assignment')}
      <select
        bind:value={memberId}
        onchange={() => {
          termIndex = 0;
          clear();
        }}
      >
        {#each people as row (row.id)}<option value={row.id}
            >{row.name} · {row.from}{row.to ? ' – ' + row.to : ''}</option
          >{/each}
      </select>
    </label>
    {#if !person?.billable}<p>{extraCopy(person ? 'noCharge' : 'noTerms')}</p>
    {:else if !term}<p>{extraCopy('noTerms')}</p>
    {:else}
      <label
        >{extraCopy('item')}
        <select bind:value={termIndex} onchange={clear}>
          {#each person.terms as option, idx}
            <option value={idx}
              >{extraItemDisplayName(locale, option.kind, option.name)} · {termsText(
                locale,
                option.counted === 'month'
                  ? 'countedMonth'
                  : option.counted === 'quantity'
                    ? 'countedQty'
                    : 'countedDay',
              )}</option
            >
          {/each}
        </select>
      </label>
      {#if term.counted === 'quantity'}
        {#each person.nights.filter((row) => row.key === term?.key) as row (row.id)}
          {@const choice = receipt(row.id)}
          <label
            ><input
              type="checkbox"
              checked={choice?.selected ?? false}
              disabled={busy || !choice?.eligible || Boolean(row.invoiced)}
              onchange={(e) => chooseReceipt(row.id, !e.currentTarget.checked)}
            />
            {row.date} · {row.quantity} × {row.unitMinor
              ? journeyMoney(row.unitMinor, person.currency, locale)
              : extraCopy('noRate')}
            {row.invoiced
              ? extraCopy('held', { invoice: row.invoiced })
              : !choice?.eligible
                ? extraCopy('hotelDecision')
                : ''}
          </label>
        {:else}<p>{extraCopy('noDays')}</p>{/each}
        {#if term.kind === 'hotel'}
          <label
            >{extraCopy('nightsChange')}<input
              type="number"
              step="1"
              min="-999"
              max="999"
              bind:value={nights}
            /></label
          >
          <label
            >{extraCopy('reason')}<input type="text" bind:value={reason} maxlength="2000" /></label
          >
          {#if error}<p role="alert">{error}</p>{/if}
          <button
            type="button"
            class="secondary-button"
            disabled={busy || nights === undefined}
            onclick={async () => {
              if (nights === undefined || !person) return;
              error = await applyNights(person.workerId, nights, reason);
              if (!error) clear();
            }}>{applyLabel}</button
          >
        {/if}
      {:else}
        {#each rows as row (row.unit)}
          <label
            ><input
              type="checkbox"
              checked={changes[row.unit] ?? counted.has(row.unit)}
              disabled={!row.approved ||
                !row.minor ||
                row.minor === '0' ||
                Boolean(row.held) ||
                busy}
              onchange={(e) => {
                changes[row.unit] = e.currentTarget.checked;
              }}
            />
            {row.unit} · {row.minor && row.minor !== '0'
              ? journeyMoney(row.minor, person.currency, locale)
              : extraCopy('noRate')}
            {row.held
              ? extraCopy('held', { invoice: row.held })
              : !row.approved
                ? extraCopy('unapproved')
                : ''}
          </label>
        {:else}<p>{extraCopy('noDays')}</p>{/each}
        <label
          >{extraCopy('manualUnit')}<input
            type={term.counted === 'month' ? 'month' : 'date'}
            bind:value={manual}
          /></label
        >
        <label
          >{extraCopy('reason')}<input type="text" bind:value={reason} maxlength="2000" /></label
        >
        {#if error}<p role="alert">{error}</p>{/if}
        <button
          type="button"
          class="secondary-button"
          disabled={busy || (!manual && !Object.keys(changes).length)}
          onclick={save}>{applyLabel}</button
        >
      {/if}
    {/if}
  {/if}
</details>

<style>
  details {
    margin-block: 0.75rem;
  }
  summary {
    cursor: pointer;
    font-weight: 650;
  }
  label {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.55rem;
    margin-block: 0.6rem;
  }
  input,
  select {
    max-width: 100%;
  }
</style>
