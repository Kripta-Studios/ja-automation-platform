<script lang="ts">
  type Preview = {
    projectId: string;
    from: string;
    to: string;
    version: number;
    token: string;
    streams: {
      sourceId: string;
      stream: string;
      cadence: string;
      terms: number;
      currency: string;
      cutoff: number | null;
      includeExpenses: boolean;
    }[];
  };
  let {
    form,
    locale,
    projectId,
    t,
  }: { form: unknown; locale: string; projectId: string; t: (text: string) => string } = $props();
  const copy = (en: string, es: string, pt: string) =>
    locale.startsWith('es') ? es : locale.startsWith('pt') ? pt : en;
  function coverageError(message: string) {
    const translations: Record<string, [string, string]> = {
      'Choose an active project and a valid date on or after the project start.': [
        'Elige un proyecto activo y una fecha válida a partir de su inicio.',
        'Escolha um projeto ativo e uma data válida a partir do seu início.',
      ],
      'Choose a date before the earliest invoice rule.': [
        'Elige una fecha anterior a la primera regla de facturación.',
        'Escolha uma data anterior à primeira regra de faturação.',
      ],
      'Review the original hours and expense settings before extending coverage.': [
        'Revisa la configuración original de horas y gastos antes de ampliar la cobertura.',
        'Reveja a configuração original de horas e despesas antes de ampliar a cobertura.',
      ],
      'Choose an empty interval. Earlier rules, invoices, settlements or billing periods overlap this date range.':
        [
          'Elige un tramo vacío. Hay reglas, facturas, liquidaciones o períodos de facturación en esas fechas.',
          'Escolha um intervalo vazio. Existem regras, faturas, liquidações ou períodos de faturação nessas datas.',
        ],
      'Review the issuer assignment for the entire requested interval.': [
        'Comprueba que el emisor esté asignado durante todo el tramo.',
        'Verifique se o emissor está atribuído durante todo o intervalo.',
      ],
      'Review the tax profile for the entire requested interval.': [
        'Comprueba la vigencia del perfil fiscal durante todo el tramo.',
        'Verifique a vigência do perfil fiscal durante todo o intervalo.',
      ],
      'Choose dates outside the closed accounting period.': [
        'Elige fechas fuera del período contable cerrado.',
        'Escolha datas fora do período contabilístico encerrado.',
      ],
      'Billing settings changed. Preview the date range again.': [
        'La configuración ha cambiado. Revisa de nuevo el tramo antes de confirmar.',
        'A configuração mudou. Reveja o intervalo antes de confirmar.',
      ],
      'Preview the date range before confirming.': [
        'Revisa el tramo antes de confirmar.',
        'Reveja o intervalo antes de confirmar.',
      ],
    };
    const translated = translations[message];
    return translated ? copy(message, ...translated) : message;
  }
  let result = $derived(
    form as { historicalCoveragePreview?: Preview; historicalCoverageError?: string } | null,
  );
  let preview = $derived(
    result?.historicalCoveragePreview?.projectId === projectId
      ? result.historicalCoveragePreview
      : null,
  );
</script>

<details
  open={Boolean(preview || result?.historicalCoverageError)}
  data-historical-billing-coverage
>
  <summary
    >{copy(
      'Cover dates before the first invoice rule',
      'Cubrir fechas anteriores a la primera regla de facturación',
      'Cobrir datas anteriores à primeira regra de faturação',
    )}</summary
  >
  <p>
    {copy(
      'Choose the agreed start date. The earlier rules copy the original terms and cadence. Draft creation, issuing and sending are manual for this interval.',
      'Elige la fecha de inicio acordada. Las reglas anteriores copian las condiciones y la frecuencia originales. La creación, emisión y envío de facturas son manuales para este tramo.',
      'Escolha a data de início acordada. As regras anteriores copiam as condições e a frequência originais. A criação, emissão e envio de faturas são manuais neste intervalo.',
    )}
  </p>
  {#if result?.historicalCoverageError}<p role="alert">
      {coverageError(result.historicalCoverageError)}
    </p>{/if}
  <form method="POST" action="?/historicalBillingCoverage&tab=billing">
    <label
      >{copy('Start date', 'Fecha de inicio', 'Data de início')}
      <input type="date" name="startDate" required value={preview?.from ?? ''} /></label
    >
    <button name="stage" value="preview"
      >{copy('Preview coverage', 'Revisar cobertura', 'Pré-visualizar cobertura')}</button
    >
  </form>
  {#if preview}
    <p>
      {preview.from} – {preview.to} · {copy(
        'Setup version',
        'Versión de configuración',
        'Versão da configuração',
      )}
      {preview.version}
    </p>
    <ul>
      {#each preview.streams as stream (stream.sourceId)}
        <li>
          {stream.stream === 'expense'
            ? copy('Expenses', 'Gastos', 'Despesas')
            : stream.includeExpenses
              ? copy('Hours and expenses', 'Horas y gastos', 'Horas e despesas')
              : copy('Hours', 'Horas', 'Horas')} · {t(stream.cadence)} · {stream.currency} ·
          {copy('Payment terms (days)', 'Plazo de pago (días)', 'Prazo de pagamento (dias)')}
          {stream.terms}
          {#if stream.cutoff}
            · {copy('Cutoff day', 'Día de corte', 'Dia de corte')} {stream.cutoff}{/if}
        </li>
      {/each}
    </ul>
    <form method="POST" action="?/historicalBillingCoverage&tab=billing">
      <input type="hidden" name="startDate" value={preview.from} /><input
        type="hidden"
        name="version"
        value={preview.version}
      />
      <input type="hidden" name="token" value={preview.token} />
      <button name="stage" value="apply"
        >{copy(
          'Confirm earlier coverage',
          'Confirmar cobertura anterior',
          'Confirmar cobertura anterior',
        )}</button
      >
    </form>
  {/if}
</details>
