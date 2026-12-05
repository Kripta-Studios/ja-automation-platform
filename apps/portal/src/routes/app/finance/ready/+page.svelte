<script lang="ts">
  import { base } from '$app/paths';
  import { paymentMoney } from '$lib/portal/payment-money';
  import { readyDetailHref, readyDetailCopy } from '$lib/portal/ready-detail';
  import type { PageData } from './$types';
  let { data }: { data: PageData } = $props();
  const locale = $derived(data.locale === 'es' ? 'es' : data.locale === 'pt' ? 'pt' : 'en');
  const copy = $derived(readyDetailCopy[locale]);
  const fmt = (minor: string, currency: string) => paymentMoney(minor, currency, locale);
  function sourceLabel(type: string) {
    switch (type) {
      case 'time':
      case 'expense':
      case 'milestone':
      case 'minimum_top_up':
        return copy[type];
      default:
        return type;
    }
  }
  const recordHref = (type: string, id: string) =>
    type === 'time' || type === 'expense'
      ? `${base}/app/${type === 'expense' ? 'expenses' : 'time'}/${encodeURIComponent(id)}?lang=${locale}`
      : null;
</script>

<svelte:head><title>{copy.title} · J&amp;A</title></svelte:head>
<section class="ready-detail">
  <h1>{copy.title}</h1>
  <p>{copy.help}</p>
  {#if data.kind === 'project'}
    <h2>
      <a href={`${base}/app/projects/${encodeURIComponent(data.projectId)}?lang=${locale}`}
        >{data.name}</a
      >
    </h2>
    <p><strong>{copy.total} · {fmt(data.total, data.currency)}</strong></p>
    {#if data.sources.length}
      <div class="table-wrap">
        <table>
          <caption>{copy.link} · {data.name}</caption>
          <thead
            ><tr
              ><th scope="col">{copy.day}</th><th scope="col">{copy.source}</th><th scope="col"
                >{copy.person}</th
              ><th scope="col">{copy.amount}</th></tr
            ></thead
          >
          <tbody
            >{#each data.sources as row}
              {@const href = recordHref(row.type, row.id)}
              <tr
                ><td>{row.day}</td><td
                  >{#if href}<a {href}>{sourceLabel(row.type)}</a>{:else}{sourceLabel(
                      row.type,
                    )}{/if}{#if row.description}
                    {' '}· {row.description}{/if}</td
                ><td>{row.worker}</td><td>{fmt(row.amount, data.currency)}</td></tr
              >
            {/each}</tbody
          >
        </table>
      </div>
    {:else}<p>{copy.empty}</p>{/if}
  {:else}
    {#each data.groups as group}
      <h2>{group.currency} · {fmt(group.total, group.currency)}</h2>
      <table>
        <caption>{copy.link} · {group.currency}</caption>
        <thead><tr><th scope="col">{copy.project}</th><th scope="col">{copy.amount}</th></tr></thead
        >
        <tbody
          >{#each group.projects as project}
            <tr
              ><th scope="row"
                ><a href={readyDetailHref(base, locale, { project: project.id })}>{project.name}</a
                ></th
              ><td>{fmt(project.amount, group.currency)}</td></tr
            >
          {/each}</tbody
        >
      </table>
    {:else}<p>{copy.empty}</p>{/each}
  {/if}
</section>

<style>
  .ready-detail {
    padding: clamp(1rem, 3vw, 2rem);
    max-width: 72rem;
    margin-inline: auto;
  }
  .table-wrap {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  caption,
  th,
  td {
    padding: 0.65rem;
    text-align: start;
  }
  td,
  th {
    border-bottom: 1px solid var(--ja-border, #d6dae0);
  }
  td:last-child,
  th:last-child {
    text-align: end;
    font-variant-numeric: tabular-nums;
  }
</style>
