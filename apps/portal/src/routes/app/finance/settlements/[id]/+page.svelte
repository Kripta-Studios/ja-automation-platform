<script lang="ts">
  import { base } from '$app/paths';
  import { normalizePortalLocale } from '$lib/portal-i18n';
  import { formatPortalMoney } from '$lib/i18n/format';
  import type { PageProps } from './$types';
  let { data, form }: PageProps = $props();
  const copy = {
    es: { title: 'Reabrir liquidación', amount: 'Importe liquidado', paid: 'Pagado', help: 'Se reabrirán todas las líneas de esta persona y período. Corrige las horas y vuelve a liquidar el período en Finanzas.', reason: 'Motivo de la reapertura', confirm: 'Confirmo la reapertura de todas las líneas indicadas.', finance: 'Ver liquidaciones y pagos', saved: 'Liquidación reabierta. Ya puedes corregir las horas.', stale: 'La liquidación ha cambiado. Revisa los importes y confirma de nuevo.', invalid: 'Escribe un motivo de al menos tres caracteres y confirma el impacto.', inactive: 'Esta liquidación ya no está cerrada.', finalized: 'Hay una revisión contable finalizada que requiere una rectificación contable.', payment: 'Hay un pago registrado. Comprueba el desembolso en Finanzas. Registra una reversión solo si el pago fue devuelto o se anotó por error.' },
    pt: { title: 'Reabrir acerto', amount: 'Valor do acerto', paid: 'Pago', help: 'Todas as linhas desta pessoa e período serão reabertas. Corrija as horas e volte a fechar o período em Finanças.', reason: 'Motivo da reabertura', confirm: 'Confirmo a reabertura de todas as linhas indicadas.', finance: 'Ver acertos e pagamentos', saved: 'Acerto reaberto. Já pode corrigir as horas.', stale: 'O acerto mudou. Reveja os valores e confirme novamente.', invalid: 'Indique um motivo com pelo menos três caracteres e confirme o impacto.', inactive: 'Este acerto já não está fechado.', finalized: 'Existe uma revisão contabilística finalizada que exige uma retificação contabilística.', payment: 'Existe um pagamento registado. Verifique o desembolso em Finanças. Registe uma reversão apenas se o pagamento foi devolvido ou registado por engano.' },
    en: { title: 'Reopen settlement', amount: 'Settled amount', paid: 'Paid', help: 'This will reopen every line for this person and period. Correct the hours, then settle the period again in Finance.', reason: 'Reason for reopening', confirm: 'I confirm reopening every line shown.', finance: 'View settlements and payments', saved: 'Settlement reopened. You can now correct the hours.', stale: 'The settlement changed. Review the amounts and confirm again.', invalid: 'Enter a reason of at least three characters and confirm the impact.', inactive: 'This settlement is no longer finalized.', finalized: 'A final accounting revision requires an accounting adjustment.', payment: 'There is a recorded payment. Check the disbursement in Finance. Record a reversal only if the payment was returned or entered in error.' },
  } as const;
  const locale = $derived(normalizePortalLocale(data.locale));
  const c = $derived(copy[locale]);
  const s = $derived(data.settlement);
  const finance = $derived(`${base}/app/finance?view=economic&source=settlements&project=${encodeURIComponent(s.target.project_id)}&lang=${locale}#compensation-settlement-${encodeURIComponent(data.id)}`);
</script>
<svelte:head><title>{c.title}</title></svelte:head>
<section class="detail-panel" data-owner-settlement>
  <h1>{c.title}</h1>
  <p>{s.workerName} · {s.projectName} · {s.target.period_start} – {s.target.period_end}</p>
  {#each s.rows as row (row.id)}
    <p>{c.amount}: {formatPortalMoney(BigInt(row.amount), locale, row.currency)} · {c.paid}: {formatPortalMoney(BigInt(row.paid), locale, row.currency)}</p>
  {/each}
  {#if form?.result === 'saved'}
    <p role="status">{c.saved}</p>
  {:else if s.blocked}
    <p role="status">{s.blocked === 'paid' ? c.payment : s.blocked === 'finalized' ? c.finalized : c.inactive}</p>
  {:else}
    <form method="POST">
      <p>{c.help}</p>
      {#if form?.result === 'stale' || form?.result === 'invalid'}<p role="alert">{c[form.result]}</p>{/if}
      <input type="hidden" name="fingerprint" value={s.fingerprint} />
      <label>{c.reason}<textarea name="reason" minlength="3" maxlength="2000" required></textarea></label>
      <label><input type="checkbox" name="confirmed" value="yes" required /> {c.confirm}</label>
      <button type="submit">{c.title}</button>
    </form>
  {/if}
  {#if data.entryId}
    <a href={`${base}/app/time/${encodeURIComponent(data.entryId)}?lang=${locale}`}>
      {locale === 'es' ? 'Volver al registro de horas' : locale === 'pt' ? 'Voltar ao registo de horas' : 'Return to time entry'}
    </a>
  {/if}
  <a href={finance}>{c.finance}</a>
</section>
<style>
  form { display: grid; gap: .75rem; max-width: 42rem; }
  textarea { display: block; width: 100%; }
  button { justify-self: start; }
  section > a { display: inline-block; margin-top: 1rem; }
</style>
