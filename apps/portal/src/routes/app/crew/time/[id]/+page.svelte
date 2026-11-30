<script lang="ts">
  import DirectionIcon from '$lib/portal/ui/DirectionIcon.svelte';
  import { SectionCard } from '$lib/portal/ui';
  import ProblemNotice from '$lib/portal/ui/ProblemNotice.svelte';
  import formValidation, { reportFormFieldErrors } from '$lib/portal/ui/form-validation';
  import type { ProblemData } from '$lib/problem/contract';
  import TimeIntervalFields from '$lib/portal/ui/TimeIntervalFields.svelte';
  import { DAY_MAX_MINUTES, DAY_WARN_MINUTES } from '$lib/portal/sections/time-hours';
  import { timeWeekText } from '$lib/portal/sections/time-week-copy';
  import { page } from '$app/stores';
  import { enhance } from '$app/forms';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { onMount, tick, untrack } from 'svelte';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { translateControlledValue } from '$lib/i18n/controlled-values';
  import { formatPortalDate } from '$lib/i18n/format';
  import { clockHoursFromMinutes } from '$lib/portal/minute-hours';
  import { personDisplayName } from '$lib/portal/display-name';
  import {
    applyStandaloneDocumentLocale,
    persistStandaloneLocale,
    resolveStandaloneLocale,
    standaloneText,
  } from '../../../standalone-locale';
  let { data, form } = $props();
  let localeOverride = $state<PortalLocale | null>(null);
  const locale = $derived(
    localeOverride ?? data.locale ?? resolveStandaloneLocale($page.url.searchParams.get('lang')),
  );
  const t = (key: string, params?: Record<string, string | number>) =>
    standaloneText(locale, key, params);
  const detailNotice = $derived(
    ({
      saved: t('Changes saved'),
      sent: t('Sent for approval.'),
      corrected: t('Correction draft created.'),
    } as Record<string, string>)[$page.url.searchParams.get('notice') ?? ''] ?? '',
  );
  const record = $derived(data.record);
  const problem = $derived(form?.code && form?.messageKey ? (form as ProblemData) : null);
  const remedyLinks = $derived({
    review_time: {
      label: t('Review updated crew time'),
      href: `/j-aautomation/app/crew/time/${encodeURIComponent(record.id)}?review=1`,
    },
    sign_in_again: {
      label: t('problem.remedy.signInAgain'),
      href: `/j-aautomation/app/login?lang=${locale}`,
    },
    contact_project_owner: { label: t('Contact the project owner to review access.') },
  });
  function showFieldProblems(result: Record<string, unknown> | null | undefined): void {
    if (!result?.operation) return;
    const target = document.querySelector<HTMLFormElement>(
      `[data-crew-time-operation="${String(result.operation)}"]`,
    );
    const fields = result.fieldErrors;
    if (target && fields && typeof fields === 'object' && !Array.isArray(fields))
      reportFormFieldErrors(target, fields as Record<string, readonly string[]>);
    (
      target?.querySelector<HTMLElement>('[data-validation-summary]') ??
      document.querySelector<HTMLElement>('[data-crew-time-problem]')
    )?.focus({ preventScroll: true });
  }
  function revealCrewProblem(): void {
    const focused = document.activeElement;
    if (!(focused instanceof HTMLElement)) return;
    const header = document.querySelector<HTMLElement>('.portal-layout > header');
    const position = header ? window.getComputedStyle(header).position : '';
    const safeTop =
      (header && (position === 'sticky' || position === 'fixed')
        ? Math.max(0, header.getBoundingClientRect().bottom)
        : 0) + 16;
    const rect = focused.getBoundingClientRect();
    if (rect.top < safeTop) window.scrollBy({ top: rect.top - safeTop, behavior: 'instant' });
    else if (rect.bottom > window.innerHeight - 16)
      window.scrollBy({ top: rect.bottom - window.innerHeight + 16, behavior: 'instant' });
  }
  let confirmDiscard = $state(false);
  const preserveDetailForm: SubmitFunction = () => {
    const scrollTop = window.scrollY;
    return async ({ result, update }) => {
      await update({ reset: false });
      if (result.type === 'failure') {
        await tick();
        showFieldProblems(result.data);
        window.scrollTo({ top: scrollTop, behavior: 'instant' });
        requestAnimationFrame(revealCrewProblem);
      }
    };
  };
  const approvalLabel = (value: string) => translateControlledValue(locale, 'status', value);
  const categoryLabel = (value: string) => translateControlledValue(locale, 'timeCategory', value);
  const crewTimeCategories = ['regular', 'overtime', 'travel', 'standby'] as const;
  const correctionHref = $derived(
    record.activeCorrectionId
      ? `/j-aautomation/app/crew/time/${encodeURIComponent(record.activeCorrectionId)}`
      : null,
  );
  const submittedValue = (name: string, fallback: string) =>
    form && ['update', 'correct', 'submit', 'discard'].includes(form.operation)
      ? String(form.values?.[name] ?? fallback)
      : fallback;
  /** A calendar date (YYYY-MM-DD) as the person reads it, never ISO. */
  const dayLabel = (value: string): string =>
    /^\d{4}-\d{2}-\d{2}$/u.test(value)
      ? formatPortalDate(`${value}T12:00:00.000Z`, locale, { timeZone: 'UTC' })
      : value;
  // ---- B1 (consistency 2026-11-30): same facts, history and day checks as Time ----
  const facts = $derived(data.facts);
  /** A stored moment (submitted, approved…) in the project's time zone. */
  const moment = (value: string | null | undefined): string => {
    if (!value) return '—';
    const date = new Date(value);
    if (!Number.isFinite(date.valueOf())) return value;
    try {
      return new Intl.DateTimeFormat(
        locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-GB',
        {
          timeZone: facts?.projectTimezone || 'UTC',
          year: 'numeric',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          timeZoneName: 'short',
        },
      ).format(date);
    } catch {
      return value;
    }
  };
  /** Why the chief cannot change this entry here, in plain words ('' when he can). */
  const lockReason = $derived.by((): string => {
    const name = personDisplayName(record.workerName);
    if (facts?.invoiced || facts?.billingLocked)
      return t(
        'These hours are billed or locked for billing and cannot be changed here. Ask the project owner for an audited correction.',
      );
    switch (record.approvalState) {
      case 'submitted':
        return t(
          'Waiting for approval: hours cannot be changed while they are being reviewed. If something is wrong, ask the reviewer to send them back.',
        );
      case 'approved':
      case 'locked':
        return t(
          'Approved hours cannot be changed from crew hours. {name} can ask for a correction from their own Time page, or ask the project owner.',
          { name },
        );
      case 'rejected':
        return t(
          'This record was rejected. Ask the reviewer or the project owner before recording replacement work.',
        );
      case 'void':
        return t('This entry was withdrawn and no longer counts.');
      default:
        return '';
    }
  });
  const shortDay = (iso: string): string =>
    /^\d{4}-\d{2}-\d{2}$/u.test(iso)
      ? formatPortalDate(`${iso}T12:00:00.000Z`, locale, {
          dateStyle: undefined,
          timeZone: 'UTC',
          weekday: 'short',
          day: 'numeric',
          month: 'short',
        })
      : iso;
  /**
   * The person's whole day on this project with these hours: over 12 h asks
   * "Are you sure?", over 24 h blocks saving (the server refuses it too).
   */
  const dayCheck = (date: string, minutes: number | null) => {
    if (!minutes || !/^\d{4}-\d{2}-\d{2}$/u.test(date)) return { level: 'ok' as const, text: '' };
    const total = Number(data.dayMinutes?.[date] ?? 0) + minutes;
    if (total > DAY_MAX_MINUTES)
      return { level: 'block' as const, text: timeWeekText(locale, 'dayOver24') };
    if (total > DAY_WARN_MINUTES)
      return {
        level: 'warn' as const,
        text: timeWeekText(locale, 'dayOver12', {
          hours: clockHoursFromMinutes(total),
          day: shortDay(date),
        }),
      };
    return { level: 'ok' as const, text: '' };
  };
  let correctDate = $state(untrack(() => submittedValue('workDate', record.workDate)));
  let correctMinutes = $state<number | null>(null);
  let editDate = $state(untrack(() => submittedValue('workDate', record.workDate)));
  let editMinutes = $state<number | null>(null);
  const correctDay = $derived(dayCheck(correctDate, correctMinutes));
  const editDay = $derived(dayCheck(editDate, editMinutes));
  const crewHref = $derived(
    `/j-aautomation/app/crew?${new URLSearchParams({ project: record.projectId, date: record.workDate, lang: locale })}#crew-entries`,
  );
  const expenseHref = $derived(
    `/j-aautomation/app/expenses?${new URLSearchParams({
      project: record.projectId,
      worker: record.workerId,
      date: record.workDate,
      timeEntry: record.id,
    })}`,
  );
  onMount(() => {
    localeOverride = resolveStandaloneLocale($page.url.searchParams.get('lang'), data.locale);
    persistStandaloneLocale(locale);
    applyStandaloneDocumentLocale(locale);
    if (problem)
      void tick().then(() => {
        showFieldProblems(form);
        requestAnimationFrame(revealCrewProblem);
      });
  });
  $effect(() => applyStandaloneDocumentLocale(locale));
