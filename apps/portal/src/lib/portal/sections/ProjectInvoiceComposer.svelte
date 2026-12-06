<script lang="ts">
  import { base } from '$app/paths';
  import { deserialize } from '$app/forms';
  import { onDestroy, onMount, tick } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';
  import { readyComposerKeys, type ReadyComposerSelection } from '../ready-composer';
  import { readyDetailHref, readyDetailCopy } from '../ready-detail';
  import { moneyText } from '../money-copy';
  import InvoiceAssignmentExtrasEditor from './InvoiceAssignmentExtrasEditor.svelte';
  import InvoiceHourActions from './InvoiceHourActions.svelte';
  import ExpenseDecisionEditor from '../ExpenseDecisionEditor.svelte';
  import InvoiceWorkerRates from './InvoiceWorkerRates.svelte';
  import { SectionCard } from '../ui';
  import ProblemNotice from '../ui/ProblemNotice.svelte';
  import type { ProblemData } from '$lib/problem/contract';
  import { portalText, type PortalLocale } from '$lib/portal-i18n';
  import { billingReadinessMessageKey, billingReadinessReviewPath } from '../billing-readiness';
  import { compatibleBillingPeriod, type BillingPeriodStream } from '../billing-period-recovery';
  import { journeyText, journeyReason, journeyMoney } from '../project-invoice-journey';
  import { localeDecimalHoursFromMinutes } from '../minute-hours';
  import { intervalCopy, intervalLabel, periodRange } from '../interval-copy';
  import ProjectRecordEditSheet from './ProjectRecordEditSheet.svelte';
  import { projectRecordsText } from '../project-records-copy';
  import { expenseInvoiceText } from '../expense-invoice-copy';
  import type { InvoiceCompositionSource, InvoiceCompositionSourceRef } from '@ja/database';

  type Rule = Record<string, unknown>;
  type InvoiceComposerScope = {
    billingRuleId: string;
    periodStart: string;
    periodEnd: string;
  };
  type InvoiceComposerState = {
    canSwitchMode: boolean;
    hasUnresolvedOperation: boolean;
    safeToLeave: boolean;
    scope: InvoiceComposerScope;
  };
  type Reason = { code: string; sourceId?: string };
  type Issuing = {
    issues: string[];
    legalEntityId: string;
    revisions: Array<{
      revisionId: string;
      legalName: string;
      effectiveFrom: string;
      effectiveTo: string | null;
    }>;
    assignmentRequestKey: string;
    canManageNumbering: boolean;
  };
  type Inventory = {
    sources: InvoiceCompositionSource[];
    expensePolicies?: Array<{
      sourceId: string;
      available: boolean;
      clientRecoveryMinor: string | null;
      currency: string | null;
    }>;
    reasons: Reason[];
    currency: string;
    mode: string;
    issuing: Issuing;
  };
  type Preview = {
    state: string;
    reasons: Reason[];
    lines: Array<{ description: string; subtotalMinor: string }>;
    subtotalMinor: string;
    taxMinor: string;
    totalMinor: string;
    currency: string;
  };
  type Invoice = {
    id: string;
    state: string;
    number: string | null;
    pdfStatus: string;
    version: number;
    currency: string;
    totalMinor: string;
  };
  type Feedback = Partial<ProblemData> & {
    success?: boolean;
    message?: string;
    reasons?: Reason[];
  };
  let {
    projectId,
    rules,
    projects = [],
    projectTimezone = '',
    showProjectContext = true,
    locale = 'en',
    role,
    userId,
    initialRuleId = '',
    initialTimeRefs = [],
    readySelection = null,
    initialDate = '',
    initialPeriodStart = '',
    initialPeriodEnd = '',
    onScopeChange = (_scope: InvoiceComposerScope) => {},
    onStateChange = (_state: InvoiceComposerState) => {},
  }: {
    projectId?: string;
    rules: readonly Rule[];
    projects?: readonly Rule[];
    projectTimezone?: string;
    showProjectContext?: boolean;
    locale?: PortalLocale;
    role: string;
    userId: string;
    initialRuleId?: string;
    readySelection?: ReadyComposerSelection | null;
    initialTimeRefs?: Array<{ id: string; version: number }>;
    initialDate?: string;
    initialPeriodStart?: string;
    initialPeriodEnd?: string;
    onScopeChange?: (scope: InvoiceComposerScope) => void;
    onStateChange?: (state: InvoiceComposerState) => void;
  } = $props();
  const text = (key: Parameters<typeof journeyText>[1]) => journeyText(locale, key);
  function hoursFromMinutes(minutes: unknown): string {
    const hours = localeDecimalHoursFromMinutes(minutes, locale);
    return hours === '—' ? hours : `${hours} h`;
  }
  const supportedRules = $derived(
    rules.filter(
      (rule) =>
        String(rule.enabled) === '1' &&
        ['labor', 'expense', 'milestone'].includes(String(rule.stream_type)) &&
        (!projectId || String(rule.project_id) === projectId),
    ),
  );
  let ruleId = $state('');
  let start = $state('');
  let end = $state('');
  const rule = $derived(supportedRules.find((candidate) => String(candidate.id) === ruleId));
  /** Expenses on the same or a separate invoice (owner request 2026-11-26), for this stream. */
  const expenseNote = $derived.by(() => {
    if (!rule || String(rule.stream_type) !== 'labor') return null;
    if (Number(rule.include_expenses ?? rule.includeExpenses) === 1) return 'composerSame' as const;
    const separate = supportedRules.some(
      (candidate) =>
        String(candidate.stream_type) === 'expense' &&
        String(candidate.project_id) === String(rule.project_id) &&
        !candidate.effective_to,
    );
    return separate ? ('composerSeparate' as const) : null;
  });
  const currentProjectId = $derived(projectId ?? String(rule?.project_id ?? ''));
  const selectedProjectTimezone = $derived.by(() => {
    const explicit = String(projectTimezone ?? '').trim();
    if (explicit) return explicit;
    const project = projects.find((candidate) => String(candidate.id) === currentProjectId);
    return String(
      project?.timezone ??
        project?.project_timezone ??
        project?.projectTimezone ??
        rule?.timezone ??
        rule?.project_timezone ??
        rule?.projectTimezone ??
        '',
    ).trim();
  });
  const currentProjectName = $derived(
    String(
      rule?.project_name ?? rule?.projectName ?? rule?.project_number ?? rule?.projectNumber ?? '',
    ),
  );
  let inventory = $state<Inventory | null>(null);
  let sourceEditor = $state<InvoiceCompositionSource | null>(null);
  let sourceEditorAction = $state<'edit' | 'delete'>('edit');
  let extrasEditor = $state<InvoiceAssignmentExtrasEditor>();
  let selected = $state<string[]>([]);
  let preview = $state<Preview | null>(null);
  let invoice = $state<Invoice | null>(null);
  let typeFilter = $state('');
  let previewIdentity = $state('');
  let frozenCreate = $state<Record<string, unknown> | null>(null);
  let responseUncertain = false;
  let busy = $state(false);
  let worker = $state('');
  let stateFilter = $state('all');
  let allProjectRecords = $state(true);
  let serviceFrom = $state('');
  let serviceThrough = $state('');
  let preserveSelectionOnReload = $state(false);
  let feedback = $state<Feedback | null>(null);
  let rateSaving = $state(false);
  let rateReview = $state('');
  let notice = $state('');
  let requestKey = $state('');
  let uncertainCreate = $state(false);
  let loadedScope = $state('');
  let mounted = $state(false);
  let revision = $state('');
  let assignmentFrom = $state('');
  let assignmentTo = $state('');
  let assignmentReason = $state('');
  let numberingPrefix = $state('');
  let numberingDigits = $state('6');
  let numberingFrom = $state('');
  let accountantDate = $state('');
  let formBusy = $state(false);
  let scopeSyncing = $state(false);
  let polling: ReturnType<typeof setTimeout> | undefined;
  const endpoint = `${base}/app/api/billing/composer`;
  let switchPlan = $state<{target: Rule; inventory: Inventory; from: string; picks: string[]} | null>(null);
  let switchError = $state(false);
  const streamBusy = $derived(Boolean(readySelection || busy || formBusy || rateSaving || invoice || frozenCreate || uncertainCreate));
  const otherKind = $derived(rule?.stream_type === 'expense' ? 'time' : rule?.stream_type === 'labor' && Number(rule.include_expenses) !== 1 ? 'expense' : null);
  const otherRules = $derived(supportedRules.filter(item => String(item.project_id) === currentProjectId &&
    (otherKind === 'time' ? item.stream_type === 'labor' : otherKind === 'expense' && (item.stream_type === 'expense' || (item.stream_type === 'labor' && Number(item.include_expenses) === 1)))));
  const key = (source: InvoiceCompositionSourceRef) => `${source.type}:${source.id}`;
  const selectedSources = $derived(
    (inventory?.sources ?? []).filter((source) => selected.includes(key(source))),
  );
  const workers = $derived([
    ...new Map(
      (inventory?.sources ?? []).filter(source => source.workerId).map((source) => [source.workerId, source.workerName]),
    ).entries(),
  ]);
  const containingInvoices = $derived([
    ...new Map(
      (inventory?.sources ?? []).flatMap((source) =>
        source.containingInvoice
          ? [[source.containingInvoice.id, source.containingInvoice] as const]
          : [],
      ),
    ).values(),
  ]);
  const containingInvoiceHref = (id: string, edit = false) =>
    `${base}/app/billing/invoices/${encodeURIComponent(id)}?lang=${locale}${edit ? '&edit=1#invoice-draft-details' : ''}`;
  function quickRecordHref(source: InvoiceCompositionSource) {
    const params = new URLSearchParams({
      newInvoice: '1', project: currentProjectId, billingRuleId: ruleId,
      periodStart: start, periodEnd: end, lang: locale,
      [source.type === 'time' ? 'focusHour' : 'focusExpense']: source.id,
    });
    return `${base}/app/billing?${params}`;
  }
  const reserved = (source: InvoiceCompositionSource) =>
    !['unlocked', 'locked'].includes(source.billingState);
  const needsApproval = (source: InvoiceCompositionSource) =>
    !source.financeAccepted || source.approvalState !== 'approved';
  const expenseExcluded = (source: InvoiceCompositionSource) =>
    source.blockers.some(reason => reason.code === 'source_not_billable' || reason.code === 'missing_expense_classification');
  const editableExpense = (source: InvoiceCompositionSource) =>
    source.type === 'expense' && (role === 'owner_admin' || role === 'finance_admin') &&
    ['draft','needs_changes','submitted','approved'].includes(source.approvalState) &&
    !source.containingInvoice && !source.rechargedToSupplier && !reserved(source);
  async function refreshReceiptDecision(id: string, chargeClient?: boolean) {
    const hadPreview = Boolean(preview);
    invalidateSelection();
    if (!(await loadRecords(true))) {
      rateReview = moneyText(locale, 'ratePreviewFailed');
      return;
    }
    const updated = inventory?.sources.find(source => source.type === 'expense' && source.id === id);
    if (updated && editableExpense(updated) && chargeClient !== undefined) {
      toggle(updated, chargeClient && !expenseExcluded(updated));
    }
    if (hadPreview && selected.length) await command('preview');
  }
  // "Approve & include" (owner decisions 2026-11-17): the owner approves on the worker's
  // behalf from any pre-approval state; the server audits every step. D6: Finance only
  // takes the finance step on records the owner or the project manager already approved.
  const canApprove = (source: InvoiceCompositionSource) =>
    !reserved(source) &&
    (role === 'owner_admin'
      ? ['draft', 'needs_changes', 'submitted', 'approved'].includes(source.approvalState)
      : role === 'finance_admin' && source.approvalState === 'approved') &&
    needsApproval(source);
  /** One row per blocker code (never one per record): count, people and hours. */
  function groupedReasons(reasons: readonly Reason[]) {
    const groups = new SvelteMap<string, { reason: Reason; count: number; workers: Set<string>; minutes: number }>();
    for (const reason of reasons) {
      const group = groups.get(reason.code) ?? { reason, count: 0, workers: new Set<string>(), minutes: 0 };
      group.count += 1;
      const source = reason.sourceId
        ? inventory?.sources.find((candidate) => candidate.id === reason.sourceId)
        : undefined;
      if (source) {
        group.workers.add(source.workerName);
        group.minutes += source.minutes ?? 0;
      }
      groups.set(reason.code, group);
    }
    return [...groups.values()];
  }
  const groupLabel = (group: ReturnType<typeof groupedReasons>[number]) =>
    [
      reasonText(group.reason.code),
      group.count > 1 || group.workers.size
        ? `${group.count} · ${[...group.workers].join(', ')}${group.minutes ? ` ${hoursFromMinutes(group.minutes)}` : ''}`
        : '',
    ]
      .filter(Boolean)
      .join(' — ');
  const approvalCodes = new Set([
    'pending_time_submission',
    'pending_time_approval',
    'pending_time_finance_review',
    'pending_expense_approval',
    'pending_expense_submission',
    'pending_expense_finance_review',
  ]);
  const pendingSelected = $derived(selectedSources.filter(canApprove));
  const visible = $derived(
    (inventory?.sources ?? []).filter(
      (source) =>
        (!readySelection || selected.includes(key(source))) &&
        (allProjectRecords || (Boolean(source.date) && (!serviceFrom || source.date >= serviceFrom) && (!serviceThrough || source.date <= serviceThrough))) &&
        (!typeFilter || source.type === typeFilter) &&
        (!worker || source.workerId === worker) &&
        (stateFilter === 'all' ||
          (stateFilter === 'pending' && needsApproval(source) && !reserved(source)) ||
          (stateFilter === 'ready' && !needsApproval(source) && source.blockers.length === 0) ||
          (stateFilter === 'billed' && reserved(source))),
    ),
  );
  const currentScope = $derived(
    JSON.stringify({
      projectId: currentProjectId,
      billingRuleId: ruleId,
      periodStart: start,
      periodEnd: end,
    }),
  );
  function loadIdentity(): string {
    return JSON.stringify({ scope: currentScope, rule });
  }
  const selectionCurrent = $derived(loadedScope === currentScope && !invoice);
  const shownProblem = $derived(
    feedback?.code && feedback.messageKey && feedback.correlationId
      ? (feedback as ProblemData)
      : null,
  );
  const reasonText = (code: string) =>
    journeyReason(locale, code) ?? portalText(locale, billingReadinessMessageKey(code));
  const setupHref = $derived(
    `${base}/app/projects/${encodeURIComponent(currentProjectId)}?tab=billing&billingStep=people&lang=${locale}`,
  );
  const timeHref = $derived(
    `${base}/app/time?action=log-time&project=${encodeURIComponent(currentProjectId)}&lang=${locale}`,
  );
  const expenseHref = $derived(
    `${base}/app/expenses?action=record-expense&project=${encodeURIComponent(currentProjectId)}&lang=${locale}`,
  );
  const blockerHref = (reason: Reason) =>
    ['source_not_billable','missing_expense_classification'].includes(reason.code) &&
      visible.some(source => source.id === reason.sourceId && editableExpense(source))
      ? '#composer-source-' + reason.sourceId
      : reason.code === 'source_requires_remaining_period_billing'
      ? `${base}/app/billing?project=${encodeURIComponent(currentProjectId)}&assistantSurface=invoice-create&mode=whole-period&billingRuleId=${encodeURIComponent(ruleId)}&periodStart=${start}&periodEnd=${end}&lang=${locale}`
      : ['missing_client_rate', 'missing_internal_cost', 'missing_compensation_rule'].includes(
            reason.code,
          )
        ? setupHref
        : `${base}/app${billingReadinessReviewPath([reason.code], currentProjectId, { start, end }, reason.sourceId)}`;
  const selectionIdentity = () => JSON.stringify({ scope: currentScope, refs: refs() });
  const hiddenSelected = $derived(
    selectedSources.filter((source) => !visible.some((row) => key(row) === key(source))).length,
  );
  const visibleCountText = $derived.by(() => {
    const total = inventory?.sources.length ?? 0;
    if (locale === 'es') return `${visible.length} de ${total} registros visibles`;
    if (locale === 'pt') return `${visible.length} de ${total} registros visíveis`;
    return `${visible.length} of ${total} records visible`;
  });
  const refs = () => selectedSources.map(({ type, id, version }) => ({ type, id, version }));
  function invalidateSelection() {
    preview = null;
    previewIdentity = '';
    feedback = null;
    notice = '';
    requestKey = crypto.randomUUID();
  }
  async function reviewSwitch(targetId: string) {
    if (streamBusy || targetId === ruleId) return;
    const target = supportedRules.find(candidate => String(candidate.id) === targetId);
    if (!target || !start || !end || start > end) return;
    const from = currentScope;
    switchError = false;
    switchPlan = null;
    busy = true;
    try {
      const params = new URLSearchParams({projectId:String(target.project_id),billingRuleId:targetId,periodStart:start,periodEnd:end,inventory:'project'});
      const response = await fetch(endpoint + '?' + params);
      if (!response.ok) throw new Error();
      const next = await response.json() as Inventory;
      if (!Array.isArray(next.sources)) throw new Error();
      if (from === currentScope) {
        const picks = next.sources.filter(row => selected.includes(key(row)) && !reserved(row)).map(key);
        switchPlan = {target, inventory:next, from, picks};
        await tick();
        document.querySelector<HTMLElement>('[data-composer-switch-review]')?.focus();
      }
    } catch { switchError = true; }
    finally { busy = false; }
  }
  function toggleSwitchSource(source: InvoiceCompositionSource, checked: boolean) {
    if (!switchPlan || reserved(source)) return;
    const keys = source.type === 'time' ? switchPlan.inventory.sources.filter(row =>
      row.type === 'time' && (source.id === row.id || source.selectedDependencies.includes(row.id)) && !reserved(row)).map(key) : [key(source)];
    switchPlan.picks = checked ? [...new Set([...switchPlan.picks, ...keys])] : switchPlan.picks.filter(id => !keys.includes(id));
  }
  function addSwitchRecords() {
    if (!switchPlan) return;
    const available = switchPlan.inventory.sources.filter(source => !reserved(source));
    switchPlan.picks = [...new Set([...switchPlan.picks, ...available.map(key)])];
  }
  function applySwitch() {
    if (!switchPlan || streamBusy || switchPlan.from !== currentScope) return;
    const {target, inventory:next, picks} = switchPlan;
    ruleId = String(target.id);
    inventory = next;
    selected = [...picks];
    loadedScope = currentScope;
    typeFilter = '';
    if (!next.sources.some(row => row.workerId === worker)) worker = '';
    invalidateSelection();
    revision = next.issuing.revisions.find(item => item.effectiveFrom <= start && (!item.effectiveTo || item.effectiveTo >= end))?.revisionId ?? '';
    assignmentFrom = start;
    assignmentTo = assignmentReason = numberingPrefix = numberingFrom = accountantDate = rateReview = '';
    numberingDigits = '6';
    switchPlan = null;
  }
  function toggle(source: InvoiceCompositionSource, checked: boolean) {
    if (readySelection || busy || invoice || uncertainCreate) return;
    const grouped =
      source.type === 'time'
        ? (inventory?.sources ?? []).filter(
            (row) => row.type === 'time' && source.selectedDependencies.includes(row.id),
          )
        : [source];
    const keys = grouped.filter((row) => !reserved(row)).map(key);
    selected = checked
      ? [...new Set([...selected, ...keys])]
      : selected.filter((item) => !keys.includes(item));
    invalidateSelection();
  }
  function selectVisible() {
    if (readySelection) return;
    const next = new SvelteSet(selected);
    for (const source of visible.filter((row) => !reserved(row))) {
      if (source.type === 'time') {
        for (const row of inventory?.sources ?? [])
          if (row.type === 'time' && source.selectedDependencies.includes(row.id) && !reserved(row))
            next.add(key(row));
      } else next.add(key(source));
    }
    selected = [...next];
    invalidateSelection();
  }
  function scopeInput() {
    return {
      projectId: currentProjectId,
      billingRuleId: ruleId,
      periodStart: start,
      periodEnd: end,
    };
  }
  function periodStream(selectedRule: Rule): BillingPeriodStream {
    return {
      cadence: String(selectedRule.cadence_type) as BillingPeriodStream['cadence'],
      effectiveFrom: String(selectedRule.effective_from),
      effectiveTo: selectedRule.effective_to ? String(selectedRule.effective_to) : undefined,
      anchorDate: selectedRule.anchor_date ? String(selectedRule.anchor_date) : undefined,
      monthlyCutoffDay:
        selectedRule.monthly_cutoff_day == null
          ? undefined
          : Number(selectedRule.monthly_cutoff_day),
    };
  }
  function nextPeriodOf(candidate: Rule | undefined): { start: string; end: string } | null {
    const nextStart = String(candidate?.next_period_start ?? '');
    const nextEnd = String(candidate?.next_period_end ?? '');
    return /^\d{4}-\d{2}-\d{2}$/.test(nextStart) && /^\d{4}-\d{2}-\d{2}$/.test(nextEnd)
      ? { start: nextStart, end: nextEnd }
      : null;
  }
  function applyNextPeriod(): void {
    const period = nextPeriodOf(rule);
    if (!period) return;
    start = period.start;
    end = period.end;
    preserveSelectionOnReload = true;
    preview = null;
    feedback = null;
    notice = '';
  }
  function cadenceText(cadence: string): string {
    const labels = {
      every_14_days: 'cadenceEvery14Days',
      biweekly: 'cadenceEvery14Days',
      semi_monthly: 'cadenceSemiMonthly',
      'semi-monthly': 'cadenceSemiMonthly',
      weekly: 'cadenceWeekly',
      monthly: 'cadenceMonthly',
      custom: 'cadenceCustom',
      milestone: 'cadenceMilestone',
      manual: 'cadenceManual',
    } as const;
    const key = labels[cadence as keyof typeof labels];
    return key ? text(key) : cadence.trim() || text('cadenceManual');
  }
  function ruleStreamText(candidate: Rule): string {
    const streamType = String(candidate.stream_type ?? candidate.streamType ?? '').trim();
    return text(
      streamType === 'expense'
        ? 'expense'
        : streamType === 'milestone'
          ? 'milestoneStream'
          : streamType === 'other'
            ? 'otherStream'
            : Number(candidate.include_expenses ?? candidate.includeExpenses) === 1
              ? 'combined'
              : 'labor',
    );
  }
  function ruleProjectLabel(candidate: Rule): string {
    const number = String(candidate.project_number ?? candidate.projectNumber ?? '').trim();
    const name = String(candidate.project_name ?? candidate.projectName ?? '').trim();
    return [number, name].filter(Boolean).join(' · ') || currentProjectId;
  }
  function ruleEffectiveLabel(candidate: Rule): string {
    const from = String(candidate.effective_from ?? candidate.effectiveFrom ?? '').trim();
    const to = String(candidate.effective_to ?? candidate.effectiveTo ?? '').trim();
    return `${from || '—'} → ${to || '…'}`;
  }
  function shiftIsoDate(value: string, days: number): string {
    // Local calendar calculation returns an ISO string, not mutable component state.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const date = new Date(`${value}T12:00:00Z`);
    if (Number.isNaN(date.getTime())) return value;
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }
  function todayForTimezone(timezone: string): string {
    const utcToday = new Date().toISOString().slice(0, 10);
    if (!timezone) return utcToday;
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(new Date());
      const value = (kind: 'year' | 'month' | 'day') =>
        parts.find((part) => part.type === kind)?.value ?? '';
      const year = value('year');
      const month = value('month');
      const day = value('day');
      return year && month && day ? `${year}-${month}-${day}` : utcToday;
    } catch {
      return utcToday;
    }
  }
  function applyPeriodPreset(kind: 'current' | 'previous'): void {
    if (!rule) return;
    const today = todayForTimezone(selectedProjectTimezone);
    const anchor = kind === 'current' ? today : shiftIsoDate(start || today, -1);
    const period = compatibleBillingPeriod(periodStream(rule), { start: anchor, end: anchor });
    if (!period) return;
    start = period.start;
    end = period.end;
    preserveSelectionOnReload = true;
    preview = null;
    feedback = null;
    notice = '';
  }
  async function readResponse(response: Response, expectedLoadIdentity?: string) {
    responseUncertain = false;
    const result = await response.json().catch(() => {
      responseUncertain = true;
      return { success: false, code: 'INVOICE_COMPOSER_UNAVAILABLE' };
    });
    if (expectedLoadIdentity && loadIdentity() !== expectedLoadIdentity) return null;
    if (response.status >= 500) responseUncertain = true;
    if (!response.ok || result.success === false) {
      feedback = result;
      return null;
    }
    return result;
  }
  async function loadRecords(preserve = false, timeRefs: typeof initialTimeRefs = []): Promise<boolean> {
    if (!rule || busy || uncertainCreate) return false;
    if (!start || !end || start > end) return false;
    const requestIdentity = loadIdentity();
    const requestScope = currentScope;
    const requestInput = scopeInput();
    busy = true;
    feedback = null;
    preview = null;
    let loaded = false;
    try {
      const response = await fetch(`${endpoint}?${new URLSearchParams({ ...requestInput, inventory: 'project' })}`);
      const result = await readResponse(response, requestIdentity);
      if (loadIdentity() !== requestIdentity) {
        if (preserve) preserveSelectionOnReload = true;
        return false;
      }
      if (result) {
        inventory = result as Inventory;
        loadedScope = requestScope;
        selected = preserve
          ? selected.filter((value) =>
              inventory!.sources.some((source) => key(source) === value && !reserved(source)),
            )
          : [];
        if (readySelection) {
          const keys = readyComposerKeys(readySelection, inventory.currency, inventory.sources);
          selected = keys ?? [];
          if (!keys) feedback = { code: 'INVOICE_COMPOSER_SELECTION_INVALID' };
        } else if (timeRefs.length) {
          const inventoryById = new Map(inventory.sources.filter(source => source.type === 'time').map(source => [source.id, source]));
          const valid = timeRefs.every(ref => {
            const source = inventoryById.get(ref.id);
            return source && !source.containingInvoice && !reserved(source) && source.version === ref.version;
          });
          selected = valid ? timeRefs.map(ref => 'time:' + ref.id) : [];
          if (!valid) feedback = { code: 'INVOICE_COMPOSER_SELECTION_INVALID' };
        }
        if (!preserve) {
          assignmentFrom = start;
          assignmentTo = '';
          assignmentReason = '';
          numberingPrefix = '';
          accountantDate = '';
          numberingFrom = '';
        } else {
          assignmentFrom ||= start;
        }
        revision =
          inventory.issuing.revisions.find(
            (item) => item.effectiveFrom <= start && (!item.effectiveTo || item.effectiveTo >= end),
          )?.revisionId ?? '';
        preserveSelectionOnReload = false;
        loaded = true;
      }
    } catch {
      if (loadIdentity() === requestIdentity) feedback = { code: 'INVOICE_COMPOSER_UNAVAILABLE' };
      else if (preserve) preserveSelectionOnReload = true;
    } finally {
      busy = false;
    }
    return loaded;
  }
  async function command(operation: string) {
    if (busy || formBusy || (rateSaving && operation !== 'preview')) return;
    if (readySelection && !invoice && (operation === 'preview' || operation === 'create') && !frozenCreate) {
      const expected = inventory && readyComposerKeys(readySelection, inventory.currency, inventory.sources);
      if (!expected || expected.length !== selected.length || !expected.every(key => selected.includes(key)) ||
          readySelection.billingRuleId !== ruleId || readySelection.projectId !== currentProjectId) {
        feedback = { code: 'INVOICE_COMPOSER_SELECTION_INVALID' };
        return;
      }
    }
    if (operation === 'preview') rateReview = '';
    if (!invoice && selectedSources.length === 0 && !(operation === 'create' && frozenCreate)) {
      notice = text('none');
      return;
    }
    busy = true;
    feedback = null;
    notice = '';
    let input =
      operation === 'approveSources'
        ? {
            operation,
            projectId: currentProjectId,
            sources: pendingSelected.map(({ type, id, version }) => ({ type, id, version })),
          }
        : invoice
          ? {
              operation,
              projectId: currentProjectId,
              invoiceId: invoice.id,
              ...(operation === 'refreshInvoice'
                ? { expectedVersion: invoice.version }
                : { locale }),
            }
          : {
              operation,
              ...scopeInput(),
              sources: refs(),
              ...(readySelection ? { expectedReady: { currency: readySelection.currency, sources: readySelection.sources } } : {}),
              ...(operation === 'create' ? { requestKey } : {}),
            };
    if (operation === 'create') {
      frozenCreate ??= input;
      input = frozenCreate as typeof input;
    }
    const expectedLoadIdentity = operation === 'preview' ? loadIdentity() : undefined;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      });
      const result = await readResponse(response, expectedLoadIdentity);
      if (expectedLoadIdentity && loadIdentity() !== expectedLoadIdentity) return;
      if (result) {
        if (operation === 'preview') {
          preview = result as Preview;
          previewIdentity = selectionIdentity();
        } else if (result.invoice) {
          invoice = result.invoice;
          uncertainCreate = false;
          frozenCreate = null;
          preview = null;
          schedulePoll();
        } else if (operation === 'approveSources') {
          busy = false;
          await loadRecords(true);
          notice = text('done');
          return;
        }
      } else {
        if (operation === 'create') {
          uncertainCreate = responseUncertain;
          if (!uncertainCreate) frozenCreate = null;
        }
        if (invoice) await refreshInvoice();
      }
    } catch {
      if (!expectedLoadIdentity || loadIdentity() === expectedLoadIdentity)
        feedback = { code: 'INVOICE_COMPOSER_UNAVAILABLE' };
      if (operation === 'create') uncertainCreate = true;
    } finally {
      busy = false;
    }
  }
  const expenseKeys = new SvelteMap<string, string>();
  async function applyExpense(source: InvoiceCompositionSource) {
    if (busy || formBusy || uncertainCreate || loadedScope !== currentScope) return;
    const identity = `${source.id}:${source.version}`;
    const requestKey = expenseKeys.get(identity) ?? crypto.randomUUID();
    expenseKeys.set(identity, requestKey);
    busy = true;
    feedback = null;
    try {
      const result = await readResponse(
        await fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            operation: 'applyExpenseConditions',
            projectId: currentProjectId,
            source: { type: 'expense', id: source.id, version: source.version },
            requestKey,
          }),
        }),
      );
      if (result) {
        busy = false;
        await loadRecords(true);
        notice = text('done');
      }
    } catch {
      feedback = { code: 'INVOICE_COMPOSER_UNAVAILABLE' };
    } finally {
      busy = false;
    }
  }
  async function refreshInvoice() {
    if (!invoice) return;
    try {
      const result = await readResponse(
        await fetch(
          `${endpoint}?${new URLSearchParams({ projectId: currentProjectId, invoiceId: invoice.id })}`,
        ),
      );
      if (result) invoice = result.invoice;
    } catch {
      feedback = { code: 'INVOICE_COMPOSER_UNAVAILABLE' };
    }
  }
  function schedulePoll() {
    if (polling) clearTimeout(polling);
    if (
      invoice &&
      ['issued', 'sent', 'partially_paid', 'paid'].includes(invoice.state) &&
      !['ready', 'failed'].includes(invoice.pdfStatus)
    )
      polling = setTimeout(async () => {
        await refreshInvoice();
        schedulePoll();
      }, 2500);
  }
  async function saveRequirement(
    event: SubmitEvent,
    action: string,
    successMessage = text('done'),
  ) {
    event.preventDefault();
    if (busy || formBusy || loadedScope !== currentScope) return;
    const element = event.currentTarget as HTMLFormElement;
    if (!element.reportValidity()) return;
    const fields = new FormData(element);
    if (fields.has('reason')) {
      const note = String(fields.get('reason') ?? '').trim();
      const label = action.endsWith('deleteInvoice') ? 'Invoice draft discarded' : 'Invoice issuer assigned';
      if (note.length < 5) fields.set('reason', label + (note ? ' · ' + note : ''));
    }
    formBusy = true;
    feedback = null;
    try {
      const response = await fetch(action, {
        method: 'POST',
        headers: { 'x-sveltekit-action': 'true' },
        body: fields,
      });
      const result = deserialize(await response.text());
      if (result.type === 'success') {
        await loadRecords(true);
        notice = successMessage;
      } else if (result.type === 'failure') feedback = result.data as Feedback;
      else feedback = { code: 'INVOICE_COMPOSER_UNAVAILABLE' };
    } catch {
      feedback = { code: 'INVOICE_COMPOSER_UNAVAILABLE' };
    } finally {
      formBusy = false;
    }
  }
  onMount(() => {
    try {
      const value = sessionStorage.getItem(storageKey);
      if (value) restored = JSON.parse(value);
    } catch {
      restored = null;
    }
    requestKey = restored?.requestKey || crypto.randomUUID();
    mounted = true;
  });
  $effect(() => {
    if (!mounted || !initialized) return;
    const value = {
      ruleId,
      start,
      end,
      selected,
      requestKey,
      frozenCreate,
      uncertainCreate,
      invoice: invoice ? { id: invoice.id } : null,
    };
    // Retain source IDs and scope, never source summaries, worker pay or customer rates.
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      /* Storage can be disabled. */
    }
  });
  onDestroy(() => {
    if (polling) clearTimeout(polling);
  });
  let initialized = '';
  const storageKey = $derived(`ja-invoice-composer:${userId}:${projectId ?? 'standalone'}` +
    (readySelection ? ':ready:' + JSON.stringify([readySelection.billingRuleId, readySelection.periodStart,
      readySelection.periodEnd, readySelection.sources.map(ref => [ref.type, ref.id, ref.version])]) : '') +
    (initialTimeRefs.length ? ':hours:' + initialTimeRefs.map(ref => ref.id + ':' + ref.version).join(',') : ''));
  let restored: {
    ruleId: string;
    start: string;
    end: string;
    selected: string[];
    requestKey: string;
    invoice: Invoice | null;
    frozenCreate: Record<string, unknown> | null;
    uncertainCreate: boolean;
  } | null = null;

  export function getScope(): InvoiceComposerScope {
    return { billingRuleId: ruleId, periodStart: start, periodEnd: end };
  }

  function discardSelectionAfterScopeChange(): void {
    selected = [];
    inventory = null;
    loadedScope = '';
    preview = null;
    previewIdentity = '';
    preserveSelectionOnReload = false;
  }

  export async function revalidateKeepingSelection(): Promise<{
    preservedCount: number;
    invalidatedCount: number;
    invalidatedRefs: Array<Pick<InvoiceCompositionSourceRef, 'type' | 'id'>>;
    previewRefreshed: boolean;
  }> {
    if (busy || formBusy || uncertainCreate || invoice)
      throw new Error('The invoice selection cannot be revalidated while an operation is active.');

    const scopeBefore = currentScope;
    const loadIdentityBefore = loadIdentity();
    const selectionBefore = [...selected];
    preview = null;
    previewIdentity = '';
    feedback = null;
    notice = '';
    loadedScope = '';
    inventory = null;
    preserveSelectionOnReload = true;
    requestKey = crypto.randomUUID();

    await tick();
    if (currentScope !== scopeBefore || loadIdentity() !== loadIdentityBefore) {
      discardSelectionAfterScopeChange();
      throw new Error('The invoice rules changed while the selection was being revalidated.');
    }

    if (!(await loadRecords(true))) {
      if (currentScope === scopeBefore && loadIdentity() === loadIdentityBefore) {
        inventory = null;
        loadedScope = '';
        selected = selectionBefore;
        preserveSelectionOnReload = true;
      } else discardSelectionAfterScopeChange();
      throw new Error('The invoice selection could not be revalidated.');
    }

    if (currentScope !== scopeBefore || loadIdentity() !== loadIdentityBefore) {
      discardSelectionAfterScopeChange();
      throw new Error('The invoice rules changed while the selection was being revalidated.');
    }

    const preserved = new Set(selected);
    const invalidatedRefs = selectionBefore.flatMap((value) => {
      if (preserved.has(value)) return [];
      const separator = value.indexOf(':');
      const type = value.slice(0, separator);
      const id = value.slice(separator + 1);
      return separator > 0 && id && (type === 'time' || type === 'expense' || type === 'milestone' || type === 'minimum_top_up')
        ? [{ type, id } as const]
        : [];
    });
    let previewRefreshed = false;
    if (selected.length > 0) {
      await command('preview');
      if (currentScope !== scopeBefore || loadIdentity() !== loadIdentityBefore) {
        discardSelectionAfterScopeChange();
        throw new Error('The invoice rules changed while the preview was being refreshed.');
      }
      previewRefreshed = Boolean(preview && previewIdentity === selectionIdentity());
      if (!previewRefreshed) preserveSelectionOnReload = true;
    }
    return {
      preservedCount: selected.length,
      invalidatedCount: invalidatedRefs.length,
      invalidatedRefs,
      previewRefreshed,
    };
  }

  export function canSwitchMode(): boolean {
    return (
      !readySelection &&
      mounted &&
      (Boolean(initialized) || supportedRules.length === 0) &&
      !busy &&
      !formBusy &&
      !uncertainCreate &&
      !invoice &&
      !scopeSyncing
    );
  }

  async function refreshAfterRateSave() {
    try {
      const result = await revalidateKeepingSelection();
      if (result.invalidatedCount || !result.previewRefreshed) {
        preview = null;
        previewIdentity = '';
        rateReview = result.invalidatedCount ? text('stale') : moneyText(locale,'ratePreviewFailed');
      }
    } catch {
      preview = null;
      previewIdentity = '';
      rateReview = moneyText(locale,'ratePreviewFailed');
    }
  }

  export async function setScope(next: InvoiceComposerScope): Promise<boolean> {
    if (!canSwitchMode()) return false;
    const selectedRule = supportedRules.find(
      (candidate) => String(candidate.id) === next.billingRuleId,
    );
    if (!selectedRule) return false;
    const current = getScope();
    if (
      current.billingRuleId === next.billingRuleId &&
      current.periodStart === next.periodStart &&
      current.periodEnd === next.periodEnd &&
      loadedScope === currentScope
    )
      return true;

    scopeSyncing = true;
    const sameRule = ruleId === next.billingRuleId;
    ruleId = next.billingRuleId;
    start = next.periodStart;
    end = next.periodEnd;
    if (!sameRule) {
      selected = [];
      serviceFrom = '';
      serviceThrough = '';
      allProjectRecords = true;
    }
    inventory = null;
    loadedScope = '';
    preserveSelectionOnReload = false;
    invalidateSelection();
    try {
      await tick();
      await loadRecords(sameRule);
      return true;
    } finally {
      scopeSyncing = false;
    }
  }

  $effect(() => {
    if (!mounted || supportedRules.length === 0) return;
    const identity = projectId ?? 'standalone';
    if (initialized === identity) return;
    initialized = identity;
    const explicitRuleId = supportedRules.some((item) => String(item.id) === initialRuleId)
      ? initialRuleId
      : '';
    const restoredRuleId = supportedRules.some((item) => String(item.id) === restored?.ruleId)
      ? restored!.ruleId
      : '';
    const explicitPeriodProvided = Boolean(initialPeriodStart && initialPeriodEnd);
    const explicitRuleDiff = Boolean(
      explicitRuleId && restoredRuleId && explicitRuleId !== restoredRuleId,
    );
    const explicitPeriodDiff = Boolean(
      explicitPeriodProvided &&
      restored &&
      (restored.start !== initialPeriodStart || restored.end !== initialPeriodEnd),
    );
    const unresolvedRestore = Boolean(
      restored?.uncertainCreate || restored?.frozenCreate || restored?.invoice?.id,
    );
    const preserveUnresolvedScope =
      Boolean(restoredRuleId) && unresolvedRestore && (explicitRuleDiff || explicitPeriodDiff);
    const restoreState =
      restored &&
      restoredRuleId &&
      ((!explicitRuleDiff && !explicitPeriodDiff) || preserveUnresolvedScope)
        ? restored
        : null;
    ruleId = preserveUnresolvedScope
      ? restoredRuleId
      : explicitRuleId || restoredRuleId || String(supportedRules[0]!.id);
    const defaultDate = initialDate || todayForTimezone(selectedProjectTimezone);
    const selectedRule = supportedRules.find((item) => String(item.id) === ruleId)!;
    // Owner request 2026-11-25: open on the period the next invoice of the stream covers.
    const period =
      nextPeriodOf(selectedRule) ??
      compatibleBillingPeriod(periodStream(selectedRule), {
        start: defaultDate,
        end: defaultDate,
      });
    start = preserveUnresolvedScope
      ? restored!.start
      : explicitPeriodProvided
        ? initialPeriodStart
        : restoreState?.start || initialPeriodStart || period?.start || defaultDate;
    end = preserveUnresolvedScope
      ? restored!.end
      : explicitPeriodProvided
        ? initialPeriodEnd
        : restoreState?.end || initialPeriodEnd || period?.end || defaultDate;
    if (!restoreState) requestKey = crypto.randomUUID();
    frozenCreate = restoreState?.frozenCreate ?? null;
    uncertainCreate = restoreState?.uncertainCreate ?? false;
    selected = Array.isArray(restoreState?.selected)
      ? restoreState.selected.filter((value) => typeof value === 'string')
      : [];
    if (restoreState?.invoice?.id) {
      invoice = { ...restoreState.invoice, state: 'loading' };
      void refreshInvoice().then(schedulePoll);
    }
    void loadRecords(Boolean(restoreState), restoreState ? [] : initialTimeRefs);
    restored = null;
  });
  $effect(() => {
    if (!mounted) return;
    if (initialized) onScopeChange({ billingRuleId: ruleId, periodStart: start, periodEnd: end });
    onStateChange({
      canSwitchMode: canSwitchMode(),
      hasUnresolvedOperation: Boolean(uncertainCreate || frozenCreate),
      safeToLeave: Boolean((invoice && invoice.state !== 'loading') || (readySelection && !selected.length && feedback?.code === 'INVOICE_COMPOSER_SELECTION_INVALID')),
      scope: getScope(),
    });
  });
