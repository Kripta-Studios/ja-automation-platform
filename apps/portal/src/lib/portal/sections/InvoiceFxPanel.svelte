<script lang="ts">
  /**
   * "Invoice in another currency" on New invoice (fx-contract.md §7, fx-api.md). The project keeps
   * its currency; this invoice is converted at one rate the owner sees and can override:
   * "1 EUR = 3.9902 AED (ECB, 07/12/2026)" in an editable field, a live per-line preview, then
   * Apply (sent as overrides.fx; the server re-prices). Separate from QuickInvoiceCurrency, which
   * changes the project's own currency.
   */
  import { base } from '$app/paths';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { CURRENCIES, currencyOptionLabel } from '$lib/portal/currencies';
  import { journeyMoney } from '$lib/portal/project-invoice-journey';
  import { invoiceFxFormat, type InvoiceFxCopyKey } from '$lib/portal/invoice-fx-copy';
  import {
    fxDate,
    localToday,
    normalizeRate,
    previewFxRows,
    rateText,
    rowsFromApplied,
    sourceFor,
    sumMinor,
    type FxApplied,
    type FxOverride,
    type FxProposal,
    type FxRow,
  } from '$lib/portal/invoice-fx';

  let { locale, functionalCurrency, applied, issuerId = null, rows, disabled = false, onApply }: {
    locale: PortalLocale;
    /** The issuing company: "Add bank details" opens its settings. */
    issuerId?: string | null;
    /** Project (functional) currency, e.g. EUR. */
    functionalCurrency: string;
    /** preview.fx: the conversion in force (null = invoice in the project currency). */
    applied: FxApplied | null;
    /** Composer rows in the project currency (used while no conversion is applied). */
    rows: FxRow[];
    disabled?: boolean;
    /** Sends overrides.fx (null = back to the project currency); resolves an error text or null. */
    onApply: (fx: FxOverride | null) => Promise<string | null>;
  } = $props();

  const id = $props.id();
  const f = (key: InvoiceFxCopyKey, params: Record<string, string | number> = {}) => invoiceFxFormat(locale, key, params);
  const money = (minor: string | null, currency: string) => (minor === null ? '—' : journeyMoney(minor, currency, locale));

  let editing = $state(false);
  let choice = $state('');
  let proposal = $state<FxProposal | null>(null);
  let loading = $state(false);
  let loadError = $state('');
  let rateInput = $state('');
  let staleAck = $state(false);
  let note = $state('');
  let error = $state('');
  let busy = $state(false);
  let controller: AbortController | null = null;
  /** The invoice date the proposal was asked for; sent with the rate so the server checks the same day. */
  let proposalDay = '';

  const choices = $derived(CURRENCIES.filter((code) => code !== functionalCurrency));
  const formOpen = $derived(editing || !applied);
  const normalized = $derived(normalizeRate(rateInput));
  const source = $derived(sourceFor(rateInput, proposal));
  const needsAck = $derived(source !== 'manual' && Boolean(proposal?.stale));
  const rateInvalid = $derived(rateInput.trim() !== '' && !normalized);
  const canApply = $derived(Boolean(choice && normalized && (!needsAck || staleAck) && !busy && !disabled && !loading));
  const baseRows = $derived(applied ? rowsFromApplied(applied) : rows);
  const previewRows = $derived(choice && normalized ? previewFxRows(baseRows, functionalCurrency, choice, normalized, applied?.rate ?? null) : []);
  const fromTotal = $derived(sumMinor(previewRows.map((row) => row.fromAmountMinor)));
  const toTotal = $derived(sumMinor(previewRows.map((row) => row.toAmountMinor)));

  function sourceText(kind: FxApplied['rateSource'] | FxProposal['source'], p: FxProposal | null, day: string | null): string {
    if (kind === 'ECB') return f('sourceEcb', { date: fxDate(day) });
    if (kind === 'ECB_USD_PEG' && (functionalCurrency === 'USD' || !p?.legs?.USD))
      return [f('sourcePegUsd'), fxDate(day)].filter(Boolean).join(', ');
    if (kind === 'ECB_USD_PEG')
      return f('sourcePeg', {
        peg: rateText(p?.peg?.rate ?? '3.6725', locale),
        from: functionalCurrency,
        usd: rateText(p?.legs?.USD ?? '?', locale),
        date: fxDate(day),
      });
    return f('sourceManual');
  }
  const rateLine = (rate: string, to: string) => `1 ${functionalCurrency} = ${rateText(rate, locale)} ${to}`;

  async function loadProposal(code: string, keepRate: string | null = null): Promise<void> {
    controller?.abort();
    proposal = null;
    loadError = '';
    error = '';
    staleAck = false;
    rateInput = keepRate ?? '';
    if (!code) return;
    const current = new AbortController();
    controller = current;
    loading = true;
    try {
      proposalDay = localToday();
      const params = new URLSearchParams({ purpose: 'invoice', from: functionalCurrency, to: code, date: proposalDay });
      const response = await fetch(`${base}/app/api/currency/rates?${params}`, {
        headers: { accept: 'application/json' },
        signal: current.signal,
      });
      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; proposal?: FxProposal | null };
      if (current.signal.aborted) return;
      if (!response.ok || !body.ok) throw new Error('rate');
      const next = body.proposal ?? null;
      // An older backend answers without manualRequired: no rate means manual entry.
      proposal = next ? { ...next, manualRequired: next.manualRequired ?? !next.rate } : null;
      if (keepRate === null) rateInput = proposal?.rate ?? '';
    } catch {
      if (!current.signal.aborted) loadError = f('loadFailed');
    } finally {
      if (controller === current) loading = false;
    }
  }

  function choose(code: string): void {
    choice = code;
    note = '';
    void loadProposal(code);
  }

  function startChange(): void {
    if (!applied) return;
    editing = true;
    choice = applied.documentCurrency;
    note = '';
    // A manual rate stays typed; a proposed one is looked up again (it may have moved).
    void loadProposal(applied.documentCurrency, applied.rateSource === 'manual' ? applied.rate : null);
  }

  function cancelChange(): void {
    controller?.abort();
    editing = false;
    error = '';
    loading = false;
  }

  async function apply(): Promise<void> {
    if (!canApply || !normalized) return;
    busy = true;
    error = '';
    const manual = source === 'manual';
    const fx: FxOverride = {
      currency: choice,
      rate: normalized,
      source,
      rateDate: manual ? localToday() : (proposal?.rateDate ?? null),
      invoiceDate: proposalDay || localToday(),
      ...(needsAck ? { staleAcknowledged: true } : {}),
      ...(manual && note.trim() ? { note: note.trim().slice(0, 500) } : {}),
    };
    try {
      const problem = await onApply(fx);
      if (problem) error = f('failed', { reason: problem });
      else editing = false;
    } finally {
      busy = false;
    }
  }

  async function backToFunctional(): Promise<void> {
    busy = true;
    error = '';
    try {
      const problem = await onApply(null);
      if (problem) error = f('failed', { reason: problem });
      else {
        editing = false;
        choice = '';
        proposal = null;
        rateInput = '';
      }
    } finally {
      busy = false;
    }
  }
