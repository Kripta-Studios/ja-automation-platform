<script lang="ts">
  const accountSecurityFacts = {
    en: { noDevices: 'No passkeys are registered for this account.', enabled: 'This account uses its authenticator app as a second sign-in step.', disabled: 'This account has no active authenticator app for sign-in.' },
    es: { noDevices: 'Esta cuenta no tiene llaves de acceso registradas.', enabled: 'Esta cuenta usa la aplicación de autenticación como segundo paso para iniciar sesión.', disabled: 'Esta cuenta no tiene una aplicación de autenticación activa para iniciar sesión.' },
    pt: { noDevices: 'Esta conta não tem chaves de acesso registadas.', enabled: 'Esta conta usa a aplicação de autenticação como segundo passo para iniciar sessão.', disabled: 'Esta conta não tem uma aplicação de autenticação ativa para iniciar sessão.' },
  } as const;
  import { canReviewTime, timeRangeHref } from '$lib/portal/review-links';
  import { shownExpenseDescription } from '$lib/portal/expense-description';
  import { intervalCopy, payIntervalWithSource, periodRange } from '$lib/portal/interval-copy';
  import PortalNavIcon from '$lib/PortalNavIcon.svelte';
  import { navIconPath } from '$lib/portal/nav-icons';
  import { extrasText, ownExtraLine, payExtraText } from '$lib/portal/assignment-extras-copy';
  import { personDisplayName } from './portal/display-name';
  import ArchivedProjectHistory from '$lib/portal/ui/ArchivedProjectHistory.svelte';
  import DirectionIcon from '$lib/portal/ui/DirectionIcon.svelte';
  import { payCurrencyHeading, paySummaryText } from '$lib/portal/pay-summary-copy';
  import { billingFixText } from '$lib/portal/billing-fix-copy';
  import {
    assignmentDirectoryView,
    assignmentFormAction,
    assignmentReviewHref,
    assignmentRetainedValue,
    assignmentWorkflowHref,
    projectWorkflowFrom,
  } from './portal/assignment-form-action';
  import ActualPdfPreview from '$lib/portal/ui/ActualPdfPreview.svelte';
  import PrintIcon from '$lib/portal/ui/PrintIcon.svelte';
  import ProblemNotice from '$lib/portal/ui/ProblemNotice.svelte';
  import DocumentKindFields from '$lib/portal/documents/DocumentKindFields.svelte';
  import DocumentReclassifyPanel from '$lib/portal/documents/DocumentReclassifyPanel.svelte';
  import DocumentSendBar from '$lib/portal/documents/DocumentSendBar.svelte';
  import DocumentSendCheckbox from '$lib/portal/documents/DocumentSendCheckbox.svelte';
  import DocumentSendRowButton from '$lib/portal/documents/DocumentSendRowButton.svelte';
  import { documentKindCopy, workPeriodText } from '$lib/portal/documents/document-kind-copy';
  import { localToday as documentLocalToday } from '$lib/portal/ui/time-entry-clock';
  import { requestRecoveryMessage } from '$lib/portal/guided-recovery/events';
  import {
    documentDownloadFallback,
    documentDownloadProblem,
    privateDownloadFilename,
  } from '$lib/portal/ui/private-document-download';
  import {
    verifiedWorkerStatementFile,
    workerStatementDownloadFallback,
    workerStatementDownloadProblem,
  } from '$lib/portal/ui/worker-statement-download';
  import type { ProblemData } from '$lib/problem/contract';
  import {
    mfaEnrollmentCopy,
    mfaProblemFromResponse,
    mfaProblemIsService,
    mfaUncertainProblem,
  } from '../routes/app/mfa-enrollment/mfa-enrollment-copy';
  import { beforeNavigate, goto, replaceState } from '$app/navigation';
  import { centerNavigationTarget } from '$lib/portal/ui/navigation-target';
  import { base } from '$app/paths';
  import { page } from '$app/stores';
  import { page as projectWorkflowPage } from '$app/state';
  import { createAuthClient } from 'better-auth/client';
  import { passkeyClient } from '@better-auth/passkey/client';
  import { disclosure } from './portal/ui/disclosure.js';
  import { confirmDirtyForms, dirtyFormGuard } from './portal/dirty-form-guard';
  import RecordBrowser from './portal/ui/RecordBrowser.svelte';
  import PlanningCalendar from './portal/ui/PlanningCalendar.svelte';
  import AvailabilityCalendar from './portal/sections/AvailabilityCalendar.svelte';
  import { onMount, tick, untrack } from 'svelte';
  import {
    persistStandaloneLocale,
    resolveStandaloneLocale,
  } from '../routes/app/standalone-locale';
  import { SvelteDate, SvelteMap } from 'svelte/reactivity';
  import {
    documentLanguage,
    normalizePortalLocale,
    portalText,
    translatePortalDom,
    type PortalLocale,
  } from './portal-i18n';
  import {
    activeNavItem,
    financeProjectNavigationHref,
    mobilePrimaryNavigationFor,
    portalNavigationForRole,
    portalTitleFor,
    type NavItem,
  } from './portal-navigation';
  import PortalChrome from './PortalChrome.svelte';
  import {
    FormSection,
    SectionCard,
    FieldGroup,
    Field,
    TableRegion,
    ToastRegion,
    formValidation,
    reportFormFieldErrors,
  } from './portal/ui';
  import type { ToastItem } from './portal/ui';
  import TodaySection from './portal/sections/TodaySection.svelte';
  import NotificationSection from './portal/sections/NotificationSection.svelte';
  import TimeSection from './portal/sections/TimeSection.svelte';
  import ExpenseSection from './portal/sections/ExpenseSection.svelte';
  import ReportSection from './portal/sections/ReportSection.svelte';
  import { projectUxRound2Text } from './portal/project-ux-round2-copy';
  import ProjectSection, {
    type ProjectLifecycleAction,
  } from './portal/sections/ProjectSection.svelte';
  import ExpertiseWorkerSelect from './portal/sections/ExpertiseWorkerSelect.svelte';
  import ProjectBudgetInput from './portal/sections/ProjectBudgetInput.svelte';
  import DecimalHoursInput from './portal/ui/DecimalHoursInput.svelte';
  import ProjectSetupNextSteps from './portal/sections/ProjectSetupNextSteps.svelte';
  import ProjectCreateForm from './portal/sections/ProjectCreateForm.svelte';
  import TimezoneSelect from './portal/ui/TimezoneSelect.svelte';
  import CurrencySelect from './portal/ui/CurrencySelect.svelte';
  import PermanentDeleteDialog from './portal/ui/PermanentDeleteDialog.svelte';
  import { projectCopy, projectPickLabel } from '$lib/portal/project-ux-round3-copy';
  import { projectUxText } from '$lib/portal/project-ux-copy';
  import ApprovalSection from './portal/sections/ApprovalSection.svelte';
  import BillingSection from './portal/sections/BillingSection.svelte';
  import FinanceOverviewSection from './portal/sections/FinanceOverviewSection.svelte';
  import CollectionsLedgerSection from './portal/sections/CollectionsLedgerSection.svelte';
  import AccountingSection from './portal/sections/AccountingSection.svelte';
  import ClientDirectorySection from './portal/sections/ClientDirectorySection.svelte';
  import AuditLogSection from './portal/sections/AuditLogSection.svelte';
  import { documentDetailText, documentKindText, documentSensitivityText, humanFileSize } from './portal/document-labels';
  import ProfilePasswordCard from './portal/sections/ProfilePasswordCard.svelte';
  import TeamDirectorySection, {
    type MailboxDirectoryStatus,
    type MailboxRow,
    type TeamDirectoryProps,
  } from './portal/sections/TeamDirectorySection.svelte';
  import { createOfflineController, offlineReviewReasonMessage } from './portal/offline-controller';
  import type {
    PortalActionResult as ActionResult,
    PortalData,
    PortalRow as Row,
  } from './portal/portal-data';
  import {
    compact,
    decimalToMinor,
    formBoolean,
    formNumber,
    formValue,
    hours,
    initials,
  } from './portal/portal-format';
  import { clockHoursFromMinutes } from './portal/minute-hours';
  import { configureOfflineIdentity, queueMutation, type OfflineAttachment } from './offline';
  import { paymentMoney } from './portal/payment-money';
  import { scaleWindowText } from './portal/sections/scale-window-copy';
  import { utcToZonedLocal, zoneLabel } from './portal/zoned-time';
  import {
    hasControlledValue,
    translateControlledValue,
    type ControlledValueDomain,
  } from './i18n/controlled-values';

  let { data, form }: { data: PortalData; form?: ActionResult } = $props();
  const payPeriodProblem = $derived(data.payPeriodProblem ?? null);

  function missingCompensationRuleProblem(count: number): ProblemData {
    return {
      code: 'WORKER_PAY_MISSING_COMPENSATION_RULE',
      messageKey:
        count === 1
          ? 'problem.warning.workerPayMissingCompensationRuleOne'
          : 'problem.warning.workerPayMissingCompensationRuleMany',
      message:
        count === 1
          ? '1 time record is excluded from your compensation estimate because no applicable rule exists or its currency does not match the project.'
          : `${count} time records are excluded from your compensation estimate because no applicable rules exist or their currencies do not match the projects.`,
      params: { count },
      fieldErrors: {},
      remedies: [{ id: 'contact_finance_owner' }],
      correlationId: '',
    };
  }

  type MailboxPortalUser = PortalData['user'] & {
    canonicalOwner?: boolean;
    isCanonicalOwner?: boolean;
    isOwner?: boolean;
    owner?: { canonical?: boolean; isCanonical?: boolean };
  };
  type MailboxPortalData = PortalData & {
    mailboxes?: MailboxRow[] | null;
    mailboxDirectoryStatus?: MailboxDirectoryStatus;
    mailboxDirectoryError?: string | null;
    canManageMail?: boolean;
    canonicalOwner?: boolean;
    isCanonicalOwner?: boolean;
    owner?: { canonical?: boolean; isCanonical?: boolean; canManageMail?: boolean };
    mailboxDirectory?: TeamDirectoryProps['mailboxDirectory'];
    peopleDirectory?: TeamDirectoryProps['peopleDirectory'];
    nameFixWorkers?: TeamDirectoryProps['nameFixWorkers'];
    existingPeople?: TeamDirectoryProps['existingPeople'];
  };
  const mailboxData = $derived(data as MailboxPortalData);
  const canonicalOwner = $derived.by(() => {
    const user = mailboxData.user as MailboxPortalUser;
    const owner = mailboxData.owner;
    return Boolean(
      mailboxData.canonicalOwner ||
      mailboxData.isCanonicalOwner ||
      owner?.canonical ||
      owner?.isCanonical ||
      user.canonicalOwner ||
      user.isCanonicalOwner ||
      user.isOwner ||
      user.owner?.canonical ||
      user.owner?.isCanonical,
    );
  });
  const canManageMail = $derived(
    Boolean(
      mailboxData.canManageMail ||
      mailboxData.owner?.canManageMail ||
      (mailboxData.user.role === 'owner_admin' && canonicalOwner),
    ),
  );
  const canManageTeamDirectory = $derived(
    mailboxData.user.role === 'owner_admin' && canonicalOwner,
  );
  let online = $state(true);
  let queue = $state(0);
  let syncMessage = $state('');
  let assignmentCacheMessage = $state('');
  let conflictItems = $state<
    Array<{
      mutationId: string;
      entityType: string;
      createdAt: string;
      state?: 'queued' | 'conflict' | 'rejected' | 'needs_review';
      reviewReason?: 'session' | 'service' | 'uncertain' | 'local';
    }>
  >([]);
  let menuOpen = $state(false);
  let offlineProjects = $state<Row[]>([]);
  let locale = $state<PortalLocale>(untrack(() => normalizePortalLocale(data.locale)));
  let securityMessage = $state('');
  let securitySucceeded = $state(false);
  let mfaProblem = $state<ProblemData | null>(null);
  let mfaBusy = $state(false);
  let mfaEnrolled = $derived(Boolean(data.user.mfaEnrolled));
  const mfaNeedsReview = $derived(Boolean(mfaProblem && mfaProblemIsService(mfaProblem)));
  const mfaCopy = $derived(mfaEnrollmentCopy[locale]);
  const mfaRemedyLinks = $derived({
    sign_in_again: { label: mfaCopy.signInAgain, href: `${base}/app/login` },
    review_mfa_settings: {
      label: mfaCopy.reviewMfaSettings,
      href: `${base}/app/profile?lang=${locale}#account-mfa`,
    },
    review_mfa_code: { label: mfaCopy.reviewMfaCode, href: '#profile-mfa-code' },
    contact_owner: { label: mfaCopy.contactOwner },
  });
  type WorkerStatementFormat = 'pdf' | 'csv';
  type WorkerStatementStatus = 'queued' | 'running' | 'ready' | 'failed';
  type WorkerStatementArtifact = {
    artifactId: string;
    format: WorkerStatementFormat;
    status: WorkerStatementStatus;
    errorCode?: string | null;
    retryable?: boolean | null;
    currentAttemptNumber?: number;
    maxAttempts?: number;
    locale: PortalLocale;
  };
  type WorkerStatementRequest = {
    periodStart: string;
    periodEnd: string;
    locale: PortalLocale;
    refresh: boolean;
    requestKey: string;
    requestIssuedAt: string;
  };
  let workerStatementArtifacts = $state<WorkerStatementArtifact[]>([]);
  let workerStatementPreviewId = $state<string | null>(null);
  let workerStatementBusy = $state(false);
  let workerStatementPolling = $state(false);
  let workerStatementProblem = $state<ProblemData | null>(null);
  let workerStatementDownloadFailure = $state(false);
  let workerStatementDownloadFailedFormat = $state<WorkerStatementFormat | null>(null);
  let workerStatementDownloadFailedArtifactId = $state<string | null>(null);
  let workerStatementStatusUnknownIds = $state<string[]>([]);
  let workerStatementDownloadBusy = $state(false);
  let workerStatementDownloadController: AbortController | null = null;
  let workerStatementNoticeId = $state('');
  let pendingWorkerStatementRequest = $state<WorkerStatementRequest | null>(null);
  let workerStatementRequestChecked = $state(false);
  const workerStatementPeriodHref = $derived(
    `${base}/app/pay?start=${encodeURIComponent(data.periodStart ?? '')}&end=${encodeURIComponent(data.periodEnd ?? '')}&lang=${encodeURIComponent(locale)}`,
  );
  let dismissedToastIds = $state<string[]>([]);
  type ProjectWorkflow =
    | 'new-client'
    | 'update-client'
    | 'new-project'
    | 'assign-worker'
    | 'update-assignment'
    | 'remove-assignment';
  // Explicit current navigation wins over a retained previous native result;
  // the failed form's values remain available independently.
  let projectWorkflow = $derived<ProjectWorkflow | null>(
    projectWorkflowFrom(
      projectWorkflowPage.url,
      (form as { actionName?: string } | undefined)?.actionName,
    ),
  );
  const projectDirectoryView = $derived(
    assignmentDirectoryView(projectWorkflowPage.url, projectWorkflow),
  );
  async function rememberProjectWorkflow(
    workflow: ProjectWorkflow | null,
    hash = '',
  ): Promise<void> {
    const url = new URL(location.href);
    if (workflow) url.searchParams.set('action', workflow);
    else {
      url.searchParams.delete('action');
      // All projects / Assignment history explicitly leave the directory view.
      url.searchParams.delete('view');
    }
    for (const key of [...url.searchParams.keys()]) {
      if (key.startsWith('/')) url.searchParams.delete(key);
    }
    if (workflow !== 'update-assignment' && workflow !== 'remove-assignment') {
      url.searchParams.delete('project');
      url.searchParams.delete('worker');
    }
    // Assignment history is loaded on demand (scale): ?history=1 ships the rows.
    if (!workflow && hash === 'assignment-history') url.searchParams.set('history', '1');
    else url.searchParams.delete('history');
    url.hash =
      hash ||
      (workflow === 'update-assignment' || workflow === 'remove-assignment'
        ? 'project-assignment-list'
        : '');
    // These query parameters select loaded views, not shallow page state.
    await goto(url, { replaceState: true, noScroll: true, keepFocus: true });
  }
  async function focusProjectDestination(selector: string): Promise<void> {
    await tick();
    const target = document.querySelector<HTMLElement>(selector);
    if (!target) return;
    centerNavigationTarget(target);
    target.focus({ preventScroll: true });
  }
  async function openProjectWorkflow(workflow: ProjectWorkflow): Promise<void> {
    projectWorkflow = workflow;
    await rememberProjectWorkflow(workflow);
    await focusProjectDestination(`[data-project-workflow="${workflow}"]`);
  }
  async function showProjectList(): Promise<void> {
    projectWorkflow = null;
    await rememberProjectWorkflow(null);
    await tick();
    const target = document.getElementById('project-register');
    const disclosure = target?.querySelector('details');
    if (disclosure) disclosure.open = true;
    target?.scrollIntoView({ block: 'start' });
    target?.focus({ preventScroll: true });
  }
  async function showAssignmentHistory(event: MouseEvent): Promise<void> {
    event.preventDefault();
    projectWorkflow = null;
    await rememberProjectWorkflow(null, 'assignment-history');
    await tick();
    const target = document.getElementById('assignment-history');
    const disclosure = target?.querySelector('details');
    if (disclosure) disclosure.open = true;
    target?.scrollIntoView({ block: 'start' });
    target?.focus({ preventScroll: true });
  }
  let projectManagementRoot: HTMLElement | undefined = $state();
  beforeNavigate((navigation) => {
    if (
      !navigation.willUnload &&
      !confirmDirtyForms(projectManagementRoot, translate('Discard unsaved changes?'))
    )
      navigation.cancel();
  });
  const documentPage = $derived(data.documents ?? []);
  // "Send project files" (owner and finance; the server re-checks every file).
  const canSendDocuments = $derived(data.user.role === 'owner_admin' || data.user.role === 'finance_admin');
  const documentSendRow = (document: Record<string, unknown>) => ({
    id: String(document.id),
    projectId: document.project_id ? String(document.project_id) : '',
    projectLabel: String(document.project_number ?? ''),
    filename: String(document.original_filename ?? document.safe_filename ?? ''),
  });
  // Clients card list on Projects (scale): render a first batch; the Clients directory pages.
  const CLIENT_CARD_STEP = 10;
  let clientCardLimit = $state(CLIENT_CARD_STEP);
  const documentTotal = $derived(data.documentList?.total ?? data.documents?.length ?? 0);
  // Documents register (scale): the server pages; keep project/lang/archived context.
  const documentListKeptParams = $derived(
    [...$page.url.searchParams].filter(
      ([name]) => !['find', 'order', 'page'].includes(name) && !name.startsWith('/'),
    ),
  );
  function documentListHref(changes: Record<string, string>): string {
    const url = new URL($page.url);
    for (const key of [...url.searchParams.keys()])
      if (key.startsWith('/')) url.searchParams.delete(key);
    if ('find' in changes || 'order' in changes) url.searchParams.delete('page');
    for (const [key, value] of Object.entries(changes)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    return `${url.pathname}${url.search}#document-list`;
  }
  let documentTransferBusy = $state(false);
  let documentTransferFailure = $state<{
    id: string;
    mode: 'view' | 'download';
    problem: ProblemData;
  } | null>(null);
  const focusedPlanningRecord = $derived(
    data.section === 'planning' && $page.url.searchParams.get('focus')
      ? ((data.planningFocus as Row | null | undefined) ??
        (data.records ?? []).find(
          (row: Row) => String(row.id) === $page.url.searchParams.get('focus'),
        ))
      : undefined,
  );
  // T41: My Pay links a project only when its page opens for this person.
  function payProjectOpens(projectId: unknown): boolean {
    const openable = (data as { payOpenableProjectIds?: string[] }).payOpenableProjectIds;
    return openable === undefined || openable.includes(String(projectId ?? ''));
  }

  function planningRecordHref(row: Row): string {
    const project = encodeURIComponent(String(row.project_id ?? ''));
    const id = encodeURIComponent(String(row.id ?? ''));
    const date = encodeURIComponent(
      row.starts_at ? utcToZonedLocal(String(row.starts_at), String(row.project_timezone ?? 'UTC')).slice(0, 10) : '',
    );
    if (data.user.role === 'owner_admin')
      return `${base}/app/manage?area=planning_assignment&project=${project}&focus=${id}`;
    if (data.user.role === 'project_manager')
      return `${base}/app/planning?project=${project}&date=${date}&focus=${id}#planning-assignment-${id}`;
    return `${base}/app/planning?project=${project}&date=${date}&focus=${id}#planning-shift-detail`;
  }
  let assignmentPage = $state<Row[]>([]);
  let passkeyName = $state('');
  let mfaCode = $state('');
  let mfaSetupUri = $state('');
  let mfaBackupCodes = $state<string[]>([]);
  let passkeysLoaded = $state(false);
  let passkeys = $state<Array<{ id: string; name?: string | null; createdAt?: Date | string }>>([]);
  let stopOfflineController: (() => void) | null = null;
  const authClient = createAuthClient({
    basePath: `${base}/app/api/auth`,
    plugins: [passkeyClient()],
  });
  const translate = (value: string): string => {
    switch (value) {
      case 'Password verification failed.':
        return portalText(locale, 'Password verification failed.');
      case 'Passkey registration was not completed.':
        return portalText(locale, 'Passkey registration was not completed.');
      case 'Passkey registered for this account.':
        return portalText(locale, 'Passkey registered for this account.');
      case 'Passkey could not be revoked.':
        return portalText(locale, 'Passkey could not be revoked.');
      case 'Passkey revoked.':
        return portalText(locale, 'Passkey revoked.');
      case 'MFA enabled.':
        return portalText(locale, 'MFA enabled.');
      case 'MFA disabled.':
        return portalText(locale, 'MFA disabled.');
      case 'MFA setup started.':
        return portalText(locale, 'MFA setup started.');
      case 'MFA could not be updated.':
        return portalText(locale, 'MFA could not be updated.');
      case 'Select a project before saving an offline draft.':
        return portalText(locale, 'Select a project before saving an offline draft.');
      case 'Offline — saved on this device':
        return portalText(locale, 'Offline — saved on this device');
      case 'Offline draft could not be saved on this device.':
        return portalText(locale, 'Offline draft could not be saved on this device.');
      default:
        return portalText(locale, value);
    }
  };
  const hoursFromMinutes = (minutes: unknown): string => {
    const value = clockHoursFromMinutes(minutes);
    return value === '—' ? value : `${value} h`;
  };
  const projectUx = (
    key: Parameters<typeof projectUxText>[1],
    params?: Record<string, string | number>,
  ): string => projectUxText(locale, key, params);
  const controlledValue = (domain: ControlledValueDomain, value: unknown): string => {
    const raw = value == null ? '' : String(value);
    if (!raw) return '';
    const normalized = raw.trim().toLowerCase().replace(/\s+/g, '_');
    const canonicalRole =
      domain === 'role'
        ? ({
            owner_admin: 'owner',
            finance_admin: 'finance',
            project_manager: 'manager',
            auditor_read_only: 'auditor_read_only',
          }[normalized] ?? normalized)
        : normalized;
    const key = hasControlledValue(domain, raw)
      ? raw
      : hasControlledValue(domain, canonicalRole)
        ? canonicalRole
        : null;
    return key ? translateControlledValue(locale, domain, key) : translate(raw);
  };

  type ActionResultWithMessageKey = ActionResult & {
    messageKey?: unknown;
    messageParams?: unknown;
  };
  type SearchGroupKey = 'crew' | 'projects' | 'invoices' | 'specialists' | 'clients' | 'other';
  type SearchGroup = { key: SearchGroupKey; label: string; rows: Row[] };
  function actionMessage(result: ActionResult | undefined): string {
    if (!result) return '';
    const localized = result as ActionResultWithMessageKey;
    const messageKey = localized.messageKey;
    if (typeof messageKey === 'string' && messageKey.trim()) {
      const rawParams = localized.messageParams;
      const params: Record<string, string | number> | undefined =
        rawParams && typeof rawParams === 'object'
          ? (Object.fromEntries(
              Object.entries(rawParams as Record<string, unknown>).filter(
                ([, value]) => typeof value === 'string' || typeof value === 'number',
              ),
            ) as Record<string, string | number>)
          : undefined;
      return portalText(locale, messageKey, params);
    }
    return typeof localized.message === 'string' ? localized.message : '';
  }

  const payFocus = $derived($page.url.searchParams.get('payFocus') ?? '');
  const payRefundCurrencies = $derived([...new Set([
    ...(data.pay?.currencyBreakdown ?? (data.pay ? [data.pay] : [])).map((row) => row.currency),
    ...(data.payOutstanding ?? []).map((row) => row.currency),
  ])]);
  function statementHref(focus: string, anchor: string, currency = '') {
    const url = new URL($page.url);
    if (focus) url.searchParams.set('payFocus', focus);
    else url.searchParams.delete('payFocus');
    if (currency) url.searchParams.set('refundCurrency', currency);
    else url.searchParams.delete('refundCurrency');
    return url.pathname + url.search + '#' + anchor;
  }
  const payActivityRows = $derived((data.payActivities ?? []).filter((row) =>
    payFocus === 'approved' ? ['approved', 'locked'].includes(String(row.approvalState))
      : payFocus === 'waiting' ? row.approvalState === 'submitted'
      : payFocus === 'returned' ? row.approvalState === 'needs_changes' : true,
  ));
  const payRefundRows = $derived(data.payExpenses ?? []);
  /** T78 (round 2): My Pay dates in the viewer's language, never ISO. */
  const payDay = (value: unknown): string => {
    const day = String(value ?? '');
    return /^\d{4}-\d{2}-\d{2}$/u.test(day)
      ? new Intl.DateTimeFormat(locale === 'pt' ? 'pt-BR' : locale === 'es' ? 'es-ES' : 'en-US', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        }).format(new Date(`${day}T00:00:00Z`))
      : day;
  };
  const isCrewChief = $derived(($page.data as { crewChief?: boolean }).crewChief === true);
  const roleNavigation = $derived(
    portalNavigationForRole(base, data.user.role, data.user.workforceProfile, {
      crewChief: isCrewChief,
      backOffice:
        ($page.data as { backOffice?: { seesWorkerPay: boolean } | null }).backOffice ?? null,
    }),
  );
  const canUseGlobalSearch = $derived(
    !['external_technician', 'supplier_coordinator'].includes(data.user.workforceProfile ?? ''),
  );
  const navigation: readonly NavItem[] = $derived(roleNavigation.primary);
  const mobileNavigation: readonly NavItem[] = $derived(mobilePrimaryNavigationFor(roleNavigation));
  const secondaryNavigation: readonly NavItem[] = $derived(roleNavigation.secondary);
  const visibleAdmin: readonly NavItem[] = $derived(roleNavigation.admin);
  const securityAdmin: readonly NavItem[] = $derived(roleNavigation.security);
  const currentView = $derived(projectWorkflowPage.url.searchParams.get('view') ?? '');
  const currentTitle = $derived(portalTitleFor(data.section, currentView));
  const actionFeedback = $derived(actionMessage(form));
  const documentResult = $derived.by(() => {
    const result = form as
      | (ProblemData & {
          success?: boolean;
          actionName?: string;
          values?: Record<string, unknown>;
        })
      | null
      | undefined;
    return data.section === 'documents' &&
      result?.success === false &&
      ['uploadPrivateDocument', 'archiveDocument'].includes(result.actionName ?? '') &&
      result.code &&
      result.messageKey
      ? result
      : null;
  });
  const documentProblem = $derived(documentResult as ProblemData | null);
  const documentFormValues = $derived.by((): Record<string, string> => {
    const values = documentResult?.values;
    return values && typeof values === 'object'
      ? Object.fromEntries(
          Object.entries(values).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        )
      : {};
  });
  const documentPreviewTypes = new Set([
    'application/pdf',
    'application/zip',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'text/plain',
  ]);

  async function showDocumentTransferFailure(
    id: string,
    mode: 'view' | 'download',
    problem: ProblemData,
  ): Promise<void> {
    documentTransferFailure = { id, mode, problem };
    await tick();
    if (documentTransferFailure?.id !== id) return;
    const notice = document
      .getElementById('document-download-problem')
      ?.querySelector<HTMLElement>('[data-ui="problem-notice"]');
    notice?.focus({ preventScroll: true });
    const bounds = notice?.getBoundingClientRect();
    if (!bounds) return;
    const header = document.querySelector<HTMLElement>('.portal-layout > header');
    const headerPosition = header ? window.getComputedStyle(header).position : '';
    const safeTop =
      (header && (headerPosition === 'sticky' || headerPosition === 'fixed')
        ? Math.max(0, header.getBoundingClientRect().bottom)
        : 0) + 16;
    const mobileNavigation = document.querySelector<HTMLElement>('.bottom-nav');
    const navigationTop =
      mobileNavigation && window.getComputedStyle(mobileNavigation).position === 'fixed'
        ? mobileNavigation.getBoundingClientRect().top
        : window.innerHeight;
    const safeBottom = Math.min(window.innerHeight, navigationTop) - 16;
    const scrollDelta =
      bounds.height > safeBottom - safeTop || bounds.top < safeTop
        ? bounds.top - safeTop
        : bounds.bottom > safeBottom
          ? bounds.bottom - safeBottom
          : 0;
    if (scrollDelta) window.scrollBy({ top: scrollDelta, behavior: 'instant' });
  }

  async function transferPrivateDocument(
    event: MouseEvent,
    record: Row,
    mode: 'view' | 'download',
  ): Promise<void> {
    event.preventDefault();
    if (documentTransferBusy) return;
    const id = String(record.id);
    const href = `${base}/app/api/documents/${encodeURIComponent(id)}${mode === 'view' ? '?view=1' : ''}`;
    documentTransferBusy = true;
    documentTransferFailure = null;
    // Reserve the preview tab in the trusted click. Browsers may block a new tab
    // opened only after the asynchronous authorization and integrity checks.
    let preview: Window | null = null;
    if (mode === 'view') {
      try {
        preview = window.open('about:blank', '_blank');
      } catch {
        // Treat a browser policy that throws like a blocked popup.
      }
    }
    if (preview) preview.opener = null;
    if (mode === 'view' && !preview) {
      await showDocumentTransferFailure(id, 'download', documentDownloadFallback('popup'));
      documentTransferBusy = false;
      return;
    }
    try {
      const response = await fetch(href, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          accept:
            'application/json, application/octet-stream, application/pdf, image/*, text/plain',
        },
      });
      const reference = response.headers.get('x-correlation-id') ?? '';
      if (response.redirected) {
        const destination = new URL(response.url);
        preview?.close();
        await showDocumentTransferFailure(
          id,
          mode,
          destination.origin === location.origin && destination.pathname.endsWith('/app/login')
            ? documentDownloadFallback('signIn', reference)
            : documentDownloadFallback('invalid', reference),
        );
        return;
      }
      if (!response.ok) {
        const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
        const payload = contentType.includes('application/json')
          ? await response.json().catch(() => null)
          : null;
        preview?.close();
        await showDocumentTransferFailure(
          id,
          mode,
          documentDownloadProblem(payload, reference) ??
            documentDownloadFallback(response.status === 401 ? 'signIn' : 'invalid', reference),
        );
        return;
      }
      const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
      const disposition = response.headers.get('content-disposition');
      const expectedDisposition = mode === 'view' ? 'inline' : 'attachment';
      if (
        !contentType ||
        !documentPreviewTypes.has(contentType) ||
        !disposition?.toLowerCase().startsWith(expectedDisposition)
      ) {
        preview?.close();
        await showDocumentTransferFailure(id, mode, documentDownloadFallback('invalid', reference));
        return;
      }
      const file = await response.blob();
      if (file.size === 0) {
        preview?.close();
        await showDocumentTransferFailure(id, mode, documentDownloadFallback('invalid', reference));
        return;
      }
      const objectUrl = URL.createObjectURL(file);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      if (mode === 'view' && preview) {
        preview.location.replace(objectUrl);
      } else {
        const link = document.createElement('a');
        link.href = objectUrl;
        link.rel = 'noopener noreferrer';
        if (mode === 'view') link.target = '_blank';
        else
          link.download = privateDownloadFilename(
            disposition,
            record.safe_filename ?? record.original_filename,
          );
        link.hidden = true;
        document.body.append(link);
        link.click();
        link.remove();
      }
    } catch {
      preview?.close();
      await showDocumentTransferFailure(id, mode, documentDownloadFallback('network'));
    } finally {
      documentTransferBusy = false;
    }
  }
  let documentScrollIntent = false;
  let restoredDocumentScrollId = '';
  onMount(() => {
    if (data.section !== 'documents') return;
    const markIntent = () => {
      documentScrollIntent = true;
    };
    const markKeyIntent = (event: KeyboardEvent) => {
      if (
        ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ', 'Tab'].includes(
          event.key,
        )
      )
        markIntent();
    };
    window.addEventListener('wheel', markIntent, { passive: true });
    window.addEventListener('touchmove', markIntent, { passive: true });
    window.addEventListener('pointerdown', markIntent, { passive: true });
    window.addEventListener('keydown', markKeyIntent, true);
    return () => {
      window.removeEventListener('wheel', markIntent);
      window.removeEventListener('touchmove', markIntent);
      window.removeEventListener('pointerdown', markIntent);
      window.removeEventListener('keydown', markKeyIntent, true);
    };
  });
  function rememberDocumentScroll(form: HTMLFormElement) {
    const input = form.elements.namedItem('viewportScrollY') as HTMLInputElement | null;
    const capture = () => {
      if (input) input.value = String(Math.max(0, Math.round(window.scrollY)));
    };
    const onSubmit = () => {
      documentScrollIntent = false;
      capture();
    };
    const onFormData = (event: FormDataEvent) => {
      documentScrollIntent = false;
      const viewport = String(Math.max(0, Math.round(window.scrollY)));
      if (input) input.value = viewport;
      event.formData.set('viewportScrollY', viewport);
    };
    form.addEventListener('submit', onSubmit, true);
    form.addEventListener('formdata', onFormData);
    return {
      destroy() {
        form.removeEventListener('submit', onSubmit, true);
        form.removeEventListener('formdata', onFormData);
      },
    };
  }
  $effect(() => {
    const id = documentProblem?.correlationId;
    if (!id || id === restoredDocumentScrollId) return;
    if (!/^\d{1,7}$/.test(documentFormValues.viewportScrollY ?? '')) return;
    const viewport = Number(documentFormValues.viewportScrollY);
    if (!Number.isSafeInteger(viewport) || viewport < 0) return;
    restoredDocumentScrollId = id;
    let active = true;
    let observer: ResizeObserver | undefined;
    const timers: number[] = [];
    const restore = () => {
      if (!active || documentProblem?.correlationId !== id || documentScrollIntent) return;
      window.scrollTo({ top: viewport, behavior: 'instant' });
      if (documentResult?.actionName !== 'uploadPrivateDocument') return;
      const focusedProblem =
        documentUploadForm?.querySelector<HTMLElement>('[data-validation-summary]') ??
        documentUploadForm?.querySelector<HTMLElement>('[data-ui="problem-notice"]');
      if (!focusedProblem) return;
      const header = document.querySelector<HTMLElement>('.portal-layout > header');
      const headerPosition = header ? window.getComputedStyle(header).position : '';
      const headerBottom =
        header && (headerPosition === 'sticky' || headerPosition === 'fixed')
          ? header.getBoundingClientRect().bottom
          : 0;
      const safeTop = Math.max(0, headerBottom) + 16;
      const problemTop = focusedProblem.getBoundingClientRect().top;
      if (problemTop < safeTop)
        window.scrollTo({
          top: Math.max(0, window.scrollY - (safeTop - problemTop)),
          behavior: 'instant',
        });
    };
    void tick().then(() =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (!active) return;
          restore();
          observer = new ResizeObserver(() => requestAnimationFrame(restore));
          observer.observe(document.body);
          for (const delay of [180, 450, 900]) timers.push(window.setTimeout(restore, delay));
          timers.push(window.setTimeout(() => observer?.disconnect(), 1_500));
        }),
      ),
    );
    return () => {
      active = false;
      observer?.disconnect();
      for (const timer of timers) window.clearTimeout(timer);
    };
  });
  let documentUploadForm: HTMLFormElement | undefined = $state();
  let focusedDocumentProblemId = '';
  $effect(() => {
    const id = documentProblem?.correlationId;
    if (!id || id === focusedDocumentProblemId) return;
    focusedDocumentProblemId = id;
    void tick().then(() => {
      if (documentResult?.actionName === 'uploadPrivateDocument' && documentUploadForm) {
        reportFormFieldErrors(documentUploadForm, documentProblem.fieldErrors);
        (
          documentUploadForm.querySelector<HTMLElement>('[data-validation-summary]') ??
          documentUploadForm.querySelector<HTMLElement>('[data-ui="problem-notice"]')
        )?.focus({ preventScroll: true });
      } else if (documentResult?.actionName === 'archiveDocument') {
        const forms = document.querySelectorAll<HTMLFormElement>(
          'form[action="?/archiveDocument"]',
        );
        const selected = Array.from(forms).find(
          (candidate) =>
            candidate.elements.namedItem('documentId') instanceof HTMLInputElement &&
            (candidate.elements.namedItem('documentId') as HTMLInputElement).value ===
              documentFormValues.documentId,
        );
        if (selected) {
          reportFormFieldErrors(selected, documentProblem.fieldErrors);
          (
            selected.querySelector<HTMLElement>('[data-validation-summary]') ??
            selected.querySelector<HTMLElement>('[data-ui="problem-notice"]')
          )?.focus({ preventScroll: true });
        }
      }
    });
  });
  const globalProblem = $derived.by(() => {
    const result = form as
      | (ProblemData & {
          success?: boolean;
          actionName?: string;
          operation?: string;
          values?: Record<string, unknown>;
        })
      | null
      | undefined;
    // An expired session has one shared banner (routes/app/+layout.svelte).
    if (result?.code === 'AUTH_SESSION_EXPIRED') return undefined;
    const values = result?.values;
    const hasValue = (key: string) => typeof values?.[key] === 'string' && !!values[key];
    const handledInSection =
      (data.section === 'time' &&
        ((hasValue('projectId') && hasValue('workDate')) ||
          hasValue('weekStart') ||
          hasValue('entries'))) ||
      (data.section === 'reports' &&
        hasValue('projectId') &&
        (hasValue('workDate') || hasValue('reportDate') || hasValue('periodStart'))) ||
      (data.section === 'expenses' &&
        (hasValue('spentOn') ||
          hasValue('projectId') ||
          hasValue('amount') ||
          result?.messageKey === 'action.validation.expenseFields')) ||
      (data.section === 'projects' && result?.actionName === 'createClient') ||
      (data.section === 'documents' &&
        ['uploadPrivateDocument', 'archiveDocument'].includes(result?.actionName ?? '')) ||
      (data.section === 'notifications' && result?.actionName === 'markNotificationRead') ||
      data.section === 'billing' ||
      (data.section === 'projects' &&
        ['updateAssignment', 'removeAssignment', 'deleteAssignment'].includes(
          result?.actionName ?? '',
        )) ||
      (data.section === 'planning' &&
        [
          'createPlanning',
          'updatePlanning',
          'cancelPlanning',
          'createSkill',
          'updateSkill',
          'deleteSkill',
          'setWorkerSkill',
          'deleteWorkerSkill',
        ].includes(result?.operation ?? '')) ||
      (data.section === 'profile' &&
        ['setWorkerSkill', 'deleteWorkerSkill', 'setAvailability'].includes(
          result?.operation ?? '',
        ));
    return result &&
      result.success === false &&
      result.code &&
      !handledInSection &&
      result.actionName !== 'assignWorker' &&
      !(
        data.section === 'projects' &&
        currentView === 'team' &&
        result.code.startsWith('ACCESS_')
      ) &&
      !(
        data.section === 'approvals' &&
        /^(?:APPROVAL_|FINANCE_REVIEW_|EXPENSE_CLASSIFICATION_|FINANCE_ROLE_)/u.test(result.code)
      ) &&
      !(data.section === 'finance' && result.messageKey?.startsWith('problem.finance.'))
      ? result
      : null;
  });
  const globalRemedyLinks = $derived.by(() => {
    const sections = new Set(
      [...roleNavigation.primary, ...roleNavigation.secondary, ...roleNavigation.admin].map(
        (item) => item.section,
      ),
    );
    const canManageClients = data.user.role === 'owner_admin' || data.user.role === 'finance_admin';
    const projectAction = (form as { actionName?: string } | null)?.actionName ?? '';
    const isClientAction = /client/i.test(projectAction);
    const workforceWorkerId = (form as { values?: Record<string, unknown> } | null)?.values
      ?.workerId;
    const reviewedWorkerId =
      typeof workforceWorkerId === 'string' && workforceWorkerId
        ? workforceWorkerId
        : String(data.selectedWorkerId ?? data.user.id);
    return {
      ...(sections.has('time')
        ? {
            review_time: {
              label: translate('Review updated time entry'),
              href: `${base}/app/time#time-records`,
            },
          }
        : {}),
      ...(sections.has('expenses')
        ? {
            review_expense: {
              label: translate('Review updated expense'),
              href: `${base}/app/expenses#expense-records`,
            },
          }
        : {}),
      ...(sections.has('reports')
        ? {
            review_report: {
              label: translate('Review updated report'),
              href: `${base}/app/reports`,
            },
          }
        : {}),
      ...(sections.has('projects')
        ? {
            review_updated_record: {
              label: translate('Review updated record'),
              href:
                isClientAction && canManageClients
                  ? `${base}/app/projects?view=clients`
                  : `${base}/app/projects`,
            },
            review_assignments: {
              label: translate('Review assignments'),
              href: assignmentReviewHref(projectWorkflowPage.url, `${base}/app/projects`),
            },
            archive_project: {
              label:
                data.user.role === 'owner_admin'
                  ? translate('Archive project')
                  : translate('Contact an owner'),
              href: data.user.role === 'owner_admin' ? `${base}/app/projects` : undefined,
            },
            choose_available_manager: {
              label: translate('Choose an available manager'),
              href: `${base}/app/projects?action=new-project`,
            },
            review_selected_workers: {
              label: translate('Review selected workers'),
              href: `${base}/app/projects?action=new-project`,
            },
            review_project_dates: {
              label: translate('Review project dates'),
              href: `${base}/app/projects?action=new-project`,
            },
          }
        : {}),
      ...(canManageClients
        ? {
            review_client_projects: {
              label: translate('Review client projects'),
              href: `${base}/app/projects?view=clients`,
            },
            review_client_status: {
              label: translate('Review client status'),
              href: `${base}/app/projects?view=clients`,
            },
            review_client_currency: {
              label: translate('Review client currency'),
              href: `${base}/app/projects?view=clients`,
            },
            archive_client: {
              label: translate('Archive client'),
              href: `${base}/app/projects?view=clients`,
            },
            review_billing_contact: {
              label: translate('Review billing contact'),
              href:
                isClientAction && form?.success === false
                  ? undefined
                  : `${base}/app/projects?view=clients`,
            },
            add_billing_contact: {
              label: translate('Add billing contact'),
              href:
                isClientAction && form?.success === false
                  ? undefined
                  : `${base}/app/projects?view=clients`,
            },
          }
        : {}),
      ...(sections.has('planning')
        ? {
            review_planning: {
              label: translate('Review current planning'),
              href: `${base}/app/planning#planning-day-agenda`,
            },
            review_planning_fields: { label: translate('Review the planning fields') },
            review_worker_assignments: {
              label: translate('Review worker assignments'),
              href: `${base}/app/projects?action=update-assignment#project-assignment-list`,
            },
            review_projects: {
              label: translate('Review available projects'),
              href: `${base}/app/projects`,
            },
            review_project_status: {
              label:
                data.user.role === 'owner_admin'
                  ? translate('Review project status')
                  : translate('Contact the project owner'),
              href: data.user.role === 'owner_admin' ? `${base}/app/projects` : undefined,
            },
          }
        : {}),
      ...(['planning', 'profile'].some((section) => sections.has(section))
        ? {
            review_availability: {
              label: translate('Review updated availability'),
              href: `${base}/app/profile?worker=${encodeURIComponent(reviewedWorkerId)}#availability-calendar`,
            },
            review_availability_fields: { label: translate('Review availability dates') },
            review_skill_fields: { label: translate('Review expertise fields') },
            review_skills: {
              label: translate('Review current expertise'),
              href: `${base}/app/planning#planning-skills`,
            },
            review_worker_skills: {
              label: portalText(locale, 'problem.remedy.reviewWorkerSkills'),
              href: sections.has('planning')
                ? `${base}/app/planning#planning-skills`
                : `${base}/app/profile#profile-skills`,
            },
            review_workers: {
              label: translate('Review available workers'),
              href: `${base}/app/profile`,
            },
            review_own_skills: {
              label: translate('Review your expertise'),
              href: `${base}/app/profile#profile-skills`,
            },
            contact_project_owner: { label: translate('Contact the project owner') },
            sign_in_again: { label: translate('Sign in again'), href: `${base}/app/login` },
          }
        : {}),
      contact_owner: { label: translate('Contact an owner') },
      correct_fields: { label: portalText(locale, 'problem.remedy.correctFields') },
      review_documents: {
        label: portalText(locale, 'problem.remedy.reviewDocuments'),
        href: `${base}/app/documents#document-list`,
      },
      contact_document_owner: {
        label: portalText(locale, 'problem.remedy.contactDocumentOwner'),
      },
    };
  });
  const documentDownloadRemedyLinks = $derived({
    ...globalRemedyLinks,
    sign_in_again: { label: translate('Sign in again'), href: `${base}/app/login?lang=${locale}` },
  });
  const clientFormResult = $derived(
    (form as { actionName?: string } | undefined)?.actionName === 'createClient'
      ? (form as AssignmentFormResult & {
          success?: boolean;
          clientId?: string;
          clientNumber?: string;
        })
      : undefined,
  );
  const clientProblem = $derived(
    clientFormResult?.code && clientFormResult.messageKey && clientFormResult.correlationId
      ? (clientFormResult as ProblemData)
      : undefined,
  );
  let ownerClientForm: HTMLFormElement | undefined = $state();
  let focusedClientProblemId = '';
  $effect(() => {
    const id = clientProblem?.correlationId;
    if (!id || id === focusedClientProblemId) return;
    focusedClientProblemId = id;
    void tick().then(() => {
      if (ownerClientForm && clientProblem.fieldErrors)
        reportFormFieldErrors(ownerClientForm, clientProblem.fieldErrors);
      const panel = document.querySelector<HTMLElement>('[data-project-workflow="new-client"]');
      const target =
        panel?.querySelector<HTMLElement>('[data-validation-summary]') ??
        panel?.querySelector<HTMLElement>('[data-ui="problem-notice"]');
      target?.focus({ preventScroll: true });
      // A native form POST reload can restore the page at the top after focus moves.
      // Keep the focused explanation visible once that navigation has painted.
      if (target)
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            if (clientProblem?.correlationId !== id || document.activeElement !== target) return;
            const bounds = target.getBoundingClientRect();
            if (bounds.top < 16 || bounds.bottom > window.innerHeight - 16)
              target.scrollIntoView({ block: 'center', behavior: 'instant' });
          }),
        );
    });
  });
  const clientFieldErrors = $derived.by(() => {
    const result = form as
      | {
          actionName?: string;
          messageKey?: unknown;
          fields?: Record<string, string[] | undefined>;
          fieldErrors?: Record<string, string[] | undefined>;
        }
      | null
      | undefined;
    return (result?.actionName === 'createClient' ||
      result?.messageKey === 'action.validation.clientFields') &&
      (result.fieldErrors || result.fields)
      ? (result.fieldErrors ?? result.fields ?? {})
      : {};
  });
  const clientFormValues = $derived.by(() => {
    const result = form as
      | { actionName?: string; messageKey?: unknown; values?: Record<string, unknown> }
      | null
      | undefined;
    return (result?.actionName === 'createClient' ||
      result?.messageKey === 'action.validation.clientFields') &&
      result.values
      ? result.values
      : {};
  });
  const clientFormValue = (field: string, fallback = ''): string => {
    const value = clientFormValues[field];
    return typeof value === 'string' ? value : fallback;
  };
  function clientFieldLabel(field: string): string {
    const labels: Record<string, string> = {
      legalName: 'Legal name',
      displayName: 'Display name',
      clientCode: 'Client code (optional)',
      currency: 'Currency',
      timezone: 'Timezone',
      billingContactName: 'Billing contact name',
      billingEmail: 'Billing contact email',
      billingAddress: 'Billing address',
      paymentTermsDays: 'Payment terms (days)',
      poReference: 'PO / reference',
      notes: 'Notes',
    };
    return translate(labels[field] ?? field);
  }
  const projectFieldErrors = $derived.by(() => {
    const result = form as
      | {
          actionName?: string;
          messageKey?: unknown;
          fields?: Record<string, string[] | undefined>;
          fieldErrors?: Record<string, string[] | undefined>;
        }
      | null
      | undefined;
    if (result?.actionName === 'createProject') return result.fieldErrors ?? result.fields ?? {};
    return result?.messageKey === 'action.validation.projectFields' ? (result.fields ?? {}) : {};
  });
  const projectFormValues = $derived.by(() => {
    const result = form as
      | { actionName?: string; messageKey?: unknown; values?: Record<string, unknown> }
      | null
      | undefined;
    return (result?.actionName === 'createProject' ||
      result?.messageKey === 'action.validation.projectFields') &&
      result.values
      ? result.values
      : {};
  });
  function projectAssignmentDateTarget(field: string): string | undefined {
    const match = /^assignments\.(\d+)\.startsOn$/.exec(field);
    return match ? `project-creation-assignment-${match[1]}-starts-on` : undefined;
  }
  let focusedProjectCreationFailure = '';
  $effect(() => {
    const failure = form as (ProblemData & { actionName?: string; success?: boolean }) | undefined;
    if (
      data.user.role !== 'owner_admin' ||
      data.section !== 'projects' ||
      projectWorkflow !== 'new-project' ||
      failure?.actionName !== 'createProject' ||
      failure.success !== false ||
      failure.code !== 'PROJECT_PERSON_DEFAULTS_REQUIRED' ||
      !failure.correlationId ||
      failure.correlationId === focusedProjectCreationFailure
    )
      return;
    const field = Object.keys(failure.fieldErrors ?? {}).find((key) =>
      projectAssignmentDateTarget(key),
    );
    const targetId = field ? projectAssignmentDateTarget(field) : undefined;
    if (!targetId) return;
    const correlationId = failure.correlationId;
    focusedProjectCreationFailure = correlationId;
    let active = true;
    let target: HTMLInputElement | null = null;
    let frame = 0;
    const initialFocus = document.activeElement;
    const cancel = () => {
      active = false;
    };
    const movedFocus = (event: FocusEvent) => {
      if (event.target !== target) cancel();
    };
    document.addEventListener('pointerdown', cancel, true);
    document.addEventListener('keydown', cancel, true);
    document.addEventListener('focusin', movedFocus, true);
    const current = () =>
      active &&
      (form as ProblemData | undefined)?.correlationId === correlationId &&
      projectWorkflow === 'new-project' &&
      target?.isConnected &&
      target.getAttribute('aria-invalid') === 'true';
    void tick().then(() => {
      target = document.getElementById(targetId) as HTMLInputElement | null;
      if (!current() || document.activeElement !== initialFocus || !target) return;
      const reveal = () => {
        if (!current() || document.activeElement !== target || !target) return;
        const view = window.visualViewport;
        let safeTop = Math.max(0, view?.offsetTop ?? 0) + 16;
        let safeBottom =
          Math.min(
            window.innerHeight,
            (view?.offsetTop ?? 0) + (view?.height ?? window.innerHeight),
          ) - 16;
        const header = document.querySelector<HTMLElement>('.portal-layout > header');
        if (header) {
          const style = getComputedStyle(header);
          const bounds = header.getBoundingClientRect();
          if (
            ['sticky', 'fixed'].includes(style.position) &&
            style.visibility !== 'hidden' &&
            bounds.width > 0 &&
            bounds.height > 0 &&
            bounds.top <= safeTop
          )
            safeTop = Math.max(safeTop, bounds.bottom + 16);
        }
        const navigation = document.querySelector<HTMLElement>('.bottom-nav');
        if (navigation) {
          const style = getComputedStyle(navigation);
          const bounds = navigation.getBoundingClientRect();
          if (
            style.position === 'fixed' &&
            style.visibility !== 'hidden' &&
            bounds.width > 0 &&
            bounds.height > 0
          )
            safeBottom = Math.min(safeBottom, bounds.top - 16);
        }
        if (safeBottom <= safeTop) return;
        const label = target.closest('label') ?? target;
        const error = document.getElementById(target.getAttribute('aria-describedby') ?? '');
        const bounds = label.getBoundingClientRect();
        const errorBounds = error?.getBoundingClientRect();
        const top = Math.min(bounds.top, errorBounds?.top ?? bounds.top);
        const bottom = Math.max(bounds.bottom, errorBounds?.bottom ?? bounds.bottom);
        const delta =
          bottom - top > safeBottom - safeTop || top < safeTop
            ? top - safeTop
            : bottom > safeBottom
              ? bottom - safeBottom
              : 0;
        if (delta) window.scrollBy({ top: delta, behavior: 'instant' });
      };
      target.focus({ preventScroll: true });
      reveal();
      // Native POST scroll restoration can follow hydration. Recheck geometry once after paint.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(reveal);
      });
    });
    return () => {
      cancel();
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', cancel, true);
      document.removeEventListener('keydown', cancel, true);
      document.removeEventListener('focusin', movedFocus, true);
    };
  });
  const projectErrorSection = (
    field: string,
  ): 'basics' | 'context' | 'people' | 'commercial' | 'optional' => {
    if (/^(initial|personDefaults|assignments|workerId|startsOn|endsOn|effectiveFrom)/.test(field))
      return 'people';
    if (/^(billingModel|expectedHoursPerDay|clientDailyMinimumHours)/.test(field))
      return 'commercial';
    if (
      /^(budgetType|revenueBudgetMinor|poCapMinor|laborBudgetMinutes|expenseBudgetMinor|travelBudgetMinor|weeklyCloseEnabled|dailyReportRequired|technicalReportingRequired)/.test(
        field,
      )
    )
      return 'optional';
    if (
      /^(description|projectAlias|projectManagerId|siteName|siteLocation|onsiteManager|onsiteContact)/.test(
        field,
      )
    )
      return 'context';
    return 'basics';
  };
  const projectErrorSections = $derived(
    new Set(Object.keys(projectFieldErrors).map(projectErrorSection)),
  );
  const projectBudgetInputNames = [
    'revenueBudgetMinor',
    'poCapMinor',
    'laborBudgetMinutes',
    'expenseBudgetMinor',
    'travelBudgetMinor',
  ] as const;
  let focusedProjectFieldFailure = '';
  $effect(() => {
    const failure = form as
      | (ProblemData & {
          actionName?: string;
          success?: boolean;
          fieldErrors?: Record<string, string[] | undefined>;
        })
      | undefined;
    if (data.user.role !== 'owner_admin' && data.user.role !== 'finance_admin') return;
    if (
      data.section !== 'projects' ||
      projectWorkflow !== 'new-project' ||
      failure?.actionName !== 'createProject' ||
      failure.success !== false ||
      !failure.correlationId ||
      failure.correlationId === focusedProjectFieldFailure
    )
      return;
    focusedProjectFieldFailure = failure.correlationId;
    void tick().then(async () => {
      const optional = document.querySelector<HTMLElement>('[data-project-optional-settings]');
      if (projectErrorSections.has('optional') && optional instanceof HTMLDetailsElement)
        optional.open = true;
      const context = document.querySelector<HTMLElement>('[data-project-context-settings]');
      if (projectErrorSections.has('context') && context instanceof HTMLDetailsElement)
        context.open = true;
      const people = document.getElementById('project-create-people');
      if (projectErrorSections.has('people')) {
        people?.querySelectorAll('details').forEach((details) => {
          details.open = true;
        });
      }
      const commercial = document.querySelector<HTMLElement>('[data-project-commercial-settings]');
      if (projectErrorSections.has('commercial') && commercial instanceof HTMLDetailsElement)
        commercial.open = true;
      await tick();
      const formElement = document.querySelector<HTMLFormElement>('form[action="?/createProject"]');
      if (!formElement) return;
      const reportableErrors = Object.fromEntries(
        Object.entries(projectFieldErrors).filter(([, messages]) => messages?.length),
      ) as Record<string, readonly string[]>;
      // Temporary DOM-name restoration bookkeeping; never rendered or retained as state.
      // eslint-disable-next-line svelte/prefer-svelte-reactivity
      const mappedBudgetInputs = new Map<
        string,
        { input: HTMLInputElement; originalName: string | null }
      >();
      try {
        for (const field of projectBudgetInputNames) {
          if (!reportableErrors[field]) continue;
          const hidden = Array.from(
            formElement.querySelectorAll<HTMLInputElement>('input[type="hidden"]'),
          ).find((control) => control.name === field);
          const visible = hidden?.parentElement?.querySelector<HTMLInputElement>(
            'input:not([type="hidden"])',
          );
          if (!visible) continue;
          const originalName = visible.getAttribute('name');
          if (originalName === null) visible.name = field;
          mappedBudgetInputs.set(field, { input: visible, originalName });
        }
        if (Object.keys(reportableErrors).length > 0)
          reportFormFieldErrors(formElement, reportableErrors);
        const invalid = formElement.querySelector<HTMLElement>('[aria-invalid="true"]');
        if (invalid) {
          invalid.focus({ preventScroll: false });
          return;
        }
        const firstErrorField = Object.entries(projectFieldErrors).find(
          ([, messages]) => messages?.length,
        )?.[0];
        if (!firstErrorField) return;
        const assignmentTargetId = projectAssignmentDateTarget(firstErrorField);
        const assignmentTarget = assignmentTargetId
          ? document.getElementById(assignmentTargetId)
          : null;
        const namedTarget = Array.from(formElement.elements).find(
          (control) =>
            control instanceof HTMLElement &&
            control.getAttribute('name') === firstErrorField &&
            !(control instanceof HTMLInputElement && control.type === 'hidden'),
        ) as HTMLElement | undefined;
        const budgetTarget = mappedBudgetInputs.get(firstErrorField)?.input;
        (assignmentTarget ?? budgetTarget ?? namedTarget)?.focus({ preventScroll: false });
      } finally {
        for (const { input, originalName } of mappedBudgetInputs.values()) {
          if (originalName === null) input.removeAttribute('name');
          else input.setAttribute('name', originalName);
        }
      }
    });
  });
  const planningFailure = $derived.by(() => {
    const result = form as
      | {
          success?: boolean;
          operation?: string;
          values?: Record<string, unknown>;
          fields?: Record<string, string[]>;
          fieldErrors?: Record<string, string[]>;
          code?: string;
          correlationId?: string;
        }
      | null
      | undefined;
    return result?.success === false &&
      ['createPlanning', 'updatePlanning', 'cancelPlanning'].includes(result.operation ?? '')
      ? result
      : null;
  });
  const planningFailedUpdateId = $derived(
    planningFailure?.operation === 'updatePlanning' ? String(planningFailure.values?.id ?? '') : '',
  );
  const planningFailedRecordId = $derived(String(planningFailure?.values?.id ?? ''));
  const planningFailedRecordVisible = $derived(
    (data.records ?? []).some((row) => String(row.id) === planningFailedRecordId) ||
      String(data.planningFocus?.id ?? '') === planningFailedRecordId,
  );
  const planningProblem = $derived(
    planningFailure?.code && planningFailure.correlationId
      ? (planningFailure as unknown as ProblemData)
      : null,
  );
  const skillFailure = $derived.by(() => {
    const result = form as
      | {
          success?: boolean;
          operation?: string;
          values?: Record<string, unknown>;
          fields?: Record<string, string[]>;
          fieldErrors?: Record<string, string[]>;
          code?: string;
          correlationId?: string;
        }
      | null
      | undefined;
    return result?.success === false &&
      ['createSkill', 'updateSkill', 'deleteSkill', 'setWorkerSkill', 'deleteWorkerSkill'].includes(
        result.operation ?? '',
      )
      ? result
      : null;
  });
  const skillProblem = $derived(
    skillFailure?.code && skillFailure.correlationId
      ? (skillFailure as unknown as ProblemData)
      : null,
  );
  const skillValue = (operation: string, field: string, fallback = ''): string =>
    skillFailure?.operation === operation && skillFailure.values?.[field] != null
      ? String(skillFailure.values[field])
      : fallback;
  const skillChoiceId = (skill: Row): string => String(skill.skill_id ?? skill.id ?? '');
  const missingChoice = (
    value: string,
    choices: readonly Row[],
    identify: (choice: Row) => string = (choice) => String(choice.id ?? ''),
  ): boolean => Boolean(value && !choices.some((choice) => identify(choice) === value));
  const planningFieldMessage = (field: string, operation: string, id = ''): string =>
    planningFailure?.operation === operation &&
    (!id || String(planningFailure.values?.id ?? '') === id) &&
    !planningProblem &&
    planningFailure.fields?.[field]?.length
      ? translate(planningFailure.fields[field]?.[0] ?? '')
      : '';
  const planningUpdateValue = (field: string, id: string, fallback: unknown): string => {
    if (planningFailedUpdateId === id && planningFailure?.values?.[field] != null)
      return String(planningFailure.values[field]);
    return String(fallback ?? '');
  };
  let planningEditForms = $state<Record<string, Record<string, string>>>({});
  let planningEditorsExpanded = $state<Record<string, boolean>>({});
  const planningEditKey = (row: Row): string => `${String(row.id)}:${String(row.version)}`;
  const planningEditValue = (row: Row, field: string, fallback: unknown): string =>
    planningEditForms[planningEditKey(row)]?.[field] ??
    planningUpdateValue(field, String(row.id), fallback);
  function mapDecimalHourNames(
    formElement: HTMLFormElement,
    fieldErrors: Readonly<Record<string, unknown>>,
  ): () => void {
    const mapped: Array<{ input: HTMLInputElement; originalName: string }> = [];
    for (const field of Object.keys(fieldErrors)) {
      const input = Array.from(formElement.querySelectorAll<HTMLInputElement>('input[name]')).find(
        (candidate) =>
          candidate.name === `${field}Hours` &&
          candidate.type !== 'hidden' &&
          candidate.getClientRects().length > 0,
      );
      if (!input) continue;
      mapped.push({ input, originalName: input.name });
      input.name = field;
    }
    return () => {
      for (const { input, originalName } of mapped) input.name = originalName;
    };
  }
  const rememberPlanningEdit = (row: Row, form: HTMLFormElement): void => {
    planningEditorsExpanded[planningEditKey(row)] = true;
    planningEditForms[planningEditKey(row)] = Object.fromEntries(
      [...new FormData(form)].filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
  };
  const planningWorkersForUpdate = (row: Row): Row[] => {
    const projectId = String(row.project_id);
    const startsOn = planningEditValue(row, 'startsAt', row.starts_at).slice(0, 10);
    const endsOn = planningEditValue(row, 'endsAt', row.ends_at).slice(0, 10) || startsOn;
    const eligible = (data.workers ?? []).filter(
      (worker) =>
        worker.status === 'active' &&
        (data.assignments ?? []).some(
          (assignment) =>
            String(assignment.project_id) === projectId &&
            String(assignment.worker_id ?? assignment.user_id) === String(worker.id) &&
            assignment.status === 'active' &&
            String(assignment.starts_on) <= startsOn &&
            (!assignment.ends_on || String(assignment.ends_on) >= endsOn),
        ),
    );
    // Keep the published worker visible if their membership has since expired or
    // the edited dates no longer fit it. The server validates any saved change.
    if (!eligible.some((worker) => String(worker.id) === String(row.worker_id)))
      return [
        { id: String(row.worker_id), name: personDisplayName(row.worker_name) || String(row.worker_id) },
        ...eligible,
      ];
    return eligible;
  };
  const createdProject = $derived.by(() => {
    const result = form as
      | { success?: boolean; messageKey?: string; messageParams?: Record<string, unknown> }
      | null
      | undefined;
    if (!result?.success || result.messageKey !== 'action.projects.projectCreated') return null;
    const projectId = result.messageParams?.projectId;
    const projectNumber = result.messageParams?.projectNumber;
    if (typeof projectId !== 'string' || !/^[0-9a-f-]{36}$/i.test(projectId)) return null;
    return {
      id: projectId,
      number: typeof projectNumber === 'string' ? projectNumber : '',
      initialAssignmentCount: Number(result.messageParams?.initialAssignmentCount ?? 0),
    };
  });
  let openedCreatedProject = $state('');
  $effect(() => {
    const project = createdProject;
    if (!project || openedCreatedProject === project.id || data.section !== 'projects') return;
    openedCreatedProject = project.id;
    void goto(
      `${base}/app/projects/${encodeURIComponent(project.id)}?tab=work&created=1&lang=${encodeURIComponent(locale)}`,
      {
        replaceState: true,
      },
    );
  });
  function projectFieldLabel(field: string): string {
    const labels: Record<string, string> = {
      clientId: 'Client',
      costCenterCode: 'Cost center code',
      name: 'Name',
      currency: 'Currency',
      timezone: 'Site timezone',
      billingModel: 'Billing model',
      expectedHoursPerDay: 'Expected hours / day',
      plannedEndDate: 'Planned end date (optional)',
      revenueBudgetMinor: 'Revenue budget',
      poCapMinor: 'PO cap',
      laborBudgetMinutes: 'Planned labor hours',
      travelBudgetMinor: 'Travel budget',
      expenseBudgetMinor: 'Expense budget',
      initialWorkerIds: 'People (optional)',
      initialWorkersStartOn: 'Worker assignment start date (optional)',
      workerId: 'Worker',
      startsOn: 'Starts on',
      endsOn: 'Ends on (optional)',
      effectiveFrom: 'Terms effective from',
      customerHourlyRate: 'Customer hourly rate',
      internalCostHourlyRate: 'Internal hourly cost',
      workerPayType: 'Worker compensation method',
      workerPayAmount: 'Worker compensation rate',
      percentageBasis: 'Percentage basis',
      expensePayer: 'Expense payer',
      workerReimbursement: 'Reimburse worker',
      clientRecovery: 'Charge customer for expense',
      markupPercent: 'Expense markup percentage',
    };
    const assignmentField = /^assignments\.(\d+)\.(?:config\.)?(.+)$/.exec(field);
    if (assignmentField)
      return `${translate('Assignment')} ${Number(assignmentField[1]) + 1} · ${translate(labels[assignmentField[2] ?? ''] ?? 'Worker assignments (optional)')}`;
    const defaultField = /^personDefaults\.(?:config\.)?(.+)$/.exec(field);
    if (defaultField)
      return `${translate('Project defaults for people')} · ${translate(labels[defaultField[1] ?? ''] ?? 'Project defaults for people')}`;
    return translate(labels[field] ?? field);
  }
  const invitationPath = $derived.by(() => {
    const result = form as ActionResultWithMessageKey | undefined;
    if (!result?.success || result.messageKey !== 'action.access.invitation.created') return null;
    const rawParams = result.messageParams;
    if (!rawParams || typeof rawParams !== 'object') return null;
    const path = (rawParams as Record<string, unknown>).path;
    return typeof path === 'string' && path.startsWith('/') && path.includes('/app/invite/')
      ? path
      : null;
  });
  const profileWorkerId = $derived(String(data.selectedWorkerId ?? data.user.id));
  let profileSelectedWorkerId = $derived(profileWorkerId);
  let profileWorkerSearch = $state('');
  // D5 (round 2): a project manager does not manage supplier staff availability.
  const profileSupplierStaff = (worker: Record<string, unknown>) =>
    ['external_technician', 'supplier_coordinator'].includes(String(worker.workforce_profile ?? ''));
  const profileMatchingWorkers = $derived(
    (data.workers ?? []).filter(
      (worker) =>
        !(String(data.user?.role) === 'project_manager' && profileSupplierStaff(worker)) &&
        `${worker.name ?? ''} ${worker.email ?? ''}`
          .toLocaleLowerCase()
          .includes(profileWorkerSearch.trim().toLocaleLowerCase()),
    ),
  );
  const profileVisibleWorkers = $derived(
    (data.workers ?? []).filter(
      (worker) =>
        String(worker.id) === profileSelectedWorkerId || profileMatchingWorkers.includes(worker),
    ),
  );
  const profileExpertiseOptions = $derived(data.allSkills ?? data.skills ?? []);
  const profileAssignedExpertise = $derived(data.skills ?? []);
  const profileRemovalExpertiseOptions = $derived(
    profileExpertiseOptions.length > 0 ? profileExpertiseOptions : profileAssignedExpertise,
  );
  // Planning list (scale): one compact row per assignment; a single inline
  // editor opens on demand. Filters, search and paging live in the URL.
  let editingPlanningId = $state('');
  let handledPlanningEditSignal = '';
  $effect(() => {
    if (data.section !== 'planning') return;
    const focus = $page.url.searchParams.get('focus') ?? '';
    const failedId =
      planningFailure &&
      ['updatePlanning', 'cancelPlanning'].includes(planningFailure.operation ?? '')
        ? String(planningFailure.values?.id ?? '')
        : '';
    const hashId = $page.url.hash.startsWith('#planning-assignment-')
      ? $page.url.hash.slice('#planning-assignment-'.length)
      : '';
    const signal = `${failedId}|${focus}|${hashId}`;
    if (signal === handledPlanningEditSignal) return;
    handledPlanningEditSignal = signal;
    if (failedId) editingPlanningId = failedId;
    else if (hashId && hashId === focus) editingPlanningId = hashId;
  });
  let handledPlanningEditSuccess: unknown;
  $effect(() => {
    const result = form as { success?: boolean; operation?: string } | null | undefined;
    if (
      result?.success === true &&
      ['updatePlanning', 'cancelPlanning'].includes(result.operation ?? '') &&
      result !== handledPlanningEditSuccess
    ) {
      handledPlanningEditSuccess = result;
      editingPlanningId = '';
    }
  });
  function planningListHref(changes: Record<string, string | null>): string {
    const query = new URLSearchParams($page.url.searchParams);
    query.delete('focus');
    for (const key of [...query.keys()]) if (key.startsWith('/')) query.delete(key);
    for (const [key, value] of Object.entries(changes))
      if (value === null || value === '') query.delete(key);
      else query.set(key, value);
    if (!('ppage' in changes)) query.delete('ppage');
    const search = query.toString();
    return `${base}/app/planning${search ? `?${search}` : ''}#published-schedule`;
  }
  /** Planning row actions keep the list filters so the saved row stays in view. */
  function planningActionHref(action: string, hash: string): string {
    const query = new URLSearchParams($page.url.searchParams);
    for (const key of [...query.keys()]) if (key.startsWith('/')) query.delete(key);
    const search = query.toString();
    return `?${search ? `${search}&` : ''}/${action}${hash}`;
  }
  const planningPeriodChoices: ReadonlyArray<readonly [string, string]> = [
    ['upcoming', 'This week + next'],
    ['this_week', 'This week'],
    ['next_week', 'Next week'],
    ['last_week', 'Last week'],
    ['all', 'All dates'],
  ];
  const planningShiftWeek = (from: string, days: number): string => {
    const value = new SvelteDate(`${from}T00:00:00.000Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
  };
  function planningWhen(row: Row): string {
    const start = String(row.starts_at ?? '').replace('T', ' ').slice(0, 16);
    const end = row.ends_at ? String(row.ends_at).replace('T', ' ').slice(0, 16) : '';
    if (!end) return start;
    return end.slice(0, 10) === start.slice(0, 10) ? `${start}–${end.slice(11)}` : `${start} → ${end}`;
  }
  let planningStarts = $state('');
  let planningEnds = $state('');
  let planningProjectId = $state('');
  let planningWorkerIds = $state<string[]>([]);
  let planningSite = $state('');
  let planningRequiredSkill = $state('');
  let planningRequestKey = $state('');
  $effect(() => {
    if (!planningRequestKey) planningRequestKey = crypto.randomUUID();
  });
  let restoredPlanningFailure: unknown;
  $effect(() => {
    if (
      planningFailure?.operation !== 'createPlanning' ||
      planningFailure === restoredPlanningFailure
    )
      return;
    restoredPlanningFailure = planningFailure;
    const values = planningFailure.values ?? {};
    planningProjectId = String(values.projectId ?? '');
    try {
      const workers = JSON.parse(String(values.workerIds ?? '[]'));
      planningWorkerIds = Array.isArray(workers)
        ? workers.filter((worker): worker is string => typeof worker === 'string')
        : [];
    } catch {
      planningWorkerIds = values.workerId ? [String(values.workerId)] : [];
    }
    planningRequestKey = String(values.requestKey ?? planningRequestKey);
    planningStarts = String(values.startsAt ?? '');
    planningEnds = String(values.endsAt ?? '');
    planningSite = String(values.site ?? '');
    planningRequiredSkill = String(values.requiredSkill ?? '');
  });
  const planningEligibleWorkers = $derived(
    (data.workers ?? []).filter(
      (worker) =>
        worker.status === 'active' &&
        // D3/D5: a supplier coordinator is never planned; a PM does not plan supplier staff.
        worker.workforce_profile !== 'supplier_coordinator' &&
        !(data.user.role === 'project_manager' && worker.workforce_profile === 'external_technician') &&
        (data.assignments ?? []).some(
          (assignment) =>
            String(assignment.project_id) === planningProjectId &&
            String(assignment.worker_id ?? assignment.user_id) === String(worker.id) &&
            assignment.status === 'active' &&
            (!planningStarts || String(assignment.starts_on) <= planningStarts.slice(0, 10)) &&
            (!assignment.ends_on ||
              String(assignment.ends_on) >= (planningEnds || planningStarts).slice(0, 10)),
        ),
    ),
  );
  const planningUnavailableWorkers = $derived(
    planningWorkerIds.filter(
      (id) => !planningEligibleWorkers.some((worker) => String(worker.id) === id),
    ),
  );
  let handledPlanningSuccess: unknown;
  $effect(() => {
    const result = form as
      | { success?: boolean; operation?: string; projectId?: string }
      | null
      | undefined;
    if (
      result?.success !== true ||
      result.operation !== 'createPlanning' ||
      result === handledPlanningSuccess
    )
      return;
    handledPlanningSuccess = result;
    if (operationalProjects.some((project) => project.id === result.projectId))
      planningProjectId = result.projectId ?? '';
  });
  $effect(() => {
    if (data.section !== 'planning') return;
    const requested = $page.url.searchParams.get('project');
    if (!planningProjectId)
      planningProjectId =
        requested && operationalProjects.some((project) => project.id === requested)
          ? requested
          : String(operationalProjects[0]?.id ?? '');
  });
  $effect(() => {
    const requestedWorker = $page.url.searchParams.get('worker');
    if (
      planningWorkerIds.length === 0 &&
      requestedWorker &&
      planningEligibleWorkers.some((worker) => worker.id === requestedWorker)
    )
      planningWorkerIds = [requestedWorker];
  });
  let handledPlanningUrlDate = '';
  $effect(() => {
    if (data.section !== 'planning') return;
    if (planningFailure?.operation === 'createPlanning') return;
    const date = $page.url.searchParams.get('date') ?? '';
    if (/^\d{4}-\d{2}-\d{2}$/u.test(date) && date !== handledPlanningUrlDate) {
      handledPlanningUrlDate = date;
      planningStarts = `${date}T08:00`;
      planningEnds = `${date}T16:00`;
    }
  });
  let planningForm: HTMLFormElement | undefined = $state();
  type WorkforceScrollSnapshot = {
    top: number;
    path: string;
    recordId: string;
    workerId: string;
    at: number;
  };
  const workforceScrollKey = (operation: string): string =>
    `ja-workforce-scroll:${String(data.user.id)}:${data.section}:${operation}`;
  let pendingWorkforceForm: HTMLFormElement | null = null;
  let pendingWorkforceSource: 'submit' | 'formdata' | null = null;
  let workforceScrollIntent = false;
  let workforceFocusIntent = false;
  function workforceFormValue(formElement: HTMLFormElement, name: string): string {
    return (
      formElement.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)?.value ??
      ''
    );
  }
  function rememberWorkforceScroll(formElement: HTMLFormElement): void {
    const operation = formElement.dataset.workforceOperation;
    if (!operation) return;
    const snapshot: WorkforceScrollSnapshot = {
      top: window.scrollY,
      path: location.pathname,
      recordId: formElement.dataset.recordId ?? workforceFormValue(formElement, 'id'),
      workerId: workforceFormValue(formElement, 'workerId'),
      at: Date.now(),
    };
    try {
      sessionStorage.setItem(workforceScrollKey(operation), JSON.stringify(snapshot));
    } catch {
      // Storage may be unavailable; the form remains usable with its fragment anchor.
    }
  }
  function revealWorkforceProblem(target: HTMLElement | null): void {
    if (!target || workforceScrollIntent) return;
    const header = document.querySelector<HTMLElement>('.portal-layout > header');
    const headerPosition = header ? window.getComputedStyle(header).position : '';
    const safeTop =
      (header && (headerPosition === 'sticky' || headerPosition === 'fixed')
        ? Math.max(0, header.getBoundingClientRect().bottom)
        : 0) + 16;
    const rect = target.getBoundingClientRect();
    if (rect.top < safeTop) {
      window.scrollBy({ top: rect.top - safeTop, behavior: 'instant' });
    } else if (rect.bottom > window.innerHeight - 16) {
      window.scrollBy({ top: rect.bottom - window.innerHeight + 16, behavior: 'instant' });
    }
  }
  function restoreWorkforceScroll(operation: string, recordId: string, workerId: string): void {
    let saved: string | null = null;
    try {
      saved = sessionStorage.getItem(workforceScrollKey(operation));
      sessionStorage.removeItem(workforceScrollKey(operation));
    } catch {
      return;
    }
    if (!saved) return;
    let snapshot: Partial<WorkforceScrollSnapshot>;
    try {
      snapshot = JSON.parse(saved) as Partial<WorkforceScrollSnapshot>;
    } catch {
      return;
    }
    if (
      snapshot.path !== location.pathname ||
      snapshot.recordId !== recordId ||
      (workerId && snapshot.workerId !== workerId) ||
      typeof snapshot.top !== 'number' ||
      !Number.isFinite(snapshot.top) ||
      typeof snapshot.at !== 'number' ||
      Date.now() - snapshot.at > 300_000
    )
      return;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (workforceScrollIntent) return;
        window.scrollTo({ top: snapshot.top, behavior: 'auto' });
        const focused = document.activeElement;
        if (focused instanceof HTMLElement) revealWorkforceProblem(focused);
      }),
    );
  }
  let handledWorkforceProblemId = '';
  $effect(() => {
    const problem = planningProblem ?? skillProblem;
    const failure = planningProblem ? planningFailure : skillFailure;
    if (!problem?.correlationId || !failure?.operation) return;
    if (handledWorkforceProblemId === problem.correlationId) return;
    handledWorkforceProblemId = problem.correlationId;
    const operation = failure.operation;
    const recordId = String(failure.values?.id ?? '');
    const fieldErrors = problem.fieldErrors;
    void tick().then(() => {
      const candidates = Array.from(
        document.querySelectorAll<HTMLFormElement>(`form[data-workforce-operation="${operation}"]`),
      );
      const matching = candidates.filter(
        (candidate) => !recordId || candidate.dataset.recordId === recordId,
      );
      const target =
        matching.find((candidate) => candidate.closest('details')?.open) ?? matching[0];
      if (target && Object.keys(fieldErrors).length) {
        // The decimal-hours component submits canonical minutes through a hidden field. Map
        // its visible input to that field name only while attaching the server error.
        const restoreNames = mapDecimalHourNames(target, fieldErrors);
        try {
          reportFormFieldErrors(target, fieldErrors);
        } finally {
          restoreNames();
        }
      }
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (workforceFocusIntent) return;
          const focusTarget =
            target?.querySelector<HTMLElement>('[data-validation-summary]') ??
            target?.querySelector<HTMLElement>('[data-ui="problem-notice"]') ??
            document.querySelector<HTMLElement>(
              data.section === 'profile'
                ? '#profile-skills [data-ui="problem-notice"]'
                : '[data-planning-fallback] [data-ui="problem-notice"], #planning-skills [data-ui="problem-notice"]',
            );
          focusTarget?.focus({ preventScroll: true });
          revealWorkforceProblem(focusTarget ?? null);
        }),
      );
      restoreWorkforceScroll(operation, recordId, String(failure.values?.workerId ?? ''));
    });
  });
  function selectPlanningDate(date: string) {
    planningStarts = `${date}T08:00`;
    planningEnds = `${date}T16:00`;
    tick().then(() => {
      planningForm?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      planningForm?.querySelector<HTMLInputElement>('input[name="startsAt"]')?.focus();
    });
  }
  const isAuditor = $derived(data.user.role === 'auditor_read_only');
  const isManager = $derived(Boolean(data.user.role && data.user.role !== 'worker' && !isAuditor));
  const isFinance = $derived(
    data.user.role === 'owner_admin' ||
      data.user.role === 'finance_admin' ||
      data.user.role === 'auditor_read_only',
  );
  const canManageProjects = $derived(
    data.user.role === 'owner_admin' || data.user.role === 'finance_admin',
  );
  const canManageClientContacts = $derived(
    data.user.role === 'owner_admin' || data.user.role === 'finance_admin',
  );
  const canManageAssignmentControls = $derived(
    data.user.role === 'owner_admin' || data.user.role === 'project_manager',
  );
  const canAudit = $derived(data.user.role === 'owner_admin' || isAuditor);
  const showAdmin = $derived(visibleAdmin.length > 0 || securityAdmin.length > 0);
  // D13/T31: planning is typed and shown on each project's wall clock.
  const zoneCopy = $derived(
    (
      {
        es: {
          in: 'Horas en',
          each: 'El calendario muestra cada turno en la zona horaria de su proyecto. La planificación nunca crea horas reales.',
          pick: 'Elige el proyecto: las horas se introducen en su zona horaria.',
        },
        pt: {
          in: 'Horários em',
          each: 'O calendário mostra cada turno no fuso horário do seu projeto. O planejamento nunca cria horas reais.',
          pick: 'Escolha o projeto: os horários são informados no fuso horário dele.',
        },
      } as Record<string, { in: string; each: string; pick: string }>
    )[String(locale).slice(0, 2)] ?? {
      in: 'Times in',
      each: "The calendar shows each shift in its project's time zone. Planning never creates actual hours.",
      pick: "Choose the project first: times are entered in its time zone.",
    },
  );
  const planningRowZone = (row: Row): string => String(row.project_timezone ?? 'UTC');
  const planningCreateZone = $derived(
    String(
      (data.projects ?? []).find((project) => String(project.id) === planningProjectId)?.timezone ??
        '',
    ),
  );
  const availableProjects = $derived(
    data.projects && data.projects.length > 0
      ? data.projects
      : !online && data.offlineEnabled !== false
        ? offlineProjects
        : [],
  );
  let projectRegisterPage = $state<Row[]>([]);
  const projectRegisterSearch = $derived(
    projectWorkflowPage.url.searchParams.get('q')?.trim() ?? '',
  );
  const projectRegisterClient = $derived(projectWorkflowPage.url.searchParams.get('client') ?? '');
  const projectRegisterRows = $derived(
    availableProjects.filter(
      (project) =>
        (!projectRegisterClient || String(project.client_id ?? '') === projectRegisterClient) &&
        (!projectRegisterSearch ||
          Object.values(project).some((value) =>
            String(value ?? '')
              .toLocaleLowerCase()
              .includes(projectRegisterSearch.toLocaleLowerCase()),
          )),
    ),
  );
  const operationalProjects = $derived(
    availableProjects.filter((project) =>
      ['active', 'planned', 'paused'].includes(String(project.status ?? 'active')),
    ),
  );
  const emptyPlanningProjectProblem = $derived<ProblemData | null>(
    operationalProjects.length === 0
      ? {
          code: 'PLANNING_PROJECT_OPTIONS_EMPTY',
          messageKey: 'problem.planning.projectOptionsEmpty',
          params: {},
          fieldErrors: {},
          remedies:
            data.user.role === 'owner_admin'
              ? [{ id: 'review_project_status' }]
              : [{ id: 'contact_project_owner' }],
          correlationId: '',
        }
      : null,
  );
  const planningProjectUnavailable = $derived(
    planningProjectId &&
      !operationalProjects.some((project) => String(project.id) === planningProjectId)
      ? (availableProjects.find((project) => String(project.id) === planningProjectId) ?? null)
      : null,
  );
  const activeProjects = $derived(operationalProjects);
  type ProjectContextFormResult = {
    actionName?: string;
    success?: boolean;
    values?: Readonly<Record<string, unknown>>;
    fieldErrors?: ProblemData['fieldErrors'];
  };
  const milestoneFormResult = $derived(
    (form as ProjectContextFormResult | undefined)?.actionName === 'createMilestone'
      ? (form as ProjectContextFormResult)
      : undefined,
  );
  const scheduleFormResult = $derived(
    (form as ProjectContextFormResult | undefined)?.actionName === 'updateSchedule'
      ? (form as ProjectContextFormResult)
      : undefined,
  );
  const activeProjectContextId = $derived.by(() => {
    const requested = $page.url.searchParams.get('project') ?? '';
    return activeProjects.some((project) => String(project.id) === requested) ? requested : '';
  });
  const projectContextFormValue = (
    result: ProjectContextFormResult | undefined,
    field: string,
    fallback = '',
  ): string => {
    const value = result?.success === false ? result.values?.[field] : undefined;
    return typeof value === 'string' ? value : fallback;
  };
  const milestoneProjectId = $derived.by(() => {
    const requested = projectContextFormValue(
      milestoneFormResult,
      'projectId',
      activeProjectContextId,
    );
    return activeProjects.some((project) => String(project.id) === requested) ? requested : '';
  });
  let scheduleProjectOverride = $state<string | null>(null);
  let scheduleTimezoneOverride = $state<string | null>(null);
  let scheduleContextKey = $state<string | null>(null);
  $effect(() => {
    const contextKey = `${$page.url.pathname}|${$page.url.searchParams.get('project') ?? ''}`;
    if (scheduleContextKey === contextKey) return;
    scheduleContextKey = contextKey;
    scheduleProjectOverride = null;
    scheduleTimezoneOverride = null;
  });
  const scheduleProjectId = $derived.by(() => {
    const requested = projectContextFormValue(
      scheduleFormResult,
      'projectId',
      scheduleProjectOverride ?? activeProjectContextId,
    );
    return operationalProjects.some((project) => String(project.id) === requested) ? requested : '';
  });
  const selectedScheduleProject = $derived(
    operationalProjects.find((project) => String(project.id) === scheduleProjectId),
  );
  const scheduleTimezone = $derived(
    projectContextFormValue(
      scheduleFormResult,
      'timezone',
      scheduleTimezoneOverride ?? String(selectedScheduleProject?.timezone ?? 'America/New_York'),
    ),
  );
  let ownerMilestoneForm: HTMLFormElement | undefined = $state();
  let ownerScheduleForm: HTMLFormElement | undefined = $state();
  let ownerMilestoneDetails: HTMLDetailsElement | undefined = $state();
  let ownerScheduleDetails: HTMLDetailsElement | undefined = $state();
  $effect(() => {
    if (milestoneFormResult?.success === false && ownerMilestoneDetails)
      ownerMilestoneDetails.open = true;
    if (scheduleFormResult?.success === false && ownerScheduleDetails)
      ownerScheduleDetails.open = true;
    if (
      milestoneFormResult?.success === false &&
      milestoneFormResult.fieldErrors &&
      ownerMilestoneForm
    )
      reportFormFieldErrors(ownerMilestoneForm, milestoneFormResult.fieldErrors);
    if (
      scheduleFormResult?.success === false &&
      scheduleFormResult.fieldErrors &&
      ownerScheduleForm
    ) {
      const restoreNames = mapDecimalHourNames(ownerScheduleForm, scheduleFormResult.fieldErrors);
      try {
        reportFormFieldErrors(ownerScheduleForm, scheduleFormResult.fieldErrors);
      } finally {
        restoreNames();
      }
    }
  });
  type AssignmentFormResult = {
    actionName?: string;
    values?: Readonly<Record<string, unknown>>;
    code?: string;
    messageKey?: string;
    params?: ProblemData['params'];
    fieldErrors?: ProblemData['fieldErrors'];
    remedies?: ProblemData['remedies'];
    correlationId?: string;
  };
  const assignmentForm = $derived(
    (form as AssignmentFormResult | undefined)?.actionName === 'assignWorker'
      ? (form as AssignmentFormResult)
      : undefined,
  );
  let ownerAssignmentForm: HTMLFormElement | undefined = $state();
  $effect(() => {
    if (assignmentForm?.fieldErrors && ownerAssignmentForm)
      reportFormFieldErrors(ownerAssignmentForm, assignmentForm.fieldErrors);
  });
  const assignmentFormValue = (field: string, fallback = ''): string => {
    const submitted = assignmentForm?.values?.[field];
    return submitted == null ? fallback : String(submitted);
  };
  let assignmentSelectedProjectId = $derived(
    assignmentFormValue('projectId', $page.url.searchParams.get('project') ?? ''),
  );
  const assignmentSelectedProject = $derived(
    availableProjects.find((project) => String(project.id) === assignmentSelectedProjectId),
  );
  const assignmentProjectCurrency = $derived(String(assignmentSelectedProject?.currency ?? ''));
  let ownerAssignmentStartsOn = $state(assignmentFormValue('startsOn'));
  let ownerAssignmentEndsOn = $state(assignmentFormValue('endsOn'));
  let ownerUseProjectDefaults = $state(assignmentFormValue('useProjectDefaults') === 'on');
  let ownerUseExistingFinanceRules = $state(
    assignmentFormValue('useExistingFinanceRules') === 'on',
  );
  const assignmentProjectOptions = $derived(
    assignmentSelectedProject &&
      !activeProjects.some((project) => String(project.id) === assignmentSelectedProjectId)
      ? [...activeProjects, assignmentSelectedProject]
      : activeProjects,
  );
  const assignmentProjectUnavailable = $derived(
    Boolean(
      assignmentSelectedProject &&
      !['active', 'planned', 'paused'].includes(String(assignmentSelectedProject.status)),
    ),
  );
  const assignmentProblem = $derived(
    assignmentForm?.code && assignmentForm.messageKey && assignmentForm.correlationId
      ? (assignmentForm as ProblemData)
      : undefined,
  );
  const assignmentEditForm = $derived(
    (form as AssignmentFormResult | undefined)?.actionName === 'updateAssignment' ||
      (form as AssignmentFormResult | undefined)?.actionName === 'removeAssignment'
      ? (form as AssignmentFormResult)
      : undefined,
  );
  const assignmentEditProblem = $derived(
    assignmentEditForm?.code && assignmentEditForm.messageKey && assignmentEditForm.correlationId
      ? (assignmentEditForm as ProblemData)
      : undefined,
  );
  const assignmentEditValue = (field: string, assignmentId: unknown, fallback = ''): string =>
    assignmentRetainedValue(
      assignmentEditForm,
      projectWorkflow === 'update-assignment'
        ? 'updateAssignment'
        : projectWorkflow === 'remove-assignment'
          ? 'removeAssignment'
          : undefined,
      assignmentId,
      field,
      fallback,
    );
  let focusedAssignmentEditProblemId = '';
  $effect(() => {
    const correlationId = assignmentEditProblem?.correlationId;
    if (!correlationId || correlationId === focusedAssignmentEditProblemId) return;
    focusedAssignmentEditProblemId = correlationId;
    void tick().then(() => {
      const workflow =
        assignmentEditForm?.actionName === 'removeAssignment'
          ? 'remove-assignment'
          : 'update-assignment';
      const panel = document.querySelector<HTMLElement>(`[data-project-workflow="${workflow}"]`);
      const form = [...(panel?.querySelectorAll<HTMLFormElement>('form') ?? [])].find(
        (candidate) =>
          candidate.dataset.assignmentId === String(assignmentEditForm?.values?.assignmentId ?? ''),
      );
      if (form && assignmentEditProblem.fieldErrors)
        reportFormFieldErrors(form, assignmentEditProblem.fieldErrors);
      const target =
        panel?.querySelector<HTMLElement>('[data-validation-summary]') ??
        panel?.querySelector<HTMLElement>('[data-ui="problem-notice"]');
      target?.focus({ preventScroll: true });
    });
  });
  let focusedAssignmentProblemId = '';
  $effect(() => {
    const correlationId = assignmentProblem?.correlationId;
    if (!correlationId || correlationId === focusedAssignmentProblemId) return;
    focusedAssignmentProblemId = correlationId;
    void tick().then(() => {
      const panel = document.querySelector<HTMLElement>('[data-project-workflow="assign-worker"]');
      const target =
        panel?.querySelector<HTMLElement>('[data-validation-summary]') ??
        panel?.querySelector<HTMLElement>('[data-ui="problem-notice"][data-kind="error"]');
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'center', inline: 'nearest' });
    });
  });
  const assignmentAdvanceProblem = $derived(
    assignmentProjectUnavailable && assignmentSelectedProject
      ? ({
          code: 'PROJECT_ASSIGNMENT_BLOCKED_STATUS',
          messageKey: 'problem.project.assignmentBlockedStatus',
          params: {
            projectName: String(assignmentSelectedProject.name),
            status: String(assignmentSelectedProject.status),
          },
          fieldErrors: {},
          remedies:
            data.user.role === 'owner_admin'
              ? [{ id: 'review_project_status', projectId: assignmentSelectedProjectId }]
              : [{ id: 'contact_project_owner' }],
          correlationId: '',
        } satisfies ProblemData)
      : undefined,
  );
  const assignmentRemedyProjectId = $derived.by(() => {
    if (assignmentEditForm?.actionName === 'updateAssignment') {
      const assignmentId = String(assignmentEditForm.values?.assignmentId ?? '');
      const record = (data.assignments ?? []).find(
        (assignment) => String(assignment.id) === assignmentId,
      );
      return String(record?.project_id ?? '');
    }
    return assignmentSelectedProjectId;
  });
  const assignmentRemedyWorkerId = $derived.by(() => {
    if (assignmentEditForm?.actionName === 'updateAssignment') {
      const assignmentId = String(assignmentEditForm.values?.assignmentId ?? '');
      const record = (data.assignments ?? []).find(
        (assignment) => String(assignment.id) === assignmentId,
      );
      return String(record?.worker_id ?? record?.user_id ?? '');
    }
    return assignmentFormValue(
      'workerId',
      projectWorkflowPage.url.searchParams.get('worker') ?? '',
    );
  });
  const assignmentRemedyLinks = $derived({
    correct_fields: {
      label: portalText(locale, 'problem.remedy.correctFields'),
    },
    review_project_status: {
      label: portalText(locale, 'problem.remedy.reviewProjectStatus'),
      href: assignmentSelectedProjectId
        ? `${base}/app/projects/${encodeURIComponent(assignmentSelectedProjectId)}`
        : undefined,
    },
    contact_project_owner: {
      label: portalText(locale, 'problem.remedy.contactOwner'),
    },
    review_assignments: {
      label: portalText(locale, 'problem.remedy.reviewAssignments'),
      href: assignmentWorkflowHref(projectWorkflowPage.url, 'updateAssignment', {
        project: assignmentRemedyProjectId || undefined,
        worker: assignmentRemedyWorkerId || undefined,
      }),
    },
    review_finance_rules: {
      label: translate('Open finance configuration'),
      href: assignmentRemedyProjectId
        ? `${base}/app/finance?view=commercial&project=${encodeURIComponent(assignmentRemedyProjectId)}`
        : undefined,
    },
    choose_available_worker: {
      label: portalText(locale, 'problem.remedy.chooseAvailableWorker'),
    },
    review_updated_record: {
      label: translate('Review updated record'),
      href: assignmentWorkflowHref(
        projectWorkflowPage.url,
        assignmentEditForm?.actionName === 'removeAssignment'
          ? 'removeAssignment'
          : 'updateAssignment',
      ),
    },
  });
  const invoiceDraftHref = $derived(
    canManageProjects ? `${base}/app/billing?assistantSurface=invoice-create&lang=${locale}` : null,
  );

  /**
   * Keep project lifecycle semantics in the existing route actions. The new
   * project surface only renders these already-authorized transitions; it does
   * not infer or calculate any commercial state.
   */
  const projectLifecycleActions = (row: Row): readonly ProjectLifecycleAction[] => {
    const status = String(row.status ?? '');
    if (status === 'active' || status === 'paused') {
      return [
        {
          label: translate('Begin close'),
          action: '?/transitionProject',
          fields: { status: 'closing' },
        },
      ];
    }
    if (status === 'closing') {
      return [
        {
          label: translate('Close project'),
          action: '?/transitionProject',
          fields: { status: 'closed' },
        },
      ];
    }
    if (status === 'closed') {
      return [
        {
          label: translate('Archive project'),
          action: '?/transitionProject',
          fields: { status: 'archived' },
          destructive: true,
        },
      ];
    }
    if (status === 'archived') {
      return [
        {
          label: translate('Restore project'),
          action: '?/transitionProject',
          fields: { status: 'restore' },
        },
      ];
    }
    return [];
  };
  function projectLifecycleAssignmentWarning(row: Row, status: 'closing' | 'closed'): ProblemData {
    const projectName = String(row.name ?? row.project_name ?? translate('Unnamed project'));
    return {
      code: 'WARNING_PROJECT_LIFECYCLE_ASSIGNMENTS',
      messageKey: 'problem.warning.projectLifecycleAssignments',
      message: `${projectName}: ${controlledValue('status', status)} prevents new assignments. Review the project and assignments before continuing.`,
      params: { projectName, status },
      fieldErrors: {},
      remedies: [{ id: 'review_project' }, { id: 'review_assignments' }],
      correlationId: '',
    };
  }
  const activeClients = $derived(
    (data.clients ?? []).filter((client) => String(client.status ?? 'active') !== 'archived'),
  );
  const href = (section: string) =>
    section === 'today' ? `${base}/app/` : `${base}/app/${section}`;
  const itemHref = (item: NavItem) =>
    financeProjectNavigationHref(item.href ?? href(item.section), {
      base,
      section: data.section,
      url: $page.url,
      projectId: availableProjects.some((project) => String(project.id) === data.selectedProjectId)
        ? data.selectedProjectId
        : undefined,
    });
  const activeDestination = $derived(
    activeNavItem([...navigation, ...secondaryNavigation, ...visibleAdmin, ...securityAdmin], {
      base,
      section: data.section,
      url: $page.url,
      role: data.user.role,
      itemHref,
    }),
  );
  const searchGroupKey = (row: Record<string, unknown>): SearchGroupKey => {
    switch (
      String(row.type ?? '')
        .trim()
        .toLowerCase()
    ) {
      case 'crew_member':
        return 'crew';
      case 'project':
      case 'projects':
        return 'projects';
      case 'invoice':
      case 'invoices':
        return 'invoices';
      case 'worker':
      case 'workers':
      case 'specialist':
      case 'specialists':
      case 'person':
      case 'people':
        return 'specialists';
      case 'client':
      case 'clients':
        return 'clients';
      default:
        return 'other';
    }
  };
  const searchGroupLabel = (key: SearchGroupKey): string => {
    switch (key) {
      case 'crew':
        return translate('Crew hours');
      case 'projects':
        return translate('Projects');
      case 'invoices':
        return translate('Invoices');
      case 'specialists':
        return translate('Specialists');
      case 'clients':
        return translate('Clients');
      default:
        return translate('Other records');
    }
  };
  const groupSearchRows = (rows: Row[]): SearchGroup[] => {
    const order: SearchGroupKey[] = ['crew', 'projects', 'invoices', 'specialists', 'clients', 'other'];
    const grouped = new SvelteMap<SearchGroupKey, Row[]>();
    for (const row of rows) {
      const key = searchGroupKey(row);
      const existing = grouped.get(key);
      if (existing) existing.push(row);
      else grouped.set(key, [row]);
    }
    return order
      .filter((key) => (grouped.get(key)?.length ?? 0) > 0)
      .map((key) => ({ key, label: searchGroupLabel(key), rows: grouped.get(key) ?? [] }));
  };
  const groupedSearchResults = $derived(groupSearchRows(data.searchResults ?? []));
  const searchHref = (row: Record<string, unknown>) => {
    const id = String(row.id ?? '');
    const type = String(row.type ?? '')
      .trim()
      .toLowerCase();
    // T29: a crew member found by the chief opens Crew hours on that project.
    if (type === 'crew_member')
      return `${base}/app/crew?project=${encodeURIComponent(String(row.projectId ?? ''))}`;
    if (type === 'project' || type === 'projects') return `${base}/app/projects/${id}`;
    if (type === 'client' || type === 'clients')
      return `${base}/app/projects?view=clients&focus=${encodeURIComponent(id)}`;
    if (type === 'invoice' || type === 'invoices') return `${base}/app/billing/invoices/${id}`;
    if (type === 'report' || type === 'reports') return `${base}/app/reports/${id}`;
    if (type === 'expense' || type === 'expenses') return `${base}/app/expenses/${id}`;
    if (['worker', 'workers', 'specialist', 'specialists', 'person', 'people'].includes(type))
      return data.user.role === 'worker'
        ? `${base}/app/planning`
        : `${base}/app/projects?view=team&person=${encodeURIComponent(id)}`;
    return `${base}/app/`;
  };
  // Browser review 2026-11-30: very long notes are shortened on lists (full text on the record).
  const shortText = (text: string, max = 120): string =>
    text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
  const isExpenseSearchRow = (row: Record<string, unknown>) => String(row.type ?? '').toLowerCase() === 'expense';
  // Browser review 2026-11-30: the server builds the detail with English words
  // ("C-0020-P-001 · Project", "· Invoice"); show each part in the page language.
  const searchDetail = (row: Record<string, unknown>): string =>
    String(row.detail ?? '')
      .split(' · ')
      .map((part) => (/^[A-Z][a-z /]+$/u.test(part.trim()) ? translate(part.trim()) : part))
      .join(' · ');
  const searchResultDescription = (row: Record<string, unknown>, groupLabel: string, fullId = false): string => {
    if (!isExpenseSearchRow(row)) return `${groupLabel} · ${searchDetail(row)}`;
    const id = String(row.id ?? '');
    const projectNumber = String(row.projectNumber ?? '').trim();
    const date = String(row.spentOn ?? '').trim();
    const rawStatus = String(row.approvalState ?? '').trim();
    const status =
      rawStatus === 'void' ? translate('Withdrawn') : controlledValue('status', rawStatus);
    return [
      groupLabel,
      projectNumber ? `${projectNumber} · ${translate('Expenses')}` : String(row.detail ?? ''),
      date,
      status,
      id ? `ID ${fullId ? id : id.slice(-8)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  };
  const expenseSearchAccessibleLabel = (row: Row, groupLabel: string): string | undefined =>
    isExpenseSearchRow(row)
      ? `${String(row.label ?? translate('Record'))} · ${searchResultDescription(row, groupLabel, true)}`
      : undefined;
  // Records the server already scoped to this account, offered by the one search.
  const toPaletteRecord = (row: Record<string, unknown>, index: number) => {
    const group = searchGroupLabel(searchGroupKey(row));
    return {
      id: `${String(row.type ?? '')}:${String(row.id ?? index)}`,
      label:
        row.type === 'worker' || row.type === 'crew_member'
          ? personDisplayName(row.label) || String(row.detail ?? '')
          : isExpenseSearchRow(row) &&
              (String(row.label ?? '') === String(row.category ?? '') ||
                !shownExpenseDescription(row.label, row.category))
            ? controlledValue('expenseCategory', row.category)
            : shortText(String(row.label ?? translate('Record'))),
      detail: isExpenseSearchRow(row)
        ? searchResultDescription(row, group).replace(`${group} · `, '')
        : row.type === 'worker' || row.type === 'crew_member'
          ? String(row.detail ?? '')
          : searchDetail(row),
      group,
      href: searchHref(row),
    };
  };
  const paletteRecords = $derived((data.searchSuggestions ?? []).map(toPaletteRecord));
  // Supplier workforce: their own projects only, opening the Time screen.
  const restrictedPaletteRecords = $derived(
    (
      ((data as { restrictedProjectSuggestions?: Array<{ id: string; number: string; name: string }> })
        .restrictedProjectSuggestions ?? [])
    ).map((project) => ({
      id: `project:${project.id}`,
      label: project.name,
      detail: project.number,
      group: translate('Projects'),
      href: `${base}/app/time?project=${encodeURIComponent(project.id)}`,
    })),
  );
  const navigationBadges = $derived({
    approvals: Number(($page.data as { approvalPendingCount?: number }).approvalPendingCount ?? 0),
    notifications: Number(
      ($page.data as { unreadNotificationCount?: number }).unreadNotificationCount ?? 0,
    ),
  });
  const printableSection = $derived(['reports', 'finance'].includes(data.section));
  // "Include archived" is a list filter: only on list sections, only for review
  // roles, and only when something is archived (or the filter is already on).
  // The Clients view counts archived clients; every other list counts archived projects.
  const archivedFilterCount = $derived(
    data.section === 'projects' && projectDirectoryView === 'clients' && data.clientDirectory
      ? Number(data.clientDirectory.archivedClients ?? 0)
      : Number(data.archivedProjectCount ?? 0),
  );
  const showArchivedFilter = $derived(
    [
      'time',
      'expenses',
      'reports',
      'planning',
      'approvals',
      'projects',
      'documents',
      'finance',
      'billing',
    ].includes(data.section) &&
      ['owner_admin', 'project_manager', 'finance_admin', 'auditor_read_only'].includes(
        String(data.user.role),
      ) &&
      !data.user.workforceProfile &&
      (archivedFilterCount > 0 || $page.url.searchParams.get('includeArchived') === '1'),
  );
  const quietRecordEdit = $derived(
    form?.success === true &&
      ['action.expense.draftSaved', 'action.time.draftUpdated', 'action.time.hoursDeleted',
       'action.time.removedOrVoided', 'action.time.savedAndApproved'].includes(
        String((form as ActionResultWithMessageKey | undefined)?.messageKey),
      ),
  );
  const toastItems = $derived.by(() => {
    const items: ToastItem[] = [];
    const add = (
      id: string,
      message: string,
      variant: ToastItem['variant'],
      title: string,
    ): void => {
      if (!message || dismissedToastIds.includes(id)) return;
      items.push({ id, message, variant, title, closeLabel: translate('Dismiss notification') });
    };

    if (
      actionFeedback &&
      !quietRecordEdit &&
      (form as { code?: string } | undefined)?.code !== 'AUTH_SESSION_EXPIRED'
    ) {
      add(
        `action:${String((form as ActionResultWithMessageKey | undefined)?.messageKey ?? actionFeedback)}`,
        actionFeedback,
        form?.success ? 'success' : 'danger',
        form?.success ? translate('Success') : translate('Error'),
      );
    }
    if (securityMessage) {
      add(
        `security:${securityMessage}`,
        translate(securityMessage),
        securitySucceeded ? 'success' : 'danger',
        securitySucceeded ? translate('Success') : translate('Error'),
      );
    }
    if (syncMessage) {
      const succeeded =
        syncMessage === 'Offline drafts synced.' ||
        syncMessage === 'Offline — saved on this device';
      add(
        `sync:${syncMessage}`,
        translate(syncMessage),
        succeeded ? 'success' : 'danger',
        succeeded ? translate('Success') : translate('Error'),
      );
    }
    return items;
  });

  function dismissToast(id: string): void {
    if (!dismissedToastIds.includes(id)) dismissedToastIds = [...dismissedToastIds, id];
  }

  const offlineController = createOfflineController(base, {
    setOnline: (value) => (online = value),
    setQueue: (value) => (queue = value),
    setSyncMessage: (value) => (syncMessage = value),
    setAssignmentCacheMessage: (value) => (assignmentCacheMessage = value),
    getSyncMessage: () => syncMessage,
    setConflictItems: (value) => (conflictItems = value),
    setOfflineProjects: (value) => (offlineProjects = value),
  });

  function applyWorkerStatementArtifacts(value: unknown): void {
    if (!Array.isArray(value)) return;
    workerStatementArtifacts = value.filter((artifact): artifact is WorkerStatementArtifact => {
      if (!artifact || typeof artifact !== 'object') return false;
      const candidate = artifact as Record<string, unknown>;
      return (
        typeof candidate.artifactId === 'string' &&
        (candidate.format === 'pdf' || candidate.format === 'csv') &&
        (candidate.locale === 'en' || candidate.locale === 'es' || candidate.locale === 'pt') &&
        (candidate.status === 'queued' ||
          candidate.status === 'running' ||
          candidate.status === 'ready' ||
          candidate.status === 'failed')
      );
    });
  }

  function workerStatementArtifact(format: WorkerStatementFormat): WorkerStatementArtifact | null {
    return (
      workerStatementArtifacts.find(
        (artifact) => artifact.format === format && artifact.locale === locale,
      ) ?? null
    );
  }

  function canRetryWorkerStatement(artifact: WorkerStatementArtifact | null | undefined): boolean {
    return (
      artifact?.status === 'failed' &&
      artifact.retryable === true &&
      typeof artifact.currentAttemptNumber === 'number' &&
      typeof artifact.maxAttempts === 'number' &&
      artifact.currentAttemptNumber < artifact.maxAttempts
    );
  }

  function workerStatementStorageKey(request?: WorkerStatementRequest): string {
    return `worker-statement-request:${data.user.id}:${request?.periodStart ?? data.periodStart}:${request?.periodEnd ?? data.periodEnd}:${request?.locale ?? locale}`;
  }

  function savePendingWorkerStatementRequest(request: WorkerStatementRequest | null): void {
    const prior = pendingWorkerStatementRequest;
    pendingWorkerStatementRequest = request;
    workerStatementRequestChecked = false;
    try {
      if (request)
        sessionStorage.setItem(workerStatementStorageKey(request), JSON.stringify(request));
      else sessionStorage.removeItem(workerStatementStorageKey(prior ?? undefined));
    } catch {
      // The in-memory request identity still prevents a duplicate in this page session.
    }
  }

  function restorePendingWorkerStatementRequest(): void {
    try {
      const stored = sessionStorage.getItem(workerStatementStorageKey());
      if (!stored) return;
      const value = JSON.parse(stored) as Partial<WorkerStatementRequest>;
      if (
        value.periodStart === data.periodStart &&
        value.periodEnd === data.periodEnd &&
        value.locale === locale &&
        typeof value.requestKey === 'string' &&
        typeof value.requestIssuedAt === 'string' &&
        typeof value.refresh === 'boolean'
      )
        pendingWorkerStatementRequest = value as WorkerStatementRequest;
    } catch {
      // Corrupt storage cannot supply a trustworthy replay identity.
    }
  }

  function statementProblem(
    code: string,
    messageKey: `problem.workerStatement.${string}`,
    message: string,
    remedies: ProblemData['remedies'] = [{ id: 'check_statement_status' }],
  ): ProblemData {
    return {
      code,
      messageKey,
      message,
      params: {},
      fieldErrors: {},
      remedies,
      correlationId: crypto.randomUUID(),
    };
  }

  function responseStatementProblem(payload: unknown): ProblemData {
    if (payload && typeof payload === 'object') {
      const value = payload as Partial<ProblemData>;
      if (
        typeof value.code === 'string' &&
        typeof value.messageKey === 'string' &&
        value.messageKey.startsWith('problem.workerStatement.') &&
        typeof value.correlationId === 'string'
      )
        return {
          code: value.code,
          messageKey: value.messageKey as `problem.workerStatement.${string}`,
          message: typeof value.message === 'string' ? value.message : undefined,
          params: value.params ?? {},
          fieldErrors: value.fieldErrors ?? {},
          remedies: Array.isArray(value.remedies) ? value.remedies : [],
          correlationId: value.correlationId,
        };
    }
    return statementProblem(
      'WORKER_STATEMENT_UNEXPECTED',
      'problem.workerStatement.networkUncertain',
      'We could not confirm whether the statement request completed. Check the statement status before requesting again.',
    );
  }

  function failedWorkerStatementProblem(artifact: WorkerStatementArtifact): ProblemData {
    const remedy = canRetryWorkerStatement(artifact)
      ? [{ id: 'retry_statement' }]
      : [{ id: 'contact_finance_owner' }];
    if (artifact.errorCode === 'ARTIFACT_INTEGRITY_FAILED')
      return statementProblem(
        'WORKER_STATEMENT_INTEGRITY_FAILED',
        'problem.workerStatement.integrityFailed',
        'This statement file did not pass its integrity check. Request help from the owner or finance team.',
        remedy,
      );
    if (artifact.errorCode === 'WORKER_STATEMENT_RENDER_FAILED')
      return statementProblem(
        'WORKER_STATEMENT_RENDER_FAILED',
        'problem.workerStatement.renderFailed',
        'The statement could not be rendered. Retry this artifact if Retry is offered; otherwise contact the owner or finance team.',
        remedy,
      );
    if (artifact.errorCode === 'FINALIZATION_INTERRUPTED' || artifact.errorCode === 'LEASE_EXPIRED')
      return statementProblem(
        'WORKER_STATEMENT_PROCESSING_INTERRUPTED',
        'problem.workerStatement.processingInterrupted',
        'Statement processing stopped before completion. Retry this artifact if Retry is offered; otherwise contact the owner or finance team.',
        remedy,
      );
    return statementProblem(
      'WORKER_STATEMENT_ARTIFACT_FAILED',
      'problem.workerStatement.artifactFailed',
      'This statement could not be prepared. Review its status and retry if offered.',
      remedy,
    );
  }

  function refreshedWorkerStatementDownloadProblem(
    artifactId: string,
    current: WorkerStatementArtifact | null,
  ): ProblemData {
    if (current?.artifactId !== artifactId)
      return statementProblem(
        'WORKER_STATEMENT_NOT_FOUND',
        'problem.workerStatement.notFound',
        'This worker statement is unavailable. Open My Pay to review your statements.',
        [{ id: 'review_my_pay' }],
      );
    if (current.status === 'failed') return failedWorkerStatementProblem(current);
    return statementProblem(
      'WORKER_STATEMENT_ARTIFACT_PENDING',
      'problem.workerStatement.artifactPending',
      'This statement is still being prepared. Check its status again shortly.',
    );
  }

  async function showWorkerStatementProblem(
    problem: ProblemData,
    source: 'action' | 'download' = 'action',
  ): Promise<void> {
    workerStatementProblem = problem;
    workerStatementDownloadFailure = source === 'download';
    const noticeId = problem.correlationId;
    workerStatementNoticeId = noticeId;
    await tick();
    if (workerStatementNoticeId !== noticeId) return;
    const notice = document.querySelector<HTMLElement>(
      '.pay-export-actions [data-ui="problem-notice"]',
    );
    if (!notice) return;
    notice.focus({ preventScroll: true });
    // After a reload, the browser may restore the old scroll position after Svelte focuses the
    // notice. Wait for that paint, then move only if the focused explanation is offscreen.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (workerStatementNoticeId !== noticeId || document.activeElement !== notice) return;
        const bounds = notice.getBoundingClientRect();
        const mobileNav = document.querySelector<HTMLElement>('.bottom-nav');
        const bottom =
          mobileNav && getComputedStyle(mobileNav).position === 'fixed'
            ? mobileNav.getBoundingClientRect().top - 16
            : window.innerHeight - 16;
        const header = document.querySelector<HTMLElement>('.portal-layout > header');
        const top =
          header && ['fixed', 'sticky'].includes(getComputedStyle(header).position)
            ? header.getBoundingClientRect().bottom + 16
            : 16;
        const delta =
          bounds.height > bottom - top || bounds.top < top
            ? bounds.top - top
            : bounds.bottom > bottom
              ? bounds.bottom - bottom
              : 0;
        if (delta) window.scrollBy({ top: delta, behavior: 'instant' });
      }),
    );
  }

  function cancelWorkerStatementDownload(): void {
    workerStatementDownloadController?.abort();
    workerStatementDownloadController = null;
    workerStatementDownloadBusy = false;
  }

  beforeNavigate(() => cancelWorkerStatementDownload());
  onMount(() => () => cancelWorkerStatementDownload());

  async function downloadWorkerStatement(
    event: MouseEvent,
    artifact: WorkerStatementArtifact,
  ): Promise<void> {
    event.preventDefault();
    if (workerStatementDownloadBusy || artifact.status !== 'ready') return;
    const controller = new AbortController();
    workerStatementDownloadController = controller;
    workerStatementDownloadBusy = true;
    workerStatementDownloadFailedFormat = null;
    workerStatementDownloadFailedArtifactId = null;
    workerStatementProblem = null;
    try {
      const response = await fetch(
        `${base}/app/api/worker-statement/artifacts/${encodeURIComponent(artifact.artifactId)}/download`,
        {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { accept: 'application/pdf, text/csv, application/json' },
          signal: controller.signal,
        },
      );
      if (controller.signal.aborted) return;
      const reference = response.headers.get('x-correlation-id') ?? '';
      if (response.redirected) {
        const destination = new URL(response.url);
        workerStatementDownloadFailedFormat = artifact.format;
        await showWorkerStatementProblem(
          workerStatementDownloadFallback(
            destination.origin === location.origin && destination.pathname.endsWith('/app/login')
              ? 'signIn'
              : 'invalid',
            reference,
          ),
          'download',
        );
        return;
      }
      if (!response.ok) {
        const payload = response.headers
          .get('content-type')
          ?.toLowerCase()
          .includes('application/json')
          ? await response.json().catch(() => null)
          : null;
        if (controller.signal.aborted) return;
        const problem =
          workerStatementDownloadProblem(payload, reference) ??
          workerStatementDownloadFallback(
            response.status === 401 ? 'signIn' : 'invalid',
            reference,
          );
        if (response.status === 409) {
          workerStatementStatusUnknownIds = [
            ...new Set([...workerStatementStatusUnknownIds, artifact.artifactId]),
          ];
          const refreshed = await loadWorkerStatementArtifacts({
            quiet: true,
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          const current = workerStatementArtifact(artifact.format);
          workerStatementDownloadFailedFormat = artifact.format;
          workerStatementDownloadFailedArtifactId = artifact.artifactId;
          if (
            !refreshed.ok ||
            (current?.artifactId === artifact.artifactId && current.status === 'ready')
          ) {
            await showWorkerStatementProblem(
              workerStatementDownloadFallback('statusUnknown', reference),
              'download',
            );
            return;
          }
          await showWorkerStatementProblem(
            refreshedWorkerStatementDownloadProblem(artifact.artifactId, current),
            'download',
          );
          return;
        }
        if (controller.signal.aborted) return;
        workerStatementDownloadFailedFormat = artifact.format;
        workerStatementDownloadFailedArtifactId = artifact.artifactId;
        await showWorkerStatementProblem(problem, 'download');
        return;
      }
      const verified = await verifiedWorkerStatementFile(response, artifact.format);
      if (controller.signal.aborted) return;
      if (!verified) {
        workerStatementDownloadFailedFormat = artifact.format;
        workerStatementDownloadFailedArtifactId = artifact.artifactId;
        await showWorkerStatementProblem(
          workerStatementDownloadFallback('invalid', reference),
          'download',
        );
        return;
      }
      const objectUrl = URL.createObjectURL(verified.file);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = verified.filename;
      link.hidden = true;
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      }
    } catch {
      if (controller.signal.aborted) return;
      workerStatementDownloadFailedFormat = artifact.format;
      workerStatementDownloadFailedArtifactId = artifact.artifactId;
      await showWorkerStatementProblem(workerStatementDownloadFallback('network'), 'download');
    } finally {
      if (workerStatementDownloadController === controller) {
        workerStatementDownloadController = null;
        workerStatementDownloadBusy = false;
      }
    }
  }

  async function checkWorkerStatementDownloadStatus(): Promise<void> {
    const artifactId = workerStatementDownloadFailedArtifactId;
    const format = workerStatementDownloadFailedFormat;
    if (!artifactId || !format || workerStatementDownloadBusy) return;
    const controller = new AbortController();
    workerStatementDownloadController = controller;
    workerStatementDownloadBusy = true;
    try {
      const result = await loadWorkerStatementArtifacts({ quiet: true, signal: controller.signal });
      if (controller.signal.aborted) return;
      const current = workerStatementArtifact(format);
      if (!result.ok || (current?.artifactId === artifactId && current.status === 'ready')) {
        await showWorkerStatementProblem(
          workerStatementDownloadFallback('statusUnknown'),
          'download',
        );
      } else {
        await showWorkerStatementProblem(
          refreshedWorkerStatementDownloadProblem(artifactId, current),
          'download',
        );
      }
    } finally {
      if (workerStatementDownloadController === controller) {
        workerStatementDownloadController = null;
        workerStatementDownloadBusy = false;
      }
    }
  }

  async function loadWorkerStatementArtifacts(
    options: { quiet?: boolean; signal?: AbortSignal } = {},
  ): Promise<{ ok: boolean; pending: boolean }> {
    const query = new URLSearchParams({
      periodStart: data.periodStart ?? '',
      periodEnd: data.periodEnd ?? '',
      locale,
    });
    try {
      const response = await fetch(`${base}/app/api/worker-statement?${query.toString()}`, {
        headers: { accept: 'application/json' },
        signal: options.signal,
      });
      if (options.signal?.aborted) return { ok: false, pending: false };
      const payload = (await response.json().catch(() => ({}))) as { artifacts?: unknown };
      if (options.signal?.aborted) return { ok: false, pending: false };
      if (!response.ok || !Array.isArray(payload.artifacts)) {
        if (!options.quiet) await showWorkerStatementProblem(responseStatementProblem(payload));
        return { ok: false, pending: false };
      }
      applyWorkerStatementArtifacts(payload.artifacts);
      workerStatementStatusUnknownIds = workerStatementStatusUnknownIds.filter((id) =>
        workerStatementArtifacts.some(
          (artifact) => artifact.artifactId === id && artifact.status === 'ready',
        ),
      );
      const pending = workerStatementArtifacts.some(
        (artifact) => artifact.status === 'queued' || artifact.status === 'running',
      );
      const failed = (['pdf', 'csv'] as WorkerStatementFormat[])
        .map((format) => workerStatementArtifact(format))
        .find((artifact) => artifact?.status === 'failed');
      if (
        !options.quiet &&
        failed &&
        workerStatementProblem?.code !== failedWorkerStatementProblem(failed).code
      )
        await showWorkerStatementProblem(failedWorkerStatementProblem(failed));
      else if (!options.quiet && !failed) workerStatementProblem = null;
      return { ok: true, pending };
    } catch {
      if (!options.quiet)
        await showWorkerStatementProblem(
          statementProblem(
            'WORKER_STATEMENT_NETWORK_UNCERTAIN',
            'problem.workerStatement.networkUncertain',
            'We could not confirm whether the statement request completed. Check the statement status before requesting again.',
          ),
        );
      return { ok: false, pending: false };
    }
  }

  async function pollWorkerStatementArtifacts(): Promise<void> {
    if (workerStatementPolling) return;
    workerStatementPolling = true;
    try {
      for (let attempt = 0; attempt < 30; attempt += 1) {
        const status = await loadWorkerStatementArtifacts();
        if (!status.ok || !status.pending) return;
        await new Promise((resolve) => setTimeout(resolve, 2_000));
      }
      if (
        workerStatementArtifacts.some(
          (artifact) => artifact.status === 'queued' || artifact.status === 'running',
        )
      )
        await showWorkerStatementProblem(
          statementProblem(
            'WORKER_STATEMENT_ARTIFACT_PENDING',
            'problem.workerStatement.artifactPending',
            'This statement is still being prepared. Check its status again shortly.',
          ),
        );
    } finally {
      workerStatementPolling = false;
    }
  }

  async function checkPendingWorkerStatementRequest(): Promise<boolean> {
    const pending = pendingWorkerStatementRequest;
    if (!pending) return true;
    const query = new URLSearchParams({
      periodStart: pending.periodStart,
      periodEnd: pending.periodEnd,
      locale: pending.locale,
      requestKey: pending.requestKey,
    });
    try {
      const response = await fetch(`${base}/app/api/worker-statement?${query.toString()}`, {
        headers: { accept: 'application/json' },
      });
      const payload = (await response.json().catch(() => ({}))) as { artifacts?: unknown };
      if (!response.ok) {
        await showWorkerStatementProblem(responseStatementProblem(payload));
        return false;
      }
      if (Array.isArray(payload.artifacts) && payload.artifacts.length === 2) {
        applyWorkerStatementArtifacts(payload.artifacts);
        savePendingWorkerStatementRequest(null);
        workerStatementProblem = null;
        if (
          workerStatementArtifacts.some(
            (artifact) => artifact.status === 'queued' || artifact.status === 'running',
          )
        )
          void pollWorkerStatementArtifacts();
        return true;
      }
      // The first POST may still be running. Only a replay with this exact request identity is
      // safe; a fresh Generate action remains hidden until two persisted artifacts are found.
      workerStatementRequestChecked = true;
    } catch {
      workerStatementRequestChecked = false;
    }
    await showWorkerStatementProblem(
      statementProblem(
        'WORKER_STATEMENT_NETWORK_UNCERTAIN',
        'problem.workerStatement.networkUncertain',
        'We could not confirm whether the statement request completed. Check the statement status before requesting again.',
      ),
    );
    return false;
  }

  async function requestWorkerStatement(): Promise<void> {
    if (workerStatementBusy || workerStatementPolling || pendingWorkerStatementRequest) return;
    const request: WorkerStatementRequest = {
      periodStart: data.periodStart ?? '',
      periodEnd: data.periodEnd ?? '',
      locale,
      refresh: workerStatementArtifacts.length > 0,
      requestKey: crypto.randomUUID(),
      requestIssuedAt: new Date().toISOString(),
    };
    savePendingWorkerStatementRequest(request);
    await sendWorkerStatementRequest(request);
  }

  async function sendWorkerStatementRequest(request: WorkerStatementRequest): Promise<void> {
    if (workerStatementBusy || workerStatementPolling) return;
    workerStatementBusy = true;
    workerStatementProblem = null;
    try {
      const response = await fetch(`${base}/app/api/worker-statement`, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify(request),
      });
      const payload = (await response.json().catch(() => ({}))) as { artifacts?: unknown };
      if (!response.ok) {
        const problem = responseStatementProblem(payload);
        if (response.status >= 500 || response.status === 409)
          await checkPendingWorkerStatementRequest();
        else savePendingWorkerStatementRequest(null);
        if (pendingWorkerStatementRequest || (response.status < 500 && response.status !== 409))
          await showWorkerStatementProblem(problem);
        return;
      }
      savePendingWorkerStatementRequest(null);
      applyWorkerStatementArtifacts(payload.artifacts);
      if (
        workerStatementArtifacts.some(
          (artifact) => artifact.status === 'queued' || artifact.status === 'running',
        )
      )
        void pollWorkerStatementArtifacts();
    } catch {
      // A lost POST response may already have committed. Look up this request key first; any
      // user-initiated replay uses the same key, refresh choice, period, locale, and issued time.
      await checkPendingWorkerStatementRequest();
    } finally {
      workerStatementBusy = false;
    }
  }

  async function retrySameWorkerStatementRequest(): Promise<void> {
    const pending = pendingWorkerStatementRequest;
    if (!pending || !workerStatementRequestChecked || workerStatementBusy) return;
    const resolved = await checkPendingWorkerStatementRequest();
    if (
      resolved ||
      pendingWorkerStatementRequest?.requestKey !== pending.requestKey ||
      !workerStatementRequestChecked
    )
      return;
    await sendWorkerStatementRequest(pending);
  }

  async function retryWorkerStatement(artifact: WorkerStatementArtifact): Promise<void> {
    if (workerStatementBusy || !canRetryWorkerStatement(artifact)) return;
    workerStatementBusy = true;
    workerStatementProblem = null;
    try {
      // Re-read before mutation: another session may already have retried or completed it.
      const statusResponse = await fetch(
        `${base}/app/api/worker-statement/artifacts/${encodeURIComponent(artifact.artifactId)}`,
        { headers: { accept: 'application/json' } },
      );
      const statusPayload = (await statusResponse.json().catch(() => ({}))) as {
        artifact?: WorkerStatementArtifact;
      };
      if (!statusResponse.ok) {
        await showWorkerStatementProblem(responseStatementProblem(statusPayload));
        return;
      }
      if (
        statusPayload.artifact?.status !== 'failed' ||
        !canRetryWorkerStatement(statusPayload.artifact)
      ) {
        await loadWorkerStatementArtifacts();
        await showWorkerStatementProblem(
          statementProblem(
            'WORKER_STATEMENT_RETRY_CHANGED',
            'problem.workerStatement.retryChanged',
            'This statement changed while retrying. Review its current status before trying again.',
          ),
        );
        return;
      }
      const response = await fetch(
        `${base}/app/api/worker-statement/artifacts/${encodeURIComponent(artifact.artifactId)}/retry`,
        { method: 'POST', headers: { accept: 'application/json' } },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        artifact?: WorkerStatementArtifact;
      };
      if (!response.ok) {
        const problem = responseStatementProblem(payload);
        if (response.status >= 500 || response.status === 409) await loadWorkerStatementArtifacts();
        await showWorkerStatementProblem(problem);
        return;
      }
      await loadWorkerStatementArtifacts();
      void pollWorkerStatementArtifacts();
    } catch {
      await loadWorkerStatementArtifacts();
      await showWorkerStatementProblem(
        statementProblem(
          'WORKER_STATEMENT_NETWORK_UNCERTAIN',
          'problem.workerStatement.networkUncertain',
          'We could not confirm whether the statement request completed. Check the statement status before requesting again.',
        ),
      );
    } finally {
      workerStatementBusy = false;
    }
  }

  onMount(() => {
    const scrollOperations = [
      'createPlanning',
      'updatePlanning',
      'cancelPlanning',
      'createSkill',
      'updateSkill',
      'deleteSkill',
      'setWorkerSkill',
      'deleteWorkerSkill',
    ];
    if (!planningFailure && !skillFailure) {
      for (const operation of scrollOperations) {
        try {
          sessionStorage.removeItem(workforceScrollKey(operation));
        } catch {
          break;
        }
      }
    }
    const markScrollIntent = () => {
      workforceScrollIntent = true;
    };
    const markFocusIntent = () => {
      workforceFocusIntent = true;
    };
    const markKeyScrollIntent = (event: KeyboardEvent) => {
      markFocusIntent();
      if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(event.key))
        markScrollIntent();
    };
    const captureSubmit = (event: Event) => {
      const formElement = event.target;
      if (!(formElement instanceof HTMLFormElement)) return;
      if (!scrollOperations.includes(formElement.dataset.workforceOperation ?? '')) return;
      workforceFocusIntent = false;
      workforceScrollIntent = false;
      pendingWorkforceForm = formElement;
      pendingWorkforceSource = 'submit';
      rememberWorkforceScroll(formElement);
    };
    const captureFormData = (event: Event) => {
      const formElement = event.target;
      if (!(formElement instanceof HTMLFormElement)) return;
      if (!scrollOperations.includes(formElement.dataset.workforceOperation ?? '')) return;
      if (pendingWorkforceForm === formElement && pendingWorkforceSource === 'submit') return;
      workforceFocusIntent = false;
      workforceScrollIntent = false;
      pendingWorkforceForm = formElement;
      pendingWorkforceSource = 'formdata';
      rememberWorkforceScroll(formElement);
    };
    const capturePageHide = () => {
      if (!pendingWorkforceForm) return;
      try {
        if (
          !sessionStorage.getItem(
            workforceScrollKey(pendingWorkforceForm.dataset.workforceOperation ?? ''),
          )
        )
          rememberWorkforceScroll(pendingWorkforceForm);
      } catch {
        // The pre-navigation snapshot already failed to persist.
      }
    };
    document.addEventListener('submit', captureSubmit, true);
    document.addEventListener('formdata', captureFormData, true);
    window.addEventListener('pagehide', capturePageHide);
    window.addEventListener('wheel', markScrollIntent, { passive: true });
    window.addEventListener('touchmove', markScrollIntent, { passive: true });
    window.addEventListener('pointerdown', markFocusIntent, true);
    window.addEventListener('keydown', markKeyScrollIntent, true);
    const queryLocale = new URLSearchParams(location.search).get('lang');
    locale = resolveStandaloneLocale(queryLocale, data.locale);
    persistStandaloneLocale(locale);
    document.documentElement.lang = documentLanguage(locale);
    if (data.section === 'projects') {
      const requested = new URLSearchParams(location.search).get('action');
      if (
        requested &&
        [
          'new-client',
          'update-client',
          'new-project',
          'update-assignment',
          'remove-assignment',
        ].includes(requested)
      ) {
        void focusProjectDestination(`[data-project-workflow="${requested}"]`);
      }
    }
    if (
      data.section === 'planning' &&
      location.hash === '#planning-create-form' &&
      planningFailure?.operation !== 'createPlanning'
    ) {
      void tick().then(() => {
        planningForm?.scrollIntoView({ block: 'start' });
        planningForm?.querySelector<HTMLInputElement>('input[name="startsAt"]')?.focus({
          preventScroll: true,
        });
      });
    }
    if (data.section === 'planning' && location.hash === '#planning-day-agenda') {
      void tick().then(() => {
        const agenda = document.getElementById('planning-day-agenda');
        agenda?.scrollIntoView({ block: 'start' });
        agenda?.focus({ preventScroll: true });
      });
    }
    if (location.hash === '#new-project') {
      const newProjectDetails = document.getElementById('new-project');
      if (newProjectDetails instanceof HTMLDetailsElement) newProjectDetails.open = true;
    }
    if (data.offlineEnabled !== false) {
      configureOfflineIdentity(data.user.id);
      stopOfflineController = offlineController.start();
    }
    if (data.section === 'pay' && data.pay) {
      restorePendingWorkerStatementRequest();
      void loadWorkerStatementArtifacts().then((status) => {
        if (status.pending) void pollWorkerStatementArtifacts();
        if (pendingWorkerStatementRequest) void checkPendingWorkerStatementRequest();
      });
    }
    // Only ask the passkey endpoint for a real authenticated Better Auth
    // session; otherwise its expected 401 would surface as a browser error.
    if (navigator.onLine)
      void authClient
        .getSession()
        .then((result) => {
          if (result.data?.user) void refreshPasskeys();
        })
        .catch(() => undefined);
    return () => {
      document.removeEventListener('submit', captureSubmit, true);
      document.removeEventListener('formdata', captureFormData, true);
      window.removeEventListener('pagehide', capturePageHide);
      window.removeEventListener('wheel', markScrollIntent);
      window.removeEventListener('touchmove', markScrollIntent);
      window.removeEventListener('pointerdown', markFocusIntent, true);
      window.removeEventListener('keydown', markKeyScrollIntent, true);
      stopOfflineController?.();
      stopOfflineController = null;
    };
  });
  $effect(() => {
    const projects = data.projects;
    if (
      data.user.id &&
      data.offlineEnabled !== false &&
      Array.isArray(projects) &&
      untrack(() => online)
    )
      void offlineController.cacheAssignments(projects, {
        authoritativeWorkerAccess: data.user.role === 'worker',
      });
  });
  $effect(() => {
    locale;
    if (typeof document !== 'undefined') {
      document.documentElement.lang = documentLanguage(locale);
    }
    queueMicrotask(() => {
      if (typeof document !== 'undefined') translatePortalDom(document.body, locale);
    });
  });
  async function logout() {
    persistStandaloneLocale(locale);
    // Stop background sync/listeners before revoking this browser's offline
    // identity. This prevents a queued request from racing with sign-out.
    stopOfflineController?.();
    stopOfflineController = null;
    await offlineController.forgetIdentity(data.user.id);
    try {
      await fetch(`${base}/app/api/auth/sign-out`, { method: 'POST' });
    } catch {
      // Navigation to login still revokes the local session when the network
      // is unavailable; no private offline state remains usable.
    }
    location.assign(`${base}/app/login`);
  }

  function changeLocale(event: Event): void {
    const selected = normalizePortalLocale((event.currentTarget as HTMLSelectElement).value);
    locale = selected;
    persistStandaloneLocale(selected);
    const url = new URL(location.href);
    url.searchParams.set('lang', selected);
    replaceState(url, {});
  }

  async function discardConflict(mutationId: string) {
    await offlineController.discardConflict(mutationId);
  }

  function offlineReviewHref(entityType: string): string {
    const section =
      entityType === 'time' ? 'time' : entityType === 'expense' ? 'expenses' : 'reports';
    return `${base}/app/${section}?lang=${locale}`;
  }
  async function refreshPasskeys(): Promise<void> {
    if (!navigator.onLine) return;
    try {
      const result = await authClient.passkey.listUserPasskeys();
      if (result.data) {
        passkeys = result.data;
        passkeysLoaded = true;
      }
    } catch {
      // This background read can race with a network transition. Keep the
      // last known list and refresh it when the account page is opened online.
    }
  }

  async function registerPasskey(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    securityMessage = '';
    securitySucceeded = false;
    try {
      const result = await authClient.passkey.addPasskey({
        name: passkeyName.trim() || 'J&A Portal device',
      });
      if (result.error) throw new Error('Passkey registration incomplete');
      passkeyName = '';
      securitySucceeded = true;
      securityMessage = 'Passkey registered for this account.';
      await refreshPasskeys();
    } catch {
      securityMessage = 'Passkey registration was not completed.';
      requestRecoveryMessage(
        translate(securityMessage),
        event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined,
      );
    }
  }

  async function revokePasskey(id: string): Promise<void> {
    securitySucceeded = false;
    try {
      const result = await authClient.passkey.deletePasskey({ id });
      if (result.error) throw new Error('Passkey revocation incomplete');
      securitySucceeded = true;
      securityMessage = 'Passkey revoked.';
      await refreshPasskeys();
    } catch {
      securityMessage = 'Passkey could not be revoked.';
      requestRecoveryMessage(translate(securityMessage));
    }
  }

  async function showMfaProblem(problem: ProblemData): Promise<void> {
    mfaProblem = problem;
    await tick();
    const notice = document.querySelector<HTMLElement>(
      '[data-profile-mfa-problem] [data-ui="problem-notice"]',
    );
    notice?.focus({ preventScroll: true });
    // Keep the focused explanation clear of the fixed mobile navigation and toasts.
    notice?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }

  function reviewCurrentMfaStatus(event: MouseEvent): void {
    event.preventDefault();
    window.location.reload();
  }

  // T82: the shared secret from the otpauth link, in groups of four for typing.
  const mfaSetupKey = $derived.by(() => {
    try {
      const secret = new URL(mfaSetupUri).searchParams.get('secret') ?? '';
      return secret.replace(/(.{4})/gu, '$1 ').trim();
    } catch {
      return '';
    }
  });
  const mfaKeyCopy = $derived(
    (
      {
        es: { key: 'Clave para tu app de autenticación:', copy: 'Copiar clave', link: 'Ver enlace completo', cancel: 'Cancelar configuración' },
        pt: { key: 'Chave para o seu app autenticador:', copy: 'Copiar chave', link: 'Ver link completo', cancel: 'Cancelar configuração' },
      } as Record<string, { key: string; copy: string; link: string; cancel: string }>
    )[String(locale).slice(0, 2)] ?? {
      key: 'Key for your authenticator app:',
      copy: 'Copy key',
      link: 'Show the full link',
      cancel: 'Cancel setup',
    },
  );
  function cancelMfaSetup(): void {
    mfaSetupUri = '';
    mfaBackupCodes = [];
    mfaCode = '';
    mfaProblem = null;
    securityMessage = '';
  }
  /** T82: an availability window as readable dates on the person's project clock. */
  function availabilityWindowText(startsAt: unknown, endsAt: unknown): string {
    const zone = String((data as { availabilityTimeZone?: string }).availabilityTimeZone ?? 'UTC');
    const format = (value: unknown) => {
      const raw = String(value ?? '');
      const instant = new Date(/[zZ]|[+-]\d{2}:\d{2}$/u.test(raw) ? raw : `${raw}Z`);
      return Number.isNaN(instant.getTime())
        ? raw
        : new Intl.DateTimeFormat(locale, {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: zone,
          }).format(instant);
    };
    return `${format(startsAt)} → ${format(endsAt)}`;
  }

  async function toggleMfa(action: 'enable' | 'verify' | 'disable'): Promise<void> {
    if (mfaBusy || mfaNeedsReview || (action === 'enable' && mfaSetupUri)) return;
    mfaBusy = true;
    mfaProblem = null;
    securityMessage = '';
    securitySucceeded = false;
    try {
      const response = await fetch(`${base}/app/api/security/mfa`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action,
          ...(action === 'verify' ? { code: mfaCode } : {}),
        }),
      });
      const result = (await response.json().catch(() => null)) as {
        totpURI?: string;
        backupCodes?: string[];
      } | null;
      if (!response.ok) {
        await showMfaProblem(mfaProblemFromResponse(result) ?? mfaUncertainProblem());
        return;
      }
      if (action === 'enable') {
        if (!result?.totpURI || !Array.isArray(result.backupCodes) || !result.backupCodes.length) {
          await showMfaProblem(mfaUncertainProblem());
          return;
        }
        mfaSetupUri = result.totpURI;
        mfaBackupCodes = result.backupCodes;
        securityMessage = 'MFA setup started.';
      } else if (action === 'verify') {
        mfaCode = '';
        mfaSetupUri = '';
        mfaBackupCodes = [];
        mfaEnrolled = true;
        securityMessage = 'MFA enabled.';
      } else {
        mfaEnrolled = false;
        securityMessage = 'MFA disabled.';
      }
      securitySucceeded = true;
    } catch {
      await showMfaProblem(mfaUncertainProblem());
    } finally {
      mfaBusy = false;
    }
  }

  function verifyMfa(event: SubmitEvent): void {
    event.preventDefault();
    void toggleMfa('verify');
  }

  type OfflineEntity = 'time' | 'daily_report' | 'technical_report' | 'expense';

  type OfflineDraftSaveResult = { saved: boolean; error?: string };

  function offlineDraftStorageError(error: unknown): string {
    if (
      error instanceof Error &&
      (/^(?:Authenticated offline identity|Offline identity |Offline identity response)/u.test(
        error.message,
      ) ||
        (error instanceof TypeError &&
          /^(?:Failed to fetch|NetworkError when attempting to fetch resource\.|Load failed)$/iu.test(
            error.message,
          )))
    )
      return 'Your offline session is unavailable. Your entries are still here. Reconnect and sign in before saving.';
    if (error instanceof DOMException && error.name === 'QuotaExceededError')
      return 'This browser has reached its offline storage limit. Your entries are still here. Free up browser storage, then try saving again or reconnect and save online.';
    if (error instanceof DOMException && error.name === 'SecurityError')
      return 'Browser storage is unavailable. Your entries are still here. Enable site storage or reconnect and save online.';
    return 'The offline draft could not be stored on this device. Your entries are still here. Check browser storage, then try again or reconnect and save online.';
  }

  function clearPreviousLocalSaveToast(): void {
    if (
      syncMessage === 'Offline — saved on this device' ||
      syncMessage === 'Offline draft could not be saved on this device.'
    )
      syncMessage = '';
  }

  async function saveOfflineDraft(
    event: SubmitEvent,
    entityType: OfflineEntity,
  ): Promise<OfflineDraftSaveResult> {
    if (online) return { saved: false };
    event.preventDefault();
    const formElement = event.currentTarget as HTMLFormElement;
    const formData = new FormData(formElement);
    const projectId = formValue(formData, 'projectId');
    if (!projectId) {
      clearPreviousLocalSaveToast();
      return {
        saved: false,
        error: 'Select a project before saving this offline draft. Your entries are still here.',
      };
    }
    const payload =
      entityType === 'time'
        ? compact({
            projectId,
            workDate: formValue(formData, 'workDate'),
            category: formValue(formData, 'category'),
            activityCode: formValue(formData, 'activityCode'),
            minutes: formNumber(formData, 'minutes') ?? 0,
            startTime: formValue(formData, 'startTime'),
            endTime: formValue(formData, 'endTime'),
            breakMinutes: formNumber(formData, 'breakMinutes') ?? 0,
            summary: formValue(formData, 'summary'),
          })
        : entityType === 'daily_report'
          ? compact({
              projectId,
              workDate: formValue(formData, 'workDate'),
              siteShift: formValue(formData, 'siteShift'),
              summary: formValue(formData, 'summary'),
              tasksCompleted: formValue(formData, 'tasksCompleted'),
              problemsFound: formValue(formData, 'problemsFound'),
              correctiveActions: formValue(formData, 'correctiveActions'),
              clientDecisions: formValue(formData, 'clientDecisions'),
              downtimeMinutes: formNumber(formData, 'downtimeMinutes') ?? 0,
              standbyReason: formValue(formData, 'standbyReason'),
              blockers: formValue(formData, 'blockers'),
              openItems: formValue(formData, 'openItems'),
              nextDayPlan: formValue(formData, 'nextDayPlan'),
              safetyRelated: formBoolean(formData, 'safetyRelated'),
              customerContact: formValue(formData, 'customerContact'),
            })
          : entityType === 'technical_report'
            ? compact({
                projectId,
                reportDate: formValue(formData, 'reportDate'),
                systemName: formValue(formData, 'systemName'),
                plantSite: formValue(formData, 'plantSite'),
                areaLine: formValue(formData, 'areaLine'),
                stationMachine: formValue(formData, 'stationMachine'),
                systemType: formValue(formData, 'systemType'),
                plcPlatform: formValue(formData, 'plcPlatform'),
                controller: formValue(formData, 'controller'),
                hmiScada: formValue(formData, 'hmiScada'),
                networkProtocol: formValue(formData, 'networkProtocol'),
                softwareVersion: formValue(formData, 'softwareVersion'),
                programReference: formValue(formData, 'programReference'),
                problemSymptom: formValue(formData, 'problemSymptom'),
                diagnosisRootCause: formValue(formData, 'diagnosisRootCause'),
                changePerformed: formValue(formData, 'changePerformed'),
                safetyRelated: formBoolean(formData, 'safetyRelated'),
                productionImpact: formValue(formData, 'productionImpact'),
                validation: formValue(formData, 'validation'),
                validationResult: formValue(formData, 'validationResult'),
                openRisk: formValue(formData, 'openRisk'),
                rollbackPlan: formValue(formData, 'rollbackPlan'),
              })
            : compact({
                projectId,
                spentOn: formValue(formData, 'spentOn'),
                vendor: formValue(formData, 'vendor'),
                category: formValue(formData, 'category'),
                description: formValue(formData, 'description'),
                currency: formValue(formData, 'currency'),
                amountMinor: decimalToMinor(formValue(formData, 'amount')),
                projectCurrencyAmountMinor: formValue(formData, 'projectCurrencyAmountMinor'),
                fxRateBps: formNumber(formData, 'fxRateBps'),
                taxAmountMinor: formValue(formData, 'taxAmountMinor'),
                whoPaid: formValue(formData, 'whoPaid'),
                clientTreatment: formValue(formData, 'clientTreatment'),
                billingTreatment: formValue(formData, 'billingTreatment'),
                markupBps: formNumber(formData, 'markupBps'),
                paymentMethod: formValue(formData, 'paymentMethod'),
                receiptRequired: formBoolean(formData, 'receiptRequired'),
              });
    try {
      const attachmentFiles: OfflineAttachment[] = [];
      if (entityType === 'expense') {
        const receipt = formData.get('receipt');
        if (receipt instanceof File && receipt.size > 0) {
          const id = crypto.randomUUID();
          attachmentFiles.push({
            id,
            fileName: receipt.name || 'receipt',
            mediaType: receipt.type,
            bytes: await receipt.arrayBuffer(),
          });
          payload.receiptRequired = true;
        }
      }
      const mutationId = crypto.randomUUID();
      const existingEntityId = formElement.dataset.entityId;
      const existingVersion = Number(formElement.dataset.version);
      await queueMutation(
        {
          mutationId,
          entityType,
          entityId: existingEntityId || crypto.randomUUID(),
          baseVersion: existingEntityId && Number.isInteger(existingVersion) ? existingVersion : 0,
          createdAt: new Date().toISOString(),
          payload,
          attachments: attachmentFiles.map((attachment) => attachment.id),
        },
        attachmentFiles,
      );
      // The IndexedDB transaction has committed. A queue-count refresh must not
      // turn a confirmed local save into a failure that invites a duplicate draft.
      await offlineController.refreshQueue().catch(() => undefined);
      syncMessage = 'Offline — saved on this device';
      formElement.reset();
      return { saved: true };
    } catch (error) {
      clearPreviousLocalSaveToast();
      return { saved: false, error: offlineDraftStorageError(error) };
    }
  }

  function printReport(): void {
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
    window.print();
    window.setTimeout(() => {
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement)
        document.activeElement.blur();
    }, 0);
  }

  function auditUtcIso(value: unknown): string | undefined {
    const raw = String(value ?? '').trim();
    return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u.test(raw) &&
      !Number.isNaN(Date.parse(raw))
      ? raw
      : undefined;
  }

  function auditTimestampLabel(value: unknown): string {
    const utc = auditUtcIso(value);
    return utc ? `${utc.replace('T', ' ').slice(0, 19)} UTC` : String(value ?? '').trim() || '—';
  }

  /**
   * TOTP sign-ins are `security.mfa.login` (migration 0079); rows written before that reused
   * the passkey sign-in action with method "totp" and are shown the same way.
   */
  function auditActionLabel(row: Record<string, unknown>): string {
    const action = String(row.action);
    if (
      action === 'security.mfa.login' ||
      (action === 'security.passkey.login' &&
        /"method"\s*:\s*"totp"/u.test(String(row.details_json ?? '')))
    )
      return 'security.mfa.login (totp)';
    return action.replaceAll('_', ' ');
  }
  function auditDetailsDisplay(value: unknown): string {
    const raw = String(value ?? '{}');
    try {
      JSON.parse(raw);
    } catch {
      return raw;
    }
    // Format the original tokens instead of parsing and serializing them:
    // JSON numbers may exceed JavaScript's safe integer range.
    let output = '';
    let depth = 0;
    let quoted = false;
    let escaped = false;
    const indent = () => '  '.repeat(depth);
    for (let index = 0; index < raw.length; index += 1) {
      const character = raw.charAt(index);
      if (quoted) {
        output += character;
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') quoted = false;
        continue;
      }
      if (character === '"') {
        quoted = true;
        output += character;
      } else if (character === '{' || character === '[') {
        depth += 1;
        output += character;
        if (raw[index + 1] !== (character === '{' ? '}' : ']')) output += `\n${indent()}`;
      } else if (character === '}' || character === ']') {
        depth = Math.max(0, depth - 1);
        if (raw[index - 1] !== (character === '}' ? '{' : '[')) output += `\n${indent()}`;
        output += character;
      } else if (character === ',') {
        output += `,\n${indent()}`;
      } else if (character === ':') {
        output += ': ';
      } else if (!/\s/u.test(character)) {
        output += character;
      }
    }
    return output;
  }
</script>

{#snippet projectReactivateForm(row: Row)}
  {#if data.user.role === 'owner_admin'}
    <form
      use:dirtyFormGuard
      method="POST"
      action="?/transitionProject"
      data-action="transitionProject"
      data-project-reactivate
    >
      <input type="hidden" name="projectId" value={row.id} />
      <input type="hidden" name="version" value={row.version ?? 1} />
      <input type="hidden" name="status" value="active" />
      <p class="lifecycle-hint">{projectCopy(locale, 'reactivateHint')}</p>
      <label class="sr-only" for={`project-reactivate-reason-${row.id}`}
        >{projectCopy(locale, 'reactivateReason')}</label
      >
      <input
        id={`project-reactivate-reason-${row.id}`}
        name="reason"
        placeholder={projectCopy(locale, 'reactivateReason')}
      />
      <button type="submit" class="secondary-button"
        >{projectCopy(locale, 'reactivateProject')}</button
      >
    </form>
  {/if}
{/snippet}

<svelte:head
  ><title>{translate(currentTitle)} | J&A Portal</title><link
    rel="manifest"
    href={`${base}/app/manifest.webmanifest`}
  /><meta name="theme-color" content="#10202f" /></svelte:head
>
<a class="skip-link" href="#portal-main">{translate('Skip to main content')}</a>
<div class="portal-layout">
  <PortalChrome
    {base}
    {data}
    {navigation}
    {secondaryNavigation}
    {visibleAdmin}
    {securityAdmin}
    {showAdmin}
    {isManager}
    {isFinance}
    {canAudit}
    {menuOpen}
    {online}
    {queue}
    {syncMessage}
    {locale}
    {translate}
    {itemHref}
    {initials}
    {logout}
    {changeLocale}
    onMenuToggle={() => (menuOpen = !menuOpen)}
    onCloseMenu={() => (menuOpen = false)}
    badges={navigationBadges}
    recordSuggestions={canUseGlobalSearch ? paletteRecords : restrictedPaletteRecords}
    mapRecord={canUseGlobalSearch ? toPaletteRecord : undefined}
  />
  <main id="portal-main" data-portal-section={data.section}>
    <header class="print-only-header" aria-hidden="true">
      <div class="print-identity">
        <img src={`${base}/app/logo.png`} alt="J&A Automation" />
        <small>{translate('INDUSTRIAL AUTOMATION · FIELD SERVICES')}</small>
      </div>
      <div class="print-meta">
        <span data-portal-live-text
          >{portalText(locale, 'Report: {title}', { title: translate(currentTitle) })}</span
        >
        <strong>{new Date().toISOString().slice(0, 10)}</strong>
      </div>
    </header>
    <div class="portal-title">
      <div>
        <h1 data-portal-live-text>{translate(currentTitle)}</h1>
      </div>
      {#if printableSection || showArchivedFilter}
        <div class="portal-heading-tools">
          {#if showArchivedFilter}
            <ArchivedProjectHistory
              url={$page.url}
              {locale}
              archivedCount={archivedFilterCount}
              context={data.section === 'projects' && projectDirectoryView === 'clients'
                ? 'client'
                : data.section === 'projects' && projectDirectoryView === 'team'
                  ? 'team'
                  : undefined}
            />
          {/if}
          {#if printableSection}
            <button type="button" class="no-print print-trigger" onclick={printReport}>
              <PrintIcon />
              {translate('Print report')}
            </button>
          {/if}
        </div>
      {/if}
    </div>
    {#if assignmentCacheMessage}
      <p class="alert warn no-print" role="alert" data-assignment-cache-warning>
        {translate(assignmentCacheMessage)}
      </p>
    {/if}
    {#if globalProblem}
      <ProblemNotice
        problem={globalProblem}
        kind={globalProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
        remedyLinks={globalRemedyLinks}
      />
    {/if}
    {#if conflictItems.length > 0}
      <section class="conflict-panel" aria-labelledby="offline-conflicts-title">
        <div>
          <span class="portal-kicker">{translate('OFFLINE REVIEW')}</span>
          <h2 id="offline-conflicts-title">{translate('Offline drafts need your review')}</h2>
          <p>
            {translate(
              'Check saved records before discarding a local draft. A sync result may be uncertain or a server record may have changed.',
            )}
          </p>
        </div>
        <div class="conflict-list">
          {#each conflictItems as conflict}
            <div class="conflict-item">
              <span
                >{conflict.entityType.replaceAll('_', ' ')} · {conflict.createdAt
                  .slice(0, 16)
                  .replace('T', ' ')}</span
              >
              <span>
                {translate(
                  conflict.state === 'needs_review'
                    ? 'Draft needs checking'
                    : conflict.state === 'rejected'
                      ? 'Draft was rejected'
                      : 'Server record changed',
                )}
              </span>
              {#if conflict.state === 'needs_review'}
                <p>{translate(offlineReviewReasonMessage(conflict.reviewReason))}</p>
              {/if}
              <a href={offlineReviewHref(conflict.entityType)}>
                {translate('Check saved records')}
              </a>
              {#if conflict.state === 'needs_review'}
                <button
                  type="button"
                  class="text-button"
                  onclick={() => offlineController.retryReview(conflict.mutationId)}
                >
                  {translate('Retry this draft after review')}
                </button>
              {/if}
              <button
                type="button"
                class="text-button"
                onclick={() => discardConflict(conflict.mutationId)}
              >
                {translate('Discard local draft')}
              </button>
            </div>
          {/each}
        </div>
      </section>
    {/if}
    {#if canUseGlobalSearch && (data.searchQuery ?? '').length >= 2}
      <section class="record-list full search-results" aria-live="polite">
        <div class="panel-title">
          <h2>{translate('Search results')}</h2>
          <span
            >{data.searchResults?.length ?? 0}
            {translate((data.searchResults?.length ?? 0) === 1 ? 'match' : 'matches')}</span
          >
        </div>
        {#each groupedSearchResults as group}
          <div class="search-result-group" role="group" aria-label={group.label}>
            <h3>{group.label}</h3>
            {#each group.rows as result}
              <a
                class="search-result"
                href={searchHref(result)}
                aria-label={expenseSearchAccessibleLabel(result, group.label)}
              >
                <strong>{result.type === 'worker' ? personDisplayName(result.label) || String(result.label ?? '') : String(result.label ?? translate('Result'))}</strong>
                <small>{searchResultDescription(result, group.label)}</small>
              </a>
            {/each}
          </div>
        {:else}
          <div class="empty">{translate('No records match that search in your access scope.')}</div>
        {/each}
      </section>
    {/if}

    {#if data.section === 'today'}
      <TodaySection
        {locale}
        {base}
        {data}
        {availableProjects}
        {online}
        {queue}
        {syncMessage}
        money={(minor, currency) => paymentMoney(minor, currency, documentLanguage(locale))}
        {translate}
        {controlledValue}
        canCreateInvoiceDraft={canManageProjects}
        {invoiceDraftHref}
      />
    {:else if data.section === 'time'}
      {#if data.user.workforceProfile === 'supplier_coordinator'}
        <!-- Y3: coordinators record their crew's hours on the supplier workspace. -->
        <p class="crew-hours-link">
          <a class="secondary-button" href={`${base}/app/supplier?workspaceAction=time`}
            >{translate('Record team hours')} <DirectionIcon /></a
          >
        </p>
      {:else if isCrewChief}
        <!-- T73: an active crew chief reaches his crew's hours from his own Time. -->
        <p class="crew-hours-link" data-time-crew-link>
          <a class="secondary-button" href={`${base}/app/crew`}
            >{translate('Record hours for your crew')} <DirectionIcon /></a
          >
        </p>
      {/if}
      <TimeSection
        {locale}
        {data}
        {isAuditor}
        {availableProjects}
        {saveOfflineDraft}
        {translate}
        {controlledValue}
      />
    {:else if data.section === 'expenses'}
      <ExpenseSection
        {locale}
        {data}
        {isAuditor}
        {availableProjects}
        {saveOfflineDraft}
        {translate}
        {controlledValue}
      />
    {:else if data.section === 'reports'}
      <ReportSection
        {data}
        {locale}
        {isAuditor}
        {availableProjects}
        {saveOfflineDraft}
        {translate}
        {controlledValue}
      />
    {:else if data.section === 'documents'}
      {#if data.user.role === 'owner_admin'}<a href={`${base}/app/manage?area=document`}
          >{translate('Data management')} <DirectionIcon /></a
        >{/if}
      <div class="document-workspace">
        <SectionCard
          id="document-upload"
          collapsible
          title={translate(isAuditor ? 'Review private artifacts' : 'Register a private artifact')}
          class="document-upload-panel"
          expanded={documentResult?.actionName === 'uploadPrivateDocument' ||
            $page.url.searchParams.has('kind')}
        >
          <div class="panel-title">
            <div>
              <p class="form-help">
                {translate(
                  'Receipts, PLC backups and project reports are validated, hashed and kept outside the public site.',
                )}
              </p>
              {#if isAuditor}
                <p class="form-help">
                  {translate(
                    'Review registered private artifacts here. Ask an authorized project user to upload new evidence.',
                  )}
                </p>
              {/if}
            </div>
          </div>
          {#if !isAuditor}
            <form
              bind:this={documentUploadForm}
              method="POST"
              action="?/uploadPrivateDocument"
              enctype="multipart/form-data"
              use:formValidation
              use:rememberDocumentScroll
            >
              <input type="hidden" name="viewportScrollY" value="0" />
              {#if documentResult?.actionName === 'uploadPrivateDocument' && documentProblem}
                <ProblemNotice problem={documentProblem} remedyLinks={globalRemedyLinks} />
                <p class="form-help">{translate('Attach the file again before retrying.')}</p>
              {/if}
              <FormSection title={translate('Artifact details')}>
                <FieldGroup columns="2">
                  <Field
                    id="doc-project"
                    label={translate('Project')}
                    required
                    data-field="projectId"
                  >
                    <select
                      id="doc-project"
                      name="projectId"
                      value={documentResult?.actionName === 'uploadPrivateDocument'
                        ? (documentFormValues.projectId ?? '')
                        : String(data.selectedDocumentProject?.id ?? '')}
                      required
                    >
                      <option value="">{translate('Select project')}</option>
                      {#each availableProjects as project}
                        <option value={project.id}>{project.project_number} — {project.name}</option
                        >
                      {/each}
                    </select>
                  </Field>
                  <DocumentKindFields
                    {locale}
                    idPrefix="doc-type"
                    today={documentLocalToday()}
                    initialKind={documentResult?.actionName === 'uploadPrivateDocument'
                      ? (documentFormValues.documentKind ?? '')
                      : ($page.url.searchParams.get('kind') ?? '')}
                    initialOtherLabel={documentResult?.actionName === 'uploadPrivateDocument'
                      ? (documentFormValues.artifactType ?? '')
                      : ''}
                    initialFrom={documentResult?.actionName === 'uploadPrivateDocument'
                      ? (documentFormValues.workDateFrom ?? '')
                      : ''}
                    initialTo={documentResult?.actionName === 'uploadPrivateDocument'
                      ? (documentFormValues.workDateTo ?? '')
                      : ''}
                    initialMode={documentResult?.actionName === 'uploadPrivateDocument'
                      ? (documentFormValues.workDateMode ?? '')
                      : ''}
                  />
                  {#if canManageProjects}
                    <Field
                      id="doc-classification"
                      label={translate('Document access')}
                      data-field="artifactClassification"
                    >
                      <select
                        id="doc-classification"
                        name="artifactClassification"
                        value={documentResult?.actionName === 'uploadPrivateDocument'
                          ? (documentFormValues.artifactClassification ?? 'standard')
                          : 'standard'}
                      >
                        <option value="standard">{translate('Project document')}</option>
                        <option value="finance"
                          >{translate('Finance, Owner and Auditor only')}</option
                        >
                      </select>
                    </Field>
                  {/if}
                  <Field
                    id="doc-sensitivity"
                    label={translate('Sensitivity')}
                    data-field="sensitivity"
                  >
                    <select
                      id="doc-sensitivity"
                      name="sensitivity"
                      value={documentResult?.actionName === 'uploadPrivateDocument'
                        ? (documentFormValues.sensitivity ?? 'internal')
                        : 'internal'}
                    >
                      <option value="internal">{translate('Internal')}</option>
                      <option value="sensitive">{translate('Sensitive')}</option>
                      <option value="customer_private">{translate('Customer private')}</option>
                    </select>
                  </Field>
                  <Field
                    id="doc-description"
                    label={translate('Description')}
                    required
                    data-field="description"
                  >
                    <textarea
                      id="doc-description"
                      name="description"
                      value={documentResult?.actionName === 'uploadPrivateDocument'
                        ? (documentFormValues.description ?? '')
                        : ''}
                      required
                      placeholder={translate('What this artifact contains and why it is retained')}
                    ></textarea>
                  </Field>
                  <Field id="doc-file" label={translate('File')} required data-field="file">
                    <input
                      id="doc-file"
                      name="file"
                      type="file"
                      accept="application/pdf,application/zip,image/jpeg,image/png,image/webp,image/heic,image/heif,text/plain"
                      capture="environment"
                      required
                    />
                  </Field>
                </FieldGroup>
                <div class="form-actions">
                  <button>{translate('Upload and register hash')}</button>
                </div>
              </FormSection>
            </form>
          {/if}
        </SectionCard>
        {#if documentResult?.actionName === 'archiveDocument' && documentProblem && !documentPage.some((entry) => String(entry.id) === documentFormValues.documentId)}
          <ProblemNotice problem={documentProblem} remedyLinks={globalRemedyLinks} />
        {/if}
        <section id="document-list" class="record-list full">
          {#if data.user.role === 'owner_admin' && $page.url.searchParams.has('correct')}
            {@const correction = data.documentCorrection}
            <div class="detail-card">
              {#if correction}
                <h3>{projectCopy(locale, 'correctDocument')} · {correction.filename}</h3>
                <p>{projectCopy(locale, 'documentCorrectionHelp')}</p>
                {#if correction.candidates.length}
                  <form method="POST" action="?/replaceProjectDocument" class="document-delete-form" use:formValidation>
                    <input type="hidden" name="documentId" value={correction.id} />
                    <input type="hidden" name="version" value={correction.version} />
                    <label>{projectCopy(locale, 'correctedDocument')}
                      <select name="replacementId" required>
                        <option value="">{projectCopy(locale, 'chooseCorrection')}</option>
                        {#each correction.candidates as candidate}
                          <option value={candidate.id}>{candidate.filename}</option>
                        {/each}
                      </select>
                    </label>
                    <label>{projectCopy(locale, 'correctionReason')}
                      <input name="reason" maxlength="500" />
                    </label>
                    <button class="secondary-button">{projectCopy(locale, 'correctDocument')}</button>
                  </form>
                {/if}
              {:else}
                <p>{projectCopy(locale, 'correctionUnavailable')}</p>
              {/if}
              <a href={documentListHref({ correct: '' })}>{translate('Back')}</a>
            </div>
          {/if}
          {#if $page.url.searchParams.has('reclassify')}
            <DocumentReclassifyPanel
              {locale}
              {form}
              view={data.documentClassification}
              remedyLinks={globalRemedyLinks}
              backHref={documentListHref({ reclassify: '' })}
              today={documentLocalToday()}
            />
          {/if}
          <div class="panel-title">
            <div>
              <h2>{translate('Private project documents')}</h2>
              {#if data.selectedDocumentProject}
                <p class="form-help">
                  {String(data.selectedDocumentProject.project_number)} — {String(
                    data.selectedDocumentProject.name,
                  )}
                  · <a href={`${base}/app/documents#document-list`}>{translate('All projects')}</a>
                </p>
              {/if}
              <p class="form-help">
                {translate(
                  isAuditor
                    ? 'Registered documents remain available as evidence. Authorized project users upload corrections as new documents; the original stays in the audit history.'
                    : 'Registered documents are retained as evidence. Upload a corrected file as a new document; the original stays available in the audit history.',
                )}
              </p>
              <p class="form-help">
                {translate('Files are private, hash-verified, and authorized on every download.')}
              </p>
            </div>
            <span
              >{documentTotal}
              {translate(documentTotal === 1 ? 'file' : 'files')}</span
            >
          </div>
          {#if canSendDocuments}<DocumentSendBar {locale} senderName={personDisplayName(data.user.name, data.user.email)} />{/if}
          {#if data.documentList && data.documentList.total > 0}
            <form
              method="GET"
              action="#document-list"
              class="document-list-search"
              data-document-search
              data-sveltekit-keepfocus
              data-sveltekit-noscroll
            >
              {#each documentListKeptParams as [name, value] (name)}<input
                  type="hidden"
                  {name}
                  {value}
                />{/each}
              <label
                >{scaleWindowText(locale, 'docsFind')}<input
                  type="search"
                  name="find"
                  value={data.documentList.find}
                  placeholder={scaleWindowText(locale, 'docsFindHint')}
                  autocomplete="off"
                /></label
              >
              <label
                >{scaleWindowText(locale, 'sortBy')}<select
                  name="order"
                  value={data.documentList.order}
                  onchange={(event) => event.currentTarget.form?.requestSubmit()}
                  ><option value="newest">{scaleWindowText(locale, 'newest')}</option><option
                    value="oldest">{scaleWindowText(locale, 'oldest')}</option
                  ><option value="name">{scaleWindowText(locale, 'name')}</option></select
                ></label
              >
              <button type="submit" class="secondary-button"
                >{scaleWindowText(locale, 'search')}</button
              >
              {#if data.documentList.find}<a class="secondary-button" href={documentListHref({ find: '', page: '' })}
                  >{scaleWindowText(locale, 'clear')}</a
                >{/if}
            </form>
            <RecordBrowser
              rows={data.documents ?? []}
              controlled
              filtersEnabled={false}
              showEmpty={false}
              pageSize={data.documentList.pageSize}
              {translate}
              label="Private project documents"
              server={{
                summary: data.documentList.matched
                  ? scaleWindowText(locale, 'docsShowing', {
                      from: (data.documentList.page - 1) * data.documentList.pageSize + 1,
                      to: Math.min(
                        data.documentList.matched,
                        data.documentList.page * data.documentList.pageSize,
                      ),
                      total: data.documentList.matched,
                    })
                  : scaleWindowText(locale, 'docsNone'),
                prevHref:
                  data.documentList.page > 1
                    ? documentListHref({ page: String(data.documentList.page - 1) })
                    : undefined,
                nextHref:
                  data.documentList.page < data.documentList.pages
                    ? documentListHref({ page: String(data.documentList.page + 1) })
                    : undefined,
              }}
            />
          {/if}
          {#each documentPage as document}<article
              class="invoice-row document-entry"
            >
              <div>
                {#if canSendDocuments && document.project_id}<DocumentSendCheckbox row={documentSendRow(document)} {locale} />{/if}
                <a class="document-name" data-document-name
                  target="_blank" rel="noopener noreferrer"
                  href={`${base}/app/api/documents/${String(document.id)}?view=1`}
                  aria-disabled={documentTransferBusy}
                  onclick={(event) => transferPrivateDocument(event, document, 'view')}
                  onauxclick={(event) => {
                    if (event.button === 1) void transferPrivateDocument(event, document, 'view');
                  }}
                  >{String(
                    document.original_filename ?? document.safe_filename ?? translate('Document'),
                  )}</a
                >
                <small
                  >{document.project_number
                    ? String(document.project_number)
                    : translate('Private')} · {documentKindText(document.artifact_type, locale)}{#if document.work_date_from}{' · '}<span
                    data-document-work-period>{documentKindCopy(locale, 'workPeriod', {
                      range: workPeriodText(locale, document.work_date_from, document.work_date_to),
                    })}</span>{/if} ·
                  {document.byte_length == null
                    ? ''
                    : humanFileSize(document.byte_length, locale)}</small
                >
              </div>
              <div class="record-actions">
                <details data-document-facts>
                  <summary class="state-tag">{documentSensitivityText(document.sensitivity, locale)} · {translate('Details')}</summary>
                  <p>{documentDetailText('access', locale)}</p>
                  <dl>
                    <dt>{translate('Project')}</dt><dd>{document.project_number ?? translate('Private')}</dd>
                    <dt>{documentDetailText('fileType', locale)}</dt><dd>{documentKindText(document.artifact_type, locale)}</dd>
                    {#if document.byte_length != null}<dt>{documentDetailText('size', locale)}</dt><dd>{humanFileSize(document.byte_length, locale)}</dd>{/if}
                    {#if document.owner_name}<dt>{translate('Uploader')}</dt><dd>{personDisplayName(document.owner_name)}</dd>{/if}
                    {#if document.scan_status}<dt>{translate('Scan status')}</dt><dd>{controlledValue('status', document.scan_status)}</dd>{/if}
                  </dl>
                </details>
                <a
                  class="preview-link"
                  target="_blank"
                  rel="noopener noreferrer"
                  href={`${base}/app/api/documents/${String(document.id)}?view=1`}
                  aria-disabled={documentTransferBusy}
                  onclick={(event) => transferPrivateDocument(event, document, 'view')}
                  onauxclick={(event) => {
                    if (event.button === 1) void transferPrivateDocument(event, document, 'view');
                  }}>{translate('View')}</a
                >
                <a
                  class="preview-link"
                  href={`${base}/app/api/documents/${String(document.id)}`}
                  aria-disabled={documentTransferBusy}
                  onclick={(event) => transferPrivateDocument(event, document, 'download')}
                  onauxclick={(event) => {
                    if (event.button === 1)
                      void transferPrivateDocument(event, document, 'download');
                  }}>{translate('Download')}</a
                >
                {#if canSendDocuments && document.project_id}<DocumentSendRowButton row={documentSendRow(document)} {locale} />{/if}
                {#if data.user.role === 'owner_admin' && document.supersedes_id}
                  <a class="preview-link" href={base + '/app/api/documents/' + encodeURIComponent(String(document.supersedes_id))}>{projectCopy(locale, 'previousFile')}</a>
                {/if}
                {#if data.user.role === 'owner_admin' && document.can_replace}
                  <a class="preview-link" href={documentListHref({ correct: String(document.id), project: String(document.project_id) })}>{projectCopy(locale, 'correctDocument')}</a>
                {/if}
                {#if document.can_reclassify === true}
                  <a
                    class="preview-link"
                    data-document-change-type
                    href={documentListHref({ reclassify: String(document.id) })}
                    aria-label={`${documentKindCopy(locale, 'changeType')} · ${String(document.original_filename ?? document.safe_filename ?? '')}`}
                    >{documentKindCopy(locale, 'changeType')}</a
                  >
                {/if}
                {#if data.user.role === 'owner_admin' || (data.user.role !== 'auditor_read_only' && (data.user.id === document.owner_id || document.can_archive === true))}
                  <details
                    class="document-archive-control"
                    open={documentResult?.actionName === 'archiveDocument' &&
                      documentFormValues.documentId === String(document.id)}
                  >
                    <summary>{translate('Archive')}</summary>
                    <form
                      method="POST"
                      action="?/archiveDocument"
                      class="document-delete-form"
                      use:formValidation
                      use:rememberDocumentScroll
                    >
                      <input type="hidden" name="viewportScrollY" value="0" />
                      {#if documentResult?.actionName === 'archiveDocument' && documentProblem && documentFormValues.documentId === String(document.id)}
                        <ProblemNotice problem={documentProblem} remedyLinks={globalRemedyLinks} />
                      {/if}
                      <input type="hidden" name="documentId" value={String(document.id)} />
                      <label
                        >{translate('Archive reason')}
                        <input
                          name="reason"
                          value={documentResult?.actionName === 'archiveDocument' &&
                          documentFormValues.documentId === String(document.id)
                            ? (documentFormValues.reason ?? '')
                            : ''}
                          maxlength="500"
                        />
                      </label>
                      <button type="submit" class="preview-link preview-link-danger"
                        >{translate('Archive document')}</button
                      >
                    </form>
                  </details>
                {/if}
              </div>
              {#if documentTransferFailure?.id === String(document.id)}
                <div id="document-download-problem" class="document-download-feedback">
                  <ProblemNotice
                    problem={documentTransferFailure.problem}
                    remedyLinks={documentDownloadRemedyLinks}
                  />
                  {#if documentTransferFailure.problem.remedies.some((remedy) => remedy.id === 'retry_download')}
                    <button
                      type="button"
                      class="preview-link"
                      disabled={documentTransferBusy}
                      onclick={(event) =>
                        transferPrivateDocument(
                          event,
                          document,
                          documentTransferFailure?.mode ?? 'download',
                        )}
                      >{documentTransferFailure.mode === 'view'
                        ? translate('View')
                        : documentTransferFailure.problem.code === 'DOCUMENT_PREVIEW_POPUP_BLOCKED'
                          ? translate('Download')
                          : portalText(locale, 'problem.expenseExport.retryDownload')}</button
                    >
                  {/if}
                  {#if documentTransferFailure.problem.correlationId && documentTransferFailure.problem.code === 'DOCUMENT_DOWNLOAD_INVALID_RESPONSE'}
                    <small
                      >{portalText(locale, 'problem.error.reference', {
                        correlationId: documentTransferFailure.problem.correlationId,
                      })}</small
                    >
                  {/if}
                </div>
              {/if}
            </article>{:else}
            {#if documentTotal === 0}
              <div class="empty">
                {translate('No private documents are available in your access scope.')}
              </div>
            {/if}
          {/each}
          {#if data.user.role === 'owner_admin'}
            {@const showingArchived = $page.url.searchParams.get('includeArchived') === '1'}
            {@const archivedToggle = (() => {
              const next = new URL($page.url);
              for (const key of [...next.searchParams.keys()])
                if (key.startsWith('/')) next.searchParams.delete(key);
              if (showingArchived) next.searchParams.delete('includeArchived');
              else next.searchParams.set('includeArchived', '1');
              return `${next.pathname}${next.search}#document-archived`;
            })()}
            <p class="document-archived-toggle">
              <a class="secondary-button" data-document-archived-toggle href={archivedToggle}
                >{projectCopy(locale, showingArchived ? 'hideArchived' : 'showArchived')}</a
              >
            </p>
            {#if showingArchived}
              <section id="document-archived" class="document-archived" data-document-archived>
                <h3>{projectCopy(locale, 'archivedDocuments')}</h3>
                {#each data.archivedDocuments ?? [] as document (String(document.id))}
                  <article class="invoice-row document-entry" data-archived-document={String(document.id)}>
                    <div>
                      <details data-document-facts data-archive-file-details>
                        <summary>{String(document.original_filename ?? document.safe_filename ?? translate('Document'))}</summary>
                        <dl>
                          <dt>{documentDetailText('fileType', locale)}</dt><dd>{documentKindText(document.artifact_type, locale)}</dd>
                          <dt>{documentDetailText('size', locale)}</dt><dd>{humanFileSize(document.byte_length, locale)}</dd>
                          <dt>{translate('Sensitivity')}</dt><dd>{documentSensitivityText(document.sensitivity, locale)}</dd>
                        </dl>
                      </details>
                      <small
                        >{document.project_number
                          ? String(document.project_number)
                          : translate('Private')} · {String(document.artifact_type)} · {projectCopy(
                          locale,
                          'archivedOn',
                          {
                            date: String(document.archived_at ?? '').slice(0, 10),
                            name: String(document.archived_by_name ?? '—'),
                          },
                        )}</small
                      >
                    </div>
                    {#if document.replacement_id}
                      <a class="preview-link" href={base + '/app/api/documents/' + encodeURIComponent(String(document.replacement_id))}>{projectCopy(locale, 'correctedDocument')}</a>
                    {/if}
                    <details class="document-archive-control">
                      <summary>{translate('Restore')}</summary>
                      <form method="POST" action="?/restoreDocument" class="document-delete-form">
                        <input type="hidden" name="documentId" value={String(document.id)} />
                        <label
                          >{projectCopy(locale, 'restoreReason')}
                          <input name="reason" maxlength="500" />
                        </label>
                        <button type="submit" class="preview-link"
                          >{projectCopy(locale, 'restoreDocument')}</button
                        >
                      </form>
                    </details>
                  </article>
                {:else}
                  <div class="empty">{projectCopy(locale, 'archivedDocumentsEmpty')}</div>
                {/each}
              </section>
            {/if}
          {/if}
        </section>
      </div>
    {:else if data.section === 'pay'}
      {#if payPeriodProblem}
        <ProblemNotice
          problem={payPeriodProblem}
          remedyLinks={{
            correct_fields: {
              label: portalText(locale, 'problem.remedy.correctFields'),
              href: payPeriodProblem.fieldErrors.start ? '#pay-period-start' : '#pay-period-end',
            },
          }}
        />
      {/if}
      <form class="filter-form" method="GET">
        <input type="hidden" name="lang" value={locale} />
        <label for="pay-period-start">
          {translate('From')}
          <input
            id="pay-period-start"
            name="start"
            type={payPeriodProblem?.fieldErrors.start ? 'text' : 'date'}
            inputmode={payPeriodProblem?.fieldErrors.start ? 'numeric' : undefined}
            value={data.periodStart}
            required
            aria-invalid={Boolean(payPeriodProblem?.fieldErrors.start)}
            aria-describedby={payPeriodProblem?.fieldErrors.start
              ? 'pay-period-start-error'
              : undefined}
          />
          {#if payPeriodProblem?.fieldErrors.start}
            <small id="pay-period-start-error" class="field-error"
              >{payPeriodProblem.fieldErrors.start
                .map((key) => portalText(locale, key))
                .join(' ')}</small
            >
          {/if}
        </label>
        <label for="pay-period-end">
          {translate('Through')}
          <input
            id="pay-period-end"
            name="end"
            type={payPeriodProblem?.fieldErrors.end?.includes('problem.pay.endInvalid')
              ? 'text'
              : 'date'}
            inputmode={payPeriodProblem?.fieldErrors.end ? 'numeric' : undefined}
            value={data.periodEnd}
            required
            aria-invalid={Boolean(payPeriodProblem?.fieldErrors.end)}
            aria-describedby={payPeriodProblem?.fieldErrors.end
              ? 'pay-period-end-error'
              : undefined}
          />
          {#if payPeriodProblem?.fieldErrors.end}
            <small id="pay-period-end-error" class="field-error"
              >{payPeriodProblem.fieldErrors.end
                .map((key) => portalText(locale, key))
                .join(' ')}</small
            >
          {/if}
        </label>
        <button>{translate('Apply period')}</button>
      </form>
      {#if data.payInterval?.interval}
        <p class="pay-interval-line" data-pay-interval-line>
          <strong
            >{intervalCopy(locale, 'paid', {
              interval: payIntervalWithSource(locale, data.payInterval),
            })}</strong
          >
          {#if data.payInterval.nextStart && data.payInterval.nextEnd}
            <span
              >· {intervalCopy(locale, 'nextPay', {
                range: periodRange(locale, data.payInterval.nextStart, data.payInterval.nextEnd),
              })}</span
            >
            {#if data.payInterval.nextStart !== data.periodStart || data.payInterval.nextEnd !== data.periodEnd}
              <a
                href={`${base}/app/pay?start=${data.payInterval.nextStart}&end=${data.payInterval.nextEnd}&lang=${encodeURIComponent(locale)}`}
                >{intervalCopy(locale, 'usePeriod')}</a
              >
            {/if}
          {/if}
        </p>
      {/if}
      {#if data.pay && !payPeriodProblem}
        <section class="pay-summary" aria-labelledby="pay-summary-title" data-pay-summary>
          <h2 id="pay-summary-title">{paySummaryText(locale, 'title')}</h2>
          <p class="form-help">
            {paySummaryText(locale, 'period', { start: payDay(data.periodStart), end: payDay(data.periodEnd) })}
          </p>
          {#if data.compensationHidden}
            <!-- Owner request 2026-11-29: hours and refunds only, no pay amounts (no rates). -->
            <div class="pay-summary-grid" data-pay-amounts-hidden>
              <a class="pay-summary-tile is-earned" href={statementHref('approved', 'pay-activity-title')}>
                <span>{paySummaryText(locale, 'approvedHours')}</span>
                <strong>{hoursFromMinutes(data.pay.approvedMinutes)}</strong>
                <small>{paySummaryText(locale, 'approvedHoursHint')}</small>
              </a>
              <a class="pay-summary-tile" href={statementHref('waiting', 'pay-activity-title')}>
                <span>{paySummaryText(locale, 'waiting')}</span>
                <strong>{hoursFromMinutes(data.pay.pendingMinutes)}</strong>
                <small>{paySummaryText(locale, 'pendingHoursHint')}</small>
              </a>
              {#if (data.pay.returnedMinutes ?? 0) > 0}
                <a class="pay-summary-tile" href={statementHref('returned', 'pay-activity-title')} data-pay-returned>
                  {paySummaryText(locale, 'returned', { hours: hoursFromMinutes(data.pay.returnedMinutes ?? 0) })}
                </a>
              {/if}
              {#each payRefundCurrencies as currency (currency)}
                {@const outstanding = (data.payOutstanding ?? []).find((row) => row.currency === currency)}
                {@const refunds = outstanding?.reimbursementMinor || '0'}
                <a class="pay-summary-tile" href={statementHref('refunds', 'pay-reimbursements-title', currency)}>
                  <span
                    >{paySummaryText(locale, 'refundsOwed')}{#if payRefundCurrencies.length > 1}
                      {' '}· {currency}{/if}</span
                  >
                  <strong>{paymentMoney(refunds, currency, documentLanguage(locale))}</strong>
                  <small>{paySummaryText(locale, 'refundsHint')}</small>
                </a>
                {#if outstanding?.recoverableMinor}
                  <a class="pay-summary-tile" href={statementHref('recoverable', 'pay-reimbursements-title', currency)}>
                    <span>{translate('Reimbursement overpayment')}</span>
                    <strong>{paymentMoney(outstanding.recoverableMinor, currency, documentLanguage(locale))}</strong>
                  </a>
                {/if}
              {/each}
            </div>
            {#if (data.pay.extras ?? []).length}
              <div class="pay-summary-extras" data-pay-extras={(data.pay.extras ?? []).length}>
                <!-- Answer 6 of 2026-12-04: his own extras as quantity x unit = total, in his
                     pay currency. Hourly pay stays hidden (rule of 2026-11-29). -->
                <strong>{extrasText(locale, 'extrasTitle')}</strong>
                <ul>
                  {#each data.pay.extras ?? [] as row, index (index)}
                    <li>
                      <span data-own-extra-line
                        >{ownExtraLine(locale, row)}{#if row.state === 'pending'}<small>{` · ${extrasText(locale, 'waiting')}`}</small>{/if}</span
                      >
                    </li>
                  {/each}
                </ul>
                <small class="form-help">{extrasText(locale, 'extrasHelpOwn')}</small>
              </div>
            {/if}
            <p class="form-help" data-pay-amounts-note>{paySummaryText(locale, 'amountsHidden')}</p>
          {:else}
          {#each data.pay.currencyBreakdown ?? [data.pay] as amount (amount.currency)}
            {@const owed = (data.payOutstanding ?? []).find((row) => row.currency === amount.currency)}
            {@const owedTotal = owed
              ? BigInt(owed.settlementMinor || '0') + BigInt(owed.reimbursementMinor || '0')
              : 0n}
            {#if (data.pay.currencyBreakdown?.length ?? 1) > 1}<h3 class="pay-summary-currency" data-pay-currency={amount.currency}>
                {payCurrencyHeading(locale, amount.currency)}
              </h3>{/if}
            <div class="pay-summary-grid">
              <a class="pay-summary-tile is-earned" href="{base}/app/time?lang={locale}">
                <span>{paySummaryText(locale, 'earned')}</span>
                <strong
                  >{paymentMoney(amount.estimatedApprovedMinor, amount.currency, documentLanguage(locale))}</strong
                >
                {#if (data.pay.currencyBreakdown?.length ?? 1) === 1}<small
                    >{paySummaryText(locale, 'earnedHint', {
                      hours: hoursFromMinutes(data.pay.approvedMinutes),
                    })}</small
                  >{/if}
              </a>
              <a class="pay-summary-tile" href="{base}/app/time?mode=week&lang={locale}">
                <span>{paySummaryText(locale, 'waiting')}</span>
                <strong
                  >{paymentMoney(
                    String(
                      BigInt(amount.estimatedPendingMinor || '0') +
                        BigInt(amount.pendingReimbursementMinor || '0'),
                    ),
                    amount.currency,
                    documentLanguage(locale),
                  )}</strong
                >
                <small>{paySummaryText(locale, 'waitingHint')}</small>
                {#if (data.pay.returnedMinutes ?? 0) > 0 && (data.pay.currencyBreakdown?.length ?? 1) === 1}<small
                    data-pay-returned
                    >{paySummaryText(locale, 'returned', {
                      hours: hoursFromMinutes(data.pay.returnedMinutes ?? 0),
                    })}</small
                  >{/if}
              </a>
              <a class="pay-summary-tile" href="{base}/app/expenses?lang={locale}">
                <span>{paySummaryText(locale, 'toReceive')}</span>
                <strong>{paymentMoney(String(owedTotal), amount.currency, documentLanguage(locale))}</strong>
                <small
                  >{owed && owedTotal > 0n
                    ? paySummaryText(locale, 'toReceiveHint', {
                        pay: paymentMoney(owed.settlementMinor, amount.currency, documentLanguage(locale)),
                        refunds: paymentMoney(
                          owed.reimbursementMinor,
                          amount.currency,
                          documentLanguage(locale),
                        ),
                      })
                    : paySummaryText(locale, 'nothingOwed')}</small
                >
              </a>
            </div>
            {#if BigInt(amount.estimatedApprovedMinor || '0') > 0n && BigInt(owed?.settlementMinor || '0') === 0n}
              <p class="form-help pay-summary-when" data-pay-payable-when>{paySummaryText(locale, 'payableWhen')}</p>
            {/if}
            {@const payExtras = (data.pay.extras ?? []).filter((row) => row.currency === amount.currency)}
            {#if payExtras.length}
              <div class="pay-summary-extras" data-pay-extras={payExtras.length}>
                <strong>{extrasText(locale, 'payExtras')}</strong>
                <ul>
                  {#each payExtras as row, index (index)}
                    <li>
                      <span
                        >{payExtraText(locale, row)}{#if row.state === 'pending'}<small>{` · ${extrasText(locale, 'waiting')}`}</small>{/if}</span
                      >
                      <strong>{paymentMoney(row.amountMinor ?? '0', row.currency ?? amount.currency, documentLanguage(locale))}</strong>
                    </li>
                  {/each}
                </ul>
              </div>
            {/if}
          {/each}
          {/if}
        </section>
        <!-- Review 2026-11-29 items 24/35: people who do not see pay amounts get a short page:
             summary, when they are paid, My hours, My refunds and one download. -->
        {#snippet payStatementExport()}
        <section class="record-list full pay-export-actions" aria-labelledby="pay-export-title">
          <div class="panel-title">
            <div>
              <h2 id="pay-export-title">
                {data.compensationHidden
                  ? paySummaryText(locale, 'statementTitle')
                  : translate('Worker statement')}
              </h2>
              <p class="form-help">
                {data.compensationHidden
                  ? paySummaryText(locale, 'downloadHint')
                  : translate(
                      'Download your own activity, compensation, settlement, and reimbursement statement for this period.',
                    )}
              </p>
            </div>
            <div class="record-actions">
              {#if pendingWorkerStatementRequest}
                <button
                  type="button"
                  class="preview-link"
                  disabled={workerStatementBusy}
                  onclick={() => void checkPendingWorkerStatementRequest()}
                  >{portalText(locale, 'problem.workerStatement.checkStatus')}</button
                >
                {#if workerStatementRequestChecked}
                  <button
                    type="button"
                    class="preview-link"
                    disabled={workerStatementBusy || workerStatementPolling}
                    onclick={() => void retrySameWorkerStatementRequest()}
                    >{portalText(locale, 'problem.workerStatement.retrySameRequest')}</button
                  >
                {/if}
              {:else}
                <button
                  type="button"
                  class="preview-link"
                  disabled={workerStatementBusy || workerStatementPolling}
                  aria-busy={workerStatementBusy || workerStatementPolling}
                  onclick={() => void requestWorkerStatement()}
                  >{workerStatementBusy || workerStatementPolling
                    ? billingFixText(locale, 'preparing')
                    : data.compensationHidden
                      ? paySummaryText(locale, 'download')
                      : translate('Generate report')}</button
                >
              {/if}
              {#each ['pdf', 'csv'] as format}
                {@const artifact = workerStatementArtifact(format as WorkerStatementFormat)}
                {#if artifact?.status === 'ready' && !workerStatementStatusUnknownIds.includes(artifact.artifactId)}
                  <a
                    class="preview-link"
                    aria-label={format === 'pdf'
                      ? translate('Download worker statement PDF')
                      : translate('Download worker statement CSV')}
                    aria-disabled={workerStatementDownloadBusy}
                    href={`${base}/app/api/worker-statement/artifacts/${encodeURIComponent(artifact.artifactId)}/download`}
                    onclick={(event) => void downloadWorkerStatement(event, artifact)}
                    onauxclick={(event) => {
                      if (event.button === 1) void downloadWorkerStatement(event, artifact);
                    }}>{translate(format.toUpperCase())} · {translate('Ready')}</a
                  >
                  {#if format === 'pdf'}
                    <button
                      type="button"
                      class="preview-link"
                      aria-expanded={workerStatementPreviewId === artifact.artifactId}
                      onclick={() => {
                        workerStatementPreviewId =
                          workerStatementPreviewId === artifact.artifactId
                            ? null
                            : artifact.artifactId;
                      }}
                      >{workerStatementPreviewId === artifact.artifactId
                        ? locale === 'es'
                          ? 'Cerrar vista previa'
                          : locale === 'pt'
                            ? 'Fechar prévia'
                            : 'Close PDF preview'
                        : locale === 'es'
                          ? 'Vista previa del PDF guardado'
                          : locale === 'pt'
                            ? 'Prévia do PDF salvo'
                            : 'Preview saved PDF'}</button
                    >
                  {/if}
                {:else if artifact}
                  <span
                    class="state-tag"
                    data-ui="status-badge"
                    data-variant={artifact.status === 'failed' ? 'danger' : 'warning'}
                    >{translate(format.toUpperCase())} · {workerStatementStatusUnknownIds.includes(
                      artifact.artifactId,
                    )
                      ? portalText(locale, 'problem.workerStatement.checkStatus')
                      : controlledValue('artifactState', artifact.status)}</span
                  >
                  {#if canRetryWorkerStatement(artifact)}
                    <button
                      type="button"
                      class="preview-link"
                      disabled={workerStatementBusy || workerStatementPolling}
                      onclick={() => void retryWorkerStatement(artifact)}
                      >{portalText(locale, 'problem.workerStatement.retryAction')}
                      {translate(format.toUpperCase())}</button
                    >
                  {/if}
                {/if}
              {/each}
            </div>
          </div>
          {#if workerStatementPreviewId && workerStatementArtifact('pdf')?.artifactId === workerStatementPreviewId && workerStatementArtifact('pdf')?.status === 'ready' && !workerStatementStatusUnknownIds.includes(workerStatementPreviewId)}
            <ActualPdfPreview
              src={`${base}/app/api/worker-statement/artifacts/${encodeURIComponent(workerStatementPreviewId)}/download`}
              {locale}
              onFailure={(payload, status, reference) =>
                showWorkerStatementProblem(
                  workerStatementDownloadProblem(payload, reference) ??
                    workerStatementDownloadFallback(
                      status === 401 ? 'signIn' : 'invalid',
                      reference,
                    ),
                  'download',
                )}
            />
            <p class="form-help">
              {locale === 'es'
                ? 'Los valores del extracto provienen de sus registros guardados. Revise las horas o los gastos de origen y genere una nueva versión para reflejar los cambios autorizados.'
                : locale === 'pt'
                  ? 'Os valores do demonstrativo vêm dos seus registros salvos. Revise as horas ou despesas de origem e gere uma nova versão para refletir alterações autorizadas.'
                  : 'Statement values come from your saved records. Review source time or expenses and generate a new version to reflect authorized changes.'}
              <a
                href={timeRangeHref(base, {
                  from: data.periodStart,
                  to: data.periodEnd,
                  canReview: canReviewTime(data.user.role),
                  lang: locale,
                })}
                >{translate('Time')}</a
              >
              ·
              <a
                href={`${base}/app/expenses?from=${encodeURIComponent(data.periodStart ?? '')}&to=${encodeURIComponent(data.periodEnd ?? '')}`}
                >{translate('Expenses')}</a
              >
            </p>
          {/if}
          {#if workerStatementProblem}
            <ProblemNotice
              problem={workerStatementProblem.code === 'WORKER_STATEMENT_DOWNLOAD_STATUS_UNKNOWN'
                ? { ...workerStatementProblem, remedies: [] }
                : workerStatementProblem}
              {locale}
              kind={!workerStatementDownloadFailure &&
              (workerStatementProblem.code === 'WORKER_STATEMENT_NETWORK_UNCERTAIN' ||
                workerStatementProblem.code === 'WORKER_STATEMENT_SERVICE_UNAVAILABLE')
                ? 'service'
                : 'error'}
              remedyLinks={{
                review_my_pay: {
                  label: portalText(locale, 'problem.workerStatement.checkStatus'),
                  href: workerStatementPeriodHref,
                },
                check_statement_status: {
                  label: portalText(locale, 'problem.workerStatement.checkStatus'),
                  href: workerStatementPeriodHref,
                },
                retry_statement: {
                  label: portalText(locale, 'problem.workerStatement.retryAction'),
                },
                retry_download: {
                  label: portalText(locale, 'problem.expenseExport.retryDownload'),
                },
                contact_finance_owner: { label: portalText(locale, 'problem.remedy.contactOwner') },
                sign_in: {
                  label: portalText(locale, 'problem.workerStatement.signInAgain'),
                  href: `${base}/app/login?lang=${encodeURIComponent(locale)}`,
                },
                review_workspace: {
                  label: portalText(locale, 'problem.workerStatement.returnToWork'),
                  href: `${base}/app?lang=${encodeURIComponent(locale)}`,
                },
              }}
            />
            {#if workerStatementProblem.code === 'WORKER_STATEMENT_DOWNLOAD_STATUS_UNKNOWN' && workerStatementDownloadFailedArtifactId}
              <button
                type="button"
                class="preview-link"
                disabled={workerStatementDownloadBusy}
                onclick={() => void checkWorkerStatementDownloadStatus()}
                >{portalText(locale, 'problem.workerStatement.checkStatus')}</button
              >
            {/if}
            {#if workerStatementDownloadFailedFormat && workerStatementProblem.remedies.some((remedy) => remedy.id === 'retry_download')}
              {@const artifact = workerStatementArtifact(workerStatementDownloadFailedFormat)}
              {#if artifact?.status === 'ready'}
                <button
                  type="button"
                  class="preview-link"
                  disabled={workerStatementDownloadBusy}
                  onclick={(event) => void downloadWorkerStatement(event, artifact)}
                  >{portalText(locale, 'problem.expenseExport.retryDownload')}</button
                >
              {/if}
            {/if}
          {:else if workerStatementBusy || workerStatementPolling}
            <p class="form-help" role="status" aria-live="polite">
              {portalText(locale, 'problem.workerStatement.queued')}
            </p>
          {:else if workerStatementArtifacts.some((artifact) => artifact.status === 'ready')}
            <p class="form-help" role="status" aria-live="polite">
              {portalText(locale, 'problem.workerStatement.ready')}
            </p>
          {/if}
        </section>
        {/snippet}
        {#snippet payActivityTable()}
        <section class="record-list full pay-activity" aria-labelledby="pay-activity-title">
          <div class="panel-title">
            <div>
              <h2 id="pay-activity-title">
                {data.compensationHidden
                  ? paySummaryText(locale, 'myHours')
                  : translate('Own activity detail')}
              </h2>
              <p class="form-help">
                {data.compensationHidden
                  ? paySummaryText(locale, 'myHoursHint')
                  : translate(
                      'Actual operational activity included in this period. Compensation interpretation remains governed by project rules.',
                    )}
              </p>
            </div>
            {#if ['approved', 'waiting', 'returned'].includes(payFocus)}
              <a href={statementHref('', 'pay-activity-title')}>{paySummaryText(locale, 'allActivities')}</a>
            {/if}
            <span>{payActivityRows.length} {translate(payActivityRows.length === 1 ? 'entry' : 'entries')}</span>
          </div>
          <TableRegion
            class="table-wrap worker-pay-table"
            mobileMode="scroll"
            label={translate('Own activity detail')}
          >
            <table>
              <caption class="sr-only">{translate('Own activity detail')}</caption>
              <thead>
                <tr>
                  <th>{translate('Date')}</th>
                  <th>{translate('Project')}</th>
                  <th>{translate('Category')}</th>
                  <th>{translate('Activity')}</th>
                  <th>{translate('Actual hours')}</th>
                  <th>{translate('Approval')}</th>
                </tr>
              </thead>
              <tbody>
                {#each payActivityRows as activity}
                  <tr>
                    <td><a href={`${base}/app/time/${encodeURIComponent(String(activity.id))}?lang=${locale}`}>{String(activity.date ?? '—')}</a></td>
                    <td
                      >{String(activity.projectNumber ?? '—')} · {String(
                        activity.projectName ?? '',
                      )}</td
                    >
                    <td>{controlledValue('category', activity.category)}</td>
                    <td title={String(activity.activitySummary ?? '')}
                      >{shortText(String(activity.activitySummary ?? '—'))}</td
                    >
                    <td>
                      {#if activity.startTime && activity.endTime}
                        <strong>{String(activity.startTime)} – {String(activity.endTime)}</strong
                        ><br />
                      {/if}
                      {hours(activity.actualMinutes ?? 0)}
                      {#if Number(activity.breakMinutes ?? 0) > 0}
                        {' '}· {translate('Break')}: {hoursFromMinutes(activity.breakMinutes)}
                      {/if}
                    </td>
                    <td>{controlledValue('status', activity.approvalState)}</td>
                  </tr>
                {:else}
                  <tr>
                    <td colspan="6">{translate('No activity recorded in this period.')}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </TableRegion>
        </section>
        <!-- Settlement amounts and states stay on the full view; the short view has "When you are paid". -->
        {#if !data.compensationHidden}
        <section class="record-list full pay-settlements">
          <div class="panel-title">
            <div>
              <h2>{translate('Settlement status')}</h2>
              <p>
                {translate(
                  'Your reviewed compensation, recorded actual payments and remaining balance. Finalizing a settlement is not proof of payment.',
                )}
              </p>
            </div>
            <span>{data.settlements?.length ?? 0}</span>
          </div>
          <TableRegion
            class="table-wrap worker-pay-table"
            mobileMode="scroll"
            label={translate('Settlement status')}
          >
            <table>
              <caption class="sr-only">{translate('Settlement status')}</caption>
              <thead>
                <tr>
                  <th>{translate('Project / period')}</th>
                  <th>{translate('Payment state')}</th>
                  <th>{translate('Expected payment')}</th>
                  <th>{translate('Latest actual payment')}</th>
                  {#if !data.compensationHidden}
                    <th>{translate('Reviewed settlement')}</th>
                    <th>{translate('Actual paid')}</th>
                    <th>{translate('Remaining')}</th>
                  {/if}
                </tr>
              </thead>
              <tbody>
                {#each data.settlements ?? [] as settlement}
                  <tr>
                    <td>
                      {#if payProjectOpens(settlement.projectId)}<a
                          class="project-progress-link"
                          href="{base}/app/projects/{String(settlement.projectId ?? '')}"
                        >
                          {String(settlement.projectNumber ?? '—')} · {String(
                            settlement.periodStart ?? '—',
                          )} → {String(settlement.periodEnd ?? '—')}
                        </a>{:else}{String(settlement.projectNumber ?? '—')} · {String(
                          settlement.periodStart ?? '—',
                        )} → {String(settlement.periodEnd ?? '—')}{/if}
                    </td>
                    <td>{controlledValue('status', settlement.paymentState ?? settlement.state)}</td
                    >
                    <td>{String(settlement.expectedPaymentOn ?? translate('Not scheduled'))}</td>
                    <td>{String(settlement.actualPaymentOn ?? translate('Not paid yet'))}</td>
                    {#if !data.compensationHidden}
                    <td
                      >{paymentMoney(
                        settlement.amountMinor,
                        String(settlement.currency),
                        documentLanguage(locale),
                      )}</td
                    >
                    <td
                      >{paymentMoney(
                        settlement.paidAmountMinor,
                        String(settlement.currency),
                        documentLanguage(locale),
                      )}</td
                    >
                    <td
                      >{paymentMoney(
                        settlement.remainingAmountMinor,
                        String(settlement.currency),
                        documentLanguage(locale),
                      )}</td
                    >
                    {/if}
                  </tr>
                {:else}
                  <tr>
                    <td colspan={data.compensationHidden ? 4 : 7}
                      >{translate('No compensation settlements in this period.')}</td
                    >
                  </tr>
                {/each}
              </tbody>
            </table>
          </TableRegion>
        </section>
        {/if}
        {/snippet}
        {#snippet payRefundTable()}
        <section
          class="record-list full pay-reimbursements"
          aria-labelledby="pay-reimbursements-title"
        >
          <div class="panel-title">
            <div>
              <h2 id="pay-reimbursements-title">
                {data.compensationHidden
                  ? paySummaryText(locale, 'myRefunds')
                  : translate('Reimbursement status')}
              </h2>
              <p>
                {data.compensationHidden
                  ? paySummaryText(locale, 'myRefundsHint')
                  : translate(
                      'Expected and actual reimbursement dates for your own approved expenses.',
                    )}
              </p>
            </div>
            {#if payFocus === 'refunds' || payFocus === 'recoverable'}
              <a href={statementHref('', 'pay-reimbursements-title')}>{paySummaryText(locale, 'allRefunds')}</a>
            {/if}
            <span>{payRefundRows.length} {translate(payRefundRows.length === 1 ? 'entry' : 'entries')}</span>
          </div>
          <TableRegion
            class="table-wrap worker-pay-table"
            mobileMode="scroll"
            label={translate('Reimbursement status')}
          >
            <table>
              <caption class="sr-only">{translate('Reimbursement status')}</caption>
              <thead>
                <tr>
                  <th>{translate('Date')}</th>
                  <th>{translate('Project')}</th>
                  <th>{translate('Vendor / category')}</th>
                  <th>{translate('State')}</th>
                  <th>{translate('Expected reimbursement')}</th>
                  <th>{translate('Actual reimbursement')}</th>
                  <th>{translate('Own amount')}</th>
                </tr>
              </thead>
              <tbody>
                {#each payRefundRows as expense}
                  <tr>
                    <td>{String(expense.spentOn ?? '—')}</td>
                    <td>{String(expense.projectNumber ?? '—')}</td>
                    <td
                      >{[
                        expense.vendor || shownExpenseDescription(expense.description, expense.category),
                        controlledValue('expenseCategory', expense.category),
                      ]
                        .filter(Boolean)
                        .join(' · ')}</td
                    >
                    <td
                      >{controlledValue(
                        'status',
                        // Not approved yet: say so (submitted, needs changes) instead of
                        // the refund's "Pending", which read like an approved refund.
                        ['approved', 'locked'].includes(String(expense.approvalState))
                          ? (expense.reimbursementState ?? expense.approvalState)
                          : expense.approvalState,
                      )}</td
                    >
                    <td>{String(expense.expectedReimbursementOn ?? translate('Not scheduled'))}</td>
                    <td>{expense.reimbursedAt ? String(expense.reimbursedAt).slice(0, 10) : translate('Not reimbursed yet')}</td>
                    <td>
                      <a href={`${base}/app/expenses/${encodeURIComponent(String(expense.id))}?lang=${locale}`}>
                        {paymentMoney(expense.reimbursementAmountMinor, String(expense.currency), documentLanguage(locale))}
                      </a>
                    </td>
                  </tr>
                {:else}
                  <tr>
                    <td colspan="7"
                      >{data.compensationHidden
                        ? paySummaryText(locale, 'noRefunds')
                        : translate('No reimbursable expenses in this period.')}</td
                    >
                  </tr>
                {/each}
              </tbody>
            </table>
          </TableRegion>
        </section>
        {/snippet}
        {#if data.compensationHidden}
          <section class="record-list full pay-periods" aria-labelledby="pay-periods-title" data-pay-periods>
            <div class="panel-title">
              <div>
                <h2 id="pay-periods-title">{paySummaryText(locale, 'payStatusTitle')}</h2>
                <p class="form-help">{paySummaryText(locale, 'payStatusHint')}</p>
              </div>
            </div>
            {#if (data.payPeriods ?? []).length}
              <ul class="pay-period-list">
                {#each data.payPeriods ?? [] as period (`${period.periodStart}:${period.periodEnd}`)}
                  <li data-pay-period-status={period.status}>
                    <strong>{periodRange(locale, period.periodStart, period.periodEnd)}</strong>
                    <span
                      class="state-tag"
                      data-ui="status-badge"
                      data-variant={period.status === 'paid'
                        ? 'success'
                        : period.status === 'reviewed'
                          ? 'neutral'
                          : 'warning'}
                      >{period.status === 'paid'
                        ? paySummaryText(locale, 'payStatusPaid', { date: payDay(period.date ?? '') })
                        : period.status === 'partly_paid'
                          ? paySummaryText(locale, 'payStatusPartly', { date: payDay(period.date ?? '') })
                          : period.status === 'scheduled'
                            ? paySummaryText(locale, 'payStatusScheduled', { date: payDay(period.date ?? '') })
                            : paySummaryText(locale, 'payStatusReviewed')}</span
                    >
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="form-help">{paySummaryText(locale, 'payStatusNone')}</p>
            {/if}
          </section>
          {@render payActivityTable()}
          {@render payRefundTable()}
          {@render payStatementExport()}
        {:else}
        <details class="pay-more">
          <summary>{paySummaryText(locale, 'details')}</summary>
        {@render payStatementExport()}
        <div class="finance-grid">
          {#each data.pay.currencyBreakdown ?? [data.pay] as amount}
            {@const currencyApprovedMinutes = data.pay.projectProgress
              ? data.pay.projectProgress
                  .filter((row) => row.currency === amount.currency)
                  .reduce((total, row) => total + Number(row.approvedMinutes ?? 0), 0)
              : (data.pay.currencyBreakdown?.length ?? 1) === 1
                ? data.pay.approvedMinutes
                : null}
            {#if !data.compensationHidden}<a href="{base}/app/time" class="metric metric-link">
              <span>{translate('APPROVED COMPENSATION')} · {amount.currency}</span><strong
                >{paymentMoney(
                  amount.estimatedApprovedMinor,
                  amount.currency,
                  documentLanguage(locale),
                )}</strong
              >
              {#if currencyApprovedMinutes !== null}
                <p>{translate('Approved hours')}: {hoursFromMinutes(currencyApprovedMinutes)}</p>
              {/if}
            </a>{/if}
            <a href="{base}/app/expenses" class="metric metric-link">
              <span>{translate('APPROVED REIMBURSEMENTS')} · {amount.currency}</span><strong
                >{paymentMoney(
                  amount.approvedReimbursementMinor,
                  amount.currency,
                  documentLanguage(locale),
                )}</strong
              >
              <p>
                {#if !data.compensationHidden}{translate('Estimated compensation awaiting approval:')}
                {paymentMoney(
                  amount.estimatedPendingMinor,
                  amount.currency,
                  documentLanguage(locale),
                )} · {/if}{translate('Estimated reimbursements awaiting approval:')}
                {paymentMoney(
                  amount.pendingReimbursementMinor,
                  amount.currency,
                  documentLanguage(locale),
                )}
              </p>
            </a>
          {/each}
        </div>
        <section class="record-list full" aria-label={translate('Payment still outstanding')}>
          <div class="panel-title">
            <div>
              <h2>{translate('Payment still outstanding')}</h2>
              <p>
                {translate(
                  'Reviewed compensation and approved expenses that have not been paid yet.',
                )}
              </p>
            </div>
          </div>
          {#each data.payOutstanding ?? [] as outstanding}
            <p>
              {#if !data.compensationHidden}{translate('Unpaid reviewed settlements:')}
              <strong
                >{paymentMoney(
                  outstanding.settlementMinor,
                  outstanding.currency,
                  documentLanguage(locale),
                )}</strong
              >
              · {/if}{translate('Approved reimbursements awaiting payment:')}
              <strong
                >{paymentMoney(
                  outstanding.reimbursementMinor,
                  outstanding.currency,
                  documentLanguage(locale),
                )}</strong
              >
              {#if outstanding.recoverableMinor}{' · '}{translate('Reimbursement overpayment')}: <strong>{paymentMoney(outstanding.recoverableMinor, outstanding.currency, documentLanguage(locale))}</strong>{/if}
            </p>
          {:else}
            <p>
              {translate(
                'No reviewed payments or approved reimbursements are outstanding in this period.',
              )}
            </p>
          {/each}
        </section>
        <section class="record-list full pay-detail">
          <div class="panel-title">
            <div>
              <h2>{translate('Compensation statement')}</h2>
              <p>
                {translate(data.pay.label ?? 'Estimate from approved and pending records')} ·
                {paySummaryText(locale, 'period', { start: payDay(data.periodStart), end: payDay(data.periodEnd) })}
              </p>
            </div>
          </div>
          <div class="detail-grid">
            <a href="{base}/app/time" class="detail-grid-link">
              <span>{translate('Approved actual time')}</span><strong
                >{hours(data.pay.approvedMinutes)}</strong
              >
            </a>
            <a href="{base}/app/time" class="detail-grid-link">
              <span>{translate('Pending actual time')}</span><strong
                >{hours(data.pay.pendingMinutes)}</strong
              >
            </a>
            <a href="{base}/app/time" class="detail-grid-link">
              <span>{translate('Daily guarantee coverage')}</span><strong
                >{hours(data.pay.guaranteedMinutes ?? 0)}</strong
              >
            </a>
            <a href="{base}/app/projects" class="detail-grid-link">
              <span>{translate('Projects included')}</span><strong
                >{data.pay.projectIds?.length ?? 0}</strong
              >
            </a>
          </div>
          <div class="statement-note">
            {#if (data.pay.missingCompensationRules ?? 0) > 0}
              <ProblemNotice
                problem={missingCompensationRuleProblem(data.pay.missingCompensationRules ?? 0)}
                kind="warning"
                title={translate('Review required')}
                remedyLinks={{
                  contact_finance_owner: { label: translate('Contact Finance or an owner') },
                }}
              />
            {/if}
          </div>
        </section>
        <section class="record-list full pay-detail">
          <div class="panel-title">
            <div>
              <h2>{translate('Assignment progress')}</h2>
              <p>
                {translate(
                  'Optional planning context only; actual and approved time remain the source of compensation.',
                )}
              </p>
            </div>
            <span
              >{(data.pay.projectProgress?.length ?? 0) === 1
                ? `1 ${translate('Project').toLocaleLowerCase()}`
                : `${data.pay.projectProgress?.length ?? 0} ${translate('projects')}`}</span
            >
          </div>
          <TableRegion
            class="table-wrap worker-pay-table"
            mobileMode="scroll"
            label={translate('Assignment progress')}
          >
            <table>
              <thead
                ><tr
                  ><th>{translate('Project')}</th><th>{translate('Actual')}</th><th
                    >{translate('Approved')}</th
                  ><th>{translate('Pending')}</th><th>{translate('Planned')}</th><th
                    >{translate('Remaining')}</th
                  >{#if !data.compensationHidden}<th>{translate('Approved estimate')}</th><th
                      >{translate('Pending estimate')}</th
                    >{/if}</tr
                ></thead
              >
              <tbody
                >{#each data.pay.projectProgress ?? [] as row}<tr
                    ><td
                      >{#if payProjectOpens(row.projectId)}<a
                          href="{base}/app/projects/{String(row.projectId ?? '')}"
                          class="project-progress-link"
                          >{String(row.projectNumber)} · {String(row.projectName)}</a
                        >{:else}{String(row.projectNumber)} · {String(row.projectName)}{/if}</td
                    ><td>{hours(row.actualMinutes ?? 0)}</td><td
                      >{hours(row.approvedMinutes ?? 0)}</td
                    ><td>{hours(row.pendingMinutes ?? 0)}</td><td
                      >{row.plannedMinutes === null ? '—' : hours(row.plannedMinutes)}</td
                    ><td>{row.hoursRemaining === null ? '—' : hours(row.hoursRemaining)}</td
                    >{#if !data.compensationHidden}<td
                        >{paymentMoney(
                          String(row.estimatedApprovedMinor),
                          String(row.currency),
                          documentLanguage(locale),
                        )}</td
                      ><td
                        >{paymentMoney(
                          String(row.estimatedPendingMinor),
                          String(row.currency),
                          documentLanguage(locale),
                        )}</td
                      >{/if}</tr
                  >{:else}<tr
                    ><td colspan={data.compensationHidden ? 6 : 8}
                      >{translate('No assignment progress is available.')}</td
                    ></tr
                  >{/each}</tbody
              >
            </table>
          </TableRegion>
        </section>
        {@render payActivityTable()}
        {@render payRefundTable()}
        </details>
        {/if}
      {/if}
    {:else if data.section === 'projects' && projectDirectoryView === 'clients'}
      <ClientDirectorySection
        {form}
        directory={data.clientDirectory}
        clients={data.clients ?? []}
        contacts={data.contacts ?? []}
        projects={data.projects ?? []}
        canManageContacts={canManageClientContacts}
        canDeletePermanently={data.user.role === 'owner_admin'}
        calendarEntries={data.calendarEntries ?? []}
        calendarMonth={data.calendarMonth ?? ''}
        canViewWorkCalendar={data.canViewWorkCalendar ?? false}
        calendarLocale={locale}
        {translate}
        {controlledValue}
      />
    {:else if data.section === 'projects' && projectDirectoryView === 'team'}
      <TeamDirectorySection
        {form}
        suppliers={data.suppliers ?? []}
        workers={data.workers ?? []}
        assignments={data.assignments ?? []}
        projects={data.projects ?? []}
        teamStats={data.teamStats ?? []}
        teamWeekStart={data.teamWeekStart ?? ''}
        mailboxLinkedIds={data.mailboxLinkedIds ?? []}
        personPayRules={data.personPayRules ?? []}
        personPayInterval={data.personPayInterval ?? null}
        personAssignModes={data.personAssignModes ?? {}}
        skills={data.allSkills ?? []}
        workerSkills={data.workerSkills ?? []}
        viewerRole={data.user.role ?? ''}
        {locale}
        mailboxes={mailboxData.mailboxes}
        mailboxDirectoryStatus={mailboxData.mailboxDirectoryStatus}
        mailboxDirectoryError={mailboxData.mailboxDirectoryError}
        mailboxDirectory={mailboxData.mailboxDirectory ?? null}
        peopleDirectory={mailboxData.peopleDirectory ?? null}
        nameFixWorkers={mailboxData.nameFixWorkers ?? null}
        existingPeople={mailboxData.existingPeople ?? null}
        {canManageMail}
        {canonicalOwner}
        canManageTeam={canManageTeamDirectory}
        currentUserId={data.user.id}
        {invitationPath}
        invitations={data.invitations ?? []}
        {translate}
        {controlledValue}
      />
    {:else if data.section === 'projects' && data.user.role === 'project_manager'}
      <ProjectSection
        {base}
        {locale}
        {form}
        projects={availableProjects}
        workers={(data.workers ?? []).filter((worker) => worker.role === 'worker')}
        assignments={data.assignments ?? []}
        expertise={data.allSkills ?? []}
        workerExpertise={data.workerSkills ?? []}
        peopleLoaded={data.projectPeopleLoaded !== false && data.projectAssignmentsLoaded !== false}
        assignmentCounts={data.projectAssignmentCounts ?? {}}
        role={data.user.role}
        capabilities={{
          canCreateProject: false,
          canTransitionProject: false,
          canManageClients: false,
          canManageAssignments: canManageAssignmentControls,
        }}
        getProjectLifecycleActions={projectLifecycleActions}
        {translate}
        {controlledValue}
      />
    {:else if data.section === 'projects'}
      <div class="management-stack" bind:this={projectManagementRoot}>
        {#if canManageProjects}
          <nav class="project-toolbar" aria-label={translate('Project management actions')}>
            <button
              type="button"
              class="primary-button"
              class:active={projectWorkflow === 'new-project'}
              aria-current={projectWorkflow === 'new-project' ? 'step' : undefined}
              data-project-primary-action
              onclick={() => openProjectWorkflow('new-project')}
              >{projectCopy(locale, 'newProject')}</button
            >
            <button
              type="button"
              class="secondary-button"
              class:active={projectWorkflow === 'new-client'}
              onclick={() => openProjectWorkflow('new-client')}
              >{projectCopy(locale, 'newClient')}</button
            >
            <a class="secondary-button" href={href('projects') + '?view=clients'}
              >{projectCopy(locale, 'clients')}</a
            >
            {#if projectWorkflow}
              <button type="button" class="secondary-button" onclick={showProjectList}
                >{projectCopy(locale, 'closeForm')}</button
              >
            {/if}
          </nav>
          {#if projectWorkflow === 'new-client'}
            <section
              id="new-client"
              class="admin-details project-workflow-panel"
              data-project-workflow="new-client"
              tabindex="-1"
            >
              <form
                use:dirtyFormGuard
                bind:this={ownerClientForm}
                method="POST"
                action="?/createClient"
                class="admin-form-grid"
                use:formValidation
              >
                <h2>{translate('Create client')}</h2>
                {#if clientFormResult?.success && clientFormResult.clientId}
                  <div class="form-help wide-field" role="status">
                    <strong>{actionFeedback}</strong>
                    <a
                      class="secondary-button"
                      href={`${base}/app/projects?action=update-client&client=${encodeURIComponent(clientFormResult.clientId)}`}
                      >{translate('Edit client')} {clientFormResult.clientNumber ?? ''}</a
                    >
                  </div>
                {/if}
                {#if clientProblem}
                  <ProblemNotice
                    problem={clientProblem}
                    class="wide-field"
                    remedyLinks={globalRemedyLinks}
                  />
                {/if}
                {#if Object.keys(clientFieldErrors).length > 0 && !clientProblem}
                  <div class="form-help wide-field" role="alert" data-client-field-errors>
                    <strong>{translate('Review these client fields')}</strong>
                    <ul>
                      {#each Object.entries(clientFieldErrors) as [field, messages]}
                        <li>
                          {clientFieldLabel(field)}: {(messages ?? []).map(translate).join(' · ')}
                        </li>
                      {/each}
                    </ul>
                  </div>
                {/if}
                <label
                  >{translate('Legal name')}<input
                    name="legalName"
                    minlength="2"
                    value={clientFormValue('legalName')}
                    required
                  /></label
                ><label
                  >{translate('Display name')}<input
                    name="displayName"
                    minlength="2"
                    value={clientFormValue('displayName')}
                    required
                  /></label
                ><label
                  >{projectCopy(locale, 'clientCode')}<input
                    name="clientCode"
                    maxlength="40"
                    value={clientFormValue('clientCode')}
                  /><small>{projectCopy(locale, 'clientCodeHint')}</small></label
                ><label
                  >{translate('Currency')}<CurrencySelect value={clientFormValue('currency', 'USD')} {locale} /></label
                ><TimezoneSelect
                  name="timezone"
                  label={projectCopy(locale, 'clientTimezone')}
                  value={clientFormValue('timezone', 'America/New_York')}
                  {locale}
                /><label
                  >{translate('Billing contact name')}<input
                    name="billingContactName"
                    minlength="2"
                    value={clientFormValue('billingContactName')}
                  /><small>{translate('Required when no billing email is provided')}</small></label
                ><label
                  >{translate('Billing contact email')}<input
                    name="billingEmail"
                    type="email"
                    value={clientFormValue('billingEmail')}
                  /></label
                ><label class="wide-field"
                  >{translate('Billing address')}<textarea
                    name="billingAddress"
                    rows="3"
                    minlength="5"
                    required>{clientFormValue('billingAddress')}</textarea
                  ></label
                ><label
                  >{translate('Payment terms (days)')}<input
                    name="paymentTermsDays"
                    type="number"
                    min="0"
                    max="365"
                    value={clientFormValue('paymentTermsDays', '30')}
                    required
                  /></label
                ><label
                  >{projectCopy(locale, 'clientPo')}<input
                    name="poReference"
                    value={clientFormValue('poReference')}
                  /><small>{projectCopy(locale, 'clientPoHint')}</small></label
                ><label class="wide-field"
                  >{translate('Notes')}<textarea name="notes" rows="2"
                    >{clientFormValue('notes')}</textarea
                  ></label
                >
                <button>{translate('Create client')}</button>
              </form>
            </section>
          {/if}
          {#if projectWorkflow === 'update-client'}
            <section
              class="admin-details project-workflow-panel"
              data-project-workflow="update-client"
              tabindex="-1"
            >
              <p class="form-help">
                {translate(
                  "Each editor carries the record version it displayed. A stale submission is rejected so another administrator's changes are not overwritten.",
                )}
              </p>
              {#each (data.clients ?? []).filter((client) => !$page.url.searchParams.get('client') || String(client.id) === $page.url.searchParams.get('client')) as client}
                <form
                  use:dirtyFormGuard
                  method="POST"
                  action="?/updateClient"
                  class="admin-form-grid client-edit-form"
                >
                  <input type="hidden" name="clientId" value={client.id} />
                  <input type="hidden" name="version" value={client.version ?? 1} />
                  <h3 class="wide-field">{client.client_number} · {client.display_name}</h3>
                  {#if !client.billing_address}
                    <p class="form-help wide-field">
                      {translate(
                        'Billing address is missing on this existing record. Enter the real address before saving; the interface will not invent one.',
                      )}
                    </p>
                  {/if}
                  <label
                    >{translate('Legal name')}<input
                      name="legalName"
                      value={String(client.legal_name ?? '')}
                      required
                    /></label
                  >
                  <label
                    >{translate('Display name')}<input
                      name="displayName"
                      value={String(client.display_name ?? '')}
                      required
                    /></label
                  >
                  <label
                    >{projectCopy(locale, 'clientCode')}<input
                      name="clientCode"
                      value={String(client.client_code ?? '')}
                      maxlength="40"
                    /><small>{projectCopy(locale, 'clientCodeHint')}</small></label
                  >
                  <label
                    >{translate('Currency')}<CurrencySelect value={String(client.currency ?? 'USD')} {locale} /></label
                  >
                  <TimezoneSelect
                    name="timezone"
                    label={projectCopy(locale, 'clientTimezone')}
                    value={String(client.timezone ?? '')}
                    {locale}
                  />
                  <label
                    >{translate('Billing contact name')}<input
                      name="billingContactName"
                      value={String(client.billing_contact_name ?? '')}
                    /></label
                  >
                  <label
                    >{translate('Billing contact email')}<input
                      name="billingEmail"
                      type="email"
                      value={String(client.billing_email ?? '')}
                    /></label
                  >
                  <label class="wide-field"
                    >{translate('Billing address')}<textarea name="billingAddress" rows="3" required
                      >{String(client.billing_address ?? '')}</textarea
                    ></label
                  >
                  <label
                    >{translate('Payment terms (days)')}<input
                      type="number"
                      name="paymentTermsDays"
                      min="0"
                      max="365"
                      value={client.payment_terms_days ?? 30}
                      required
                    /></label
                  >
                  <label
                    >{projectCopy(locale, 'clientPo')}<input
                      name="poReference"
                      value={String(client.po_reference ?? '')}
                    /><small>{projectCopy(locale, 'clientPoHint')}</small></label
                  >
                  <label class="wide-field"
                    >{translate('Notes')}<textarea name="notes" rows="2"
                      >{String(client.notes ?? '')}</textarea
                    ></label
                  >
                  <button>{translate('Update client')}</button>
                </form>
              {:else}
                <p class="empty">{translate('No clients recorded.')}</p>
              {/each}
            </section>
          {/if}
          {#if projectWorkflow === 'new-project'}
            <section
              id="new-project"
              data-navigation-align="start"
              class="admin-details project-workflow-panel"
              data-project-workflow="new-project"
              tabindex="-1"
            >
              {#if createdProject}
                <ProjectSetupNextSteps
                  {base}
                  projectId={createdProject.id}
                  projectNumber={createdProject.number}
                  initialAssignmentCount={createdProject.initialAssignmentCount}
                  canAssignWorkers={canManageAssignmentControls}
                  {translate}
                />
              {/if}
              {#if !createdProject}
                <ProjectCreateForm
                  clients={activeClients}
                  offices={data.projectOfficeChoices ?? []}
                  copySources={data.projectSettingsCopyChoices ?? []}
                  contacts={data.contacts ?? []}
                  workers={data.workers ?? []}
                  values={projectFormValues}
                  errors={projectFieldErrors}
                  initialClientId={$page.url.searchParams.get('client') ?? ''}
                  canAssignWorkers={data.user.role === 'owner_admin'}
                  {locale}
                  {translate}
                  fieldLabel={projectFieldLabel}
                />
              {/if}
            </section>
          {/if}
          {#if canManageAssignmentControls}
            {#if projectWorkflow === 'assign-worker'}
              <section
                id="project-assignment"
                class="admin-details project-workflow-panel"
                data-project-workflow="assign-worker"
                tabindex="-1"
              >
                <form
                  use:dirtyFormGuard
                  bind:this={ownerAssignmentForm}
                  use:formValidation
                  method="POST"
                  action="?/assignWorker"
                  class="admin-form-grid"
                >
                  <h2>{translate('Assign worker')}</h2>
                  {#if assignmentProblem}
                    <ProblemNotice
                      problem={assignmentProblem}
                      class="wide-field"
                      status={assignmentProblem.params.status
                        ? portalText(locale, 'Current status: {status}', {
                            status: controlledValue('status', assignmentProblem.params.status),
                          })
                        : undefined}
                      remedyLinks={assignmentRemedyLinks}
                    />
                  {:else if assignmentAdvanceProblem}
                    <ProblemNotice
                      problem={assignmentAdvanceProblem}
                      kind="warning"
                      class="wide-field"
                      status={portalText(locale, 'Current status: {status}', {
                        status: controlledValue('status', assignmentSelectedProject?.status),
                      })}
                      remedyLinks={assignmentRemedyLinks}
                    />
                  {/if}
                  <label
                    >{translate('Project')}<select
                      name="projectId"
                      bind:value={assignmentSelectedProjectId}
                      required
                      ><option value="">{translate('Select project')}</option
                      >{#each assignmentProjectOptions as project}<option
                          value={project.id}
                          disabled={!['active', 'planned', 'paused'].includes(
                            String(project.status),
                          )}
                          >{!['active', 'planned', 'paused'].includes(String(project.status))
                            ? portalText(locale, 'problem.project.unavailableOption', {
                                projectName: String(project.name),
                                status: controlledValue('status', project.status),
                              })
                            : `${project.project_number} · ${project.name}`}</option
                        >{/each}</select
                    ></label
                  >
                  {#if assignmentSelectedProject}
                    <p class="form-help wide-field">
                      {translate('Start date')}: {String(
                        assignmentSelectedProject.start_date ?? '—',
                      )} ·
                      {translate('Planned end date (optional)')}: {String(
                        assignmentSelectedProject.planned_end_date ?? '—',
                      )}
                      <a
                        href={`${base}/app/projects/${encodeURIComponent(assignmentSelectedProjectId)}?tab=work`}
                        >{translate('Open project')}</a
                      >
                    </p>
                  {/if}
                  <ExpertiseWorkerSelect
                    workers={data.workers ?? []}
                    expertise={data.allSkills ?? []}
                    workerExpertise={data.workerSkills ?? []}
                    selectedWorkerId={assignmentFormValue(
                      'workerId',
                      $page.url.searchParams.get('worker') ?? '',
                    )}
                    {translate}
                  /><label
                    >{translate('Role')}<input
                      name="assignmentRole"
                      value="worker"
                      readonly
                      required
                    /></label
                  ><label
                    >{translate('Starts on')}<input
                      name="startsOn"
                      type="date"
                      bind:value={ownerAssignmentStartsOn}
                      required
                    /></label
                  ><label
                    >{translate('Ends on (optional)')}<input
                      name="endsOn"
                      type="date"
                      bind:value={ownerAssignmentEndsOn}
                    /></label
                  >
                  {#if data.user.role === 'owner_admin'}
                    <h3 class="wide-field">{translate('Finance configuration')}</h3>
                    <p class="form-help wide-field">
                      {translate(
                        'Enter the authorized internal hourly cost and worker compensation in this project’s currency. Check the effective dates before assigning.',
                      )}
                    </p>
                    <p class="form-help wide-field">
                      {translate('Project currency')}: {assignmentProjectCurrency ||
                        translate('Select project')}
                    </p>
                    <label class="check wide-field"
                      ><input
                        name="useProjectDefaults"
                        type="checkbox"
                        value="on"
                        bind:checked={ownerUseProjectDefaults}
                        onchange={() => {
                          if (ownerUseProjectDefaults) ownerUseExistingFinanceRules = false;
                        }}
                      />{translate('Use saved project defaults for this assignment')}</label
                    >
                    <p class="form-help wide-field">
                      {translate(
                        'The saved project defaults will be copied into this assignment. Future project changes preserve this agreement.',
                      )}
                    </p>
                    <label class="check wide-field">
                      <input
                        name="useExistingFinanceRules"
                        type="checkbox"
                        value="on"
                        bind:checked={ownerUseExistingFinanceRules}
                        onchange={() => {
                          if (ownerUseExistingFinanceRules) ownerUseProjectDefaults = false;
                        }}
                      />
                      {translate(
                        'Use existing authorized finance rules for this worker and assignment dates',
                      )}
                    </label>
                    {#if ownerUseExistingFinanceRules}
                      <p class="form-help wide-field">
                        {translate(
                          'Both internal cost and compensation rules must cover every assignment date in the project currency.',
                        )}
                        {#if assignmentSelectedProjectId}
                          <a
                            href={`${base}/app/finance?view=commercial&project=${encodeURIComponent(assignmentSelectedProjectId)}`}
                            target="_blank"
                            rel="noopener noreferrer">{translate('Open finance configuration')}</a
                          >
                        {/if}
                      </p>
                    {/if}
                    <label>
                      {translate('Internal hourly cost')} ({assignmentProjectCurrency ||
                        translate('Project currency')})
                      <input
                        name="internalCostHourlyRate"
                        type="text"
                        inputmode="decimal"
                        autocomplete="off"
                        placeholder="0.00"
                        value={assignmentFormValue('internalCostHourlyRate')}
                        required={!ownerUseExistingFinanceRules && !ownerUseProjectDefaults}
                        disabled={ownerUseExistingFinanceRules || ownerUseProjectDefaults}
                      />
                    </label>
                    <label>
                      {translate('Worker compensation method')}
                      <select
                        name="compensationBasis"
                        required={!ownerUseExistingFinanceRules && !ownerUseProjectDefaults}
                        disabled={ownerUseExistingFinanceRules || ownerUseProjectDefaults}
                      >
                        <option
                          value="hourly"
                          selected={assignmentFormValue('compensationBasis', 'hourly') === 'hourly'}
                          >{translate('Hourly')}</option
                        >
                        <option
                          value="daily"
                          selected={assignmentFormValue('compensationBasis') === 'daily'}
                          >{translate('Daily')}</option
                        >
                      </select>
                    </label>
                    <label>
                      {translate('Compensation rate')} ({assignmentProjectCurrency ||
                        translate('Project currency')})
                      <input
                        name="compensationRate"
                        type="text"
                        inputmode="decimal"
                        autocomplete="off"
                        placeholder="0.00"
                        value={assignmentFormValue('compensationRate')}
                        required={!ownerUseExistingFinanceRules && !ownerUseProjectDefaults}
                        disabled={ownerUseExistingFinanceRules || ownerUseProjectDefaults}
                      />
                    </label>
                    <label>
                      {translate('Finance effective from')}
                      <input
                        name="financeEffectiveFrom"
                        type="date"
                        value={ownerAssignmentStartsOn}
                        readonly
                        required={!ownerUseExistingFinanceRules && !ownerUseProjectDefaults}
                        disabled={ownerUseExistingFinanceRules || ownerUseProjectDefaults}
                      />
                    </label>
                    <label>
                      {translate('Finance effective to (optional)')}
                      <input
                        name="financeEffectiveTo"
                        type="date"
                        value={ownerAssignmentEndsOn}
                        readonly
                        disabled={ownerUseExistingFinanceRules || ownerUseProjectDefaults}
                      />
                    </label>
                    <label class="wide-field">
                      {translate('Finance notes (optional)')}
                      <textarea
                        name="financeNotes"
                        maxlength="2000"
                        rows="3"
                        disabled={ownerUseExistingFinanceRules || ownerUseProjectDefaults}
                        >{assignmentFormValue('financeNotes')}</textarea
                      >
                    </label>
                  {:else}
                    <p class="form-help wide-field">
                      {translate(
                        'Before you assign this worker, ask the project owner to set cost and compensation terms for these dates. The assignment is blocked until setup is complete.',
                      )}
                    </p>
                  {/if}
                  <button disabled={assignmentProjectUnavailable}>{translate('Assign')}</button>
                </form>
              </section>
            {/if}
            {#if projectWorkflow === 'update-assignment'}
              <section
                id="project-assignment-list"
                class="admin-details project-workflow-panel"
                data-project-workflow="update-assignment"
                tabindex="-1"
              >
                <h2>{translate('Update assignment')}</h2>
                {#if assignmentEditProblem && assignmentEditForm?.actionName === 'updateAssignment'}
                  <ProblemNotice
                    problem={assignmentEditProblem}
                    remedyLinks={assignmentRemedyLinks}
                  />
                {/if}
                {#each (data.assignments ?? []).filter((assignment) => assignment.status === 'active' && (!projectWorkflowPage.url.searchParams.get('worker') || String(assignment.worker_id ?? assignment.user_id) === projectWorkflowPage.url.searchParams.get('worker')) && (!projectWorkflowPage.url.searchParams.get('project') || String(assignment.project_id) === projectWorkflowPage.url.searchParams.get('project'))) as assignment}
                  <form
                    use:dirtyFormGuard
                    method="POST"
                    action={assignmentFormAction(projectWorkflowPage.url, 'updateAssignment')}
                    class="admin-form-grid assignment-edit-form"
                    data-action="updateAssignment"
                    data-assignment-id={assignment.id}
                    use:formValidation
                  >
                    <input type="hidden" name="assignmentId" value={assignment.id} />
                    <input
                      type="hidden"
                      name="version"
                      value={assignmentEditValue(
                        'version',
                        assignment.id,
                        String(assignment.version ?? 1),
                      )}
                    />
                    <p class="form-help wide-field">
                      {assignment.project_number} · {assignment.project_name} · {personDisplayName(assignment.worker_name)}
                    </p>
                    <label
                      >{translate('Starts on')}<input
                        name="startsOn"
                        type="date"
                        value={assignmentEditValue(
                          'startsOn',
                          assignment.id,
                          String(assignment.starts_on ?? ''),
                        )}
                        required
                      /></label
                    >
                    <label
                      >{translate('Ends on')}<input
                        name="endsOn"
                        type="date"
                        value={assignmentEditValue(
                          'endsOn',
                          assignment.id,
                          String(assignment.ends_on ?? ''),
                        )}
                      /></label
                    >
                    {#if String(assignment.assignment_role ?? 'worker') !== 'supplier_coordinator'}
                      {@const roleValue = assignmentEditValue(
                        'assignmentRole',
                        assignment.id,
                        String(assignment.assignment_role ?? 'worker'),
                      )}
                      <label
                        >{translate('Role')}<select name="assignmentRole" data-assignment-role>
                          <option value="worker" selected={roleValue === 'worker'}
                            >{translate('Worker')}</option
                          >
                          {#if assignment.worker_account_role === 'project_manager' || assignment.assignment_role === 'project_manager'}
                            <option value="project_manager" selected={roleValue === 'project_manager'}
                              >{translate('Project manager')}</option
                            >
                          {/if}
                        </select></label
                      >
                    {/if}
                    <ProjectBudgetInput
                      name="plannedMinutes"
                      label={translate('Planned hours')}
                      value={assignmentEditValue(
                        'plannedMinutes',
                        assignment.id,
                        String(assignment.planned_minutes ?? ''),
                      )}
                      kind="hours"
                    />
                    <label class="check"
                      ><input type="hidden" name="canReviewPresent" value="1" /><input
                        name="canReview"
                        type="checkbox"
                        checked={assignmentEditForm?.actionName === 'updateAssignment' &&
                        String(assignmentEditForm.values?.assignmentId ?? '') ===
                          String(assignment.id)
                          ? assignmentEditForm.values?.canReview === 'on'
                          : Boolean(assignment.can_review)}
                      />
                      {translate('Can review')}</label
                    >
                    <button>{translate('Update assignment')}</button>
                  </form>
                {:else}<p class="empty">{translate('No active assignments to edit.')}</p>{/each}
              </section>
            {/if}
            {#if projectWorkflow === 'remove-assignment'}
              <section
                id="project-assignment-list"
                class="admin-details project-workflow-panel"
                data-project-workflow="remove-assignment"
                tabindex="-1"
              >
                <h2>{translate('Remove assignment')}</h2>
                {#if assignmentEditProblem && assignmentEditForm?.actionName === 'removeAssignment'}
                  <ProblemNotice
                    problem={assignmentEditProblem}
                    remedyLinks={assignmentRemedyLinks}
                  />
                {/if}
                <p class="form-help">
                  {translate(
                    'Removal ends the assignment and preserves its historical row. It never hard-deletes project history.',
                  )}
                </p>
                {#each (data.assignments ?? []).filter((assignment) => assignment.status === 'active' && (!projectWorkflowPage.url.searchParams.get('worker') || String(assignment.worker_id ?? assignment.user_id) === projectWorkflowPage.url.searchParams.get('worker')) && (!projectWorkflowPage.url.searchParams.get('project') || String(assignment.project_id) === projectWorkflowPage.url.searchParams.get('project'))) as assignment}
                  <form
                    use:dirtyFormGuard
                    method="POST"
                    action={assignmentFormAction(projectWorkflowPage.url, 'removeAssignment')}
                    class="admin-form-grid assignment-remove-form"
                    data-action="removeAssignment"
                    data-assignment-id={assignment.id}
                    use:formValidation
                  >
                    <input type="hidden" name="assignmentId" value={assignment.id} />
                    <input
                      type="hidden"
                      name="version"
                      value={assignmentEditValue(
                        'version',
                        assignment.id,
                        String(assignment.version ?? 1),
                      )}
                    />
                    <p class="form-help wide-field">
                      {assignment.project_number} · {assignment.project_name} · {personDisplayName(assignment.worker_name)}
                    </p>
                    <label
                      >{translate('End date')}<input
                        name="endsOn"
                        type="date"
                        min={String(assignment.starts_on ?? '')}
                        max={data.assignmentToday}
                        disabled={Boolean(
                          data.assignmentToday &&
                          String(assignment.starts_on ?? '') > data.assignmentToday,
                        )}
                        value={assignmentEditValue(
                          'endsOn',
                          assignment.id,
                          data.assignmentToday &&
                            String(assignment.ends_on ?? '') <= data.assignmentToday
                            ? String(assignment.ends_on ?? '')
                            : '',
                        )}
                      /></label
                    >
                    <p class="form-help wide-field">
                      {translate(
                        data.assignmentToday &&
                          String(assignment.starts_on ?? '') > data.assignmentToday
                          ? 'This future assignment will be cancelled before it starts.'
                          : 'Leave the end date blank to remove access today, or choose an earlier date within the assignment.',
                      )}
                    </p>
                    <label class="wide-field"
                      >{translate('Removal reason')}<input
                        name="reason"
                        maxlength="2000"
                        value={assignmentEditValue('reason', assignment.id)}
                      /></label
                    >
                    <button class="danger">{translate('Remove assignment')}</button>
                  </form>
                {:else}<p class="empty">{translate('No active assignments to remove.')}</p>{/each}
              </section>
            {/if}
          {/if}
        {/if}
        <div id="project-register" tabindex="-1">
          <SectionCard
            title={translate('Authorized projects')}
            collapsible
            expanded={!projectWorkflow}
            class="record-list full"
          >
            <RecordBrowser
              rows={projectRegisterRows}
              bind:visible={projectRegisterPage}
              focusId={$page.url.hash.startsWith('#project-register-')
                ? $page.url.hash.slice('#project-register-'.length)
                : ''}
              {translate}
              statusLabel={(value) => controlledValue('status', value)}
              label="Project"
              contextKey="register-d14"
              status={$page.url.searchParams.get('status') ?? ''}
              showEmpty={availableProjects.length > 0}
            />
            {#each projectRegisterPage as row (row.id)}
              <article
                class="project-list-link project-list-link--simple"
                data-project-row={String(row.id)}
                data-project-client={String(row.client_id ?? '')}
              >
                <a href={`${base}/app/projects/${row.id}?lang=${encodeURIComponent(locale)}`}>
                  <div>
                    <strong>{projectPickLabel(row)}</strong><small
                      ><span>{String(row.client_name ?? row.client_number ?? '')}</span>
                      {#if row.site_location || row.site_name}<span
                          >{String(row.site_location ?? row.site_name)}</span
                        >{/if}
                      <span class="project-list-link__status"
                        >{controlledValue('status', row.status)}</span
                      ></small
                    >
                  </div>
                  <span>{projectCopy(locale, 'open')} <DirectionIcon /></span>
                </a>
                {#if data.user.role === 'owner_admin'}
                  {@const count = data.projectAssignmentCounts?.[String(row.id)]?.workers ?? 0}
                  {@const projectPath = base + '/app/projects/' + encodeURIComponent(String(row.id)) + '?lang=' + encodeURIComponent(locale)}
                  <nav class="project-register-facts" aria-label={projectPickLabel(row)}>
                    <a href={projectPath + '&tab=team'} aria-label={projectUxRound2Text(locale,'activeTeam') + ' · ' + count + ' · ' + projectPickLabel(row)}>
                      {projectUxRound2Text(locale,'activeTeam')} · {count}
                    </a>
                    <a href={projectPath + '&tab=settings&group=details'}>
                      {translate('Schedule')} · {row.start_date || row.planned_end_date ? [row.start_date, row.planned_end_date].filter(Boolean).join(' → ') : translate('Not scheduled')}
                    </a>
                  </nav>
                {/if}
                {#if canManageProjects}
                  <details
                    id={`project-register-${row.id}`}
                    class="project-row-actions"
                    use:disclosure
                  >
                    <summary>{projectCopy(locale, 'rowActions')}</summary>
                    <div class="record-actions lifecycle-actions">
                      {#if row.status === 'active' || row.status === 'paused'}
                        <form
                          use:dirtyFormGuard
                          method="POST"
                          action="?/transitionProject"
                          data-action="transitionProject"
                        >
                          <input type="hidden" name="projectId" value={row.id} />
                          <input type="hidden" name="version" value={row.version ?? 1} />
                          <input
                            type="hidden"
                            name="status"
                            value={row.status === 'active' ? 'closing' : 'closing'}
                          />
                          <ProblemNotice
                            problem={projectLifecycleAssignmentWarning(row, 'closing')}
                            kind="warning"
                            remedyLinks={{
                              review_project: {
                                label: portalText(locale, 'problem.remedy.reviewProjectStatus'),
                                href: `${base}/app/projects/${encodeURIComponent(String(row.id))}`,
                              },
                              review_assignments: {
                                label: portalText(locale, 'problem.remedy.reviewAssignments'),
                                href: canManageAssignmentControls
                                  ? assignmentWorkflowHref(
                                      projectWorkflowPage.url,
                                      'updateAssignment',
                                      {
                                        project: String(row.id),
                                      },
                                    )
                                  : `${base}/app/projects?history=1#assignment-history`,
                              },
                            }}
                          />
                          <label class="sr-only" for={`project-close-reason-${row.id}`}
                            >{translate('Reason')}</label
                          >
                          <input
                            id={`project-close-reason-${row.id}`}
                            name="reason"
                            placeholder={translate('Reason')}
                          />
                          <button type="submit" class="secondary-button"
                            >{translate('Begin close')}</button
                          >
                        </form>
                      {:else if row.status === 'closing'}
                        <form
                          use:dirtyFormGuard
                          method="POST"
                          action="?/transitionProject"
                          data-action="transitionProject"
                        >
                          <input type="hidden" name="projectId" value={row.id} />
                          <input type="hidden" name="version" value={row.version ?? 1} />
                          <input type="hidden" name="status" value="closed" />
                          <ProblemNotice
                            problem={projectLifecycleAssignmentWarning(row, 'closed')}
                            kind="warning"
                            remedyLinks={{
                              review_project: {
                                label: portalText(locale, 'problem.remedy.reviewProjectStatus'),
                                href: `${base}/app/projects/${encodeURIComponent(String(row.id))}`,
                              },
                              review_assignments: {
                                label: portalText(locale, 'problem.remedy.reviewAssignments'),
                                href: canManageAssignmentControls
                                  ? assignmentWorkflowHref(
                                      projectWorkflowPage.url,
                                      'updateAssignment',
                                      {
                                        project: String(row.id),
                                      },
                                    )
                                  : `${base}/app/projects?history=1#assignment-history`,
                              },
                            }}
                          />
                          <label class="sr-only" for={`project-finish-reason-${row.id}`}
                            >{translate('Reason')}</label
                          >
                          <input
                            id={`project-finish-reason-${row.id}`}
                            name="reason"
                            placeholder={translate('Reason')}
                          />
                          <label class="lifecycle-close-date"
                            >{projectCopy(locale, 'closeDate')}
                            <input
                              type="date"
                              name="closeDate"
                              data-project-close-date
                              required
                              max={new Date().toISOString().slice(0, 10)}
                              value={String(row.actual_end_date ?? '') ||
                                new Date().toISOString().slice(0, 10)}
                            /></label
                          >
                          <button type="submit" class="secondary-button"
                            >{translate('Close project')}</button
                          >
                        </form>
                        {@render projectReactivateForm(row)}
                      {:else if row.status === 'closed'}
                        {@render projectReactivateForm(row)}
                        <form
                          use:dirtyFormGuard
                          method="POST"
                          action="?/transitionProject"
                          data-action="transitionProject"
                        >
                          <input type="hidden" name="projectId" value={row.id} />
                          <input type="hidden" name="version" value={row.version ?? 1} />
                          <input type="hidden" name="status" value="archived" />
                          <label class="sr-only" for={`project-archive-reason-${row.id}`}
                            >{translate('Reason')}</label
                          >
                          <input
                            id={`project-archive-reason-${row.id}`}
                            name="reason"
                            placeholder={translate('Reason')}
                          />
                          <button type="submit" class="danger"
                            >{translate('Archive project')}</button
                          >
                        </form>
                      {:else if row.status === 'archived'}
                        <form
                          use:dirtyFormGuard
                          method="POST"
                          action="?/transitionProject"
                          data-action="transitionProject"
                        >
                          <input type="hidden" name="projectId" value={row.id} />
                          <input type="hidden" name="version" value={row.version ?? 1} />
                          <input type="hidden" name="status" value="restore" />
                          <label class="sr-only" for={`project-restore-reason-${row.id}`}
                            >{translate('Reason')}</label
                          >
                          <input
                            id={`project-restore-reason-${row.id}`}
                            name="reason"
                            placeholder={translate('Reason')}
                          />
                          <button type="submit" class="secondary-button"
                            >{translate('Restore project')}</button
                          >
                        </form>
                      {/if}
                      {#if data.user.role === 'owner_admin'}
                        <PermanentDeleteDialog
                          kind="project"
                          recordId={String(row.id)}
                          action="?/deleteProject"
                          {base}
                          {locale}
                          compact
                        />
                      {/if}
                    </div>
                  </details>
                {/if}
              </article>
            {:else}
              {#if availableProjects.length === 0}
                <div class="project-register-empty" role="status">
                  <strong>{translate('No projects available.')}</strong>
                  <span>{projectUx('emptyNextStep')}</span>
                  {#if canManageProjects}
                    <button
                      type="button"
                      class="primary-button"
                      onclick={() => openProjectWorkflow('new-project')}
                    >
                      {translate('New Project')}
                    </button>
                  {:else}
                    <a
                      class="secondary-button"
                      href={`${base}/app/projects?view=clients&lang=${encodeURIComponent(locale)}`}
                    >
                      {translate('Client contacts')}
                    </a>
                  {/if}
                </div>
              {/if}
            {/each}
          </SectionCard>
        </div>
        <details
          class="admin-details project-more-tools"
          id="project-more-tools"
          data-project-more-tools
          open={$page.url.hash === '#assignment-history' ||
            $page.url.hash === '#project-calendar' ||
            $page.url.hash.startsWith('#client-controls-')}
        >
          <summary>
            <span>{projectCopy(locale, 'moreTools')}</span>
            <small>{projectCopy(locale, 'moreToolsHint')}</small>
          </summary>
          {#if canManageAssignmentControls}
            <div class="project-more-tools__actions">
              <button
                type="button"
                class="secondary-button"
                onclick={() => openProjectWorkflow('assign-worker')}
                >{translate('Assign Worker')}</button
              >
              <button
                type="button"
                class="secondary-button"
                onclick={() => openProjectWorkflow('update-assignment')}
                >{translate('Update Assignment')}</button
              >
              <button
                type="button"
                class="secondary-button danger-outline"
                onclick={() => openProjectWorkflow('remove-assignment')}
                >{translate('Remove Assignment')}</button
              >
              {#if canManageProjects}
                <button
                  type="button"
                  class="secondary-button"
                  onclick={() => openProjectWorkflow('update-client')}
                  >{translate('Update Client')}</button
                >
              {/if}
            </div>
          {/if}
          <details id="project-calendar" class="admin-details" data-project-calendar>
            <summary class="secondary-button">{translate('Project calendar')}</summary>
            <PlanningCalendar
              agendaId="owner-project-register"
              {translate}
              {locale}
              events={availableProjects
                .filter((project) => project.start_date)
                .map((project) => ({
                  id: String(project.id),
                  title: `${project.project_number} · ${project.name}${project.planned_end_date || project.actual_end_date ? '' : ` · ${translate('open ended')}`}`,
                  startsAt: String(project.start_date),
                  endsAt: project.planned_end_date
                    ? String(project.planned_end_date)
                    : project.actual_end_date
                      ? String(project.actual_end_date)
                      : undefined,
                  // No planned end yet: the project runs until it is closed.
                  ongoing: !project.planned_end_date && !project.actual_end_date,
                  href: `${base}/app/projects/${project.id}`,
                }))}
            />
            <p class="form-help">
              {translate('Open a project from the calendar to review its dates, team and planning.')}
            </p>
          </details>
        {#if canManageProjects}
          <SectionCard
            title={translate('Clients')}
            collapsible
            class="record-list full client-management-list"
          >
            <div class="panel-title">
              <div>
                <p class="form-help">
                  {translate(
                    'Archived clients remain visible to management for safe restore; workers never receive this list.',
                  )}
                </p>
              </div>
              <span>{data.clients?.length ?? 0}</span>
            </div>
            {#each (data.clients ?? []).filter((client, index) => index < clientCardLimit || $page.url.hash === `#client-controls-${client.id}`) as client}
              <article
                class="record-card"
                id={`client-controls-${client.id}`}
                data-client-id={client.id}
              >
                <div>
                  <strong>{client.client_number} · {client.display_name}</strong>
                  <small
                    >{client.legal_name} · {client.currency}{client.client_code
                      ? ` · ${client.client_code}`
                      : ''} · {controlledValue('status', client.status)} · {client.billing_address ??
                      translate('Billing address missing')}</small
                  >
                </div>
                <div class="record-actions lifecycle-actions">
                  {#if client.status === 'active' || client.status === 'closed'}
                    <form
                      use:dirtyFormGuard
                      method="POST"
                      action="?/transitionClient"
                      data-action="transitionClient"
                    >
                      <input type="hidden" name="clientId" value={client.id} />
                      <input type="hidden" name="version" value={client.version ?? 1} />
                      <input
                        type="hidden"
                        name="status"
                        value={client.status === 'active' ? 'closed' : 'active'}
                      />
                      <label class="sr-only" for={`client-status-reason-${client.id}`}
                        >{translate('Reason')}</label
                      >
                      <input
                        id={`client-status-reason-${client.id}`}
                        name="reason"
                        placeholder={translate('Reason')}
                      />
                      <button type="submit" class="secondary-button">
                        {translate(client.status === 'active' ? 'Close client' : 'Reopen client')}
                      </button>
                    </form>
                  {/if}
                  {#if client.status === 'archived'}
                    <form
                      use:dirtyFormGuard
                      method="POST"
                      action="?/transitionClient"
                      data-action="transitionClient"
                    >
                      <input type="hidden" name="clientId" value={client.id} />
                      <input type="hidden" name="version" value={client.version ?? 1} />
                      <input type="hidden" name="status" value="restore" />
                      <label class="sr-only" for={`client-restore-reason-${client.id}`}
                        >{translate('Reason')}</label
                      >
                      <input
                        id={`client-restore-reason-${client.id}`}
                        name="reason"
                        placeholder={translate('Reason')}
                      />
                      <button type="submit" class="secondary-button"
                        >{translate('Restore client')}</button
                      >
                    </form>
                  {:else}
                    <form
                      use:dirtyFormGuard
                      method="POST"
                      action="?/transitionClient"
                      data-action="transitionClient"
                    >
                      <input type="hidden" name="clientId" value={client.id} />
                      <input type="hidden" name="version" value={client.version ?? 1} />
                      <input type="hidden" name="status" value="archived" />
                      <label class="sr-only" for={`client-archive-reason-${client.id}`}
                        >{translate('Reason')}</label
                      >
                      <input
                        id={`client-archive-reason-${client.id}`}
                        name="reason"
                        placeholder={translate('Reason')}
                      />
                      <button type="submit" class="danger">{translate('Archive client')}</button>
                    </form>
                  {/if}
                  {#if data.user.role === 'owner_admin'}
                    <PermanentDeleteDialog
                      kind="client"
                      recordId={String(client.id)}
                      action="?/deleteClient"
                      {base}
                      {locale}
                      compact
                    />
                  {/if}
                </div>
              </article>
            {:else}<div class="empty">{translate('No clients recorded.')}</div>{/each}
            {#if (data.clients?.length ?? 0) > clientCardLimit}
              <p class="form-help" data-client-card-window>
                {scaleWindowText(locale, 'windowShowing', {
                  shown: clientCardLimit,
                  total: data.clients?.length ?? 0,
                })}
                <button
                  type="button"
                  class="secondary-button"
                  onclick={() => (clientCardLimit += CLIENT_CARD_STEP)}
                  >{scaleWindowText(locale, 'showMore')}</button
                >
                <a class="secondary-button" href={href('projects') + '?view=clients'}
                  >{projectCopy(locale, 'clients')}</a
                >
              </p>
            {/if}
          </SectionCard>
          <details id="client-contact-create" class="admin-details" use:disclosure>
            <summary class="primary-button">{translate('Add Client Contact')}</summary>
            <form
              use:dirtyFormGuard
              method="POST"
              action="?/createClientContact"
              class="admin-form-grid"
            >
              <h2>{translate('Add client contact')}</h2>
              <label
                >{translate('Client')}<select name="clientId" required
                  >{#each activeClients as client}<option value={client.id}
                      >{client.client_number} — {client.display_name}</option
                    >{/each}</select
                ></label
              >
              <label>{translate('Name')}<input name="name" required /></label><label
                >{translate('Email')}<input name="email" type="email" /></label
              ><label>{translate('Phone')}<input name="phone" /></label><label
                >{translate('Role')}<input name="role" /></label
              >
              <label class="check"
                ><input name="isBillingContact" type="checkbox" />
                {translate('Billing contact')}</label
              >
              <label class="check"
                ><input name="isPrimary" type="checkbox" /> {translate('Primary contact')}</label
              >
              <button>{translate('Save contact')}</button>
            </form>
          </details>
          {#if canManageAssignmentControls}
            <details
              id="project-milestone-create"
              class="admin-details"
              bind:this={ownerMilestoneDetails}
              use:disclosure
            >
              <summary class="primary-button">{translate('Create Milestone')}</summary>
              {#key $page.url.searchParams.get('project') ?? ''}
                <form
                  use:dirtyFormGuard
                  method="POST"
                  action="?/createMilestone"
                  class="admin-form-grid"
                  bind:this={ownerMilestoneForm}
                >
                  <h2>{translate('Create milestone')}</h2>
                  <label
                    >{translate('Project')}<select
                      name="projectId"
                      value={milestoneProjectId}
                      required
                      ><option value="" disabled>{translate('Select project')}</option
                      >{#each activeProjects as project}<option value={project.id}
                          >{project.project_number} — {project.name}</option
                        >{/each}</select
                    ></label
                  ><label
                    >{translate('Name')}<input
                      name="name"
                      value={projectContextFormValue(milestoneFormResult, 'name')}
                      required
                    /></label
                  ><label
                    >{translate('Description')}<textarea name="description" rows="2"
                      >{projectContextFormValue(milestoneFormResult, 'description')}</textarea
                    ></label
                  ><label
                    >{translate('Amount (minor)')}<input
                      name="amountMinor"
                      inputmode="numeric"
                      pattern="[0-9]*"
                      value={projectContextFormValue(milestoneFormResult, 'amountMinor')}
                      required
                    /></label
                  ><label
                    >{translate('Due on')}<input
                      name="dueOn"
                      type="date"
                      value={projectContextFormValue(milestoneFormResult, 'dueOn')}
                    /></label
                  ><button>{translate('Save milestone')}</button>
                </form>
              {/key}
            </details>
            <details
              id="project-schedule-update"
              class="admin-details"
              bind:this={ownerScheduleDetails}
              use:disclosure
            >
              <summary class="primary-button">{translate('Expected Working Schedule')}</summary>
              {#key $page.url.searchParams.get('project') ?? ''}
                <form
                  use:dirtyFormGuard
                  method="POST"
                  action="?/updateSchedule"
                  class="admin-form-grid"
                  bind:this={ownerScheduleForm}
                >
                  <h2>{translate('Expected working schedule')}</h2>
                  <label
                    >{translate('Project')}<select
                      name="projectId"
                      value={scheduleProjectId}
                      onchange={(event) => (scheduleProjectOverride = event.currentTarget.value)}
                      required
                      ><option value="" disabled>{translate('Select project')}</option
                      >{#each operationalProjects as project}<option value={project.id}
                          >{project.project_number} — {project.name}</option
                        >{/each}</select
                    ></label
                  ><TimezoneSelect
                    name="timezone"
                    label={translate('Timezone')}
                    value={scheduleTimezone}
                    {locale}
                    onchange={(zone) => (scheduleTimezoneOverride = zone)}
                  /><label
                    >{translate('Effective from')}<input
                      name="effectiveFrom"
                      type="date"
                      value={projectContextFormValue(scheduleFormResult, 'effectiveFrom')}
                      required
                    /></label
                  >
                  <label
                    >{translate('Mon hours')}<DecimalHoursInput
                      id="schedule-monday-hours"
                      label={translate('Mon hours')}
                      name="mondayMinutes"
                      minMinutes={0}
                      maxMinutes={1440}
                      invalidMessage={translate(
                        'Enter valid decimal hours within the allowed range.',
                      )}
                      value={projectContextFormValue(scheduleFormResult, 'mondayMinutes')}
                      required
                    /></label
                  ><label
                    >{translate('Tue hours')}<DecimalHoursInput
                      id="schedule-tuesday-hours"
                      label={translate('Tue hours')}
                      name="tuesdayMinutes"
                      minMinutes={0}
                      maxMinutes={1440}
                      invalidMessage={translate(
                        'Enter valid decimal hours within the allowed range.',
                      )}
                      value={projectContextFormValue(scheduleFormResult, 'tuesdayMinutes')}
                      required
                    /></label
                  ><label
                    >{translate('Wed hours')}<DecimalHoursInput
                      id="schedule-wednesday-hours"
                      label={translate('Wed hours')}
                      name="wednesdayMinutes"
                      minMinutes={0}
                      maxMinutes={1440}
                      invalidMessage={translate(
                        'Enter valid decimal hours within the allowed range.',
                      )}
                      value={projectContextFormValue(scheduleFormResult, 'wednesdayMinutes')}
                      required
                    /></label
                  ><label
                    >{translate('Thu hours')}<DecimalHoursInput
                      id="schedule-thursday-hours"
                      label={translate('Thu hours')}
                      name="thursdayMinutes"
                      minMinutes={0}
                      maxMinutes={1440}
                      invalidMessage={translate(
                        'Enter valid decimal hours within the allowed range.',
                      )}
                      value={projectContextFormValue(scheduleFormResult, 'thursdayMinutes')}
                      required
                    /></label
                  ><label
                    >{translate('Fri hours')}<DecimalHoursInput
                      id="schedule-friday-hours"
                      label={translate('Fri hours')}
                      name="fridayMinutes"
                      minMinutes={0}
                      maxMinutes={1440}
                      invalidMessage={translate(
                        'Enter valid decimal hours within the allowed range.',
                      )}
                      value={projectContextFormValue(scheduleFormResult, 'fridayMinutes')}
                      required
                    /></label
                  ><label
                    >{translate('Sat hours')}<DecimalHoursInput
                      id="schedule-saturday-hours"
                      label={translate('Sat hours')}
                      name="saturdayMinutes"
                      minMinutes={0}
                      maxMinutes={1440}
                      invalidMessage={translate(
                        'Enter valid decimal hours within the allowed range.',
                      )}
                      value={projectContextFormValue(scheduleFormResult, 'saturdayMinutes')}
                      required
                    /></label
                  ><label
                    >{translate('Sun hours')}<DecimalHoursInput
                      id="schedule-sunday-hours"
                      label={translate('Sun hours')}
                      name="sundayMinutes"
                      minMinutes={0}
                      maxMinutes={1440}
                      invalidMessage={translate(
                        'Enter valid decimal hours within the allowed range.',
                      )}
                      value={projectContextFormValue(scheduleFormResult, 'sundayMinutes', '0')}
                      required
                    /></label
                  ><button>{translate('Save schedule')}</button>
                </form>
              {/key}
            </details>
          {/if}
          <SectionCard
            title={translate('Assignment history')}
            collapsible
            expanded={$page.url.hash === '#assignment-history'}
            class="record-list full assignment-history-list"
            id="assignment-history"
            tabindex="-1"
          >
            <div class="panel-title">
              <div>
                <p class="form-help">
                  {translate(
                    'Inactive rows remain available for audit and historical attribution.',
                  )}
                </p>
              </div>
              <span
                >{data.projectAssignmentsLoaded === false
                  ? Object.values(data.projectAssignmentCounts ?? {}).reduce(
                      (sum, entry) => sum + Number(entry.active ?? 0),
                      0,
                    )
                  : (data.assignments?.length ?? 0)}</span
              >
            </div>
            {#if data.projectAssignmentsLoaded === false}
              <p class="form-help">
                {scaleWindowText(locale, 'historyHint', {
                  count: Object.values(data.projectAssignmentCounts ?? {}).reduce(
                    (sum, entry) => sum + Number(entry.active ?? 0),
                    0,
                  ),
                })}
              </p>
              <button
                type="button"
                class="secondary-button"
                data-load-assignment-history
                onclick={showAssignmentHistory}>{scaleWindowText(locale, 'showHistory')}</button
              >
            {:else}
            <RecordBrowser
              rows={data.assignments ?? []}
              bind:visible={assignmentPage}
              {translate}
              label="Assignment history"
              focusId={$page.url.hash === '#assignment-history'
                ? ($page.url.searchParams.get('assignment') ?? '')
                : ''}
            />
            {#each assignmentPage as assignment}
              <a
                class="record-card-link"
                href={canManageAssignmentControls
                  ? assignmentWorkflowHref(projectWorkflowPage.url, 'updateAssignment', {
                      project: String(assignment.project_id ?? ''),
                      worker: String(assignment.worker_id ?? assignment.user_id ?? ''),
                    })
                  : `${base}/app/projects/${encodeURIComponent(String(assignment.project_id ?? ''))}`}
              >
                <div>
                  <strong>{assignment.project_number} · {assignment.project_name}</strong>
                  <small
                    >{personDisplayName(assignment.worker_name)} · {assignment.starts_on} → {assignment.ends_on || '—'} ·
                    {controlledValue('status', assignment.status)}</small
                  >
                </div>
                <span class="record-card-open">{translate('Open record')} <DirectionIcon /></span>
              </a>
            {:else}<div class="empty">{translate('No assignments recorded.')}</div>{/each}
            {/if}
          </SectionCard>
        {/if}
        </details>
      </div>
    {:else if data.section === 'planning'}
      <div class="management-stack">
        {#snippet planningEditor(row: Row)}
          {@const updateWorkers = planningWorkersForUpdate(row)}
          {@const selectedWorkerId = planningEditValue(row, 'workerId', row.worker_id)}
          <div class="planning-editor" data-planning-editor={String(row.id)}>
          <form
            method="POST"
            action={planningActionHref('updatePlanning', `#planning-assignment-${row.id}`)}
            data-workforce-operation="updatePlanning"
            data-record-id={String(row.id)}
            class="admin-form-grid"
            use:formValidation
            oninput={(event) => rememberPlanningEdit(row, event.currentTarget)}
          >
            {#if planningProblem && planningFailure?.operation === 'updatePlanning' && planningFailedUpdateId === String(row.id)}
              <ProblemNotice
                problem={planningProblem}
                kind={planningProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
                remedyLinks={globalRemedyLinks}
              />
            {/if}
            <input type="hidden" name="id" value={row.id} />
            <input type="hidden" name="version" value={row.version} />
            <input type="hidden" name="projectId" value={row.project_id} />
            <label
              >{translate('Worker')}<select name="workerId" required>
                <option
                  value=""
                  selected={!updateWorkers.some(
                    (worker) => String(worker.id) === selectedWorkerId,
                  )}>{translate('Select assigned worker')}</option
                >
                {#each updateWorkers as worker}
                  <option value={worker.id} selected={String(worker.id) === selectedWorkerId}
                    >{personDisplayName(worker.name, worker.email)}</option
                  >
                {/each}
              </select></label
            >{#if planningFieldMessage('workerId', 'updatePlanning', String(row.id))}<small
                class="field-error"
                role="alert"
                >{planningFieldMessage('workerId', 'updatePlanning', String(row.id))}</small
              >{/if}
            <label
              >{translate('Start')}<input
                name="startsAt"
                type="datetime-local"
                value={planningEditValue(
                  row,
                  'startsAt',
                  utcToZonedLocal(String(row.starts_at), planningRowZone(row)),
                ).slice(0, 16)}
                required
              /></label
            >{#if planningFieldMessage('startsAt', 'updatePlanning', String(row.id))}<small
                class="field-error"
                role="alert"
                >{planningFieldMessage('startsAt', 'updatePlanning', String(row.id))}</small
              >{/if}
            <label
              >{translate('End (optional)')}<input
                name="endsAt"
                type="datetime-local"
                value={planningEditValue(
                  row,
                  'endsAt',
                  row.ends_at == null ? '' : utcToZonedLocal(String(row.ends_at), planningRowZone(row)),
                ).slice(0, 16)}
              /></label
            >{#if planningFieldMessage('endsAt', 'updatePlanning', String(row.id))}<small
                class="field-error"
                role="alert"
                >{planningFieldMessage('endsAt', 'updatePlanning', String(row.id))}</small
              >{/if}
            <label
              >{translate('Planned hours (optional)')}<DecimalHoursInput
                id={`planning-${row.id}-planned-hours`}
                label={translate('Planned hours (optional)')}
                name="plannedMinutes"
                minMinutes={0}
                maxMinutes={10080}
                invalidMessage={translate(
                  'Enter valid decimal hours within the allowed range.',
                )}
                value={planningEditValue(row, 'plannedMinutes', row.planned_minutes)}
              /></label
            >{#if planningFieldMessage('plannedMinutes', 'updatePlanning', String(row.id))}<small
                class="field-error"
                role="alert"
                >{planningFieldMessage(
                  'plannedMinutes',
                  'updatePlanning',
                  String(row.id),
                )}</small
              >{/if}
            <label
              >{translate('Site (optional)')}<input
                name="site"
                value={planningEditValue(row, 'site', row.site)}
              /></label
            >
            <label
              >{translate('Required expertise')}<input
                name="requiredSkill"
                value={planningEditValue(row, 'requiredSkill', row.required_skill)}
              /></label
            >
            <button type="submit">{translate('Save assignment')}</button>
          </form>
          <form
            method="POST"
            action={planningActionHref('cancelPlanning', `#planning-assignment-${row.id}`)}
            data-workforce-operation="cancelPlanning"
            data-record-id={String(row.id)}
            use:formValidation
          >
            {#if planningProblem && planningFailure?.operation === 'cancelPlanning' && String(planningFailure.values?.id ?? '') === String(row.id)}
              <ProblemNotice
                problem={planningProblem}
                kind={planningProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
                remedyLinks={globalRemedyLinks}
              />
            {/if}
            <input type="hidden" name="id" value={row.id} />
            <input type="hidden" name="version" value={row.version} />
            <button type="submit" class="secondary-button"
              >{translate('Cancel assignment')}</button
            >
          </form>
            <button
              type="button"
              class="secondary-button"
              data-planning-editor-close
              onclick={() => (editingPlanningId = '')}>{translate('Close')}</button
            >
          </div>
        {/snippet}
        <PlanningCalendar
          {translate}
          {locale}
          agendaId="planning-day-agenda"
          zoneNote={false}
          initialDate={$page.url.searchParams.get('date') ?? undefined}
          events={(data.planningCalendar ?? data.records ?? []).map((row) => ({
            id: String(row.id),
            title: `${personDisplayName(row.worker_name)} · ${row.project_number}${row.planned_minutes == null ? '' : ` · ${hoursFromMinutes(row.planned_minutes)}`}`,
            startsAt: utcToZonedLocal(String(row.starts_at), planningRowZone(row)),
            endsAt:
              row.ends_at == null ? undefined : utcToZonedLocal(String(row.ends_at), planningRowZone(row)),
            href: planningRecordHref(row),
          }))}
          onselectdate={canManageAssignmentControls ? selectPlanningDate : undefined}
        />
        <p class="form-help">
          {zoneCopy.each}
        </p>
        {#if focusedPlanningRecord}
          <section
            id="planning-shift-detail"
            class="record-list full planning-shift-detail"
            aria-labelledby="planning-shift-title"
            tabindex="-1"
          >
            <div class="panel-title">
              <h2 id="planning-shift-title">{translate('Published schedule')}</h2>
              <span class="state-tag"
                >{controlledValue('status', focusedPlanningRecord.status)}</span
              >
            </div>
            <p>
              <strong>{personDisplayName(focusedPlanningRecord.worker_name)}</strong> · {focusedPlanningRecord.project_number}
              · {focusedPlanningRecord.project_name}
            </p>
            <dl class="planning-shift-facts">
              <div>
                <dt>{translate('Start')}</dt>
                <dd>
                  {String(focusedPlanningRecord.starts_at).replace('T', ' ').slice(0, 16)} UTC
                </dd>
              </div>
              {#if focusedPlanningRecord.ends_at}
                <div>
                  <dt>{translate('End (optional)')}</dt>
                  <dd>
                    {String(focusedPlanningRecord.ends_at).replace('T', ' ').slice(0, 16)} UTC
                  </dd>
                </div>
              {/if}
              {#if focusedPlanningRecord.planned_minutes != null}
                <div>
                  <dt>{translate('Planned hours (optional)')}</dt>
                  <dd>{hoursFromMinutes(focusedPlanningRecord.planned_minutes)}</dd>
                </div>
              {/if}
              {#if focusedPlanningRecord.site}
                <div>
                  <dt>{translate('Site (optional)')}</dt>
                  <dd>{focusedPlanningRecord.site}</dd>
                </div>
              {/if}
              {#if focusedPlanningRecord.required_skill}
                <div>
                  <dt>{translate('Required expertise')}</dt>
                  <dd>{focusedPlanningRecord.required_skill}</dd>
                </div>
              {/if}
            </dl>
            <a
              class="secondary-button"
              href={`${base}/app/projects/${encodeURIComponent(String(focusedPlanningRecord.project_id))}?tab=team`}
              >{translate('Open project')} <DirectionIcon /></a
            >
            {#if canManageAssignmentControls && !(data.records ?? []).some((row) => String(row.id) === String(focusedPlanningRecord.id))}
              {#if editingPlanningId === String(focusedPlanningRecord.id)}
                {@render planningEditor(focusedPlanningRecord)}
              {:else}
                <button
                  type="button"
                  class="secondary-button"
                  data-planning-edit
                  onclick={() => (editingPlanningId = String(focusedPlanningRecord.id))}
                  >{translate('Edit')}</button
                >
              {/if}
            {/if}
          </section>
        {/if}
        {#if planningProblem && planningFailure?.operation !== 'createPlanning' && !planningFailedRecordVisible}
          <div data-planning-fallback>
            <ProblemNotice
              problem={planningProblem}
              kind={planningProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
              remedyLinks={globalRemedyLinks}
            />
          </div>
        {/if}
        <section
          class="record-list full planning-schedule"
          id="published-schedule"
          aria-labelledby="published-schedule-title"
          data-planning-schedule
        >
          <div class="panel-title">
            <h2 id="published-schedule-title">{translate('Published schedule')}</h2>
            <span data-planning-total>{data.planningList?.total ?? data.records?.length ?? 0}</span>
          </div>
          <nav class="planning-periods" aria-label={translate('Period')}>
            {#each planningPeriodChoices as [value, label] (value)}
              <a
                href={planningListHref({ period: value === 'upcoming' ? null : value, week: null })}
                aria-current={data.planningList?.period === value ? 'page' : undefined}
                data-sveltekit-noscroll
                data-planning-period={value}>{translate(label)}</a
              >
            {/each}
          </nav>
          <form method="GET" action={`${base}/app/planning#published-schedule`} class="planning-filters" data-sveltekit-noscroll>
            {#if $page.url.searchParams.get('includeArchived') === '1'}
              <input type="hidden" name="includeArchived" value="1" />
            {/if}
            {#if $page.url.searchParams.get('lang')}
              <input type="hidden" name="lang" value={$page.url.searchParams.get('lang')} />
            {/if}
            {#if data.planningList?.period === 'week'}
              <input type="hidden" name="week" value={data.planningList.from} />
            {:else if data.planningList?.period && data.planningList.period !== 'upcoming'}
              <input type="hidden" name="period" value={data.planningList.period} />
            {/if}
            <label class="planning-search"
              ><span>{translate('Search assignments')}</span><input
                type="search"
                name="find"
                value={data.planningList?.search ?? ''}
                placeholder={translate('Project, worker or reference')}
                autocomplete="off"
                data-assignment-search
              /></label
            >
            <label
              ><span>{translate('Project')}</span><select
                name="project"
                value={$page.url.searchParams.get('project') ?? ''}
                data-assignment-project-filter
              >
                <option value="">{translate('All projects')}</option>
                {#each data.projects ?? [] as project (project.id)}<option value={project.id}
                    >{project.project_number} · {project.name}</option
                  >{/each}
              </select></label
            >
            {#if data.user.role !== 'worker' && (data.planningFilterWorkers?.length || $page.url.searchParams.get('worker'))}<label
                ><span>{translate('Worker')}</span><select
                  name="worker"
                  value={$page.url.searchParams.get('worker') ?? ''}
                  data-assignment-worker-filter
                >
                  <option value="">{translate('All workers')}</option>
                  {#if $page.url.searchParams.get('worker') && !(data.planningFilterWorkers ?? []).some((worker) => String(worker.id) === $page.url.searchParams.get('worker'))}<option
                      value={$page.url.searchParams.get('worker') ?? ''}
                      disabled>{translate('Worker')} · {translate('Unavailable')}</option
                    >{/if}
                  {#each data.planningFilterWorkers ?? [] as worker (worker.id)}<option value={worker.id}
                      >{worker.label}</option
                    >{/each}
                </select></label
              >{/if}
            <button type="submit">{translate('Filter')}</button>
            {#if data.planningList?.search || $page.url.searchParams.get('project') || $page.url.searchParams.get('worker')}
              <a
                class="secondary-button"
                href={planningListHref({ find: null, project: null, worker: null })}
                data-assignment-clear-filters>{translate('Clear filters')}</a
              >
            {/if}
          </form>
          {#if data.planningList}
            {@const list = data.planningList}
            <div class="planning-scope" aria-live="polite" data-planning-scope>
              {#if list.period !== 'all'}
                <a
                  class="secondary-button planning-week-step"
                  href={planningListHref({ week: planningShiftWeek(list.from, -7), period: null })}
                  data-sveltekit-noscroll
                  aria-label={translate('Previous week')}>‹</a
                >
              {/if}
              <a class="planning-record-heading" data-planning-page-count href="#planning-filter-results"
                ><strong
                  >{list.period === 'all'
                    ? translate('All dates')
                    : `${list.from} – ${list.to}`}</strong
                >
                · {list.total === 0
                  ? translate('No assignments match these filters.')
                  : translate('Showing {from}–{to} of {total}')
                      .replace('{from}', String((list.page - 1) * list.pageSize + 1))
                      .replace('{to}', String(Math.min(list.total, list.page * list.pageSize)))
                      .replace('{total}', String(list.total))}</a
              >
              {#if list.period !== 'all'}
                <a
                  class="secondary-button planning-week-step"
                  href={planningListHref({ week: planningShiftWeek(list.from, 7), period: null })}
                  data-sveltekit-noscroll
                  aria-label={translate('Next week')}>›</a
                >
              {/if}
            </div>
          {/if}
          <ul id="planning-filter-results" class="planning-rows" tabindex="-1">
            {#each data.records ?? [] as row (row.id)}
              <li
                id={`planning-assignment-${row.id}`}
                class="planning-row"
                class:is-editing={editingPlanningId === String(row.id)}
                data-planning-assignment-row
                data-project-id={String(row.project_id)}
                data-worker-id={String(row.worker_id)}
              >
                <div class="planning-row-main">
                  <a class="planning-record-heading" data-planning-source-link href={planningRecordHref(row)}
                    aria-label={personDisplayName(row.worker_name) + ' · ' + row.project_number + ' · ' + planningWhen(row) + ' UTC'}>{personDisplayName(row.worker_name)}</a>
                  <span class="planning-row-project">{row.project_number} · {row.project_name}</span>
                  <small class="planning-record-detail"
                    >{planningWhen(row)} UTC{row.planned_minutes == null
                      ? ''
                      : ` · ${hoursFromMinutes(row.planned_minutes)}`}{row.site
                      ? ` · ${row.site}`
                      : ''}</small
                  >
                </div>
                <div class="planning-row-actions">
                  {#if canManageAssignmentControls}
                    <button
                      type="button"
                      class="secondary-button"
                      aria-expanded={editingPlanningId === String(row.id)}
                      data-planning-edit
                      onclick={() =>
                        (editingPlanningId =
                          editingPlanningId === String(row.id) ? '' : String(row.id))}
                      >{translate('Edit')}</button
                    >
                  {:else}
                    <a class="record-card-open" href={planningRecordHref(row)}
                      >{translate('Open record')} <DirectionIcon /></a
                    >
                  {/if}
                </div>
                {#if canManageAssignmentControls && editingPlanningId === String(row.id)}
                  {@render planningEditor(row)}
                {/if}
              </li>
            {:else}
              <li class="empty" data-assignment-filter-empty>
                {translate('No assignments match these filters.')}
              </li>
            {/each}
          </ul>
          {#if data.planningList && data.planningList.total > data.planningList.pageSize}
            {@const list = data.planningList}
            <nav class="planning-pager" aria-label={translate('Pages')}>
              {#if list.page > 1}
                <a class="secondary-button" href={planningListHref({ ppage: String(list.page - 1) })} data-sveltekit-noscroll
                  >{translate('Previous')}</a
                >
              {/if}
              <span>{list.page} / {Math.ceil(list.total / list.pageSize)}</span>
              {#if list.page * list.pageSize < list.total}
                <a class="secondary-button" href={planningListHref({ ppage: String(list.page + 1) })} data-sveltekit-noscroll data-planning-next-page
                  >{translate('Next')}</a
                >
              {/if}
            </nav>
          {/if}
        </section>
        {#if canManageAssignmentControls}<form
            id="planning-create-form"
            method="POST"
            action="?/createPlanning#planning-create-form"
            data-workforce-operation="createPlanning"
            bind:this={planningForm}
            class="admin-form-grid"
            use:formValidation
          >
            {#if form?.success === true && form?.operation === 'createPlanning'}
              <p class="form-help" role="status">{actionFeedback}</p>
            {/if}
            {#if planningProblem && planningFailure?.operation === 'createPlanning'}
              <ProblemNotice
                problem={planningProblem}
                kind={planningProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
                remedyLinks={globalRemedyLinks}
              />
            {/if}
            <input type="hidden" name="requestKey" value={planningRequestKey} />
            <h2>{translate('Publish field assignment')}</h2>
            <p class="form-help">
              {translate(
                'Publish a planned assignment for one or more assigned workers. Planning does not create actual time entries; each worker records the work performed separately.',
              )}
            </p>
            {#if emptyPlanningProjectProblem}
              <div class="form-help">
                <ProblemNotice
                  problem={emptyPlanningProjectProblem}
                  kind="error"
                  remedyLinks={{
                    review_project_status: {
                      label: translate('Review project status'),
                      href: `${base}/app/projects`,
                    },
                    contact_project_owner: {
                      label: translate('Contact the project owner'),
                    },
                  }}
                />
              </div>
            {/if}
            <label
              >{translate('Project')}<select
                name="projectId"
                bind:value={planningProjectId}
                required
                >{#if planningProjectId && !operationalProjects.some((project) => String(project.id) === planningProjectId)}
                  <option value={planningProjectId} disabled
                    >{String(
                      planningProjectUnavailable?.name ?? translate('Previously selected project'),
                    )} · {translate('Unavailable for planning')}</option
                  >
                {/if}{#each operationalProjects as project}<option value={project.id}
                    >{project.project_number} — {project.name}</option
                  >{/each}</select
              ></label
            >{#if planningFieldMessage('projectId', 'createPlanning')}<small
                class="field-error"
                role="alert">{planningFieldMessage('projectId', 'createPlanning')}</small
              >{/if}{#if planningProjectId && planningEligibleWorkers.length === 0}<p
                class="form-help"
                role="status"
              >
                {translate(
                  'No worker is assigned to this project for the selected dates. Assign a worker to the project or choose another date.',
                )}
              </p>{/if}
            <fieldset class="planning-workers-fieldset">
              <legend>{translate('Workers')}</legend>
              <p class="form-help">
                {translate(
                  'Select one or more assigned workers. Each worker receives the same assignment.',
                )}
              </p>
              {#each planningEligibleWorkers as worker}
                <label class="check"
                  ><input
                    type="checkbox"
                    name="workerIds"
                    value={String(worker.id)}
                    bind:group={planningWorkerIds}
                  />{personDisplayName(worker.name, worker.email)}</label
                >
              {/each}
              {#each planningUnavailableWorkers as workerId}
                <label class="check"
                  ><input
                    type="checkbox"
                    name="workerIds"
                    value={workerId}
                    bind:group={planningWorkerIds}
                  />{String(
                    (data.workers ?? []).find((worker) => String(worker.id) === workerId)?.name ??
                      translate('Previously selected worker'),
                  )} · {translate('Unavailable for these dates')}</label
                >
              {/each}
              {#if planningFieldMessage('workerIds', 'createPlanning')}<small
                  class="field-error"
                  role="alert">{planningFieldMessage('workerIds', 'createPlanning')}</small
                >{/if}
            </fieldset>
            <p class="form-help">
              {planningCreateZone ? `${zoneCopy.in} ${zoneLabel(planningCreateZone)}` : zoneCopy.pick}
            </p>
            <label
              >{translate('Start')}<input
                name="startsAt"
                type="datetime-local"
                bind:value={planningStarts}
                required
              /></label
            >{#if planningFieldMessage('startsAt', 'createPlanning')}<small
                class="field-error"
                role="alert">{planningFieldMessage('startsAt', 'createPlanning')}</small
              >{/if}<label
              >{translate('End (optional)')}<input
                name="endsAt"
                type="datetime-local"
                bind:value={planningEnds}
              /></label
            >{#if planningFieldMessage('endsAt', 'createPlanning')}<small
                class="field-error"
                role="alert">{planningFieldMessage('endsAt', 'createPlanning')}</small
              >{/if}<label
              >{translate('Planned hours (optional)')}<DecimalHoursInput
                id="planning-create-planned-hours"
                label={translate('Planned hours (optional)')}
                name="plannedMinutes"
                value={planningFailure?.operation === 'createPlanning'
                  ? String(planningFailure.values?.plannedMinutes ?? '')
                  : ''}
                minMinutes={0}
                maxMinutes={10080}
                invalidMessage={translate('Enter valid decimal hours within the allowed range.')}
              /></label
            >
            {#if planningFieldMessage('plannedMinutes', 'createPlanning')}<small
                class="field-error"
                role="alert">{planningFieldMessage('plannedMinutes', 'createPlanning')}</small
              >{/if}<label
              >{translate('Site (optional)')}<input name="site" bind:value={planningSite} /></label
            ><label
              >{translate('Required expertise')}<input
                name="requiredSkill"
                bind:value={planningRequiredSkill}
              /></label
            ><button
              disabled={Boolean(
                (planningProjectId &&
                  !operationalProjects.some(
                    (project) => String(project.id) === planningProjectId,
                  )) ||
                planningUnavailableWorkers.length > 0 ||
                planningWorkerIds.length === 0 ||
                !planningRequestKey,
              )}>{translate('Publish assignment')}</button
            >
          </form>{/if}
        {#if data.user.role === 'owner_admin' || data.user.role === 'finance_admin'}
          <SectionCard
            title={translate('Manage worker expertise')}
            id="planning-skills"
            collapsible
            expanded={Boolean(skillProblem)}
            class="full planning-skill-tools"
          >
            {#if skillProblem}
              <ProblemNotice
                problem={skillProblem}
                kind={skillProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
                remedyLinks={globalRemedyLinks}
              />
            {/if}
            <details class="admin-details" open={skillFailure?.operation === 'createSkill'}>
              <summary class="primary-button">{translate('New expertise')}</summary>
              <form
                method="POST"
                action="?/createSkill#planning-skills"
                data-workforce-operation="createSkill"
                class="admin-form-grid"
                use:formValidation
              >
                <h2>{translate('Add expertise')}</h2>
                <label
                  >{translate('Code')}<input
                    name="code"
                    value={skillValue('createSkill', 'code')}
                    required
                  /></label
                ><label
                  >{translate('Name')}<input
                    name="name"
                    value={skillValue('createSkill', 'name')}
                    required
                  /></label
                ><button>{translate('Save expertise')}</button>
              </form>
            </details>
            <details class="admin-details" open={skillFailure?.operation === 'updateSkill'}>
              <summary class="primary-button">{translate('Update expertise')}</summary>
              <form
                method="POST"
                action="?/updateSkill#planning-skills"
                data-workforce-operation="updateSkill"
                class="admin-form-grid"
                use:formValidation
              >
                <h2>{translate('Update expertise')}</h2>
                <label
                  >{translate('Expertise')}<select
                    name="skillId"
                    value={skillValue('updateSkill', 'skillId')}
                    required
                  >
                    {#if missingChoice(skillValue('updateSkill', 'skillId'), data.skills ?? [])}<option
                        value={skillValue('updateSkill', 'skillId')}
                        disabled>{translate('Expertise')} · {translate('Unavailable')}</option
                      >{/if}
                    {#each data.skills ?? [] as skill}<option value={skill.id}
                        >{skill.code} — {skill.name}</option
                      >{/each}
                  </select></label
                >
                <label
                  >{translate('Name')}<input
                    name="name"
                    value={skillValue('updateSkill', 'name')}
                  /></label
                >
                <button>{translate('Update expertise')}</button>
              </form>
            </details>
            <details class="admin-details" open={skillFailure?.operation === 'deleteSkill'}>
              <summary class="primary-button">{translate('Delete expertise')}</summary>
              <form
                method="POST"
                action="?/deleteSkill#planning-skills"
                data-workforce-operation="deleteSkill"
                class="admin-form-grid"
                use:formValidation
              >
                <h2>{translate('Delete expertise')}</h2>
                <label
                  >{translate('Expertise')}<select
                    name="skillId"
                    value={skillValue('deleteSkill', 'skillId')}
                    required
                  >
                    {#if missingChoice(skillValue('deleteSkill', 'skillId'), data.skills ?? [])}<option
                        value={skillValue('deleteSkill', 'skillId')}
                        disabled>{translate('Expertise')} · {translate('Unavailable')}</option
                      >{/if}
                    {#each data.skills ?? [] as skill}<option value={skill.id}
                        >{skill.code} — {skill.name}</option
                      >{/each}
                  </select></label
                >
                <button class="danger">{translate('Delete expertise')}</button>
              </form>
            </details>
            <details class="admin-details" open={skillFailure?.operation === 'setWorkerSkill'}>
              <summary class="primary-button">{translate('Assign expertise')}</summary>
              <form
                method="POST"
                action="?/setWorkerSkill#planning-skills"
                data-workforce-operation="setWorkerSkill"
                class="admin-form-grid"
                use:formValidation
              >
                <h2>{translate('Assign expertise')}</h2>
                <label
                  >{translate('Worker')}<select
                    name="workerId"
                    value={skillValue('setWorkerSkill', 'workerId')}
                    required
                    >{#if missingChoice(skillValue('setWorkerSkill', 'workerId'), data.workers ?? [])}<option
                        value={skillValue('setWorkerSkill', 'workerId')}
                        disabled>{translate('Worker')} · {translate('Unavailable')}</option
                      >{/if}{#each data.workers ?? [] as worker}<option value={worker.id}
                        >{personDisplayName(worker.name, worker.email)}</option
                      >{/each}</select
                  ></label
                ><label
                  >{translate('Expertise')}<select
                    name="skillId"
                    value={skillValue('setWorkerSkill', 'skillId')}
                    required
                    >{#if missingChoice(skillValue('setWorkerSkill', 'skillId'), data.skills ?? [])}<option
                        value={skillValue('setWorkerSkill', 'skillId')}
                        disabled>{translate('Expertise')} · {translate('Unavailable')}</option
                      >{/if}{#each data.skills ?? [] as skill}<option value={skill.id}
                        >{skill.code} — {skill.name}</option
                      >{/each}</select
                  ></label
                ><label
                  >{translate('Proficiency')}<select
                    name="proficiency"
                    value={skillValue('setWorkerSkill', 'proficiency', '1')}
                    ><option value="1">1 · {translate('exposure')}</option><option value="2"
                      >2 · {translate('developing')}</option
                    ><option value="3">3 · {translate('capable')}</option><option value="4"
                      >4 · {translate('advanced')}</option
                    ><option value="5">5 · {translate('expert')}</option></select
                  ></label
                ><button>{translate('Update expertise matrix')}</button>
              </form>
            </details>
            <details class="admin-details" open={skillFailure?.operation === 'deleteWorkerSkill'}>
              <summary class="primary-button">{translate('Remove worker expertise')}</summary>
              <form
                method="POST"
                action="?/deleteWorkerSkill#planning-skills"
                data-workforce-operation="deleteWorkerSkill"
                class="admin-form-grid"
                use:formValidation
              >
                <h2>{translate('Remove worker expertise')}</h2>
                <label
                  >{translate('Worker')}<select
                    name="workerId"
                    value={skillValue('deleteWorkerSkill', 'workerId')}
                    required
                  >
                    {#if missingChoice(skillValue('deleteWorkerSkill', 'workerId'), data.workers ?? [])}<option
                        value={skillValue('deleteWorkerSkill', 'workerId')}
                        disabled>{translate('Worker')} · {translate('Unavailable')}</option
                      >{/if}
                    {#each data.workers ?? [] as worker}<option value={worker.id}
                        >{personDisplayName(worker.name, worker.email)}</option
                      >{/each}
                  </select></label
                >
                <label
                  >{translate('Expertise')}<select
                    name="skillId"
                    value={skillValue('deleteWorkerSkill', 'skillId')}
                    required
                  >
                    {#if missingChoice(skillValue('deleteWorkerSkill', 'skillId'), data.skills ?? [])}<option
                        value={skillValue('deleteWorkerSkill', 'skillId')}
                        disabled>{translate('Expertise')} · {translate('Unavailable')}</option
                      >{/if}
                    {#each data.skills ?? [] as skill}<option value={skill.id}
                        >{skill.code} — {skill.name}</option
                      >{/each}
                  </select></label
                >
                <button class="danger">{translate('Remove expertise')}</button>
              </form>
            </details>
          </SectionCard>
        {/if}
      </div>
    {:else if data.section === 'approvals'}
      <ApprovalSection
        {data}
        {locale}
        {isAuditor}
        isOwner={data.user.role === 'owner_admin'}
        canSeeFinanceReview={isFinance}
        {translate}
        {controlledValue}
      />
    {:else if data.section === 'billing'}
      <BillingSection
        {data}
        {form}
        {locale}
        {isAuditor}
        {availableProjects}
        {translate}
        {controlledValue}
        formatMoney={(minor, currency) => paymentMoney(minor, currency, documentLanguage(locale))}
      />
    {:else if data.section === 'finance' && (data.finance || data.moneyOverview || data.ratesOverview)}
      <FinanceOverviewSection
        {locale}
        {data}
        {availableProjects}
        {isAuditor}
        {translate}
        {controlledValue}
        money={(minor, currency) => paymentMoney(minor, currency, documentLanguage(locale))}
        currentView={currentView || 'overview'}
      />
    {:else if data.section === 'ledger'}
      <CollectionsLedgerSection {data} {translate} {controlledValue} {locale} />
    {:else if data.section === 'accounting'}
      <AccountingSection {data} {isAuditor} {locale} {translate} {controlledValue} />
    {:else if data.section === 'profile'}
      <div class="management-stack">
        <section class="entry-panel" id="profile-skills">
          <span class="portal-kicker">{translate('WORKFORCE PROFILE')}</span>
          <h2>{translate('Expertise and availability')}</h2>
          <p>
            {translate(
              ['owner_admin', 'finance_admin', 'project_manager'].includes(String(data.user.role))
                ? "Review the selected worker's expertise and availability without exposing compensation or client rates."
                : isAuditor
                  ? 'Review the expertise and availability shown here without exposing compensation or client rates.'
                  : 'Keep your own workforce profile current without exposing compensation or client rates.',
            )}
          </p>
          {#if skillProblem}
            <ProblemNotice
              problem={skillProblem}
              kind={skillProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
              remedyLinks={globalRemedyLinks}
            />
          {/if}
          {#if (data.user.role === 'owner_admin' || data.user.role === 'finance_admin' || data.user.role === 'project_manager') && (data.workers?.length ?? 0) > 0}
            <form method="GET" action={href('profile')} class="worker-profile-selector">
              <label
                >{translate('Search team')}<input
                  type="search"
                  bind:value={profileWorkerSearch}
                  autocomplete="off"
                /></label
              >
              {#if profileWorkerSearch.trim() && profileMatchingWorkers.length === 0}
                <p class="form-help" role="status">{translate('No matching records.')}</p>
              {/if}
              <label
                >{translate('Inspect worker')}<select
                  name="worker"
                  required
                  bind:value={profileSelectedWorkerId}
                >
                  {#each profileVisibleWorkers as worker}
                    <option value={worker.id}
                      >{personDisplayName(worker.name, worker.email)} · {controlledValue(
                        'role',
                        String(worker.workforce_profile ?? worker.role),
                      )}</option
                    >
                  {/each}
                </select></label
              >
              <button type="submit">{translate('View worker profile')}</button>
            </form>
          {/if}
          {#if !isAuditor}
            {#if profileExpertiseOptions.length === 0}
              <p class="form-help">
                {translate(
                  data.user.role === 'owner_admin'
                    ? 'No expertise options are available. Configure the expertise catalog before adding expertise.'
                    : 'No expertise options are available. Ask the owner to configure the expertise catalog before adding expertise.',
                )}
                {#if data.user.role === 'owner_admin'}
                  <a href={`${href('planning')}#planning-skills`}
                    >{translate('Manage expertise catalog')}</a
                  >
                {/if}
              </p>
            {/if}
            {#if profileExpertiseOptions.length > 0 || skillFailure?.operation === 'setWorkerSkill'}
              <details
                class="admin-details profile-skill-details"
                open={skillFailure?.operation === 'setWorkerSkill' &&
                  skillValue('setWorkerSkill', 'workerId') === profileWorkerId}
              >
                <summary class="primary-button">{translate('Add expertise')}</summary>
                <form
                  method="POST"
                  action="?/setWorkerSkill#profile-skills"
                  data-workforce-operation="setWorkerSkill"
                  data-workforce-origin="profile"
                  class="admin-form-grid"
                  use:formValidation
                >
                  <input type="hidden" name="workerId" value={profileWorkerId} />
                  <label
                    >{translate('Expertise')}
                    <select name="skillId" value={skillValue('setWorkerSkill', 'skillId')} required>
                      <option value="">{translate('Select expertise')}</option>
                      {#if missingChoice(skillValue('setWorkerSkill', 'skillId'), data.allSkills ?? data.skills ?? [], skillChoiceId)}<option
                          value={skillValue('setWorkerSkill', 'skillId')}
                          disabled>{translate('Expertise')} · {translate('Unavailable')}</option
                        >{/if}
                      {#each data.allSkills ?? data.skills ?? [] as skill}
                        <option value={skillChoiceId(skill)}>{skill.name}</option>
                      {/each}
                    </select>
                  </label>
                  <label
                    >{translate('Proficiency (1-5)')}
                    <input
                      name="proficiency"
                      type="number"
                      min="1"
                      max="5"
                      value={skillValue('setWorkerSkill', 'proficiency', '3')}
                      required
                    />
                  </label>
                  <button disabled={profileExpertiseOptions.length === 0}
                    >{translate('Add expertise')}</button
                  >
                </form>
              </details>
            {/if}
            {#if (data.skills?.length ?? 0) > 0 || skillFailure?.operation === 'deleteWorkerSkill'}
              <details
                class="admin-details profile-skill-details"
                open={skillFailure?.operation === 'deleteWorkerSkill' &&
                  skillValue('deleteWorkerSkill', 'workerId') === profileWorkerId}
              >
                <summary class="primary-button">{translate('Remove expertise')}</summary>
                <form
                  method="POST"
                  action="?/deleteWorkerSkill#profile-skills"
                  data-workforce-operation="deleteWorkerSkill"
                  data-workforce-origin="profile"
                  class="admin-form-grid"
                  use:formValidation
                >
                  <input type="hidden" name="workerId" value={profileWorkerId} />
                  <label
                    >{translate('Expertise')}
                    <select
                      name="skillId"
                      value={skillValue('deleteWorkerSkill', 'skillId')}
                      required
                    >
                      <option value="">{translate('Select expertise')}</option>
                      {#if missingChoice(skillValue('deleteWorkerSkill', 'skillId'), data.skills ?? [], skillChoiceId)}<option
                          value={skillValue('deleteWorkerSkill', 'skillId')}
                          disabled>{translate('Expertise')} · {translate('Unavailable')}</option
                        >{/if}
                      {#each data.skills ?? [] as skill}
                        <option value={skillChoiceId(skill)}>{skill.name}</option>
                      {/each}
                    </select>
                  </label>
                  {#if profileAssignedExpertise.length === 0}
                    <p class="form-help">
                      {translate(
                        'No expertise is assigned to this profile, so there is nothing to remove.',
                      )}
                    </p>
                  {/if}
                  <button class="danger" disabled={profileAssignedExpertise.length === 0}
                    >{translate('Remove expertise')}</button
                  >
                </form>
              </details>
            {/if}
          {/if}
          <TableRegion
            class="table-wrap worker-profile-table"
            mobileMode="scroll"
            label={translate('Expertise and availability')}
          >
            <table>
              <thead
                ><tr
                  ><th>{translate('Expertise')}</th><th>{translate('Proficiency')}</th><th
                    >{translate('Verified')}</th
                  ></tr
                ></thead
              ><tbody
                >{#each data.skills ?? [] as skill}<tr
                    ><td>{skill.name}</td><td>{skill.proficiency}/5</td><td
                      >{skill.verified_at ? translate('verified') : translate('self-reported')}</td
                    ></tr
                  >{:else}<tr><td colspan="3">{translate('No expertise recorded.')}</td></tr
                  >{/each}</tbody
              >
            </table>
          </TableRegion>
          {#key profileWorkerId}
            <AvailabilityCalendar
              records={data.availability ?? []}
              workerId={profileWorkerId}
              currentUserId={String(data.user.id)}
              timeZone={String((data as { availabilityTimeZone?: string }).availabilityTimeZone ?? 'UTC')}
              readOnly={isAuditor ||
                (data.user.role === 'finance_admin' && profileWorkerId !== String(data.user.id))}
              {form}
              {translate}
              {locale}
            />
          {/key}
          {#if data.user.role === 'owner_admin' && (data.workers?.length ?? 0) > 0 && (profileExpertiseOptions.length > 0 || profileRemovalExpertiseOptions.length > 0 || Boolean(skillFailure))}
            <section
              class="owner-workforce-controls"
              aria-labelledby="worker-profile-controls-title"
            >
              <div class="panel-title">
                <div>
                  <span class="portal-kicker">{translate('OWNER ADMIN')}</span>
                  <h3 id="worker-profile-controls-title">{translate('Manage worker profiles')}</h3>
                  <p class="form-help">
                    {translate(
                      'Assign expertise and availability windows for an individual worker. These controls do not expose compensation or client-rate data.',
                    )}
                  </p>
                </div>
              </div>
              <details
                class="admin-details"
                open={skillFailure?.operation === 'setWorkerSkill' ||
                  skillFailure?.operation === 'deleteWorkerSkill'}
              >
                <summary class="primary-button">{translate('Manage worker expertise')}</summary>
                {#if profileExpertiseOptions.length === 0}
                  <p class="form-help">
                    {translate(
                      'No expertise options are available. Configure the expertise catalog before adding expertise.',
                    )}
                    <a href={`${href('planning')}#planning-skills`}
                      >{translate('Manage expertise catalog')}</a
                    >
                  </p>
                {/if}
                <form
                  method="POST"
                  action="?/setWorkerSkill#profile-skills"
                  data-workforce-operation="setWorkerSkill"
                  data-workforce-origin="owner"
                  class="admin-form-grid"
                  use:formValidation
                >
                  <label
                    >{translate('Worker')}<select
                      name="workerId"
                      value={skillValue('setWorkerSkill', 'workerId')}
                      required
                    >
                      {#if missingChoice(skillValue('setWorkerSkill', 'workerId'), data.workers ?? [])}<option
                          value={skillValue('setWorkerSkill', 'workerId')}
                          disabled>{translate('Worker')} · {translate('Unavailable')}</option
                        >{/if}
                      {#each data.workers ?? [] as worker}
                        <option value={worker.id}
                          >{personDisplayName(worker.name, worker.email)} · {controlledValue(
                        'role',
                        String(worker.workforce_profile ?? worker.role),
                      )}</option
                        >
                      {/each}
                    </select></label
                  >
                  <label
                    >{translate('Expertise')}<select
                      name="skillId"
                      value={skillValue('setWorkerSkill', 'skillId')}
                      required
                    >
                      <option value="">{translate('Select expertise')}</option>
                      {#if missingChoice(skillValue('setWorkerSkill', 'skillId'), data.allSkills ?? data.skills ?? [], skillChoiceId)}<option
                          value={skillValue('setWorkerSkill', 'skillId')}
                          disabled>{translate('Expertise')} · {translate('Unavailable')}</option
                        >{/if}
                      {#each data.allSkills ?? data.skills ?? [] as skill}
                        <option value={skillChoiceId(skill)}>{skill.name}</option>
                      {/each}
                    </select></label
                  >
                  <label
                    >{translate('Proficiency (1–5)')}<input
                      name="proficiency"
                      type="number"
                      min="1"
                      max="5"
                      value={skillValue('setWorkerSkill', 'proficiency', '3')}
                      required
                    /></label
                  >
                  <button type="submit" disabled={profileExpertiseOptions.length === 0}
                    >{translate('Assign expertise')}</button
                  >
                </form>
                <form
                  method="POST"
                  action="?/deleteWorkerSkill#profile-skills"
                  data-workforce-operation="deleteWorkerSkill"
                  data-workforce-origin="owner"
                  class="admin-form-grid"
                  use:formValidation
                >
                  <label
                    >{translate('Worker')}<select
                      name="workerId"
                      value={skillValue('deleteWorkerSkill', 'workerId')}
                      required
                    >
                      {#if missingChoice(skillValue('deleteWorkerSkill', 'workerId'), data.workers ?? [])}<option
                          value={skillValue('deleteWorkerSkill', 'workerId')}
                          disabled>{translate('Worker')} · {translate('Unavailable')}</option
                        >{/if}
                      {#each data.workers ?? [] as worker}
                        <option value={worker.id}
                          >{personDisplayName(worker.name, worker.email)} · {controlledValue(
                        'role',
                        String(worker.workforce_profile ?? worker.role),
                      )}</option
                        >
                      {/each}
                    </select></label
                  >
                  <label
                    >{translate('Expertise')}<select
                      name="skillId"
                      value={skillValue('deleteWorkerSkill', 'skillId')}
                      required
                    >
                      <option value="">{translate('Select expertise')}</option>
                      {#if missingChoice(skillValue('deleteWorkerSkill', 'skillId'), profileRemovalExpertiseOptions, skillChoiceId)}<option
                          value={skillValue('deleteWorkerSkill', 'skillId')}
                          disabled>{translate('Expertise')} · {translate('Unavailable')}</option
                        >{/if}
                      {#each profileRemovalExpertiseOptions as skill}
                        <option value={skillChoiceId(skill)}>{skill.name}</option>
                      {/each}
                    </select></label
                  >
                  {#if profileRemovalExpertiseOptions.length === 0}
                    <p class="form-help">
                      {translate('No expertise options are available to remove.')}
                    </p>
                  {/if}
                  <button
                    class="danger"
                    type="submit"
                    disabled={profileRemovalExpertiseOptions.length === 0}
                    >{translate('Remove expertise')}</button
                  >
                </form>
              </details>
            </section>
          {/if}
          <TableRegion
            class="table-wrap worker-profile-table"
            mobileMode="scroll"
            label={translate('Availability')}
          >
            <table>
              <thead
                ><tr
                  ><th>{translate('Window')}</th><th>{translate('Status')}</th><th
                    >{translate('Note')}</th
                  ></tr
                ></thead
              ><tbody
                >{#each data.availability ?? [] as item}<tr
                    ><td
                      >{availabilityWindowText(item.starts_at, item.ends_at)}</td
                    ><td>{controlledValue('availability', item.availability)}</td><td
                      >{item.note ?? '—'}</td
                    ></tr
                  >{:else}<tr
                    ><td colspan="3">{translate('No availability windows recorded.')}</td></tr
                  >{/each}</tbody
              >
            </table>
          </TableRegion>
        </section>
        <ProfilePasswordCard {locale} email={data.user.email} {translate} />
        <section class="entry-panel security-panel">
          <span class="portal-kicker">{translate('ACCOUNT SECURITY')}</span>
          <h2>{personDisplayName(data.user.name, data.user.email)}</h2>
          <p>
            {data.user.email} · {controlledValue(
              'role',
              data.user.workforceProfile === 'external_technician' ||
                data.user.workforceProfile === 'supplier_coordinator'
                ? data.user.workforceProfile
                : (data.user.role ?? 'worker'),
            )}
          </p>
          <div class="security-methods">
            <div class="security-method-heading">
              <div>
                <span class="portal-kicker">{translate('PHISHING-RESISTANT ACCESS')}</span>
                <h3>{translate('Passkeys')}</h3>
              </div>
              <details class="account-security-fact" data-security-passkeys>
                <summary>{passkeysLoaded ? passkeys.length + ' ' + translate('registered') : translate('Passkeys')}</summary>
                {#if passkeys.length}
                  <ul class="security-list">
                    {#each passkeys as passkey}
                      <li>
                        <span>
                          <strong>{passkey.name || translate('Unnamed device')}</strong>
                          <small>{passkey.createdAt ? new Date(passkey.createdAt).toLocaleDateString() : translate('Registered device')}</small>
                        </span>
                        <button type="button" class="text-button danger" onclick={() => revokePasskey(passkey.id)}>{translate('Revoke')}</button>
                      </li>
                    {/each}
                  </ul>
                {:else if passkeysLoaded}
                  <p>{accountSecurityFacts[locale].noDevices}</p>
                {:else}
                  <button type="button" class="secondary-button" onclick={refreshPasskeys}>{translate('Retry')}</button>
                {/if}
              </details>
            </div>
            <p class="form-help">
              {translate(
                'Register a device passkey for faster, phishing-resistant sign-in. A passkey never leaves your device.',
              )}
            </p>
            <form class="inline-form" onsubmit={registerPasskey}>
              <label
                >{translate('Device name')}<input
                  name="passkeyName"
                  bind:value={passkeyName}
                  placeholder={translate('Work laptop')}
                  maxlength="80"
                /></label
              ><button type="submit">{translate('Register passkey')}</button>
            </form>

          </div>
          <div id="account-mfa" class="security-methods">
            <div class="security-method-heading">
              <div>
                <span class="portal-kicker">{translate('ACCOUNT MFA')}</span>
                <h3>{translate('Authenticator app')}</h3>
              </div>
              <details class="account-security-fact" data-security-mfa>
                <summary>{mfaNeedsReview ? mfaCopy.statusUnverified : mfaEnrolled ? translate('Enabled') : translate('Not enabled')}</summary>
                <p>{mfaNeedsReview ? mfaCopy.reviewMfaStatus : mfaEnrolled ? accountSecurityFacts[locale].enabled : accountSecurityFacts[locale].disabled}</p>
              </details>
            </div>
            <p class="form-help">
              {translate(
                'MFA is optional. Enabling it returns the setup URI and one-time recovery codes; store them in an approved password manager.',
              )}
            </p>
            {#if mfaProblem}
              <div data-profile-mfa-problem>
                <ProblemNotice
                  problem={mfaProblem}
                  kind={mfaProblemIsService(mfaProblem) ? 'service' : 'error'}
                  remedyLinks={mfaRemedyLinks}
                />
                {#if mfaProblem.correlationId && !mfaProblemIsService(mfaProblem)}
                  <small
                    >{portalText(locale, 'problem.error.reference', {
                      correlationId: mfaProblem.correlationId,
                    })}</small
                  >
                {/if}
                {#if mfaProblem.remedies.some((remedy) => remedy.id === 'review_mfa_status')}
                  <a
                    data-sveltekit-reload
                    href={`${base}/app/profile?lang=${locale}#account-mfa`}
                    onclick={reviewCurrentMfaStatus}>{mfaCopy.reviewMfaStatus}</a
                  >
                {/if}
              </div>
            {/if}
            {#if mfaEnrolled}
              <p class="form-help" data-mfa-disable-warning>{mfaCopy.disableWarning}</p>
            {/if}
            <div class="inline-actions">
              {#if !mfaEnrolled && !mfaSetupUri}<button
                  type="button"
                  disabled={mfaBusy || mfaNeedsReview}
                  onclick={() => toggleMfa('enable')}>{translate('Enable MFA')}</button
                >{/if}
              {#if mfaEnrolled}<button
                  type="button"
                  class="secondary"
                  disabled={mfaBusy || mfaNeedsReview}
                  onclick={() => toggleMfa('disable')}>{translate('Disable MFA')}</button
                >{/if}
            </div>
            {#if mfaSetupUri}
              <div class="security-setup" aria-live="polite">
                <p><strong>{translate('Finish authenticator setup')}</strong></p>
                <p class="form-help">
                  {translate(
                    'Add this URI to your authenticator, then enter the current six-digit code to confirm the device. Recovery codes are shown once; store them securely.',
                  )}
                </p>
                <!-- T82: a key to type into the app (no raw link as the only way), and a way out. -->
                {#if mfaSetupKey}
                  <p class="security-key">
                    <span>{mfaKeyCopy.key}</span>
                    <code data-mfa-setup-key>{mfaSetupKey}</code>
                    <button
                      type="button"
                      class="secondary-button"
                      onclick={() => void navigator.clipboard?.writeText(mfaSetupKey.replaceAll(' ', ''))}
                      >{mfaKeyCopy.copy}</button
                    >
                  </p>
                {/if}
                <details>
                  <summary>{mfaKeyCopy.link}</summary>
                  <code class="security-uri">{mfaSetupUri}</code>
                </details>
                {#if mfaBackupCodes.length}
                  <p class="security-codes" aria-label={translate('One-time recovery codes')}>
                    {mfaBackupCodes.join(' · ')}
                  </p>
                {/if}
                <form class="inline-form" onsubmit={verifyMfa}>
                  <label
                    >{translate('Authenticator code')}<input
                      id="profile-mfa-code"
                      bind:value={mfaCode}
                      aria-invalid={Boolean(mfaProblem?.fieldErrors.code?.length)}
                      aria-describedby={mfaProblem?.fieldErrors.code?.length
                        ? 'profile-mfa-code-error'
                        : undefined}
                      inputmode="numeric"
                      autocomplete="one-time-code"
                      pattern={'[0-9]{6}'}
                      minlength="6"
                      maxlength="6"
                      required
                    /></label
                  >{#if mfaProblem?.fieldErrors.code?.[0]}<p
                      id="profile-mfa-code-error"
                      class="field-error"
                    >
                      {portalText(locale, mfaProblem.fieldErrors.code[0], mfaProblem.params)}
                    </p>{/if}<button type="submit" disabled={mfaBusy || mfaNeedsReview}
                    >{translate('Verify MFA')}</button
                  ><button type="button" class="secondary-button" onclick={cancelMfaSetup}
                    >{mfaKeyCopy.cancel}</button
                  >
                </form>
              </div>
            {/if}
          </div>
          {#if securityMessage}<p class="action-message" role="status">
              {translate(securityMessage)}
            </p>{/if}
        </section>
      </div>
    {:else if data.section === 'notifications'}
      <NotificationSection
        records={data.records ?? []}
        serverPage={data.notificationPage}
        {form}
        currentUserId={String(data.user.id)}
        {base}
        {locale}
        {translate}
      />
    {:else if data.section === 'audit'}
      <AuditLogSection
        rows={data.audit ?? []}
        view={data.auditView ?? 'business'}
        filter={data.auditFilter ?? { range: '7', from: '', to: '', actor: '', type: '', find: '' }}
        total={data.auditTotal ?? 0}
        pageNumber={data.auditPage ?? 1}
        pages={data.auditPages ?? 1}
        pageSize={data.auditPageSize ?? 25}
        actors={data.auditActors ?? []}
        entityTypes={data.auditEntityTypes ?? []}
        {base}
        {locale}
        {translate}
        actionLabel={auditActionLabel}
        timestampLabel={auditTimestampLabel}
        utcIso={auditUtcIso}
        detailsDisplay={auditDetailsDisplay}
      />
    {:else}
      <section class="record-list full">
        <div class="panel-title"><h2 data-portal-live-text>{translate(currentTitle)}</h2></div>
        <div class="empty">{translate('Nothing is available in this view yet.')}</div>
      </section>
    {/if}
  </main>
  <span class="visually-hidden" role="status">{quietRecordEdit ? actionFeedback : ''}</span>
  <ToastRegion toasts={toastItems} label={translate('Notifications')} ondismiss={dismissToast} />
  <nav class="bottom-nav" aria-label={translate('Mobile navigation')}>
    {#each mobileNavigation as item}
      {@const pending = navigationBadges[item.section as 'approvals'] ?? 0}
      <a
        class:active={activeDestination === item}
        href={itemHref(item)}
        aria-current={activeDestination === item ? 'page' : undefined}
        aria-label={pending > 0
          ? `${translate(item.label)} · ${pending} ${translate('pending')}`
          : undefined}
        ><span class="bottom-nav-icon" aria-hidden="true"
          ><PortalNavIcon path={navIconPath(item.label)} /></span
        ><span class="bottom-nav-label">{translate(item.shortLabel ?? item.label)}</span
        >{#if pending > 0}<span class="bottom-nav-badge" aria-hidden="true"
            >{pending > 99 ? '99+' : pending}</span
          >{/if}</a
      >
    {/each}
    <button
      type="button"
      class="bottom-nav-more"
      aria-controls="portal-navigation"
      aria-expanded={menuOpen}
      onclick={() => (menuOpen = true)}
      class:active={Boolean(activeDestination) && !mobileNavigation.includes(activeDestination!)}
    >
      <span class="bottom-nav-icon" aria-hidden="true"
        ><PortalNavIcon path="M5 12h.01M12 12h.01M19 12h.01" /></span
      >
      <span class="bottom-nav-label">{translate('More')}</span>
    </button>
  </nav>
</div>

<style>
  .pay-interval-line {
    margin: 0.25rem 0 0.75rem;
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: center;
  }
  /* Review 2026-11-29 item 35: "Use this period" is a real tap target, not 21px text. */
  .pay-interval-line a {
    display: inline-flex;
    align-items: center;
    min-height: 2.5rem;
    padding: 0 0.85rem;
    border: 1px solid var(--ja-border-strong, #b9b9b3);
    border-radius: 0.5rem;
    font-weight: 600;
    text-decoration: none;
  }
  .pay-period-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  .pay-period-list li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem 1rem;
    padding: 0.6rem 0;
    border-bottom: 1px solid var(--ja-border, #deded8);
  }
  .pay-period-list .state-tag {
    white-space: normal;
  }
  /* Count badges ("8 registros") never overflow their pill; long button labels wrap. */
  .pay-activity .panel-title > span,
  .pay-reimbursements .panel-title > span {
    flex: 0 0 auto;
    min-width: max-content;
    padding: 0.15rem 0.6rem;
  }
  .pay-export-actions .record-actions {
    flex-wrap: wrap;
  }
  .pay-export-actions .record-actions button,
  .pay-export-actions .record-actions a {
    white-space: normal;
    max-width: 100%;
  }
  .pay-summary {
    display: grid;
    gap: 0.6rem;
    margin-bottom: 1rem;
  }
  .pay-summary h2 {
    margin: 0;
  }
  .pay-summary-currency {
    margin: 0.6rem 0 0;
    font-size: 1rem;
  }
  .pay-summary-when {
    margin: 0;
  }
  .pay-summary-extras {
    display: grid;
    gap: 0.35rem;
    font-size: 0.95rem;
  }
  .pay-summary-extras ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.25rem;
  }
  .pay-summary-extras li {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.25rem 1rem;
  }
  .pay-summary-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
    gap: 0.6rem;
  }
  .pay-summary-tile {
    display: grid;
    gap: 0.25rem;
    min-height: 44px;
    padding: 1rem 1.1rem;
    border: 1px solid var(--ja-border-strong, #b9b9b3);
    border-radius: 0.875rem;
    background: var(--ja-surface, #fff);
    color: var(--ja-text-primary, #24251f);
    text-decoration: none;
  }
  .pay-summary-tile span {
    font-weight: 700;
  }
  .pay-summary-tile strong {
    font-size: 1.6rem;
  }
  .pay-summary-tile small {
    color: var(--ja-text-secondary, #5b6573);
  }
  .pay-summary-tile.is-earned {
    border-color: var(--ja-ink, #24251f);
    border-width: 2px;
  }
  .pay-more > summary {
    display: flex;
    align-items: center;
    min-height: 48px;
    font-weight: 700;
    cursor: pointer;
  }
  .document-workspace {
    overflow-anchor: none;
  }
  .bottom-nav-label {
    display: block;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .bottom-nav a,
  .bottom-nav-more {
    position: relative;
  }
  .bottom-nav-badge {
    position: absolute;
    top: 0.35rem;
    left: calc(50% + 0.9rem);
    min-width: 1.25rem;
    width: max-content;
    padding: 0.05rem 0.3rem;
    border-radius: 999px;
    white-space: nowrap;
    background: var(--ja-red, #b42318);
    color: #fff;
    font-size: 0.6875rem;
    font-weight: 700;
    line-height: 1.3;
    text-align: center;
  }
  .bottom-nav-more {
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    font-size: 0.7rem;
  }
  .bottom-nav-more.active {
    color: var(--ja-ink);
    border-top-color: var(--ja-red);
    background: var(--ja-canvas);
  }
  @media (max-width: 620px) {
    /* Compact page heading on phones so the first field sits high on the screen. */
    #portal-main > .portal-title {
      flex-direction: row;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem 1rem;
      margin-bottom: 1rem;
      padding-bottom: 0;
      border-bottom: 0;
    }
    #portal-main > .portal-title h1 {
      margin: 0;
      font-size: 1.625rem;
      line-height: 1.2;
    }
    #portal-main > .portal-title > .portal-heading-tools {
      width: auto;
      margin-left: auto;
    }
    /* Printing is a desk task; phones keep the browser's own print/share. */
    #portal-main > .portal-title .print-trigger {
      display: none;
    }
  }
  .document-entry {
    flex-wrap: wrap;
  }
  [data-document-facts] {
    max-width: 32rem;
  }
  [data-document-facts] summary {
    display: list-item;
    cursor: pointer;
    min-height: 2.75rem;
    align-content: center;
  }
  [data-document-facts] dl {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 0.3rem 0.75rem;
  }
  [data-document-facts] dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .document-download-feedback {
    flex: 1 1 100%;
    min-width: 0;
  }
  .document-download-feedback > button {
    min-height: 2.75rem;
  }
  .planning-workers-fieldset {
    grid-column: 1 / -1;
    min-width: 0;
  }
  .planning-periods {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin: 0.25rem 0 0.75rem;
  }
  .planning-periods a {
    min-height: 40px;
    display: inline-flex;
    align-items: center;
    padding: 0 0.9rem;
    border-radius: 999px;
    border: 1px solid var(--ja-control-border, #b8c0cc);
    text-decoration: none;
    color: var(--ja-ink, #1c2430);
    font-weight: 600;
    background: var(--ja-white, #fff);
  }
  .document-list-search {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.5rem 0.75rem;
    margin: 0.5rem 0 0.75rem;
  }
  .document-list-search label {
    display: grid;
    gap: 0.25rem;
    flex: 1 1 14rem;
  }
  .document-list-search label:nth-of-type(2) {
    flex: 0 1 12rem;
  }
  .planning-periods a[aria-current='page'] {
    background: var(--ja-ink, #1c2430);
    border-color: var(--ja-ink, #1c2430);
    color: #fff;
  }
  .planning-filters {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: flex-end;
  }
  .planning-filters label {
    display: grid;
    gap: 0.2rem;
    flex: 1 1 12rem;
    font-size: 0.85rem;
    font-weight: 600;
  }
  .planning-filters .planning-search {
    flex: 2 1 16rem;
  }
  .planning-scope {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0.75rem 0 0.25rem;
    flex-wrap: wrap;
  }
  .planning-week-step {
    min-width: 44px;
    justify-content: center;
    flex: 0 0 auto;
  }
  .planning-scope > [data-planning-page-count] {
    flex: 1 1 0;
    min-width: 0;
  }
  .planning-rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
  }
  .planning-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 1rem;
    padding: 0.55rem 0;
    border-bottom: 1px solid var(--ja-line, #d5dbe3);
  }
  .planning-row-main {
    flex: 1 1 16rem;
    display: flex;
    flex-wrap: wrap;
    gap: 0.1rem 0.75rem;
    align-items: baseline;
    min-width: 0;
  }
  .planning-row-project {
    color: var(--ja-steel, #5b6573);
  }
  .planning-row-main .planning-record-detail {
    flex-basis: 100%;
  }
  .planning-row.is-editing {
    background: var(--ja-surface-muted, #f5f7fa);
  }
  .planning-editor {
    flex-basis: 100%;
    display: grid;
    gap: 0.6rem;
    padding: 0.75rem;
    border: 1px solid var(--ja-line, #d5dbe3);
    border-radius: var(--ja-radius, 10px);
    background: var(--ja-white, #fff);
  }
  .planning-pager {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    justify-content: center;
    margin-top: 0.75rem;
  }
  .planning-shift-detail {
    scroll-margin-top: 1rem;
  }
  .planning-shift-detail p {
    overflow-wrap: anywhere;
  }
  .planning-shift-facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
    gap: 0.8rem;
    margin: 1rem 0;
  }
  .planning-shift-facts div {
    min-width: 0;
  }
  .planning-shift-facts dt {
    color: var(--ja-text-secondary);
    font-size: 0.8rem;
  }
  .planning-shift-facts dd {
    margin: 0.2rem 0 0;
    overflow-wrap: anywhere;
    font-weight: 650;
  }
  @media (max-width: 767px) {
    :global(.portal-layout main .admin-form-grid.project-setup-form) {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
