<script lang="ts">
  import { backOfficeText } from './back-office-copy';
  import { moneyText } from './money-copy';
  import { suggestedTimeAssignmentDate, type TimeAssignmentSpan } from './time-assignment-date';
  import { base } from '$app/paths';
  import { goto, invalidateAll } from '$app/navigation';
  import { page } from '$app/stores';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { translateControlledValue } from '$lib/i18n/controlled-values';
  import { clockHoursFromMinutes } from '$lib/portal/minute-hours';
  import { timeWeekText } from '$lib/portal/sections/time-week-copy';
  import {
    timeOwnerControlsDate,
    timeOwnerControlsReason,
    timeOwnerControlsText,
    type TimeOwnerControlsCopyKey,
  } from '$lib/portal/time-owner-controls-copy';
  import {
    hasOwnerBlockSentence,
    ownerBlockFix,
    ownerBlockMessage,
    type OwnerBlockFix,
    type OwnerBlockInput,
  } from '$lib/portal/owner-block-fix';
  import ExternalIncomeFields from '$lib/portal/ExternalIncomeFields.svelte';
  import ExternalIncomePanel from '$lib/portal/ExternalIncomePanel.svelte';
  import TimeEntryHourlyRates from './TimeEntryHourlyRates.svelte';
  import { externalIncomeServerText, externalIncomeText } from '$lib/portal/external-income-copy';

  /**
   * Owner/Finance controls on approved hours (owner request 2026-12-04, BBS Mexico):
   * "Invoiced outside the system" (Owner, Finance), and for the Owner: edit approved hours,
   * reopen as draft or delete. Every action asks for a reason and is audited server-side.
   */
  type Status = {
    projectOptions?: Array<{ id: string; name: string; workers: Array<{
      id: string; name: string; assignments: TimeAssignmentSpan[];
    }> }>;
    workerOptions?: Array<{ id: string; name: string }>;
    externalInvoice: {
      reason: string;
      reference: string | null;
      markedAt: string;
      markedByName: string | null;
    } | null;
    canMarkExternal: boolean;
    markExternalBlock: string | null;
    canRevertExternal: boolean;
    /** Open point 26: the amount invoiced outside (income), while the mark is live. */
    externalIncome?: {
      amountMinor: string;
      currency: string;
      invoiceDate: string;
      reference: string | null;
      version: number;
      batchTotalMinor: string | null;
    } | null;
    externalIncomeAvailable?: boolean;
    canEditExternalIncome?: boolean;
    projectCurrency?: string;
    canOwnerEdit: boolean;
    ownerEditBlock: string | null;
    canOwnerManage: boolean;
    ownerManageBlock: string | null;
    draftInvoice?: { invoiceId: string; label: string; releasable: boolean } | null;
    blocks?: Partial<Record<'mark_external' | 'edit' | 'delete' | 'reopen', OwnerBlockInput | null>>;
    /** R5: the viewer is the back office (edit only; proposal while the owner switch is on). */
    backOffice?: boolean;
    backOfficeProposes?: boolean;
  };
  let {
    id,
    version,
    status,
    role,
    locale,
    record,
    approved = true,
    waiting = false,
    startEditing = false,
    onchanged,
  }: {
    id: string;
    version: number;
    status: Status;
    role: string;
    locale: PortalLocale;
    record: {
      project_id?: string;
      worker_id?: string;
      work_date: string;
      category: string;
      minutes: number;
      start_time: string | null;
      end_time: string | null;
      break_minutes: number | null;
      activity_summary: string;
    };
    /** False right after "Reopen as draft": only the confirmation line is shown. */
    approved?: boolean;
    /** R2: waiting hours (Owner): the edit form also offers "Save and approve". */
    waiting?: boolean;
    startEditing?: boolean;
    /**
     * R2 follow-up: the panel inside the project tab's edit sheet. Called after every saved
     * change instead of leaving the page (delete, reopen); the sheet reloads the list.
     */
    onchanged?: (operation: string) => void;
  } = $props();

  const c = (key: TimeOwnerControlsCopyKey, params: Record<string, string | number> = {}) =>
    timeOwnerControlsText(locale, key, params);
  const reasonText = (message: string) =>
    externalIncomeServerText(locale, message) ?? timeOwnerControlsReason(locale, message);
  const isOwner = $derived(role === 'owner_admin');
  const canonicalCategories = ['regular', 'overtime', 'travel', 'standby'] as const;
  /** Same words as the entry page (Work / Overtime / Travel / Standby, then controlled values). */
  const categoryText = (category: string): string =>
    category === 'regular'
      ? timeWeekText(locale, 'work')
      : category === 'overtime' || category === 'travel' || category === 'standby'
        ? timeWeekText(locale, category)
        : translateControlledValue(locale, 'timeCategory', category);

  type FormKey = 'mark_external' | 'revert_external' | 'edit' | 'manage';
  type Field = 'reason' | 'hours' | 'times' | 'workerId';
  const formKey = (operation: string): FormKey =>
    operation === 'reopen' || operation === 'delete'
      ? 'manage'
      : operation === 'edit_and_approve'
        ? 'edit'
        : (operation as FormKey);

  let busy = $state<string | null>(null);
  let consentFor = $state('');
  const consentKey = $derived(status.draftInvoice?.releasable && (isOwner || role === 'finance_admin') ? `${id}:${version}:${status.draftInvoice.invoiceId}` : '');
  const releasesDraft = $derived(Boolean(consentKey && consentFor === consentKey));
  const canMark = $derived(status.canMarkExternal || (releasesDraft && status.blocks?.mark_external?.code === 'on_draft_invoice'));
  const canEdit = $derived(status.canOwnerEdit || (releasesDraft && status.blocks?.edit?.code === 'on_draft_invoice'));
  const canManage = $derived(status.canOwnerManage || (releasesDraft && ['delete', 'reopen'].some((verb) => status.blocks?.[verb as 'delete' | 'reopen']?.code === 'on_draft_invoice')));
  const canManageVerb = (verb: 'delete' | 'reopen') => !status.blocks?.[verb] || (releasesDraft && status.blocks[verb]?.code === 'on_draft_invoice');
  let message = $state('');
  let failed = $state(false);
  let activeForm = $state<FormKey | null>(null);
  let invalidField = $state<Field | null>(null);
  /** R2 (plan 06 section 7): the button under a block message that leads to where it is lifted. */
  let fix = $state<OwnerBlockFix | null>(null);
  /** Short confirmation kept outside the forms so it survives the reload of the page data. */
  let done = $state<TimeOwnerControlsCopyKey | null>(null);
  /**
   * Plan 06 §11: the new day is outside the person's assignment. The notice says who, which
   * project and which day; its one button resends the same change with `ensureAssignment`.
   */
  let extend = $state<{
    personName: string;
    projectLabel: string;
    date: string;
    operation: string;
    payload: Record<string, unknown>;
    reason: string;
  } | null>(null);
  const reopenedFromUrl = $derived($page.url.searchParams.get('status') === 'reopened');

  const shows = (form: FormKey) => Boolean(message) && activeForm === form;
  const bad = (form: FormKey, field: Field) =>
    failed && activeForm === form && invalidField === field;
  const messageId = (form: FormKey) => `otc-message-${form.replace('_', '-')}`;

  // "Invoiced outside the system"
  let externalReason = $state('');
  let externalReference = $state('');
  // Open point 26: optional amount invoiced outside, sent with the mark.
  let incomeAmount = $state('');
  let incomeCurrency = $state('');
  let incomeDate = $state(new Date().toISOString().slice(0, 10));
  let incomeInvalid = $state(false);
  $effect.pre(() => {
    if (!incomeCurrency) incomeCurrency = status.projectCurrency ?? 'USD';
  });
  let revertReason = $state('');
  // Owner edit (initial values from the entry; the form is re-created after each save)
  let editDate = $state('');
  let editWorker = $state('');
  let editProject = $state('');
  const projectChoice = $derived(status.projectOptions?.find((project) => project.id === editProject));
  const projectWorkers = $derived(new Map(projectChoice?.workers.map((person) => [person.id, person])));
  const people = $derived(editProject === record.project_id ? status.workerOptions ?? [] : projectChoice?.workers ?? []);
  const selectedMember = $derived(projectWorkers.get(editWorker));
  const suggestedDate = $derived(suggestedTimeAssignmentDate(selectedMember?.assignments ?? [], editDate));

  function optionDates(personId: string): string {
    const spans = projectWorkers.get(personId)?.assignments ?? [];
    return spans.map(({ from, through }) => through ? `${from} – ${through}` : c('assignmentFrom', { from })).join(', ');
  }

  function changeProject(projectId: string) {
    editProject = projectId;
    const options = projectId === record.project_id ? status.workerOptions
      : status.projectOptions?.find((project) => project.id === projectId)?.workers;
    if (!options?.some((person) => person.id === editWorker)) editWorker = '';
  }
  let editCategory = $state('regular');
  let editHours = $state('');
  let editUseTimes = $state(false);
  let editStart = $state('');
  let editEnd = $state('');
  let editBreak = $state('');
  let editSummary = $state('');
  let editReason = $state('');
  let manageReason = $state('');

  $effect.pre(() => {
    // Reset the edit form whenever the entry version changes (after a save and reload).
    void version;
    editDate = record.work_date;
    editWorker = record.worker_id ?? '';
    editProject = record.project_id ?? '';
    editCategory = record.category;
    editHours = clockHoursFromMinutes(record.minutes);
    editUseTimes = Boolean(record.start_time && record.end_time);
    editStart = record.start_time ?? '';
    editEnd = record.end_time ?? '';
    editBreak = record.break_minutes ? clockHoursFromMinutes(record.break_minutes) : '';
    editSummary = record.activity_summary ?? '';
  });

  /** "7.5" / "7,5" / "7:30" → minutes (null when invalid). */
  function durationMinutes(text: string): number | null {
    const value = text.trim();
    if (!value) return 0;
    const clock = /^(\d{1,2}):([0-5]\d)$/u.exec(value);
    if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
    const decimal = /^(\d{1,2})(?:[.,](\d{1,2}))?$/u.exec(value);
    if (!decimal) return null;
    return (
      Number(decimal[1]) * 60 + Math.round((Number((decimal[2] ?? '').padEnd(2, '0')) * 60) / 100)
    );
  }
  const clockMinutes = (value: string) =>
    /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value)
      ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3))
      : null;
  const editBreakMinutes = $derived(editUseTimes ? durationMinutes(editBreak) : null);
  const editMinutes = $derived.by(() => {
    if (!editUseTimes) {
      const minutes = durationMinutes(editHours);
      return minutes !== null && minutes > 0 && minutes <= 1440 ? minutes : null;
    }
    const start = clockMinutes(editStart);
    const end = clockMinutes(editEnd);
    if (start === null || end === null || start === end || editBreakMinutes === null) return null;
    const result = ((end - start + 1440) % 1440) - editBreakMinutes;
    return result > 0 ? result : null;
  });

  function fail(form: FormKey, text: string, field: Field | null = null) {
    fix = null;
    failed = true;
    activeForm = form;
    invalidField = field;
    message = text;
  }

  async function send(operation: string, payload: Record<string, unknown>, reason: string) {
    if (busy) return;
    const form = formKey(operation);
    done = null;
    extend = null;
    busy = operation;
    activeForm = form;
    invalidField = null;
    message = c('saving');
    failed = false;
    try {
      const response = await fetch(
        `${base}/app/api/time/${encodeURIComponent(id)}/owner-controls`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ operation, version, reason: reason.trim(),
            ...(releasesDraft && ['edit','delete','reopen','mark_external'].includes(operation) ? { releaseDraft: true, draftInvoiceId: status.draftInvoice?.invoiceId } : {}),
            ...payload }),
        },
      );
      const body = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
        code?: string;
        invoice?: { id: string; number: string; state: string } | null;
        fix?: { action: string; href: string | null } | null;
        assignment?: { personName: string; projectLabel: string; date: string } | null;
        result?: { outcome?: string };
      };
      if (
        response.status === 409 &&
        body.code === 'no_assignment' &&
        body.assignment &&
        isOwner &&
        payload.ensureAssignment !== true
      ) {
        message = '';
        failed = false;
        fix = null;
        activeForm = form;
        extend = { ...body.assignment, operation, payload, reason };
        return;
      }
      if (!response.ok || !body.success) {
        const block =
          response.status === 409 && body.code
            ? {
                code: body.code,
                invoice: body.invoice ?? null,
                entryId: id,
                workDate: record.work_date,
                fix: body.fix ?? null,
              }
            : null;
        fail(
          form,
          c('failed', {
            reason:
              block && hasOwnerBlockSentence(block)
                ? ownerBlockMessage(locale, block)
                : body.message
                  ? reasonText(body.message)
                  : c('failedUnknown'),
          }),
        );
        if (block) fix = ownerBlockFix(locale, block, base);
        return;
      }
      externalReason = '';
      externalReference = '';
      incomeAmount = '';
      revertReason = '';
      editReason = '';
      manageReason = '';
      if (onchanged) {
        message = '';
        done = operation === 'edit_and_approve' ? 'approvedDone' : null;
        onchanged(operation);
        return;
      }
      if (operation === 'delete') {
        message = '';
        await goto(`${base}/app/time?lang=${encodeURIComponent(locale)}&deleted=1`);
        return;
      }
      if (operation === 'reopen') {
        // The panel only shows on approved hours: the confirmation travels in the URL.
        message = '';
        const next = new URL($page.url);
        next.searchParams.set('status', 'reopened');
        await goto(`${next.pathname}${next.search}${next.hash}`, {
          replaceState: true,
          noScroll: true,
          keepFocus: true,
          invalidateAll: true,
        });
        return;
      }
      if (operation === 'revert_external') {
        message = '';
        done = 'revertedDone';
      } else if (operation === 'edit_and_approve') {
        message = '';
        done = 'approvedDone';
      } else if (operation === 'edit' && body.result?.outcome === 'proposed') {
        // R5: the back office proposed a change; the owner approves it in Approve.
        message = backOfficeText(locale, 'proposed');
      } else {
        message = c('saved');
      }
      await invalidateAll();
    } catch {
      fail(form, c('failed', { reason: c('failedUnknown') }));
    } finally {
      busy = null;
    }
  }

  function submitExternal(event: SubmitEvent) {
    event.preventDefault();
    incomeInvalid = false;
    const typed = incomeAmount.trim();
    if (typed && (!/^\d{1,12}(?:[.,]\d{1,2})?$/u.test(typed) || !incomeDate)) {
      incomeInvalid = true;
      fail('mark_external', externalIncomeText(locale, 'invalid'));
      return;
    }
    void send(
      'mark_external',
      {
        ...(externalReference.trim() ? { reference: externalReference.trim() } : {}),
        ...(typed
          ? {
              income: {
                amount: typed,
                currency: incomeCurrency || status.projectCurrency || 'USD',
                invoiceDate: incomeDate,
              },
            }
          : {}),
      },
      externalReason,
    );
  }
  function submitRevert(event: SubmitEvent) {
    event.preventDefault();
    void send('revert_external', {}, revertReason);
  }
  function submitEdit(event: SubmitEvent) {
    event.preventDefault();
    saveEdit('edit');
  }
  function saveEdit(operation: 'edit' | 'edit_and_approve') {
    if (isOwner && editProject && !editWorker) {
      fail('edit', c('chooseWorker'), 'workerId');
      return;
    }
    if (editMinutes === null) {
      done = null;
      fail('edit', c('hoursInvalid'), editUseTimes ? 'times' : 'hours');
      return;
    }
    void send(
      operation,
      {
        workDate: editDate,
        ...(isOwner && editProject && editProject !== record.project_id ? { projectId: editProject } : {}),
        ...(isOwner && editWorker && editWorker !== record.worker_id ? { workerId: editWorker } : {}),
        category: editCategory,
        minutes: editMinutes,
        startTime: editUseTimes ? editStart : null,
        endTime: editUseTimes ? editEnd : null,
        breakMinutes: editUseTimes ? (editBreakMinutes ?? 0) : null,
        summary: editSummary.trim(),
      },
      editReason,
    );
  }
  /** "Extend the assignment to this day and save": the same change, with the extension. */
  function extendAndSave() {
    const current = extend;
    if (!current) return;
    void send(current.operation, { ...current.payload, ensureAssignment: true }, current.reason);
  }
  const extendDay = (date: string) =>
    /^\d{4}-\d{2}-\d{2}$/u.test(date)
      ? new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-US', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        }).format(new Date(`${date}T00:00:00Z`))
      : date;
  /** "Reload" refreshes the entry (new version); "Edit instead" opens the edit form. */
  async function useFix(current: OwnerBlockFix) {
    fix = null;
    failed = false;
    message = '';
    if (current.edit) {
      activeForm = 'edit';
      return;
    }
    await invalidateAll();
  }
  /** "Saved." describes the last save only: it goes away once a field changes again. */
  function editChanged() {
    if (!busy && activeForm === 'edit' && !failed) message = '';
  }
  /**
   * A validation error (and aria-invalid) goes away as soon as the field it points at is fixed,
   * not only on the next submit.
   */
  function fieldFixed(form: FormKey, field: Field, fixed: boolean) {
    if (!fixed || busy || !bad(form, field)) return;
    failed = false;
    invalidField = null;
    message = '';
  }
  const reasonFixed = (form: FormKey) => (event: Event & { currentTarget: HTMLInputElement }) =>
    fieldFixed(form, 'reason', event.currentTarget.value.trim().length <= 2000);
  const hoursFixed = () =>
    fieldFixed('edit', editUseTimes ? 'times' : 'hours', editMinutes !== null);
  function submitManage(operation: 'reopen' | 'delete') {
    if (operation === 'delete' && !confirm(c('deleteConfirm')))
      return;
    void send(operation, {}, manageReason);
  }
  // The back office never marks or undoes "invoiced outside": no block to explain.
  const showExternal = $derived(
    !waiting &&
      !status.backOffice &&
      (status.externalInvoice !== null ||
        status.canMarkExternal ||
        status.markExternalBlock !== 'These hours are already non-billable.'),
  );
  /** Nothing can be done: one notice with the most relevant reason instead of three blocks. */
  const nothingPossible = $derived(
    !status.externalInvoice &&
      !canMark &&
      !status.canRevertExternal &&
      !(isOwner && (canEdit || canManage)) &&
      !(status.backOffice && status.canOwnerEdit),
  );
  const nothingReason = $derived(
    isOwner || status.backOffice
      ? (status.ownerEditBlock ?? status.markExternalBlock ?? status.ownerManageBlock)
      : status.markExternalBlock,
  );
