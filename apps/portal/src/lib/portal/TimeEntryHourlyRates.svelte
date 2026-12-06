<script lang="ts">
  import { base } from '$app/paths';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { inputTextToMinor, minorToInputText } from './payment-money';
  import { timeOwnerControlsText, type TimeOwnerControlsCopyKey } from './time-owner-controls-copy';

  type Side = { currency: string; rateMinor: string | null; overrideMinor: string | null; editable: boolean; block: string | null };
  type Rates = { version: number; entryId: string; client: Side; worker: Side };
  let { id, version, locale, onchanged }: { id: string; version: number; locale: PortalLocale; onchanged: () => Promise<void> } = $props();
  const c = (key: TimeOwnerControlsCopyKey) => timeOwnerControlsText(locale, key);
  const blockLabels: Record<string, TimeOwnerControlsCopyKey> = {
    invoice_locked: 'rateInvoiceLocked', record_locked: 'rateRecordLocked',
    not_billable: 'rateNotBillable', missing_rule: 'rateMissingRule',
    not_hourly: 'rateNotHourly', currency_mismatch: 'rateCurrencyMismatch', settlement_locked: 'rateSettlementLocked',
  };
  const path = $derived(`${base}/app/api/time/${encodeURIComponent(id)}/hourly-rates`);
  const sides = ['client', 'worker'] as const;
  let rates = $state<Rates | null>(null);
  let fields = $state({ client: '', worker: '' });
  let message = $state('');
  let busy = $state(false);
  let retry = $state(0);

  $effect(() => {
    void version;
    void retry;
    const url = path;
    const controller = new AbortController();
    rates = null;
    message = '';
    async function read() {
      try {
        const response = await fetch(url, { signal: controller.signal });
        const body = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok || !body.success) throw new Error(body.message || c('failedUnknown'));
        const loaded: Rates = body.rates;
        fields = {
          client: loaded.client.overrideMinor === null ? '' : minorToInputText(loaded.client.overrideMinor, loaded.client.currency),
          worker: loaded.worker.overrideMinor === null ? '' : minorToInputText(loaded.worker.overrideMinor, loaded.worker.currency),
        };
        rates = loaded;
      } catch (error) {
        if (!controller.signal.aborted) message = error instanceof Error ? error.message : c('failedUnknown');
      }
    }
    void read();
    return () => controller.abort();
  });

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (!rates || busy) return;
    const payload: Record<string, string | number | null> = { expectedVersion: rates.version };
    for (const key of sides) {
      const side = rates[key];
      if (!side.editable) continue;
      const value = fields[key].trim();
      const parsed = value ? inputTextToMinor(value, side.currency) : null;
      if (value && parsed == null) { message = c('invalidRate'); return; }
      const minor = parsed?.toString() ?? null;
      if (minor !== side.overrideMinor) payload[key + 'RateMinor'] = minor;
    }
    if (Object.keys(payload).length === 1) return;
    busy = true;
    message = '';
    try {
      const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
      const body = await response.json();
      if (!response.ok || !body.success) throw new Error(body.message || c('failedUnknown'));
      rates = body.rates;
      await onchanged();
    } catch (error) {
      message = error instanceof Error ? error.message : c('failedUnknown');
    } finally { busy = false; }
  }
</script>

<section class="detail-panel" aria-label={c('entryRates')} data-entry-hourly-rates>
  <h3>{c('entryRates')}</h3>
  <p>{c('entryRatesHelp')}</p>
  {#if rates}
    <form onsubmit={save}>
      {#each sides as key (key)}
        {@const side = rates[key]}
        <label>
          <span>{c(key === 'client' ? 'clientRate' : 'workerRate')} ({side.currency})</span>
          <input name={key + 'Rate'} inputmode="decimal" bind:value={fields[key]} disabled={!side.editable || busy}
            placeholder={side.rateMinor === null ? c('configuredRates') : minorToInputText(side.rateMinor, side.currency)} />
          {#if !side.editable && side.block}<small>{c(blockLabels[side.block] ?? 'rateRecordLocked')}</small>{/if}
        </label>
      {/each}
      <button type="submit" class="secondary-button" disabled={busy || (!rates.client.editable && !rates.worker.editable)}>{c('saveRates')}</button>
    </form>
  {/if}
  {#if message}
    <p role="alert">{message}</p>
    {#if !rates}<button type="button" class="secondary-button" onclick={() => retry++}>{c('retryRates')}</button>{/if}
  {/if}
</section>

<style>
  form, label { display: grid; gap: .5rem; }
  form { gap: .875rem; }
  button { justify-self: start; }
</style>
