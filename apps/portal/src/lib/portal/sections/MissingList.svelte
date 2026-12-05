<script lang="ts">
  /**
   * R5 "Missing" tab of Time (plan 10, 6.2; texts plan 12, 4.19). One card per person and
   * project: the days without hours (and, with the chip, without a daily report), "Asked on"
   * when an open message exists, and "Send message". Tick several rows to message them in one
   * send (up to 50). Every send goes through the confirmation step of WorkerMessageSheet.
   * Phone: cards, full-width buttons. Tablet and desktop: the same cards in a two-column grid.
   */
  import { base } from '$app/paths';
  import { page } from '$app/state';
  import type { MissingList, MissingRow } from '../missing-list-types';
  import { workerMessagesText, type WorkerMessagesCopyKey } from '../worker-messages-copy';
  import WorkerMessageSheet from './WorkerMessageSheet.svelte';
  import SentMessages from './SentMessages.svelte';

  let { list, locale = 'en' }: { list: MissingList; locale?: string } = $props();
  const t = (key: WorkerMessagesCopyKey, params: Record<string, string | number> = {}) =>
    workerMessagesText(locale, key, params);
  const tag = $derived(locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-GB');

  /** "21, 22, 23 Nov" / "30 Nov, 1 Dec" in the viewer's language. */
  function days(dates: readonly string[]): string {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local, not state
    const byMonth = new Map<string, string[]>();
    for (const date of dates) {
      const key = date.slice(0, 7);
      byMonth.set(key, [...(byMonth.get(key) ?? []), date]);
    }
    return [...byMonth.values()]
      .map((group) => {
        const month = new Intl.DateTimeFormat(tag, { month: 'short', timeZone: 'UTC' })
          .format(new Date(`${group[0]}T00:00:00Z`))
          .replace(/\.$/u, '');
        return `${group.map((date) => Number(date.slice(8, 10))).join(', ')} ${month}`;
      })
      .join(', ');
  }
  const shortDate = (date: string) =>
    new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      new Date(`${date}T00:00:00Z`),
    );

  function href(params: Record<string, string | null>): string {
    const url = new URL(page.url);
    for (const [key, value] of Object.entries(params)) {
      if (value === null) url.searchParams.delete(key);
      else url.searchParams.set(key, value);
    }
    url.searchParams.set('view', 'missing');
    return `${url.pathname}${url.search}`;
  }

  /** The hours entry of Time for this person, on the project and the oldest missing day. */
  function addHoursHref(row: MissingRow): string {
    const params = new URLSearchParams({
      worker: row.workerId,
      project: row.projectId,
      day: row.hoursDays[0] ?? '',
      focus: 'hours',
    });
    const lang = page.url.searchParams.get('lang');
    if (lang) params.set('lang', lang);
    return `${base}/app/time?${params}`;
  }

  let ticked = $state<string[]>([]);
  type Sheet = {
    recipients: Array<{ id: string; name: string }>;
    projectId: string | null;
    projects: Array<{ id: string; name: string }>;
    dateFrom: string | null;
    dateTo: string | null;
    topic: 'hours' | 'daily_report';
  };
  let sheet = $state<Sheet | null>(null);
  let notice = $state('');

  function openFor(rows: MissingRow[]) {
    if (!rows.length) return;
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local, not state
    const people = new Map<string, string>();
    for (const row of rows) people.set(row.workerId, row.workerName);
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local, not state
    const projects = new Map<string, string>();
    for (const row of rows) projects.set(row.projectId, row.projectName);
    const dates = rows.flatMap((row) => [...row.hoursDays, ...row.reportDays]).sort();
    const hoursOnly = rows.every((row) => row.hoursDays.length > 0);
    sheet = {
      recipients: [...people].map(([id, name]) => ({ id, name })).slice(0, 50),
      projectId: projects.size === 1 ? rows[0]!.projectId : null,
      projects: [...projects].map(([id, name]) => ({ id, name })),
      dateFrom: dates[0] ?? null,
      dateTo: dates.at(-1) ?? null,
      topic: hoursOnly ? 'hours' : 'daily_report',
    };
  }
  const tickedRows = $derived(list.rows.filter((row) => ticked.includes(row.key)));
  const tickedPeople = $derived(new Set(tickedRows.map((row) => row.workerId)).size);
</script>