</script>

{#snippet fixButton(current: OwnerBlockFix)}
  {#if current.href && !current.edit}
    <a class="secondary-button otc-fix" href={current.href} data-owner-time-fix>{current.label}</a>
  {:else}
    <button
      type="button"
      class="secondary-button otc-fix"
      onclick={() => useFix(current)}
      data-owner-time-fix>{current.label}</button
    >
  {/if}
{/snippet}

{#if !approved && reopenedFromUrl}
  <p class="visually-hidden" role="status" data-owner-time-status>{c('reopenedDone')}</p>
{/if}
{#if approved || status.backOffice || isOwner}
  <section
    class="detail-panel owner-time-controls"
    data-owner-time-controls
    aria-labelledby="owner-time-controls-title"
  >
    <h2 id="owner-time-controls-title">
      {waiting ? c('titleWaiting') : isOwner ? c('titleOwner') : c('titleFinance')}
    </h2>

    {#if done}
      <p class="visually-hidden" role="status" data-owner-time-status>{c(done)}</p>
    {/if}

    {#if isOwner && status.blocks}
      {#each [status.blocks.edit, status.blocks.delete].filter((block, index, blocks) => block && blocks.findIndex((other) => other?.code === block.code) === index) as block}
        {#if block}
          {@const next = ownerBlockFix(locale, { ...block, entryId: id }, base)}
          {#if next}
            <div class="otc-help" data-owner-time-dependency>
              <p>{ownerBlockMessage(locale, block)}</p>
              {@render fixButton(next)}
            </div>
          {/if}
        {/if}
      {/each}
    {/if}
    {#if consentKey && status.draftInvoice}
      <label data-owner-time-draft-consent>
        <input type="checkbox" checked={releasesDraft} onchange={(event) => consentFor = event.currentTarget.checked ? consentKey : ''} />
        {c('releaseForChange', { number: status.draftInvoice.label })}
      </label>
    {/if}
    {#if nothingPossible}
      <p class="otc-help otc-unavailable" data-owner-time-unavailable>
        {nothingReason
          ? c('nothingPossible', { reason: reasonText(nothingReason) })
          : c('nothingPossibleNoReason')}
      </p>
    {:else}
      {#if status.externalInvoice}
        <div class="otc-notice" data-external-invoice-active>
          <p>
            <strong>
              {c('externalActive', {
                date: timeOwnerControlsDate(locale, status.externalInvoice.markedAt),
                by: status.externalInvoice.markedByName
                  ? c('by', { name: status.externalInvoice.markedByName })
                  : '',
              })}
            </strong>
          </p>
          {#if status.externalInvoice.reference}
            <p>{c('referenceLabel')}: {status.externalInvoice.reference}</p>
          {/if}
          <p>{c('reasonLabel')}: {status.externalInvoice.reason}</p>
          {#if status.externalIncomeAvailable}
            <ExternalIncomePanel
              {locale}
              kind="time"
              {id}
              income={status.externalIncome ?? null}
              canEdit={status.canEditExternalIncome === true}
              projectCurrency={status.projectCurrency ?? 'USD'}
              onchanged={onchanged ? () => onchanged('external_income') : undefined}
            />
          {/if}
        </div>
        {#if status.canRevertExternal}
          <details class="otc-block" open={activeForm === 'revert_external'}>
            <summary>{c('revertTitle')}</summary>
            <div class="otc-body">
              <p class="otc-help">{c('revertIntro')}</p>
              <form class="otc-form" novalidate onsubmit={submitRevert}>
                <label>
                  <span>{c('reasonLabel')}</span>
                  <input
                    name="reason"
                    maxlength="2000"
                    autocomplete="off"
                    
                    placeholder={c('reasonPlaceholder')}
                    aria-invalid={bad('revert_external', 'reason') || undefined}
                    aria-describedby={bad('revert_external', 'reason')
                      ? messageId('revert_external')
                      : undefined}
                    bind:value={revertReason}
                    oninput={reasonFixed('revert_external')}
                  />
                </label>
                {#if shows('revert_external')}<p
                    id={messageId('revert_external')}
                    class="otc-message"
                    class:is-danger={failed}
                    role="alert"
                  >
                    {message}
                  </p>{/if}
                {#if shows('revert_external') && failed && fix}{@render fixButton(fix)}{/if}
                <div class="otc-actions">
                  <button
                    type="submit"
                    class="secondary-button"
                    disabled={busy !== null}
                    data-external-invoice-revert>{c('revertSubmit')}</button
                  >
                </div>
              </form>
            </div>
          </details>
        {/if}
      {:else if showExternal}
        <details class="otc-block" open={activeForm === 'mark_external'}>
          <summary>{c('externalTitle')}</summary>
          <div class="otc-body">
            <p class="otc-help">{c('externalIntro')}</p>
            {#if canMark}
              <form class="otc-form" novalidate onsubmit={submitExternal}>
                <label>
                  <span>{c('externalReference')}</span>
                  <input
                    name="reference"
                    maxlength="200"
                    autocomplete="off"
                    bind:value={externalReference}
                  />
                </label>
                {#if status.externalIncomeAvailable}
                  <ExternalIncomeFields
                    {locale}
                    bind:amount={incomeAmount}
                    bind:currency={incomeCurrency}
                    bind:date={incomeDate}
                    invalid={incomeInvalid}
                    idPrefix="otc-income"
                  />
                {/if}
                <label>
                  <span>{c('reasonLabel')}</span>
                  <input
                    name="reason"
                    maxlength="2000"
                    autocomplete="off"
                    
                    placeholder={c('reasonPlaceholder')}
                    aria-invalid={bad('mark_external', 'reason') || undefined}
                    aria-describedby={bad('mark_external', 'reason')
                      ? messageId('mark_external')
                      : undefined}
                    bind:value={externalReason}
                    oninput={reasonFixed('mark_external')}
                  />
                </label>
                {#if shows('mark_external')}<p
                    id={messageId('mark_external')}
                    class="otc-message"
                    class:is-danger={failed}
                    role="alert"
                  >
                    {message}
                  </p>{/if}
                {#if shows('mark_external') && failed && fix}{@render fixButton(fix)}{/if}
                <div class="otc-actions">
                  <button
                    type="submit"
                    class="primary-button"
                    disabled={busy !== null}
                    data-external-invoice-mark>{c('externalSubmit')}</button
                  >
                </div>
              </form>
            {:else if status.markExternalBlock}
              <p class="otc-help">
                {c('unavailable', { reason: reasonText(status.markExternalBlock) })}
              </p>
            {/if}
          </div>
        </details>
      {/if}

      {#if isOwner || status.backOffice}
        <details class="otc-block" open={startEditing || waiting || activeForm === 'edit'}>
          <summary>{waiting ? c('actEditApprove') : c('editTitle')}</summary>
          <div class="otc-body">
            <p class="otc-help">{waiting ? c('helpEditApprove') : c('editIntro')}</p>
            {#if canEdit}
              <form
                class="otc-form"
                novalidate
                onsubmit={submitEdit}
                oninput={editChanged}
                onchange={editChanged}
                data-owner-time-edit
              >
                <div class="otc-grid">
                  {#if isOwner && status.projectOptions?.length && record.project_id}
                    <label>{c('project')}
                      <select name="projectId" value={editProject} onchange={(event) => changeProject(event.currentTarget.value)}>
                        {#each status.projectOptions as project (project.id)}
                          <option value={project.id}>{project.name}</option>
                        {/each}
                      </select>
                    </label>
                  {/if}
                  {#if isOwner && status.workerOptions?.length && record.worker_id}
                    <label>
                      <span>{c('worker')}</span>
                      <select name="workerId" bind:value={editWorker} aria-invalid={bad('edit','workerId') || undefined}>
                        {#if !editWorker}<option value="" disabled>{c('chooseWorker')}</option>{/if}
                        {#each people as person (person.id)}
                          {@const dates = optionDates(person.id)}
                          <option value={person.id}>{person.name}{dates ? ' · ' + dates : ''}</option>
                        {/each}
                      </select>
                    </label>
                  {/if}
                  <label>
                    <span>{c('date')}</span>
                    <input name="workDate" type="date" required bind:value={editDate} />
                  </label>
                  {#if isOwner && suggestedDate && selectedMember && projectChoice}
                    <div class="otc-help" data-owner-time-assignment-dates>
                      <p>{c('assignmentAvailableDates', { person: selectedMember.name, project: projectChoice.name, dates: optionDates(selectedMember.id) })}</p>
                      <button type="button" class="secondary-button" onclick={() => { if (suggestedDate) editDate = suggestedDate; }}>
                        {moneyText(locale, 'useRateDate', { date: suggestedDate })}
                      </button>
                    </div>
                  {/if}
                  <label>
                    <span>{c('category')}</span>
                    <select name="category" bind:value={editCategory}>
                      {#each canonicalCategories as category (category)}
                        <option value={category}>{categoryText(category)}</option>
                      {/each}
                      {#if !(canonicalCategories as readonly string[]).includes(record.category)}
                        <option value={record.category}>{categoryText(record.category)}</option>
                      {/if}
                    </select>
                  </label>
                </div>
                <label class="otc-check">
                  <input type="checkbox" bind:checked={editUseTimes} />
                  <span>{c('useTimes')}</span>
                </label>
                {#if editUseTimes}
                  <div class="otc-grid">
                    <label
                      ><span>{c('start')}</span><input
                        name="startTime"
                        type="time"
                        step="60"
                        required
                        aria-invalid={bad('edit', 'times') || undefined}
                        aria-describedby={bad('edit', 'times') ? messageId('edit') : undefined}
                        bind:value={editStart}
                        oninput={hoursFixed}
                      /></label
                    >
                    <label
                      ><span>{c('end')}</span><input
                        name="endTime"
                        type="time"
                        step="60"
                        required
                        aria-invalid={bad('edit', 'times') || undefined}
                        aria-describedby={bad('edit', 'times') ? messageId('edit') : undefined}
                        bind:value={editEnd}
                        oninput={hoursFixed}
                      /></label
                    >
                    <label
                      ><span>{c('breakHours')}</span><input
                        name="breakHours"
                        inputmode="decimal"
                        placeholder="0:00"
                        aria-invalid={bad('edit', 'times') || undefined}
                        aria-describedby={bad('edit', 'times') ? messageId('edit') : undefined}
                        bind:value={editBreak}
                        oninput={hoursFixed}
                      /></label
                    >
                  </div>
                {:else}
                  <label>
                    <span>{c('hours')}</span>
                    <input
                      name="hours"
                      inputmode="decimal"
                      autocomplete="off"
                      required
                      aria-invalid={bad('edit', 'hours') || undefined}
                      aria-describedby={bad('edit', 'hours') ? messageId('edit') : undefined}
                      bind:value={editHours}
                      oninput={hoursFixed}
                    />
                  </label>
                {/if}
                <details class="otc-total" data-owner-time-edit-total>
                  <summary>{c('total', { hours: editMinutes === null ? '—' : clockHoursFromMinutes(editMinutes) })}</summary>
                  <p>{editUseTimes ? c('clockCalculation', {start: editStart || '—', end: editEnd || '—', pause: editBreakMinutes === null ? '—' : clockHoursFromMinutes(editBreakMinutes)}) : c('enteredDuration', {duration: editHours || '—'})}</p>
                </details>
                <label>
                  <span>{c('summary')}</span>
                  <textarea name="summary" rows="2" maxlength="5000" bind:value={editSummary}
                  ></textarea>
                </label>
                <label>
                  <span>{c('reasonLabel')}</span>
                  <input
                    name="reason"
                    maxlength="2000"
                    autocomplete="off"
                    
                    placeholder={c('reasonPlaceholder')}
                    aria-invalid={bad('edit', 'reason') || undefined}
                    aria-describedby={bad('edit', 'reason') ? messageId('edit') : undefined}
                    bind:value={editReason}
                    oninput={reasonFixed('edit')}
                  />
                </label>
                {#if shows('edit')}<p
                    id={messageId('edit')}
                    class="otc-message"
                    class:is-danger={failed}
                    role={failed ? 'alert' : 'status'}
                  >
                    {message}
                  </p>{/if}
                {#if shows('edit') && failed && fix}{@render fixButton(fix)}{/if}
                {#if extend && activeForm === 'edit'}
                  <div class="otc-notice otc-extend" role="alert" data-owner-time-extend>
                    <p>
                      <strong
                        >{timeWeekText(locale, 'ownerExtendTitle', {
                          name: extend.personName,
                          project: extend.projectLabel,
                          day: extendDay(extend.date),
                        })}</strong
                      >
                    </p>
                    <p>{timeWeekText(locale, 'ownerExtendHelp')}</p>
                    <button
                      type="button"
                      class="primary-button"
                      disabled={busy !== null}
                      onclick={extendAndSave}
                      data-owner-time-extend-save>{timeWeekText(locale, 'ownerExtendSave')}</button
                    >
                  </div>
                {/if}
                <div class="otc-actions">
                  {#if waiting}
                    <button
                      type="button"
                      class="primary-button"
                      disabled={busy !== null}
                      onclick={() => saveEdit('edit_and_approve')}
                      data-owner-time-edit-approve>{c('saveApprove')}</button
                    >
                  {/if}
                  <button
                    type="submit"
                    class={waiting ? 'secondary-button' : 'primary-button'}
                    disabled={busy !== null}
                    data-owner-time-edit-submit>{c('editSubmit')}</button
                  >
                </div>
              </form>
            {:else if status.ownerEditBlock}
              <p class="otc-help">
                {c('unavailable', { reason: reasonText(status.ownerEditBlock) })}
              </p>
            {/if}
          </div>
        </details>

        <details class="otc-block" data-record-management open={startEditing || activeForm === 'manage'}>
          <summary>{c('manageTitle')}</summary>
          <div class="otc-body">
            <p class="otc-help">{c('manageIntro')}</p>
            {#if canManage}
              <div class="otc-form">
                <label>
                  <span>{c('reasonLabel')}</span>
                  <input
                    name="reason"
                    maxlength="2000"
                    autocomplete="off"
                    
                    placeholder={c('reasonPlaceholder')}
                    aria-invalid={bad('manage', 'reason') || undefined}
                    aria-describedby={bad('manage', 'reason') ? messageId('manage') : undefined}
                    bind:value={manageReason}
                    oninput={reasonFixed('manage')}
                  />
                </label>
                {#if shows('manage')}<p
                    id={messageId('manage')}
                    class="otc-message"
                    class:is-danger={failed}
                    role="alert"
                  >
                    {message}
                  </p>{/if}
                {#if shows('manage') && failed && fix}{@render fixButton(fix)}{/if}
                <div class="otc-actions">
                  <button
                    type="button"
                    class="secondary-button"
                    disabled={busy !== null || !canManageVerb('reopen')}
                    onclick={() => submitManage('reopen')}
                    data-owner-time-reopen>{c('reopenSubmit')}</button
                  >
                  <button
                    type="button"
                    class="secondary-button otc-danger"
                    disabled={busy !== null || !canManageVerb('delete')}
                    onclick={() => submitManage('delete')}
                    data-owner-time-delete>{c('deleteSubmit')}</button
                  >
                </div>
              </div>
            {:else if status.ownerManageBlock}
              <p class="otc-help">
                {c('unavailable', { reason: reasonText(status.ownerManageBlock) })}
              </p>
            {/if}
          </div>
        </details>
      {/if}
    {/if}
    {#if (isOwner || role === 'finance_admin') && approved && !waiting}
      <TimeEntryHourlyRates {id} {version} {locale} onchanged={async () => {
        if (onchanged) await onchanged('hourly_rates');
        else await invalidateAll();
      }} />
    {/if}
  </section>
{/if}

<style>
  .owner-time-controls {
    display: grid;
    gap: 0.75rem;
  }
  .otc-block {
    padding: 0;
    border: 1px solid var(--project-line, #e4e4e2);
    border-radius: 0.5rem;
    background: var(--project-surface, #fff);
  }
  /* The whole summary row is the tap target (at least 44px), not only its text. */
  .otc-block > summary {
    min-height: 2.75rem;
    box-sizing: border-box;
    padding: 0.6rem 1rem;
    cursor: pointer;
    font-weight: 600;
  }
  .otc-body {
    padding: 0 1rem 1rem;
  }
  .otc-notice {
    padding: 0.75rem 1rem;
    border-radius: 0.5rem;
    background: #eef4fb;
    border: 1px solid #c9dcf0;
  }
  .otc-notice p {
    margin: 0.2rem 0;
    overflow-wrap: anywhere;
  }
  .otc-help {
    margin: 0 0 0.6rem;
    color: var(--project-muted, #5f5e57);
    font-size: 0.9rem;
  }
  .otc-fix {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    justify-self: start;
    min-height: 2.75rem;
    max-width: 100%;
  }
  .otc-unavailable {
    margin: 0;
  }
  .otc-form {
    display: grid;
    gap: 0.6rem;
    max-width: 34rem;
  }
  .otc-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0.6rem;
  }
  .otc-form label {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }
  .otc-form label.otc-check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 2.75rem;
  }
  .otc-form input:not([type='checkbox']),
  .otc-form select,
  .otc-form textarea {
    min-height: 2.75rem;
    width: 100%;
    box-sizing: border-box;
  }
  /* Element + attribute selectors so the red border wins over the portal input styles
     (only inputs carry aria-invalid here). */
  .otc-form input[aria-invalid='true'],
  .otc-form input[aria-invalid='true']:hover,
  .otc-form input[aria-invalid='true']:focus,
  .otc-form input[aria-invalid='true']:focus-visible {
    border-color: var(--ja-danger, #a40f18);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--ja-danger, #a40f18) 35%, transparent);
    outline: 1px solid var(--ja-danger, #a40f18);
    outline-offset: 0;
  }
  .otc-total {
    margin: 0;
    font-weight: 600;
  }
  .otc-message {
    margin: 0;
    padding: 0.45rem 0.7rem;
    border-radius: 0.4rem;
    background: #e8f5ec;
  }
  .otc-message.is-danger {
    background: #fdecec;
  }
  .otc-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-start;
    gap: 0.5rem;
  }
  .otc-actions button {
    min-height: 2.75rem;
  }
  /* Only the main action is dark; Delete reads as destructive (portal danger token). */
  .otc-actions .otc-danger {
    border-color: var(--ja-danger, #a40f18);
    color: var(--ja-danger, #a40f18);
    background: var(--ja-white, #fff);
  }
  .otc-actions .otc-danger:hover,
  .otc-actions .otc-danger:focus-visible {
    border-color: var(--ja-danger, #a40f18);
    color: var(--ja-danger, #a40f18);
    background: color-mix(in srgb, var(--ja-danger, #a40f18) 8%, var(--ja-white, #fff));
  }
  @media (max-width: 40rem) {
    .otc-actions button {
      flex: 1 1 12rem;
    }
  }
</style>
