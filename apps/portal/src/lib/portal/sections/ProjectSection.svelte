<script lang="ts">
  import { beforeNavigate, goto } from '$app/navigation';
  import { scaleWindowText } from './scale-window-copy';
  import { confirmDirtyForms, dirtyFormGuard } from '../dirty-form-guard';
  import { disclosure } from '../ui/disclosure.js';
  import { useViewPreferences } from '../ui/view-preferences.svelte';
  import { tick, untrack } from 'svelte';
  import {
    assignmentFormAction,
    assignmentWorkflowHref,
    assignmentRetainedValue,
  } from '../assignment-form-action';
  import { page } from '$app/stores';
  import { page as assignmentPage } from '$app/state';
  import type { ProblemData } from '$lib/problem/contract';
  import { normalizePortalLocale, portalText } from '$lib/portal-i18n';
  import PlanningCalendar from '../ui/PlanningCalendar.svelte';
  import ExpertiseWorkerSelect from './ExpertiseWorkerSelect.svelte';
  import RecordBrowser from '../ui/RecordBrowser.svelte';
  import { ProblemNotice, SectionCard, StatusBadge, TableRegion } from '../ui';
  import { formValidation, reportFormFieldErrors } from '../ui/form-validation';
  import type { TableCardRow } from '../ui';
  import type { PortalActionResult, PortalRow } from '../portal-data';
  import { operationalSearchText } from './operational-register';
  import { personDisplayName } from '../display-name';
  import {
    emptyPublishedAssignmentFilters,
    publishedAssignmentMatches,
  } from './published-assignment-filter';
  import { projectUxText } from '$lib/portal/project-ux-copy';
  import { projectUxRound2Text } from '$lib/portal/project-ux-round2-copy';

  /**
   * Project-section actions are deliberately supplied by the route seam. The
   * section does not infer a transition, create route, or commercial policy.
   * For example, a lifecycle action may pass `fields: { status: 'closed' }`.
   * Values remain scalar so route-specific hidden inputs cannot carry nested
   * untrusted objects into a form submission.
   */
  export type ProjectLifecycleAction = {
    label: string;
    action: string;
    fields?: Readonly<Record<string, string | number>>;
    destructive?: boolean;
  };

  export type ProjectSectionCapabilities = {
    canCreateProject?: boolean;
    canTransitionProject?: boolean;
    canManageClients?: boolean;
    canManageAssignments?: boolean;
  };

  export type ProjectSectionPrimaryAction = {
    label: string;
    href?: string;
    scope?: 'operational' | 'management';
    onactivate?: () => void;
  };

  type ProjectSectionProps = {
    base: string;
    locale?: string;
    projects: PortalRow[];
    clients?: PortalRow[];
    workers?: PortalRow[];
    assignments?: PortalRow[];
    expertise?: PortalRow[];
    workerExpertise?: PortalRow[];
    /** False when workers/assignments were not shipped (scale); load on demand. */
    peopleLoaded?: boolean;
    assignmentCounts?: Record<string, { active: number; workers: number }>;
    role?: string;
    capabilities?: ProjectSectionCapabilities;
    primaryAction?: ProjectSectionPrimaryAction;
    getProjectLifecycleActions?: (
      project: PortalRow,
    ) => readonly ProjectLifecycleAction[] | undefined;
    translate: (value: string) => string;
    controlledValue?: (domain: 'status', value: unknown) => string;
    form?: PortalActionResult;
  };

  let {
    base,
    locale = 'en',
    projects,
    clients = [],
    workers = [],
    assignments = [],
    expertise = [],
    workerExpertise = [],
    peopleLoaded = true,
    assignmentCounts = {},
    role = '',
    capabilities = {},
    primaryAction,
    getProjectLifecycleActions,
    translate,
    controlledValue,
    form,
  }: ProjectSectionProps = $props();

  const assignmentFormData = $derived(
    form as
      | (ProblemData & {
          actionName?: string;
          values?: Readonly<Record<string, unknown>>;
          fields?: Readonly<Record<string, readonly string[]>>;
        })
      | null
      | undefined,
  );
  const assignmentValues = $derived(
    assignmentFormData?.actionName === 'assignWorker' ? assignmentFormData.values : undefined,
  );
  let search = $derived($page.url.searchParams.get('q')?.trim() ?? '');
  // A project manager's list is already only their current projects (A8):
  // default to all of them instead of "Active" so a paused project still shows.
  // D14/T59: the default list keeps closing projects (work and money are still
  // pending there); a short list shows everything without filters.
  const fewProjects = $derived((projects ?? []).length <= 3);
  const defaultStatus = $derived(role === 'project_manager' || fewProjects ? '' : 'current');
  let statusFilter = $derived($page.url.searchParams.get('status')?.trim() ?? defaultStatus);
  let clientFilter = $derived($page.url.searchParams.get('client')?.trim() ?? '');
  useViewPreferences({
    scope: 'projects',
    user: () => `${$page.data.user?.id ?? ''}:${$page.data.user?.role ?? ''}`,
    url: () => $page.url,
    defaults: untrack(() => ({ search: '', statusFilter: defaultStatus })),
    query: { search: 'q', statusFilter: 'status' },
    get: () => ({ search, statusFilter }),
    set: (saved) => {
      search = saved.search;
      statusFilter = saved.statusFilter || ($page.url.searchParams.has('status') ? '' : defaultStatus);
    },
    validate: (saved) => ({
      ...saved,
      statusFilter: [
        '',
        'current',
        'active',
        'planned',
        'attention',
        'paused',
        'closing',
        'closed',
        'archived',
      ].includes(saved.statusFilter)
        ? saved.statusFilter
        : '',
    }),
  });
  let selectedAssignmentProjectId = $derived(
    typeof assignmentValues?.projectId === 'string'
      ? assignmentValues.projectId
      : ($page.url.searchParams.get('project') ?? ''),
  );
  let assignmentSearch = $state('');
  let assignmentProjectFilter = $state($page.url.searchParams.get('project')?.trim() ?? '');
  let assignmentWorkerFilter = $state($page.url.searchParams.get('worker')?.trim() ?? '');
  let assignmentForm: HTMLFormElement | undefined = $state();
  // #45: a manager's assignment only succeeds when the owner's cost and pay terms
  // already cover the dates. Check (yes/no only) before the manager submits.
  let assignmentTermsMissing = $state<string | null>(null);
  let assignmentTermsCheck = 0;
  async function checkAssignmentTerms(): Promise<void> {
    if (role !== 'project_manager' || !assignmentForm) return;
    const fields = new FormData(assignmentForm);
    const query = new URLSearchParams();
    for (const name of ['projectId', 'workerId', 'startsOn', 'endsOn'])
      query.set(name, String(fields.get(name) ?? ''));
    const check = ++assignmentTermsCheck;
    if (!query.get('projectId') || !query.get('workerId') || !query.get('startsOn')) {
      assignmentTermsMissing = null;
      return;
    }
    try {
      const response = await fetch(`${base}/app/projects/assignment-terms?${query}`, {
        headers: { accept: 'application/json' },
      });
      const result = response.ok ? ((await response.json()) as { covered?: boolean }) : null;
      if (check !== assignmentTermsCheck) return;
      const workerSelect = assignmentForm?.elements.namedItem('workerId');
      const workerLabel =
        workerSelect instanceof HTMLSelectElement
          ? (workerSelect.selectedOptions[0]?.textContent ?? '').trim()
          : '';
      assignmentTermsMissing = result?.covered === false ? workerLabel || translate('Worker') : null;
    } catch {
      if (check === assignmentTermsCheck) assignmentTermsMissing = null;
    }
  }
  const normalizedLocale = $derived(normalizePortalLocale(locale));
  $effect(() => {
    assignmentProjectFilter = assignmentPage.url.searchParams.get('project')?.trim() ?? '';
    assignmentWorkerFilter = assignmentPage.url.searchParams.get('worker')?.trim() ?? '';
  });
  beforeNavigate((navigation) => {
    if (navigation.willUnload) return;
    if (
      !confirmDirtyForms(
        document.querySelector<HTMLElement>('[data-assistant-project-section]'),
        translate('Discard unsaved changes?'),
      )
    )
      navigation.cancel();
  });

  const isOwnerOrFinance = $derived(role === 'owner_admin' || role === 'finance_admin');
  const canCreateProject = $derived(isOwnerOrFinance && capabilities.canCreateProject === true);
  const canTransitionProject = $derived(
    isOwnerOrFinance && capabilities.canTransitionProject === true,
  );
  const canManageClients = $derived(isOwnerOrFinance && capabilities.canManageClients === true);
  const canManageAssignments = $derived(
    role === 'project_manager' && capabilities.canManageAssignments === true,
  );
  const normalizedSearch = $derived(operationalSearchText(search).trim());
  const ux = (key: Parameters<typeof projectUxText>[1], params?: Record<string, string | number>) =>
    projectUxText(normalizedLocale, key, params);
  const ux2 = (
    key: Parameters<typeof projectUxRound2Text>[1],
    params?: Record<string, string | number>,
  ) => projectUxRound2Text(normalizedLocale, key, params);

  function value(row: PortalRow, ...keys: string[]): string {
    for (const key of keys) {
      const candidate = row[key];
      if (candidate !== null && candidate !== undefined && String(candidate).trim()) {
        return String(candidate);
      }
    }
    return '';
  }

  function projectId(row: PortalRow): string {
    return value(row, 'id', 'project_id');
  }

  function projectName(row: PortalRow): string {
    return value(row, 'name', 'project_name') || translate('Unnamed project');
  }

  function projectNumber(row: PortalRow): string {
    return value(row, 'project_number', 'projectNumber') || translate('No project number');
  }

  function projectStatus(row: PortalRow): string {
    return value(row, 'status') || 'active';
  }

  function statusLabel(status: string): string {
    if (status === 'current') return ux('statusCurrent');
    return controlledValue?.('status', status) || translate(status);
  }

  function statusVariant(status: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
    switch (status) {
      case 'active':
        return 'success';
      case 'planned':
        return 'info';
      case 'paused':
      case 'closing':
        return 'warning';
      case 'closed':
      case 'archived':
        return 'neutral';
      default:
        return 'neutral';
    }
  }

  function clientLabel(row: PortalRow): string {
    return value(row, 'client_display_name', 'client_name', 'client_number');
  }

  function projectReference(row: PortalRow): string {
    return value(
      row,
      'cost_center_code',
      'cost_center',
      'project_cost_center',
      'po_number',
      'project_po_number',
      'po_reference',
    );
  }

  function projectSchedule(row: PortalRow): string {
    const start = value(row, 'start_date', 'planned_start_date');
    const end = value(row, 'planned_end_date', 'end_date');
    const timezone = value(row, 'timezone', 'site_timezone');
    const dates =
      start || end
        ? `${start ? formatProjectDate(start) : '—'} → ${end ? formatProjectDate(end) : ux('openEnded')}`
        : '';
    return [dates, timezone].filter(Boolean).join(' · ');
  }

  function formatProjectDate(raw: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(raw)) return raw;
    const date = new Date(`${raw}T00:00:00.000Z`);
    return Number.isNaN(date.getTime())
      ? raw
      : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
  }

  function assignmentDateContext(assignment: PortalRow): string {
    const start = value(assignment, 'starts_on', 'starts_at');
    const end = value(assignment, 'ends_on', 'ends_at');
    if (!start && !end) return '';
    return `${translate('Starts on')}: ${start ? formatProjectDate(start) : '—'} · ${translate('Ends on')}: ${end ? formatProjectDate(end) : ux('openEnded')}`;
  }

  function projectMatchesSummaryScope(project: PortalRow): boolean {
    const searchable = [
      projectNumber(project),
      projectName(project),
      clientLabel(project),
      projectReference(project),
    ].join(' ');
    return (
      (!normalizedSearch || operationalSearchText(searchable).includes(normalizedSearch)) &&
      (!clientFilter || clientId(project) === clientFilter)
    );
  }

  const visibleProjects = $derived.by(() => {
    return (projects ?? []).filter((project) => {
      const searchable = [
        projectNumber(project),
        projectName(project),
        clientLabel(project),
        projectReference(project),
      ]
        .join(' ')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/gu, '')
        .toLocaleLowerCase();
      const matchesSearch = !normalizedSearch || searchable.includes(normalizedSearch);
      const matchesStatus =
        !statusFilter ||
        (statusFilter === 'attention'
          ? ['paused', 'closing'].includes(projectStatus(project))
          : statusFilter === 'current'
            ? ['active', 'closing'].includes(projectStatus(project))
            : projectStatus(project) === statusFilter);
      const matchesClient = !clientFilter || clientId(project) === clientFilter;
      return matchesSearch && matchesStatus && matchesClient;
    });
  });

  const scopedSummaryProjects = $derived((projects ?? []).filter(projectMatchesSummaryScope));
  const activeCount = $derived(
    scopedSummaryProjects.filter((project) => projectStatus(project) === 'active').length,
  );
  const plannedCount = $derived(
    scopedSummaryProjects.filter((project) => projectStatus(project) === 'planned').length,
  );
  const attentionCount = $derived(
    scopedSummaryProjects.filter((project) =>
      ['paused', 'closing'].includes(projectStatus(project)),
    ).length,
  );
  const calendarProjects = $derived(
    visibleProjects.filter((project) => value(project, 'start_date', 'planned_start_date')),
  );
  const projectsWithoutCalendarStart = $derived(visibleProjects.length - calendarProjects.length);
  const assignableProjects = $derived(
    (projects ?? []).filter(
      (project) =>
        ['active', 'planned', 'paused'].includes(projectStatus(project)) &&
        Boolean(projectId(project)),
    ),
  );
  const assignableProjectIds = $derived(new Set(assignableProjects.map(projectId)));
  const assignmentProblem = $derived(
    assignmentFormData?.actionName === 'assignWorker' && assignmentFormData.code
      ? assignmentFormData
      : undefined,
  );
  const assignmentRecordProblem = $derived(
    assignmentFormData?.code &&
      ['updateAssignment', 'removeAssignment', 'deleteAssignment'].includes(
        assignmentFormData.actionName ?? '',
      )
      ? assignmentFormData
      : undefined,
  );
  const assignmentRecordValues = $derived(
    assignmentRecordProblem ? assignmentFormData?.values : undefined,
  );
  const selectedAssignmentProject = $derived(
    (projects ?? []).find((project) => projectId(project) === selectedAssignmentProjectId),
  );
  const unavailableSelectedProject = $derived.by(() => {
    if (!selectedAssignmentProjectId || assignableProjectIds.has(selectedAssignmentProjectId))
      return null;
    if (selectedAssignmentProject) return selectedAssignmentProject;
    if (
      assignmentProblem?.code === 'PROJECT_ASSIGNMENT_BLOCKED_STATUS' &&
      assignmentValues?.projectId === selectedAssignmentProjectId
    )
      return {
        id: selectedAssignmentProjectId,
        name: String(assignmentProblem.params.projectName ?? ''),
        status: String(assignmentProblem.params.status ?? ''),
      } satisfies PortalRow;
    return null;
  });
  const blockedAssignmentStatus = $derived(
    unavailableSelectedProject &&
      !['active', 'planned', 'paused'].includes(projectStatus(unavailableSelectedProject)),
  );
  const blockedAssignmentWarning = $derived(
    blockedAssignmentStatus && unavailableSelectedProject
      ? ({
          code: 'PROJECT_ASSIGNMENT_BLOCKED_STATUS',
          messageKey: 'problem.project.assignmentBlockedStatus',
          params: {
            projectName: projectName(unavailableSelectedProject),
            status: statusLabel(projectStatus(unavailableSelectedProject)),
          },
          fieldErrors: {},
          remedies: [{ id: 'contact_project_owner' }],
          correlationId: '',
        } satisfies ProblemData)
      : null,
  );
  const displayedAssignmentProblem = $derived(
    assignmentProblem
      ? {
          ...assignmentProblem,
          params: {
            ...assignmentProblem.params,
            ...(assignmentProblem.params.status
              ? { status: statusLabel(String(assignmentProblem.params.status)) }
              : {}),
          },
        }
      : null,
  );

  $effect(() => {
    if (assignmentFormData?.actionName !== 'assignWorker' || !assignmentForm) return;
    const errors = assignmentFormData.fieldErrors ?? assignmentFormData.fields;
    if (errors) reportFormFieldErrors(assignmentForm, errors);
  });
  let focusedAssignmentProblemId = '';
  $effect(() => {
    const correlationId = assignmentProblem?.correlationId;
    if (!correlationId || correlationId === focusedAssignmentProblemId || !assignmentForm) return;
    focusedAssignmentProblemId = correlationId;
    void tick().then(() => {
      const target =
        assignmentForm?.querySelector<HTMLElement>('[data-validation-summary]') ??
        assignmentForm?.querySelector<HTMLElement>('[data-ui="problem-notice"][data-kind="error"]');
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'center', inline: 'nearest' });
    });
  });
  let focusedAssignmentRecordProblemId = '';
  $effect(() => {
    const problem = assignmentRecordProblem;
    const correlationId = problem?.correlationId;
    if (!correlationId || correlationId === focusedAssignmentRecordProblemId) return;
    focusedAssignmentRecordProblemId = correlationId;
    void tick().then(() => {
      const assignmentId = String(problem.values?.assignmentId ?? '');
      const form = Array.from(
        document.querySelectorAll<HTMLFormElement>(
          `#project-assignment-list form[action*="/${problem.actionName}"]`,
        ),
      ).find(
        (candidate) =>
          candidate.querySelector<HTMLInputElement>('input[name="assignmentId"]')?.value ===
          assignmentId,
      );
      const errors = problem.fieldErrors ?? problem.fields;
      if (form && errors) reportFormFieldErrors(form, errors);
      const target =
        form?.querySelector<HTMLElement>('[data-validation-summary]') ??
        document.querySelector<HTMLElement>(
          '#project-assignment-list [data-ui="problem-notice"][data-kind="error"]',
        );
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'center', inline: 'nearest' });
    });
  });
  const activeAssignments = $derived(
    (assignments ?? []).filter(
      (assignment) =>
        value(assignment, 'status') === 'active' &&
        assignableProjectIds.has(value(assignment, 'project_id')),
    ),
  );
  const assignmentProjectById = $derived(
    new Map((projects ?? []).map((project) => [projectId(project), project])),
  );
  const assignmentProjectOptions = $derived.by(() =>
    [...new Set(activeAssignments.map((assignment) => value(assignment, 'project_id')))]
      .map((id) => assignmentProjectById.get(id))
      .filter((project): project is PortalRow => Boolean(project)),
  );
  const assignmentWorkerOptions = $derived.by(() =>
    [...new Set(activeAssignments.map((assignment) => value(assignment, 'user_id', 'worker_id')))]
      .map((id) => (workers ?? []).find((worker) => value(worker, 'id') === id))
      .filter((worker): worker is PortalRow => Boolean(worker)),
  );
  const filteredActiveAssignments = $derived.by(() =>
    activeAssignments.filter((assignment) =>
      publishedAssignmentMatches(
        assignment,
        assignmentProjectById.get(value(assignment, 'project_id')),
        {
          search: assignmentSearch,
          projectId: assignmentProjectFilter,
          workerId: assignmentWorkerFilter,
        },
      ),
    ),
  );
  const activeAssignmentTotal = $derived(
    peopleLoaded
      ? activeAssignments.length
      : [...assignableProjectIds].reduce(
          (sum, id) => sum + Number(assignmentCounts[id]?.active ?? 0),
          0,
        ),
  );
  // Workers and assignments load with the workflow URL the first time a panel opens.
  let peopleLoading = $state(false);
  async function loadPeopleFor(event: Event, workflow: 'assign-worker' | 'update-assignment') {
    if (peopleLoaded || peopleLoading || !(event.currentTarget as HTMLDetailsElement).open) return;
    peopleLoading = true;
    try {
      const url = new URL(assignmentPage.url);
      url.searchParams.set('action', workflow);
      await goto(url, { replaceState: true, noScroll: true, keepFocus: true });
    } finally {
      peopleLoading = false;
    }
  }
  const ASSIGNMENT_RENDER_STEP = 25;
  let assignmentRenderLimit = $state(ASSIGNMENT_RENDER_STEP);
  function activeWorkerCountForProject(project: PortalRow): number {
    if (!peopleLoaded) return Number(assignmentCounts[projectId(project)]?.workers ?? 0);
    return new Set(
      (assignments ?? [])
        .filter(
          (assignment) =>
            value(assignment, 'project_id') === projectId(project) &&
            value(assignment, 'status') === 'active',
        )
        .map((assignment) => value(assignment, 'user_id', 'worker_id'))
        .filter(Boolean),
    ).size;
  }

  function assignmentUpdateRequested(assignment: PortalRow): boolean {
    const assignmentId = value(assignment, 'id');
    if (
      assignmentRecordProblem?.actionName === 'updateAssignment' &&
      String(assignmentRecordValues?.assignmentId ?? '') === assignmentId
    )
      return true;
    return (
      assignmentPage.url.searchParams.get('action') === 'update-assignment' &&
      assignmentPage.url.searchParams.get('worker') === value(assignment, 'user_id', 'worker_id')
    );
  }
  const assignmentRecordContext = $derived.by(() => {
    const assignmentId = String(assignmentRecordValues?.assignmentId ?? '');
    const assignment = (assignments ?? []).find((row) => value(row, 'id') === assignmentId);
    if (!assignment) return '';
    return [
      value(assignment, 'project_number'),
      value(assignment, 'project_name'),
      value(assignment, 'worker_name'),
    ]
      .filter(Boolean)
      .join(' · ');
  });

  const projectCardRows = $derived.by((): TableCardRow[] =>
    projectPage.map((project) => {
      const id = projectId(project);
      const label = `${projectNumber(project)} · ${projectName(project)}`;
      return {
        id,
        cells: [
          {
            label: translate('Project'),
            value: label,
          },
          { label: translate('Client'), value: clientLabel(project) || translate('Not assigned') },
          { label: translate('Status'), value: statusLabel(projectStatus(project)) },
          { label: ux2('activeTeam'), value: String(activeWorkerCountForProject(project)),
            ...(id ? {href: projectHref(project) + '&tab=team', ariaLabel: ux2('activeTeam') + ' · ' + label} : {}) },
          {
            label: translate('Schedule'),
            value: projectSchedule(project) || translate('Not scheduled'),
            ...(id && isOwnerOrFinance ? {href: projectHref(project) + '&tab=settings&group=details', ariaLabel: translate('Schedule') + ' · ' + label} : {}),
          },
        ],
        ...(id
          ? {
              href: projectHref(project),
              linkLabel: translate('Open project'),
              linkAriaLabel: `${translate('Open project')}: ${label}`,
              secondaryActions: projectShortcuts(project),
            }
          : {}),
      };
    }),
  );

  const showPrimaryAction = $derived(
    Boolean(
      primaryAction &&
      (primaryAction.href || primaryAction.onactivate) &&
      (primaryAction.scope !== 'management' || isOwnerOrFinance) &&
      (primaryAction.scope !== 'management' || canCreateProject),
    ),
  );

  function projectHref(row: PortalRow): string {
    return `${base}/app/projects/${encodeURIComponent(projectId(row))}?lang=${encodeURIComponent(locale)}`;
  }

  function projectStatusHref(status: string): string {
    const params = new URLSearchParams();
    params.set('lang', locale);
    params.set('status', status);
    if (search) params.set('q', search);
    if (clientFilter) params.set('client', clientFilter);
    return `${base}/app/projects?${params.toString()}#section-card-authorized-projects-title`;
  }

  function clientId(row: PortalRow): string {
    return value(row, 'client_id', 'clientId');
  }

  const clientOptions = $derived.by(() => {
    // Rebuilt within this derivation; only the resulting array becomes reactive data.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const options = new Map<string, string>();
    for (const project of projects ?? []) {
      const id = clientId(project);
      const label = clientLabel(project);
      if (id && label) options.set(id, label);
    }
    return [...options.entries()].sort((left, right) => left[1].localeCompare(right[1]));
  });
  const clientFilterLabel = $derived(
    clientOptions.find(([id]) => id === clientFilter)?.[1] ?? clientFilter,
  );

  function projectShortcuts(
    row: PortalRow,
  ): Array<{ label: string; href: string; ariaLabel: string }> {
    const id = projectId(row);
    if (!id) return [];
    const detail = projectHref(row);
    const context = `${projectNumber(row)} · ${projectName(row)}`;
    return [
      {
        label: ux('work'),
        href: `${base}/app/time?project=${encodeURIComponent(id)}&lang=${encodeURIComponent(locale)}`,
        ariaLabel: `${ux('work')}: ${context}`,
      },
      { label: ux('team'), href: `${detail}&tab=team`, ariaLabel: `${ux('team')}: ${context}` },
    ];
  }

  function lifecycleActions(row: PortalRow): readonly ProjectLifecycleAction[] {
    return getProjectLifecycleActions?.(row) ?? [];
  }

  function lifecycleFields(action: ProjectLifecycleAction): Array<[string, string | number]> {
    const entries = Object.entries(action.fields ?? {}) as Array<[string, unknown]>;
    return entries.filter((entry): entry is [string, string | number] => {
      const [name, fieldValue] = entry;
      return (
        /^[A-Za-z][A-Za-z0-9_-]*$/.test(name) &&
        (typeof fieldValue === 'string' ||
          (typeof fieldValue === 'number' && Number.isFinite(fieldValue)))
      );
    });
  }

  function lifecycleAssignmentWarning(
    project: PortalRow,
    action: ProjectLifecycleAction,
  ): ProblemData | null {
    const targetStatus = action.fields?.status;
    if (targetStatus !== 'closing' && targetStatus !== 'closed') return null;
    return {
      code: 'WARNING_PROJECT_LIFECYCLE_ASSIGNMENTS',
      messageKey: 'problem.warning.projectLifecycleAssignments',
      message: `${projectName(project)}: ${statusLabel(targetStatus)} prevents new assignments. Review the project and assignments before continuing.`,
      params: { projectName: projectName(project), status: targetStatus },
      fieldErrors: {},
      remedies: [{ id: 'review_project' }, { id: 'review_assignments' }],
      correlationId: '',
    };
  }

  function activatePrimaryAction(): void {
    primaryAction?.onactivate?.();
  }
  function clearAssignmentFilters(): void {
    assignmentSearch = emptyPublishedAssignmentFilters.search;
    assignmentProjectFilter = emptyPublishedAssignmentFilters.projectId;
    assignmentWorkerFilter = emptyPublishedAssignmentFilters.workerId;
  }
  let projectPage = $state<typeof visibleProjects>([]);