</script>

<svelte:head><title>{t('Crew time · J&A Automation')}</title></svelte:head>
<main class="crew-detail">
  <a href={crewHref}
    ><DirectionIcon direction="left" /> {t('← Back to crew hours').replace(/^←\s*/u, '')}</a
  >
  <h1>{personDisplayName(record.workerName)} · {dayLabel(String(record.workDate))}</h1>
  {#if detailNotice}
    <p class="notice info" role="status" data-crew-detail-notice>{detailNotice}</p>
  {/if}
  {#if problem}
    <div tabindex="-1" data-crew-time-problem>
      <ProblemNotice
        {problem}
        kind={problem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
        status={`${t('Current status')}: ${approvalLabel(record.approvalState)}`}
        {remedyLinks}
      />
    </div>
  {:else if form?.message}<div class="notice error" role="alert">{form.message}</div>{/if}
  <SectionCard title={t('Recorded work')}>
    <dl>
      <div>
        <dt>{t('Project')}</dt>
        <dd>{record.projectName}</dd>
      </div>
      <div>
        <dt>{t('Person')}</dt>
        <dd>{personDisplayName(record.workerName)}</dd>
      </div>
      <div>
        <dt>{t('Work date')}</dt>
        <dd>{dayLabel(String(record.workDate))}</dd>
      </div>
      <div>
        <dt>{t('Actual time')}</dt>
        <dd>{clockHoursFromMinutes(record.minutes)} h</dd>
      </div>
      <div>
        <dt>{t('Category')}</dt>
        <dd>{categoryLabel(record.category)}</dd>
      </div>
      <div>
        <dt>{t('Work performed')}</dt>
        <dd>{record.summary}</dd>
      </div>
      {#if record.site}<div>
          <dt>{t('Site')}</dt>
          <dd>{record.site}</dd>
        </div>{/if}
      {#if record.startTime && record.endTime}
        <div>
          <dt>{t('Interval')}</dt>
          <dd>
            {record.startTime}–{record.endTime}{#if String(record.endTime) < String(record.startTime)}&nbsp;·
              {t('Ends the next day')}{/if}
          </dd>
        </div>
        <div>
          <dt>{t('Break')}</dt>
          <dd>{clockHoursFromMinutes(record.breakMinutes ?? 0)} h</dd>
        </div>
      {/if}
      <div>
        <dt>{t('Approval')}</dt>
        <dd>{approvalLabel(record.approvalState)}</dd>
      </div>
      <!-- B1: the same submitted/approved moments as the own Time entry page. -->
      <div>
        <dt>{t('Submitted')}</dt>
        <dd data-crew-submitted-at>
          {facts?.submittedAt ? moment(facts.submittedAt) : t('Not submitted')}
        </dd>
      </div>
      <div>
        <dt>{t('Approved')}</dt>
        <dd data-crew-approved-at>
          {facts?.approvedAt
            ? moment(facts.approvedAt)
            : record.approvalState === 'submitted'
              ? t('Pending approval')
              : record.approvalState === 'rejected'
                ? approvalLabel('rejected')
                : '—'}
        </dd>
      </div>
    </dl>
    {#if !['needs_changes', 'rejected', 'void'].includes(record.approvalState)}
      <a class="expense-link" href={expenseHref}>{t('Add expense for')} {personDisplayName(record.workerName)}</a>
    {/if}
  </SectionCard>
  {#if data.correctionOrigin}
    <SectionCard title={t('Corrected time entry')}>
      <p data-crew-correction-origin>
        <strong>{t('Correction reason')}:</strong>
        {data.correctionOrigin.reason}
      </p>
      {#if data.correctionOrigin.id}
        <a href={`/j-aautomation/app/crew/time/${encodeURIComponent(data.correctionOrigin.id)}?lang=${locale}`}
          >{t('Open original time entry')} <DirectionIcon /></a
        >
      {/if}
    </SectionCard>
  {/if}
  {#if lockReason}
    <!-- B1: say why the entry cannot be changed, like the own Time entry page. -->
    <p class="notice" data-crew-lock-reason>{lockReason}</p>
  {/if}
  {#if data.history?.length || facts?.createdAt}
    <SectionCard title={t('History')}>
      <ol class="history" data-crew-history>
        {#if facts?.createdAt}
          <li><span>{t('Created')}</span><time datetime={facts.createdAt}>{moment(facts.createdAt)}</time></li>
        {/if}
        {#if facts?.submittedAt && !data.history?.some((event) => event.state === 'submitted')}
          <li>
            <span>{approvalLabel('submitted')}</span><time datetime={facts.submittedAt}
              >{moment(facts.submittedAt)}</time
            >
          </li>
        {/if}
        {#each data.history as event, index (index)}
          <li>
            <span
              >{event.superseded ? t('Replaced by a correction') : approvalLabel(event.state)}</span
            ><time datetime={event.at}>{moment(event.at)}</time>
          </li>
        {/each}
      </ol>
    </SectionCard>
  {/if}
  {#if ['needs_changes', 'rejected'].includes(record.approvalState)}
    <SectionCard title={t('Review outcome')}>
      <p>
        <strong>{t('Review reason')}:</strong>
        {record.reviewReason || t('No review reason was recorded.')}
      </p>
      {#if record.activeCorrectionState}
        <p>{t('An existing correction is')} {approvalLabel(record.activeCorrectionState)}.</p>
        {#if correctionHref}
          <a href={correctionHref}>{t('Open existing correction')} <DirectionIcon /></a>
        {:else}
          <p>
            {t(
              'The recorded worker owns this correction. Ask them to review it from their Time register.',
            )}
          </p>
        {/if}
      {:else}
        <p>{t('Create corrected draft')}</p>
      {/if}
    </SectionCard>
  {/if}
  {#if record.approvalState === 'needs_changes' && !record.activeCorrectionState}
    <SectionCard title={t('Create corrected draft')}>
      <p>
        {t(
          'Review every revised field before creating the correction. The linked draft cannot be edited afterward.',
        )}
      </p>
      <form
        method="POST"
        action="?/correct"
        data-crew-time-operation="correct"
        use:enhance={preserveDetailForm}
        use:formValidation
        class="draft-form"
      >
        <input
          type="hidden"
          name="version"
          value={submittedValue('version', String(record.version))}
        />
        <input
          type="hidden"
          name="requestId"
          value={submittedValue('requestId', data.correctionRequestId)}
        />
        <label
          >{t('Correction reason')}
          <textarea name="reason" rows="2" minlength="3" maxlength="2000" required
            >{submittedValue('reason', '')}</textarea
          >
        </label>
        <label
          >{t('Work date')}
          <input type="date" name="workDate" bind:value={correctDate} required />
        </label>
        <label
          >{t('Time category')}
          <select name="category" value={submittedValue('category', record.category)}>
            {#each crewTimeCategories as category (category)}
              <option value={category}>{categoryLabel(category)}</option>
            {/each}
          </select>
        </label>
        <!-- B1: the same hours / start-end fields as the own correction (H:MM, live hint). -->
        <TimeIntervalFields
          translate={t}
          initialStart={submittedValue('startTime', record.startTime ?? '')}
          initialEnd={submittedValue('endTime', record.endTime ?? '')}
          initialBreak={Number(submittedValue('breakMinutes', String(record.breakMinutes ?? 0))) || 0}
          legacyMinutes={Number(submittedValue('minutes', String(record.minutes))) || record.minutes}
          bind:currentMinutes={correctMinutes}
        />
        {#if correctDay.text}
          <p
            class={correctDay.level === 'block' ? 'day-check error' : 'day-check'}
            role={correctDay.level === 'block' ? 'alert' : 'status'}
            data-crew-day-check={correctDay.level}
          >
            {correctDay.text}
          </p>
        {/if}
        <label
          >{t('Work performed (optional)')}
          <textarea name="summary" rows="3" maxlength="5000"
            >{submittedValue('summary', record.summary)}</textarea
          >
        </label>
        <button type="submit" disabled={correctDay.level === 'block'}
          >{t('Create corrected draft')}</button
        >
      </form>
    </SectionCard>
  {/if}
  {#if record.approvalState === 'draft'}
    <form
      method="POST"
      action="?/submit"
      data-crew-time-operation="submit"
      use:enhance={preserveDetailForm}
      use:formValidation
    >
      <input
        type="hidden"
        name="version"
        value={submittedValue('version', String(record.version))}
      />
      <button type="submit" class="submit-draft">{t('Submit for approval now')}</button>
    </form>
  {/if}
  {#if record.editable}
    <SectionCard title={t('Edit draft')}>
      <form
        method="POST"
        action="?/update"
        data-crew-time-operation="update"
        use:enhance={preserveDetailForm}
        use:formValidation
        class="draft-form"
      >
        <input
          type="hidden"
          name="version"
          value={submittedValue('version', String(record.version))}
        />
        <label
          >{t('Work date')}
          <input type="date" name="workDate" bind:value={editDate} required />
        </label>
        <label
          >{t('Time category')}
          <select name="category" value={submittedValue('category', record.category)}>
            {#each crewTimeCategories as category (category)}
              <option value={category}>{categoryLabel(category)}</option>
            {/each}
          </select>
        </label>
        <!-- B1: start/end toggle with the calculated duration; the times are saved too. -->
        <TimeIntervalFields
          translate={t}
          initialStart={submittedValue('startTime', record.startTime ?? '')}
          initialEnd={submittedValue('endTime', record.endTime ?? '')}
          initialBreak={Number(submittedValue('breakMinutes', String(record.breakMinutes ?? 0))) || 0}
          legacyMinutes={Number(submittedValue('minutes', String(record.minutes))) || record.minutes}
          bind:currentMinutes={editMinutes}
        />
        {#if editDay.text}
          <p
            class={editDay.level === 'block' ? 'day-check error' : 'day-check'}
            role={editDay.level === 'block' ? 'alert' : 'status'}
            data-crew-day-check={editDay.level}
          >
            {editDay.text}
          </p>
        {/if}
        <label
          >{t('Work performed (optional)')}
          <textarea name="summary" rows="3" maxlength="5000"
            >{submittedValue('summary', record.summary)}</textarea
          >
        </label>
        <button type="submit" disabled={editDay.level === 'block'}>{t('Save changes')}</button>
      </form>
    </SectionCard>
  {/if}
  {#if record.discardable}
    <SectionCard title={t('Discard draft')}>
      <form
        method="POST"
        action={`?/discard&lang=${locale}`}
        data-crew-time-operation="discard"
        use:enhance={preserveDetailForm}
        use:formValidation
      >
        <input
          type="hidden"
          name="version"
          value={submittedValue('version', String(record.version))}
        />
        <!-- Review #38: asks inline (Yes / Cancel), not with the browser's confirm(). -->
        {#if confirmDiscard}
          <div class="discard-confirm" role="alert" data-crew-discard-confirm>
            <p>{t('Discard this crew draft? It cannot be undone.')}</p>
            <button type="submit" class="discard">{t('Yes, discard')}</button>
            <button type="button" class="secondary" onclick={() => (confirmDiscard = false)}
              >{t('Cancel')}</button
            >
          </div>
        {:else}
          <button type="button" class="discard" onclick={() => (confirmDiscard = true)}
            >{t('Discard draft')}</button
          >
        {/if}
      </form>
    </SectionCard>
  {:else if record.approvalState === 'draft' && !record.editable}
    <p class="notice">
      {record.isCorrectionDraft
        ? t(
            'This correction draft is linked to the reviewed record. Check the revised fields and submit it for approval.',
          )
        : t('This draft is linked to another record and cannot be edited or discarded.')}
    </p>
  {/if}
</main>

<style>
  .crew-detail {
    max-width: 52rem;
    margin: 0 auto;
    padding: 1rem 1rem 4rem;
    display: grid;
    gap: 1.25rem;
  }
  .crew-detail h1 {
    margin: 0;
  }
  dl {
    display: grid;
    gap: 0.75rem;
  }
  dl div {
    display: grid;
    grid-template-columns: minmax(8rem, 1fr) 2fr;
    gap: 1rem;
    padding: 0.5rem 0;
    border-bottom: 1px solid #e3e9ef;
  }
  dt {
    font-weight: 700;
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .expense-link {
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
    padding: 0.55rem 1rem;
    border-radius: 0.45rem;
    background: #eaf1f5;
    color: #164c68;
    font-weight: 700;
    text-decoration: none;
  }
  .draft-form {
    display: grid;
    gap: 0.85rem;
    margin-bottom: 1.2rem;
  }
  .draft-form label {
    display: grid;
    gap: 0.35rem;
    font-weight: 700;
  }
  .draft-form input,
  .draft-form select,
  .draft-form textarea {
    width: 100%;
    min-height: 2.7rem;
    padding: 0.55rem;
    border: 1px solid #9baebd;
    border-radius: 0.45rem;
    font: inherit;
  }
  .draft-form button,
  .discard {
    min-height: 2.7rem;
    padding: 0.55rem 1rem;
    border: 0;
    border-radius: 0.45rem;
    background: #145478;
    color: #fff;
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .submit-draft {
    min-height: 2.75rem;
    padding: 0.65rem 1rem;
    border: 0;
    border-radius: 0.45rem;
    background: #145478;
    color: #fff;
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .discard {
    background: #7c2d2d;
  }
  .discard-confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .discard-confirm p {
    flex-basis: 100%;
    margin: 0;
    font-weight: 600;
  }
  .discard-confirm .secondary {
    min-height: 2.7rem;
    padding: 0.55rem 1rem;
    border: 0;
    border-radius: 0.45rem;
    background: #eaf1f5;
    color: #164c68;
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .history {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding-left: 1.2rem;
  }
  .history li span {
    font-weight: 700;
    margin-right: 0.5rem;
  }
  .history time {
    overflow-wrap: anywhere;
  }
  .day-check {
    margin: 0;
    padding: 0.55rem 0.7rem;
    border-radius: 0.45rem;
    background: #fff4d9;
    font-weight: 600;
  }
  .day-check.error {
    background: #fce8e8;
    color: #8a1c1c;
  }
  .draft-form button:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .notice {
    padding: 0.8rem;
    border-radius: 0.45rem;
    background: #fff4d9;
  }
  .notice.error {
    background: #fce8e8;
  }
  a:focus-visible {
    outline: 3px solid #e6a23c;
    outline-offset: 2px;
  }
  @media (max-width: 600px) {
    dl div {
      grid-template-columns: 1fr;
      gap: 0.25rem;
    }
    .crew-detail {
      padding: 0.8rem;
    }
  }
</style>