</script>

<section class="fx" data-invoice-fx-panel={applied ? applied.documentCurrency : ''} aria-labelledby={`${id}-title`}>
  <h4 id={`${id}-title`}>{f('title')}</h4>

  {#if applied}
    <p class="fx__chip" data-fx-applied={applied.documentCurrency}>
      <strong>{f('applied', { to: applied.documentCurrency })}</strong>
      <span class="fx__rate-line">
        <span class="ja-money">{rateLine(applied.rate, applied.documentCurrency)}</span>
        ({sourceText(applied.rateSource, applied.proposal, applied.rateDate)})
      </span>
      {#if applied.rateSource === 'manual'}<span class="fx__badge" data-fx-manual>{f('manualBadge')}</span>{/if}
    </p>
    <p class="fx__muted">{f('projectRatesKept')}</p>
    {#if applied.bank?.source === 'standard'}
      <p class="fx__muted" data-fx-bank-standard>
        {f('bankStandard')}
        {#if issuerId}<a
            href={`${base}/app/billing?view=setup&issuerSettings=${encodeURIComponent(issuerId)}&addBankCurrency=${encodeURIComponent(applied.documentCurrency)}&lang=${locale}#issuer-settings-${encodeURIComponent(issuerId)}`}
            data-fx-bank-override>{f('bankOverride', { to: applied.documentCurrency })}</a
          >{/if}
      </p>
    {:else if applied.bank && !applied.bank.ok}
      <p class="fx__warn" data-fx-bank-missing>
        {f('bankMissing', { to: applied.documentCurrency })}
        {#if issuerId}<a
            href={`${base}/app/billing?view=setup&issuerSettings=${encodeURIComponent(issuerId)}&lang=${locale}#issuer-settings-${encodeURIComponent(issuerId)}`}
            data-fx-bank-add>{f('bankAdd', { to: applied.documentCurrency })}</a
          >{/if}
      </p>
    {/if}
    {#if !editing}
      <div class="fx__actions">
        <button type="button" class="secondary-button" onclick={startChange} disabled={disabled || busy} data-fx-change>{f('change')}</button>
        <button type="button" class="secondary-button" onclick={backToFunctional} disabled={disabled || busy} data-fx-reset
          >{f('reset', { currency: functionalCurrency })}</button
        >
      </div>
    {/if}
  {:else}
    <p class="fx__muted">{f('intro', { currency: functionalCurrency })}</p>
  {/if}

  {#if formOpen}
    <div class="fx__form">
      {#if !applied}
        <label class="fx__field" for={`${id}-currency`}>
          <span>{f('currency')}</span>
          <select id={`${id}-currency`} value={choice} onchange={(event) => choose(event.currentTarget.value)} disabled={disabled || busy} data-fx-currency>
            <option value="">{f('noConversion', { currency: functionalCurrency })}</option>
            {#each choices as code (code)}
              <option value={code}>{currencyOptionLabel(code, locale)}</option>
            {/each}
          </select>
        </label>
      {/if}

      {#if choice}
        <div class="fx__status" aria-live="polite">
          {#if loading}<p class="fx__muted">{f('loading')}</p>{/if}
          {#if loadError}<p class="fx__warn" role="alert">{loadError}</p>{/if}
        </div>

        {#if proposal?.rate && proposal.source}
          <p class="fx__proposal" data-fx-proposal={proposal.source}>
            {#if source === 'manual'}{f('proposed', { rate: '' })}{/if}<span class="ja-money">{rateLine(proposal.rate, choice)}</span>
            ({sourceText(proposal.source, proposal, proposal.rateDate)})
          </p>
        {:else if proposal?.manualRequired && !loading}
          <p class="fx__warn" data-fx-manual-required>{f('manualRequired', { to: choice })}</p>
        {/if}

        {#if !loading}
          <label class="fx__field" for={`${id}-rate`}>
            <span>{f('rateLabel', { from: functionalCurrency, to: choice })}</span>
            <span class="fx__rate-row">
              <input
                id={`${id}-rate`}
                inputmode="decimal"
                autocomplete="off"
                bind:value={rateInput}
                aria-invalid={rateInvalid}
                aria-describedby={`${id}-rate-help`}
                disabled={disabled || busy}
                data-fx-rate
                data-fx-source={source}
              />
              {#if source === 'manual' && normalized}<span class="fx__badge" data-fx-manual>{f('manualBadge')}</span>{/if}
            </span>
            <small id={`${id}-rate-help`} class={rateInvalid ? 'fx__error' : 'fx__muted'}>{rateInvalid ? f('rateInvalid') : f('rateHelp')}</small>
          </label>
          {#if source === 'manual' && proposal?.rate}
            <button type="button" class="fx__link" onclick={() => (rateInput = proposal?.rate ?? '')} data-fx-use-proposed>{f('useProposed')}</button>
          {/if}
          {#if source === 'manual' && normalized}
            <label class="fx__field" for={`${id}-note`}>
              <span>{f('note')}</span>
              <input id={`${id}-note`} maxlength="500" bind:value={note} disabled={disabled || busy} data-fx-note />
              <small class="fx__muted">{f('noteHelp')}</small>
            </label>
          {/if}
          {#if needsAck}
            <p class="fx__warn" data-fx-stale={proposal?.businessDaysOld ?? ''}>{f('stale', { days: proposal?.businessDaysOld ?? '?' })}</p>
            <label class="fx__confirm">
              <input type="checkbox" bind:checked={staleAck} data-fx-stale-ack />
              <span>{f('staleConfirm')}</span>
            </label>
          {/if}
        {/if}

        {#if previewRows.length}
          <div class="fx__preview" data-fx-preview>
            <strong>{f('previewTitle')}</strong>
            <small class="fx__muted">{f('previewHelp')}</small>
            <ul>
              {#each previewRows as row (row.id)}
                <li data-fx-preview-row={row.id}>
                  <span class="fx__row-name">{row.name}</span>
                  {#if row.fromUnitMinor !== null && row.toUnitMinor !== null}
                    <span class="fx__row-change" data-fx-preview-rate
                      ><span class="ja-money">{money(row.fromUnitMinor, functionalCurrency)}{row.hourly ? '/h' : ''}</span> →
                      <span class="ja-money">{money(row.toUnitMinor, choice)}{row.hourly ? '/h' : ''}</span></span
                    >
                  {/if}
                  <span class="fx__row-change" data-fx-preview-amount
                    ><span class="ja-money">{money(row.fromAmountMinor, functionalCurrency)}</span> →
                    <span class="ja-money">{money(row.toAmountMinor, choice)}</span></span
                  >
                </li>
              {/each}
              <li class="fx__total" data-fx-preview-total={toTotal}>
                <span class="fx__row-name">{f('subtotal')}</span>
                <span class="fx__row-change"
                  ><span class="ja-money">{money(fromTotal, functionalCurrency)}</span> →
                  <span class="ja-money">{money(toTotal, choice)}</span></span
                >
              </li>
            </ul>
          </div>
        {/if}

        {#if error}<p class="fx__error" role="alert" data-fx-error>{error}</p>{/if}
        <div class="fx__actions">
          <button type="button" class="primary-button" onclick={apply} disabled={!canApply} aria-busy={busy} data-fx-apply
            >{busy ? f('applying') : applied ? f('updateRate') : f('apply', { to: choice })}</button
          >
          {#if applied}
            <button type="button" class="secondary-button" onclick={cancelChange} disabled={busy}>{f('cancel')}</button>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</section>

<style>
  .fx {
    display: grid;
    gap: 0.5rem;
    padding: 0.75rem;
    border: 1px solid var(--ja-border-subdued, #e4e4df);
    border-radius: 0.6rem;
    background: var(--ja-surface, #fff);
    min-width: 0;
  }
  .fx h4 {
    margin: 0;
    font-size: 0.95rem;
  }
  .fx p {
    margin: 0;
  }
  .fx__form {
    display: grid;
    gap: 0.6rem;
    min-width: 0;
  }
  .fx__field {
    display: grid;
    gap: 0.25rem;
    font-weight: 600;
    min-width: 0;
  }
  .fx__field small {
    font-weight: 400;
  }
  .fx select,
  .fx input:not([type='checkbox']) {
    min-height: 2.75rem;
    width: 100%;
    max-width: 22rem;
    box-sizing: border-box;
    border: 1px solid var(--ja-border, #cbd5e1);
    border-radius: 0.45rem;
    padding: 0.35rem 0.5rem;
    background: var(--ja-surface, #fff);
    color: inherit;
    font: inherit;
    font-weight: 400;
  }
  .fx__rate-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .fx__rate-row input {
    flex: 1 1 9rem;
    max-width: 12rem !important;
    font-variant-numeric: tabular-nums;
  }
  .fx input[aria-invalid='true'] {
    border-color: var(--ja-danger, #b42318);
  }
  .fx__chip {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.25rem 0.6rem;
  }
  .fx__badge {
    display: inline-block;
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    background: #fff4e5;
    color: #8a4b00;
    font-size: 0.8rem;
    font-weight: 600;
    white-space: nowrap;
  }
  .fx__muted {
    color: var(--ja-text-muted, #6b6b62);
    font-size: 0.85rem;
  }
  .fx__warn {
    color: #8a4b00;
    font-weight: 600;
  }
  .fx__error {
    color: var(--ja-danger, #b42318);
    font-weight: 600;
  }
  .fx__confirm {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.5rem;
    align-items: start;
    font-weight: 600;
  }
  .fx__confirm input {
    width: 1.25rem;
    height: 1.25rem;
    margin: 0.15rem 0 0;
  }
  .fx__link {
    justify-self: start;
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ja-link, #0b5cad);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
  .fx__preview {
    display: grid;
    gap: 0.3rem;
    padding: 0.6rem 0.75rem;
    border-radius: 0.45rem;
    background: var(--ja-canvas, #f4f4f2);
  }
  .fx__preview ul {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .fx__preview li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.1rem 0.75rem;
    justify-content: space-between;
    min-width: 0;
  }
  .fx__row-name {
    flex: 1 1 10rem;
    min-width: 0;
    overflow-wrap: break-word;
  }
  .fx__row-change {
    flex: 0 1 auto;
  }
  .fx__total {
    padding-top: 0.35rem;
    border-top: 1px solid var(--ja-border-subdued, #e4e4df);
    font-weight: 700;
  }
  .fx__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
</style>
