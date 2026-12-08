<script lang="ts">
  import { reportMoneyLines, reportMoneyCopy, type ReportMoneyMetric } from './report-money-lines';
  import type { PortalLocale } from '../portal-i18n';
  let {
    metric,
    report,
    total,
    label,
    locale,
    t,
    money,
  }: {
    metric: ReportMoneyMetric;
    report: Record<string, unknown>;
    total: unknown;
    label: string;
    locale: PortalLocale;
    t: (key: string) => string;
    money: (value: unknown) => string;
  } = $props();
  const lines = $derived(reportMoneyLines(report, metric, t));
  const sum = $derived(lines.reduce((acc, row) => acc + BigInt(row.amount), 0n).toString());
  const copy = $derived(reportMoneyCopy[locale]);
</script>

<details data-report-money={metric}>
  <summary aria-label={label + ' · ' + money(total)}><strong class="ja-money">{money(total)}</strong></summary>
  <p>{copy[0] + (report.snapshotVersion ? ' · v' + report.snapshotVersion : '')}</p>
  <ul>
    {#each lines as line}<li data-source-minor={line.amount}>
        <span>{line.label}</span><b class="ja-money">{money(line.amount)}</b>
      </li>{/each}
  </ul>
  {#if sum !== String(total)}<p>{copy[1]} · {money(sum)}</p>{/if}
  <p data-report-money-total={total}>{copy[2]} · {money(total)}</p>
</details>

<style>
  summary {
    cursor: pointer;
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }
  ul {
    list-style: none;
    padding: 0;
  }
  li {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 0.5rem;
    padding-block: 0.3rem;
    overflow-wrap: break-word;
  }
  /* The label takes the squeeze (wraps between words); the amount stays whole. */
  li > span {
    min-width: 0;
  }
  li > b {
    flex-shrink: 0;
  }
</style>
