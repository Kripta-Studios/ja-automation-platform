<script lang="ts">
  import { onMount } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';
  import { base } from '$app/paths';
  import type { PortalLocale } from '$lib/portal-i18n';
  import type { InvoiceProjectExtras } from '$lib/server/billing-quick-invoice';
  import { extraItemDisplayName, termsText } from '../client-worker-terms-copy';
  import { journeyMoney } from '../project-invoice-journey';
  import { invoiceExtraDaysText, type InvoiceExtraDaysCopyKey } from '../invoice-extra-days-copy';

  type RepeatCharge = {
    invoiceId: string;
    revision: number;
    lineId: string;
    unit?: string;
    confirmed: true;
    reason: string;
  };
  type Item = { itemKind: string; itemName?: string };
  type Change = { add: string[]; remove: string[]; reason: string };
  let {
    projectId,
    locale,
    termsRevision,
    repeatCharges = [],
    onRepeatCharge,
    includedUnits,
    adjustment,
    applyDays,
    receipt,
    applyNights,
    applyLabel,
    busy,
  }: {
    projectId: string;
    locale: PortalLocale;
    termsRevision: number;
    repeatCharges?: readonly RepeatCharge[];
    onRepeatCharge?: (change: RepeatCharge, selected: boolean) => void | Promise<void>;
    includedUnits: (workerId: string, key: string) => string[];
    adjustment: (
      workerId: string,
      key: string,
    ) => { addDays?: string[]; removeDays?: string[]; reason: string } | undefined;
    applyDays: (workerId: string, item: Item, change: Change) => Promise<string>;
    receipt: (id: string) => {
      selected: boolean;
      eligible: boolean;
      containingInvoice?: { id: string; number: string | null; state: string } | null;
    } | null;
    applyNights: (workerId: string, change: number, reason: string) => Promise<string>;
    applyLabel: string;
    busy: boolean;
  } = $props();

  const extraCopy = (key: InvoiceExtraDaysCopyKey, params: Record<string, string | number> = {}) =>
    invoiceExtraDaysText(locale, key, params);
  let people = $state<InvoiceProjectExtras | null>(null);
  let loading = $state(false);
  let applying = $state(false);
  let confirming = $state('');
  let repeatReason = $state('');
  let directError = $state('');
  onMount(() => {
    void load();
  });
  let loadError = $state(false);
  let memberId = $state('');
  let termIndex = $state(0);
  let reason = $state('');
  let manual = $state('');
  let nights = $state<number | undefined>();
  let error = $state('');
  const person = $derived(people?.find((row) => row.id === memberId));
  const term = $derived(person?.terms[termIndex]);
  const previous = $derived(person && term ? adjustment(person.workerId, term.key) : undefined);
  type Member = InvoiceProjectExtras[number];
  type Unit = Member['units'][number];
  const directRows = $derived.by(() => {
    return (people ?? [])
      .flatMap((member) => {
        const byUnit = new SvelteMap(
          member.units.map((unit) => [unit.key + ':' + unit.unit, unit]),
        );
        // Explicit manual additions have no time entry. Keep them available to deselect after applying.
        for (const item of member.terms) {
          for (const unit of includedUnits(member.workerId, item.key)) {
            const key = item.key + ':' + unit;
            if (
              !byUnit.has(key) &&
              item.counted === (unit.length === 7 ? 'month' : 'day') &&
              unit >= member.from.slice(0, unit.length) &&
              (!member.to || unit <= member.to.slice(0, unit.length))
            )
              byUnit.set(key, {
                ...item,
                unit,
                status: 'manual',
                clientMinor: null,
                invoice: null,
                invoiceId: null,
                lineId: null,
                invoiceState: null,
                repeat: null,
              });
          }
        }
        return [...byUnit.values()].map((unit) => ({ member, unit }));
      })
      .sort(
        (a, b) =>
          a.unit.unit.localeCompare(b.unit.unit) ||
          a.member.name.localeCompare(b.member.name) ||
          a.unit.key.localeCompare(b.unit.key),
      );
  });
  async function confirmRepeat(member: Member, unit: Unit) {
    if (!unit.repeat || !unit.lineId || !unit.invoiceId || !onRepeatCharge || busy || applying)
      return;
    applying = true;
    try {
      await onRepeatCharge(
        {
          invoiceId: unit.invoiceId,
          revision: unit.repeat.revision,
          lineId: unit.lineId,
          unit: unit.unit,
          confirmed: true,
          reason: repeatReason.trim(),
        },
        true,
      );
      confirming = '';
      repeatReason = '';
    } catch {
      directError = extraCopy('saveChoiceError');
    } finally {
      applying = false;
    }
  }
  async function pickUnit(member: Member, unit: Unit, checked: boolean) {
    if (busy || applying || unit.invoice) return;
    applying = true;
    directError = '';
    try {
      const previous = adjustment(member.workerId, unit.key);
      const add = new SvelteSet(previous?.addDays ?? []);
      const remove = new SvelteSet(previous?.removeDays ?? []);
      if (checked) {
        remove.delete(unit.unit);
        add.add(unit.unit);
      } else {
        add.delete(unit.unit);
        remove.add(unit.unit);
      }
      directError = await applyDays(
        member.workerId,
        { itemKind: unit.kind, itemName: unit.name ?? undefined },
        {
          add: [...add],
          remove: [...remove],
          reason: previous?.reason ?? '',
        },
      );
    } catch {
      directError = extraCopy('saveChoiceError');
    } finally {
      applying = false;
    }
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
    manual = '';
    nights = undefined;
    reason = '';
    error = '';
  }
  async function save() {
    if (!term || !person) return;
    const add = new SvelteSet(previous?.addDays ?? []);
    const remove = new SvelteSet(previous?.removeDays ?? []);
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
  {#if loadError}<p role="alert">{extraCopy('loadError')}</p>
    <button type="button" onclick={() => load(true)}>{extraCopy('load')}</button>{/if}
  {#if directError}<p role="alert">{directError}</p>{/if}
  {#each directRows as { member, unit } (member.id + ':' + unit.key + ':' + unit.unit)}
    {@const copyKey = unit.lineId + ':' + unit.unit}
    {@const repeated =
      unit.invoiceId &&
      repeatCharges.find(
        (pick) =>
          pick.invoiceId === unit.invoiceId &&
          pick.lineId === unit.lineId &&
          pick.unit === unit.unit,
      )}
    {@const whole =
      unit.invoiceId &&
      repeatCharges.some(
        (pick) => pick.invoiceId === unit.invoiceId && pick.lineId === unit.lineId && !pick.unit,
      )}
    {@const included = unit.invoice
      ? Boolean(repeated || whole)
      : includedUnits(member.workerId, unit.key).includes(unit.unit)}
    {@const reason = unit.invoice
      ? extraCopy('held', { invoice: unit.invoice })
      : !member.billable
        ? extraCopy('noCharge')
        : unit.status === 'manual'
          ? extraCopy('additional')
          : unit.status === 'draft'
            ? extraCopy('draftHours')
            : unit.status === 'sent_back'
              ? extraCopy('returnedHours')
              : unit.status !== 'approved'
                ? extraCopy('unapproved')
                : !unit.clientMinor || unit.clientMinor === '0'
                  ? extraCopy('noRate')
                  : ''}
    <div
      data-project-allowance-unit
      data-worker-id={member.workerId}
      data-unit={unit.unit}
      data-item-key={unit.key}
    >
      <label
        ><input
          type="checkbox"
          checked={included}
          disabled={busy ||
            applying ||
            (unit.invoice
              ? !onRepeatCharge || !unit.repeat || Boolean(whole)
              : !member.billable ||
                (!included &&
                  (unit.status !== 'approved' || !unit.clientMinor || unit.clientMinor === '0')))}
          onchange={(e) => {
            const checked = e.currentTarget.checked;
            e.currentTarget.checked = included;
            if (unit.invoice) {
              if (repeated && !checked) void onRepeatCharge?.(repeated, false);
              else if (checked && unit.repeat) {
                confirming = copyKey;
                repeatReason = '';
              }
            } else void pickUnit(member, unit, checked);
          }}
        />
        {member.name} · {extraItemDisplayName(locale, unit.kind, unit.name)} · {unit.unit}
        {#if unit.clientMinor}
          · {journeyMoney(unit.clientMinor, member.currency, locale)}{/if}
      </label>
      {#if confirming === copyKey && unit.repeat && unit.invoice && !repeated && !whole}
        <div class="repeat-confirm" data-confirm-allowance-repeat>
          <p>
            {extraCopy('repeatWarning', {
              unit: unit.unit,
              invoice: unit.invoice,
              amount: journeyMoney(unit.repeat.amountMinor, member.currency, locale),
            })}
          </p>
          <label
            >{extraCopy('repeatWhy')}<input
              type="text"
              maxlength="500"
              bind:value={repeatReason}
            /></label
          >
          <button
            type="button"
            disabled={busy || applying}
            onclick={() => confirmRepeat(member, unit)}>{extraCopy('confirmAgain')}</button
          >
          <button
            type="button"
            onclick={() => {
              confirming = '';
              repeatReason = '';
            }}>{extraCopy('cancelAgain')}</button
          >
        </div>
      {/if}
      {#if repeated || whole}<small>{extraCopy('repeatSelected')}</small>{/if}
      {#if unit.invoiceId}<a
          href={base +
            '/app/billing/invoices/' +
            encodeURIComponent(unit.invoiceId) +
            '?lang=' +
            locale}>{reason}</a
        >
      {:else if reason}<small>{reason}</small>{/if}
      {#if unit.invoice && !unit.repeat}<small
          >{extraCopy(unit.invoiceState === 'draft' ? 'heldDraft' : 'noRepeatAmount')}</small
        >{/if}
    </div>
  {/each}
  {#each people ?? [] as member (member.id)}
    {#each member.nights as night (night.id)}
      {@const choice = receipt(night.id)}
      {@const item = member.terms.find((row) => row.key === night.key)}
      {@const held = choice?.containingInvoice}
      {@const heldLabel = night.invoiced ?? (held ? (held.number ?? held.state) : null)}
      <div data-project-hotel-unit={night.id} data-worker-id={member.workerId}>
        <a href={'#invoice-expense-' + night.id}>
          {member.name} · {extraItemDisplayName(locale, item?.kind ?? 'hotel', item?.name ?? null)} ·
          {night.date} · {night.quantity} ×
          {night.unitMinor
            ? journeyMoney(night.unitMinor, member.currency, locale)
            : extraCopy('noRate')}
        </a>
        {#if held}<a
            href={base + '/app/billing/invoices/' + encodeURIComponent(held.id) + '?lang=' + locale}
            >{extraCopy('held', { invoice: heldLabel ?? held.state })}</a
          >
        {:else if heldLabel}<small>{extraCopy('held', { invoice: heldLabel })}</small>
        {:else if !choice?.eligible}<small>{extraCopy('hotelDecision')}</small>{/if}
      </div>
    {/each}
  {/each}
  {#if people && !directRows.length && !people.some((row) => row.nights.length)}<p>
      {extraCopy('emptyProjectUnits')}
    </p>{/if}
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
        <button type="button" class="secondary-button" disabled={busy || !manual} onclick={save}
          >{applyLabel}</button
        >
      {/if}
    {/if}
  {/if}
</details>

<style>
  .repeat-confirm {
    padding: .75rem;
    margin-block: .5rem;
    border-inline-start: .2rem solid currentColor;
  }
  .repeat-confirm p { margin-block-start: 0; }
  [data-project-allowance-unit], [data-project-hotel-unit] {
    padding-block: .25rem;
  }
  [data-project-allowance-unit] > small { display: block; }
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
