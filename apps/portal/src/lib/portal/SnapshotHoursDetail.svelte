<script lang="ts">
  import { localeDecimalHoursFromMinutes } from './minute-hours';
  import { snapshotHourLines, type SnapshotHourMetric } from './snapshot-hour-lines';
  import type { PortalLocale } from '$lib/portal-i18n';
  let {
    report,
    metric,
    total,
    internal,
    locale,
    label,
    category,
  }: {
    report: Record<string, unknown>;
    metric: SnapshotHourMetric;
    total: unknown;
    internal: boolean;
    locale: PortalLocale;
    label: string;
    category: (key: string) => string;
  } = $props();
  const lines = $derived(snapshotHourLines(report, metric, internal));
  const sum = $derived(lines.reduce((acc, row) => acc + row.minutes, 0));
  const h = (minutes: unknown) => localeDecimalHoursFromMinutes(minutes ?? 0, locale) + ' h';
  const words = $derived(
    (
      {
        en: [
          'Saved report',
          'Daily minimum adjustment',
          'Snapshot detail available',
          'Report total',
        ],
        es: [
          'Informe guardado',
          'Ajuste por mínimo diario',
          'Detalle disponible en la versión guardada',
          'Total del informe',
        ],
        pt: [
          'Relatório salvo',
          'Ajuste do mínimo diário',
          'Detalhes disponíveis na versão salva',
          'Total do relatório',
        ],
      } as const
    )[locale],
  );
</script>

<details data-period-hour-detail={metric}>
  <summary aria-label={label + ' · ' + h(total)}><strong>{h(total)}</strong></summary>
  <div>
    <p>
      {words[0] + (report.snapshotVersion ? ' · v' + report.snapshotVersion : '')}
    </p>
    <ul>
      {#each lines as line}
        <li data-snapshot-minutes={line.minutes}>
          <span
            >{line.date} · {line.worker} · {line.minimum ? words[1] : category(line.category)}</span
          >{#if line.sourceId}<a href={'#snapshot-row-' + line.sourceId}>{h(line.minutes)}</a>{:else}<strong>{h(line.minutes)}</strong>{/if}
        </li>
      {/each}
    </ul>
    {#if sum !== Number(total ?? 0)}<p>{words[2]} · {h(sum)}</p>{/if}
    <p>{words[3]} · {h(total)}</p>
  </div>
</details>

<style>
  summary {
    cursor: pointer;
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }
  details > div {
    margin-block: 0.5rem;
    overflow-wrap: anywhere;
  }
  ul {
    list-style: none;
    padding: 0;
  }
  li {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.7rem;
    padding-block: 0.3rem;
  }
  li strong {
    white-space: nowrap;
  }
</style>
