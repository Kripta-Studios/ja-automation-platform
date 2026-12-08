<script lang="ts">
  import { SvelteMap } from 'svelte/reactivity';
  import ProjectContextNav from '../ui/ProjectContextNav.svelte';
  import { useAssistantSurfaceRequest } from '../assistant/surface-request.svelte';
  import { dirtyFormGuard } from '../dirty-form-guard';
  import { normalizeVisibleProjectSelection, projectVisibility } from '../project-visibility';
  import { useViewPreferences } from '../ui/view-preferences.svelte';
  import DirectionIcon from '../ui/DirectionIcon.svelte';
  import { SectionCard } from '../ui';
  import { base } from '$app/paths';
  import { page } from '$app/stores';
  import { enhance } from '$app/forms';
  import { beforeNavigate, goto } from '$app/navigation';
  import { localToday } from '../ui/time-entry-clock';
  import { createOperationalSubmit, operationalFieldValidation } from '../ui/operational-submit';
  import { onMount, tick } from 'svelte';
  import { reportFormFieldErrors } from '../ui/form-validation';
  import { workRound2Text } from '../work-ux-round2-copy';
  import { personDisplayName } from '../display-name';
  import { formatPortalDate } from '../../i18n/format';
  import { ResponsiveSheet, StatusBadge } from '../ui';
  import ProblemNotice from '../ui/ProblemNotice.svelte';
  import { beginReportPdfDownload, type ReportPdfAttempt } from '../ui/report-pdf-download';
  import type { ProblemData } from '../../problem/contract';
  import RecordBrowser from '../ui/RecordBrowser.svelte';
  import FilterSummary from '../ui/FilterSummary.svelte';
  import DatePresets from '../ui/DatePresets.svelte';
  import { portalText, type PortalLocale } from '../../portal-i18n';
  import type { ControlledValueDomain } from '../../i18n/controlled-values';
  import type { PortalData, PortalRow as Row } from '../portal-data';
  import { reportGuidanceFor } from '../report-guidance';
  import {
    operationalMatches,
    operationalPage,
    operationalSort,
    operationalStatusMatches,
    readOperationalRegisterState,
    type OperationalOrder,
    writeOperationalRegisterState,
  } from './operational-register';
  import { availableWorkerSelection, recordWorkerOptions } from './operational-record-filters';
  import {
    REPORT_WINDOW_STEP,
    filterFieldReports,
    reportWindowComplete,
    reportWindowKey,
  } from './report-window';
  import { scaleWindowText } from './scale-window-copy';
  import DecimalHoursInput from '../ui/DecimalHoursInput.svelte';
  import LocalDictation from '../local-dictation/LocalDictation.svelte';
  import { applyAction, deserialize } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { clockHoursFromMinutes } from '../minute-hours';
  import { reportQuickText, type ReportQuickCopyKey } from './report-quick-copy';
  import ServiceReportHint from '../documents/ServiceReportHint.svelte';

  let {
    data,
    locale,
    isAuditor,
    availableProjects,
    saveOfflineDraft,
    translate,
    controlledValue,
  }: {
    data: PortalData;
    locale: PortalLocale;
    isAuditor: boolean;
    availableProjects: Row[];
    saveOfflineDraft: (
      event: SubmitEvent,
      entityType: 'time' | 'daily_report' | 'technical_report' | 'expense',
    ) => Promise<{ saved: boolean; error?: string }>;
    translate: (value: string) => string;
    controlledValue: (domain: ControlledValueDomain, value: unknown) => string;
  } = $props();
  const reportLocale = $derived(locale);
  let reportPdfBusyId = $state('');
  let reportPdfFailure = $state<{ id: string; problem: ProblemData } | null>(null);
  let reportPdfAttempt: ReportPdfAttempt | null = null;
  let reportPdfDisposed = false;
  function cancelReportPdf(): void {
    reportPdfAttempt?.cancel();
    reportPdfAttempt = null;
    reportPdfBusyId = '';
    reportPdfFailure = null;
  }
  beforeNavigate(cancelReportPdf);
  onMount(() => () => {
    reportPdfDisposed = true;
    cancelReportPdf();
  });
  async function getReportPdf(id: string, mode: 'open' | 'download'): Promise<void> {
    if (reportPdfBusyId || reportPdfDisposed) return;
    reportPdfBusyId = id;
    reportPdfFailure = null;
    const attempt = beginReportPdfDownload(id, mode, {
      title: translate('PDF'),
      loading: translate('Loading'),
      download: translate('Download PDF'),
      previewFallback: portalText(reportLocale, 'problem.report.pdfPreviewFallback'),
      language: reportLocale === 'pt' ? 'pt-BR' : reportLocale,
    });
    reportPdfAttempt = attempt;
    const failure = await attempt.result;
    if (reportPdfDisposed || reportPdfAttempt !== attempt) return;
    reportPdfAttempt = null;
    reportPdfBusyId = '';
    if (!failure) return;
    reportPdfFailure = { id, problem: failure };
    await tick();
    if (reportPdfDisposed || reportPdfFailure?.id !== id) return;
    const notice = document.querySelector<HTMLElement>(
      `[data-period-pdf-problem="${CSS.escape(id)}"] [data-ui="problem-notice"]`,
    );
    notice?.focus({ preventScroll: true });
    const bounds = notice?.getBoundingClientRect();
    if (bounds && (bounds.top < 88 || bounds.bottom > window.innerHeight - 96))
      notice?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }
  function onReportPdfLinkClick(event: MouseEvent, id: string): void {
    if (event.defaultPrevented || (event.button !== 0 && event.button !== 1)) return;
    event.preventDefault();
    void getReportPdf(id, 'open');
  }
  function onReportPdfRemedyClick(event: MouseEvent, id: string): void {
    if (!(event.target instanceof Element)) return;
    const retry = event.target.closest<HTMLAnchorElement>('a[href="#report-pdf-retry"]');
    if (!retry || !(event.currentTarget instanceof Element) || !event.currentTarget.contains(retry))
      return;
    event.preventDefault();
    void getReportPdf(id, 'download');
  }

  const nativeReportForm = $page.form as
    | (ProblemData & { values?: Record<string, unknown> })
    | null;
  const nativeReportValues =
    nativeReportForm?.code && nativeReportForm.values && typeof nativeReportForm.values === 'object'
      ? nativeReportForm.values
      : {};
  const nativeReportValue = (field: string): string =>
    typeof nativeReportValues[field] === 'string' ? String(nativeReportValues[field]) : '';
  const visibleReportFieldErrors = (
    fieldErrors: Readonly<Record<string, readonly string[] | string>>,
  ): Record<string, readonly string[] | string> => {
    const visible = { ...fieldErrors };
    if (visible.downtimeMinutes && !visible.downtimeMinutesHours)
      visible.downtimeMinutesHours = visible.downtimeMinutes;
    return visible;
  };
  const nativeReportSurface: 'daily' | 'technical' | 'generate' | null =
    nativeReportForm?.code &&
    !nativeReportValue('recordType') &&
    !nativeReportValue('originalId') &&
    !nativeReportValue('id')
      ? nativeReportValue('workDate') ||
        nativeReportForm.messageKey === 'action.validation.dailyReportFields'
        ? 'daily'
        : nativeReportValue('reportDate') ||
            nativeReportForm.messageKey === 'action.validation.technicalReportFields'
          ? 'technical'
          : nativeReportValue('periodStart') ||
              nativeReportForm.messageKey === 'action.validation.projectReportingPeriod'
            ? 'generate'
            : null
      : null;
  let nativeRecoveryActive = $state(Boolean(nativeReportSurface));
  const restoredReportValue = (field: string): string =>
    nativeRecoveryActive ? nativeReportValue(field) : '';

  const tabs = [
    { id: 'daily', label: 'Daily' },
    { id: 'technical', label: 'Technical / PLC' },
    { id: 'signoff', label: 'Client Sign-off' },
  ] as const;

  type ReportTab = (typeof tabs)[number]['id'];
  // T44: client sign-off and the client filter are back-office tools (owner,
  // finance, PM). A field worker, external technician or supplier coordinator
  // (all role "worker") only sees own daily and technical reports.
  const backOfficeReports = $derived(data.user.role !== 'worker');
  const visibleTabs = $derived(
    backOfficeReports ? tabs : tabs.filter((tab) => tab.id !== 'signoff'),
  );
  type Surface = 'daily' | 'technical' | 'generate' | null;
  type SignoffState = 'needs_report' | 'ready_for_signature' | 'signed' | 'invalid';

  function resolveReportTab(value: string | null): ReportTab {
    const candidate = value?.trim() ?? '';
    return (data.user.role !== 'worker' || candidate !== 'signoff') &&
      tabs.some((tab) => tab.id === candidate)
      ? (candidate as ReportTab)
      : 'daily';
  }

  // Keep direct links such as /app/reports?view=signoff useful on first paint
  // (including SSR), while retaining an in-page tab selection after a button
  // click.  The URL key is part of the override so a subsequent navigation to
  // another allowlisted/invalid view cannot leave the old panel selected.
  let tabOverride = $state<{ url: string; tab: ReportTab } | null>(
    nativeReportSurface === 'daily' || nativeReportSurface === 'technical'
      ? { url: $page.url.href, tab: nativeReportSurface }
      : null,
  );
  let activeTab = $derived(
    tabOverride?.url === $page.url.href
      ? tabOverride.tab
      : resolveReportTab($page.url.searchParams.get('view')),
  );
  let surface = $state<Surface>(nativeReportSurface);
  let surfaceError = $state('');
  let surfaceProblem = $state<ProblemData | null>(nativeReportSurface ? nativeReportForm : null);
  let surfaceProblemInline = $state(false);
  let saving = $state(false);
  let createDate = $state(nativeReportValue('workDate') || nativeReportValue('reportDate'));
  let createProject = $state(nativeReportValue('projectId'));
  let createWorker = $state(nativeReportValue('workerId'));
  // Worker picker (owner / PM): assignments load on demand for the chosen project and day.
  let eligibleReportWorkers = $state<Row[]>([]);
  let eligibleReportWorkersLoading = $state(false);
  $effect(() => {
    const projectId = createProject;
    const date = createDate;
    if (!['owner_admin', 'project_manager'].includes(String(data.user.role)) || !projectId || !date) {
      eligibleReportWorkers = [];
      return;
    }
    const controller = new AbortController();
    eligibleReportWorkersLoading = true;
    fetch(
      `${base}/app/api/reports/eligible-workers?projectId=${encodeURIComponent(projectId)}&date=${encodeURIComponent(date)}`,
      { signal: controller.signal, headers: { accept: 'application/json' } },
    )
      .then((response) => (response.ok ? response.json() : { workers: [] }))
      .then((body: { workers?: Row[] }) => {
        // T57: sorted by the name people read (not the login), and the only person preselected.
        const workers = (Array.isArray(body.workers) ? body.workers : []).toSorted((a, b) =>
          personDisplayName(a.name, a.email).localeCompare(
            personDisplayName(b.name, b.email),
            reportLocale,
          ),
        );
        eligibleReportWorkers = workers;
        eligibleReportWorkersLoading = false;
        if (workers.length === 1 && !createWorker) createWorker = String(workers[0]?.id ?? '');
      })
      .catch((caught: unknown) => {
        if ((caught as { name?: string })?.name === 'AbortError') return;
        eligibleReportWorkers = [];
        eligibleReportWorkersLoading = false;
      });
    return () => controller.abort();
  });
  const emptyWorkerProblem = $derived<ProblemData | null>(
    ['owner_admin', 'project_manager'].includes(String(data.user.role)) &&
      (data.workers ?? []).length === 0
      ? {
          code: 'OPERATIONAL_WORKER_OPTIONS_EMPTY',
          messageKey: 'problem.operational.workerOptionsEmpty',
          params: {},
          fieldErrors: {},
          remedies:
            data.user.role === 'owner_admin'
              ? [{ id: 'review_workers' }]
              : [{ id: 'contact_project_owner' }],
          correlationId: '',
        }
      : null,
  );
  const emptyProjectProblem = $derived<ProblemData | null>(
    availableProjects.length === 0
      ? {
          code: 'OPERATIONAL_PROJECT_OPTIONS_EMPTY',
          messageKey: 'problem.operational.projectOptionsEmpty',
          params: {},
          fieldErrors: {},
          remedies:
            data.user.role === 'owner_admin'
              ? [{ id: 'review_projects' }]
              : [{ id: 'contact_project_owner' }],
          correlationId: '',
        }
      : null,
  );
  const selectedProjectUnavailableProblem = $derived<ProblemData | null>(
    availableProjects.length > 0 &&
      Boolean(createProject) &&
      !availableProjects.some((project) => String(project.id) === createProject)
      ? {
          code: 'OPERATIONAL_SELECTED_PROJECT_UNAVAILABLE',
          messageKey: 'problem.operational.selectedProjectUnavailable',
          params: {},
          fieldErrors: {},
          remedies:
            data.user.role === 'owner_admin'
              ? [{ id: 'review_projects' }]
              : [{ id: 'contact_project_owner' }],
          correlationId: '',
        }
      : null,
  );
  const submitReport = createOperationalSubmit({
    locale: () => reportLocale,
    translate: (value) => translate(value),
    setSaving: (value) => {
      saving = value;
    },
    setError: (value) => {
      surfaceError = value;
    },
    setProblem: (value) => {
      surfaceProblem = value;
      // A validation problem whose fields are on the open form is shown once, next to
      // those fields and in the form's summary; no second card with recovery buttons.
      const fieldNames = Object.keys(value?.fieldErrors ?? {});
      surfaceProblemInline =
        fieldNames.length > 0 &&
        typeof document !== 'undefined' &&
        fieldNames.every((name) =>
          document.querySelector(`[data-report-entry-surface] [name="${CSS.escape(name)}"]`),
        );
    },
    onSuccess: (result) => {
      const createdType = surface;
      if (fieldWorker && (createdType === 'daily' || createdType === 'technical')) {
        void finishQuickReport(createdType, result ?? {});
        return;
      }
      if (createdType === 'daily' || createdType === 'technical') {
        const sent = (result as { submitted?: unknown } | undefined)?.submitted === true;
        const href = registerHref({
          view: createdType,
          project: createProject,
          status: sent ? 'submitted' : 'draft',
          worker: '',
          client: '',
          from: '',
          to: '',
          q: '',
          order: 'newest',
        });
        savedReportNotice = sent
          ? q('sent')
          : createdType === 'daily' && createWorker && createWorker !== String(data.user.id)
            ? q('draftForWorker')
            : translate(
                createdType === 'daily' ? 'Daily report draft saved' : 'Technical report draft saved',
              );
        closeSurface();
        void goto(href, { replaceState: true, noScroll: true });
      } else closeSurface();
    },
    offlineHandled: () => data.offlineEnabled !== false,
  });
  let savedReportNotice = $state('');
  // T57: the server lets the owner submit any report and everyone else only their own.
  const canSendDailyOnCreate = $derived(
    !isAuditor &&
      (data.user.role === 'owner_admin' ||
        (data.user.role === 'project_manager' && createWorker === String(data.user.id))),
  );
  let search = $state('');
  let projectFilter = $state('');
  let workerFilter = $state('');
  let clientFilter = $state('');
  let fromFilter = $state('');
  let toFilter = $state('');
  const registerDateRangeInvalid = $derived(
    Boolean(fromFilter && toFilter && fromFilter > toFilter),
  );
  function validateRegisterDateRange(event: SubmitEvent): void {
    if (!registerDateRangeInvalid) return;
    event.preventDefault();
    (event.currentTarget as HTMLFormElement)
      .querySelector<HTMLInputElement>('[name="to"]')
      ?.focus();
  }
  let statusFilter = $state('');
  let order = $state<OperationalOrder>('newest');
  let dailyPage = $state(1);
  let technicalPage = $state(1);
  let signoffPage = $state<Row[]>([]);
  let periodReportPage = $state<Row[]>([]);
  // T16 (audit 2026-11-22): the invoice "Get client sign-off" blocker deep-links here with
  // ?refresh=period&project=…&from=…&to=…, opening period generation for exactly that period.
  const signoffDeepLink = (() => {
    const params = $page.url.searchParams;
    const iso = (value: string | null) => (value && /^\d{4}-\d{2}-\d{2}$/u.test(value) ? value : '');
    return params.get('refresh') === 'period'
      ? { project: params.get('project') ?? '', from: iso(params.get('from')), to: iso(params.get('to')) }
      : null;
  })();
  let periodProjectId = $state(nativeReportValue('projectId') || signoffDeepLink?.project || '');
  let periodFrom = $state(nativeReportValue('periodStart') || signoffDeepLink?.from || '');
  let periodTo = $state(nativeReportValue('periodEnd') || signoffDeepLink?.to || '');
  function visibleReportProjectName(id: string): string {
    if (!id) return '';
    const project = availableProjects.find((row) => String(row.id) === id);
    if (project) return [project.name, project.project_number].filter(Boolean).join(' · ');
    const report = [...records, ...periodReports].find((row) => rowText(row, 'project_id') === id);
    return report
      ? [rowText(report, 'project_name'), rowText(report, 'project_number')]
          .filter(Boolean)
          .join(' · ')
      : '';
  }
  const reportProblemContext = $derived.by(() => {
    const projectId = surface === 'generate' ? periodProjectId : createProject;
    const project = availableProjects.find((row) => String(row.id) === projectId);
    const workerId = String(
      (surfaceProblem as (ProblemData & { values?: Record<string, unknown> }) | null)?.values
        ?.workerId ?? nativeReportValue('workerId'),
    );
    const worker = data.workers?.find((row) => String(row.id) === workerId);
    return [
      project
        ? [project.name, project.project_number].filter(Boolean).join(' · ')
        : visibleReportProjectName(projectId),
      String(worker?.name ?? (workerId === String(data.user.id) ? data.user.name : '')),
      surface === 'generate' ? [periodFrom, periodTo].filter(Boolean).join(' → ') : createDate,
    ]
      .filter(Boolean)
      .join(' · ');
  });
  let periodContentMode = $state<
    'hours_only' | 'hours_activity' | 'hours_activity_selected_technical'
  >(
    ['hours_only', 'hours_activity', 'hours_activity_selected_technical'].includes(
      nativeReportValue('contentMode'),
    )
      ? (nativeReportValue('contentMode') as
          | 'hours_only'
          | 'hours_activity'
          | 'hours_activity_selected_technical')
      : 'hours_activity',
  );
  let selectedTechnicalReportIds = $state<string[]>(
    Array.isArray(nativeReportValues.technicalReportIds)
      ? nativeReportValues.technicalReportIds.filter(
          (value): value is string => typeof value === 'string',
        )
      : [],
  );
  let registerStateHydrated = $state(false);
  const registerStateKey = (): string => `ja-operational-register:reports:${data.user.id}`;

  onMount(() => {
    const saved = readOperationalRegisterState<{
      search?: string;
      order?: OperationalOrder;
      dailyPage?: number;
      technicalPage?: number;
    }>(registerStateKey());
    if (typeof saved?.search === 'string') search = saved.search;
    if (saved?.order && ['newest', 'oldest', 'name', 'status'].includes(saved.order)) {
      order = saved.order;
    }
    if (typeof saved?.dailyPage === 'number') dailyPage = saved.dailyPage;
    if (typeof saved?.technicalPage === 'number') technicalPage = saved.technicalPage;
    registerStateHydrated = true;
    if (nativeReportSurface && nativeReportForm?.fieldErrors)
      void tick().then(() => {
        const form = document.querySelector<HTMLFormElement>('[data-report-entry-surface]');
        if (!form) return;
        reportFormFieldErrors(form, visibleReportFieldErrors(nativeReportForm.fieldErrors));
        document
          .querySelector<HTMLElement>('[data-operational-form-error]')
          ?.focus({ preventScroll: true });
      });
  });
  $effect(() => {
    if (registerStateHydrated)
      writeOperationalRegisterState(registerStateKey(), {
        search,
        order,
        dailyPage,
        technicalPage,
      });
  });

  const records = $derived(data.records ?? []);
  const periodReports = $derived(data.periodReports ?? []);
  const dailyReports = $derived(
    records.filter((row) => String(row.type ?? '').toLowerCase() !== 'technical'),
  );
  const technicalReports = $derived(
    records.filter((row) => String(row.type ?? '').toLowerCase() === 'technical'),
  );
  const selectablePeriodTechnicalReports = $derived(
    ((data.periodTechnicalReports as Row[] | undefined) ?? technicalReports).filter(
      (row) =>
        Boolean(periodProjectId) &&
        rowText(row, 'project_id') === periodProjectId &&
        (!periodFrom || rowText(row, 'date') >= periodFrom) &&
        (!periodTo || rowText(row, 'date') <= periodTo) &&
        ['approved', 'locked'].includes(rowText(row, 'approval_state').trim().toLowerCase()),
    ),
  );
  const reportGuidance = $derived(
    reportGuidanceFor(reportLocale, String(data.user.role ?? ''), data.user.workforceProfile),
  );
  const workerOptions = $derived(tabWorkerOptions(activeTab, projectFilter));
  const clientOptions = $derived(
    [
      ...new Set(
        [...records, ...periodReports]
          .map((row) => rowText(row, 'client_name'))
          .filter(Boolean)
          .concat(data.reportWindow?.clientOptions ?? []),
      ),
    ].sort(),
  );
  const activeFieldTab = $derived(activeTab === 'technical' ? 'technical' : 'daily');
  const customerPeriodReports = $derived(
    periodReports.filter((report) => String(report.audience ?? '').toLowerCase() === 'customer'),
  );
  const signoffScopeRows = $derived(
    customerPeriodReports
      .filter(
        (report) =>
          (!projectFilter || rowText(report, 'project_id') === projectFilter) &&
          (!clientFilter || rowText(report, 'client_name') === clientFilter) &&
          (!fromFilter || rowText(report, 'period_end') >= fromFilter) &&
          (!toFilter || rowText(report, 'period_start') <= toFilter),
      )
      .map((report) => ({ ...report, browser_status: signoffState(report) })),
  );
  const generatedScopeRows = $derived(
    periodReports
      .filter(
        (report) =>
          (!projectFilter || rowText(report, 'project_id') === projectFilter) &&
          (!clientFilter || rowText(report, 'client_name') === clientFilter) &&
          (!fromFilter || rowText(report, 'period_end') >= fromFilter) &&
          (!toFilter || rowText(report, 'period_start') <= toFilter),
      )
      .map((report) => ({ ...report, browser_status: String(report.state ?? '') })),
  );
  const signoffRows = $derived.by(() =>
    operationalSort(
      signoffScopeRows.filter(
        (report) =>
          operationalStatusMatches(report.browser_status, statusFilter, [
            'needs_report',
            'ready_for_signature',
          ]) &&
          operationalMatches(report, search, [
            'project_number',
            'project_name',
            'client_name',
            'report_type',
            'period_start',
            'period_end',
            'browser_status',
          ]),
      ),
      order,
      ['period_start', 'period_end'],
      ['project_number', 'project_name', 'client_name', 'report_type'],
      ['browser_status'],
    ),
  );
  const generatedRows = $derived.by(() =>
    workerFilter
      ? []
      : operationalSort(
          generatedScopeRows.filter(
            (report) =>
              operationalStatusMatches(report.browser_status, statusFilter, [
                'draft',
                'queued',
                'running',
                'review',
                'failed',
              ]) &&
              operationalMatches(report, search, [
                'project_number',
                'project_name',
                'client_name',
                'report_type',
                'audience',
                'period_start',
                'period_end',
                'browser_status',
              ]),
          ),
          order,
          ['period_start', 'period_end'],
          ['project_number', 'project_name', 'client_name', 'report_type'],
          ['browser_status'],
        ),
  );
  const canGeneratePeriodReports = $derived(
    !isAuditor && ['owner_admin', 'finance_admin'].includes(String(data.user.role ?? '')),
  );
  let signoffDeepLinkOpened = false;
  $effect(() => {
    if (signoffDeepLinkOpened || !signoffDeepLink || !canGeneratePeriodReports) return;
    signoffDeepLinkOpened = true;
    if (!surface) surface = 'generate';
  });
  const generatedStatusOptions = $derived(
    canGeneratePeriodReports
      ? [...new Set(periodReports.map((report) => rowText(report, 'state')).filter(Boolean))].sort()
      : [],
  );
  function reportStatusOptions(tab: ReportTab): string[] {
    return [
      ...new Set(
        tab === 'signoff'
          ? ['needs_report', 'ready_for_signature', 'signed', 'invalid', ...generatedStatusOptions]
          : [
              'attention',
              'draft',
              'submitted',
              'approved',
              'needs_changes',
              ...generatedStatusOptions,
            ],
      ),
    ];
  }
  const statusOptions = $derived(reportStatusOptions(activeTab));
  // "Needs attention" counts daily AND technical reports, and opens the list that has them
  // (a waiting technical report used to show 0 from the daily tab).
  function pendingFieldReports(tab: 'daily' | 'technical'): number {
    return (
      data.reportWindow?.[tab]?.pending ??
      (tab === 'technical' ? technicalReports : dailyReports).filter((row) =>
        ['draft', 'submitted', 'needs_changes'].includes(String(row.approval_state)),
      ).length
    );
  }
  const pendingDailyCount = $derived(pendingFieldReports('daily'));
  const pendingTechnicalCount = $derived(pendingFieldReports('technical'));
  const pendingReportCount = $derived(pendingDailyCount + pendingTechnicalCount);
  const attentionTab = $derived<'daily' | 'technical'>(
    (activeFieldTab === 'technical' ? pendingTechnicalCount : pendingDailyCount) > 0 ||
      pendingReportCount === 0
      ? activeFieldTab
      : activeFieldTab === 'technical'
        ? 'daily'
        : 'technical',
  );
  const readySignoffCount = $derived(
    signoffScopeRows.filter((report) => signoffState(report) === 'ready_for_signature').length,
  );
  const controlledBrowserResetKey = $derived(
    JSON.stringify([
      search,
      projectFilter,
      workerFilter,
      clientFilter,
      fromFilter,
      toFilter,
      statusFilter,
      order,
    ]),
  );
  useViewPreferences({
    scope: 'report',
    user: () => `${data.user.id}:${data.user.role}`,
    url: () => $page.url,
    defaults: {
      view: 'daily',
      search: '',
      projectFilter: '',
      workerFilter: '',
      clientFilter: '',
      fromFilter: '',
      toFilter: '',
      statusFilter: '',
      order: 'newest',
      dailyPage: 1,
      technicalPage: 1,
    },
    query: {
      view: 'view',
      search: 'q',
      projectFilter: 'project',
      workerFilter: 'worker',
      clientFilter: 'client',
      fromFilter: 'from',
      toFilter: 'to',
      statusFilter: 'status',
      order: 'order',
    },
    get: () => ({
      view: activeTab,
      search,
      projectFilter,
      workerFilter,
      clientFilter,
      fromFilter,
      toFilter,
      statusFilter,
      order,
      dailyPage,
      technicalPage,
    }),
    set: (saved) => {
      if (!nativeReportSurface)
        tabOverride = { url: $page.url.href, tab: resolveReportTab(saved.view) };
      search = saved.search;
      projectFilter = saved.projectFilter;
      workerFilter = saved.workerFilter;
      clientFilter = saved.clientFilter;
      fromFilter = saved.fromFilter;
      toFilter = saved.toFilter;
      statusFilter = saved.statusFilter;
      order = saved.order as OperationalOrder;
      dailyPage = saved.dailyPage;
      technicalPage = saved.technicalPage;
    },
    validate: (saved) => {
      const selectedProject = normalizeVisibleProjectSelection(
        saved.projectFilter,
        projectVisibility(availableProjects, true).projectIds,
      );
      const tab = resolveReportTab(saved.view);
      return {
        ...saved,
        projectFilter: selectedProject,
        workerFilter:
          tab === 'signoff'
            ? ''
            : availableWorkerSelection(
                saved.workerFilter,
                tabWorkerOptions(tab, selectedProject),
              ),
        order: ['newest', 'oldest', 'name', 'status'].includes(saved.order)
          ? saved.order
          : 'newest',
        statusFilter: reportStatusOptions(tab).includes(saved.statusFilter)
          ? saved.statusFilter
          : '',
      };
    },
  });
  $effect(() => {
    if (activeTab === 'signoff' && workerFilter) workerFilter = '';
  });
  const reportFilters = $derived({
    search,
    project: projectFilter,
    worker: workerFilter,
    client: clientFilter,
    from: fromFilter,
    to: toFilter,
    status: statusFilter,
    order: (['newest', 'oldest', 'name', 'status'].includes(order) ? order : 'newest') as OperationalOrder,
  });
  const filteredDailyReports = $derived(filterFieldReports(dailyReports, reportFilters));
  const filteredTechnicalReports = $derived(filterFieldReports(technicalReports, reportFilters));
  // Server window (scale): the shipped rows match `reportWindow.key`. When the
  // viewer's filters change and the window is not complete, ask the server again.
  const reportWindow = $derived(data.reportWindow);
  const currentReportWindowKey = $derived(reportWindowKey(reportFilters));
  $effect(() => {
    const windowData = reportWindow;
    const key = currentReportWindowKey;
    if (!windowData || windowData.key === key || reportWindowComplete(windowData)) return;
    const timer = setTimeout(() => {
      // useViewPreferences keeps the filters in the address bar (shallow).
      void goto(new URL(window.location.href), {
        replaceState: true,
        keepFocus: true,
        noScroll: true,
      });
    }, 350);
    return () => clearTimeout(timer);
  });
  function reportTabWindow(tab: 'daily' | 'technical') {
    return reportWindow && reportWindow.key === currentReportWindowKey ? reportWindow[tab] : null;
  }
  async function showMoreReports(): Promise<void> {
    const url = new URL(window.location.href);
    url.searchParams.set(
      'limit',
      String((reportWindow?.limit ?? REPORT_WINDOW_STEP) + REPORT_WINDOW_STEP),
    );
    await goto(url, { replaceState: true, keepFocus: true, noScroll: true });
  }
  function tabWorkerOptions(tab: ReportTab, projectId: string): Array<[string, string]> {
    const local = recordWorkerOptions(
      tab === 'technical' ? technicalReports : dailyReports,
      projectId,
      ['author_name', 'created_by_name'],
    );
    if (!reportWindow || tab === 'signoff') return withDisplayNames(local);
    let windowProject = '';
    try {
      windowProject = String((JSON.parse(reportWindow.key) as unknown[])[1] ?? '');
    } catch {
      windowProject = '';
    }
    if (windowProject !== projectId) return local;
    const merged = new SvelteMap<string, string>(reportWindow[tab].workers);
    for (const [id, name] of local) if (!merged.has(id)) merged.set(id, name);
    return withDisplayNames([...merged]);
  }
  /** Worker filter options show the person's name, never the login. */
  function withDisplayNames(options: Array<[string, string]>): Array<[string, string]> {
    return options
      .map(([id, name]): [string, string] => [id, personDisplayName(name) || name])
      .sort((a, b) => a[1].localeCompare(b[1]));
  }
  const pagedDailyReports = $derived(operationalPage(filteredDailyReports, dailyPage));
  const pagedTechnicalReports = $derived(operationalPage(filteredTechnicalReports, technicalPage));
  const activeTabResultCount = $derived(
    activeTab === 'signoff'
      ? signoffRows.length
      : activeTab === 'technical'
        ? (reportTabWindow('technical')?.total ?? filteredTechnicalReports.length)
        : (reportTabWindow('daily')?.total ?? filteredDailyReports.length),
  );
  const reportTabCounts = $derived({
    daily: reportTabWindow('daily')?.total ?? filteredDailyReports.length,
    technical: reportTabWindow('technical')?.total ?? filteredTechnicalReports.length,
    signoff: signoffRows.length,
  });
  const visibleResultCount = $derived(
    activeTabResultCount + (canGeneratePeriodReports ? generatedRows.length : 0),
  );
  const activeFilterItems = $derived(
    [
      search
        ? {
            removeHref: registerHref({ q: '' }),
            label: translate('Search register'),
            value: search,
          }
        : null,
      projectFilter
        ? {
            removeHref: registerHref({ project: '' }),
            label: translate('Project'),
            value: visibleReportProjectName(projectFilter) || translate('Unavailable'),
          }
        : null,
      statusFilter
        ? {
            removeHref: registerHref({ status: '' }),
            label: translate('Status'),
            value: reportFilterStatusLabel(statusFilter),
          }
        : null,
      workerFilter
        ? {
            removeHref: registerHref({ worker: '' }),
            label: translate('Worker'),
            value:
              workerOptions.find(([id]) => id === workerFilter)?.[1] ||
              String(data.workers?.find((row) => String(row.id) === workerFilter)?.name ?? '') ||
              translate('Unavailable'),
          }
        : null,
      clientFilter
        ? {
            removeHref: registerHref({ client: '' }),
            label: translate('Client'),
            value: clientFilter,
          }
        : null,
      fromFilter
        ? { removeHref: registerHref({ from: '' }), label: translate('From'), value: fromFilter }
        : null,
      toFilter
        ? { removeHref: registerHref({ to: '' }), label: translate('To'), value: toFilter }
        : null,
      order !== 'newest'
        ? {
            onremove: () => {
              order = 'newest';
            },
            label: translate('Sort by'),
            value: reportOrderLabel(order),
          }
        : null,
    ].filter((item) => item !== null),
  );

  function rowText(row: Row, key: string): string {
    const value = row[key];
    return value === null || value === undefined ? '' : String(value);
  }

  function reportTypeLabel(row: Row): string {
    return String(row.type ?? '').toLowerCase() === 'technical'
      ? translate('Technical / PLC')
      : translate('Daily');
  }

  function reportStatus(row: Row): string {
    const value = controlledValue('status', row.approval_state);
    return value || translate(String(row.approval_state ?? 'Draft'));
  }

  // The register aliases technical_report.author_id as worker_id.
  function ownReport(row: Row): boolean {
    return rowText(row, 'worker_id') === String(data.user.id);
  }
  function canSubmitReport(row: Row): boolean {
    // The register aliases technical_report.author_id as worker_id. Creating
    // a report for another worker does not grant the creator submission rights.
    return (
      !isAuditor &&
      ['draft', 'needs_changes'].includes(rowText(row, 'approval_state')) &&
      (data.user.role === 'owner_admin' || rowText(row, 'worker_id') === data.user.id)
    );
  }

  function signoffState(report: Row): SignoffState {
    switch (String(report.conformity_state ?? '').toLowerCase()) {
      case 'signed':
        return 'signed';
      case 'ready_for_signature':
        return 'ready_for_signature';
      case 'invalid':
      case 'superseded':
        return 'invalid';
      default:
        return 'needs_report';
    }
  }

  function signoffLabel(state: SignoffState): string {
    switch (state) {
      case 'ready_for_signature':
        return translate('Ready for signature');
      case 'signed':
        return translate('Signed');
      case 'invalid':
        return translate('Invalid / superseded');
      default:
        return translate('Needs report');
    }
  }

  function reportFilterStatusLabel(value: string): string {
    if (['needs_report', 'ready_for_signature', 'signed', 'invalid'].includes(value))
      return signoffLabel(value as SignoffState);
    if (value === 'attention') return translate('Needs attention');
    return (
      controlledValue('status', value) ||
      controlledValue('artifactState', value) ||
      translate(value)
    );
  }

  function reportOrderLabel(value: OperationalOrder): string {
    if (value === 'oldest') return translate('Oldest first');
    if (value === 'name') return translate('Name');
    if (value === 'status') return translate('Status');
    if (value === 'priority') return translate('Needs attention first');
    return translate('Newest first');
  }

  function signoffVariant(state: SignoffState): 'success' | 'warning' | 'danger' | 'info' {
    switch (state) {
      case 'signed':
        return 'success';
      case 'ready_for_signature':
        return 'info';
      case 'invalid':
        return 'danger';
      default:
        return 'warning';
    }
  }

  function signoffSymbol(state: SignoffState): string {
    switch (state) {
      case 'signed':
        return '✓';
      case 'ready_for_signature':
        return '!';
      case 'invalid':
        return '×';
      default:
        return '•';
    }
  }

  // A period row can exist before the renderer has produced a canonical,
  // immutable snapshot (for example, a freshly closed draft).  The detail
  // route intentionally rejects those rows instead of rendering unverified
  // data, so never expose a navigable link until the same binding required by
  // the detail/approval contract is present.
  function hasPeriodSnapshot(report: Row): boolean {
    const version = Number(report.snapshot_version);
    const hash = String(report.snapshot_sha256 ?? '').trim();
    return Number.isSafeInteger(version) && version > 0 && /^[a-f0-9]{64}$/u.test(hash);
  }

  function hasReadyPeriodPdf(report: Row): boolean {
    const state = String(report.state ?? '')
      .trim()
      .toLowerCase();
    const storageKey = String(report.pdf_storage_key ?? '').trim();
    const sha256 = String(report.pdf_sha256 ?? '').trim();
    const byteLength = Number(report.pdf_byte_length);
    return (
      ['review', 'approved', 'final'].includes(state) &&
      storageKey.length > 0 &&
      /^[a-f0-9]{64}$/u.test(sha256) &&
      Number.isSafeInteger(byteLength) &&
      byteLength > 0
    );
  }

  function setTab(tab: ReportTab): void {
    if (!reportStatusOptions(tab).includes(statusFilter)) statusFilter = '';
    workerFilter =
      tab === 'signoff'
        ? ''
        : availableWorkerSelection(
            workerFilter,
            tabWorkerOptions(tab, projectFilter),
          );
    dailyPage = 1;
    technicalPage = 1;
    tabOverride = { url: $page.url.href, tab };
    surface = null;
  }

  function clearReportFilters(): void {
    search = '';
    projectFilter = '';
    workerFilter = '';
    clientFilter = '';
    fromFilter = '';
    toFilter = '';
    statusFilter = '';
    order = 'newest';
    dailyPage = 1;
    technicalPage = 1;
    writeOperationalRegisterState(registerStateKey(), {
      search: '',
      order: 'newest',
      dailyPage: 1,
      technicalPage: 1,
    });
  }

  function handleTabKey(event: KeyboardEvent, current: ReportTab): void {
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      return;
    }

    const currentIndex = visibleTabs.findIndex((tab) => tab.id === current);
    let nextIndex = currentIndex;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = visibleTabs.length - 1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % visibleTabs.length;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + visibleTabs.length) % visibleTabs.length;
    }

    event.preventDefault();
    const nextTab = visibleTabs[nextIndex]?.id;
    if (!nextTab) return;
    setTab(nextTab);
    document.getElementById(`report-tab-${nextTab}`)?.focus();
  }

  useAssistantSurfaceRequest({
    url: () => $page.url,
    surfaces: ['report-daily', 'report-technical', 'report-generate'],
    activate: (request) => {
      if (isAuditor || nativeRecoveryActive) return;
      const next =
        request === 'report-daily'
          ? 'daily'
          : request === 'report-technical'
            ? 'technical'
            : 'generate';
      if (surface === next || (next === 'generate' && !canGeneratePeriodReports)) return;
      if (next === 'generate') openGenerator();
      else openCreate(next);
    },
    deactivate: (request) => {
      const previous =
        request === 'report-daily'
          ? 'daily'
          : request === 'report-technical'
            ? 'technical'
            : 'generate';
      if (surface === previous && !nativeRecoveryActive) closeSurface();
    },
  });

  function openCreate(type: 'daily' | 'technical'): void {
    nativeRecoveryActive = false;
    surfaceError = '';
    surfaceProblem = null;
    const requestedDate = $page.url.searchParams.get('date')?.trim() ?? '';
    createDate = /^\d{4}-\d{2}-\d{2}$/u.test(requestedDate) ? requestedDate : localToday();
    // One project available (typical for a PM or a worker): start on it.
    createProject =
      projectFilter || (availableProjects.length === 1 ? String(availableProjects[0]!.id) : '');
    createWorker = '';
    if (fieldWorker) prepareQuickReport(type);
    surface = type;
  }

  /* ---------------- Worker quick report (daily) ---------------- */
  // Field workers get a one-minute report: prefilled project/date/hours, one
  // required text, optional dictation and photos, and one "Submit" action.
  const fieldWorker = $derived(
    !isAuditor &&
      !['owner_admin', 'project_manager', 'finance_admin', 'auditor_read_only'].includes(
        String(data.user.role),
      ),
  );
  const q = (key: ReportQuickCopyKey, params?: Record<string, string | number>) =>
    reportQuickText(reportLocale, key, params);
  const prefill = $derived(data.reportPrefill ?? { recentTime: [], lastDaily: null });
  let quickText = $state('');
  let quickOpenItems = $state('');
  let quickPlan = $state('');
  let quickSite = $state('');
  let quickCarried = $state(false);
  let quickRestored = $state(false);
  let quickDateEdit = $state(false);
  let quickPhotos = $state<File[]>([]);
  let quickBusy = $state('');
  let quickWantSend = true;
  let techSafety = $state(restoredReportValue('safetyRelated') === 'on');
  let quickReady = false;
  const quickSummary = $derived(
    (quickText.trim().split(/\r?\n/u)[0] ?? '').trim().slice(0, 200),
  );
  const quickHours = $derived(
    prefill.recentTime
      .filter((row) => row.projectId === createProject && row.workDate === createDate)
      .reduce((sum, row) => sum + Number(row.minutes ?? 0), 0),
  );
  const yesterdayPlan = $derived(
    prefill.lastDaily &&
      prefill.lastDaily.projectId === createProject &&
      prefill.lastDaily.workDate < createDate
      ? prefill.lastDaily.nextDayPlan.trim()
      : '',
  );
  const quickDraftKey = () => `ja.report.quickDraft.${String(data.user.id)}`;
  const quickProjectKey = () => `ja.report.lastProject.${String(data.user.id)}`;
  function readJson(key: string): Record<string, unknown> | null {
    try {
      const value = JSON.parse(localStorage.getItem(key) ?? 'null') as unknown;
      return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  function prepareQuickReport(type: 'daily' | 'technical'): void {
    quickReady = false;
    const visible = (id: unknown) =>
      typeof id === 'string' && availableProjects.some((project) => String(project.id) === id)
        ? id
        : '';
    const loggedToday = [...prefill.recentTime]
      .filter((row) => row.workDate === createDate)
      .sort((a, b) => b.minutes - a.minutes)[0]?.projectId;
    let remembered = '';
    try {
      remembered = localStorage.getItem(quickProjectKey()) ?? '';
    } catch {
      remembered = '';
    }
    createProject =
      visible(projectFilter) ||
      visible(loggedToday) ||
      visible(prefill.lastDaily?.projectId) ||
      visible(remembered) ||
      (availableProjects.length === 1 ? String(availableProjects[0]!.id) : '');
    quickDateEdit = false;
    quickPhotos = [];
    quickBusy = '';
    if (type !== 'daily') return;
    const last = prefill.lastDaily;
    const carry = Boolean(last && last.projectId === createProject && last.workDate < createDate);
    quickSite = carry ? last!.siteShift : '';
    quickOpenItems = carry ? last!.openItems : '';
    quickCarried = carry && Boolean(last!.openItems.trim());
    quickPlan = '';
    quickText = '';
    quickRestored = false;
    const saved = readJson(quickDraftKey());
    // T57 (worker-21): a draft typed for another day (e.g. yesterday) is restored on
    // that day instead of being dropped because the sheet reopened on today.
    if (
      saved &&
      !$page.url.searchParams.get('date') &&
      saved.date !== createDate &&
      typeof saved.date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/u.test(saved.date) &&
      typeof saved.text === 'string' &&
      (saved.text.trim() || String(saved.openItems ?? '').trim() || String(saved.plan ?? '').trim())
    ) {
      createDate = saved.date;
      quickDateEdit = true;
    }
    if (saved && saved.date === createDate && typeof saved.text === 'string') {
      if (visible(saved.project)) createProject = String(saved.project);
      quickText = saved.text;
      if (typeof saved.openItems === 'string') quickOpenItems = saved.openItems;
      if (typeof saved.plan === 'string') quickPlan = saved.plan;
      if (typeof saved.site === 'string') quickSite = saved.site;
      quickRestored = Boolean(saved.text || saved.openItems || saved.plan);
    }
    quickReady = true;
  }
  /** T57: the sheet says "today" only for today's report; another day is named. */
  const quickForToday = $derived(!createDate || createDate === localToday());
  const quickDateLabel = $derived(
    createDate && /^\d{4}-\d{2}-\d{2}$/u.test(createDate)
      ? new Intl.DateTimeFormat(reportLocale === 'es' ? 'es-ES' : reportLocale === 'pt' ? 'pt-BR' : 'en-GB', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          timeZone: 'UTC',
        }).format(new Date(`${createDate}T12:00:00Z`))
      : '',
  );
  // Drafts autosave on this device while typing (cleared after a successful save).
  $effect(() => {
    const snapshot = {
      date: createDate,
      project: createProject,
      text: quickText,
      openItems: quickOpenItems,
      plan: quickPlan,
      site: quickSite,
    };
    if (!fieldWorker || surface !== 'daily' || !quickReady) return;
    try {
      localStorage.setItem(quickDraftKey(), JSON.stringify(snapshot));
    } catch {
      /* Device storage is only a convenience. */
    }
  });
  function addDictation(text: string): void {
    quickText = quickText.trim() ? `${quickText.trim()} ${text}` : text;
  }
  function useYesterdayPlan(): void {
    quickText = quickText.trim() ? `${quickText.trim()}\n${yesterdayPlan}` : yesterdayPlan;
  }
  async function postAction(action: string, body: FormData): Promise<boolean> {
    const response = await fetch(action, {
      method: 'POST',
      body,
      headers: { 'x-sveltekit-action': 'true', accept: 'application/json' },
      credentials: 'same-origin',
    });
    const result = deserialize(await response.text());
    // Show the final outcome ("submitted") instead of the intermediate draft save.
    if (result.type === 'success') await applyAction(result);
    return result.type === 'success';
  }
  async function finishQuickReport(
    type: 'daily' | 'technical',
    result: Record<string, unknown>,
  ): Promise<void> {
    const id = typeof result.reportId === 'string' ? result.reportId : '';
    const version = Number(result.reportVersion ?? 1);
    let submitted = result.submitted === true;
    let notice = '';
    try {
      localStorage.setItem(quickProjectKey(), createProject);
      if (type === 'daily') localStorage.removeItem(quickDraftKey());
    } catch {
      /* Remembering is only a convenience. */
    }
    if (id && quickPhotos.length) {
      const failedPhotos: Array<{ name: string; reason: string }> = [];
      for (const [index, file] of quickPhotos.entries()) {
        quickBusy = q('uploading', { n: index + 1, total: quickPhotos.length });
        const body = new FormData();
        body.set('file', file);
        body.set('attachmentKind', type === 'daily' ? 'daily_attachment' : 'technical_attachment');
        body.set('version', String(version));
        const response = await fetch(
          `${base}/app/api/reports/${encodeURIComponent(id)}/attachments`,
          { method: 'POST', body, credentials: 'same-origin', headers: { accept: 'application/json' } },
        ).catch(() => null);
        if (!response?.ok) {
          // Name the photo and say why (e.g. the same file is already a receipt).
          const problem = response
            ? ((await response.json().catch(() => null)) as { messageKey?: unknown } | null)
            : null;
          const key = typeof problem?.messageKey === 'string' ? problem.messageKey : '';
          const reason = key ? portalText(reportLocale, key) : '';
          failedPhotos.push({ name: file.name, reason: reason && reason !== key ? reason : '' });
        }
      }
      if (failedPhotos.length) {
        const reasons = [...new Set(failedPhotos.map((photo) => photo.reason).filter(Boolean))];
        notice = reasons.length
          ? q('photoFailedNamed', {
              names: failedPhotos.map((photo) => `“${photo.name}”`).join(', '),
              reason: reasons.join(' '),
            })
          : q('photoFailed');
      }
      if (quickWantSend && !notice) {
        quickBusy = q('sending');
        const body = new FormData();
        body.set('type', type);
        body.set('id', id);
        body.set('version', String(version));
        submitted = await postAction(registerActionHref('submitReport', type), body).catch(
          () => false,
        );
      }
    }
    if (!notice && quickWantSend && !submitted) notice = q('sendFailed');
    quickBusy = '';
    quickPhotos = [];
    quickReady = false;
    savedReportNotice = notice || (submitted ? q('sent') : q('draftSaved'));
    closeSurface();
    await invalidateAll();
  }
  /** '2026-11-23' -> '23 nov 2026' in the page language (the date itself, no timezone shift). */
  function reportDayText(value: string): string {
    return /^\d{4}-\d{2}-\d{2}$/u.test(value)
      ? formatPortalDate(`${value}T00:00:00Z`, reportLocale, { timeZone: 'UTC' })
      : value;
  }
  const myReports = $derived(
    [...records]
      .sort((a, b) => {
        const rank = (row: Row) => (row.approval_state === 'needs_changes' ? 0 : row.approval_state === 'draft' ? 1 : 2);
        return rank(a) - rank(b) || rowText(b, 'date').localeCompare(rowText(a, 'date'));
      })
      .slice(0, 8),
  );
  onMount(() => {
    const action = $page.url.searchParams.get('action');
    if (!isAuditor && (action === 'daily' || action === 'technical') && !nativeReportSurface)
      openCreate(action);
  });

  function openGenerator(): void {
    nativeRecoveryActive = false;
    surfaceError = '';
    surfaceProblem = null;
    if (canGeneratePeriodReports) surface = 'generate';
  }

  function closeSurface(): void {
    nativeRecoveryActive = false;
    surface = null;
    surfaceProblem = null;
  }

  async function handleOfflineDraft(
    event: SubmitEvent,
    entityType: 'daily_report' | 'technical_report',
  ): Promise<void> {
    const form = event.currentTarget as HTMLFormElement;
    const result = await saveOfflineDraft(event, entityType);
    if (!form.isConnected) return;
    if (result.saved) {
      closeSurface();
      return;
    }
    if (!result.error) return;
    surfaceProblem = null;
    surfaceError = translate(result.error);
    await tick();
    const notice = form
      .closest('[data-ui="responsive-sheet"]')
      ?.querySelector<HTMLElement>('[data-operational-form-error]');
    notice?.focus({ preventScroll: true });
    notice?.scrollIntoView({ block: 'start' });
  }

  function clearTechnicalReportSelection(): void {
    selectedTechnicalReportIds = [];
  }

  function registerHref(overrides: Record<string, string>): string {
    const params = new URLSearchParams();
    if ($page.url.searchParams.get('includeArchived') === '1') params.set('includeArchived', '1');
    const view = overrides.view ?? activeTab;
    const project = overrides.project ?? projectFilter;
    const status = overrides.status ?? statusFilter;
    const worker = overrides.worker ?? workerFilter;
    const client = overrides.client ?? clientFilter;
    const from = overrides.from ?? fromFilter;
    const to = overrides.to ?? toFilter;
    const queryText = overrides.q ?? search;
    if (view) params.set('view', view);
    if (project) params.set('project', project);
    if (status) params.set('status', status);
    if (worker) params.set('worker', worker);
    if (client) params.set('client', client);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    params.set('q', queryText);
    params.set('order', overrides.order ?? order);
    if ($page.url.searchParams.has('lang')) params.set('lang', $page.url.searchParams.get('lang')!);
    return `${base}/app/reports?${params.toString()}`;
  }

  function reportDetailHref(id: string | number): string {
    const returnTo = `${registerHref({ view: activeTab })}#report-panel-${activeTab}`;
    return `${base}/app/reports/${encodeURIComponent(String(id))}?returnTo=${encodeURIComponent(returnTo)}`;
  }

  function periodReviewHref(): string {
    const params = new URLSearchParams({ lang: locale });
    if (projectFilter) params.set('project', projectFilter);
    if (fromFilter) params.set('from', fromFilter);
    if (toFilter) params.set('to', toFilter);
    return `${base}/app/reports/review?${params}`;
  }

  function registerActionHref(
    action:
      | 'submitReport'
      | 'createDailyReport'
      | 'createTechnicalReport'
      | 'generatePeriodReports',
    view: ReportTab = activeTab,
  ): string {
    return `${registerHref({ view })}&/${action}`;
  }
</script>

<section class="report-page" data-report-page>
  {#if ['owner_admin', 'finance_admin', 'project_manager'].includes(String(data.user.role))}
    <p>
      <a class="secondary-button" href={periodReviewHref()}
        >{translate('Period review and customer follow-up')}</a
      >
    </p>
  {/if}
  {#if fieldWorker}
    <header class="quick-head">
      <p>{q('pageIntro')}</p>
    </header>
    {#if savedReportNotice}<p class="action-message success quick-notice" role="status" data-report-notice>
        {savedReportNotice}
      </p>{/if}
    <div class="quick-actions">
      <button
        type="button"
        class="quick-primary"
        data-report-quick-daily
        onclick={() => openCreate('daily')}>{q('writeToday')}</button
      >
      <button
        type="button"
        class="quick-secondary"
        data-report-quick-technical
        onclick={() => openCreate('technical')}>{q('writeTechnical')}</button
      >
    </div>
    <section class="quick-list" aria-labelledby="quick-list-title">
      <h3 id="quick-list-title">{q('myReports')}</h3>
      {#if myReports.length === 0}
        <p class="quick-empty">{q('noReports')}</p>
      {:else}
        <ul>
          {#each myReports as row (String(row.type) + String(row.id))}
            <li class="quick-row" data-status={rowText(row, 'approval_state')}>
              <a class="quick-row-link" href={reportDetailHref(String(row.id))}>
                <strong>{reportDayText(rowText(row, 'date'))} · {reportTypeLabel(row)}</strong>
                <span
                  >{rowText(row, 'project_number')} · {rowText(row, 'title') ||
                    translate('Daily field report')}</span
                >
              </a>
              <span class="quick-row-side">
                <StatusBadge
                  variant={row.approval_state === 'approved'
                    ? 'success'
                    : row.approval_state === 'needs_changes'
                      ? 'danger'
                      : row.approval_state === 'submitted'
                        ? 'info'
                        : 'neutral'}
                  text={reportStatus(row)}
                />
                {#if row.approval_state === 'needs_changes'}
                  <a class="quick-fix" href={reportDetailHref(String(row.id))}>{q('openToFix')}</a>
                {:else if canSubmitReport(row)}
                  <form method="POST" action={registerActionHref('submitReport')} use:enhance>
                    <input type="hidden" name="type" value={row.type} />
                    <input type="hidden" name="id" value={row.id} />
                    <input type="hidden" name="version" value={row.version} />
                    <button type="submit" class="quick-send">{q('send')}</button>
                  </form>
                {/if}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {:else}
  <header class="report-page-context">
    <div>
      <p class="report-page-eyebrow">{translate('Operations / reports')}</p>
      <h2>{translate('Reports')}</h2>
      <p>
        {translate(
          'Capture field activity, technical changes and customer confirmation in one register.',
        )}
      </p>
    </div>
    <span class="report-page-count" aria-label={translate('Report count')}
      >{reportWindow
        ? reportWindow.daily.total + reportWindow.technical.total
        : records.length}</span
    >
  </header>
  <ProjectContextNav
    project={availableProjects.find((project) => String(project.id) === projectFilter)}
    current="reports"
    {locale}
  />

  {#if savedReportNotice}<p class="action-message success" role="status">
      {savedReportNotice}
    </p>{/if}

  <aside class="report-audience-guidance" aria-label={reportGuidance.title}>
    <strong>{reportGuidance.title}</strong>
    <span>{reportGuidance.operational}</span>
    <small>{reportGuidance.audiences}</small>
  </aside>

  {#if !isAuditor}
    <div
      class="report-primary-action-wrap report-primary-action-top"
      aria-label={translate('Create report')}
    >
      <button
        type="button"
        class="report-primary-action"
        data-report-primary-cta
        onclick={() => openCreate('daily')}>{translate('New daily report')}</button
      >
      <button
        type="button"
        class="report-primary-action report-primary-action-secondary"
        onclick={() => openCreate('technical')}>{translate('New technical report')}</button
      >
    </div>
  {/if}

  <div class="report-attention" aria-label={translate('Report attention summary')}>
    <a
      class="report-attention-card"
      href={`${registerHref({ view: attentionTab, status: 'attention' })}#report-panel-${attentionTab}`}
      data-report-attention
    >
      <span>{translate('Needs attention')}</span>
      <strong>{pendingReportCount}</strong>
      {#if pendingDailyCount && pendingTechnicalCount}
        <small
          >{workRound2Text(reportLocale, 'reportDailyTab')} {pendingDailyCount} · {workRound2Text(
            reportLocale,
            'reportTechnicalTab',
          )}
          {pendingTechnicalCount}</small
        >
      {/if}
      <small>{translate('Draft, submitted, or returned field reports')}</small>
    </a>
    <a
      class="report-attention-card"
      href={`${registerHref({ view: 'signoff', status: '' })}#report-panel-signoff`}
    >
      <span>{translate('Ready for signature')}</span>
      <strong>{readySignoffCount}</strong>
      <small>{translate('Customer confirmations awaiting signature')}</small>
    </a>
    <a
      class="report-attention-card"
      href={`${registerHref({ view: 'signoff', status: '' })}#report-panel-signoff`}
    >
      <span>{translate('Customer sign-off')}</span>
      <strong>{signoffScopeRows.length}</strong>
      <small>{translate('Period confirmations in scope')}</small>
    </a>
  </div>
  {/if}

  {#snippet registerBlock()}
  <div
    id="report-quick-links"
    class="report-tab-list"
    aria-label={workRound2Text(reportLocale, 'reportLinks')}
    role="tablist"
  >
    {#each visibleTabs as tab}
      <button
        id={`report-tab-${tab.id}`}
        type="button"
        role="tab"
        class:active={activeTab === tab.id}
        aria-selected={activeTab === tab.id}
        aria-controls={`report-panel-${tab.id}`}
        aria-label={`${
          tab.id === 'daily'
            ? workRound2Text(reportLocale, 'reportDailyTab')
            : tab.id === 'technical'
              ? workRound2Text(reportLocale, 'reportTechnicalTab')
              : workRound2Text(reportLocale, 'reportSignoffTab')
        }, ${reportTabCounts[tab.id]}`}
        tabindex={activeTab === tab.id ? 0 : -1}
        onclick={() => setTab(tab.id)}
        onkeydown={(event) => handleTabKey(event, tab.id)}
      >
        <span
          >{tab.id === 'daily'
            ? workRound2Text(reportLocale, 'reportDailyTab')
            : tab.id === 'technical'
              ? workRound2Text(reportLocale, 'reportTechnicalTab')
              : workRound2Text(reportLocale, 'reportSignoffTab')}</span
        >
        <small aria-hidden="true">{reportTabCounts[tab.id]}</small>
      </button>
    {/each}
  </div>

  <form
    class="report-register-filters"
    method="GET"
    action={`${base}/app/reports#report-panel-${activeTab}`}
    aria-label={translate('Filter reports')}
    onsubmit={validateRegisterDateRange}
  >
    {#if $page.url.searchParams.get('includeArchived') === '1'}
      <input type="hidden" name="includeArchived" value="1" />
    {/if}
    <input type="hidden" name="view" value={activeTab} />
    <label
      ><span>{translate('Search register')}</span><input
        name="q"
        bind:value={search}
        oninput={() => {
          dailyPage = 1;
          technicalPage = 1;
        }}
        type="search"
        placeholder={translate(fieldWorker ? 'Project or report' : 'Project, worker or report')}
      /></label
    >
    <label
      ><span>{translate('Project')}</span><select
        name="project"
        bind:value={projectFilter}
        onchange={() => {
          workerFilter = availableWorkerSelection(
            workerFilter,
            tabWorkerOptions(activeTab, projectFilter),
          );
          dailyPage = 1;
          technicalPage = 1;
        }}
        ><option value="">{translate('All projects')}</option
        >{#each availableProjects as project}<option value={String(project.id)}
            >{project.project_number} — {project.name}</option
          >{/each}</select
      ></label
    >
    {#if activeTab !== 'signoff' && ['owner_admin', 'project_manager', 'finance_admin'].includes(String(data.user.role))}
      <label
        ><span>{translate('Worker')}</span><select
          name="worker"
          bind:value={workerFilter}
          onchange={() => {
            dailyPage = 1;
            technicalPage = 1;
          }}
          ><option value="">{translate('All workers')}</option
          >{#each workerOptions as [id, label]}<option value={id}>{label}</option>{/each}</select
        ></label
      >
    {/if}
    <label
      ><span>{translate('Status')}</span><select
        name="status"
        bind:value={statusFilter}
        onchange={() => {
          dailyPage = 1;
          technicalPage = 1;
        }}
        ><option value="">{translate('All statuses')}</option>{#each statusOptions as item}<option
            value={item}>{reportFilterStatusLabel(item)}</option
          >{/each}</select
      ></label
    >
    <SectionCard
      title={translate('Filter reports')}
      collapsible
      expanded={Boolean(clientFilter || fromFilter || toFilter || order !== 'newest')}
      class="register-filter-disclosure"
    >
      <div class="secondary-filter-fields report-register-filters-secondary">
        {#if backOfficeReports}<label
            ><span>{translate('Client')}</span><select
              name="client"
              bind:value={clientFilter}
              onchange={() => {
                dailyPage = 1;
                technicalPage = 1;
              }}
              ><option value="">{translate('All clients')}</option
              >{#each clientOptions as client}<option value={client}>{client}</option>{/each}</select
            ></label
          >{/if}
        <label
          ><span>{translate('From')}</span><input
            name="from"
            type="date"
            bind:value={fromFilter}
            aria-invalid={registerDateRangeInvalid}
            aria-describedby={registerDateRangeInvalid ? 'report-register-date-error' : undefined}
            onchange={() => {
              dailyPage = 1;
              technicalPage = 1;
            }}
          /></label
        >
        <label
          ><span>{translate('To')}</span><input
            name="to"
            type="date"
            bind:value={toFilter}
            aria-invalid={registerDateRangeInvalid}
            aria-describedby={registerDateRangeInvalid ? 'report-register-date-error' : undefined}
            onchange={() => {
              dailyPage = 1;
              technicalPage = 1;
            }}
          /></label
        >

        <label>
          <span>{translate('Sort by')}</span>
          <select
            name="order"
            bind:value={order}
            onchange={() => {
              dailyPage = 1;
              technicalPage = 1;
            }}
          >
            <option value="newest">{translate('Newest first')}</option>
            <option value="oldest">{translate('Oldest first')}</option>
            <option value="name">{translate('Name')}</option>
            <option value="status">{translate('Status')}</option>
          </select>
        </label>
      </div>
    </SectionCard>
    {#if registerDateRangeInvalid}
      <p id="report-register-date-error" class="form-help" role="alert">
        {translate('Choose an end date on or after the start date.')}
      </p>
    {/if}
    <button type="submit" class="secondary-button">{translate('Apply filters')}</button>
    <DatePresets
      from={fromFilter}
      to={toFilter}
      href={(range) => `${registerHref(range)}#report-panel-${activeTab}`}
      {translate}
    />
    <FilterSummary
      items={activeFilterItems}
      resultCount={visibleResultCount}
      clearHref={`${base}/app/reports?view=${activeTab}&q=&reset=1#report-panel-${activeTab}`}
      onclear={clearReportFilters}
      {translate}
    />
  </form>

  {#if activeTab === 'daily'}
    <div
      id="report-panel-daily"
      class="report-tab-panel"
      data-report-tab="daily"
      role="tabpanel"
      aria-labelledby="report-tab-daily"
      tabindex="0"
    >
      <header class="report-panel-header">
        <div>
          <p class="report-panel-kicker">{translate('Operational record')}</p>
          <h3>{translate('Daily')}</h3>
          <p>{translate('Shift summary, completed work, blockers and next-day plan.')}</p>
        </div>
        {#if !isAuditor}<button
            type="button"
            class="report-primary-action"
            onclick={() => openCreate('daily')}>{translate('New daily report')}</button
          >{/if}
      </header>

      <div class="report-register" aria-label={translate('Daily report register')}>
        {#each pagedDailyReports.rows as row}
          <article class="report-register-card">
            <a class="report-register-link" href={reportDetailHref(String(row.id))}>
              <span class="report-register-type">{reportTypeLabel(row)}</span>
              <strong>{rowText(row, 'title') || translate('Daily field report')}</strong>
              <small
                >{reportDayText(rowText(row, 'date'))} · {rowText(row, 'project_number')} · {reportStatus(
                  row,
                )}</small
              >
              <!-- T57: on a field worker's own report the "by" line only repeats their name. -->
              <small hidden={fieldWorker && ownReport(row)}>
                {translate('Work performed by')}: {personDisplayName(rowText(row, 'author_name'))} · {translate(
                  'Report created by',
                )}: {personDisplayName(rowText(row, 'created_by_name') || rowText(row, 'author_name'))}
                {#if rowText(row, 'reviewed_by_name')}
                  {' '}· {translate('Reviewed by')}: {rowText(row, 'reviewed_by_name')}
                {/if}
              </small>
              <span class="report-register-open">{translate('Open report')} <DirectionIcon /></span>
              {#if row.approval_state === 'needs_changes'}
                <span class="report-register-notice"
                  >{translate('Changes requested before resubmission')}</span
                >
              {/if}
            </a>
            {#if canSubmitReport(row)}
              <form
                method="POST"
                action={registerActionHref('submitReport')}
                class="report-register-action"
              >
                <input type="hidden" name="type" value={row.type} />
                <input type="hidden" name="id" value={row.id} />
                <input type="hidden" name="version" value={row.version} />
                <button type="submit">{translate('Submit')}</button>
              </form>
            {/if}
            {#if data.user.role === 'owner_admin'}
              <a href={`${base}/app/manage?type=daily_report#${String(row.id)}`}
                >{translate('Manage record')} <DirectionIcon /></a
              >
            {/if}
          </article>
        {:else}
          <div class="report-empty" role="status">
            {#if activeFilterItems.length}
              <strong>{translate('No matching records.')}</strong>
              <span>{translate('Clear filters to see more records.')}</span>
              <button type="button" class="secondary-button" onclick={clearReportFilters}
                >{workRound2Text(reportLocale, 'reportClearFilters')}</button
              >
            {:else}
              <strong>{translate('No daily reports recorded.')}</strong>
              <span>{translate('Your field summaries will appear here after you save them.')}</span>
            {/if}
          </div>
        {/each}
      </div>
      {#if pagedDailyReports.totalPages > 1}<nav
          class="operational-pagination"
          aria-label={translate('Daily report pages')}
        >
          <button
            type="button"
            class="secondary-button"
            disabled={pagedDailyReports.current === 1}
            onclick={() => (dailyPage -= 1)}>{translate('Previous')}</button
          ><span
            >{translate('Page')}
            {pagedDailyReports.current}
            {translate('of')}
            {pagedDailyReports.totalPages}</span
          ><button
            type="button"
            class="secondary-button"
            disabled={pagedDailyReports.current === pagedDailyReports.totalPages}
            onclick={() => (dailyPage += 1)}>{translate('Next')}</button
          >
        </nav>{/if}
      {#if reportTabWindow('daily') && reportTabWindow('daily')!.shown < reportTabWindow('daily')!.total}
        <p class="report-window-more" data-report-window="daily">
          <span
            >{scaleWindowText(reportLocale, 'windowShowing', {
              shown: reportTabWindow('daily')!.shown,
              total: reportTabWindow('daily')!.total,
            })}</span
          >
          <button type="button" class="secondary-button" onclick={showMoreReports}
            >{scaleWindowText(reportLocale, 'showMore')}</button
          >
        </p>
      {/if}
    </div>
  {:else if activeTab === 'technical'}
    <div
      id="report-panel-technical"
      class="report-tab-panel"
      data-report-tab="technical"
      role="tabpanel"
      aria-labelledby="report-tab-technical"
      tabindex="0"
    >
      <header class="report-panel-header">
        <div>
          <p class="report-panel-kicker">{translate('Engineering record')}</p>
          <h3>{translate('Technical / PLC')}</h3>
          <p>
            {translate(
              'Controls changes, validation performed, production impact and rollback detail.',
            )}
          </p>
        </div>
        {#if !isAuditor}<button
            type="button"
            class="report-primary-action report-primary-action-secondary"
            onclick={() => openCreate('technical')}>{translate('New technical report')}</button
          >{/if}
      </header>

      <div class="report-register" aria-label={translate('Technical report register')}>
        {#each pagedTechnicalReports.rows as row}
          <article class="report-register-card">
            <a class="report-register-link" href={reportDetailHref(String(row.id))}>
              <span class="report-register-type report-register-type-technical"
                >{reportTypeLabel(row)}</span
              >
              <strong>{rowText(row, 'title') || translate('Technical report')}</strong>
              <small
                >{reportDayText(rowText(row, 'date'))} · {rowText(row, 'project_number')} · {reportStatus(
                  row,
                )}</small
              >
              <!-- T57: on a field worker's own report the "by" line only repeats their name. -->
              <small hidden={fieldWorker && ownReport(row)}>
                {translate('Work performed by')}: {personDisplayName(rowText(row, 'author_name'))} · {translate(
                  'Report created by',
                )}: {personDisplayName(rowText(row, 'created_by_name') || rowText(row, 'author_name'))}
                {#if rowText(row, 'reviewed_by_name')}
                  {' '}· {translate('Reviewed by')}: {rowText(row, 'reviewed_by_name')}
                {/if}
              </small>
              <span class="report-register-open">{translate('Open report')} <DirectionIcon /></span>
              {#if row.approval_state === 'needs_changes'}
                <span class="report-register-notice"
                  >{translate('Changes requested before resubmission')}</span
                >
              {/if}
            </a>
            {#if canSubmitReport(row)}
              <form
                method="POST"
                action={registerActionHref('submitReport')}
                class="report-register-action"
              >
                <input type="hidden" name="type" value={row.type} />
                <input type="hidden" name="id" value={row.id} />
                <input type="hidden" name="version" value={row.version} />
                <button type="submit">{translate('Submit')}</button>
              </form>
            {/if}
            {#if data.user.role === 'owner_admin'}
              <a href={`${base}/app/manage?type=technical_report#${String(row.id)}`}
                >{translate('Manage record')} <DirectionIcon /></a
              >
            {/if}
          </article>
        {:else}
          <div class="report-empty" role="status">
            {#if activeFilterItems.length}
              <strong>{translate('No matching records.')}</strong>
              <span>{translate('Clear filters to see more records.')}</span>
              <button type="button" class="secondary-button" onclick={clearReportFilters}
                >{workRound2Text(reportLocale, 'reportClearFilters')}</button
              >
            {:else}
              <strong>{translate('No technical reports recorded.')}</strong>
              <span
                >{translate('PLC and controls records will appear here after you save them.')}</span
              >
            {/if}
          </div>
        {/each}
      </div>
      {#if pagedTechnicalReports.totalPages > 1}<nav
          class="operational-pagination"
          aria-label={translate('Technical report pages')}
        >
          <button
            type="button"
            class="secondary-button"
            disabled={pagedTechnicalReports.current === 1}
            onclick={() => (technicalPage -= 1)}>{translate('Previous')}</button
          ><span
            >{translate('Page')}
            {pagedTechnicalReports.current}
            {translate('of')}
            {pagedTechnicalReports.totalPages}</span
          ><button
            type="button"
            class="secondary-button"
            disabled={pagedTechnicalReports.current === pagedTechnicalReports.totalPages}
            onclick={() => (technicalPage += 1)}>{translate('Next')}</button
          >
        </nav>{/if}
      {#if reportTabWindow('technical') && reportTabWindow('technical')!.shown < reportTabWindow('technical')!.total}
        <p class="report-window-more" data-report-window="technical">
          <span
            >{scaleWindowText(reportLocale, 'windowShowing', {
              shown: reportTabWindow('technical')!.shown,
              total: reportTabWindow('technical')!.total,
            })}</span
          >
          <button type="button" class="secondary-button" onclick={showMoreReports}
            >{scaleWindowText(reportLocale, 'showMore')}</button
          >
        </p>
      {/if}
    </div>
  {:else}
    <div
      id="report-panel-signoff"
      class="report-tab-panel report-signoff-panel"
      data-report-tab="signoff"
      role="tabpanel"
      aria-labelledby="report-tab-signoff"
      tabindex="0"
    >
      <header class="report-panel-header">
        <div>
          <p class="report-panel-kicker">{translate('Customer confirmation')}</p>
          <h3>{translate('Client Sign-off')}</h3>
          <p>{translate('Confirm approved hours and activities for the selected period.')}</p>
          <p class="report-action-explanation">
            {translate(
              'Open a ready record to review its exact version and record client sign-off. A signed record remains bound to that immutable report version; a source change requires a replacement report.',
            )}
          </p>
          <p class="report-action-explanation">
            {translate(
              'Workers submit Daily or Technical reports, the Project Manager or Owner reviews the operational facts, Finance or Owner generates the customer-safe period file, and an authorized Owner or Finance user records the customer signed copy.',
            )}
          </p>
        </div>
      </header>

      <div class="report-signoff-register" aria-label={translate('Client sign-off register')}>
        <RecordBrowser
          rows={signoffRows}
          bind:visible={signoffPage}
          {translate}
          label="Client sign-off register"
          contextKey="client-signoff"
          controlled
          resetKey={controlledBrowserResetKey}
          showEmpty={false}
        />
        {#each signoffPage as report}
          {@const state = signoffState(report)}
          <article class="report-signoff-card" data-conformity-state={state}>
            {#if hasPeriodSnapshot(report)}
              <a
                class="report-register-link"
                data-period-report-id={String(report.id)}
                href={`${base}/app/reports/period/${String(report.id)}`}
              >
                <span class="report-register-type">{translate('Client sign-off')}</span>
                <strong
                  >{[rowText(report, 'project_name'), rowText(report, 'project_number')]
                    .filter(Boolean)
                    .join(' · ') || translate('Project')}</strong
                >
                <small>{rowText(report, 'period_start')} → {rowText(report, 'period_end')}</small>
                <span class="report-signoff-status">
                  <span class="report-signoff-symbol" aria-hidden="true"
                    >{signoffSymbol(state)}</span
                  >
                  <StatusBadge variant={signoffVariant(state)} text={signoffLabel(state)} />
                </span>
                <span class="report-register-open"
                  >{translate('Open sign-off record')} <DirectionIcon /></span
                >
              </a>
            {:else}
              <div
                class="report-register-link report-register-link-disabled"
                data-period-report-id={String(report.id)}
                aria-disabled="true"
              >
                <span class="report-register-type">{translate('Client sign-off')}</span>
                <strong
                  >{[rowText(report, 'project_name'), rowText(report, 'project_number')]
                    .filter(Boolean)
                    .join(' · ') || translate('Project')}</strong
                >
                <small>{rowText(report, 'period_start')} → {rowText(report, 'period_end')}</small>
                <span class="report-signoff-status">
                  <span class="report-signoff-symbol" aria-hidden="true"
                    >{signoffSymbol(state)}</span
                  >
                  <StatusBadge variant={signoffVariant(state)} text={signoffLabel(state)} />
                </span>
                <span class="report-register-open">{translate('Report queued')}</span>
              </div>
              {#if canGeneratePeriodReports}
                <button type="button" class="secondary-button" onclick={openGenerator}
                  >{translate('Refresh period reports')}</button
                >
              {:else if !isAuditor}
                <a
                  class="secondary-button"
                  href={`${base}/app/reports?view=daily&project=${encodeURIComponent(rowText(report, 'project_id'))}`}
                  >{translate('Create source report')}</a
                >
              {/if}
            {/if}
          </article>
        {:else}
          <div class="report-empty" role="status">
            {#if activeFilterItems.length}
              <strong>{translate('No matching records.')}</strong>
              <span>{translate('Clear filters to see more records.')}</span>
            {:else}
              <strong>{translate('No client sign-off records yet.')}</strong>
              <span
                >{translate(
                  'Customer confirmation records will appear here when the period is ready.',
                )}</span
              >
            {/if}
          </div>
        {/each}
      </div>
    </div>
  {/if}

  <a class="report-register-back" href="#report-quick-links">
    {workRound2Text(reportLocale, 'reportBackToShortcuts')}
  </a>
  {/snippet}
  {#if fieldWorker}
    <details class="quick-older" data-worker-report-register open={$page.url.hash.startsWith('#report-panel-') || visibleTabs.some((tab) => tab.id === $page.url.searchParams.get('view'))}>
      <summary>{q('olderReports')}</summary>
      {@render registerBlock()}
    </details>
  {:else}
    {@render registerBlock()}
  {/if}

  {#if canGeneratePeriodReports}
    <details class="report-generator">
      <summary>
        <span>
          <strong>{translate('Refresh period reports')}</strong>
          <small>{translate('Finance / Owner action · creates reviewed period files')}</small>
        </span>
      </summary>
      <div class="report-generator-copy">
        <p>
          {translate(
            'Refresh customer and internal period summaries from reviewed source records. This does not issue or send an invoice.',
          )}
        </p>
        <button
          type="button"
          class="secondary-button"
          data-report-generator-cta
          onclick={openGenerator}
        >
          {translate('Open period refresh')}
        </button>
      </div>
    </details>
  {/if}

  {#if canGeneratePeriodReports}
    <section
      class="report-period-register"
      aria-label={translate('Generated period report register')}
    >
      <header class="report-period-register-header">
        <div>
          <h3>{translate('Generated period files')}</h3>
          <p>
            {translate('Internal and customer period records available to authorized reviewers.')}
          </p>
          <p class="report-action-explanation">
            {translate(
              'Files appear here only after generation is ready. Open a period record to review its traceable status; PDF is available only when its stored artifact is verified.',
            )}
          </p>
        </div>
        <span>{generatedRows.length}</span>
      </header>
      <RecordBrowser
        rows={generatedRows}
        bind:visible={periodReportPage}
        {translate}
        label="Generated period report register"
        contextKey="generated-period-files"
        controlled
        resetKey={controlledBrowserResetKey}
        showEmpty={false}
      />
      {#each periodReportPage as report}
        <article class="report-period-card" data-period-state={rowText(report, 'state')}>
          {#if hasPeriodSnapshot(report)}
            <a
              class="report-register-link"
              data-period-report-id={String(report.id)}
              href={`${base}/app/reports/period/${String(report.id)}`}
            >
              <span class="report-register-type" data-period-audience={rowText(report, 'audience')}
                >{controlledValue('status', rowText(report, 'audience'))}</span
              >
              <strong
                >{rowText(report, 'project_number')} · {translate(
                  String(report.report_type ?? 'Period summary'),
                )}</strong
              >
              <small
                >{rowText(report, 'period_start')} → {rowText(report, 'period_end')} · {controlledValue(
                  'artifactState',
                  report.state,
                ) || translate(String(report.state ?? 'Unknown'))}</small
              >
              <span class="report-register-open"
                >{translate('Open period record')} <DirectionIcon /></span
              >
            </a>
          {:else}
            <div
              class="report-register-link report-register-link-disabled"
              data-period-report-id={String(report.id)}
              aria-disabled="true"
            >
              <span class="report-register-type" data-period-audience={rowText(report, 'audience')}
                >{controlledValue('status', rowText(report, 'audience'))}</span
              >
              <strong
                >{rowText(report, 'project_number')} · {translate(
                  String(report.report_type ?? 'Period summary'),
                )}</strong
              >
              <small
                >{rowText(report, 'period_start')} → {rowText(report, 'period_end')} · {controlledValue(
                  'artifactState',
                  report.state,
                ) || translate(String(report.state ?? 'Unknown'))}</small
              >
              <span class="report-register-open">{translate('Report queued')}</span>
            </div>
          {/if}
          {#if hasReadyPeriodPdf(report)}
            <a
              class="report-period-pdf"
              href={`${base}/app/api/reports/${String(report.id)}/pdf`}
              target="_blank"
              rel="noreferrer"
              aria-label={`${translate('PDF')} · ${controlledValue('status', rowText(report, 'audience'))} · ${rowText(report, 'project_number')} · ${rowText(report, 'period_start')} → ${rowText(report, 'period_end')}`}
              aria-disabled={reportPdfBusyId === String(report.id)}
              onclick={(event) => onReportPdfLinkClick(event, String(report.id))}
              onauxclick={(event) => onReportPdfLinkClick(event, String(report.id))}
              >{translate('PDF')}</a
            >
            {#if reportPdfFailure?.id === String(report.id)}
              <div
                data-period-pdf-problem={String(report.id)}
                onclick={(event) => onReportPdfRemedyClick(event, String(report.id))}
                role="presentation"
              >
                <ProblemNotice
                  problem={reportPdfFailure.problem}
                  locale={reportLocale}
                  status={[
                    rowText(report, 'project_name') || rowText(report, 'project_number'),
                    rowText(report, 'period_start'),
                    rowText(report, 'period_end'),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  remedyLinks={{
                    sign_in_again: {
                      label: portalText(reportLocale, 'problem.remedy.signInAgain'),
                      href: `${base}/app/login`,
                    },
                    review_report: {
                      label: portalText(reportLocale, 'problem.remedy.reviewReport'),
                      href: `${base}/app/reports/period/${encodeURIComponent(String(report.id))}`,
                    },
                    review_reports: {
                      label: portalText(reportLocale, 'problem.remedy.reviewReports'),
                      href: `${base}/app/reports`,
                    },
                    contact_owner: {
                      label: portalText(reportLocale, 'problem.remedy.contactProjectOwner'),
                    },
                    retry_download: { label: translate('Download PDF'), href: '#report-pdf-retry' },
                  }}
                />
              </div>
            {/if}
          {/if}
        </article>
      {:else}
        <div class="report-empty" role="status">
          {#if activeFilterItems.length}
            <strong>{translate('No matching records.')}</strong>
            <span>{translate('Clear filters to see more records.')}</span>
          {:else}
            {translate('No generated period files yet.')}
          {/if}
        </div>
      {/each}
    </section>
  {/if}
</section>

<ResponsiveSheet
  open={surface !== null}
  title={surface === 'technical'
    ? translate('New technical report')
    : surface === 'generate'
      ? translate('Refresh period reports')
      : fieldWorker
        ? quickForToday
          ? q('formTitle')
          : q('formTitleDay', { date: quickDateLabel })
        : translate('New daily report')}
  description={surface === 'generate'
    ? translate('Authorized Finance / Owner action for reviewed period records.')
    : fieldWorker && surface === 'daily'
      ? q('formDescription')
      : translate('Operational report entry. Record what happened in the field.')}
  closeLabel={translate('Close report form')}
  class="report-entry-sheet"
  onclose={closeSurface}
  protectChanges
>
  {#if surfaceProblem && surfaceProblemInline}
    <!-- Shown next to the fields and in the form's summary. -->
  {:else if surfaceProblem}
    <div class="operational-form-error" tabindex="-1" data-operational-form-error>
      <ProblemNotice
        problem={surfaceProblem}
        kind={surfaceProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
        status={reportProblemContext || undefined}
        remedyLinks={{
          review_report: {
            label: translate('Review updated report'),
            href: `${base}/app/reports?view=${activeTab}#report-panel-${activeTab}`,
          },
          review_report_fields: {
            label: portalText(reportLocale, 'problem.remedy.reviewReportFields'),
          },
          review_report_period: {
            label: portalText(reportLocale, 'problem.remedy.reviewReportPeriod'),
            href: `${base}/app/reports?view=generated#report-panel-generated`,
          },
          request_report_correction: {
            label: translate('Review report corrections'),
            href: `${base}/app/reports?view=${activeTab}#report-panel-${activeTab}`,
          },
          contact_project_owner: {
            label: translate('Contact the project owner to review access.'),
          },
        }}
      />
    </div>
  {:else if surfaceError}
    <p class="operational-form-error" role="alert" tabindex="-1" data-operational-form-error>
      {surfaceError}
    </p>
  {/if}
  {#if surface === 'daily' && fieldWorker}
    <form
      method="POST"
      action={registerActionHref('createDailyReport', 'daily')}
      class="report-entry-form report-form quick-form"
      data-report-entry-surface="daily"
      data-report-quick-form
      data-assistant-target="report-daily"
      use:dirtyFormGuard
      aria-busy={saving || Boolean(quickBusy)}
      use:operationalFieldValidation
      use:enhance={submitReport}
      onsubmit={(event) => {
        void handleOfflineDraft(event, 'daily_report');
      }}
    >
      {#if emptyProjectProblem}
        <ProblemNotice
          problem={emptyProjectProblem}
          kind="error"
          remedyLinks={{
            contact_project_owner: {
              label: translate('Contact the project owner to review access.'),
            },
          }}
        />
      {/if}
      {#if quickRestored}<p class="quick-hint" role="status">{q('restored')}</p>{/if}
      <div class="quick-facts">
        {#if availableProjects.length > 1 || !createProject}
          <label class="quick-field">
            <span>{q('project')}</span>
            <select name="projectId" required bind:value={createProject}>
              <option value="">{translate('Select assignment')}</option>
              {#each availableProjects as project (project.id)}
                <option value={String(project.id)}>{project.project_number} — {project.name}</option>
              {/each}
            </select>
          </label>
        {:else}
          <input type="hidden" name="projectId" value={createProject} />
          <p class="quick-fact">
            <span>{q('project')}</span>
            <strong>{visibleReportProjectName(createProject)}</strong>
          </p>
        {/if}
        {#if quickDateEdit}
          <label class="quick-field">
            <span>{q('date')}</span>
            <input name="workDate" type="date" required bind:value={createDate} />
          </label>
        {:else}
          <input type="hidden" name="workDate" value={createDate} />
          <p class="quick-fact">
            <span>{q('date')}</span>
            <strong
              >{new Date(`${createDate}T12:00:00Z`).toLocaleDateString(
                reportLocale === 'pt' ? 'pt-BR' : reportLocale === 'es' ? 'es-ES' : 'en-US',
                { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' },
              )}</strong
            >
            <button type="button" class="quick-link" onclick={() => (quickDateEdit = true)}
              >{q('changeDate')}</button
            >
          </p>
        {/if}
        <p class="quick-fact quick-hours" data-report-quick-hours>
          {#if quickHours > 0}
            {q('loggedHours', { hours: clockHoursFromMinutes(quickHours) })}
          {:else}
            {q('noHours')}
            <a class="quick-link" href={`${base}/app/time?focus=hours&lang=${reportLocale}`}
              >{q('logHours')}</a
            >
          {/if}
        </p>
      </div>
      <input type="hidden" name="summary" value={quickSummary} />
      <label class="quick-field">
        <span>{quickForToday ? q('whatDid') : q('whatDidDay')}</span>
        <textarea
          name="tasksCompleted"
          required
          rows="4"
          maxlength="5000"
          bind:value={quickText}
          data-report-quick-text
        ></textarea>
        <small>{q('whatDidHint')}</small>
      </label>
      <div class="quick-tools">
        <LocalDictation locale={reportLocale} onText={addDictation} />
        {#if yesterdayPlan && !quickText.includes(yesterdayPlan)}
          <button type="button" class="quick-chip" onclick={useYesterdayPlan} data-report-use-plan
            >{q('useYesterdayPlan')}</button
          >
          <small class="quick-hint">{q('yesterdayPlan', { text: yesterdayPlan.slice(0, 140) })}</small>
        {/if}
      </div>
      <label class="quick-field">
        <span>{q('openItems')} <em>({q('optional')})</em></span>
        <textarea name="openItems" rows="2" maxlength="3000" bind:value={quickOpenItems}></textarea>
        {#if quickCarried}<small>{q('carried')}</small>{/if}
      </label>
      <label class="quick-field">
        <span>{q('plan')} <em>({q('optional')})</em></span>
        <textarea name="nextDayPlan" rows="2" maxlength="3000" bind:value={quickPlan}></textarea>
      </label>
      <div class="quick-field">
        <span>{q('photos')} <em>({q('optional')})</em></span>
        <label class="quick-photo">
          <input
            type="file"
            accept="image/*"
            multiple
            data-report-quick-photos
            onchange={(event) => {
              quickPhotos = [...quickPhotos, ...Array.from(event.currentTarget.files ?? [])].slice(0, 10);
              event.currentTarget.value = '';
            }}
          />
          <span>{q('addPhotos')}</span>
        </label>
        {#if quickPhotos.length}
          <small role="status">{q('photoCount', { n: quickPhotos.length })}</small>
          <button type="button" class="quick-link" onclick={() => (quickPhotos = [])}
            >{q('removePhotos')}</button
          >
        {/if}
        <ServiceReportHint {locale} />
      </div>
      <details class="quick-more">
        <summary>{q('more')} <em>({q('optional')})</em></summary>
        <label class="quick-field"
          ><span>{translate('Site / shift')}</span><input
            name="siteShift"
            maxlength="160"
            bind:value={quickSite}
          /></label
        >
        <label class="quick-field"
          ><span>{translate('Corrective actions')}</span><textarea
            name="correctiveActions"
            rows="2"
          ></textarea></label
        >
        <label class="quick-field"
          ><span>{translate('Downtime (hours)')}</span><DecimalHoursInput
            name="downtimeMinutes"
            value="0"
            label={translate('Downtime (hours)')}
            minMinutes={0}
            maxMinutes={1440}
            invalidMessage={translate('Enter downtime between 0 and 24 hours, for example 1.5.')}
          /></label
        >
        <label class="quick-field"
          ><span>{translate('Standby reason')}</span><input name="standbyReason" /></label
        >
        <label class="report-check"
          ><input name="safetyRelated" type="checkbox" />
          <span>{translate('Safety-related change')}</span></label
        >
      </details>
      {#if quickBusy}<p class="quick-hint" role="status">{quickBusy}</p>{/if}
      <div class="quick-submit">
        <button
          type="submit"
          class="quick-primary"
          name="submitNow"
          value={quickPhotos.length ? 'after' : 'on'}
          disabled={saving || Boolean(quickBusy)}
          data-report-quick-submit
          onclick={() => (quickWantSend = true)}
          >{saving || quickBusy ? q('sending') : q('submit')}</button
        >
        <button
          type="submit"
          class="quick-secondary"
          disabled={saving || Boolean(quickBusy)}
          data-report-quick-draft
          onclick={() => (quickWantSend = false)}>{q('saveDraft')}</button
        >
      </div>
      <small class="quick-hint">{q('autosaved')}</small>
    </form>
  {:else if surface === 'daily'}
    <form
      method="POST"
      action={registerActionHref('createDailyReport', 'daily')}
      class="report-entry-form report-form"
      data-report-entry-surface="daily"
      data-assistant-target="report-daily"
      use:dirtyFormGuard
      aria-busy={saving}
      use:operationalFieldValidation
      use:enhance={submitReport}
      onsubmit={(event) => {
        void handleOfflineDraft(event, 'daily_report');
      }}
    >
      {#if emptyProjectProblem}
        <ProblemNotice
          problem={emptyProjectProblem}
          kind="error"
          remedyLinks={{
            review_projects: {
              label: translate('Review available projects'),
              href: `${base}/app/projects`,
            },
            contact_project_owner: {
              label: translate('Contact the project owner to review access.'),
            },
          }}
        />
      {/if}
      {#if emptyWorkerProblem}
        <ProblemNotice
          problem={emptyWorkerProblem}
          kind="error"
          remedyLinks={{
            review_workers: {
              label: translate('Review available workers'),
              href: `${base}/app/projects?view=team&lang=${encodeURIComponent(reportLocale)}#team-panel-specialists`,
            },
            contact_project_owner: {
              label: translate('Contact the project owner to review access.'),
            },
          }}
        />
      {/if}
      <div class="report-entry-intro">
        <strong>{translate('Capture the shift')}</strong>
        <span
          >{translate(
            'Keep this record operational: summary, completed work, blockers and next steps.',
          )}</span
        >
      </div>
      <nav class="report-form-steps" aria-label={workRound2Text(reportLocale, 'reportDailySteps')}>
        <a href="#daily-report-project">{workRound2Text(reportLocale, 'reportDailyBasics')}</a>
        <a href="#daily-report-work">{workRound2Text(reportLocale, 'reportDailyWork')}</a>
        <a href="#daily-report-handover">{workRound2Text(reportLocale, 'reportDailyHandover')}</a>
      </nav>
      <label id="daily-report-project" tabindex="-1">
        <span>{translate('Project')}</span>
        <select
          name="projectId"
          required
          bind:value={createProject}
          onchange={() => (createWorker = '')}
        >
          <option value="">{translate('Select assignment')}</option>
          {#if createProject && !availableProjects.some((project) => String(project.id) === createProject)}
            <option value={createProject} disabled
              >{translate('Previously selected project is no longer available')}</option
            >
          {/if}
          {#each availableProjects as project}
            <option value={String(project.id)}>{project.project_number} — {project.name}</option>
          {/each}
        </select>
      </label>
      {#if selectedProjectUnavailableProblem}
        <ProblemNotice
          problem={selectedProjectUnavailableProblem}
          kind="error"
          remedyLinks={{
            review_projects: {
              label: translate('Review available projects'),
              href: `${base}/app/projects`,
            },
            contact_project_owner: {
              label: translate('Contact the project owner to review access.'),
            },
          }}
        />
      {/if}
      <div class="report-entry-grid" id="daily-report-shift" tabindex="-1">
        <label
          ><span>{translate('Work date')}</span><input
            name="workDate"
            type="date"
            bind:value={createDate}
            onchange={() => (createWorker = '')}
            required
          /></label
        >
        <label
          ><span>{translate('Site / shift')}</span><input
            name="siteShift"
            value={restoredReportValue('siteShift')}
            placeholder={translate('Line 4 · first shift')}
          /></label
        >
      </div>
      {#if ['owner_admin', 'project_manager'].includes(String(data.user.role))}
        <label
          ><span>{translate('Worker')}</span><select
            name="workerId"
            required
            bind:value={createWorker}
            disabled={!createProject || !createDate || eligibleReportWorkers.length === 0}
            aria-busy={eligibleReportWorkersLoading}
            ><option value="">{translate('Select worker')}</option
            >{#each eligibleReportWorkers as worker}<option value={String(worker.id)}
                >{personDisplayName(worker.name, worker.email)}</option
              >{/each}</select
          ></label
        >
        {#if createProject && createDate && eligibleReportWorkers.length === 0 && !eligibleReportWorkersLoading}
          <p class="report-entry-help">
            {translate('No assigned worker is available for this project and date.')}
          </p>
        {/if}
      {/if}
      <label id="daily-report-work" tabindex="-1"
        ><span>{translate('Shift summary')}</span><textarea name="summary" required
          >{restoredReportValue('summary')}</textarea
        ></label
      >
      <label
        ><span>{translate('Tasks completed')}</span><textarea name="tasksCompleted" required
          >{restoredReportValue('tasksCompleted')}</textarea
        ></label
      >
      <div class="report-entry-grid">
        <label
          ><span>{translate('Problems found')}</span><textarea name="problemsFound"
            >{restoredReportValue('problemsFound')}</textarea
          ></label
        >
        <label
          ><span>{translate('Corrective actions')}</span><textarea name="correctiveActions"
            >{restoredReportValue('correctiveActions')}</textarea
          ></label
        >
      </div>
      <div class="report-entry-grid">
        <label
          ><span>{translate('Downtime (hours)')}</span><DecimalHoursInput
            name="downtimeMinutes"
            value={restoredReportValue('downtimeMinutes') || '0'}
            label={translate('Downtime (hours)')}
            minMinutes={0}
            maxMinutes={1440}
            invalidMessage={translate('Enter downtime between 0 and 24 hours, for example 1.5.')}
          /></label
        >
        <label
          ><span>{translate('Standby reason')}</span><input
            name="standbyReason"
            value={restoredReportValue('standbyReason')}
          /></label
        >
      </div>
      <label id="daily-report-handover" tabindex="-1"
        ><span>{translate('Open items')}</span><textarea name="openItems"
          >{restoredReportValue('openItems')}</textarea
        ></label
      >
      <label
        ><span>{translate('Next-day plan')}</span><textarea name="nextDayPlan"
          >{restoredReportValue('nextDayPlan')}</textarea
        ></label
      >
      <label class="report-check"
        ><input
          name="safetyRelated"
          type="checkbox"
          checked={restoredReportValue('safetyRelated') === 'on'}
        />
        <span>{translate('Safety-related change')}</span></label
      >
      {#if !canSendDailyOnCreate && createWorker}
        <p class="report-entry-help" data-report-worker-sends>{q('draftForWorkerHint')}</p>
      {/if}
      <div class="report-entry-actions">
        <button type="button" class="secondary-button" data-sheet-close onclick={closeSurface}
          >{translate('Cancel')}</button
        >
        <button
          type="submit"
          class={canSendDailyOnCreate ? 'secondary-button' : undefined}
          disabled={saving}>{translate(saving ? 'Saving…' : 'Save daily report')}</button
        >
        {#if canSendDailyOnCreate}
          <!-- T57: one step for the owner and for a reviewer's own report (the owner reviews it). -->
          <button type="submit" name="submitNow" value="on" disabled={saving} data-report-send-now
            >{saving ? q('sending') : q('sendForReview')}</button
          >
        {/if}
      </div>
    </form>
  {:else if surface === 'technical'}
    <form
      method="POST"
      action={registerActionHref('createTechnicalReport', 'technical')}
      class="report-entry-form report-form"
      data-report-entry-surface="technical"
      data-assistant-target="report-technical"
      use:dirtyFormGuard
      aria-busy={saving}
      use:operationalFieldValidation
      use:enhance={submitReport}
      onsubmit={(event) => {
        void handleOfflineDraft(event, 'technical_report');
      }}
    >
      {#if emptyProjectProblem}
        <ProblemNotice
          problem={emptyProjectProblem}
          kind="error"
          remedyLinks={{
            review_projects: {
              label: translate('Review available projects'),
              href: `${base}/app/projects`,
            },
            contact_project_owner: {
              label: translate('Contact the project owner to review access.'),
            },
          }}
        />
      {/if}
      {#if emptyWorkerProblem}
        <ProblemNotice
          problem={emptyWorkerProblem}
          kind="error"
          remedyLinks={{
            review_workers: {
              label: translate('Review available workers'),
              href: `${base}/app/projects?view=team&lang=${encodeURIComponent(reportLocale)}#team-panel-specialists`,
            },
            contact_project_owner: {
              label: translate('Contact the project owner to review access.'),
            },
          }}
        />
      {/if}
      {#if !fieldWorker}
      <div class="report-entry-intro">
        <strong>{translate('Document the technical change')}</strong>
        <span
          >{translate(
            'Describe the system, validation result, production impact and rollback detail.',
          )}</span
        >
      </div>
      <nav
        class="report-form-steps"
        aria-label={workRound2Text(reportLocale, 'reportTechnicalSteps')}
      >
        <a href="#technical-report-equipment"
          >{workRound2Text(reportLocale, 'reportTechnicalBasics')}</a
        >
        <a href="#technical-report-diagnosis"
          >{workRound2Text(reportLocale, 'reportTechnicalDiagnosis')}</a
        >
        <a href="#technical-report-change"
          >{workRound2Text(reportLocale, 'reportTechnicalChange')}</a
        >
        <a href="#technical-report-handover"
          >{workRound2Text(reportLocale, 'reportTechnicalHandover')}</a
        >
      </nav>
      {/if}
      <fieldset class="report-entry-group" id="technical-report-equipment">
        <legend>{workRound2Text(reportLocale, 'reportTechnicalGroupProject')}</legend>
        <label id="technical-report-project" tabindex="-1">
          <span>{translate('Project')}</span>
          <select
            name="projectId"
            required
            bind:value={createProject}
            onchange={() => (createWorker = '')}
          >
            <option value="">{translate('Select assignment')}</option>
            {#if createProject && !availableProjects.some((project) => String(project.id) === createProject)}
              <option value={createProject} disabled
                >{translate('Previously selected project is no longer available')}</option
              >
            {/if}
            {#each availableProjects as project}
              <option value={String(project.id)}>{project.project_number} — {project.name}</option>
            {/each}
          </select>
        </label>
        {#if selectedProjectUnavailableProblem}
          <ProblemNotice
            problem={selectedProjectUnavailableProblem}
            kind="error"
            remedyLinks={{
              review_projects: {
                label: translate('Review available projects'),
                href: `${base}/app/projects`,
              },
              contact_project_owner: {
                label: translate('Contact the project owner to review access.'),
              },
            }}
          />
        {/if}
        <div class="report-entry-grid" id="technical-report-project-dates" tabindex="-1">
          <label
            ><span>{translate('Work date')}</span><input
              name="reportDate"
              type="date"
              bind:value={createDate}
              onchange={() => (createWorker = '')}
              required
            /></label
          >
          <label
            ><span>{translate('System / machine')}</span><input
              name="systemName"
              value={restoredReportValue('systemName')}
              placeholder={translate('Line 4 main conveyor')}
              required
            /></label
          >
          <label
            ><span>{translate('Plant / site')}</span><input
              name="plantSite"
              value={restoredReportValue('plantSite')}
            /></label
          >
        </div>
        {#if ['owner_admin', 'project_manager'].includes(String(data.user.role))}
          <label
            ><span>{translate('Worker')}</span><select
              name="workerId"
              required
              bind:value={createWorker}
              disabled={!createProject || !createDate || eligibleReportWorkers.length === 0}
              aria-busy={eligibleReportWorkersLoading}
              ><option value="">{translate('Select worker')}</option
              >{#each eligibleReportWorkers as worker}<option value={String(worker.id)}
                  >{personDisplayName(worker.name, worker.email)}</option
                >{/each}</select
            ></label
          >
          {#if createProject && createDate && eligibleReportWorkers.length === 0 && !eligibleReportWorkersLoading}
            <p class="report-entry-help">
              {translate('No assigned worker is available for this project and date.')}
            </p>
          {/if}
        {/if}
        <details class="quick-more" open={!fieldWorker}>
        <summary>{q('techMore')} <em>({q('optional')})</em></summary>
        <div
          class="report-entry-grid report-entry-grid-three"
          id="technical-report-controls"
          tabindex="-1"
        >
          <label
            ><span>{translate('Area / line')}</span><input
              name="areaLine"
              value={restoredReportValue('areaLine')}
            /></label
          >
          <label
            ><span>{translate('Station / machine')}</span><input
              name="stationMachine"
              value={restoredReportValue('stationMachine')}
            /></label
          >
          <label
            ><span>{translate('System type')}</span><input
              name="systemType"
              value={restoredReportValue('systemType')}
            /></label
          >
        </div>
        <div class="report-entry-grid report-entry-grid-three">
          <label
            ><span>{translate('PLC platform')}</span><input
              name="plcPlatform"
              value={restoredReportValue('plcPlatform')}
              placeholder={translate('Rockwell Automation')}
            /></label
          >
          <label
            ><span>{translate('Controller')}</span><input
              name="controller"
              value={restoredReportValue('controller')}
              placeholder={translate('ControlLogix 5580')}
            /></label
          >
          <label
            ><span>{translate('HMI / SCADA')}</span><input
              name="hmiScada"
              value={restoredReportValue('hmiScada')}
            /></label
          >
        </div>
        <div class="report-entry-grid">
          <label
            ><span>{translate('Network / protocol')}</span><input
              name="networkProtocol"
              value={restoredReportValue('networkProtocol')}
            /></label
          >
          <label
            ><span>{translate('Software version')}</span><input
              name="softwareVersion"
              value={restoredReportValue('softwareVersion')}
            /></label
          >
        </div>
        <label
          ><span>{translate('Program / project reference')}</span><input
            name="programReference"
            value={restoredReportValue('programReference')}
          /></label
        >
        </details>
      </fieldset>
      <fieldset class="report-entry-group" id="technical-report-diagnosis-group">
        <legend>{workRound2Text(reportLocale, 'reportTechnicalGroupDiagnosis')}</legend>
        <label id="technical-report-diagnosis" tabindex="-1"
          ><span>{translate('Problem / symptom')}</span><textarea name="problemSymptom" required
            >{restoredReportValue('problemSymptom')}</textarea
          ></label
        >
        <label
          ><span>{translate('Diagnosis / root cause')}</span><textarea
            name="diagnosisRootCause"
            required>{restoredReportValue('diagnosisRootCause')}</textarea
          ></label
        >
        <label id="technical-report-change" tabindex="-1"
          ><span>{translate('Change performed')}</span><textarea name="changePerformed" required
            >{restoredReportValue('changePerformed')}</textarea
          ></label
        >
        <label
          ><span>{translate('Production impact')}</span><textarea name="productionImpact"
            >{restoredReportValue('productionImpact')}</textarea
          ></label
        >
      </fieldset>
      <fieldset class="report-entry-group" id="technical-report-validation-group">
        <legend>{workRound2Text(reportLocale, 'reportTechnicalGroupValidation')}</legend>
        <label class="report-check report-check-warning">
          <input
            name="safetyRelated"
            type="checkbox"
            bind:checked={techSafety}
          />
          <span
            >{translate(
              'Safety impact: technical lead review, validation and rollback detail required',
            )}</span
          >
        </label>
        <details class="quick-more" open={!fieldWorker || techSafety}>
        <summary>{q('techValidation')} <small>{q('techValidationHint')}</small></summary>
        <div class="report-entry-grid" id="technical-report-validation" tabindex="-1">
          <label
            ><span>{translate('Validation performed')}</span><textarea name="validation"
              >{restoredReportValue('validation')}</textarea
            ></label
          >
          <label
            ><span>{translate('Validation result')}</span><textarea name="validationResult"
              >{restoredReportValue('validationResult')}</textarea
            ></label
          >
        </div>
        <div class="report-entry-grid" id="technical-report-handover" tabindex="-1">
          <label
            ><span>{translate('Open risk / issue')}</span><textarea name="openRisk"
              >{restoredReportValue('openRisk')}</textarea
            ></label
          >
          <label
            ><span>{translate('Rollback plan')}</span><textarea name="rollbackPlan"
              >{restoredReportValue('rollbackPlan')}</textarea
            ></label
          >
        </div>
        </details>
      </fieldset>
      {#if fieldWorker}
        <div class="quick-submit">
          <button
            type="submit"
            class="quick-primary"
            name="submitNow"
            value="on"
            disabled={saving || Boolean(quickBusy)}
            data-report-technical-submit
            onclick={() => (quickWantSend = true)}
            >{saving || quickBusy ? q('sending') : q('submit')}</button
          >
          <button
            type="submit"
            class="quick-secondary"
            disabled={saving || Boolean(quickBusy)}
            onclick={() => (quickWantSend = false)}>{q('saveDraft')}</button
          >
        </div>
      {:else}
        <div class="report-entry-actions">
          <button type="button" class="secondary-button" data-sheet-close onclick={closeSurface}
            >{translate('Cancel')}</button
          >
          <button type="submit" disabled={saving}
            >{translate(saving ? 'Saving…' : 'Save PLC report')}</button
          >
        </div>
      {/if}
    </form>
  {:else if surface === 'generate' && canGeneratePeriodReports}
    <form
      method="POST"
      action={registerActionHref('generatePeriodReports')}
      class="report-entry-form report-generator-form"
      data-report-entry-surface="generate"
      data-assistant-target="report-generate"
      use:dirtyFormGuard
    >
      <div class="report-entry-intro">
        <strong>{translate('Refresh reviewed period records')}</strong>
        <span
          >{translate(
            'Generate customer and internal summaries from the canonical reviewed source records.',
          )}</span
        >
      </div>
      <label>
        <span>{translate('Project')}</span>
        <select
          name="projectId"
          bind:value={periodProjectId}
          onchange={clearTechnicalReportSelection}
          required
        >
          <option value="">{translate('Select project')}</option>
          {#each availableProjects as project}
            <option value={String(project.id)}>{project.project_number} — {project.name}</option>
          {/each}
        </select>
      </label>
      <div class="report-entry-grid">
        <label
          ><span>{translate('Period start')}</span><input
            name="periodStart"
            bind:value={periodFrom}
            max={periodTo || undefined}
            oninput={clearTechnicalReportSelection}
            type="date"
            required
          /></label
        >
        <label
          ><span>{translate('Period end')}</span><input
            name="periodEnd"
            bind:value={periodTo}
            min={periodFrom || undefined}
            oninput={clearTechnicalReportSelection}
            type="date"
            required
          /></label
        >
      </div>
      <label>
        <span>{translate('Report language')}</span>
        <select name="reportLocale">
          <option value="en">{translate('English')}</option>
          <option value="es">{translate('Spanish')}</option>
          <option value="pt">{translate('Portuguese')}</option>
        </select>
      </label>
      <label>
        <span>{translate('Customer report content')}</span>
        <select
          name="contentMode"
          bind:value={periodContentMode}
          onchange={clearTechnicalReportSelection}
          required
        >
          <option value="hours_only">{translate('Hours only')}</option>
          <option value="hours_activity">{translate('Hours and activity summary')}</option>
          <option value="hours_activity_selected_technical"
            >{translate('Hours, activity and selected technical reports')}</option
          >
        </select>
        <small>
          {translate(
            'Technical / PLC details are excluded unless you explicitly select the technical-report option and the records below.',
          )}
        </small>
      </label>
      {#if periodContentMode === 'hours_activity_selected_technical'}
        <fieldset class="report-generator-technical">
          <legend>{translate('Technical reports to include')}</legend>
          {#each selectablePeriodTechnicalReports as report}
            <label class="report-generator-technical__option">
              <input
                name="technicalReportIds"
                type="checkbox"
                value={rowText(report, 'id')}
                bind:group={selectedTechnicalReportIds}
                data-approval-state={rowText(report, 'approval_state')}
                data-project-id={rowText(report, 'project_id')}
                data-report-date={rowText(report, 'date')}
              />
              <span>
                {rowText(report, 'date')} · {rowText(report, 'project_number')} · {rowText(
                  report,
                  'title',
                ) || rowText(report, 'author_name')}
              </span>
            </label>
          {:else}
            <p class="muted">
              {periodProjectId
                ? translate('No technical reports are available for the selected project.')
                : translate('Select a project to choose technical reports.')}
            </p>
          {/each}
        </fieldset>
      {/if}
      <div class="report-entry-actions">
        <button type="button" class="secondary-button" data-sheet-close onclick={closeSurface}
          >{translate('Cancel')}</button
        >
        <button type="submit">{translate('Refresh reports')}</button>
      </div>
    </form>
  {/if}
</ResponsiveSheet>

<style>
  /* ---- Worker quick report ---- */
  .quick-head p {
    margin: 0;
    color: var(--ja-text-secondary, #5b6573);
  }
  .quick-actions,
  .quick-submit {
    display: grid;
    gap: 0.6rem;
  }
  .quick-actions,
  .quick-head,
  .quick-list,
  .quick-older {
    max-width: 40rem;
  }
  .quick-primary,
  .quick-secondary {
    min-height: 3.25rem;
    width: 100%;
    border-radius: 0.75rem;
    font-size: 1.05rem;
    font-weight: 700;
  }
  .quick-primary {
    background: var(--ja-red, #b42318);
    border: 1px solid var(--ja-red, #b42318);
    color: #fff;
  }
  .quick-secondary {
    background: var(--ja-surface, #fff);
    border: 1px solid var(--ja-border-strong, #b9b9b3);
    color: var(--ja-text-primary, #24251f);
  }
  .quick-list h3 {
    margin: 0.5rem 0;
    font-size: 1.05rem;
  }
  .quick-list ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  .quick-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.7rem 0.85rem;
    border: 1px solid var(--ja-border, #e1e1de);
    border-radius: 0.75rem;
    background: var(--ja-surface, #fff);
  }
  .quick-row[data-status='needs_changes'] {
    border-color: var(--ja-red, #b42318);
  }
  .quick-row-link {
    display: grid;
    gap: 0.15rem;
    min-height: 44px;
    flex: 1 1 12rem;
    min-width: 0;
    color: inherit;
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  .quick-row-link span {
    color: var(--ja-text-secondary, #5b6573);
    font-size: 0.9rem;
  }
  .quick-row-side {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .quick-row-side form {
    margin: 0;
  }
  .quick-send,
  .quick-fix {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 1rem;
    border-radius: 0.6rem;
    font-weight: 700;
  }
  .quick-fix {
    background: var(--ja-red, #b42318);
    color: #fff;
    text-decoration: none;
  }
  .quick-empty,
  .quick-hint {
    margin: 0;
    color: var(--ja-text-secondary, #5b6573);
    font-size: 0.9rem;
  }
  .quick-older {
    margin-top: 0.5rem;
  }
  .quick-older > summary,
  .quick-more > summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    min-height: 44px;
    cursor: pointer;
    font-weight: 700;
  }
  .quick-more {
    display: grid;
    gap: 0.75rem;
    padding: 0.25rem 0.85rem 0.75rem;
    border: 1px solid var(--ja-border, #e1e1de);
    border-radius: 0.75rem;
  }
  .quick-more em,
  .quick-field em {
    font-style: normal;
    font-weight: 400;
    color: var(--ja-text-secondary, #5b6573);
  }
  .quick-form {
    display: grid;
    gap: 1rem;
  }
  .quick-facts {
    display: grid;
    gap: 0.5rem;
    padding: 0.8rem 0.9rem;
    border-radius: 0.75rem;
    background: var(--ja-surface-subtle, #f4f4f2);
  }
  .quick-fact {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.25rem 0.6rem;
    margin: 0;
  }
  .quick-fact > span {
    min-width: 4.5rem;
    color: var(--ja-text-secondary, #5b6573);
  }
  .quick-hours {
    font-weight: 600;
  }
  .quick-field {
    display: grid;
    gap: 0.35rem;
  }
  .quick-field > span {
    font-weight: 700;
  }
  .quick-field textarea,
  .quick-field input,
  .quick-field select {
    min-height: 3rem;
    font-size: 1rem;
  }
  .quick-link,
  .quick-link:hover {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 0.25rem;
    border: 0;
    background: transparent;
    box-shadow: none;
    color: var(--ja-link, #1f5f8b);
    font-weight: 700;
    text-decoration: underline;
    cursor: pointer;
  }
  .quick-tools {
    display: grid;
    gap: 0.5rem;
  }
  .quick-chip {
    justify-self: start;
    min-height: 44px;
    padding: 0 1rem;
    border-radius: 999px;
    border: 1px solid var(--ja-border-strong, #b9b9b3);
    background: var(--ja-surface, #fff);
    font-weight: 700;
  }
  .quick-form .quick-photo {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 3.5rem;
    border: 2px dashed var(--ja-control-border-strong, #8a8a84);
    border-radius: 0.75rem;
    font-weight: 700;
    cursor: pointer;
  }
  .quick-photo input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
  .quick-photo:focus-within {
    outline: 3px solid var(--ja-focus-ring, #1f5f8b);
    outline-offset: 2px;
  }
  .operational-form-error {
    color: var(--ja-red-dark, #8f1d14);
    padding: 0.75rem 0;
  }
  .report-primary-action-top {
    justify-content: flex-start;
    gap: 0.65rem;
    flex-wrap: wrap;
  }
  .report-action-explanation {
    max-width: 65ch;
  }
  .report-audience-guidance {
    display: grid;
    gap: 0.3rem;
    padding: 0.8rem 0.9rem;
    border: 1px solid var(--ja-border, #e1e1de);
    border-left: 0.25rem solid var(--ja-teal, #706e66);
    border-radius: 0.55rem;
    background: var(--ja-surface-subtle, #f8f8f7);
  }
  .report-audience-guidance span,
  .report-audience-guidance small {
    max-width: 82ch;
  }
  .report-generator-technical {
    display: grid;
    gap: 0.55rem;
    margin: 0;
    padding: 0.85rem;
    border: 1px solid var(--ja-border, #e1e1de);
    border-radius: 0.65rem;
  }
  .report-generator-technical__option {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.6rem;
    align-items: start;
  }
  .report-primary-action-secondary {
    border-color: var(--ja-teal, #706e66);
    background: var(--ja-teal, #706e66);
  }
  .report-panel-header {
    align-items: flex-start;
    display: flex;
    justify-content: space-between;
    gap: 1rem;
  }
  .report-attention-card {
    color: inherit;
    text-decoration: none;
  }
  .report-attention-card:hover,
  .report-attention-card:focus-visible {
    border-color: var(--ja-teal, #706e66);
    outline: 3px solid color-mix(in srgb, var(--ja-teal, #706e66) 25%, transparent);
    outline-offset: 2px;
  }
  .report-form-steps {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    margin: 0.25rem 0 0.85rem;
    padding: 0.6rem;
    border: 1px solid var(--ja-border, #e1e1de);
    border-radius: 0.65rem;
    background: var(--ja-surface-subtle, #f8f8f7);
  }
  .report-form .report-entry-group {
    display: grid;
    min-width: 0;
    gap: 0.8rem;
    margin: 0;
    padding: 0.9rem;
    border: 1px solid var(--ja-border, #e1e1de);
    border-radius: 0.65rem;
  }
  .report-form .report-entry-group legend {
    padding-inline: 0.3rem;
    color: var(--ja-ink, #1f1f1c);
    font-size: 0.92rem;
    font-weight: 750;
  }
  .report-form .report-entry-group > label:not(.report-check) {
    display: grid;
    min-width: 0;
    gap: 0.4rem;
    color: var(--ja-ink, #1f1f1c);
    font-size: 0.86rem;
    font-weight: 750;
  }
  .report-register-back {
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
    margin-block: 0.65rem 1rem;
    color: var(--ja-teal, #706e66);
    font-weight: 650;
    text-underline-offset: 0.15em;
  }
  .report-form-steps a {
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
    padding: 0.35rem 0.7rem;
    border: 1px solid var(--ja-control-border, #d7d8d2);
    border-radius: 999px;
    background: var(--ja-white, #fff);
    color: inherit;
    font-size: 0.82rem;
    font-weight: 650;
    text-decoration: none;
  }
  .report-form-steps a:hover,
  .report-form-steps a:focus-visible {
    border-color: var(--ja-teal, #706e66);
    outline: 2px solid color-mix(in srgb, var(--ja-teal, #706e66) 22%, transparent);
    outline-offset: 2px;
  }
  .report-empty button {
    justify-self: start;
    margin-top: 0.5rem;
  }
  :global(.report-tab-list > button) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.55rem;
  }
  :global(.report-tab-list > button > small) {
    display: inline-grid;
    min-width: 1.5rem;
    min-height: 1.5rem;
    place-items: center;
    border-radius: 999px;
    background: color-mix(in srgb, currentColor 10%, transparent);
    font-size: 0.75rem;
    line-height: 1;
  }
  .report-form-steps a,
  #daily-report-project,
  #daily-report-shift,
  #daily-report-work,
  #daily-report-handover,
  #technical-report-project,
  #technical-report-equipment,
  #technical-report-controls,
  #technical-report-diagnosis,
  #technical-report-change,
  #technical-report-validation,
  #technical-report-handover {
    scroll-margin-block-start: 0.75rem;
  }
  .report-register-filters {
    align-items: end;
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
  }
  /* T87: the folded "Filter reports" card always takes its own full row, so
     expanding it never pushes Status into an empty column (desktop and phone). */
  .report-register-filters :global(.register-filter-disclosure) {
    flex: 1 1 100%;
    order: 1;
    min-width: 0;
    box-sizing: border-box;
  }
  .report-register-filters > :global(:not(label):not(.register-filter-disclosure)) {
    order: 2;
  }
  .report-register-filters label {
    display: grid;
    flex: 1 1 12rem;
    gap: 0.35rem;
    font-size: 0.82rem;
    font-weight: 700;
  }
  .report-register-filters input,
  .report-register-filters select {
    box-sizing: border-box;
    min-height: 2.75rem;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--ja-control-border, #adaca5);
    border-radius: 0.45rem;
    background: var(--ja-white, #fff);
    font: inherit;
  }
  .operational-pagination {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    gap: 0.65rem;
    justify-content: flex-end;
    margin-top: 0.9rem;
  }
  .operational-pagination span {
    color: var(--ja-steel, #77756d);
    font-size: 0.85rem;
  }
  @media (max-width: 480px) {
    .report-panel-header {
      display: grid;
    }
    .report-form-steps {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .report-form-steps a {
      justify-content: center;
      text-align: center;
    }
    .report-register-filters label,
    .report-register-filters button {
      flex: 1 1 100%;
    }
    .operational-pagination {
      justify-content: stretch;
    }
    .operational-pagination button {
      flex: 1 1 7rem;
    }
    .operational-pagination span {
      order: -1;
      width: 100%;
      text-align: center;
    }
  }
</style>