</script>

<div class="project-section" data-ui="project-section" data-assistant-project-section>
  <header class="project-section__context">
    <div>
      <p class="project-section__eyebrow">{translate('Project workspace')}</p>
      <h2>{translate('Projects')}</h2>
      <p>{translate('Review project identity, status, schedule and operational scope.')}</p>
    </div>
    <div class="project-section__context-note">
      <strong>{ux(visibleProjects.length === 1 ? 'showingOne' : 'showing', { count: visibleProjects.length })}</strong>
      <span>{ux('projectShortcuts')}</span>
    </div>
  </header>

  {#if !fewProjects}
  <div class="project-section__attention" aria-label={translate('Project attention summary')}>
    <a
      class="project-section__attention-card"
      aria-current={statusFilter === 'active' ? 'page' : undefined}
      href={projectStatusHref('active')}
    >
      <span>{translate('Active')}</span>
      <strong>{activeCount}</strong>
      <small>{translate('Operational projects')}</small>
    </a>
    <a
      class="project-section__attention-card"
      aria-current={statusFilter === 'planned' ? 'page' : undefined}
      href={projectStatusHref('planned')}
    >
      <span>{translate('Planned')}</span>
      <strong>{plannedCount}</strong>
      <small>{translate('Preparing to start')}</small>
    </a>
    <a
      class="project-section__attention-card project-section__attention-card--notice"
      aria-current={statusFilter === 'attention' ? 'page' : undefined}
      href={projectStatusHref('attention')}
    >
      <span>{translate('Needs attention')}</span>
      <strong>{attentionCount}</strong>
      <small>{translate('Paused or closing')}</small>
    </a>
  </div>
  {/if}

  {#if !fewProjects}<p class="project-section__summary-help">{ux2('projectDateContext')}</p>{/if}

  <!-- T86: with three projects or fewer the filters fold away so the project itself comes first (phone). -->
  <details
    class="project-section__filters-fold"
    open={!fewProjects || Boolean(search || statusFilter || clientFilter)}
  >
  <summary class="secondary-button">{translate('Filter projects')}</summary>
  <form
    class="project-section__filters"
    method="GET"
    action={`${base}/app/projects`}
    aria-label={translate('Filter projects')}
  >
    <input type="hidden" name="lang" value={locale} />
    <label>
      <span>{translate('Search projects')}</span>
      <input
        name="q"
        bind:value={search}
        type="search"
        placeholder={translate('Project, client or reference')}
      />
    </label>
    <label>
      <span>{translate('Status')}</span>
      <select name="status" bind:value={statusFilter}>
        <option value="">{translate('All statuses')}</option>
        <option value="current">{ux('statusCurrent')}</option>
        <option value="active">{translate('Active')}</option>
        <option value="planned">{translate('Planned')}</option>
        <option value="attention">{translate('Needs attention')}</option>
        <option value="paused">{translate('Paused')}</option>
        <option value="closing">{translate('Closing')}</option>
        <option value="closed">{translate('Closed')}</option>
        <option value="archived">{translate('Archived')}</option>
      </select>
    </label>
    <label>
      <span>{translate('Client')}</span>
      <select name="client" bind:value={clientFilter} data-project-client-filter>
        <option value="">{translate('All clients')}</option>
        {#each clientOptions as [id, label]}
          <option value={id}>{label}</option>
        {/each}
      </select>
    </label>
    <button type="submit" class="secondary-button">{translate('Apply filters')}</button>
    <a class="secondary-button" href={`${base}/app/projects?lang=${locale}&q=&status=&client=`}
      >{translate('Clear filters')}</a
    >
  </form>
  </details>
  <div class="project-section__filter-summary" aria-live="polite">
    <span>{ux(visibleProjects.length === 1 ? 'showingOne' : 'showing', { count: visibleProjects.length })}</span>
    {#if search || statusFilter || clientFilter}
      <span class="project-section__filter-chip"
        >{search ? `“${search}”` : ''}{search && (statusFilter || clientFilter)
          ? ' · '
          : ''}{statusFilter ? statusLabel(statusFilter) : ''}{statusFilter && clientFilter
          ? ' · '
          : ''}{clientFilterLabel}</span
      >
      <a
        class="project-section__filter-reset"
        href={`${base}/app/projects?lang=${locale}&q=&status=&client=`}
      >
        {ux('resetFilters')}
      </a>
    {/if}
  </div>

  <details use:disclosure class="admin-details" data-project-calendar>
    <summary class="secondary-button">{translate('Project calendar')}</summary>
    <PlanningCalendar
      agendaId="project-register"
      {translate}
      {locale}
      events={calendarProjects.map((project) => ({
        id: projectId(project),
        title: `${projectNumber(project)} · ${projectName(project)}`,
        startsAt: value(project, 'start_date', 'planned_start_date'),
        endsAt: value(project, 'planned_end_date', 'end_date') || undefined,
        href: projectHref(project),
      }))}
    />
    <p class="form-help" aria-live="polite">
      {ux2('projectsHaveCalendarStart', {
        scheduled: calendarProjects.length,
        unscheduled: projectsWithoutCalendarStart,
      })}
      {translate('Open a project from the calendar to review its dates, team and planning.')}
    </p>
  </details>

  <SectionCard title={translate('Authorized projects')} class="project-section__list-surface">
    <RecordBrowser
      rows={visibleProjects}
      bind:visible={projectPage}
      {translate}
      label="Project"
      filtersEnabled={false}
      showEmpty={false}
    />
    {#if !visibleProjects.length}
      <div class="project-section__empty" role="status">
        <strong>{translate('No projects found')}</strong>
        <span>{ux('noMatches')}</span>
        {#if search || statusFilter || clientFilter}
          <a
            class="secondary-button"
            href={`${base}/app/projects?lang=${locale}&q=&status=&client=`}
          >
            {ux('resetFilters')}
          </a>
        {/if}
      </div>
    {:else}
      <TableRegion
        ariaLabel={translate('Authorized projects list')}
        mobileMode="cards"
        cardRows={projectCardRows}
      >
        <table class="project-section__table">
          <caption class="sr-only">{translate('Authorized projects')}</caption>
          <thead>
            <tr>
              <th scope="col">{translate('Project')}</th>
              <th scope="col">{translate('Client')}</th>
              <th scope="col">{translate('Status')}</th>
              <th scope="col">{translate('Schedule')}</th>
              <th scope="col">{ux2('activeTeam')}</th>
              <th scope="col">{ux('projectShortcuts')}</th>
              {#if canTransitionProject}<th scope="col">{translate('Actions')}</th>{/if}
            </tr>
          </thead>
          <tbody>
            {#each projectPage as project}
              {@const status = projectStatus(project)}
              {@const actions = lifecycleActions(project)}
              {@const shortcuts = projectShortcuts(project)}
              <tr data-project-row={projectId(project)} data-project-client={clientId(project)}>
                <td>
                  {#if projectId(project)}
                    <a class="project-section__project-link" href={projectHref(project)}>
                      <strong>{projectNumber(project)}</strong>
                      <span>{projectName(project)}</span>
                    </a>
                    {#if canManageAssignments && assignableProjectIds.has(projectId(project))}
                      <a
                        class="project-section__assign-link"
                        href={`${base}/app/projects?action=assign-worker&project=${encodeURIComponent(projectId(project))}&lang=${encodeURIComponent(locale)}#project-assignment`}
                        >{translate('Assign worker')}</a
                      >
                    {/if}
                  {:else}
                    <strong>{projectNumber(project)}</strong>
                    <span>{projectName(project)}</span>
                  {/if}
                </td>
                <td>
                  <span>{clientLabel(project) || translate('Not assigned')}</span>
                  {#if projectReference(project)}<small>{projectReference(project)}</small>{/if}
                </td>
                <td>
                  <StatusBadge variant={statusVariant(status)} text={statusLabel(status)} />
                </td>
                <td>
                  {#if projectId(project) && isOwnerOrFinance}
                    <a href={projectHref(project) + '&tab=settings&group=details'}>{projectSchedule(project) || translate('Not scheduled')}</a>
                  {:else}{projectSchedule(project) || translate('Not scheduled')}{/if}
                </td>
                <td>
                  {#if projectId(project)}
                    <a href={projectHref(project) + '&tab=team'} aria-label={ux2('activeTeam') + ' · ' + projectName(project)}>{activeWorkerCountForProject(project)}</a>
                  {:else}{activeWorkerCountForProject(project)}{/if}
                </td>
                <td class="project-section__shortcut-cell">
                  <nav aria-label={`${ux('projectShortcuts')}: ${projectName(project)}`}>
                    {#each shortcuts as shortcut}
                      <a href={shortcut.href}>{shortcut.label}</a>
                    {/each}
                  </nav>
                </td>
                {#if canTransitionProject}
                  <td>
                    {#if actions.length > 0}
                      <details use:disclosure class="project-section__actions">
                        <summary>{translate('Actions')}</summary>
                        <div>
                          {#each actions as action}
                            {@const warning = lifecycleAssignmentWarning(project, action)}
                            <form method="POST" action={action.action}>
                              <input type="hidden" name="projectId" value={projectId(project)} />
                              <input
                                type="hidden"
                                name="version"
                                value={value(project, 'version') || '1'}
                              />
                              {#each lifecycleFields(action) as [name, fieldValue]}
                                <input type="hidden" {name} value={String(fieldValue)} />
                              {/each}
                              {#if warning}
                                <ProblemNotice
                                  problem={warning}
                                  kind="warning"
                                  remedyLinks={{
                                    review_project: {
                                      label: portalText(
                                        normalizedLocale,
                                        'problem.remedy.reviewProjectStatus',
                                      ),
                                      href: projectHref(project),
                                    },
                                    review_assignments: {
                                      label: portalText(
                                        normalizedLocale,
                                        'problem.remedy.reviewAssignments',
                                      ),
                                      href: `${base}/app/projects?history=1#assignment-history`,
                                    },
                                  }}
                                />
                              {/if}
                              <label>
                                <span>{translate('Reason')}</span>
                                <input name="reason" />
                              </label>
                              <button
                                class={action.destructive ? 'danger' : 'secondary-button'}
                                type="submit"
                              >
                                {action.label}
                              </button>
                            </form>
                          {/each}
                          {#if isOwnerOrFinance}
                            <form
                              method="POST"
                              action="?/deleteProject"
                              onsubmit={(event) => {
                                if (
                                  !confirm(
                                    translate(
                                      'Delete this project? This will permanently remove it if it has no financial activity.',
                                    ),
                                  )
                                ) {
                                  event.preventDefault();
                                }
                              }}
                            >
                              <input type="hidden" name="projectId" value={projectId(project)} />
                              <button class="danger" type="submit">
                                {translate('Delete project')}
                              </button>
                            </form>
                          {/if}
                        </div>
                      </details>
                    {/if}
                  </td>
                {/if}
              </tr>
            {/each}
          </tbody>
        </table>
      </TableRegion>
    {/if}
  </SectionCard>

  {#if canManageAssignments && (assignableProjects.length > 0 || unavailableSelectedProject)}
    <section class="project-section__assignments" aria-label={translate('Project assignments')}>
      <details
        use:disclosure
        id="project-assignment"
        class="admin-details"
        data-project-workflow="assign-worker"
        open={$page.url.searchParams.get('action') === 'assign-worker' ||
          assignmentFormData?.actionName === 'assignWorker'}
        ontoggle={(event) => loadPeopleFor(event, 'assign-worker')}
      >
        <summary class="secondary-button">{translate('Assign worker')}</summary>
        {#if !peopleLoaded}
          <p class="form-help" role="status" data-people-loading>
            {scaleWindowText(normalizedLocale, 'loading')}
          </p>
        {:else}
        <form
          bind:this={assignmentForm}
          use:formValidation
          method="POST"
          action="?/assignWorker"
          onchange={checkAssignmentTerms}
          class="project-section__assignment-form"
          use:dirtyFormGuard={{ initialDirty: Boolean(assignmentProblem) }}
        >
          <h3>{translate('Assign worker')}</h3>
          {#if role === 'project_manager'}
            <!-- T39: staffing limits are stated before the PM fills the form. -->
            <p class="form-help project-section__assignment-help" role="note">
              {translate(
                'If a worker is not listed, ask the owner to assign them to a project you manage first.',
              )}
            </p>
          {/if}
          {#if displayedAssignmentProblem}
            <ProblemNotice
              problem={displayedAssignmentProblem}
              status={displayedAssignmentProblem.params.status
                ? portalText(normalizedLocale, 'Current status: {status}', {
                    status: String(displayedAssignmentProblem.params.status),
                  })
                : undefined}
              remedyLinks={{
                correct_fields: {
                  label: portalText(normalizedLocale, 'problem.remedy.correctFields'),
                },
                // #45: the finance-setup message already says to ask the owner.
                ...(displayedAssignmentProblem.code === 'ASSIGNMENT_FINANCE_SETUP_REQUIRED'
                  ? {}
                  : {
                      contact_project_owner: {
                        label: portalText(normalizedLocale, 'problem.remedy.contactOwner'),
                      },
                    }),
                review_assignments: {
                  label: portalText(normalizedLocale, 'problem.remedy.reviewAssignments'),
                  href: assignmentWorkflowHref(assignmentPage.url, 'updateAssignment'),
                },
                choose_available_worker: {
                  label: portalText(normalizedLocale, 'problem.remedy.chooseAvailableWorker'),
                },
              }}
            />
          {:else if blockedAssignmentWarning}
            <ProblemNotice
              problem={blockedAssignmentWarning}
              kind="warning"
              status={portalText(normalizedLocale, 'Current status: {status}', {
                status: String(blockedAssignmentWarning.params.status),
              })}
              remedyLinks={{
                contact_project_owner: {
                  label: portalText(normalizedLocale, 'problem.remedy.contactOwner'),
                },
              }}
            />
          {/if}
          <label>
            <span>{translate('Project')}</span>
            <select name="projectId" required bind:value={selectedAssignmentProjectId}>
              <option value="">{translate('Select project')}</option>
              {#each assignableProjects as project}
                <option value={projectId(project)}
                  >{projectNumber(project)} · {projectName(project)}</option
                >
              {/each}
              {#if unavailableSelectedProject}
                <option value={projectId(unavailableSelectedProject)} disabled>
                  {portalText(normalizedLocale, 'problem.project.unavailableOption', {
                    projectName: projectName(unavailableSelectedProject),
                    status: statusLabel(projectStatus(unavailableSelectedProject)),
                  })}
                </option>
              {/if}
            </select>
          </label>
          {#if selectedAssignmentProject}
            <p class="form-help">
              {projectSchedule(selectedAssignmentProject)}
              <a href={projectHref(selectedAssignmentProject)}>{translate('Open project')}</a>
            </p>
          {/if}
          <ExpertiseWorkerSelect
            {workers}
            {expertise}
            {workerExpertise}
            selectedWorkerId={typeof assignmentValues?.workerId === 'string'
              ? assignmentValues.workerId
              : ($page.url.searchParams.get('worker') ?? '')}
            {translate}
          />
          <label>
            <span>{translate('Starts on')}</span>
            <input
              name="startsOn"
              type="date"
              value={String(assignmentValues?.startsOn ?? '')}
              required
            />
          </label>
          <label>
            <span>{translate('Ends on (optional)')}</span>
            <input name="endsOn" type="date" value={String(assignmentValues?.endsOn ?? '')} />
          </label>
          {#if role !== 'project_manager'}
            <div class="form-help project-section__assignment-finance-handoff" role="status">
              <strong>{translate('Finance configuration')}</strong>
              <p>
                {translate(
                  'The assignment requires internal cost and compensation covering these dates. If they are missing, ask the project owner to set them before trying again.',
                )}
              </p>
            </div>
            <p class="form-help project-section__assignment-help">
              {translate(
                'If a worker is not listed, ask the owner to assign them to a project you manage first.',
              )}
            </p>
          {/if}
          {#if role === 'project_manager' && assignmentTermsMissing}
            <!-- #45: said before submitting, once (no second "contact the owner" line). -->
            <p class="form-help project-section__assignment-terms" role="status" data-assignment-terms-missing>
              {translate(
                'The owner has not set cost and pay terms for {name} on these dates yet. Ask the owner to set them, then assign.',
              ).replace('{name}', assignmentTermsMissing)}
            </p>
          {/if}
          <button
            type="submit"
            disabled={workers.length === 0 ||
              Boolean(blockedAssignmentStatus) ||
              (role === 'project_manager' && Boolean(assignmentTermsMissing))}
            >{translate('Assign')}</button
          >
        </form>
        {/if}
      </details>

      {#if activeAssignmentTotal > 0}
        <details
          use:disclosure
          id="project-assignment-list"
          class="admin-details"
          data-project-workflow="manage-assignment"
          open={['update-assignment', 'remove-assignment'].includes(
            assignmentPage.url.searchParams.get('action') ?? '',
          ) || Boolean(assignmentRecordProblem)}
          ontoggle={(event) => loadPeopleFor(event, 'update-assignment')}
        >
          <summary class="secondary-button">{translate('Update assignment')}</summary>
          {#if !peopleLoaded}
            <p class="form-help" role="status" data-people-loading>
              {scaleWindowText(normalizedLocale, 'loading')}
            </p>
          {:else}
          <div class="project-section__assignment-list">
            {#if assignmentRecordProblem}
              <ProblemNotice
                problem={assignmentRecordProblem}
                status={assignmentRecordContext || undefined}
                remedyLinks={{
                  correct_fields: {
                    label: portalText(normalizedLocale, 'problem.remedy.correctFields'),
                  },
                  review_assignments: {
                    label: portalText(normalizedLocale, 'problem.remedy.reviewAssignments'),
                    href: assignmentWorkflowHref(assignmentPage.url, 'updateAssignment'),
                  },
                  contact_project_owner: {
                    label: portalText(normalizedLocale, 'problem.remedy.contactOwner'),
                  },
                }}
              />
            {/if}
            <div class="project-section__assignment-filters" data-assignment-filters>
              <label>
                <span>{translate('Search assignments')}</span>
                <input
                  type="search"
                  bind:value={assignmentSearch}
                  placeholder={translate('Project, worker or reference')}
                  autocomplete="off"
                  data-assignment-search
                />
              </label>
              <label>
                <span>{translate('Project')}</span>
                <select bind:value={assignmentProjectFilter} data-assignment-project-filter>
                  <option value="">{translate('All projects')}</option>
                  {#each assignmentProjectOptions as project (projectId(project))}
                    <option value={projectId(project)}
                      >{projectNumber(project)} · {projectName(project)}</option
                    >
                  {/each}
                </select>
              </label>
              <label>
                <span>{translate('Worker')}</span>
                <select bind:value={assignmentWorkerFilter} data-assignment-worker-filter>
                  <option value="">{translate('All workers')}</option>
                  {#each assignmentWorkerOptions as worker (value(worker, 'id'))}
                    <option value={value(worker, 'id')}
                      >{personDisplayName(value(worker, 'name')) || value(worker, 'name')}</option
                    >
                  {/each}
                </select>
              </label>
              <button
                type="button"
                class="secondary-button"
                data-assignment-clear-filters
                disabled={!assignmentSearch && !assignmentProjectFilter && !assignmentWorkerFilter}
                onclick={clearAssignmentFilters}>{translate('Clear filters')}</button
              >
            </div>
            <p class="project-section__assignment-count" role="status" aria-live="polite">
              {ux2('assignmentResults', {
                shown: filteredActiveAssignments.length,
                total: activeAssignments.length,
              })}
            </p>
            {#if filteredActiveAssignments.length > 0}
              {#each filteredActiveAssignments.slice(0, Math.max(assignmentRenderLimit, filteredActiveAssignments.findIndex((row) => assignmentUpdateRequested(row)) + 1)) as assignment (value(assignment, 'id'))}
                {@const project = assignmentProjectById.get(value(assignment, 'project_id'))}
                <div
                  class="project-section__assignment-item"
                  data-assignment-id={value(assignment, 'id')}
                  data-project-id={value(assignment, 'project_id')}
                  data-worker-id={value(assignment, 'user_id', 'worker_id')}
                >
                  <h3>
                    {value(assignment, 'project_number')}{#if project}
                      {' '}· {projectName(project)}
                    {/if} · {personDisplayName(value(assignment, 'worker_name'))}
                  </h3>
                  {#if assignmentDateContext(assignment)}
                    <p class="project-section__assignment-dates">
                      {assignmentDateContext(assignment)}
                    </p>
                  {/if}
                  {#if project && projectReference(project)}
                    <p class="project-section__assignment-reference">
                      {translate('Project reference')}: {projectReference(project)}
                    </p>
                  {/if}
                  <details
                    use:disclosure
                    class="project-section__assignment-update"
                    open={assignmentUpdateRequested(assignment)}
                  >
                    <summary class="secondary-button">{ux2('editAssignmentDates')}</summary>
                    <form
                      method="POST"
                      action={assignmentFormAction(assignmentPage.url, 'updateAssignment')}
                      class="project-section__assignment-form"
                      data-project-workflow="update-assignment"
                      use:dirtyFormGuard={{
                        initialDirty: Boolean(
                          assignmentRecordProblem &&
                          assignmentFormData?.actionName === 'updateAssignment' &&
                          String(assignmentFormData.values?.assignmentId ?? '') ===
                            value(assignment, 'id'),
                        ),
                      }}
                    >
                      <input type="hidden" name="assignmentId" value={value(assignment, 'id')} />
                      <input
                        type="hidden"
                        name="version"
                        value={assignmentRetainedValue(
                          assignmentFormData,
                          'updateAssignment',
                          value(assignment, 'id'),
                          'version',
                          value(assignment, 'version') || '1',
                        )}
                      />
                      <label>
                        <span>{translate('Starts on')}</span>
                        <input
                          name="startsOn"
                          type="date"
                          value={assignmentRetainedValue(
                            assignmentFormData,
                            'updateAssignment',
                            value(assignment, 'id'),
                            'startsOn',
                            value(assignment, 'starts_on'),
                          )}
                          required
                        />
                      </label>
                      <label>
                        <span>{translate('Ends on')}</span>
                        <input
                          name="endsOn"
                          type="date"
                          value={assignmentRetainedValue(
                            assignmentFormData,
                            'updateAssignment',
                            value(assignment, 'id'),
                            'endsOn',
                            value(assignment, 'ends_on'),
                          )}
                        />
                      </label>
                      {#if value(assignment, 'assignment_role') !== 'supplier_coordinator'}
                        {@const roleValue = assignmentRetainedValue(
                          assignmentFormData,
                          'updateAssignment',
                          value(assignment, 'id'),
                          'assignmentRole',
                          value(assignment, 'assignment_role') || 'worker',
                        )}
                        <label>
                          <span>{translate('Role')}</span>
                          <select name="assignmentRole" data-assignment-role>
                            <option value="worker" selected={roleValue === 'worker'}
                              >{translate('Worker')}</option
                            >
                            {#if value(assignment, 'worker_account_role') === 'project_manager' || value(assignment, 'assignment_role') === 'project_manager'}
                              <option
                                value="project_manager"
                                selected={roleValue === 'project_manager'}
                                >{translate('Project manager')}</option
                              >
                            {/if}
                          </select>
                        </label>
                      {/if}
                      <button type="submit">{translate('Update assignment')}</button>
                    </form>
                  </details>
                  <details
                    use:disclosure
                    data-project-workflow="remove-assignment"
                    open={assignmentPage.url.searchParams.get('action') === 'remove-assignment'}
                  >
                    <summary class="secondary-button">{translate('Remove assignment')}</summary>
                    <form
                      method="POST"
                      action={assignmentFormAction(assignmentPage.url, 'removeAssignment')}
                      class="project-section__assignment-form"
                      use:dirtyFormGuard={{
                        initialDirty: Boolean(
                          assignmentRecordProblem &&
                          assignmentFormData?.actionName === 'removeAssignment' &&
                          String(assignmentFormData.values?.assignmentId ?? '') ===
                            value(assignment, 'id'),
                        ),
                      }}
                    >
                      <input type="hidden" name="assignmentId" value={value(assignment, 'id')} />
                      <input
                        type="hidden"
                        name="version"
                        value={assignmentRetainedValue(
                          assignmentFormData,
                          'removeAssignment',
                          value(assignment, 'id'),
                          'version',
                          value(assignment, 'version') || '1',
                        )}
                      />
                      <label>
                        <span>{translate('Removal reason')}</span>
                        <input
                          name="reason"
                          value={assignmentRetainedValue(
                            assignmentFormData,
                            'removeAssignment',
                            value(assignment, 'id'),
                            'reason',
                          )}
                          maxlength="2000"
                        />
                      </label>
                      <button type="submit" class="danger">{translate('Remove assignment')}</button>
                    </form>
                  </details>
                </div>
              {/each}
            {:else}
              <p
                class="project-section__assignment-empty"
                role="status"
                data-assignment-filter-empty
              >
                {translate('No assignments match these filters.')}
              </p>
            {/if}
            {#if filteredActiveAssignments.length > assignmentRenderLimit}
              <p class="project-section__assignment-count" data-assignment-window>
                {scaleWindowText(normalizedLocale, 'windowShowing', {
                  shown: assignmentRenderLimit,
                  total: filteredActiveAssignments.length,
                })}
                <button
                  type="button"
                  class="secondary-button"
                  data-assignment-show-more
                  onclick={() => (assignmentRenderLimit += ASSIGNMENT_RENDER_STEP)}
                  >{scaleWindowText(normalizedLocale, 'showMore')}</button
                >
              </p>
            {/if}
          </div>
          {/if}
        </details>
      {/if}
    </section>
  {/if}

  {#if showPrimaryAction && primaryAction}
    <div class="project-section__post-list-action">
      {#if primaryAction.href}
        <a class="primary-button project-section__primary" href={primaryAction.href}>
          {primaryAction.label}
        </a>
      {:else}
        <button
          class="primary-button project-section__primary"
          type="button"
          onclick={activatePrimaryAction}
        >
          {primaryAction.label}
        </button>
      {/if}
    </div>
  {/if}

  {#if canManageClients && clients.length > 0}
    <SectionCard title={translate('Clients')} collapsible class="project-section__client-surface">
      <div class="project-section__clients" data-client-directory>
        {#each clients as client}
          <article
            class="project-section__client"
            data-client-id={value(client, 'id', 'client_id')}
          >
            <div>
              <strong>{value(client, 'client_number') || translate('No client number')}</strong>
              <span
                >{value(client, 'display_name', 'legal_name') || translate('Unnamed client')}</span
              >
            </div>
            <StatusBadge
              variant={statusVariant(value(client, 'status') || 'active')}
              text={statusLabel(value(client, 'status') || 'active')}
            />
          </article>
        {/each}
      </div>
    </SectionCard>
  {/if}
</div>

<style>
  .project-section {
    display: grid;
    gap: 1.25rem;
  }

  .project-section__context {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 1rem;
    padding-block: 0.25rem;
  }

  .project-section__eyebrow {
    margin: 0 0 0.35rem;
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .project-section__context h2 {
    margin: 0;
    color: var(--portal-ink, #20201d);
    font-size: clamp(1.55rem, 2vw, 2rem);
    letter-spacing: -0.025em;
  }

  .project-section__context p:last-child {
    max-width: 42rem;
    margin: 0.4rem 0 0;
    color: var(--portal-muted, #67675f);
  }

  .project-section__context-note {
    display: grid;
    flex: 0 0 auto;
    gap: 0.25rem;
    padding: 0.7rem 0.85rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.65rem;
    background: var(--portal-surface, #fff);
    color: var(--portal-muted, #67675f);
    font-size: 0.78rem;
  }

  .project-section__context-note strong {
    color: var(--portal-ink, #20201d);
    font-variant-numeric: tabular-nums;
  }

  .project-section__summary-help {
    margin: -0.35rem 0 0;
    color: var(--portal-muted, #67675f);
    font-size: 0.8rem;
  }

  .project-section__primary {
    flex: 0 0 auto;
    min-height: 2.75rem;
  }

  .project-section__post-list-action {
    display: flex;
    justify-content: flex-end;
  }

  .project-section__assignments,
  .project-section__assignment-list {
    display: grid;
    gap: 0.8rem;
  }

  .project-section__assignment-filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
    align-items: end;
    gap: 0.75rem;
    padding: 0.85rem;
    border: 1px solid var(--portal-border, #d9ddd8);
    border-radius: 0.65rem;
    background: var(--portal-surface, #fff);
  }

  .project-section__assignment-filters label {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }

  .project-section__assignment-filters input,
  .project-section__assignment-filters select,
  .project-section__assignment-filters button {
    box-sizing: border-box;
    width: 100%;
    min-height: 2.75rem;
  }

  .project-section__assignment-reference,
  .project-section__assignment-dates,
  .project-section__assignment-empty,
  .project-section__assignment-count {
    margin: 0.3rem 0 0;
    color: var(--portal-muted, #67675f);
  }

  .project-section__assignment-item h3 {
    margin: 0.35rem 0;
    overflow-wrap: anywhere;
  }

  .project-section__assignment-update > summary {
    width: fit-content;
    min-height: var(--ja-target-min, 2.75rem);
    cursor: pointer;
  }

  .project-section__assignment-update {
    margin-top: 0.55rem;
  }

  .project-section__assignment-form {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
    gap: 0.8rem;
    padding: 1rem 0;
  }

  .project-section__assignment-form h3,
  .project-section__assignment-finance-handoff,
  .project-section__assignment-help {
    grid-column: 1 / -1;
  }

  .project-section__assignment-terms {
    grid-column: 1 / -1;
    padding: 0.7rem 0.9rem;
    border: 1px solid #e0b35a;
    border-radius: 0.5rem;
    background: #fff6e3;
    color: #5c3b00;
  }

  .project-section__assignment-finance-handoff {
    padding: 0.8rem 1rem;
    border: 1px solid var(--portal-border, #d9ddd8);
    border-radius: 0.5rem;
    background: var(--portal-surface, #fff);
  }

  .project-section__assignment-finance-handoff p {
    margin: 0.3rem 0 0;
  }

  .project-section__assignment-form label {
    display: grid;
    gap: 0.4rem;
    min-width: 0;
  }

  .project-section__assignment-form select,
  .project-section__assignment-form input,
  .project-section__assignment-form button {
    box-sizing: border-box;
    width: 100%;
    min-height: 2.75rem;
  }

  .project-section__assignment-item {
    border-top: 1px solid var(--portal-border, #d9ddd8);
    padding-top: 0.8rem;
  }

  .project-section__assign-link {
    display: inline-block;
    margin-top: 0.3rem;
    min-height: 2.75rem;
    padding-block: 0.6rem;
  }

  .project-section__attention {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.75rem;
  }

  .project-section__attention-card {
    display: grid;
    gap: 0.22rem;
    min-height: 6rem;
    padding: 0.9rem 1rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.75rem;
    background: var(--portal-surface, #fff);
    color: inherit;
    cursor: pointer;
    font: inherit;
    text-align: left;
    text-decoration: none;
  }

  .project-section__attention-card:hover,
  .project-section__attention-card:focus-visible,
  .project-section__attention-card[aria-current='page'] {
    border-color: var(--portal-accent, #706e66);
    outline: 3px solid color-mix(in srgb, var(--portal-accent, #706e66) 20%, transparent);
    outline-offset: 1px;
  }

  .project-section__attention-card--notice {
    border-color: color-mix(
      in srgb,
      var(--portal-warning, #b7791f) 38%,
      var(--portal-border, #dfdedc)
    );
  }

  .project-section__attention-card span,
  .project-section__attention-card small {
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
  }

  .project-section__attention-card strong {
    color: var(--portal-ink, #20201d);
    font-size: 1.45rem;
    font-variant-numeric: tabular-nums;
  }

  .project-section__filters {
    display: grid;
    grid-template-columns: minmax(14rem, 2fr) repeat(3, minmax(8rem, 1fr)) auto;
    gap: 0.75rem;
    padding: 0.9rem 1rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.75rem;
    background: color-mix(in srgb, var(--portal-surface, #fff) 92%, var(--portal-wash, #f2f2f1));
  }

  .project-section__filters label,
  .project-section__actions label {
    display: grid;
    gap: 0.35rem;
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    font-weight: 650;
  }

  .project-section__filters input,
  .project-section__filters select,
  .project-section__actions input {
    min-height: var(--ja-target-min, 2.75rem);
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--portal-border-strong, #c4c4bf);
    border-radius: 0.5rem;
    background: var(--portal-surface, #fff);
    color: var(--portal-ink, #20201d);
    font: inherit;
  }

  .project-section__filter-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
    margin-top: -0.35rem;
    color: var(--portal-muted, #67675f);
    font-size: 0.8rem;
  }

  .project-section__filter-chip {
    max-width: 100%;
    overflow-wrap: anywhere;
    padding: 0.25rem 0.55rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 999px;
    background: var(--portal-surface, #fff);
  }

  .project-section__filter-reset,
  .project-section__shortcut-cell a {
    color: var(--portal-accent, #53524c);
    text-decoration: underline;
    text-underline-offset: 0.16em;
  }

  .project-section__filter-reset {
    min-height: var(--ja-target-min, 2.75rem);
    display: inline-flex;
    align-items: center;
  }

  .project-section__table {
    width: 100%;
    border-collapse: collapse;
  }

  .project-section__table th,
  .project-section__table td {
    padding: 0.85rem 0.75rem;
    border-bottom: 1px solid var(--portal-border, #dfdedc);
    text-align: left;
    vertical-align: top;
  }

  .project-section__table th {
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .project-section__table td {
    color: var(--portal-ink, #20201d);
    font-size: 0.9rem;
  }

  .project-section__table td > span,
  .project-section__table td > small,
  .project-section__project-link {
    display: grid;
    gap: 0.2rem;
  }

  .project-section__table td > small {
    margin-top: 0.25rem;
    color: var(--portal-muted, #67675f);
  }

  .project-section__project-link {
    color: var(--portal-ink, #20201d);
    text-decoration: none;
  }

  .project-section__project-link strong {
    color: var(--portal-accent, #53524c);
  }

  .project-section__shortcut-cell nav {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.65rem;
  }

  .project-section__shortcut-cell a {
    display: inline-flex;
    min-height: 2.75rem;
    align-items: center;
    font-size: 0.8rem;
    font-weight: 700;
  }

  .project-section__project-link:focus-visible,
  .project-section__actions summary:focus-visible,
  .project-section__filters input:focus-visible,
  .project-section__filters select:focus-visible,
  .project-section__actions input:focus-visible,
  .project-section__actions button:focus-visible {
    outline: 3px solid color-mix(in srgb, var(--portal-accent, #53524c) 32%, transparent);
    outline-offset: 2px;
  }

  .project-section__actions {
    position: relative;
    min-width: 9rem;
  }

  .project-section__actions summary {
    min-height: var(--ja-target-min, 2.75rem);
    display: inline-flex;
    align-items: center;
    width: fit-content;
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--portal-border-strong, #c4c4bf);
    border-radius: 0.45rem;
    color: var(--portal-ink, #20201d);
    cursor: pointer;
    font-size: 0.82rem;
    font-weight: 700;
    list-style: none;
  }

  .project-section__actions summary::-webkit-details-marker {
    display: none;
  }

  .project-section__actions > div {
    display: grid;
    gap: 0.7rem;
    min-width: 15rem;
    margin-top: 0.5rem;
    padding: 0.75rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.6rem;
    background: var(--portal-surface, #fff);
    box-shadow: 0 0.4rem 1.2rem rgb(15 23 42 / 9%);
  }

  .project-section__actions form {
    display: grid;
    gap: 0.5rem;
  }

  .project-section__actions button {
    min-height: var(--ja-target-min, 2.75rem);
  }

  .project-section__empty span {
    color: var(--portal-muted, #67675f);
  }

  .project-section__empty {
    display: grid;
    gap: 0.3rem;
    padding: 1.25rem 0.5rem;
    text-align: center;
  }

  .project-section__clients {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    gap: 0.75rem;
  }

  .project-section__client {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.9rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.6rem;
  }

  .project-section__client > div {
    display: grid;
    gap: 0.2rem;
  }

  .project-section__client span {
    color: var(--portal-muted, #67675f);
  }

  @media (max-width: 52rem) {
    .project-section__context {
      align-items: flex-start;
      flex-direction: column;
    }

    .project-section__context-note {
      width: 100%;
      box-sizing: border-box;
    }

    .project-section__primary {
      width: 100%;
    }

    .project-section__post-list-action {
      justify-content: stretch;
    }

    .project-section__filters {
      grid-template-columns: 1fr;
    }
  }

  .project-section__filters-fold {
    display: grid;
    gap: 0.75rem;
  }
  .project-section__filters-fold > summary {
    justify-self: start;
    cursor: pointer;
  }
  .project-section__filters-fold[open] > summary {
    display: none;
  }

  @media (max-width: 36rem) {
    /* T86: the shell already shows the "Projects" title; the duplicate heading,
       description and "Showing n" note pushed the project ~2 screens down. */
    .project-section__context,
    .project-section__summary-help {
      display: none;
    }
    .project-section__attention {
      grid-template-columns: 1fr;
    }

    .project-section__attention-card {
      min-height: auto;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .project-section * {
      scroll-behavior: auto;
    }
  }
</style>
