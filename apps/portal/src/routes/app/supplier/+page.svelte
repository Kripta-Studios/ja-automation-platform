<script lang="ts">
  import { supplierExpenseText } from '$lib/portal/supplier-expense-copy';
  import DirectionIcon from '$lib/portal/ui/DirectionIcon.svelte';
  import TimeIntervalFields from '$lib/portal/ui/TimeIntervalFields.svelte';
  import { durationMinutes, localToday } from '$lib/portal/ui/time-entry-clock';
  import { supplierRosterForDate, supplierRosterOutsideDate } from '$lib/portal/supplier-roster';
  import {
    supplierCopyLastWeek,
    supplierDayChecks,
    shiftIsoDate,
    supplierRecordedMinutes,
    supplierWeekTotals,
    validSupplierPersonHours,
  } from '$lib/portal/supplier-person-hours';
  import { formatDecimalHours } from '$lib/portal/sections/time-entry-actions';
  import { parseHoursText } from '$lib/portal/sections/time-hours';
  import SupplierHoursField from './SupplierHoursField.svelte';
  import { centerNavigationTarget } from '$lib/portal/ui/navigation-target';
  import {
    filterSuppliersByProjectRelations,
    filterTechniciansByProjectRelations,
  } from '$lib/portal/supplier-technician-filters';
  import { portalText } from '$lib/portal-i18n';
  import {
    SectionCard,
    StatusBadge,
    ResponsiveSheet,
    ProblemNotice,
    formValidation,
    reportFormFieldErrors,
  } from '$lib/portal/ui';
  import type { ProblemData } from '$lib/problem/contract';
  import { clockHoursFromMinutes } from '$lib/portal/minute-hours';
  import { browseRecords } from '$lib/portal/ui/record-browser';
  import {
    DIRECTORY_STEP,
    directoryFiltersFromUrl,
    directoryUrl,
    type DirectoryStatus,
  } from './directory-url';
  import {
    supplierAccessCopy,
    supplierCategoryLabel,
    supplierDraftCopy,
    supplierCopy,
    supplierStateLabel,
    supplierManagementCopy,
  } from './copy';
  import { standaloneActionMessage } from '../standalone-locale';
  import { enhance } from '$app/forms';
  import { afterNavigate, replaceState } from '$app/navigation';
  import { page } from '$app/stores';
  import { onDestroy, tick, untrack } from 'svelte';
  let { data, form } = $props();
  const c = $derived(supplierCopy[data.locale as keyof typeof supplierCopy]);
  const periodFromError = $derived(data.periodProblem?.fieldErrors.from?.[0] ?? '');
  const periodToError = $derived(data.periodProblem?.fieldErrors.to?.[0] ?? '');
  const periodDateInvalid = $derived(
    data.periodProblem?.code === 'SUPPLIER_REPORT_PERIOD_DATE_INVALID',
  );
  let periodProblemContainer = $state<HTMLDivElement>();
  // T49/A3: hours read as H:MM like the Time screens; inputs accept 7.5, 7,5 or 7:30.
  const decimalHours = (minutes: number): string => clockHoursFromMinutes(minutes);
  function syncBreakHours(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const hidden = input.nextElementSibling as HTMLInputElement;
    const minutes = input.value.trim() === '' ? 0 : durationMinutes(input.value);
    const valid = minutes !== null && minutes <= 1439;
    input.setCustomValidity(valid ? '' : c.invalidBreakHours);
    hidden.value = valid ? String(minutes) : '';
  }
  /** B10: the note must have 3 to 2000 characters once spaces are trimmed (as the server). */
  function validateSendBackNote(event: Event): void {
    const area = event.currentTarget as HTMLTextAreaElement;
    const length = area.value.trim().length;
    area.setCustomValidity(
      length && length < 3 ? d.sendBackHelp : '',
    );
  }
  const m = $derived(supplierManagementCopy[data.locale as keyof typeof supplierManagementCopy]);
  const g = $derived(supplierAccessCopy[data.locale as keyof typeof supplierAccessCopy]);
  const d = $derived(supplierDraftCopy[data.locale as keyof typeof supplierDraftCopy]);
  // T21: the same categories the server accepts and the rest of the app shows.
  const supplierTimeCategories = ['regular', 'overtime', 'travel', 'standby'] as const;
  const canonicalCategory = (category: unknown) =>
    String(category ?? '') === 'work' ? 'regular' : String(category ?? 'regular');
  const currentProblem = $derived(
    form && !form.success && 'code' in form ? (form as unknown as ProblemData) : null,
  );
  const submissionFailure = $derived(
    currentProblem && (form?.operation === 'submitTime' || form?.operation === 'submitTimeBatch')
      ? currentProblem
      : null,
  );
  const attemptedSubmission = $derived.by(() => {
    if (!submissionFailure) return [] as { id: string; version: number }[];
    if (form?.operation === 'submitTime')
      return [{ id: String(form.values?.id ?? ''), version: Number(form.values?.version) }];
    try {
      const entries: unknown = JSON.parse(String(form?.values?.entries ?? '[]'));
      return Array.isArray(entries)
        ? entries
            .filter(
              (entry): entry is { id: string; version: number } =>
                entry && typeof entry.id === 'string' && Number.isInteger(entry.version),
            )
            .slice(0, 100)
        : [];
    } catch {
      return [] as { id: string; version: number }[];
    }
  });
  type SubmissionCurrent = {
    id: string;
    projectId: string;
    workerName: string;
    workDate: string;
    state: string;
    version: number;
  };
  const submissionCurrent = $derived(
    form && !form.success && 'submissionCurrent' in form && Array.isArray(form.submissionCurrent)
      ? (form.submissionCurrent as SubmissionCurrent[])
      : [],
  );
  // T26: sending always goes through the review checkbox in Record hours. After a failed send
  // the checkbox starts unticked again, so the coordinator re-checks the updated drafts first.
  let draftsReviewed = $state(false);
  $effect(() => {
    if (submissionFailure) {
      workspaceAction = 'report';
      draftsReviewed = false;
    }
  });
  // T26: discard asks inline (Yes, discard / Cancel), like the other confirmations in the app.
  let confirmDiscardFor = $state<string | null>(null);
  const submissionPositionKey = 'supplier-form-submission-position';
  function clearSubmissionPosition(): void {
    try {
      sessionStorage.removeItem(submissionPositionKey);
    } catch {
      // Browser privacy settings can disable storage; form recovery still works.
    }
  }
  function rememberSubmission(event: SubmitEvent): void {
    if (event.defaultPrevented || !(event.target instanceof HTMLFormElement)) return;
    const operation = event.target.dataset.supplierOperation;
    if (!operation) return;
    try {
      sessionStorage.setItem(
        submissionPositionKey,
        JSON.stringify({ operation, path: location.pathname, scrollY: window.scrollY }),
      );
    } catch {
      // Form submission must still work if storage is unavailable.
    }
  }
  // B12: the owner directory filters and list window come from (and go back to) the URL.
  const initialDirectory = untrack(() =>
    data.owner
      ? directoryFiltersFromUrl($page.url.searchParams)
      : directoryFiltersFromUrl(new URLSearchParams()),
  );
  let search = $state(initialDirectory.search);
  let accountSearch = $state('');
  let selectedAccount = $state(
    untrack(() => String(form?.operation === 'setProfile' ? (form.values?.userId ?? '') : '')),
  );
  let selectedProfile = $state(
    untrack(() => String(form?.operation === 'setProfile' ? (form.values?.profile ?? '') : '')),
  );
  let selectedSupplier = $state(
    untrack(() => String(form?.operation === 'setProfile' ? (form.values?.supplierId ?? '') : '')),
  );
  function selectProfileAccount(userId: string): void {
    const account = data.accounts.find((item: { id: string }) => item.id === userId);
    selectedProfile = account ? account.profile || 'standard' : '';
    selectedSupplier = account?.supplierId || '';
  }
  // T45: supplier-linked accounts by default; other J&A accounts only on request.
  let showOtherAccounts = $state(false);
  const filteredAccounts = $derived(
    data.accounts.filter(
      (account: { id: string; name: string; email?: string; profile: string | null }) =>
        account.id === selectedAccount ||
        ((showOtherAccounts || Boolean(account.profile)) &&
          `${account.name} ${account.email ?? ''}`
            .toLocaleLowerCase()
            .includes(accountSearch.trim().toLocaleLowerCase())),
    ),
  );
  // T06: the coordinator list follows the supplier chosen in the grant form.
  let grantSupplierId = $state(
    untrack(() => String(form?.operation === 'grant' ? (form.values?.supplierId ?? '') : '')),
  );
  const grantCoordinators = $derived(
    data.accounts.filter(
      (account: { profile: string | null; supplierId: string | null }) =>
        account.profile === 'supplier_coordinator' &&
        Boolean(grantSupplierId) &&
        account.supplierId === grantSupplierId,
    ),
  );
  function requestedDirectoryStatus(): DirectoryStatus {
    return directoryFiltersFromUrl($page.url.searchParams).status;
  }
  let directoryStatus = $state<DirectoryStatus>(initialDirectory.status);
  let directoryProjectId = $state(initialDirectory.projectId);
  let directorySupplierId = $state(initialDirectory.supplierId);
  let directoryTechnicianId = $state(initialDirectory.technicianId);
  let directoryLimit = $state(initialDirectory.limit);
  let directoryCriteria = untrack(() =>
    JSON.stringify([
      search.trim(),
      directoryProjectId,
      directorySupplierId,
      directoryTechnicianId,
      directoryStatus,
    ]),
  );
  $effect(() => {
    if (!data.owner) return;
    const filters = {
      search,
      projectId: directoryProjectId,
      supplierId: directorySupplierId,
      technicianId: directoryTechnicianId,
      status: directoryStatus,
      limit: directoryLimit,
    };
    const criteria = JSON.stringify([
      search.trim(),
      directoryProjectId,
      directorySupplierId,
      directoryTechnicianId,
      directoryStatus,
    ]);
    // A changed filter starts the list from the top again.
    if (criteria !== directoryCriteria) {
      directoryCriteria = criteria;
      if (directoryLimit !== DIRECTORY_STEP) {
        directoryLimit = DIRECTORY_STEP;
        return;
      }
    }
    const timer = setTimeout(() => {
      const next = directoryUrl(new URL(location.href), filters);
      if (next.href !== location.href) replaceState(next, {});
    }, 300);
    return () => clearTimeout(timer);
  });
  let lastRequestedDirectoryStatus = untrack(() => $page.url.searchParams.get('directoryStatus'));
  $effect(() => {
    const requested = $page.url.searchParams.get('directoryStatus');
    if (requested !== lastRequestedDirectoryStatus) {
      lastRequestedDirectoryStatus = requested;
      if (data.owner) directoryStatus = requestedDirectoryStatus();
    }
  });
  type WorkspaceAction = 'directory' | 'setup' | 'authorize' | 'personnel' | 'time' | 'report';
  const allowedWorkspaceActions: WorkspaceAction[] = [
    'directory',
    'setup',
    'authorize',
    'personnel',
    'time',
    'report',
  ];
  let workspaceAction = $state<WorkspaceAction>(
    untrack(() => {
      const requested = $page.url.searchParams.get('workspaceAction') as WorkspaceAction | null;
      if (
        requested &&
        allowedWorkspaceActions.includes(requested) &&
        (data.owner || !['directory', 'setup', 'authorize'].includes(requested))
      ) {
        return requested;
      }
      return data.periodProblem ? 'report' : data.owner ? 'directory' : 'time';
    }),
  );
  let lastRequestedWorkspaceAction = untrack(() => $page.url.searchParams.get('workspaceAction'));
  $effect(() => {
    const requested = $page.url.searchParams.get('workspaceAction') as WorkspaceAction | null;
    const available =
      requested &&
      allowedWorkspaceActions.includes(requested) &&
      (data.owner || !['directory', 'setup', 'authorize'].includes(requested));
    if (requested !== lastRequestedWorkspaceAction) {
      lastRequestedWorkspaceAction = requested;
      if (available) workspaceAction = requested;
    }
    if (data.periodProblem && !available) workspaceAction = 'report';
  });
  $effect(() => {
    if (!form?.success) return;
    clearSubmissionPosition();
    // Y3: stay on Crew hours after saving so the drafts can be sent to J&A right here.
    if (form.operation === 'createTimeBatch') workspaceAction = 'time';
  });
  // T34: after saving or sending crew drafts the confirmation is shown inside the Record card, above the drafts and Send.
  const batchNoticeInCard = $derived(
    Boolean(
      form?.success &&
        (form.operation === 'createTimeBatch' || form.operation === 'submitTimeBatch') &&
        form.outcome &&
        workspaceAction === 'time' &&
        !data.owner &&
        data.projects.length,
    ),
  );
  // After editing, correcting or discarding a draft on the report, confirm it inside the report
  // card, where the coordinator is looking, instead of at the top of the page.
  const reportNoticeInCard = $derived(
    Boolean(
      form?.success &&
        ['updateTime', 'discardTime', 'correctTime', 'sendBackTime'].includes(
          String(form.operation),
        ) &&
        workspaceAction === 'report' &&
        !data.owner &&
        data.projects.length &&
        !data.periodProblem,
    ),
  );
  const periodCardTitle = $derived.by(() => {
    const project = data.projects.find((p: { id: unknown }) => String(p.id) === String(data.projectId));
    return [m.filters, project ? String(project.name) : '', `${shortDate(data.from)} – ${shortDate(data.to)}`]
      .filter(Boolean)
      .join(' · ');
  });
  const workspaceTargetIds: Record<WorkspaceAction, string> = {
    directory: 'supplier-directory',
    setup: 'supplier-setup',
    authorize: 'supplier-authorize',
    personnel: 'supplier-personnel',
    time: 'supplier-time-batch',
    report: 'supplier-report',
  };
  let workspaceNavigationGeneration = 0;
  onDestroy(() => {
    workspaceNavigationGeneration += 1;
  });
  async function selectWorkspaceAction(action: WorkspaceAction): Promise<void> {
    if (!data.owner && ['directory', 'setup', 'authorize'].includes(action)) return;
    const generation = ++workspaceNavigationGeneration;
    workspaceAction = action;
    const url = new URL(location.href);
    url.searchParams.set('workspaceAction', action);
    url.hash = workspaceTargetIds[action];
    replaceState(url, {});
    await tick();
    if (
      generation !== workspaceNavigationGeneration ||
      workspaceAction !== action ||
      location.href !== url.href ||
      (!data.owner && ['directory', 'setup', 'authorize'].includes(action)) ||
      document.querySelector(
        'dialog[open], [aria-modal="true"]:not([aria-hidden="true"]):not([inert])',
      )
    )
      return;
    const target = document.getElementById(workspaceTargetIds[action]);
    if (!target?.isConnected || target.getClientRects().length === 0) return;
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      target.contains(active) &&
      active.matches('[aria-invalid="true"], [data-validation-summary], [role="alert"]')
    )
      return;
    centerNavigationTarget(target);
  }
  type UpdateOperation = 'updateSupplier' | 'updateTechnician';
  type StatusOperation = 'setSupplierStatus' | 'setTechnicianStatus';
  type UpdateEditor = {
    kind: 'update';
    operation: UpdateOperation;
    id: string;
    name: string;
    email: string;
    hasLogin: number;
    phone: string;
    company: string;
    contactName: string;
    notes: string;
    contactEmail: string;
    address: string;
  };
  type StatusEditor = {
    kind: 'status';
    operation: StatusOperation;
    id: string;
    name: string;
    status: string;
  };
  type Editor = UpdateEditor | StatusEditor;
  let editor = $state<Editor | null>(
    untrack(() => {
      if (!form || form.success) return null;
      if (form.operation === 'updateSupplier' || form.operation === 'updateTechnician')
        return {
          kind: 'update' as const,
          operation: form.operation as UpdateOperation,
          id: form.values?.id ?? '',
          name: form.values?.name ?? '',
          email: form.values?.email ?? '',
          hasLogin: Number(data.directory.find((t) => t.id === form.values?.id)?.hasLogin ?? 0),
          phone: form.values?.phone ?? '',
          company: form.values?.company ?? '',
          contactName: form.values?.contactName ?? '',
          notes: form.values?.notes ?? '',
          contactEmail: form.values?.contactEmail ?? '',
          address: form.values?.address ?? '',
        };
      if (form.operation === 'setSupplierStatus' || form.operation === 'setTechnicianStatus')
        return {
          kind: 'status' as const,
          operation: form.operation as StatusOperation,
          id: form.values?.id ?? '',
          name: form.values?.name ?? '',
          status: form.values?.status ?? '',
        };
      return null;
    }),
  );
  const matches = (text: string, status: string) =>
    (directoryStatus === 'all' ||
      (directoryStatus === 'active' ? status === 'active' : status !== 'active')) &&
    text.toLocaleLowerCase().includes(search.toLocaleLowerCase());
  const directoryRelationFilters = $derived({
    projectId: directoryProjectId,
    supplierId: directorySupplierId,
    technicianId: directoryTechnicianId,
  });
  const relationFilteredSuppliers = $derived(
    filterSuppliersByProjectRelations(
      data.suppliers,
      data.directory,
      data.directoryAssignments ?? [],
      directoryRelationFilters,
    ),
  );
  const relationFilteredTechnicians = $derived(
    filterTechniciansByProjectRelations(
      data.directory,
      data.directoryAssignments ?? [],
      directoryRelationFilters,
    ),
  );
  const filteredSuppliers = $derived(
    relationFilteredSuppliers.filter((supplier) =>
      matches(
        `${supplier.name} ${supplier.contactEmail ?? ''} ${supplier.phone ?? ''} ${supplier.address ?? ''} ${supplier.notes ?? ''}`,
        supplier.status,
      ),
    ),
  );
  const filteredTechnicians = $derived(
    relationFilteredTechnicians.filter((technician) =>
      matches(
        `${technician.name} ${technician.email} ${technician.supplierName} ${technician.company ?? ''} ${technician.contactName ?? ''} ${technician.phone ?? ''} ${technician.notes ?? ''}`,
        technician.status,
      ),
    ),
  );
  const sortedSuppliers = $derived(browseRecords(filteredSuppliers, '', '', 'name'));
  const sortedTechnicians = $derived(browseRecords(filteredTechnicians, '', '', 'name'));
  const supplierPage = $derived(sortedSuppliers.slice(0, directoryLimit));
  const technicianPage = $derived(sortedTechnicians.slice(0, directoryLimit));
  function clearDirectoryFilters(): void {
    search = '';
    directoryStatus = 'active';
    directoryProjectId = '';
    directorySupplierId = '';
    directoryTechnicianId = '';
  }
  let teamSearch = $state('');
  let selectedWorkerIds = $state<string[]>(
    untrack(() =>
      form?.operation === 'createTimeBatch'
        ? String(form.values?.workerIds ?? '')
            .split(',')
            .filter(Boolean)
            .slice(0, 100)
        : [],
    ),
  );
  let batchMode = $state<'shared' | 'individual'>(
    untrack(() =>
      form?.operation === 'createTimeBatch' && form.values?.batchMode === 'individual'
        ? 'individual'
        : 'shared',
    ),
  );
  let workerHours = $state<Record<string, string>>(
    untrack(() => {
      if (form?.operation !== 'createTimeBatch') return {};
      try {
        const parsed = JSON.parse(String(form.values?.workerHours ?? '{}'));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      } catch {
        return {};
      }
    }),
  );
  const batchLimit = 100;
  const shortTeamLimit = 6;
  let batchWorkDate = $state(
    untrack(() =>
      form?.operation === 'createTimeBatch' ? String(form.values?.workDate ?? '') : '',
    ),
  );
  const eligibleAssigned = $derived(supplierRosterForDate(data.assigned, batchWorkDate));
  const filteredAssigned = $derived(
    eligibleAssigned.filter((technician) =>
      technician.name.toLocaleLowerCase().includes(teamSearch.toLocaleLowerCase()),
    ),
  );
  // #47: a technician who is not on the team on the chosen date stays listed
  // (greyed, with the date that explains it). His tick is held and comes back
  // when the date is inside his assignment again; it is never submitted.
  const outsideAssigned = $derived(
    supplierRosterOutsideDate(data.assigned, batchWorkDate).filter(({ technician }) =>
      technician.name.toLocaleLowerCase().includes(teamSearch.toLocaleLowerCase()),
    ),
  );
  let heldWorkerIds = $state<string[]>([]);
  $effect(() => {
    const eligibleIds = new Set(eligibleAssigned.map((technician) => technician.id));
    const held = untrack(() => heldWorkerIds);
    const restored = held.filter((id) => eligibleIds.has(id));
    const dropped = selectedWorkerIds.filter((id) => !eligibleIds.has(id));
    if (dropped.length || restored.length) {
      heldWorkerIds = [...held.filter((id) => !eligibleIds.has(id)), ...dropped];
      selectedWorkerIds = [
        ...selectedWorkerIds.filter((id) => eligibleIds.has(id)),
        ...restored.filter((id) => !selectedWorkerIds.includes(id)),
      ];
    }
  });
  const draftEntries = $derived(data.entries.filter((entry) => entry.state === 'draft'));
  // B1: day totals per technician, like Time: above 12 h asks "Are you sure?", above 24 h
  // blocks saving. The server (repository) re-checks 24 h across every project.
  const dayMinutes = $derived((data.dayMinutes ?? {}) as Record<string, number>);
  /** Shared hours typed in TimeIntervalFields, read from its hidden "minutes" field. */
  let sharedMinutes = $state<number | null>(null);
  function readSharedMinutes(event: Event): void {
    const form = event.currentTarget as HTMLFormElement;
    void tick().then(() => {
      const control = form.elements.namedItem('minutes');
      const raw = control instanceof HTMLInputElement ? control.value.trim() : '';
      sharedMinutes = /^\d{1,4}$/u.test(raw) && Number(raw) > 0 ? Number(raw) : null;
    });
  }
  const batchAdditions = $derived(
    selectedWorkerIds.map((workerId) => {
      if (batchMode === 'shared') return { workerId, minutes: sharedMinutes };
      const parsed = parseHoursText(workerHours[workerId] ?? '');
      return { workerId, minutes: typeof parsed === 'number' ? parsed : null };
    }),
  );
  const batchDayChecks = $derived(
    batchWorkDate
      ? supplierDayChecks(dayMinutes, batchWorkDate, batchAdditions)
      : { warn: [], block: [] },
  );
  const technicianName = (workerId: string) =>
    data.assigned.find((technician) => String(technician.id) === workerId)?.name ?? '';
  const dayCheckText = (template: string, check: { workerId: string; minutes: number }) =>
    template
      .replace('{name}', technicianName(check.workerId))
      .replace('{hours}', clockHoursFromMinutes(check.minutes))
      .replace('{day}', shortDate(batchWorkDate));
  /** Minutes the entry's person already has on its day, without the entry itself. */
  const otherDayMinutes = (entry: {
    workerId?: unknown;
    workDate?: unknown;
    minutes?: unknown;
    state?: unknown;
    isSuperseded?: unknown;
  }) =>
    Math.max(
      0,
      supplierRecordedMinutes(dayMinutes, String(entry.workerId ?? ''), String(entry.workDate ?? '')) -
        (['rejected', 'void'].includes(String(entry.state ?? '')) || Number(entry.isSuperseded ?? 0)
          ? 0
          : Number(entry.minutes ?? 0)),
    );
  const entryDayText = (template: string, entry: { workDate?: unknown }) => (total: number) =>
    template.replace('{hours}', clockHoursFromMinutes(total)).replace('{day}', shortDate(entry.workDate));
  // B2: "Copy last week" fills only technicians without hours on this date and empty
  // hours fields; it never saves or sends anything.
  let copyNotice = $state('');
  const copySourceDate = $derived(shiftIsoDate(batchWorkDate, -7));
  function copyLastWeek(): void {
    // Shared hours already typed stay with the technicians already ticked.
    const typedHours =
      batchMode === 'shared' && sharedMinutes !== null
        ? {
            ...workerHours,
            ...Object.fromEntries(
              selectedWorkerIds
                .filter((id) => !String(workerHours[id] ?? '').trim())
                .map((id) => [id, clockHoursFromMinutes(sharedMinutes!)]),
            ),
          }
        : workerHours;
    const plan = supplierCopyLastWeek({
      dayMinutes,
      workDate: batchWorkDate,
      eligibleIds: eligibleAssigned.map((technician) => String(technician.id)),
      selectedIds: selectedWorkerIds,
      workerHours: typedHours,
      hoursText: (minutes) => clockHoursFromMinutes(minutes),
      limit: batchLimit,
    });
    if (!plan.filled.length) {
      copyNotice = c.copyLastWeekNone.replace('{date}', shortDate(plan.sourceDate));
      return;
    }
    batchMode = 'individual';
    selectedWorkerIds = plan.selectedIds;
    workerHours = plan.workerHours;
    copyNotice = (plan.filled.length === 1 ? c.copyLastWeekDoneOne : c.copyLastWeekDone)
      .replace('{count}', String(plan.filled.length))
      .replace('{date}', shortDate(plan.sourceDate));
  }
  $effect(() => {
    // A new date or project starts without the previous copy message.
    void batchWorkDate;
    void data.projectId;
    copyNotice = '';
  });
  const openDrafts = $derived(data.openDrafts ?? []);
  // B3: every draft is ticked by default; the coordinator can hold one back. Only the
  // ticked drafts (at most 100) are sent. Keeping the un-ticked ids means a new draft
  // saved later starts ticked.
  let heldBackDraftIds = $state<string[]>([]);
  const sendableDrafts = $derived(openDrafts.slice(0, batchLimit));
  const selectedDrafts = $derived(
    sendableDrafts.filter((entry) => !heldBackDraftIds.includes(String(entry.id))),
  );
  const selectedDraftMinutes = $derived(
    selectedDrafts.reduce((sum, entry) => sum + Number(entry.minutes ?? 0), 0),
  );
  function toggleDraft(id: string, checked: boolean): void {
    heldBackDraftIds = checked
      ? heldBackDraftIds.filter((held) => held !== id)
      : [...new Set([...heldBackDraftIds, id])];
  }
  function toggleAllDrafts(checked: boolean): void {
    heldBackDraftIds = checked ? [] : sendableDrafts.map((entry) => String(entry.id));
  }
  // A6: per person-week totals (approval-queue style) under the drafts and the report.
  const draftWeekTotals = $derived(supplierWeekTotals(sendableDrafts));
  const reportWeekTotals = $derived(supplierWeekTotals(data.entries));
  /** H:MM hours like the approval queue ("38:30 h"). */
  const hoursLabel = (minutes: number) => formatDecimalHours(minutes);
  function weekRangeLabel(weekStart: string): string {
    const start = new Date(`${weekStart}T00:00:00Z`);
    const end = new Date(`${shiftIsoDate(weekStart, 6)}T00:00:00Z`);
    const format = new Intl.DateTimeFormat(localeTag, {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
    return c.weekOf.replace('{range}', `${format.format(start)} – ${format.format(end)}`);
  }
  const entriesCountLabel = (count: number) =>
    count === 1 ? c.entriesCountOne : c.entriesCount.replace('{count}', String(count));
  // B12: the report card lists entries in steps; the window is kept in the URL (?limit=).
  const reportStep = 50;
  const reportLimit = $derived.by(() => {
    const raw = Number($page.url.searchParams.get('limit'));
    return Number.isInteger(raw) && raw >= reportStep ? Math.min(raw, 5000) : reportStep;
  });
  const visibleReportEntries = $derived(data.entries.slice(0, reportLimit));
  const reportMoreHref = $derived.by(() => {
    const params = new URLSearchParams($page.url.searchParams);
    params.set('limit', String(reportLimit + reportStep));
    params.set('workspaceAction', 'report');
    return `?${params.toString()}#supplier-report`;
  });
  function addVisibleTechnicians() {
    selectedWorkerIds = [
      ...new Set([...selectedWorkerIds, ...filteredAssigned.map((row) => String(row.id))]),
    ].slice(0, batchLimit);
  }
  const updateValue = (entryId: string, key: string, fallback = '') =>
    form?.operation === 'updateTime' && form.values?.id === entryId
      ? (form.values?.[key] ?? fallback)
      : fallback;
  const correctionValue = (entryId: string, key: string, fallback = '') =>
    form?.operation === 'correctTime' && form.values?.id === entryId
      ? (form.values?.[key] ?? fallback)
      : fallback;
  function editRecord(
    operation: UpdateOperation,
    row: { id: string; name: string; email?: string; hasLogin?: number },
  ) {
    editor = {
      kind: 'update',
      operation,
      id: row.id,
      name: row.name,
      email: row.email ?? '',
      hasLogin: row.hasLogin ?? 0,
      phone: String((row as typeof row & { phone?: string }).phone ?? ''),
      company: String((row as typeof row & { company?: string }).company ?? ''),
      contactName: String((row as typeof row & { contactName?: string }).contactName ?? ''),
      notes: String((row as typeof row & { notes?: string }).notes ?? ''),
      contactEmail: String((row as typeof row & { contactEmail?: string }).contactEmail ?? ''),
      address: String((row as typeof row & { address?: string }).address ?? ''),
    };
  }
  function changeStatus(
    operation: StatusOperation,
    row: { id: string; name: string },
    status: string,
  ) {
    editor = { kind: 'status', operation, id: row.id, name: row.name, status };
  }
  const base = '/j-aautomation/app';
  function rememberPeriodScroll(event: SubmitEvent): void {
    const form = event.currentTarget as HTMLFormElement;
    const scrollInput = form.elements.namedItem('viewportScrollY');
    if (scrollInput instanceof HTMLInputElement)
      scrollInput.value = String(Math.max(0, Math.round(window.scrollY)));
  }
  function focusPeriodProblem(): void {
    const container = periodProblemContainer;
    if (!container || !data.periodProblem) return;
    void tick().then(() =>
      requestAnimationFrame(() => {
        if (!container.isConnected) return;
        const notice = container.querySelector<HTMLElement>('[data-ui="problem-notice"]');
        const target =
          container.querySelector<HTMLElement>('[data-ui="validation-summary"]') ?? notice;
        if (!target) return;
        const scroll = $page.url.searchParams.get('viewportScrollY');
        if (scroll && /^\d{1,7}$/.test(scroll)) window.scrollTo(0, Number(scroll));
        if (document.activeElement !== target && !target.contains(document.activeElement))
          target.focus({ preventScroll: true });
        const bounds = target.getBoundingClientRect();
        if (bounds.top < 72 || bounds.bottom > window.innerHeight - 72)
          target.scrollIntoView({ block: 'nearest' });
      }),
    );
  }
  $effect(() => {
    if (data.periodProblem && periodProblemContainer) focusPeriodProblem();
  });
  // Kit applies fragment focus in a timer after navigation. Run after that timer.
  afterNavigate(() => {
    if (data.periodProblem) setTimeout(focusPeriodProblem, 0);
  });
  /** Specific confirmation per change instead of a generic "Changes saved." (P7). */
  function savedMessage(operation: unknown): string {
    switch (String(operation ?? '')) {
      case 'createSupplier':
      case 'updateSupplier':
      case 'setSupplierStatus':
        return c.savedSupplier;
      case 'updateTechnician':
      case 'setTechnicianStatus':
        return c.savedTechnician;
      case 'addTechnician':
        return c.savedTechnicianAdded;
      case 'assignTechnician':
        return c.savedTechnicianAssigned;
      case 'setProfile':
      case 'grant':
        return c.savedAccess;
      case 'revoke':
        return g.revokedSaved;
      case 'createTime':
      case 'updateTime':
        return c.savedHours;
      case 'submitTime':
        return c.savedHoursSent;
      case 'discardTime':
        return c.savedHoursRemoved;
      case 'correctTime':
        return c.savedCorrection;
      default:
        return c.saved;
    }
  }
  const localeTag = $derived(
    data.locale === 'es' ? 'es-ES' : data.locale === 'pt' ? 'pt-BR' : 'en-US',
  );
  function shortDate(day: unknown): string {
    const raw = String(day ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(raw)) return raw;
    return new Intl.DateTimeFormat(localeTag, { dateStyle: 'medium', timeZone: 'UTC' }).format(
      new Date(`${raw}T00:00:00Z`),
    );
  }
  /** T70: per-person hours accept 7.5, 7,5 or 7:30 (more than 0, at most 24 h). */
  const validPersonHours = validSupplierPersonHours;
  /** The server refused the batch because of per-person hours: mark the bad inputs. */
  const workerHoursRejected = $derived(
    form?.operation === 'createTimeBatch' &&
      Boolean(
        currentProblem && Object.keys(currentProblem.fieldErrors ?? {}).includes('workerHours'),
      ),
  );
  /** "on the team since Nov 19, 2026" instead of "2026-11-19 — …" (P7). */
  function teamPeriod(startsOn: unknown, endsOn: unknown): string {
    return endsOn
      ? c.onTeamFromTo.replace('{from}', shortDate(startsOn)).replace('{to}', shortDate(endsOn))
      : c.onTeamSince.replace('{date}', shortDate(startsOn));
  }
  let today = $state('');
  // Project chosen in "Assign existing technician": its start is the default date (P5).
  let assignProjectId = $state('');
  const assignDefaultStart = $derived(
    (data.projectStartDefaults ?? {})[
      assignProjectId ||
        (data.projects.some((project) => project.id === $page.url.searchParams.get('projectId'))
          ? data.projectId
          : '')
    ] ?? '',
  );
  $effect(() => {
    if (workspaceAction) today = localToday();
    if (!batchWorkDate) batchWorkDate = value('createTimeBatch', 'workDate', today);
  });
  // T34: after a full-page post the browser lands on the card where the result shows (save
  // notice, drafts and Send; or the edited report row), not on the page heading above it.
  function actionTarget(operation: string): string {
    if (!data.owner && ['createTimeBatch', 'submitTimeBatch'].includes(operation))
      return 'supplier-time-card';
    if (!data.owner && ['updateTime', 'discardTime', 'correctTime'].includes(operation))
      return 'supplier-report';
    return 'supplier-workspace';
  }
  const actionUrl = (operation: string) =>
    `?/${operation}&${new URLSearchParams({ projectId: data.projectId, from: data.from, to: data.to, lang: data.locale, workspaceAction, ...(reportLimit > reportStep ? { limit: String(reportLimit) } : {}) }).toString()}#${actionTarget(operation)}`;
  const workspaceHref = (action: WorkspaceAction) =>
    `?${new URLSearchParams({ projectId: data.projectId, from: data.from, to: data.to, lang: data.locale, workspaceAction: action }).toString()}#${workspaceTargetIds[action]}`;
  const reportEntryHref = (entry: { projectId: string; workDate: string }) =>
    `?${new URLSearchParams({ projectId: entry.projectId, from: entry.workDate, to: entry.workDate, lang: data.locale, workspaceAction: 'report' }).toString()}#supplier-report`;
  const movedSubmission = $derived(
    submissionCurrent.find(
      (entry) =>
        entry.projectId !== data.projectId ||
        entry.workDate < data.from ||
        entry.workDate > data.to,
    ),
  );
  const remedyLinks = $derived({
    review_supplier_directory: {
      label: portalText(data.locale, 'problem.remedy.reviewSupplierDirectory'),
      ...(data.owner ? { href: workspaceHref('directory') } : {}),
    },
    review_supplier_profile: {
      label: portalText(data.locale, 'problem.remedy.reviewSupplierProfile'),
      ...(data.owner ? { href: workspaceHref('setup') } : {}),
    },
    review_supplier_grants: {
      label: portalText(data.locale, 'problem.remedy.reviewSupplierGrants'),
      ...(data.owner ? { href: workspaceHref('authorize') } : {}),
    },
    review_user_access: { label: portalText(data.locale, 'problem.remedy.reviewUserAccess') },
    choose_operational_project: {
      label: portalText(data.locale, 'problem.remedy.chooseOperationalProject'),
    },
    review_supplier_assignments: {
      label: portalText(data.locale, 'problem.remedy.reviewSupplierAssignments'),
      href: workspaceHref('personnel'),
    },
    choose_technician: {
      label: portalText(data.locale, 'problem.remedy.chooseAvailableWorker'),
      href: workspaceHref('personnel'),
    },
    review_saved_drafts: {
      label: portalText(data.locale, 'problem.remedy.reviewSavedDrafts'),
      href: workspaceHref('report'),
    },
    review_time_drafts: {
      label: portalText(
        data.locale,
        submissionFailure
          ? 'problem.remedy.reviewUpdatedRecord'
          : 'problem.remedy.reviewTimeDrafts',
      ),
      href: movedSubmission ? reportEntryHref(movedSubmission) : workspaceHref('report'),
      ...(submissionFailure ? { reload: true } : {}),
    },
    correct_supplier_field: { label: portalText(data.locale, 'problem.remedy.correctField') },
    confirm_status_change: { label: portalText(data.locale, 'problem.remedy.confirmStatusChange') },
    contact_owner: { label: portalText(data.locale, 'problem.remedy.contactOwner') },
    sign_in_again: {
      label: portalText(data.locale, 'problem.remedy.signInAgain'),
      href: `${base}/login`,
    },
  });
  $effect(() => {
    if (!currentProblem || !form?.operation) return;
    const operation = form.operation;
    const recordId = form.values?.id;
    const fieldErrors = currentProblem.fieldErrors;
    void tick().then(() => {
      const candidates = Array.from(
        document.querySelectorAll<HTMLFormElement>(`form[data-supplier-operation="${operation}"]`),
      );
      const target = candidates.find(
        (candidate) =>
          !recordId ||
          candidate.querySelector<HTMLInputElement>('input[name="id"]')?.value === recordId,
      );
      // TimeIntervalFields keeps its own bound state. Restore the exact submitted
      // decimal text after a native failure so its calculated minutes stay in sync.
      if (['createTimeBatch', 'correctTime', 'updateTime'].includes(operation) && target) {
        for (const name of ['durationHours', 'breakHours']) {
          const submitted = form.values?.[name];
          const control = target.elements.namedItem(name);
          if (
            submitted !== undefined &&
            control instanceof HTMLInputElement &&
            control.value !== submitted
          ) {
            control.value = submitted;
            control.dispatchEvent(new Event('input', { bubbles: true }));
          }
        }
      }
      if (target)
        reportFormFieldErrors(
          target,
          fieldErrors,
          Object.fromEntries(
            Object.entries(currentProblem.params ?? {}).flatMap(([key, value]) =>
              typeof value === 'string' || typeof value === 'number' ? [[key, value]] : [],
            ),
          ),
        );
      let previous: { operation?: string; path?: string; scrollY?: number } | null = null;
      try {
        previous = JSON.parse(sessionStorage.getItem(submissionPositionKey) ?? 'null');
      } catch {
        // An invalid or obsolete browser entry must not block error recovery.
      }
      clearSubmissionPosition();
      if (
        previous &&
        previous.operation === operation &&
        previous.path === location.pathname &&
        Number.isFinite(previous.scrollY)
      ) {
        window.scrollTo(0, previous.scrollY ?? 0);
      }
      const summary = target?.querySelector<HTMLElement>('[data-validation-summary]');
      const fields = Object.keys(fieldErrors)
        .map((name) => target?.elements.namedItem(name))
        .filter(
          (control): control is HTMLElement =>
            control instanceof HTMLElement &&
            !(control instanceof HTMLInputElement && control.type === 'hidden'),
        );
      const notice =
        (submissionFailure
          ? document.querySelector<HTMLElement>(
              '#supplier-report [data-submission-problem] [data-ui="problem-notice"]',
            )
          : null) ??
        target?.querySelector<HTMLElement>('[data-ui="problem-notice"]') ??
        document.querySelector<HTMLElement>('#supplier-workspace [data-ui="problem-notice"]');
      const focusTarget =
        operation === 'createTimeBatch' && notice
          ? notice
          : fields.length > 1
            ? summary
            : (fields[0] ?? notice);
      focusTarget?.focus({ preventScroll: true });
      if (focusTarget) {
        if (operation === 'createTimeBatch' || submissionFailure) {
          focusTarget.scrollIntoView({ block: 'center', inline: 'nearest' });
        } else {
          const bounds = focusTarget.getBoundingClientRect();
          if (bounds.top < 0 || bounds.bottom > window.innerHeight)
            focusTarget.scrollIntoView({ block: 'nearest' });
        }
      }
    });
  });
  const value = (operation: string, key: string, fallback = '') =>
    form?.operation === operation ? (form.values?.[key] ?? fallback) : fallback;
</script>

<svelte:head><title>{c.title} · J&A</title></svelte:head>
<div class="supplier-page" lang={data.locale} onsubmit={rememberSubmission}>
  <h1 class="supplier-title">{data.owner ? c.title : c.team}</h1>
  <p>{data.owner ? m.intro : c.intro}</p>
  {#if !data.owner && !data.projects.length}
    <section class="access-ended" role="status">
      <h2>{data.endedGrants?.length ? g.accessEndedTitle : g.accessNoneTitle}</h2>
      <p>{data.endedGrants?.length ? g.accessEndedBody : g.accessNoneBody}</p>
      {#if data.endedGrants?.length}<ul>
          {#each data.endedGrants as ended}<li>
              {g.accessEndedItem
                .replace('{project}', ended.projectName)
                .replace('{date}', shortDate(ended.endedOn ?? ''))}
            </li>{/each}
        </ul>{/if}
    </section>
  {/if}
  {#if !data.owner && data.returned}
    <div class="review-note" role="status">
      <p>
        {data.returned.count === 1
          ? d.needsChangesBannerOne
          : d.needsChangesBanner.replace('{count}', String(data.returned.count))}
        <a
          href={`?${new URLSearchParams({ projectId: data.projectId, from: data.returned.from, to: data.returned.to, lang: data.locale, workspaceAction: 'report' }).toString()}#supplier-report`}
          >{d.openReturned}</a
        >
      </p>
    </div>
  {/if}
  <nav class="supplier-jump-links" aria-label={c.title}>
    {#if data.owner}
      <button
        type="button"
        class:active={workspaceAction === 'directory'}
        aria-pressed={workspaceAction === 'directory'}
        onclick={() => selectWorkspaceAction('directory')}>{m.directory}</button
      >
      <button
        type="button"
        class:active={workspaceAction === 'setup'}
        aria-pressed={workspaceAction === 'setup'}
        onclick={() => selectWorkspaceAction('setup')}>{m.setup}</button
      >
      <button
        type="button"
        class:active={workspaceAction === 'authorize'}
        aria-pressed={workspaceAction === 'authorize'}
        onclick={() => selectWorkspaceAction('authorize')}>{c.grant}</button
      >
    {/if}
    <button
      type="button"
      class:active={workspaceAction === 'personnel'}
      aria-pressed={workspaceAction === 'personnel'}
      onclick={() => selectWorkspaceAction('personnel')}>{m.personnel}</button
    >
    {#if !data.owner}
      <button
        type="button"
        class:active={workspaceAction === 'time'}
        aria-pressed={workspaceAction === 'time'}
        onclick={() => selectWorkspaceAction('time')}>{c.time}</button
      >
    {/if}
    <button
      type="button"
      class:active={workspaceAction === 'report'}
      aria-pressed={workspaceAction === 'report'}
      onclick={() => selectWorkspaceAction('report')}>{c.report}</button
    >
  </nav>
  <div id="supplier-workspace" class="supplier-workspace-heading">
    {#if data.periodProblem && ['directory', 'setup', 'authorize'].includes(workspaceAction)}
      <div id="supplier-period-problem" bind:this={periodProblemContainer}>
        <ProblemNotice
          problem={data.periodProblem}
          kind="error"
          remedyLinks={{
            review_report_period: {
              label: portalText(data.locale, 'problem.remedy.reviewReportPeriod'),
              href: workspaceHref('report'),
            },
          }}
        />
      </div>
    {/if}
    {#if form?.success && !batchNoticeInCard && !reportNoticeInCard}<p class="supplier-batch-notice" role="status">
        {#if form.success && form.operation === 'createTimeBatch' && form.outcome}
          {form.outcome.replayed ? c.batchAlreadySaved : c.batchSaved}: {form.outcome.createdCount}
          {form.outcome.createdCount === 1 ? c.draft : c.drafts} · {form.outcome.projectName} · {shortDate(
            form.outcome.workDate,
          )} · {decimalHours(form.outcome.totalMinutes)}
          {c.teamHours}
        {:else if form.success && form.operation === 'submitTimeBatch' && form.outcome}
          {form.outcome.submittedCount}
          {form.outcome.submittedCount === 1 ? c.draftSubmitted : c.draftsSubmitted}
        {:else if form.success && form.operation === 'revoke' && form.outcome}
          {g.revokedSaved}
          {Number(form.outcome.endedAssignments) === 1
            ? g.revokedAssignmentsOne
            : g.revokedAssignments.replace('{count}', String(form.outcome.endedAssignments ?? 0))}
        {:else}{savedMessage(form.operation)}{/if}
      </p>{/if}
    {#if currentProblem && !(submissionFailure && data.projects.length && workspaceAction === 'report') && !(editor && form?.operation === editor.operation) && !['assignTechnician', 'addTechnician', 'createTimeBatch'].includes(form?.operation ?? '')}
      <ProblemNotice
        problem={currentProblem}
        kind={currentProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
        status={form?.operation === 'createTimeBatch'
          ? portalText(data.locale, 'problem.supplier.batchNoneSaved')
          : undefined}
        {remedyLinks}
      />
    {:else if form && !form.success && !(editor && form.operation === editor.operation)}
      <p role="alert">{standaloneActionMessage(data.locale, form)}</p>
    {/if}
    {#if data.owner && workspaceAction === 'authorize'}
      <p class="supplier-action-help">
        {workspaceAction === 'authorize' ? c.restricted : c.intro}
      </p>
    {/if}
  </div>
  {#if data.owner && workspaceAction === 'directory'}
    <SectionCard title={c.title} id="supplier-directory">
      <div class="directory-filters">
        <label data-ui="field"
          >{m.search}<input type="search" bind:value={search} placeholder={m.searchHint} /></label
        >
        <label data-ui="field"
          >{c.project}<select bind:value={directoryProjectId}
            ><option value="">{m.all}</option>{#each data.projects as project}<option
                value={project.id}>{project.name}</option
              >{/each}</select
          ></label
        >
        <label data-ui="field"
          >{c.provider}<select bind:value={directorySupplierId}
            ><option value="">{m.all}</option>{#each data.suppliers as supplier}<option
                value={supplier.id}>{supplier.name}</option
              >{/each}</select
          ></label
        >
        <label data-ui="field"
          >{c.worker}<select bind:value={directoryTechnicianId}
            ><option value="">{m.all}</option>{#each data.directory as technician}<option
                value={technician.id}
                >{technician.name}{technician.supplierName
                  ? ` · ${technician.supplierName}`
                  : ''}</option
              >{/each}</select
          ></label
        >
        <label data-ui="field"
          >{c.state}<select bind:value={directoryStatus}
            ><option value="active">{m.active}</option><option value="inactive">{m.inactive}</option
            ><option value="all">{m.all}</option></select
          ></label
        >
        <button
          type="button"
          class="secondary-button directory-reset"
          onclick={clearDirectoryFilters}>{c.clearSelection}</button
        >
      </div>
      <h3>{m.suppliers}</h3>
      <div class="supplier-directory">
        {#each supplierPage as supplier}
          <article class="directory-record" data-supplier-id={supplier.id}>
            <div class="directory-identity">
              <strong>{supplier.name}</strong><StatusBadge
                variant={supplier.status === 'active' ? 'success' : 'neutral'}
                text={supplier.status === 'active' ? m.active : m.inactive}
              />
            </div>
            <div class="directory-actions">
              <button
                type="button"
                class="secondary-button"
                onclick={() => editRecord('updateSupplier', supplier)}>{m.edit}</button
              >
              <button
                type="button"
                class={supplier.status === 'active'
                  ? 'primary-button danger-button'
                  : 'secondary-button'}
                onclick={() =>
                  changeStatus(
                    'setSupplierStatus',
                    supplier,
                    supplier.status === 'active' ? 'inactive' : 'active',
                  )}>{supplier.status === 'active' ? m.remove : m.restore}</button
              >
            </div>
          </article>
        {:else}<p class="muted">{m.noMatches}</p>{/each}
      </div>
      {#if sortedSuppliers.length > supplierPage.length}
        <p class="report-more" data-supplier-directory-more>
          <span class="muted"
            >{c.directoryShown
              .replace('{shown}', String(supplierPage.length))
              .replace('{count}', String(sortedSuppliers.length))}</span
          >
          <button
            type="button"
            class="secondary-button"
            onclick={() => (directoryLimit += DIRECTORY_STEP)}>{c.showMoreEntries}</button
          >
        </p>
      {/if}
      <h3>{c.assigned}</h3>
      <div class="supplier-directory">
        {#each technicianPage as technician}
          <article class="directory-record" data-technician-id={technician.id}>
            <div class="directory-identity">
              <strong>{technician.name}</strong><span class="muted">{technician.supplierName}</span
              >{#if technician.email}<span>{technician.email}</span>{/if}<StatusBadge
                variant={technician.status === 'active' ? 'success' : 'neutral'}
                text={technician.status === 'active' ? m.active : m.inactive}
              />
              {#if technician.company || technician.contactName || technician.phone}<small
                  class="muted"
                  >{[technician.company, technician.contactName, technician.phone]
                    .filter(Boolean)
                    .join(' · ')}</small
                >{/if}
            </div>
            <div class="directory-actions">
              <button
                type="button"
                class="secondary-button"
                onclick={() => editRecord('updateTechnician', technician)}>{m.edit}</button
              >
              {#if ['active', 'suspended'].includes(technician.status)}<button
                  type="button"
                  class={technician.status === 'active'
                    ? 'primary-button danger-button'
                    : 'secondary-button'}
                  onclick={() =>
                    changeStatus(
                      'setTechnicianStatus',
                      technician,
                      technician.status === 'active' ? 'suspended' : 'active',
                    )}>{technician.status === 'active' ? m.remove : m.restore}</button
                >{/if}
            </div>
          </article>
        {:else}<p class="muted">{m.noMatches}</p>{/each}
      </div>
      {#if sortedTechnicians.length > technicianPage.length}
        <p class="report-more" data-technician-directory-more>
          <span class="muted"
            >{c.directoryShown
              .replace('{shown}', String(technicianPage.length))
              .replace('{count}', String(sortedTechnicians.length))}</span
          >
          <button
            type="button"
            class="secondary-button"
            onclick={() => (directoryLimit += DIRECTORY_STEP)}>{c.showMoreEntries}</button
          >
        </p>
      {/if}
    </SectionCard>
  {/if}
  <ResponsiveSheet
    open={editor !== null}
    title={editor?.kind === 'update' ? m.edit : editor?.status === 'active' ? m.restore : m.remove}
    closeLabel={m.cancel}
    onclose={() => (editor = null)}
  >
    {#if editor}
      <form
        method="POST"
        action={actionUrl(editor.operation)}
        data-supplier-operation={editor.operation}
        use:formValidation
        class="supplier-editor"
        use:enhance={() => {
          return async ({ result, update }) => {
            await update({ reset: false });
            if (result.type === 'success') editor = null;
          };
        }}
      >
        <input type="hidden" name="id" value={editor.id} />
        {#if currentProblem && form?.operation === editor.operation}
          <ProblemNotice
            problem={currentProblem}
            kind={currentProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
            {remedyLinks}
          />
        {:else if form && !form.success && form.operation === editor.operation}
          <p role="alert">{standaloneActionMessage(data.locale, form)}</p>
        {/if}
        {#if editor.kind === 'update'}
          <label data-ui="field"
            >{c.name}<input
              name="name"
              bind:value={editor.name}
              required
              maxlength={editor.operation === 'updateSupplier' ? 200 : 160}
            /></label
          >
          {#if editor.operation === 'updateTechnician'}
            <label data-ui="field"
              >{c.email}<input
                name="email"
                type="email"
                bind:value={editor.email}
                readonly={Boolean(editor.hasLogin)}
                maxlength="254"
              /></label
            >
            {#if editor.hasLogin}<p class="muted">{m.loginEmail}</p>{/if}
          {/if}
          {#if editor.operation === 'updateTechnician'}
            <label data-ui="field"
              >{c.phone}<input name="phone" bind:value={editor.phone} maxlength="80" /></label
            >
            <label data-ui="field"
              >{c.company}<input
                name="company"
                bind:value={editor.company}
                maxlength="200"
              /></label
            >
            <label data-ui="field"
              >{c.contactName}<input
                name="contactName"
                bind:value={editor.contactName}
                maxlength="160"
              /></label
            >
            <label data-ui="field"
              >{c.notes}<textarea name="notes" bind:value={editor.notes} maxlength="5000"
              ></textarea></label
            >
          {/if}
          {#if editor.operation === 'updateSupplier'}
            <label data-ui="field"
              >{c.email}<input
                name="contactEmail"
                type="email"
                bind:value={editor.contactEmail}
                maxlength="254"
              /></label
            >
            <label data-ui="field"
              >{c.phone}<input name="phone" bind:value={editor.phone} maxlength="80" /></label
            >
            <label data-ui="field"
              >{c.address}<input
                name="address"
                bind:value={editor.address}
                maxlength="500"
              /></label
            >
            <label data-ui="field"
              >{c.notes}<textarea name="notes" bind:value={editor.notes} maxlength="5000"
              ></textarea></label
            >
          {/if}
        {:else}
          <input type="hidden" name="status" value={editor.status} />
          <strong>{editor.name}</strong>
          <p>
            {editor.status === 'active'
              ? editor.operation === 'setSupplierStatus'
                ? m.restoreSupplierNote
                : m.restoreTechnicianNote
              : editor.operation === 'setSupplierStatus'
                ? m.removeSupplierNote
                : m.removeTechnicianNote}
          </p>
          <label class="check"
            ><input type="checkbox" name="confirmed" value="yes" required />{m.confirm}</label
          >
        {/if}
        <div class="form-actions">
          <button type="button" class="secondary-button" onclick={() => (editor = null)}
            >{m.cancel}</button
          >
          <button
            class={editor.kind === 'status' && editor.status !== 'active'
              ? 'primary-button danger-button'
              : 'primary-button'}
            >{editor.kind === 'update'
              ? m.save
              : editor.status === 'active'
                ? m.restore
                : m.remove}</button
          >
        </div>
      </form>
    {/if}
  </ResponsiveSheet>
  {#if ['personnel', 'time', 'report'].includes(workspaceAction)}
    <!-- T34: on Record hours the period card folds to one line so the technician list and hours come first on a phone. -->
    <SectionCard
      title={workspaceAction === 'time' ? periodCardTitle : m.filters}
      collapsible={workspaceAction === 'time'}
      expanded={workspaceAction !== 'time' || Boolean(data.periodProblem)}
    >
      {#if data.periodProblem}
        <div id="supplier-period-problem" bind:this={periodProblemContainer}>
          <ProblemNotice
            problem={data.periodProblem}
            kind="error"
            remedyLinks={{
              review_report_period: {
                label: portalText(data.locale, 'problem.remedy.reviewReportPeriod'),
                href: periodFromError ? '#supplier-period-from' : '#supplier-period-to',
              },
            }}
          />
          {#if periodFromError && periodToError}
            <div data-ui="validation-summary" tabindex="-1">
              <strong>{portalText(data.locale, 'Check the highlighted fields')}</strong>
              <ul>
                <li>
                  <a href="#supplier-period-from"
                    >{c.from}: {portalText(data.locale, periodFromError)}</a
                  >
                </li>
                <li>
                  <a href="#supplier-period-to">{c.to}: {portalText(data.locale, periodToError)}</a>
                </li>
              </ul>
            </div>
          {/if}
        </div>
      {/if}
      <form
        method="GET"
        action={`${base}/supplier#supplier-workspace`}
        class="filters"
        onsubmit={rememberPeriodScroll}
      >
        <input type="hidden" name="workspaceAction" value={workspaceAction} />
        <input type="hidden" name="viewportScrollY" value="" />
        <label data-ui="field"
          >{c.project}<select name="projectId" value={data.projectId}
            >{#each data.projects as p}<option value={p.id}>{p.name}</option>{/each}</select
          ></label
        >
        <label data-ui="field"
          >{c.from}<input
            id="supplier-period-from"
            type={periodDateInvalid && periodFromError ? 'text' : 'date'}
            name="from"
            value={data.from}
            required
            aria-invalid={periodFromError ? 'true' : undefined}
            aria-describedby={periodFromError ? 'supplier-period-from-error' : undefined}
          />{#if periodFromError}<small id="supplier-period-from-error" role="alert"
              >{portalText(data.locale, periodFromError)}</small
            >{/if}</label
        >
        <label data-ui="field"
          >{c.to}<input
            id="supplier-period-to"
            type={periodDateInvalid && periodToError ? 'text' : 'date'}
            name="to"
            value={data.to}
            required
            aria-invalid={periodToError ? 'true' : undefined}
            aria-describedby={periodToError ? 'supplier-period-to-error' : undefined}
          />{#if periodToError}<small id="supplier-period-to-error" role="alert"
              >{portalText(data.locale, periodToError)}</small
            >{/if}</label
        >
        <label data-ui="field"
          >{c.reportLanguage}<select name="lang" value={data.locale}
            ><option value="en">{portalText(data.locale, 'English')}</option><option value="es"
              >{portalText(data.locale, 'Spanish')}</option
            ><option value="pt">{portalText(data.locale, 'Portuguese')}</option></select
          ></label
        >
        <button class="primary-button">{c.apply}</button>
      </form>
      {#if workspaceAction === 'report' && !data.periodProblem}
        <p>
          <a
            href={`${base}/supplier/report?projectId=${encodeURIComponent(data.projectId)}&from=${data.from}&to=${data.to}&lang=${data.locale}`}
            >{c.print}</a
          >
        </p>
      {/if}
    </SectionCard>
  {/if}
  {#snippet projects(operation: string)}
    <label data-ui="field"
      >{c.project}<select
        name="projectId"
        required
        onchange={operation === 'assignTechnician'
          ? (event) => (assignProjectId = (event.currentTarget as HTMLSelectElement).value)
          : undefined}
        value={value(
          operation,
          'projectId',
          ['grant', 'addTechnician', 'assignTechnician'].includes(operation) &&
            !data.projects.some((project) => project.id === $page.url.searchParams.get('projectId'))
            ? operation !== 'grant' && data.projects.length === 1
              ? String(data.projects[0]?.id ?? '')
              : ''
            : data.projectId,
        )}
        ><option value="">{c.select}</option>{#each data.projects as p}<option value={p.id}
            >{p.name}</option
          >{/each}</select
      ></label
    >
  {/snippet}
  {#snippet suppliers(operation: string)}
    <label data-ui="field"
      >{c.provider}<select
        name="supplierId"
        required
        value={value(
          operation,
          'supplierId',
          ['grant', 'addTechnician'].includes(operation)
            ? ''
            : String(data.suppliers.find((s) => s.status === 'active')?.id || ''),
        )}
        ><option value="">{c.select}</option
        >{#each data.suppliers.filter((s) => s.status === 'active') as s}<option value={s.id}
            >{s.name}</option
          >{/each}</select
      ></label
    >
  {/snippet}
  {#snippet dates(operation: string)}
    <label data-ui="field"
      >{c.starts}<input
        name="startsOn"
        type="date"
        oninput={(event) => {
          // T70: the end date cannot be before the start the person just typed.
          const end = event.currentTarget.form?.elements.namedItem('endsOn');
          if (end instanceof HTMLInputElement) end.min = event.currentTarget.value;
        }}
        value={value(
          operation,
          'startsOn',
          operation === 'assignTechnician' && assignDefaultStart ? assignDefaultStart : today,
        )}
        required
      /></label
    >
    <label data-ui="field"
      >{c.ends}<input
        name="endsOn"
        type="date"
        min={value(
          operation,
          'startsOn',
          operation === 'assignTechnician' && assignDefaultStart ? assignDefaultStart : today,
        ) || undefined}
        value={value(operation, 'endsOn')}
      /></label
    >
  {/snippet}
  {#if data.owner && workspaceAction === 'setup'}
    <SectionCard title={c.createProvider} id="supplier-setup"
      ><form
        method="POST"
        action={actionUrl('createSupplier')}
        data-supplier-operation="createSupplier"
        use:formValidation
      >
        <label data-ui="field"
          >{c.name}<input
            name="name"
            required
            maxlength="160"
            value={value('createSupplier', 'name')}
          /></label
        >
        <label data-ui="field"
          >{c.email}<input
            name="contactEmail"
            type="email"
            maxlength="254"
            value={value('createSupplier', 'contactEmail')}
          /></label
        >
        <label data-ui="field"
          >{c.phone}<input
            name="phone"
            maxlength="80"
            value={value('createSupplier', 'phone')}
          /></label
        >
        <label data-ui="field"
          >{c.address}<input
            name="address"
            maxlength="500"
            value={value('createSupplier', 'address')}
          /></label
        >
        <label data-ui="field"
          >{c.notes}<textarea name="notes" maxlength="5000"
            >{value('createSupplier', 'notes')}</textarea
          ></label
        >
        <button class="primary-button">{c.createProvider}</button>
      </form></SectionCard
    >
    <SectionCard title={c.owner}>
      <p>{c.restricted}</p>
      <form
        method="POST"
        action={actionUrl('setProfile')}
        data-supplier-operation="setProfile"
        use:formValidation
      >
        <label data-ui="field"
          >{portalText(data.locale, 'Search accounts')}<input
            type="search"
            bind:value={accountSearch}
            autocomplete="off"
          /></label
        >
        <label class="check"
          ><input type="checkbox" bind:checked={showOtherAccounts} />{g.showOtherAccounts}</label
        >
        {#if !filteredAccounts.length}<p role="status" class="muted">
            {showOtherAccounts || accountSearch.trim()
              ? portalText(data.locale, 'No matching records.')
              : g.noLinkedAccounts}
          </p>{/if}
        <label data-ui="field"
          >{c.account}<select
            name="userId"
            required
            bind:value={selectedAccount}
            onchange={(event) => selectProfileAccount(event.currentTarget.value)}
            ><option value="">{c.select}</option>{#each filteredAccounts as account}<option
                value={account.id}
                >{account.name}{account.email ? ` <${account.email}>` : ''} · {account.profile ===
                'supplier_coordinator'
                  ? c.coordinator
                  : account.profile === 'external_technician'
                    ? c.technician
                    : c.standard}</option
              >{/each}</select
          ></label
        >
        <label data-ui="field"
          >{c.profile}<select name="profile" required bind:value={selectedProfile}
            ><option value="">{c.select}</option><option value="supplier_coordinator"
              >{c.coordinator}</option
            ><option value="external_technician">{c.technician}</option><option value="standard"
              >{c.standard}</option
            ></select
          ></label
        >
        {#if selectedProfile && selectedProfile !== 'standard'}
          <label data-ui="field"
            >{c.provider}<select name="supplierId" required bind:value={selectedSupplier}
              ><option value="">{c.select}</option
              >{#each data.suppliers.filter((s) => s.status === 'active') as supplier}<option
                  value={supplier.id}>{supplier.name}</option
                >{/each}</select
            ></label
          >
        {/if}
        {#if selectedProfile}
          <label class="check"
            ><input type="checkbox" name="confirmed" value="yes" required />{selectedProfile ===
            'standard'
              ? g.profileConfirmStandard
              : g.profileConfirm}</label
          >
        {/if}
        <button class="primary-button">{c.saveProfile}</button>
      </form>
    </SectionCard>
  {/if}
  {#if data.owner && workspaceAction === 'authorize'}
    <SectionCard title={c.grant}>
      <form
        id="supplier-authorize"
        method="POST"
        action={actionUrl('grant')}
        data-supplier-operation="grant"
        use:formValidation
        onchange={(event) => {
          const target = event.target as HTMLSelectElement | null;
          if (target?.name === 'supplierId') grantSupplierId = target.value;
        }}
      >
        {@render suppliers('grant')}{@render projects('grant')}
        <label data-ui="field"
          >{c.coordinator}<select
            name="coordinatorId"
            required
            disabled={!grantSupplierId || !grantCoordinators.length}
            value={value('grant', 'coordinatorId')}
            ><option value="">{c.select}</option>{#each grantCoordinators as account}<option
                value={account.id}
                >{account.name}{account.email ? ` <${account.email}>` : ''}</option
              >{/each}</select
          >
          {#if !grantSupplierId}<small class="muted">{g.coordinatorPickSupplier}</small
            >{:else if !grantCoordinators.length}<small class="muted">{g.coordinatorNone}</small
            >{/if}</label
        >
        {@render dates('grant')}<button class="primary-button">{c.grant}</button>
      </form>
    </SectionCard>
    <SectionCard title={c.grants}>
      {#each data.grants as grant}<article>
          <p>
            <strong>{grant.supplierName}</strong> · {grant.projectName} · {grant.coordinatorName}
          </p>
          <p>
            {shortDate(grant.startsOn)} — {grant.endsOn ? shortDate(grant.endsOn) : '…'} · {supplierStateLabel(
              data.locale,
              grant.status,
            )}
          </p>
          {#if grant.status === 'active'}<details
              class="revoke-grant"
              open={form?.operation === 'revoke' && !form?.success && form?.values?.id === grant.id}
            >
              <summary>{g.revokeOpen}</summary>
              <form
                method="POST"
                action={actionUrl('revoke')}
                data-supplier-operation="revoke"
                use:formValidation
              >
                <p class="muted">{g.revokeHelp}</p>
                <input type="hidden" name="id" value={grant.id} />
                <label data-ui="field"
                  >{g.revokeReason}<textarea name="reason" required maxlength="2000"
                    >{form?.operation === 'revoke' && form?.values?.id === grant.id
                      ? (form.values.reason ?? '')
                      : ''}</textarea
                  ></label
                >
                <button class="danger-button">{g.revokeConfirm}</button>
              </form>
            </details>{/if}
        </article>{:else}<p>{c.empty}</p>{/each}
    </SectionCard>
  {/if}
  {#if data.projects.length && workspaceAction === 'personnel'}
    <SectionCard title={c.add} id="supplier-personnel">
      <p>{c.personnel}</p>
      <form
        method="POST"
        action={actionUrl('addTechnician')}
        data-supplier-operation="addTechnician"
        use:formValidation
      >
        {#if currentProblem && form?.operation === 'addTechnician' && !Object.keys(currentProblem.fieldErrors ?? {}).length}
          <ProblemNotice
            problem={currentProblem}
            kind={currentProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
            {remedyLinks}
          />
        {/if}
        {#if data.owner}{@render suppliers('addTechnician')}{/if}
        {@render projects('addTechnician')}
        <label data-ui="field"
          >{c.name}<input
            name="name"
            required
            maxlength="160"
            value={value('addTechnician', 'name')}
          /></label
        >
        <label data-ui="field"
          >{c.email}<input
            name="email"
            type="email"
            value={value('addTechnician', 'email')}
          /></label
        >
        <label data-ui="field"
          >{c.phone}<input
            name="phone"
            maxlength="80"
            value={value('addTechnician', 'phone')}
          /></label
        >
        <label data-ui="field"
          >{c.company}<input
            name="company"
            maxlength="200"
            value={value('addTechnician', 'company')}
          /></label
        >
        <label data-ui="field"
          >{c.contactName}<input
            name="contactName"
            maxlength="160"
            value={value('addTechnician', 'contactName')}
          /></label
        >
        <label data-ui="field"
          >{c.notes}<textarea name="notes" maxlength="5000"
            >{value('addTechnician', 'notes')}</textarea
          ></label
        >
        {@render dates('addTechnician')}<button class="primary-button">{c.add}</button>
      </form>
    </SectionCard>
    <SectionCard title={c.assign}>
      <form
        method="POST"
        action={actionUrl('assignTechnician')}
        data-supplier-operation="assignTechnician"
        use:formValidation
      >
        {#if currentProblem && form?.operation === 'assignTechnician'}
          <ProblemNotice
            problem={currentProblem}
            kind={currentProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
            {remedyLinks}
          />
        {/if}
        <label data-ui="field"
          >{c.worker}<select name="workerId" required value={value('assignTechnician', 'workerId')}
            ><option value="">{c.select}</option>{#each data.technicians as t}<option value={t.id}
                >{t.name}</option
              >{/each}</select
          ></label
        >
        {@render projects('assignTechnician')}{@render dates('assignTechnician')}<button
          >{c.assign}</button
        >
      </form>
    </SectionCard>
    <SectionCard title={c.assigned}
      ><p class="muted">{c.assignedHelp}</p>
      <ul>
        {#each data.assigned as t}<li>
            {t.name} · {teamPeriod(t.startsOn, t.endsOn)}
            {#if today && t.startsOn > today}<StatusBadge variant="neutral">{c.future}</StatusBadge
              >{/if}
          </li>{/each}
      </ul></SectionCard
    >
    {#if data.supplierExpenseRules?.length}
      <!-- D4: who pays each technician's expenses (set by J&A; read-only here). -->
      <SectionCard title={supplierExpenseText(data.locale, 'coordTitle')}>
        <ul data-supplier-expense-rules>
          {#each data.supplierExpenseRules as rule (rule.workerId)}
            <li data-supplier-expense-rule={rule.carrier}>
              <!-- Item 14: the rule date and who paid before it. -->
              {supplierExpenseText(
                data.locale,
                rule.since && rule.previousCarrier && rule.previousCarrier !== rule.carrier
                  ? rule.carrier === 'supplier'
                    ? 'coordSupplierSince'
                    : 'coordJaSince'
                  : rule.carrier === 'supplier'
                    ? 'coordSupplier'
                    : 'coordJa',
                {
                  name: data.assigned.find((t) => String(t.id) === rule.workerId)?.name ?? '',
                  project: data.projects.find((p) => String(p.id) === rule.projectId)?.name ?? '',
                  date: rule.since ? shortDate(rule.since) : '',
                },
              )}{#if rule.next}
                {' '}{supplierExpenseText(
                  data.locale,
                  rule.next.carrier === 'supplier' ? 'techNextSupplier' : 'techNextJa',
                  { date: shortDate(rule.next.from), supplier: rule.supplierName },
                )}{/if}
            </li>
          {/each}
        </ul>
      </SectionCard>
    {/if}
  {:else if workspaceAction === 'personnel'}
    <p>{c.empty}</p>
  {/if}
  {#if data.projects.length && workspaceAction === 'time' && !data.owner}
    <!-- T34: after a native save the shared workspace restore aligns this card's top (notice + Send) under the top bar. -->
    <SectionCard title={c.time} id="supplier-time-card" data-navigation-align="start">
      {#if batchNoticeInCard && form?.success && form.outcome}
        <!-- T34: the save/send confirmation sits right above the drafts and the Send button, in view after saving. -->
        <p class="supplier-batch-notice" role="status">
          {#if form.operation === 'createTimeBatch'}
            {form.outcome.replayed ? c.batchAlreadySaved : c.batchSaved}: {form.outcome.createdCount}
            {form.outcome.createdCount === 1 ? c.draft : c.drafts} · {form.outcome.projectName} · {shortDate(
              form.outcome.workDate,
            )} · {decimalHours(form.outcome.totalMinutes)}
            {c.teamHours}
          {:else if form.operation === 'submitTimeBatch'}
            {form.outcome.submittedCount}
            {form.outcome.submittedCount === 1 ? c.draftSubmitted : c.draftsSubmitted}
          {/if}
        </p>
      {/if}
      {#if data.entries.length && !openDrafts.length}
        <!-- T26/T34: with unsent drafts the table below already counts them; no second counter. -->
        <p class="period-summary">
          {(data.entries.length === 1 ? c.periodEntriesOne : c.periodEntries)
            .replace('{count}', String(data.entries.length))
            .replace('{drafts}', String(openDrafts.length))}
        </p>
      {/if}
      {#if data.entries.length}
        <button
          type="button"
          class="link-button"
          onclick={() => selectWorkspaceAction('report')}>{c.seeReport} <DirectionIcon /></button
        >
      {/if}
      {#if openDrafts.length}
        <!-- T26: every unsent draft (any date), reviewed in a table before it is sent. -->
        <form
          method="POST"
          action={actionUrl('submitTimeBatch')}
          data-supplier-operation="submitTimeBatch"
          class="batch-submit crew-drafts-submit"
          data-crew-submit
          use:formValidation
        >
          <input
            type="hidden"
            name="entries"
            value={JSON.stringify(
              selectedDrafts.map((entry) => ({
                id: String(entry.id),
                version: Number(entry.version),
              })),
            )}
          />
          <h3 class="drafts-title">
            {d.draftsTitle.replace('{count}', String(openDrafts.length))}
          </h3>
          {#if sendableDrafts.length > 1}
            <!-- B3: every draft starts ticked; untick one to keep it back. -->
            <label class="check drafts-all"
              ><input
                type="checkbox"
                data-supplier-draft-all
                checked={selectedDrafts.length === sendableDrafts.length}
                indeterminate={selectedDrafts.length > 0 &&
                  selectedDrafts.length < sendableDrafts.length}
                onchange={(event) => toggleAllDrafts(event.currentTarget.checked)}
              />{d.selectAllDrafts}</label
            >
          {/if}
          <div class="drafts-table-wrap">
            <table class="drafts-table">
              <thead>
                <tr>
                  <th scope="col" class="drafts-pick"
                    ><span class="visually-hidden">{d.sendDraft}</span></th
                  >
                  <th scope="col">{c.worker}</th>
                  <th scope="col">{c.date}</th>
                  <th scope="col">{c.category}</th>
                  <th scope="col">{c.actualHours}</th>
                  <th scope="col">{c.summary}</th>
                  <th scope="col"><span class="visually-hidden">{c.edit}</span></th>
                </tr>
              </thead>
              <tbody>
                {#each sendableDrafts as entry (entry.id)}
                  <tr>
                    <td class="drafts-pick"
                      ><label class="check"
                        ><input
                          type="checkbox"
                          data-supplier-draft-pick={String(entry.id)}
                          checked={!heldBackDraftIds.includes(String(entry.id))}
                          onchange={(event) =>
                            toggleDraft(String(entry.id), event.currentTarget.checked)}
                        /><span class="visually-hidden"
                          >{d.sendDraft}: {entry.workerName} · {shortDate(entry.workDate)}</span
                        ></label
                      ></td
                    >
                    <td data-label={c.worker}>{entry.workerName}</td>
                    <td data-label={c.date}>{shortDate(entry.workDate)}</td>
                    <td data-label={c.category}>{supplierCategoryLabel(data.locale, entry.category)}</td>
                    <td data-label={c.actualHours}
                      >{#if entry.startTime && entry.endTime}{entry.startTime}–{entry.endTime}&nbsp;·&nbsp;
                      {/if}{decimalHours(entry.minutes)} h</td
                    >
                    <td data-label={c.summary}>{entry.summary}</td>
                    <td class="drafts-edit"><a href={reportEntryHref(entry)}>{d.editOrDiscard}</a></td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
          <!-- A6: totals per technician and week, like the approval queue. -->
          <div class="week-totals" data-supplier-draft-week-totals>
            <h4>{c.weekTotals}</h4>
            <ul>
              {#each draftWeekTotals as total (`${total.weekStart}|${total.workerId}`)}
                <li>
                  <span>{total.workerName} · {weekRangeLabel(total.weekStart)}</span>
                  <span>{entriesCountLabel(total.count)} · <strong>{hoursLabel(total.minutes)}</strong></span>
                </li>
              {/each}
            </ul>
          </div>
          <p class="period-summary" data-supplier-drafts-selected>
            {d.selectedDrafts
              .replace('{count}', String(selectedDrafts.length))
              .replace('{total}', String(sendableDrafts.length))
              .replace('{hours}', hoursLabel(selectedDraftMinutes))}
          </p>
          {#if !selectedDrafts.length}<p class="cell-warn" role="status">{d.noDraftSelected}</p>{/if}
          <label class="check"
            ><input
              type="checkbox"
              required
              name="reviewed"
              value="yes"
              bind:checked={draftsReviewed}
            />{d.reviewedConfirm}</label
          >
          <button class="primary-button" disabled={!draftsReviewed || !selectedDrafts.length}
            >{(selectedDrafts.length === 1 ? c.submitDraftsOne : c.submitDrafts).replace(
              '{count}',
              String(selectedDrafts.length),
            )}</button
          >
        </form>
      {/if}
      <p>{c.batchHelp}</p>
      <form
        id="supplier-time-batch"
        method="POST"
        action={actionUrl('createTimeBatch')}
        data-supplier-operation="createTimeBatch"
        use:formValidation
        oninput={readSharedMinutes}
        onchange={readSharedMinutes}
      >
        {#if currentProblem && form?.operation === 'createTimeBatch'}
          <ProblemNotice
            problem={currentProblem}
            kind={currentProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
            status={currentProblem.code === 'UNEXPECTED_ERROR'
              ? undefined
              : portalText(data.locale, 'problem.supplier.batchNoneSaved')}
            {remedyLinks}
          />
        {/if}
        <input
          type="hidden"
          name="requestId"
          value={value('createTimeBatch', 'requestId', data.batchRequestId)}
        />
        <input type="hidden" name="projectId" value={data.projectId} />
        <input type="hidden" name="workerIds" value={selectedWorkerIds.join(',')} />
        <input
          type="hidden"
          name="workerHours"
          value={JSON.stringify(
            Object.fromEntries(selectedWorkerIds.map((id) => [id, workerHours[id] ?? ''])),
          )}
        />
        {#if eligibleAssigned.length}
          <!-- B2: fills only technicians without hours on this date; nothing is saved or sent. -->
          <div class="copy-last-week">
            <button
              type="button"
              class="secondary-button"
              data-supplier-copy-last-week
              onclick={copyLastWeek}>{c.copyLastWeek}</button
            >
            <small class="muted">{c.copyLastWeekHelp.replace('{date}', shortDate(copySourceDate))}</small>
            {#if copyNotice}<p class="form-help" role="status" data-supplier-copy-notice>
                {copyNotice}
              </p>{/if}
          </div>
        {/if}
        <div class="batch-team">
          <!-- T34: search and bulk selection only help with a long team; a short list is ticked directly. -->
          {#if eligibleAssigned.length > shortTeamLimit || teamSearch}
            <label data-ui="field"
              >{c.findTechnician}<input type="search" bind:value={teamSearch} /></label
            >
            <div class="batch-team-actions">
              <button type="button" class="secondary-button" onclick={addVisibleTechnicians}
                >{c.selectVisible}</button
              >
              <button
                type="button"
                class="secondary-button"
                onclick={() => (selectedWorkerIds = [])}>{c.clearSelection}</button
              >
              <strong>{selectedWorkerIds.length} {c.selected}</strong>
            </div>
          {/if}
          <div class="batch-technicians">
            {#each filteredAssigned as technician}
              <label class="check batch-technician">
                <input
                  type="checkbox"
                  value={String(technician.id)}
                  bind:group={selectedWorkerIds}
                  disabled={selectedWorkerIds.length >= batchLimit &&
                    !selectedWorkerIds.includes(String(technician.id))}
                />
                <span>{technician.name} · {teamPeriod(technician.startsOn, technician.endsOn)}</span
                >
              </label>
            {:else}{#if !outsideAssigned.length}<p class="muted">{m.noMatches}</p>{/if}{/each}
            {#each outsideAssigned as outside (outside.technician.id)}
              <label
                class="check batch-technician batch-technician--outside"
                data-supplier-outside={outside.technician.id}
              >
                <input
                  type="checkbox"
                  disabled
                  checked={heldWorkerIds.includes(String(outside.technician.id))}
                />
                <span
                  >{outside.technician.name} · {(outside.reason === 'before'
                    ? c.notOnTeamFrom
                    : c.notOnTeamUntil
                  ).replace('{date}', shortDate(outside.date))}</span
                >
              </label>
            {/each}
          </div>
        </div>
        <label data-ui="field"
          >{c.date}<input type="date" name="workDate" bind:value={batchWorkDate} required /></label
        >
        <label data-ui="field"
          >{c.category}<select
            name="category"
            value={canonicalCategory(value('createTimeBatch', 'category', 'regular'))}
            >{#each supplierTimeCategories as category (category)}<option value={category}
                >{supplierCategoryLabel(data.locale, category)}</option
              >{/each}</select
          ></label
        >
        <fieldset>
          <legend>{c.batchHoursLegend}</legend>
          <label class="check"
            ><input type="radio" name="batchMode" value="shared" bind:group={batchMode} />
            {c.sharedHours}</label
          >
          <label class="check"
            ><input type="radio" name="batchMode" value="individual" bind:group={batchMode} />
            {c.individualHours}</label
          >
        </fieldset>
        {#if batchMode === 'shared'}
          <div class="time-interval-block">
            <TimeIntervalFields
              translate={(key) => portalText(data.locale, key)}
              initialStart={value('createTimeBatch', 'startTime')}
              initialEnd={value('createTimeBatch', 'endTime')}
              initialBreak={Number(value('createTimeBatch', 'breakMinutes', '0'))}
            />
            <p class="muted">{c.overnightHint}</p>
            {#each batchDayChecks.block as check (check.workerId)}
              <p class="cell-error" role="alert" data-supplier-day-block>
                {dayCheckText(c.dayOver24Person, check)}
              </p>
            {/each}
            {#each batchDayChecks.warn as check (check.workerId)}
              <p class="cell-warn" data-supplier-day-warn>{dayCheckText(c.dayOver12Person, check)}</p>
            {/each}
          </div>
        {:else}
          <div class="batch-technicians">
            {#each eligibleAssigned.filter( (technician) => selectedWorkerIds.includes(String(technician.id)), ) as technician}
              <!-- A3/B1: live "= 9 h 50 min" hint, H:MM after leaving the field, 12 h / 24 h day check. -->
              <SupplierHoursField
                label={`${technician.name} · ${c.personHours}`}
                bind:value={workerHours[String(technician.id)]}
                required
                placeholder={data.locale === 'en' ? '7.5' : '7,5'}
                invalidMessage={c.personHoursInvalid}
                ariaInvalid={workerHoursRejected &&
                  !validPersonHours(workerHours[String(technician.id)] ?? '')}
                otherMinutes={supplierRecordedMinutes(
                  dayMinutes,
                  String(technician.id),
                  batchWorkDate,
                )}
                dayWarnText={(total) =>
                  dayCheckText(c.dayOver12Person, { workerId: String(technician.id), minutes: total })}
                dayBlockText={(total) =>
                  dayCheckText(c.dayOver24Person, { workerId: String(technician.id), minutes: total })}
              />
            {/each}
          </div>
        {/if}
        <label data-ui="field"
          >{c.summary}<textarea name="summary" maxlength="2000"
            >{value('createTimeBatch', 'summary')}</textarea
          ></label
        ><button
          class="primary-button"
          disabled={selectedWorkerIds.length === 0 || batchDayChecks.block.length > 0}
          >{c.saveSelected}</button
        >
      </form>
    </SectionCard>
  {:else if workspaceAction === 'time' && !data.owner}
    <p>{c.empty}</p>
  {/if}
  {#if data.projects.length && workspaceAction === 'report' && !data.periodProblem}
    <SectionCard title={c.report} id="supplier-report" data-navigation-align="start">
      {#if reportNoticeInCard}
        <p class="supplier-batch-notice" role="status" data-supplier-report-notice>
          {form?.operation === 'correctTime'
            ? d.correctionSaved
            : form?.operation === 'sendBackTime'
              ? d.sentBack
              : savedMessage(form?.operation)}
        </p>
      {/if}
      {#if submissionFailure}
        <div data-submission-problem>
          <ProblemNotice
            problem={submissionFailure}
            kind={submissionFailure.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
            status={submissionFailure.code === 'UNEXPECTED_ERROR'
              ? undefined
              : portalText(data.locale, 'problem.supplier.timeSubmissionNoneSubmitted')}
            {remedyLinks}
          />
        </div>
        <div
          class="submission-recovery"
          role="group"
          aria-label={portalText(data.locale, 'problem.supplier.timeSubmissionAttempted', {
            count: attemptedSubmission.length,
          })}
        >
          <strong
            >{portalText(data.locale, 'problem.supplier.timeSubmissionAttempted', {
              count: attemptedSubmission.length,
            })}</strong
          >
          <ul>
            {#each attemptedSubmission as attempted, index (index)}
              {@const current = submissionCurrent.find((entry) => entry.id === attempted.id)}
              <li>
                {#if current}
                  {current.workerName} · {shortDate(current.workDate)} · {portalText(
                    data.locale,
                    'problem.supplier.timeSubmissionCurrentState',
                    { status: supplierStateLabel(data.locale, current.state) },
                  )}
                  <a href={reportEntryHref(current)} data-sveltekit-reload
                    >{portalText(data.locale, 'problem.remedy.reviewUpdatedRecord')}</a
                  >
                {:else}
                  {portalText(data.locale, 'problem.supplier.timeSubmissionUnavailable')}
                  {#if submissionFailure.remedies.some((remedy) => remedy.id === 'contact_owner')}
                    {' '}· {portalText(data.locale, 'problem.remedy.contactOwner')}
                  {/if}
                {/if}
              </li>
            {/each}
          </ul>
          <p>{portalText(data.locale, 'problem.supplier.timeSubmissionReviewRequired')}</p>
        </div>
      {/if}
      {#if !data.owner && draftEntries.length}
        <!-- T26: drafts are reviewed and sent in one place (Record hours); here they are only listed. -->
        <div class="report-drafts-pointer" role="note">
          <p>
            {(draftEntries.length === 1 ? d.reportDraftsOne : d.reportDrafts).replace(
              '{count}',
              String(draftEntries.length),
            )}
          </p>
          <button
            type="button"
            class="secondary-button"
            onclick={() => selectWorkspaceAction('time')}>{d.reviewAndSend} <DirectionIcon /></button
          >
        </div>
      {/if}
      {#if reportWeekTotals.length}
        <!-- A6: totals per technician and week, like the approval queue. -->
        <div class="week-totals" data-supplier-report-week-totals>
          <h3>{c.weekTotals}</h3>
          <ul>
            {#each reportWeekTotals as total (`${total.weekStart}|${total.workerId}`)}
              <li>
                <span>{total.workerName} · {weekRangeLabel(total.weekStart)}</span>
                <span>{entriesCountLabel(total.count)} · <strong>{hoursLabel(total.minutes)}</strong></span>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
      {#each visibleReportEntries as entry (entry.id)}
        <article>
          <h3>{entry.workerName} · {shortDate(entry.workDate)}</h3>
          <p>
            {#if entry.startTime && entry.endTime}{entry.startTime} – {entry.endTime} ·
            {/if}{decimalHours(entry.minutes)} · {c.actualHours} · {supplierStateLabel(
              data.locale,
              entry.state,
            )}
          </p>
          <p>{entry.summary}</p>
          <p>{c.recordedBy}: {entry.recordedByName || entry.workerName}</p>
          {#if entry.isSuperseded}<p>{c.superseded}</p>{/if}
          {#if !entry.isSuperseded && (entry.state === 'needs_changes' || entry.state === 'rejected')}
            <div class="review-note" role="note">
              {#if entry.reviewNote}<p><strong>{d.reviewNote}:</strong> {entry.reviewNote}</p>{/if}
              {#if !data.owner}<p>
                  {entry.state === 'needs_changes' ? d.returnedHint : d.rejectedHint}
                </p>{/if}
            </div>
          {/if}
          {#if !data.owner && entry.state === 'needs_changes' && !entry.isSuperseded}
            <form
              method="POST"
              action={actionUrl('correctTime')}
              data-supplier-operation="correctTime"
              use:formValidation
            >
              <input type="hidden" name="id" value={entry.id} /><input
                type="hidden"
                name="requestId"
                value={form?.operation === 'correctTime' && form.values?.id === entry.id
                  ? form.values.requestId
                  : data.correctionRequestId}
              />
              <h4>{c.correction}</h4>
              <label data-ui="field"
                >{c.date}<input
                  type="date"
                  name="workDate"
                  required
                  value={correctionValue(String(entry.id), 'workDate', String(entry.workDate))}
                /></label
              >
              <label data-ui="field"
                >{c.category}<select
                  name="category"
                  value={canonicalCategory(
                    correctionValue(String(entry.id), 'category', String(entry.category)),
                  )}
                  required
                  >{#each supplierTimeCategories as category (category)}<option value={category}
                      >{supplierCategoryLabel(data.locale, category)}</option
                    >{/each}</select
                ></label
              >
              {#if entry.startTime && entry.endTime}
                <input type="hidden" name="durationMode" value="interval" />
                <fieldset class="time-interval">
                  <legend>{c.interval}</legend>
                  <label data-ui="field"
                    >{c.startTime}<input
                      type="time"
                      name="startTime"
                      required
                      value={correctionValue(String(entry.id), 'startTime', entry.startTime)}
                    /></label
                  >
                  <label data-ui="field"
                    >{c.endTime}<input
                      type="time"
                      name="endTime"
                      required
                      value={correctionValue(String(entry.id), 'endTime', entry.endTime)}
                    /></label
                  >
                  <label data-ui="field"
                    >{c.breakHours}<input
                      inputmode="decimal"
                      name="breakHours"
                      value={correctionValue(
                        String(entry.id),
                        'breakHours',
                        decimalHours(Number(entry.breakMinutes ?? 0)),
                      )}
                      oninput={syncBreakHours}
                    /><input
                      type="hidden"
                      name="breakMinutes"
                      value={correctionValue(
                        String(entry.id),
                        'breakMinutes',
                        String(entry.breakMinutes ?? 0),
                      )}
                    /></label
                  >
                </fieldset>
              {:else}
                <input type="hidden" name="durationMode" value="duration" />
                <!-- A3/B1: same hours field as Record team hours (hint, H:MM, day check). -->
                <SupplierHoursField
                  label={c.durationHours}
                  name="durationHours"
                  required
                  value={correctionValue(
                    String(entry.id),
                    'durationHours',
                    decimalHours(Number(entry.minutes)),
                  )}
                  invalidMessage={portalText(data.locale, 'problem.supplier.durationRange')}
                  otherMinutes={otherDayMinutes(entry)}
                  dayWarnText={entryDayText(c.dayOver12, entry)}
                  dayBlockText={() => c.dayOver24}
                />
              {/if}
              <label data-ui="field"
                >{c.summary}<textarea name="summary"
                  >{correctionValue(String(entry.id), 'summary', String(entry.summary))}</textarea
                ></label
              >
              <label data-ui="field"
                >{c.reason}<input
                  name="reason"
                  required
                  maxlength="1000"
                  value={form?.operation === 'correctTime' && form.values?.id === entry.id
                    ? form.values.reason
                    : ''}
                /></label
              ><button class="primary-button">{c.correction}</button>
            </form>
          {/if}
          {#if !data.owner && entry.state === 'submitted'}
            <!-- Owner decision 2026-11-30: the coordinator may send his technician's hours back. -->
            <details
              class="send-back"
              open={form?.operation === 'sendBackTime' && !form?.success && form.values?.id === entry.id}
            >
              <summary data-supplier-send-back>{d.sendBack}</summary>
              <form
                method="POST"
                action={actionUrl('sendBackTime')}
                data-supplier-operation="sendBackTime"
                use:formValidation
              >
                <p class="form-help">{d.sendBackHint}</p>
                <input type="hidden" name="id" value={String(entry.id)} />
                <input type="hidden" name="version" value={Number(entry.version)} />
                <!-- B10: 3 to 2000 characters, same rule and words as the review send-back note. -->
                <label data-ui="field"
                  >{d.sendBackNote}<textarea
                    name="reason"
                    required
                    minlength="3"
                    maxlength="2000"
                    aria-describedby={`send-back-help-${entry.id}`}
                    oninput={validateSendBackNote}
                    >{form?.operation === 'sendBackTime' && form.values?.id === entry.id
                      ? form.values.reason
                      : ''}</textarea
                  ><small class="muted" id={`send-back-help-${entry.id}`}>{d.sendBackHelp}</small></label
                ><button class="secondary-button" type="submit">{d.sendBackConfirm}</button>
              </form>
            </details>
          {/if}
          {#if !data.owner && entry.state === 'draft'}
            <details open={form?.operation === 'updateTime' && form.values?.id === entry.id}>
              <summary>{c.edit}</summary>
              <form
                method="POST"
                action={actionUrl('updateTime')}
                data-supplier-operation="updateTime"
                use:formValidation
              >
                <input type="hidden" name="id" value={String(entry.id)} /><input
                  type="hidden"
                  name="version"
                  value={Number(entry.version)}
                />
                <label data-ui="field"
                  >{c.date}<input
                    type="date"
                    name="workDate"
                    required
                    value={form?.operation === 'updateTime' && form.values?.id === entry.id
                      ? form.values.workDate
                      : String(entry.workDate)}
                  /></label
                >
                <label data-ui="field"
                  >{c.category}<select
                    name="category"
                    value={canonicalCategory(
                      form?.operation === 'updateTime' && form.values?.id === entry.id
                        ? form.values.category
                        : entry.category,
                    )}
                    >{#each supplierTimeCategories as category (category)}<option value={category}
                        >{supplierCategoryLabel(data.locale, category)}</option
                      >{/each}</select
                  ></label
                >
                {#if entry.startTime && entry.endTime}
                  <input type="hidden" name="durationMode" value="interval" />
                  <TimeIntervalFields
                    translate={(key) => portalText(data.locale, key)}
                    initialStart={updateValue(String(entry.id), 'startTime', entry.startTime)}
                    initialEnd={updateValue(String(entry.id), 'endTime', entry.endTime)}
                    initialBreak={Number(
                      updateValue(
                        String(entry.id),
                        'breakMinutes',
                        String(entry.breakMinutes ?? 0),
                      ),
                    )}
                  />
                {:else}
                  <label data-ui="field"
                    >{c.durationMode}<select
                      name="durationMode"
                      value={updateValue(
                        String(entry.id),
                        'durationMode',
                        entry.startTime && entry.endTime ? 'interval' : 'duration',
                      )}
                      required
                      ><option value="duration">{c.durationOnly}</option><option value="interval"
                        >{c.interval}</option
                      ></select
                    ></label
                  >
                  <SupplierHoursField
                    label={c.durationHours}
                    name="durationHours"
                    value={updateValue(
                      String(entry.id),
                      'durationHours',
                      entry.startTime ? '' : decimalHours(Number(entry.minutes)),
                    )}
                    invalidMessage={portalText(data.locale, 'problem.supplier.durationRange')}
                    otherMinutes={otherDayMinutes(entry)}
                    dayWarnText={entryDayText(c.dayOver12, entry)}
                    dayBlockText={() => c.dayOver24}
                  />
                  <fieldset class="time-interval">
                    <legend>{c.interval}</legend>
                    <label data-ui="field"
                      >{c.startTime}<input
                        type="time"
                        name="startTime"
                        value={updateValue(String(entry.id), 'startTime', entry.startTime ?? '')}
                      /></label
                    >
                    <label data-ui="field"
                      >{c.endTime}<input
                        type="time"
                        name="endTime"
                        value={updateValue(String(entry.id), 'endTime', entry.endTime ?? '')}
                      /></label
                    >
                    <label data-ui="field"
                      >{c.breakHours}<input
                        type="text"
                        inputmode="decimal"
                        name="breakHours"
                        value={updateValue(
                          String(entry.id),
                          'breakHours',
                          decimalHours(Number(entry.breakMinutes ?? 0)),
                        )}
                        oninput={syncBreakHours}
                      /><input
                        type="hidden"
                        name="breakMinutes"
                        value={updateValue(
                          String(entry.id),
                          'breakMinutes',
                          String(entry.breakMinutes ?? 0),
                        )}
                      /></label
                    >
                  </fieldset>
                {/if}
                <label data-ui="field"
                  >{c.summary}<textarea name="summary"
                    >{form?.operation === 'updateTime' && form.values?.id === entry.id
                      ? form.values.summary
                      : String(entry.summary)}</textarea
                  ></label
                ><button class="primary-button">{c.save}</button>
              </form>
            </details>
            {#if entry.recordedBy === data.currentUserId && !entry.isCorrection}
              <form
                method="POST"
                action={actionUrl('discardTime')}
                data-supplier-operation="discardTime"
                class="discard-draft"
                use:formValidation
              >
                <input type="hidden" name="id" value={String(entry.id)} />
                <input type="hidden" name="version" value={Number(entry.version)} />
                {#if confirmDiscardFor === String(entry.id)}
                  <span class="discard-confirm" role="alert">
                    <span>{c.discardConfirm}</span>
                    <button type="submit" class="danger-button" data-supplier-discard-yes
                      >{d.discardYes}</button
                    >
                    <button
                      type="button"
                      class="secondary-button"
                      onclick={() => (confirmDiscardFor = null)}>{d.discardCancel}</button
                    >
                  </span>
                {:else}
                  <button
                    type="button"
                    class="danger-link"
                    data-supplier-discard
                    onclick={() => (confirmDiscardFor = String(entry.id))}>{c.discard}</button
                  >
                {/if}
              </form>
            {/if}
          {/if}
        </article>
      {:else}<p>{c.empty}</p>{/each}
      {#if data.entries.length > visibleReportEntries.length}
        <!-- B12: long reports load in steps; the window stays in the URL (?limit=). -->
        <p class="report-more" data-supplier-report-more>
          <span class="muted"
            >{c.shownEntries
              .replace('{shown}', String(visibleReportEntries.length))
              .replace('{count}', String(data.entries.length))}</span
          >
          <a
            class="secondary-button"
            href={reportMoreHref}
            data-sveltekit-noscroll
            data-sveltekit-replacestate>{c.showMoreEntries}</a
          >
        </p>
      {/if}
    </SectionCard>
  {:else if workspaceAction === 'report' && !data.periodProblem}
    <p>{c.empty}</p>
  {/if}
</div>

<style>
  .revoke-grant {
    margin-top: 0.5rem;
  }
  .drafts-title {
    flex-basis: 100%;
    margin: 0;
    font-size: 1.05rem;
  }
  .drafts-table-wrap {
    flex-basis: 100%;
    min-width: 0;
    overflow-x: auto;
  }
  .drafts-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.95rem;
  }
  .drafts-table th,
  .drafts-table td {
    text-align: left;
    padding: 0.45rem 0.5rem;
    border-bottom: 1px solid var(--ja-border, #e4e7ec);
    vertical-align: top;
  }
  .drafts-table td:nth-child(5) {
    white-space: nowrap;
  }
  .drafts-table .drafts-pick {
    width: 2.75rem;
  }
  .drafts-table .drafts-pick label {
    min-height: 2.5rem;
    margin: 0;
  }
  .drafts-all {
    flex-basis: 100%;
  }
  .week-totals {
    flex-basis: 100%;
    margin: 0.5rem 0 1rem;
  }
  .week-totals h3,
  .week-totals h4 {
    margin: 0 0 0.35rem;
    font-size: 1rem;
  }
  .week-totals ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .week-totals li {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.25rem 1rem;
    padding: 0.3rem 0;
    border-bottom: 1px solid var(--ja-border, #e4e7ec);
    overflow-wrap: anywhere;
  }
  .copy-last-week {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.75rem;
    margin-bottom: 0.75rem;
  }
  .copy-last-week p {
    flex-basis: 100%;
    margin: 0;
  }
  .report-more {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1rem;
  }
  .cell-error {
    color: var(--ja-danger, #b42318);
  }
  .cell-warn {
    color: var(--ja-warning-text, #8a4b00);
  }
  .crew-drafts-submit {
    grid-template-columns: minmax(0, 1fr);
  }
  .supplier-batch-notice {
    margin: 0 0 1rem;
    padding: 0.75rem 1rem;
    border: 1px solid #a6d8b8;
    border-inline-start: 0.3rem solid #2f7d4f;
    border-radius: 0.5rem;
    background: #ecf8f0;
    color: #14532d;
    font-weight: 600;
    scroll-margin-top: 5.5rem;
  }
  /* T34: on a phone each unsent draft is a compact two-line row instead of a 6-column table:
     name and date, then category and hours, then the work summary and the edit link. */
  @media (max-width: 40rem) {
    .drafts-table thead {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
    .drafts-table,
    .drafts-table tbody {
      display: block;
    }
    .drafts-table tr {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      column-gap: 0.75rem;
      padding: 0.45rem 0;
      border-bottom: 1px solid var(--ja-border, #e4e7ec);
    }
    .drafts-table td {
      display: block;
      grid-column: 2;
      padding: 0;
      border: 0;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .drafts-table td.drafts-pick {
      grid-column: 1;
      grid-row: 1 / span 3;
      width: auto;
    }
    .drafts-table td:nth-child(2) {
      font-weight: 600;
    }
    .drafts-table td:nth-child(3),
    .drafts-table td:nth-child(5) {
      grid-column: 3;
      text-align: right;
      white-space: nowrap;
    }
    .drafts-table td:nth-child(4),
    .drafts-table td:nth-child(5) {
      color: var(--ja-text-muted, #5b6573);
    }
    .drafts-table td:nth-child(6) {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--ja-text-muted, #5b6573);
    }
    .drafts-table td:nth-child(6):empty {
      display: none;
    }
    .drafts-table td.drafts-edit {
      grid-column: 3;
      text-align: right;
    }
    .drafts-table td.drafts-edit a {
      display: inline-flex;
      align-items: center;
      min-height: 2.5rem;
      padding: 0;
    }
    .drafts-table td.drafts-edit {
      align-self: center;
    }
  }
  :global(#supplier-time-card),
  :global(#supplier-report) {
    scroll-margin-top: 5rem;
  }
  .link-button {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: var(--ja-target-min, 2.75rem);
    padding: 0;
    border: 0;
    background: none;
    box-shadow: none;
    color: var(--ja-link, #1d4ed8);
    font: inherit;
    font-weight: 600;
    text-decoration: underline;
  }
  .report-drafts-pointer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1rem;
    margin-bottom: 0.5rem;
    padding: 0.75rem 1rem;
    border: 1px solid var(--ja-card-border, #d0d5dd);
    border-radius: 0.5rem;
    background: var(--ja-surface-subtle, #f7f7f6);
  }
  .report-drafts-pointer p {
    flex: 1 1 16rem;
  }
  .discard-draft {
    display: block;
    margin-top: 0.5rem;
  }
  .danger-link {
    min-height: var(--ja-target-min, 2.75rem);
    padding: 0.25rem 0;
    border: 0;
    background: none;
    box-shadow: none;
    color: #b42318;
    font: inherit;
    font-weight: 600;
    text-decoration: underline;
  }
  .discard-confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
    padding: 0.6rem 0.75rem;
    border: 1px solid #f3b1aa;
    border-radius: 0.5rem;
    background: #fef3f2;
  }
  .discard-confirm > span {
    flex-basis: 100%;
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .review-note {
    border-left: 3px solid #b54708;
    padding: 0.35rem 0.75rem;
    background: color-mix(in srgb, #b54708 8%, transparent);
    border-radius: 0.25rem;
  }
  .revoke-grant > summary {
    cursor: pointer;
    font-weight: 600;
    color: #b42318;
    min-height: var(--ja-target-min, 2.75rem);
    display: flex;
    align-items: center;
  }
  .danger-button {
    min-height: var(--ja-target-min, 2.75rem);
    border: 1px solid #b42318;
    background: #b42318;
    color: #fff;
    border-radius: 0.5rem;
    padding: 0.5rem 1rem;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .access-ended {
    border: 1px solid var(--ja-border, #d0d5dd);
    border-radius: 0.75rem;
    padding: 1rem;
    display: grid;
    gap: 0.5rem;
  }
  .access-ended h2 {
    margin: 0;
    font-size: 1.15rem;
  }
  .access-ended p,
  .access-ended ul {
    margin: 0;
  }
  h1 {
    font-size: clamp(1.65rem, 2.4vw, 2.25rem);
    font-weight: 700;
    line-height: 1.25;
  }
  .supplier-page {
    min-width: 0;
    display: grid;
    gap: 1rem;
  }
  .supplier-workspace-heading {
    display: grid;
    gap: 1rem;
    scroll-margin-top: 5rem;
  }
  .supplier-workspace-heading > p {
    margin: 0;
  }
  form {
    display: grid;
    gap: 1rem;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
    align-items: end;
  }
  form h4 {
    grid-column: 1 / -1;
    margin: 0;
  }
  label {
    display: grid;
    gap: 0.4rem;
    min-width: 0;
  }
  input,
  select,
  textarea {
    max-width: 100%;
    box-sizing: border-box;
  }
  textarea {
    min-height: 6rem;
  }
  button {
    cursor: pointer;
  }
  article {
    padding: 1rem 0;
    border-bottom: 1px solid #d4d3d0;
    overflow-wrap: anywhere;
  }
  a {
    display: inline-block;
    padding: 0.5rem 0;
  }
  details {
    margin-top: 1rem;
  }
  summary {
    cursor: pointer;
    min-height: 44px;
  }
  p {
    margin: 0;
    line-height: 1.65;
  }
  h1 {
    margin: 0;
  }
  ul {
    padding-left: 1.5rem;
  }
  .supplier-jump-links,
  .directory-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
  }
  .supplier-jump-links button {
    padding: 0.7rem 1rem;
    border: 1px solid var(--ja-card-border);
    border-radius: 0.5rem;
    background: var(--ja-surface, #fff);
    font-weight: 700;
    color: var(--ja-text, #22221f);
  }
  .supplier-jump-links button.active {
    border-color: var(--ja-action, #595851);
    background: var(--ja-action, #595851);
    color: #fff;
  }
  .supplier-action-help {
    padding: 0.85rem 1rem;
    border-left: 0.25rem solid var(--ja-action, #595851);
    background: var(--ja-surface-subtle, #f7f7f6);
  }
  .directory-filters {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 1rem;
    margin-bottom: 1.5rem;
  }
  .directory-filters > label:first-child {
    grid-column: span 2;
  }
  .directory-reset {
    min-height: var(--ja-target-min, 2.75rem);
    align-self: end;
  }
  .directory-record {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }
  .directory-identity {
    display: grid;
    justify-items: start;
    gap: 0.5rem;
    min-width: 0;
  }
  .directory-actions {
    flex-shrink: 0;
  }
  .supplier-directory + h3 {
    margin-top: 2rem;
  }
  .batch-team,
  .time-interval,
  .time-interval-block {
    grid-column: 1 / -1;
  }
  .time-interval-block {
    display: grid;
    gap: 0.75rem;
  }
  .time-interval-block :global(label:not(.time-range-choice)),
  form > :global(label:not([data-ui]):not(.check)) {
    display: grid;
    gap: 0.4rem;
  }
  form > :global([data-validation-summary]),
  form > :global([data-ui='problem-notice']) {
    grid-column: 1 / -1;
  }
  .batch-team {
    display: grid;
    gap: 0.75rem;
  }
  .batch-team-actions,
  .batch-submit {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
  }
  .batch-submit :global([data-ui='problem-notice']) {
    flex-basis: 100%;
  }
  .crew-draft-list {
    flex-basis: 100%;
    margin: 0;
    padding-left: 1.1rem;
    display: grid;
    gap: 0.25rem;
  }
  .batch-technicians {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
    gap: 0.5rem;
    max-height: 19rem;
    overflow: auto;
    padding: 0.75rem;
    border: 1px solid var(--ja-card-border);
    border-radius: 0.5rem;
    background: var(--ja-surface-subtle, #f7f7f6);
  }
  .batch-technician--outside {
    color: var(--ja-muted, #66707a);
    font-style: italic;
  }
  .batch-technician,
  .draft-selector {
    display: flex;
    grid-template-columns: auto 1fr;
    align-items: center;
    gap: 0.6rem;
    min-height: 2.75rem;
  }
  .time-interval {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.75rem;
    padding: 1rem;
    border: 1px solid var(--ja-card-border);
    border-radius: 0.5rem;
  }
  .time-interval legend {
    padding: 0 0.4rem;
    font-weight: 700;
  }
  h3 {
    margin: 1rem 0;
  }
  @media (max-width: 58rem) {
    .directory-filters {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .directory-filters > label:first-child {
      grid-column: 1 / -1;
    }
  }
  :global(.supplier-editor) {
    display: grid;
    gap: 1.25rem;
  }
  :global(.supplier-editor p) {
    line-height: 1.65;
  }
  :global(.supplier-page [data-ui='section-card'] > p) {
    margin-bottom: 1rem;
  }
  :global(.supplier-editor .check) {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }
  @media (max-width: 40rem) {
    .directory-filters {
      grid-template-columns: 1fr;
    }
    .directory-filters > label:first-child {
      grid-column: auto;
    }
    .directory-record {
      align-items: stretch;
      flex-direction: column;
    }
    .directory-actions > button {
      flex: 1;
    }
    .time-interval {
      grid-template-columns: 1fr;
    }
  }
</style>