<section class="ml" aria-labelledby="missing-title" data-testid="time-missing">
  <h2 id="missing-title" class="ml-title">{t('missing')}</h2>
  <p class="ml-help">{t('missingHelp')}</p>
  <div class="ml-chips" role="group" aria-label={t('missing')}>
    <a class="ml-chip is-on" href={href({ reports: null })}
      >{t('topicHours')}</a
    >
    <a
      class="ml-chip"
      class:is-on={list.reports}
      href={href({ reports: list.reports ? null : '1' })}
      aria-current={list.reports ? 'true' : undefined}
      data-testid="missing-reports-chip">{t('topicReport')}</a
    >
    <span class="ml-range">{shortDate(list.from)} – {shortDate(list.to)}</span>
  </div>
  {#if notice}<p class="ml-notice" role="status">{notice}</p>{/if}

  {#if !list.rows.length}
    <p class="ml-empty" data-testid="missing-empty">{t('missingEmpty')}</p>
  {:else}
    {#if list.canMessage && tickedRows.length}
      <div class="ml-bulk">
        <button type="button" class="ml-primary" onclick={() => openFor(tickedRows)} data-testid="missing-bulk"
          >{t('sendMany', { count: tickedPeople })}</button
        >
      </div>
    {/if}
    <ul class="ml-rows">
      {#each list.rows as row (row.key)}
        <li class="ml-row" data-missing-row={row.key}>
          {#if list.canMessage}
            <label class="ml-tick">
              <input
                type="checkbox"
                value={row.key}
                bind:group={ticked}
                aria-label={`${row.workerName} · ${row.projectName}`}
              />
            </label>
          {/if}
          <div class="ml-text">
            <strong>{row.workerName}</strong>
            <span class="ml-project">{row.projectName}</span>
            {#if row.hoursDays.length}
              <span>{t('missingHours', { days: days(row.hoursDays) })}</span>
            {/if}
            {#if row.reportDays.length}
              <span>{t('missingReport', { days: days(row.reportDays) })}</span>
            {/if}
            {#if row.askedOn}
              <span class="ml-asked">{t('asked', { date: shortDate(row.askedOn) })}</span>
            {/if}
          </div>
          <div class="ml-actions">
              <a class="ml-secondary" href={base + '/app/projects/' + encodeURIComponent(row.projectId) + '?tab=settings&group=schedule&lang=' + locale}>{t('reviewSchedule')}</a>
              <a class="ml-secondary" href={base + '/app/projects/' + encodeURIComponent(row.projectId) + '?tab=team&worker=' + encodeURIComponent(row.workerId) + '&day=' + (row.hoursDays[0] ?? row.reportDays[0]) + '&lang=' + locale + '#missing-assignment'}>{t('reviewAssignment')}</a>
              {#if list.canMessage}
                <button type="button" class="ml-secondary" onclick={() => openFor([row])}
                  >{t('send')}</button
                >
              {/if}
              {#if list.canAddHours && row.hoursDays.length}
                <a
                  class="ml-secondary"
                  data-missing-add-hours
                  href={addHoursHref(row)}>{t('addHours')}</a
                >
              {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  {#if list.canMessage}
    <SentMessages {locale} projectId={list.projectId} />
  {/if}
</section>

{#if sheet}
  <WorkerMessageSheet
    recipients={sheet.recipients}
    projects={sheet.projects}
    projectId={sheet.projectId}
    topic={sheet.topic}
    dateFrom={sheet.dateFrom}
    dateTo={sheet.dateTo}
    {locale}
    onclose={() => (sheet = null)}
    onsent={(count) => {
      ticked = [];
      notice =
        count === 1 && sheet?.recipients.length === 1
          ? t('sentOne', { name: sheet.recipients[0]!.name })
          : t('sentMany', { count });
    }}
  />
{/if}

<style>
  .ml {
    display: grid;
    gap: 0.9rem;
    min-width: 0;
  }
  .ml-title {
    margin: 0;
    font-size: 1.2rem;
  }
  .ml-help,
  .ml-range {
    margin: 0;
    color: var(--portal-muted, #5b6670);
  }
  .ml-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .ml-chip {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 0.9rem;
    border: 1px solid var(--portal-border, #d6dce1);
    border-radius: 999px;
    text-decoration: none;
    color: inherit;
  }
  .ml-chip.is-on {
    border-color: var(--portal-accent, #0b5cad);
    background: #e8f1fb;
    font-weight: 600;
  }
  .ml-notice {
    margin: 0;
    padding: 0.5rem 0.75rem;
    border-radius: 0.5rem;
    background: #eaf6ee;
    color: #17562f;
  }
  .ml-empty {
    margin: 0;
    padding: 1rem;
    border-radius: 0.75rem;
    background: #f5f8fb;
  }
  .ml-rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.6rem;
  }
  @media (min-width: 768px) {
    .ml-rows {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @media (min-width: 1200px) {
    .ml-rows {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
  .ml-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.5rem 0.75rem;
    padding: 0.8rem;
    border: 1px solid var(--portal-border, #d6dce1);
    border-radius: 0.75rem;
    background: var(--portal-surface, #fff);
  }
  .ml-tick {
    display: flex;
    align-items: flex-start;
    min-width: 44px;
    min-height: 44px;
    justify-content: center;
  }
  .ml-tick input {
    width: 1.25rem;
    height: 1.25rem;
    margin-top: 0.15rem;
  }
  .ml-text {
    display: grid;
    gap: 0.2rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .ml-project,
  .ml-asked {
    color: var(--portal-muted, #5b6670);
  }
  .ml-actions {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .ml-row:not(:has(.ml-tick)) {
    grid-template-columns: minmax(0, 1fr);
  }
  .ml-bulk {
    display: flex;
  }
  .ml-primary,
  .ml-secondary {
    min-height: 44px;
    padding: 0.5rem 1rem;
    border-radius: 0.5rem;
    font: inherit;
    cursor: pointer;
  }
  .ml-primary {
    border: 0;
    background: var(--portal-accent, #0b5cad);
    color: #fff;
    font-weight: 600;
  }
  .ml-secondary {
    border: 1px solid var(--portal-border, #d6dce1);
    background: transparent;
  }
  a.ml-secondary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: inherit;
    text-decoration: none;
  }
  @media (max-width: 480px) {
    .ml-actions > button,
    .ml-actions > a,
    .ml-bulk > button {
      flex: 1 1 100%;
    }
  }
</style>
