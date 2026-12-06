<script lang="ts">
  /**
   * "Client pays / Worker gets" (plan 02 section 4; plan 12 sections 4.3 and 4.4). One sheet
   * per person on a project with three cards (Hours, Extras, Expenses), replacing the old
   * Extras form. In "project" mode (Project Settings > Defaults for new people) only the
   * Extras items are edited: no person, no pay currency, no expenses.
   *
   * Left column: what goes on the invoice (project currency). Right column: what this person
   * is paid (his pay currency). Every box may stay empty: empty = not used. Under each worker
   * amount a grey line shows exactly what the worker will read; an item with no worker amount
   * says the worker does not see it (no row, no count, no name in any worker payload).
   */
  import type { ExtraItemValues, ExtrasValues } from '$lib/portal/assignment-extras-copy';
  import {
    EXTRA_ITEM_KINDS,
    extraItemDisplayName,
    extraItemInvoiceDefault,
    minorWithCurrency,
    termsText,
    typedMinor,
    workerExtraLine,
    isNightsItem,
    type ClientWorkerTermsCopyKey,
    type ExtraItemKind,
  } from '$lib/portal/client-worker-terms-copy';
  import { expenseCategories } from '$lib/portal/expense-categories';
  import { translateControlledValue } from '$lib/i18n/controlled-values';
  import { supplierCarrierLabel, supplierExpenseText } from '$lib/portal/supplier-expense-copy';

  type WorkerLine = {
    counted: 'day' | 'month' | 'quantity';
    units: number;
    unitMinor: string | null;
    unit: string;
    total: string;
    totalMinor: string;
    currency: string;
  };
  type SheetContext = {
    workerCurrency: string;
    hours: { clientRate: string; clientSource: string; workerPay: string; workerSource: string };
    approvedDays: number;
    approvedMonths: number;
    workerLines: Record<string, WorkerLine>;
  };

  let {
    values = $bindable(),
    mode = 'person',
    currency,
    workerCurrency = currency,
    locale,
    idPrefix,
    sheet = null,
    showExpenses = true,
    showHours = true,
    showEffectiveFrom = false,
    minDate = '',
    maxDate = '',
    supplierProjectCarrier = null,
    clientDisabledNote = '',
  }: {
    values: ExtrasValues;
    mode?: 'person' | 'project';
    /** Client side: the project currency. */
    currency: string;
    /** Worker side: the person's pay currency (project mode: the project currency). */
    workerCurrency?: string;
    locale: string;
    idPrefix: string;
    sheet?: SheetContext | null;
    showExpenses?: boolean;
    showHours?: boolean;
    showEffectiveFrom?: boolean;
    minDate?: string;
    maxDate?: string;
    supplierProjectCarrier?: string | null;
    /**
     * Item 30 (R3): the person is "Not billed to the client". The client boxes are greyed with
     * this line; their saved values are kept (switching back uses them again).
     */
    clientDisabledNote?: string;
  } = $props();
  const clientDisabled = $derived(Boolean(clientDisabledNote));

  const t = (key: ClientWorkerTermsCopyKey, params: Record<string, string | number> = {}) =>
    termsText(locale, key, params);
  const person = $derived(mode === 'person');

  if (!values.items) values.items = [];
  // One overtime choice for both sides keeps the Hours card simple.
  let overtimeMethod = $state<'' | 'multiplier' | 'rate'>(
    values.overtimeClientMethod || values.overtimeWorkerMethod,
  );
  $effect(() => {
    if (!showHours) return;
    values.overtimeClientMethod = overtimeMethod;
    values.overtimeWorkerMethod = overtimeMethod;
    if (!overtimeMethod) {
      values.overtimeClient = '';
      values.overtimeWorker = '';
    }
  });

  const itemKey = (item: ExtraItemValues) =>
    item.kind === 'other' ? `other:${item.name.trim().toLowerCase()}` : item.kind;

  function addItem() {
    const used = new Set((values.items ?? []).map((item) => item.kind));
    const kind =
      (EXTRA_ITEM_KINDS.find((candidate) => candidate !== 'other' && !used.has(candidate)) ??
        'other') as ExtraItemKind;
    values.items = [
      ...(values.items ?? []),
      {
        kind,
        name: '',
        counted: 'day',
        client: '',
        worker: '',
        invoiceText: '',
        replaces: kind === 'per_diem' ? ['meals'] : kind === 'hotel' ? ['hotel'] : [],
      },
    ];
  }

  function removeItem(index: number) {
    values.items = (values.items ?? []).filter((_, position) => position !== index);
  }

  function toggleReplaces(item: ExtraItemValues, category: string, on: boolean) {
    item.replaces = on
      ? [...new Set([...item.replaces, category])].sort()
      : item.replaces.filter((value) => value !== category);
  }

  const duplicates = $derived.by(() => {
    const seen: Record<string, number> = {};
    for (const item of values.items ?? []) seen[itemKey(item)] = (seen[itemKey(item)] ?? 0) + 1;
    return seen;
  });

  /**
   * What the worker reads for one item. With saved, unchanged amounts this is his real My
   * Pay line so far (built server-side by the same worker extras function); with a typed
   * new amount it is the same line at that amount.
   */
  function preview(item: ExtraItemValues): { text: string; clientOnly: boolean } | null {
    const unitMinor = typedMinor(item.worker, workerCurrency);
    if (unitMinor === null)
      return typedMinor(item.client, currency) !== null ? { text: t('clientOnly'), clientOnly: true } : null;
    const unit = minorWithCurrency(unitMinor, workerCurrency, locale);
    const saved = sheet?.workerLines[itemKey(item)];
    if (saved && saved.unitMinor === unitMinor.toString() && saved.counted === item.counted)
      return {
        text: t('workerSees', {
          text: workerExtraLine(locale, {
            ...item,
            units: saved.units,
            unit,
            total: minorWithCurrency(saved.totalMinor, saved.currency, locale),
          }),
        }),
        clientOnly: false,
      };
    const units =
      item.counted === 'day'
        ? (sheet?.approvedDays ?? 0)
        : item.counted === 'month'
          ? (sheet?.approvedMonths ?? 0)
          : 0;
    return {
      text: t('workerSees', {
        text: workerExtraLine(locale, {
          ...item,
          units,
          unit,
          total: minorWithCurrency(unitMinor * BigInt(units), workerCurrency, locale),
        }),
      }),
      clientOnly: false,
    };
  }

  /** Expense category in the page language (never the stored code). */
  const categoryName = (category: string) =>
    translateControlledValue(
      locale.startsWith('es') ? 'es' : locale.startsWith('pt') ? 'pt' : 'en',
      'expenseCategory',
      category,
    );
  const source = (value: string) =>
    value === 'person' ? t('sourcePerson') : value === 'project' ? t('sourceProject') : '';
