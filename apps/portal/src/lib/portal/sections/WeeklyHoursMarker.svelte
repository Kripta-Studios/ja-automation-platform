<script lang="ts">
  /**
   * Weekly hours of a project week (owner call 2026-12-04, items 17 and 27). The server sends
   * the role projection: Owner/Finance/PM get Regular / OT / DT / Travel (not counted), a
   * worker plain hours only. Minutes only, never money.
   */
  import ProjectWeekSources from './ProjectWeekSources.svelte';
  import type { PortalLocale } from '../../portal-i18n';
  import {
    showWeeklyMarker,
    weeklyHoursMarkerText,
    weeklyHoursText,
    type WeeklyHoursMarkerData,
  } from './weekly-hours-copy';

  let {
    locale = 'en',
    markers = [],
    projectLabel,
    workerLabel,
    role,
    testId = 'weekly-hours',
  }: {
    locale?: PortalLocale;
    markers?: readonly WeeklyHoursMarkerData[];
    /** Project name for a marker; shown only when the list holds more than one project. */
    projectLabel?: (projectId: string) => string;
    workerLabel?: (workerId: string) => string;
    role?: string;
    testId?: string;
  } = $props();

  const shown = $derived(markers.filter(showWeeklyMarker));
  const manyProjects = $derived(new Set(shown.map((marker) => marker.projectId)).size > 1);
  const pending = (marker: WeeklyHoursMarkerData) =>
    marker.kind === 'commercial' ? marker.unapprovedEntryIds.length : marker.unapprovedEntries;
</script>

{#if shown.length}
  <ul class="weekly-hours" aria-label={weeklyHoursText(locale, 'ariaLabel')} data-testid={testId}>
    {#each shown as marker (`${marker.projectId}|${marker.workerId}|${marker.weekStart}`)}
      <li data-week-start={marker.weekStart} data-marker-kind={marker.kind}>
        {#if role}
          <ProjectWeekSources {marker} {locale} {role} projectName={projectLabel?.(marker.projectId) ?? ''}
            workerName={workerLabel?.(marker.workerId) ?? ''}/>
        {:else}
        {#if manyProjects && projectLabel}<span class="weekly-hours-project"
            >{projectLabel(marker.projectId)}:</span
          >{' '}{/if}<span class="weekly-hours-text">{weeklyHoursMarkerText(locale, marker)}</span>
        {#if marker.kind === 'commercial' && pending(marker) > 0}
          <span class="weekly-hours-pending">· {weeklyHoursText(locale, 'unapproved', { n: pending(marker) })}</span>
        {/if}
        {/if}
      </li>
    {/each}
  </ul>
{/if}

<style>
  .weekly-hours {
    list-style: none;
    margin: 0.35rem 0 0;
    padding: 0.4rem 0.6rem;
    display: grid;
    gap: 0.2rem;
    border-left: 3px solid var(--ja-teal);
    background: var(--ja-surface);
    border-radius: var(--ja-radius);
    font-size: 0.875rem;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }
  .weekly-hours-project {
    font-weight: 600;
  }
  .weekly-hours-pending {
    color: var(--ja-text-secondary);
  }
</style>
