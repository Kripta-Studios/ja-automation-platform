<script lang="ts">
  import { backOfficeText } from '$lib/portal/back-office-copy';
  import DirectionIcon from '$lib/portal/ui/DirectionIcon.svelte';
  import { approvalQueueHref } from '$lib/portal/approval-queue-page';
  import PrintIcon from '$lib/portal/ui/PrintIcon.svelte';
  import { base } from '$app/paths';
  import OwnerTestDataDelete from '$lib/portal/OwnerTestDataDelete.svelte';
  import TimeSplitOvertime from '$lib/portal/TimeSplitOvertime.svelte';
  import TimeOwnerControls from '$lib/portal/TimeOwnerControls.svelte';
  import { page } from '$app/stores';
  import { onMount, tick } from 'svelte';
  import {
    applyStandaloneDocumentLocale,
    persistStandaloneLocale,
    resolveStandaloneLocale,
    standaloneActionMessage,
    standaloneText,
  } from '../../standalone-locale';
  import CorrectionDraftForm from '$lib/portal/ui/CorrectionDraftForm.svelte';
  import { decimalHoursFromMinutes } from '$lib/portal/minute-hours';
  import { clockHoursText, personName } from '$lib/portal/sections/time-hours';
  import { timeWeekText } from '$lib/portal/sections/time-week-copy';
  import ProblemNotice from '$lib/portal/ui/ProblemNotice.svelte';
  import formValidation, { reportFormFieldErrors } from '$lib/portal/ui/form-validation';
  import type { ProblemData } from '$lib/problem/contract';
  import type { PortalLocale } from '$lib/portal-i18n';
  import {
    translateControlledValue,
    type ControlledValueDomain,
  } from '$lib/i18n/controlled-values';
  type Row = Record<string, string | number | boolean | null>;
  let { data, form } = $props();
  const formValues = $derived((form as { values?: Record<string, unknown> } | null)?.values ?? {});
  const detailForm = $derived(form as (Partial<ProblemData> & { success?: boolean }) | null);
  const problem = $derived(
    detailForm?.success === false &&
      detailForm.code &&
      detailForm.messageKey &&
      detailForm.correlationId
      ? (detailForm as ProblemData)
      : null,
  );
  const withdrawProblem = $derived(form?.actionName === 'withdrawCorrectionDraft' ? problem : null);
  const withdrawalNeedsReview = $derived(
    Boolean(data.withdrawWarning) ||
      (withdrawProblem &&
        ![
          'CORRECTION_WITHDRAW_REASON_INVALID',
          'TIME_CORRECTION_WITHDRAW_REASON_INVALID',
          'TIME_CORRECTION_WITHDRAW_REASON_TOO_LONG',
        ].includes(withdrawProblem.code)),
  );
  let localeOverride = $state<PortalLocale | null>(null);
  const locale = $derived(
    localeOverride ?? data.locale ?? resolveStandaloneLocale($page.url.searchParams.get('lang')),
  );
  const t = (key: string): string => standaloneText(locale, key);
  // The stored default reason of a hours-only resubmit (repository saveTimeWeek) reads
  // in the viewer's language; anything a person typed is shown as written.
  const DEFAULT_CORRECTION_REASON = 'Hours corrected after reviewer request';
  const correctionReasonText = (reason: unknown): string =>
    String(reason ?? '') === DEFAULT_CORRECTION_REASON
      ? locale === 'pt'
        ? 'Horas corrigidas após pedido do revisor'
        : locale === 'es'
          ? 'Horas corregidas a petición del revisor'
          : DEFAULT_CORRECTION_REASON
      : String(reason ?? '');
  const controlled = (domain: ControlledValueDomain, value: unknown): string =>
    translateControlledValue(
      locale,
      domain,
      value === null || value === undefined ? null : String(value),
    );
  const record = $derived(data.record as Row);
  const financialView = $derived(
    ['owner_admin', 'finance_admin', 'auditor_read_only'].includes(String(data.user?.role)),
  );
  const retainedCorrectionValues = $derived.by(() => {
    if (
      data.canCreateCorrection ||
      form?.actionName !== 'createCorrectionDraft' ||
      !problem?.code?.startsWith('TIME_CORRECTION_')
    )
      return [];
    const values = formValues;
    if (!values) return [];
    const fields = [
      ['workDate', 'Date'],
      ['category', 'Operational category'],
      ['minutes', 'Actual hours'],
      ['startTime', 'Start time'],
      ['endTime', 'End time'],
      ['breakMinutes', 'Break'],
      ['site', 'Site'],
      ['activityCode', 'Operational detail'],
      ['activitySummary', 'Activity summary'],
      ['reason', 'Correction reason'],
    ] as const;
    return fields.flatMap(([name, label]) => {
      const value = values[name];
      if (typeof value !== 'string' || !value.trim()) return [];
      return [
        {
          label: t(label),
          value:
            name === 'category'
              ? controlled('timeCategory', value)
              : name === 'minutes' || name === 'breakMinutes'
                ? hours(value)
                : value,
        },
      ];
    });
  });
  const recordHref = $derived(`${base}/app/time/${encodeURIComponent(String(record.id))}`);
  const submissionBlocked = $derived(
    ['TIME_SUBMISSION_CHANGED', 'TIME_SUBMISSION_NOT_DRAFT', 'TIME_SUBMISSION_LOCKED'].includes(
      problem?.code ?? '',
    ),
  );
  const statusForDisplay = $derived(
    problem?.code === 'TIME_SUBMISSION_NOT_DRAFT' && typeof problem.params.status === 'string'
      ? problem.params.status
      : record.approval_state,
  );
  const statusLabel = $derived(
    data.linkedPair?.expenseState === 'void' && record.approval_state === 'void'
      ? t('Withdrawn')
      : controlled('status', statusForDisplay),
  );
  const linkedExpenseId = $derived(
    problem?.remedies.find((remedy) => remedy.id === 'review_linked_expense')?.recordId ??
      data.withdrawWarning?.remedies.find(
        (remedy: { id: string }) => remedy.id === 'review_linked_expense',
      )?.recordId,
  );
  const linkedReportId = $derived(
    problem?.remedies.find((remedy) => remedy.id === 'review_linked_report')?.recordId ??
      data.withdrawWarning?.remedies.find(
        (remedy: { id: string }) => remedy.id === 'review_linked_report',
      )?.recordId,
  );
  const remedyLinks = $derived({
    review_time: { label: t('Review updated time entry'), href: recordHref, reload: true },
    review_week: { label: t('problem.remedy.reviewTimeDrafts'), href: `${base}/app/time` },
    contact_finance: {
      label: financialView
        ? t('Contact Finance for an audited adjustment.')
        : t('Contact the project owner or designated administrator.'),
    },
    contact_project_owner: { label: t('problem.remedy.contactProjectOwner') },
    contact_owner: { label: t('problem.remedy.contactProjectOwner') },
    sign_in_again: { label: t('problem.remedy.signInAgain'), href: `${base}/app/login` },
    correct_fields: { label: t('Edit a field'), href: '#time-correction-title' },
    enter_reason: {
      label: t('problem.remedy.enterReason'),
      href:
        form?.actionName === 'createCorrectionDraft'
          ? '#correction-draft-reason'
          : '#time-withdraw-reason',
    },
    ...(linkedExpenseId
      ? {
          review_linked_expense: {
            label: t('Review linked expense'),
            href: `${base}/app/expenses/${encodeURIComponent(linkedExpenseId)}?lang=${locale}`,
          },
        }
      : {}),
    ...(linkedReportId
      ? {
          review_linked_report: {
            label: t('Review linked report'),
            href: `${base}/app/reports/${encodeURIComponent(linkedReportId)}?lang=${locale}`,
          },
        }
      : {}),
  });
  const scrollKey = $derived(`ja:time-detail-scroll:${String(record.id)}`);
  function rememberScroll(): void {
    try {
      sessionStorage.setItem(scrollKey, JSON.stringify({ top: scrollY, at: Date.now() }));
    } catch {
      // The error notice remains usable when session storage is unavailable.
    }
  }
  function restoreScroll(): void {
    try {
      const saved = sessionStorage.getItem(scrollKey);
      sessionStorage.removeItem(scrollKey);
      if (!saved) return;
      const value = JSON.parse(saved) as { top?: unknown; at?: unknown };
      if (
        typeof value.top === 'number' &&
        Number.isFinite(value.top) &&
        typeof value.at === 'number' &&
        Date.now() - value.at < 300_000
      )
        scrollTo({ top: value.top, behavior: 'instant' });
    } catch {
      // A malformed position never hides the failure notice.
    }
  }
  let focusedProblemId = '';
  $effect(() => {
    const id = problem?.correlationId;
    if (!id || id === focusedProblemId) return;
    focusedProblemId = id;
    void tick().then(() => {
      const withdrawForm = document.querySelector<HTMLFormElement>(
        'form.record-correction-withdraw',
      );
      if (withdrawProblem && withdrawForm)
        reportFormFieldErrors(withdrawForm, withdrawProblem.fieldErrors);
      const correctionForm = document.querySelector<HTMLFormElement>(
        'form[data-correction-draft-form]',
      );
      if (form?.actionName === 'createCorrectionDraft' && problem && correctionForm)
        reportFormFieldErrors(correctionForm, problem.fieldErrors);
      const notice = document.querySelector<HTMLElement>(
        '[data-time-detail-problem] [data-ui="problem-notice"]',
      );
      if (!notice) return;
      restoreScroll();
      notice.focus({ preventScroll: true });
      requestAnimationFrame(() => {
        const bounds = notice.getBoundingClientRect();
        const headerBottom =
          document.querySelector('.portal-layout > header')?.getBoundingClientRect().bottom ?? 0;
        if (bounds.top < headerBottom + 8 || bounds.bottom > innerHeight)
          notice.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      });
    });
  });
  const canAddRelatedExpense = $derived(
    (data as { projectAcceptsNewRecords?: boolean }).projectAcceptsNewRecords !== false &&
      !['rejected', 'void', 'needs_changes'].includes(String(record.approval_state)) &&
      (data.user?.role === 'owner_admin' ||
        data.user?.role === 'project_manager' ||
        (data.user?.role === 'worker' && String(record.worker_id) === String(data.user.id))),
  );
  const relatedExpenseHref = $derived.by(() => {
    const params = new URLSearchParams({
      project: String(record.project_id),
      worker: String(record.worker_id),
      date: String(record.work_date),
      timeEntry: String(record.id),
    });
    const language = $page.url.searchParams.get('lang');
    if (language) params.set('lang', language);
    return `${base}/app/expenses?${params.toString()}`;
  });
  // T51: same h:mm notation as the Time screens ("9:00 h", never "9 h").
  function hours(minutes: unknown): string {
    if (decimalHoursFromMinutes(minutes) === '—') return '—';
    return `${clockHoursText(minutes)} h`;
  }
  /** Work date as people read it ("vie, 20 nov 2026"), never ISO that wraps on phones. */
  const workDateText = $derived.by(() => {
    const iso = String(record.work_date ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(iso)) return iso;
    try {
      return new Intl.DateTimeFormat(
        locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-GB',
        { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' },
      ).format(new Date(`${iso}T12:00:00Z`));
    } catch {
      return iso;
    }
  });
  const workerDisplay = $derived(personName(record.worker_name));
  const enteredByName = $derived(
    'enteredByName' in data ? String((data as { enteredByName?: string }).enteredByName ?? '') : '',
  );
  /** Same words as the Time form (Work / Travel / Overtime / Standby). */
  const categoryText = (category: unknown): string =>
    category === 'regular'
      ? timeWeekText(locale, 'work')
      : category === 'travel' || category === 'overtime' || category === 'standby'
        ? timeWeekText(locale, category)
        : controlled('timeCategory', category);
  const localMoment = (value: unknown): string => {
    if (!value) return t('Not submitted');
    const date = new Date(String(value));
    if (!Number.isFinite(date.valueOf())) return String(value);
    try {
      return new Intl.DateTimeFormat(
        locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-GB',
        {
          timeZone: String(record.project_timezone || 'UTC'),
          year: 'numeric',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          timeZoneName: 'short',
        },
      ).format(date);
    } catch {
      return String(value);
    }
  };
  let confirmingDelete = $state(false);
  function printReport(): void {
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
    window.print();
  }
  onMount(() => {
    localeOverride = resolveStandaloneLocale($page.url.searchParams.get('lang'), data.locale);
    persistStandaloneLocale(locale);
    applyStandaloneDocumentLocale(locale);
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'ja.portal.locale' || event.key === 'ja-portal-locale')
        localeOverride = resolveStandaloneLocale(event.newValue);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  });
  $effect(() => applyStandaloneDocumentLocale(locale));
  // B11: queue links use the params Approvals reads (tab, project, worker, week, view).
  const financeReviewer = $derived(data.user?.role === 'finance_admin');
  const timeQueueHref = $derived(
    approvalQueueHref(base, {
      type: 'time',
      projectId: record.project_id,
      workerId: record.worker_id,
      date: record.work_date,
      state: record.approval_state,
      financeReview: financeReviewer,
      lang: locale,
    }),
  );
  // Owner / PM decide submitted hours; Finance acts on approved hours still waiting for
  // its billable / non-billable review.
  const canReviewInApprovals = $derived(
    (record.approval_state === 'submitted' &&
      ['owner_admin', 'project_manager'].includes(data.user?.role ?? '')) ||
      (financeReviewer &&
        record.approval_state === 'approved' &&
        'billability_state' in record &&
        (record.billability_state ?? 'pending') === 'pending'),
  );
