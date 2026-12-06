<script lang="ts">
  /**
   * R2 (plan 06, section 10): the project's Hours or Expenses by state, Owner/Finance only.
   * State chips with counts (zero hidden; a second line for invoiced outside and paid to the
   * worker), a totals strip for the filter, 25 rows per page newest first, the actions each row
   * allows (blocked rows say why, with their fix button), and the bulk bar: the Hours overview
   * bar (TimeOverviewBulk, same "Untick these" and fix buttons) for hours, ExpenseBulkBar for
   * expenses. Row "Edit" opens the record's Owner panel in a sheet (R2 follow-up, §10.2
   * point 4): no page change, and after a save the list reloads in place.
   */
  import { enhance } from '$app/forms';
  import { base } from '$app/paths';
  import { page } from '$app/stores';
  import { invalidateAll } from '$app/navigation';
  import ProjectRecordEditSheet from './ProjectRecordEditSheet.svelte';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { clockHoursFromMinutes } from '$lib/portal/minute-hours';
  import { paymentMoney } from '$lib/portal/payment-money';
  import { projectRecordsText, type ProjectRecordsCopyKey } from '$lib/portal/project-records-copy';
  import { timeBulkBlockText } from '$lib/portal/time-bulk-copy';
  import {
    expenseOwnerControlsText,
    expenseOwnerBlockText,
    expenseOwnerFixLabel,
  } from '$lib/portal/expense-owner-controls-copy';
  import TimeOverviewBulk from './TimeOverviewBulk.svelte';
  import ExpenseBulkBar from './ExpenseBulkBar.svelte';
  import type { ExpenseSelectable } from '../expense-overview-types';
  import { OverviewSelection } from './time-overview-selection.svelte';
  import type { OverviewBulkOp, OverviewSelectable } from '../time-overview-types';

  type Block = {
    code: string;
    invoice: { id: string; number: string; state: string } | null;
    fix: { action: string; href: string | null } | null;
  } | null;
  type Row = {
    id: string;
    version: number;
    workerId: string;
    workerName: string;
    date: string;
    category: string;
    state: string;
    outside: boolean;
    settled: boolean;
    minutes: number | null;
    amountMinor: number | null;
    currency: string | null;
    invoiceId?: string | null;
    linkedDraft: { id: string; version: number } | null;
    ops: Record<string, Block>;
  };
  type Records = {
    kind: 'hours' | 'expenses';
    filter: string;
    person: string;
    page: number;
    pageSize: number;
    week: { weekStart: string; weekEnd: string } | null;
    total: number;
    counts: Record<'hours' | 'expenses', Record<string, number>>;
    rows: Row[];
    totals: Array<{ key: string; value: number }>;
    hourCategory?: string;
    canOwner: boolean;
  };

  let {
    records,
    kind,
    locale,
    projectLabel,
    categoryLabel = (value: string) => value,
  }: {
    records: Records;
    kind: 'hours' | 'expenses';
    locale: PortalLocale;
    projectLabel: string;
    categoryLabel?: (value: string) => string;
  } = $props();

  const rc = (key: ProjectRecordsCopyKey, params: Record<string, string | number> = {}) =>
    projectRecordsText(locale, key, params);
  const money = (minor: number, currency: string) =>
    paymentMoney(minor, currency, locale === 'pt' ? 'pt-BR' : locale);
  const stateLabels: Record<string, ProjectRecordsCopyKey> = {
    submitted: 'stWaiting',
    needs_changes: 'stSentBack',
    draft: 'stNotSent',
    approved: 'stApproved',
    on_draft: 'stOnDraft',
    invoiced: 'stInvoiced',
    rejected: 'stRejected',
    outside: 'stOutside',
    settled: 'stSettled',
    hours_invoiced: 'hoursInvoiced',
    hours_not_invoiced: 'hoursNotInvoiced',
  };
  const mainStates = [
    'submitted',
    'needs_changes',
    'draft',
    'approved',
    'on_draft',
    'invoiced',
    'rejected',
  ];
  const flagStates = ['outside', 'settled'];
  const counts = $derived(records.counts[kind]);
  const visible = $derived(records.kind === kind);
  const pages = $derived(Math.max(1, Math.ceil(records.total / records.pageSize)));
  const empty = $derived(Object.values(counts).every((count) => !count));

  function href(changes: Record<string, string | null>): string {
    const url = new URL($page.url);
    url.searchParams.set('tab', kind);
    if ('state' in changes) url.searchParams.delete('hourCategory');
    for (const [key, value] of Object.entries(changes))
      if (value === null || value === '') url.searchParams.delete(key);
      else url.searchParams.set(key, value);
    if (!('page' in changes)) url.searchParams.delete('page');
    return `${url.pathname}${url.search}`;
  }
  const recordHref = (row: Row) =>
    `${base}/app/${kind === 'hours' ? 'time' : 'expenses'}/${encodeURIComponent(row.id)}?lang=${encodeURIComponent(locale)}`;

  const bulkOps: OverviewBulkOp[] = ['mark_external', 'revert_external', 'reopen', 'delete', 'edit'];
  const canStart = (row: Row, operation: string) => {
    const block = row.ops[operation];
    return block === null || (block?.fix?.action === 'release_draft' && operation !== 'revert_external' && (operation !== 'classify' && (records.canOwner || operation === 'mark_external')));
  };
  const allowed = (row: Row, list: readonly string[]) => list.filter((op) => canStart(row, op));
  /** The most telling reason a row cannot be changed (shown greyed before any click). */
  const reasonOf = (row: Row): Block => {
    const order = ['edit', 'delete', 'reopen', 'mark_external'];
    const first = order
      .map((op) => row.ops[op])
      .find((block) => block && block.code !== 'owner_only');
    return first ?? null;
  };
  const blockText = (block: NonNullable<Block>) =>
    kind === 'hours'
      ? timeBulkBlockText(locale, block.code, { number: block.invoice?.number ?? '' })
      : expenseOwnerBlockText(locale, block.code, { number: block.invoice?.number ?? '' });

  // In-place edit: the row's Owner panel in a sheet.
  let editing = $state<{ id: string; workerName: string; date: string } | null>(null);
  let savedNotice = $state(false);
  let canUndo = $state(false);
  const opensSheet = (row: Row) =>
    (records.canOwner && canStart(row, 'edit')) ||
    row.ops.mark_external === null ||
    row.ops.revert_external === null;
  function openEdit(row: Row) {
    savedNotice = false;
    editing = { id: row.id, workerName: row.workerName, date: row.date };
  }
  async function afterChange(operation: string) {
    canUndo = kind === 'expenses' && operation === 'voided';
    await invalidateAll();
    savedNotice = true;
  }

  // Hours: the Hours overview selection and bar.
  const selection = new OverviewSelection();
  const selectable = (row: Row): OverviewSelectable => ({
    id: row.id,
    version: row.version,
    minutes: row.minutes ?? 0,
    project_id: '',
    project_label: projectLabel,
    work_date: row.date,
    worker_name: row.workerName,
    ops: allowed(row, bulkOps) as OverviewBulkOp[],
  });
  const workers = $derived(Object.fromEntries(records.rows.map((row) => [row.id, row.workerId])));
  $effect(() => {
    if (kind === 'hours' && visible) selection.refresh(records.rows.map(selectable), false);
  });

  const billingHours = $derived(kind === 'hours' && ['hours_invoiced', 'hours_not_invoiced'].includes(records.filter));
  const hourInvoiceScope = $derived([String($page.params.id), records.filter, records.person, records.hourCategory ?? '', records.week?.weekStart ?? ''].join('/'));
  let pickedHourScope = $state('');
  let hourPicks = $state<Record<string, Row>>({});
  const pickedHours = $derived(pickedHourScope === hourInvoiceScope ? Object.values(hourPicks) : []);
  const canInvoice = (row: Row) => records.filter === 'hours_not_invoiced' && row.state === 'approved' && !row.invoiceId && !row.outside;
  const selectableHours = $derived(records.rows.filter(canInvoice));
  function pickHours(rows: Row[], checked: boolean) {
    const next = pickedHourScope === hourInvoiceScope ? { ...hourPicks } : {};
    for (const row of rows) {
      if (checked) next[row.id] = row;
      else delete next[row.id];
    }
    hourPicks = next;
    pickedHourScope = hourInvoiceScope;
  }
  const pickedHourInvoiceHref = $derived.by(() => {
    if (!pickedHours.length) return '';
    const dates = pickedHours.map(row => row.date).sort();
    const params = new URLSearchParams({ project: String($page.params.id), mode: 'selected-hours',
      periodStart: dates[0]!, periodEnd: dates[dates.length - 1]!, lang: locale });
    const selection = pickedHours.map(row => row.id + ':' + row.version).join(',');
    return `${base}/app/billing?${params}#hours=${encodeURIComponent(selection)}`;
  });

  // Expenses: a local selection for ExpenseBulkBar.
  let expenseSelected = $state<Record<string, ExpenseSelectable>>({});
  const expenseSelectable = (row: Row): ExpenseSelectable => ({
    id: row.id,
    version: row.version,
    amountMinor: row.amountMinor ?? 0,
    currency: row.currency ?? '',
    date: row.date,
    workerId: row.workerId,
    workerName: row.workerName,
    ops: allowed(row, [
      'classify',
      'mark_external',
      'revert_external',
      'reopen',
      'delete',
      'edit',
    ]) as ExpenseSelectable['ops'],
  });
  const isSelected = (row: Row) =>
    kind === 'hours' ? selection.has(row.id) : Object.hasOwn(expenseSelected, row.id);
  function toggle(row: Row, on: boolean) {
    if (kind === 'hours') selection.toggle(selectable(row), on);
    else if (on) expenseSelected = { ...expenseSelected, [row.id]: expenseSelectable(row) };
    else {
      const next = { ...expenseSelected };
      delete next[row.id];
      expenseSelected = next;
    }
  }
  const selectableRows = $derived(
    records.rows.filter((row) =>
      kind === 'hours'
        ? allowed(row, bulkOps).length > 0
        : allowed(row, ['classify', 'mark_external', 'revert_external', 'reopen', 'delete', 'edit']).length > 0,
    ),
  );
  const pageSelected = $derived(
    selectableRows.length > 0 && selectableRows.every((row) => isSelected(row)),
  );
  function togglePage(on: boolean) {
    for (const row of selectableRows) toggle(row, on);
  }
