<script lang="ts">
  /**
   * Hours overview list, Owner/Finance (owner request 2026-12-04, BBS Mexico): change the
   * selected approved hours in one step. `part="bar"` is the sticky selection bar with the
   * "Change these hours" sheet; `part="banner"` is the result message above the list (Undo for
   * "invoiced outside"). Every change is one atomic batch on the server: either all selected
   * entries change or none does. Copy only through alias `b` (time-bulk-copy.ts).
   *
   * R2 (plan 06 sections 7 and 8): the bar shows each allowed action with the count it can
   * apply ("Delete (12)"; one "Actions" button on phones). A refused batch keeps the sheet open,
   * lists the blocked rows grouped by reason, each group with its fix button, and "Untick
   * these" removes them while the typed reason stays.
   *
   * R2 follow-up (plan 06 §5.5, §11): "Edit hours" (Owner) changes one thing for every row:
   * the type, the hours, or hours added or removed. When the only refusals are rows on a
   * draft invoice or on days outside the assignment, one button resends the same change with
   * that consent ("Change and take off the draft", "Extend the assignments and continue").
   */
  import { tick } from 'svelte';
  import { base } from '$app/paths';
  import { page } from '$app/stores';
  import { invalidateAll } from '$app/navigation';
  import ResponsiveSheet from '../ui/ResponsiveSheet.svelte';
  import { documentLanguage, type PortalLocale } from '../../portal-i18n';
  import { clockHoursFromMinutes } from '../minute-hours';
  import { timeBulkBlockText, timeBulkText, type TimeBulkCopyKey } from '../time-bulk-copy';
  import { groupBlocked, ownerBlockNotice, type BlockedGroup } from '../owner-block-fix';
  import type { OverviewBulkOp } from '../time-overview-types';
  import type { OverviewSelection } from './time-overview-selection.svelte';
  import ExternalIncomeFields from '../ExternalIncomeFields.svelte';
  import { externalIncomeServerText, externalIncomeText } from '../external-income-copy';

  let {
    part,
    locale = 'en',
    selection,
    canOwner = false,
    workers = {},
  }: {
    part: 'bar' | 'banner';
    locale?: PortalLocale;
    selection: OverviewSelection;
    canOwner?: boolean;
    /** Entry id -> worker id of the entries seen in the list ("Open the payment" filter). */
    workers?: Readonly<Record<string, string>>;
  } = $props();

  const b = (key: TimeBulkCopyKey, params: Record<string, string | number> = {}) =>
    timeBulkText(locale, key, params);
  const hours = (minutes: number) => clockHoursFromMinutes(minutes);
  const language = $derived(documentLanguage(locale));
  const formatDate = (date: string) =>
    new Intl.DateTimeFormat(language, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${date}T00:00:00.000Z`));

  const BULK_CAP = 200;
  const OWNER_CAP = 50;
  type Preset = { key: TimeBulkCopyKey | 'other'; label: string };
  const presetKeys: Record<OverviewBulkOp, TimeBulkCopyKey[]> = {
    mark_external: ['presetMarkOutside', 'presetMarkElsewhere', 'presetMarkNoCharge'],
    revert_external: ['presetRevertMistake', 'presetRevertCancelled'],
    delete: ['presetDeleteDuplicate', 'presetDeleteMistake', 'presetDeleteTest'],
    reopen: ['presetReopenHours', 'presetReopenDate'],
    edit: ['presetEditType', 'presetEditHours'],
  };
  const presets = (op: OverviewBulkOp): Preset[] => [
    ...presetKeys[op].map((key) => ({ key, label: b(key) })),
    { key: 'other', label: b('presetOther') },
  ];
  const outcomeKeys: Record<
    OverviewBulkOp,
    { label: TimeBulkCopyKey; help: TimeBulkCopyKey; effect: TimeBulkCopyKey }
  > = {
    mark_external: { label: 'outcomeMark', help: 'outcomeMarkHelp', effect: 'effectMark' },
    revert_external: { label: 'outcomeRevert', help: 'outcomeRevertHelp', effect: 'effectRevert' },
    reopen: { label: 'outcomeReopen', help: 'outcomeReopenHelp', effect: 'effectReopen' },
    delete: { label: 'outcomeDelete', help: 'outcomeDeleteHelp', effect: 'effectDelete' },
    edit: { label: 'outcomeEdit', help: 'outcomeEditHelp', effect: 'effectEdit' },
  };
  const editTypes = [
    ['regular', 'editTypeRegular'],
    ['overtime', 'editTypeOvertime'],
    ['travel', 'editTypeTravel'],
    ['standby', 'editTypeStandby'],
  ] as const;

  // ---- Selection summary ---------------------------------------------------------------
  const projectText = $derived.by(() => {
    const projects = selection.projects;
    return projects.length === 1 ? projects[0]! : b('projectsCount', { n: projects.length });
  });
  const summary = $derived(
    b('selected', { count: selection.count, hours: hours(selection.minutes) }),
  );

  // ---- Sheet state ---------------------------------------------------------------------
  let open = $state(false);
  let outcome = $state<OverviewBulkOp | null>(null);
  let preset = $state<string>('');
  let otherText = $state('');
  let reference = $state('');
  // Open point 26: optional ONE total invoiced outside for the selection, split by hours.
  let incomeAmount = $state('');
  let incomeCurrency = $state('');
  let incomeDate = $state(new Date().toISOString().slice(0, 10));
  let incomeInvalid = $state(false);
  let acknowledged = $state(false);
  let saving = $state(false);
  let showErrors = $state(false);
  // Bulk "Edit hours": exactly one change for every row.
  let editKind = $state<'category' | 'minutes' | 'add'>('category');
  let editCategory = $state<string>('regular');
  let editHours = $state('');
  let editAdd = $state('');
  /** "7.5" / "7,5" / "7:30" → minutes; a leading "-" when `signed` (null when invalid). */
  function durationMinutes(text: string, signed = false): number | null {
    let value = text.trim();
    let sign = 1;
    if (signed && value.startsWith('-')) {
      sign = -1;
      value = value.slice(1).trim();
    } else if (signed && value.startsWith('+')) value = value.slice(1).trim();
    const clock = /^(\d{1,2}):([0-5]\d)$/u.exec(value);
    if (clock) return sign * (Number(clock[1]) * 60 + Number(clock[2]));
    const decimal = /^(\d{1,2})(?:[.,](\d{1,2}))?$/u.exec(value);
    if (!decimal) return null;
    return (
      sign *
      (Number(decimal[1]) * 60 +
        Math.round((Number((decimal[2] ?? '').padEnd(2, '0')) * 60) / 100))
    );
  }
  const editChange = $derived.by((): Record<string, string | number> | null => {
    if (editKind === 'category') return { category: editCategory };
    if (editKind === 'minutes') {
      const minutes = durationMinutes(editHours);
      return minutes !== null && minutes >= 1 && minutes <= 1440 ? { minutes } : null;
    }
    const add = durationMinutes(editAdd, true);
    return add !== null && add !== 0 && add >= -600 && add <= 600 ? { addMinutes: add } : null;
  });
  /** The consent the last refusal asked for, sent again with the same change. */
  let consentedDrafts = $state<Record<string, string>>({});
  let consent = $state<{ releaseDraft: boolean; ensureAssignment: boolean }>({
    releaseDraft: false,
    ensureAssignment: false,
  });
  type BlockedItem = {
    id: string;
    code: string;
    invoice: { id: string; number: string; state: string } | null;
    workDate: string | null;
    workerName: string | null;
    minutes?: number | null;
    /** R2: the server's next step with its exact target (plan 06 section 7). */
    fix?: { action: string; href: string | null } | null;
  };
  let blocked = $state<BlockedItem[] | null>(null);
  /** How many entries the refused batch held ("4 of 30 cannot be changed"). */
  let blockedTotal = $state(0);
  const blockedGroups = $derived<BlockedGroup<BlockedItem>[]>(blocked ? groupBlocked(blocked) : []);
  const workerIdOf = (id: string) => (Object.hasOwn(workers, id) ? workers[id]! : null);
  let failure = $state<string | null>(null);

  const selected = $derived(selection.list);
  const missing = (op: OverviewBulkOp) => selected.filter((item) => !item.ops.includes(op));
  /** How many selected entries this change can apply to (the count on its button). */
  const canCount = (op: OverviewBulkOp) => selected.filter((item) => item.ops.includes(op)).length;
  const allows = (op: OverviewBulkOp) => selected.length > 0 && missing(op).length === 0;
  const hasMarked = $derived(selected.some((item) => item.ops.includes('revert_external')));
  const outcomes = $derived(
    (['mark_external', 'revert_external', 'edit', 'reopen', 'delete'] as OverviewBulkOp[]).filter(
      (op) =>
        (op === 'mark_external' ||
          (op === 'revert_external' && hasMarked) ||
          ((op === 'reopen' || op === 'delete' || op === 'edit') && canOwner)) &&
        (canOwner || op === 'mark_external' || op === 'revert_external'),
    ),
  );
  const cap = $derived(
    outcome === 'delete' || outcome === 'reopen' || outcome === 'edit' ? OWNER_CAP : BULK_CAP,
  );
  const overCap = $derived(selected.length > cap);
  const reasonText = $derived.by(() => {
    if (!outcome || !preset) return '';
    if (preset === 'other') return otherText.trim();
    return b(preset as TimeBulkCopyKey);
  });
  const reasonValid = $derived(reasonText.length >= 3 && reasonText.length <= 2000);
  const needsAck = $derived(outcome === 'delete' || outcome === 'reopen');
  const editValid = $derived(outcome !== 'edit' || editChange !== null);
  const ready = $derived(
    Boolean(outcome) &&
      allows(outcome!) &&
      !overCap &&
      reasonValid &&
      editValid &&
      (!needsAck || acknowledged),
  );
  /**
   * Refusals that one consent lifts: rows on a releasable draft invoice and rows on days
   * outside the assignment (edit). Offered only when every blocked row is one of these.
   */
  const continueOffer = $derived.by(() => {
    const rows = blocked ?? [];
    if (!rows.length || !outcome || outcome === 'revert_external') return null;
    const drafts = rows.filter(
      (item) => item.code === 'on_draft_invoice' && item.fix?.action === 'release_draft',
    );
    const outside = rows.filter((item) => outcome === 'edit' && item.code === 'no_assignment');
    if (drafts.length + outside.length !== rows.length) return null;
    const labels = [...new Set(drafts.map((item) => item.invoice?.number || '').filter(Boolean))];
    return { drafts: drafts.length > 0, extend: outside.length > 0, labels };
  });

  const chooseOutcome = (op: OverviewBulkOp) => {
    outcome = op;
    consentedDrafts = {};
    consent = { releaseDraft: false, ensureAssignment: false };
    preset = op === 'mark_external' ? 'presetMarkOutside' : '';
    otherText = '';
    acknowledged = false;
    showErrors = false;
  };
  const openSheet = (op: OverviewBulkOp | null = null) => {
    blocked = null;
    failure = null;
    showErrors = false;
    reference = '';
    incomeAmount = '';
    incomeInvalid = false;
    acknowledged = false;
    otherText = '';
    if (op) chooseOutcome(op);
    else if (allows('mark_external')) chooseOutcome('mark_external');
    else {
      const only = outcomes.filter((candidate) => canCount(candidate) > 0);
      if (only.length === 1) chooseOutcome(only[0]!);
      else {
        outcome = null;
        preset = '';
      }
    }
    open = true;
  };
  const closeSheet = () => {
    if (saving) return;
    open = false;
  };

  const confirmLabel = $derived.by(() => {
    if (outcome === 'mark_external') return b('confirmMark', { hours: hours(selection.minutes) });
    if (outcome === 'revert_external') return b('confirmRevert', { count: selected.length });
    if (outcome === 'reopen') return b('confirmReopen', { count: selected.length });
    if (outcome === 'delete') return b('confirmDelete', { count: selected.length });
    if (outcome === 'edit') return b('confirmEdit', { count: selected.length });
    return b('changeThese');
  });

  type BatchResponse = {
    success?: boolean;
    code?: string;
    message?: string;
    applied?: Array<{ id: string; version: number | null }>;
    count?: number;
    minutes?: number;
    minutesAfter?: number;
    blocked?: BlockedItem[];
  };
  async function post(
    body: Record<string, unknown>,
  ): Promise<{ status: number; data: BatchResponse }> {
    const response = await fetch(`${base}/app/api/time/owner-controls/batch`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    });
    let data: BatchResponse = {};
    try {
      data = (await response.json()) as BatchResponse;
    } catch {
      data = {};
    }
    return { status: response.status, data };
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    await apply();
  }

  /** Sends the change; `next` is the consent the refusal asked for ("continue" buttons). */
  async function apply(next: Partial<{ releaseDraft: boolean; ensureAssignment: boolean }> = {}) {
    if (saving) return;
    if (!ready || !outcome) {
      showErrors = true;
      return;
    }
    const operation = outcome;
    const typedIncome = operation === 'mark_external' ? incomeAmount.trim() : '';
    incomeInvalid = false;
    if (
      typedIncome &&
      (!/^\d{1,12}(?:[.,]\d{1,2})?$/u.test(typedIncome) || !incomeDate || !incomeCurrency)
    ) {
      incomeInvalid = true;
      failure = externalIncomeText(locale, 'invalid');
      await tick();
      document.querySelector<HTMLElement>('[data-bulk-problem]')?.focus();
      return;
    }
    if (next.releaseDraft && blocked) {
      consentedDrafts = { ...consentedDrafts, ...Object.fromEntries(
        blocked.flatMap(row => row.code === 'on_draft_invoice' && row.invoice ? [[row.id, row.invoice.id]] : [])
      ) };
    }
    consent = { ...consent, ...next };
    saving = true;
    blocked = null;
    failure = null;
    const items = selected.map((item) => ({
      id: item.id, version: item.version,
      ...(consent.releaseDraft ? { draftInvoiceId: consentedDrafts[item.id] ?? null } : {}),
    }));
    const ref = reference.trim();
    try {
      const { status, data } = await post({
        operation,
        reason: reasonText,
        ...(operation === 'mark_external' && ref ? { reference: ref.slice(0, 200) } : {}),
        ...(typedIncome
          ? { income: { amount: typedIncome, currency: incomeCurrency, invoiceDate: incomeDate } }
          : {}),
        ...(operation === 'edit' && editChange ? { change: editChange } : {}),
        ...(consent.releaseDraft ? { releaseDraft: true } : {}),
        ...(operation === 'edit' && consent.ensureAssignment ? { ensureAssignment: true } : {}),
        items,
      });
      if (status === 200 && data.success) {
        open = false;
        selection.banner = {
          operation,
          count: Number(data.count ?? items.length),
          minutes: Number(
            operation === 'edit'
              ? (data.minutesAfter ?? data.minutes ?? selection.minutes)
              : (data.minutes ?? selection.minutes),
          ),
          reference: operation === 'mark_external' && ref ? ref : null,
          applied: data.applied ?? [],
          state: 'done',
        };
        selection.clear();
        await invalidateAll();
        await tick();
        selection.focusBanner();
      } else if (status === 409 && data.code === 'BATCH_BLOCKED') {
        blocked = data.blocked ?? [];
        blockedTotal = items.length;
      } else if (status === 401 || status === 403) {
        failure = b('forbidden');
      } else if (data.message && externalIncomeServerText(locale, data.message)) {
        failure = `${b('failed')} ${externalIncomeServerText(locale, data.message)}`;
      } else if (status === 409 && data.code) {
        failure = `${b('failed')} ${timeBulkBlockText(locale, data.code)}`;
      } else {
        failure = b('failed');
      }
    } catch {
      failure = b('failed');
    } finally {
      saving = false;
    }
    if (blocked || failure) {
      await tick();
      document.querySelector<HTMLElement>('[data-bulk-problem]')?.focus();
    }
  }

  /** "Untick these": the blocked rows leave the selection; the outcome and reason stay. */
  async function removeBlocked() {
    const rows = blocked ?? [];
    selection.remove(rows.map((item) => item.id));
    blocked = null;
    if (!selection.count) {
      open = false;
      return;
    }
    if (rows.some((item) => item.code === 'stale' || item.code === 'not_found'))
      await invalidateAll();
    await tick();
    document.querySelector<HTMLElement>('[data-testid="ov-bulk-confirm"]')?.focus();
  }

  /** "Reload" on changed entries: fresh versions, the selection and the reason stay. */
  async function reloadGroup(group: BlockedGroup<BlockedItem>) {
    await invalidateAll();
    const done = new Set(group.rows.map((row) => row.id));
    const rest = (blocked ?? []).filter((row) => !done.has(row.id));
    blocked = rest.length ? rest : null;
  }

  function untick(op: OverviewBulkOp) {
    selection.remove(missing(op).map((item) => item.id));
  }

  // ---- Banner --------------------------------------------------------------------------
  const banner = $derived(selection.banner);
  const bannerText = $derived.by(() => {
    if (!banner) return '';
    const params = { count: banner.count, hours: hours(banner.minutes) };
    if (banner.state === 'undone') return b('undone', { hours: hours(banner.minutes) });
    if (banner.operation === 'mark_external')
      return banner.reference
        ? b('doneMarkReference', { ...params, reference: banner.reference })
        : b('doneMark', params);
    if (banner.operation === 'revert_external') return b('doneRevert', params);
    if (banner.operation === 'reopen') return b('doneReopen', params);
    if (banner.operation === 'edit') return b('doneEdit', params);
    return b('doneDelete', params);
  });
  const seeHref = $derived.by(() => {
    const query = new URLSearchParams($page.url.searchParams);
    query.set('status', 'invoiced_outside');
    query.delete('cpage');
    query.set('cell', query.get('cell') || '*|*');
    return `${base}/app/time?${query.toString()}`;
  });
  const registerBanner = (node: HTMLElement) => {
    selection.bannerElement = node;
    return {
      destroy() {
        if (selection.bannerElement === node) selection.bannerElement = null;
      },
    };
  };

  async function undo() {
    const current = selection.banner;
    if (!current || current.state !== 'done' || current.operation !== 'mark_external') return;
    const items = current.applied
      .filter((item) => typeof item.version === 'number')
      .map((item) => ({ id: item.id, version: item.version as number }));
    if (!items.length) return;
    selection.banner = { ...current, state: 'undoing' };
    try {
      const { status, data } = await post({
        operation: 'revert_external',
        reason: b('undoReason'),
        items,
      });
      selection.banner = {
        ...current,
        applied: data.applied ?? current.applied,
        state: status === 200 && data.success ? 'undone' : 'undo_failed',
      };
      if (status === 200 && data.success) await invalidateAll();
    } catch {
      selection.banner = { ...current, state: 'undo_failed' };
    }
    await tick();
    selection.focusBanner();
  }
</script>

{#if part === 'banner'}
  {#if banner}
    <div
      class="ovb-banner"
      class:is-error={banner.state === 'undo_failed'}
      role="status"
      tabindex="-1"
      data-testid="ov-bulk-banner"
      use:registerBanner
    >
      <p class="ovb-banner-text" data-portal-live-text>{bannerText}</p>
      {#if banner.state === 'undo_failed'}
        <p class="ovb-banner-text">{b('undoFailed')}</p>
      {/if}
      {#if banner.operation === 'mark_external' && banner.state !== 'undone'}
        <div class="ovb-banner-actions">
          {#if banner.state === 'done' || banner.state === 'undoing'}
            <button
              type="button"
              class="secondary-button"
              disabled={banner.state === 'undoing'}
              data-testid="ov-bulk-undo"
              onclick={undo}>{banner.state === 'undoing' ? b('undoing') : b('undo')}</button
            >
          {/if}
          <a class="ovb-link" href={seeHref} data-sveltekit-noscroll data-testid="ov-bulk-see"
            >{b('seeThem')}</a
          >
        </div>
      {/if}
    </div>
  {/if}
{:else if selection.count > 0}
  <div class="ovb-bar" role="region" aria-label={b('barRegion')} data-testid="ov-bulk-bar">
    <p class="ovb-bar-text" aria-live="polite" data-portal-live-text>
      <strong>{summary}</strong>
      <span class="ovb-muted">{projectText}</span>
    </p>
    <div class="ovb-bar-actions">
      <button type="button" class="text-button ovb-text-button" onclick={() => selection.clear()}
        >{b('clearSelection')}</button
      >
      <!-- Wide screens: each allowed action with the count it can apply. -->
      <div class="ovb-bar-ops" data-testid="ov-bulk-ops">
        {#each outcomes as op (op)}
          {@const n = canCount(op)}
          {#if n > 0}
            <button
              type="button"
              class={op === 'delete' ? 'secondary-button ovb-op is-danger' : 'secondary-button ovb-op'}
              onclick={() => openSheet(op)}
              data-testid={`ov-bulk-op-${op}`}
              data-portal-live-text>{b(outcomeKeys[op].label)} ({n})</button
            >
          {/if}
        {/each}
      </div>
      <button
        type="button"
        class="primary-button ovb-primary ovb-change"
        onclick={() => openSheet()}
        data-testid="ov-bulk-change">{b('changeThese')}</button
      >
      <!-- Phones: one button that opens the sheet. -->
      <button
        type="button"
        class="primary-button ovb-primary ovb-actions-button"
        onclick={() => openSheet()}
        data-testid="ov-bulk-actions">{b('actions')}</button
      >
    </div>
  </div>
{/if}

{#if part === 'bar'}
  <ResponsiveSheet
    {open}
    title={b('sheetTitle', { count: selected.length, hours: hours(selection.minutes) })}
    closeLabel={b('close')}
    protectChanges
    class="ovb-sheet"
    onclose={closeSheet}
  >
    <form
      class="ovb-form"
      aria-busy={saving}
      onsubmit={submit}
      novalidate
      data-testid="ov-bulk-form"
    >
      {#if blocked}
        <div
          class="ovb-problem"
          data-ui="problem-notice"
          data-kind="error"
          role="alert"
          tabindex="-1"
          data-bulk-problem
          data-testid="ov-bulk-blocked"
        >
          <p><strong>{b('nothingChanged')}</strong></p>
          <p>{b('blockedTitle', { count: blocked.length, total: blockedTotal })}</p>
          <div class="ovb-groups">
            {#each blockedGroups as group (group.key)}
              {@const first = group.rows[0]!}
              {@const notice = ownerBlockNotice(
                locale,
                {
                  code: group.code,
                  invoice: group.invoice,
                  entryId: first.id,
                  workerId: workerIdOf(first.id),
                  workDate: first.workDate,
                  fix: first.fix ?? null,
                },
                base,
              )}
              <section class="ovb-group" data-testid="ov-bulk-blocked-group" data-code={group.code}>
                <p class="ovb-group-reason" data-portal-live-text>{notice.message}</p>
                <ul>
                  {#each group.rows as item (item.id)}
                    <li data-portal-live-text>
                      {[
                        item.workDate ? formatDate(item.workDate) : '',
                        item.workerName ?? '',
                        typeof item.minutes === 'number' ? `${hours(item.minutes)} h` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </li>
                  {/each}
                </ul>
                {#if notice.fix?.reload}
                  <button
                    type="button"
                    class="secondary-button ovb-fix"
                    onclick={() => reloadGroup(group)}
                    data-testid="ov-bulk-fix">{notice.fix.label}</button
                  >
                {:else if notice.fix?.href}
                  <a class="secondary-button ovb-fix" href={notice.fix.href} data-testid="ov-bulk-fix"
                    >{notice.fix.label}</a
                  >
                {/if}
              </section>
            {/each}
          </div>
          {#if continueOffer}
            <div class="ovb-continue" data-testid="ov-bulk-continue">
              {#if continueOffer.extend}<p class="ovb-muted">{b('extendBulkHelp')}</p>{/if}
              {#if continueOffer.drafts}
                <p class="ovb-muted">
                  {b('draftContinueHelp', { labels: continueOffer.labels.join(', ') })}
                </p>
              {/if}
              <button
                type="button"
                class="primary-button ovb-untick"
                disabled={saving}
                onclick={() =>
                  apply({
                    releaseDraft: consent.releaseDraft || continueOffer.drafts,
                    ensureAssignment: consent.ensureAssignment || continueOffer.extend,
                  })}
                data-testid="ov-bulk-continue-button"
                >{continueOffer.extend ? b('extendBulk') : b('draftContinue')}</button
              >
            </div>
          {/if}
          <p class="ovb-muted">{b('blockedFixHint')}</p>
          <button
            type="button"
            class={continueOffer ? 'secondary-button ovb-untick' : 'primary-button ovb-untick'}
            onclick={removeBlocked}
            data-testid="ov-bulk-untick">{b('untick')}</button
          >
        </div>
      {:else if failure}
        <div
          class="ovb-problem"
          data-ui="problem-notice"
          data-kind="error"
          role="alert"
          tabindex="-1"
          data-bulk-problem
        >
          <p>{failure}</p>
        </div>
      {/if}

      <fieldset class="ovb-outcomes">
        <legend>{b('whatChange')}</legend>
        {#each outcomes as op (op)}
          {@const blockedCount = missing(op).length}
          {@const n = canCount(op)}
          <div
            class="ovb-outcome"
            class:is-danger={op === 'delete'}
            class:is-disabled={n === 0}
          >
            <label class="ovb-outcome-card">
              <input
                type="radio"
                name="ovb-outcome"
                value={op}
                checked={outcome === op}
                disabled={n === 0 || saving}
                onchange={() => chooseOutcome(op)}
                data-testid={`ov-bulk-outcome-${op}`}
              />
              <span class="ovb-outcome-text">
                <strong>{b(outcomeKeys[op].label)} ({n})</strong>
                <span class="ovb-muted">{b(outcomeKeys[op].help)}</span>
              </span>
            </label>
            {#if blockedCount > 0 && n > 0}
              <p class="ovb-outcome-blocked">
                <span>{b('outcomePartial', { count: blockedCount })}</span>
                <button type="button" class="text-button ovb-text-button" onclick={() => untick(op)}
                  >{b('untick')}</button
                >
              </p>
            {/if}
          </div>
        {/each}
      </fieldset>

      <details class="ovb-entries" open={selected.length <= 5}>
        <summary>{b('selectedEntries')} ({selected.length})</summary>
        <ul data-portal-live-text>
          {#each selected as item (item.id)}
            <li>{formatDate(item.work_date)} · {item.worker_name} · {hours(item.minutes)} h</li>
          {/each}
        </ul>
      </details>

      {#if outcome}
        <fieldset
          class="ovb-reasons"
          aria-describedby={showErrors && !reasonValid ? 'ovb-reason-error' : undefined}
        >
          <legend>{b('why')}</legend>
          {#each presets(outcome) as option (option.key)}
            <label class="ovb-choice">
              <input
                type="radio"
                name="ovb-reason"
                value={option.key}
                checked={preset === option.key}
                disabled={saving}
                onchange={() => (preset = option.key)}
              />
              <span>{option.label}</span>
            </label>
          {/each}
          {#if preset === 'other'}
            <label class="ovb-field">
              <span>{b('otherLabel')}</span>
              <textarea
                name="ovb-other"
                rows="3"
                maxlength="2000"
                required
                bind:value={otherText}
                disabled={saving}
                aria-invalid={showErrors && !reasonValid ? 'true' : undefined}
                aria-describedby="ovb-other-hint"
              ></textarea>
              <span id="ovb-other-hint" class="ovb-muted">{b('otherHint')}</span>
            </label>
          {/if}
          {#if showErrors && !reasonValid}
            <p id="ovb-reason-error" class="ovb-error">{b('reasonMissing')}</p>
          {/if}
        </fieldset>

        {#if outcome === 'edit'}
          <fieldset
            class="ovb-reasons ovb-edit"
            aria-describedby={showErrors && !editValid ? 'ovb-edit-error' : undefined}
            data-testid="ov-bulk-edit"
          >
            <legend>{b('outcomeEditHelp')}</legend>
            {#each [['category', 'editKindCategory'], ['minutes', 'editKindMinutes'], ['add', 'editKindAdd']] as const as [kind, label] (kind)}
              <label class="ovb-choice">
                <input
                  type="radio"
                  name="ovb-edit-kind"
                  value={kind}
                  checked={editKind === kind}
                  disabled={saving}
                  onchange={() => (editKind = kind)}
                  data-testid={`ov-bulk-edit-${kind}`}
                />
                <span>{b(label)}</span>
              </label>
            {/each}
            {#if editKind === 'category'}
              <label class="ovb-field">
                <span>{b('editNewType')}</span>
                <select
                  name="ovb-edit-category"
                  bind:value={editCategory}
                  disabled={saving}
                  data-testid="ov-bulk-edit-category-value"
                >
                  {#each editTypes as [value, label] (value)}
                    <option {value}>{b(label)}</option>
                  {/each}
                </select>
              </label>
            {:else if editKind === 'minutes'}
              <label class="ovb-field">
                <span>{b('editHoursLabel')}</span>
                <input
                  type="text"
                  name="ovb-edit-hours"
                  inputmode="decimal"
                  autocomplete="off"
                  bind:value={editHours}
                  disabled={saving}
                  aria-invalid={showErrors && !editValid ? 'true' : undefined}
                  data-testid="ov-bulk-edit-hours"
                />
              </label>
            {:else}
              <label class="ovb-field">
                <span>{b('editAddLabel')}</span>
                <input
                  type="text"
                  name="ovb-edit-add"
                  inputmode="decimal"
                  autocomplete="off"
                  bind:value={editAdd}
                  disabled={saving}
                  aria-invalid={showErrors && !editValid ? 'true' : undefined}
                  data-testid="ov-bulk-edit-add"
                />
              </label>
            {/if}
            {#if showErrors && !editValid}
              <p id="ovb-edit-error" class="ovb-error">
                {editKind === 'add' ? b('editAddInvalid') : b('editHoursInvalid')}
              </p>
            {/if}
          </fieldset>
        {/if}

        {#if outcome === 'mark_external'}
          <label class="ovb-field">
            <span>{b('reference')}</span>
            <input
              type="text"
              name="ovb-reference"
              maxlength="200"
              autocomplete="off"
              bind:value={reference}
              disabled={saving}
              data-testid="ov-bulk-reference"
            />
          </label>
          <ExternalIncomeFields
            {locale}
            bind:amount={incomeAmount}
            bind:currency={incomeCurrency}
            bind:date={incomeDate}
            help="helpBulk"
            invalid={incomeInvalid}
            idPrefix="ovb-income"
          />
        {/if}

        <p class="ovb-summary" data-testid="ov-bulk-summary" data-portal-live-text>
          {b('confirmSummary', {
            count: selected.length,
            hours: hours(selection.minutes),
            project: projectText,
          })}
        </p>
        <p class="ovb-effect" class:is-danger={outcome === 'delete'}>
          {b(outcomeKeys[outcome].effect)}
        </p>
        {#if outcome === 'delete' && outcomes.includes('mark_external')}
          <button
            type="button"
            class="text-button ovb-text-button"
            onclick={() => chooseOutcome('mark_external')}>{b('deleteTip')}</button
          >
        {/if}

        {#if needsAck}
          <label class="ovb-choice ovb-ack">
            <input
              type="checkbox"
              name="ovb-ack"
              bind:checked={acknowledged}
              disabled={saving}
              aria-invalid={showErrors && !acknowledged ? 'true' : undefined}
              aria-describedby={showErrors && !acknowledged ? 'ovb-ack-error' : undefined}
            />
            <span>{outcome === 'delete' ? b('ackDelete') : b('ackReopen')}</span>
          </label>
          {#if showErrors && !acknowledged}
            <p id="ovb-ack-error" class="ovb-error">{b('ackMissing')}</p>
          {/if}
        {/if}

        {#if overCap}
          <p class="ovb-error" role="status">{cap === OWNER_CAP ? b('capOwner') : b('capAll')}</p>
        {/if}
      {/if}

      {#if saving}
        <p class="ovb-muted" role="status">{b('saving')}</p>
      {/if}

      <div class="sheet-form-actions ovb-actions">
        <button type="button" class="secondary-button" disabled={saving} onclick={closeSheet}
          >{b('cancel')}</button
        >
        <button
          type="submit"
          class={outcome === 'delete' ? 'danger-button' : 'primary-button'}
          disabled={saving || !outcome || overCap || (outcome !== null && !allows(outcome))}
          data-testid="ov-bulk-confirm"
          data-portal-live-text>{saving ? b('saving') : confirmLabel}</button
        >
      </div>
    </form>
  </ResponsiveSheet>
{/if}

<style>
  .ovb-continue {
    display: grid;
    gap: 0.4rem;
  }
  .ovb-banner {
    display: grid;
    gap: 0.4rem;
    padding: 0.75rem 1rem;
    border: 1px solid #8fc7a3;
    border-left-width: 4px;
    border-radius: var(--ja-radius, 10px);
    background: #eef8f1;
    color: var(--ja-ink, #1c2430);
  }
  .ovb-banner.is-error {
    border-color: #e0a3a3;
    background: #fdf0f0;
  }
  .ovb-banner:focus-visible {
    outline: 3px solid var(--ja-focus, #2563eb);
    outline-offset: 2px;
  }
  .ovb-banner-text {
    margin: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .ovb-banner-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 1rem;
  }
  .ovb-link {
    display: inline-flex;
    align-items: center;
    min-height: var(--ja-target-min, 44px);
    font-weight: 700;
  }
  /* Sticky selection bar (same pattern as the approvals bulk bar). */
  .ovb-bar {
    position: sticky;
    bottom: 0.75rem;
    z-index: 5;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.75rem 1rem;
    border: 1px solid var(--ja-ink, #1c2430);
    border-radius: var(--ja-radius, 10px);
    background: var(--ja-white, #fff);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.15);
  }
  .ovb-bar-text {
    display: grid;
    gap: 0.1rem;
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .ovb-bar-ops {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .ovb-op {
    min-height: var(--ja-target-min, 44px);
    font-size: 0.9rem;
  }
  .ovb-op.is-danger {
    color: var(--ja-status-danger, #b42318);
  }
  .ovb-actions-button {
    display: none;
  }
  .ovb-summary {
    margin: 0;
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  .ovb-groups {
    display: grid;
    gap: 0.6rem;
  }
  .ovb-group {
    display: grid;
    gap: 0.35rem;
    padding: 0.6rem 0.75rem;
    border: 1px solid #e0a3a3;
    border-radius: var(--ja-control-radius, 8px);
    background: var(--ja-white, #fff);
    min-width: 0;
  }
  .ovb-group-reason {
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  .ovb-group ul {
    max-height: 12rem;
  }
  .ovb-fix,
  .ovb-untick {
    justify-self: start;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: var(--ja-target-min, 44px);
    max-width: 100%;
    text-align: center;
  }
  .ovb-bar-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .ovb-text-button {
    display: inline-flex;
    align-items: center;
    min-height: var(--ja-target-min, 44px);
    padding: 0 0.5rem;
    border: 0;
    background: none;
    color: var(--ja-link, #1d4f91);
    font: inherit;
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 0.18em;
    cursor: pointer;
    box-shadow: none;
  }
  .ovb-text-button:disabled {
    cursor: progress;
    opacity: 0.65;
  }
  .ovb-primary {
    min-height: var(--ja-target-min, 44px);
    font-size: 0.9rem;
  }
  .ovb-form {
    display: grid;
    gap: 1rem;
    min-width: 0;
  }
  .ovb-problem {
    display: grid;
    gap: 0.5rem;
    padding: 0.75rem 1rem;
    border: 1px solid #e0a3a3;
    border-left: 4px solid var(--ja-status-danger, #dc2626);
    border-radius: var(--ja-radius, 10px);
    background: #fdf0f0;
  }
  .ovb-problem p,
  .ovb-problem ul {
    margin: 0;
  }
  .ovb-problem ul {
    padding-left: 1.25rem;
    max-height: 30vh;
    overflow: auto;
    overflow-wrap: anywhere;
  }
  .ovb-problem a {
    display: inline-flex;
    align-items: center;
    min-height: var(--ja-target-min, 44px);
    font-weight: 700;
  }
  .ovb-outcomes,
  .ovb-reasons {
    display: grid;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  .ovb-outcomes legend,
  .ovb-reasons legend {
    padding: 0;
    margin-bottom: 0.4rem;
    font-weight: 800;
  }
  .ovb-outcome {
    display: grid;
    gap: 0.25rem;
    border: 1px solid var(--ja-control-border, #b8c0cc);
    border-radius: var(--ja-control-radius, 8px);
    background: var(--ja-white, #fff);
  }
  .ovb-outcome:has(input:checked) {
    border-color: var(--ja-ink, #1c2430);
    box-shadow: inset 0 0 0 1px var(--ja-ink, #1c2430);
  }
  .ovb-outcome.is-danger:has(input:checked) {
    border-color: var(--ja-status-danger, #dc2626);
    box-shadow: inset 0 0 0 1px var(--ja-status-danger, #dc2626);
  }
  .ovb-outcome.is-disabled .ovb-outcome-text {
    opacity: 0.7;
  }
  .ovb-outcome-card {
    display: grid;
    grid-template-columns: 1.5rem minmax(0, 1fr);
    gap: 0.6rem;
    align-items: start;
    min-height: var(--ja-target-min, 44px);
    padding: 0.7rem 0.85rem;
    cursor: pointer;
  }
  .ovb-outcome-card input,
  .ovb-choice input {
    width: 1.25rem;
    height: 1.25rem;
    margin: 0.1rem 0 0;
  }
  .ovb-outcome-text {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .ovb-outcome-blocked {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 0.75rem;
    margin: 0;
    padding: 0 0.85rem 0.4rem 2.95rem;
    font-size: 0.9rem;
    color: #8a5300;
  }
  .ovb-muted {
    color: var(--ja-steel, #5b6573);
    font-size: 0.9rem;
  }
  .ovb-entries ul {
    max-height: 30vh;
    overflow: auto;
    margin: 0.4rem 0 0;
    padding-left: 1.25rem;
    overflow-wrap: anywhere;
  }
  .ovb-entries summary {
    min-height: var(--ja-target-min, 44px);
    display: flex;
    align-items: center;
    font-weight: 700;
    cursor: pointer;
  }
  .ovb-choice {
    display: grid;
    grid-template-columns: 1.5rem minmax(0, 1fr);
    gap: 0.6rem;
    align-items: center;
    min-height: var(--ja-target-min, 44px);
    cursor: pointer;
  }
  .ovb-field {
    display: grid;
    gap: 0.3rem;
    font-weight: 700;
  }
  .ovb-field input,
  .ovb-field textarea {
    min-height: var(--ja-target-min, 44px);
    border: 1px solid var(--ja-control-border, #b8c0cc);
    border-radius: var(--ja-control-radius, 8px);
    padding: 0.5rem 0.6rem;
    font: inherit;
    font-weight: 400;
    width: 100%;
    box-sizing: border-box;
  }
  .ovb-effect {
    margin: 0;
    padding: 0.6rem 0.8rem;
    border-radius: var(--ja-control-radius, 8px);
    background: var(--ja-surface, #f6f8fa);
  }
  .ovb-effect.is-danger {
    background: #fdf0f0;
    color: #8f1d14;
    font-weight: 600;
  }
  .ovb-error {
    margin: 0;
    color: #b42318;
    font-weight: 600;
  }
  .ovb-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
    position: sticky;
    bottom: 0;
    padding-top: 0.75rem;
    border-top: 1px solid var(--ja-line, #d5dbe3);
    background: var(--ja-white, #fff);
  }
  .ovb-actions button {
    min-height: var(--ja-target-min, 44px);
  }
  @media (max-width: 760px) {
    .ovb-bar {
      bottom: calc(0.5rem + env(safe-area-inset-bottom, 0px));
    }
  }
  /* The phone bottom navigation is fixed at 4.2rem (responsive.css); keep the bar above it. */
  /* Phones (plan 06 section 8.2): fixed at the bottom with the count and one "Actions" button. */
  @media (max-width: 620px) {
    .ovb-bar {
      position: fixed;
      left: 16px;
      right: 16px;
      bottom: calc(4.2rem + 0.5rem + env(safe-area-inset-bottom, 0px));
      gap: 0.4rem;
      padding: 0.5rem 0.75rem;
    }
    .ovb-bar-text {
      flex: 1 1 100%;
    }
    .ovb-bar-actions {
      width: 100%;
      flex-wrap: nowrap;
    }
    .ovb-bar-actions > button {
      flex: 1 1 0;
      justify-content: center;
    }
    .ovb-bar-ops,
    .ovb-change {
      display: none;
    }
    .ovb-actions-button {
      display: inline-flex;
      align-items: center;
    }
    .ovb-fix,
    .ovb-untick {
      justify-self: stretch;
      width: 100%;
    }
    .ovb-actions {
      flex-direction: column;
    }
    .ovb-actions button {
      width: 100%;
    }
  }
</style>
