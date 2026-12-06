<script lang="ts">
  /**
   * Crew hours, "Whole week": the same grid as Log time's week (days as
   * columns, day totals, Total column, status colours, locked cells, sticky
   * Save / Send bar) with one row per person: the chief himself first, then
   * every crew member he may record for that week.
   */
  import { enhance } from '$app/forms';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { tick } from 'svelte';
  import { documentLanguage, portalText, type PortalLocale } from '$lib/portal-i18n';
  import { StatusBadge } from '$lib/portal/ui';
  import { personDisplayName } from '$lib/portal/display-name';
  import {
    clockHoursText,
    DAY_MAX_MINUTES,
    DAY_WARN_MINUTES,
    hoursHintText,
    parseHoursText,
  } from '$lib/portal/sections/time-hours';
  import { timeWeekText, type TimeWeekCopyKey } from '$lib/portal/sections/time-week-copy';

  type Person = { id: string; name: string; own: boolean; days: readonly string[] };
  type Entry = {
    id: string;
    workerId: string;
    workDate: string;
    category: string;
    minutes: number;
    approvalState: string;
    version: number;
    editable: boolean;
    sendable: boolean;
    reviewReason?: string | null;
  };
  type View = {
    weekStart: string;
    weekEnd: string;
    today: string;
    people: readonly Person[];
    entries: readonly Entry[];
    memberOwn: readonly { workerId: string; workDate: string; minutes: number }[];
  };
  type Status = 'draft' | 'submitted' | 'approved' | 'needs_changes';
  type Kind = 'new' | 'draft' | 'fix' | 'locked' | 'multi' | 'unavailable';
  type Row = { key: string; person: Person; category: string; first: boolean };
  type Cell = {
    key: string;
    date: string;
    kind: Kind;
    entry?: Entry;
    list: Entry[];
    status?: Status;
    originalMinutes: number;
    value: string;
    minutes: number | null | undefined;
    changed: boolean;
    invalid: boolean;
  };
  type WeekResult = {
    operation?: string;
    success?: boolean;
    code?: string;
    messageKey?: string;
    messageParams?: Record<string, string | number>;
    params?: Record<string, string | number>;
    message?: string;
    submitted?: number;
    cell?: { workerId: string; workerName: string; workDate: string; category: string };
  };

  let {
    view,
    projectId,
    locale,
    form = null,
    dirty = $bindable(false),
  }: {
    view: View;
    projectId: string;
    locale: PortalLocale;
    form?: WeekResult | null;
    dirty?: boolean;
  } = $props();

  /** Portal catalog text with {placeholders}, like the crew page's own copy. */
  const t = (key: string, params?: Record<string, string | number>) =>
    portalText(locale, key).replace(/\{([A-Za-z0-9_]+)\}/gu, (match, field: string) =>
      params && Object.hasOwn(params, field) ? String(params[field]) : match,
    );
  const tw = (key: TimeWeekCopyKey, params: Record<string, string | number> = {}) =>
    timeWeekText(locale, key, params);
  const language = $derived(documentLanguage(locale));
  const categories = ['regular', 'overtime', 'travel', 'standby'] as const;
  const categoryLabel = (category: string) =>
    category === 'regular'
      ? tw('work')
      : category === 'overtime'
        ? tw('overtime')
        : category === 'travel'
          ? tw('travel')
          : category === 'standby'
            ? tw('standby')
            : tw('otherCategory');
  const hm = (minutes: number) => clockHoursText(minutes);
  const hoursText = (minutes: number) => (minutes ? hm(minutes) : '');
  const name = (person: Person) => personDisplayName(person.name);
  const shiftDate = (date: string, days: number) => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local, not state
    const value = new Date(`${date}T00:00:00.000Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
  };
  const days = $derived(Array.from({ length: 7 }, (_, index) => shiftDate(view.weekStart, index)));
  const dayName = (date: string, style: 'short' | 'long' = 'short') =>
    new Intl.DateTimeFormat(language, {
      weekday: style === 'long' ? 'long' : 'short',
      day: 'numeric',
      ...(style === 'long' ? { month: 'long' } : {}),
      timeZone: 'UTC',
    }).format(new Date(`${date}T12:00:00.000Z`));
  const rangeLabel = $derived.by(() => {
    const format = new Intl.DateTimeFormat(language, {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
    return `${format.format(new Date(`${days[0]}T12:00:00Z`))} – ${format.format(new Date(`${days[6]}T12:00:00Z`))} ${days[6]!.slice(0, 4)}`;
  });
  const mondayOf = (date: string) => {
    const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    return shiftDate(date, -((day + 6) % 7));
  };
  const currentWeek = $derived(mondayOf(view.today));
  const weekHref = (week: string | null) =>
    `/j-aautomation/app/crew?${new URLSearchParams({
      project: projectId,
      mode: 'week',
      ...(week ? { week } : {}),
      lang: locale,
    })}#crew-week-grid`;
  const dayHref = (date: string) =>
    `/j-aautomation/app/crew?${new URLSearchParams({ project: projectId, date, lang: locale })}#crew-entries`;

  // ---- Edits (reset whenever another week or project is shown) ----
  let edits = $state<Record<string, string>>({});
  let extraRows = $state<string[]>([]);
  let reason = $state('');
  let busy = $state<'' | 'save' | 'submit'>('');
  let intent = $state<'save' | 'submit'>('save');
  let identity = '';
  $effect(() => {
    const next = `${projectId}|${view.weekStart}`;
    if (next === identity) return;
    identity = next;
    edits = {};
    extraRows = [];
    reason = '';
  });

  const entryStatus = (entry: Entry): Status =>
    entry.approvalState === 'needs_changes'
      ? 'needs_changes'
      : entry.approvalState === 'submitted'
        ? 'submitted'
        : entry.approvalState === 'approved' || entry.approvalState === 'locked'
          ? 'approved'
          : 'draft';
  const rows = $derived<Row[]>(
    view.people.flatMap((person) =>
      categories
        .filter(
          (category) =>
            category === 'regular' ||
            view.entries.some(
              (entry) => entry.workerId === person.id && entry.category === category,
            ) ||
            extraRows.includes(`${person.id}|${category}`),
        )
        .map((category, index) => ({
          key: `${person.id}|${category}`,
          person,
          category,
          first: index === 0,
        })),
    ),
  );
  const cellFor = (row: Row, date: string): Cell => {
    const key = `${row.key}|${date}`;
    const list = view.entries.filter(
      (entry) =>
        entry.workerId === row.person.id &&
        entry.category === row.category &&
        entry.workDate === date,
    );
    const originalMinutes = list.reduce((sum, entry) => sum + entry.minutes, 0);
    const kind: Kind =
      list.length === 0
        ? row.person.days.includes(date)
          ? 'new'
          : 'unavailable'
        : list.length > 1
          ? 'multi'
          : list[0]!.editable
            ? 'draft'
            : list[0]!.approvalState === 'needs_changes'
              ? 'fix'
              : 'locked';
    const editable = kind === 'new' || kind === 'draft' || kind === 'fix';
    const value = editable && key in edits ? edits[key]! : hoursText(originalMinutes);
    const minutes = parseHoursText(value);
    const changed = editable && minutes !== undefined && (minutes ?? 0) !== originalMinutes;
    const statuses = [...new Set(list.map(entryStatus))];
    return {
      key,
      date,
      kind,
      entry: list.length === 1 ? list[0] : undefined,
      list,
      status: statuses.length === 1 ? statuses[0] : statuses.length ? 'submitted' : undefined,
      originalMinutes,
      value,
      minutes,
      changed,
      // A crew member's returned hours are corrected to more than zero (crew rule).
      invalid: minutes === undefined || (kind === 'fix' && changed && !row.person.own && !minutes),
    };
  };
  const grid = $derived(
    rows.map((row) => ({ row, cells: days.map((date) => cellFor(row, date)) })),
  );
  const cellMinutes = (cell: Cell) =>
    cell.minutes === undefined ? cell.originalMinutes : (cell.minutes ?? 0);
  const ownMinutes = (personId: string, date: string) =>
    view.memberOwn
      .filter((row) => row.workerId === personId && row.workDate === date)
      .reduce((sum, row) => sum + row.minutes, 0);
  /** Per person and day: every row in the grid plus the hours he logged himself. */
  const personDay = (personId: string, index: number) =>
    grid
      .filter((line) => line.row.person.id === personId)
      .reduce((sum, line) => sum + cellMinutes(line.cells[index]!), 0) +
    ownMinutes(personId, days[index]!);
  const personDays = $derived(
    view.people.flatMap((person) =>
      days.map((date, index) => ({ person, date, minutes: personDay(person.id, index) })),
    ),
  );
  const overDays = $derived(personDays.filter((day) => day.minutes > DAY_MAX_MINUTES));
  const longDays = $derived(
    personDays.filter((day) => day.minutes > DAY_WARN_MINUTES && day.minutes <= DAY_MAX_MINUTES),
  );
  const isOver = (personId: string, date: string) =>
    overDays.some((day) => day.person.id === personId && day.date === date);
  const dayTotals = $derived(
    days.map((_, index) => grid.reduce((sum, line) => sum + cellMinutes(line.cells[index]!), 0)),
  );
  const weekTotal = $derived(dayTotals.reduce((sum, value) => sum + value, 0));
  const changedCells = $derived(
    grid.flatMap((line) =>
      line.cells.filter((cell) => cell.changed).map((cell) => ({ row: line.row, cell })),
    ),
  );
  const invalidCells = $derived(grid.flatMap((line) => line.cells.filter((cell) => cell.invalid)));
  const fixing = $derived(changedCells.some(({ cell }) => cell.kind === 'fix'));
  $effect(() => {
    dirty = changedCells.length > 0;
  });
  const blocked = $derived(invalidCells.length > 0 || overDays.length > 0);

  const statusOf = (list: readonly Entry[]): Status | 'empty' => {
    const states = list.map(entryStatus);
    if (states.includes('needs_changes')) return 'needs_changes';
    if (states.includes('draft')) return 'draft';
    if (states.includes('submitted')) return 'submitted';
    if (states.includes('approved')) return 'approved';
    return 'empty';
  };
  const dayStatus = (date: string) =>
    statusOf(view.entries.filter((entry) => entry.workDate === date));
  const weekStatus = $derived(statusOf(view.entries));
  const statusLabel = (status: Status | 'empty' | undefined) =>
    status === 'draft'
      ? tw('statusDraft')
      : status === 'submitted'
        ? tw('statusSubmitted')
        : status === 'approved'
          ? tw('statusApproved')
          : status === 'needs_changes'
            ? tw('statusNeedsChanges')
            : '';
  const weekStatusLabel = $derived(
    weekStatus === 'empty'
      ? tw('weekStatusEmpty')
      : weekStatus === 'draft'
        ? tw('weekStatusDraft')
        : weekStatus === 'submitted'
          ? tw('weekStatusSubmitted')
          : weekStatus === 'approved'
            ? tw('weekStatusApproved')
            : tw('weekStatusNeedsChanges'),
  );
  const variant = (status: Status | 'empty' | undefined) =>
    status === 'approved'
      ? 'success'
      : status === 'submitted'
        ? 'info'
        : status === 'needs_changes'
          ? 'warning'
          : 'neutral';

  /** Drafts "Send week for approval" sends: saved drafts not cleared, new hours and fixes. */
  const submitCount = $derived.by(() => {
    let count = 0;
    for (const line of grid)
      for (const cell of line.cells) {
        if (cell.kind === 'draft')
          count += cell.entry?.sendable && !(cell.changed && !cell.minutes) ? 1 : 0;
        else if (cell.kind === 'new') count += cell.minutes ? 1 : 0;
        else if (cell.kind === 'fix') count += cell.changed ? 1 : 0;
        else count += cell.list.filter((entry) => entry.sendable).length;
      }
    return count;
  });
  const payloadCells = $derived(
    changedCells.map(({ row, cell }) => ({
      workerId: row.person.id,
      category: row.category,
      workDate: cell.date,
      hours: cell.value,
      ...(cell.entry ? { id: cell.entry.id, version: cell.entry.version } : {}),
    })),
  );
  const expected = $derived(
    view.entries
      .filter((entry) => entry.sendable)
      .map((entry) => ({ id: entry.id, version: entry.version })),
  );

  const setCell = (key: string, value: string) => {
    edits = { ...edits, [key]: value };
  };
  /** On leaving a cell, show the value as H:MM ("7.5" -> "7:30"), like Log time. */
  const normalizeCell = (key: string) => {
    const raw = edits[key];
    if (raw === undefined) return;
    const minutes = parseHoursText(raw);
    if (typeof minutes === 'number') edits = { ...edits, [key]: hoursText(minutes) || '0:00' };
  };
  // Same visible hint as every hours field (time-hours.ts hoursHintText).
  const minutesHint = (minutes: number | null | undefined) =>
    typeof minutes === 'number' ? hoursHintText(minutes) : '';
  const cellLabel = (row: Row, date: string) =>
    t('Hours for {name} ({type}) on {day}', {
      name: row.person.own ? t('You') : name(row.person),
      type: categoryLabel(row.category),
      day: dayName(date, 'long'),
    });
  const reviewNote = (cell: Cell) =>
    `${tw('statusNeedsChanges')} · ${tw('reviewerNote')}: ${cell.entry?.reviewReason ?? tw('noNote')}`;
  const personTotal = (personId: string) =>
    grid
      .filter((line) => line.row.person.id === personId)
      .reduce(
        (sum, line) => sum + line.cells.reduce((inner, cell) => inner + cellMinutes(cell), 0),
        0,
      );
  const personRows = (personId: string) => rows.filter((row) => row.person.id === personId).length;
  const unavailableText = (row: Row) =>
    row.person.own ? tw('noAssignment') : t('Not in your crew on this day');

  // ---- Server result ----
  const result = $derived(form?.operation === 'saveWeek' ? form : null);
  const problem = $derived(result && result.success === false ? result : null);
  const problemKey = $derived(
    problem?.cell
      ? `${problem.cell.workerId}|${problem.cell.category}|${problem.cell.workDate}`
      : '',
  );
  const problemText = $derived.by(() => {
    if (!problem) return '';
    const params = { ...(problem.messageParams ?? problem.params ?? {}) };
    if (typeof params.date === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(params.date))
      params.date = dayName(params.date, 'long');
    if (typeof params.worker === 'string') params.worker = personDisplayName(params.worker);
    const text = problem.messageKey ? t(problem.messageKey, params) : '';
    return text && text !== problem.messageKey ? text : (problem.message ?? '');
  });
  const problemWhere = $derived(
    problem?.cell?.workerName && /^\d{4}-\d{2}-\d{2}$/u.test(problem.cell.workDate)
      ? t('Check {name} on {day}.', {
          name: personDisplayName(problem.cell.workerName),
          day: dayName(problem.cell.workDate, 'long'),
        })
      : '',
  );
  let doneKind = $state<'' | 'saved' | 'sent'>('');
  let doneCount = $state(0);

  let sheetForm = $state<HTMLFormElement>();
  let confirmDialog = $state<HTMLDialogElement>();
  const submitWeek: SubmitFunction = () => {
    busy = intent;
    const sentIntent = intent;
    doneKind = '';
    return async ({ result: outcome, update }) => {
      if (outcome.type === 'success') {
        edits = {};
        extraRows = [];
        reason = '';
        dirty = false;
      }
      await update({ reset: false, invalidateAll: true });
      busy = '';
      intent = 'save';
      if (outcome.type === 'success') {
        doneKind = sentIntent === 'submit' ? 'sent' : 'saved';
        doneCount = Number((outcome.data as WeekResult | undefined)?.submitted ?? 0);
      }
    };
  };
  const save = async () => {
    intent = 'save';
    await tick();
    sheetForm?.requestSubmit();
  };
  const openConfirm = () => {
    if (blocked || submitCount === 0) return;
    confirmDialog?.showModal();
  };
  const confirmSubmit = async () => {
    confirmDialog?.close();
    intent = 'submit';
    await tick();
    sheetForm?.requestSubmit();
  };

  // ---- "+ Add travel, overtime or standby row" ----
  let addingRow = $state(false);
  let newRowPerson = $state('');
  let newRowCategory = $state<string>('overtime');
  const addRow = () => {
    const key = `${newRowPerson}|${newRowCategory}`;
    if (newRowPerson && !extraRows.includes(key)) extraRows = [...extraRows, key];
    addingRow = false;
  };
</script>

{#snippet cellInput(row: Row, cell: Cell)}
  {@const label = cellLabel(row, cell.date)}
  {@const over = isOver(row.person.id, cell.date)}
  {#if cell.kind === 'new' || cell.kind === 'draft' || cell.kind === 'fix'}
    <input
      class="hours-input"
      class:is-changed={cell.changed}
      class:is-invalid={cell.invalid || problemKey === cell.key || over}
      data-status={cell.kind === 'new' ? 'empty' : cell.status}
      type="text"
      inputmode="decimal"
      autocomplete="off"
      maxlength="7"
      placeholder="–"
      aria-label={label}
      aria-invalid={cell.invalid || problemKey === cell.key || over}
      aria-describedby={cell.invalid ? `${cell.key}-error` : undefined}
      title={cell.kind === 'fix' ? reviewNote(cell) : minutesHint(cell.minutes)}
      value={cell.value}
      disabled={Boolean(busy)}
      oninput={(event) => setCell(cell.key, event.currentTarget.value)}
      onblur={() => normalizeCell(cell.key)}
      data-crew-week-cell={cell.key}
    />
    {#if cell.invalid}
      <small class="cell-error" id={`${cell.key}-error`}>{tw('invalidHoursShort')}</small>
    {:else if cell.changed && minutesHint(cell.minutes)}
      <small class="cell-hint" data-crew-week-hint>{minutesHint(cell.minutes)}</small>
    {/if}
    {#if cell.kind === 'fix'}
      <!-- Sent back: the reviewer's note stays visible in the cell (also on a phone). -->
      <small class="cell-note" title={reviewNote(cell)} data-crew-week-note
        >{reviewNote(cell)}</small
      >
    {/if}
  {:else if cell.kind === 'multi'}
    <a
      class="hours-locked multi"
      data-status={cell.status}
      href={dayHref(cell.date)}
      title={t('Several entries: open the day to see them')}
      aria-label={`${label}: ${hm(cell.originalMinutes)} ${tw('hoursUnit')} · ${t('Several entries: open the day to see them')}`}
      data-crew-week-multi
      >{hm(cell.originalMinutes)}<span aria-hidden="true" class="mark">…</span></a
    >
  {:else}
    <span
      class="hours-locked"
      data-status={cell.kind === 'unavailable' ? 'unassigned' : cell.status}
      title={cell.kind === 'unavailable'
        ? unavailableText(row)
        : tw('readOnly', { status: statusLabel(cell.status) })}
      aria-label={`${label}: ${
        cell.kind === 'unavailable'
          ? unavailableText(row)
          : `${hoursText(cell.originalMinutes) || '0:00'} ${tw('hoursUnit')} · ${statusLabel(cell.status)}`
      }`}
    >
      {#if cell.kind === 'unavailable'}
        &middot;
      {:else}
        {hoursText(cell.originalMinutes) || '0:00'}
        {#if cell.status === 'approved'}<span aria-hidden="true" class="mark">✓</span
          >{:else if cell.status === 'submitted'}<span aria-hidden="true" class="mark">⏳</span
          >{/if}
      {/if}
    </span>
  {/if}
  {#if row.first && ownMinutes(row.person.id, cell.date)}
    <span
      class="own-hours"
      data-crew-own-hours
      title={t('Logged by {name} (own hours)', { name: name(row.person) })}
      ><span class="visually-hidden"
        >{t('Logged by {name} (own hours)', { name: name(row.person) })}:
      </span>{hm(ownMinutes(row.person.id, cell.date))}</span
    >
  {/if}
  {#if over && row.first}<small class="cell-error">{tw('over24Short')}</small>{/if}
{/snippet}

<section class="crew-week-grid" id="crew-week-grid" aria-labelledby="crew-week-grid-title">
  <h2 id="crew-week-grid-title" class="visually-hidden">{t('Log team hours')}</h2>
  <nav class="week-nav" aria-label={tw('week')}>
    <a
      class="week-arrow"
      href={weekHref(shiftDate(view.weekStart, -7))}
      aria-label={tw('previousWeek')}
      data-sveltekit-noscroll>‹</a
    >
    <div class="week-label">
      <strong>{rangeLabel}</strong>
      <StatusBadge
        variant={variant(weekStatus)}
        text={weekStatusLabel}
        data-testid="crew-week-status"
      />
    </div>
    <a
      class="week-arrow"
      href={weekHref(shiftDate(view.weekStart, 7))}
      aria-label={tw('nextWeek')}
      data-sveltekit-noscroll>›</a
    >
    {#if view.weekStart !== currentWeek}
      <a class="this-week" href={weekHref(null)} data-sveltekit-noscroll>{tw('goThisWeek')}</a>
    {/if}
  </nav>

  <form
    method="POST"
    action={`?/saveWeek&${new URLSearchParams({ project: projectId, mode: 'week', week: view.weekStart, lang: locale })}`}
    bind:this={sheetForm}
    use:enhance={submitWeek}
    class="sheet-form"
    data-crew-operation="saveWeek"
  >
    <input type="hidden" name="projectId" value={projectId} />
    <input type="hidden" name="weekStart" value={view.weekStart} />
    <input type="hidden" name="cells" value={JSON.stringify(payloadCells)} />
    <input type="hidden" name="expected" value={JSON.stringify(expected)} />
    <input type="hidden" name="intent" value={intent} />
    <input type="hidden" name="reason" value={reason} />

    <div class="sheet-table-wrap" data-crew-week-scroll>
      <table class="sheet-table" id="crew-week-hours-table" tabindex="-1" data-testid="crew-week-table">
        <thead>
          <tr>
            <th scope="col" class="col-person">{t('Crew member')}</th>
            {#each days as date, index (date)}
              <th scope="col" class:is-today={date === view.today}>
                <span class="day-head">{dayName(date)}</span>
                {#if dayStatus(date) !== 'empty'}
                  <span
                    class="dot"
                    data-status={dayStatus(date)}
                    title={statusLabel(dayStatus(date))}
                  ></span>
                {/if}
                <span class="visually-hidden"
                  >{`${hm(dayTotals[index] ?? 0)} ${tw('hoursUnit')}`}</span
                >
              </th>
            {/each}
            <th scope="col" class="col-total">{tw('total')}</th>
          </tr>
        </thead>
        <tbody>
          {#each grid as line (line.row.key)}
            <tr class:person-start={line.row.first} data-crew-week-row={line.row.key}>
              <th scope="row" class="col-person">
                {#if line.row.first}
                  <span class="person-name">
                    {#if line.row.person.own}<span class="you">{t('You')}</span>{/if}
                    {name(line.row.person)}
                  </span>
                {/if}
                <span class="category" data-category={line.row.category}
                  >{categoryLabel(line.row.category)}</span
                >
              </th>
              {#each line.cells as cell (cell.key)}
                <td class:is-today={cell.date === view.today}
                  >{@render cellInput(line.row, cell)}</td
                >
              {/each}
              <td class="col-total" data-crew-week-row-total>
                {hm(line.cells.reduce((sum, cell) => sum + cellMinutes(cell), 0))}
                {#if line.row.first && personRows(line.row.person.id) > 1}
                  <small class="person-total" data-crew-week-person-total
                    >{t('Person total: {hours} h', {
                      hours: hm(personTotal(line.row.person.id)),
                    })}</small
                  >
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" class="col-person">{tw('dayTotal')}</th>
            {#each dayTotals as total, index (days[index])}
              <td><a href={dayHref(days[index]!)}
                aria-label={`${dayName(days[index]!, 'long')} · ${hm(total)} ${tw('hoursUnit')}`}>{hm(total)}</a></td>
            {/each}
            <td class="col-total week-total" data-testid="crew-week-total">{hm(weekTotal)}</td>
          </tr>
        </tfoot>
      </table>
    </div>

    <div class="sheet-tools">
      {#if addingRow}
        <fieldset class="add-row">
          <legend>{tw('addRowTitle')}</legend>
          <label
            >{t('Crew member')}
            <select bind:value={newRowPerson}>
              {#each view.people as person (person.id)}
                <option value={person.id}>{person.own ? t('You') : name(person)}</option>
              {/each}
            </select>
          </label>
          <label
            >{tw('type')}
            <select bind:value={newRowCategory}>
              {#each categories.filter((category) => category !== 'regular') as category (category)}
                <option value={category}>{categoryLabel(category)}</option>
              {/each}
            </select>
          </label>
          <button type="button" class="secondary" onclick={addRow}>{tw('add')}</button>
          <button type="button" class="link" onclick={() => (addingRow = false)}
            >{tw('cancel')}</button
          >
        </fieldset>
      {:else}
        <button
          type="button"
          class="link"
          onclick={() => {
            newRowPerson = view.people[0]?.id ?? '';
            addingRow = true;
          }}
          data-crew-week-add-row>+ {tw('addRow')}</button
        >
      {/if}
      <p class="legend" aria-label={tw('legend')}>
        <span class="dot" data-status="draft"></span>{tw('statusDraft')}
        <span class="dot" data-status="submitted"></span>{tw('statusSubmitted')}
        <span class="dot" data-status="approved"></span>{tw('statusApproved')}
        <span class="dot" data-status="needs_changes"></span>{tw('statusNeedsChanges')}
      </p>
    </div>
    {#if view.memberOwn.length}
      <p class="hint" data-crew-own-hours-legend>
        <span class="own-hours own-hours--legend">0:00</span>
        {t(
          'Hours in a blue box were logged by the crew members themselves. You see the hours only and cannot change them.',
        )}
      </p>
    {/if}

    {#if fixing}
      <label class="fix-reason">
        <span>{tw('correctionReason')}</span>
        <input type="text" maxlength="500" bind:value={reason} />
        <small class="hint">{tw('correctionReasonHint')}</small>
      </label>
    {/if}

    {#if overDays.length}
      <p class="invalid-hint" role="alert" data-crew-week-over>
        {tw('dayOver24')}
        ({overDays.map((day) => `${name(day.person)} · ${dayName(day.date)}`).join(', ')})
      </p>
    {:else if invalidCells.length}
      <p class="invalid-hint" role="alert">{tw('invalidHours')}</p>
    {:else if longDays.length}
      <p class="cell-warn" role="status" data-crew-week-long>
        {tw('longDays', {
          days: longDays
            .map(
              (day) =>
                `${name(day.person)} · ${dayName(day.date)} (${hm(day.minutes)} ${tw('hoursUnit')})`,
            )
            .join(', '),
        })}
      </p>
    {/if}

    {#if problem}
      <div class="week-problem" role="alert" tabindex="-1" data-crew-problem data-crew-week-problem>
        <p>{problemText}</p>
        {#if problemWhere}<p>{problemWhere}</p>{/if}
      </div>
    {:else if doneKind && !dirty}
      <p class="crew-notice" role="status" data-crew-week-done>
        {doneKind === 'sent'
          ? doneCount === 1
            ? t('Week sent for approval (1 entry).')
            : t('Week sent for approval ({n} entries).', { n: doneCount })
          : t('Week saved. The hours stay drafts until you send the week.')}
      </p>
    {/if}

    <div class="sheet-actions" data-testid="crew-week-actions">
      <div class="sheet-actions-total">
        <span>{tw('weekTotal')}</span>
        <a href="#crew-week-hours-table"><strong>{hm(weekTotal)} {tw('hoursUnit')}</strong></a>
        <small class:unsaved={dirty}>{dirty ? tw('unsaved') : tw('allSaved')}</small>
      </div>
      <div class="sheet-actions-buttons">
        <button
          type="button"
          class="secondary"
          disabled={!dirty || Boolean(busy) || blocked}
          onclick={save}
          data-crew-week-save>{busy === 'save' ? tw('saving') : tw('save')}</button
        >
        <button
          type="button"
          class="primary"
          disabled={submitCount === 0 || Boolean(busy) || blocked}
          title={submitCount === 0 ? tw('nothingToSubmit') : ''}
          onclick={openConfirm}
          data-crew-week-submit
          >{busy === 'submit' ? tw('submitting') : t('Send week for approval')}</button
        >
      </div>
      {#if submitCount === 0 && !blocked}
        <p class="hint small">{tw('nothingToSubmit')}</p>
      {/if}
    </div>
  </form>

  <dialog
    bind:this={confirmDialog}
    class="confirm"
    aria-labelledby="crew-week-confirm-title"
    data-crew-week-confirm
  >
    <h3 id="crew-week-confirm-title">{t('Send this week for approval?')}</h3>
    <p class="hint">{rangeLabel}</p>
    <p>
      {t(
        'The hours go to the project manager for approval. After sending you cannot change them unless they are sent back.',
      )}
    </p>
    <p><strong>{tw('confirmEntries', { count: submitCount })}</strong></p>
    <div class="confirm-actions">
      <button type="button" class="secondary" onclick={() => confirmDialog?.close()}
        >{tw('cancel')}</button
      >
      <button type="button" class="primary" onclick={confirmSubmit} data-crew-week-confirm-yes
        >{t('Yes, send week')}</button
      >
    </div>
  </dialog>
</section>

<style>
  .crew-week-grid {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }
  .sheet-form {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }
  .week-nav {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .week-arrow {
    display: inline-grid;
    place-items: center;
    width: var(--ja-target-min, 44px);
    height: var(--ja-target-min, 44px);
    border: 1px solid var(--ja-line, #d5dbe3);
    border-radius: 999px;
    font-size: 1.5rem;
    line-height: 1;
    text-decoration: none;
    color: var(--ja-ink, #1c2430);
    background: var(--ja-white, #fff);
  }
  .week-label {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    min-width: 12rem;
    justify-content: center;
    flex: 0 1 auto;
  }
  .this-week {
    margin-left: 0.25rem;
  }
  /* The grid scrolls sideways inside its own box; the page never does. */
  .sheet-table-wrap {
    position: relative;
    overflow-x: auto;
    max-width: 100%;
    border: 1px solid var(--ja-line, #d5dbe3);
    border-radius: var(--ja-radius, 10px);
    background: var(--ja-white, #fff);
  }
  .sheet-table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  .sheet-table th,
  .sheet-table td {
    padding: 0.4rem;
    text-align: center;
    vertical-align: top;
    border-bottom: 1px solid var(--ja-line, #e3e7ec);
  }
  .sheet-table thead th {
    font-size: 0.875rem;
    white-space: nowrap;
    vertical-align: middle;
  }
  .sheet-table .col-person {
    text-align: left;
    min-width: 10rem;
    padding-left: 0.75rem;
    position: sticky;
    left: 0;
    z-index: 1;
    background: var(--ja-white, #fff);
    box-shadow: 1px 0 0 var(--ja-line, #e3e7ec);
  }
  .sheet-table tbody tr.person-start > * {
    border-top: 2px solid var(--ja-line, #d5dbe3);
  }
  .sheet-table .col-total {
    font-weight: 700;
    min-width: 4rem;
    vertical-align: middle;
  }
  .sheet-table tfoot td,
  .sheet-table tfoot th {
    font-weight: 700;
    border-bottom: 0;
    background: var(--ja-surface, #f6f8fa);
  }
  .is-today {
    background: #f1f7ff;
  }
  .person-name {
    display: block;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .you {
    display: inline-block;
    margin-right: 0.3rem;
    padding: 0 0.4rem;
    border-radius: 999px;
    background: #eaf1f5;
    color: #164c68;
    font-size: 0.75rem;
    font-weight: 700;
  }
  .category {
    display: inline-block;
    font-size: 0.8rem;
    color: var(--ja-steel, #5b6573);
  }
  .category[data-category='travel'],
  .category[data-category='overtime'] {
    font-weight: 700;
    color: #6a3fb5;
  }
  .hours-input,
  .hours-locked {
    box-sizing: border-box;
    width: 4.25rem;
    min-height: var(--ja-target-min, 44px);
    border-radius: 8px;
    text-align: center;
    font: inherit;
    font-size: 1rem;
    font-variant-numeric: tabular-nums;
  }
  .hours-input {
    border: 1px solid var(--ja-control-border, #b8c0cc);
    background: var(--ja-white, #fff);
    padding: 0 0.25rem;
  }
  .hours-input:focus-visible {
    outline: 3px solid var(--ja-focus-ring, #1f6feb);
    outline-offset: 1px;
  }
  .hours-input.is-changed {
    border-color: #1f6feb;
    background: #f3f8ff;
  }
  .hours-input.is-invalid {
    border: 2px solid var(--ja-danger, #c62828);
    background: #fdecec;
  }
  .hours-input[data-status='needs_changes'] {
    border: 2px solid #e09b00;
    background: #fff7e6;
  }
  .hours-input {
    scroll-margin-bottom: 11rem;
  }
  .hours-locked {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.2rem;
    border: 1px solid transparent;
  }
  .hours-locked[data-status='submitted'] {
    background: #eaf2fd;
    border-color: #b7d0f5;
  }
  .hours-locked[data-status='approved'] {
    background: #e8f6ec;
    border-color: #a9dbb8;
  }
  .hours-locked[data-status='draft'] {
    background: var(--ja-surface, #f6f8fa);
    border-color: var(--ja-line, #d5dbe3);
  }
  .hours-locked[data-status='needs_changes'] {
    background: #fff7e6;
    border-color: #f0c36d;
  }
  .hours-locked[data-status='unassigned'] {
    color: #a0a8b3;
  }
  a.hours-locked.multi {
    color: inherit;
    text-decoration: underline dotted;
  }
  .mark {
    font-size: 0.8rem;
  }
  .cell-error,
  .cell-hint {
    display: block;
    max-width: 5.5rem;
    margin: 0.15rem auto 0;
    font-size: 0.72rem;
    line-height: 1.2;
    white-space: normal;
  }
  .cell-error {
    color: var(--ja-danger, #c62828);
    font-weight: 600;
  }
  .cell-hint {
    color: var(--ja-steel, #5b6573);
  }
  .cell-note {
    display: -webkit-box;
    max-width: 6rem;
    margin: 0.15rem auto 0;
    overflow: hidden;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    font-size: 0.7rem;
    line-height: 1.2;
    color: #8a5300;
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: left;
  }
  .person-total {
    display: block;
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--ja-steel, #5b6573);
    white-space: nowrap;
  }
  .own-hours {
    display: block;
    width: fit-content;
    margin: 0.2rem auto 0;
    padding: 0 0.3rem;
    border: 1px dashed #2f6f9f;
    border-radius: 0.3rem;
    background: #eaf3fb;
    color: #1d4f75;
    font-size: 0.8em;
  }
  .own-hours--legend {
    display: inline-block;
    margin: 0 0.25rem 0 0;
  }
  .dot {
    display: inline-block;
    width: 0.65rem;
    height: 0.65rem;
    border-radius: 999px;
    margin: 0 0.3rem 0 0.15rem;
    vertical-align: middle;
    border: 1px solid #8a94a3;
    background: #fff;
  }
  .dot[data-status='submitted'] {
    background: #3b82f6;
    border-color: #3b82f6;
  }
  .dot[data-status='approved'] {
    background: #2e9e5b;
    border-color: #2e9e5b;
  }
  .dot[data-status='needs_changes'] {
    background: #e09b00;
    border-color: #e09b00;
  }
  .sheet-tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
  }
  .legend {
    margin: 0;
    font-size: 0.85rem;
    color: var(--ja-steel, #5b6573);
  }
  .add-row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.5rem;
    border: 1px solid var(--ja-line, #d5dbe3);
    border-radius: var(--ja-radius, 10px);
    padding: 0.5rem 0.75rem 0.75rem;
    min-width: 0;
  }
  .add-row label,
  .fix-reason {
    display: grid;
    gap: 0.2rem;
    font-weight: 600;
    font-size: 0.9rem;
  }
  .add-row select,
  .fix-reason input {
    min-height: var(--ja-target-min, 44px);
    border: 1px solid var(--ja-control-border, #b8c0cc);
    border-radius: 8px;
    padding: 0 0.5rem;
    font: inherit;
    background: var(--ja-white, #fff);
    max-width: 100%;
  }
  .fix-reason {
    max-width: 36rem;
  }
  .hint {
    margin: 0;
    color: #506576;
  }
  .small {
    font-size: 0.8rem;
  }
  .invalid-hint {
    color: var(--ja-danger, #c62828);
    margin: 0;
    font-weight: 600;
  }
  .cell-warn {
    margin: 0;
    color: #8a5300;
    font-weight: 600;
  }
  .week-problem {
    padding: 0.75rem 1rem;
    border-radius: var(--ja-radius, 10px);
    background: #fdecec;
    border: 1px solid var(--ja-danger, #c62828);
    color: #7b1a1a;
  }
  .week-problem p {
    margin: 0;
  }
  .week-problem p + p {
    margin-top: 0.25rem;
    font-weight: 600;
  }
  .crew-notice {
    margin: 0;
    padding: 0.75rem 1rem;
    border-radius: 0.5rem;
    background: #e8f5ec;
    border: 1px solid #9ccfaa;
    color: #14532d;
    font-weight: 600;
  }
  button.link {
    background: none;
    border: 0;
    padding: 0.5rem 0;
    min-height: var(--ja-target-min, 44px);
    color: var(--ja-teal, #0b6b78);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    text-decoration: underline;
    box-shadow: none;
  }
  button.primary,
  button.secondary {
    min-height: var(--ja-target-min, 44px);
    padding: 0 1.1rem;
    border-radius: var(--ja-control-radius, 8px);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  button.primary {
    background: var(--ja-red, #b3261e);
    color: #fff;
    border: 1px solid var(--ja-red, #b3261e);
  }
  button.secondary {
    background: var(--ja-white, #fff);
    color: var(--ja-ink, #1c2430);
    border: 1px solid var(--ja-control-border, #b8c0cc);
  }
  button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .sheet-actions {
    position: sticky;
    bottom: 0;
    z-index: 2;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    padding: 0.75rem 1rem;
    border: 1px solid var(--ja-line, #d5dbe3);
    border-radius: var(--ja-radius, 10px);
    background: var(--ja-white, #fff);
    box-shadow: 0 -4px 14px rgb(0 0 0 / 6%);
  }
  .sheet-actions-total {
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .sheet-actions-total strong {
    font-size: 1.25rem;
  }
  .sheet-actions-total small {
    color: var(--ja-steel, #5b6573);
  }
  .sheet-actions-total small.unsaved {
    color: #a15c00;
    font-weight: 700;
  }
  .sheet-actions-buttons {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .sheet-actions p {
    flex-basis: 100%;
    margin: 0;
  }
  .confirm {
    position: fixed;
    inset: 0;
    margin: auto;
    height: fit-content;
    max-height: calc(100dvh - 2rem);
    overflow: auto;
    border: 0;
    border-radius: 12px;
    padding: 1.25rem;
    width: min(28rem, calc(100vw - 2rem));
    box-sizing: border-box;
  }
  .confirm::backdrop {
    background: rgb(0 0 0 / 40%);
  }
  .confirm h3 {
    margin: 0 0 0.25rem;
  }
  .confirm-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .crew-week-grid :global([data-ui='status-badge'][data-variant='success']) {
    background: #e8f6ec;
    color: #17663a;
    border-color: #a9dbb8;
  }
  .crew-week-grid :global([data-ui='status-badge'][data-variant='warning']) {
    background: #fff3d6;
    color: #8a5300;
    border-color: #f0c36d;
  }
  .crew-week-grid :global([data-ui='status-badge'][data-variant='info']) {
    background: #eaf2fd;
    color: #1d4f91;
    border-color: #b7d0f5;
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    border: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  @media (max-width: 760px) {
    .week-nav {
      justify-content: space-between;
    }
    .week-label {
      flex: 1 1 0;
      min-width: 0;
      text-align: center;
    }
    .this-week {
      flex: 0 0 auto;
      margin: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: var(--ja-target-min, 44px);
      padding: 0 1.25rem;
      border: 1px solid var(--ja-control-border, #b8c0cc);
      border-radius: 999px;
      background: var(--ja-white, #fff);
      color: var(--ja-ink, #1c2430);
      font-weight: 600;
      text-decoration: none;
    }
    .sheet-table .col-person {
      min-width: 7.5rem;
      max-width: 8.5rem;
      padding-left: 0.5rem;
    }
    .sheet-actions {
      margin: 0 -0.25rem;
      padding: 0.5rem 0.75rem;
      gap: 0.4rem;
    }
    .sheet-actions-total strong {
      font-size: 1.05rem;
    }
    .sheet-actions-total small {
      display: none;
    }
    .sheet-actions-total small.unsaved {
      display: inline;
    }
    .sheet-actions > p.small {
      font-size: 0.75rem;
      line-height: 1.25;
    }
    .sheet-actions-buttons {
      width: 100%;
      flex-wrap: nowrap;
    }
    .sheet-actions-buttons button {
      flex: 0 0 auto;
      line-height: 1.2;
      padding: 0.35rem 0.8rem;
    }
    .sheet-actions-buttons button.primary {
      flex: 1 1 0;
      min-width: 0;
    }
  }
  @media (max-width: 620px) {
    /* Keep the action bar above the fixed phone bottom navigation. */
    .sheet-actions {
      bottom: calc(4.2rem + env(safe-area-inset-bottom, 0px));
    }
  }
</style>