</script>

{#snippet recordedDuration()}
  <details data-time-duration-detail>
    <summary>{hours(record.minutes)}</summary>
    <p>{locale === 'es' ? 'Duración registrada' : locale === 'pt' ? 'Duração registrada' : 'Recorded duration'} · {new Intl.NumberFormat(locale, { style: 'unit', unit: 'minute', unitDisplay: 'short' }).format(Number(record.minutes))} = {hours(record.minutes)}</p>
    {#if record.start_time && record.end_time}
      <p>{String(record.start_time)} – {String(record.end_time)}
        {#if Number(record.break_minutes) > 0}{' · '}{t('Break minutes')} {record.break_minutes}{/if}</p>
    {/if}
  </details>
{/snippet}


<svelte:head><title>{t('Time entry')} | {record.project_number}</title></svelte:head>
{#if data.reviewOnly}
  <main class="record-detail-page" data-review-only="time">
    {#if data.waitingForOwner}
      <p data-waiting-for-owner>{backOfficeText(locale, 'waitingOwner')}</p>
    {/if}
    <nav class="detail-nav" data-review-navigation aria-label={t('Back to approvals')}>
      <a href={timeQueueHref}><DirectionIcon direction="left" /> {t('Back to approvals')}</a>
    </nav>
    <header class="record-detail-header">
      <div>
        <span class="portal-kicker">{t('Read-only operational review')}</span>
        <h1>{t('Time entry')} · {record.project_number}</h1>
        <p>{record.project_name} · {workDateText}</p>
      </div>
      <span class="state-tag">{controlled('status', record.approval_state)}</span>
    </header>
    <section class="detail-panel record-detail-copy">
      <p>{t('Approval actions remain in the Approvals queue.')}</p>
      <dl class="record-facts">
        <div>
          <dt>{t('Worker')}</dt>
          <dd>
            {workerDisplay}
            {#if enteredByName}
              <!-- #31: crew hours say which chief entered them. -->
              <small class="entered-by" data-time-entered-by
                >{t('Entered by {name}').replace('{name}', personName(enteredByName))}</small
              >
            {/if}
          </dd>
        </div>
        <div>
          <dt>{t('Project')}</dt>
          <dd>{record.project_number} · {record.project_name}</dd>
        </div>
        <div>
          <dt>{t('Date')}</dt>
          <dd>{workDateText}</dd>
        </div>
        <div>
          <dt>{t('Status')}</dt>
          <dd>{controlled('status', record.approval_state)}</dd>
        </div>
        <div>
          <dt>{t('Actual hours')}</dt>
          <dd>{@render recordedDuration()}</dd>
        </div>
        <div>
          <dt>{t('Operational category')}</dt>
          <dd>{controlled('timeCategory', record.category)}</dd>
        </div>
        {#if record.activity_summary}
          <div>
            <dt>{t('Activity summary')}</dt>
            <dd>{record.activity_summary}</dd>
          </div>
        {/if}
      </dl>
    </section>
  </main>
{:else}
  <main class="record-detail-page">
    {#if data.waitingForOwner}
      <p data-waiting-for-owner>{backOfficeText(locale, 'waitingOwner')}</p>
    {/if}
    <nav class="detail-nav">
      <a href={base + '/app/time'} data-origin-back
        ><DirectionIcon direction="left" /> {t('Time')}</a
      >
      {#if !data.user?.workforceProfile && data.canOpenProject !== false}<a
          href={base + '/app/projects/' + String(record.project_id)}>{t('Open project')}</a
        >{/if}
      {#if canReviewInApprovals}
        <a class="no-print" href={timeQueueHref}>{t('Review in approvals')}</a>
      {/if}
      {#if canAddRelatedExpense}
        <a href={relatedExpenseHref}>{t('Add related expense')}</a>
      {/if}
      <button type="button" class="no-print print-trigger" onclick={printReport}>
        <PrintIcon />
        {t('Print Report')}
      </button>
    </nav>
    <header class="record-detail-header">
      <div>
        <span class="portal-kicker">{t('Time entry')}</span>
        <h1>{record.project_number} · <span class="time-detail-date">{workDateText}</span></h1>
        <p>{record.project_name} · {workerDisplay}</p>
        {#if enteredByName}
          <!-- #31: crew hours say which chief entered them (full detail view too). -->
          <small class="entered-by" data-time-entered-by
            >{t('Entered by {name}').replace('{name}', personName(enteredByName))}</small
          >
        {/if}
      </div>
      <span class="state-tag">{statusLabel}</span>
    </header>
    {#if problem && (!withdrawProblem || !data.canWithdrawCorrection)}
      <div data-time-detail-problem>
        <ProblemNotice
          {problem}
          kind={problem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
          status={`${t('Status')}: ${statusLabel}`}
          {remedyLinks}
        />
      </div>
      {#if withdrawProblem && !data.canWithdrawCorrection && formValues.reason}
        <p><strong>{t('Withdrawal reason you entered')}:</strong> {String(formValues.reason)}</p>
      {/if}
    {:else if !problem && standaloneActionMessage(locale, form)}
      <p class="action-message" role="alert">{standaloneActionMessage(locale, form)}</p>
    {/if}
    {#if data.correctionOrigin}
      <section
        class="detail-panel record-detail-copy"
        aria-labelledby="time-correction-origin-title"
      >
        <h2 id="time-correction-origin-title">
          <span class="state-tag">{t('Corrected time entry')}</span>
        </h2>
        <p>
          <strong>{t('Correction reason')}:</strong>
          {correctionReasonText(data.correctionOrigin.reason)}
        </p>
        <a
          href={`${base}/app/time/${encodeURIComponent(data.correctionOrigin.id)}?lang=${encodeURIComponent(locale)}`}
          >{t('Open original time entry')} <DirectionIcon /></a
        >
      </section>
    {/if}
    <section class="record-detail-grid">
      <article><span>{t('ACTUAL TIME')}</span>{@render recordedDuration()}</article>
      <article>
        <span>{t('CATEGORY')}</span><strong>{categoryText(record.category)}</strong>
      </article>
      {#if financialView && record.approval_state !== 'void' && 'billability_state' in record}
        <article>
          <span>{t('BILLABILITY')}</span><strong
            >{controlled('status', record.billability_state ?? 'pending')}</strong
          >
        </article>
      {/if}
      <article>
        <span>{t('SITE')}</span><strong>{record.site ?? record.site_name ?? '—'}</strong>
      </article>
    </section>
    <section class="detail-panel record-detail-copy">
      {#if record.activity_summary || record.activity_code}
        <div class="panel-title">
          <h2>{t('Activity summary')}</h2>
          {#if record.activity_code}<span>{record.activity_code}</span>{/if}
        </div>
        {#if record.activity_summary}<p>{record.activity_summary}</p>{/if}
      {/if}
      <dl class="record-facts">
        <div>
          <dt>{t('Project timezone')}</dt>
          <dd>{record.project_timezone ?? '—'}</dd>
        </div>
        <div>
          <dt>{t('Shift window')}</dt>
          <dd>
            {record.start_time ?? '—'} → {record.end_time ??
              '—'}{#if record.start_time && record.end_time && String(record.end_time) < String(record.start_time)}&nbsp;·
              {t('Ends the next day')}{/if}
          </dd>
        </div>
        <div>
          <dt>{t('Break')}</dt>
          <dd>
            {record.break_minutes === null || record.break_minutes === undefined
              ? '—'
              : hours(record.break_minutes)}
          </dd>
        </div>
        <div>
          <dt>{t('Submitted')}</dt>
          <dd>{record.submitted_at ? localMoment(record.submitted_at) : t('Not submitted')}</dd>
        </div>
        <div>
          <dt>{t('Approved')}</dt>
          <!-- T51: a pending entry is "Pending approval", not "Not approved" (reads as rejected). -->
          <dd>
            {record.approved_at
              ? localMoment(record.approved_at)
              : record.approval_state === 'submitted'
                ? t('Pending approval')
                : record.approval_state === 'rejected'
                  ? controlled('status', 'rejected')
                  : '—'}
          </dd>
        </div>
      </dl>
    </section>
    {#if data.activeCorrection}
      <section class="detail-panel record-detail-copy" aria-label={t('Open existing correction')}>
        <!-- One line: this panel keeps white-space, so a wrapped template showed a broken sentence. -->
        <p>{t('Correction of this entry:')} {controlled('status', data.activeCorrection.status)}</p>
        <a
          href={`${base}/app/time/${encodeURIComponent(data.activeCorrection.id)}?lang=${encodeURIComponent(locale)}`}
          >{t('Open existing correction')} <DirectionIcon /></a
        >
      </section>
    {/if}
    {#if data.linkedPair}
      <section class="detail-panel record-detail-copy" aria-label={t('Linked time and meal entry')}>
        <p>{t('This time entry and meal expense were created together.')}</p>
        <a
          href={`${base}/app/expenses/${encodeURIComponent(data.linkedPair.expenseId)}?lang=${encodeURIComponent(locale)}`}
        >
          {t('Review linked meal expense')}
          <DirectionIcon />
        </a>
      </section>
    {/if}
    {#if data.ownDraft}
      <section class="detail-panel record-detail-copy" aria-label={t('Edit draft')}>
        {#if data.ownDraft.can_edit === 1}
          <a
            class="primary-button"
            href={`${base}/app/time?${new URLSearchParams({
              day: String(record.work_date),
              project: String(record.project_id),
              category: String(record.category),
              lang: locale,
            })}`}>{t('Edit draft')} <DirectionIcon /></a
          >
        {/if}
        {#if !submissionBlocked && !data.linkedPair}
          <form method="POST" action="?/submitTime" onsubmit={rememberScroll}>
            <input type="hidden" name="id" value={String(record.id)} />
            <input type="hidden" name="version" value={data.ownDraft.version} />
            <button type="submit">{t('Submit')}</button>
          </form>
        {:else if data.linkedPair}
          <p>{t('Submit this pair with the weekly time entries.')}</p>
        {/if}
        {#if data.ownDraft.can_delete === 1}
          <form method="POST" action={`${base}/app/time?/deleteDraft`}>
            <input type="hidden" name="recordType" value="time_entry" />
            <input type="hidden" name="recordId" value={String(record.id)} />
            <input type="hidden" name="version" value={data.ownDraft.version} />
            <!-- B1: asks inline (Yes / Cancel) like the crew page, not with the browser's confirm(). -->
            {#if confirmingDelete}
              <div class="delete-confirm" role="alert" data-time-delete-confirm>
                <p>{t('Delete this draft?')}</p>
                <button type="submit" class="destructive-button">{timeWeekText(locale, 'deleteYes')}</button>
                <button type="button" class="secondary-button" onclick={() => (confirmingDelete = false)}
                  >{t('Cancel')}</button
                >
              </div>
            {:else}
              <button type="button" class="destructive-button" onclick={() => (confirmingDelete = true)}
                >{t('Delete draft')}</button
              >
            {/if}
          </form>
        {/if}
        {#if data.linkedPair && record.approval_state === 'draft' && data.linkedPair.expenseState === 'draft'}
          <form method="POST" action="?/withdrawLinkedDrafts">
            <input type="hidden" name="expenseId" value={data.linkedPair.expenseId} />
            <input type="hidden" name="expenseVersion" value={data.linkedPair.expenseVersion} />
            <input type="hidden" name="timeVersion" value={data.ownDraft.version} />
            <label
              ><span>{t('Why withdraw both drafts?')}</span>
              <input name="reason" maxlength="2000" />
            </label>
            <button type="submit" class="destructive-button"
              >{t('Withdraw time and meal drafts')}</button
            >
          </form>
        {/if}
      </section>
    {/if}
    {#if data.user?.role === 'owner_admin' && !data.ownDraft && data.linkedPair && record.approval_state === 'draft' && data.linkedPair.expenseState === 'draft'}
      <section class="detail-panel record-detail-copy" aria-label={t('Linked time and meal entry')}>
        <form method="POST" action="?/withdrawLinkedDrafts">
          <input type="hidden" name="expenseId" value={data.linkedPair.expenseId} />
          <input type="hidden" name="expenseVersion" value={data.linkedPair.expenseVersion} />
          <input type="hidden" name="timeVersion" value={data.linkedPair.timeVersion} />
          <label
            ><span>{t('Why withdraw both drafts?')}</span>
            <input name="reason" maxlength="2000" />
          </label>
          <button type="submit" class="destructive-button"
            >{t('Withdraw time and meal drafts')}</button
          >
        </form>
      </section>
    {/if}
    {#if !data.ownDraft && data.ownerCorrectionDraftVersion != null && !submissionBlocked && !data.linkedPair}
      <section class="detail-panel record-detail-copy" aria-label={t('Corrected time entry')}>
        <form method="POST" action="?/submitTime" onsubmit={rememberScroll}>
          <input type="hidden" name="id" value={String(record.id)} />
          <input type="hidden" name="version" value={data.ownerCorrectionDraftVersion} />
          <button type="submit">{t('Submit')}</button>
        </form>
      </section>
    {/if}
    {#if data.canWithdrawCorrection}
      <section class="detail-panel record-detail-copy" aria-label={t('Withdraw correction draft')}>
        {#if withdrawProblem}
          <div data-time-detail-problem>
            <ProblemNotice
              problem={withdrawProblem}
              kind={withdrawProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
              status={`${t('Status')}: ${statusLabel}`}
              {remedyLinks}
            />
          </div>
        {:else if data.withdrawWarning}
          <ProblemNotice
            problem={data.withdrawWarning}
            kind="warning"
            status={`${t('Status')}: ${controlled('status', record.approval_state)}`}
            {remedyLinks}
          />
        {/if}
        {#if withdrawalNeedsReview}
          {#if withdrawProblem && formValues.reason}
            <p>
              <strong>{t('Withdrawal reason you entered')}:</strong>
              {String(formValues.reason)}
            </p>
          {/if}
        {:else}
          <form
            method="POST"
            action="?/withdrawCorrectionDraft"
            class="record-correction-withdraw"
            use:formValidation
          >
            <input type="hidden" name="recordType" value="time_entry" />
            <input type="hidden" name="correctionId" value={String(record.id)} />
            <input type="hidden" name="version" value={data.withdrawVersion} />
            <label
              ><span>{t('Why withdraw this draft?')}</span><input
                id="time-withdraw-reason"
                name="reason"
                value={withdrawProblem ? String(formValues.reason ?? '') : ''}
                maxlength="2000"
              /></label
            >
            <button type="submit" class="destructive-button"
              >{t('Withdraw correction draft')}</button
            >
          </form>
        {/if}
      </section>
    {/if}
    {#if ['needs_changes', 'rejected'].includes(String(record.approval_state))}
      <section class="detail-panel record-detail-copy" aria-labelledby="time-review-title">
        <h2 id="time-review-title">{t('Review outcome')}</h2>
        <p>
          <strong>{t('Review reason')}:</strong>
          {record.review_reason || t('No review reason was recorded.')}
        </p>
        {#if !data.activeCorrection && data.canCreateCorrection}
          <a href="#time-correction-title">{t('Create corrected draft')} <DirectionIcon /></a>
        {:else if !data.activeCorrection}
          <p>
            {record.approval_state === 'rejected'
              ? t(
                  'This record was rejected. Ask the reviewer or the project owner before recording replacement work.',
                )
              : t(
                  'This record cannot be changed here. Contact the project owner or designated administrator.',
                )}
          </p>
        {/if}
      </section>
    {/if}
    {#if data.canCreateCorrection}
      <section class="detail-panel record-detail-copy" aria-labelledby="time-correction-title">
        <h2 id="time-correction-title">{t('Create corrected draft')}</h2>
        <CorrectionDraftForm
          recordType="time_entry"
          {record}
          translate={t}
          ownerOverride={data.user.role === 'owner_admin'}
          values={formValues}
          requestId={data.correctionRequestId}
        />
      </section>
    {/if}
    {#if !financialView && record.approval_state === 'approved' && !data.canCreateCorrection && !data.activeCorrection}
      <section class="detail-panel record-detail-copy">
        <p>
          {t(
            'This record cannot be changed here. Contact the project owner or designated administrator.',
          )}
        </p>
      </section>
    {/if}
    {#if retainedCorrectionValues.length}
      <section
        class="detail-panel record-detail-copy"
        aria-labelledby="time-correction-retained-title"
      >
        <h2 id="time-correction-retained-title">{t('problem.time.correctionValuesRetained')}</h2>
        <dl class="record-facts">
          {#each retainedCorrectionValues as item}
            <div>
              <dt>{item.label}</dt>
              <dd>{item.value}</dd>
            </div>
          {/each}
        </dl>
      </section>
    {/if}
    <section class="detail-panel record-detail-copy">
      <div class="panel-title"><h2>{t('Related reports')}</h2></div>
      {#if data.relatedReports?.length}
        <ul>
          {#each data.relatedReports as report}
            <li>
              <a href={`${base}/app/reports/${report.id}`}
                >{t(report.type === 'technical' ? 'Technical report' : 'Daily report')}</a
              >
              · {controlled('status', report.status)}
            </li>
          {/each}
        </ul>
      {:else}
        <p>{t('No related reports yet.')}</p>
      {/if}
      <a
        href={`${base}/app/reports?project=${encodeURIComponent(String(record.project_id))}&from=${encodeURIComponent(String(record.work_date))}&to=${encodeURIComponent(String(record.work_date))}`}
        >{t('View project reports')}</a
      >
    </section>
    {#if ['owner_admin', 'finance_admin'].includes(String(data.user?.role)) && ['regular', 'commissioning'].includes(String(record.category)) && ((record.approval_state === 'draft' && !record.submitted_at) || record.approval_state === 'approved') && !record.invoice_id && !record.active_correction_id && Number(record.minutes) > 1 && record.version}
      <TimeSplitOvertime
        id={String(record.id)}
        version={Number(record.version)}
        minutes={Number(record.minutes)}
        approvalState={String(record.approval_state)}
        role={String(data.user?.role)}
        {locale}
      />
    {/if}
    {#if data.ownerControls && record.version && (data.user?.role === 'owner_admin' || record.approval_state === 'approved' || $page.url.searchParams.get('status') === 'reopened' || (data.ownerControls.backOffice && ['draft', 'submitted', 'needs_changes'].includes(String(record.approval_state))))}
      <TimeOwnerControls
        id={String(record.id)}
        version={Number(record.version)}
        status={data.ownerControls}
        role={String(data.user?.role)}
        {locale}
        approved={record.approval_state === 'approved'}
        waiting={data.user?.role === 'owner_admin' && record.approval_state === 'submitted'}
        record={{
          project_id: String(record.project_id),
          worker_id: String(record.worker_id),
          work_date: String(record.work_date),
          category: String(record.category),
          minutes: Number(record.minutes),
          start_time: record.start_time ? String(record.start_time) : null,
          end_time: record.end_time ? String(record.end_time) : null,
          break_minutes: record.break_minutes == null ? null : Number(record.break_minutes),
          activity_summary: String(record.activity_summary ?? ''),
        }}
      />
    {/if}
    {#if data.user?.role === 'owner_admin'}
      <OwnerTestDataDelete
        kind="time_entry"
        id={String(record.id)}
        {locale}
        returnHref={`${base}/app/time?lang=${encodeURIComponent(locale)}`}
      />
    {/if}
  </main>
{/if}

<style>
  .entered-by {
    display: block;
    margin-top: 0.2rem;
    color: #164c68;
    font-weight: 600;
  }
  .delete-confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .delete-confirm p {
    flex-basis: 100%;
    margin: 0;
    font-weight: 600;
  }
  /* A class, not a style attribute: the CSP allows no inline styles. */
  .time-detail-date {
    white-space: nowrap;
  }
</style>
