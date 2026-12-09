<script lang="ts" module>
  import type { FxApplied, FxRow } from '$lib/portal/invoice-fx';

  /** The "Currency" block of a draft (invoice page load: draftCurrencyPanel). */
  export type DraftCurrencyPanelData = {
    invoiceId: string;
    version: number;
    functionalCurrency: string;
    documentCurrency: string;
    applied: FxApplied | null;
    rows: FxRow[];
    issuerId: string | null;
    typedRates: number;
  };
</script>

<script lang="ts">
  /**
   * "Currency" on the page of a saved draft (fx review 2026-12-09). New invoice only links to a
   * draft that already exists for its dates, so the rate of this one invoice is changed here, or
   * the draft goes back to the project currency. Same panel as New invoice (InvoiceFxPanel);
   * Apply posts `?/changeInvoiceCurrency`, which rebuilds the draft through the composer's engine
   * path (rate checked against the server's proposal, fx_apply / fx_clear audit).
   */
  import { deserialize } from '$app/forms';
  import { goto, invalidateAll } from '$app/navigation';
  import { base } from '$app/paths';
  import type { PortalLocale } from '$lib/portal-i18n';
  import InvoiceFxPanel from '$lib/portal/sections/InvoiceFxPanel.svelte';
  import type { FxOverride } from '$lib/portal/invoice-fx';
  import { draftCurrencyText, type DraftCurrencyCopyKey } from '$lib/portal/draft-invoice-currency-copy';

  let { panel, locale }: { panel: DraftCurrencyPanelData; locale: PortalLocale } = $props();

  const dc = (key: DraftCurrencyCopyKey, params: Record<string, string | number> = {}) =>
    draftCurrencyText(locale, key, params);

  let busy = $state(false);
  let notice = $state('');

  const FX_CODES: Record<string, DraftCurrencyCopyKey> = {
    FX_PROPOSAL_CHANGED: 'rateChanged',
    FX_STALE_UNCONFIRMED: 'staleUnconfirmed',
    FX_RATE_REQUIRED: 'rateRequired',
  };

  async function change(fx: FxOverride | null): Promise<string | null> {
    busy = true;
    notice = '';
    try {
      const body = new FormData();
      body.set('version', String(panel.version));
      body.set('fx', fx ? JSON.stringify(fx) : 'null');
      const response = await fetch('?/changeInvoiceCurrency', {
        method: 'POST',
        body,
        headers: { 'x-sveltekit-action': 'true' },
      });
      const result = deserialize(await response.text());
      if (result.type !== 'success') {
        const data = (result.type === 'failure' ? result.data : null) as Record<string, unknown> | null;
        const code = typeof data?.code === 'string' ? data.code : '';
        if (FX_CODES[code]) return dc(FX_CODES[code]!);
        // English domain text ("Invoice changed. Reload before refreshing.") only in English.
        if (locale === 'en' && typeof data?.message === 'string' && data.message.trim()) return data.message;
        return dc('failed');
      }
      const data = (result.data ?? {}) as Record<string, unknown>;
      const target = fx?.currency ?? panel.functionalCurrency;
      const converted = Number(data.ratesConverted ?? 0);
      const removed = Number(data.ratesRemoved ?? 0);
      const id = typeof data.invoiceId === 'string' && data.invoiceId ? data.invoiceId : panel.invoiceId;
      if (id !== panel.invoiceId) {
        const params = new URLSearchParams({ lang: locale });
        await goto(`${base}/app/billing/invoices/${encodeURIComponent(id)}?${params}`, { invalidateAll: true });
      } else await invalidateAll();
      notice = [
        dc('changed'),
        converted > 0 ? dc('ratesConverted', { currency: target, count: converted }) : '',
        removed > 0 ? dc('ratesRemoved', { count: removed }) : '',
      ]
        .filter(Boolean)
        .join(' ');
      return null;
    } catch {
      return dc('failed');
    } finally {
      busy = false;
    }
  }
</script>

<section class="draft-currency" aria-labelledby="draft-currency-heading" data-draft-currency={panel.documentCurrency}>
  <h3 id="draft-currency-heading">{dc('title')}</h3>
  <p class="draft-currency__muted">
    {panel.applied
      ? dc('inOther', { currency: panel.documentCurrency, project: panel.functionalCurrency })
      : dc('inProject', { currency: panel.functionalCurrency })}
    {dc('rebuildNote')}
  </p>
  {#if panel.typedRates > 0}
    <p class="draft-currency__muted" data-draft-currency-typed-rates={panel.typedRates}>{dc('typedRatesNote')}</p>
  {/if}
  {#if notice}<p class="draft-currency__notice" role="status" data-draft-currency-notice>{notice}</p>{/if}
  <InvoiceFxPanel
    {locale}
    functionalCurrency={panel.functionalCurrency}
    applied={panel.applied}
    issuerId={panel.issuerId}
    rows={panel.rows}
    disabled={busy}
    onApply={change}
  />
</section>

<style>
  .draft-currency {
    display: grid;
    gap: 0.5rem;
    margin-top: 0.75rem;
    min-width: 0;
  }
  .draft-currency h3 {
    margin: 0;
    font-size: 1rem;
  }
  .draft-currency p {
    margin: 0;
  }
  .draft-currency__muted {
    color: var(--ja-text-muted, #6b6b62);
    font-size: 0.9rem;
  }
  .draft-currency__notice {
    font-weight: 600;
  }
</style>