</script>

<div class="prt" data-project-records={kind}>
  <form method="GET" action={$page.url.pathname} class="prt-week" data-project-review-week>
    <input type="hidden" name="tab" value={kind} />
    <input type="hidden" name="lang" value={locale} />
    {#if $page.url.searchParams.has('state')}<input type="hidden" name="state" value={records.filter} />{/if}
    {#if records.person}<input type="hidden" name="person" value={records.person} />{/if}
    <label>{rc('reviewWeek')} <input type="date" name="reviewWeek" value={records.week?.weekStart ?? ''} required /></label>
    <button class="secondary-button" type="submit">{rc('showWeek')}</button>
    {#if records.week}
      <span>{records.week.weekStart} – {records.week.weekEnd}</span>
      <a href={href({ reviewWeek: null })}>{rc('allDates')}</a>
    {/if}
  </form>
  {#if visible && typeof $page.form?.projectRecordSent === 'boolean'}
    {#if $page.form.projectRecordSent}
      <p class="visually-hidden" role="status" data-project-record-sent>{rc('recordSent')}</p>
    {:else}
      <p role="alert">{rc('sendFailed')}</p>
    {/if}
  {/if}
  {#if empty}
    <p class="empty-state">{kind === 'hours' ? rc('tabEmptyHours') : rc('tabEmptyExpenses')}</p>
  {:else}
    <nav
      class="prt-states"
      aria-label={kind === 'hours' ? rc('chipsLabel') : rc('chipsLabelExpenses')}
      data-project-record-states
    >
      <ul>
        {#each mainStates.filter((state) => counts[state]) as state (state)}
          <li>
            <a
              class="prt-chip"
              class:is-active={visible && records.filter === state}
              aria-current={visible && records.filter === state ? 'true' : undefined}
              href={href({ state })}
              data-project-record-state={state}
              >{rc(stateLabels[state]!)} <strong>{counts[state]}</strong></a
            >
          </li>
        {/each}
      </ul>
      {#if flagStates.some((state) => counts[state])}
        <ul class="prt-flags" aria-label={rc('flagsLabel')}>
          {#each flagStates.filter((state) => counts[state]) as state (state)}
            <li>
              <a
                class="prt-chip is-small"
                class:is-active={visible && records.filter === state}
                href={href({ state })}
                data-project-record-state={state}
                >{rc(stateLabels[state]!)} <strong>{counts[state]}</strong></a
              >
            </li>
          {/each}
        </ul>
      {/if}
    </nav>

    {#if visible}
      {#if kind === 'hours' && records.hourCategory}
        <p id="project-filtered-hours">{categoryLabel(records.hourCategory)} · {rc(records.total === 1 ? 'matchedEntriesOne' : 'matchedEntries',{count:records.total})} · {rc(stateLabels[records.filter] ?? 'stApproved')} · {records.week ? records.week.weekStart+' → '+records.week.weekEnd : rc('allDates')} · <a href={href({hourCategory:null})}>{rc('clearCategory')}</a></p>
      {/if}
      {#if kind === 'hours'}<TimeOverviewBulk part="banner" {locale} {selection} />{/if}
      {#if savedNotice}
        <p class={canUndo ? 'prt-saved' : 'visually-hidden'} role="status" data-project-record-saved>
          <span class="visually-hidden">{rc('editSheetSaved')}</span>
          {#if canUndo}<a href={`${base}/app/expenses?view=overview#expense-undo-list`}>{expenseOwnerControlsText(locale,'undoDelete')}</a>{/if}
        </p>
      {/if}
      {#if records.totals.length}
        <p class="prt-totals" aria-label={rc('totalsLabel')} data-project-record-totals>
          {#each records.totals as total, index (total.key)}
            {#if index}<span aria-hidden="true">{' '}· </span>{/if}
            {#if kind === 'hours'}
              <a href={href({hourCategory:total.key}) + '#project-filtered-hours'}>{categoryLabel(total.key)} {clockHoursFromMinutes(total.value)} h</a>
            {:else}
              <span>{money(total.value, total.key)}</span>
            {/if}
          {/each}
          {#if kind === 'expenses' && records.totals.length > 1}
            <small>{rc('totalsHelp')}</small>
          {/if}
        </p>
      {/if}

      {#if billingHours}
        <h3>{rc(stateLabels[records.filter]!)}</h3>
        {#if pickedHours.length > 1000}
          <p role="status">{locale === 'es' ? 'Selecciona un máximo de 1000 registros por factura.' : locale === 'pt' ? 'Selecione até 1000 registros por fatura.' : 'Select up to 1000 records per invoice.'}</p>
        {:else if pickedHours.length}
          <a class="primary-button" data-invoice-selected-hours href={pickedHourInvoiceHref}>{rc('invoiceHours', { count: pickedHours.length })}</a>
        {/if}
      {/if}
      {#if records.rows.length === 0}
        <p class="empty-state">
          {rc('listEmpty', { state: rc(stateLabels[records.filter] ?? 'stApproved') })}
        </p>
      {:else}
        <div class="prt-wrap">
          <table class="prt-table">
            <thead>
              <tr>
                <th scope="col" class="prt-tick">
                  {#if billingHours}
                    {#if selectableHours.length}
                      <input type="checkbox" aria-label={rc('selectPage')}
                        checked={selectableHours.every(row => pickedHours.some(pick => pick.id === row.id))}
                        onchange={(event) => pickHours(selectableHours, event.currentTarget.checked)} />
                    {/if}
                  {:else if selectableRows.length}
                    <input
                      type="checkbox"
                      aria-label={rc('selectPage')}
                      checked={pageSelected}
                      onchange={(event) => togglePage(event.currentTarget.checked)}
                    />
                  {/if}
                </th>
                <th scope="col">{rc('colPerson')}</th>
                <th scope="col">{rc('colDate')}</th>
                <th scope="col">{kind === 'hours' ? rc('colHours') : rc('colAmount')}</th>
                <th scope="col">{rc('colType')}</th>
                <th scope="col">{rc('colState')}</th>
                <th scope="col">{rc('colActions')}</th>
              </tr>
            </thead>
            <tbody>
              {#each records.rows as row (row.id)}
                {@const block = reasonOf(row)}
                {@const canTick = selectableRows.includes(row)}
                <tr class:is-blocked={!billingHours && !canTick} data-project-record-row={row.id}>
                  <td class="prt-tick">
                    {#if billingHours}
                      {#if canInvoice(row)}
                        <input type="checkbox" data-project-hour-invoice-select={row.id}
                          aria-label={rc('selectRow', { name: row.workerName, date: row.date })}
                          checked={pickedHours.some(pick => pick.id === row.id)}
                          onchange={(event) => pickHours([row], event.currentTarget.checked)} />
                      {/if}
                    {:else if canTick}
                      <input
                        type="checkbox"
                        aria-label={rc('selectRow', { name: row.workerName, date: row.date })}
                        checked={isSelected(row)}
                        onchange={(event) => toggle(row, event.currentTarget.checked)}
                      />
                    {/if}
                  </td>
                  <td data-label={rc('colPerson')}>
                    <a href={href({ person: row.workerId, state: records.filter })}
                      >{row.workerName}</a
                    >
                  </td>
                  <td data-label={rc('colDate')}>{row.date}</td>
                  <td data-label={kind === 'hours' ? rc('colHours') : rc('colAmount')}>
                    {kind === 'hours'
                      ? `${clockHoursFromMinutes(row.minutes ?? 0)} h`
                      : money(row.amountMinor ?? 0, row.currency ?? '')}
                  </td>
                  <td data-label={rc('colType')}>{categoryLabel(row.category)}</td>
                  <td data-label={rc('colState')}>
                    <span class="prt-state" data-state={row.state}
                      >{rc(stateLabels[row.state] ?? 'stApproved')}</span
                    >
                    {#if row.outside}<span class="prt-flag">{rc('stOutside')}</span>{/if}
                    {#if row.settled}<span class="prt-flag">{rc('stSettled')}</span>{/if}
                  </td>
                  <td data-label={rc('colActions')} class="prt-actions">
                    {#if billingHours && row.invoiceId}
                      <a data-project-hour-invoice href={`${base}/app/billing/invoices/${encodeURIComponent(row.invoiceId)}?lang=${locale}`}>{rc('viewInvoice')}</a>
                    {/if}
                    {#if opensSheet(row)}
                      <button
                        type="button"
                        class="secondary-button"
                        onclick={() => openEdit(row)}
                        data-project-record-edit
                        >{records.canOwner && canStart(row, 'edit')
                          ? rc('actEdit')
                          : rc('actOpen')}</button
                      >
                    {:else}
                      <a class="secondary-button" href={recordHref(row)} data-project-record-open
                        >{rc('actOpen')}</a
                      >
                    {/if}
                    {#if records.canOwner && (row.state === 'draft' || row.state === 'needs_changes')}
                      <form method="POST" action={href({}) + '&/submitProjectRecord'} use:enhance>
                        <input type="hidden" name="kind" value={kind} />
                        <input type="hidden" name="id" value={row.id} />
                        <input type="hidden" name="version" value={row.version} />
                        {#if row.linkedDraft}
                          <input type="hidden" name="linkedId" value={row.linkedDraft.id} />
                          <input type="hidden" name="linkedVersion" value={row.linkedDraft.version} />
                        {/if}
                        <button class="secondary-button" type="submit" data-project-record-send>
                          {rc(row.linkedDraft ? 'sendPair' : row.state === 'needs_changes' ? 'sendReturned' : 'sendRecord')}
                        </button>
                      </form>
                    {/if}
                    {#if !canTick && block}
                      <p class="prt-why">
                        {blockText(block)}
                        {#if block.fix?.href && block.fix.action !== 'edit_instead'}
                          <a href={`${base}${block.fix.href}`} data-project-record-fix
                            >{expenseOwnerFixLabel(locale, block.fix.action)}</a
                          >
                        {/if}
                      </p>
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        {#if pages > 1}
          <nav class="prt-pages" aria-label={rc('pageOf', { page: records.page, pages })}>
            {#if records.page > 1}
              <a
                class="secondary-button"
                href={href({ page: String(records.page - 1), state: records.filter })}
                >{rc('pagePrev')}</a
              >
            {/if}
            <span>{rc('pageOf', { page: records.page, pages })}</span>
            {#if records.page < pages}
              <a
                class="secondary-button"
                href={href({ page: String(records.page + 1), state: records.filter })}
                >{rc('pageNext')}</a
              >
            {/if}
          </nav>
        {/if}
      {/if}

      <ProjectRecordEditSheet
        {kind}
        target={editing}
        {locale}
        role={records.canOwner ? 'owner_admin' : 'finance_admin'}
        onclose={() => (editing = null)}
        onchanged={afterChange}
      />
      {#if kind === 'hours'}
        <TimeOverviewBulk part="bar" {locale} {selection} canOwner={records.canOwner} {workers} />
      {:else}
        <ExpenseBulkBar
          {locale}
          selected={Object.values(expenseSelected)}
          canOwner={records.canOwner}
          onremove={(ids) => {
            const next = { ...expenseSelected };
            for (const id of ids) delete next[id];
            expenseSelected = next;
          }}
          onclear={() => (expenseSelected = {})}
        />
      {/if}
    {/if}
  {/if}
</div>

<style>
  .prt-week { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
  .prt {
    display: grid;
    gap: 0.75rem;
  }
  .prt-states {
    display: grid;
    gap: 0.4rem;
  }
  .prt-states ul {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .prt-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: var(--ja-target-min, 44px);
    padding: 0 1rem;
    border: 1px solid var(--ja-control-border, #b8c0cc);
    border-radius: 999px;
    background: var(--ja-white, #fff);
    color: var(--ja-ink, #1c2430);
    text-decoration: none;
  }
  .prt-chip.is-small {
    font-size: 0.9rem;
  }
  .prt-chip.is-active {
    border-color: var(--ja-focus, #2563eb);
    box-shadow: inset 0 0 0 1px var(--ja-focus, #2563eb);
  }
  .prt-totals {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    margin: 0;
    font-weight: 600;
  }
  .prt-totals small {
    flex-basis: 100%;
    font-weight: 400;
    color: var(--ja-steel, #5b6573);
  }
  .prt-wrap {
    overflow-x: auto;
  }
  .prt-table {
    width: 100%;
    border-collapse: collapse;
  }
  .prt-table th,
  .prt-table td {
    padding: 0.5rem;
    text-align: left;
    border-bottom: 1px solid var(--ja-line, #e3e7ec);
    vertical-align: top;
  }
  .prt-tick input {
    width: 1.25rem;
    height: 1.25rem;
  }
  .prt-saved {
    margin: 0;
    padding: 0.5rem 0.75rem;
    border-left: 4px solid #8fc7a3;
    background: #eef8f1;
    font-weight: 600;
  }
  .prt-actions a,
  .prt-actions button {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
  }
  tr.is-blocked td:not(.prt-actions) {
    color: var(--ja-steel, #5b6573);
  }
  .prt-why {
    margin: 0.25rem 0 0;
    font-size: 0.9rem;
    color: var(--ja-steel, #5b6573);
  }
  .prt-flag {
    display: inline-block;
    margin-left: 0.25rem;
    padding: 0 0.4rem;
    border-radius: 999px;
    background: var(--ja-surface-muted, #f3f5f7);
    font-size: 0.85rem;
  }
  .prt-pages {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  @media (max-width: 620px) {
    .prt-table thead {
      display: none;
    }
    .prt-table,
    .prt-table tbody,
    .prt-table tr,
    .prt-table td {
      display: block;
      width: 100%;
    }
    .prt-table tr {
      border-bottom: 1px solid var(--ja-line, #e3e7ec);
      padding: 0.5rem 0;
    }
    .prt-table td {
      border: 0;
      padding: 0.15rem 0;
    }
    .prt-table td[data-label]::before {
      content: attr(data-label) ': ';
      font-weight: 600;
    }
  }
</style>
