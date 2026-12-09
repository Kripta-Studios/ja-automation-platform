<script module lang="ts">
  import { intervalCopy, periodRange } from '$lib/portal/interval-copy';
  export type AdvancedScope = {
    projectId: string;
    billingRuleId: string;
    periodStart: string;
    periodEnd: string;
  };
</script>

<script lang="ts">
  import QuickInvoiceCurrency from './QuickInvoiceCurrency.svelte';
  import MetricExplanation from '$lib/portal/ui/MetricExplanation.svelte';
  import { SvelteDate, SvelteMap } from 'svelte/reactivity';
  /**
   * One screen to create an invoice: project → dates → amount → Create invoice.
   * The amount is the canonical draft engine's dry run (server); this component never
   * calculates money, it only formats the minor units it receives.
   */
  import { onDestroy, onMount, tick } from 'svelte';
  import { base } from '$app/paths';
  import { extrasText, type AssignmentExtrasCopyKey } from '$lib/portal/assignment-extras-copy';
  import { expenseInvoiceSummary, expenseInvoiceText, type ExpenseInvoiceCopyKey } from '$lib/portal/expense-invoice-copy';
  import { invoiceLineGroupingText, type InvoiceLineGroupingCopyKey } from '$lib/portal/invoice-line-grouping-copy';
  import { invoiceActionsText } from '$lib/portal/invoice-actions-copy';
  import type { PortalData } from '$lib/portal/portal-data';
  import { invoiceExtraDaysText, type InvoiceExtraDaysCopyKey } from '$lib/portal/invoice-extra-days-copy';
  import QuickInvoiceEmailPair from './QuickInvoiceEmailPair.svelte';
  import QuickInvoiceBillTo, {
    type BillToOptions,
    type OfficeChoice,
    type RecipientChoice,
  } from './QuickInvoiceBillTo.svelte';
  import { goto, invalidateAll } from '$app/navigation';
  import {
    lastCompletePeriodForCadence,
    periodForCadence,
    type BillingCadence,
  } from '@ja/billing-engine';
  import type { PortalLocale } from '../../portal-i18n';
  import { journeyMoney } from '../project-invoice-journey';
  import { moneyText } from '../money-copy';
  import { extraItemDisplayName } from '../client-worker-terms-copy';
  import { translateControlledValue } from '$lib/i18n/controlled-values';
  import { clockHoursFromMinutes } from '../minute-hours';
  import { billingReadinessMessageKey, billingReadinessReviewPath } from '../billing-readiness';
  import {
    quickInvoiceFormat,
    quickInvoiceText,
    quickInvoiceWarningText,
    type QuickInvoiceCopyKey,
  } from '../billing-quick-invoice-copy';
  import InvoiceAssignmentExtrasEditor from './InvoiceAssignmentExtrasEditor.svelte';
  import InvoiceHourActions from './InvoiceHourActions.svelte';
  import InvoiceRepeatCharge from './InvoiceRepeatCharge.svelte';
  import type { QuickInvoicePreview } from '../../server/billing-quick-invoice';
  import InvoiceWorkerRates from './InvoiceWorkerRates.svelte';
  import InvoiceLineEditor, { type InvoiceLineEditorResult } from './InvoiceLineEditor.svelte';
  import type { InvoiceLineEdit, InvoiceLineEditable } from '$lib/portal/invoice-line-edits';
  import { invoiceLineEditFormat, type InvoiceLineEditCopyKey } from '$lib/portal/invoice-line-edit-copy';
  import InvoiceFxPanel from './InvoiceFxPanel.svelte';
  import { convertLineEditRates, type FxApplied, type FxOverride, type FxRow } from '$lib/portal/invoice-fx';
  import { invoiceFxFormat } from '$lib/portal/invoice-fx-copy';
  import ProjectInvoiceExtraPicker from './ProjectInvoiceExtraPicker.svelte';
  import QuickInvoiceAttention, {
    type AttentionClient,
    type AttentionItem,
    type ExpenseRow,
    type RepeatCharge,
    type RunResult,
  } from './QuickInvoiceAttention.svelte';

  type Stream = {
    id: string;
    streamType: string;
    cadence: string;
    effectiveFrom: string;
    effectiveTo: string | null;
    anchorDate: string | null;
    monthlyCutoffDay: number | null;
    includeExpenses: boolean;
    currency: string;
    taxProfileName: string | null;
    groupingMode?: string | null;
    nextStart?: string | null;
    nextEnd?: string | null;
  };
  type Project = {
    id: string;
    number: string;
    name: string;
    status: string;
    client: string;
    currency: string;
    streams: Stream[];
    unbilledMinutes: number;
    unbilledFrom: string | null;
    lastInvoicedThrough: string | null;
    openFrom?: string | null;
    openThrough?: string | null;
    sentFrom?: string | null;
    extrasFrom?: string | null;
  };
  type SplitPart = {
    poKey: string | null;
    purchaseNo: string | null;
    people: Array<{ workerId: string; name: string; minutes: number }>;
    sourceCount: number;
    subtotalMinor: string;
    taxMinor: string;
    totalMinor: string;
  };
  type Split = { parts: SplitPart[]; totalMinor: string; signature: string };
  type Issued = {
    invoiceId: string;
    number: string | null;
    totalMinor: string;
    purchaseNo: string | null;
    /** Expenses on a separate invoice: which of the two invoices this is. */
    label?: string;
  };
  type ExpenseChoice = {
    separate: boolean;
    setting: 'same' | 'separate';
    source: 'project' | 'client' | 'default';
    streams: string;
    openCount: number;
    hasProjectExpenses?: boolean;
    changesSetting: boolean;
    changeFrom: string | null;
    blockedFrom: string | null;
    stayOpen: boolean;
  };
  /** Per diem and allowances with a separate expense invoice: which invoice carries them. */
  type ExtrasChoice = {
    placement: 'hours' | 'expenses';
    projectPlacement: 'hours' | 'expenses';
    on: 'setting' | 'hours' | 'expenses';
  };
  type Companion = {
    profit?: Preview['profit'];
    state: 'ready' | 'blocked' | 'empty' | 'existing';
    billingRuleId: string | null;
    periodStart: string;
    periodEnd: string;
    currency: string;
    subtotalMinor: string;
    taxMinor: string;
    totalMinor: string;
    sourceCount: number;
  hourTypeRows?: HourTypeRow[];
  defaultLineGrouping?: 'worker' | 'detailed' | 'hour_type';
    groups: Group[];
    warnings: Warning[];
    provisionalNumber: string | null;
    existingInvoice: { id: string; state: string; number: string | null } | null;
  };
  /** One line per hour type (preview.hourTypeRows) plus the per-line edit fields. */
  type HourTypeRow = {
    label: string;
    hoursLabel?: string;
    quantity: number;
    unit: string;
    rate: string;
    amount: string;
  } & Partial<InvoiceLineEditable>;
  type Warning = {
    code: string;
    severity: 'blocker' | 'excluded' | 'issue' | 'info';
    count: number;
    minutes: number;
    fix: string | null;
    message?: string;
  };
  type Group = {
    kind: 'labor' | 'expense' | 'fee';
    label: string;
    detail: string;
    minutes: number;
    unitPriceMinor: string | null;
    amountMinor: string;
    count: number;
    workerId?: string;
    category?: string;
    unit?: string;
    workedMinutes?: number;
    overrideRate?: boolean;
    overrideHours?: boolean;
    /** Assignment extras (fee line): per diem or safety allowance, in days or months. */
    extraKind?: 'per_diem' | 'allowance';
    /** Named item of the line (R1): kind and own name ('other'). */
    extraItemKind?: string;
    extraItemName?: string | null;
    extraBasis?: 'day' | 'month';
    units?: number;
    /** Days (YYYY-MM-DD) or months (YYYY-MM) the extras line charges. */
    unitList?: string[];
    notBilledYet?: boolean;
  } & Partial<InvoiceLineEditable>;
  type ComponentPart = { available: boolean; included: boolean };
  type PersonComponents = {
    workerId: string;
    name: string;
    hours: ComponentPart;
    overtime: ComponentPart;
    perDiem: ComponentPart;
    allowance: ComponentPart;
    expenses: ComponentPart;
  };
  type ComponentKey = 'hours' | 'overtime' | 'perDiem' | 'allowance' | 'expenses';
  /** "Change for this invoice only" (sent with every preview/create/issue; never money math). */
  type PersonOverride = {
    workerId: string;
    category: string | null;
    rate?: string;
    rateMinor?: string | null;
    billedHours?: string;
    billedMinutes?: number | null;
  };
  /** R3: days of a named extras item added to or removed from this invoice, with a reason. */
  type ExtraDaysAdjustment = {
    workerId: string;
    itemKind: string;
    itemName?: string;
    addDays: string[];
    removeDays: string[];
    /** Nights of an item counted by quantity (the hotel), instead of days. */
    addNights?: number;
    removeNights?: number;
    reason: string;
  };
  type Overrides = {
    people: PersonOverride[];
    tax: { mode: 'profile'; taxProfileId: string } | { mode: 'exempt' } | null;
    purchaseNo: string | null;
    extras?: ExtraDaysAdjustment[];
    /** Per-line edits (description / hours / rate) keyed by the row's editKey, all layouts. */
    lines?: InvoiceLineEdit[];
    /** This invoice in another currency at one rate (fx-api.md); absent = the project currency. */
    fx?: FxOverride | null;
  };
  type Entry = { ref: { type: 'time'; id: string; version: number }; date: string; minutes: number; state: string; summary: string };
  type Preview = {
    hourRecords?: QuickInvoicePreview['hourRecords'];
    rateSources?: { workerId:string; name:string; date:string; category?:string }[];
    /** R3 "Bill to" options (offices, contacts, default recipients); null before migration 0104. */
    billTo?: BillToOptions | null;
    state: 'ready' | 'blocked' | 'empty' | 'existing';
    stream: Stream | null;
    alternatives: Stream[];
    periodStart: string;
    periodEnd: string;
    mode: 'period' | 'selection';
    currency: string;
    /** Per-invoice conversion in force (currency above = its document currency). */
    fx?: FxApplied | null;
  hourTypeRows?: HourTypeRow[];
  defaultLineGrouping?: 'worker' | 'detailed' | 'hour_type';
    groups: Group[];
    subtotalMinor: string;
    taxMinor: string;
    totalMinor: string;
    taxProfileName: string | null;
    taxes: Array<{ name: string; basisPoints: number }>;
    purchaseNo: string | null;
    dueDate: string | null;
    paymentTermsDays: number | null;
    provisionalNumber: string | null;
    warnings: Warning[];
    existingInvoice: { id: string; state: string; number: string | null } | null;
    suggestedPeriod: { start: string; end: string } | null;
    lateWork?: { minutes: number; from: string; to: string } | null;
    issuerLegalEntityId: string | null;
    openDrafts: Array<{
      id: string;
      state: string;
      periodStart: string;
      periodEnd: string;
      totalMinor: string;
    }>;
    /** R4 "Profit on this invoice" (owner / finance only). */
    profit?: {
      incomeMinor: string;
      costMinor: string;
      profitMinor: string;
      marginBps: string | null;
      estimate: boolean;
      workerExtrasWithHours?: boolean;
      noPay: string[];
      unconverted: Array<{ currency: string; amountMinor: string }>;
      groups: Array<{
        key: string;
        side: 'income' | 'cost';
        kind: string;
        extraKind: string | null;
        name: string | null;
        workerName: string | null;
        unit: string;
        unitMinor: string | null;
        currency: string;
        convertedCurrency: string;
        quantity: string;
        amountMinor: string;
        convertedMinor: string | null;
        state: string;
      }>;
    };
    projected: {
      state: string;
    hourTypeRows?: HourTypeRow[];
  defaultLineGrouping?: 'worker' | 'detailed' | 'hour_type';
    groups: Group[];
      subtotalMinor: string;
      taxMinor: string;
      totalMinor: string;
      includedPendingMinor: string;
      pendingCount: number;
      pendingMinutes: number;
    } | null;
    attention: AttentionItem[];
    expenseRows: ExpenseRow[];
    expenseRowsTotal: number;
    streamCounts?: { time: number; expense: number };
    client: AttentionClient | null;
    capabilities: { canApprove: boolean; canCorrectHours?: boolean; role: string };
    overrides: Overrides | null;
    components?: PersonComponents[];
    taxOptions: Array<{ id: string; name: string; basisPoints: number }>;
    streamTaxProfileId: string | null;
    split?: Split | null;
    expenseChoice?: ExpenseChoice | null;
    companion?: Companion | null;
    combinedProfit?: { profitMinor: string; marginBps: string | null; estimate: boolean };
    extrasChoice?: ExtrasChoice | null;
  };
  type PeriodChoice = { id: string; label: string; start: string; end: string };

  let {
    locale = 'en',
    role = '',
    initialProjectId = '',
    initialPeriodStart = '',
    initialPeriodEnd = '',
    initialBillingRuleId = '',
    initialStreamType = '',
    replacement = false,
    replacesInvoiceId = '',
    initialOfficeId = 'project',
    initialSettings = null,
    initialRecipients = null,
    translate,
    onAdvancedRecords,
    onStreamSettings,
  }: {
    locale?: PortalLocale;
    role?: string;
    initialProjectId?: string;
    initialPeriodStart?: string;
    initialPeriodEnd?: string;
    initialBillingRuleId?: string;
    /** Opened for one kind of work (e.g. Home "approved expenses" → 'expense'). */
    initialStreamType?: string;
    replacement?: boolean;
    /** The voided invoice this one replaces (linked and audited on create/issue). */
    replacesInvoiceId?: string;
    /** R3: office and recipients carried over by "Cancel and make a new one" (plan 04 13.3). */
    initialOfficeId?: string;
    initialSettings?: PortalData['replacementSettings'];
    initialRecipients?: RecipientChoice;
    translate: (value: string) => string;
    onAdvancedRecords?: (scope: AdvancedScope) => void;
    /** Opens the settings of this existing billing stream (not the new-stream wizard). */
    onStreamSettings?: (billingRuleId: string) => void;
  } = $props();

  const t = (key: QuickInvoiceCopyKey) => quickInvoiceText(locale, key);
  let quickRoot: HTMLDivElement;
  let focusHour = $state('');
  let focusRecord = $state<{ type: 'time' | 'expense'; id: string } | null>(null);
  $effect(() => {
    const wanted = focusRecord;
    if (!wanted || !preview || previewLoading || projectId !== initialProjectId) return;
    void tick().then(() => {
      if (focusRecord !== wanted || projectId !== initialProjectId) return;
      const attribute = wanted.type === 'time' ? 'data-quick-hour-record' : 'data-picker-expense';
      const row = quickRoot?.querySelector<HTMLElement>('[' + attribute + '="' + CSS.escape(wanted.id) + '"]');
      if (!row) return;
      for (let parent = row.parentElement; parent && parent !== quickRoot; parent = parent.parentElement) {
        if (parent instanceof HTMLDetailsElement) parent.open = true;
      }
      row.tabIndex = -1;
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'center' });
      focusRecord = null;
    });
  });
  const api = `${base}/app/api/billing/quick-invoice`;

  let projects = $state<Project[]>([]);
  let projectsLoading = $state(true);
  let projectsFailed = $state(false);
  let query = $state('');
  let projectId = $state('');
  let choosingProject = $state(true);
  let choiceId = $state('');
  let periodStart = $state('');
  let periodEnd = $state('');
  let streamOverride = $state('');
  let preview = $state<Preview | null>(null);
  let previewLoading = $state(false);
  let previewFailed = $state(false);
  let creating = $state(false);
  let termsRevision = $state(0);
  let termsSaving = $state(false);
  let createMessage = $state('');
  let requestKey = $state(newKey());
  let issueOpen = $state(false);
  let issuing = $state(false);
  let fixing = $state(false);
  let purchaseNo = $state('');
  let invoiceTitle = $state('');
  /** "Change" next to PO in the summary: a PO for this invoice only. */
  let poEditing = $state(false);
  let poEditDraft = $state('');
  function savePoEdit(): void {
    purchaseNo = poEditDraft.trim();
    poEditing = false;
    schedulePreview(0);
  }
  let issueMessage = $state('');
  let issueFailedInvoice = $state('');
  /** Unclassified expenses left out of this invoice (sent with every request). */
  let excludedExpenses = $state<string[]>([]);
  let includedExpenses = $state<string[]>([]);
  let repeatCharges = $state<RepeatCharge[]>([]);
  let repeatError = $state('');
  /** Split by PO: invoices issued (or drafts saved) in the last action. */
  let doneInvoices = $state<Issued[]>([]);
  let doneCurrency = $state('');
  let doneKind = $state<'issued' | 'drafts' | 'pairDrafts' | 'pairIssued'>('issued');
  /** Expenses on the same or a separate invoice: the project's setting until changed here. */
  let expenseInvoice = $state<'setting' | 'same' | 'separate'>('setting');
  /** Per diem and allowances: null = as the project (or the open drafts) say, else this invoice only. */
  let extrasOn = $state<'hours' | 'expenses' | null>(null);
  const e = (key: ExpenseInvoiceCopyKey, params: Record<string, string | number> = {}) =>
    expenseInvoiceText(locale, key, params);
  /** Time lines one row per worker (default) or one row per day and worker. */
  let chosenLayout = $state<'worker' | 'detailed' | 'hour_type' | null>(null);
  /**
   * The stream's grouping setting is the checkbox default: "detail" and "by_day" print one row
   * per day and worker; any other setting (or none) one row per worker. Applied once per stream,
   * so a change made here stays while only the dates change.
   */
  let groupingDefaultFor = '';
  $effect(() => {
    const stream = preview?.stream;
    if (!stream || stream.id === groupingDefaultFor) return;
    groupingDefaultFor = stream.id;
    const saved = projectId === initialProjectId && stream.id === initialBillingRuleId ? initialSettings?.lineGrouping : null;
    chosenLayout = saved === 'worker' || saved === 'detailed' || saved === 'hour_type' ? saved : null;
  });
  const lg = (key: InvoiceLineGroupingCopyKey) => invoiceLineGroupingText(locale, key);
  /** R3 "Bill to" for this invoice only; reset when the project changes. */
  let officeChoice = $state<OfficeChoice>('project');
  let recipientChoice = $state<RecipientChoice>(null);
  let billToFor = '';
  let billToPrefilled = false;
  $effect(() => {
    if (projectId === billToFor) return;
    billToFor = projectId;
    // The replacement of a cancelled invoice starts with its office and recipients, once.
    const prefill = !billToPrefilled && Boolean(projectId) && projectId === initialProjectId;
    if (prefill) billToPrefilled = true;
    officeChoice = prefill ? initialOfficeId : 'project';
    invoiceTitle = prefill ? initialSettings?.title ?? '' : '';
    purchaseNo = prefill ? initialSettings?.purchaseNo ?? '' : '';
    if (prefill && (initialSettings?.extrasOn === 'hours' || initialSettings?.extrasOn === 'expenses')) extrasOn = initialSettings.extrasOn;
    recipientChoice = prefill && initialRecipients ? { to: [...initialRecipients.to], cc: [...initialRecipients.cc] } : null;
  });
  function billToPayload(): Record<string, unknown> {
    return {
      ...(invoiceTitle.trim() ? { title: invoiceTitle.trim() } : {}),
      ...(officeChoice !== 'project' ? { officeId: officeChoice || null } : {}),
      ...(recipientChoice !== null ? { recipients: recipientChoice } : {}),
    };
  }
  async function addBillToContact(input: { name: string; email: string; officeId: string | null }) {
    const outcome = await run('addContact', {
      name: input.name,
      email: input.email,
      ...(input.officeId ? { officeId: input.officeId } : {}),
    });
    return outcome.success ? input.email : null;
  }
  const noOverrides = (): Overrides => ({ people: [], tax: null, purchaseNo: null });
  let overrides = $state<Overrides>(noOverrides());
  /** People whose hours / expenses are left out of this invoice (they stay open). */
  let leaveOut = $state<{ hours: string[]; expenses: string[]; sources?: string[] }>({ hours: [], expenses: [] });
  const x = (key: AssignmentExtrasCopyKey, params: Record<string, string | number> = {}) =>
    extrasText(locale, key, params);
  function leaveOutPayload(): { hours: string[]; expenses: string[]; sources?: string[] } | null {
    const sources = leaveOut.sources ?? [];
    if (!leaveOut.hours.length && !leaveOut.expenses.length && !sources.length) return null;
    return { hours: leaveOut.hours, expenses: leaveOut.expenses, ...(sources.length ? { sources } : {}) };
  }
  const PARTS: ReadonlyArray<readonly [ComponentKey, AssignmentExtrasCopyKey]> = [
    ['hours', 'componentHours'],
    ['overtime', 'componentOvertime'],
    ['perDiem', 'componentPerDiem'],
    ['allowance', 'componentAllowance'],
    ['expenses', 'componentExpenses'],
  ];
  const COMPONENT_CATEGORY: Partial<Record<ComponentKey, string>> = {
    overtime: 'overtime',
    perDiem: 'per_diem',
    allowance: 'allowance',
  };
  /** Tick / untick one part of one person's work on this invoice, then re-price. */
  function setComponent(workerId: string, part: ComponentKey, include: boolean): void {
    if (part === 'hours' || part === 'expenses') {
      const others = leaveOut[part].filter((id) => id !== workerId);
      leaveOut = { ...leaveOut, [part]: include ? others : [...others, workerId] };
    } else {
      const category = COMPONENT_CATEGORY[part]!;
      setPersonOverride(
        workerId,
        category,
        include
          ? { billedMinutes: undefined, billedHours: undefined }
          : { billedMinutes: 0, billedHours: undefined, rate: undefined, rateMinor: undefined },
      );
    }
    schedulePreview(0);
  }
  /** Open "Change" panel of a labor line (`worker:category`) or 'tax'. */
  let editing = $state('');
  let edit = $state({
    rate: '',
    hours: '',
    scope: 'invoice' as 'invoice' | 'record',
    reason: '',
    entries: [] as Entry[],
    entryHours: {} as Record<string, string>,
    loading: false,
    error: '',
    saving: false,
  });
  let taxEdit = $state({
    choice: '',
    scope: 'invoice' as 'invoice' | 'fromPeriod',
    error: '',
    saving: false,
    note: '',
    newName: '',
    newPercent: '',
  });
  let controller: AbortController | null = null;
  // Opening a project tries its default dates; when nothing is billable there but approved,
  // unbilled work exists elsewhere, jump to the suggested dates (at most a few times).
  let autoPeriod = false;
  /**
   * Opened without a chosen stream: when the Hours stream has nothing for these dates but a
   * separate Expenses stream exists, show Expenses instead (once per project choice).
   */
  let autoStream = false;
  /** The empty Hours result to come back to when the Expenses side is empty too. */
  let autoFallback: {
    preview: Preview;
    periodStart: string;
    periodEnd: string;
    choiceId: string;
    autoAdjusted: boolean;
  } | null = null;
  let autoVisited: string[] = [];
  let autoAdjusted = $state(false);
  let debounce: ReturnType<typeof setTimeout> | undefined;

  function newKey(): string {
    return typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  const today = new Date().toISOString().slice(0, 10);
  const project = $derived(projects.find((candidate) => candidate.id === projectId) ?? null);
  const filteredProjects = $derived.by(() => {
    const needle = query.trim().toLowerCase();
    const list = needle
      ? projects.filter((candidate) =>
          `${candidate.number} ${candidate.name} ${candidate.client}`
            .toLowerCase()
            .includes(needle),
        )
      : projects;
    return list.slice(0, 12);
  });

  /** The stream whose terms apply today (or the newest one); used for period choices only. */
  function currentStream(candidate: Project | null): Stream | null {
    if (!candidate?.streams.length) return null;
    const order: Record<string, number> = { labor: 0, milestone: 1, expense: 2 };
    return (
      [...candidate.streams].sort(
        (a, b) =>
          Number(b.effectiveFrom <= today && (!b.effectiveTo || b.effectiveTo >= today)) -
            Number(a.effectiveFrom <= today && (!a.effectiveTo || a.effectiveTo >= today)) ||
          (order[a.streamType] ?? 9) - (order[b.streamType] ?? 9) ||
          b.effectiveFrom.localeCompare(a.effectiveFrom),
      )[0] ?? null
    );
  }

  function shiftDate(date: string, days: number): string {
    const value = new SvelteDate(`${date}T00:00:00Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
  }
  function monthRange(offset: number): { start: string; end: string } {
    const now = new Date(`${today}T00:00:00Z`);
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
    const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset + 1, 0));
    return { start: first.toISOString().slice(0, 10), end: last.toISOString().slice(0, 10) };
  }

  const periodChoices = $derived.by((): PeriodChoice[] => {
    const stream = currentStream(project);
    const cadence = (stream?.cadence ?? 'manual') as BillingCadence;
    const options = {
      anchorDate: stream?.anchorDate ?? undefined,
      monthlyCutoffDay: stream?.monthlyCutoffDay ?? undefined,
    };
    const choices: PeriodChoice[] = [];
    // Owner request 2026-11-25: the period the next invoice of the stream covers comes first.
    const nextChoice =
      stream?.nextStart && stream.nextEnd
        ? {
            id: 'next',
            label: intervalCopy(locale, 'nextInvoice', {
              range: periodRange(locale, stream.nextStart, stream.nextEnd),
            }),
            start: stream.nextStart,
            end: stream.nextEnd,
          }
        : null;
    if (nextChoice) choices.push(nextChoice);
    try {
      if (cadence === 'weekly') {
        const current = periodForCadence('weekly', today, options)!;
        const last = periodForCadence('weekly', shiftDate(current.start, -1), options)!;
        choices.push({ id: 'last', label: t('lastWeek'), ...last });
        choices.push({ id: 'current', label: t('thisWeek'), ...current });
      } else if (['every_14_days', 'semi_monthly'].includes(cadence)) {
        const last = lastCompletePeriodForCadence(cadence, today, options);
        const current = periodForCadence(cadence, today, options);
        if (last) choices.push({ id: 'last', label: t('lastPeriod'), ...last });
        if (current) choices.push({ id: 'current', label: t('currentPeriod'), ...current });
      } else if (cadence === 'monthly') {
        const last = lastCompletePeriodForCadence(cadence, today, options);
        const current = periodForCadence(cadence, today, options);
        // A stream that starts mid-month has nothing to bill in "Last month": offer it last.
        const lastBillable = last && (!stream || last.end >= stream.effectiveFrom);
        if (last && lastBillable) choices.push({ id: 'last', label: t('lastMonth'), ...last });
        if (current) choices.push({ id: 'current', label: t('thisMonth'), ...current });
        if (last && !lastBillable) choices.push({ id: 'last', label: t('lastMonth'), ...last });
      } else {
        // On-demand billing: everything since the last invoice, through today.
        // No stream yet: start at the oldest logged work, not today (it would hide that work).
        const effectiveFrom =
          stream?.effectiveFrom ??
          [project?.openFrom, project?.unbilledFrom].filter((date): date is string => Boolean(date)).sort()[0] ??
          today;
        let sinceStart = project?.lastInvoicedThrough
          ? shiftDate(project.lastInvoicedThrough, 1)
          : effectiveFrom;
        // Late entries the workers SENT dated before the last invoice, and logged future days,
        // are included. Drafts stay with the worker and never pull the start back.
        const lateFrom = project?.sentFrom === undefined ? project?.openFrom : project.sentFrom;
        if (lateFrom && lateFrom < sinceStart) sinceStart = lateFrom;
        // Per diem / allowance added after their hours were invoiced are still to bill.
        if (project?.extrasFrom && project.extrasFrom < sinceStart) sinceStart = project.extrasFrom;
        const start = sinceStart < effectiveFrom ? effectiveFrom : sinceStart;
        const end = project?.openThrough && project.openThrough > today ? project.openThrough : today;
        // Never invoiced: "Since last invoice" would mislead (finance review 2026-11-29).
        const label = project?.lastInvoicedThrough ? t('sinceLast') : t('allOpenWork');
        if (start <= end) choices.push({ id: 'since', label, start, end });
        choices.push({ id: 'last', label: t('lastMonth'), ...monthRange(-1) });
        choices.push({ id: 'current', label: t('thisMonth'), ...monthRange(0) });
      }
    } catch {
      choices.push({ id: 'last', label: t('lastMonth'), ...monthRange(-1) });
      choices.push({ id: 'current', label: t('thisMonth'), ...monthRange(0) });
    }
    // The next period may equal "last month" / "this month": show it once.
    return nextChoice
      ? choices.filter(
          (choice) =>
            choice === nextChoice ||
            choice.start !== nextChoice.start ||
            choice.end !== nextChoice.end,
        )
      : choices;
  });

  function chooseProject(id: string): void {
    resetOverrides();
    excludedExpenses = [];
    includedExpenses = [];
    repeatCharges = [];
    repeatError = '';
    doneInvoices = [];
    expenseInvoice = 'setting';
    extrasOn = null;
    projectId = id;
    choosingProject = false;
    query = '';
    streamOverride = '';
    createMessage = '';
    const choice = periodChoices[0];
    if (choice) applyChoice(choice);
    else schedulePreview(0);
    autoPeriod = true;
    autoVisited = [];
    autoStream = true;
    autoFallback = null;
  }

  function applyChoice(choice: PeriodChoice): void {
    resetOverrides(true);
    autoPeriod = false;
    autoAdjusted = false;
    choiceId = choice.id;
    periodStart = choice.start;
    periodEnd = choice.end;
    schedulePreview(0);
  }

  function applyCustom(): void {
    resetOverrides(true);
    autoPeriod = false;
    autoAdjusted = false;
    choiceId = 'custom';
    schedulePreview(400);
  }

  function useSuggested(range: { start: string; end: string }): void {
    autoPeriod = false;
    choiceId = 'custom';
    periodStart = range.start;
    periodEnd = range.end;
    schedulePreview(0);
  }

  function schedulePreview(delay: number): void {
    clearTimeout(debounce);
    debounce = setTimeout(() => void loadPreview(), delay);
  }

  async function loadPreview(): Promise<void> {
    if (!projectId || !/^\d{4}-\d{2}-\d{2}$/.test(periodStart) || !/^\d{4}-\d{2}-\d{2}$/.test(periodEnd))
      return;
    if (periodEnd < periodStart) return;
    controller?.abort();
    const current = new AbortController();
    controller = current;
    previewLoading = true;
    previewFailed = false;
    const params = new URLSearchParams({ projectId, periodStart, periodEnd, expenseInvoice });
    if (focusHour && projectId === initialProjectId) params.set('focusHour', focusHour);
    if (streamOverride) params.set('billingRuleId', streamOverride);
    if (extrasOn) params.set('extrasOn', extrasOn);
    const sent = overridesPayload();
    if (sent) params.set('overrides', JSON.stringify(sent));
    if (excludedExpenses.length) params.set('excluded', excludedExpenses.join(','));
    if (includedExpenses.length) params.set('included', includedExpenses.join(','));
    if (choiceId === 'custom') params.set('customDates', 'true');
    const left = leaveOutPayload();
    if (left) params.set('leaveOut', JSON.stringify(left));
    try {
      // Line edits and removed rows carry record ids: POST keeps them out of the URL (header limits).
      const response = repeatCharges.length || includedExpenses.length || excludedExpenses.length ||
        sent?.lines?.length || left?.sources?.length
        ? await fetch(api, {
            method: 'POST',
            signal: current.signal,
            headers: { accept: 'application/json', 'content-type': 'application/json' },
            body: JSON.stringify({
              operation: 'preview', projectId, periodStart, periodEnd, expenseInvoice,
              ...(focusHour && projectId === initialProjectId ? { focusHour } : {}),
              ...(streamOverride ? { billingRuleId: streamOverride } : {}),
              ...(choiceId === 'custom' ? { customDates: true } : {}),
              ...(extrasOn ? { extrasOn } : {}),
              ...(sent ? { overrides: sent } : {}),
              ...(left ? { leaveOut: left } : {}),
              repeatCharges, includedExpenseIds: includedExpenses, excludedExpenseIds: excludedExpenses,
            }),
          })
        : await fetch(`${api}?${params}`, { signal: current.signal, headers: { accept: 'application/json' } });
      const body = (await response.json()) as { success?: boolean; preview?: Preview; detail?: string; message?: string };
      if (controller !== current) return;
      if ([400, 409, 422].includes(response.status) && sent && lastGoodOverrides) {
        // An invoice-only change the engine refused (e.g. more than 1.5 × the hours worked):
        // keep the previous changes and say why.
        const previous = lastGoodOverrides;
        lastGoodOverrides = null;
        overrides = previous;
        overrideError = body.detail ?? body.message ?? t('hoursInvalid');
        controller = null;
        previewLoading = false;
        void loadPreview();
        return;
      }
      if (!response.ok || !body.preview) throw new Error('preview failed');
      overrideError = '';
      syncOverrides(body.preview);
      const suggested = body.preview.suggestedPeriod;
      // Auto-jump also from a blocked period that a suggestion fixes (e.g. "Last month" before
      // a stream that starts mid-month).
      if (autoPeriod && ['empty', 'blocked'].includes(body.preview.state) && suggested) {
        autoVisited.push(`${periodStart}:${periodEnd}`);
        const key = `${suggested.start}:${suggested.end}`;
        if (!autoVisited.includes(key) && autoVisited.length <= 3) {
          choiceId = 'custom';
          periodStart = suggested.start;
          periodEnd = suggested.end;
          autoAdjusted = true;
          controller = null;
          previewLoading = false;
          void loadPreview();
          return;
        }
      }
      if (body.preview.state !== 'empty') autoPeriod = false;
      // Hours have nothing for these dates but the project bills expenses on their own
      // stream: show Expenses instead (once per project choice; back to Hours if that is
      // empty too).
      if (autoFallback) {
        const fallback = autoFallback;
        autoFallback = null;
        if (body.preview.state === 'empty' && !body.preview.projected && !body.preview.attention.length) {
          streamOverride = '';
          periodStart = fallback.periodStart;
          periodEnd = fallback.periodEnd;
          choiceId = fallback.choiceId;
          autoAdjusted = fallback.autoAdjusted;
          preview = fallback.preview;
          requestKey = newKey();
          return;
        }
      }
      const expenseStream = autoStream
        ? projects
            .find((candidate) => candidate.id === projectId)
            ?.streams.find((stream) => stream.streamType === 'expense')
        : undefined;
      autoStream = false;
      if (
        expenseStream &&
        !streamOverride &&
        body.preview.stream?.streamType === 'labor' &&
        body.preview.state === 'empty' &&
        !body.preview.projected &&
        (body.preview.streamCounts?.time ?? 0) === 0
      ) {
        autoFallback = { preview: body.preview, periodStart, periodEnd, choiceId, autoAdjusted };
        streamOverride = expenseStream.id;
        autoPeriod = true;
        autoVisited = [];
        controller = null;
        previewLoading = false;
        void loadPreview();
        return;
      }
      preview = body.preview;
      requestKey = newKey();
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') return;
      if (controller === current) {
        previewFailed = true;
        preview = null;
      }
    } finally {
      if (controller === current) previewLoading = false;
    }
  }

  function finishExpenseSelection(currency: string): void {
    doneCurrency = currency;
    includedExpenses = [];
    repeatCharges = [];
    repeatError = '';
    excludedExpenses = [];
    autoPeriod = false;
    autoStream = false;
    autoFallback = null;
  }

  let expenseWindowProject = '';
  function watchExpenseWindow() {
    // Pin the reviewed scope even when the first preview had no billable work.
    autoPeriod = false;
    autoStream = false;
    autoFallback = null;
    expenseWindowProject = projectId;
  }
  function refreshReturnedExpense() {
    if (!expenseWindowProject || document.visibilityState === 'hidden') return;
    if (expenseWindowProject !== projectId) {
      expenseWindowProject = '';
      return;
    }
    if (creating || issuing) return;
    // The operator may switch back before saving and finish in the expense tab later.
    // Keep watching this project while the invoice is open.
    termsRevision++;
    schedulePreview(0);
  }
  async function refreshAssignmentPreview() {
    termsRevision++;
    await loadPreview();
    if (previewFailed) throw new Error(t('previewFailed'));
  }
  async function createInvoice(): Promise<void> {
    if (!preview || preview.state !== 'ready' || termsSaving || creating) return;
    creating = true;
    createMessage = '';
    try {
      const response = await fetch(api, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          projectId,
          periodStart,
          periodEnd,
          ...(streamOverride ? { billingRuleId: streamOverride } : {}),
          expenseInvoice,
          ...(extrasOn ? { extrasOn } : {}),
          ...(overridesPayload() ? { overrides: overridesPayload() } : {}),
          ...(excludedExpenses.length ? { excludedExpenseIds: excludedExpenses } : {}),
          ...(includedExpenses.length ? { includedExpenseIds: includedExpenses } : {}),
          ...(repeatCharges.length ? { repeatCharges } : {}),
          ...(choiceId === 'custom' ? { customDates: true } : {}),
          ...(leaveOutPayload() ? { leaveOut: leaveOutPayload() } : {}),
          ...splitGuard(),
          ...(replacesInvoiceId ? { replacesInvoiceId } : {}),
          lineGrouping,
          ...billToPayload(),
          requestKey,
        }),
      });
      const body = (await response.json()) as {
        ok?: boolean;
        invoiceId?: string;
        invoiceIds?: string[];
        totalMinor?: string;
        reason?: string;
        preview?: Preview;
        companion?: { invoiceId: string; totalMinor: string } | null;
      };
      if (body.ok && body.invoiceId) finishExpenseSelection(preview.currency);
      if (body.ok && body.invoiceId && body.companion) {
        // Expenses on a separate invoice: both drafts, with their totals and links.
        doneKind = 'pairDrafts';
        const ids = (body.invoiceIds ?? [body.invoiceId]).filter((id) => id !== body.companion!.invoiceId);
        const parts = preview.split?.parts ?? [];
        doneInvoices = [
          ...ids.map((invoiceId, index) => ({
            invoiceId,
            number: null,
            totalMinor: parts[index]?.totalMinor ?? (ids.length === 1 ? (body.totalMinor ?? '0') : '0'),
            purchaseNo: parts[index]?.purchaseNo ?? null,
            label: e('hoursInvoice'),
          })),
          {
            invoiceId: body.companion.invoiceId,
            number: null,
            totalMinor: body.companion.totalMinor,
            purchaseNo: null,
            label: e('expenseInvoice'),
          },
        ];
        expenseInvoice = 'setting';
        extrasOn = null;
        void reloadProjects();
        await loadPreview();
        // The register below lists the new drafts without a reload (owner review 2026-11-29).
        await invalidateAll();
        return;
      }
      if (body.ok && body.invoiceIds && body.invoiceIds.length > 1) {
        // One draft per PO: list them here (each opens on its own).
        const parts = preview.split?.parts ?? [];
        doneKind = 'drafts';
        doneInvoices = body.invoiceIds.map((invoiceId, index) => ({
          invoiceId,
          number: null,
          totalMinor: parts[index]?.totalMinor ?? '0',
          purchaseNo: parts[index]?.purchaseNo ?? null,
        }));
        await loadPreview();
        await invalidateAll();
        return;
      }
      if (body.ok && body.invoiceId) {
        await goto(
          `${base}/app/billing/invoices/${encodeURIComponent(body.invoiceId)}?lang=${locale}&created=1`,
        );
        return;
      }
      if (body.preview) {
        preview = body.preview;
        requestKey = newKey();
      }
      createMessage = body.reason === 'amount_changed' ? t('amountChanged') : t('createFailed');
    } catch {
      createMessage = t('createFailed');
    } finally {
      creating = false;
    }
  }

  /** One inline fix: the server applies it and returns the recalculated preview. */
  async function run(operation: string, payload: Record<string, unknown>): Promise<RunResult> {
    fixing = true;
    try {
      const response = await fetch(api, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          operation,
          projectId,
          periodStart,
          periodEnd,
          ...(streamOverride ? { billingRuleId: streamOverride } : {}),
          expenseInvoice,
          ...(extrasOn ? { extrasOn } : {}),
          ...(overridesPayload() ? { overrides: overridesPayload() } : {}),
          ...(excludedExpenses.length ? { excludedExpenseIds: excludedExpenses } : {}),
          ...(includedExpenses.length ? { includedExpenseIds: includedExpenses } : {}),
          ...(repeatCharges.length ? { repeatCharges } : {}),
          ...(choiceId === 'custom' ? { customDates: true } : {}),
          ...(leaveOutPayload() ? { leaveOut: leaveOutPayload() } : {}),
          ...payload,
        }),
      });
      const body = (await response.json()) as RunResult & { preview?: Preview; refreshRequired?: boolean; problem?: { message?: string } };
      if (!response.ok && !body.preview && (response.status === 409 || /CONFLICT|STALE/u.test(body.code ?? ''))) {
        // A record changed meanwhile: show its current state so the next try uses it.
        await loadPreview();
      }
      if (response.ok && body.success && body.refreshRequired) {
        // The edit succeeded. Refresh with GET only and stop using the old quote.
        preview = null;
        if (operation === 'setupBilling') streamOverride = '';
        if (operation === 'setupExpenseBilling') {
          const created = (body as { result?: { billingRuleId?: string } }).result?.billingRuleId;
          if (created) streamOverride = created;
        }
        if (operation === 'setupBilling' || operation === 'setupExpenseBilling') await reloadProjects();
        await loadPreview();
      }
      if (body.preview) {
        preview = body.preview;
        requestKey = newKey();
        if (operation === 'setupExpenseBilling' && response.ok) {
          // The new expense stream: show it right away (Hours / Expenses switch appears).
          const created = (body as { result?: { billingRuleId?: string } }).result?.billingRuleId;
          if (created) streamOverride = created;
          void reloadProjects();
          const suggested = body.preview.suggestedPeriod;
          if (body.preview.state === 'empty' && suggested) useSuggested(suggested);
        }
        if (operation === 'setupBilling') {
          // The new stream now exists: reload the project list so periods follow it, then
          // open the first billable period of its cycle (auto-jump to the work if needed).
          void reloadProjects().then(() => {
            const choice = periodChoices[0];
            if (choice) {
              applyChoice(choice);
              autoPeriod = true;
              autoVisited = [];
            }
          });
        }
      }
      return {
        ...body,
        success: response.ok && body.success !== false,
        message: body.message ?? body.problem?.message,
      };
    } finally {
      fixing = false;
    }
  }

  async function reloadProjects(): Promise<void> {
    try {
      const response = await fetch(api, { headers: { accept: 'application/json' } });
      const body = (await response.json()) as { projects?: Project[] };
      if (response.ok && body.projects) projects = body.projects;
    } catch {
      /* the preview already reflects the change */
    }
  }

  async function issueInvoice(): Promise<void> {
    if (!preview || preview.state !== 'ready' || termsSaving || issuing) return;
    issuing = true;
    issueMessage = '';
    issueFailedInvoice = '';
    try {
      const response = await fetch(api, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          operation: 'issue',
          projectId,
          periodStart,
          periodEnd,
          ...(streamOverride ? { billingRuleId: streamOverride } : {}),
          expenseInvoice,
          ...(extrasOn ? { extrasOn } : {}),
          ...(overridesPayload() ? { overrides: overridesPayload() } : {}),
          ...(excludedExpenses.length ? { excludedExpenseIds: excludedExpenses } : {}),
          ...(includedExpenses.length ? { includedExpenseIds: includedExpenses } : {}),
          ...(repeatCharges.length ? { repeatCharges } : {}),
          ...(choiceId === 'custom' ? { customDates: true } : {}),
          ...(leaveOutPayload() ? { leaveOut: leaveOutPayload() } : {}),
          ...splitGuard(),
          ...(replacesInvoiceId ? { replacesInvoiceId } : {}),
          lineGrouping,
          ...billToPayload(),
          requestKey,
          locale: locale === 'es' ? 'es' : locale === 'pt' ? 'pt' : 'en',
        }),
      });
      const body = (await response.json()) as {
        ok?: boolean;
        invoiceId?: string;
        invoices?: Issued[];
        companionInvoiceId?: string;
        reason?: string;
        message?: string;
        preview?: Preview;
      };
      if (body.ok && body.invoiceId) finishExpenseSelection(preview.currency);
      if (body.ok && body.invoices && body.invoices.length > 1) {
        const pair = Boolean(body.companionInvoiceId);
        doneKind = pair ? 'pairIssued' : 'issued';
        doneInvoices = pair
          ? body.invoices.map((invoice) => ({
              ...invoice,
              label: e(invoice.invoiceId === body.companionInvoiceId ? 'expenseInvoice' : 'hoursInvoice'),
            }))
          : body.invoices;
        if (pair) {
          expenseInvoice = 'setting';
          extrasOn = null;
        }
        issueOpen = false;
        void reloadProjects();
        await loadPreview();
        return;
      }
      if (body.ok && body.invoiceId) {
        await goto(
          `${base}/app/billing/invoices/${encodeURIComponent(body.invoiceId)}?lang=${locale}&issued=1`,
        );
        return;
      }
      if (body.preview) {
        preview = body.preview;
        requestKey = newKey();
      }
      if (body.reason === 'issue_failed' && body.invoiceId) {
        issueFailedInvoice = body.invoiceId;
        issueMessage = quickInvoiceFormat(locale, 'issueFailedDraft', { reason: body.message ?? '—' });
      } else if (body.reason === 'already_invoiced') {
        issueMessage = t('existing');
      } else
        issueMessage = body.reason === 'amount_changed' ? t('amountChanged') : t('createFailed');
      issueOpen = false;
    } catch {
      issueMessage = t('createFailed');
    } finally {
      issuing = false;
    }
  }

  /** Create/issue guard: the amount (and, when split by PO, the parts) the user saw. */
  function splitGuard(): { expectedTotalMinor: string; expectedSplit?: string; expectedCompanionTotalMinor?: string } {
    const split = preview?.split;
    const pair = companionReady ? { expectedCompanionTotalMinor: preview!.companion!.totalMinor } : {};
    return split
      ? { expectedTotalMinor: split.totalMinor, expectedSplit: split.signature, ...pair }
      : { expectedTotalMinor: preview?.totalMinor ?? '0', ...pair };
  }

  /** "Put them on the hours invoice" / back: per diem and allowances of this invoice only. */
  function moveExtras(placement: 'hours' | 'expenses'): void {
    extrasOn = placement;
    doneInvoices = [];
    schedulePreview(0);
  }

  /** "Put expenses on a separate invoice": priced again with the other choice. */
  function setExpensesSeparate(value: boolean): void {
    expenseInvoice = value ? 'separate' : 'same';
    doneInvoices = [];
    schedulePreview(0);
  }

  /** "Leave out of this invoice" for an unclassified expense (and undo). */
  async function setExcluded(id: string, value: boolean): Promise<void> {
    excludedExpenses = value ? [...new Set([...excludedExpenses, id])] : excludedExpenses.filter((entry) => entry !== id);
    const outside = preview?.expenseRows.find(row => row.ref.id === id)?.outsidePeriod;
    if (value) includedExpenses = includedExpenses.filter(entry => entry !== id);
    else if (outside) includedExpenses = [...new Set([...includedExpenses, id])];
    autoPeriod = false;
    autoStream = false;
    await loadPreview();
  }

  async function setRepeatCharge(change: RepeatCharge, selected: boolean) {
    const currentProject = projectId;
    const before = repeatCharges;
    const compatible = repeatCharges.filter(item => {
      if (item.invoiceId !== change.invoiceId || item.lineId !== change.lineId) return true;
      return Boolean(item.unit && change.unit && item.unit !== change.unit);
    });
    repeatCharges = selected ? [...compatible, change] : compatible;
    repeatError = '';
    autoPeriod = false;
    autoStream = false;
    autoFallback = null;
    await loadPreview();
    if (selected && previewFailed && currentProject === projectId) {
      repeatCharges = before;
      await loadPreview();
      repeatError = t('repeatFailed');
    }
  }

  let lastGoodOverrides: Overrides | null = null;
  let overrideError = $state('');

  /** Overrides to send (PO "for this invoice" included), or null when there are none. */
  function overridesPayload(): Overrides | null {
    const po = purchaseNo.trim() || overrides.purchaseNo;
    const extras = overrides.extras ?? [];
    const lines = activeLineEdits();
    // undefined = keep what a saved draft recorded; null = back to the project currency (sent,
    // so the server clears the rate of a saved draft).
    const fx = overrides.fx;
    if (!overrides.people.length && !overrides.tax && !po && !extras.length && !lines.length && fx === undefined) return null;
    return {
      people: overrides.people,
      tax: overrides.tax,
      purchaseNo: po || null,
      ...(extras.length ? { extras } : {}),
      ...(lines.length ? { lines } : {}),
      ...(fx !== undefined ? { fx } : {}),
    };
  }

  /** Keep the server-normalized form (minor units / minutes) once the engine accepted it. */
  function syncOverrides(next: Preview): void {
    const echoed = next.overrides;
    overrides = echoed
      ? {
          people: echoed.people.map((person) => ({
            workerId: person.workerId,
            category: person.category,
            rateMinor: person.rateMinor,
            billedMinutes: person.billedMinutes,
          })),
          tax: echoed.tax,
          purchaseNo: overrides.purchaseNo,
          ...(echoed.extras?.length ? { extras: echoed.extras.map((item) => ({ ...item })) } : {}),
          // Line edits stay as the composer keeps them (all layouts; only the current one is sent).
          ...(overrides.lines?.length ? { lines: overrides.lines } : {}),
          ...(overrides.fx !== undefined ? { fx: overrides.fx } : {}),
        }
      : {
          ...noOverrides(),
          purchaseNo: overrides.purchaseNo,
          ...(overrides.lines?.length ? { lines: overrides.lines } : {}),
          ...(overrides.fx !== undefined ? { fx: overrides.fx } : {}),
        };
    lastGoodOverrides = JSON.parse(JSON.stringify(overrides)) as Overrides;
  }

  function resetOverrides(keepSelectedUnits = false): void {
    const extras = keepSelectedUnits ? overrides.extras : undefined;
    // Other dates of the same project keep the invoice currency chosen here.
    const fx = keepSelectedUnits ? overrides.fx : undefined;
    overrides = { ...noOverrides(), ...(extras?.length ? { extras } : {}), ...(fx ? { fx } : {}) };
    leaveOut = { hours: [], expenses: [] };
    lastGoodOverrides = null;
    overrideError = '';
    editing = '';
    clearLineEdits();
  }

  function setPersonOverride(workerId: string, category: string | null, patch: Partial<PersonOverride>): void {
    const others = overrides.people.filter((person) => !(person.workerId === workerId && person.category === category));
    const current = overrides.people.find((person) => person.workerId === workerId && person.category === category) ?? {
      workerId,
      category,
    };
    const next = { ...current, ...patch };
    const empty =
      next.rate === undefined &&
      (next.rateMinor === undefined || next.rateMinor === null) &&
      next.billedHours === undefined &&
      (next.billedMinutes === undefined || next.billedMinutes === null);
    overrides = { ...overrides, people: empty ? others : [...others, next] };
  }

  /** Attention "Save as project rate" unticked: the rate applies to this invoice only. */
  async function invoiceRate(workerId: string, amount: string): Promise<boolean> {
    setPersonOverride(workerId, null, { rate: amount, rateMinor: undefined });
    await loadPreview();
    return !overrideError && !previewFailed;
  }

  const lineKey = (group: Group) => `${group.workerId ?? ''}:${group.category ?? ''}`;
  const decimalText = (minor: string | null | undefined) =>
    minor ? new Intl.NumberFormat(locale, { minimumFractionDigits: 2, useGrouping: false }).format(Number(minor) / 100) : '';
  const hoursText = (minutes: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 2, useGrouping: false }).format(minutes / 60);
  const parseHours = (value: string): number | null => {
    const text = value.trim().replace(',', '.');
    if (!/^\d{1,4}(?:\.\d{1,2})?$/u.test(text)) return null;
    return Math.round(Number(text) * 60);
  };

  function openLine(group: Group): void {
    const key = lineKey(group);
    if (editing === key) {
      editing = '';
      return;
    }
    editing = key;
    edit = {
      rate: decimalText(group.unitPriceMinor),
      hours: hoursText(group.minutes),
      scope: 'invoice',
      reason: '',
      entries: [],
      entryHours: {},
      loading: false,
      error: '',
      saving: false,
    };
  }

  async function loadEntries(group: Group): Promise<void> {
    if (!group.workerId) return;
    edit.loading = true;
    try {
      const params = new URLSearchParams({ projectId, periodStart, periodEnd, detail: `worker:${group.workerId}` });
      if (streamOverride) params.set('billingRuleId', streamOverride);
      const response = await fetch(`${api}?${params}`, { headers: { accept: 'application/json' } });
      const body = (await response.json()) as { entries?: Entry[] };
      edit.entries = body.entries ?? [];
      edit.entryHours = Object.fromEntries(edit.entries.map((entry) => [entry.ref.id, hoursText(entry.minutes)]));
    } catch {
      edit.error = t('previewFailed');
    } finally {
      edit.loading = false;
    }
  }

  async function applyLine(group: Group): Promise<void> {
    if (!group.workerId || edit.saving) return;
    edit.error = '';
    const rate = edit.rate.trim();
    if (!/^\d{1,10}(?:[.,]\d{1,2})?$/u.test(rate)) {
      edit.error = t('rateZero');
      return;
    }
    const rateChanged = rate !== decimalText(group.unitPriceMinor);
    if (edit.scope === 'invoice') {
      const billed = parseHours(edit.hours);
      if (billed === null) {
        edit.error = t('hoursInvalid');
        return;
      }
      const hoursChanged = billed !== group.minutes;
      if (!rateChanged && !hoursChanged) {
        editing = '';
        return;
      }
      setPersonOverride(group.workerId, group.category ?? null, {
        ...(rateChanged ? { rate, rateMinor: undefined } : {}),
        ...(hoursChanged ? { billedHours: edit.hours.trim(), billedMinutes: undefined } : {}),
      });
      edit.saving = true;
      await loadPreview();
      edit.saving = false;
      if (!overrideError) editing = '';
      else edit.error = overrideError;
      return;
    }
    // Fix the worker's record: audited corrections and/or the person's project rate.
    const changes = edit.entries.filter(
      (entry) => parseHours(edit.entryHours[entry.ref.id] ?? '') !== entry.minutes,
    );
    if (changes.some((entry) => (parseHours(edit.entryHours[entry.ref.id] ?? '') ?? 0) <= 0)) {
      edit.error = t('hoursInvalid');
      return;
    }
    edit.saving = true;
    try {
      for (const entry of changes) {
        const result = await run('correctHours', {
          source: entry.ref,
          hours: (edit.entryHours[entry.ref.id] ?? '').trim(),
          reason: edit.reason.trim(),
          requestKey: newKey(),
        });
        if (!result.success) {
          edit.error = quickInvoiceFormat(locale, 'fixFailed', { reason: result.detail || result.message || result.code || '—' });
          return;
        }
      }
      if (rateChanged) {
        const result = await run('setRate', {
          kind: 'client',
          workerId: group.workerId,
          amount: rate,
          effectiveFrom: preview?.periodStart ?? periodStart,
          scope: 'project',
        });
        if (!result.success) {
          edit.error = quickInvoiceFormat(locale, 'fixFailed', { reason: result.detail || result.message || result.rateCode || result.code || '—' });
          return;
        }
      }
      // Any invoice-only change for this line is superseded by the corrected record.
      if (group.editKey) {
        overrides = {
          ...overrides,
          lines: (overrides.lines ?? []).filter((item) => !sameRow(item, group.editKey!, group.sourceIds ?? [])),
        };
      }
      setPersonOverride(group.workerId, group.category ?? null, {
        rate: undefined,
        rateMinor: undefined,
        billedHours: undefined,
        billedMinutes: undefined,
      });
      await loadPreview();
      editing = '';
    } finally {
      edit.saving = false;
    }
  }

  async function undoLine(group: Group): Promise<void> {
    if (!group.workerId) return;
    setPersonOverride(group.workerId, group.category ?? null, {
      rate: undefined,
      rateMinor: undefined,
      billedHours: undefined,
      billedMinutes: undefined,
    });
    // A general (all categories) rate set from Needs attention is undone too.
    setPersonOverride(group.workerId, null, { rate: undefined, rateMinor: undefined, billedHours: undefined, billedMinutes: undefined });
    editing = '';
    await loadPreview();
  }

  // ---- Per-line edits on the composer (owner request 2026-12-08) ----
  // Every hours row (one per hour type, per worker, per day and worker) can change its
  // description, hours, rate or amount for this invoice, or be removed (its records stay open).
  type LineLayout = InvoiceLineEdit['layout'];
  /** One editable row as the composer shows it, whatever the layout. */
  type EditableLine = {
    /** `${bucket}|${editKey}`; the editor / focus target of the row. */
    id: string;
    /** editKey from the preview ('' = an engine without line edits: person override fallback). */
    key: string;
    name: string;
    description: string;
    minutes: number;
    rateMinor: string;
    amountMinor: string;
    hourly: boolean;
    unitLabel: string;
    workerCount: number;
    sourceIds: string[];
    quantityText: string;
    edited: boolean;
    group?: Group;
  };
  const li = (key: InvoiceLineEditCopyKey, params: Record<string, string | number> = {}) =>
    invoiceLineEditFormat(locale, key, params);
  /** Worker and day layouts show the same rows here (labor groups), so they share their edits. */
  const lineBucket = (layout: LineLayout): 'hour_type' | 'labor' => (layout === 'hour_type' ? 'hour_type' : 'labor');
  /** Values of a row before its first edit on this page (to tell what changed). */
  let lineOriginals = $state<Record<string, { description: string; minutes: number; rateMinor: string }>>({});
  /** Rows removed from this invoice (their sources travel in leaveOut.sources). */
  let removedLines = $state<Array<{ id: string; name: string; detail: string; amountMinor: string; sourceIds: string[] }>>([]);
  let lineSaving = $state(false);
  let lineEditError = $state('');
  /** A message under one row (e.g. "the only line left"), or '__all' under the hours rows. */
  let lineNotice = $state<{ id: string; text: string } | null>(null);

  /** Line edits of the layout on screen, sent with every preview / create / issue. */
  function activeLineEdits(): InvoiceLineEdit[] {
    const bucket = lineBucket(lineGrouping);
    return (overrides.lines ?? [])
      .filter((line) => lineBucket(line.layout) === bucket)
      .map((line) => ({ ...line, layout: lineGrouping }));
  }
  /**
   * Whether `item` is the edit of the row `key` + `sourceIds`. Records that join the selection
   * after an edit form a second row with the same original key: an edit belongs to the row whose
   * records it lists (no records listed: any row with that key).
   */
  function sameRow(item: InvoiceLineEdit, key: string, sourceIds: readonly string[] = []): boolean {
    if (item.key !== key || lineBucket(item.layout) !== lineBucket(lineGrouping)) return false;
    if (!sourceIds.length || !item.sourceIds?.length) return true;
    return item.sourceIds.some((id) => sourceIds.includes(id));
  }
  function lineEditOf(key: string, sourceIds: readonly string[] = []): InvoiceLineEdit | undefined {
    if (!key) return undefined;
    return overrides.lines?.find((line) => sameRow(line, key, sourceIds));
  }
  /** Row identity on screen (editor, focus): the key plus its first record. */
  const rowId = (prefix: string, key: string, sourceIds: readonly string[] = []) =>
    `${prefix}|${key}${sourceIds.length ? `#${[...sourceIds].sort()[0]}` : ''}`;
  /** "Line changes were cleared because the currency changed." under the total, until the next change. */
  let currencyNotice = $state('');
  function clearLineEdits(): void {
    lineOriginals = {};
    removedLines = [];
    lineEditError = '';
    lineNotice = null;
    currencyNotice = '';
  }
  /**
   * Rates and amounts typed in the old currency would be read in the new one: drop every line
   * edit and every person's invoice-only rate (their invoice-only hours stay). Removed rows stay
   * removed (no money in them). Returns whether anything was dropped.
   */
  function dropCurrencyBoundEdits(): boolean {
    const hadLines = (overrides.lines?.length ?? 0) > 0;
    const hasRate = (person: PersonOverride) =>
      person.rate !== undefined || (person.rateMinor !== undefined && person.rateMinor !== null);
    const hadRates = overrides.people.some(hasRate);
    const hadFx = Boolean(overrides.fx);
    // A tax profile belongs to one currency (the issue check rejects another): pick it again.
    const hadTax = overrides.tax?.mode === 'profile';
    if (!hadLines && !hadRates && !hadFx && !hadTax) return false;
    // The project's new currency may be the one this invoice was converted to: convert again.
    const { lines: _dropped, fx: _fx, ...rest } = overrides;
    overrides = {
      ...rest,
      ...(hadTax ? { tax: null } : {}),
      people: overrides.people
        .map((person) => ({ ...person, rate: undefined, rateMinor: undefined }))
        .filter((person) => person.billedHours !== undefined || (person.billedMinutes !== undefined && person.billedMinutes !== null)),
    };
    lineOriginals = {};
    lineEditError = '';
    lineNotice = null;
    editing = '';
    lastGoodOverrides = null;
    return hadLines || hadRates || hadTax;
  }
  /** The project's invoice currency changed (Invoice currency switch): re-price the composer. */
  async function onCurrencyChanged(): Promise<void> {
    currencyNotice = dropCurrencyBoundEdits() ? li('currencyCleared') : '';
    await reloadProjects();
    await loadPreview();
  }
  /**
   * "Invoice in another currency" applied, changed or reset (fx null). Row edits keep their
   * description and hours; a typed rate is converted to the new currency exactly as the "What
   * changes" preview shows it (convertTypedRate), and tagged with that currency.
   * Resolves the reason when the server refused it (the previous state is back on screen).
   */
  async function applyFx(fx: FxOverride | null): Promise<string | null> {
    const before = { overrides: JSON.parse(JSON.stringify(overrides)) as Overrides, originals: lineOriginals };
    const functional = preview?.fx?.functionalCurrency ?? preview?.currency ?? '';
    const result = convertLineEditRates(overrides.lines ?? [], {
      functional,
      appliedRate: preview?.fx?.rate ?? null,
      target: fx,
    });
    const { converted, dropped } = result;
    const lines = result.lines.filter(
      (item) => item.description !== undefined || item.rateMinor !== undefined || item.billedMinutes !== undefined,
    );
    const { lines: _lines, fx: _fx, ...rest } = overrides;
    // Reset keeps fx: null so it is sent: a saved draft's recorded rate is cleared too.
    overrides = { ...rest, ...(lines.length ? { lines } : {}), fx };
    // Values remembered before an edit were in the old currency.
    lineOriginals = {};
    editing = '';
    lineSaving = true;
    overrideError = '';
    await loadPreview();
    lineSaving = false;
    if (overrideError) {
      const reason = overrideError;
      overrideError = '';
      return reason;
    }
    if (previewFailed) {
      overrides = before.overrides;
      lineOriginals = before.originals;
      void loadPreview();
      return t('previewFailed');
    }
    currencyNotice = dropped
      ? invoiceFxFormat(locale, 'ratesCleared')
      : converted
        ? invoiceFxFormat(locale, 'ratesConverted', { to: fx?.currency ?? functional })
        : '';
    return null;
  }
  /** The composer rows in the project currency, for the conversion preview. */
  const fxRows = $derived.by((): FxRow[] => {
    if (!shown || preview?.fx) return [];
    const hourRows: FxRow[] =
      lineGrouping === 'hour_type' && shown.hourTypeRows
        ? shown.hourTypeRows.map((row, index) => ({
            id: `h${index}|${row.editKey ?? row.label}`,
            name: hourTypeName(row),
            hourly: row.unit === 'hourly',
            minutes: Math.round(row.quantity * 60),
            unitMinor: row.rate,
            amountMinor: row.amount,
          }))
        : labor.map((group, index) => ({
            id: `l${index}|${lineKey(group)}`,
            name: group.label,
            hourly: group.unit === 'hourly',
            minutes: group.minutes,
            unitMinor: group.unitPriceMinor,
            amountMinor: group.amountMinor,
          }));
    const other = [...fees, ...expenses].map((group, index) => ({
      id: `o${index}|${group.kind}|${group.label}`,
      name: group.label,
      hourly: false,
      minutes: 0,
      unitMinor: null,
      amountMinor: group.amountMinor,
    }));
    return [...hourRows, ...other];
  });
  const fxAllowed = $derived(
    ['owner_admin', 'finance_admin'].includes(preview?.capabilities.role || role) &&
      ['labor', 'expense', 'milestone'].includes(preview?.stream?.streamType ?? ''),
  );
  const hourTypeName = (row: HourTypeRow) =>
    row.hoursLabel ? lg(row.hoursLabel as InvoiceLineGroupingCopyKey) : row.label;
  const unitText = (unit: string) => translateControlledValue(locale, 'billingStream', unit);

  function hourTypeLine(row: HourTypeRow): EditableLine | null {
    if (!row.editKey) return null;
    const hourly = row.unit === 'hourly';
    const minutes = Math.round(row.quantity * 60);
    const edited = Boolean(lineEditOf(row.editKey, row.sourceIds ?? []) || row.edit);
    // Only a typed description renames the row; a rate or hours change keeps its hour-type name
    // (and the editor starts from it, so an untouched Description is never sent as typed text).
    const typed = lineEditOf(row.editKey, row.sourceIds ?? [])?.description ?? row.edit?.description;
    const name = typed || hourTypeName(row);
    return {
      id: rowId('hour_type', row.editKey, row.sourceIds ?? []),
      key: row.editKey,
      name,
      description: name,
      minutes,
      rateMinor: row.rate,
      amountMinor: row.amount,
      hourly,
      unitLabel: unitText(row.unit),
      workerCount: row.workerCount ?? 1,
      sourceIds: row.sourceIds ?? [],
      quantityText: hourly ? `${hours(minutes)} h` : `${row.quantity} ${unitText(row.unit)}`,
      edited,
    };
  }

  function laborLine(group: Group): EditableLine | null {
    const hourly = group.unit === 'hourly';
    if (!hourly && !group.units) return null;
    if (!group.editKey && !(hourly && group.workerId)) return null;
    const key = group.editKey ?? '';
    const minutes = hourly ? group.minutes : Math.round((group.units ?? 0) * 60);
    const edited = Boolean(lineEditOf(key, group.sourceIds ?? []) || group.edit);
    // The row shows the worker's name until a description is typed for it (never one stored
    // line's raw "date · name · hours · activity" text).
    const typed = (key ? lineEditOf(key, group.sourceIds ?? [])?.description : undefined) ?? group.edit?.description;
    return {
      id: key ? rowId('labor', key, group.sourceIds ?? []) : `person|${lineKey(group)}`,
      key,
      name: typed || group.label,
      description: typed || group.label,
      minutes,
      rateMinor: group.unitPriceMinor ?? '0',
      amountMinor: group.amountMinor,
      hourly,
      unitLabel: group.unit ? unitText(group.unit) : '',
      workerCount: group.workerCount ?? 1,
      sourceIds: group.sourceIds ?? [],
      quantityText: hourly ? `${hours(minutes)} h` : `${group.units} ${group.unit ? unitText(group.unit) : ''}`,
      edited,
      group,
    };
  }

  /** Every editor of a row opens under it; focus comes back to the row's Edit button. */
  function openHourTypeLine(line: EditableLine): void {
    lineEditError = '';
    lineNotice = null;
    editing = editing === line.id ? '' : line.id;
  }
  function openLaborLine(line: EditableLine): void {
    lineEditError = '';
    lineNotice = null;
    if (line.group) openLine(line.group);
  }
  async function closeLineEditor(id: string): Promise<void> {
    editing = '';
    lineEditError = '';
    await tick();
    quickRoot?.querySelector<HTMLElement>(`[data-line-edit-open="${CSS.escape(id)}"]`)?.focus();
  }

  async function applyLineEdit(line: EditableLine, result: InvoiceLineEditorResult): Promise<void> {
    if (lineSaving) return;
    currencyNotice = '';
    const workerId = line.group?.workerId;
    const category = line.group?.category ?? null;
    const before = { overrides: JSON.parse(JSON.stringify(overrides)) as Overrides, originals: lineOriginals };
    if (!line.key) {
      // Engine without line edits: the rate / hours of this person's line, as before.
      if (!workerId) return;
      setPersonOverride(workerId, category, {
        ...(result.rateMinor !== line.rateMinor ? { rate: undefined, rateMinor: result.rateMinor } : {}),
        ...(line.hourly && result.minutes !== line.minutes ? { billedHours: undefined, billedMinutes: result.minutes } : {}),
      });
    } else {
      const existing = lineEditOf(line.key, line.sourceIds);
      const original =
        lineOriginals[line.id] ??
        (existing ? null : { description: line.description.trim(), minutes: line.minutes, rateMinor: line.rateMinor });
      const base = original ?? { description: line.description.trim(), minutes: line.minutes, rateMinor: line.rateMinor };
      const next: InvoiceLineEdit = {
        // Edited before this page knew the original values: keep the earlier changes.
        ...(original ? {} : existing),
        key: line.key,
        layout: lineGrouping,
        sourceIds: existing?.sourceIds?.length ? existing.sourceIds : line.sourceIds,
      };
      if (original) {
        if (result.description !== original.description) next.description = result.description;
        if (result.rateMinor !== original.rateMinor) next.rateMinor = result.rateMinor;
        if (line.hourly && result.minutes !== original.minutes) next.billedMinutes = result.minutes;
      } else {
        if (result.description !== base.description) next.description = result.description;
        if (result.rateMinor !== base.rateMinor) next.rateMinor = result.rateMinor;
        if (line.hourly && result.minutes !== base.minutes) next.billedMinutes = result.minutes;
      }
      // While converted, a typed rate is in the invoice's currency (sent with it, fx-api.md).
      if (next.rateMinor !== undefined && overrides.fx) next.currency = overrides.fx.currency;
      else delete next.currency;
      if (original && !lineOriginals[line.id]) lineOriginals = { ...lineOriginals, [line.id]: original };
      const changed = next.description !== undefined || next.rateMinor !== undefined || next.billedMinutes !== undefined;
      const others = (overrides.lines ?? []).filter((item) => !sameRow(item, line.key, line.sourceIds));
      overrides = { ...overrides, lines: changed ? [...others, next] : others };
      // One change per field: the line edit replaces this person's invoice-only rate / hours.
      if (workerId) {
        setPersonOverride(workerId, category, {
          ...(next.rateMinor !== undefined ? { rate: undefined, rateMinor: undefined } : {}),
          ...(next.billedMinutes !== undefined ? { billedHours: undefined, billedMinutes: undefined } : {}),
        });
      }
    }
    lineSaving = true;
    lineEditError = '';
    await loadPreview();
    lineSaving = false;
    if (overrideError || previewFailed) {
      lineEditError = li('editFailed', { reason: overrideError || t('previewFailed') });
      if (previewFailed) {
        overrides = before.overrides;
        lineOriginals = before.originals;
        void loadPreview();
      }
      return;
    }
    await closeLineEditor(line.id);
  }

  async function resetLineEdit(line: EditableLine): Promise<void> {
    if (line.key) {
      overrides = {
        ...overrides,
        lines: (overrides.lines ?? []).filter((item) => !sameRow(item, line.key, line.sourceIds)),
      };
      const { [line.id]: _dropped, ...rest } = lineOriginals;
      lineOriginals = rest;
    }
    if (line.group?.workerId && (line.group.overrideRate || line.group.overrideHours)) {
      const clear = { rate: undefined, rateMinor: undefined, billedHours: undefined, billedMinutes: undefined };
      setPersonOverride(line.group.workerId, line.group.category ?? null, clear);
      setPersonOverride(line.group.workerId, null, clear);
    }
    editing = '';
    lineNotice = null;
    await loadPreview();
    await tick();
    quickRoot?.querySelector<HTMLElement>(`[data-line-edit-open="${CSS.escape(line.id)}"]`)?.focus();
  }

  /** Rows the invoice would keep if this one went (hours of the layout on screen, extras, expenses). */
  function linesLeftWithout(): number {
    const hourRows = lineGrouping === 'hour_type' && shown?.hourTypeRows ? shown.hourTypeRows.length : labor.length;
    return hourRows - 1 + fees.length + expenses.length;
  }

  async function removeLine(line: EditableLine): Promise<void> {
    if (!line.sourceIds.length || lineSaving) return;
    if (linesLeftWithout() <= 0) {
      lineNotice = { id: line.id, text: li('lastLine') };
      return;
    }
    lineNotice = null;
    // A record split over two rows (e.g. regular + overtime of one day) leaves with both.
    const removing = new Set(line.sourceIds);
    const visible = lineGrouping === 'hour_type' && shown?.hourTypeRows
      ? shown.hourTypeRows.map((row) => hourTypeLine(row))
      : labor.map((group) => laborLine(group));
    const shared = visible
      .filter((other): other is EditableLine => Boolean(other) && other!.id !== line.id)
      .filter((other) => other.sourceIds.some((id) => removing.has(id)))
      .map((other) => other.name);
    const before = { leaveOut, removedLines };
    removedLines = [
      ...removedLines,
      { id: line.id, name: line.name, detail: line.quantityText, amountMinor: line.amountMinor, sourceIds: line.sourceIds },
    ];
    leaveOut = { ...leaveOut, sources: [...new Set([...(leaveOut.sources ?? []), ...line.sourceIds])] };
    if (editing === line.id || (line.group && editing === lineKey(line.group))) editing = '';
    lineSaving = true;
    await loadPreview();
    lineSaving = false;
    if (previewFailed || overrideError) {
      const reason = overrideError || t('previewFailed');
      leaveOut = before.leaveOut;
      removedLines = before.removedLines;
      overrideError = '';
      await loadPreview();
      lineNotice = { id: line.id, text: li('editFailed', { reason }) };
      return;
    }
    if (shared.length) lineNotice = { id: '__all', text: li('removedShared', { names: shared.join(', ') }) };
    await tick();
    quickRoot?.querySelector<HTMLElement>(`[data-line-undo-remove="${CSS.escape(line.id)}"]`)?.focus();
  }

  async function undoRemoveLine(id: string): Promise<void> {
    removedLines = removedLines.filter((row) => row.id !== id);
    const keep = new Set(removedLines.flatMap((row) => row.sourceIds));
    leaveOut = { ...leaveOut, sources: [...keep] };
    lineNotice = null;
    await loadPreview();
    await tick();
    quickRoot?.querySelector<HTMLElement>(`[data-line-edit-open="${CSS.escape(id)}"]`)?.focus();
  }

  /** "Invoice lines" changed: edits of the other layout wait (sent again when switched back). */
  function changeLayout(next: 'worker' | 'detailed' | 'hour_type'): void {
    const from = lineBucket(lineGrouping);
    chosenLayout = next;
    editing = '';
    lineNotice = null;
    lineEditError = '';
    if (lineBucket(next) !== from && overrides.lines?.length) schedulePreview(0);
  }
  const otherLayoutEdits = $derived.by(() => {
    const bucket = lineBucket(lineGrouping);
    const waiting = (overrides.lines ?? []).filter((line) => lineBucket(line.layout) !== bucket);
    if (!waiting.length) return null;
    const layout = waiting[0]!.layout;
    return {
      count: waiting.length,
      layout: lg(layout === 'hour_type' ? 'byType' : layout === 'detailed' ? 'byDay' : 'label'),
    };
  });

  function openTax(): void {
    if (editing === 'tax') {
      editing = '';
      return;
    }
    editing = 'tax';
    const current = overrides.tax
      ? overrides.tax.mode === 'exempt'
        ? 'none'
        : overrides.tax.taxProfileId
      : (preview?.streamTaxProfileId ?? 'none');
    taxEdit = { choice: current, scope: 'invoice', error: '', saving: false, note: '', newName: '', newPercent: '' };
  }

  async function applyTax(): Promise<void> {
    if (!preview || taxEdit.saving) return;
    taxEdit.saving = true;
    taxEdit.error = '';
    try {
      if (taxEdit.choice === 'new') {
        const percent = taxEdit.newPercent.trim().replace(',', '.');
        if (!taxEdit.newName.trim() || !/^\d{1,3}(?:\.\d{1,2})?$/u.test(percent)) {
          taxEdit.error = t('taxNewInvalid');
          return;
        }
        // Basis points from the typed percentage (text → integer, no money involved).
        const [whole, fraction = ''] = percent.split('.');
        const basisPoints = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
        const created = (await run('setTax', {
          scope: taxEdit.scope,
          tax: { name: taxEdit.newName.trim(), basisPoints },
        })) as RunResult & { result?: { taxProfileId?: string | null; effectiveFrom?: string; split?: boolean } };
        if (!created.success || !created.result?.taxProfileId) {
          taxEdit.error = quickInvoiceFormat(locale, 'fixFailed', { reason: created.detail || created.message || created.code || '—' });
          return;
        }
        if (taxEdit.scope === 'invoice') {
          overrides = { ...overrides, tax: { mode: 'profile', taxProfileId: created.result.taxProfileId } };
          await loadPreview();
        } else if (created.result.split && created.result.effectiveFrom)
          taxEdit.note = quickInvoiceFormat(locale, 'taxSplitDone', { date: dateText(created.result.effectiveFrom) });
        editing = '';
        return;
      }
      if (taxEdit.scope === 'invoice') {
        const streamTax = preview.streamTaxProfileId ?? 'none';
        overrides = {
          ...overrides,
          tax:
            taxEdit.choice === streamTax
              ? null
              : taxEdit.choice === 'none'
                ? { mode: 'exempt' }
                : { mode: 'profile', taxProfileId: taxEdit.choice },
        };
        await loadPreview();
        editing = '';
        return;
      }
      const result = (await run('setTax', {
        scope: 'fromPeriod',
        tax: taxEdit.choice === 'none' ? { none: true } : { profileId: taxEdit.choice },
      })) as RunResult & { result?: { effectiveFrom?: string; split?: boolean } };
      if (!result.success) {
        taxEdit.error = quickInvoiceFormat(locale, 'fixFailed', { reason: result.detail || result.message || result.code || '—' });
        return;
      }
      overrides = { ...overrides, tax: null };
      taxEdit.note = result.result?.split && result.result.effectiveFrom
        ? quickInvoiceFormat(locale, 'taxSplitDone', { date: dateText(result.result.effectiveFrom) })
        : t('saved');
      await loadPreview();
      editing = '';
    } finally {
      taxEdit.saving = false;
    }
  }

  const overrideCount = $derived(
    overrides.people.length +
      (overrides.tax ? 1 : 0) +
      (overrides.extras?.length ?? 0) +
      (overrides.lines?.filter((line) => lineBucket(line.layout) === lineBucket(lineGrouping)).length ?? 0) +
      removedLines.length,
  );

  // R3 "Days on this invoice": add or remove per diem / allowance days.
  const dx = (key: InvoiceExtraDaysCopyKey, params: Record<string, string | number> = {}) =>
    invoiceExtraDaysText(locale, key, params);
  // One key per named item (R1): its kind, or 'other:<name>'.
  type ExtraItemRef = { itemKind: string; itemName?: string };
  const itemKeyOf = (item: ExtraItemRef) =>
    item.itemKind === 'other' ? `other:${(item.itemName ?? '').trim().toLowerCase()}` : item.itemKind;
  const groupItem = (group: Group): ExtraItemRef | null => {
    if (!group.extraKind) return null;
    const itemKind = group.extraItemKind ?? (group.extraKind === 'per_diem' ? 'per_diem' : 'safety');
    return itemKind === 'other' ? { itemKind, itemName: group.extraItemName ?? '' } : { itemKind };
  };
  const groupItemKey = (group: Group) => {
    const item = groupItem(group);
    return item ? itemKeyOf(item) : '';
  };
  const extraKey = (workerId: string, itemKey: string) => `extra:${workerId}:${itemKey}`;
  let extraEdit = $state({ add: [] as string[], remove: [] as string[], newDay: '', reason: '', error: '' });
  const extraAdjustment = (workerId: string, itemKey: string) =>
    (overrides.extras ?? []).find((item) => item.workerId === workerId && itemKeyOf(item) === itemKey);

  function openExtraDays(group: Group): void {
    if (!group.workerId || !group.extraKind) return;
    const key = extraKey(group.workerId, groupItemKey(group));
    if (editing === key) {
      editing = '';
      return;
    }
    const current = extraAdjustment(group.workerId, groupItemKey(group));
    editing = key;
    extraEdit = {
      add: [...(current?.addDays ?? [])],
      remove: [...(current?.removeDays ?? [])],
      newDay: '',
      reason: current?.reason ?? '',
      error: '',
    };
  }

  /** The days the edited line would charge: the line's days, less removed, plus added. */
  function extraEditDays(group: Group): Array<{ day: string; removed: boolean; added: boolean }> {
    const days = new Set([...(group.unitList ?? []), ...extraEdit.add, ...extraEdit.remove]);
    return [...days].sort().map((day) => ({
      day,
      removed: extraEdit.remove.includes(day),
      added: extraEdit.add.includes(day),
    }));
  }

  function toggleExtraDay(day: string): void {
    if (extraEdit.add.includes(day)) extraEdit.add = extraEdit.add.filter((item) => item !== day);
    else if (extraEdit.remove.includes(day)) extraEdit.remove = extraEdit.remove.filter((item) => item !== day);
    else extraEdit.remove = [...extraEdit.remove, day].sort();
  }

  function addExtraDay(): void {
    const day = extraEdit.newDay;
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(day)) return;
    if (extraEdit.remove.includes(day)) extraEdit.remove = extraEdit.remove.filter((item) => item !== day);
    else if (!extraEdit.add.includes(day)) extraEdit.add = [...extraEdit.add, day].sort();
    extraEdit.newDay = '';
  }

  async function applyExtraDays(group: Group, undo = false): Promise<void> {
    const item = groupItem(group);
    if (!group.workerId || !item) return;
    await setExtraDays(group.workerId, item, undo ? null : extraEdit);
  }

  async function setExtraDays(
    workerId: string,
    item: ExtraItemRef,
    value: { add: string[]; remove: string[]; reason: string } | null,
  ): Promise<void> {
    extraEdit.error = '';
    const key = itemKeyOf(item);
    const others = (overrides.extras ?? []).filter(
      (candidate) => !(candidate.workerId === workerId && itemKeyOf(candidate) === key),
    );
    const changed = Boolean(value && (value.add.length || value.remove.length));
    const next =
      value && changed
        ? [
            ...others,
            {
              workerId,
              itemKind: item.itemKind,
              ...(item.itemKind === 'other' ? { itemName: item.itemName ?? '' } : {}),
              addDays: [...value.add],
              removeDays: [...value.remove],
              reason: value.reason.trim(),
            },
          ]
        : others;
    overrides = { ...overrides, extras: next.length ? next : undefined };
    await loadPreview();
    if (overrideError) extraEdit.error = overrideError;
    else editing = '';
  }

  // Hotel nights on this invoice (owner decision 2026-12-05): + / − nights.
  let nightsEdit = $state({ workerId: '', change: 0, reason: '', error: '' });
  function openNights(): void {
    if (editing === 'nights') {
      editing = '';
      return;
    }
    const people = preview?.components ?? [];
    const workerId = people[0]?.workerId ?? '';
    const current = extraAdjustment(workerId, 'hotel');
    editing = 'nights';
    nightsEdit = {
      workerId,
      change: (current?.addNights ?? 0) - (current?.removeNights ?? 0),
      reason: current?.reason ?? '',
      error: '',
    };
  }
  function pickNightsPerson(workerId: string): void {
    const current = extraAdjustment(workerId, 'hotel');
    nightsEdit = {
      workerId,
      change: (current?.addNights ?? 0) - (current?.removeNights ?? 0),
      reason: current?.reason ?? nightsEdit.reason,
      error: '',
    };
  }
  async function setNights(workerId: string, change: number, reason: string): Promise<void> {
    nightsEdit.error = '';
    if (!workerId) return;
    const others = (overrides.extras ?? []).filter(
      (candidate) => !(candidate.workerId === workerId && itemKeyOf(candidate) === 'hotel'),
    );
    const next =
      change !== 0
        ? [
            ...others,
            {
              workerId,
              itemKind: 'hotel',
              addDays: [],
              removeDays: [],
              ...(change > 0 ? { addNights: change } : { removeNights: -change }),
              reason: reason.trim(),
            },
          ]
        : others;
    overrides = { ...overrides, extras: next.length ? next : undefined };
    await loadPreview();
    if (overrideError) nightsEdit.error = overrideError;
    else if (editing === 'nights') editing = '';
  }

  /** "Per diem, Ana: 7 days instead of 6" rows of the "changed for this invoice" box. */
  const extraRows = $derived(
    (overrides.extras ?? []).map((item) => {
      if (item.addNights || item.removeNights)
        return {
          item,
          text: dx('nightsRow', {
            item: extraItemDisplayName(locale, item.itemKind, item.itemName),
            name: preview?.components?.find((person) => person.workerId === item.workerId)?.name ?? '',
            change: item.addNights ? `+${item.addNights}` : `−${item.removeNights}`,
          }),
        };
      const group = shown?.groups.find(
        (candidate) => candidate.workerId === item.workerId && groupItemKey(candidate) === itemKeyOf(item),
      );
      const count = group?.units ?? 0;
      const name =
        group?.label ?? preview?.components?.find((person) => person.workerId === item.workerId)?.name ?? '';
      return {
        item,
        text: dx('daysRow', {
          item: extraItemDisplayName(locale, item.itemKind, item.itemName),
          name,
          count,
          before: Math.max(0, count - item.addDays.length + item.removeDays.length),
        }),
      };
    }),
  );

  function focusFirstBlocking(): void {
    const target = document.querySelector<HTMLElement>(
      '[data-attention-blocks="create"], [data-attention-blocks="issue"]',
    );
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target?.querySelector<HTMLElement>('input, button, select, textarea')?.focus({ preventScroll: true });
  }

  function attentionText(item: AttentionItem): string {
    return (
      item.message ??
      quickInvoiceWarningText(locale, {
        code: item.code ?? '',
        count: item.totalCount,
        minutes: item.minutes ?? 0,
        // currency_closed_days: the day the project currency starts and the one before it.
        params: (item as AttentionItem & { params?: { day: string; currency: string; projectCurrency: string } }).params,
      }) ??
      translate(billingReadinessMessageKey(item.code ?? ''))
    );
  }

  const money = (minor: string | null | undefined) =>
    minor === null || minor === undefined ? '—' : journeyMoney(minor, preview?.currency ?? '', locale);
  let profitOpen = $state<string | null>(null);
  const profitPercent = (bps: string | null) =>
    bps === null
      ? '—'
      : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(Number(bps) / 10_000);
  /** "Pay · Izac Andrade · 63 h x 30.00 EUR = 1,890.00 EUR" (plan 12 4.17), in the line's currency. */
  const profitLineText = (group: NonNullable<Preview['profit']>['groups'][number]) => {
    const amount = journeyMoney(group.amountMinor, group.currency, locale);
    const unit = group.unitMinor === null ? '' : journeyMoney(group.unitMinor, group.currency, locale);
    const minutes = Number(group.quantity);
    const h = minutes % 60 === 0 ? String(minutes / 60) : hours(minutes);
    const name = group.workerName ?? '';
    if (['hours', 'overtime', 'double_time', 'travel'].includes(group.kind) && group.unitMinor !== null)
      return moneyText(locale, 'linePay', { name, hours: h, rate: unit, amount });
    if (group.kind === 'pay_rounding') return moneyText(locale, 'lineRounding', { time: hours(minutes), amount });
    if (group.kind === 'extra')
      return moneyText(locale, 'lineExtra', {
        item: group.extraKind
          ? extraItemDisplayName(locale, group.extraKind, group.name)
          : moneyText(locale, 'kindSafety'),
        name,
        qty: group.quantity,
        unit,
        amount,
      });
    if (group.kind === 'expense_refund')
      return moneyText(locale, 'lineRefund', { name, description: group.name ?? '', amount });
    return `${moneyText(locale, 'kindExpense')} · ${group.name ?? ''} = ${amount}`;
  };
  /** Display only ("37:30"); hour inputs (hoursText/parseHours) stay decimal. */
  const hours = (minutes: number) => clockHoursFromMinutes(minutes);
  // The server sends the stored category code ("regular"); show its name in the page
  // language ("Work" / "Trabajo" / "Trabalho"), plus the billing unit when not hourly.
  const groupDetail = (group: { kind: string; detail: string; category?: string; unit?: string }) =>
    group.kind === 'labor' && group.category
      ? [
          translateControlledValue(locale, 'timeCategory', group.category),
          group.unit && group.unit !== 'hourly'
            ? translateControlledValue(locale, 'billingStream', group.unit)
            : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : group.detail;
  const dateText = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}/.test(value)) return value;
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
  };
  const rangeText = (start: string, end: string) => `${dateText(start)} – ${dateText(end)}`;
  const cadenceText = (cadence: string) =>
    (
      {
        weekly: t('cadence_weekly'),
        every_14_days: t('cadence_every_14_days'),
        semi_monthly: t('cadence_semi_monthly'),
        monthly: t('cadence_monthly'),
        milestone: t('cadence_milestone'),
      } as Record<string, string>
    )[cadence] ?? t('cadence_manual');
  const streamLabel = (stream: Stream) =>
    `${t(`stream_${stream.streamType}` as QuickInvoiceCopyKey) ?? stream.streamType} · ${cadenceText(stream.cadence)} · ${dateText(stream.effectiveFrom)} → ${stream.effectiveTo ? dateText(stream.effectiveTo) : '…'}`;

  function fixHref(warning: Warning): string | null {
    const portal = `${base}/app`;
    const project = encodeURIComponent(projectId);
    const period = preview ? { start: preview.periodStart, end: preview.periodEnd } : undefined;
    const lang = `lang=${locale}`;
    switch (warning.fix) {
      case 'time':
        return `${portal}${billingReadinessReviewPath(['pending_time_submission'], projectId, period)}&${lang}`;
      case 'approvals':
        return `${portal}${billingReadinessReviewPath(['pending_time_approval'], projectId, period)}&${lang}`;
      case 'finance_approvals':
        return `${portal}${billingReadinessReviewPath(['pending_time_finance_review'], projectId, period)}`;
      case 'expenses':
        return `${portal}${billingReadinessReviewPath(['pending_expense_approval'], projectId, period)}&${lang}`;
      case 'expense_classification':
        return `${portal}${billingReadinessReviewPath(['missing_expense_classification'], projectId, period)}`;
      case 'rates':
        return `${portal}/projects/${project}?tab=billing&billingStep=people&${lang}#project-person-conditions`;
      case 'overtime':
        // The project's Overtime card (Settings › Overtime) sets the project-wide price; a
        // person's own price stays in Team › Extras (owner request 2026-12-03).
        return `${portal}/projects/${project}?tab=settings&group=overtime&${lang}#project-overtime`;
      case 'finance':
        return `${portal}/finance?view=commercial&project=${project}&${lang}`;
      case 'issuer_authority':
        return `${portal}/finance?view=commercial&project=${project}&${lang}#project-issuing-authority`;
      case 'numbering':
        return role === 'owner_admin' && preview?.issuerLegalEntityId
          ? `${portal}/billing?view=setup&setup=numbering&numberingEntity=${encodeURIComponent(preview.issuerLegalEntityId)}&${lang}#billing-numbering-policy`
          : null;
      case 'issuer_settings':
        return preview?.issuerLegalEntityId
          ? `${portal}/billing?view=setup&issuerSettings=${encodeURIComponent(preview.issuerLegalEntityId)}&${lang}#issuer-document-settings`
          : null;
      case 'project_po':
        return `${portal}/projects/${project}?tab=overview&${lang}`;
      case 'signoff':
        // T16: straight to period generation for this project and period.
        return `${portal}/reports?view=signoff&refresh=period&project=${project}${period ? `&from=${encodeURIComponent(period.start)}&to=${encodeURIComponent(period.end)}` : ''}&${lang}`;
      case 'billing_setup':
        return `${portal}/projects/${project}?tab=billing&${lang}#project-panel-billing`;
      case 'invoice':
        return preview?.openDrafts[0]
          ? `${portal}/billing/invoices/${encodeURIComponent(preview.openDrafts[0].id)}?${lang}`
          : null;
      default:
        return null;
    }
  }

  /** Hours / Expenses switch when the project bills them on separate streams for these dates. */
  const streamKinds = $derived.by(() => {
    if (!preview?.stream) return [] as Stream[];
    const all = [preview.stream, ...preview.alternatives].filter(
      (stream) =>
        // Milestones are invoiced by their own dates (suggested), so they are always offered.
        (stream.streamType === 'milestone' ||
          (['labor', 'expense'].includes(stream.streamType) &&
            stream.effectiveFrom <= preview!.periodEnd &&
            (!stream.effectiveTo || stream.effectiveTo >= preview!.periodStart))),
    );
    const byKind = new SvelteMap<string, Stream>();
    for (const stream of all) if (!byKind.has(stream.streamType) || stream.id === preview.stream.id) byKind.set(stream.streamType, stream);
    const order: Record<string, number> = { labor: 0, expense: 1, milestone: 2 };
    return [...byKind.values()].sort((a, b) => (order[a.streamType] ?? 9) - (order[b.streamType] ?? 9));
  });
  /** Records sent and not invoiced yet for these dates, per kind (shown on the switch). */
  function streamCount(streamType: string): number | null {
    const counts = preview?.streamCounts;
    if (!counts) return null;
    if (streamType === 'labor') return counts.time;
    if (streamType === 'expense') return counts.expense;
    return null;
  }
  /**
   * What the screen shows: exactly what will be invoiced. Only when nothing is invoiceable
   * yet does it show the projection ("If approved") of the entries the workers submitted.
   */
  const shown = $derived.by(() => {
    if (!preview) return null;
    if (preview.state === 'ready') return preview;
    return preview.projected?.state === 'ready' ? preview.projected : null;
  });
  const lineGrouping = $derived(chosenLayout ?? shown?.defaultLineGrouping ?? 'worker');
  const labor = $derived(shown?.groups.filter((g) => g.kind === 'labor') ?? []);
  const fees = $derived(shown?.groups.filter((g) => g.kind === 'fee' && !g.notBilledYet) ?? []);
  /** Line edit / remove buttons: off while anything re-prices or saves. */
  const lineDisabled = $derived(previewLoading || creating || issuing || fixing || lineSaving);
  const lateExtras = $derived(shown?.groups.filter((g) => g.kind === 'fee' && g.notBilledYet) ?? []);
  const expenses = $derived(shown?.groups.filter((g) => g.kind === 'expense') ?? []);
  const blocking = $derived(preview?.attention.filter((item) => item.blocks !== 'none') ?? []);
  const canIssue = $derived(Boolean(preview && preview.state === 'ready' && blocking.length === 0));
  const canSaveDraft = $derived(
    Boolean(preview && preview.state === 'ready' && !blocking.some((item) => item.blocks === 'create')),
  );
  const pendingLeftOut = $derived(
    preview?.projected && BigInt(preview.projected.includedPendingMinor) > 0n
      ? preview.projected.includedPendingMinor
      : null,
  );
  /** One invoice per PO (only when the amount shown is what would be created now). */
  const split = $derived(preview?.split && shown === preview ? preview.split : null);
  /** Expenses on a separate invoice: the expense invoice is created together with this one. */
  const companionReady = $derived(
    Boolean(preview?.expenseChoice?.separate && preview.companion?.state === 'ready' && shown === preview),
  );
  /** The choice is offered when these dates have expenses (or the expense invoice has any). */
  const expenseChoiceShown = $derived(
    Boolean(
      preview?.expenseChoice &&
        preview.state !== 'existing' &&
        (preview.expenseChoice.hasProjectExpenses || preview.expenseChoice.openCount > 0 || (preview.companion && preview.companion.state !== 'empty')),
    ),
  );
  const pairTotal = $derived(
    companionReady && preview
      ? (BigInt(split ? split.totalMinor : preview.totalMinor) + BigInt(preview.companion!.totalMinor)).toString()
      : null,
  );
  /** "Already on an invoice" still offers the one-step expense setup (nothing else to fix there). */
  const existingExpenseSetup = $derived(
    preview?.state === 'existing' ? preview.attention.filter((item) => item.kind === 'expenseSetup') : [],
  );
  const datesAdjusted = $derived(
    Boolean(preview && (preview.periodStart !== periodStart || preview.periodEnd !== periodEnd)),
  );

  onMount(async () => {
    try {
      const response = await fetch(api, { headers: { accept: 'application/json' } });
      const body = (await response.json()) as { projects?: Project[] };
      if (!response.ok || !body.projects) throw new Error('projects failed');
      projects = body.projects;
      if (initialProjectId && projects.some((candidate) => candidate.id === initialProjectId)) {
        chooseProject(initialProjectId);
        const wanted = initialStreamType
          ? projects
              .find((candidate) => candidate.id === initialProjectId)
              ?.streams.find((candidate) => candidate.streamType === initialStreamType)
          : undefined;
        if (wanted) {
          streamOverride = wanted.id;
          autoStream = false;
        }
        // Prefilled scope (e.g. replacing a void invoice): exactly these dates and stream.
        if (initialPeriodStart && initialPeriodEnd && initialPeriodStart <= initialPeriodEnd) {
          const stream = projects
            .find((candidate) => candidate.id === initialProjectId)
            ?.streams.find((candidate) => candidate.id === initialBillingRuleId);
          streamOverride = stream ? stream.id : '';
          if (stream) autoStream = false;
          const params = new URLSearchParams(location.search);
          if (params.get('newInvoice') === '1' && params.get('project') === initialProjectId) {
            for (const [param, type] of [['focusHour', 'time'], ['focusExpense', 'expense']] as const) {
              const id = params.get(param);
              if (!id || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/u.test(id)) continue;
              focusRecord = { type, id };
              if (type === 'time') focusHour = id;
              break;
            }
          }
          autoPeriod = false;
          choiceId = 'custom';
          periodStart = initialPeriodStart;
          periodEnd = initialPeriodEnd;
          schedulePreview(0);
        }
      }
    } catch {
      projectsFailed = true;
    } finally {
      projectsLoading = false;
    }
  });
  onDestroy(() => {
    controller?.abort();
    clearTimeout(debounce);
  });
</script>

<svelte:window onfocus={refreshReturnedExpense} />
<svelte:document onvisibilitychange={refreshReturnedExpense} />

{#snippet receiptAttention(pickerOnly: boolean)}
  {#if preview}
              <QuickInvoiceAttention
                {locale} {pickerOnly} {repeatCharges} onRepeatCharge={setRepeatCharge} onOpenReceipt={watchExpenseWindow}
                nothingToBill={preview.state === 'empty'}
                role={preview.capabilities.role || role}
                currency={preview.fx?.functionalCurrency ?? preview.currency}
                attention={pickerOnly ? [] : preview.state === 'existing' ? existingExpenseSetup : preview.attention}
                expenseRows={preview.expenseRows}
                client={preview.client}
                disabled={previewLoading || issuing || creating || termsSaving}
                bind:purchaseNo
                {run}
                {newKey}
                fixHref={(fix) => fixHref({ code: '', severity: 'info', count: 0, minutes: 0, fix: fix ?? null })}
                onInvoiceRate={invoiceRate}
                onExclude={setExcluded}
                onDecisionSaving={saving => termsSaving = saving}
                onDecisionSaved={async (row, change) => {
                  await setExcluded(row.ref.id, !(change.chargeClient ?? row.selected));
                  if (previewFailed) throw new Error(t('previewFailed'));
                }}
                otherText={attentionText}
                recordHref={(workerId) =>
                  `${base}/app${billingReadinessReviewPath(['pending_time_submission'], projectId, { start: preview!.periodStart, end: preview!.periodEnd })}&worker=${encodeURIComponent(workerId)}&lang=${locale}`}
              />
  {/if}
{/snippet}

{#snippet projectCharges()}
  {#if preview?.stream && preview.stream.streamType !== 'milestone'}
    <section class="quick-invoice__project-charges" data-quick-invoice-project-charges aria-label={t('expenses')}>
      <p>{t('receiptProjectScope')}</p>
      {#if repeatError}<p role="alert">{repeatError}</p>{/if}
      <a class="quick-invoice__link" href={`${base}/app/expenses?action=record-expense&project=${encodeURIComponent(projectId)}&lang=${locale}`}
        target="_blank" rel="noopener" onclick={watchExpenseWindow}>{t('addReceipt')}</a>
      <small>{t('returnToExpenseInvoice')}</small>
      {@render receiptAttention(true)}
      {#key projectId}
          {#if preview.state !== 'existing'}
            <InvoiceAssignmentExtrasEditor {projectId} {locale} {periodStart} disabled={previewLoading || creating || issuing || termsSaving}
              onSaving={value => termsSaving = value} onSaved={refreshAssignmentPreview} />
          {/if}
            <ProjectInvoiceExtraPicker {projectId} {locale} {termsRevision} {repeatCharges} onRepeatCharge={setRepeatCharge} busy={previewLoading || creating || issuing || termsSaving}
              includedUnits={(workerId, key) => [...(preview?.groups ?? []), ...(preview?.companion?.groups ?? [])]
                .filter((group) => group.workerId === workerId && groupItemKey(group) === key)
                .flatMap((group) => group.unitList ?? [])}
              adjustment={extraAdjustment}
              applyDays={async (workerId, item, change) => {
                await setExtraDays(workerId, item, change);
                return extraEdit.error;
              }}
              receipt={(id) => {
                const row = preview?.expenseRows.find((candidate) => candidate.ref.id === id);
                return row ? { selected: Boolean(row.selected), containingInvoice: row.containingInvoice ?? null, eligible: !row.locked && !row.rechargedToSupplier &&
                  (row.billingTreatment.startsWith('reimbursable') || row.billingTreatment === 'allowance_per_diem') } : null;
              }}
              applyNights={async (workerId, change, reason) => {
                await setNights(workerId, change, reason);
                return nightsEdit.error;
              }}
              applyLabel={t('apply')}
            />

      {/key}
    </section>
  {/if}
{/snippet}

{#snippet lineActions(line: EditableLine, expanded: boolean, open: () => void)}
  <span class="quick-invoice__line-actions">
    <button
      type="button"
      class="quick-invoice__line-action"
      aria-expanded={expanded}
      aria-label={li('editLine', { name: line.name })}
      disabled={lineDisabled}
      onclick={open}
      data-line-edit-open={line.id}
      data-quick-invoice-line-change
    >
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"
        ><path
          d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        /></svg
      >
      <span>{li('edit')}</span>
    </button>
    {#if line.sourceIds.length}
      <button
        type="button"
        class="quick-invoice__line-action quick-invoice__line-action--danger"
        aria-label={li('removeLine', { name: line.name })}
        disabled={lineDisabled}
        onclick={() => removeLine(line)}
        data-line-remove={line.id}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"
          ><path
            d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          /></svg
        >
        <span>{li('remove')}</span>
      </button>
    {/if}
  </span>
{/snippet}

{#snippet editedBadge(line: EditableLine)}
  <span class="quick-invoice__edited" data-line-edited={line.id}>
    <span class="quick-invoice__badge" data-quick-invoice-override>{li('editedBadge')}</span>
    <button
      type="button"
      class="quick-invoice__linkbtn quick-invoice__reset"
      aria-label={li('resetLine', { name: line.name })}
      disabled={lineDisabled}
      onclick={() => resetLineEdit(line)}
      data-line-reset={line.id}>{li('reset')}</button
    >
  </span>
{/snippet}

{#snippet lineNoticeRow(text: string)}
  <tr class="quick-invoice__edit-row">
    <td colspan="2"><p class="quick-invoice__amber" role="alert" data-line-notice>{text}</p></td>
  </tr>
{/snippet}

{#snippet streamSettingsLink()}
  {#if onStreamSettings && preview?.stream}
    <button
      type="button"
      class="quick-invoice__link"
      data-quick-invoice-stream-settings
      onclick={() => onStreamSettings?.(preview!.stream!.id)}>{t('streamSettings')}</button
    >
  {:else}
    <a
      class="quick-invoice__link"
      href={`${base}/app/projects/${encodeURIComponent(projectId)}?tab=billing&lang=${locale}#project-panel-billing`}
      data-quick-invoice-stream-settings>{t('streamSettings')}</a
    >
  {/if}
{/snippet}

{#snippet fxPanel(current: Preview)}
  <InvoiceFxPanel
    {locale}
    functionalCurrency={current.fx?.functionalCurrency ?? current.currency}
    applied={current.fx ?? null}
    issuerId={current.issuerLegalEntityId ?? null}
    rows={fxRows}
    disabled={previewLoading || creating || issuing || fixing}
    onApply={applyFx}
  />
{/snippet}

<div class="quick-invoice" data-quick-invoice bind:this={quickRoot}>
  <p class="quick-invoice__intro">{t('intro')}</p>
  {#if replacement}<p class="quick-invoice__muted" role="status" data-quick-invoice-replacement>{t('replacementPrefilled')}</p>{/if}
  <div class="quick-invoice__layout">
    <div class="quick-invoice__inputs">
      <section class="quick-invoice__step" aria-labelledby="quick-invoice-project">
        <h3 id="quick-invoice-project">{t('stepProject')}</h3>
        {#if project && !choosingProject}
          <div class="quick-invoice__chosen" data-quick-invoice-project={project.id}>
            <div>
              <strong>{project.number} · {project.name}</strong>
              <span>{project.client} · <QuickInvoiceCurrency {locale} {projectId} currency={project.currency} onChanged={onCurrencyChanged} issuerId={preview?.issuerLegalEntityId} openStream={onStreamSettings && preview?.stream ? () => onStreamSettings?.(preview!.stream!.id) : undefined} /></span>
            </div>
            <button
              type="button"
              class="secondary-button"
              onclick={() => {
                choosingProject = true;
              }}>{t('change')}</button
            >
          </div>
        {:else}
          <label class="quick-invoice__field">
            <span>{t('searchProject')}</span>
            <input
              type="search"
              bind:value={query}
              placeholder={t('searchPlaceholder')}
              autocomplete="off"
              data-quick-invoice-search
            />
          </label>
          {#if projectsLoading}
            <p class="quick-invoice__muted" role="status">{t('calculating')}</p>
          {:else if projectsFailed}
            <p role="alert">{t('previewFailed')}</p>
          {:else if filteredProjects.length === 0}
            <p class="quick-invoice__muted">{t('noProjects')}</p>
          {:else}
            <ul class="quick-invoice__projects" aria-label={t('searchProject')}>
              {#each filteredProjects as candidate (candidate.id)}
                <li>
                  <button
                    type="button"
                    class="quick-invoice__project"
                    aria-pressed={candidate.id === projectId}
                    onclick={() => chooseProject(candidate.id)}
                  >
                    <strong>{candidate.number} · {candidate.name}</strong>
                    <span
                      >{candidate.client} · {candidate.currency}{#if candidate.unbilledMinutes > 0}
                        {' '}· <b class="quick-invoice__unbilled"
                          >{hours(candidate.unbilledMinutes)} h {t('unbilled')}</b
                        >{/if}{#if !candidate.streams.length}
                        {' '}· <em>{t('noBillingSetup')}</em>{/if}</span
                    >
                  </button>
                </li>
              {/each}
            </ul>
          {/if}
        {/if}
      </section>

      {#if project && !choosingProject}
        <section class="quick-invoice__step" aria-labelledby="quick-invoice-period">
          <h3 id="quick-invoice-period">{t('stepPeriod')}</h3>
          <div class="quick-invoice__choices" role="group" aria-label={t('stepPeriod')}>
            {#each periodChoices as choice (choice.id)}
              <button
                type="button"
                class="quick-invoice__choice"
                aria-pressed={choiceId === choice.id}
                onclick={() => applyChoice(choice)}
              >
                <strong>{choice.label}</strong>
                <span>{rangeText(choice.start, choice.end)}</span>
              </button>
            {/each}
            <button
              type="button"
              class="quick-invoice__choice"
              aria-pressed={choiceId === 'custom'}
              onclick={() => (choiceId = 'custom')}
            >
              <strong>{t('custom')}</strong>
              <span>{choiceId === 'custom' ? rangeText(periodStart, periodEnd) : t('from') + ' / ' + t('to')}</span>
            </button>
          </div>
          {#if choiceId === 'custom'}
            <div class="quick-invoice__dates">
              <label class="quick-invoice__field">
                <span>{t('from')}</span>
                <input
                  type="date"
                  bind:value={periodStart}
                  oninput={applyCustom}
                  data-quick-invoice-from
                />
              </label>
              <label class="quick-invoice__field">
                <span>{t('to')}</span>
                <input
                  type="date"
                  bind:value={periodEnd}
                  min={periodStart}
                  oninput={applyCustom}
                  data-quick-invoice-to
                />
              </label>
            </div>
          {/if}
          {#if autoAdjusted && choiceId === 'custom'}
            <p class="quick-invoice__muted" data-quick-invoice-auto-dates>{t('autoDates')}</p>
          {/if}
          <p class="quick-invoice__muted quick-invoice__cadence" data-quick-invoice-cadence>
            {#if currentStream(project)}<span>{cadenceText(currentStream(project)!.cadence)}</span>{/if}
            {@render streamSettingsLink()}
          </p>
            <div class="quick-invoice__advanced-actions">
              {#if onAdvancedRecords && preview?.stream && ['labor', 'expense'].includes(preview.stream.streamType)}
                <button
                  type="button"
                  class="secondary-button"
                  onclick={() =>
                    onAdvancedRecords?.({
                      projectId,
                      billingRuleId: preview!.stream!.id,
                      periodStart: preview!.periodStart,
                      periodEnd: preview!.periodEnd,
                    })}>{t('pickRecords')}</button
                >
              {/if}
            </div>
        </section>
        {#if preview?.hourRecords?.length}
          <details data-invoice-hour-records>
            <summary>{t('hourRecords')} ({preview.hourRecords.length})</summary>
            <ul>{#each preview.hourRecords as source (source.id)}
              <li data-quick-hour-record={source.id}><p><strong>{source.workerName}</strong> · {source.date} · {hours(source.minutes ?? 0)} h · {translateControlledValue(locale,'timeCategory',source.category)}</p>
                {#if source.summary}<p>{source.summary}</p>{/if}
                <InvoiceHourActions {projectId} {source} {locale} role={preview.capabilities.role}
                  disabled={previewLoading || creating || issuing || termsSaving}
                  onSaving={value => termsSaving = value} onSaved={refreshAssignmentPreview} />
                {#if source.containingInvoice}
                  {#each source.repeatLines ?? [] as original (original.lineId)}
                    <InvoiceRepeatCharge sourceId={source.id} sourceName={original.description} {original}
                      invoiceNumber={source.containingInvoice.number} status={source.containingInvoice.state}
                      currency={preview.currency} {locale} {repeatCharges} onRepeatCharge={setRepeatCharge}
                      disabled={previewLoading || creating || issuing || termsSaving} />
                  {/each}
                {/if}
              </li>
            {/each}</ul>
          </details>
        {/if}
        {#if preview && preview.state !== 'existing' && preview.stream?.streamType !== 'milestone'}
          {#key projectId}
            <InvoiceWorkerRates {projectId} {locale} workers={preview.rateSources ?? []}
              disabled={previewLoading || creating || issuing || termsSaving} onSaving={value => termsSaving = value} onSaved={refreshAssignmentPreview} />
          {/key}
        {/if}
        <section class="quick-invoice__step quick-invoice__step--advanced" aria-label={t('advanced')}>
          <details class="quick-invoice__advanced" data-quick-invoice-advanced>
            <summary>{t('advanced')}</summary>
            <p class="quick-invoice__muted">{t('advancedHelp')}</p>
            {#if project.streams.length > 1}
              <label class="quick-invoice__field">
                <span>{t('stream')}</span>
                <select bind:value={streamOverride} onchange={() => schedulePreview(0)}>
                  <option value="">{t('streamAuto')}</option>
                  {#each project.streams as stream (stream.id)}
                    <option value={stream.id}>{streamLabel(stream)}</option>
                  {/each}
                </select>
              </label>
            {/if}
          </details>
        </section>
      {/if}
    </div>

    {#if project && !choosingProject}
      <section
        class="quick-invoice__amount"
        aria-labelledby="quick-invoice-amount"
        aria-busy={previewLoading}
        data-quick-invoice-state={preview?.state ?? (previewLoading ? 'loading' : 'idle')}
      >
        <h3 id="quick-invoice-amount">{t('stepAmount')}</h3>
        {#if doneInvoices.length}
          <div class="quick-invoice__done" role="status" data-quick-invoice-done={doneInvoices.length}>
            <strong
              >{doneKind === 'pairDrafts'
                ? e('doneDrafts')
                : doneKind === 'pairIssued'
                  ? e('doneIssued')
                  : quickInvoiceFormat(locale, doneKind === 'issued' ? 'splitIssued' : 'splitDrafts', {
                      count: doneInvoices.length,
                    })}</strong
            >
            <ul>
              {#each doneInvoices as done (done.invoiceId)}
                <li data-quick-invoice-done-item={done.label ?? ''}>
                  <a href={`${base}/app/billing/invoices/${encodeURIComponent(done.invoiceId)}?lang=${locale}`}
                    >{done.label ? `${done.label} · ` : ''}{done.number ?? t('draft')}</a
                  >
                  <span
                    >{done.purchaseNo ? `PO ${done.purchaseNo}` : done.label ? '' : '—'}{done.purchaseNo || !done.label
                      ? ' · '
                      : ''}<span class="ja-money">{journeyMoney(done.totalMinor, doneCurrency, locale)}</span></span
                  >
                </li>
              {/each}
            </ul>
            {#if doneKind === 'pairIssued' && doneInvoices.length === 2}
              {#key doneInvoices.map(invoice => invoice.invoiceId).join('|')}
                <QuickInvoiceEmailPair ids={doneInvoices.map(invoice => invoice.invoiceId)} {locale} {translate} />
              {/key}
            {/if}
          </div>
        {/if}
        {#if preview?.expenseChoice?.streams === 'labor_only' && preview.expenseChoice.hasProjectExpenses}
          <a class="quick-invoice__linkbtn" href={`${base}/app/projects/${encodeURIComponent(projectId)}?tab=settings&group=billing&lang=${locale}`}>{t('fix_billing_setup')}</a>
        {/if}
        {#if repeatCharges.length}
          <section aria-label={t('additionalCharges')} data-quick-invoice-repeat-selections>
            <h4>{t('additionalCharges')}</h4>
            <ul>{#each repeatCharges as charge (JSON.stringify([charge.invoiceId, charge.lineId, charge.unit]))}
              <li>{charge.reason}{charge.unit ? ' · ' + charge.unit : ''}
                <button type="button" class="quick-invoice__link" disabled={creating || issuing || previewLoading}
                  onclick={() => void setRepeatCharge(charge, false)}>{t('removeRepeat')}</button>
              </li>
            {/each}</ul>
          </section>
        {/if}
        {#if previewLoading && !preview}
          <p class="quick-invoice__muted" role="status">{t('calculating')}</p>
        {:else if previewFailed}
          <p role="alert">{t('previewFailed')}</p>
          <button type="button" class="secondary-button" onclick={() => schedulePreview(0)}
            >{t('retry')}</button
          >
        {:else if preview}
          <div class:quick-invoice__stale={previewLoading}>
            {#if preview.stream && streamKinds.length > 1}
              <div class="quick-invoice__choices quick-invoice__kinds" role="group" aria-label={t('stream')}>
                {#each streamKinds as kind (kind.id)}
                  <button
                    type="button"
                    class="quick-invoice__choice"
                    aria-pressed={preview.stream.id === kind.id}
                    onclick={() => {
                      streamOverride = kind.id;
                      schedulePreview(0);
                    }}
                    data-quick-invoice-stream={kind.streamType}
                    ><strong
                      >{t(`stream_${kind.streamType}` as QuickInvoiceCopyKey)}{#if streamCount(kind.streamType) !== null}<span
                          class="quick-invoice__kind-count"
                          data-quick-invoice-stream-count={streamCount(kind.streamType)}
                          >{streamCount(kind.streamType)}</span
                        >{/if}</strong
                    ></button
                  >
                {/each}
                <MetricExplanation label={t('explainStreamCounts')} text={quickInvoiceFormat(locale, 'streamCountScope', {
                  from: dateText(preview.periodStart), to: dateText(preview.periodEnd),
                })} />
              </div>
            {/if}
            {#if datesAdjusted}
              <p class="quick-invoice__muted" data-quick-invoice-dates-used>
                {t('datesUsed')}: {rangeText(preview.periodStart, preview.periodEnd)}
              </p>
            {/if}
            {#if currencyNotice}
              <p class="quick-invoice__currency-notice" role="status" data-quick-invoice-currency-cleared>{currencyNotice}</p>
            {/if}
            <!-- Converted but nothing to show (e.g. blocked): keep the way back to the project currency. -->
            {#if !shown && preview.fx && fxAllowed}{@render fxPanel(preview)}{/if}

            {#if shown}
              <div
                class="quick-invoice__total"
                data-quick-invoice-total={preview.totalMinor}
                data-quick-invoice-shown-total={shown.totalMinor}
              >
                <span>{preview.projected && shown === preview.projected ? t('ifApproved') : split ? t('amountHeadingSplit') : t('amountHeading')}</span>
                <strong><QuickInvoiceCurrency display={money(split ? split.totalMinor : shown.totalMinor)} {locale} {projectId} currency={preview.fx?.functionalCurrency ?? preview.currency} onChanged={onCurrencyChanged} issuerId={preview?.issuerLegalEntityId} openStream={onStreamSettings && preview?.stream ? () => onStreamSettings?.(preview!.stream!.id) : undefined} /></strong>
                <MetricExplanation label={t('explainTotal')} text={split
                  ? quickInvoiceFormat(locale, 'splitCalculation', { parts: split.parts.map(part => money(part.totalMinor)).join(' + '), total: money(split.totalMinor) })
                  : quickInvoiceFormat(locale, 'totalCalculation', { subtotal: money(shown.subtotalMinor), tax: money(shown.taxMinor), total: money(shown.totalMinor) })} />
                {#if preview.projected && BigInt(preview.projected.includedPendingMinor) > 0n}
                  <small data-quick-invoice-projected
                    >{shown === preview.projected
                      ? quickInvoiceFormat(locale, 'projected', { amount: money(preview.projected.includedPendingMinor) })
                      : quickInvoiceFormat(locale, 'projectedNotIncluded', { amount: money(preview.projected.includedPendingMinor) })}</small
                  >
                {/if}
              </div>
              {#if fxAllowed && (preview.fx || (shown === preview && preview.state === 'ready'))}{@render fxPanel(preview)}{/if}
              {#if shown !== preview.projected}
                {#each [{ id: 'main', profit: preview.profit, currency: preview.fx?.functionalCurrency ?? preview.currency }, { id: 'expense', profit: preview.companion?.profit, currency: preview.fx?.functionalCurrency ?? preview.companion?.currency ?? preview.currency }] as row (row.id)}
                {#if row.profit}
                {@const profit = row.profit}
                <div class="quick-invoice__profit" data-quick-invoice-profit={profit.profitMinor}>
                  {#if preview.companion?.profit}<strong>{row.id === 'expense' ? t('stream_expense') : t('stream_labor')}</strong>{/if}
                  {#if profit.noPay.length > 0}
                    <p class="quick-invoice__profit-warn" data-quick-invoice-no-pay>
                      {quickInvoiceFormat(locale, 'invoiceNoPay', { name: profit.noPay.join(', ') })}
                    </p>
                  {:else if profit.unconverted.length}
                    <p class="quick-invoice__profit-warn">{quickInvoiceFormat(locale, 'invoiceNoExchangeRate', { currencies: profit.unconverted.map((item) => item.currency).join(', ') })}</p>
                  {:else}
                    <p>
                      <strong
                        >{quickInvoiceFormat(locale, 'invoiceProfit', {
                          amount: journeyMoney(profit.profitMinor, row.currency, locale),
                          percent: profitPercent(profit.marginBps),
                        })}</strong
                      >
                      {#if profit.estimate}<span class="quick-invoice__profit-tag" title={moneyText(locale, 'estimateHelp')}
                          >{moneyText(locale, 'estimate')}</span
                        >{/if}
                      ·
                      <button
                        type="button"
                        class="quick-invoice__profit-toggle"
                        aria-expanded={profitOpen === row.id}
                        onclick={() => (profitOpen = profitOpen === row.id ? null : row.id)}
                        data-quick-invoice-profit-toggle
                        >{profitOpen === row.id ? moneyText(locale, 'hideCalc') : moneyText(locale, 'seeCalc')}</button
                      >
                    </p>
                  {/if}
                  {#if profit.workerExtrasWithHours}<p>{t('invoiceWorkerExtrasWithHours')}</p>{/if}
                  <small>{t('invoiceProfitNote')}</small>
                  {#if profitOpen === row.id && !profit.noPay.length && !profit.unconverted.length}
                    <dl class="quick-invoice__profit-calc" data-quick-invoice-profit-calc>
                      <dt>{moneyText(locale, 'income')}</dt>
                      <dd class="ja-money">{journeyMoney(profit.incomeMinor, row.currency, locale)}</dd>
                      <dt>{moneyText(locale, 'costTile')}</dt>
                      <dd class="ja-money">{journeyMoney(profit.costMinor, row.currency, locale)}</dd>
                      <dt>{moneyText(locale, 'profit')}</dt>
                      <dd class="ja-money">{journeyMoney(profit.profitMinor, row.currency, locale)}</dd>
                    </dl>
                    <ul class="quick-invoice__profit-lines">
                      {#each profit.groups as group (group.key)}
                        <li>
                          {profitLineText(group)}
                          {#if group.currency !== group.convertedCurrency && group.convertedMinor !== null}<small
                              >= <span class="ja-money">{journeyMoney(group.convertedMinor, group.convertedCurrency, locale)}</span></small
                            >{/if}
                        </li>
                      {/each}
                    </ul>
                  {/if}
                </div>
                {/if}
                {/each}
                {#if preview.combinedProfit}
                  <p data-quick-invoice-combined-profit={preview.combinedProfit.profitMinor}>
                    <strong>{quickInvoiceFormat(locale, 'invoiceProfitBoth', { amount: journeyMoney(preview.combinedProfit.profitMinor, preview.fx?.functionalCurrency ?? preview.currency, locale), percent: profitPercent(preview.combinedProfit.marginBps) })}</strong>
                    {#if preview.combinedProfit.estimate}<small>{moneyText(locale, 'estimate')}</small>{/if}
                  </p>
                {/if}
              {/if}
            {/if}

            {#if split}
              <div class="quick-invoice__split" data-quick-invoice-split={split.parts.length}>
                <strong>{quickInvoiceFormat(locale, 'splitTitle', { count: split.parts.length })}</strong>
                <small>{t('splitHelp')}</small>
                <ul>
                  {#each split.parts as part, index (index)}
                    <li data-quick-invoice-split-part={part.poKey ?? ''}>
                      <span
                        ><b>{part.purchaseNo ? `PO ${part.purchaseNo}` : t('splitNoPo')}</b>
                        · {part.people.map((person) => person.name).join(', ')}{part.people.some((person) => person.minutes)
                          ? ` · ${hours(part.people.reduce((total, person) => total + person.minutes, 0))} h`
                          : ''}</span
                      >
                      <strong class="ja-money">{money(part.totalMinor)}</strong>
                    </li>
                  {/each}
                </ul>
              </div>
            {/if}


            {#if (preview.state !== 'existing' && (preview.attention.length || shown)) || preview.expenseRows.length || existingExpenseSetup.length}
              {@render receiptAttention(false)}
            {/if}

            {#if !shown}{@render projectCharges()}{/if}

            {#if preview.components?.length && preview.state !== 'existing'}
              <fieldset class="quick-invoice__parts" data-quick-invoice-parts disabled={previewLoading || fixing}>
                <legend>{x('includeTitle')}</legend>
                <small>{x('includeHelp')}</small>
                <ul>
                  {#each preview.components as person (person.workerId)}
                    <li data-quick-invoice-person-parts={person.workerId}>
                      <strong>{person.name}</strong>
                      <span class="quick-invoice__part-list">
                        {#each PARTS as [part, label] (part)}
                          {#if person[part].available}
                            <label class="quick-invoice__part" class:quick-invoice__part--off={!person[part].included}
                              ><input
                                type="checkbox"
                                checked={person[part].included}
                                disabled={part === 'overtime' && !person.hours.included}
                                onchange={(event) =>
                                  setComponent(person.workerId, part, (event.currentTarget as HTMLInputElement).checked)}
                                data-quick-invoice-part={`${person.workerId}:${part}`}
                              />{x(label)}{#if !person[part].included}<small>{' '}· {x('leftOut')}</small>{/if}</label
                            >
                          {/if}
                        {/each}
                      </span>
                    </li>
                  {/each}
                </ul>
                {#if shown}
                  <p class="quick-invoice__parts-total" aria-live="polite" data-quick-invoice-parts-total>
                    {previewLoading ? x('updating') : `${x('previewTotal')}: ${money(split ? split.totalMinor : shown.totalMinor)}`}
                  </p>
                {/if}
              </fieldset>
            {/if}

            {#if expenseChoiceShown && preview.expenseChoice}
              {@const choice = preview.expenseChoice}
              <fieldset class="quick-invoice__expchoice" data-quick-invoice-expense-choice disabled={previewLoading || fixing || creating || issuing}>
                <legend>{e('title')}</legend>
                <label class="quick-invoice__expchoice-toggle"
                  ><input
                    type="checkbox"
                    checked={choice.separate}
                    disabled={Boolean(choice.blockedFrom)}
                    onchange={(event) => setExpensesSeparate((event.currentTarget as HTMLInputElement).checked)}
                    data-quick-invoice-expenses-separate
                  /><span
                    ><strong>{e('choiceLabel')}</strong><small
                      >{e(choice.separate ? 'separateHelp' : 'sameHelp')}{#if !choice.changesSetting}
                        {' '}· {expenseInvoiceSummary(locale, choice.setting, choice.source)}{/if}</small
                    ></span
                  ></label
                >
                {#if choice.changesSetting && choice.changeFrom}
                  <p class="quick-invoice__muted" data-quick-invoice-expense-choice-saved>
                    {e('choiceSaved', { date: dateText(choice.changeFrom) })}
                  </p>
                {/if}
                {#if choice.blockedFrom}
                  <p class="quick-invoice__muted" data-quick-invoice-expense-choice-blocked>
                    {e('choiceBlocked', { date: dateText(choice.blockedFrom) })}
                  </p>
                {/if}
                {#if choice.stayOpen && choice.openCount}
                  <p class="quick-invoice__amber">{e('choiceOpen', { count: choice.openCount })}</p>
                {/if}
                {#if choice.separate && preview.extrasChoice}
                  {@const extras = preview.extrasChoice}
                  <p class="quick-invoice__muted" data-quick-invoice-extras-placement={extras.placement}>
                    {e('extrasLabel')}: <strong>{e(extras.placement === 'hours' ? 'extrasHours' : 'extrasExpenses')}</strong>.
                    {e('extrasHelp')}
                    <button
                      type="button"
                      class="quick-invoice__linkbtn"
                      onclick={() => moveExtras(extras.placement === 'hours' ? 'expenses' : 'hours')}
                      data-quick-invoice-extras-move
                      >{e(extras.placement === 'hours' ? 'extrasToExpenses' : 'extrasToHours')}</button
                    >
                  </p>
                {/if}
              </fieldset>
            {/if}
            {#if shown && preview?.billTo}
              <label class="quick-invoice__expchoice">
                <span>{invoiceActionsText(locale, 'title')}</span>
                <input type="text" maxlength="120" bind:value={invoiceTitle} disabled={creating || issuing} />
              </label>
              <QuickInvoiceBillTo
                options={preview.billTo}
                {locale}
                disabled={creating || issuing}
                bind:officeChoice
                bind:recipientChoice
                onAddContact={addBillToContact}
              />
            {/if}
            {#if shown && labor.length}
              <fieldset class="quick-invoice__expchoice" data-quick-invoice-line-grouping disabled={creating || issuing}>
                <label>{lg('title')}
                  <select value={lineGrouping} onchange={(e) => changeLayout(e.currentTarget.value as typeof lineGrouping)} data-quick-invoice-line-layout>
                    <option value="hour_type">{lg('byType')}</option>
                    <option value="worker">{lg('label')}</option>
                    <option value="detailed">{lg('byDay')}</option>
                  </select>
                </label>
              </fieldset>
            {/if}
            {#if companionReady && shown}
              <h4 class="quick-invoice__invoice-heading" data-quick-invoice-first-heading>
                1 · {e('hoursInvoice')}
              </h4>
            {/if}
            {#if shown}
              <table class="quick-invoice__lines" aria-label={t('lines')}>
                <tbody>
                  {#if labor.length || removedLines.length}
                    <tr class="quick-invoice__group-row"><th colspan="2">{t('hours')}</th></tr>
                    {#if otherLayoutEdits}
                      <tr class="quick-invoice__edit-row">
                        <td colspan="2">
                          <p class="quick-invoice__muted" role="status" data-line-edit-layout-note>
                            {li('layoutKept', { count: otherLayoutEdits.count, layout: otherLayoutEdits.layout })}
                          </p>
                        </td>
                      </tr>
                    {/if}
                    {#each lineGrouping === 'hour_type' ? (shown.hourTypeRows ?? []) : [] as row, index (row.editKey ? `${row.editKey}#${(row.sourceIds ?? []).join(',')}` : `hour-type-${index}`)}
                      {@const line = shown === preview ? hourTypeLine(row) : null}
                      <tr data-quick-invoice-hour-type-row data-line-id={line?.id}>
                        <td><span class="quick-invoice__line-label">{line?.name ?? hourTypeName(row)}</span>
                          <small>{row.unit === 'hourly' ? hours(Math.round(row.quantity * 60)) + ' h' : row.quantity + ' ' + translateControlledValue(locale, 'billingStream', row.unit)} × {money(row.rate)}</small>
                          {#if line?.edited}{@render editedBadge(line)}{/if}
                          {#if line}{@render lineActions(line, editing === line.id, () => openHourTypeLine(line))}{/if}
                        </td>
                        <td class="quick-invoice__money">{money(row.amount)}</td>
                      </tr>
                      {#if line && lineNotice?.id === line.id}{@render lineNoticeRow(lineNotice.text)}{/if}
                      {#if line && editing === line.id}
                        <tr class="quick-invoice__edit-row">
                          <td colspan="2">
                            <InvoiceLineEditor
                              {locale}
                              idPrefix={`quick-invoice-line-edit-${index}`}
                              name={line.name}
                              currency={preview.currency}
                              unitLabel={line.unitLabel}
                              hourly={line.hourly}
                              description={line.description}
                              minutes={line.minutes}
                              rateMinor={line.rateMinor}
                              workerCount={line.workerCount}
                              saving={lineSaving}
                              disabled={lineDisabled}
                              error={lineEditError}
                              money={(minor) => money(minor)}
                              onApply={(result) => applyLineEdit(line, result)}
                              onCancel={() => closeLineEditor(line.id)}
                            />
                          </td>
                        </tr>
                      {/if}
                    {/each}
                    {#each lineGrouping === 'hour_type' && shown.hourTypeRows ? [] : labor as group, index (index)}
                      {@const key = lineKey(group)}
                      {@const line = shown === preview && lineGrouping !== 'hour_type' ? laborLine(group) : null}
                      <tr data-quick-invoice-line={key} data-line-id={line?.id}>
                        <td>
                          <span class="quick-invoice__line-label">{line?.name ?? group.label}</span>
                          <small
                            >{groupDetail(group)} · {hours(group.minutes)} h{#if group.unitPriceMinor}{` × ${money(group.unitPriceMinor)}`}{/if}{#if group.overrideHours && group.workedMinutes !== undefined}
                              {' '}· {quickInvoiceFormat(locale, 'lineWorked', { hours: hours(group.workedMinutes) })}{/if}</small
                          >
                          {#if line && (line.edited || group.overrideRate || group.overrideHours)}
                            {@render editedBadge(line)}
                          {:else if group.overrideRate || group.overrideHours}<span class="quick-invoice__badge" data-quick-invoice-override
                              >{t('invoiceOnlyBadge')}</span
                            >{/if}
                          {#if line}{@render lineActions(line, editing === key, () => openLaborLine(line))}{/if}
                        </td>
                        <td class="quick-invoice__money">
                          {money(group.amountMinor)}
                          {#if !line && group.workerId && group.unit === 'hourly' && shown === preview}
                            <button
                              type="button"
                              class="quick-invoice__change"
                              aria-expanded={editing === key}
                              aria-controls={`quick-invoice-edit-${index}`}
                              disabled={previewLoading || fixing}
                              onclick={() => openLine(group)}
                              data-quick-invoice-line-change>{t('lineChange')}</button
                            >
                          {/if}
                        </td>
                      </tr>
                      {#if line && lineNotice?.id === line.id}{@render lineNoticeRow(lineNotice.text)}{/if}
                      {#if editing === key}
                        <tr class="quick-invoice__edit-row">
                          <td colspan="2">
                            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
                            <div
                              class="quick-invoice__edit"
                              id={`quick-invoice-edit-${index}`}
                              role="group"
                              aria-label={quickInvoiceFormat(locale, 'lineChangeTitle', { name: group.label, detail: groupDetail(group) })}
                              onkeydown={(event) => {
                                if (event.key === 'Escape' && edit.scope === 'record') {
                                  event.preventDefault();
                                  void closeLineEditor(line?.id ?? '');
                                }
                              }}
                              data-quick-invoice-edit
                            >
                              {#if preview.capabilities.canCorrectHours && group.workerId && group.unit === 'hourly'}
                                <fieldset class="quick-invoice__scope">
                                  <legend class="quick-invoice__sr">{t('lineChange')}</legend>
                                  <label
                                    ><input type="radio" bind:group={edit.scope} value="invoice" data-quick-invoice-scope="invoice" />
                                    <span><strong>{t('scopeInvoice')}</strong><small>{t('scopeInvoiceHelp')}</small></span></label
                                  >
                                  <label
                                    ><input
                                      type="radio"
                                      bind:group={edit.scope}
                                      value="record"
                                      onchange={() => {
                                        if (!edit.entries.length) void loadEntries(group);
                                      }}
                                      data-quick-invoice-scope="record"
                                    />
                                    <span><strong>{t('scopeRecord')}</strong><small>{t('scopeRecordHelp')}</small></span></label
                                  >
                                </fieldset>
                              {/if}
                              {#if edit.scope === 'invoice' && line}
                                <InvoiceLineEditor
                                  {locale}
                                  idPrefix={`quick-invoice-line-edit-w${index}`}
                                  name={line.name}
                                  currency={preview.currency}
                                  unitLabel={line.unitLabel}
                                  hourly={line.hourly}
                                  description={line.description}
                                  allowDescription={Boolean(line.key)}
                                  minutes={line.minutes}
                                  rateMinor={line.rateMinor}
                                  workerCount={line.workerCount}
                                  workedText={group.workedMinutes !== undefined && group.workedMinutes !== group.minutes
                                    ? quickInvoiceFormat(locale, 'lineWorked', { hours: hours(group.workedMinutes) })
                                    : ''}
                                  saving={lineSaving}
                                  disabled={lineDisabled}
                                  error={lineEditError}
                                  money={(minor) => money(minor)}
                                  onApply={(result) => applyLineEdit(line, result)}
                                  onCancel={() => closeLineEditor(line.id)}
                                />
                              {:else}
                                <div class="quick-invoice__edit-fields">
                                  <label class="quick-invoice__field"
                                    ><span>{t('lineRate')} ({preview.currency}{t('perHour')})</span><input
                                      type="text"
                                      inputmode="decimal"
                                      autocomplete="off"
                                      bind:value={edit.rate}
                                      data-quick-invoice-edit-rate
                                    /></label
                                  >
                                  {#if edit.scope === 'invoice'}
                                    <label class="quick-invoice__field"
                                      ><span>{t('lineHours')}</span><input
                                        type="text"
                                        inputmode="decimal"
                                        autocomplete="off"
                                        bind:value={edit.hours}
                                        aria-describedby={`quick-invoice-worked-${index}`}
                                        data-quick-invoice-edit-hours
                                      /><small id={`quick-invoice-worked-${index}`}
                                        >{quickInvoiceFormat(locale, 'lineWorked', { hours: hours(group.workedMinutes ?? group.minutes) })}</small
                                      ></label
                                    >
                                  {/if}
                                </div>
                                {#if edit.scope === 'record'}
                                  {#if edit.loading}
                                    <p class="quick-invoice__muted" role="status">{t('entriesLoading')}</p>
                                  {:else}
                                    <ul class="quick-invoice__entries">
                                      {#each edit.entries as entry (entry.ref.id)}
                                        <li>
                                          <label class="quick-invoice__entry"
                                            ><span>{dateText(entry.date)}{#if entry.summary}<small>{` · ${entry.summary}`}</small>{/if}</span><input
                                              type="text"
                                              inputmode="decimal"
                                              autocomplete="off"
                                              aria-label={quickInvoiceFormat(locale, 'entryHours', { date: dateText(entry.date) })}
                                              bind:value={edit.entryHours[entry.ref.id]}
                                              data-quick-invoice-entry-hours={entry.ref.id}
                                            /><span aria-hidden="true">h</span></label
                                          >
                                        </li>
                                      {/each}
                                    </ul>
                                    <label class="quick-invoice__field"
                                      ><span>{t('correctionReason')}</span><textarea
                                        rows="2"
                                        maxlength="2000"
                                        bind:value={edit.reason}
                                        data-quick-invoice-correction-reason
                                      ></textarea></label
                                    >
                                  {/if}
                                {/if}
                                {#if edit.error}<p class="quick-invoice__error" role="alert">{edit.error}</p>{/if}
                                <div class="quick-invoice__edit-actions">
                                  <button
                                    type="button"
                                    class="primary-button"
                                    disabled={edit.saving || previewLoading}
                                    onclick={() => applyLine(group)}
                                    data-quick-invoice-edit-apply>{edit.saving ? t('saving') : t('apply')}</button
                                  >
                                  <button type="button" class="secondary-button" onclick={() => (line ? closeLineEditor(line.id) : (editing = ''))}>{t('cancel')}</button>
                                  {#if group.overrideRate || group.overrideHours}
                                    <button type="button" class="quick-invoice__linkbtn" onclick={() => undoLine(group)} data-quick-invoice-edit-undo
                                      >{t('undoInvoiceChange')}</button
                                    >
                                  {/if}
                                </div>
                              {/if}
                            </div>
                          </td>
                        </tr>
                      {/if}
                    {/each}
                    {#if lineNotice?.id === '__all'}{@render lineNoticeRow(lineNotice.text)}{/if}
                    {#each removedLines as removed (removed.id)}
                      <tr class="quick-invoice__removed-row" data-line-removed={removed.id}>
                        <td>
                          <span class="quick-invoice__line-label">{li('removed', { name: removed.name })}</span>
                          <small><span class="quick-invoice__struck">{removed.detail} · {money(removed.amountMinor)}</span> · {li('removedHelp')}</small>
                        </td>
                        <td class="quick-invoice__money">
                          <button
                            type="button"
                            class="quick-invoice__line-action"
                            aria-label={li('undoRemove', { name: removed.name })}
                            disabled={lineDisabled}
                            onclick={() => undoRemoveLine(removed.id)}
                            data-line-undo-remove={removed.id}
                          >
                            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"
                              ><path d="M9 14 4 9l5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /><path
                                d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              /></svg
                            >
                            <span>{li('undo')}</span>
                          </button>
                        </td>
                      </tr>
                    {/each}
                  {/if}
                  {#if fees.length}
                    <tr class="quick-invoice__group-row"><th colspan="2">{t('fees')}</th></tr>
                    {#each fees as group, index (index)}
                      {@const daysKey = group.workerId && group.extraKind ? extraKey(group.workerId, groupItemKey(group)) : ''}
                      <tr data-quick-invoice-extra={group.extraKind ? `${group.workerId}:${group.extraKind}` : undefined}>
                        <td>
                          <span class="quick-invoice__line-label">{group.label}</span>
                          {#if group.extraKind}<small
                              >{x(group.extraKind === 'per_diem' ? 'componentPerDiem' : 'componentAllowance')} · {group.units}
                              {x(group.extraBasis === 'month' ? (group.units === 1 ? 'month' : 'months') : group.units === 1 ? 'day' : 'days')}{#if group.unitPriceMinor}{` × ${money(group.unitPriceMinor)}`}{/if}</small
                            >
                            {#if group.workerId && extraAdjustment(group.workerId, groupItemKey(group))}<span
                                class="quick-invoice__badge"
                                data-quick-invoice-override>{t('invoiceOnlyBadge')}</span
                              >{/if}
                          {:else if group.count > 1 || group.minutes}<small
                              >{group.count}×{#if group.minutes}
                                {' '}· {hours(group.minutes)} h{/if}</small
                            >{/if}
                        </td>
                        <td class="quick-invoice__money">
                          {money(group.amountMinor)}
                          {#if daysKey && group.extraBasis === 'day' && shown === preview}
                            <button
                              type="button"
                              class="quick-invoice__change"
                              aria-expanded={editing === daysKey}
                              aria-controls={`quick-invoice-days-${index}`}
                              disabled={previewLoading || fixing}
                              onclick={() => openExtraDays(group)}
                              data-quick-invoice-days-change>{dx('changeDays')}</button
                            >
                          {/if}
                        </td>
                      </tr>
                      {#if daysKey && editing === daysKey}
                        <tr class="quick-invoice__edit-row">
                          <td colspan="2">
                            <div
                              class="quick-invoice__edit"
                              id={`quick-invoice-days-${index}`}
                              role="group"
                              aria-label={`${dx('daysField')} · ${group.label}`}
                              data-quick-invoice-days-edit
                            >
                              <p class="quick-invoice__muted">{dx('extraDaysHelp')}</p>
                              <fieldset class="quick-invoice__days">
                                <legend>{dx('daysField')}</legend>
                                <ul class="quick-invoice__entries">
                                  {#each extraEditDays(group) as row (row.day)}
                                    <li class="quick-invoice__entry">
                                      <span class:quick-invoice__struck={row.removed}
                                        >{dateText(row.day)}{#if row.added}<small>{` · ${dx('added')}`}</small>{/if}</span
                                      >
                                      <button
                                        type="button"
                                        class="quick-invoice__linkbtn"
                                        onclick={() => toggleExtraDay(row.day)}
                                        data-quick-invoice-day-toggle={row.day}
                                        >{row.removed ? dx('putBack') : dx('removeDay')}</button
                                      >
                                    </li>
                                  {/each}
                                </ul>
                                <div class="quick-invoice__days-add">
                                  <label class="quick-invoice__field"
                                    ><span>{dx('addDay')}</span><input
                                      type="date"
                                      bind:value={extraEdit.newDay}
                                      data-quick-invoice-day-new
                                    /></label
                                  >
                                  <button
                                    type="button"
                                    class="secondary-button"
                                    disabled={!extraEdit.newDay}
                                    onclick={addExtraDay}
                                    data-quick-invoice-day-add>{dx('addDay')}</button
                                  >
                                </div>
                                {#if extraEdit.remove.length}<p class="quick-invoice__muted">{dx('removedNote')}</p>{/if}
                              </fieldset>
                              <label class="quick-invoice__field"
                                ><span>{dx('reason')}</span><textarea
                                  rows="2"
                                  maxlength="2000"
                                  bind:value={extraEdit.reason}
                                  aria-invalid={extraEdit.error ? 'true' : undefined}
                                  data-quick-invoice-days-reason
                                ></textarea></label
                              >
                              {#if extraEdit.error}<p class="quick-invoice__error" role="alert">{extraEdit.error}</p>{/if}
                              <div class="quick-invoice__edit-actions">
                                <button
                                  type="button"
                                  class="primary-button"
                                  disabled={previewLoading}
                                  onclick={() => applyExtraDays(group)}
                                  data-quick-invoice-days-apply>{t('apply')}</button
                                >
                                <button type="button" class="secondary-button" onclick={() => (editing = '')}>{t('cancel')}</button>
                                {#if group.workerId && group.extraKind && extraAdjustment(group.workerId, groupItemKey(group))}
                                  <button
                                    type="button"
                                    class="quick-invoice__linkbtn"
                                    onclick={() => applyExtraDays(group, true)}
                                    data-quick-invoice-days-undo>{t('undoInvoiceChange')}</button
                                  >
                                {/if}
                              </div>
                              <p class="quick-invoice__muted">{dx('footer')}</p>
                            </div>
                          </td>
                        </tr>
                      {/if}
                    {/each}
                  {/if}
                  {#if lateExtras.length}
                    <tr class="quick-invoice__group-row" data-quick-invoice-late-extras><th colspan="2">{t('extrasNotBilledYet')}</th></tr>
                    {#each lateExtras as group, index (index)}
                      <tr data-quick-invoice-extra={group.extraKind ? `${group.workerId}:${group.extraKind}` : undefined}>
                        <td>
                          <span class="quick-invoice__line-label">{group.label}</span>
                          {#if group.extraKind}<small
                              >{x(group.extraKind === 'per_diem' ? 'componentPerDiem' : 'componentAllowance')} · {group.units}
                              {x(group.extraBasis === 'month' ? (group.units === 1 ? 'month' : 'months') : group.units === 1 ? 'day' : 'days')}{#if group.unitPriceMinor}{` × ${money(group.unitPriceMinor)}`}{/if}</small
                            >
                          {:else if group.count > 1 || group.minutes}<small
                              >{group.count}×{#if group.minutes}
                                {' '}· {hours(group.minutes)} h{/if}</small
                            >{/if}
                        </td>
                        <td class="quick-invoice__money">{money(group.amountMinor)}</td>
                      </tr>
                    {/each}
                  {/if}
                  {#if expenses.length || (preview.stream && preview.stream.streamType !== 'milestone')}
                    <tr class="quick-invoice__group-row"><th colspan="2">{t('expenses')}</th></tr>
                    <tr><td colspan="2">{@render projectCharges()}</td></tr>
                    {#each expenses as group, index (index)}
                      <tr>
                        <td><span class="quick-invoice__line-label">{group.label}</span></td>
                        <td class="quick-invoice__money">{money(group.amountMinor)}</td>
                      </tr>
                    {/each}
                  {/if}
                  {#if shown === preview && preview.components?.length && (expenses.length || (overrides.extras ?? []).some((item) => item.addNights || item.removeNights))}
                    <tr data-quick-invoice-nights>
                      <td>
                        <span class="quick-invoice__line-label">{dx('hotelNights')}</span>
                      </td>
                      <td class="quick-invoice__money">
                        <button
                          type="button"
                          class="quick-invoice__change"
                          aria-expanded={editing === 'nights'}
                          aria-controls="quick-invoice-nights-edit"
                          disabled={previewLoading || fixing}
                          onclick={openNights}
                          data-quick-invoice-nights-change>{t('lineChange')}</button
                        >
                      </td>
                    </tr>
                    {#if editing === 'nights'}
                      <tr class="quick-invoice__edit-row">
                        <td colspan="2">
                          <div class="quick-invoice__edit" id="quick-invoice-nights-edit" role="group" data-quick-invoice-nights-edit>
                            <p class="quick-invoice__muted">{dx('nightsHelp')}</p>
                            {#if (preview.components?.length ?? 0) > 1}
                              <label class="quick-invoice__field"
                                ><span>{dx('nightsPerson')}</span><select
                                  value={nightsEdit.workerId}
                                  onchange={(event) => pickNightsPerson(event.currentTarget.value)}
                                  data-quick-invoice-nights-person
                                >
                                  {#each preview.components ?? [] as person (person.workerId)}
                                    <option value={person.workerId}>{person.name}</option>
                                  {/each}
                                </select></label
                              >
                            {/if}
                            <fieldset class="quick-invoice__days">
                              <legend>{dx('nightsChange')}</legend>
                              <div class="quick-invoice__days-add">
                                <button
                                  type="button"
                                  class="secondary-button"
                                  aria-label={dx('removeNight')}
                                  disabled={nightsEdit.change <= -99}
                                  onclick={() => (nightsEdit.change -= 1)}
                                  data-quick-invoice-nights-minus>−</button
                                >
                                <output data-quick-invoice-nights-value
                                  >{nightsEdit.change > 0 ? `+${nightsEdit.change}` : nightsEdit.change < 0 ? `−${-nightsEdit.change}` : '0'}</output
                                >
                                <button
                                  type="button"
                                  class="secondary-button"
                                  aria-label={dx('addNight')}
                                  disabled={nightsEdit.change >= 99}
                                  onclick={() => (nightsEdit.change += 1)}
                                  data-quick-invoice-nights-plus>+</button
                                >
                              </div>
                              {#if nightsEdit.change < 0}<p class="quick-invoice__muted">{dx('nightsRemovedNote')}</p>{/if}
                            </fieldset>
                            <label class="quick-invoice__field"
                              ><span>{dx('reason')}</span><textarea
                                rows="2"
                                maxlength="2000"
                                bind:value={nightsEdit.reason}
                                aria-invalid={nightsEdit.error ? 'true' : undefined}
                                data-quick-invoice-nights-reason
                              ></textarea></label
                            >
                            {#if nightsEdit.error}<p class="quick-invoice__error" role="alert">{nightsEdit.error}</p>{/if}
                            <div class="quick-invoice__edit-actions">
                              <button
                                type="button"
                                class="primary-button"
                                disabled={previewLoading}
                                onclick={() => setNights(nightsEdit.workerId, nightsEdit.change, nightsEdit.reason)}
                                data-quick-invoice-nights-apply>{t('apply')}</button
                              >
                              <button type="button" class="secondary-button" onclick={() => (editing = '')}>{t('cancel')}</button>
                              {#if extraAdjustment(nightsEdit.workerId, 'hotel')}
                                <button
                                  type="button"
                                  class="quick-invoice__linkbtn"
                                  onclick={() => setNights(nightsEdit.workerId, 0, '')}
                                  data-quick-invoice-nights-undo>{t('undoInvoiceChange')}</button
                                >
                              {/if}
                            </div>
                            <p class="quick-invoice__muted">{dx('footer')}</p>
                          </div>
                        </td>
                      </tr>
                    {/if}
                  {/if}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">{t('subtotal')}</th>
                    <td class="quick-invoice__money">{money(shown.subtotalMinor)}</td>
                  </tr>
                  <tr>
                    <th scope="row"
                      >{t('tax')} · {preview.taxProfileName ?? t('noTax')}{#if overrides.tax}<span class="quick-invoice__badge"
                          >{t('invoiceOnlyBadge')}</span
                        >{/if}</th
                    >
                    <td class="quick-invoice__money">
                      {money(shown.taxMinor)}
                      {#if shown === preview && preview.stream}
                        <button
                          type="button"
                          class="quick-invoice__change"
                          aria-expanded={editing === 'tax'}
                          aria-controls="quick-invoice-tax-edit"
                          disabled={previewLoading || fixing}
                          onclick={openTax}
                          data-quick-invoice-tax-change>{t('lineChange')}</button
                        >
                      {/if}
                    </td>
                  </tr>
                  {#if editing === 'tax'}
                    <tr class="quick-invoice__edit-row">
                      <td colspan="2">
                        <div class="quick-invoice__edit" id="quick-invoice-tax-edit" role="group" aria-label={t('taxChange')} data-quick-invoice-tax-edit>
                          <label class="quick-invoice__field"
                            ><span>{t('taxChange')}</span><select bind:value={taxEdit.choice} data-quick-invoice-tax-select>
                              <option value="none">{t('noTax')}</option>
                              {#each preview.taxOptions as option (option.id)}
                                <option value={option.id}>{option.name} · {option.basisPoints / 100}%</option>
                              {/each}
                              <option value="new">{t('taxNew')}</option>
                            </select></label
                          >
                          {#if taxEdit.choice === 'new'}
                            <div class="quick-invoice__edit-fields">
                              <label class="quick-invoice__field"
                                ><span>{t('taxName')}</span><input bind:value={taxEdit.newName} maxlength="160" placeholder={locale === 'en' ? 'VAT' : 'IVA'} data-quick-invoice-tax-name /></label
                              >
                              <label class="quick-invoice__field"
                                ><span>{t('taxPercent')}</span><input
                                  bind:value={taxEdit.newPercent}
                                  inputmode="decimal"
                                  placeholder="21"
                                  data-quick-invoice-tax-percent
                                /></label
                              >
                            </div>
                          {/if}
                          <fieldset class="quick-invoice__scope">
                            <legend class="quick-invoice__sr">{t('taxChange')}</legend>
                            <label><input type="radio" bind:group={taxEdit.scope} value="invoice" /> <span><strong>{t('taxScopeInvoice')}</strong></span></label>
                            <label
                              ><input type="radio" bind:group={taxEdit.scope} value="fromPeriod" data-quick-invoice-tax-future />
                              <span
                                ><strong>{t('taxScopeFuture')}</strong><small
                                  >{quickInvoiceFormat(locale, 'taxScopeFutureHelp', { date: dateText(preview.periodStart) })}</small
                                ></span
                              ></label
                            >
                          </fieldset>
                          {#if taxEdit.error}<p class="quick-invoice__error" role="alert">{taxEdit.error}</p>{/if}
                          <div class="quick-invoice__edit-actions">
                            <button type="button" class="primary-button" disabled={taxEdit.saving || previewLoading} onclick={applyTax} data-quick-invoice-tax-apply
                              >{taxEdit.saving ? t('saving') : t('apply')}</button
                            >
                            <button type="button" class="secondary-button" onclick={() => (editing = '')}>{t('cancel')}</button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  {/if}
                  <tr class="quick-invoice__grand">
                    <th scope="row">{t('total')}</th>
                    <td class="quick-invoice__money">{money(shown.totalMinor)}</td>
                  </tr>
                </tfoot>
              </table>
              {#if overrideCount || overrideError || taxEdit.note}
                <div class="quick-invoice__overrides" role="status" data-quick-invoice-overrides={overrideCount}>
                  {#if overrideError}<span class="quick-invoice__error">{overrideError}</span>{/if}
                  {#if taxEdit.note}<span>{taxEdit.note}</span>{/if}
                  {#if overrideCount}
                    <span>{quickInvoiceFormat(locale, 'overridesSummary', { count: overrideCount })}</span>
                    {#if extraRows.length}
                      <ul class="quick-invoice__override-rows" data-quick-invoice-days-rows>
                        {#each extraRows as row (`${row.item.workerId}:${itemKeyOf(row.item)}`)}
                          <li>
                            {row.text}
                            <button
                              type="button"
                              class="quick-invoice__linkbtn"
                              disabled={previewLoading}
                              onclick={() => setExtraDays(row.item.workerId, row.item, null)}
                              >{t('undoInvoiceChange')}</button
                            >
                          </li>
                        {/each}
                      </ul>
                    {/if}
                    <button
                      type="button"
                      class="quick-invoice__linkbtn"
                      disabled={previewLoading}
                      onclick={() => {
                        overrides = { ...noOverrides(), purchaseNo: overrides.purchaseNo };
                        leaveOut = { hours: [], expenses: [] };
                        editing = '';
                        clearLineEdits();
                        void loadPreview();
                      }}>{t('undoAll')}</button
                    >
                  {/if}
                </div>
              {/if}
              <dl class="quick-invoice__facts">
                {#if preview.dueDate}
                  <div>
                    <dt>{t('due')}</dt>
                    <dd>
                      {dateText(preview.dueDate)}{#if preview.paymentTermsDays !== null}{` (${preview.paymentTermsDays} ${t('days')})`}{/if}
                    </dd>
                  </div>
                {/if}
                <div>
                  {#if split && !purchaseNo}
                    <dt>{t('poPerWorker')}</dt>
                    <dd data-quick-invoice-po-split
                      >{[...new Set(split.parts.map((part) => part.purchaseNo ?? t('splitNoPo')))].join(' · ')}</dd
                    >
                  {:else}
                    <dt>{t('po')}</dt>
                    <dd data-quick-invoice-po>
                      {#if poEditing}
                        <span class="quick-invoice__po-edit">
                          <input
                            bind:value={poEditDraft}
                            maxlength="200"
                            aria-label={`${t('po')} · ${t('poThisInvoice')}`}
                            placeholder="4500012345"
                            onkeydown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                savePoEdit();
                              }
                            }}
                          />
                          <button type="button" class="secondary-button" onclick={savePoEdit}>{t('save')}</button>
                        </span>
                        <small class="quick-invoice__muted">{t('poThisInvoice')}</small>
                      {:else}
                        {purchaseNo || preview.purchaseNo || '—'}
                        {#if preview.capabilities.canApprove}
                          <button
                            type="button"
                            class="quick-invoice__linkbtn"
                            data-quick-invoice-po-change
                            onclick={() => {
                              poEditDraft = purchaseNo || preview?.purchaseNo || '';
                              poEditing = true;
                            }}>{t('lineChange')}</button
                          >
                        {/if}
                      {/if}
                    </dd>
                  {/if}
                </div>
                {#if preview.provisionalNumber}
                  <div>
                    <dt>{t('numberOnIssue')}</dt>
                    <dd data-quick-invoice-number>{preview.provisionalNumber}</dd>
                  </div>
                {/if}
              </dl>
              {#if preview.provisionalNumber}
                <p class="quick-invoice__plain" data-quick-invoice-will-be>
                  {t('willBeNumber').replace('{number}', preview.provisionalNumber)}
                </p>
              {/if}
              {#if preview.expenseChoice?.separate && preview.companion && expenseChoiceShown}
                {@const companion = preview.companion}
                {@const leftOut = companion.warnings.filter((warning) => warning.severity === 'excluded').reduce((total, warning) => total + warning.count, 0)}
                <section class="quick-invoice__companion" data-quick-invoice-companion={companion.state} aria-labelledby="quick-invoice-companion-title">
                  <h4 id="quick-invoice-companion-title">2 · {e('companionTitle')}</h4>
                  {#if companion.state === 'ready'}
                    <p class="quick-invoice__companion-total">
                      <span>{e('companionReady', { count: companion.sourceCount })}</span>
                      <strong data-quick-invoice-companion-total>{money(companion.totalMinor)}</strong>
                    </p>
                    <ul class="quick-invoice__companion-lines">
                      {#each companion.groups.slice(0, 6) as group, index (index)}
                        <li><span>{group.label}{groupDetail(group) ? ` · ${groupDetail(group)}` : ''}</span><span>{money(group.amountMinor)}</span></li>
                      {/each}
                      {#if companion.groups.length > 6}<li><span>+{companion.groups.length - 6}</span><span></span></li>{/if}
                    </ul>
                    {#if companion.provisionalNumber && preview.provisionalNumber}
                      <p class="quick-invoice__muted">{e('companionNumberAfter')}</p>
                    {:else if companion.provisionalNumber}
                      <p class="quick-invoice__muted">{t('numberOnIssue')}: {companion.provisionalNumber}</p>
                    {/if}
                  {:else if companion.state === 'existing' && companion.existingInvoice}
                    <p class="quick-invoice__muted">{e('companionExisting')}</p>
                    <a class="secondary-button" href={`${base}/app/billing/invoices/${encodeURIComponent(companion.existingInvoice.id)}?lang=${locale}`}
                      >{t('openInvoice')}{#if companion.existingInvoice.number}{' '}· {companion.existingInvoice.number}{/if}</a
                    >
                  {:else if (preview.expenseChoice?.openCount ?? 0) > 0}
                    <p class="quick-invoice__muted" data-quick-invoice-companion-waiting>
                      {e('companionWaiting', { count: preview.expenseChoice!.openCount })}
                    </p>
                  {:else if companion.state === 'empty'}
                    <p class="quick-invoice__muted">{e('companionNone')}</p>
                  {:else}
                    <p class="quick-invoice__amber">{e('companionBlocked')}</p>
                  {/if}
                  {#if leftOut && companion.state !== 'existing'}
                    <!-- Item 34: once the expense draft exists they are on it, not "left out". -->
                    <p class="quick-invoice__muted">{e('companionLeftOut', { count: leftOut })}</p>
                  {/if}
                  {#if companion.billingRuleId && companion.state !== 'ready'}
                    <button type="button" class="quick-invoice__linkbtn" onclick={() => { streamOverride = companion.billingRuleId!; schedulePreview(0); }}
                      data-quick-invoice-companion-review>{e('companionReview')}</button
                    >
                  {/if}
                </section>
              {/if}
            {:else if preview.state === 'existing' && preview.existingInvoice}
              <p class="quick-invoice__plain" role="status">{t('existing')}</p>
              <MetricExplanation label={t('explainStatus')} text={t('existingScope')} />
              <a
                class="primary-button"
                href={`${base}/app/billing/invoices/${encodeURIComponent(preview.existingInvoice.id)}?lang=${locale}`}
                >{t('openInvoice')}{#if preview.existingInvoice.number}
                  {' '}· {preview.existingInvoice.number}{/if}</a
              >
            {:else if preview.state === 'empty' && !preview.attention.some((item) => item.blocks !== 'none')}
              <p class="quick-invoice__plain" role="status" data-quick-invoice-nothing>
                {t('nothing')}
              </p>
              <MetricExplanation label={t('explainStatus')} text={t('emptyScope')} />
              {#if preview.suggestedPeriod}
                <div class="quick-invoice__suggestion">
                  <span
                    >{t('suggested')}: {rangeText(
                      preview.suggestedPeriod.start,
                      preview.suggestedPeriod.end,
                    )}</span
                  >
                  <button
                    type="button"
                    class="secondary-button"
                    onclick={() => useSuggested(preview!.suggestedPeriod!)}
                    >{t('useDates')}</button
                  >
                </div>
              {/if}
            {:else if !preview.attention.length}
              <p class="quick-invoice__plain" role="alert">{t('blocked')}</p>
              <MetricExplanation label={t('explainStatus')} text={t('blockedScope')} />
            {/if}
            {#if preview.state === 'blocked' && preview.suggestedPeriod}
              <div class="quick-invoice__suggestion" data-quick-invoice-suggested>
                <span>{t('suggested')}: {rangeText(preview.suggestedPeriod.start, preview.suggestedPeriod.end)}</span>
                <button type="button" class="secondary-button" onclick={() => useSuggested(preview!.suggestedPeriod!)}
                  >{t('useDates')}</button
                >
              </div>
            {/if}
            {#if preview.lateWork && preview.state !== 'existing'}
              {@const late = preview.lateWork}
              <div class="quick-invoice__suggestion" data-quick-invoice-late-work>
                <span
                  >{quickInvoiceFormat(locale, 'lateWork', {
                    hours: clockHoursFromMinutes(late.minutes),
                    dates: late.from === late.to ? dateText(late.from) : rangeText(late.from, late.to),
                  })}</span
                >
                <MetricExplanation label={t('explainLate')} text={t('lateScope')} />
                <button type="button" class="secondary-button" onclick={() => useSuggested({ start: late.from, end: late.to })}
                  >{t('lateWorkInclude')}</button
                >
              </div>
            {/if}

            {#if preview.openDrafts.length}
              <div class="quick-invoice__warnings quick-invoice__warnings--info">
                <h4>{t('openDrafts')}</h4>
                <MetricExplanation label={t('explainStatus')} text={t('openDraftScope')} />
                <ul>
                  {#each preview.openDrafts as draft (draft.id)}
                    <li>
                      <span
                        >{t(draft.state === 'approved' ? 'approved' : 'draft')} · {rangeText(
                          draft.periodStart,
                          draft.periodEnd,
                        )} · {money(draft.totalMinor)}</span
                      >
                      <a
                        class="secondary-button"
                        href={`${base}/app/billing/invoices/${encodeURIComponent(draft.id)}?lang=${locale}`}
                        >{t('openInvoice')}</a
                      >
                    </li>
                  {/each}
                </ul>
              </div>
            {/if}
          </div>
        {/if}

      </section>
    {/if}
  </div>

  {#if project && !choosingProject && preview && preview.state !== 'existing' && (shown || blocking.length || issueMessage || createMessage)}
    <div class="quick-invoice__actionbar" data-quick-invoice-actionbar>
      {#if createMessage || issueMessage}
        <p class="quick-invoice__create-message" role="alert">
          {createMessage || issueMessage}
          {#if issueFailedInvoice}
            <a href={`${base}/app/billing/invoices/${encodeURIComponent(issueFailedInvoice)}?lang=${locale}`}>{t('openInvoice')}</a>
          {/if}
        </p>
      {/if}
      {#if issueOpen && preview?.state === 'ready'}
        <div class="quick-invoice__confirm" role="dialog" aria-modal="false" aria-labelledby="quick-invoice-confirm-title" data-quick-invoice-confirm>
          <strong id="quick-invoice-confirm-title"
            >{pairTotal && !split
              ? e('issueTwoConfirm', { amount: money(pairTotal) })
              : split
                ? quickInvoiceFormat(locale, 'issueConfirmSplit', {
                    count: split.parts.length + (companionReady ? 1 : 0),
                    amount: money(pairTotal ?? split.totalMinor),
                  })
                : quickInvoiceFormat(locale, 'issueConfirmTitle', { amount: money(preview.totalMinor) })}</strong
          >
          <p>
            {quickInvoiceFormat(locale, 'issueConfirmBody', {
              client: preview.client?.name ?? project.client,
              period: rangeText(preview.periodStart, preview.periodEnd),
            })}
          </p>
          {#if pendingLeftOut}
            <p class="quick-invoice__amber">{quickInvoiceFormat(locale, 'projectedNotIncluded', { amount: money(pendingLeftOut) })}</p>
          {/if}
          <div class="quick-invoice__confirm-actions">
            <button
              type="button"
              class="primary-button quick-invoice__create"
              disabled={termsSaving || issuing || previewLoading}
              onclick={issueInvoice}
              data-quick-invoice-issue-confirm>{issuing ? t('issuing') : t('issueConfirm')}</button
            >
            <button type="button" class="secondary-button" onclick={() => (issueOpen = false)}>{t('cancel')}</button>
          </div>
        </div>
      {/if}
      <div class="quick-invoice__actionbar-row">
        <div class="quick-invoice__actionbar-total">
          {#if shown && pairTotal}
            <span>{t('total')} · {e('twoTotal')}</span>
            <strong data-quick-invoice-pair-total>{money(pairTotal)}</strong>
            <MetricExplanation label={t('explainTotal')} text={quickInvoiceFormat(locale, 'pairedCalculation', {
              main: money(split?.totalMinor ?? shown.totalMinor), expenses: money(preview!.companion!.totalMinor), total: money(pairTotal),
            })} />
          {:else if shown}
            <span>{t('total')}</span>
            <strong>{money(split ? split.totalMinor : canIssue || canSaveDraft ? preview!.totalMinor : shown.totalMinor)}</strong>
          {:else if blocking.length}
            <span>{t('attentionHelp')}</span>
          {/if}
        </div>
        <div class="quick-invoice__actionbar-buttons">
          {#if canSaveDraft}
            <button
              type="button"
              class="quick-invoice__secondary"
              disabled={termsSaving || previewLoading || creating || issuing || fixing}
              onclick={createInvoice}
              data-quick-invoice-create
              >{creating
                ? t('creating')
                : companionReady && !split
                  ? e('saveTwo')
                  : split
                    ? quickInvoiceFormat(locale, 'saveDraftsSplit', { count: split.parts.length + (companionReady ? 1 : 0) })
                    : t('saveDraft')}</button
            >
          {/if}
          {#if canIssue}
            <button
              type="button"
              class="primary-button quick-invoice__create"
              disabled={termsSaving || previewLoading || creating || issuing || fixing}
              aria-expanded={issueOpen}
              onclick={() => (issueOpen = !issueOpen)}
              data-quick-invoice-issue
              >{companionReady && !split
                ? e('issueTwo')
                : split
                  ? quickInvoiceFormat(locale, 'issueButtonSplit', { count: split.parts.length + (companionReady ? 1 : 0) })
                  : t('issueButton')} ▸</button
            >
          {:else if blocking.length}
            <button
              type="button"
              class="primary-button quick-invoice__create"
              onclick={focusFirstBlocking}
              data-quick-invoice-resolve>{quickInvoiceFormat(locale, 'issueBlockedN', { count: blocking.length })}</button
            >
          {:else}
            <button type="button" class="primary-button quick-invoice__create" disabled>{t('issueButton')}</button>
          {/if}
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .quick-invoice__line-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    margin-left: -0.5rem;
  }
  .quick-invoice__line-action {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    min-height: 44px;
    min-width: 44px;
    padding: 0 0.5rem;
    border: 1px solid transparent;
    border-radius: 8px;
    background: none;
    color: var(--ja-accent, #1d4ed8);
    font: inherit;
    font-size: 0.85rem;
    font-weight: 600;
    cursor: pointer;
    box-shadow: none;
  }
  .quick-invoice__line-action:hover:not(:disabled) {
    border-color: var(--ja-border, #d8d6cc);
    background: var(--ja-surface-muted, #f7f6f1);
  }
  .quick-invoice__money .quick-invoice__line-action {
    margin-left: auto;
  }
  .quick-invoice__line-action:focus-visible {
    outline: 2px solid var(--ja-accent, #1d4ed8);
    outline-offset: 2px;
  }
  .quick-invoice__line-action:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .quick-invoice__line-action--danger {
    color: var(--ja-danger, #b42318);
  }
  .quick-invoice__line-action[aria-expanded='true'] {
    background: var(--ja-surface-muted, #f7f6f1);
    border-color: var(--ja-accent, #1d4ed8);
  }
  .quick-invoice__edited {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem;
  }
  .quick-invoice__edited .quick-invoice__badge {
    margin-left: 0;
  }
  .quick-invoice__reset {
    min-height: 32px;
    padding: 0 0.4rem;
    font-size: 0.8rem;
  }
  @media (max-width: 600px) {
    .quick-invoice__reset {
      min-height: 44px;
    }
    .quick-invoice__line-action span {
      font-size: 0.8rem;
    }
  }
  .quick-invoice__removed-row td {
    color: var(--ja-text-muted, #6b6b62);
    background: var(--ja-surface-muted, #f7f6f1);
  }
  .quick-invoice__removed-row td:first-child {
    padding-left: 0.5rem;
  }
  .quick-invoice__project-charges { text-align: start; font-weight: normal; white-space: normal; }
  .quick-invoice__project-charges > p { margin-block: .3rem; }

  .quick-invoice__change,
  .quick-invoice__linkbtn {
    min-height: 44px;
    padding: 0 0.6rem;
    border: 0;
    background: none;
    color: var(--ja-accent, #1d4ed8);
    font: inherit;
    font-weight: 600;
    text-decoration: underline;
    cursor: pointer;
    box-shadow: none;
  }
  .quick-invoice__change {
    display: block;
    margin-left: auto;
    min-height: 32px;
    font-size: 0.85rem;
  }
  @media (max-width: 600px) {
    .quick-invoice__change {
      min-height: 44px;
    }
  }
  .quick-invoice__badge {
    display: inline-block;
    justify-self: start;
    margin-left: 0.4rem;
    padding: 0 0.4rem;
    border-radius: 999px;
    background: var(--ja-amber-surface, #fff4d6);
    color: var(--ja-amber-text, #7a4b00);
    font-size: 0.75rem;
    font-weight: 600;
  }
  .quick-invoice__lines .quick-invoice__edit-row td:first-child {
    display: table-cell;
    padding: 0 0 0.75rem;
  }
  .quick-invoice__edit {
    display: grid;
    gap: 0.75rem;
    padding: 0.75rem;
    border: 1px solid var(--ja-border, #d8d6cc);
    border-radius: 10px;
    background: var(--ja-surface-muted, #f7f6f1);
  }
  .quick-invoice__scope {
    display: grid;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .quick-invoice__scope label {
    display: flex;
    gap: 0.5rem;
    align-items: flex-start;
    min-height: 44px;
  }
  .quick-invoice__scope input {
    width: 20px;
    height: 20px;
    margin-top: 0.15rem;
    flex: none;
  }
  .quick-invoice__scope span {
    display: grid;
  }
  .quick-invoice__scope small,
  .quick-invoice__edit-fields small {
    color: var(--ja-text-secondary, #57574f);
  }
  .quick-invoice__edit-fields {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
  }
  .quick-invoice__entries {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
    max-height: 16rem;
    overflow: auto;
  }
  .quick-invoice__entry {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 5rem auto;
    gap: 0.5rem;
    align-items: center;
  }
  .quick-invoice__entry input {
    min-height: 44px;
  }
  .quick-invoice__edit-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .quick-invoice__error {
    margin: 0;
    color: var(--ja-danger, #b42318);
  }
  .quick-invoice__days {
    display: grid;
    gap: 0.5rem;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .quick-invoice__days legend {
    padding: 0;
    margin-bottom: 0.25rem;
    font-weight: 600;
  }
  .quick-invoice__days .quick-invoice__entry {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .quick-invoice__struck {
    text-decoration: line-through;
    color: var(--ja-text-secondary, #57574f);
  }
  .quick-invoice__days-add {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: end;
  }
  .quick-invoice__override-rows {
    display: grid;
    flex-basis: 100%;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .quick-invoice__overrides {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    font-size: 0.9rem;
  }
  .quick-invoice__sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .quick-invoice {
    display: grid;
    gap: 1rem;
    min-width: 0;
  }
  .quick-invoice__intro {
    margin: 0;
    color: var(--ja-text-secondary, #57574f);
  }
  .quick-invoice__layout {
    display: grid;
    gap: 1rem;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
  }
  @media (min-width: 900px) {
    .quick-invoice__layout {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
    }
    /* Project, dates and options stay in view while the long amount column scrolls. */
    .quick-invoice__inputs {
      position: sticky;
      top: 0;
    }
  }
  .quick-invoice__inputs {
    display: grid;
    gap: 1rem;
    min-width: 0;
  }
  .quick-invoice__step,
  .quick-invoice__amount {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
    padding: 1rem;
    border: 1px solid var(--ja-border-subdued, #e4e4df);
    border-radius: var(--ja-radius, 1rem);
    background: var(--ja-surface, #fff);
  }
  .quick-invoice h3 {
    margin: 0;
    font-size: 1rem;
  }
  .quick-invoice h4 {
    margin: 0 0 0.4rem;
    font-size: 0.85rem;
  }
  .quick-invoice__field {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }
  .quick-invoice__field span {
    font-weight: 700;
    font-size: 0.85rem;
  }
  .quick-invoice__field input,
  .quick-invoice__field select {
    width: 100%;
    min-height: 2.75rem;
    min-width: 0;
  }
  .quick-invoice__currency-notice {
    margin: 0;
    padding: 0.5rem 0.75rem;
    border-left: 3px solid var(--ja-status-warning, #b45309);
    border-radius: 0.4rem;
    background: color-mix(in srgb, var(--ja-status-warning, #b45309) 8%, var(--ja-surface, #fff));
    font-weight: 600;
  }
  .quick-invoice__muted {
    margin: 0;
    color: var(--ja-text-muted, #6b6b62);
    font-size: 0.85rem;
  }
  .quick-invoice__plain {
    margin: 0;
    font-size: 1.05rem;
    font-weight: 700;
  }
  .quick-invoice__projects {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
    max-height: 22rem;
    overflow-y: auto;
  }
  .quick-invoice__project,
  .quick-invoice__choice {
    display: grid !important;
    justify-items: start;
    gap: 0.15rem;
    width: 100%;
    padding: 0.65rem 0.8rem !important;
    border: 1px solid var(--ja-border-strong, #d1d1c9) !important;
    border-radius: 0.6rem !important;
    color: var(--ja-text-primary, #20201d) !important;
    background: var(--ja-surface, #fff) !important;
    box-shadow: none !important;
    text-align: left;
    font-size: 0.85rem !important;
    font-weight: 400 !important;
  }
  .quick-invoice__unbilled {
    color: var(--ja-text-primary, #20201d);
    font-weight: 700;
  }
  .quick-invoice__project span,
  .quick-invoice__choice span {
    color: var(--ja-text-secondary, #57574f);
    font-size: 0.8rem;
  }
  .quick-invoice__kinds .quick-invoice__choice {
    justify-items: center;
    text-align: center;
  }
  .quick-invoice__kinds .quick-invoice__choice strong {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
  }
  .quick-invoice__kind-count {
    display: inline-grid;
    place-items: center;
    min-width: 1.5rem;
    height: 1.5rem;
    padding: 0 0.4rem;
    border-radius: 999px;
    color: var(--ja-surface, #fff) !important;
    background: var(--ja-primary, #292925);
    font-size: 0.78rem !important;
    font-weight: 700;
  }
  .quick-invoice__project[aria-pressed='true'],
  .quick-invoice__choice[aria-pressed='true'] {
    border-color: var(--ja-primary, #292925) !important;
    box-shadow: inset 0 0 0 1px var(--ja-primary, #292925) !important;
    background: var(--ja-surface-raised, #eeeee9) !important;
  }
  .quick-invoice__chosen {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }
  .quick-invoice__chosen div {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .quick-invoice__chosen span {
    color: var(--ja-text-secondary, #57574f);
    font-size: 0.85rem;
  }
  .quick-invoice__choices {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9.5rem, 1fr));
    gap: 0.5rem;
  }
  .quick-invoice__dates {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    gap: 0.75rem;
  }
  .quick-invoice__stale {
    opacity: 0.55;
    transition: opacity 0.2s;
  }
  .quick-invoice__stale,
  .quick-invoice__amount > div {
    display: grid;
    gap: 0.85rem;
  }
  .quick-invoice__parts {
    display: grid;
    gap: 0.5rem;
    min-width: 0;
    margin: 0 0 1rem;
    padding: 0.75rem 1rem;
    border: 1px solid var(--line, #e4e4e2);
    border-radius: 0.75rem;
  }
  .quick-invoice__parts legend {
    padding: 0 0.25rem;
    font-weight: 600;
  }
  .quick-invoice__parts > small {
    color: var(--muted, #6b6a64);
  }
  .quick-invoice__parts ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  .quick-invoice__parts li {
    display: grid;
    gap: 0.25rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--line, #e4e4e2);
  }
  .quick-invoice__part-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
  }
  .quick-invoice__part {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-height: var(--ja-target-min, 2.75rem);
  }
  .quick-invoice__part--off {
    color: var(--muted, #6b6a64);
  }
  .quick-invoice__expchoice,
  .quick-invoice__companion {
    display: grid;
    gap: 0.4rem;
    min-width: 0;
    margin: 0 0 1rem;
    padding: 0.75rem 1rem;
    border: 1px solid var(--line, #e4e4e2);
    border-radius: 0.75rem;
  }
  .quick-invoice__expchoice legend {
    padding: 0 0.25rem;
    font-weight: 600;
  }
  .quick-invoice__expchoice p,
  .quick-invoice__companion p,
  .quick-invoice__companion h4 {
    margin: 0;
  }
  .quick-invoice__expchoice-toggle {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
    min-height: var(--ja-target-min, 2.75rem);
    cursor: pointer;
  }
  .quick-invoice__expchoice-toggle input {
    flex: none;
    width: 1.25rem;
    height: 1.25rem;
    margin-top: 0.15rem;
  }
  .quick-invoice__expchoice-toggle span {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
  }
  .quick-invoice__expchoice-toggle small {
    color: var(--muted, #6b6a64);
  }
  .quick-invoice__invoice-heading {
    margin: 0 0 0.25rem;
    font-size: 0.95rem;
  }
  .quick-invoice__companion {
    margin-top: 1rem;
    background: var(--surface-subtle, #fafaf9);
  }
  .quick-invoice__companion h4 {
    font-size: 0.95rem;
  }
  .quick-invoice__companion-total {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.25rem 1rem;
    align-items: baseline;
  }
  .quick-invoice__companion-total strong {
    font-size: 1.25rem;
    font-variant-numeric: tabular-nums;
  }
  .quick-invoice__companion-lines {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.25rem;
    font-size: 0.9rem;
  }
  .quick-invoice__companion-lines li {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .quick-invoice__companion-lines li span:last-child {
    flex: none;
    font-variant-numeric: tabular-nums;
  }
  .quick-invoice__parts-total {
    margin: 0;
    font-weight: 600;
  }
  .quick-invoice__total {
    display: grid;
    gap: 0.1rem;
  }
  .quick-invoice__total span {
    color: var(--ja-text-secondary, #57574f);
    font-size: 0.85rem;
  }
  .quick-invoice__total strong {
    font-size: clamp(1.6rem, 5vw, 2.1rem);
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }
  .quick-invoice__lines {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.85rem;
  }
  .quick-invoice__lines td,
  .quick-invoice__lines th {
    padding: 0.45rem 0;
    border-bottom: 1px solid var(--ja-border-subdued, #e4e4df);
    text-align: left;
    vertical-align: top;
  }
  .quick-invoice__lines td:first-child {
    display: grid;
    gap: 0.1rem;
    padding-right: 0.75rem;
  }
  .quick-invoice__lines small {
    color: var(--ja-text-muted, #6b6b62);
  }
  .quick-invoice__group-row th {
    padding-top: 0.75rem;
    color: var(--ja-text-secondary, #57574f);
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .quick-invoice__line-label {
    overflow-wrap: anywhere;
  }
  .quick-invoice__money {
    text-align: right !important;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .quick-invoice__lines tfoot th {
    font-weight: 600;
  }
  .quick-invoice__grand th,
  .quick-invoice__grand td {
    border-bottom: 0;
    font-size: 1rem;
    font-weight: 800;
  }
  .quick-invoice__facts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.5rem;
    margin: 0;
    font-size: 0.85rem;
  }
  .quick-invoice__facts dt {
    color: var(--ja-text-muted, #6b6b62);
  }
  .quick-invoice__po-edit {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
  }
  .quick-invoice__po-edit input {
    min-height: 2.75rem;
    min-width: 0;
    flex: 1 1 9rem;
  }
  .quick-invoice__facts dd {
    margin: 0;
    font-weight: 600;
    overflow-wrap: break-word;
  }
  .quick-invoice__warnings {
    padding: 0.75rem;
    border-radius: 0.6rem;
    border: 1px solid var(--ja-border-subdued, #e4e4df);
    background: var(--ja-canvas, #f4f4f2);
  }
  .quick-invoice__warnings ul {
    display: grid;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .quick-invoice__warnings li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 0.75rem;
    font-size: 0.85rem;
  }
  .quick-invoice__warnings li span {
    flex: 1 1 14rem;
    min-width: 0;
  }
  .quick-invoice__split,
  .quick-invoice__done {
    display: grid;
    gap: 0.35rem;
    padding: 0.75rem;
    border: 1px solid var(--ja-border-subdued, #e4e4df);
    border-radius: 0.6rem;
    background: var(--ja-canvas, #f4f4f2);
    min-width: 0;
  }
  .quick-invoice__done {
    border-color: color-mix(in srgb, var(--ja-status-success, #15803d) 45%, white);
    background: color-mix(in srgb, var(--ja-status-success, #15803d) 6%, white);
  }
  .quick-invoice__split ul,
  .quick-invoice__done ul {
    display: grid;
    gap: 0.3rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .quick-invoice__split li,
  .quick-invoice__done li {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.25rem 0.75rem;
    min-width: 0;
    overflow-wrap: break-word;
  }
  .quick-invoice__split small {
    color: var(--ja-text-muted, #6b6b62);
  }
  .quick-invoice__done a {
    font-weight: 600;
    min-height: 44px;
    display: inline-flex;
    align-items: center;
  }
  .quick-invoice__suggestion {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
  }
  .quick-invoice__advanced {
    min-width: 0;
  }
  .quick-invoice__step--advanced {
    padding-block: 0.25rem;
  }
  .quick-invoice__cadence {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 0.75rem;
  }
  .quick-invoice__link {
    min-height: 2.75rem;
    padding: 0 0.25rem !important;
    border: 0 !important;
    background: none !important;
    box-shadow: none !important;
    color: var(--ja-text-primary, #20201d) !important;
    text-decoration: underline;
    font-size: 0.85rem !important;
    font-weight: 600 !important;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
  }
  .quick-invoice__advanced summary {
    cursor: pointer;
    min-height: 2.75rem;
    display: flex;
    align-items: center;
    font-weight: 700;
    font-size: 0.85rem;
  }
  .quick-invoice__advanced[open] {
    display: grid;
    gap: 0.75rem;
  }
  .quick-invoice__advanced-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .quick-invoice__actionbar {
    position: sticky;
    bottom: 0;
    z-index: 2;
    display: grid;
    gap: 0.4rem;
    padding: 0.75rem 1rem;
    border: 1px solid var(--ja-border-strong, #d1d1c9);
    border-radius: var(--ja-radius, 1rem);
    background: var(--ja-surface, #fff);
    box-shadow: 0 -0.4rem 1.2rem rgb(25 25 20 / 0.08);
  }
  .quick-invoice__actionbar-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }
  .quick-invoice__actionbar-total {
    display: grid;
    min-width: 0;
  }
  .quick-invoice__actionbar-total span {
    color: var(--ja-text-secondary, #57574f);
    font-size: 0.8rem;
  }
  .quick-invoice__actionbar-total strong {
    font-size: 1.25rem;
    font-variant-numeric: tabular-nums;
  }
  .quick-invoice__create {
    min-width: 12rem;
    font-size: 0.95rem !important;
  }
  .quick-invoice__create:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .quick-invoice__actionbar-buttons {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
  }
  .quick-invoice__secondary {
    min-height: 2.75rem;
    padding: 0 0.5rem !important;
    border: 0 !important;
    background: none !important;
    box-shadow: none !important;
    color: var(--ja-text-primary, #20201d) !important;
    text-decoration: underline;
    font-weight: 600 !important;
    font-size: 0.9rem !important;
    cursor: pointer;
  }
  .quick-invoice__confirm {
    display: grid;
    gap: 0.5rem;
    padding: 0.75rem;
    border: 1px solid var(--ja-border-strong, #d1d1c9);
    border-radius: 0.6rem;
    background: var(--ja-canvas, #f4f4f2);
  }
  .quick-invoice__confirm p {
    margin: 0;
    font-size: 0.85rem;
  }
  .quick-invoice__confirm-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .quick-invoice__amber {
    color: #92400e;
    font-weight: 600;
  }
  .quick-invoice__total small {
    color: var(--ja-text-secondary, #57574f);
    font-size: 0.85rem;
  }
  .quick-invoice__create-message {
    margin: 0;
    color: var(--ja-red, #b42318);
    font-weight: 700;
  }
  @media (max-width: 600px) {
    .quick-invoice__create {
      width: 100%;
    }
    .quick-invoice__actionbar-buttons {
      width: 100%;
      flex-direction: row-reverse;
      justify-content: space-between;
    }
    .quick-invoice__actionbar-buttons .quick-invoice__create {
      flex: 1 1 auto;
      width: auto;
    }
  }
  .quick-invoice__profit {
    display: grid;
    gap: 0.25rem;
    padding: 0.6rem 0.8rem;
    border-left: 3px solid #0f766e;
    background: var(--ja-surface, #f6f7f9);
    border-radius: 6px;
    overflow-wrap: break-word;
  }
  .quick-invoice__profit p {
    margin: 0;
  }
  .quick-invoice__profit small {
    color: var(--ja-steel, #5b6573);
  }
  .quick-invoice__profit-warn {
    color: #8a4b00;
    font-weight: 600;
  }
  .quick-invoice__profit-tag {
    display: inline-block;
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    background: #fff4e5;
    color: #8a4b00;
    font-size: 0.8rem;
    font-weight: 600;
  }
  .quick-invoice__profit-toggle {
    background: none;
    border: 0;
    padding: 0;
    min-height: 44px;
    font: inherit;
    color: var(--ja-link, #0b5cad);
    text-decoration: underline;
    cursor: pointer;
  }
  .quick-invoice__profit-calc {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.2rem 1rem;
    margin: 0.3rem 0 0;
  }
  .quick-invoice__profit-calc dd {
    margin: 0;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .quick-invoice__profit-lines {
    margin: 0.3rem 0 0;
    padding-left: 1rem;
    display: grid;
    gap: 0.2rem;
  }
</style>
