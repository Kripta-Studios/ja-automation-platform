<script lang="ts">
  import { page } from '$app/state';
  import { base } from '$app/paths';
  import { goto } from '$app/navigation';
  import type { PortalLocale } from '../../portal-i18n';
  import { translateControlledValue } from '../../i18n/controlled-values';
  import { clockHoursFromMinutes } from '../minute-hours';
  import ProjectRecordEditSheet from './ProjectRecordEditSheet.svelte';
  import { weekRangeLabel, type WeeklyHoursMarkerData } from './weekly-hours-copy';
  import { weekMetrics, weekMetricMinutes, weekSourceLabel, type WeekMetric } from './project-week-sources';

  let { marker, locale, projectName, workerName, role }: {
    marker: WeeklyHoursMarkerData; locale: PortalLocale; projectName: string; workerName:string; role:string;
  } = $props();

  const metrics = $derived(weekMetrics(marker));
  const sectionId = $derived(['project-week',marker.projectId,marker.workerId,marker.weekStart].join('-'));
  const scope = $derived(page.url.searchParams);
  const selected = $derived(scope.get('weekProject') === marker.projectId && scope.get('weekWorker') === marker.workerId &&
    scope.get('weekStart') === marker.weekStart ? metrics.find(metric => metric.key === scope.get('weekMetric')) : undefined);
  const records = $derived((marker.entries ?? []).map(entry => ({
    entry, minutes:selected ? weekMetricMinutes(selected.key,entry) : 0
  })).filter(({entry,minutes}) => selected?.key === 'pending'
    ? marker.kind === 'commercial' && marker.unapprovedEntryIds.includes(entry.id)
    : selected?.key === 'all' || minutes > 0));
  const canEdit = $derived(role === 'owner_admin' || role === 'finance_admin');
  const editing = $derived(canEdit && selected ? records.find(({entry}) => entry.id === scope.get('weekEntry'))?.entry : undefined);
  const t = (key: Parameters<typeof weekSourceLabel>[1]) => weekSourceLabel(locale,key);
  const dateRange = $derived(weekRangeLabel(locale,marker.weekStart,marker.weekEnd));

  function href(metric?: WeekMetric, entry?: string) {
    const url = new URL(page.url);
    for (const key of ['weekProject','weekWorker','weekStart','weekMetric','weekEntry']) url.searchParams.delete(key);
    if (metric) {
      url.searchParams.set('weekProject',marker.projectId);
      url.searchParams.set('weekWorker',marker.workerId);
      url.searchParams.set('weekStart',marker.weekStart);
      url.searchParams.set('weekMetric',metric);
      if (entry) url.searchParams.set('weekEntry',entry);
    }
    return url.pathname + url.search + '#' + sectionId;
  }
  function closeEditor(refresh=false) {
    return goto(href(selected?.key), {replaceState:true, noScroll:true, keepFocus:true, invalidateAll:refresh});
  }
</script>

<div id={sectionId} class="source" data-week-project={marker.projectId} data-week-worker={marker.workerId} data-week-start={marker.weekStart}>
  <a class="source-title" data-project-week-source="all" href={href('all')} data-sveltekit-noscroll>
    {[workerName,projectName,dateRange].filter(Boolean).join(' · ')}
  </a>
  <div class="metrics">
    {#each metrics as metric (metric.key)}
      <a href={href(metric.key)} data-sveltekit-noscroll data-project-week-source={metric.key}
        aria-current={selected?.key === metric.key ? 'true' : undefined}>
        {t(metric.key)} {metric.key === 'pending' ? metric.value : clockHoursFromMinutes(metric.value)}
        {#if marker.kind === 'commercial' && (metric.key === 'travel' || metric.key === 'standby')} ({t('excluded')}){/if}
      </a>
    {/each}
  </div>
  {#if selected}
    <section class="records" data-project-week-records={selected.key} aria-label={t(selected.key)}>
      <div class="records-head"><strong>{t(selected.key)} · {selected.key === 'pending' ? selected.value : clockHoursFromMinutes(selected.value)}</strong>
        <a href={href()} data-sveltekit-noscroll>{t('close')}</a></div>
      {#if marker.kind === 'commercial'}<p>{t('calculation')}</p>{/if}
      {#if records.length}
        <ul>
          {#each records as {entry,minutes} (entry.id)}
            <li data-project-week-entry={entry.id} data-project-week-minutes={minutes}>
              <span>{entry.workDate} · {translateControlledValue(locale,'timeCategory',entry.category === 'work' ? 'regular' : entry.category)} · {translateControlledValue(locale,'status',entry.approvalState)}</span>
              {#if entry.summary}<span>{entry.summary}</span>{/if}
              <span><strong>{clockHoursFromMinutes(minutes)}</strong>{#if minutes !== entry.totalMinutes} ({clockHoursFromMinutes(entry.totalMinutes)} {t('whole')}){/if}</span>
              {#if canEdit}
                <a href={href(selected.key,entry.id)} data-project-week-edit={entry.id} data-sveltekit-noscroll>{t('edit')}</a>
              {:else}
                <a href={base + '/app/time/' + encodeURIComponent(entry.id) + '?lang=' + locale}>{t('open')}</a>
              {/if}
            </li>
          {/each}
        </ul>
      {:else}<p>{t('empty')}</p>{/if}
    </section>
  {/if}
</div>
{#if editing}
  <ProjectRecordEditSheet kind="hours" target={{id:editing.id, workerName, date:editing.workDate}} {role} {locale}
    onchanged={()=>closeEditor(true)} onclose={()=>{if (scope.has('weekEntry')) void closeEditor();}} />
{/if}
<style>
  .source, .records, .records li { display:grid; gap:.3rem; }
  .source { padding-block:.35rem; }
  .source-title { font-weight:600; justify-self:start; }
  .metrics,.records-head { display:flex; flex-wrap:wrap; gap:.2rem .85rem; align-items:baseline; }
  .source a { text-decoration:underline; text-underline-offset:.18em; }
  .metrics a[aria-current] { font-weight:700; }
  .records { margin-top:.4rem; padding:.7rem; background:var(--ja-surface,#fff); border:1px solid var(--ja-border,#ccd1d5); }
  .records p,.records ul { margin:0; }
  .records ul { list-style:none; padding:0; }
  .records li { padding-block:.5rem; border-top:1px solid var(--ja-border,#ccd1d5); }
  .records li a { justify-self:start; }
</style>
