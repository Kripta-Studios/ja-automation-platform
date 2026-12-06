<script lang="ts">
  /**
   * R2 follow-up (plan 06 §10.2 point 4): a row of the project Hours or Expenses tab opens
   * this sheet with the same Owner panel as the record page (TimeOwnerControls or
   * ExpenseOwnerControls): edit, "Edit and approve", invoiced outside, reopen, delete. No page
   * change: after a save the list is reloaded and keeps its place and filter.
   * The panel data comes from GET /app/api/{time|expenses}/[id]/owner-controls (Owner,
   * Finance). Nothing here sends an email.
   */
  import { tick, type ComponentProps } from 'svelte';
  import { base } from '$app/paths';
  import type { PortalLocale } from '$lib/portal-i18n';
  import ResponsiveSheet from '../ui/ResponsiveSheet.svelte';
  import TimeOwnerControls from '../TimeOwnerControls.svelte';
  import ExpenseOwnerControls from '../ExpenseOwnerControls.svelte';
  import { projectRecordsText, type ProjectRecordsCopyKey } from '../project-records-copy';

  type Target = { id: string; workerName: string; date: string } | null;
  let {
    kind,
    target,
    locale,
    role,
    action = 'edit',
    onclose,
    onchanged,
  }: {
    kind: 'hours' | 'expenses';
    /** The row being edited; null closes the sheet. */
    target: Target;
    locale: PortalLocale;
    role: string;
    action?: 'edit' | 'delete';
    onclose: () => void;
    /** After a saved change: the tab reloads its data (the sheet closes itself). */
    onchanged: (operation: string) => void | Promise<void>;
  } = $props();

  const rc = (key: ProjectRecordsCopyKey, params: Record<string, string | number> = {}) =>
    projectRecordsText(locale, key, params);

  type TimePanel = {
    kind: 'hours';
    status: ComponentProps<typeof TimeOwnerControls>['status'];
    record: {
      id: string;
      version: number;
      approval_state: string;
      work_date: string;
      category: string;
      minutes: number;
      start_time: string | null;
      end_time: string | null;
      break_minutes: number | null;
      activity_summary: string;
    };
  };
  type ExpensePanel = {
    kind: 'expenses';
    status: ComponentProps<typeof ExpenseOwnerControls>['status'];
    workerName: string;
    record: ComponentProps<typeof ExpenseOwnerControls>['record'];
  };
  let panel = $state<TimePanel | ExpensePanel | null>(null);
  let loading = $state(false);
  let failed = $state(false);
  let loadedFor = '';
  let sheetContent: HTMLDivElement;

  const apiPath = (id: string) =>
    `${base}/app/api/${kind === 'hours' ? 'time' : 'expenses'}/${encodeURIComponent(id)}/owner-controls`;
  const pageHref = (id: string) =>
    `${base}/app/${kind === 'hours' ? 'time' : 'expenses'}/${encodeURIComponent(id)}?lang=${encodeURIComponent(locale)}`;

  async function load(id: string) {
    loading = true;
    failed = false;
    panel = null;
    try {
      const response = await fetch(apiPath(id), { headers: { accept: 'application/json' } });
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok || body.success !== true || target?.id !== id) {
        if (target?.id === id) failed = true;
        return;
      }
      panel =
        kind === 'hours'
          ? ({ kind, status: body.status, record: body.record } as TimePanel)
          : ({
              kind,
              status: body.status,
              record: body.record,
              workerName: String(body.workerName ?? ''),
            } as ExpensePanel);
    } catch {
      failed = true;
    } finally {
      loading = false;
      if (target?.id === id && action === 'delete') {
        await tick();
        const controls = sheetContent?.querySelector<HTMLDetailsElement>('[data-record-management]');
        if (controls) {
          controls.open = true;
          controls.querySelector('summary')?.focus();
          controls.scrollIntoView({block:'nearest'});
        }
      }
    }
  }

  $effect(() => {
    const id = target?.id ?? '';
    if (!id) {
      loadedFor = '';
      panel = null;
      return;
    }
    if (id === loadedFor) return;
    loadedFor = id;
    void load(id);
  });

  async function changed(operation: string) {
    await onchanged(operation);
    if (kind === 'expenses' && target && operation === 'receipt_correction') await load(target.id);
    else onclose();
  }
</script>

<ResponsiveSheet
  open={Boolean(target)}
  title={target ? rc('editSheetTitle', { name: target.workerName, date: target.date }) : ''}
  closeLabel={rc('editSheetClose')}
  size="wide"
  class="prt-edit-sheet"
  {onclose}
>
  <div bind:this={sheetContent} class="prt-edit" data-project-record-edit-sheet={kind}>
    {#if loading}
      <p class="prt-edit-muted" role="status">{rc('editSheetLoading')}</p>
    {:else if failed && target}
      <p class="prt-edit-muted" role="alert">{rc('editSheetFailed')}</p>
      <a class="secondary-button" href={pageHref(target.id)}>{rc('editSheetOpenPage')}</a>
    {:else if panel?.kind === 'hours' && target}
      <TimeOwnerControls
        id={target.id}
        startEditing={action === 'edit'}
        version={panel.record.version}
        status={panel.status}
        {role}
        {locale}
        waiting={panel.record.approval_state === 'submitted' && role === 'owner_admin'}
        record={panel.record}
        onchanged={changed}
      />
      <a class="text-button prt-edit-page" href={pageHref(target.id)}>{rc('editSheetOpenPage')}</a>
    {:else if panel?.kind === 'expenses' && target}
      <ExpenseOwnerControls
        id={target.id}
        status={panel.status}
        {role}
        {locale}
        startEditing={action === 'edit'}
        workerName={panel.workerName}
        record={panel.record}
        onchanged={changed}
      />
      <a class="text-button prt-edit-page" href={pageHref(target.id)}>{rc('editSheetOpenPage')}</a>
    {/if}
  </div>
</ResponsiveSheet>

<style>
  .prt-edit {
    display: grid;
    gap: 0.75rem;
  }
  .prt-edit-muted {
    margin: 0;
    color: var(--ja-steel, #5b6573);
  }
  .prt-edit-page {
    justify-self: start;
    min-height: var(--ja-target-min, 44px);
    display: inline-flex;
    align-items: center;
  }
</style>
