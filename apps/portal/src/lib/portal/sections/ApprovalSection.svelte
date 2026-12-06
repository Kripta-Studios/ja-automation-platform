<script lang="ts">
  import MetricExplanation from '$lib/portal/ui/MetricExplanation.svelte';
  import { expenseExplanation } from '$lib/portal/expense-explanations';
  import { SvelteMap } from 'svelte/reactivity';
  /**
   * Approvals: one queue with Time / Expenses / Reports tabs.
   * Time and expenses are grouped by worker + week (Mon–Sun). A group is approved
   * with one `approveBatch` call (one transaction, every item pinned to the
   * version the reviewer saw). Single entries are sent back with a required note
   * through the existing `approveRecord` action. Bulk approval shows an in-page
   * summary (counts, hours, amounts) before anything is recorded.
   * Approvals cannot be undone; approved-but-unbilled records link to the
   * existing audited correction path.
   */
  import { enhance } from '$app/forms';
  import { goto, replaceState } from '$app/navigation';
  import { base } from '$app/paths';
  import { page } from '$app/stores';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { onMount, tick, type ComponentProps } from 'svelte';
  import type { ControlledValueDomain } from '../../i18n/controlled-values';
  import { documentLanguage, type PortalLocale } from '../../portal-i18n';
  import type { ProblemData } from '../../problem/contract';
  import type { PortalData, PortalRow as Row } from '../portal-data';
  import { money } from '../portal-format';
  import { clockHoursFromMinutes } from '../minute-hours';
  import { ProblemNotice, SendBackReasonField, StatusBadge, formValidation } from '../ui';
  import { approvalQueueText, type ApprovalQueueCopyKey } from './approval-queue-copy';
  import BackOfficeProposal from './BackOfficeProposal.svelte';
  import { backOfficeText } from '../back-office-copy';
  import WeeklyHoursMarker from './WeeklyHoursMarker.svelte';
  import type { WeeklyHoursMarkerData } from './weekly-hours-copy';
  import type { ApprovalQueuePage, QueueTotals } from '../approval-queue-page';
  import type { CurrencyTotal } from '../home-inbox';
  import { personDisplayName } from '../display-name';

  type Tab = 'time' | 'expenses' | 'reports';
  type Kind = 'time' | 'expense';
  const tabs: readonly Tab[] = ['time', 'expenses', 'reports'];

  let {
    data,
    isAuditor,
    isOwner,
    canSeeFinanceReview = false,
    locale = 'en',
    translate,
    controlledValue,
  }: {
    data: PortalData;
    isAuditor: boolean;
    isOwner: boolean;
    /** Explicit capability: finance rows remain out of the PM surface by default. */
    canSeeFinanceReview?: boolean;
    locale?: PortalLocale;
    translate: (value: string) => string;
    controlledValue: (domain: ControlledValueDomain, value: unknown) => string;
  } = $props();

  const t = (key: ApprovalQueueCopyKey, params: Record<string, string | number> = {}) =>
    approvalQueueText(locale, key, params);
  const language = $derived(documentLanguage(locale));
  const componentId = $props.id();
  const role = $derived(String(data.user.role));
  const userId = $derived(String(data.user.id));
  const ownerApprovalIncludesFinance = $derived(role === 'owner_admin');
  // R5 (plan 10, 8.4): only an approver sees Approve, Approve all and the tick boxes; the
  // server refuses the rest anyway (canDecideOperationalApproval).
  const canDecide = $derived(!isAuditor && ['owner_admin', 'project_manager'].includes(role));
  const isBackOfficeViewer = $derived(
    role === 'finance_admin' &&
      Boolean(($page.data as { backOffice?: unknown }).backOffice),
  );
  // R5 (plan 10, section 3 and 8.4): the back office sends waiting hours and expenses back to
  // the worker (with a reason) but never approves or rejects; the server allows exactly that.
  const canSendBack = $derived(canDecide || isBackOfficeViewer);

  type Item = {
    row: Row;
    id: string;
    type: Kind;
    date: string;
    minutes: number;
    version: string;
    workerId: string;
    workerName: string;
    projectName: string;
    own: boolean;
    /** #16: same day logged by two people or over 12 h: approve one by one. */
    flag: string;
  };
  type Group = {
    key: string;
    kind: Kind;
    workerName: string;
    weekStart: string;
    items: Item[];
    actionable: Item[];
    minutes: number;
    projects: string[];
    /** Items 17/27: hours of the project week(s), projected by role on the server. */
    weeklyHours: WeeklyHoursMarkerData[];
  };

  function value(row: Row, key: string): string {
    const raw = row[key];
    return raw === null || raw === undefined ? '' : String(raw);
  }

  function projectName(row: Row): string {
    const direct = value(row, 'project_name') || value(row, 'project_number');
    if (direct) return direct;
    const project = (data.projects ?? []).find(
      (candidate) => value(candidate, 'id') === value(row, 'project_id'),
    );
    return project
      ? value(project, 'name') || value(project, 'project_number') || translate('Project')
      : translate('Project');
  }

  function workerName(row: Row): string {
    return personDisplayName(value(row, 'worker_name')) || translate('Worker');
  }

  function recordHref(row: Row): string {
    const id = encodeURIComponent(value(row, 'id'));
    const type = value(row, 'type');
    if (type === 'expense') return `${base}/app/expenses/${id}`;
    if (type === 'time') return `${base}/app/time/${id}`;
    if (['daily', 'technical'].includes(type)) return `${base}/app/reports/${id}`;
    return `${base}/app/${encodeURIComponent(type)}/${id}`;
  }

  function correctionHref(row: Row): string {
    const type = value(row, 'type');
    const anchor = ['daily', 'technical'].includes(type)
      ? 'report-correction-title'
      : type === 'expense'
        ? 'expense-correction-title'
        : 'time-correction-title';
    return `${recordHref(row)}#${anchor}`;
  }

  function receiptHref(row: Row): string {
    return `${base}/app/api/documents/${encodeURIComponent(value(row, 'receipt_document_id'))}?view=1`;
  }

  function personPolicyHref(row: Row): string {
    const params = new URLSearchParams({
      view: 'commercial',
      project: value(row, 'project_id'),
      expense: value(row, 'id'),
    });
    return `${base}/app/finance?${params.toString()}#person-expense-policies`;
  }

  function expenseClassificationHref(row: Row): string {
    const params = new URLSearchParams({
      view: 'commercial',
      project: value(row, 'project_id'),
      expense: value(row, 'id'),
    });
    return `${base}/app/finance?${params.toString()}#expense-classification`;
  }

  // ---------- formatting ----------
  // H:MM like Home and the timesheet (Z5), never "7.5 h".
  function hoursText(minutes: number): string {
    return t('hours', { hours: clockHoursFromMinutes(Math.round(minutes)) });
  }
  function utcDate(iso: string): Date {
    return new Date(`${iso}T00:00:00.000Z`);
  }
  function shiftDays(iso: string, days: number): string {
    const date = utcDate(iso);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }
  function weekRange(weekStart: string): string {
    const start = utcDate(weekStart);
    const end = utcDate(shiftDays(weekStart, 6));
    const dayMonth = new Intl.DateTimeFormat(language, {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
    try {
      return dayMonth.formatRange(start, end);
    } catch {
      return `${dayMonth.format(start)} – ${dayMonth.format(end)}`;
    }
  }
  function dayLabel(iso: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(iso)) return iso;
    return new Intl.DateTimeFormat(language, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(utcDate(iso));
  }
  function categoryLabel(category: string): string {
    if (category === 'regular' || category === '') return t('work');
    if (category === 'travel') return t('travel');
    if (category === 'overtime') return t('overtime');
    return controlledValue('timeCategory', category) || category;
  }
  function countLabel(kind: Kind, count: number): string {
    if (kind === 'time') return count === 1 ? t('entry') : t('entries', { count });
    return count === 1 ? t('expense') : t('expenses', { count });
  }
  /* Plan 02 sections 10-11, plan 04 section 7: owner-only facts sent by the server. */
  function coverItem(row: Row, prefix: 'cover_client' | 'cover_worker'): string {
    const name = value(row, `${prefix}_name`);
    if (name) return name;
    const kind = value(row, `${prefix}_kind`);
    return t(
      kind === 'meals'
        ? 'itemMeals'
        : kind === 'safety'
          ? 'itemSafety'
          : kind === 'hotel'
            ? 'itemHotel'
            : kind === 'travel'
              ? 'itemTravel'
              : 'itemPerDiem',
    );
  }
  function sideWorkerLine(row: Row): string {
    const qty = value(row, 'expense_quantity');
    if (!qty) return '';
    const currency = value(row, 'expense_currency');
    return t('sideWorker', {
      qty,
      unit: money(value(row, 'expense_unit_minor'), currency, language),
      total: money(value(row, 'expense_amount_minor'), currency, language),
    });
  }
  function sideClientLine(row: Row): string {
    const qty = value(row, 'client_quantity');
    if (!qty) return '';
    const currency = value(row, 'client_currency');
    return t('sideClient', {
      qty,
      unit: money(value(row, 'client_unit_minor'), currency, language),
      total: money(value(row, 'client_total_minor'), currency, language),
    });
  }
  function conversionLine(row: Row): string {
    const rate = value(row, 'rate_proposed') || value(row, 'rate_existing');
    if (!rate) return '';
    return t('conversion', {
      from: money(value(row, 'expense_amount_minor'), value(row, 'expense_currency'), language),
      to: money(
        value(row, 'rate_converted_minor') || value(row, 'rate_existing_converted_minor'),
        value(row, 'rate_project_currency'),
        language,
      ),
      rate,
      date: dayLabel(value(row, 'rate_date') || value(row, 'rate_spent_on')),
    });
  }

  function moneyTotals(items: readonly Item[]): string {
    const totals = new SvelteMap<string, bigint>();
    for (const item of items) {
      const currency = value(item.row, 'expense_currency');
      const raw = value(item.row, 'expense_amount_minor');
      if (!currency || !/^-?\d+$/u.test(raw)) continue;
      totals.set(currency, (totals.get(currency) ?? 0n) + BigInt(raw));
    }
    const text = [...totals]
      .map(([currency, minor]) => money(minor.toString(), currency, language))
      .join(' + ');
    const estimate = estimatedTotal(items);
    return estimate && totals.size > 1 ? `${text} (≈ ${estimate})` : text;
  }
  /**
   * T36: ECB indicative total in the project currency when every expense either is
   * in that currency or carries an estimate. Never stored, only shown with "≈".
   */
  function estimatedTotal(items: readonly Item[]): string {
    let currency = '';
    let total = 0n;
    for (const item of items) {
      const estimateCurrency = value(item.row, 'expense_estimate_currency');
      if (estimateCurrency) {
        if (currency && currency !== estimateCurrency) return '';
        currency = estimateCurrency;
      }
    }
    if (!currency) return '';
    for (const item of items) {
      const own = value(item.row, 'expense_currency');
      const raw =
        own === currency
          ? value(item.row, 'expense_amount_minor')
          : value(item.row, 'expense_estimate_minor');
      if (!/^\d+$/u.test(raw)) return '';
      total += BigInt(raw);
    }
    return money(total.toString(), currency, language);
  }
  function rowEstimate(row: Row): string {
    const minor = value(row, 'expense_estimate_minor');
    const currency = value(row, 'expense_estimate_currency');
    if (!minor || !currency) return '';
    return t('estimateEcb', {
      amount: money(minor, currency, language),
      date: dayLabel(value(row, 'expense_estimate_rate_date')),
    });
  }
  function groupTitle(group: Group): string {
    return `${group.workerName} · ${t('week', { range: weekRange(group.weekStart) })}`;
  }
  function groupFacts(group: Group, items: readonly Item[] = group.items): string {
    const amount = group.kind === 'expense' ? moneyTotals(items) : '';
    return [
      group.kind === 'time' ? hoursText(sumMinutes(items)) : countLabel('expense', items.length),
      group.kind === 'time' ? countLabel('time', items.length) : amount,
      group.projects.length > 2
        ? t('projects', { count: group.projects.length })
        : group.projects.join(', '),
    ]
      .filter(Boolean)
      .join(' · ');
  }
  function sumMinutes(items: readonly Item[]): number {
    return items.reduce((total, item) => total + item.minutes, 0);
  }
  function itemSummary(item: Item): string {
    return [
      item.workerName,
      dayLabel(item.date),
      item.type === 'time' ? hoursText(item.minutes) : expenseLine(item.row),
    ]
      .filter(Boolean)
      .join(' · ');
  }
  function expenseLine(row: Row): string {
    const category = value(row, 'expense_category');
    const currency = value(row, 'expense_currency');
    return [
      controlledValue('expenseCategory', category) || category,
      value(row, 'expense_label'),
      currency ? money(row.expense_amount_minor, currency, language) : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }
  function token(item: Item): string {
    return `${item.type}:${item.id}:${item.version}`;
  }

  // ---------- queue model (server: pending only, searched, filtered, paginated) ----------
  const emptyTotals: QueueTotals = { timeCount: 0, minutes: 0, expenseCount: 0, expenseTotals: [] };
  const queue = $derived<ApprovalQueuePage>(
    data.approvalQueue ?? {
      query: {
        tab: 'time',
        search: '',
        worker: '',
        project: '',
        week: '',
        show: 20,
        view: 'pending',
      },
      pageSize: 20,
      summary: {
        time: { count: 0, minutes: 0 },
        expenses: { count: 0, totals: [] },
        reports: 0,
        total: 0,
      },
      options: { workers: [], projects: [], weeks: [] },
      filtersActive: false,
      matching: { ...emptyTotals, reports: 0, groups: 0 },
      groups: [],
      reports: [],
      waiting: { count: 0, rows: [] },
      approveAll: {
        matching: emptyTotals,
        batch: emptyTotals,
        workers: [],
        tokens: [],
        ownExcluded: 0,
      },
      approved: null,
      finance: { count: 0, rows: [] },
    },
  );
  const activeTab = $derived<Tab>(queue.query.tab as Tab);
  /** Every row the server sent (for "problem with …" lookups). */
  const rows = $derived((data.records ?? []) as Row[]);
  const milestones = $derived((data.milestones ?? []) as Row[]);
  const ownerOverrideAllowed = $derived(isOwner && role === 'owner_admin' && !isAuditor);

  function toItem(row: Row): Item {
    const type: Kind = value(row, 'type') === 'expense' ? 'expense' : 'time';
    return {
      row,
      id: value(row, 'id'),
      type,
      date: value(row, 'date'),
      minutes: type === 'time' ? Number(value(row, 'amount')) || 0 : 0,
      version: value(row, 'record_version'),
      workerId: value(row, 'worker_id'),
      workerName: workerName(row),
      projectName: projectName(row),
      // Only the Owner may decide their own records; everyone else needs another reviewer.
      own: role !== 'owner_admin' && value(row, 'worker_id') === userId,
      flag: type === 'time' ? value(row, 'day_flag') : '',
    };
  }

  const pageGroups = $derived(
    queue.groups.map((source): Group => {
      const items = source.rows.map((row) => toItem(row as Row));
      const projects: string[] = [];
      for (const item of items)
        if (!projects.includes(item.projectName)) projects.push(item.projectName);
      return {
        key: source.key,
        kind: source.kind,
        workerName:
          personDisplayName(source.workerName) || items[0]?.workerName || translate('Worker'),
        weekStart: source.weekStart,
        items,
        // #16: flagged days are left out of Approve week / selected / all.
        actionable: items.filter((item) => !item.own && item.version && !item.flag),
        minutes: sumMinutes(items),
        projects,
        weeklyHours: source.weeklyHours ?? [],
      };
    }),
  );

  // Search and filters live in the URL; the server applies them before paging,
  // so "Approve week" / "Approve all visible" never include hidden work.
  // svelte-ignore state_referenced_locally
  let searchText = $state(queue.query.search);
  // svelte-ignore state_referenced_locally
  let workerFilter = $state(queue.query.worker);
  // svelte-ignore state_referenced_locally
  let projectFilter = $state(queue.query.project);
  // svelte-ignore state_referenced_locally
  let weekFilter = $state(queue.query.week);
  $effect(() => {
    searchText = queue.query.search;
    workerFilter = queue.query.worker;
    projectFilter = queue.query.project;
    weekFilter = queue.query.week;
  });
  let filtersOpen = $state(false);
  const filterOptions = $derived(queue.options);
  const filtersActive = $derived(queue.filtersActive);

  /** Current URL with changed query parameters (empty values removed). */
  function queueHref(changes: Record<string, string | number | null>): string {
    const next = new URL($page.url);
    next.searchParams.delete('approveAll');
    for (const [key, raw] of Object.entries(changes)) {
      const text = raw === null ? '' : String(raw).trim();
      if (text) next.searchParams.set(key, text);
      else next.searchParams.delete(key);
    }
    return `${next.pathname}${next.search}`;
  }
  function navigate(changes: Record<string, string | number | null>): void {
    selected = {};
    confirmOpen = false;
    void goto(queueHref(changes), { keepFocus: true, noScroll: true });
  }
  function applyFilters(event?: Event): void {
    event?.preventDefault();
    navigate({
      search: searchText,
      worker: workerFilter,
      project: projectFilter,
      week: weekFilter,
      show: null,
    });
  }
  function clearFilters(): void {
    searchText = '';
    workerFilter = '';
    projectFilter = '';
    weekFilter = '';
    applyFilters();
  }
  // Tab badges count what this viewer can approve (P1); own entries stay listed.
  const tabSummary = $derived(queue.reviewable ?? queue.summary);
  const tabCount = (tab: Tab): number =>
    tab === 'time'
      ? tabSummary.time.count
      : tab === 'expenses'
        ? tabSummary.expenses.count
        : tabSummary.reports;

  // ---------- approve all hours and expenses (one transaction via approveBatch) ----------
  const APPROVE_ALL_LIMIT = 200; // matches the server batch limit
  const PENDING_PAGE_SIZE = 20; // APPROVAL_PAGE_SIZE on the server
  const approveAllTokens = $derived(queue.approveAll.tokens);
  const approveAllWorkers = $derived(queue.approveAll.workers);
  function totalsSummary(totals: QueueTotals): string {
    return [
      totals.timeCount
        ? `${hoursText(totals.minutes)} (${countLabel('time', totals.timeCount)})`
        : '',
      totals.expenseCount
        ? [countLabel('expense', totals.expenseCount), currencyText(totals.expenseTotals)]
            .filter(Boolean)
            .join(' · ')
        : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }
  function currencyText(totals: readonly CurrencyTotal[]): string {
    return totals.map((total) => money(total.minor, total.currency, language)).join(' + ');
  }
  function mixedSummary(items: readonly Item[]): string {
    const time = items.filter((item) => item.type === 'time');
    const expenses = items.filter((item) => item.type === 'expense');
    return [
      time.length ? `${hoursText(sumMinutes(time))} (${countLabel('time', time.length)})` : '',
      expenses.length
        ? [countLabel('expense', expenses.length), moneyTotals(expenses)]
            .filter(Boolean)
            .join(' · ')
        : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }
  let approveAllOpen = $state(false);
  async function openApproveAll(): Promise<void> {
    approveAllOpen = true;
    confirmOpen = false;
    await tick();
    const panel = document.getElementById(`approve-all-${componentId}`);
    panel?.scrollIntoView({ block: 'start', behavior: 'instant' });
    panel?.focus({ preventScroll: true });
  }
  function closeApproveAll(): void {
    approveAllOpen = false;
    if (typeof location === 'undefined') return;
    const url = new URL(location.href);
    if (!url.searchParams.has('approveAll')) return;
    url.searchParams.delete('approveAll');
    replaceState(url, $page.state);
  }

  const visibleGroups = $derived(activeTab === 'reports' ? [] : pageGroups);
  const visibleReports = $derived(queue.reports as Row[]);
  // B10: reports can be approved together (all visible, or a filtered week), like hours.
  let reportsConfirmOpen = $state(false);
  const reportTokens = $derived(
    visibleReports.map(
      (row) => `${value(row, 'type')}:${value(row, 'id')}:${value(row, 'version') || '0'}`,
    ),
  );
  const reportsCountText = $derived(
    visibleReports.length === 1 ? '1' : t('reportsCount', { count: visibleReports.length }),
  );
  const shownCount = $derived(
    activeTab === 'reports' ? visibleReports.length : visibleGroups.length,
  );
  const totalCount = $derived(
    activeTab === 'reports' ? queue.matching.reports : queue.matching.groups,
  );
  // Filters appear only when the tab has enough work to need them.
  const showFilters = $derived(
    filtersActive ||
      filterOptions.workers.length > 1 ||
      filterOptions.projects.length > 1 ||
      filterOptions.weeks.length > 1,
  );
  const waitingRows = $derived(queue.waiting.rows as Row[]);
  const ownRows = $derived((queue.ownEntries?.rows ?? []) as Row[]);
  const approvedView = $derived(queue.query.view === 'approved');
  const approvedRows = $derived(
    ((queue.approved?.rows ?? []) as Row[]).filter(
      (row) =>
        value(row, 'approval_state') === 'approved' &&
        ['correction', 'owner_override'].includes(value(row, 'review_stage')),
    ),
  );

  // ---------- tabs ----------
  onMount(() => {
    // Home "Approve all hours and expenses" lands here with the summary already open.
    if (
      $page.url.searchParams.get('approveAll') === '1' &&
      canDecide &&
      approveAllTokens.length > 0
    )
      void openApproveAll();
  });

  function tabId(tab: Tab): string {
    return `approval-tab-${componentId}-${tab}`;
  }
  function panelId(): string {
    return 'approval-queue';
  }
  function tabLabel(tab: Tab): string {
    return tab === 'time' ? t('tabTime') : tab === 'expenses' ? t('tabExpenses') : t('tabReports');
  }
  function focusTab(tab: Tab): void {
    confirmOpen = false;
    selected = {};
    if (typeof document === 'undefined') return;
    // Filters belong to one tab's people/projects; switching tabs starts clean.
    void goto(queueHref({ tab, show: null, worker: null, project: null, week: null, view: null }), {
      keepFocus: true,
      noScroll: true,
    }).then(() => tick().then(() => document.getElementById(tabId(tab))?.focus()));
  }
  function handleTabKeydown(event: KeyboardEvent, tab: Tab): void {
    const currentIndex = tabs.indexOf(tab);
    let nextIndex: number | undefined;
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = (currentIndex + 1) % tabs.length;
        break;
      case 'ArrowLeft':
        nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = tabs.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    if (nextTab) focusTab(nextTab);
  }

  // ---------- disclosure / selection state ----------
  let expanded = $state<Record<string, boolean>>({});
  async function revealMatchingRecords() {
    if (shownCount < totalCount) {
      await goto(queueHref({ show: totalCount }), { keepFocus: true, noScroll: true });
    }
    const keys = activeTab === 'reports'
      ? visibleReports.map((row) => `report:${value(row, 'id')}`)
      : visibleGroups.map((group) => group.key);
    expanded = { ...expanded, ...Object.fromEntries(keys.map((key) => [key, true])) };
    await tick();
    document.getElementById(`approval-records-${componentId}`)?.focus();
  }
  // T36: keep which weeks/reports are open when the reviewer opens a record and comes back.
  const EXPANDED_KEY = 'ja.approvals.expanded';
  let expandedRestored = false;
  onMount(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(EXPANDED_KEY) ?? 'null');
      if (saved && typeof saved === 'object' && !Array.isArray(saved))
        expanded = Object.fromEntries(
          Object.entries(saved as Record<string, unknown>).filter(([, open]) => open === true),
        ) as Record<string, boolean>;
    } catch {
      // Storage can be blocked; the queue simply starts folded.
    }
    expandedRestored = true;
  });
  $effect(() => {
    const open = Object.fromEntries(Object.entries(expanded).filter(([, isOpen]) => isOpen));
    if (!expandedRestored) return;
    try {
      sessionStorage.setItem(EXPANDED_KEY, JSON.stringify(open));
    } catch {
      // Storage can be blocked; nothing else depends on it.
    }
  });
  let sendBackFor = $state<string | null>(null);
  /** T10: Approve week asks once ("cannot be undone"); Reject asks once ("final"). */
  let confirmApproveFor = $state<string | null>(null);
  let confirmRejectFor = $state<string | null>(null);
  let selected = $state<Record<string, boolean>>({});
  let confirmOpen = $state(false);
  let busyKey = $state<string | null>(null);
  let lastAction = $state<{ text: string; tone: 'success' | 'info' } | null>(null);

  const selectableGroups = $derived(visibleGroups.filter((group) => group.actionable.length > 0));
  const visibleActionableCount = $derived(
    selectableGroups.reduce((total, group) => total + group.actionable.length, 0),
  );
  const selectedGroups = $derived(selectableGroups.filter((group) => selected[group.key]));
  const selectedItems = $derived(selectedGroups.flatMap((group) => group.actionable));
  const allSelected = $derived(
    selectableGroups.length > 0 && selectedGroups.length === selectableGroups.length,
  );
  function toggleAll(event: Event): void {
    const checked = (event.currentTarget as HTMLInputElement).checked;
    const next: Record<string, boolean> = {};
    if (checked) for (const group of selectableGroups) next[group.key] = true;
    selected = next;
    if (!checked) confirmOpen = false;
  }
  function selectionTotals(): string {
    const items = selectedItems;
    if (activeTab === 'time')
      return `${countLabel('time', items.length)} · ${hoursText(sumMinutes(items))}`;
    return [countLabel('expense', items.length), moneyTotals(items)].filter(Boolean).join(' · ');
  }
  function approveAllVisible(): void {
    const next: Record<string, boolean> = {};
    for (const group of selectableGroups) next[group.key] = true;
    selected = next;
    void openConfirm();
  }
  async function openConfirm(): Promise<void> {
    confirmOpen = true;
    await tick();
    document.getElementById(`approval-confirm-${componentId}`)?.focus();
  }

  // ---------- problems ----------
  const approvalProblem = $derived.by(() => {
    const result = $page.form as (ProblemData & { success?: boolean }) | null | undefined;
    return result?.success === false &&
      /^(?:APPROVAL_|FINANCE_REVIEW_|EXPENSE_CLASSIFICATION_|FINANCE_ROLE_)/u.test(result.code)
      ? result
      : null;
  });
  const failedApprovalValues = $derived(
    ((approvalProblem as (ProblemData & { values?: Record<string, unknown> }) | null)?.values ??
      {}) as Record<string, unknown>,
  );
  const failedRow = $derived.by(() => {
    const id = String(failedApprovalValues.id ?? '');
    return id ? rows.find((row) => value(row, 'id') === id) : undefined;
  });
  const approvalCurrentStatus = $derived.by(() => {
    const currentStatus = String(approvalProblem?.params.currentStatus ?? '');
    const failed = failedRow ? rowSummary(failedRow) : '';
    const status = currentStatus
      ? `${translate('Current status')}: ${controlledValue('status', currentStatus) || currentStatus}`
      : '';
    return (
      [failed ? t('problemWith', { summary: failed }) : '', status].filter(Boolean).join(' · ') ||
      undefined
    );
  });
  const approvalRemedyLinks = $derived.by(() => {
    const links: Record<string, { label: string; href?: string }> = {
      contact_project_owner: { label: translate('Contact a project owner') },
      contact_project_reviewer: { label: translate('Contact a project reviewer') },
      contact_finance_owner: { label: translate('Contact Finance or an owner') },
      sign_in_again: { label: translate('Sign in again'), href: `${base}/app/login` },
      review_approval_queue: {
        label: translate('problem.remedy.reviewApprovalQueue'),
        href: '#approval-queue',
      },
      enter_reason: { label: translate('Review reason') },
    };
    const remedy = approvalProblem?.remedies.find((item) => item.id === 'review_updated_record');
    if (
      remedy?.recordId &&
      ['time', 'expense', 'daily', 'technical'].includes(String(approvalProblem?.params.recordType))
    )
      links.review_updated_record = {
        label: translate('Review updated record'),
        href: recordHref({ id: remedy.recordId, type: String(approvalProblem?.params.recordType) }),
      };
    const classify = approvalProblem?.remedies.find((item) => item.id === 'classify_expense');
    if (
      classify?.recordId &&
      canSeeFinanceReview &&
      ['owner_admin', 'finance_admin'].includes(role)
    )
      links.classify_expense = {
        label: translate('Classify expense in Finance'),
        href: `${base}/app/finance?view=commercial&expense=${encodeURIComponent(classify.recordId)}#expense-classification`,
      };
    const financeRules = approvalProblem?.remedies.find(
      (item) => item.id === 'review_finance_rules',
    );
    if (
      financeRules?.projectId &&
      canSeeFinanceReview &&
      ['owner_admin', 'finance_admin'].includes(role)
    )
      links.review_finance_rules = {
        label: translate('Open finance configuration'),
        href: `${base}/app/finance?view=commercial&project=${encodeURIComponent(financeRules.projectId)}`,
      };
    return links;
  });
  let focusedProblemId = '';
  $effect(() => {
    const problem = approvalProblem;
    if (!problem?.correlationId || problem.correlationId === focusedProblemId) return;
    focusedProblemId = problem.correlationId;
    void tick().then(() => {
      const notice = document.querySelector<HTMLElement>('[data-approval-problem]');
      notice?.focus({ preventScroll: true });
      notice?.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
  });

  // ---------- submissions ----------
  /** Keep scroll, record what happened, and let the refreshed queue drop the decided rows. */
  function decide(
    key: string,
    summary: string,
    tone: 'approved' | 'sentBack' | 'report' | 'reports',
  ): SubmitFunction {
    return ({ formData }) => {
      busyKey = key;
      lastAction = null;
      const decision = String(formData.get('decision') ?? '');
      // Batch forms are re-rendered as rows change; describe exactly what is being sent.
      const tokens = formData.getAll('item').map(String);
      if (tokens.length && key !== 'all') summary = tokensSummary(tokens) || summary;
      const banner: ApprovalQueueCopyKey =
        decision === 'rejected'
          ? 'rejectedBanner'
          : tone === 'approved'
            ? 'approvedBanner'
            : tone === 'report'
              ? 'reportApprovedBanner'
              : tone === 'reports'
                ? 'reportsApprovedBanner'
                : 'sentBackBanner';
      return async ({ result, update }) => {
        await update({ reset: false });
        busyKey = null;
        if (result.type === 'success') {
          lastAction = {
            text: t(banner, { summary }),
            tone:
              banner === 'approvedBanner' ||
              banner === 'reportApprovedBanner' ||
              banner === 'reportsApprovedBanner'
                ? 'success'
                : 'info',
          };
          sendBackFor = null;
          confirmApproveFor = null;
          confirmRejectFor = null;
          confirmOpen = false;
          reportsConfirmOpen = false;
          selected = {};
          if (key === 'all') closeApproveAll();
        }
      };
    };
  }
  function tokensSummary(tokens: readonly string[]): string {
    const ids = new Set(tokens.map((entry) => entry.split(':')[1] ?? ''));
    const sent = pageGroups
      .map((group) => ({ group, items: group.actionable.filter((item) => ids.has(item.id)) }))
      .filter((part) => part.items.length > 0);
    if (sent.length === 0) return '';
    if (sent.length === 1)
      return `${groupTitle(sent[0]!.group)} · ${groupFacts(sent[0]!.group, sent[0]!.items)}`;
    const items = sent.flatMap((part) => part.items);
    if (items.some((item) => item.type === 'time') && items.some((item) => item.type === 'expense'))
      return mixedSummary(items);
    return items.every((item) => item.type === 'time')
      ? `${countLabel('time', items.length)} · ${hoursText(sumMinutes(items))}`
      : [countLabel('expense', items.length), moneyTotals(items)].filter(Boolean).join(' · ');
  }
  function rowSummary(row: Row): string {
    const type = value(row, 'type');
    if (type === 'daily' || type === 'technical')
      return `${type === 'daily' ? t('daily') : t('technical')} · ${workerName(row)} · ${dayLabel(value(row, 'date'))}`;
    return itemSummary(toItem(row));
  }
  function bulkSummary(groups: readonly Group[]): string {
    const items = groups.flatMap((group) => group.actionable);
    return activeTab === 'time'
      ? `${countLabel('time', items.length)} · ${hoursText(sumMinutes(items))}`
      : [countLabel('expense', items.length), moneyTotals(items)].filter(Boolean).join(' · ');
  }

  const reportLabels: Record<string, ApprovalQueueCopyKey> = {
    tasks: 'reportTasks',
    problems: 'reportProblems',
    open_items: 'reportOpenItems',
    blockers: 'reportBlockers',
    next_day: 'reportNextDay',
    safety: 'reportSafety',
    downtime: 'reportDowntime',
    change: 'reportChange',
    validation: 'reportValidation',
    risk: 'reportRisk',
    impact: 'reportImpact',
  };
  /** Label/text pairs for the in-queue report preview (server sends operational text only). */
  function reportDetail(row: Row): Array<[string, string]> {
    const detail = (row.report_detail ?? {}) as Record<string, unknown>;
    return Object.entries(reportLabels).flatMap(([key, label]) => {
      const raw = detail[key];
      if (raw === null || raw === undefined || String(raw).trim() === '') return [];
      const text = key === 'downtime' ? `${String(raw)} min` : String(raw);
      return [[t(label), text] as [string, string]];
    });
  }

  function statusVariant(state: unknown): 'success' | 'warning' | 'danger' | 'neutral' {
    const status = String(state ?? '');
    return status === 'approved'
      ? 'success'
      : status === 'rejected'
        ? 'danger'
        : ['submitted', 'needs_changes'].includes(status)
          ? 'warning'
          : 'neutral';
  }

  // ---------- milestones & finance (secondary, only when present) ----------
  const financeReviewVisible = $derived(
    canSeeFinanceReview && ['owner_admin', 'finance_admin', 'auditor_read_only'].includes(role),
  );
  const financeRows = $derived(financeReviewVisible ? (queue.finance.rows as Row[]) : []);
  function rowType(row: Row): Kind {
    return value(row, 'type') === 'expense' ? 'expense' : 'time';
  }
  function failedFinanceBillable(row: Row): string {
    return String(failedApprovalValues.id ?? '') === value(row, 'id')
      ? String(failedApprovalValues.billable ?? '')
      : '';
  }
  const queueEmpty = $derived(queue.summary.total === 0);
  /** Esc closes an inline confirm / send-back panel (keyboard listener via an action). */
  function escapeCloses(node: HTMLElement, close: () => void) {
    let current = close;
    // T10 (round 2): also when focus was lost (a clicked button was replaced and focus fell
    // back to the page body), not only while focus is inside the panel.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const active = document.activeElement;
      if (active && active !== document.body && !node.contains(active)) return;
      current();
    };
    window.addEventListener('keydown', onKey);
    return {
      update(next: () => void) {
        current = next;
      },
      destroy() {
        window.removeEventListener('keydown', onKey);
      },
    };
  }
</script>

<div class="aq">
  <p class="aq-help">
    {ownerApprovalIncludesFinance
      ? t('helpOwner')
      : isBackOfficeViewer
        ? t('helpBackOffice')
        : role === 'finance_admin'
        ? t('helpFinance')
        : t('help')}
  </p>
  {#if queue.ownerOnlyTime}
    <p class="aq-help aq-owner-only" data-owner-only-time>
      {queue.ownerOnlyTime.count === 1
        ? t('ownerApprovesSupplierOne', { name: queue.ownerOnlyTime.ownerName })
        : t('ownerApprovesSupplier', {
            name: queue.ownerOnlyTime.ownerName,
            count: queue.ownerOnlyTime.count,
          })}
    </p>
  {/if}

  {#if approvalProblem}
    <div data-approval-problem tabindex="-1">
      <ProblemNotice
        problem={approvalProblem}
        status={approvalCurrentStatus}
        remedyLinks={approvalRemedyLinks}
        {locale}
      />
    </div>
  {/if}

  {#if lastAction}
    <p class="aq-done" data-tone={lastAction.tone} role="status" data-approval-last-action>
      <span aria-hidden="true">✓</span>
      {lastAction.text}
      <button type="button" class="aq-link" onclick={() => (lastAction = null)}
        >{translate('Dismiss notification')}</button
      >
    </p>
  {/if}

  {#if canDecide && approveAllTokens.length > 0}
    {@const allMatching = queue.approveAll.matching}
    {@const allBatch = queue.approveAll.batch}
    {@const allCount = allMatching.timeCount + allMatching.expenseCount}
    {#if !approveAllOpen}
      <div class="aq-all-row">
        <button
          type="button"
          class="aq-primary aq-all-button"
          onclick={openApproveAll}
          data-approve-all-open
          disabled={busyKey !== null}
        >
          {filtersActive ? t('approveAllMatching') : t('approveAll')}
        </button>
        <span class="aq-muted" data-approve-all-summary>
          {#if allMatching.timeCount}<a data-approval-time-total href={queueHref({ tab: 'time', view: null, show: null, page: null }) + '#approval-queue'}>{hoursText(allMatching.minutes)} ({countLabel('time', allMatching.timeCount)})</a>{/if}
          {#if allMatching.timeCount && allMatching.expenseCount}{' · '}{/if}
          {#if allMatching.expenseCount}<a data-approval-expense-total href={queueHref({ tab: 'expenses', view: null, show: null, page: null }) + '#approval-queue'}>{[countLabel('expense', allMatching.expenseCount), currencyText(allMatching.expenseTotals)].filter(Boolean).join(' · ')}</a>{/if}
        </span>
      </div>
    {:else}
      <form
        class="aq-confirm aq-all-confirm"
        id={`approve-all-${componentId}`}
        tabindex="-1"
        method="POST"
        action="?/approveBatch"
        data-approve-all-confirm
        use:enhance={decide('all', totalsSummary(allBatch), 'approved')}
      >
        <strong class="aq-confirm-title">{t('approveAllTitle')}</strong>
        <p>{t('approveAllIntro')}</p>
        <div class="aq-all-table-wrap">
          <table class="aq-all-table">
            <thead>
              <tr>
                <th scope="col">{t('filterWorker')}</th>
                <th scope="col" class="aq-num">{t('tabTime')}</th>
                <th scope="col" class="aq-num">{t('tabExpenses')}</th>
              </tr>
            </thead>
            <tbody>
              {#each approveAllWorkers as worker (worker.workerId)}
                <tr data-approve-all-worker={worker.workerId}>
                  <th scope="row">
                    {personDisplayName(worker.workerName) || translate('Worker')}
                    <small
                      >{worker.projects.length > 2
                        ? t('projects', { count: worker.projects.length })
                        : worker.projects.join(', ')}</small
                    >
                  </th>
                  <td class="aq-num">
                    {#if worker.timeCount}
                      <strong>{hoursText(worker.minutes)}</strong>
                      <small>{countLabel('time', worker.timeCount)}</small>
                    {:else}—{/if}
                  </td>
                  <td class="aq-num">
                    {#if worker.expenseCount}
                      <strong
                        >{currencyText(worker.expenseTotals) ||
                          countLabel('expense', worker.expenseCount)}</strong
                      >
                      {#if worker.expenseTotals.length}<small
                          >{countLabel('expense', worker.expenseCount)}</small
                        >{/if}
                    {:else}—{/if}
                  </td>
                </tr>
              {/each}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">{t('confirmTotal')}</th>
                <td class="aq-num">
                  {#if allBatch.timeCount}
                    <strong>{hoursText(allBatch.minutes)}</strong>
                    <small>{countLabel('time', allBatch.timeCount)}</small>
                  {:else}—{/if}
                </td>
                <td class="aq-num">
                  {#if allBatch.expenseCount}
                    <strong
                      >{currencyText(allBatch.expenseTotals) ||
                        countLabel('expense', allBatch.expenseCount)}</strong
                    >
                    {#if allBatch.expenseTotals.length}<small
                        >{countLabel('expense', allBatch.expenseCount)}</small
                      >{/if}
                  {:else}—{/if}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        {#if allCount > approveAllTokens.length}
          <p class="aq-muted" data-approve-all-batch-note>
            {t('approveAllBatch', {
              shown: approveAllTokens.length,
              count: allCount,
              limit: APPROVE_ALL_LIMIT,
            })}
          </p>
        {/if}
        {#if (queue.approveAll.flaggedExcluded ?? 0) > 0}
          <p class="aq-muted" data-approve-all-flagged>
            {(queue.approveAll.flaggedExcluded ?? 0) === 1
              ? t('flaggedExcludedOne')
              : t('flaggedExcluded', { count: queue.approveAll.flaggedExcluded ?? 0 })}
          </p>
        {/if}
        {#if queue.approveAll.ownExcluded > 0}
          <p class="aq-muted">
            {queue.approveAll.ownExcluded === 1
              ? t('ownExcludedOne')
              : t('ownExcluded', { count: queue.approveAll.ownExcluded })}
          </p>
        {/if}
        {#if ownerApprovalIncludesFinance}
          <p class="aq-muted">{t('confirmOwnerNote')}</p>
        {/if}
        {#each approveAllTokens as item (item)}
          <input type="hidden" name="item" value={item} />
        {/each}
        <div class="aq-sendback-actions">
          <button type="submit" class="aq-primary" disabled={busyKey !== null}>
            {busyKey === 'all'
              ? t('approving')
              : t('approveAllButton', { count: approveAllTokens.length })}
          </button>
          <button type="button" class="aq-secondary" onclick={closeApproveAll}>{t('cancel')}</button
          >
        </div>
      </form>
    {/if}
  {/if}

  <div class="approval-tabs" aria-label={t('tabsLabel')} role="tablist">
    {#each tabs as tab}
      <button
        type="button"
        role="tab"
        id={tabId(tab)}
        aria-selected={activeTab === tab}
        aria-controls={panelId()}
        tabindex={activeTab === tab ? 0 : -1}
        class:active={activeTab === tab}
        onclick={() => focusTab(tab)}
        onkeydown={(event) => handleTabKeydown(event, tab)}
      >
        <span>{tabLabel(tab)}</span>
        <strong class:zero={tabCount(tab) === 0}>{tabCount(tab)}</strong>
      </button>
    {/each}
  </div>

  <div
    id={panelId()}
    class="aq-panel"
    role="tabpanel"
    aria-labelledby={tabId(activeTab)}
    tabindex="-1"
  >
    <form
      class="aq-filters"
      role="search"
      aria-label={t('filters')}
      method="GET"
      onsubmit={applyFilters}
      data-approval-filters
    >
      <label class="aq-search">
        <span>{t('searchLabel')}</span>
        <input
          type="search"
          name="search"
          bind:value={searchText}
          autocomplete="off"
          maxlength="100"
          enterkeyhint="search"
        />
      </label>
      {#if showFilters}
        <button
          type="button"
          class="aq-secondary aq-filter-toggle"
          aria-expanded={filtersOpen || filtersActive}
          aria-controls={`aq-filter-fields-${componentId}`}
          onclick={() => (filtersOpen = !filtersOpen)}>{t('filters')}</button
        >
        <div
          class="aq-filter-fields"
          id={`aq-filter-fields-${componentId}`}
          class:is-open={filtersOpen || filtersActive}
        >
          <label>
            <span>{t('filterWeek')}</span>
            <select name="week" bind:value={weekFilter} onchange={() => applyFilters()}>
              <option value="">{t('allWeeks')}</option>
              {#each filterOptions.weeks as week (week)}<option value={week}
                  >{weekRange(week)}</option
                >{/each}
            </select>
          </label>
          <label>
            <span>{t('filterProject')}</span>
            <select name="project" bind:value={projectFilter} onchange={() => applyFilters()}>
              <option value="">{t('allProjects')}</option>
              {#each filterOptions.projects as [id, label] (id)}<option value={id}>{label}</option
                >{/each}
            </select>
          </label>
          <label>
            <span>{t('filterWorker')}</span>
            <select name="worker" bind:value={workerFilter} onchange={() => applyFilters()}>
              <option value="">{t('allWorkers')}</option>
              {#each filterOptions.workers as [id, label] (id)}<option value={id}
                  >{personDisplayName(label) || label}</option
                >{/each}
            </select>
          </label>
        </div>
      {/if}
      <div class="aq-filter-actions">
        <button type="submit" class="aq-secondary">{t('searchButton')}</button>
        {#if filtersActive}
          <button type="button" class="aq-link" onclick={clearFilters}>{t('clearFilters')}</button>
        {/if}
      </div>
    </form>
    {#if totalCount > 0}
      <p class="aq-scope" data-approval-scope>
        <button type="button" class="aq-link" onclick={revealMatchingRecords} aria-controls={`approval-records-${componentId}`}>
          {activeTab === 'reports'
            ? t(totalCount === 1 ? 'showingReportOne' : 'showingReports', {
                shown: shownCount,
                count: totalCount,
              })
            : t(totalCount === 1 ? 'showingWeekOne' : 'showingWeeks', {
                shown: shownCount,
                count: totalCount,
              })}
          {#if activeTab !== 'reports'}
            {' '}· {activeTab === 'time'
              ? `${hoursText(queue.matching.minutes)} · ${countLabel('time', queue.matching.timeCount)}`
              : [
                  countLabel('expense', queue.matching.expenseCount),
                  currencyText(queue.matching.expenseTotals),
                ]
                  .filter(Boolean)
                  .join(' · ')}
          {/if}
        </button>
        {#if activeTab === 'expenses'}<MetricExplanation {...expenseExplanation(locale, 'totals')} />{/if}
      </p>
    {/if}

    {#if activeTab !== 'reports'}
      {@const kind = activeTab === 'time' ? 'time' : 'expense'}
      {#if visibleGroups.length === 0}
        <p class="aq-empty" role="status">
          {filtersActive
            ? t('noMatches')
            : activeTab === 'time'
              ? t('emptyTime')
              : t('emptyExpenses')}
        </p>
      {:else}
        {#if canDecide && selectableGroups.length > 1}
          <div class="aq-select-row">
            <label class="aq-select-all">
              <input type="checkbox" checked={allSelected} onchange={toggleAll} />
              <span>{t('selectAll')}</span>
            </label>
            <!-- Only the weeks loaded on this page (after search/filters), never hidden ones. -->
            <button
              type="button"
              class="aq-secondary"
              onclick={approveAllVisible}
              disabled={visibleActionableCount > APPROVE_ALL_LIMIT}
              data-approve-visible
              >{t('approveAllVisible', {
                count: countLabel(kind, visibleActionableCount),
              })}</button
            >
            {#if visibleActionableCount > APPROVE_ALL_LIMIT}
              <small class="aq-muted"
                >{t('visibleTooMany', {
                  count: visibleActionableCount,
                  limit: APPROVE_ALL_LIMIT,
                })}</small
              >
            {/if}
          </div>
        {/if}
        <ul class="aq-groups" id={`approval-records-${componentId}`} tabindex="-1" aria-live="polite">
          {#each visibleGroups as group (group.key)}
            {@const open = expanded[group.key] ?? false}
            <li
              class="aq-group"
              data-approval-group={group.key}
              class:is-selected={selected[group.key]}
            >
              <div class="aq-group-head">
                {#if canDecide && group.actionable.length > 0}
                  <label class="aq-check-hit">
                    <input
                      class="aq-check"
                      type="checkbox"
                      aria-label={t('select', { label: groupTitle(group) })}
                      checked={selected[group.key] ?? false}
                      onchange={(event) => {
                        selected = {
                          ...selected,
                          [group.key]: (event.currentTarget as HTMLInputElement).checked,
                        };
                        confirmOpen = false;
                      }}
                    />
                  </label>
                {/if}
                <button
                  type="button"
                  class="aq-group-toggle"
                  aria-expanded={open}
                  aria-controls={`aq-days-${componentId}-${group.key}`}
                  onclick={() => (expanded = { ...expanded, [group.key]: !open })}
                >
                  <strong class="aq-group-title">{groupTitle(group)}</strong>
                  <span class="aq-group-facts">{groupFacts(group)}</span>
                  <span class="aq-group-more">{open ? t('hideDays') : t('showDays')}</span>
                </button>
                <div class="aq-group-action">
                  {#if !canDecide}
                    <span class="aq-muted">{t('readOnly')}</span>
                  {:else if group.actionable.length === 0}
                    <span class="aq-muted"
                      >{group.items.some((item) => item.flag && !item.own)
                        ? t('flaggedOnly')
                        : t('ownRecord')}</span
                    >
                  {:else if confirmApproveFor === group.key}
                    <form
                      class="aq-confirm"
                      method="POST"
                      action="?/approveBatch"
                      aria-label={t('approveWeekConfirm', {
                        summary: groupFacts(group, group.actionable),
                      })}
                      use:escapeCloses={() => (confirmApproveFor = null)}
                      use:enhance={decide(
                        group.key,
                        `${groupTitle(group)} · ${groupFacts(group, group.actionable)}`,
                        'approved',
                      )}
                    >
                      {#each group.actionable as item (item.id)}
                        <input type="hidden" name="item" value={token(item)} />
                      {/each}
                      <p>
                        {t('approveWeekConfirm', { summary: groupFacts(group, group.actionable) })}
                      </p>
                      <button
                        type="submit"
                        class="aq-primary"
                        disabled={busyKey !== null}
                        data-testid="aq-approve-week-yes"
                      >
                        {busyKey === group.key ? t('approving') : t('approveWeekYes')}
                      </button>
                      <button
                        type="button"
                        class="aq-secondary"
                        onclick={() => (confirmApproveFor = null)}>{t('cancel')}</button
                      >
                    </form>
                  {:else}
                    <button
                      type="button"
                      class="aq-primary"
                      disabled={busyKey !== null}
                      onclick={() => (confirmApproveFor = group.key)}
                      data-testid="aq-approve-week"
                    >
                      {t('approveWeek')}
                    </button>
                  {/if}
                </div>
              </div>
              <WeeklyHoursMarker
                {locale}
                markers={group.weeklyHours}
                projectLabel={(projectId) =>
                  projectName(group.items.find((item) => value(item.row, 'project_id') === projectId)?.row ?? {})}
                testId="aq-weekly-hours"
              />

              {#if open}
                <ul class="aq-days" id={`aq-days-${componentId}-${group.key}`}>
                  {#each group.items as item (item.id)}
                    <li class="aq-day" data-approval-row={item.id}>
                      <div class="aq-day-main">
                        <span class="aq-day-date">{dayLabel(item.date)}</span>
                        {#if kind === 'time'}
                          <a class="aq-day-amount" data-approval-time-amount={item.id} href={recordHref(item.row)}>{hoursText(item.minutes)}</a>
                          <span class="aq-day-detail">
                            {categoryLabel(value(item.row, 'time_category'))}
                            {#if value(item.row, 'start_time') && value(item.row, 'end_time')}
                              {' '}· {value(item.row, 'start_time')}–{value(item.row, 'end_time')}
                            {/if}
                            {#if Number(value(item.row, 'break_minutes')) > 0}
                              {' '}· {t('breakMinutes', {
                                minutes: value(item.row, 'break_minutes'),
                              })}
                            {/if}
                            · {item.projectName}
                            {#if value(item.row, 'activity_summary')}
                              <span class="aq-summary">{value(item.row, 'activity_summary')}</span>
                            {/if}
                          </span>
                          {#if value(item.row, 'entered_by_name')}
                            <!-- #31: hours a crew chief entered for this worker say so. -->
                            <span class="aq-entered-by" data-testid="aq-entered-by"
                              >{t('enteredBy', {
                                name: personDisplayName(value(item.row, 'entered_by_name')),
                              })}</span
                            >
                          {/if}
                          {#if item.flag}
                            <span class="aq-day-flag" role="note" data-testid="aq-day-flag"
                              >{t(
                                item.flag === 'over_12h'
                                  ? 'dayFlagLong'
                                  : item.flag === 'two_recorders'
                                    ? 'dayFlagTwo'
                                    : 'dayFlagBoth',
                                { hours: hoursText(Number(value(item.row, 'day_minutes'))) },
                              )}</span
                            >
                          {/if}
                        {:else}
                          {#if value(item.row, 'expense_currency')}
                            <a class="aq-day-amount" data-approval-expense-amount={item.id} href={recordHref(item.row)}
                              >{money(
                                item.row.expense_amount_minor,
                                value(item.row, 'expense_currency'),
                                language,
                              )}</a
                            >
                            {#if rowEstimate(item.row)}
                              <span class="aq-estimate" data-testid="aq-expense-estimate"
                                >{rowEstimate(
                                  item.row,
                                )}{#if role === 'owner_admin' || role === 'finance_admin'}
                                  {' '}·
                                  <a href={`${base}/app/finance/conversions`}>{t('convertLink')}</a
                                  >{/if}</span
                              >
                            {/if}
                          {/if}
                          {#if value(item.row, 'owner_sides')}
                            <div class="aq-sides" data-testid="aq-expense-sides">
                              {#if sideWorkerLine(item.row)}<a href={recordHref(item.row)} data-testid="aq-side-worker"
                                  >{sideWorkerLine(item.row)}</a
                                >{/if}
                              {#if sideClientLine(item.row)}<a href={recordHref(item.row)} data-testid="aq-side-client"
                                  >{sideClientLine(item.row)}</a
                                >{/if}
                              {#if value(item.row, 'cover_client_kind')}
                                <span class="aq-covered" data-testid="aq-covered"
                                  >{t('covered', { item: coverItem(item.row, 'cover_client') })}</span
                                >
                              {:else if value(item.row, 'owner_charge') === 'on'}
                                <span data-testid="aq-charge"
                                  >{sideClientLine(item.row)
                                    ? t('chargeItem', {
                                        qty: value(item.row, 'client_quantity'),
                                        unit: money(
                                          value(item.row, 'client_unit_minor'),
                                          value(item.row, 'client_currency'),
                                          language,
                                        ),
                                        total: money(
                                          value(item.row, 'client_total_minor'),
                                          value(item.row, 'client_currency'),
                                          language,
                                        ),
                                      })
                                    : t('chargeOn')}</span
                                >
                              {:else if value(item.row, 'owner_charge') === 'off'}
                                <span data-testid="aq-charge">{t('chargeOff')}</span>
                              {/if}
                              {#if conversionLine(item.row)}<span data-testid="aq-conversion"
                                  >{conversionLine(item.row)}</span
                                >{/if}
                              {#if canDecide && !item.own && (value(item.row, 'rate_proposed') || value(item.row, 'rate_missing'))}
                                <!-- Plan 04 section 7.2: the ECB rate is proposed; the owner confirms or types it. -->
                                <form
                                  class="aq-rate"
                                  method="POST"
                                  action="?/approveRecord"
                                  use:enhance={decide(`rate:${item.id}`, itemSummary(item), 'approved')}
                                >
                                  <input type="hidden" name="type" value="expense" />
                                  <input type="hidden" name="id" value={item.id} />
                                  <input type="hidden" name="decision" value="approved" />
                                  <input
                                    type="hidden"
                                    name="proposedRate"
                                    value={value(item.row, 'rate_proposed')}
                                  />
                                  {#if value(item.row, 'rate_missing')}<span
                                      class="aq-muted"
                                      role="note">{t('noEcbRate')}</span
                                    >{/if}
                                  <label
                                    ><span>{t('rateLabel')}</span>
                                    <input
                                      name="confirmRate"
                                      inputmode="decimal"
                                      autocomplete="off"
                                      required
                                      pattern="[0-9]+([.,][0-9]+)?"
                                      value={value(item.row, 'rate_proposed')}
                                      data-testid="aq-rate-input"
                                    /></label
                                  >
                                  <button
                                    type="submit"
                                    class="aq-secondary"
                                    disabled={busyKey !== null}
                                    data-testid="aq-confirm-amount">{t('confirmAmount')}</button
                                  >
                                </form>
                              {/if}
                              {#if value(item.row, 'cover_worker_kind')}
                                <span class="aq-day-flag" role="note" data-testid="aq-covered-worker"
                                  >{t('coveredWorker', { item: coverItem(item.row, 'cover_worker') })}</span
                                >
                                {#if canDecide && !item.own}
                                  <!-- Plan 02 section 10: never automatic; audited expense.claim_cover_choice. -->
                                  <form
                                    class="aq-cover"
                                    method="POST"
                                    action="?/approveRecord"
                                    use:enhance={decide(`cover:${item.id}`, itemSummary(item), 'approved')}
                                  >
                                    <input type="hidden" name="type" value="expense" />
                                    <input type="hidden" name="id" value={item.id} />
                                    <input type="hidden" name="decision" value="approved" />
                                    {#if value(item.row, 'rate_proposed')}
                                      <input
                                        type="hidden"
                                        name="confirmRate"
                                        value={value(item.row, 'rate_proposed')}
                                      />
                                      <input
                                        type="hidden"
                                        name="proposedRate"
                                        value={value(item.row, 'rate_proposed')}
                                      />
                                    {/if}
                                    <small>{t('coverHelp')}</small>
                                    <button
                                      type="submit"
                                      name="claimCover"
                                      value="per_diem"
                                      class="aq-secondary"
                                      disabled={busyKey !== null}
                                      data-testid="aq-pay-item">{t('payItem')}</button
                                    >
                                    <button
                                      type="submit"
                                      name="claimCover"
                                      value="claim"
                                      class="aq-secondary"
                                      disabled={busyKey !== null}
                                      data-testid="aq-pay-claim">{t('payClaim')}</button
                                    >
                                  </form>
                                {/if}
                              {/if}
                            </div>
                          {/if}
                          <span class="aq-day-detail">
                            {controlledValue(
                              'expenseCategory',
                              value(item.row, 'expense_category'),
                            ) || value(item.row, 'expense_category')}
                            {#if value(item.row, 'expense_label')}· {value(
                                item.row,
                                'expense_label',
                              )}{/if}
                            · {item.projectName}
                          </span>
                          <span class="aq-receipt">
                            {#if value(item.row, 'receipt_document_id')}
                              <a href={receiptHref(item.row)} target="_blank" rel="noopener">
                                {#if value(item.row, 'receipt_media_type').startsWith('image/')}
                                  <img
                                    src={receiptHref(item.row)}
                                    alt={t('receipt')}
                                    loading="lazy"
                                    width="56"
                                    height="56"
                                    onerror={(event) =>
                                      ((event.currentTarget as HTMLImageElement).hidden = true)}
                                  />
                                  <span>{t('receipt')}</span>
                                {:else}
                                  <span>{t('receiptPdf')}</span>
                                {/if}
                              </a>
                            {:else}
                              <span class="aq-muted">{t('noReceipt')}</span>
                            {/if}
                          </span>
                        {/if}
                        {#if isOwner && item.row.back_office_proposal}
                          <BackOfficeProposal proposal={item.row.back_office_proposal as unknown as ComponentProps<typeof BackOfficeProposal>['proposal']}
                            {locale} currency={value(item.row,'expense_currency')} />
                        {/if}
                        {#if value(item.row, 'resubmitted')}
                          <!-- T27: a fixed or corrected record says so, with what was said and what it was. -->
                          <span class="aq-resubmitted" data-testid="aq-resubmitted">
                            <span
                              ><strong
                                >{value(item.row, 'resubmitted') === 'correction_of_approved'
                                  ? t('correctionOfApproved')
                                  : t('resubmittedAfterSendBack')}</strong
                              >{#if kind === 'time' && value(item.row, 'previous_minutes') !== ''}&nbsp;·
                                {t('previousHours', {
                                  hours: hoursText(Number(value(item.row, 'previous_minutes'))),
                                })}{/if}</span
                            >
                            {#if value(item.row, 'previous_review_note')}
                              <small
                                >{t('previousNote', {
                                  note: value(item.row, 'previous_review_note'),
                                })}</small
                              >
                            {/if}
                            {#if value(item.row, 'correction_reason')}
                              <small
                                >{t('correctionReason', {
                                  reason: value(item.row, 'correction_reason'),
                                })}</small
                              >
                            {/if}
                          </span>
                        {/if}
                      </div>
                      <div class="aq-day-actions">
                        <a class="aq-link" href={recordHref(item.row)}>{t('open')}</a>
                        {#if canDecide && !item.own && (group.actionable.some((entry) => entry.id === item.id) || (item.flag && item.version))}
                          <!-- One-item batch: pinned to the version on screen, like Approve week. -->
                          <form
                            method="POST"
                            action="?/approveBatch"
                            use:enhance={decide(`one:${item.id}`, itemSummary(item), 'approved')}
                          >
                            <input type="hidden" name="item" value={token(item)} />
                            <button
                              type="submit"
                              class="aq-secondary"
                              disabled={busyKey !== null}
                              data-testid="aq-approve-one"
                              >{busyKey === `one:${item.id}`
                                ? t('approving')
                                : item.row.back_office_proposal ? backOfficeText(locale,'proposalYes') : t('approveOne')}</button
                            >
                          </form>
                        {/if}
                        {#if canSendBack && !item.own}
                          <button
                            type="button"
                            class="aq-secondary"
                            aria-expanded={sendBackFor === item.id}
                            onclick={() => {
                              sendBackFor = sendBackFor === item.id ? null : item.id;
                              confirmRejectFor = item.row.back_office_proposal ? sendBackFor : null;
                            }}
                            >{item.row.back_office_proposal ? backOfficeText(locale,'proposalNo') : t('sendBack')}</button
                          >
                        {/if}
                      </div>
                      {#if sendBackFor === item.id}
                        <form
                          class="aq-sendback"
                          method="POST"
                          action="?/approveRecord"
                          use:formValidation
                          use:enhance={decide(`back:${item.id}`, itemSummary(item), 'sentBack')}
                          use:escapeCloses={() => {
                            sendBackFor = null;
                            confirmRejectFor = null;
                          }}
                        >
                          <input type="hidden" name="type" value={item.type} />
                          <input type="hidden" name="id" value={item.id} />
                          <SendBackReasonField
                            {locale}
                            autofocus
                            value={String(failedApprovalValues.id ?? '') === item.id
                              ? String(failedApprovalValues.reason ?? '')
                              : ''}
                          />
                          <div class="aq-sendback-actions">
                            {#if !item.row.back_office_proposal}
                            <button
                              type="submit"
                              name="decision"
                              value="needs_changes"
                              class="aq-primary"
                              disabled={busyKey !== null}>{t('sendBackSubmit')}</button
                            >
                            {/if}
                            <button
                              type="button"
                              class="aq-secondary"
                              onclick={() => (sendBackFor = null)}>{t('cancel')}</button
                            >
                            {#if !canDecide}
                              <!-- Back office: send back only, never reject (plan 10, 8.4). -->
                            {:else if confirmRejectFor === item.id}
                              <span class="aq-reject-confirm" role="alert">
                                <span>{t('rejectConfirm')}</span>
                                <button
                                  type="submit"
                                  name="decision"
                                  value="rejected"
                                  class="aq-danger"
                                  disabled={busyKey !== null}
                                  data-testid="aq-reject-yes">{t('rejectYes')}</button
                                >
                              </span>
                            {:else}
                              <button
                                type="button"
                                class="aq-danger-link"
                                title={t('rejectHint')}
                                disabled={busyKey !== null}
                                onclick={() => (confirmRejectFor = item.id)}
                                data-testid="aq-reject">{t('reject')}</button
                              >
                            {/if}
                          </div>
                        </form>
                      {/if}
                    </li>
                  {/each}
                </ul>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    {:else if visibleReports.length === 0}
      <p class="aq-empty" role="status">
        {filtersActive ? t('noMatches') : t('emptyReports')}
      </p>
    {:else}
      {#if canDecide && visibleReports.length > 1}
        <div class="aq-select-row" data-approve-reports>
          {#if !reportsConfirmOpen}
            <button
              type="button"
              class="aq-secondary"
              disabled={visibleReports.length > APPROVE_ALL_LIMIT}
              onclick={async () => {
                reportsConfirmOpen = true;
                await tick();
                document.getElementById(`approval-reports-confirm-${componentId}`)?.focus();
              }}
              data-approve-reports-visible
              >{t(queue.query.week ? 'approveReportsWeek' : 'approveReportsVisible', {
                count: visibleReports.length,
              })}</button
            >
            {#if visibleReports.length > APPROVE_ALL_LIMIT}
              <small class="aq-muted"
                >{t('visibleTooMany', {
                  count: visibleReports.length,
                  limit: APPROVE_ALL_LIMIT,
                })}</small
              >
            {/if}
          {:else}
            <form
              class="aq-confirm"
              id={`approval-reports-confirm-${componentId}`}
              tabindex="-1"
              method="POST"
              action="?/approveReportBatch"
              use:enhance={decide('reports-all', reportsCountText, 'reports')}
              use:escapeCloses={() => (reportsConfirmOpen = false)}
            >
              <strong class="aq-confirm-title">{t('approveReportsTitle')}</strong>
              <p>{t('confirmIntro')}</p>
              <ul>
                {#each visibleReports as row (value(row, 'id'))}
                  <li>
                    {value(row, 'type') === 'daily' ? t('daily') : t('technical')} · {workerName(
                      row,
                    )} · {dayLabel(value(row, 'date'))} · {projectName(row)}
                  </li>
                {/each}
              </ul>
              {#each reportTokens as item (item)}
                <input type="hidden" name="item" value={item} />
              {/each}
              <div class="aq-sendback-actions">
                <button type="submit" class="aq-primary" disabled={busyKey !== null}
                  >{busyKey === 'reports-all'
                    ? t('approving')
                    : t('approveReportsButton', { count: visibleReports.length })}</button
                >
                <button
                  type="button"
                  class="aq-secondary"
                  onclick={() => (reportsConfirmOpen = false)}>{t('cancel')}</button
                >
              </div>
            </form>
          {/if}
        </div>
      {/if}
      <ul class="aq-groups" id={`approval-records-${componentId}`} tabindex="-1" aria-live="polite">
        {#each visibleReports as row (value(row, 'id'))}
          {@const reportSummary = `${value(row, 'type') === 'daily' ? t('daily') : t('technical')} · ${workerName(row)} · ${dayLabel(value(row, 'date'))}`}
          {@const reportOpen = expanded[`report:${value(row, 'id')}`] ?? false}
          {@const detail = reportDetail(row)}
          <li class="aq-group aq-report" data-approval-row={value(row, 'id')}>
            <div class="aq-group-head">
              <button
                type="button"
                class="aq-group-toggle"
                aria-expanded={reportOpen}
                aria-controls={`aq-report-${componentId}-${value(row, 'id')}`}
                data-report-read
                onclick={() =>
                  (expanded = { ...expanded, [`report:${value(row, 'id')}`]: !reportOpen })}
              >
                <strong class="aq-group-title">{reportSummary}</strong>
                <span class="aq-group-facts"
                  >{value(row, 'report_title') || t('untitled')} · {projectName(row)}</span
                >
                <span class="aq-group-more">{reportOpen ? t('hideReport') : t('readReport')}</span>
              </button>
              <div class="aq-group-action">
                {#if !canDecide}
                  <span class="aq-muted">{t('readOnly')}</span>
                {:else}
                  <form
                    method="POST"
                    action="?/reviewReport"
                    use:enhance={decide(`report:${value(row, 'id')}`, reportSummary, 'report')}
                  >
                    <input type="hidden" name="type" value={value(row, 'type')} />
                    <input type="hidden" name="id" value={value(row, 'id')} />
                    <input type="hidden" name="decision" value="approved" />
                    <button type="submit" class="aq-primary" disabled={busyKey !== null}
                      >{t('approveReport')}</button
                    >
                  </form>
                  <button
                    type="button"
                    class="aq-secondary"
                    aria-expanded={sendBackFor === value(row, 'id')}
                    onclick={() =>
                      (sendBackFor = sendBackFor === value(row, 'id') ? null : value(row, 'id'))}
                    >{t('sendBack')}</button
                  >
                {/if}
              </div>
            </div>
            {#if reportOpen}
              <div class="aq-report-detail" id={`aq-report-${componentId}-${value(row, 'id')}`}>
                {#if detail.length}
                  <dl>
                    {#each detail as [label, text] (label)}
                      <div>
                        <dt>{label}</dt>
                        <dd>{text}</dd>
                      </div>
                    {/each}
                  </dl>
                {:else}
                  <p class="aq-muted">{t('reportEmpty')}</p>
                {/if}
                <a class="aq-link" href={recordHref(row)}>{t('fullReport')}</a>
              </div>
            {/if}
            {#if sendBackFor === value(row, 'id')}
              <form
                class="aq-sendback"
                method="POST"
                action="?/reviewReport"
                use:formValidation
                use:enhance={decide(`back:${value(row, 'id')}`, reportSummary, 'sentBack')}
              >
                <input type="hidden" name="type" value={value(row, 'type')} />
                <input type="hidden" name="id" value={value(row, 'id')} />
                <input type="hidden" name="decision" value="needs_changes" />
                <SendBackReasonField
                  {locale}
                  autofocus
                  value={String(failedApprovalValues.id ?? '') === value(row, 'id')
                    ? String(failedApprovalValues.reason ?? '')
                    : ''}
                />
                <div class="aq-sendback-actions">
                  <button type="submit" class="aq-primary" disabled={busyKey !== null}
                    >{t('sendBackSubmit')}</button
                  >
                  <button type="button" class="aq-secondary" onclick={() => (sendBackFor = null)}
                    >{t('cancel')}</button
                  >
                </div>
              </form>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    {#if shownCount < totalCount}
      <p class="aq-more-row">
        <a
          class="aq-secondary aq-show-more"
          href={queueHref({ show: shownCount + PENDING_PAGE_SIZE, view: null })}
          data-sveltekit-noscroll
          data-sveltekit-keepfocus
          data-approval-show-more>{t('showMore')}</a
        >
        <span class="aq-muted"
          >{activeTab === 'reports'
            ? t(totalCount === 1 ? 'showingReportOne' : 'showingReports', {
                shown: shownCount,
                count: totalCount,
              })
            : t(totalCount === 1 ? 'showingWeekOne' : 'showingWeeks', {
                shown: shownCount,
                count: totalCount,
              })}</span
        >
      </p>
    {/if}

    {#if activeTab !== 'reports' && (queue.ownEntries?.count ?? 0) > 0}
      {@const own = queue.ownEntries!}
      <details class="aq-more" data-approval-own>
        <summary
          >{t(queue.ownApprover ? 'ownEntriesBy' : 'ownEntries', {
            name: queue.ownApprover ?? '',
            summary:
              activeTab === 'time'
                ? `${countLabel('time', own.count)} · ${hoursText(own.minutes)}`
                : countLabel('expense', own.count),
          })}</summary
        >
        <ul class="aq-plain">
          {#each ownRows as row (value(row, 'id'))}
            <li><a href={recordHref(row)}>{rowSummary(row)}</a></li>
          {/each}
        </ul>
        {#if ownRows.length < own.count}
          <p class="aq-muted">{t('showing', { shown: ownRows.length, count: own.count })}</p>
        {/if}
      </details>
    {/if}

    {#if queue.waiting.count > 0}
      <details class="aq-more">
        <summary>{t('waiting', { count: queue.waiting.count })}</summary>
        <ul class="aq-plain">
          {#each waitingRows as row (value(row, 'id'))}
            <li>
              <a href={recordHref(row)}>{rowSummary(row)}</a>
              <StatusBadge
                variant={statusVariant(row.approval_state)}
                text={controlledValue('status', row.approval_state) || value(row, 'approval_state')}
              />
              {#if value(row, 'review_reason')}
                <small>{t('note')}: {value(row, 'review_reason')}</small>
              {/if}
            </li>
          {/each}
        </ul>
        {#if waitingRows.length < queue.waiting.count}
          <p class="aq-muted">
            {t('showing', { shown: waitingRows.length, count: queue.waiting.count })}
          </p>
        {/if}
      </details>
    {/if}

    <!-- Approved, not invoiced: a separate list, loaded only on request. -->
    <!-- Reports are never invoiced: the reports tab has no such link. -->
    {#if !approvedView && activeTab !== 'reports'}
      <p class="aq-more-row">
        <a
          class="aq-link"
          href={queueHref({ view: 'approved', show: null })}
          data-sveltekit-noscroll
          data-approved-open>{t('approvedOpen')}</a
        >
      </p>
    {:else if approvedView}
      <section
        class="aq-more aq-approved"
        data-approved-list
        aria-labelledby={`aq-approved-${componentId}`}
      >
        <div class="aq-approved-head">
          <strong id={`aq-approved-${componentId}`}
            >{t('alreadyApproved', { count: queue.approved?.count ?? 0 })}</strong
          >
          <a class="aq-link" href={queueHref({ view: null, show: null })} data-sveltekit-noscroll
            >{t('approvedClose')}</a
          >
        </div>
        <p class="aq-muted">{t('alreadyApprovedHelp')}</p>
        {#if approvedRows.length === 0}
          <p class="aq-muted">{t('approvedEmpty')}</p>
        {:else}
          <ul class="aq-plain">
            {#each approvedRows as row (value(row, 'id'))}
              <li>
                <a href={recordHref(row)}>{rowSummary(row)} · {projectName(row)}</a>
                {#if canDecide && (value(row, 'review_stage') === 'correction' || ownerOverrideAllowed)}
                  <a class="aq-link" href={correctionHref(row)}>{t('correct')}</a>
                {/if}
              </li>
            {/each}
          </ul>
          {#if approvedRows.length < (queue.approved?.count ?? 0)}
            <p class="aq-more-row">
              <a
                class="aq-secondary aq-show-more"
                href={queueHref({ show: approvedRows.length + queue.pageSize })}
                data-sveltekit-noscroll
                data-sveltekit-keepfocus>{t('showMore')}</a
              >
              <span class="aq-muted"
                >{t('showing', {
                  shown: approvedRows.length,
                  count: queue.approved?.count ?? 0,
                })}</span
              >
            </p>
          {/if}
        {/if}
      </section>
    {/if}
  </div>

  {#if milestones.length > 0}
    <details class="aq-more" open={queueEmpty}>
      <summary>{t('milestones', { count: milestones.length })}</summary>
      <ul class="aq-groups">
        {#each milestones as milestone (value(milestone, 'id'))}
          <li class="aq-group" data-approval-milestone={value(milestone, 'id')}>
            <div class="aq-group-head">
              <a
                class="aq-group-toggle"
                href={`${base}/app/projects/${encodeURIComponent(value(milestone, 'project_id'))}`}
              >
                <strong class="aq-group-title"
                  >{value(milestone, 'project_number')} · {value(milestone, 'name')}</strong
                >
                <span class="aq-group-facts">{value(milestone, 'due_on') || t('noDueDate')}</span>
              </a>
              <div class="aq-group-action">
                {#if !canDecide}
                  <span class="aq-muted">{t('readOnly')}</span>
                {:else}
                  <form
                    method="POST"
                    action="?/reviewMilestone"
                    use:enhance={decide(
                      `milestone:${value(milestone, 'id')}`,
                      value(milestone, 'name'),
                      'approved',
                    )}
                  >
                    <input type="hidden" name="id" value={value(milestone, 'id')} />
                    <input type="hidden" name="decision" value="approved" />
                    <button type="submit" class="aq-primary" disabled={busyKey !== null}
                      >{t('approve')}</button
                    >
                  </form>
                  <button
                    type="button"
                    class="aq-secondary"
                    aria-expanded={sendBackFor === value(milestone, 'id')}
                    onclick={() =>
                      (sendBackFor =
                        sendBackFor === value(milestone, 'id') ? null : value(milestone, 'id'))}
                    >{t('rejectMilestone')}</button
                  >
                {/if}
              </div>
            </div>
            {#if sendBackFor === value(milestone, 'id')}
              <form
                class="aq-sendback"
                method="POST"
                action="?/reviewMilestone"
                use:formValidation
                use:enhance={decide(
                  `back:${value(milestone, 'id')}`,
                  value(milestone, 'name'),
                  'sentBack',
                )}
              >
                <input type="hidden" name="id" value={value(milestone, 'id')} />
                <input type="hidden" name="decision" value="rejected" />
                <label>
                  <span>{t('rejectReason')}</span>
                  <input name="reason" autocomplete="off" />
                </label>
                <div class="aq-sendback-actions">
                  <button type="submit" class="aq-primary" disabled={busyKey !== null}
                    >{t('rejectMilestone')}</button
                  >
                  <button type="button" class="aq-secondary" onclick={() => (sendBackFor = null)}
                    >{t('cancel')}</button
                  >
                </div>
              </form>
            {/if}
          </li>
        {/each}
      </ul>
    </details>
  {/if}

  {#if canSeeFinanceReview && financeReviewVisible && financeRows.length > 0}
    <details class="aq-more" id="finance-review" open={queueEmpty}>
      <summary>{t('financeReview', { count: financeRows.length })}</summary>
      <p class="aq-muted">
        {ownerApprovalIncludesFinance ? t('financeOwnerHelp') : t('financeHelp')}
      </p>
      <ul class="aq-groups">
        {#each financeRows as row (value(row, 'id'))}
          <li class="aq-group" data-finance-review-row={value(row, 'id')}>
            <div class="aq-group-head">
              <a class="aq-group-toggle" href={recordHref(row)}>
                <strong class="aq-group-title">{itemSummary(toItem(row))}</strong>
                <span class="aq-group-facts">{projectName(row)}</span>
              </a>
              <div class="aq-group-action">
                {#if rowType(row) === 'expense' && value(row, 'commercial_classification_state') !== 'classified'}
                  {#if value(row, 'policy_missing') === '1'}
                    <!-- Item 17: no default policy is created; say what is missing and link
                         to the policy form prefilled for this person and expense. -->
                    <span
                      class="aq-finance-note aq-finance-note--warn"
                      role="note"
                      data-expense-policy-missing
                    >
                      {t('policyMissing', { person: workerName(row) })}
                      <a class="aq-link" href={personPolicyHref(row)}
                        >{t('setUpPolicy', { person: workerName(row) })}</a
                      >
                    </span>
                  {:else}
                    <span class="aq-finance-note" data-finance-classification-required>
                      {t('classifyFirst')}
                      <a class="aq-link" href={expenseClassificationHref(row)}>{t('classify')}</a>
                    </span>
                  {/if}
                {:else if isAuditor}
                  <span class="aq-muted">{t('readOnly')}</span>
                {:else}
                  <form
                    method="POST"
                    action="?/financeApprove"
                    class="aq-finance-form"
                    use:formValidation
                    use:enhance={decide(
                      `finance:${value(row, 'id')}`,
                      itemSummary(toItem(row)),
                      'approved',
                    )}
                  >
                    <input type="hidden" name="type" value={rowType(row)} />
                    <input type="hidden" name="id" value={value(row, 'id')} />
                    {#if rowType(row) === 'time'}
                      <label>
                        <span>{t('treatment')}</span>
                        <select name="billable" value={failedFinanceBillable(row)} required>
                          <option value="" disabled>{t('chooseOption')}</option>
                          <option value="yes">{t('billable')}</option>
                          <option value="no">{t('nonBillable')}</option>
                        </select>
                      </label>
                    {/if}
                    <button type="submit" class="aq-primary" disabled={busyKey !== null}
                      >{t('recordFinance')}</button
                    >
                  </form>
                {/if}
              </div>
            </div>
          </li>
        {/each}
      </ul>
    </details>
  {/if}

  {#if canDecide && activeTab !== 'reports' && selectedGroups.length > 0}
    <div class="aq-bulk" role="region" aria-label={t('approveSelected')}>
      {#if confirmOpen}
        <form
          class="aq-confirm"
          id={`approval-confirm-${componentId}`}
          tabindex="-1"
          method="POST"
          action="?/approveBatch"
          use:enhance={decide('bulk', bulkSummary(selectedGroups), 'approved')}
        >
          <strong class="aq-confirm-title">{t('confirmTitle')}</strong>
          <p>{t('confirmIntro')}</p>
          <ul>
            {#each selectedGroups as group (group.key)}
              <li>{groupTitle(group)} · {groupFacts(group, group.actionable)}</li>
            {/each}
          </ul>
          <p class="aq-confirm-total">
            <strong>{t('confirmTotal')}:</strong>
            {selectionTotals()}
          </p>
          {#if ownerApprovalIncludesFinance}
            <p class="aq-muted">{t('confirmOwnerNote')}</p>
          {/if}
          {#each selectedItems as item (item.id)}
            <input type="hidden" name="item" value={token(item)} />
          {/each}
          {#if selectedItems.length > APPROVE_ALL_LIMIT}
            <p class="aq-muted">
              {t('visibleTooMany', { count: selectedItems.length, limit: APPROVE_ALL_LIMIT })}
            </p>
          {/if}
          <div class="aq-sendback-actions">
            <button
              type="submit"
              class="aq-primary"
              disabled={busyKey !== null || selectedItems.length > APPROVE_ALL_LIMIT}
            >
              {busyKey === 'bulk'
                ? t('approving')
                : t('confirmButton', {
                    count: countLabel(
                      activeTab === 'time' ? 'time' : 'expense',
                      selectedItems.length,
                    ),
                  })}
            </button>
            <button type="button" class="aq-secondary" onclick={() => (confirmOpen = false)}
              >{t('cancel')}</button
            >
          </div>
        </form>
      {:else}
        <span class="aq-bulk-text">
          <strong>{t('selected', { count: selectedGroups.length })}</strong>
          · {selectionTotals()}
        </span>
        <div class="aq-sendback-actions">
          <button type="button" class="aq-secondary" onclick={() => (selected = {})}
            >{t('clearSelection')}</button
          >
          <button type="button" class="aq-primary" onclick={openConfirm}
            >{t('approveSelectedCount', { count: selectedGroups.length })}</button
          >
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .aq {
    display: grid;
    gap: 1rem;
    padding-bottom: 6rem;
  }
  .aq-help {
    margin: 0;
    color: var(--ja-steel, #5b6573);
    max-width: 70ch;
  }
  .aq-muted {
    color: var(--ja-steel, #5b6573);
    font-size: 0.875rem;
  }
  .aq-done {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin: 0;
    padding: 0.75rem 1rem;
    border-radius: var(--ja-radius, 10px);
    border: 1px solid #9fd3b0;
    background: #eef9f1;
    color: #14532d;
    font-weight: 600;
  }
  .aq-done[data-tone='info'] {
    border-color: #f1c27d;
    background: #fff7e8;
    color: #6b3d00;
  }
  .aq-done .aq-link {
    margin-left: auto;
    font-weight: 500;
  }

  /* Tabs */
  .approval-tabs {
    display: flex;
    gap: 0.25rem;
    border-bottom: 1px solid var(--ja-line, #d5dbe3);
    overflow-x: auto;
  }
  .approval-tabs button {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 44px;
    padding: 0 1rem;
    border: 0;
    border-bottom: 3px solid transparent;
    background: none;
    color: var(--ja-steel, #5b6573);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }
  .approval-tabs button.active {
    color: var(--ja-ink, #1c2430);
    border-bottom-color: var(--ja-red, #b3261e);
  }
  .approval-tabs strong {
    min-width: 1.6rem;
    padding: 0.1rem 0.45rem;
    border-radius: 999px;
    background: var(--ja-red, #b3261e);
    color: #fff;
    font-size: 0.8125rem;
    text-align: center;
  }
  .approval-tabs strong.zero {
    background: var(--ja-surface, #eef1f4);
    color: var(--ja-steel, #5b6573);
  }
  .approval-tabs button:focus-visible,
  .aq button:focus-visible,
  .aq a:focus-visible,
  .aq input:focus-visible,
  .aq select:focus-visible,
  .aq summary:focus-visible {
    outline: 3px solid var(--ja-focus-ring, #1f6feb);
    outline-offset: 2px;
  }

  .aq-panel {
    display: grid;
    gap: 0.75rem;
  }
  .aq-filters select,
  .aq-filters input[type='search'],
  .aq-sendback input,
  .aq-finance-form select {
    width: 100%;
    min-height: 44px;
    padding: 0 0.75rem;
    border: 1px solid var(--ja-control-border, #b8c0cc);
    border-radius: var(--ja-control-radius, 8px);
    background: var(--ja-white, #fff);
    font: inherit;
  }
  .aq-filters {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.75rem;
  }
  .aq-filters label {
    display: grid;
    gap: 0.25rem;
    flex: 1 1 11rem;
    max-width: 18rem;
    font-size: 0.875rem;
    font-weight: 600;
  }
  .aq-filters .aq-search {
    flex: 2 1 16rem;
    max-width: 24rem;
  }
  .aq-filter-fields {
    display: contents;
  }
  .aq-filter-toggle {
    display: none;
  }
  .aq-filter-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .aq-scope {
    margin: 0;
    color: var(--ja-steel, #5b6573);
    font-size: 0.875rem;
  }
  .aq-more-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    margin: 0;
  }
  .aq-show-more {
    display: inline-flex;
    align-items: center;
    text-decoration: none;
  }
  .aq-approved-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .aq-select-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .aq-select-row > .aq-confirm {
    flex: 1 1 100%;
    min-width: 0;
  }
  .aq-empty {
    margin: 0;
    padding: 1.5rem 1rem;
    border: 1px dashed var(--ja-line, #d5dbe3);
    border-radius: var(--ja-radius, 10px);
    color: var(--ja-steel, #5b6573);
    text-align: center;
  }
  .aq-select-all {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 44px;
    font-weight: 600;
  }
  .aq-select-all input,
  .aq-check {
    width: 1.5rem;
    height: 1.5rem;
    margin: 0;
    flex: none;
    cursor: pointer;
  }
  /* T36: the week checkbox gets a 44 px touch area (WCAG 2.5.5) without growing the box itself. */
  .aq-check-hit {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    min-width: 44px;
    min-height: 44px;
    margin: -0.5rem -0.25rem -0.5rem -0.6rem;
    cursor: pointer;
  }

  /* Groups */
  .aq-groups,
  .aq-days,
  .aq-plain {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.75rem;
  }
  .aq-group {
    border: 1px solid var(--ja-line, #d5dbe3);
    border-radius: var(--ja-radius, 10px);
    background: var(--ja-white, #fff);
  }
  .aq-group.is-selected {
    border-color: var(--ja-ink, #1c2430);
    box-shadow: 0 0 0 1px var(--ja-ink, #1c2430);
  }
  .aq-group-head {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem 1rem;
  }
  .aq .aq-group-toggle.aq-group-toggle {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 44px;
    width: auto;
    display: grid;
    justify-items: start;
    justify-content: start;
    align-content: center;
    gap: 0.15rem;
    margin: 0;
    padding: 0.25rem 0;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: 400;
    text-align: left;
    text-decoration: none;
    cursor: pointer;
    transform: none;
  }
  .aq-group-title {
    font-size: 1rem;
    overflow-wrap: anywhere;
  }
  .aq-group-facts {
    color: var(--ja-steel, #5b6573);
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }
  .aq-group-more {
    color: var(--ja-teal, #0b6b78);
    font-size: 0.875rem;
    font-weight: 600;
    text-decoration: underline;
  }
  .aq-group-action {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
    flex: none;
  }
  .aq-group-action form {
    margin: 0;
  }
  .aq-primary,
  .aq-secondary {
    min-height: 44px;
    padding: 0 1rem;
    border-radius: var(--ja-control-radius, 8px);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }
  .aq-primary {
    border: 1px solid var(--ja-red, #b3261e);
    background: var(--ja-red, #b3261e);
    color: #fff;
  }
  .aq-secondary {
    border: 1px solid var(--ja-control-border, #b8c0cc);
    background: var(--ja-white, #fff);
    color: var(--ja-ink, #1c2430);
  }
  .aq-primary:disabled,
  .aq-secondary:disabled {
    opacity: 0.6;
    cursor: progress;
  }
  .aq-link {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 0.25rem;
    border: 0;
    background: none;
    color: var(--ja-teal, #0b6b78);
    font: inherit;
    font-weight: 600;
    text-decoration: underline;
    cursor: pointer;
  }
  .aq-danger-link {
    min-height: 44px;
    margin-left: auto;
    border: 0;
    background: none;
    color: var(--ja-danger, #c62828);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }

  /* Days inside a group */
  .aq-days {
    gap: 0;
    border-top: 1px solid var(--ja-line, #eef1f4);
  }
  .aq-day {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.25rem 0.75rem;
    align-items: center;
    padding: 0.6rem 1rem;
    border-top: 1px solid var(--ja-line, #eef1f4);
  }
  .aq-day:first-child {
    border-top: 0;
  }
  .aq-day-main {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.75rem;
    min-width: 0;
  }
  .aq-day-date {
    font-weight: 600;
    min-width: 7.5rem;
  }
  .aq-day-amount {
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    min-width: 4rem;
  }
  .aq-day-detail {
    color: var(--ja-steel, #5b6573);
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }
  .aq-entered-by {
    display: inline-block;
    padding: 0.05rem 0.45rem;
    border-radius: 999px;
    background: #eaf1f5;
    color: #164c68;
    font-size: 0.85em;
    font-weight: 600;
  }
  .aq-day-flag {
    display: block;
    padding: 0.35rem 0.55rem;
    border-left: 3px solid #b26a00;
    background: #fff6e3;
    color: #5c3b00;
    font-size: 0.9em;
  }
  .aq-resubmitted {
    flex-basis: 100%;
    display: grid;
    gap: 0.15rem;
    padding: 0.4rem 0.6rem;
    border-inline-start: 3px solid #b54708;
    border-radius: 0.25rem;
    background: #fff7ed;
    color: var(--ja-ink, #1c2430);
  }
  .aq-resubmitted strong {
    color: #93370d;
  }
  .aq-summary {
    display: block;
    color: var(--ja-ink, #1c2430);
  }
  .aq-day-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .aq-receipt a {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 44px;
    color: var(--ja-teal, #0b6b78);
    font-weight: 600;
  }
  .aq-receipt img {
    width: 56px;
    height: 56px;
    object-fit: cover;
    border-radius: 6px;
    border: 1px solid var(--ja-line, #d5dbe3);
  }
  .aq-sendback {
    grid-column: 1 / -1;
    display: grid;
    gap: 0.5rem;
    margin: 0.25rem 0 0.5rem;
    padding: 0.75rem;
    border-radius: var(--ja-radius, 10px);
    background: var(--ja-surface, #f6f8fa);
  }
  .aq-report .aq-sendback {
    margin: 0 1rem 1rem;
  }
  .aq-sendback label {
    display: grid;
    gap: 0.25rem;
    font-weight: 600;
  }
  .aq-sendback-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .aq-confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .aq-confirm p {
    margin: 0;
    flex-basis: 100%;
    text-align: right;
    font-size: 0.9rem;
  }
  .aq-reject-confirm {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin-left: auto;
    color: var(--ja-danger, #c62828);
    font-size: 0.9rem;
  }
  .aq-danger {
    min-height: 44px;
    padding: 0 1rem;
    border: 1px solid var(--ja-danger, #c62828);
    border-radius: 999px;
    background: var(--ja-danger, #c62828);
    color: #fff;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .aq-estimate {
    color: var(--ja-steel, #5b6573);
    font-size: 0.85rem;
    font-variant-numeric: tabular-nums;
  }

  /* Secondary lists */
  .aq-more {
    border: 1px solid var(--ja-line, #d5dbe3);
    border-radius: var(--ja-radius, 10px);
    padding: 0 1rem;
    background: var(--ja-white, #fff);
  }
  .aq-more > summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    font-weight: 600;
    cursor: pointer;
  }
  .aq-more[open] {
    padding-bottom: 1rem;
  }
  .aq-more .aq-groups {
    margin-top: 0.5rem;
  }
  .aq-plain li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.75rem;
  }
  .aq-plain li small {
    flex-basis: 100%;
    color: var(--ja-steel, #5b6573);
  }
  .aq-plain a {
    color: var(--ja-ink, #1c2430);
  }
  .aq-finance-note {
    font-size: 0.9rem;
  }
  .aq-finance-note--warn {
    display: block;
    padding: 0.4rem 0.6rem;
    border-left: 3px solid #b54708;
    background: #fff7ed;
    border-radius: 6px;
  }
  .aq-finance-form {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.5rem;
  }
  .aq-finance-form label {
    display: grid;
    gap: 0.25rem;
    font-size: 0.875rem;
    font-weight: 600;
  }

  .aq-report-detail {
    display: grid;
    gap: 0.5rem;
    padding: 0.25rem 1rem 1rem;
  }
  .aq-report-detail dl {
    display: grid;
    gap: 0.5rem;
    margin: 0;
  }
  .aq-report-detail dl div {
    display: grid;
    grid-template-columns: minmax(7rem, 10rem) minmax(0, 1fr);
    gap: 0.75rem;
  }
  .aq-report-detail dt {
    font-weight: 650;
    color: var(--ja-text-secondary, #57574f);
  }
  .aq-report-detail dd {
    margin: 0;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  @media (max-width: 620px) {
    .aq-report-detail dl div {
      grid-template-columns: 1fr;
      gap: 0.1rem;
    }
  }

  /* Approve all hours and expenses */
  .aq-all-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1rem;
    margin-bottom: 1rem;
  }
  .aq-all-button {
    min-height: 48px;
    font-size: 1rem;
  }
  .aq-all-confirm {
    margin-bottom: 1.25rem;
    padding: 1rem 1.25rem;
    border: 2px solid var(--ja-red, #b3261e);
    border-radius: var(--ja-radius, 10px);
    background: var(--ja-white, #fff);
  }
  .aq-all-table-wrap {
    max-height: 50vh;
    overflow: auto;
  }
  .aq-all-table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  .aq-all-table th,
  .aq-all-table td {
    padding: 0.5rem 0.5rem;
    border-bottom: 1px solid var(--ja-border-subdued, #e5e5e0);
    text-align: left;
    vertical-align: top;
  }
  .aq-all-table thead th {
    font-size: 0.8125rem;
    color: var(--ja-text-secondary, #57574f);
  }
  .aq-all-table tfoot th,
  .aq-all-table tfoot td {
    border-bottom: 0;
    border-top: 2px solid var(--ja-ink, #1c2430);
  }
  .aq-all-table small {
    display: block;
    color: var(--ja-text-secondary, #57574f);
    font-weight: 400;
    font-size: 0.8125rem;
  }
  .aq-all-table .aq-num {
    text-align: right;
    white-space: nowrap;
  }
  @media (max-width: 620px) {
    .aq-all-confirm {
      padding: 0.85rem;
    }
    /* Keep the decision above the fixed phone navigation while the summary is on screen. */
    .aq-all-confirm .aq-sendback-actions {
      position: sticky;
      bottom: calc(4.2rem + 0.5rem + env(safe-area-inset-bottom, 0px));
      z-index: 2;
      padding: 0.5rem 0;
      background: var(--ja-white, #fff);
    }
    .aq-all-button,
    .aq-all-confirm .aq-sendback-actions button {
      flex: 1 1 100%;
      width: 100%;
    }
    .aq-all-table th,
    .aq-all-table td {
      padding: 0.45rem 0.25rem;
    }
  }

  /* Sticky bulk bar and in-page confirmation */
  .aq-bulk {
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
  .aq-confirm {
    display: grid;
    gap: 0.5rem;
    width: 100%;
  }
  .aq-confirm:focus {
    outline: none;
  }
  .aq-confirm-title {
    font-size: 1.1rem;
  }
  .aq-confirm p,
  .aq-confirm ul {
    margin: 0;
  }
  .aq-confirm ul {
    max-height: 30vh;
    overflow: auto;
    padding-left: 1.25rem;
  }

  @media (max-width: 760px) {
    .aq-filter-toggle {
      display: inline-flex;
      align-items: center;
    }
    .aq-filter-fields {
      display: none;
      width: 100%;
    }
    .aq-filter-fields.is-open {
      display: grid;
      gap: 0.75rem;
    }
    .aq-filters label,
    .aq-filters .aq-search {
      max-width: none;
    }
    .aq-group-head {
      flex-wrap: wrap;
      padding: 0.75rem;
    }
    .aq .aq-group-toggle.aq-group-toggle {
      flex: 1 1 0;
    }
    .aq-group-action {
      flex-basis: 100%;
      justify-content: stretch;
    }
    .aq-group-action form,
    .aq-group-action .aq-primary {
      flex: 1 1 auto;
      width: 100%;
    }
    .aq-group-action .aq-secondary {
      flex: 1 1 auto;
    }
    .aq-day {
      grid-template-columns: 1fr;
      padding: 0.6rem 0.75rem;
    }
    .aq-day-date {
      min-width: 0;
    }
    .aq-bulk {
      bottom: calc(0.5rem + env(safe-area-inset-bottom, 0px));
    }
    .aq-bulk .aq-sendback-actions {
      width: 100%;
    }
    .aq-bulk .aq-sendback-actions button {
      flex: 1 1 auto;
    }
  }

  /* The phone bottom navigation is fixed at 4.2rem (responsive.css); keep the bar above it. */
  @media (max-width: 620px) {
    .aq {
      padding-bottom: 10rem;
    }
    .aq-bulk {
      bottom: calc(4.2rem + 0.5rem + env(safe-area-inset-bottom, 0px));
      max-height: calc(100vh - 9rem);
      overflow: auto;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .aq * {
      scroll-behavior: auto;
    }
  }
  .aq-sides {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-variant-numeric: tabular-nums;
  }
  .aq-covered {
    font-weight: 600;
  }
  .aq-rate,
  .aq-cover {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.5rem;
  }
  .aq-rate label {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }
  .aq-rate input {
    min-width: 7rem;
    min-height: 2.5rem;
  }
</style>
