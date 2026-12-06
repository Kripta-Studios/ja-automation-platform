<script lang="ts">
  import { shownExpenseDescription } from '$lib/portal/expense-description';
  import { enhance } from '$app/forms';
  import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
  import { page } from '$app/stores';
  import { onMount, tick } from 'svelte';
  import { untrack } from 'svelte';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { SectionCard } from '$lib/portal/ui';
  import CrewWeekGrid from '$lib/portal/crew-week/CrewWeekGrid.svelte';
  import { timeWeekText } from '$lib/portal/sections/time-week-copy';
  import ProblemNotice from '$lib/portal/ui/ProblemNotice.svelte';
  import formValidation, { reportFormFieldErrors } from '$lib/portal/ui/form-validation';
  import type { ProblemData } from '$lib/problem/contract';
  import { requestGuidedRecovery } from '$lib/portal/guided-recovery/events';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { translateControlledValue } from '$lib/i18n/controlled-values';
  import { currencyMinorDigits, isCurrency, parseMajorToMinor } from '@ja/billing-engine';
  import { paymentMoney } from '$lib/portal/payment-money';
  import { personDisplayName } from '$lib/portal/display-name';
  import { formatPortalDate } from '$lib/i18n/format';
  import {
    crewCopyPlan,
    crewDayWarnings,
    crewHoursInput,
    resetCrewEntryControls,
  } from '$lib/portal/crew-entry-form';
  import {
    applyStandaloneDocumentLocale,
    persistStandaloneLocale,
    resolveStandaloneLocale,
    standaloneText,
  } from '../standalone-locale';
  let { data, form } = $props();
  let localeOverride = $state<PortalLocale | null>(null);
  const locale = $derived(
    $page.url.searchParams.has('lang')
      ? resolveStandaloneLocale($page.url.searchParams.get('lang'), data.locale)
      : (localeOverride ?? data.locale ?? resolveStandaloneLocale()),
  );
  const t = (key: string, params?: Record<string, string | number>) =>
    standaloneText(locale, key, params);
  /** A calendar date (YYYY-MM-DD) as the person reads it ("19 de nov. de 2026"), never ISO. */
  const dayLabel = (value: string): string =>
    /^\d{4}-\d{2}-\d{2}$/u.test(value)
      ? formatPortalDate(`${value}T12:00:00.000Z`, locale, { timeZone: 'UTC' })
      : value;
  // Round 2: ending a crew delegation is confirmed first. What the chief already
  // recorded stays in the history and with the crew member.
  let confirmRevokeFor = $state<string | null>(null);
  const revokeConfirmText = (chief: string, member: string) =>
    (locale === 'pt'
      ? 'Encerrar a delegação de {chief} para {member}? Os registros já feitos ficam no histórico.'
      : locale === 'es'
        ? '¿Terminar la delegación de {chief} para {member}? Lo ya registrado queda en el historial.'
        : 'End the delegation of {chief} for {member}? What was already recorded stays in the history.'
    )
      .replace('{chief}', chief)
      .replace('{member}', member);
  const status = (value: string) => translateControlledValue(locale, 'status', value);
  const longDate = (value: string) =>
    new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-US', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${value}T00:00:00Z`));
  function canonicalCrewDate(value: unknown): value is string {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
    const year = Number(value.slice(0, 4));
    const month = Number(value.slice(5, 7));
    const day = Number(value.slice(8, 10));
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return month >= 1 && month <= 12 && day >= 1 && day <= (days[month - 1] ?? 0);
  }
  function delegationDateCoverage(grant: { startsOn: string; endsOn: string | null }) {
    if (
      !canonicalCrewDate(data.workDate) ||
      !canonicalCrewDate(grant.startsOn) ||
      (grant.endsOn !== null && !canonicalCrewDate(grant.endsOn))
    )
      return null;
    return (
      grant.startsOn <= data.workDate && (grant.endsOn === null || data.workDate <= grant.endsOn)
    );
  }
  const timeCategory = (value: string) => translateControlledValue(locale, 'timeCategory', value);
  // Same categories (and labels) as the crew rows and the server allowlist.
  const crewTimeCategories = ['regular', 'overtime', 'travel', 'standby'] as const;
  const payer = (value: string) => translateControlledValue(locale, 'role', value);
  const expenseEntryAvailable = $derived(
    data.entries.some(
      (entry: { approvalState: string }) =>
        !['needs_changes', 'rejected'].includes(entry.approvalState),
    ),
  );
  const problem = $derived(form?.code && form?.messageKey ? (form as ProblemData) : null);
  const filterProblem = $derived((data.filterProblem ?? null) as ProblemData | null);
  const filterFields = $derived(Object.keys(filterProblem?.fieldErrors ?? {}));
  const firstFilterField = $derived(filterFields[0] ?? 'project');
  const projectUnavailable = $derived(
    Boolean(data.projectId) &&
      !data.projects.some((project: { id: string }) => project.id === data.projectId),
  );
  let filterProblemContainer = $state<HTMLDivElement>();
  function filterError(name: string): string {
    const key = filterProblem?.fieldErrors[name]?.[0];
    return key ? t(key) : '';
  }
  function filterErrorText(name: string): string {
    return (filterProblem?.fieldErrors[name] ?? []).map((key) => t(key)).join(' ');
  }
  const invalidDateValue = $derived(
    filterProblem?.fieldErrors.date?.includes('problem.crew.dayDateInvalid') ?? false,
  );
  let crewEntryForm = $state<HTMLFormElement>();
  let receiptAllocationForm = $state<HTMLFormElement>();
  type AllocationPreviewSnapshot = {
    expenseId: string;
    rows: { id: string; amount: string }[];
  };
  let allocationPreviewSnapshot = $state.raw<AllocationPreviewSnapshot>({
    expenseId: '',
    rows: [],
  });
  let allocationPreviewAnnouncement = $state('');
  let allocationPreviewMounted = $state(false);
  let allocationPreviewSync = 0;
  let crewFilterForm = $state<HTMLFormElement>();
  let pendingOperation = $state<string | null>(null);
  let sendCrewForApproval = $state(
    untrack(() => form?.operation !== 'createBatch' || form.values?.submit === 'yes'),
  );
  let crewSaveUnconfirmed = $state(false);
  let retriedBatchId: string | null = null;
  let confirmedActionRedirect: string | null = null;
  function hasUnsavedCrewEntries(): boolean {
    if (!crewEntryForm) return false;
    return Array.from(crewEntryForm.elements).some((control) => {
      if (control instanceof HTMLTextAreaElement) return Boolean(control.value.trim());
      if (control instanceof HTMLSelectElement)
        return control.name === 'category' && control.value !== 'regular';
      if (!(control instanceof HTMLInputElement) || control.type === 'hidden') return false;
      // Who is ticked and "send now" are defaults, not typed data.
      if (control.name === 'workerIds' || control.name === 'submit') return false;
      if (control.type === 'checkbox') return control.checked;
      if (control.type === 'radio') return control.checked && control.value === 'individual';
      return Boolean(control.value.trim());
    });
  }
  function hasUnsavedReceiptAllocation(): boolean {
    return Array.from(receiptAllocationForm?.elements ?? []).some((control) => {
      if (control instanceof HTMLSelectElement) return Boolean(control.value);
      if (!(control instanceof HTMLInputElement) || control.type === 'hidden') return false;
      if (control.type === 'checkbox') return control.checked;
      return Boolean(control.value.trim());
    });
  }
  // Whole week: typed hours in the grid count as unsaved work too.
  let weekDirty = $state(false);
  function hasUnsavedCrewChanges(): boolean {
    return weekDirty || hasUnsavedCrewEntries() || hasUnsavedReceiptAllocation();
  }
  const weekMode = $derived(data.mode === 'week' && Boolean(data.weekView));
  const modeHref = (mode: 'day' | 'week') => {
    const query = new URLSearchParams({ project: data.projectId });
    if (mode === 'week') {
      query.set('mode', 'week');
      if (data.gridWeekStart) query.set('week', data.gridWeekStart);
    } else {
      // One day opens today when it is in the shown week, else that week's Monday.
      const start = data.weekView?.weekStart ?? '';
      const today = data.weekView?.today ?? data.workDate;
      query.set(
        'date',
        start && (today < start || today > (data.weekView?.weekEnd ?? '')) ? start : today,
      );
    }
    query.set('lang', locale);
    return `/j-aautomation/app/crew?${query}`;
  };
  const returnedHref = (date: string) => {
    const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local, not state
    const monday = new Date(`${date}T00:00:00.000Z`);
    monday.setUTCDate(monday.getUTCDate() - ((day + 6) % 7));
    return `/j-aautomation/app/crew?${new URLSearchParams({
      project: data.projectId,
      mode: 'week',
      week: monday.toISOString().slice(0, 10),
      lang: locale,
    })}#crew-week-grid`;
  };
  /** Open crew drafts outside the week the grid shows (that week is sent from the grid). */
  const otherWeekDrafts = $derived(
    weekMode
      ? (data.openDrafts ?? []).filter(
          (draft: { workDate: string }) =>
            draft.workDate < (data.weekView?.weekStart ?? '') ||
            draft.workDate > (data.weekView?.weekEnd ?? ''),
        )
      : (data.openDrafts ?? []),
  );
  // B3: every listed draft starts selected; sending needs the "I checked" tick.
  const draftTokens = $derived(
    otherWeekDrafts.map((draft: { id: string; version: number }) => `${draft.id}:${draft.version}`),
  );
  let draftSelection = $state<string[]>([]);
  let draftsReviewed = $state(false);
  let draftTokenKey = '';
  $effect(() => {
    const key = draftTokens.join(',');
    if (key === draftTokenKey) return;
    draftTokenKey = key;
    draftSelection = [...draftTokens];
    draftsReviewed = false;
  });
  const selectedDraftMinutes = $derived(
    otherWeekDrafts
      .filter((draft: { id: string; version: number }) =>
        draftSelection.includes(`${draft.id}:${draft.version}`),
      )
      .reduce((sum: number, draft: { minutes: number }) => sum + Number(draft.minutes), 0),
  );
  function clearReceiptAllocation(): void {
    allocationSelected = [];
    for (const control of Array.from(receiptAllocationForm?.elements ?? [])) {
      if (control instanceof HTMLSelectElement) control.value = '';
      else if (control instanceof HTMLInputElement) {
        if (control.type === 'checkbox') control.checked = false;
        else if (control.name.startsWith('amount_')) control.value = '';
        else if (control.name === 'requestId') control.value = crypto.randomUUID();
      }
    }
    clearAllocationPreview();
  }
  function clearAllocationPreview(): void {
    allocationPreviewSync += 1;
    allocationPreviewSnapshot = { expenseId: '', rows: [] };
    allocationPreviewAnnouncement = '';
  }
  function allocationPreviewSummary(snapshot: AllocationPreviewSnapshot) {
    const receipt = data.receipts.find((item: { id: string }) => item.id === snapshot.expenseId);
    const empty = { receiptTotal: '', allocatedTotal: '', workerHint: '', over: false };
    if (!receipt) return { ...empty, message: t('Choose a saved receipt to preview the split.') };
    if (!Number.isSafeInteger(receipt.amountMinor) || receipt.amountMinor <= 0)
      return { ...empty, message: t('Receipt total unavailable.') };
    const receiptMinor = BigInt(receipt.amountMinor);
    const formatAmount = (amount: bigint) =>
      paymentMoney(amount.toString(), receipt.currency, locale);
    const entries = new Map<string, { workerId: string }>(
      data.entries.map((entry: { id: string; workerId: string }) => [entry.id, entry]),
    );
    const rows = snapshot.rows.filter((row) => entries.has(row.id));
    const workerHint =
      new Set(rows.map((row) => entries.get(row.id)!.workerId)).size < 2
        ? t('Select at least two different workers.')
        : '';
    const receiptTotal = formatAmount(receiptMinor);
    let total = 0n;
    for (const row of rows) {
      const minor = parseMajorToMinor(
        row.amount,
        isCurrency(receipt.currency) ? receipt.currency : 'USD',
      );
      if (minor === null || minor <= 0n)
        return {
          ...empty,
          receiptTotal,
          workerHint,
          message: t('Enter a positive amount for every selected time row to calculate the split.'),
        };
      total += minor;
    }
    return {
      receiptTotal,
      allocatedTotal: formatAmount(total),
      workerHint,
      over: total > receiptMinor,
      message:
        total < receiptMinor
          ? t('Remaining to allocate: {amount}', { amount: formatAmount(receiptMinor - total) })
          : total > receiptMinor
            ? t('Over receipt total by: {amount}', { amount: formatAmount(total - receiptMinor) })
            : t('Amounts match the receipt.'),
    };
  }
  const allocationPreview = $derived(allocationPreviewSummary(allocationPreviewSnapshot));
  const allocationCurrency = $derived(
    data.receipts.find(({ id }: { id: string }) => id === allocationPreviewSnapshot.expenseId)
      ?.currency,
  );
  const wholeAllocation = $derived(
    isCurrency(allocationCurrency) && currencyMinorDigits(allocationCurrency) === 0,
  );
  // T77: the same money format as the expense list ("MX$ 420,00"), with its currency.
  const receiptAmountText = (minor: number, currency: string) =>
    paymentMoney(String(minor), isCurrency(currency) ? currency : 'USD', locale);
  function syncAllocationPreview(announce = false): void {
    const target = receiptAllocationForm;
    if (!target?.isConnected) return;
    const project = target.elements.namedItem('projectId');
    const workDate = target.elements.namedItem('workDate');
    if (
      !(project instanceof HTMLInputElement) ||
      project.value !== data.projectId ||
      !(workDate instanceof HTMLInputElement) ||
      workDate.value !== data.workDate
    )
      return;
    const receipt = target.elements.namedItem('expenseId');
    const availableIds = new Set(data.entries.map((entry: { id: string }) => entry.id));
    const selectedIds: string[] = [];
    for (const control of Array.from(target.elements)) {
      if (
        control instanceof HTMLInputElement &&
        control.type === 'checkbox' &&
        control.name === 'timeEntryIds' &&
        control.checked &&
        availableIds.has(control.value) &&
        !selectedIds.includes(control.value)
      )
        selectedIds.push(control.value);
    }
    const snapshot: AllocationPreviewSnapshot = {
      expenseId: receipt instanceof HTMLSelectElement ? receipt.value : '',
      rows: selectedIds.map((id) => {
        const amount = target.elements.namedItem(`amount_${id}`);
        return { id, amount: amount instanceof HTMLInputElement ? amount.value : '' };
      }),
    };
    allocationPreviewSnapshot = snapshot;
    // T77: never leave an older announcement next to a newer visible preview.
    if (!announce) allocationPreviewAnnouncement = '';
    if (announce) {
      const summary = allocationPreviewSummary(snapshot);
      const announcement = [
        summary.receiptTotal && `${t('Receipt total')}: ${summary.receiptTotal}`,
        summary.allocatedTotal && `${t('Allocated total')}: ${summary.allocatedTotal}`,
        summary.message,
        summary.workerHint,
      ]
        .filter(Boolean)
        .join('. ');
      if (announcement !== allocationPreviewAnnouncement)
        allocationPreviewAnnouncement = announcement;
    }
  }
  onMount(() => {
    allocationPreviewMounted = true;
    return () => {
      allocationPreviewSync += 1;
    };
  });
  $effect(() => {
    const mounted = allocationPreviewMounted;
    const target = receiptAllocationForm;
    const projectId = data.projectId;
    const workDate = data.workDate;
    // Observe incoming form/data revisions, never the preview mirror written below.
    void data.entries;
    void data.receipts;
    void form;
    void locale;
    const revision = ++allocationPreviewSync;
    if (!mounted) return;
    let stale = false;
    void tick().then(() => {
      if (
        stale ||
        revision !== allocationPreviewSync ||
        target !== receiptAllocationForm ||
        projectId !== data.projectId ||
        workDate !== data.workDate
      )
        return;
      if (!target?.isConnected) {
        clearAllocationPreview();
        return;
      }
      allocationPreviewAnnouncement = '';
      syncAllocationPreview();
    });
    return () => {
      stale = true;
    };
  });
  function restoreFilterContext(): void {
    const project = crewFilterForm?.elements.namedItem('project');
    const date = crewFilterForm?.elements.namedItem('date');
    if (project instanceof HTMLSelectElement) project.value = data.projectId;
    if (date instanceof HTMLInputElement) date.value = data.workDate;
  }
  // #6: back to the form's defaults (everyone ticked, "Send for approval now"
  // ticked), never to an empty form that silently saves drafts.
  function clearCrewEntries(): void {
    selected = everyoneAssigned();
    mode = 'shared';
    separateWorkConfirmed = false;
    sendCrewForApproval = true;
    crewSaveUnconfirmed = false;
    resetCrewEntryControls(
      Array.from(crewEntryForm?.elements ?? []).filter(
        (control): control is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
          control instanceof HTMLInputElement ||
          control instanceof HTMLSelectElement ||
          control instanceof HTMLTextAreaElement,
      ),
      () => crypto.randomUUID(),
    );
  }
  // #38: unsaved work is confirmed inline (Continue / Keep editing), like the
  // other confirmations in the app, never with the browser's confirm().
  let leaveConfirm = $state<{ message: string; proceed: () => void; stay?: () => void } | null>(
    null,
  );
  let unsavedConfirmed = false;
  function askBeforeLeaving(message: string, proceed: () => void, stay?: () => void): void {
    leaveConfirm = { message, proceed, stay };
    void tick().then(() =>
      document.getElementById('crew-leave-confirm')?.focus({ preventScroll: true }),
    );
  }
  function continueWithoutSaving(): void {
    const pending = leaveConfirm;
    leaveConfirm = null;
    if (!pending) return;
    unsavedConfirmed = true;
    try {
      pending.proceed();
    } finally {
      // A synchronous submit or navigation has already read the flag.
      setTimeout(() => (unsavedConfirmed = false), 0);
    }
  }
  function keepEditing(): void {
    leaveConfirm?.stay?.();
    leaveConfirm = null;
  }
  function refreshCrewContext(event: SubmitEvent): void {
    if (pendingOperation) {
      event.preventDefault();
      restoreFilterContext();
      return;
    }
    if (!unsavedConfirmed && hasUnsavedCrewChanges()) {
      event.preventDefault();
      const target = event.currentTarget as HTMLFormElement;
      askBeforeLeaving(
        t(
          'Changing the project or date clears unsaved crew hours and receipt allocations. Continue?',
        ),
        () => target.requestSubmit(),
        restoreFilterContext,
      );
      return;
    }
    clearCrewEntries();
    clearReceiptAllocation();
    rememberFilterScroll(event);
  }
  beforeNavigate(({ cancel, to, type }) => {
    if (confirmedActionRedirect && to?.url.href === confirmedActionRedirect) return;
    // Closing or reloading the tab: browsers block dialogs during beforeunload,
    // so let cancel() trigger the browser's own "leave site?" prompt instead.
    if (type === 'leave') {
      if (pendingOperation || hasUnsavedCrewChanges()) cancel();
      return;
    }
    if (pendingOperation) {
      restoreFilterContext();
      cancel();
      return;
    }
    if (!unsavedConfirmed && hasUnsavedCrewChanges()) {
      restoreFilterContext();
      cancel();
      const destination = to?.url;
      if (destination)
        askBeforeLeaving(
          t('You have unsaved crew hours or receipt allocations. Leave without saving?'),
          () => {
            if (destination.origin === window.location.origin) void goto(destination.href);
            else window.location.assign(destination.href);
          },
        );
      return;
    }
    clearCrewEntries();
    clearReceiptAllocation();
  });
  function rememberFilterScroll(event: SubmitEvent): void {
    const field = (event.currentTarget as HTMLFormElement).elements.namedItem('viewportScrollY');
    if (field instanceof HTMLInputElement)
      field.value = String(Math.max(0, Math.round(window.scrollY)));
  }
  function focusFilterProblem(): void {
    const container = filterProblemContainer;
    if (!container || !filterProblem) return;
    void tick().then(() =>
      requestAnimationFrame(() => {
        if (!container.isConnected) return;
        const target =
          container.querySelector<HTMLElement>('[data-ui="validation-summary"]') ??
          container.querySelector<HTMLElement>('[data-ui="problem-notice"]');
        if (!target) return;
        const scroll = $page.url.searchParams.get('viewportScrollY');
        if (scroll && /^\d{1,7}$/u.test(scroll)) window.scrollTo(0, Number(scroll));
        target.focus({ preventScroll: true });
        const header = document.querySelector<HTMLElement>('.portal-layout > header');
        const position = header ? window.getComputedStyle(header).position : '';
        const safeTop =
          (header && (position === 'sticky' || position === 'fixed')
            ? Math.max(0, header.getBoundingClientRect().bottom)
            : 0) + 16;
        const rect = target.getBoundingClientRect();
        if (rect.top < safeTop) window.scrollBy({ top: rect.top - safeTop, behavior: 'instant' });
        else if (rect.bottom > window.innerHeight - 16)
          window.scrollBy({ top: rect.bottom - window.innerHeight + 16, behavior: 'instant' });
      }),
    );
  }
  $effect(() => {
    if (filterProblem && filterProblemContainer) focusFilterProblem();
  });
  afterNavigate(() => {
    if (filterProblem) setTimeout(focusFilterProblem, 0);
  });
  const allocationProblem = $derived(form?.operation === 'allocateReceipt' ? problem : null);
  const allocationNeedsReview = $derived(
    allocationProblem &&
      ['CREW_RECEIPT_ALREADY_ALLOCATED', 'CREW_RECEIPT_UNAVAILABLE', 'UNEXPECTED_ERROR'].includes(
        allocationProblem.code,
      ),
  );
  const savedAllocationId = $derived(
    allocationProblem?.remedies.find((remedy) => remedy.id === 'review_saved_allocation')?.recordId,
  );
  const currentAllocation = $derived(
    data.allocatedReceipts.find((receipt: { id: string }) => receipt.id === savedAllocationId) ??
      (form?.operation === 'allocateReceipt' && form.currentAllocation?.id === savedAllocationId
        ? form.currentAllocation
        : undefined),
  );
  const attemptedRows = $derived(
    Array.isArray(form?.timeEntryIds)
      ? form.timeEntryIds.map((id: string) => ({
          label:
            data.entries.find((entry: { id: string }) => entry.id === id)?.workerName ??
            currentAllocation?.allocations.find(
              (allocation: { timeEntryId: string }) => allocation.timeEntryId === id,
            )?.workerName ??
            t('Time row no longer available'),
          amount: String(form.values?.[`amount_${id}`] ?? ''),
        }))
      : [],
  );
  const actionContext = $derived(
    new URLSearchParams({
      project: data.projectId,
      date: data.workDate,
      lang: locale,
      ...(data.mode === 'week' && data.weekView ? { mode: 'week', week: data.gridWeekStart } : {}),
    }).toString(),
  );
  const scrollKey = $derived(`crew-form-scroll:${data.projectId}:${data.workDate}`);
  function rememberScroll(): void {
    sessionStorage.setItem(scrollKey, JSON.stringify({ top: window.scrollY, at: Date.now() }));
  }
  const remedyLinks = $derived({
    review_delegations: {
      label: t('Review current crew delegations'),
      href: `/j-aautomation/app/crew?project=${encodeURIComponent(data.projectId)}&date=${encodeURIComponent(data.workDate)}&review=1#crew-delegations`,
    },
    review_crew_day: {
      label: t('Review current crew entries'),
      href: `/j-aautomation/app/crew?project=${encodeURIComponent(data.projectId)}&date=${encodeURIComponent(data.workDate)}&review=1#crew-entries`,
    },
    review_receipts: {
      label: t('Review current receipts and allocations'),
      href: `/j-aautomation/app/crew?project=${encodeURIComponent(data.projectId)}&date=${encodeURIComponent(data.workDate)}&review=1#crew-receipts`,
    },
    ...(currentAllocation
      ? {
          review_saved_allocation: {
            label: t('Review saved receipt allocation'),
            href: `/j-aautomation/app/crew?project=${encodeURIComponent(data.projectId)}&date=${encodeURIComponent(data.workDate)}&receipt=${encodeURIComponent(currentAllocation.expenseId)}&review=1#crew-allocation-${encodeURIComponent(currentAllocation.id)}`,
            reload: true,
          },
        }
      : {}),
    sign_in_again: {
      label: t('problem.remedy.signInAgain'),
      href: `/j-aautomation/app/login?lang=${locale}`,
    },
    contact_project_owner: { label: t('Contact the project owner to review access.') },
  });
  function showFieldProblems(
    result: Record<string, unknown> | null | undefined,
    status: number,
  ): void {
    if (!result?.operation) return;
    const operation = String(result.operation);
    const target = document.querySelector<HTMLFormElement>(`[data-crew-operation="${operation}"]`);
    const fields = result.fieldErrors;
    // #38: hours problems are shown once, next to the hours (see hoursProblem).
    const hoursOnly = hoursProblemCodes.includes(String(result.code ?? ''));
    if (target && fields && typeof fields === 'object' && !Array.isArray(fields) && !hoursOnly)
      reportFormFieldErrors(target, fields as Record<string, readonly string[]>);
    // Validation and conflict problems (4xx except sign-in/permission) are shown
    // inline next to the form and its fields, like operational-submit.ts; only
    // access and server problems open the step-by-step dialog.
    const inlineOnly = status !== 401 && status !== 403 && status < 500;
    if (target && result.code && result.messageKey && !inlineOnly)
      requestGuidedRecovery({ problem: result as ProblemData, form: target, source: target });
    (
      target?.querySelector<HTMLElement>('[data-validation-summary]') ??
      document.querySelector<HTMLElement>('[data-crew-problem]')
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
  const preserveCrewForm: SubmitFunction = ({ formElement, formData, cancel, submitter }) => {
    const operation = formElement.dataset.crewOperation ?? '';
    if (pendingOperation) {
      cancel();
      return;
    }
    if (
      !unsavedConfirmed &&
      ((operation !== 'createBatch' && hasUnsavedCrewEntries()) ||
        (operation !== 'allocateReceipt' && hasUnsavedReceiptAllocation()))
    ) {
      cancel();
      askBeforeLeaving(
        t('You have unsaved crew hours or receipt allocations. Leave without saving?'),
        () =>
          formElement.requestSubmit(
            submitter instanceof HTMLButtonElement && submitter.form === formElement
              ? submitter
              : undefined,
          ),
      );
      return;
    }
    if (operation !== 'createBatch') clearCrewEntries();
    if (operation !== 'allocateReceipt') clearReceiptAllocation();
    crewSaveUnconfirmed = false;
    pendingOperation = operation;
    const scrollTop = window.scrollY;
    rememberScroll();
    return async ({ result, update }) => {
      let replayBatch = false;
      try {
        if (operation === 'createBatch' && result.type === 'error' && !result.status) {
          // A lost response can follow a committed batch. The server replays the
          // same request id and payload, including the original approval choice.
          const batchId = String(formData.get('requestId') ?? '');
          if (batchId && batchId !== retriedBatchId && formElement.isConnected) {
            retriedBatchId = batchId;
            replayBatch = true;
          } else {
            crewSaveUnconfirmed = true;
          }
          return;
        }
        if (result.type === 'redirect') {
          if (operation === 'grant') {
            grantMembers = [];
            grantChief = '';
          }
          const destination = new URL(result.location, $page.url);
          const savedCrewContext =
            destination.pathname === $page.url.pathname &&
            destination.searchParams.get('project') === data.projectId;
          if (!savedCrewContext && hasUnsavedCrewChanges()) {
            askBeforeLeaving(
              t('You have unsaved crew hours or receipt allocations. Leave without saving?'),
              () => {
                clearCrewEntries();
                clearReceiptAllocation();
                confirmedActionRedirect = destination.href;
                void goto(destination.href);
              },
            );
            return;
          }
          confirmedActionRedirect = destination.href;
        }
        await update({ reset: false });
        if (result.type === 'redirect') {
          clearCrewEntries();
          clearReceiptAllocation();
          retriedBatchId = null;
        }
        if (result.type === 'failure') {
          await tick();
          showFieldProblems(result.data, result.status);
          window.scrollTo({ top: scrollTop, behavior: 'instant' });
          requestAnimationFrame(revealCrewProblem);
        }
      } finally {
        confirmedActionRedirect = null;
        pendingOperation = null;
        if (replayBatch) {
          await tick();
          if (formElement.isConnected)
            formElement.requestSubmit(submitter instanceof HTMLButtonElement ? submitter : undefined);
        }
      }
    };
  };
  /** h:mm like the Time screens ("8:00"). */
  const hm = (minutes: number): string =>
    `${Math.floor(minutes / 60)}:${String(Math.round(minutes % 60)).padStart(2, '0')}`;
  // ---- T37: save confirmation, week at a glance, open crew drafts ----
  const notice = $derived.by(() => {
    const params = $page.url.searchParams;
    const kind = params.get('notice');
    if (!kind) return '';
    const n = Number(params.get('n') ?? 0) || 0;
    const minutes = Number(params.get('minutes') ?? 0) || 0;
    const workerId = params.get('worker') ?? '';
    const name = workerId
      ? personDisplayName(
          data.assigned.find((person: { id: string; name: string }) => person.id === workerId)
            ?.name ??
            (data.weekEntries ?? []).find(
              (entry: { workerId: string }) => entry.workerId === workerId,
            )?.workerName ??
            '',
        )
      : '';
    if (kind === 'discarded') return t('Crew draft discarded.');
    if (kind === 'allocated') return '';
    if (kind === 'sent')
      return n === 1
        ? t('1 crew draft sent for approval.')
        : t('{n} crew drafts sent for approval.', { n });
    const who = name || t('{n} crew members', { n });
    return kind === 'savedSent'
      ? t('Saved and sent {hours} h for {who}.', { hours: hm(minutes), who })
      : t('Saved {hours} h for {who} (draft, not sent yet).', { hours: hm(minutes), who });
  });
  // T58: the owner's delegation list keeps live delegations in view; ended and
  // revoked ones (history) are folded so the page does not grow without end.
  const liveGrants = $derived(
    (data.grants ?? []).filter(
      (grant: { status: string; endsOn: string | null }) =>
        grant.status === 'active' && (grant.endsOn === null || grant.endsOn >= data.workDate),
    ),
  );
  const pastGrants = $derived(
    (data.grants ?? []).filter(
      (grant: { id: string }) => !liveGrants.some((live: { id: string }) => live.id === grant.id),
    ),
  );
  const noticeInEntries = $derived(
    $page.url.hash === '#crew-entries' &&
      ['saved', 'savedSent'].includes($page.url.searchParams.get('notice') ?? ''),
  );
  const weekDays = $derived.by(() => {
    const start = data.weekStart || data.workDate;
    if (!start) return [] as string[];
    return Array.from({ length: 7 }, (_, index) => {
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local, not state
      const day = new Date(`${start}T00:00:00.000Z`);
      day.setUTCDate(day.getUTCDate() + index);
      return day.toISOString().slice(0, 10);
    });
  });
  const weekPeople = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local, not state
    const people = new Map<string, string>();
    for (const person of data.assigned ?? []) people.set(person.id, person.name);
    for (const entry of data.weekEntries ?? []) people.set(entry.workerId, entry.workerName);
    return [...people.entries()].map(([id, name]) => ({ id, name: personDisplayName(name) }));
  });
  const recordedDayEntries = (workerId: string, date: string) =>
    (data.weekEntries ?? [])
      .filter(
        (entry: { workerId: string; workDate: string; replaced?: boolean }) =>
          // A sent-back entry that a correction replaces is not counted twice.
          entry.workerId === workerId && entry.workDate === date && !entry.replaced,
      );
  // CC-3: hours the member logged himself (totals only, never what he wrote).
  const weekOwnMinutes = (workerId: string, date: string): number =>
    (data.memberOwnWeek ?? [])
      .filter(
        (row: { workerId: string; workDate: string }) =>
          row.workerId === workerId && row.workDate === date,
      )
      .reduce((sum: number, row: { minutes: number }) => sum + Number(row.minutes), 0);
  const hasMemberOwnHours = $derived((data.memberOwnWeek ?? []).length > 0);
  const personName = (workerId: string): string =>
    personDisplayName(
      data.assigned.find((person: { id: string; name: string }) => person.id === workerId)?.name ??
        (data.weekEntries ?? []).find((entry: { workerId: string }) => entry.workerId === workerId)
          ?.workerName ??
        '',
    );
  // CC-3 / #16: warn before saving when a ticked member already has hours that day.
  let separateWorkConfirmed = $state(false);
  // #51: copy the hours of the chief's previous crew day.
  const copyPlan = $derived(
    crewCopyPlan(
      data.copySource,
      data.assigned.map((person: { id: string }) => person.id),
    ),
  );
  async function copyPreviousDay(): Promise<void> {
    const plan = copyPlan;
    if (!plan || !crewEntryForm) return;
    mode = plan.mode;
    selected = plan.selected;
    await tick();
    const field = (name: string) => crewEntryForm?.elements.namedItem(name);
    const shared = field('sharedHours');
    if (shared instanceof HTMLInputElement && plan.sharedMinutes !== null)
      shared.value = crewHoursInput(plan.sharedMinutes);
    for (const [workerId, minutes] of Object.entries(plan.minutesByWorker)) {
      const input = field(`hours_${workerId}`);
      if (input instanceof HTMLInputElement) input.value = crewHoursInput(minutes);
    }
    const category = field('category');
    if (
      category instanceof HTMLSelectElement &&
      crewTimeCategories.some((c) => c === plan.category)
    )
      category.value = plan.category;
    copiedFrom = data.copySource?.date ?? '';
  }
  let copiedFrom = $state('');
  // #38: one hours message, worded for the chosen mode, shown next to the hours.
  const hoursProblemCodes = ['CREW_SHARED_HOURS_INVALID', 'CREW_INDIVIDUAL_HOURS_INVALID'];
  const hoursProblem = $derived(
    form?.operation === 'createBatch' && problem && hoursProblemCodes.includes(problem.code)
      ? problem
      : null,
  );
  const invalidMemberHours = (workerId: string): boolean =>
    Boolean(hoursProblem?.fieldErrors?.[`hours_${workerId}`]);
  // Browser review 2026-11-30: say whose hours are wrong, not only that some are.
  const invalidMemberNames = $derived(
    Object.keys(hoursProblem?.fieldErrors ?? {})
      .filter((key) => key.startsWith('hours_'))
      .map((key) => personName(key.slice('hours_'.length)))
      .filter(Boolean),
  );
  const hoursProblemText = $derived(
    form?.values?.mode === 'individual'
      ? `${t('Enter hours for each ticked member: more than 0 and up to 24, for example 7.5 or 7:30.')}${
          invalidMemberNames.length ? ` (${invalidMemberNames.join(', ')})` : ''
        }`
      : t('Enter the hours per member: more than 0 and up to 24, for example 7.5 or 7:30.'),
  );
  // CC-3: the 24 h refusal names the worker and the day as the person reads it.
  const displayedProblem = $derived(
    problem?.code === 'CREW_DAILY_CAP_EXCEEDED'
      ? {
          ...problem,
          params: { ...problem.params, date: dayLabel(String(problem.params?.date ?? '')) },
        }
      : problem,
  );
  // #38: on a phone the selected day is scrolled into view in the week grid.
  let crewWeekScroller = $state<HTMLDivElement>();
  $effect(() => {
    void data.workDate;
    const scroller = crewWeekScroller;
    if (!scroller) return;
    void tick().then(() => {
      const cell = scroller.querySelector<HTMLElement>('thead th.is-selected');
      if (!cell || scroller.scrollWidth <= scroller.clientWidth) return;
      // Centre the day in the part not covered by the sticky names column.
      const names = scroller.querySelector<HTMLElement>('thead th:first-child')?.offsetWidth ?? 0;
      const visible = scroller.clientWidth - names;
      const left = cell.offsetLeft - names - (visible - cell.offsetWidth) / 2;
      scroller.scrollTo({ left: Math.max(0, left), behavior: 'instant' });
    });
  });
  // Browser review 2026-11-30: hours sent back (and not yet replaced by a correction)
  // are flagged in the week grid, where the chief looks first.
  const weekNeedsChanges = (workerId: string, date: string): boolean =>
    (data.weekEntries ?? []).some(
      (entry: { workerId: string; workDate: string; approvalState: string; replaced?: boolean }) =>
        entry.workerId === workerId &&
        entry.workDate === date &&
        entry.approvalState === 'needs_changes' &&
        !entry.replaced,
    );
  const weekHasChanges = $derived(
    (data.weekEntries ?? []).some(
      (entry: { approvalState: string; replaced?: boolean }) =>
        entry.approvalState === 'needs_changes' && !entry.replaced,
    ),
  );
  const weekHasDraft = (workerId: string, date: string): boolean =>
    (data.weekEntries ?? []).some(
      (entry: { workerId: string; workDate: string; approvalState: string }) =>
        entry.workerId === workerId && entry.workDate === date && entry.approvalState === 'draft',
    );
  const dayShort = (date: string) =>
    new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-GB', {
      weekday: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${date}T12:00:00Z`));
  const dayShortLong = (date: string) =>
    new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(new Date(`${date}T12:00:00Z`));
  const dateHref = (date: string) =>
    `/j-aautomation/app/crew?${new URLSearchParams({ project: data.projectId, date, lang: locale })}#crew-hours`;
  let mode = $state<'shared' | 'individual'>(
    untrack(() => (form?.values?.mode === 'individual' ? 'individual' : 'shared')),
  );
  // A crew lead usually logs the whole team at once: everyone starts selected
  // (untick whoever did not work). After a failed save, keep what was sent.
  const everyoneAssigned = (): string[] => data.assigned.map((person: { id: string }) => person.id);
  let selected = $state<string[]>(
    untrack(() => (Array.isArray(form?.workerIds) ? form.workerIds : everyoneAssigned())),
  );
  const dayWarnings = $derived(
    crewDayWarnings(
      selected,
      data.workDate,
      (data.weekEntries ?? []).filter(
        (entry: { approvalState: string; replaced?: boolean }) =>
          entry.approvalState !== 'rejected' && !entry.replaced,
      ),
      data.memberOwnWeek ?? [],
    ),
  );
  const assignedKey = $derived(everyoneAssigned().join(',') + '|' + data.workDate);
  let lastAssignedKey = untrack(() => assignedKey);
  $effect(() => {
    const key = assignedKey;
    if (key === lastAssignedKey) return;
    lastAssignedKey = key;
    selected = untrack(() =>
      form?.operation === 'createBatch' && Array.isArray(form?.workerIds)
        ? form.workerIds
        : everyoneAssigned(),
    );
  });
  // #31: chief + several members. The chosen chief and anyone who is already
  // this chief's own chief (reverse pair) cannot be ticked.
  let grantChief = $state<string>(
    untrack(() => (form?.operation === 'grant' ? String(form.values?.chiefUserId ?? '') : '')),
  );
  let grantMembers = $state<string[]>(
    untrack(() =>
      form?.operation === 'grant' && Array.isArray(form?.workerIds) ? form.workerIds : [],
    ),
  );
  const reverseGrantFor = (memberId: string): boolean =>
    Boolean(grantChief) &&
    (data.grants ?? []).some(
      (grant: { chiefUserId: string; workerUserId: string; status: string }) =>
        grant.status === 'active' &&
        grant.chiefUserId === memberId &&
        grant.workerUserId === grantChief,
    );
  $effect(() => {
    const chief = grantChief;
    const blocked = untrack(() => grantMembers).filter((id) => id === chief || reverseGrantFor(id));
    if (blocked.length)
      grantMembers = untrack(() => grantMembers).filter((id) => !blocked.includes(id));
  });
  let allocationSelected = $state<string[]>(
    untrack(() => (Array.isArray(form?.timeEntryIds) ? form.timeEntryIds : [])),
  );
  const submittedValue = (name: string, fallback = '') =>
    form?.operation === 'createBatch' ? String(form.values?.[name] ?? fallback) : fallback;
  const expenseLink = (entry: {
    id: string;
    projectId: string;
    workerId: string;
    workDate: string;
  }) =>
    `/j-aautomation/app/expenses?${new URLSearchParams({
      project: entry.projectId,
      worker: entry.workerId,
      date: entry.workDate,
      timeEntry: entry.id,
    })}`;
  onMount(() => {
    const savedScroll = sessionStorage.getItem(scrollKey);
    window.addEventListener('pagehide', rememberScroll);
    localeOverride = resolveStandaloneLocale($page.url.searchParams.get('lang'), data.locale);
    persistStandaloneLocale(locale);
    applyStandaloneDocumentLocale(locale);
    if (problem)
      void tick().then(() => {
        showFieldProblems(form, $page.status);
        if (savedScroll) {
          sessionStorage.removeItem(scrollKey);
          try {
            const value = JSON.parse(savedScroll) as { top?: unknown; at?: unknown };
            if (
              typeof value.top === 'number' &&
              Number.isFinite(value.top) &&
              typeof value.at === 'number' &&
              Date.now() - value.at < 300_000
            )
              window.scrollTo({ top: value.top, behavior: 'instant' });
          } catch {
            // A malformed saved position should not hide the form problem.
          }
        }
        requestAnimationFrame(revealCrewProblem);
      });
    return () => window.removeEventListener('pagehide', rememberScroll);
  });
  $effect(() => {
    persistStandaloneLocale(locale);
    applyStandaloneDocumentLocale(locale);
  });