</script>

<div class="cpwg" data-client-worker-sheet={idPrefix} data-sheet-mode={mode}>
  <p class="cpwg-help">{person ? t('help') : t('projectHelp')}</p>
  {#if clientDisabled}<p class="cpwg-help" data-extras-client-not-billed>{clientDisabledNote}</p>{/if}

  {#if showEffectiveFrom}
    <div class="cpwg-card cpwg-from">
      <label class="cpwg-wide"
        >{t('appliesFrom')}<input
          type="date"
          required
          min={minDate || undefined}
          max={maxDate || undefined}
          bind:value={values.effectiveFrom}
          data-extras-effective-from
        /></label
      >
      <small>{t('appliesFromHelp')} {t('historyNote')}</small>
    </div>
  {/if}

  {#if person && showHours}
    <section class="cpwg-card" data-sheet-card="hours" aria-labelledby={`${idPrefix}-hours`}>
      <h4 id={`${idPrefix}-hours`}>{t('cardHours')}</h4>
      <div class="cpwg-pair cpwg-head" aria-hidden="true">
        <span>{t('colClient', { currency })}</span>
        <span>{t('colWorker', { currency: workerCurrency })}</span>
      </div>
      <div class="cpwg-pair">
        <p class="cpwg-value" data-sheet-client-rate>
          <span class="cpwg-label">{t('rate')}</span>
          <strong>{sheet?.hours.clientRate || t('notSet')}</strong>
          {#if source(sheet?.hours.clientSource ?? '')}<small class="cpwg-tag"
              >{source(sheet?.hours.clientSource ?? '')}</small
            >{/if}
        </p>
        <p class="cpwg-value" data-sheet-worker-pay>
          <span class="cpwg-label">{t('pay')}</span>
          <strong>{sheet?.hours.workerPay || t('notSet')}</strong>
          {#if source(sheet?.hours.workerSource ?? '')}<small class="cpwg-tag"
              >{source(sheet?.hours.workerSource ?? '')}</small
            >{/if}
        </p>
      </div>
      <small class="cpwg-preview">{t('workerSeesHours')}</small>
      <small>{t('hoursEdit')}</small>
      <label class="cpwg-wide"
        >{t('overtime')}
        <select bind:value={overtimeMethod} data-extras-overtime-method>
          <option value="">{t('overtimeProject')}</option>
          <option value="multiplier">{t('overtimeMultiplier')}</option>
          <option value="rate">{t('overtimeFixed')}</option>
        </select></label
      >
      {#if overtimeMethod}
        <div class="cpwg-pair">
          <label
            >{overtimeMethod === 'multiplier'
              ? `${t('colClient', { currency })} ×`
              : t('colClient', { currency })}<input
              inputmode="decimal"
              autocomplete="off"
              placeholder={overtimeMethod === 'multiplier' ? '1.5' : '0.00'}
              bind:value={values.overtimeClient}
              disabled={clientDisabled}
              data-extras-overtime-client
            /></label
          >
          <label
            >{overtimeMethod === 'multiplier'
              ? `${t('colWorker', { currency: workerCurrency })} ×`
              : t('colWorker', { currency: workerCurrency })}<input
              inputmode="decimal"
              autocomplete="off"
              placeholder={overtimeMethod === 'multiplier' ? '1.5' : '0.00'}
              bind:value={values.overtimeWorker}
              data-extras-overtime-worker
            /></label
          >
        </div>
      {/if}
    </section>
  {/if}

  <section class="cpwg-card" data-sheet-card="extras" aria-labelledby={`${idPrefix}-extras`}>
    <h4 id={`${idPrefix}-extras`}>{t('cardExtras')}</h4>
    <small>{t('emptyClient')} {t('emptyWorker')}</small>
    {#if !person}<small data-sheet-project-currency
        >{t('projectWorkerCurrency', { currency: workerCurrency })}</small
      >{/if}
    {#each values.items ?? [] as item, index (index)}
      {@const shown = preview(item)}
      {@const label = extraItemDisplayName(locale, item.kind, item.name)}
      <fieldset class="cpwg-item" data-sheet-item={item.kind} data-sheet-item-index={index}>
        <legend>{label}</legend>
        <div class="cpwg-pair">
          <label
            >{t('kind')}<select bind:value={item.kind} data-sheet-item-kind>
              {#each EXTRA_ITEM_KINDS as kind (kind)}
                <option value={kind}>{extraItemDisplayName(locale, kind, null)}</option>
              {/each}
            </select></label
          >
          <label
            >{t('counted')}<select bind:value={item.counted} data-sheet-item-counted>
              <option value="day">{t('countedDay')}</option>
              <option value="month">{t('countedMonth')}</option>
              <option value="quantity"
                >{t(item.kind === 'hotel' ? 'countedNights' : 'countedQty')}</option
              >
            </select></label
          >
        </div>
        {#if item.kind === 'other'}
          <label class="cpwg-wide"
            >{t('itemName')}<input
              maxlength="60"
              autocomplete="off"
              bind:value={item.name}
              data-sheet-item-name
            /><small>{t('itemNameHelp')}</small></label
          >
        {/if}
        {#if item.counted === 'quantity'}<small
            >{t(isNightsItem(item) ? 'countedNightsHelp' : 'countedQtyHelp')}</small
          >{/if}
        <div class="cpwg-pair">
          <label
            >{t('clientUnit', { currency })}<input
              inputmode="decimal"
              autocomplete="off"
              placeholder={t('emptyNotUsed')}
              bind:value={item.client}
              disabled={clientDisabled}
              data-sheet-item-client
            /></label
          >
          <label
            >{t('workerUnit', { currency: workerCurrency })}<input
              inputmode="decimal"
              autocomplete="off"
              placeholder={t('emptyNotUsed')}
              bind:value={item.worker}
              data-sheet-item-worker
            /></label
          >
        </div>
        {#if shown}
          <small
            class="cpwg-preview"
            class:cpwg-client-only={shown.clientOnly}
            data-sheet-worker-preview={shown.clientOnly ? 'none' : 'line'}>{shown.text}</small
          >
        {:else if item.client.trim() || item.worker.trim()}
          <small class="cpwg-warning" role="status">{t('bothEmpty')}</small>
        {/if}
        {#if (duplicates[itemKey(item)] ?? 0) > 1}
          <small class="cpwg-warning" role="status">{t('duplicate', { item: label })}</small>
        {/if}
        <label class="cpwg-wide"
          >{t('invoiceText')}<input
            maxlength="120"
            autocomplete="off"
            bind:value={item.invoiceText}
            data-sheet-item-invoice-text
          /><small>{t('invoiceTextHelp', { default: extraItemInvoiceDefault(item.kind, item.name) })}</small></label
        >
        <details class="cpwg-replaces">
          <summary
            >{t('replaces')}{#if item.replaces.length}<small
                >{' '}· {item.replaces
                  .map((category) => categoryName(category))
                  .join(', ')}</small
              >{/if}</summary
          >
          <small>{t('replacesHelp')}</small>
          <div class="cpwg-checks">
            {#each expenseCategories as [category] (category)}
              <label class="cpwg-check"
                ><input
                  type="checkbox"
                  checked={item.replaces.includes(category)}
                  onchange={(event) =>
                    toggleReplaces(item, category, (event.currentTarget as HTMLInputElement).checked)}
                />{categoryName(category)}</label
              >
            {/each}
          </div>
        </details>
        <button type="button" class="cpwg-remove" onclick={() => removeItem(index)} data-sheet-item-remove
          >{t('remove')}</button
        >
      </fieldset>
    {:else}
      <p class="cpwg-help">{t('empty')}</p>
    {/each}
    <button type="button" class="cpwg-add" onclick={addItem} data-sheet-add-item>{t('addItem')}</button>
  </section>

  {#if person && showExpenses}
    <section class="cpwg-card" data-sheet-card="expenses" aria-labelledby={`${idPrefix}-expenses`}>
      <h4 id={`${idPrefix}-expenses`}>{t('cardExpenses')}</h4>
      <div class="cpwg-pair cpwg-head" aria-hidden="true">
        <span>{t('expensesClient')}</span>
        <span>{t('expensesWorker')}</span>
      </div>
      <div class="cpwg-pair">
        <label
          ><span class="sr-only">{t('expensesClient')}</span>
          <select
            value={values.expenses === '' ? '' : values.expenses === 'client' || values.expenses === 'both' ? 'yes' : 'no'}
            onchange={(event) => {
              const client = (event.currentTarget as HTMLSelectElement).value;
              const worker = values.expenses === 'worker' || values.expenses === 'both';
              values.expenses =
                client === '' ? '' : client === 'yes' ? (worker ? 'both' : 'client') : worker ? 'worker' : 'none';
            }}
            data-sheet-expenses-client
          >
            <option value="">{t('expensesFollow')}</option>
            <option value="yes">{t('atCost')}</option>
            <option value="no">{t('no')}</option>
          </select></label
        >
        <label
          ><span class="sr-only">{t('expensesWorker')}</span>
          <select
            value={values.expenses === '' ? '' : values.expenses === 'worker' || values.expenses === 'both' ? 'yes' : 'no'}
            onchange={(event) => {
              const worker = (event.currentTarget as HTMLSelectElement).value;
              const client = values.expenses === 'client' || values.expenses === 'both';
              values.expenses =
                worker === '' ? '' : worker === 'yes' ? (client ? 'both' : 'worker') : client ? 'client' : 'none';
            }}
            data-sheet-expenses-worker
          >
            <option value="">{t('expensesFollow')}</option>
            <option value="yes">{t('yes')}</option>
            <option value="no">{t('no')}</option>
          </select></label
        >
      </div>
      {#if values.supplierExpenses}
        <label class="cpwg-wide" data-extras-supplier-expenses-group
          >{supplierExpenseText(locale, 'extrasLabel')}
          <select bind:value={values.supplierExpenses} data-extras-supplier-expenses>
            <option value="project"
              >{supplierExpenseText(locale, 'followProject', {
                value: supplierCarrierLabel(locale, supplierProjectCarrier ?? null),
              })}</option
            >
            <option value="ja">{supplierExpenseText(locale, 'ja')}</option>
            <option value="supplier">{supplierExpenseText(locale, 'supplier')}</option>
          </select></label
        >
      {/if}
    </section>
  {/if}
</div>

<style>
  .cpwg {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }
  .cpwg-help {
    margin: 0;
    color: var(--project-muted, #77756d);
    font-size: 0.9rem;
  }
  .cpwg-card,
  .cpwg-item {
    display: grid;
    gap: 0.5rem;
    min-width: 0;
    margin: 0;
    padding: 0.75rem;
    border: 1px solid var(--project-line, #e4e4e2);
    border-radius: 0.5rem;
    background: var(--project-surface, #fff);
  }
  .cpwg-card h4 {
    margin: 0;
    font-size: 1rem;
  }
  .cpwg-item legend {
    padding: 0 0.25rem;
    font-weight: 600;
  }
  .cpwg small {
    color: var(--project-muted, #77756d);
  }
  .cpwg-pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem 0.75rem;
  }
  .cpwg-head {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--project-muted, #77756d);
  }
  .cpwg-pair label,
  .cpwg-wide {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
    font-size: 0.9rem;
  }
  .cpwg-pair input,
  .cpwg-pair select,
  .cpwg-wide input,
  .cpwg-wide select {
    min-height: var(--ja-target-min, 2.75rem);
    width: 100%;
    min-width: 0;
  }
  .cpwg-value {
    display: grid;
    gap: 0.15rem;
    margin: 0;
  }
  .cpwg-label {
    font-size: 0.85rem;
  }
  .cpwg-tag {
    font-size: 0.75rem;
  }
  .cpwg-preview {
    font-style: italic;
  }
  .cpwg-client-only {
    font-style: normal;
  }
  .cpwg-warning {
    color: var(--project-warning, #8a5a00) !important;
  }
  .cpwg-checks {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
  }
  .cpwg-check {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: var(--ja-target-min, 2.75rem);
  }
  .cpwg-add,
  .cpwg-remove {
    justify-self: start;
    min-height: var(--ja-target-min, 2.75rem);
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  @media (max-width: 520px) {
    .cpwg-pair {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
