<script lang="ts">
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

  const t = (key: InvoiceExtraDaysCopyKey, params: Record<string, string | number> = {}) =>
    invoiceExtraDaysText(locale, key, params);
  let people = $state<InvoiceProjectExtras | null>(null);
  let loading = $state(false);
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
  const counted = $derived(new Set(person && term ? includedUnits(person.workerId, term.key) : []));
  const previous = $derived(person && term ? adjustment(person.workerId, term.key) : undefined);
  const rows = $derived.by(() => {
    if (!person || !term || term.counted === 'quantity') return [];
    const result = new Map<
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
  async function load() {
    if (people || loading) return;
    loading = true;
    loadError = false;
    try {
      const query = new URLSearchParams({ projectId, inventory: 'extras' });
      const response = await fetch(base + '/app/api/billing/quick-invoice?' + query);
      if (!response.ok) throw new Error();
      const body = (await response.json()) as { people: InvoiceProjectExtras };
      people = body.people;
      memberId = (people.find((row) => row.terms.length) ?? people[0])?.id ?? '';
    } catch {
      loadError = true;
    } finally {
      loading = false;
    }
  }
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
      error = t('reasonNeeded');
      return;
    }
    const add = new Set(previous?.addDays ?? []);
    const remove = new Set(previous?.removeDays ?? []);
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

<details
  data-project-extra-picker
  ontoggle={(e) => {
    if (e.currentTarget.open) void load();
  }}
>
  <summary>{t('projectPicker')}</summary>
  {#if loadError}<p role="alert">{t('loadError')}</p>
    <button type="button" onclick={load}>{t('load')}</button>{/if}
  {#if people}
    <label
      >{t('assignment')}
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
    {#if !person?.billable}<p>{t(person ? 'noCharge' : 'noTerms')}</p>
    {:else if !term}<p>{t('noTerms')}</p>
    {:else}
      <label
        >{t('item')}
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
              : t('noRate')}
            {row.invoiced
              ? t('held', { invoice: row.invoiced })
              : !choice?.eligible
                ? t('hotelDecision')
                : ''}
          </label>
        {:else}<p>{t('noDays')}</p>{/each}
        {#if term.kind === 'hotel'}
          <label
            >{t('nightsChange')}<input
              type="number"
              step="1"
              min="-999"
              max="999"
              bind:value={nights}
            /></label
          >
          <label>{t('reason')}<input type="text" bind:value={reason} maxlength="2000" /></label>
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
              : t('noRate')}
            {row.held ? t('held', { invoice: row.held }) : !row.approved ? t('unapproved') : ''}
          </label>
        {:else}<p>{t('noDays')}</p>{/each}
        <label
          >{t('manualUnit')}<input
            type={term.counted === 'month' ? 'month' : 'date'}
            bind:value={manual}
          /></label
        >
        <label>{t('reason')}<input type="text" bind:value={reason} maxlength="2000" /></label>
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