</script>

<svelte:head>
  <title>{t('Project crew time · J&A Automation')}</title>
</svelte:head>

<main class="crew-page">
  <header>
    <p class="eyebrow">{t('Crew hours')}</p>
    <h1>{t('Log hours for your team')}</h1>
    <p>
      {weekMode
        ? t(
            'Enter the hours for each person and day. Your own row is at the top. Save anytime; send the week when it is complete.',
          )
        : t('Pick the day, enter the hours and send. Your own hours go in Time as usual.')}
    </p>
  </header>

  {#if !data.owner && data.projects.length && !filterProblem}
    <div class="mode-tabs" role="group" aria-label={t('Crew hours')} data-crew-mode-tabs>
      <a
        href={modeHref('day')}
        aria-current={data.mode === 'day' ? 'page' : undefined}
        data-sveltekit-noscroll
        data-testid="crew-mode-day">{timeWeekText(locale, 'modeDay')}</a
      >
      <a
        href={modeHref('week')}
        aria-current={data.mode === 'week' ? 'page' : undefined}
        data-sveltekit-noscroll
        data-testid="crew-mode-week">{timeWeekText(locale, 'modeWeek')}</a
      >
    </div>
  {/if}

  {#if !data.owner && !filterProblem && data.returned?.length}
    <!-- Sent-back hours (any week) with the reviewer's note, like Log time. -->
    <div class="returned" role="status" data-crew-returned>
      <p>
        <strong
          >{data.returned.length === 1
            ? timeWeekText(locale, 'returnedCountOne')
            : timeWeekText(locale, 'returnedCount', { n: data.returned.length })}</strong
        >
        {t('Open the week, type the corrected hours and send the week again.')}
      </p>
      <ul>
        {#each data.returned as entry (entry.id)}
          <li>
            <a href={returnedHref(entry.workDate)} data-sveltekit-noscroll data-crew-returned-link
              >{longDate(entry.workDate)} · {entry.own
                ? t('You')
                : personDisplayName(entry.workerName)} · {timeCategory(entry.category)}
              {hm(entry.minutes)} h</a
            >
            <span class="note"
              >{timeWeekText(locale, 'reviewerNote')}: {entry.reviewReason ??
                timeWeekText(locale, 'noNote')}</span
            >
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if displayedProblem && !allocationProblem && !hoursProblem && form?.operation !== 'saveWeek'}
    <div tabindex="-1" data-crew-problem>
      <ProblemNotice
        problem={displayedProblem}
        kind={displayedProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
        {remedyLinks}
      />
    </div>
  {:else if form?.message && !hoursProblem}
    <div class="notice error" role="alert">{form.message}</div>
  {/if}

  {#if !data.owner && data.upcoming?.length}
    <div class="notice info" role="status" data-crew-upcoming>
      {#each data.upcoming as delegation}
        <p>
          {t('Your crew delegation for {project} ({worker}) starts on {date}.', {
            project: delegation.projectName,
            worker: personDisplayName(delegation.workerName),
            date: longDate(delegation.startsOn),
          })}
        </p>
      {/each}
      <p>{t('You can record their hours from that day.')}</p>
    </div>
  {/if}

  {#if filterProblem}
    <div data-crew-filter-problem bind:this={filterProblemContainer}>
      <ProblemNotice
        problem={filterProblem}
        remedyLinks={{
          correct_field: {
            label: t('problem.remedy.correctField'),
            href: `#crew-filter-${firstFilterField}`,
          },
          review_projects: {
            label: t('problem.remedy.reviewProjects'),
            href: `/j-aautomation/app/projects?lang=${locale}`,
          },
          contact_project_owner: { label: t('problem.remedy.contactProjectOwner') },
        }}
      />
      {#if data.projects.length}
        <p class="filter-help">{t('problem.crew.dayFilterNotApplied')}</p>
      {/if}
      {#if data.projects.length && filterFields.length > 1}
        <div data-ui="validation-summary" class="filter-summary" tabindex="-1">
          <strong>{t('Check the highlighted fields')}</strong>
          <ul>
            {#each filterFields as name}
              <li>
                <a href={`#crew-filter-${name}`}
                  >{t(name === 'project' ? 'Project' : 'Work date')}: {filterError(name)}</a
                >
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    </div>
  {/if}

  {#if data.projects.length}
    <form
      bind:this={crewFilterForm}
      method="POST"
      action="?/refreshFilter"
      use:formValidation
      onsubmit={refreshCrewContext}
      class="context-form"
      data-crew-filter-form
    >
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="filterTarget" value={data.owner ? 'crew-assign' : 'crew-hours'} />
      <input type="hidden" name="viewportScrollY" value="" />
      {#if weekMode}
        <input type="hidden" name="mode" value="week" />
        <input type="hidden" name="week" value={data.gridWeekStart} />
      {/if}
      <div class="filter-field">
        <label for="crew-project">{t('Project')}</label>
        <select
          id="crew-project"
          name="project"
          value={data.projectId}
          disabled={Boolean(pendingOperation)}
          required
          aria-invalid={Boolean(filterProblem?.fieldErrors.project)}
          aria-describedby={filterProblem?.fieldErrors.project ? 'crew-project-error' : undefined}
        >
          {#if !data.projectId}<option value="">{t('Select a project')}</option>{/if}
          {#if projectUnavailable}
            <option value={data.projectId} disabled
              >{t('problem.crew.dayProjectUnavailableOption')}</option
            >
          {/if}
          {#each data.projects as project}
            <option value={project.id}>{project.name}</option>
          {/each}
        </select>
        {#if filterProblem?.fieldErrors.project}
          <small id="crew-project-error" class="filter-field-error"
            >{filterErrorText('project')}</small
          >
        {/if}
      </div>
      {#if !weekMode}<div class="filter-field">
        <label for="crew-date">{t('Work date')}</label>
        <input
          id="crew-date"
          type={invalidDateValue ? 'text' : 'date'}
          inputmode={invalidDateValue ? 'numeric' : undefined}
          name="date"
          value={data.workDate}
          disabled={Boolean(pendingOperation)}
          required
          aria-invalid={Boolean(filterProblem?.fieldErrors.date)}
          aria-describedby={filterProblem?.fieldErrors.date ? 'crew-date-error' : undefined}
        />
        {#if filterProblem?.fieldErrors.date}
          <small id="crew-date-error" class="filter-field-error">{filterErrorText('date')}</small>
        {/if}
      </div>{/if}
      <button type="submit" disabled={Boolean(pendingOperation)}
        >{weekMode ? t('Open week') : t('Open day')}</button
      >
    </form>
  {/if}

  {#if data.owner && !filterProblem}
    <SectionCard title={t('Assign a crew chief')} id="crew-assign">
      <p>
        {t(
          'Choose two workers already assigned to the project. The chief can enter their colleague’s hours only while this delegation and both project assignments are active.',
        )}
      </p>
      {#if data.projectId && data.candidates.length > 1}
        <form
          method="POST"
          action={`?/grant&${actionContext}`}
          data-crew-operation="grant"
          use:enhance={preserveCrewForm}
          use:formValidation
          class="form-grid"
        >
          <input type="hidden" name="projectId" value={data.projectId} />
          <label
            >{t('Chief')}
            <select name="chiefUserId" required bind:value={grantChief}>
              <option value="">{t('Choose chief')}</option>
              {#each data.candidates as person}<option value={person.id}
                  >{personDisplayName(person.name)}</option
                >{/each}
            </select>
          </label>
          <!-- #31: one chief and several members in one submit. -->
          <fieldset class="grant-members" data-crew-grant-members>
            <legend>{t('Team members')}</legend>
            <div class="member-grid">
              {#each data.candidates as person (person.id)}
                {@const isChief = person.id === grantChief}
                {@const reverse = reverseGrantFor(person.id)}
                <label class="member-name" class:is-unavailable={isChief || reverse}>
                  <input
                    type="checkbox"
                    name="workerUserIds"
                    value={person.id}
                    bind:group={grantMembers}
                    disabled={isChief || reverse}
                  />
                  <span
                    >{personDisplayName(person.name)}{#if isChief}<small>
                        {' · '}{t('Chosen as chief')}</small
                      >{:else if reverse}<small>
                        {' · '}{t('Already chief of {name}', {
                          name: personDisplayName(
                            data.candidates.find(
                              (candidate: { id: string }) => candidate.id === grantChief,
                            )?.name ?? '',
                          ),
                        })}</small
                      >{/if}</span
                  >
                </label>
              {/each}
            </div>
          </fieldset>
          <label
            >{t('Effective from')}
            <input
              type="date"
              name="startsOn"
              value={form?.operation === 'grant' ? form.values?.startsOn : data.workDate}
              required
            />
          </label>
          <label
            >{t('Effective until (optional)')}
            <input
              type="date"
              name="endsOn"
              value={form?.operation === 'grant' ? form.values?.endsOn : ''}
            />
          </label>
          {#if form?.operation === 'grant' && form?.failedWorker}
            <p class="hint" role="status" data-crew-grant-failed-worker>
              {t('Not saved for {name}. No delegation was saved; fix it and assign again.', {
                name: personDisplayName(String(form.failedWorker)),
              })}
            </p>
          {/if}
          <button
            type="submit"
            disabled={Boolean(pendingOperation) || !grantChief || grantMembers.length === 0}
            >{t('Assign chief')}</button
          >
        </form>
      {:else}
        <p class="empty">
          {t('Assign at least two active workers to this project before choosing a chief.')}
        </p>
      {/if}
    </SectionCard>
    <SectionCard title={t('Crew delegations')} id="crew-delegations">
      {#if data.grants.length}
        <p class="hint">
          {t(
            'Active means not revoked. Recording also depends on dates and both project assignments.',
          )}
        </p>
        {#snippet grantItem(grant: (typeof data.grants)[number])}
          <li>
            <div class="delegation-detail">
              {t('Chief')}: <strong>{personDisplayName(grant.chiefName)}</strong> ·
              {t('Team member')}: <strong>{personDisplayName(grant.workerName)}</strong><br />
              <small
                >{dayLabel(grant.startsOn)} → {grant.endsOn
                  ? dayLabel(grant.endsOn)
                  : t('open ended')} · {grant.status === 'revoked'
                  ? t('Revoked')
                  : status(grant.status)}</small
              >
              {#if grant.status === 'active'}
                {@const covered = delegationDateCoverage(grant)}
                {#if covered !== null}
                  <small class="delegation-date-coverage">
                    {t(
                      covered
                        ? 'Selected work date {date}: within delegation dates.'
                        : 'Selected work date {date}: outside delegation dates.',
                      { date: dayLabel(data.workDate) },
                    )}
                  </small>
                {/if}
              {/if}
            </div>
            {#if grant.status === 'active'}
              <form
                method="POST"
                action={`?/revoke&${actionContext}`}
                data-crew-operation="revoke"
                use:enhance={preserveCrewForm}
                use:formValidation
              >
                <input type="hidden" name="id" value={grant.id} />
                <input type="hidden" name="projectId" value={data.projectId} />
                <!-- Asks inline (Yes / Cancel) like the other confirmations in the app. -->
                {#if confirmRevokeFor === grant.id}
                  <span class="revoke-confirm" role="alert" data-crew-revoke-confirm>
                    <span
                      >{revokeConfirmText(
                        personDisplayName(grant.chiefName),
                        personDisplayName(grant.workerName),
                      )}</span
                    >
                    <button type="submit" class="secondary" disabled={Boolean(pendingOperation)}
                      >{t('Yes, revoke')}</button
                    >
                    <button
                      type="button"
                      class="secondary"
                      onclick={() => (confirmRevokeFor = null)}>{t('Cancel')}</button
                    >
                  </span>
                {:else}
                  <button
                    type="button"
                    class="secondary"
                    disabled={Boolean(pendingOperation)}
                    onclick={() => (confirmRevokeFor = grant.id)}>{t('Revoke')}</button
                  >
                {/if}
              </form>
            {/if}
          </li>
        {/snippet}
        {#if liveGrants.length}
          <ul class="grant-list">
            {#each liveGrants as grant (grant.id)}{@render grantItem(grant)}{/each}
          </ul>
        {:else}<p class="empty">{t('No active crew delegations for this project.')}</p>{/if}
        {#if pastGrants.length}
          <details class="past-grants">
            <summary
              >{t(
                pastGrants.length === 1
                  ? '1 ended or revoked delegation'
                  : '{n} ended or revoked delegations',
                { n: pastGrants.length },
              )}</summary
            >
            <ul class="grant-list">
              {#each pastGrants as grant (grant.id)}{@render grantItem(grant)}{/each}
            </ul>
          </details>
        {/if}
      {:else}<p class="empty">{t('No crew delegations for this project.')}</p>{/if}
    </SectionCard>
  {:else if !filterProblem && data.projects.length}
    {#if notice && !noticeInEntries}
      <p class="crew-notice" role="status" data-crew-notice>{notice}</p>
    {/if}
    {#if weekMode && data.weekView}
      <CrewWeekGrid
        view={data.weekView}
        projectId={data.projectId}
        {locale}
        form={form?.operation === 'saveWeek' ? form : null}
        bind:dirty={weekDirty}
      />
    {/if}
    {#if otherWeekDrafts.length}
      <SectionCard
        title={t('Open crew drafts ({n})', { n: otherWeekDrafts.length })}
        id="crew-open-drafts"
      >
        <p>{t('These hours are saved but not sent for approval yet.')}</p>
        <!-- B3: drafts are reviewed in a table (person, day, hours, type) before they are sent. -->
        <form
          method="POST"
          action={`?/submitDrafts&${actionContext}`}
          data-crew-operation="submitDrafts"
          use:enhance={preserveCrewForm}
        >
          <input type="hidden" name="projectId" value={data.projectId} />
          <input type="hidden" name="workDate" value={data.workDate} />
          <div class="drafts-table-wrap">
            <table class="drafts-table" data-crew-drafts-table>
              <thead>
                <tr>
                  <th scope="col"><span class="visually-hidden">{t('Send')}</span></th>
                  <th scope="col">{t('Crew member')}</th>
                  <th scope="col">{t('Work date')}</th>
                  <th scope="col">{t('Time category')}</th>
                  <th scope="col" class="num">{t('Hours')}</th>
                  <th scope="col"><span class="visually-hidden">{t('Edit draft')}</span></th>
                </tr>
              </thead>
              <tbody>
                {#each otherWeekDrafts as draft (draft.id)}
                  {@const token = `${draft.id}:${draft.version}`}
                  <tr class:is-unselected={!draftSelection.includes(token)}>
                    <td
                      ><input
                        type="checkbox"
                        name="draft"
                        value={token}
                        bind:group={draftSelection}
                        aria-label={`${personDisplayName(draft.workerName)} · ${dayLabel(draft.workDate)} · ${hm(Number(draft.minutes))} h`}
                      /></td
                    >
                    <td><strong>{personDisplayName(draft.workerName)}</strong></td>
                    <td>{dayLabel(draft.workDate)}</td>
                    <td>{timeCategory(draft.category)}</td>
                    <td class="num">{hm(Number(draft.minutes))}</td>
                    <td
                      ><a
                        class="table-link"
                        href={`/j-aautomation/app/crew/time/${draft.id}?lang=${locale}`}
                        >{t('Edit draft')}</a
                      ></td
                    >
                  </tr>
                {/each}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" colspan="4">{t('Selected total')}</th>
                  <td class="num" data-crew-drafts-total>{hm(selectedDraftMinutes)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
          <label class="check"
            ><input
              type="checkbox"
              name="reviewed"
              value="yes"
              required
              bind:checked={draftsReviewed}
              data-crew-drafts-reviewed
            />{t('I checked these hours.')}</label
          >
          <button
            type="submit"
            disabled={Boolean(pendingOperation) || !draftsReviewed || draftSelection.length === 0}
            data-crew-submit-drafts
            >{draftSelection.length === 1
              ? t('Send 1 draft for approval')
              : t('Send {count} drafts for approval', { count: draftSelection.length })}</button
          >
        </form>
      </SectionCard>
    {/if}
    {#if !weekMode}
    {#if weekPeople.length}
      <SectionCard title={t('Crew week')} id="crew-week">
        <div class="crew-week-scroll" bind:this={crewWeekScroller}>
          <table class="crew-week">
            <thead>
              <tr>
                <th scope="col">{t('Crew member')}</th>
                {#each weekDays as date (date)}
                  <th scope="col" class:is-selected={date === data.workDate}
                    ><a href={dateHref(date)}>{dayShort(date)}</a></th
                  >
                {/each}
              </tr>
            </thead>
            <tbody>
              {#each weekPeople as person (person.id)}
                <tr>
                  <th scope="row">{person.name}</th>
                  {#each weekDays as date (date)}
                    {@const own = weekOwnMinutes(person.id, date)}
                    {@const recorded = recordedDayEntries(person.id, date)}
                    {@const total = recorded.reduce((sum: number, entry: { minutes: number }) => sum + Number(entry.minutes), 0)}
                    <td
                      class:is-selected={date === data.workDate}
                      class:has-draft={weekHasDraft(person.id, date)}
                      >{#if recorded.length}
                        <details data-crew-person-day={person.id + '|' + date}>
                          <summary aria-label={person.name + ' · ' + dayLabel(date) + ' · ' + hm(total)}>
                            {hm(total)}
                          </summary>
                          {#each recorded as entry (entry.id)}
                            <a href={`/j-aautomation/app/crew/time/${entry.id}?lang=${locale}`}>{hm(entry.minutes)} · {entry.summary || status(entry.approvalState)}</a>
                          {/each}
                        </details>
                      {:else if !own}–{/if}{#if weekHasDraft(person.id, date)}<span
                          class="draft-mark"
                          title={t('Draft, not sent yet')}>*</span
                        >{/if}{#if weekNeedsChanges(person.id, date)}<span
                          class="changes-mark"
                          title={t('Needs changes')}
                          >!<span class="visually-hidden">{t('Needs changes')}</span></span
                        >{/if}{#if own}<span
                          class="own-hours"
                          data-crew-own-hours
                          title={t('Logged by {name} (own hours)', { name: person.name })}
                          ><span class="visually-hidden"
                            >{t('Logged by {name} (own hours)', { name: person.name })}:
                          </span>{hm(own)}</span
                        >{/if}</td
                    >
                  {/each}
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        <p class="hint">{t('* draft, not sent yet. Tap a day to log or review its hours.')}</p>
        {#if weekHasChanges}
          <p class="hint" data-crew-changes-legend>
            <span class="changes-mark">!</span>
            {t('! sent back: open the day and review the outcome to correct it.')}
          </p>
        {/if}
        {#if hasMemberOwnHours}
          <p class="hint" data-crew-own-hours-legend>
            <span class="own-hours own-hours--legend">0:00</span>
            {t(
              'Hours in a blue box were logged by the crew members themselves. You see the hours only and cannot change them.',
            )}
          </p>
        {/if}
      </SectionCard>
    {/if}
    <SectionCard title={t('Log team hours')} id="crew-hours">
      <p>
        {t('Everyone is selected. Untick whoever did not work, then enter the hours.')}
      </p>
      {#if data.assigned.length && copyPlan && data.copySource}
        <div class="copy-day" data-crew-copy-day>
          <button
            type="button"
            class="secondary"
            onclick={copyPreviousDay}
            disabled={Boolean(pendingOperation)}
            data-crew-copy-previous
            >{t('Copy hours from {day}', { day: dayShortLong(data.copySource.date) })}</button
          >
          {#if copiedFrom}
            <small role="status"
              >{t('Copied from {day}. Check the hours, then save.', {
                day: dayShortLong(copiedFrom),
              })}</small
            >
          {/if}
        </div>
      {/if}
      {#if data.assigned.length}
        <form
          bind:this={crewEntryForm}
          method="POST"
          action={`?/createBatch&${actionContext}`}
          data-crew-operation="createBatch"
          use:enhance={preserveCrewForm}
          use:formValidation
          class="entry-form"
        >
          <input
            type="hidden"
            name="requestId"
            value={submittedValue('requestId', data.requestId)}
          />
          <input type="hidden" name="projectId" value={data.projectId} />
          <input type="hidden" name="workDate" value={data.workDate} />
          <fieldset
            class="crew-entry-controls"
            disabled={Boolean(pendingOperation)}
            aria-label={t('Log team hours')}
          >
            <fieldset>
              <legend>{t('Team members')}</legend>
              <div class="member-grid">
                {#each data.assigned as person}
                  <div class="member-row">
                    <label class="member-name">
                      <input
                        type="checkbox"
                        name="workerIds"
                        value={person.id}
                        bind:group={selected}
                      />
                      <span>{personDisplayName(person.name)}</span>
                    </label>
                    {#if mode === 'individual'}
                      <label
                        >{t('Hours for')}
                        {personDisplayName(person.name)}
                        <input
                          type="text"
                          inputmode="decimal"
                          name="hours_{person.id}"
                          value={submittedValue(`hours_${person.id}`)}
                          placeholder={locale === 'en' ? '7.5' : '7,5'}
                          disabled={!selected.includes(person.id)}
                          aria-invalid={invalidMemberHours(person.id) ? 'true' : undefined}
                          aria-describedby={invalidMemberHours(person.id)
                            ? 'crew-hours-problem'
                            : undefined}
                          required
                        />
                      </label>
                    {/if}
                  </div>
                {/each}
              </div>
              {#if hoursProblem && mode === 'individual'}
                <p
                  class="field-problem"
                  id="crew-hours-problem"
                  role="alert"
                  tabindex="-1"
                  data-crew-problem
                >
                  {hoursProblemText}
                </p>
              {/if}
            </fieldset>
            <fieldset>
              <legend>{t('How to enter hours')}</legend>
              <label class="radio"
                ><input type="radio" name="mode" value="shared" bind:group={mode} />{t(
                  'Same hours for each selected member',
                )}</label
              >
              <label class="radio"
                ><input type="radio" name="mode" value="individual" bind:group={mode} />{t(
                  'Different hours for each member',
                )}</label
              >
            </fieldset>
            {#if mode === 'shared'}
              <label
                >{t('Hours per member')}
                <input
                  type="text"
                  inputmode="decimal"
                  name="sharedHours"
                  value={submittedValue('sharedHours')}
                  placeholder={locale === 'en' ? '7.5' : '7,5'}
                  aria-describedby={hoursProblem
                    ? 'crew-hours-problem crew-shared-hours-help'
                    : 'crew-shared-hours-help'}
                  aria-invalid={hoursProblem ? 'true' : undefined}
                  required
                />
                <small id="crew-shared-hours-help"
                  >{t('Enter hours, for example 7.5 or 7:30.')}</small
                >
              </label>
              {#if hoursProblem}
                <p
                  class="field-problem"
                  id="crew-hours-problem"
                  role="alert"
                  tabindex="-1"
                  data-crew-problem
                >
                  {hoursProblemText}
                </p>
              {/if}
            {/if}
            <label
              >{t('Time category')}
              <select name="category" value={submittedValue('category', 'regular')}>
                {#each crewTimeCategories as category (category)}
                  <option value={category}>{timeCategory(category)}</option>
                {/each}
              </select>
            </label>
            <label
              >{t('Work performed (optional)')}
              <textarea name="summary" rows="2" maxlength="5000"
                >{submittedValue('summary')}</textarea
              >
            </label>
            {#if dayWarnings.length}
              <div class="day-warning" role="status" data-crew-day-warning>
                <ul>
                  {#each dayWarnings as warning (warning.workerId)}
                    <li>
                      {t('{name} already has {hours} h on {day}.', {
                        name: personName(warning.workerId) || t('Worker'),
                        hours: hm(warning.minutes),
                        day: dayLabel(data.workDate),
                      })}
                    </li>
                  {/each}
                </ul>
                <label class="check">
                  <input
                    type="checkbox"
                    name="separateWork"
                    value="on"
                    bind:checked={separateWorkConfirmed}
                    required
                  />
                  {t('These are separate hours. Save them anyway.')}
                </label>
              </div>
            {/if}
            {#if problem?.code === 'CREW_DUPLICATE_TIME'}
              <label class="check">
                <input type="checkbox" name="allowExactDuplicate" value="on" required />
                {t('This is separate work. Save another identical time entry.')}
              </label>
            {/if}
            <!-- #38: on a phone the send option and Save stay in view (sticky bar). -->
            <div class="crew-save-bar" data-crew-save-bar>
              {#if crewSaveUnconfirmed}
                <p class="notice error" role="alert">
                  {t('We could not confirm the save. Check the register before submitting again.')}
                </p>
              {/if}
              <label class="check"
                ><input
                  type="checkbox"
                  name="submit"
                  value="yes"
                  bind:checked={sendCrewForApproval}
                />{t('Send for approval now')}</label
              >
              <p class="hint">
                {t('Untick it to keep the hours as a draft and send them later.')}
              </p>
              <button
                type="submit"
                disabled={Boolean(pendingOperation) ||
                  selected.length === 0 ||
                  (dayWarnings.length > 0 && !separateWorkConfirmed)}
                >{t('Save')}{#if selected.length}{' '}{selected.length}{' '}{selected.length === 1
                    ? t('person')
                    : t('people')}{/if}</button
              >
            </div>
          </fieldset>
        </form>
      {:else}
        <p class="empty">
          {t(
            'No active delegated workers are available for this project and date. Ask the owner to assign your crew.',
          )}
        </p>
      {/if}
    </SectionCard>
    <SectionCard
      title={t('Entries recorded on {dia}', { dia: dayLabel(data.workDate) })}
      id="crew-entries"
    >
      {#if notice && noticeInEntries}
        <!-- T37/G6: a save lands on this card (#crew-entries), so its confirmation is shown here, in view on a phone. -->
        <p class="crew-notice" role="status" data-crew-notice>{notice}</p>
      {/if}
      {#if data.entries.length}
        <ul class="entry-list">
          {#each data.entries as entry}
            <li>
              <div>
                <strong>{personDisplayName(entry.workerName)}</strong> · {hm(entry.minutes)} h ·
                {timeCategory(entry.category)}<br />
                <small
                  >{entry.summary} · {entry.replaced && entry.approvalState === 'rejected'
                    ? t('Replaced by the correction (not counted)')
                    : status(entry.approvalState)}</small
                >
              </div>
              <a class="secondary-link" href={`/j-aautomation/app/crew/time/${entry.id}?lang=${locale}`}
                >{entry.editable
                  ? t('Edit draft')
                  : entry.approvalState === 'needs_changes'
                    ? t('Review outcome')
                    : t('View time')}</a
              >
              {#if !['needs_changes', 'rejected'].includes(entry.approvalState)}
                <a class="secondary-link" href={expenseLink(entry)}
                  >{t('Add expense for')} {personDisplayName(entry.workerName)}</a
                >
              {/if}
            </li>
          {/each}
        </ul>
      {:else}<p class="empty">{t('No crew hours recorded for this date.')}</p>{/if}
    </SectionCard>
    <SectionCard
      title={t('Allocate one crew receipt')}
      id="crew-receipts"
      collapsible
      expanded={Boolean(allocationProblem) ||
        $page.url.searchParams.has('receipt') ||
        $page.url.searchParams.get('notice') === 'allocated' ||
        form?.operation === 'allocateReceipt'}
    >
      {#if $page.url.searchParams.get('notice') === 'allocated'}
        <p class="crew-notice" role="status" data-crew-allocated-notice>
          {t('Receipt split saved.')}
        </p>
      {/if}
      {#if !data.assigned.length}
        <p>
          {t(
            'No delegated worker is available on this date. Choose a date with an active delegation, or ask the project owner to assign your crew before recording hours and a receipt.',
          )}
        </p>
      {:else}
        <p>
          {expenseEntryAvailable
            ? t(
                'First save a receipt expense for one delegated worker using the “Add expense” link above. Select that expense here and split its amount across at least two crew time rows. The receipt stays',
              )
            : t(
                'Record crew hours above first. After an eligible time row is saved, add a receipt expense for one delegated worker. Then select that expense here and split its amount across at least two crew time rows. The receipt stays',
              )}
          <strong>{t('one expense')}</strong>
          {data.owner
            ? t(
                'for billing and reimbursement; the split only records which workers and shifts it covered. Worker reimbursement and customer billing follow the selected expense’s payer and worker policy.',
              )
            : t(
                'with one amount, currency, payer and receipt. The allocation records which workers and shifts the receipt covered; it does not create another expense.',
              )}
        </p>
      {/if}
      {#if allocationProblem}
        <div tabindex="-1" data-crew-problem>
          <ProblemNotice
            problem={allocationProblem}
            kind={allocationProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
            {remedyLinks}
          />
        </div>
      {/if}
      {#if allocationNeedsReview}
        <p>
          {allocationProblem?.code === 'UNEXPECTED_ERROR'
            ? t(
                'We could not confirm whether the allocation saved. Review saved allocations before retrying.',
              )
            : currentAllocation
              ? t(
                  'This receipt has already been allocated. Your attempted split is shown below for comparison.',
                )
              : t(
                  'The selected receipt is unavailable. Review current receipts before trying again.',
                )}
        </p>
        <div data-crew-attempted-split>
          <h3>{t('Your attempted split')}</h3>
          {#if currentAllocation}
            <p>
              {currentAllocation.vendor ||
                shownExpenseDescription(currentAllocation.description, currentAllocation.category) ||
                translateControlledValue(locale, 'expenseCategory', currentAllocation.category) ||
                t('Receipt')}
              · {receiptAmountText(currentAllocation.totalMinor, currentAllocation.currency)}
            </p>
          {:else}
            <p>
              {allocationProblem?.code === 'UNEXPECTED_ERROR'
                ? t('Receipt expense')
                : t('Selected receipt is no longer available')}
            </p>
          {/if}
          <ul class="grant-list">
            {#each attemptedRows as row}
              <li>{row.label}: {row.amount}</li>
            {/each}
          </ul>
        </div>
      {:else if data.receipts.length && data.entries.length > 1}
        <form
          method="POST"
          action={`?/allocateReceipt&${actionContext}`}
          data-crew-operation="allocateReceipt"
          bind:this={receiptAllocationForm}
          use:enhance={preserveCrewForm}
          use:formValidation
          oninput={() => syncAllocationPreview()}
          onchange={() => syncAllocationPreview(true)}
          onfocusout={() => syncAllocationPreview(true)}
          class="entry-form"
        >
          <input
            type="hidden"
            name="requestId"
            value={form?.operation === 'allocateReceipt'
              ? form.values?.requestId
              : data.allocationRequestId}
          />
          <input type="hidden" name="projectId" value={data.projectId} />
          <input type="hidden" name="workDate" value={data.workDate} />
          <label
            >{t('Receipt expense')}
            <select
              name="expenseId"
              required
              value={form?.operation === 'allocateReceipt' ? form.values?.expenseId : ''}
            >
              <option value="">{t('Choose a saved receipt')}</option>
              {#each data.receipts as receipt}
                <option value={receipt.id}>
                  {receipt.vendor ||
                    shownExpenseDescription(receipt.description, receipt.category) ||
                    translateControlledValue(locale, 'expenseCategory', receipt.category) ||
                    t('Receipt')} · {receiptAmountText(
                    receipt.amountMinor,
                    receipt.currency,
                  )} ·
                  {personDisplayName(
                    data.assigned.find(
                      (person: { id: string; name: string }) => person.id === receipt.workerId,
                    )?.name,
                  ) || t('Worker')}
                  ({payer(receipt.whoPaid)})
                </option>
              {/each}
            </select>
          </label>
          <fieldset>
            <legend>{t('Allocate exact amount by worker and shift')}</legend>
            <div class="member-grid">
              {#each data.entries as entry}
                <div class="member-row">
                  <label class="member-name">
                    <input
                      type="checkbox"
                      name="timeEntryIds"
                      value={entry.id}
                      bind:group={allocationSelected}
                    />
                    <span
                      >{personDisplayName(entry.workerName)} · {hm(entry.minutes)} h · {entry.summary}</span
                    >
                  </label>
                  <label
                    >{t('Amount for')}
                    {personDisplayName(entry.workerName)}
                    <input
                      type="text"
                      inputmode={wholeAllocation ? 'numeric' : 'decimal'}
                      name="amount_{entry.id}"
                      value={form?.operation === 'allocateReceipt'
                        ? String(form.values?.[`amount_${entry.id}`] ?? '')
                        : ''}
                      placeholder={wholeAllocation ? '750' : '6.50'}
                      disabled={!allocationSelected.includes(entry.id)}
                      required
                    />
                  </label>
                </div>
              {/each}
            </div>
          </fieldset>
          <div
            class="allocation-preview"
            class:allocation-preview--over={allocationPreview.over}
            data-crew-allocation-preview
          >
            <strong>{t('Receipt split preview')}</strong>
            {#if allocationPreview.receiptTotal}
              <dl>
                <div>
                  <dt>{t('Receipt total')}</dt>
                  <dd>{allocationPreview.receiptTotal}</dd>
                </div>
                {#if allocationPreview.allocatedTotal}
                  <div>
                    <dt>{t('Allocated total')}</dt>
                    <dd>{allocationPreview.allocatedTotal}</dd>
                  </div>
                {/if}
              </dl>
            {/if}
            <p>{allocationPreview.message}</p>
            {#if allocationPreview.workerHint}<p>{allocationPreview.workerHint}</p>{/if}
          </div>
          <p class="allocation-preview-announcement" aria-live="polite" aria-atomic="true">
            {allocationPreviewAnnouncement}
          </p>
          <p class="hint">
            {t(
              'The amounts must add up exactly to the selected receipt. Include the worker and shift already linked to it.',
            )}
          </p>
          <button
            type="submit"
            disabled={Boolean(pendingOperation) || allocationSelected.length < 2}
            >{t('Save receipt allocation')}</button
          >
        </form>
      {:else if data.assigned.length && !data.allocatedReceipts.length}
        <!-- T77: not shown above a split that was just saved (it read as if nothing was saved). -->
        <p class="empty">
          {t(
            'Save a receipt expense and at least two crew time rows for this project and date to allocate a shared receipt.',
          )}
        </p>
      {/if}
      {#if data.allocatedReceipts.length}
        <h3>{t('Saved receipt allocations')}</h3>
        <ul class="grant-list">
          {#each data.allocatedReceipts as receipt}
            <li id={`crew-allocation-${receipt.id}`}>
              <div>
                {#if receipt.id === savedAllocationId}
                  <strong>{t('Current saved split')}</strong><br />
                {/if}
                <strong
                  >{receipt.vendor ||
                    shownExpenseDescription(receipt.description, receipt.category) ||
                    translateControlledValue(locale, 'expenseCategory', receipt.category) ||
                    t('Receipt')}</strong
                >
                ·
                {receiptAmountText(receipt.totalMinor, receipt.currency)}
                {t('· one expense')}
                <ul>
                  {#each receipt.allocations as allocation}
                    <li>
                      {personDisplayName(allocation.workerName)}: {receiptAmountText(
                        allocation.amountMinor,
                        receipt.currency,
                      )}
                    </li>
                  {/each}
                </ul>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </SectionCard>
    {/if}
  {/if}
  {#if leaveConfirm}
    <div
      class="leave-confirm"
      id="crew-leave-confirm"
      role="alertdialog"
      aria-labelledby="crew-leave-confirm-text"
      tabindex="-1"
      data-crew-leave-confirm
    >
      <p id="crew-leave-confirm-text">{leaveConfirm.message}</p>
      <div class="leave-confirm-actions">
        <button type="button" onclick={continueWithoutSaving}>{t('Continue without saving')}</button
        >
        <button type="button" class="secondary" onclick={keepEditing}>{t('Keep editing')}</button>
      </div>
    </div>
  {/if}
</main>

<style>
  .returned {
    border-radius: 0.5rem;
    padding: 0.75rem 1rem;
    background: #fff7e6;
    border: 1px solid #f0c36d;
    overflow-wrap: anywhere;
  }
  .returned p {
    margin: 0;
  }
  .returned ul {
    margin: 0.5rem 0 0;
    padding-left: 1.1rem;
  }
  .returned li {
    display: grid;
  }
  .returned .note {
    font-style: italic;
  }
  .returned a {
    font-weight: 600;
    min-height: 2.75rem;
    display: inline-flex;
    align-items: center;
  }
  /* Same "One day | Whole week" switch as Log time. */
  .mode-tabs {
    display: inline-flex;
    padding: 0.25rem;
    gap: 0.25rem;
    border-radius: 999px;
    background: var(--ja-surface, #eef1f4);
    border: 1px solid var(--ja-line, #d5dbe3);
    justify-self: start;
  }
  .mode-tabs a {
    min-height: 40px;
    display: inline-flex;
    align-items: center;
    padding: 0 1.1rem;
    border-radius: 999px;
    text-decoration: none;
    color: var(--ja-ink, #1c2430);
    font-weight: 700;
  }
  .mode-tabs a[aria-current='page'] {
    background: var(--ja-white, #fff);
    box-shadow: 0 1px 4px rgb(0 0 0 / 12%);
  }
  .crew-page > :global(*) {
    min-width: 0;
  }
  .revoke-confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .revoke-confirm > span {
    flex-basis: 100%;
  }
  .crew-notice {
    margin: 0.75rem 0;
    padding: 0.75rem 1rem;
    border-radius: 0.5rem;
    background: #e8f5ec;
    border: 1px solid #9ccfaa;
    color: #14532d;
    font-weight: 600;
  }
  .drafts-table-wrap {
    overflow-x: auto;
    max-width: 100%;
    margin-bottom: 0.75rem;
    border: 1px solid #e3e0da;
    border-radius: 0.5rem;
  }
  .drafts-table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  .drafts-table th,
  .drafts-table td {
    padding: 0.35rem 0.6rem;
    border-bottom: 1px solid #e3e0da;
    text-align: left;
    white-space: nowrap;
  }
  .drafts-table .num {
    text-align: right;
  }
  .drafts-table tfoot th,
  .drafts-table tfoot td {
    font-weight: 700;
    border-bottom: 0;
    background: #f6f8fa;
  }
  .drafts-table input[type='checkbox'] {
    width: 1.25rem;
    height: 1.25rem;
  }
  .drafts-table tr.is-unselected td {
    color: #6b7a86;
  }
  .table-link {
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
    color: #164c68;
    font-weight: 700;
  }
  .crew-week-scroll {
    /* Browser review 2026-11-30: keeps the screen-reader-only text inside the scroller
       (it made the whole page scroll sideways on phones). */
    position: relative;
    overflow-x: auto;
  }
  .crew-week {
    border-collapse: collapse;
    width: 100%;
    font-variant-numeric: tabular-nums;
  }
  .crew-week th,
  .crew-week td {
    padding: 0.4rem 0.5rem;
    border-bottom: 1px solid #e3e0da;
    text-align: center;
    white-space: nowrap;
  }
  .crew-week tbody th {
    text-align: left;
  }
  /* The names stay in view while the days scroll sideways on a phone. */
  .crew-week tbody th,
  .crew-week thead th:first-child {
    position: sticky;
    left: 0;
    z-index: 1;
    background: #fff;
    box-shadow: 1px 0 0 #e3e0da;
  }
  .crew-week .is-selected {
    background: #f6f1e7;
  }
  .changes-mark {
    margin-left: 0.15rem;
    color: #b3261e;
    font-weight: 700;
  }
  .crew-week .draft-mark {
    color: #b26a00;
    font-weight: 700;
  }
  /* #38: the day headers are the tap targets ("Tap a day"): at least 40px. */
  .crew-week thead a {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 2.5rem;
    min-width: 2.5rem;
    padding: 0 0.25rem;
  }
  /* CC-3: hours the member logged himself, visibly apart from the chief's rows. */
  .own-hours {
    display: inline-block;
    margin-left: 0.25rem;
    padding: 0 0.3rem;
    border: 1px dashed #2f6f9f;
    border-radius: 0.3rem;
    background: #eaf3fb;
    color: #1d4f75;
    font-size: 0.85em;
  }
  .own-hours--legend {
    margin-left: 0;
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
  .day-warning {
    padding: 0.75rem 1rem;
    border: 1px solid #e0b35a;
    border-radius: 0.5rem;
    background: #fff6e3;
    color: #5c3b00;
  }
  .day-warning ul {
    margin: 0 0 0.5rem;
    padding-left: 1.1rem;
  }
  .field-problem {
    margin: 0.35rem 0 0;
    color: var(--ja-status-danger, #a40f18);
    font-weight: 600;
  }
  .copy-day {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
    margin-bottom: 0.75rem;
  }
  .crew-save-bar {
    display: grid;
    gap: 0.5rem;
  }
  .crew-save-bar .hint {
    margin: 0;
  }
  .grant-members {
    grid-column: 1 / -1;
  }
  .member-name.is-unavailable {
    color: #6b7a86;
  }
  .leave-confirm {
    position: fixed;
    left: 50%;
    bottom: calc(1rem + env(safe-area-inset-bottom, 0px));
    z-index: 30;
    transform: translateX(-50%);
    width: min(36rem, calc(100vw - 2rem));
    padding: 1rem;
    border: 1px solid #c5d0d9;
    border-radius: 0.6rem;
    background: #fff;
    color: #152b3a;
    box-shadow: 0 10px 30px rgb(0 0 0 / 18%);
  }
  .leave-confirm p {
    margin: 0 0 0.75rem;
    font-weight: 600;
  }
  .leave-confirm-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .crew-page {
    max-width: 72rem;
    margin: 0 auto;
    padding: 1rem 1rem 4rem;
    display: grid;
    gap: 1.25rem;
  }
  :global(.crew-page [data-ui='section-card'][id]) {
    scroll-margin-top: 5rem;
  }
  .grant-list [id^='crew-allocation-'] {
    scroll-margin-top: 5rem;
  }
  header h1 {
    margin: 0.2rem 0;
  }
  .eyebrow {
    font-size: 0.8rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #52718c;
  }
  .context-form,
  .form-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    gap: 0.8rem;
    align-items: end;
  }
  .filter-help {
    margin: 0.25rem 0 0.75rem;
  }
  .filter-summary {
    border: 1px solid var(--ja-border-subdued, #d6d5d2);
    border-radius: 0.5rem;
    padding: 0.8rem 1rem;
    margin-bottom: 1rem;
  }
  .filter-summary ul {
    margin: 0.45rem 0 0;
  }
  .filter-summary a {
    display: inline-flex;
    min-height: 2.75rem;
    align-items: center;
  }
  .filter-field-error {
    color: var(--ja-status-danger, #a40f18);
    font-weight: 600;
  }
  .filter-field {
    min-width: 0;
    display: grid;
    gap: 0.35rem;
    align-content: start;
  }
  #crew-project,
  #crew-date {
    scroll-margin-top: 6rem;
  }
  .entry-form {
    display: grid;
    gap: 1rem;
    max-width: 46rem;
  }
  .allocation-preview {
    min-width: 0;
    padding: 0.75rem;
    border: 1px solid #c5d0d9;
    border-radius: 0.5rem;
    background: #f4f8fa;
    overflow-wrap: anywhere;
  }
  .allocation-preview--over {
    border-color: #a40f18;
  }
  .allocation-preview dl {
    display: grid;
    gap: 0.35rem;
    margin: 0.5rem 0;
  }
  .allocation-preview dl > div {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.35rem 0.75rem;
  }
  .allocation-preview dt {
    font-weight: 600;
  }
  .allocation-preview dd {
    margin: 0;
  }
  .allocation-preview p {
    margin: 0.35rem 0 0;
  }
  .allocation-preview-announcement {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .crew-entry-controls {
    display: grid;
    gap: 1rem;
    border: 0;
    margin: 0;
    padding: 0;
    min-width: 0;
  }
  label {
    display: grid;
    gap: 0.35rem;
    font-weight: 600;
  }
  input,
  select,
  textarea,
  button {
    font: inherit;
  }
  input:not([type='checkbox']):not([type='radio']),
  select,
  textarea {
    width: 100%;
    min-height: 2.75rem;
    padding: 0.55rem;
    border: 1px solid #9baebd;
    border-radius: 0.45rem;
    background: #fff;
    color: #152b3a;
  }
  .context-form [aria-invalid='true'] {
    border: 2px solid var(--ja-status-danger, #a40f18);
  }
  button {
    min-height: 2.75rem;
    padding: 0.55rem 1rem;
    border: 0;
    border-radius: 0.45rem;
    background: #145478;
    color: #fff;
    cursor: pointer;
    font-weight: 700;
  }
  button.secondary {
    background: #eaf1f5;
    color: #164c68;
  }
  button:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  button:focus-visible,
  input:focus-visible,
  select:focus-visible,
  textarea:focus-visible {
    outline: 3px solid #e6a23c;
    outline-offset: 2px;
  }
  .secondary-link {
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
  .secondary-link:focus-visible {
    outline: 3px solid #e6a23c;
    outline-offset: 2px;
  }
  fieldset {
    border: 1px solid #c5d0d9;
    border-radius: 0.5rem;
    padding: 1rem;
  }
  legend {
    font-weight: 700;
  }
  .member-grid {
    display: grid;
    gap: 0.65rem;
  }
  .member-row {
    display: grid;
    grid-template-columns: minmax(10rem, 1fr) minmax(10rem, 1fr);
    gap: 1rem;
    align-items: center;
    padding: 0.5rem;
    border-bottom: 1px solid #e5eaef;
  }
  .member-name,
  .radio,
  .check {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-height: 2.75rem;
  }
  .radio + .radio {
    margin-top: 0.6rem;
  }
  .member-name input,
  .radio input,
  .check input {
    width: 1.2rem;
    height: 1.2rem;
  }
  .entry-form[data-crew-operation='allocateReceipt'] {
    grid-template-columns: minmax(0, 1fr);
  }
  .entry-form[data-crew-operation='allocateReceipt'] fieldset,
  .entry-form[data-crew-operation='allocateReceipt'] .member-grid,
  .entry-form[data-crew-operation='allocateReceipt'] .member-row,
  .entry-form[data-crew-operation='allocateReceipt'] label,
  .entry-form[data-crew-operation='allocateReceipt'] :global([data-validation-summary]) {
    min-width: 0;
  }
  .entry-form[data-crew-operation='allocateReceipt'] legend,
  .entry-form[data-crew-operation='allocateReceipt'] label,
  .entry-form[data-crew-operation='allocateReceipt'] :global([data-validation-summary]),
  .entry-form[data-crew-operation='allocateReceipt'] :global([data-validation-generated-error]) {
    overflow-wrap: anywhere;
  }
  .entry-form[data-crew-operation='allocateReceipt'] legend,
  .entry-form[data-crew-operation='allocateReceipt'] select,
  .entry-form[data-crew-operation='allocateReceipt'] input:not([type='checkbox']) {
    min-width: 0;
    max-width: 100%;
  }
  .entry-form[data-crew-operation='allocateReceipt'] .member-name {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
  }
  .entry-form[data-crew-operation='allocateReceipt'] .member-name > input {
    grid-column: 1;
    grid-row: 1;
  }
  .entry-form[data-crew-operation='allocateReceipt'] .member-name > span {
    grid-column: 2;
    grid-row: 1;
    min-width: 0;
  }
  .entry-form[data-crew-operation='allocateReceipt']
    .member-name
    > :global([data-validation-generated-error]) {
    grid-column: 1/-1;
    grid-row: 2;
    min-width: 0;
    margin: 0.35rem 0 0;
  }
  .past-grants {
    margin-top: 0.75rem;
  }
  .past-grants > summary {
    cursor: pointer;
    font-weight: 600;
    min-height: 2.75rem;
    display: flex;
    align-items: center;
  }
  .grant-list,
  .entry-list {
    padding: 0;
    list-style: none;
  }
  .delegation-detail {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .delegation-date-coverage {
    display: block;
  }
  .grant-list li,
  .entry-list li {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    align-items: center;
    padding: 0.8rem 0;
    border-top: 1px solid #e5eaef;
  }
  .hint,
  .empty,
  small {
    color: #506576;
  }
  .notice {
    padding: 0.8rem;
    border-radius: 0.5rem;
  }
  .info {
    display: grid;
    gap: 0.25rem;
    background: #e8f1f8;
    color: #183247;
    border: 1px solid #b9d2e6;
  }
  .info p {
    margin: 0;
  }
  .error {
    background: #fce8e8;
    color: #7b1a1a;
  }
  @media (max-width: 600px) {
    .member-row {
      grid-template-columns: 1fr;
    }
    .entry-form[data-crew-operation='allocateReceipt'] .member-row {
      grid-template-columns: minmax(0, 1fr);
    }
    .grant-list li,
    .entry-list li {
      align-items: flex-start;
      flex-direction: column;
    }
    .crew-page {
      padding: 0.8rem;
    }
    /* #38: Save stays in view above the phone navigation. */
    .crew-save-bar {
      position: sticky;
      bottom: calc(4.2rem + env(safe-area-inset-bottom, 0px));
      z-index: 2;
      margin: 0 -0.5rem;
      padding: 0.6rem 0.75rem;
      border: 1px solid #c5d0d9;
      border-radius: 0.5rem;
      background: #fff;
      box-shadow: 0 -4px 12px rgb(0 0 0 / 8%);
    }
    .crew-save-bar .hint {
      font-size: 0.8rem;
    }
    .leave-confirm {
      bottom: calc(4.6rem + env(safe-area-inset-bottom, 0px));
    }
  }
</style>
