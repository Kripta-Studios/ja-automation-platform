<script lang="ts">
  import { afterNavigate, goto, invalidateAll, replaceState } from '$app/navigation';
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import ProjectRecordEditSheet from '$lib/portal/sections/ProjectRecordEditSheet.svelte';
  import { base } from '$app/paths';
  import { translateControlledValue } from '$lib/i18n/controlled-values';
  import { paymentMoney } from '$lib/portal/payment-money';
  import { READY_SELECTION_LIMIT } from '$lib/portal/ready-selection';
  import { readyInvoiceHref, readyDetailCopy, readyRuleGroups } from '$lib/portal/ready-detail';
  import type { PageData } from './$types';
  let { data }: { data: PageData } = $props();
  let hydrated = $state(false);
  onMount(() => { hydrated = true; });
  const locale = $derived(data.locale === 'es' ? 'es' : data.locale === 'pt' ? 'pt' : 'en');
  const copy = $derived(readyDetailCopy[locale]);
  type Source = Extract<PageData, { kind: 'project' }>['sources'][number];
  let choices = $state<Record<string, string[]>>({});
  let editing = $state<{
    project: string;
    row: Source;
    kind: 'hours' | 'expenses';
  } | null>(null);
  function openSource(project: string, row: Source) {
    editing = { project, row, kind: row.type === 'time' ? 'hours' : 'expenses' };
  }
  afterNavigate(() => {
    if (data.kind !== 'project' || !data.canManageSources || data.editIndex < 0) return;
    const row = data.sources[data.editIndex];
    if (row) openSource(data.projectId, row);
  });
  function clearedEditorUrl() {
    const url = new URL(page.url);
    url.searchParams.delete('editSource');
    url.searchParams.delete('sourceType');
    return url;
  }
  function closeEditor() {
    editing = null;
    if (page.url.searchParams.has('editSource')) replaceState(clearedEditorUrl(), page.state);
  }
  const choiceKey = (row: Source) => JSON.stringify([row.type, row.id, row.version, row.amount]);
  function selectedRows(project: string, rows: Source[]): Source[] {
    const saved = choices[project];
    if (!saved) return rows;
    const keys = new Set(saved);
    return rows.filter((row) => keys.has(choiceKey(row)));
  }
  function toggleRow(project: string, rows: Source[], row: Source, checked: boolean) {
    const key = choiceKey(row);
    const others = selectedRows(project, rows).map(choiceKey).filter(candidate => candidate !== key);
    choices[project] = checked ? [...others, key] : others;
  }
  let removedHour = $state<{project:string; id:string} | null>(null);
  async function sourceChanged(operation: string) {
    const changed = editing;
    const previous = changed ? choices[changed.project] : undefined;
    if (page.url.searchParams.has('editSource')) {
      await goto(clearedEditorUrl(), { replaceState: true, invalidateAll: true, noScroll: true });
    } else await invalidateAll();
    if (!changed) return;
    const sources = data.kind === 'project'
      ? data.sources
      : data.groups.flatMap(group => group.projects.filter(project => project.id === changed.project).flatMap(project => project.sources));
    const replacement = sources.find(row => row.id === changed.row.id && row.type === changed.row.type && row.canSelectForInvoice);
    if (changed.kind === 'hours' && (operation === 'edit' || operation === 'edit_and_approve')) {
      removedHour = sources.some(row => row.type === 'time' && row.id === changed.row.id)
        ? null : {project: changed.project, id: changed.row.id};
    }
    if (!previous?.includes(choiceKey(changed.row))) return;
    choices[changed.project] = [
      ...previous.filter(key => key !== choiceKey(changed.row)),
      ...(replacement ? [choiceKey(replacement)] : []),
    ];
  }
  const hours = (minutes: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(minutes / 60);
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
  function showItems(id: string) {
    const details = document.getElementById('ready-items-' + id);
    if (details instanceof HTMLDetailsElement) {
      details.open = true;
      details.querySelector('summary')?.focus();
    }
  }
  const recordHref = (type: string, id: string) =>
    type === 'time' || type === 'expense'
      ? `${base}/app/${type === 'expense' ? 'expenses' : 'time'}/${encodeURIComponent(id)}?lang=${locale}`
      : null;
</script>

<svelte:head><title>{copy.title} · J&amp;A</title></svelte:head>
{#snippet projectRows(
  id: string,
  name: string,
  currency: string,
  amount: string,
  rows: Source[],
  expanded: boolean,
)}
  {@const selectable = rows.filter((row) => row.canSelectForInvoice)}
  {@const selected = selectedRows(id, selectable)}
  {@const selectedKeys = new Set(selected.map(choiceKey))}
  {@const invoiceHref = data.canCreateInvoice
    ? readyInvoiceHref(base, locale, id, currency, selected)
    : ''}
  {@const selectedTotal = selected
    .reduce((total, row) => total + BigInt(row.amount), 0n)
    .toString()}
  <article class="ready-project" data-ready-project={id}>
    <header>
      <h3 id={`ready-heading-${id}`}>
        <a href={`${base}/app/projects/${encodeURIComponent(id)}?lang=${locale}`}>{name}</a>
      </h3>
      <strong><button class="ready-amount" type="button" aria-controls={'ready-items-' + id} onclick={() => showItems(id)}>{fmt(amount, currency)}</button></strong>
    </header>
    <details id={'ready-items-' + id} open={expanded}>
      <summary>{copy.items} ({rows.length})</summary>
      {#if rows.length}
        {#if data.canCreateInvoice}
          {#if selectable.length !== rows.length}<p>{copy.selectSourcesOnly}</p>{/if}
          <label class="ready-check">
            <input
              type="checkbox"
              disabled={!selectable.length}
              data-ready-select-all={id}
              checked={selectable.length > 0 && selected.length === selectable.length}
              indeterminate={selected.length > 0 && selected.length < selectable.length}
              onchange={(event) =>
                (choices[id] = event.currentTarget.checked ? selectable.map(choiceKey) : [])}
            />
            {copy.selectAll}
          </label>
        {/if}
        <div class="table-wrap">
          <table>
            <caption>{copy.items} · {name}</caption>
            <thead
              ><tr>
                {#if data.canCreateInvoice}<th scope="col">{copy.select}</th>{/if}
                <th scope="col">{copy.day}</th><th scope="col">{copy.source}</th>
                <th scope="col">{copy.person}</th><th scope="col">{copy.amount}</th>
              </tr></thead
            >
            <tbody>
              {#each rows as row}
                {@const href = recordHref(row.type, row.id)}
                <tr data-ready-source={row.id}>
                  {#if data.canCreateInvoice}
                    <td
                      ><input
                        type="checkbox"
                        aria-label={`${copy.select} · ${sourceLabel(row.type)} · ${row.day} · ${row.worker} · ${fmt(row.amount, currency)}`}
                        disabled={!row.canSelectForInvoice}
                        checked={selectedKeys.has(choiceKey(row))}
                        onchange={(event) =>
                          toggleRow(id, selectable, row, event.currentTarget.checked)}
                      /></td
                    >
                  {/if}
                  <td>{row.day || copy.undated}</td>
                  <td>
                    {#if href}<a {href}>{sourceLabel(row.type)}</a>{:else}{sourceLabel(
                        row.type,
                      )}{/if}
                    {#if row.description}
                      {' · '}{row.description}{/if}
                    {#if row.type === 'milestone' || row.type === 'minimum_top_up'}
                      <small>{row.type === 'milestone' ? copy.milestoneHelp : copy.minimumHelp}</small>
                    {/if}
                    {#if row.type === 'time' || row.type === 'minimum_top_up'}
                      {#each row.rates as rate}
                        {@const rateHref = href ?? base + '/app/projects/' + encodeURIComponent(id) + '/calculation?' + new URLSearchParams({ periodStart: row.day, periodEnd: row.day, ...(row.workerId ? { person: row.workerId } : {}), lang: locale }) + '#daily-minimum-adjustments'}
                        <small><a data-ready-rate={row.id} href={rateHref}>{#if rate.category}{translateControlledValue(
                              locale,
                              'timeCategory',
                              rate.category,
                            )} ·
                          {/if}{hours(rate.minutes)} h{#if rate.rateMinor !== null}
                            {' · '}{fmt(rate.rateMinor, currency)}
                            {rate.rateBasis === 'daily'
                              ? copy.daily
                              : rate.rateBasis === 'weekly'
                                ? copy.weekly
                                : rate.rateBasis === 'hourly'
                                  ? copy.hourly
                                  : ''}{/if}</a></small
                        >
                      {:else}
                        {#if row.minutes !== null}<small
                            >{#if row.category}{translateControlledValue(
                                locale,
                                'timeCategory',
                                row.category,
                              )} ·
                            {/if}{hours(row.minutes)} h</small
                          >{/if}
                      {/each}
                    {:else if row.type === 'expense' && row.receiptAmountMinor !== null}
                      {#if row.quantity !== null && row.unitAmountMinor !== null}
                        <small
                          >{row.quantity} × {fmt(row.unitAmountMinor, row.receiptCurrency)} = {fmt(
                            row.receiptAmountMinor,
                            row.receiptCurrency,
                          )}</small
                        >
                      {:else if row.receiptCurrency !== currency}
                        <small>{fmt(row.receiptAmountMinor, row.receiptCurrency)}</small>
                      {/if}
                    {/if}
                    {#if data.canManageSources && (row.type === 'time' || row.type === 'expense')}
                      <a
                        href={`${base}/app/finance/ready?${new URLSearchParams({ project: id, editSource: row.id, sourceType: row.type, lang: locale })}`}
                        class="text-button row-edit"
                        data-ready-edit={row.id}
                        onclick={(event) => {
                          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                          event.preventDefault();
                          openSource(id, row);
                        }}
                      >
                        {copy.editDelete}
                      </a>
                    {:else if data.canManageSources && row.type === 'milestone'}
                      <a
                        class="row-edit"
                        data-ready-edit={row.id}
                        href={`${base}/app/manage?${new URLSearchParams({ area: 'project_milestone', project: id, focus: row.id, lang: locale })}`}
                        >{copy.manageMilestone}</a
                      >
                    {:else if row.type === 'minimum_top_up'}
                      <a
                        class="row-edit"
                        data-ready-edit={row.id}
                        href={`${base}/app/projects/${encodeURIComponent(id)}/calculation?${new URLSearchParams({ periodStart: row.day, periodEnd: row.day, ...(row.workerId ? { person: row.workerId } : {}), lang: locale })}#daily-minimum-adjustments`}
                        >{copy.manageMinimum}</a
                      >
                      {#if data.canManageSources}
                        <a class="row-edit" href={`${base}/app/projects/${encodeURIComponent(id)}?${new URLSearchParams({ tab:'settings', assistantPane:'project-edit',lang:locale })}#project-client-minimum-hours`}>{copy.editMinimum}</a>
                      {/if}
                    {/if}
                  </td>
                  <td>{row.worker}</td>
                  <td>{#if href}<a href={href}>{fmt(row.amount, currency)}</a>{:else}{fmt(row.amount, currency)}{/if}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {:else}<p>{copy.empty}</p>{/if}
    </details>
    {#if data.canCreateInvoice && rows.length}
      <p data-ready-selected-total={id} aria-live="polite">
        {copy.selected} · <strong>{fmt(selectedTotal, currency)}</strong>
      </p>
      {#if invoiceHref}
        <a
          class="primary-button"
          aria-describedby={`ready-heading-${id}`}
          data-ready-create-invoice={id}
          href={invoiceHref}>{copy.createInvoice}</a
        >
      {:else if selected.length && selected.length <= READY_SELECTION_LIMIT && readyRuleGroups(selected).length > 1}
        <p>{copy.separateInvoices}</p>
        {#each readyRuleGroups(selected) as group}
          <a class="secondary-button" data-ready-group-invoice={id} href={readyInvoiceHref(base, locale, id, currency, group)}>
            {copy.createInvoice} · {[...new Set(group.map(row => sourceLabel(row.type)))].join(', ')} · {fmt(group.reduce((sum,row) => sum + BigInt(row.amount), 0n).toString(), currency)}
          </a>
        {/each}
      {:else}
        {#if selected.length > READY_SELECTION_LIMIT}<p>
            {copy.selectionLimit} · {READY_SELECTION_LIMIT}
          </p>{:else if selected.length}<p>{copy.incompatible}</p>{/if}
        <button type="button" class="primary-button" disabled data-ready-create-invoice={id}
          >{copy.createInvoice}</button
        >
      {/if}
    {/if}
  </article>
{/snippet}

<main class="ready-detail" data-ready-interactive={hydrated}>
  <h1>{copy.title}</h1>
  <p>{copy.help}</p>
  {#if removedHour && (data.kind !== 'project' || data.projectId === removedHour.project)}
    <p data-ready-recover-hour role="status">{copy.hourLeftReady}
      <a href={recordHref('time', removedHour.id)}>{copy.openEditedHour}</a>
    </p>
  {/if}
  {#if data.kind === 'project'}
    <h2><button class="ready-amount" type="button" aria-controls={'ready-items-' + data.projectId} onclick={() => showItems(data.projectId)}>{copy.total} · {fmt(data.total, data.currency)}</button></h2>
    {@render projectRows(data.projectId, data.name, data.currency, data.total, data.sources, true)}
  {:else}
    {#each data.groups as group (group.currency)}
      <h2><a data-ready-currency-total href={'#ready-currency-' + group.currency}>{group.currency} · {fmt(group.total, group.currency)}</a></h2>
      <div id={'ready-currency-' + group.currency} tabindex="-1">
      {#each group.projects as project (project.id)}
        {@render projectRows(
          project.id,
          project.name,
          group.currency,
          project.amount,
          project.sources,
          group.projects.length === 1,
        )}
      {/each}
      </div>
    {:else}<p>{copy.empty}</p>{/each}
  {/if}
</main>

{#if editing && data.canManageSources}
  <ProjectRecordEditSheet
    kind={editing.kind}
    target={{ id: editing.row.id, workerName: editing.row.worker, date: editing.row.day }}
    role="owner_admin"
    {locale}
    onchanged={sourceChanged}
    onclose={closeEditor}
  />
{/if}

<style>
  .ready-amount { color:inherit; font:inherit; border:0; background:none; cursor:pointer; text-decoration:underline; text-underline-offset:.2em; }
  .ready-check {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 44px;
  }
  .row-edit {
    display: block;
    min-height: 32px;
  }
  .ready-detail {
    padding: clamp(1rem, 3vw, 2rem);
    max-width: 72rem;
    margin-inline: auto;
  }
  .ready-project {
    padding: 1rem;
    margin-block: 0.75rem;
    border: 1px solid var(--ja-border, #d6dae0);
    border-radius: 0.6rem;
  }
  .ready-project header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }
  h3 {
    margin: 0;
  }
  summary {
    cursor: pointer;
    padding-block: 0.75rem;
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
    white-space: nowrap;
  }
  td small {
    display: block;
  }
  .primary-button {
    display: inline-flex;
    margin-top: 0.5rem;
  }
</style>