</script>

<div data-invoice-composer>
  <SectionCard title={text('records')} description={text('intro')}>
    {#if readySelection}
      <p><a href={readyDetailHref(base, locale, { project: readySelection.projectId, currency: readySelection.currency })}>{readyDetailCopy[locale].link}</a></p>
    {/if}
    {#if rateReview}<p role="alert">{rateReview}</p>{/if}
    {#if supportedRules.length === 0}
      <p>{text('noStream')}</p>
      <p class="composer-context-help">{text('noRecordsActions')}</p>
      <div class="composer-actions composer-empty-actions">
        <a class="secondary-button" href={setupHref}>{text('setup')}</a>
        {#if currentProjectId}
          <a class="secondary-button" href={timeHref}>{text('addHours')}</a>
          <a class="secondary-button" href={expenseHref}>{text('addExpenses')}</a>
          <a
            class="secondary-button"
            href={`${base}/app/approvals?project=${encodeURIComponent(currentProjectId)}&lang=${locale}`}
            >{text('reviewRecords')}</a
          >
        {/if}
      </div>
    {:else}
      {#if currentProjectId && showProjectContext}
        <aside class="composer-context" aria-label={text('projectContext')}>
          <div>
            <span>{text('projectContext')}</span>
            <strong>{currentProjectName || currentProjectId}</strong>
          </div>
          <a href={setupHref}>{text('reviewProjectBilling')}</a>
        </aside>
      {/if}
      <form
        class="composer-fields"
        onsubmit={(event) => {
          event.preventDefault();
          const preserve = preserveSelectionOnReload || loadedScope === currentScope;
          void loadRecords(preserve);
        }}
      >
        <label class="composer-stream-field"
          >{text('stream')}<select
            value={ruleId} data-composer-stream
            onchange={(event) => {const target = event.currentTarget.value; event.currentTarget.value = ruleId; void reviewSwitch(target);}}
            disabled={Boolean(readySelection) || busy || formBusy || !!invoice || uncertainCreate}
            required
          >
            {#each supportedRules as item}<option value={String(item.id)}
                >{ruleProjectLabel(item)} · {ruleStreamText(item)} · {String(item.currency)} · {cadenceText(
                  String(item.cadence_type),
                )} · {ruleEffectiveLabel(item)}</option
              >{/each}
          </select></label
        >
        {#if otherKind && !readySelection && !invoice}
          <div class="composer-field-help" data-composer-stream-guidance>
            <p>{text(otherKind === 'time' ? 'expenseOnlyScope' : 'laborOnlyScope')}</p>
            {#each otherRules as target}
              <button type="button" class="secondary-button" disabled={streamBusy} onclick={() => reviewSwitch(String(target.id))}>
                {text(otherKind === 'time' ? 'hoursStreamAction' : 'expensesStreamAction')} · {ruleStreamText(target)} · {target.currency} · {cadenceText(String(target.cadence_type))} · {ruleEffectiveLabel(target)}
              </button>
            {:else}
              <p>{text('switchSetup')} <a href={`${base}/app/projects/${encodeURIComponent(currentProjectId)}?tab=billing&lang=${locale}#project-panel-billing`}>{text('configureStream')}</a></p>
            {/each}
          </div>
        {/if}
        {#if switchError}<p role="alert">{text('switchReviewFailed')}</p>{/if}
        {#if switchPlan && switchPlan.from === currentScope && rule}
          <section class="composer-filters-panel" data-composer-switch-review tabindex="-1" aria-label={text('changeStream')}>
            <h3>{text('changeStream')}</h3>
            <p>{text('switchFrom')}: {ruleStreamText(rule)} · {rule.currency}. {text('switchTo')}: {ruleProjectLabel(switchPlan.target)} · {ruleStreamText(switchPlan.target)} · {switchPlan.target.currency}.</p>
            <p>{text('switchImpact')} {start} – {end}</p>
            <p>{text('switchRetained')}: {selected.filter(id => switchPlan!.picks.includes(id)).length} · {text('switchDropped')}: {selected.filter(id => !switchPlan!.picks.includes(id)).length}</p>
            {#if selectedSources.some(source => !switchPlan!.picks.includes(key(source)))}
              <ul>{#each selectedSources.filter(source => !switchPlan!.picks.includes(key(source))) as source (key(source))}<li>{source.date} · {source.workerName} · {source.summary}</li>{/each}</ul>
            {/if}
            <fieldset>
              <legend>{text('switchPick')}</legend>
              <button type="button" class="secondary-button" onclick={addSwitchRecords}>{text('select')}</button>
              {#each switchPlan.inventory.sources.filter(row => !reserved(row)) as source (key(source))}
                <label class="composer-select"><input type="checkbox" checked={switchPlan.picks.includes(key(source))}
                  onchange={event => toggleSwitchSource(source,event.currentTarget.checked)} data-stream-pick={source.id}/>
                  <span>{source.date} · {source.workerName} · {source.summary} {source.minutes != null ? '· '+hoursFromMinutes(source.minutes) : ''}</span></label>
              {/each}
            </fieldset>
            <button type="button" class="primary-button" disabled={streamBusy} onclick={applySwitch}>{text('changeStream')}</button>
            <button type="button" class="secondary-button" onclick={() => switchPlan = null}>{text('stayStream')}</button>
          </section>
        {/if}
        {#if rule && expenseNote}
          <p class="composer-field-help" data-composer-expense-invoice={expenseNote}>
            {expenseInvoiceText(locale, expenseNote)}
            <a
              href={`${base}/app/projects/${encodeURIComponent(String(rule.project_id))}?tab=billing&lang=${locale}#project-panel-billing`}
              >{expenseInvoiceText(locale, 'composerChange')}</a
            >
          </p>
        {/if}
        {#if rule}
          <p class="composer-field-help" data-stream-effective-interval>
            {text('effectiveInterval')}: {ruleEffectiveLabel(rule)}
          </p>
          <p class="composer-interval" data-stream-next-period>
            <strong
              >{intervalCopy(locale, 'invoiced', {
                interval: intervalLabel(
                  locale,
                  String(rule.cadence_type),
                  rule.monthly_cutoff_day as number | null,
                ),
              })}</strong
            >
            {#if nextPeriodOf(rule)}
              <span
                >· {intervalCopy(locale, 'nextInvoice', {
                  range: periodRange(locale, nextPeriodOf(rule)!.start, nextPeriodOf(rule)!.end),
                })}</span
              >
              {#if start !== nextPeriodOf(rule)!.start || end !== nextPeriodOf(rule)!.end}
                <button
                  type="button"
                  class="quiet-button"
                  onclick={applyNextPeriod}
                  disabled={Boolean(readySelection) || busy || formBusy || !!invoice || uncertainCreate}
                  data-use-next-period>{intervalCopy(locale, 'usePeriod')}</button
                >
              {/if}
            {:else if String(rule.cadence_type) === 'milestone'}
              <span>· {intervalCopy(locale, 'noPeriodMilestone')}</span>
            {:else if String(rule.cadence_type) === 'manual'}
              <span>· {intervalCopy(locale, 'noPeriodManual')}</span>
            {/if}
          </p>
        {/if}
        <strong class="composer-period-title">{text('printedPeriod')}</strong>
        <label
          >{text('start')}<input
            type="date"
            bind:value={start}
            onchange={() => {
              preview = null;
              preserveSelectionOnReload = true;
            }}
            required
            disabled={busy || formBusy || !!invoice || uncertainCreate}
          /></label
        >
        <label
          >{text('end')}<input
            type="date"
            bind:value={end}
            min={start || undefined}
            onchange={() => {
              preview = null;
              preserveSelectionOnReload = true;
            }}
            required
            disabled={busy || formBusy || !!invoice || uncertainCreate}
          /></label
        >
        {#if start && end && start > end}<p role="alert">{text('printedDateOrder')}</p>{/if}
        <label>
          <input type="checkbox" data-composer-project-inventory checked={allProjectRecords}
            disabled={Boolean(readySelection) || busy || formBusy || !!invoice || uncertainCreate}
            onchange={(event) => { allProjectRecords = event.currentTarget.checked; if (!allProjectRecords && !serviceFrom && !serviceThrough) { serviceFrom = start; serviceThrough = end; } }} />
          {text('allProjectRecords')}
        </label>
        {#if !allProjectRecords}
          <label>{text('serviceFrom')}<input type="date" bind:value={serviceFrom} data-service-from /></label>
          <label>{text('serviceThrough')}<input type="date" bind:value={serviceThrough} data-service-through /></label>
          {#if serviceFrom && serviceThrough && serviceFrom > serviceThrough}<p role="alert">{text('serviceDateOrder')}</p>{/if}
        {/if}
        <p class="composer-field-help composer-period-help">{text('allProjectPeriodHelp')}</p>
        {#if rule && ['weekly', 'every_14_days', 'semi_monthly', 'monthly'].includes(String(rule.cadence_type))}
          <div class="composer-period-presets" aria-label={text('currentBillingPeriod')}>
            <button
              type="button"
              class="secondary-button"
              onclick={() => applyPeriodPreset('current')}
              disabled={Boolean(readySelection) || busy || formBusy || !!invoice || uncertainCreate}
              >{text('currentBillingPeriod')}</button
            >
            <button
              type="button"
              class="secondary-button"
              onclick={() => applyPeriodPreset('previous')}
              disabled={busy ||
                formBusy ||
                !!invoice ||
                uncertainCreate ||
                !start ||
                start <= String(rule.effective_from ?? '')}>{text('previousBillingPeriod')}</button
            >
          </div>
        {/if}
        <button
          type="submit"
          class="secondary-button"
          disabled={busy || formBusy || !!invoice || uncertainCreate}
          >{busy ? text('loading') : text('load')}</button
        >
      </form>
      {#if notice}<p role="status" class="composer-notice">{notice}</p>{/if}
      {#if feedback}
        {#if shownProblem}<ProblemNotice problem={shownProblem} />{:else}<div
            role="alert"
            class="composer-notice"
          >
            <p>
              {readySelection && feedback.code === 'INVOICE_COMPOSER_SELECTION_INVALID'
                ? text('stale')
                : ['INVOICE_COMPOSER_SIGN_IN', 'INVOICE_COMPOSER_ORIGIN'].includes(feedback.code ?? '')
                ? text('forbidden')
                : text('error')}
            </p>
            {#if feedback.correlationId}<small>{text('reference')}: {feedback.correlationId}</small
              >{/if}
          </div>{/if}
        {#if readySelection && ['INVOICE_COMPOSER_SELECTION_INVALID','BILLING_RECORD_CHANGED'].includes(feedback.code ?? '')}
          <a class="secondary-button" href={readyDetailHref(base, locale, { project: readySelection.projectId, currency:readySelection.currency })}>{text('reviewReady')}</a>
        {/if}
        {#if feedback.reasons}<ul>
            {#each groupedReasons(feedback.reasons) as group (group.reason.code)}<li>
                {groupLabel(group)}
                {#if approvalCodes.has(group.reason.code) && pendingSelected.length}<button
                    type="button"
                    class="secondary-button"
                    disabled={busy || formBusy || !selectionCurrent || uncertainCreate}
                    onclick={() => command('approveSources')}>{text('approveInclude')}</button
                  >{:else}<a href={blockerHref(group.reason)}>{text('solve')}</a>{/if}
              </li>{/each}
          </ul>{/if}
      {/if}
      {#if uncertainCreate}<div role="alert" class="composer-notice">
          <p>{text('uncertain')}</p>
          <button
            type="button"
            class="primary-button"
            disabled={busy || formBusy}
            onclick={() => command('create')}>{text('retry')}</button
          >
        </div>{/if}
      {#if inventory && !invoice}
        {#if containingInvoices.length}
          <section class="composer-linked-invoices" aria-label={text('linkedInvoices')}>
            <h3>{text('linkedInvoices')}</h3>
            {#each containingInvoices as linked (linked.id)}
              <article class="composer-record" data-containing-invoice={linked.id}>
                <strong
                  >{linked.number ??
                    `${text(['draft', 'approved'].includes(linked.state) ? 'draftLabel' : 'invoiceLabel')} · ${linked.id.slice(0, 8)}`}</strong
                >
                <p>
                  {text(
                    linked.state === 'draft'
                      ? 'linkedDraft'
                      : linked.state === 'approved'
                        ? 'linkedApproved'
                        : 'linkedIssued',
                  )}
                </p>
                <div class="composer-actions">
                  <a class="secondary-button" href={containingInvoiceHref(linked.id)}
                    >{text(
                      ['draft', 'approved'].includes(linked.state) ? 'viewDraft' : 'viewInvoice',
                    )}</a
                  >
                  {#if linked.state === 'draft'}
                    <a class="secondary-button" href={containingInvoiceHref(linked.id, true)}
                      >{text('editDraft')}</a
                    >
                  {/if}
                </div>
                {#if role === 'owner_admin' && ['draft', 'approved'].includes(linked.state)}
                  <details>
                    <summary>{text('discardDraft')}</summary>
                    <p>{text('discardExplanation')}</p>
                    <form
                      method="POST"
                      action={`${base}/app/billing?/deleteInvoice`}
                      onsubmit={(event) =>
                        saveRequirement(
                          event,
                          `${base}/app/billing?/deleteInvoice`,
                          text('draftDiscarded'),
                        )}
                    >
                      <input type="hidden" name="invoiceId" value={linked.id} />
                      <input type="hidden" name="version" value={linked.version} />
                      <label
                        >{text('discardReason')}<input
                          name="reason"
                          maxlength="2000"
                          disabled={busy || formBusy || uncertainCreate}
                        /></label
                      >
                      <button
                        type="submit"
                        class="secondary-button"
                        disabled={busy || formBusy || uncertainCreate || !selectionCurrent}
                        >{text('discardConfirm')}</button
                      >
                    </form>
                  </details>
                {/if}
              </article>
            {/each}
          </section>
        {/if}
        <section
          class="composer-filters-panel"
          aria-label={text('filters')}
          data-filters-empty={inventory.sources.length === 0 ? 'true' : undefined}
        >
          <h3>{text('filters')}</h3>
          <div class="composer-fields composer-filters">
            <label
              >{text('worker')}<select bind:value={worker} disabled={busy || formBusy}
                ><option value="">{text('allWorkers')}</option>{#each workers as [id, name]}<option
                    value={id}>{name}</option
                  >{/each}</select
              ></label
            >
            <label
              >{text('state')}<select bind:value={stateFilter} disabled={busy || formBusy}
                >{#each ['all', 'pending', 'ready', 'billed'] as value}<option {value}
                    >{text(value as 'all' | 'pending' | 'ready' | 'billed')}</option
                  >{/each}</select
              ></label
            >
            <label
              >{text('type')}<select bind:value={typeFilter} disabled={busy || formBusy}
                ><option value="">{text('allTypes')}</option><option value="time"
                  >{text('labor')}</option
                ><option value="expense">{text('expense')}</option>
                {#each ['milestone','minimum_top_up'] as type}
                  {#if inventory.sources.some(source => source.type === type)}
                    <option value={type}>{type === 'milestone' ? readyDetailCopy[locale].milestone : readyDetailCopy[locale].minimum_top_up}</option>
                  {/if}
                {/each}</select
              ></label
            >
          </div>
          <div class="composer-actions">
            <button
              type="button"
              class="secondary-button"
              onclick={selectVisible}
              disabled={Boolean(readySelection) || busy ||
                formBusy ||
                !selectionCurrent ||
                uncertainCreate ||
                !visible.some((source) => !reserved(source))}>{text('select')}</button
            ><button
              type="button"
              class="secondary-button"
              onclick={() => {
                selected = [];
                invalidateSelection();
              }}
              disabled={Boolean(readySelection) || busy || formBusy || uncertainCreate || selected.length === 0}
              >{text('clear')}</button
            >
            <strong class="composer-filter-counts" role="status" aria-live="polite">
              {visibleCountText} · {text('selected')}: {selectedSources.length}
            </strong>
          </div>
        </section>
        {#if loadedScope !== currentScope}<p role="status"><button type="button" class="secondary-button" disabled={busy || formBusy || !!uncertainCreate} onclick={() => loadRecords(true)}>{text('load')}</button></p>{/if}
        <div class="composer-records" aria-label={text('records')}>
          {#each visible as source (key(source))}
            <article id={'composer-source-' + source.id} class="composer-record" class:selected={selected.includes(key(source))}>
              <label class="composer-select"
                ><input
                  type="checkbox"
                  checked={selected.includes(key(source))}
                  onchange={(event) => toggle(source, event.currentTarget.checked)}
                  disabled={Boolean(readySelection) || busy ||
                    formBusy ||
                    !selectionCurrent ||
                    reserved(source) ||
                    uncertainCreate}
                /><span
                  ><strong>{source.workerName || source.summary}</strong><span
                    >{source.date || readyDetailCopy[locale].undated} · {readyDetailCopy[locale][source.type]}{source.minutes != null
                      ? ` · ${hoursFromMinutes(source.minutes)}`
                      : ''}</span
                  >{#if source.workerName}<span>{source.summary}</span>{/if}
                  {#if source.type === 'minimum_top_up' || source.type === 'milestone'}
                    <strong>{journeyMoney(source.amountMinor ?? '0', source.currency, locale)}</strong>
                  {/if}</span
                ></label
              >
              {#if source.type === 'expense'}
                <div class="composer-receipt-values" data-composer-expense-values={source.id}>
                  <span>{text('receiptValue')}: <strong>{journeyMoney(source.originalAmountMinor ?? source.amountMinor ?? '0', source.originalCurrency ?? source.currency, locale)}</strong></span>
                  <span>{text('receiptCharge')}: <strong>{source.classificationState === 'unclassified'
                    ? text('chargePending')
                    : expenseExcluded(source) ? journeyMoney('0', inventory.currency, locale)
                    : source.clientChargeMinor == null ? text('chargeUnpriced')
                    : journeyMoney(source.clientChargeMinor, source.currency, locale)}</strong></span>
                </div>
                {#if source.decisions && ['approved','locked'].includes(source.approvalState) && ['owner_admin','finance_admin'].includes(role)}
                  <ExpenseDecisionEditor id={source.id} version={source.version} workerName={source.workerName} facts={source.decisions}
                    {locale} locked={Boolean(readySelection || invoice || uncertainCreate) || !editableExpense(source)}
                    disabled={busy || formBusy || rateSaving || !selectionCurrent} onSaving={value => rateSaving = value}
                    onSaved={change => refreshReceiptDecision(source.id, change.chargeClient)} />
                {/if}
                {#if editableExpense(source) && !invoice && !uncertainCreate}
                  {#if expenseExcluded(source)}
                    {#if source.billingTreatment === 'client_direct' || source.clientPaid}<small>{text('clientPaidReceipt')}</small>
                    {:else if source.billingTreatment === 'all_in'}<small>{text('allInReceipt')}</small>
                    {:else if source.classificationState !== 'unclassified'}<small>{text('excludedReceipt')}</small>{/if}
                    {#if source.approvalState !== 'approved'}<small>{text('approveForCharge')}</small>{/if}
                  {/if}
                  <button type="button" class="text-button" disabled={busy || formBusy || rateSaving || !selectionCurrent}
                    onclick={() => extrasEditor?.openForWorker(source.workerId, source.date)}>{text('receiptTerms')}</button>
                  <small>{text('receiptTermsHelp')}</small>
                {/if}
              {/if}
              {#if source.type === 'time'}
                <InvoiceHourActions projectId={currentProjectId} {source} {locale} {role}
                  disabled={busy || formBusy || rateSaving || uncertainCreate || Boolean(invoice)}
                  onSaving={value => rateSaving = value}
                  onSaved={async () => {
                    if (selected.length) await refreshAfterRateSave();
                    else await loadRecords(true);
                  }} />
              {/if}
              {#if source.type === 'expense' && role === 'owner_admin'}
                <button type="button" class="text-button" disabled={busy || formBusy || !!invoice || !!uncertainCreate}
                  data-composer-edit-source={source.id} onclick={() => {sourceEditorAction = 'edit'; sourceEditor = source;}}>
                  {projectRecordsText(locale,'editReceiptSource')}
                </button>
              {/if}
              {#if role === 'owner_admin' && (source.type === 'expense' || (source.type === 'time' && !source.containingInvoice && !reserved(source)))}
                <button type="button" class="text-button" disabled={busy || formBusy || rateSaving || !!invoice || !!uncertainCreate}
                  data-composer-delete-source={source.id} onclick={() => {sourceEditorAction = 'delete'; sourceEditor = source;}}>
                  {text(source.type === 'time' ? 'deleteHour' : 'deleteReceipt')}
                </button>
              {/if}
              {#if source.type === 'time' && source.containingInvoice && ['issued','sent','partially_paid','paid','overdue'].includes(source.containingInvoice.state) && ['owner_admin','finance_admin'].includes(role)}
                <a class="text-button" href={containingInvoiceHref(source.containingInvoice.id) + '&editSourceType=time&editSourceId=' + encodeURIComponent(source.id)}>{text('correctHoursInvoice')}</a>
              {/if}
              {#if source.type === 'time' && source.selectedDependencies.length > 1}<small>{text('group')}</small>{/if}
              {#if source.type === 'time' && source.selectedDependencies.some((id) => !inventory!.sources.some((row) => row.type === 'time' && row.id === id))}<p
                  class="composer-blocker"
                >
                  {text('groupMissing')}
                </p>{/if}
              {#if (source.type === 'time' || source.type === 'expense') && source.containingInvoice && ['issued','sent','partially_paid','paid','overdue'].includes(source.containingInvoice.state) && ['owner_admin','finance_admin'].includes(role)}
                <a class="secondary-button" href={quickRecordHref(source)} target="_blank" rel="noopener"
                  data-composer-quick-record={source.id}>{text('reviewQuickCharge')}</a>
              {/if}
              {#each source.blockers as reason}<p class="composer-blocker">
                  {reasonText(
                    reason.code,
                  )}{#if ['source_already_reserved','client_daily_minimum_already_billed'].includes(reason.code) && source.containingInvoice}
                    <a href={containingInvoiceHref(source.containingInvoice.id)}
                      >{text(
                        ['draft', 'approved'].includes(source.containingInvoice.state)
                          ? 'viewDraft'
                          : 'viewInvoice',
                      )}</a
                    >
                  {:else if !approvalCodes.has(reason.code) && !(editableExpense(source) && ['source_not_billable', 'missing_expense_classification'].includes(reason.code))}
                    <a href={blockerHref(reason)}>{text('solve')}</a>{/if}
                </p>{/each}
              {#if source.type === 'expense' && source.classificationState === 'unclassified' && inventory.expensePolicies?.some((policy) => policy.sourceId === source.id && policy.available)}
                <p>
                  {text('clientExpense')}: {journeyMoney(
                    inventory.expensePolicies.find((policy) => policy.sourceId === source.id)
                      ?.clientRecoveryMinor ?? '0',
                    inventory.currency,
                    locale,
                  )}
                </p>
                <button
                  type="button"
                  class="secondary-button"
                  disabled={busy ||
                    formBusy ||
                    uncertainCreate ||
                    !selectionCurrent ||
                    inventory.issuing.issues.includes('canonical_legal_entity_revision_required')}
                  onclick={() => applyExpense(source)}>{text('applyExpense')}</button
                >
                {#if inventory.issuing.issues.includes('canonical_legal_entity_revision_required')}<p
                  >
                    {text('expenseIssuer')}
                  </p>{/if}
              {/if}
              {#if source.billingState === 'partially_billed'}<small
                  >{text('remaining')}: {journeyMoney(
                    source.remainingAmountMinor ?? '0',
                    source.remainingCurrency ?? source.currency,
                    locale,
                  )}</small
                >{:else if reserved(source)}<small
                  >{source.containingInvoice
                    ? text(
                        source.containingInvoice.state === 'draft'
                          ? 'linkedDraft'
                          : source.containingInvoice.state === 'approved'
                            ? 'linkedApproved'
                            : 'linkedIssued',
                      )
                    : text('billed')}</small
                >{:else if needsApproval(source)}<small>{text('pending')}</small
                >{:else if source.blockers.length === 0}<small>{text('ready')}</small>{/if}
            </article>
          {:else}<p>{inventory.sources.length ? text('filteredEmpty') : text('empty')}</p>
            {#if !inventory.sources.length && currentProjectId}
              <div class="composer-actions composer-empty-actions">
                <a class="secondary-button" href={timeHref}>{text('addHours')}</a>
                <a class="secondary-button" href={expenseHref}>{text('addExpenses')}</a>
                <a
                  class="secondary-button"
                  href={`${base}/app/approvals?project=${encodeURIComponent(currentProjectId)}&lang=${locale}`}
                  >{text('reviewRecords')}</a
                >
              </div>
            {/if}
            {#if inventory.sources.length}<button
                type="button"
                class="secondary-button"
                onclick={() => {
                  worker = '';
                  stateFilter = 'all';
                  typeFilter = '';
                }}>{text('resetFilters')}</button
              >{/if}{/each}
        </div>
        <div class="composer-summary">
          <strong>{text('selected')}: {selectedSources.length}</strong>
          {#if hiddenSelected}<p>{text('hidden')}: {hiddenSelected}</p>{/if}
          {#if selectedSources.some((source) => source.type === 'time' && source.selectedDependencies.length > 1)}<p>
              {text('selectionIncludes')}
            </p>{/if}
          {#each [...new Set(selectedSources.filter(source => source.type === 'time' || source.type === 'expense').map((source) => source.workerId))] as workerId}<p>
              {selectedSources.find((source) => source.workerId === workerId)?.workerName} · {text(
                'labor',
              )}: {hoursFromMinutes(
                selectedSources
                  .filter((source) => source.workerId === workerId && source.type === 'time')
                  .reduce((sum, source) => sum + (source.minutes ?? 0), 0),
              )} · {text('expense')}: {selectedSources.filter(
                (source) => source.workerId === workerId && source.type === 'expense',
              ).length}
            </p>{/each}
          {#if pendingSelected.length}<p>{text('approveHelp')}</p>
            <button
              type="button"
              class="primary-button"
              onclick={() => command('approveSources')}
              disabled={busy || formBusy || !selectionCurrent || uncertainCreate}
              >{text('approveInclude')} ({pendingSelected.length})</button
            >{/if}
          <button
            type="button"
            class="primary-button"
            data-ready-preview
            onclick={() => command('preview')}
            disabled={rateSaving || busy ||
              formBusy ||
              !selectionCurrent ||
              selectedSources.length === 0 ||
              uncertainCreate}>{busy ? text('loading') : text('preview')}</button
          >
        </div>
        {#if !readySelection && !invoice && !uncertainCreate}
          {#key currentProjectId}
            <InvoiceAssignmentExtrasEditor bind:this={extrasEditor} projectId={currentProjectId} {locale} periodStart={start}
              disabled={busy || formBusy || rateSaving} onSaving={value => rateSaving = value}
              onSaved={refreshAfterRateSave} />
          {/key}
        {/if}
        {#if !readySelection && !invoice && !uncertainCreate && selectedSources.some(source => source.type === 'time')}
          <InvoiceWorkerRates projectId={currentProjectId} {locale}
            workers={selectedSources.filter(source => source.type === 'time').map(source => ({
              workerId:source.workerId, name:source.workerName, date:source.date, category:source.category,
            }))}
            disabled={busy || formBusy || uncertainCreate} onSaving={value => rateSaving = value} onSaved={refreshAfterRateSave} />
        {/if}
        {#if preview}
          {#if preview.reasons.length}<div role="alert">
              <ul>
                {#each groupedReasons(preview.reasons) as group (group.reason.code)}<li>
                    {groupLabel(group)}
                    {#if approvalCodes.has(group.reason.code) && pendingSelected.length}<button
                        type="button"
                        class="secondary-button"
                        disabled={busy || formBusy || !selectionCurrent || uncertainCreate}
                        onclick={() => command('approveSources')}>{text('approveInclude')}</button
                      >{:else}<a href={blockerHref(group.reason)}>{text('solve')}</a>{/if}
                  </li>{/each}
              </ul>
            </div>{/if}
          {#if preview.state === 'ready'}
            <SectionCard title={text('preview')} description={text('previewHelp')}>
              {#each preview.lines as line}<div class="composer-line">
                  <span>{line.description}</span><strong
                    >{journeyMoney(line.subtotalMinor, preview.currency, locale)}</strong
                  >
                </div>{/each}
              <dl>
                <div>
                  <dt>{text('subtotal')}</dt>
                  <dd data-ready-subtotal>{journeyMoney(preview.subtotalMinor, preview.currency, locale)}</dd>
                </div>
                <div>
                  <dt>{text('tax')}</dt>
                  <dd>{journeyMoney(preview.taxMinor, preview.currency, locale)}</dd>
                </div>
                <div>
                  <dt>{text('total')}</dt>
                  <dd>{journeyMoney(preview.totalMinor, preview.currency, locale)}</dd>
                </div>
              </dl>
              {#if selectedSources.some(source => source.type === 'expense')}
                <p>{text('draftChargeHelp')}</p>
              {/if}
              <button
                type="button"
                class="primary-button"
                data-ready-create
                onclick={() => command('create')}
                disabled={rateSaving || busy ||
                  formBusy ||
                  !selectionCurrent ||
                  previewIdentity !== selectionIdentity() ||
                  uncertainCreate}>{busy ? text('loading') : text('save')}</button
              >
            </SectionCard>
          {/if}
        {/if}
      {/if}
      {#if invoice}
        <SectionCard
          title={invoice.state === 'loading'
            ? text('loading')
            : invoice.state === 'draft'
              ? text('draft')
              : invoice.state === 'approved'
                ? text('approved')
                : text('issued')}
        >
          <p>
            <strong>{invoice.number ?? invoice.id}</strong> · {journeyMoney(
              invoice.totalMinor,
              invoice.currency,
              locale,
            )}
          </p>
          <div class="composer-actions">
            <a
              class="secondary-button"
              data-ready-draft={invoice.id}
              href={`${base}/app/billing/invoices/${encodeURIComponent(invoice.id)}?lang=${locale}`}
              >{['draft', 'approved'].includes(invoice.state)
                ? text('open')
                : text('openIssued')}</a
            >
            {#if ['draft', 'approved'].includes(invoice.state)}<button
                type="button"
                class="primary-button"
                disabled={busy || formBusy || !!inventory?.issuing.issues.length}
                onclick={() => command('issueInvoice')}>{text('issue')}</button
              >
            {:else if invoice.state === 'loading'}<p role="status">{text('loading')}</p>
            {:else if invoice.pdfStatus === 'ready'}<a
                class="primary-button"
                href={`${base}/app/api/invoices/${encodeURIComponent(invoice.id)}/pdf`}
                download>{text('pdf')}</a
              >
            {:else}<p role="status">
                {invoice.pdfStatus === 'failed' ? text('pdfFailed') : text('pdfPending')}
              </p>{/if}
          </div>
          {#if invoice.state === 'draft' && (role === 'owner_admin' || role === 'finance_admin')}
            {#each selectedSources.filter(source => source.type === 'expense') as expense (expense.id)}
              <p><a href={containingInvoiceHref(invoice.id) + '&editSourceType=expense&editSourceId=' + encodeURIComponent(expense.id)}>
                {text('editDraftCharge')} · {expense.summary} · {expense.date}
              </a></p>
            {/each}
          {/if}
          {#if invoice.state === 'draft'}<button
              type="button"
              class="secondary-button"
              disabled={busy || formBusy}
              onclick={() => command('refreshInvoice')}>{text('refresh')}</button
            >{/if}
          {#if !['draft', 'approved', 'loading'].includes(invoice.state)}<a
              class="secondary-button"
              href={`${base}/app/billing?project=${encodeURIComponent(currentProjectId)}&invoice=${encodeURIComponent(invoice.id)}&lang=${locale}#invoice-collections`}
              >{text('payments')}</a
            >{/if}
          <p>{text('issueHelp')}</p>
          <button
            type="button"
            class="secondary-button"
            disabled={busy || formBusy}
            onclick={() => {
              invoice = null;
              selected = [];
              uncertainCreate = false;
              invalidateSelection();
              void loadRecords();
            }}>{text('another')}</button
          >
        </SectionCard>
      {/if}
      {#if inventory?.issuing.issues.length && loadedScope === currentScope}
        <SectionCard title={text('missingIssue')} description={text('missingIssueHelp')}>
          {#if inventory.issuing.issues.includes('canonical_legal_entity_revision_required')}
            {#if inventory.issuing.revisions.length}
              <form
                class="composer-fields"
                onsubmit={(event) =>
                  saveRequirement(event, `${base}/app/finance?/assignProjectLegalEntity`)}
              >
                <fieldset disabled={busy || formBusy} class="composer-fields">
                  <h3>{text('issuer')}</h3>
                  <input type="hidden" name="projectId" value={currentProjectId} /><input
                    type="hidden"
                    name="idempotencyKey"
                    value={inventory.issuing.assignmentRequestKey}
                  />
                  <label
                    >{text('revision')}<select
                      name="legalEntityRevisionId"
                      bind:value={revision}
                      required
                      ><option value="">—</option
                      >{#each inventory.issuing.revisions as option}<option
                          value={option.revisionId}
                          >{option.legalName} · {option.effectiveFrom}{option.effectiveTo
                            ? ` → ${option.effectiveTo}`
                            : ''}</option
                        >{/each}</select
                    ></label
                  >
                  <label
                    >{text('start')}<input
                      name="effectiveFrom"
                      type="date"
                      bind:value={assignmentFrom}
                      required
                    /></label
                  ><label
                    >{text('issuerUntil')}<input
                      name="effectiveTo"
                      type="date"
                      bind:value={assignmentTo}
                    /></label
                  ><label
                    >{text('reason')}<input
                      name="reason"
                      maxlength="500"
                      bind:value={assignmentReason}
                    /></label
                  >
                  <button type="submit" class="secondary-button" disabled={formBusy || busy}
                    >{text('assign')}</button
                  >
                </fieldset>
              </form>
            {:else}<p>{text('noRevision')}</p>
              <a
                class="secondary-button"
                href={`${base}/app/finance?view=commercial&project=${encodeURIComponent(currentProjectId)}&task=Project%20issuing%20authority&lang=${locale}#project-issuing-authority`}
                >{text('registerIssuer')}</a
              >{/if}
          {/if}
          {#if inventory.issuing.issues.includes('missing_accountant_approved_number_policy')}
            {#if inventory.issuing.canManageNumbering}
              <form
                class="composer-fields"
                onsubmit={(event) =>
                  saveRequirement(event, `${base}/app/billing?/createInvoiceNumberPolicy`)}
              >
                <fieldset disabled={busy || formBusy} class="composer-fields">
                  <h3>{text('numbering')}</h3>
                  <p>{text('numberingHelp')}</p>
                  <input
                    type="hidden"
                    name="legalEntityId"
                    value={inventory.issuing.legalEntityId}
                  />
                  <label
                    >{text('prefix')}<input
                      name="prefix"
                      maxlength="30"
                      bind:value={numberingPrefix}
                      required
                    /></label
                  ><label
                    >{text('digits')}<input
                      name="digits"
                      type="number"
                      min="4"
                      max="10"
                      bind:value={numberingDigits}
                      required
                    /></label
                  ><label
                    >{text('effective')}<input
                      name="effectiveFrom"
                      type="date"
                      bind:value={numberingFrom}
                      required
                    /></label
                  ><label
                    >{text('accountantDate')}<input
                      name="accountantApprovedAt"
                      type="datetime-local"
                      bind:value={accountantDate}
                      required
                    /></label
                  >
                  <button type="submit" class="secondary-button" disabled={formBusy || busy}
                    >{text('saveNumber')}</button
                  >
                </fieldset>
              </form>
            {:else}<p>{text('ownerNumber')}</p>{/if}
          {/if}
          {#each inventory.issuing.issues.filter((issue) => !['canonical_legal_entity_revision_required', 'missing_accountant_approved_number_policy'].includes(issue)) as issue}<p
            >
              {reasonText(issue)}
            </p>
            <a href={setupHref}>{text('setup')}</a>{/each}
        </SectionCard>
      {/if}
    {/if}
  </SectionCard>
</div>

{#if sourceEditor}
  <ProjectRecordEditSheet kind={sourceEditor.type === 'time' ? 'hours' : 'expenses'} action={sourceEditorAction}
    target={{id:sourceEditor.id,workerName:sourceEditor.workerName,date:sourceEditor.date}}
    {role} {locale} onclose={() => sourceEditor = null}
    onchanged={async () => { sourceEditor = null; if (selected.length) await refreshAfterRateSave(); else await loadRecords(true); }} />
{/if}

<style>
  [data-invoice-composer] {
    min-width: 0;
  }
  .composer-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
    gap: 1rem;
    align-items: end;
    margin: 1rem 0;
  }
  .composer-stream-field {
    grid-column: 1 / -1;
  }
  .composer-context {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    margin: 1rem 0;
    padding: 0.8rem 1rem;
    border: 1px solid var(--ja-line, #d8d8d2);
    border-radius: 0.65rem;
    background: var(--ja-soft, #f6f6f0);
  }
  .composer-context > div {
    display: grid;
    gap: 0.2rem;
  }
  .composer-context span,
  .composer-context-help,
  .composer-field-help {
    color: var(--ja-muted, #67675f);
    font-size: 0.9rem;
  }
  .composer-context a {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    color: var(--ja-accent, #53524c);
    font-weight: 700;
  }
  .composer-field-help {
    grid-column: 1 / -1;
    margin: -0.55rem 0 0;
  }
  .composer-period-help {
    margin-top: -0.4rem;
  }
  .composer-interval {
    grid-column: 1 / -1;
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }
  .composer-period-presets {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
  }
  .composer-filters-panel {
    margin: 1rem 0;
    border: 1px solid var(--ja-line, #d8d8d2);
    border-radius: 0.65rem;
    padding: 0.7rem 0.9rem;
  }
  .composer-filters-panel > h3 {
    margin: 0.2rem 0 0.8rem;
    font-size: 1rem;
    font-weight: 700;
  }
  .composer-filters-panel .composer-fields {
    margin: 0.5rem 0;
  }
  .composer-filter-counts {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .composer-empty-actions {
    align-items: stretch;
  }
  fieldset.composer-fields {
    grid-column: 1 / -1;
    border: 0;
    padding: 0;
    min-width: 0;
  }
  .composer-fields > h3,
  .composer-fields > p {
    grid-column: 1 / -1;
    margin: 0;
  }
  label {
    display: grid;
    gap: 0.4rem;
    min-width: 0;
    font-weight: 600;
  }
  input,
  select {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    padding: 0.6rem;
    border: 1px solid var(--ja-line, #d8d8d2);
    border-radius: 0.5rem;
    background: var(--ja-white, #fff);
    color: var(--ja-ink, #222);
  }
  button,
  a.primary-button,
  a.secondary-button {
    min-height: 44px;
    white-space: normal;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  button:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .composer-actions,
  .composer-summary {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.75rem;
    margin: 1rem 0;
  }
  .composer-summary p {
    width: 100%;
    margin: 0;
  }
  .composer-records {
    display: grid;
    gap: 0.7rem;
    margin: 1rem 0;
  }
  .composer-period-title { grid-column: 1 / -1; }
  .composer-receipt-values {
    display: flex;
    flex-wrap: wrap;
    gap: .35rem 1rem;
    margin: .4rem 0;
  }
  .composer-record {
    border: 1px solid var(--ja-line, #deded8);
    border-radius: 0.7rem;
    padding: 1rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .composer-record.selected {
    border-color: var(--ja-ink, #333);
    background: var(--ja-soft, #f6f6f0);
  }
  .composer-select {
    display: flex;
    align-items: flex-start;
    gap: 0.8rem;
    min-height: 44px;
    font-weight: 400;
  }
  .composer-select input {
    width: 22px;
    height: 22px;
    min-height: 22px;
    flex-shrink: 0;
    margin-top: 0.2rem;
  }
  .composer-select span {
    display: grid;
    gap: 0.2rem;
  }
  .composer-blocker {
    font-size: 0.9rem;
    padding-left: 1.9rem;
  }
  .composer-notice {
    padding: 0.8rem;
    border: 1px solid var(--ja-line, #deded8);
    border-radius: 0.5rem;
  }
  .composer-line,
  dl > div {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0.7rem 0;
  }
  .composer-line strong,
  dd {
    margin: 0;
    white-space: nowrap;
  }
  @media (max-width: 600px) {
    .composer-context {
      flex-direction: column;
    }
    .composer-fields {
      grid-template-columns: 1fr;
    }
    .composer-period-presets > button,
    .composer-empty-actions > a {
      width: 100%;
    }
    .composer-actions > a,
    .composer-actions > button,
    .composer-summary > button {
      width: 100%;
    }
    .composer-record {
      padding: 0.8rem;
    }
  }
</style>
