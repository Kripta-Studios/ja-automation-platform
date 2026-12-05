<script lang="ts">
  import { base } from '$app/paths';
  import type { PortalLocale } from '$lib/portal-i18n';

  let { locale, currency, projectId, issuerId, display, openStream }: {
    locale: PortalLocale;
    currency: string;
    projectId: string;
    issuerId?: string | null;
    display?: string;
    openStream?: () => void;
  } = $props();
  const id = $props.id();
  let open = $state(false);
  let panel: HTMLSpanElement;
  const translations = {
    en: ['Invoice currency', 'Client hourly rates and invoice totals use the billing stream’s currency, set from the project. Its issuer and tax profile must use the same currency.', 'Keep the original currency on each receipt. Confirm its converted value before billing it to the client.', 'Project billing', 'Billing stream settings', 'Issuer settings', 'Review receipt conversions'],
    es: ['Moneda de la factura', 'Las tarifas por hora del cliente y los totales de la factura usan la moneda del proyecto asignada al flujo de facturación. El emisor y el perfil fiscal deben usar esa misma moneda.', 'Conserva la moneda original de cada recibo. Confirma su importe convertido antes de facturarlo al cliente.', 'Facturación del proyecto', 'Configuración del flujo de facturación', 'Configuración del emisor', 'Revisar conversiones de recibos'],
    pt: ['Moeda da fatura', 'As tarifas horárias do cliente e os totais da fatura usam a moeda do projeto atribuída ao fluxo de faturação. O emitente e o perfil fiscal têm de usar essa mesma moeda.', 'Mantém a moeda original de cada recibo. Confirma o valor convertido antes de o faturar ao cliente.', 'Faturação do projeto', 'Definições do fluxo de faturação', 'Definições do emitente', 'Rever conversões de recibos'],
  } as const;
  const copy = $derived(translations[locale]);
</script>

<button type="button" class="currency-trigger" popovertarget={id} aria-expanded={open} aria-controls={id} aria-label={`${display ?? currency} · ${copy[0]}`}>
  {display ?? currency}
</button>
<span bind:this={panel} {id} popover="auto" class="currency-panel" ontoggle={(event) => open = event.newState === 'open'}>
  <b>{copy[0]} · {currency}</b>
  <span class="paragraph">{copy[1]}</span>
  <a href={`${base}/app/projects/${encodeURIComponent(projectId)}?tab=billing&lang=${locale}#project-panel-billing`}>{copy[3]}</a>
  {#if openStream}
    <button type="button" onclick={() => { panel.hidePopover(); openStream?.(); }}>{copy[4]}</button>
  {/if}
  {#if issuerId}
    <a href={`${base}/app/billing?view=setup&setup=entity&issuerSettings=${encodeURIComponent(issuerId)}&lang=${locale}#issuer-settings-${encodeURIComponent(issuerId)}`}>{copy[5]}</a>
  {/if}
  <span class="paragraph">{copy[2]}</span>
  <a href={`${base}/app/finance/conversions?lang=${locale}`}>{copy[6]}</a>
</span>

<style>
  .currency-trigger, .currency-panel button {
    background: transparent;
    border: 0;
    padding: 0;
    color: inherit;
    font: inherit;
    text-decoration: underline dotted;
    text-underline-offset: .2em;
    cursor: pointer;
  }
  .currency-panel {
    width: min(24rem, calc(100vw - 3rem));
    max-height: 80vh;
    overflow: auto;
    border: 1px solid var(--ja-border, #cbd5e1);
    border-radius: .6rem;
    padding: 1rem;
    background: var(--ja-surface, white);
    color: var(--ja-ink, #172033);
    text-align: start;
    font: 400 .95rem/1.5 system-ui, sans-serif;
  }
  .currency-panel .paragraph { display: block; margin: .65rem 0; }
  .currency-panel a, .currency-panel button { display: block; width: fit-content; margin-block: .4rem; text-decoration: underline; }
</style>
