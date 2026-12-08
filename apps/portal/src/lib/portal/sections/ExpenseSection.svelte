<script lang="ts">
  import { supplierExpenseText } from '$lib/portal/supplier-expense-copy';
  import { SvelteDate, SvelteMap } from 'svelte/reactivity';
  import { CURRENCIES } from '$lib/portal/currencies';
  /*
   * Simplified expense screen (owner request 2026-11-16: "simple as possible").
   * One "Add expense" form, one list grouped by week, one "Submit for approval"
   * action per week. Owner and Finance can specify payer and worker reimbursement
   * on one receipt.
   */
  import { page } from '$app/stores';
  import { base } from '$app/paths';
  import { enhance } from '$app/forms';
  import { personDisplayName } from '../display-name';
  import { afterNavigate, goto, invalidateAll } from '$app/navigation';
  import { tick, untrack } from 'svelte';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { useAssistantSurfaceRequest } from '../assistant/surface-request.svelte';
  import { dirtyFormGuard, hasUnsavedFormChanges } from '../dirty-form-guard';
  import { normalizePortalLocale, type PortalLocale } from '../../portal-i18n';
  import { localToday } from '../ui/time-entry-clock';
  import { createOperationalSubmit, operationalFieldValidation } from '../ui/operational-submit';
  import { ResponsiveSheet, StatusBadge } from '../ui';
  import type { ControlledValueDomain } from '../../i18n/controlled-values';
  import type { ProblemData } from '../../problem/contract';
  import type { PortalData, PortalRow as Row } from '../portal-data';
  import { money } from '../portal-format';
  import ExpenseQuantityField from './ExpenseQuantityField.svelte';
  import {
    expenseQuantityBad,
    expenseQuantityNumber,
    expenseQuantityTotalLine,
    expenseQuantityTotalMinor,
  } from './expense-quantity-form';
  import { amountPattern, inputTextToMinor, minorDigitsFor, minorToInputText } from '../payment-money';
  import { expenseCategories, primaryExpenseCategories } from '../expense-categories';
  import { expenseReceiptState } from '../expense-evidence';
  import ProjectRecordEditSheet from './ProjectRecordEditSheet.svelte';
  import InvoiceAllowanceEntry from './InvoiceAllowanceEntry.svelte';
  import ExpenseOverview from './ExpenseOverview.svelte';
  import ServiceReportHint from '../documents/ServiceReportHint.svelte';
  import ExpenseUndoList from '../ExpenseUndoList.svelte';
  import { readReceipt } from './expense-receipt-reader';
  import { expenseStatusLabel, expenseStatusOf, expenseStatusVariant } from './expense-status';
  import { standaloneActionMessage } from '../../../routes/app/standalone-locale';
  import { expenseCopy, expenseLocaleTag, type ExpenseCopyKey } from './expense-copy';
  import { ownUnitPriceFor } from '../own-unit-price';

  let {
    data,
    isAuditor,
    availableProjects,
    saveOfflineDraft,
    translate,
    locale: shellLocale,
  }: {
    /** The shell's live language: the switcher changes it without a reload. */
    locale?: PortalLocale;
    data: PortalData;
    isAuditor: boolean;
    availableProjects: Row[];
    saveOfflineDraft: (
      event: SubmitEvent,
      entityType: 'time' | 'daily_report' | 'technical_report' | 'expense',
    ) => Promise<{ saved: boolean; error?: string }>;
    translate: (value: string) => string;
    controlledValue: (domain: ControlledValueDomain, value: unknown) => string;
  } = $props();

  const locale = $derived(
    shellLocale ?? normalizePortalLocale($page.url.searchParams.get('lang') ?? data.locale),
  );
  const tag = $derived(expenseLocaleTag[locale]);
  const c = (key: ExpenseCopyKey, params: Record<string, string | number> = {}): string =>
    expenseCopy(locale, key, params);

  const role = $derived(String(data.user.role));
  const me = $derived(String(data.user.id));
  const isOwner = $derived(role === 'owner_admin');
  // Office review 2026-11-30: the PM also records expenses for people on his projects.
  const canRecordForOthers = $derived(isOwner || role === 'project_manager');
  const isSupplierTechnician = $derived(
    ($page.data as { chromeUser?: { workforceProfile?: string | null } | null }).chromeUser
      ?.workforceProfile === 'external_technician',
  );
  const supplierRules = $derived(
    ((data as { supplierExpenseRules?: unknown }).supplierExpenseRules ?? []) as Array<{
      projectId: string;
      projectName: string;
      carrier: 'ja' | 'supplier';
      supplierName: string;
      since?: string | null;
      previousCarrier?: 'ja' | 'supplier' | null;
      next?: { carrier: 'ja' | 'supplier'; from: string } | null;
    }>,
  );
  /** Item 14: banner text with the rule date, who paid before and any later change. */
  function supplierRuleText(rule: (typeof supplierRules)[number]): string {
    const params = { project: rule.projectName, supplier: rule.supplierName };
    const base =
      rule.since && rule.previousCarrier && rule.previousCarrier !== rule.carrier
        ? supplierExpenseText(locale, rule.carrier === 'supplier' ? 'techSupplierSince' : 'techJaSince', {
            ...params,
            date: shortDay(rule.since),
          })
        : supplierExpenseText(locale, rule.carrier === 'supplier' ? 'techSupplier' : 'techJa', params);
    return rule.next
      ? `${base} ${supplierExpenseText(locale, rule.next.carrier === 'supplier' ? 'techNextSupplier' : 'techNextJa', { ...params, date: shortDay(rule.next.from) })}`
      : base;
  }
  /** Item 14: "Paid back by J&A · refund pending" on a technician's own expense. */
  function paybackText(row: Row): string {
    const by = text(row, 'paid_back_by');
    if (by === 'supplier') return supplierExpenseText(locale, 'paidBackSupplier');
    if (by !== 'ja') return '';
    const state = text(row, 'refund_state');
    const refunded = text(row, 'refunded_on');
    const status =
      state === 'paid'
        ? refunded
          ? supplierExpenseText(locale, 'refundPaidOn', { date: shortDay(refunded) })
          : supplierExpenseText(locale, 'refundPaid')
        : state === 'scheduled'
          ? supplierExpenseText(locale, 'refundScheduled')
          : state === 'pending'
            ? supplierExpenseText(locale, 'refundPending')
            : '';
    return status
      ? `${supplierExpenseText(locale, 'paidBackJa')} · ${status}`
      : supplierExpenseText(locale, 'paidBackJa');
  }
  const canOverridePayer = $derived(['owner_admin', 'finance_admin'].includes(role));
  const canRecord = $derived(!isAuditor);
  const text = (row: Row | undefined, key: string): string => {
    const value = row?.[key];
    return value === null || value === undefined ? '' : String(value);
  };

  /* ---------------------------------------------------------------- data */
  const projects = $derived(availableProjects.filter((p) => text(p, 'status') !== 'archived'));
  const archivedProjectIds = $derived(
    new Set(
      availableProjects.filter((p) => text(p, 'status') === 'archived').map((p) => text(p, 'id')),
    ),
  );
  const records = $derived((data.records ?? []).filter((row) => row.approval_state !== 'void'));
  const people = $derived(
    [...(data.workers ?? [])]
      .map((w) => ({ id: text(w, 'id'), name: personDisplayName(text(w, 'name')) }))
      .filter((w) => w.id && w.name)
      .sort((a, b) => a.name.localeCompare(b.name)),
  );

  /* -------------------------------------------------------------- views */
  // Two separate experiences: capture (add + submit, every role) and the
  // review overview (owner, finance, PM for their projects).
  const canReview = $derived(
    ['owner_admin', 'finance_admin', 'project_manager', 'auditor_read_only'].includes(role),
  );
  const readOnlyViewer = $derived(role === 'auditor_read_only');
  let view = $derived<'capture' | 'overview'>(
    canReview && (data.expenseView === 'overview' || readOnlyViewer) ? 'overview' : 'capture',
  );
  function chooseView(next: 'capture' | 'overview'): void {
    view = next;
    if (typeof window === 'undefined') return;
    // Each view is loaded on the server (capture: own recent items; overview: aggregates).
    const url = new URL(window.location.href);
    for (const key of [...url.searchParams.keys()])
      if (!['lang', 'includeArchived'].includes(key)) url.searchParams.delete(key);
    url.searchParams.set('view', next);
    void goto(url, { noScroll: true, keepFocus: true });
  }

  // A conditional fragment strips a leading literal space; keep the wrap point between parts.
  const metadataGap = ' ';
  const statusOf = expenseStatusOf;
  const statusLabel = expenseStatusLabel;
  const statusVariant = expenseStatusVariant;

  /* ---------------------------------------------------- capture scope */
  // Capture shows the person's own items (and crew entries they recorded);
  // the owner also sees every draft so entries made for others get submitted.
  const mine = $derived(
    records.filter(
      (row) =>
        text(row, 'worker_id') === me ||
        text(row, 'crew_recorded_by_user_id') === me ||
        Number(row.created_by_me ?? 0) === 1,
    ),
  );
  // The server already limits this to the last few weeks plus open items.
  const visible = $derived(mine);
  const capture = $derived(data.expenseCapture ?? { weeks: 4, from: '', olderCount: 0 });
  function showOlder(): void {
    const url = new URL($page.url);
    url.searchParams.set('weeks', String(capture.weeks + 4));
    void goto(url, { noScroll: true, keepFocus: true });
  }

  /* --------------------------------------------------------------- weeks */
  function mondayOf(date: string): string {
    const parsed = new SvelteDate(`${date}T00:00:00Z`);
    if (!Number.isFinite(parsed.valueOf())) return date;
    parsed.setUTCDate(parsed.getUTCDate() - ((parsed.getUTCDay() + 6) % 7));
    return parsed.toISOString().slice(0, 10);
  }
  function addDays(date: string, days: number): string {
    const parsed = new SvelteDate(`${date}T00:00:00Z`);
    parsed.setUTCDate(parsed.getUTCDate() + days);
    return parsed.toISOString().slice(0, 10);
  }
  function weekRange(start: string): string {
    const format = new Intl.DateTimeFormat(tag, {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
    const from = new Date(`${start}T00:00:00Z`);
    const to = new Date(`${addDays(start, 6)}T00:00:00Z`);
    return typeof format.formatRange === 'function'
      ? format.formatRange(from, to)
      : `${format.format(from)} – ${format.format(to)}`;
  }
  function shortDay(date: string): string {
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!Number.isFinite(parsed.valueOf())) return date;
    return new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      parsed,
    );
  }
  function dayLabel(date: string): string {
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!Number.isFinite(parsed.valueOf())) return date;
    return new Intl.DateTimeFormat(tag, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(parsed);
  }
  /** Exact per-currency totals using bigint minor units (never floats). */
  function totals(rows: Row[]): string[] {
    const sums = new SvelteMap<string, bigint>();
    for (const row of rows) {
      // A returned original that has a correction is replaced by it; rejected
      // claims are not owed. Neither counts toward the week total.
      if (text(row, 'active_correction_id') || row.approval_state === 'rejected') continue;
      const minor = text(row, 'amount_minor');
      if (!/^-?\d+$/u.test(minor)) continue;
      const currency = text(row, 'currency') || 'USD';
      sums.set(currency, (sums.get(currency) ?? 0n) + BigInt(minor));
    }
    // One line per currency: amounts in different currencies are never added.
    const lines = [...sums.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, minor]) => money(minor.toString(), currency, tag));
    return lines.length ? lines : ['—'];
  }

  type PersonBlock = { workerId: string; workerName: string; rows: Row[]; drafts: Row[] };
  type Week = { start: string; rows: Row[]; people: PersonBlock[] };
  const weeks = $derived.by((): Week[] => {
    const byWeek = new SvelteMap<string, Row[]>();
    for (const row of visible) {
      const start = mondayOf(text(row, 'spent_on'));
      byWeek.set(start, [...(byWeek.get(start) ?? []), row]);
    }
    return [...byWeek.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([start, rows]) => {
        const byPerson = new SvelteMap<string, Row[]>();
        for (const row of rows) {
          const id = text(row, 'worker_id');
          byPerson.set(id, [...(byPerson.get(id) ?? []), row]);
        }
        const blocks = [...byPerson.entries()]
          .map(([workerId, personRows]) => ({
            workerId,
            workerName: personDisplayName(text(personRows[0], 'worker_name')),
            rows: [...personRows].sort((a, b) =>
              text(b, 'spent_on').localeCompare(text(a, 'spent_on')),
            ),
            drafts: personRows.filter(
              (row) =>
                row.approval_state === 'draft' && !archivedProjectIds.has(text(row, 'project_id')),
            ),
          }))
          .sort((a, b) =>
            a.workerId === me
              ? -1
              : b.workerId === me
                ? 1
                : a.workerName.localeCompare(b.workerName),
          );
        return { start, rows, people: blocks };
      });
  });
  const shownWeeks = $derived(weeks);
  // T73: a crew chief's headline is his own money; each crew member keeps a
  // separate subtotal on his own line. The owner's view still sums everyone.
  const headlineRows = (week: Week): Row[] =>
    isOwner ? week.rows : week.rows.filter((row) => text(row, 'worker_id') === me);
  const showPersonHeaders = $derived(mine.some((row) => text(row, 'worker_id') !== me));
  let breakdown = $state<{ start: string; workerId?: string } | null>(null);
  const breakdownWeek = $derived(shownWeeks.find((week) => week.start === breakdown?.start));
  const breakdownPerson = $derived(breakdownWeek?.people.find((block) => block.workerId === breakdown?.workerId));
  const breakdownRows = $derived((breakdownPerson?.rows ?? (breakdownWeek ? headlineRows(breakdownWeek) : []))
    .filter((row) => !text(row, 'active_correction_id') && row.approval_state !== 'rejected'));
  const canSubmitBlock = (block: PersonBlock): boolean =>
    !isAuditor && block.drafts.length > 0 && (block.workerId === me || isOwner);

  function canEdit(row: Row): boolean {
    return (
      !isAuditor &&
      row.approval_state === 'draft' &&
      !row.shared_receipt_allocated &&
      !row.linked_pair_time_id &&
      Number(row.correction_linked ?? 0) !== 1 &&
      (text(row, 'worker_id') === me || text(row, 'crew_recorded_by_user_id') === me || isOwner)
    );
  }
  /** Hotel claims are counted in nights (owner decision 2026-12-05). */
  function nightsCategory(category: string): boolean {
    return category === 'hotel' || category === 'accommodation';
  }
  /** "4 x 40.00 = 160.00" ("5 nights x 80.00 = 400.00" for a hotel); '' for a single amount. */
  function quantityLine(row: Row): string {
    const quantity = Number(text(row, 'quantity'));
    const unit = text(row, 'unit_amount_minor');
    if (!(quantity >= 2) || !unit) return '';
    const currency = text(row, 'currency') || 'USD';
    return c(nightsCategory(text(row, 'category')) ? 'nightsLine' : 'totalLine', {
      qty: quantity,
      unit: money(unit, currency, tag),
      total: money(text(row, 'amount_minor'), currency, tag),
    });
  }
  function categoryLabel(value: string): string {
    const primary = primaryExpenseCategories.find((item) => item.value === value);
    if (primary) return c(primary.copy as ExpenseCopyKey);
    return translate(expenseCategories.find(([key]) => key === value)?.[1] ?? value);
  }
  const detailHref = (row: Row): string =>
    `${base}/app/expenses/${encodeURIComponent(text(row, 'id'))}?lang=${locale}`;

  const captureRowHref = (row: Row): string =>
    !isOwner && canEdit(row)
      ? `${base}/app/expenses?edit=${encodeURIComponent(text(row, 'id'))}&lang=${locale}`
      : detailHref(row);

  let expenseEditorTarget = $state<{ id: string; workerName: string; date: string } | null>(null);
  function openExpenseRow(row: Row): void {
    if (isOwner) {
      expenseEditorTarget = {
        id: text(row, 'id'),
        workerName: personDisplayName(text(row, 'worker_name')),
        date: dayLabel(text(row, 'spent_on')),
      };
    } else if (canEdit(row)) {
      openEdit(row);
    } else {
      void goto(detailHref(row));
    }
  }

  function openExpenseLink(event: MouseEvent, row: Row): void {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openExpenseRow(row);
  }

  /* ---------------------------------------------------------- the form */
  type Mode = 'create' | 'edit';
  let mode = $state<Mode | null>(null);
  let entryKind = $state<'receipt' | 'allowance'>('receipt');
  let allowanceOpened = $state(false);
  let allowanceSaved = $state(false);
  let receiptForm: HTMLFormElement | undefined = $state();
  const allowAllowanceEntry = $derived(role === 'owner_admin' || role === 'finance_admin');
  const allowanceProjects = $derived(projects.map(row => ({
    id: text(row, 'id'), name: text(row, 'name'), number: text(row, 'project_number'),
  })));
  let formKey = $state(0);
  let editing = $state<Row | null>(null);
  /** Inline "Delete this draft?" step before the destructive post. */
  let confirmingDelete = $state(false);
  let deleteDraftButton = $state<HTMLButtonElement>();
  let keepDraftButton = $state<HTMLButtonElement>();
  async function confirmDraftDeletion(open: boolean) {
    confirmingDelete = open;
    await tick();
    (open ? keepDraftButton : deleteDraftButton)?.focus();
  }
  let fDate = $state('');
  let fProject = $state('');
  let fWorker = $state('');
  let fCategory = $state('meals');
  let moreCategories = $state(false);
  let fAmount = $state('');
  /** Plan 02 section 11: "4 meals x 40.00". Empty or 1 is a single amount. */
  let fQuantity = $state('1');
  let fCurrency = $state('USD');
  let fNote = $state('');
  let fVendor = $state('');
  let fWhoPaid = $state('');
  let fRefund = $state('policy');
  const refundName = $derived(people.find(person => person.id === (editing ? text(editing, 'worker_id') : fWorker))?.name || personDisplayName(data.user.name));
  let fPaymentMethod = $state('');
  let fTimeEntryId = $state('');
  let requestId = $state('');
  let addAnother = $state(false);
  let savedAnother = $state(false);
  let saving = $state(false);
  let formError = $state('');
  let formProblem = $state<ProblemData | null>(null);
  /** Owner: resend the same expense with "Extend the assignment to this day and save". */
  let ensureAssignment = $state(false);
  const ownerExtension = $derived(
    isOwner && formProblem?.code === 'OWNER_ASSIGNMENT_EXTENSION_AVAILABLE',
  );
  /** Item 24 (call 2026-12-04): who, where and which day, so the fix reads as one step. */
  const ownerExtensionDetail = $derived(
    ownerExtension
      ? ((formProblem as { ownerAssignment?: Record<string, unknown> } | null)?.ownerAssignment ??
          null)
      : null,
  );
  const extendAndSave = async (event: MouseEvent) => {
    ensureAssignment = true;
    await tick();
    (event.currentTarget as HTMLElement).closest('form')?.requestSubmit();
  };
  let receiptInput = $state<HTMLInputElement>();
  let receiptUrl = $state<string | null>(null);
  let receiptName = $state('');
  let receiptIsImage = $state(false);
  let receiptReading = $state(false);
  let receiptFilled = $state(false);
  /** The receipt could not be read (or showed no amount): say so, never stay silent. */
  let receiptUnread = $state(false);
  /** Amount came from the receipt reader: highlighted until the person checks/edits it. */
  let amountSuggested = $state(false);
  const quantityNumber = $derived(
    /^[1-9]\d{0,2}$/u.test(fQuantity.trim()) ? Number(fQuantity.trim()) : 0,
  );
  const quantityValid = $derived(quantityNumber >= 1);
  const nights = $derived(nightsCategory(fCategory));
  /** "Total: 4 x 40.00 = 160.00", exact in minor units (never floating point). */
  const quantityTotal = $derived.by(() => {
    if (quantityNumber < 2) return '';
    const unit = inputTextToMinor(fAmount.trim(), fCurrency);
    if (unit === null || unit <= 0n) return '';
    return c(nights ? 'nightsLine' : 'totalLine', {
      qty: quantityNumber,
      unit: money(unit.toString(), fCurrency, tag),
      total: money((unit * BigInt(quantityNumber)).toString(), fCurrency, tag),
    });
  });
  /** T22: the currency field is highlighted whenever the amount is suggested from a receipt. */
  let currencyFromReceipt = $state('');
  let currencyTouched = $state(false);
  let amountTouched = false;
  let dateTouched = false;
  let crewOptions = $state<Array<{ id: string; name: string }>>([]);
  /**
   * Plan 02 §11 rule 4: "Amount each" prefilled from the person's OWN Extras item counted by
   * quantity for this category (his worker unit, in his pay currency). The value we put in;
   * once he types another amount it is his and is never overwritten.
   */
  let prefilledAmount = $state('');
  $effect(() => {
    // A new form (open, "Save and add another") starts again from the item's price.
    void formKey;
    if (mode !== 'create') return;
    const forMe = !isOwner && (fWorker || me) === me;
    const price = forMe ? ownUnitPriceFor(data.ownUnitPrices, fProject, fCategory) : null;
    untrack(() => {
      const ours = !fAmount.trim() || (prefilledAmount !== '' && fAmount === prefilledAmount);
      if (!ours || amountSuggested) return;
      if (price) {
        const value = minorToInputText(price.unitMinor, price.payCurrency);
        fAmount = value;
        prefilledAmount = value;
        if (!currencyTouched) fCurrency = price.payCurrency;
      } else if (prefilledAmount) {
        if (fAmount === prefilledAmount) fAmount = '';
        prefilledAmount = '';
        if (!currencyTouched) fCurrency = projectCurrency(fProject);
      }
    });
  });

  const projectCurrency = (id: string): string =>
    text(
      projects.find((p) => text(p, 'id') === id),
      'currency',
    ) || 'USD';
  const lastProjectKey = (): string => `ja-expense-last-project:${me}`;
  const lastCategoryKey = (): string => `ja-expense-last-category:${me}`;
  /**
   * Last category this person used (start there next time instead of always
   * "Meals"): this device's last choice, else the person's latest expense.
   */
  function rememberedCategory(): string {
    const known = (value: string) => expenseCategories.some(([key]) => key === value);
    try {
      const saved = localStorage.getItem(lastCategoryKey()) ?? '';
      if (known(saved)) return saved;
    } catch {
      /* Fall back to the latest expense below. */
    }
    const latest = records
      .filter((row) => text(row, 'worker_id') === me)
      .sort((a, b) =>
        (text(b, 'created_at') || text(b, 'spent_on')).localeCompare(
          text(a, 'created_at') || text(a, 'spent_on'),
        ),
      )[0];
    const category = text(latest, 'category');
    return known(category) ? category : 'meals';
  }
  function rememberCategory(value: string): void {
    try {
      if (expenseCategories.some(([key]) => key === value))
        localStorage.setItem(lastCategoryKey(), value);
    } catch {
      /* Remembering the category is only a convenience. */
    }
  }
  function rememberedProject(): string {
    try {
      const saved = localStorage.getItem(lastProjectKey()) ?? '';
      return projects.some((p) => text(p, 'id') === saved) ? saved : '';
    } catch {
      return '';
    }
  }

  function clearReceipt(): void {
    if (receiptUrl) URL.revokeObjectURL(receiptUrl);
    receiptUrl = null;
    receiptName = '';
    receiptIsImage = false;
    receiptFilled = false;
    receiptUnread = false;
    receiptReading = false;
    amountSuggested = false;
    currencyFromReceipt = '';
    if (receiptInput) receiptInput.value = '';
  }
  /** Camera photo: move it into the named receipt input so the form sends it. */
  function onCameraChange(event: Event): void {
    const files = (event.currentTarget as HTMLInputElement).files;
    if (!files?.length || !receiptInput) return;
    const transfer = new DataTransfer();
    transfer.items.add(files[0]!);
    receiptInput.files = transfer.files;
    (event.currentTarget as HTMLInputElement).value = '';
    receiptInput.dispatchEvent(new Event('change', { bubbles: true }));
  }
  /** Same limit as the server (expense-actions validateExpenseReceipt): checked before upload. */
  const RECEIPT_MAX_BYTES = 10_000_000;
  let receiptTooBig = $state('');
  function onReceiptChange(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const picked = input.files?.[0];
    // T54: a too-large photo is refused here, once, before a slow phone upload.
    receiptTooBig = picked && picked.size > RECEIPT_MAX_BYTES ? picked.name : '';
    if (receiptTooBig) input.value = '';
    const file = receiptTooBig ? undefined : picked;
    if (receiptUrl) URL.revokeObjectURL(receiptUrl);
    receiptName = file?.name ?? '';
    receiptIsImage = Boolean(file?.type.startsWith('image/'));
    receiptUrl = file ? URL.createObjectURL(file) : null;
    receiptFilled = false;
    receiptUnread = false;
    if (!file || mode !== 'create') return;
    const scope = formKey;
    const current = () => scope === formKey && mode === 'create' && receiptName === file.name;
    receiptReading = true;
    void readReceipt(file, locale, { stillNeeded: current })
      .then((facts) => {
        if (!current()) return;
        receiptUnread = facts.unread && !fAmount.trim();
        let filled = false;
        if (
          facts.currency &&
          (CURRENCIES as readonly string[]).includes(facts.currency) &&
          !currencyTouched
        ) {
          fCurrency = facts.currency;
          currencyFromReceipt = facts.currency;
          filled = true;
        }
        if (
          facts.amount &&
          !amountTouched &&
          (!fAmount.trim() || (prefilledAmount !== '' && fAmount === prefilledAmount))
        ) {
          prefilledAmount = '';
          fAmount = facts.amount;
          amountSuggested = true;
          filled = true;
        }
        if (facts.date && !dateTouched) {
          fDate = facts.date;
          filled = true;
        }
        receiptFilled = filled;
      })
      .finally(() => {
        if (scope === formKey) receiptReading = false;
      });
  }

  function captureDefaults(params: URLSearchParams): { date: string; project: string } {
    const requestedDate = params.get('date') ?? '';
    const parsedDate = new Date(`${requestedDate}T00:00:00Z`);
    const date =
      /^\d{4}-\d{2}-\d{2}$/u.test(requestedDate) &&
      Number.isFinite(parsedDate.getTime()) &&
      parsedDate.toISOString().slice(0, 10) === requestedDate
        ? requestedDate
        : localToday();
    const requestedProject = params.get('project') ?? '';
    const project = projects.some((p) => text(p, 'id') === requestedProject)
      ? requestedProject
      : projects.length === 1
        ? text(projects[0], 'id')
        : rememberedProject();
    return { date, project };
  }
  function openCreate(): void {
    if (!canRecord || projects.length === 0) return;
    const params = new URL(window.location.href).searchParams;
    const defaults = captureDefaults(params);
    entryKind = 'receipt';
    allowanceOpened = false;
    allowanceSaved = false;
    fDate = defaults.date;
    fProject = defaults.project;
    const requestedWorker = params.get('worker') ?? '';
    // T20: never leave Person blank. The owner starts on the requested person (or
    // "me" = ''); a crew chief starts on the requested crew member, else himself.
    // The crew list loads after the form opens; the effect below falls back to "me"
    // when the requested person is not one of the chief's crew.
    fWorker = isOwner
      ? people.some((p) => p.id === requestedWorker)
        ? requestedWorker
        : ''
      : requestedWorker || me;
    fCategory = rememberedCategory();
    moreCategories = !primaryExpenseCategories.some((item) => item.value === fCategory);
    fAmount = '';
    prefilledAmount = '';
    fQuantity = '1';
    fCurrency = projectCurrency(fProject);
    fNote = fVendor = fWhoPaid = fPaymentMethod = '';
    fRefund = 'policy';
    fTimeEntryId = params.get('timeEntry') ?? '';
    requestId = crypto.randomUUID();
    savedAnother = false;
    amountTouched = false;
    currencyTouched = false;
    dateTouched = false;
    formError = '';
    formProblem = null;
    editing = null;
    clearReceipt();
    formKey += 1;
    mode = 'create';
  }
  function openEdit(row: Row): void {
    confirmingDelete = false;
    if (!canEdit(row)) return;
    editing = row;
    fDate = text(row, 'spent_on');
    fProject = text(row, 'project_id');
    fCategory = text(row, 'category') || 'other';
    moreCategories = !primaryExpenseCategories.some((item) => item.value === fCategory);
    const minor = text(row, 'amount_minor');
    fCurrency = text(row, 'currency');
    // A per-unit expense opens as "Amount each" x "Quantity" (the total is derived).
    const storedQuantity = Number(text(row, 'quantity'));
    const storedUnit = text(row, 'unit_amount_minor');
    fQuantity = storedQuantity >= 2 && storedUnit ? String(storedQuantity) : '1';
    fAmount = minorToInputText(storedQuantity >= 2 && storedUnit ? storedUnit : minor, fCurrency);
    // The server fills "<Category> expense" when no note was typed; show it as empty.
    const englishLabel = expenseCategories.find(([key]) => key === fCategory)?.[1] ?? '';
    fNote = text(row, 'description') === `${englishLabel} expense` ? '' : text(row, 'description');
    fVendor = text(row, 'vendor');
    fWhoPaid = text(row, 'who_paid');
    fRefund = row.reimbursement_override == null ? 'policy' : Number(row.reimbursement_override) === 1 ? 'yes' : 'no';
    fPaymentMethod = text(row, 'payment_method');
    formError = '';
    formProblem = null;
    clearReceipt();
    formKey += 1;
    mode = 'edit';
  }
  function closeForm(): void {
    mode = null;
    editing = null;
    clearReceipt();
  }
  function selectProject(id: string): void {
    fProject = id;
    fCurrency = projectCurrency(id);
  }

  // A crew chief may record for delegated workers on a project/day; show the
  // picker only when the server says such workers exist.
  $effect(() => {
    if (mode !== 'create' || role !== 'worker' || !fProject || !fDate) {
      crewOptions = [];
      if (mode === 'create' && role !== 'owner_admin' && fWorker !== me) fWorker = me;
      return;
    }
    const controller = new AbortController();
    const query = new URLSearchParams({ projectId: fProject, date: fDate });
    void fetch(`${base}/app/api/expenses/crew-workers?${query}`, {
      signal: controller.signal,
      credentials: 'same-origin',
    })
      .then(async (response) => {
        if (!response.ok) return;
        const payload = (await response.json()) as {
          workers?: Array<{ id: string; name: string }>;
        };
        if (controller.signal.aborted) return;
        crewOptions = (payload.workers ?? []).filter((worker) => worker.id !== me);
        if (fWorker !== me && !crewOptions.some((worker) => worker.id === fWorker)) fWorker = me;
      })
      .catch(() => {
        /* Lookup failures leave the expense recorded for the signed-in worker. */
      });
    return () => controller.abort();
  });

  const submitForm = createOperationalSubmit({
    locale: () => locale,
    translate: (value) => translate(value),
    setSaving: (value) => {
      saving = value;
    },
    setError: (value) => {
      formError = value;
    },
    setProblem: (value) => {
      formProblem = value;
      ensureAssignment = false;
    },
    onSuccess: () => {
      if (mode === 'create') {
        try {
          localStorage.setItem(lastProjectKey(), fProject);
        } catch {
          /* Remembering the project is only a convenience. */
        }
        rememberCategory(fCategory);
      }
      if (mode === 'create' && addAnother) {
        fAmount = '';
        prefilledAmount = '';
        fNote = '';
        fRefund = 'policy';
        fVendor = '';
        fTimeEntryId = '';
        amountTouched = false;
        currencyTouched = false;
        requestId = crypto.randomUUID();
        formError = '';
        formProblem = null;
        clearReceipt();
        savedAnother = true;
        formKey += 1;
        void tick().then(() =>
          document.querySelector<HTMLInputElement>('[data-expense-amount]')?.focus(),
        );
        return;
      }
      closeForm();
    },
    offlineHandled: () => mode === 'create' && data.offlineEnabled !== false,
    inlineProblem: (problem) => problem.code === 'EXPENSE_POSSIBLE_CREW_DUPLICATE',
  });
  /**
   * Phone: the sticky Save bar sits over the bottom of the sheet. When a field
   * gets focus (keyboard opens), scroll it above the bar instead of under it.
   */
  function keepAboveActions(event: FocusEvent): void {
    const field = event.target as HTMLElement | null;
    const form = event.currentTarget as HTMLElement | null;
    if (!field || !form || !field.matches('input, select, textarea')) return;
    const bar = form.querySelector<HTMLElement>('.xp-form-actions');
    if (!bar || bar.contains(field)) return;
    requestAnimationFrame(() => {
      const barTop = bar.getBoundingClientRect().top;
      const bottom = field.getBoundingClientRect().bottom;
      if (bottom + 12 > barTop) field.scrollIntoView({ block: 'center' });
    });
  }
  async function handleOffline(event: SubmitEvent): Promise<void> {
    const result = await saveOfflineDraft(event, 'expense');
    if (result.saved) closeForm();
    else if (result.error) formError = translate(result.error);
  }
  const possibleDuplicate = $derived(formProblem?.code === 'EXPENSE_POSSIBLE_CREW_DUPLICATE');
  /** "Save & send" is offered when this person may submit the record right away. */
  const canSendNow = $derived(
    canRecord &&
      !fTimeEntryId &&
      (mode === 'edit' || !fWorker || fWorker === me || isOwner),
  );
  /** Saving while the receipt is still being read would send an empty amount. */
  const readingBlocks = $derived(receiptReading && !fAmount.trim());

  /* ------------------------------------------------------ week submit */
  let confirmBlock = $state<{ week: string; block: PersonBlock } | null>(null);
  let confirmError = $state('');
  let confirmBusy = $state(false);
  const submitWeek: SubmitFunction = () => {
    confirmBusy = true;
    confirmError = '';
    return async ({ result, update }) => {
      await update({ reset: false });
      confirmBusy = false;
      if (result.type === 'success') confirmBlock = null;
      else
        confirmError =
          (result.type === 'failure' &&
            standaloneActionMessage(locale, result.data as Record<string, unknown>)) ||
          translate('We could not confirm the save. Check the register before submitting again.');
    };
  };

  /* ----------------------------------------------------- entry points */
  useAssistantSurfaceRequest({
    url: () => $page.url,
    surfaces: ['expense-create'],
    activate: () => {
      if (mode !== 'create') openCreate();
    },
    deactivate: () => {
      if (mode === 'create') closeForm();
    },
  });
  let handledEntryRequest = '';
  afterNavigate(({ to }) => {
    const params = to?.url.searchParams;
    if (!params) return;
    const editId = params.get('edit');
    const editRow = editId ? records.find((row) => text(row, 'id') === editId) : undefined;
    const edit = editRow && canEdit(editRow) ? editRow : undefined;
    const action = params.get('action') ?? '';
    const timeEntry = params.get('timeEntry');
    const create = /^record/u.test(action) || Boolean(timeEntry);
    const request = edit
      ? `edit:${editId}`
      : create
        ? JSON.stringify([
            action,
            timeEntry,
            params.get('project'),
            params.get('date'),
            params.get('worker'),
          ])
        : '';
    if (request === handledEntryRequest) return;
    handledEntryRequest = request;
    bulkOpen = false;
    if (edit) openEdit(edit);
    else if (create) openCreate();
    else closeForm();
  });

  /* -------------------------------------------------------- bulk entry */
  type BulkRow = {
    /** Waiting for its turn at the receipt reader (one file every ~10 s). */
    queued?: boolean;
    reading?: boolean;
    filled?: boolean;
    /** The reader found no amount: the person types it. */
    unread?: boolean;
    /** Name of a chosen file over the receipt size limit (refused before upload, T54). */
    tooBig?: string;
    /** The person typed the date: a receipt never overwrites it. */
    dateTouched?: boolean;
    /** The amount came from the receipt reader: marked "check it" until the person edits it. */
    amountSuggested?: boolean;
    /** Currency printed on this receipt when it differs from the batch currency (T22). */
    receiptCurrency?: string;
    key: number;
    date: string;
    category: string;
    amount: string;
    /** Plan 02 section 11: "4 meals x 40.00"; empty or 1 is a single amount. */
    quantity: string;
    note: string;
    file: string;
  };
  let bulkOpen = $state(false);
  let bulkFormKey = $state(0);
  let bulkProject = $state('');
  let bulkCurrency = $state('USD');
  let bulkWorker = $state('');
  /** A crew chief's crew for this project on the rows' dates (same lookup as the single form). */
  let bulkCrewOptions = $state<Array<{ id: string; name: string }>>([]);
  let bulkRows = $state<BulkRow[]>([]);
  let bulkRequestId = $state('');
  let bulkSaving = $state(false);
  let bulkError = $state('');
  let bulkErrorRow = $state<number | null>(null);
  let bulkProblemCode = $state('');
  /** Rows whose receipt is already stored or repeated in this batch (marked, never silently dropped). */
  let bulkDuplicateKeys = $state<number[]>([]);
  /** Which save the person chose, so "save the others" repeats the same intent. */
  let bulkSendNow = $state(true);
  let bulkForm = $state<HTMLFormElement>();
  let nextBulkKey = 0;
  const MORE_CATEGORY = '__more';
  const isPrimaryCategory = (value: string) =>
    primaryExpenseCategories.some((item) => item.value === value);
  // T54: rows of 'Add several' start without a category (a remembered 'Hotel' was silently
  // applied to every receipt); the person picks one per row that has an amount or receipt.
  const blankRow = (date: string): BulkRow => ({
    key: nextBulkKey++,
    date,
    category: '',
    amount: '',
    quantity: '1',
    note: '',
    file: '',
  });
  function openBulk(): void {
    if (!canRecord) return;
    closeForm();
    const defaults = captureDefaults(new URL(window.location.href).searchParams);
    bulkProject = defaults.project;
    bulkCurrency = projectCurrency(bulkProject);
    bulkWorker = '';
    bulkRows = [blankRow(defaults.date), blankRow(defaults.date), blankRow(defaults.date)];
    bulkRequestId = crypto.randomUUID();
    bulkError = '';
    bulkErrorRow = null;
    bulkDuplicateKeys = [];
    bulkFormKey += 1;
    bulkOpen = true;
  }
  async function fillBulkRow(key: number, file: File): Promise<void> {
    const target = bulkRows.find((row) => row.key === key);
    if (!target) return;
    target.queued = false;
    target.reading = true;
    target.unread = false;
    const facts = await readReceipt(file, locale, {
      stillNeeded: () => bulkOpen && bulkRows.some((item) => item.key === key),
    });
    const row = bulkRows.find((item) => item.key === key);
    if (!row) return;
    row.reading = false;
    // A receipt prints a total: it never fills "Amount each" of a row with a quantity.
    if (facts.amount && !row.amount.trim() && expenseQuantityNumber(row.quantity) === 1) {
      row.amount = facts.amount;
      row.amountSuggested = true;
      row.filled = true;
    }
    if (facts.unread && !row.amount.trim()) row.unread = true;
    if (facts.currency && facts.currency !== bulkCurrency) row.receiptCurrency = facts.currency;
    // B9: a date the person typed stays; the receipt only fills an untouched date.
    if (facts.date && !row.dateTouched) {
      row.date = facts.date;
      row.filled = true;
    }
  }
  /** Camera photo for one row: move it into that row's receipt input (same as single entry). */
  function onBulkCamera(event: Event, key: number): void {
    const camera = event.currentTarget as HTMLInputElement;
    const picked = camera.files?.[0];
    camera.value = '';
    const target = document.querySelector<HTMLInputElement>(`[data-bulk-file="${key}"]`);
    if (!picked || !target || typeof DataTransfer === 'undefined') return;
    const transfer = new DataTransfer();
    transfer.items.add(picked);
    target.files = transfer.files;
    target.dispatchEvent(new Event('change', { bubbles: true }));
  }
  /** One row's receipt input changed (picked, photographed or cleared). */
  function onBulkFileChange(event: Event, row: BulkRow): void {
    const input = event.currentTarget as HTMLInputElement;
    const picked = input.files?.[0];
    row.tooBig = picked && picked.size > RECEIPT_MAX_BYTES ? picked.name : '';
    if (row.tooBig) input.value = '';
    const file = row.tooBig ? undefined : picked;
    row.file = file?.name ?? '';
    row.filled = false;
    row.amountSuggested = false;
    bulkDuplicateKeys = bulkDuplicateKeys.filter((key) => key !== row.key);
    if (file) void fillBulkRow(row.key, file);
  }
  /** Several receipts at once: one draft row per file, each read for amount and date. */
  async function onBulkReceipts(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const kept = bulkRows.filter((row) => row.amount.trim() || row.file);
    const files = [...(input.files ?? [])].slice(0, Math.max(0, 20 - kept.length));
    input.value = '';
    if (!files.length) return;
    const start = kept.at(-1)?.date ?? localToday();
    // B9: a file over 10 MB gets its row, marked with its name, and is never uploaded or read.
    const added = files.map((file) =>
      file.size > RECEIPT_MAX_BYTES
        ? { ...blankRow(start), tooBig: file.name }
        : { ...blankRow(start), file: file.name, queued: true },
    );
    bulkRows = [...kept, ...added];
    await tick();
    added.forEach((row, index) => {
      if (row.tooBig) return;
      const target = document.querySelector<HTMLInputElement>(`[data-bulk-file="${row.key}"]`);
      if (!target || typeof DataTransfer === 'undefined') return;
      const transfer = new DataTransfer();
      transfer.items.add(files[index]!);
      target.files = transfer.files;
    });
    for (const [index, row] of added.entries()) {
      if (!bulkOpen) return;
      if (row.tooBig) continue;
      await fillBulkRow(row.key, files[index]!);
    }
    // Rows removed or a closed sheet must never stay "waiting".
    for (const row of bulkRows) row.queued = false;
  }
  function addBulkRow(): void {
    if (bulkRows.length >= 20) return;
    bulkRows = [...bulkRows, blankRow(bulkRows.at(-1)?.date ?? localToday())];
  }
  /** Exact decimal-to-minor parsing for the live total (no floating point). */
  function decimalMinor(value: string): bigint | null {
    return inputTextToMinor(value, bulkCurrency);
  }
  // T54: a row with amount 0 and no receipt is not an expense to send.
  const bulkFilled = $derived(
    bulkRows.filter((row) => row.file || (decimalMinor(row.amount) ?? 0n) > 0n),
  );
  // A2: a crew chief may record several expenses for his crew, like the single form.
  // The server checks the crew grant for every row; the list is the union over the rows' dates.
  const bulkDateKey = $derived(
    [...new Set(bulkRows.map((row) => row.date).filter((date) => /^\d{4}-\d{2}-\d{2}$/u.test(date)))]
      .sort()
      .join(','),
  );
  $effect(() => {
    const dates = bulkDateKey ? bulkDateKey.split(',') : [];
    if (!bulkOpen || role !== 'worker' || !bulkProject || dates.length === 0) {
      bulkCrewOptions = [];
      if (role === 'worker' && untrack(() => bulkWorker)) bulkWorker = '';
      return;
    }
    const controller = new AbortController();
    const project = bulkProject;
    void Promise.all(
      dates.map((date) =>
        fetch(
          `${base}/app/api/expenses/crew-workers?${new URLSearchParams({ projectId: project, date })}`,
          { signal: controller.signal, credentials: 'same-origin' },
        )
          .then(async (response) =>
            response.ok
              ? (((await response.json()) as { workers?: Array<{ id: string; name: string }> })
                  .workers ?? [])
              : [],
          )
          .catch(() => [] as Array<{ id: string; name: string }>),
      ),
    ).then((lists) => {
      if (controller.signal.aborted) return;
      const byId = new SvelteMap<string, { id: string; name: string }>();
      for (const worker of lists.flat()) if (worker.id !== me) byId.set(worker.id, worker);
      bulkCrewOptions = [...byId.values()].sort((a, b) =>
        personDisplayName(a.name).localeCompare(personDisplayName(b.name)),
      );
      if (bulkWorker && !byId.has(bulkWorker)) bulkWorker = '';
    });
    return () => controller.abort();
  });
  /** Same rule as the single form: a chief saves crew rows as drafts (no "Save & send"). */
  const bulkCanSendNow = $derived(!bulkWorker || bulkWorker === me || canRecordForOthers);
  /** Receipts still being read: saving now would send rows without an amount. */
  const bulkPending = $derived(bulkRows.filter((row) => row.queued || row.reading).length);
  const bulkTotal = $derived(
    money(
      bulkFilled
        .reduce(
          (sum, row) =>
            sum +
            (expenseQuantityTotalMinor(row.quantity, row.amount, bulkCurrency) ??
              decimalMinor(row.amount) ??
              0n),
          0n,
        )
        .toString(),
      bulkCurrency,
      tag,
    ),
  );
  const submitBulk = createOperationalSubmit({
    locale: () => locale,
    translate: (value) => translate(value),
    setSaving: (value) => {
      bulkSaving = value;
    },
    setError: (value) => {
      bulkError = value;
    },
    setProblem: (value) => {
      bulkProblemCode = value?.code ?? '';
      const problem = value as (ProblemData & { batchRow?: number; batchRows?: unknown }) | null;
      const row = problem?.batchRow;
      bulkErrorRow = typeof row === 'number' ? row : null;
      bulkDuplicateKeys =
        problem?.code === 'EXPENSE_RECEIPT_DUPLICATE_CONTENT'
          ? (Array.isArray(problem.batchRows) ? problem.batchRows : [row])
              .map((index) => (typeof index === 'number' ? bulkRows[index]?.key : undefined))
              .filter((key): key is number => typeof key === 'number')
          : [];
    },
    onSuccess: () => {
      try {
        localStorage.setItem(lastProjectKey(), bulkProject);
      } catch {
        /* Remembering the project is only a convenience. */
      }
      const used = bulkFilled.at(-1)?.category;
      if (used) rememberCategory(used);
      bulkOpen = false;
    },
    offlineHandled: () => false,
  });
  const bulkDuplicateLabels = $derived(
    bulkRows
      .map((row, index) => (bulkDuplicateKeys.includes(row.key) ? c('rowLabel', { n: index + 1 }) : ''))
      .filter(Boolean)
      .join(', '),
  );
  const bulkOthers = $derived(bulkFilled.filter((row) => !bulkDuplicateKeys.includes(row.key)).length);
  /** Only after the person confirms: drop the marked rows and save the rest the same way. */
  async function saveOtherBulkRows(): Promise<void> {
    const remove = new Set(bulkDuplicateKeys);
    bulkRows = bulkRows.filter((row) => !remove.has(row.key));
    bulkDuplicateKeys = [];
    bulkError = '';
    bulkErrorRow = null;
    await tick();
    const submitter = bulkForm?.querySelector<HTMLButtonElement>(
      bulkSendNow && bulkCanSendNow ? '[data-expense-bulk-send]' : '[data-expense-bulk-save]',
    );
    if (bulkForm && submitter) bulkForm.requestSubmit(submitter);
  }
</script>

{#snippet categoryIcon(value: string)}
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    {#if value === 'meals'}
      <path d="M7 3v8a2 2 0 0 0 2 2v8M11 3v8M5 3v8a2 2 0 0 0 2 2M17 3c-2 2-2 6 0 8v10" />
    {:else if value === 'hotel'}
      <path d="M3 20V6M3 14h18v6M3 11h7V9a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v5" />
    {:else if value === 'fuel'}
      <path
        d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M4 10h10M14 8l4 3v7a1.5 1.5 0 0 0 3 0V9l-3-3"
      />
    {:else if value === 'ground_transport'}
      <path d="M5 16V7a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v9M5 12h14M5 16h14v2H5zM7 18v2M17 18v2" />
    {:else if value === 'materials'}
      <path d="M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10" />
    {:else}
      <path d="M12 3v18M17 7H9.5a2.5 2.5 0 0 0 0 5h5a2.5 2.5 0 0 1 0 5H7" />
    {/if}
  </svg>
{/snippet}

{#if isOwner && data.undoableExpenses}<ExpenseUndoList items={data.undoableExpenses} {locale}/>{/if}

{#if canReview && !readOnlyViewer}
  <div class="xp-tabs" role="tablist" aria-label={c('title')}>
    <button
      type="button"
      role="tab"
      class="xp-tab"
      aria-selected={view === 'capture'}
      onclick={() => chooseView('capture')}>{c('tabCapture')}</button
    >
    <button
      type="button"
      role="tab"
      class="xp-tab"
      data-expense-overview-tab
      aria-selected={view === 'overview'}
      onclick={() => chooseView('overview')}>{c('tabOverview')}</button
    >
  </div>
{/if}

{#if view === 'overview' && canReview}
  {#if data.expenseOverview}
    <ExpenseOverview
      overview={data.expenseOverview}
      onopen={openExpenseLink}
      {isOwner}
      projects={availableProjects}
      {people}
      {locale}
      {translate}
    />
  {/if}
{:else}
  <div class="xp">
    <header class="xp-head">
      <div>
        <!-- T68: the owner's list holds what the owner recorded, also for other people. -->
        <h2>{isOwner ? c('recentOwnerRecorded') : c('mine')}</h2>
        <p>{c('intro')}</p>
        {#if isSupplierTechnician}
          <!-- D4: who pays this technician's expenses, per project (person > project rule). -->
          {#if supplierRules.length > 0}
            {#each supplierRules as rule (rule.projectId)}
              <p class="xp-muted" data-supplier-expense-note={rule.carrier}>
                {supplierRuleText(rule)}
              </p>
            {/each}
          {:else}
            <p class="xp-muted" data-supplier-expense-note>{c('supplierTechnicianNote')}</p>
          {/if}
        {/if}
        <p class="xp-muted" data-expense-scope>
          {c('captureScope', { weeks: capture.weeks, n: visible.length })}
        </p>
      </div>
      {#if canRecord && projects.length > 0}
        <div class="xp-head-actions">
          <button
            type="button"
            class="secondary-button xp-several"
            onclick={openBulk}
            data-expense-bulk-open>{c('addSeveral')}</button
          >
          <button
            type="button"
            class="xp-add"
            data-expense-primary-cta
            data-assistant-target="expense-create-open"
            onclick={openCreate}
          >
            <span aria-hidden="true">+</span>
            {c('add')}
          </button>
        </div>
      {/if}
    </header>

    {#if canRecord && projects.length === 0}
      <p class="xp-notice" role="status">{c('noProjects')}</p>
    {/if}

    {#if shownWeeks.length === 0}
      <div class="xp-empty" role="status">
        <p>{c('empty')}</p>
      </div>
    {/if}

    {#each shownWeeks as week (week.start)}
      <section class="xp-week" aria-labelledby={`xp-week-${week.start}`}>
        <header class="xp-week-head">
          <h3 id={`xp-week-${week.start}`}>{c('week', { range: weekRange(week.start) })}</h3>
          {#if headlineRows(week).length > 0}<button type="button" class="xp-total xp-breakdown-trigger"
              aria-haspopup="dialog" onclick={() => (breakdown = { start: week.start })}
              >{#each totals(headlineRows(week)) as line (line)}<span>{line}</span>{/each}</button
            >{/if}
        </header>
        {#each week.people as block (block.workerId)}
          <div class="xp-person">
            {#if showPersonHeaders || (isOwner && block.workerId !== me)}
              <button type="button" class="xp-person-name xp-breakdown-trigger" aria-haspopup="dialog"
                onclick={() => (breakdown = { start: week.start, workerId: block.workerId })}>
                {block.workerId === me ? c('me') : block.workerName}
                {#if week.people.length > 1 || (!isOwner && block.workerId !== me)}<span
                    class="xp-muted"
                    >· {totals(block.rows).join(' · ')}</span
                  >{/if}
              </button>
            {/if}
            <ul class="xp-rows">
              {#each block.rows as row (text(row, 'id'))}
                {@const status = statusOf(row)}
                <li class="xp-row" data-status={status}>
                  <span class="xp-icon">{@render categoryIcon(text(row, 'category'))}</span>
                  <div class="xp-row-main">
                    <p class="xp-row-title">
                      <a class="xp-open" data-expense-row-open={text(row, 'id')} href={captureRowHref(row)} onclick={(event) => openExpenseLink(event, row)}
                        >{categoryLabel(text(row, 'category'))}</a
                      >
                      {#if text(row, 'vendor')}<span class="xp-muted">· {text(row, 'vendor')}</span
                        >{/if}
                    </p>
                    <p class="xp-row-meta">
                      <!-- X5: each separator travels with the piece after it, so a
                           wrapped line never ends in a dangling "·". -->
                      <span class="xp-meta-part">{dayLabel(text(row, 'spent_on'))}</span>{#if text(row, 'project_number')}{metadataGap}<span
                          class="xp-meta-part">· {text(row, 'project_number')}</span
                        >{/if}{#if expenseReceiptState(row) === 'attached'}{metadataGap}<span class="xp-meta-part"
                          >· <span class="xp-has-receipt" data-expense-receipt-indicator
                            ><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"
                              ><path d="M21 12.5l-8.5 8.5a5 5 0 0 1-7-7L14 5.5a3.3 3.3 0 0 1 4.7 4.7L10.2 18.7a1.7 1.7 0 0 1-2.4-2.4L15.5 8.6" /></svg
                            >{c('receiptAttached')}</span
                          ></span
                        >{:else if row.approval_state === 'draft'}{metadataGap}<span class="xp-meta-part"
                          >· <span class="xp-warn">{c('noReceipt')}</span></span
                        >{/if}
                    </p>
                    {#if isSupplierTechnician && paybackText(row)}
                      <p class="xp-row-meta" data-expense-paid-back-by={text(row, 'paid_back_by')}>
                        {paybackText(row)}
                      </p>
                    {/if}
                  </div>
                  <div class="xp-row-side">
                    <a class="xp-source-fact" data-expense-row-amount={text(row,'id')} href={captureRowHref(row)} onclick={(event)=>openExpenseLink(event,row)}>
                    <strong class="xp-amount"
                      >{money(
                        text(row, 'amount_minor'),
                        text(row, 'currency') || 'USD',
                        tag,
                      )}</strong
                    >
                    {#if quantityLine(row)}<small class="xp-quantity-line" data-expense-quantity-line
                        >{quantityLine(row)}</small
                      >{/if}
                    <StatusBadge variant={statusVariant[status]} text={c(statusLabel[status])} />
                    </a>
                  </div>
                  {#if (status === 'needs_changes' || status === 'rejected') && text(row, 'review_note')}
                    <p class="xp-note">
                      <strong>{c('reviewerNote')}:</strong>
                      {text(row, 'review_note')}
                    </p>
                  {/if}
                  <div class="xp-row-actions">
                    {#if canEdit(row)}
                      <button type="button" class="secondary-button" onclick={() => openEdit(row)}
                        >{c('edit')}</button
                      >
                    {:else if isOwner && row.approval_state === 'approved'}
                      <button type="button" class="secondary-button" data-expense-row-edit={text(row, 'id')}
                        onclick={() => openExpenseRow(row)}>{c('edit')}</button>
                    {:else if row.approval_state === 'draft' && row.linked_pair_time_id}
                      <span class="xp-muted">{c('sendsWithTime')}</span>
                    {:else if row.approval_state === 'needs_changes' && (text(row, 'worker_id') === me || isOwner)}
                      {#if row.active_correction_id}
                        <a
                          class="secondary-button"
                          href={`${base}/app/expenses/${encodeURIComponent(text(row, 'active_correction_id'))}`}
                          >{c('openCorrection')}</a
                        >
                      {:else}
                        <a class="xp-fix" href={`${detailHref(row)}#expense-correction-title`}
                          >{c('fix')}</a
                        >
                      {/if}
                    {/if}
                    {#if row.approval_state === 'draft' && !isAuditor && text(row, 'worker_id') !== me && !isOwner && !row.linked_pair_time_id}
                      <form method="POST" action="?/submitExpense" use:enhance>
                        <input type="hidden" name="id" value={text(row, 'id')} />
                        <input type="hidden" name="version" value={text(row, 'version')} />
                        <button type="submit">{c('submit')}</button>
                      </form>
                    {/if}
                  </div>
                </li>
              {/each}
            </ul>
            {#if canSubmitBlock(block)}
              <div class="xp-submit-bar">
                <span
                  >{c('drafts', { n: block.drafts.length })} · {totals(block.drafts).join(
                    ' · ',
                  )}</span
                >
                <button
                  type="button"
                  data-expense-submit-week
                  onclick={() => {
                    confirmError = '';
                    confirmBlock = { week: week.start, block };
                  }}>{c('submitWeek')}</button
                >
              </div>
            {/if}
          </div>
        {/each}
      </section>
    {/each}

    {#if capture.olderCount > 0}
      <button
        type="button"
        class="secondary-button xp-older"
        data-expense-show-older
        onclick={showOlder}>{c('showOlder')}</button
      >
    {/if}
  </div>
{/if}

<ResponsiveSheet
  open={!!breakdown && !!breakdownWeek}
  title={breakdownWeek ? [breakdownPerson?.workerName, c('week', { range: weekRange(breakdownWeek.start) })].filter(Boolean).join(' · ') : c('total')}
  closeLabel={c('cancel')}
  onclose={() => (breakdown = null)}
>
  <ul class="xp-breakdown-list">
    {#each breakdownRows as row (text(row, 'id'))}
      <li><button type="button" onclick={() => { breakdown = null; openExpenseRow(row); }}>
        <span>{text(row, 'vendor') || categoryLabel(text(row, 'category'))} · {dayLabel(text(row, 'spent_on'))}</span>
        <strong>{quantityLine(row) || money(text(row, 'amount_minor'), text(row, 'currency') || 'USD', tag)}</strong>
      </button></li>
    {/each}
  </ul>
  <p><strong>{c('total')} · {totals(breakdownRows).join(' · ')}</strong></p>
</ResponsiveSheet>

{#if expenseEditorTarget}
  <ProjectRecordEditSheet
    kind="expenses" target={expenseEditorTarget} {locale} {role}
    onclose={() => (expenseEditorTarget = null)}
    onchanged={() => invalidateAll()}
  />
{/if}

<ResponsiveSheet
  open={bulkOpen}
  title={c('bulkTitle')}
  closeLabel={c('cancel')}
  protectChanges
  size="wide"
  class="expense-entry-sheet"
  onclose={() => (bulkOpen = false)}
>
  {#key bulkFormKey}
    <form
      method="POST"
      action="?/createExpenseBatch"
      enctype="multipart/form-data"
      class="xp-form"
      bind:this={bulkForm}
      data-expense-bulk-form
      aria-busy={bulkSaving}
      onfocusin={keepAboveActions}
      use:dirtyFormGuard
      use:operationalFieldValidation
      use:enhance={submitBulk}
    >
      <p class="xp-muted">{c('bulkHint')}</p>
      <label class="xp-receipt">
        <input
          type="file"
          multiple
          accept="image/*,.heic,.heif,application/pdf"
          data-expense-bulk-receipts
          onchange={(event) => void onBulkReceipts(event)}
        />
        <span class="xp-receipt-cta">{c('pickReceipts')}</span>
      </label>
      <ServiceReportHint {locale} />
      {#if bulkError && bulkDuplicateKeys.length}
        <div class="xp-error" role="alert" tabindex="-1" data-operational-form-error data-bulk-duplicate>
          <p>{c('duplicateReceiptRows', { rows: bulkDuplicateLabels })}</p>
          {#if bulkOthers > 0}
            <button
              type="button"
              class="secondary-button"
              disabled={bulkSaving}
              onclick={() => void saveOtherBulkRows()}
              data-bulk-save-others
              >{c('saveOthers', { rows: bulkDuplicateLabels, n: bulkOthers })}</button
            >
          {/if}
        </div>
      {:else if bulkError}
        <p class="xp-error" role="alert" tabindex="-1" data-operational-form-error>
          {#if bulkErrorRow !== null}{c('rowLabel', { n: bulkErrorRow + 1 })}:
          {/if}{bulkProblemCode === 'EXPENSE_RECEIPT_DUPLICATE_CONTENT'
            ? c('duplicateReceiptBulk')
            : bulkError}
        </p>
      {/if}
      <input type="hidden" name="requestId" value={bulkRequestId} />
      <input type="hidden" name="rowCount" value={bulkRows.length} />
      {#if canRecordForOthers}
        <label class="xp-field">
          <span>{c('person')}</span>
          <select name="workerId" bind:value={bulkWorker}>
            <option value="">{c('me')} ({personDisplayName(data.user.name)})</option>
            {#each people as person (person.id)}
              <option value={person.id}>{person.name}</option>
            {/each}
          </select>
        </label>
      {:else if bulkCrewOptions.length > 0}
        <label class="xp-field">
          <span>{c('person')}</span>
          <select name="workerId" bind:value={bulkWorker} data-bulk-crew-person>
            <option value="">{c('me')} ({personDisplayName(data.user.name)})</option>
            {#each bulkCrewOptions as person (person.id)}
              <option value={person.id}>{personDisplayName(person.name)}</option>
            {/each}
          </select>
        </label>
      {/if}
      <div class="xp-amount-row">
        {#if projects.length === 1}
          <input type="hidden" name="projectId" value={bulkProject} />
          <p class="xp-fixed">
            <span>{c('project')}</span>
            <strong>{text(projects[0], 'project_number')} · {text(projects[0], 'name')}</strong>
          </p>
        {:else}
          <label class="xp-field">
            <span>{c('project')}</span>
            <select
              name="projectId"
              required
              value={bulkProject}
              onchange={(event) => {
                bulkProject = event.currentTarget.value;
                bulkCurrency = projectCurrency(bulkProject);
              }}
            >
              <option value="" disabled>{c('chooseProject')}</option>
              {#each projects as project (text(project, 'id'))}
                <option value={text(project, 'id')}
                  >{text(project, 'project_number')} · {text(project, 'name')}</option
                >
              {/each}
            </select>
          </label>
        {/if}
        <label class="xp-field xp-currency">
          <span>{c('currency')}</span>
          <select name="currency" bind:value={bulkCurrency} required>
            {#each CURRENCIES as code (code)}
              <option value={code}>{code}</option>
            {/each}
          </select>
        </label>
      </div>

      <ol class="xp-bulk">
        {#each bulkRows as row, index (row.key)}
          <li
            class="xp-bulk-row"
            class:xp-bulk-bad={bulkErrorRow === index || bulkDuplicateKeys.includes(row.key)}
            data-bulk-duplicate-row={bulkDuplicateKeys.includes(row.key) ? '' : undefined}
          >
            <span class="xp-bulk-n" aria-hidden="true">{index + 1}</span>
            <label class="xp-field">
              <span>{c('date')}</span>
              <input
                type="date"
                name={`spentOn_${index}`}
                bind:value={row.date}
                oninput={() => (row.dateTouched = true)}
                required
              />
            </label>
            <!-- X8: the same short list as the single form, the rest behind "More…". -->
            <input type="hidden" name={`category_${index}`} value={row.category} />
            <label class="xp-field">
              <span>{c('category')}</span>
              <select
                value={!row.category
                  ? ''
                  : isPrimaryCategory(row.category)
                    ? row.category
                    : MORE_CATEGORY}
                required={Boolean(row.file || row.amount.trim())}
                data-bulk-category
                onchange={(event) => {
                  const value = event.currentTarget.value;
                  row.category = value === MORE_CATEGORY ? 'parking' : value;
                }}
              >
                <option value="" disabled>{c('chooseCategory')}</option>
                {#each primaryExpenseCategories as item (item.value)}
                  <option value={item.value}>{c(item.copy as ExpenseCopyKey)}</option>
                {/each}
                <option value={MORE_CATEGORY}>{c('more')}</option>
              </select>
            </label>
            <label class="xp-field">
              <span>{expenseQuantityNumber(row.quantity) >= 2 ? c('amountEach') : c('amount')}</span>
              <input
                name={`amount_${index}`}
                inputmode="decimal"
                autocomplete="off"
                placeholder={minorDigitsFor(bulkCurrency) === 0 ? '0' : locale === 'en' ? '0.00' : '0,00'}
                pattern={amountPattern(bulkCurrency)}
                data-pattern-message="Enter the amount as a number, for example 12.50 (no letters or minus sign)."
                aria-label={`${c('rowLabel', { n: index + 1 })} · ${c('amount')}`}
                class:xp-suggested={row.amountSuggested}
                data-bulk-amount-suggested={row.amountSuggested ? '' : undefined}
                bind:value={row.amount}
                oninput={() => (row.amountSuggested = false)}
              />
            </label>
            <!-- Plan 02 section 11: the same Quantity box as the single form. -->
            <ExpenseQuantityField
              {locale}
              name={`quantity_${index}`}
              class="xp-field xp-bulk-quantity"
              ariaLabel={`${c('rowLabel', { n: index + 1 })} · ${c(nightsCategory(row.category) ? 'nights' : 'quantity')}`}
              nights={nightsCategory(row.category)}
              bind:value={row.quantity}
            />
            <div class="xp-bulk-receipt">
              {#if !row.file}
                <label class="xp-bulk-file xp-bulk-camera">
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    data-bulk-camera={row.key}
                    aria-label={`${c('rowLabel', { n: index + 1 })} · ${c('takePhoto')}`}
                    onchange={(event) => onBulkCamera(event, row.key)}
                  />
                  <span>{c('takePhoto')}</span>
                </label>
              {/if}
              <label class="xp-bulk-file" class:has-file={row.file}>
                <input
                  type="file"
                  data-bulk-file={row.key}
                  name={`receipt_${index}`}
                  accept="image/*,.heic,.heif,application/pdf"
                  aria-label={`${c('rowLabel', { n: index + 1 })} · ${c('receipt')}`}
                  onchange={(event) => onBulkFileChange(event, row)}
                />
                <span>{row.file || c('receipt')}</span>
              </label>
            </div>
            {#if row.category && !isPrimaryCategory(row.category)}
              <label class="xp-field xp-bulk-more">
                <span>{c('moreCategories')}</span>
                <select bind:value={row.category} data-bulk-more-category>
                  {#each expenseCategories.filter(([value]) => !isPrimaryCategory(value)) as [value, label] (value)}
                    <option {value}>{translate(label)}</option>
                  {/each}
                </select>
              </label>
            {/if}
            <label class="xp-field xp-bulk-note">
              <span>{c('note')}</span>
              <input name={`note_${index}`} maxlength="5000" bind:value={row.note} />
            </label>
            {#if expenseQuantityBad(row.quantity)}
              <p class="xp-warn xp-bulk-status" role="alert" data-bulk-quantity-bad>{c('rowLabel', { n: index + 1 })}: {c('quantityBad')}</p>
            {:else if expenseQuantityTotalLine(locale, row.quantity, row.amount, bulkCurrency)}
              <p class="xp-quantity-total xp-bulk-status" role="status" data-bulk-quantity-total>{expenseQuantityTotalLine(locale, row.quantity, row.amount, bulkCurrency)}</p>
            {/if}
            {#if row.tooBig}
              <p class="xp-warn xp-bulk-status" role="alert" data-bulk-status="too-big">{c('rowLabel', { n: index + 1 })}: {c('receiptTooBig', { name: row.tooBig })}</p>
            {:else if bulkDuplicateKeys.includes(row.key)}
              <p class="xp-warn xp-bulk-status" role="status" data-bulk-status="duplicate">{c('receiptUsed')}</p>
            {:else if row.queued}
              <p class="xp-muted xp-bulk-status" role="status" data-bulk-status="queued">{c('waitingToRead')}</p>
            {:else if row.reading}
              <p class="xp-muted xp-bulk-status" role="status" data-bulk-status="reading">{c('readingReceipt')}</p>
            {:else if row.receiptCurrency && row.receiptCurrency !== bulkCurrency}
              <p class="xp-warn xp-bulk-status" role="status" data-bulk-status="currency">{c('receiptCurrencyDiffers', { code: row.receiptCurrency, batch: bulkCurrency })}</p>
            {:else if row.amountSuggested}
              <p class="xp-suggested-note xp-bulk-status" role="status" data-bulk-status="filled">{c('filledFromReceiptShort')}</p>
            {:else if row.filled}
              <p class="xp-ok xp-bulk-status" role="status" data-bulk-status="date-filled">{c('dateFromReceiptShort')}</p>
            {:else if row.unread && !row.amount.trim()}
              <p class="xp-warn xp-bulk-status" role="status" data-bulk-status="unread">{c('notReadType')}</p>
            {/if}
            {#if bulkRows.length > 1}
              <button
                type="button"
                class="secondary-button xp-bulk-remove"
                aria-label={`${c('removeRow')} · ${c('rowLabel', { n: index + 1 })}`}
                onclick={() => (bulkRows = bulkRows.filter((item) => item.key !== row.key))}
                >{c('removeRow')}</button
              >
            {/if}
          </li>
        {/each}
      </ol>
      {#if bulkRows.length < 20}
        <button type="button" class="secondary-button xp-small" onclick={addBulkRow}
          >+ {c('addRow')}</button
        >
      {/if}
      <p class="xp-muted">{c('policyHint')}</p>
      <div class="xp-form-actions">
        <span><strong>{c('total')}: {bulkTotal}</strong></span>
        <button
          type="submit"
          class="secondary xp-save-draft"
          disabled={bulkSaving || bulkFilled.length === 0 || bulkPending > 0}
          onclick={() => (bulkSendNow = false)}
          data-expense-bulk-save>{c('saveAsDrafts')}</button
        >
        {#if bulkCanSendNow}
          <button
            type="submit"
            name="submitNow"
            value="on"
            disabled={bulkSaving || bulkFilled.length === 0 || bulkPending > 0}
            onclick={() => (bulkSendNow = true)}
            data-expense-bulk-send
            >{bulkSaving
              ? c('saving')
              : bulkPending > 0
                ? c('readingReceipts', { n: bulkPending })
                : c('saveSendAll', { n: bulkFilled.length })}</button
          >
        {/if}
      </div>
    </form>
  {/key}
</ResponsiveSheet>

<ResponsiveSheet
  open={mode !== null}
  title={mode === 'edit' ? c('editTitle') : c('add')}
  closeLabel={c('cancel')}
  protectChanges={entryKind !== 'allowance' || !allowanceSaved || mode !== 'create' || hasUnsavedFormChanges(receiptForm)}
  class="expense-entry-sheet"
  onclose={closeForm}
>
  {#key formKey}
    {#if mode === 'create' && allowAllowanceEntry && !fTimeEntryId}
      <div class="xp-entry-types" role="group" aria-label={c('entryType')}>
        <button type="button" aria-pressed={entryKind === 'receipt'} data-expense-entry-receipt
          onclick={() => entryKind = 'receipt'}>{c('receiptEntry')}</button>
        <button type="button" aria-pressed={entryKind === 'allowance'} data-expense-entry-allowance
          onclick={() => { entryKind = 'allowance'; allowanceOpened = true; }}>{c('allowanceEntry')}</button>
      </div>
      {#if allowanceOpened}
        <div hidden={entryKind !== 'allowance'}>
          <InvoiceAllowanceEntry projects={allowanceProjects} projectId={fProject} {locale} onSavedStateChange={(saved) => allowanceSaved = saved} />
        </div>
      {/if}
    {/if}
    <div hidden={mode === 'create' && entryKind === 'allowance'}>
    <form
      method="POST"
      action={mode === 'edit' ? '?/updateExpense' : '?/createExpense'}
      enctype="multipart/form-data"
      class="xp-form"
      bind:this={receiptForm}
      data-expense-entry-surface
      data-assistant-target="expense-create"
      aria-busy={saving}
      onfocusin={keepAboveActions}
      use:dirtyFormGuard
      use:operationalFieldValidation
      use:enhance={submitForm}
      onsubmit={(event) => {
        if (mode === 'create') void handleOffline(event);
      }}
    >
      {#if formError && ownerExtension && mode === 'create'}
        <!-- Item 24: the owner's one-step fix sits inside the error as its primary action. -->
        <div
          class="xp-error xp-owner-extend"
          role="alert"
          tabindex="-1"
          data-operational-form-error
          data-testid="expense-owner-extend"
        >
          <strong
            >{ownerExtensionDetail?.personName && ownerExtensionDetail?.date
              ? c('ownerExtendTitle', {
                  name: String(ownerExtensionDetail.personName),
                  project: String(ownerExtensionDetail.projectLabel ?? ''),
                  day: dayLabel(String(ownerExtensionDetail.date)),
                })
              : formError}</strong
          >
          {#if ownerExtensionDetail?.projectOpen !== false}
            <p>{c('ownerExtendHelp')}</p>
            <button
              type="button"
              class="xp-owner-extend-save"
              disabled={saving}
              onclick={extendAndSave}
              data-expense-owner-extend>{c('ownerExtendSave')}</button
            >
          {/if}
        </div>
      {:else if formError}
        <p class="xp-error" role="alert" tabindex="-1" data-operational-form-error>
          {formProblem?.code === 'EXPENSE_RECEIPT_DUPLICATE_CONTENT'
            ? // T46: your own earlier expense is named; any other stored file gets a neutral
              // message that does not reveal it exists.
              formProblem?.messageKey === 'problem.expense.receiptAlreadyAttached'
              ? formError
              : c('duplicateReceipt')
            : possibleDuplicate
              ? c('possibleDuplicate', {
                  category: categoryLabel(fCategory),
                  amount: `${fAmount.trim()} ${fCurrency}`,
                  date: dayLabel(fDate),
                })
              : formError}
        </p>
      {/if}
      <input type="hidden" name="ensureAssignment" value={ensureAssignment ? '1' : ''} />
      {#if savedAnother && !formError}
        <p class="visually-hidden" role="status">{c('savedAnother')}</p>
      {/if}

      {#if mode === 'edit' && editing}
        <input type="hidden" name="id" value={text(editing, 'id')} />
        <input type="hidden" name="version" value={text(editing, 'version')} />
        <p class="xp-fixed">
          <span>{c('project')}</span>
          <strong>{text(editing, 'project_number')} · {text(editing, 'project_name')}</strong>
        </p>
      {:else}
        <input type="hidden" name="requestId" value={requestId} />
        {#if fTimeEntryId}
          <input type="hidden" name="timeEntryId" value={fTimeEntryId} />
          <p class="xp-muted">{c('linkedTime')}</p>
          <label class="xp-field">
            <span>{c('linkedExpenseTime')}</span>
            <input type="time" name="occurredTimeLocal" />
          </label>
          {#if !canOverridePayer}
            <label class="xp-field">
              <span>{c('vendor')}</span>
              <input name="vendor" maxlength="200" bind:value={fVendor} />
            </label>
          {/if}
        {/if}
        {#if canRecordForOthers}
          <label class="xp-field">
            <span>{c('person')}</span>
            <select name="workerId" bind:value={fWorker}>
              <option value="">{c('me')} ({personDisplayName(data.user.name)})</option>
              {#each people as person (person.id)}
                <option value={person.id}>{person.name}</option>
              {/each}
            </select>
          </label>
        {:else if crewOptions.length > 0}
          <label class="xp-field">
            <span>{c('person')}</span>
            <!-- Linked to a time entry: the person is that entry's worker (locked). -->
            <select name="workerId" bind:value={fWorker} disabled={Boolean(fTimeEntryId)}>
              <option value={me}>{c('me')} ({personDisplayName(data.user.name)})</option>
              {#each crewOptions as person (person.id)}
                <option value={person.id}>{personDisplayName(person.name)}</option>
              {/each}
            </select>
            {#if fTimeEntryId}
              <input type="hidden" name="workerId" value={fWorker} />
            {/if}
          </label>
        {:else if fWorker && fWorker !== me}
          <input type="hidden" name="workerId" value={fWorker} />
        {/if}
        {#if projects.length === 1}
          <input type="hidden" name="projectId" value={fProject} />
          <p class="xp-fixed">
            <span>{c('project')}</span>
            <strong>{text(projects[0], 'project_number')} · {text(projects[0], 'name')}</strong>
          </p>
        {:else}
          <label class="xp-field">
            <span>{c('project')}</span>
            <select
              name="projectId"
              required
              value={fProject}
              onchange={(event) => selectProject(event.currentTarget.value)}
            >
              <option value="" disabled>{c('chooseProject')}</option>
              {#each projects as project (text(project, 'id'))}
                <option value={text(project, 'id')}
                  >{text(project, 'project_number')} · {text(project, 'name')}</option
                >
              {/each}
            </select>
          </label>
        {/if}
      {/if}

      <div class="xp-field">
        <span class="xp-label">{c('receipt')}</span>
        <div class="xp-receipt-pick">
        {#if mode === 'create' && !receiptUrl}
          <label class="xp-receipt xp-receipt-camera">
            <input
              type="file"
              accept="image/*"
              capture="environment"
              data-expense-camera
              onchange={onCameraChange}
            />
            <span class="xp-receipt-cta">{c('takePhoto')}</span>
          </label>
        {/if}
        <label class="xp-receipt">
          <input
            bind:this={receiptInput}
            type="file"
            name="receipt"
            accept="image/*,.heic,.heif,application/pdf"
            onchange={onReceiptChange}
          />
          {#if receiptTooBig}
            <span class="xp-warn" role="alert" data-expense-receipt-too-big
              >{c('receiptTooBig', { name: receiptTooBig })}</span
            >
          {:else if receiptUrl}
            <span class="receipt-preview">
              {#if receiptIsImage}<img src={receiptUrl} alt="" />{/if}
              <span class="receipt-preview-name">{receiptName}</span>
            </span>
          {:else}
            <span class="xp-receipt-cta"
              >{mode === 'edit' && text(editing ?? undefined, 'receipt_document_id')
                ? c('receiptReplace')
                : mode === 'create'
                  ? c('chooseFile')
                  : c('receiptFirst')}</span
            >
          {/if}
        </label>
        </div>
        <small
          >{mode === 'edit' && text(editing ?? undefined, 'receipt_document_id') && !receiptUrl
            ? `${c('receiptOnFile')} · `
            : ''}{c('receiptHint')}</small
        >
        {#if receiptReading}
          <p class="xp-muted" role="status">{c('readingReceipt')}</p>
        {:else if receiptUnread && receiptUrl && !fAmount.trim()}
          <p class="xp-warn" role="status" data-expense-receipt-unread>{c('notReadType')}</p>
        {:else if receiptFilled}
          <p class="xp-ok" role="status" data-expense-receipt-filled>{c('filledFromReceipt')}</p>
        {:else if mode === 'create' && !receiptUrl}
          <p class="xp-muted">{c('noReceiptHint')}</p>
        {/if}
        {#if receiptUrl}
          <button type="button" class="secondary-button xp-small" onclick={clearReceipt}
            >{c('receiptRemove')}</button
          >
        {/if}
        {#if mode === 'create'}<ServiceReportHint {locale} />{/if}
      </div>

      <label class="xp-field">
        <span>{c('date')}</span>
        <input
          type="date"
          name="spentOn"
          required
          bind:value={fDate}
          oninput={() => (dateTouched = true)}
        />
      </label>

      <!-- T85: amount and currency come right after the date so the main field is visible above the sticky Save bar on a phone. -->
      <div class="xp-amount-row xp-amount-row-quantity">
        <label class="xp-field">
          <span
            >{quantityNumber >= 2 ? c(nights ? 'amountPerNight' : 'amountEach') : c('amount')}</span
          >
          <input
            name="amount"
            required
            inputmode="decimal"
            autocomplete="off"
            pattern={amountPattern(fCurrency)}
                data-pattern-message="Enter the amount as a number, for example 12.50 (no letters or minus sign)."
            placeholder={minorDigitsFor(fCurrency) === 0 ? '0' : locale === 'en' ? '0.00' : '0,00'}
            data-expense-amount
            class:xp-suggested={amountSuggested}
            data-expense-amount-prefilled={prefilledAmount !== '' && fAmount === prefilledAmount
              ? ''
              : undefined}
            bind:value={fAmount}
            oninput={() => {
              amountTouched = true;
              amountSuggested = false;
            }}
          />
          {#if amountSuggested}<small class="xp-suggested-note" data-expense-amount-suggested>{c('checkAmount')}</small>{/if}
        </label>
        <!-- Plan 02 section 11: the Quantity box next to the amount (1 to 999). -->
        <ExpenseQuantityField
          {locale}
          class="xp-field xp-quantity"
          describedby="xp-quantity-help"
          {nights}
          bind:value={fQuantity}
        />
        <label class="xp-field xp-currency">
          <span>{c('currency')}</span>
          {#if mode === 'edit'}
            <input value={fCurrency} readonly aria-readonly="true" />
            <input type="hidden" name="amountCurrency" value={fCurrency} />
          {:else}
            <select
              name="currency"
              bind:value={fCurrency}
              required
              data-expense-currency
              class:xp-suggested={Boolean(amountSuggested || currencyFromReceipt)}
              onchange={() => {
                currencyTouched = true;
                currencyFromReceipt = '';
              }}
            >
              {#each CURRENCIES as code (code)}
                <option value={code}>{code}</option>
              {/each}
            </select>
            {#if currencyFromReceipt}
              <small class="xp-suggested-note" data-expense-currency-suggested
                >{c('currencyFromReceipt', { code: currencyFromReceipt })}</small
              >
            {:else if amountSuggested}
              <small class="xp-suggested-note" data-expense-currency-suggested
                >{c('checkCurrency')}</small
              >
            {/if}
          {/if}
        </label>
      </div>
      <small id="xp-quantity-help" class="xp-muted xp-quantity-help"
        >{c(nights ? 'nightsHelp' : 'quantityHelp')}</small
      >
      {#if quantityTotal}
        <p class="xp-quantity-total" role="status" data-expense-quantity-total>{quantityTotal}</p>
      {:else if fQuantity.trim() && !quantityValid}
        <p class="xp-warn" role="alert" data-expense-quantity-bad>{c('quantityBad')}</p>
      {/if}

      <fieldset class="xp-field">
        <legend>{c('category')}</legend>
        <input type="hidden" name="category" value={fCategory} />
        <div class="xp-chips">
          {#each primaryExpenseCategories as item (item.value)}
            <button
              type="button"
              class="xp-chip"
              aria-pressed={!moreCategories && fCategory === item.value}
              onclick={() => {
                moreCategories = false;
                fCategory = item.value;
              }}
            >
              {@render categoryIcon(item.value)}
              <span>{c(item.copy as ExpenseCopyKey)}</span>
            </button>
          {/each}
          <button
            type="button"
            class="xp-chip"
            aria-pressed={moreCategories}
            onclick={() => {
              moreCategories = true;
              if (primaryExpenseCategories.some((item) => item.value === fCategory))
                fCategory = 'parking';
            }}><span>{c('more')}</span></button
          >
        </div>
        {#if moreCategories}
          <label class="xp-field xp-sub">
            <span>{c('moreCategories')}</span>
            <select bind:value={fCategory}>
              {#each expenseCategories.filter(([value]) => !primaryExpenseCategories.some((item) => item.value === value)) as [value, label] (value)}
                <option {value}>{translate(label)}</option>
              {/each}
            </select>
          </label>
        {/if}
      </fieldset>

      <label class="xp-field">
        <span>{c('note')}</span>
        <textarea name="description" rows="2" maxlength="5000" bind:value={fNote}></textarea>
        <small>{c('noteHint')}</small>
      </label>

      {#if canOverridePayer}
          {#if mode === 'create'}
            <label class="xp-field">
              <span>{c('whoPaid')}</span>
              <select name="whoPaid" bind:value={fWhoPaid} onchange={event => {
                if (fRefund === 'yes' && event.currentTarget.value && event.currentTarget.value !== 'worker') fRefund = 'policy';
              }}>
                <option value="">{c('policyDefault')}</option>
                <option value="worker">{c('payerWorker')}</option>
                <option value="company_card">{c('payerCompanyCard')}</option>
                <option value="company_direct">{c('payerCompanyDirect')}</option>
                <option value="client">{c('payerClient')}</option>
                <option value="third_party">{c('payerThirdParty')}</option>
              </select>
            </label>
          {/if}
          <label class="xp-field" data-expense-capture-refund>
            <span>{c('refundPerson', {name: refundName})}</span>
            <select name="reimburseWorker" bind:value={fRefund}>
              <option value="policy">{c('policyDefault')}</option>
              <option value="yes" disabled={Boolean(fWhoPaid && fWhoPaid !== 'worker')}>{c('refundYes')}</option>
              <option value="no">{c('refundNo')}</option>
            </select>
            <small>{c('refundHelp')}</small>
          </label>
        <details class="xp-advanced">
          <summary>{c('advanced')}</summary>
          <label class="xp-field">
            <span>{c('vendor')}</span>
            <input name="vendor" maxlength="200" bind:value={fVendor} />
          </label>
          <label class="xp-field">
            <span>{c('paymentMethod')}</span>
            <input name="paymentMethod" maxlength="80" bind:value={fPaymentMethod} />
          </label>
        </details>
      {:else}
        <p class="xp-muted">{c('policyHint')}</p>
      {/if}


      <div class="xp-form-actions">
        {#if mode === 'create'}
          <label class="xp-check">
            <input type="checkbox" bind:checked={addAnother} />
            <span>{c('addAnother')}</span>
          </label>
        {/if}
        {#if possibleDuplicate}
          <!-- Same person, date, category and amount without a receipt: confirm once. -->
          <button
            type="submit"
            class="secondary"
            name="allowSeparateExpense"
            value="on"
            disabled={saving}
            data-testid="expense-save-anyway">{c('saveAnyway')}</button
          >
        {/if}
        {#if canSendNow}
          <!-- One stable primary action: save and send for approval in one step. -->
          <button
            type="submit"
            class="secondary xp-save-draft"
            disabled={saving || readingBlocks}
            data-expense-save-draft
            >{mode === 'edit' ? c('saveChanges') : c('saveDraft')}</button
          >
          <button
            type="submit"
            name="submitNow"
            value="on"
            disabled={saving || readingBlocks}
            data-expense-save-send
            >{saving ? c('saving') : readingBlocks ? c('readingReceipt') : c('saveAndSend')}</button
          >
        {:else}
          <button type="submit" disabled={saving || readingBlocks}
            >{saving
              ? c('saving')
              : readingBlocks
                ? c('readingReceipt')
                : mode === 'edit'
                  ? c('saveChanges')
                  : c('save')}</button
          >
        {/if}
      </div>
    </form>
    </div>
  {/key}
  {#if mode === 'edit' && editing && text(editing, 'crew_recorded_by_user_id')}
    <a class="secondary-button" href={detailHref(editing)}>{c('crewDraftActions')}</a>
  {:else if mode === 'edit' && editing}
    <form
      method="POST"
      action="?/deleteDraft"
      class="xp-delete"
      data-action="deleteDraft"
      data-record-type="expense"
      data-record-id={text(editing, 'id')}
      use:enhance={() =>
        async ({ result, update }) => {
          await update();
          confirmingDelete = false;
          if (result.type === 'success') closeForm();
        }}
    >
      <input type="hidden" name="recordType" value="expense" />
      <input type="hidden" name="recordId" value={text(editing, 'id')} />
      <input type="hidden" name="version" value={text(editing, 'version')} />
      {#if confirmingDelete}
        <div class="xp-delete-confirm" role="alertdialog" aria-label={c('deleteConfirm')} data-testid="expense-delete-confirm">
          <p>{c('deleteConfirm')}</p>
          <button type="submit" class="destructive-button" data-testid="expense-delete-yes">{c('deleteYes')}</button>
          <button type="button" class="secondary" bind:this={keepDraftButton} onclick={() => confirmDraftDeletion(false)}>{c('deleteKeep')}</button>
        </div>
      {:else}
        <button type="button" class="destructive-button" bind:this={deleteDraftButton} onclick={() => confirmDraftDeletion(true)}
          data-testid="expense-delete-draft"
          >{c('deleteDraft')}</button
        >
      {/if}
    </form>
  {/if}
</ResponsiveSheet>

<ResponsiveSheet
  open={confirmBlock !== null}
  title={c('confirmTitle')}
  closeLabel={c('cancel')}
  onclose={() => (confirmBlock = null)}
>
  {#if confirmBlock}
    {@const block = confirmBlock.block}
    <p>{c('confirmBody', { n: block.drafts.length })}</p>
    {#if showPersonHeaders}
      <p><strong>{block.workerId === me ? c('me') : block.workerName}</strong></p>
    {/if}
    <ul class="xp-confirm-list">
      {#each block.drafts as row (text(row, 'id'))}
        <li>
          <span>{dayLabel(text(row, 'spent_on'))} · {categoryLabel(text(row, 'category'))}</span>
          <strong>{money(text(row, 'amount_minor'), text(row, 'currency') || 'USD', tag)}</strong>
        </li>
      {/each}
    </ul>
    <p class="xp-confirm-total">
      <span>{c('total')}</span><strong class="xp-total"
        >{#each totals(block.drafts) as line (line)}<span>{line}</span>{/each}</strong
      >
    </p>
    {#if block.drafts.some((row) => expenseReceiptState(row) !== 'attached')}
      <p class="xp-warn">
        {c('noReceipt')}: {block.drafts.filter((row) => expenseReceiptState(row) !== 'attached')
          .length}
      </p>
    {/if}
    {#if confirmError}
      <p class="xp-error" role="alert">{confirmError}</p>
    {/if}
    <form method="POST" action="?/submitExpenseWeek" use:enhance={submitWeek} class="xp-confirm">
      <input type="hidden" name="weekStart" value={confirmBlock.week} />
      <input type="hidden" name="workerId" value={block.workerId} />
      <input
        type="hidden"
        name="entries"
        value={JSON.stringify(
          block.drafts.map((row) => ({ id: text(row, 'id'), version: Number(row.version) })),
        )}
      />
      <button type="button" class="secondary-button" onclick={() => (confirmBlock = null)}
        >{c('cancel')}</button
      >
      <button type="submit" disabled={confirmBusy}
        >{c('confirmSubmit', { n: block.drafts.length })}</button
      >
    </form>
  {/if}
</ResponsiveSheet>

<style>
  .xp-entry-types { display: flex; flex-wrap: wrap; gap: .35rem; margin-block-end: 1rem; }
  .xp-entry-types button { flex: 1 1 auto; min-height: 44px; padding: .5rem .75rem; border: 1px solid var(--ja-border, #c5cbd0); border-radius: .4rem; background: transparent; color: inherit; }
  .xp-entry-types button[aria-pressed='true'] { border-color: var(--ja-ink, #173630); background: var(--ja-ink, #173630); color: white; }

  .xp-row { position: relative; }
  .xp-source-fact { position:relative; z-index:1; display:grid; justify-items:end; color:inherit; text-decoration:underline; text-underline-offset:.15em; }
  .xp-open::after { content: ''; position: absolute; inset: 0; border-radius: inherit; }
  .xp-open:focus-visible::after { outline: 2px solid currentColor; outline-offset: -2px; }
  .xp-row-actions :is(a, button) { position: relative; z-index: 1; }

  .xp {
    display: grid;
    gap: 1rem;
    max-width: 60rem;
  }
  .xp-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.75rem 1rem;
  }
  .xp-head h2 {
    margin: 0;
    font-size: 1.35rem;
  }
  .xp-head p {
    margin: 0.25rem 0 0;
    color: var(--ja-text-secondary);
  }
  .xp-tabs {
    display: flex;
    gap: 0.25rem;
    margin-bottom: 1rem;
    border-bottom: 1px solid var(--ja-border-strong);
  }
  .xp-tab {
    min-height: 2.9rem;
    padding: 0.5rem 1rem;
    border: 0;
    border-bottom: 3px solid transparent;
    border-radius: 0;
    background: transparent;
    color: var(--ja-text-secondary);
    box-shadow: none;
    font-size: 0.95rem;
    font-weight: 700;
    cursor: pointer;
  }
  .xp-tab[aria-selected='true'] {
    color: var(--ja-text-primary);
    border-bottom-color: var(--ja-red);
  }
  .xp-head-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .xp-several {
    min-height: 3rem;
    font-size: 0.9rem;
  }
  .xp-bulk {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.6rem;
  }
  .xp-bulk-row {
    display: grid;
    grid-template-columns: 1.5rem minmax(8.5rem, 1fr) minmax(8rem, 1fr) minmax(6rem, 0.8fr) 4.75rem minmax(
        7rem,
        0.9fr
      );
    gap: 0.5rem;
    align-items: end;
    padding: 0.6rem;
    border: 1px solid var(--ja-border-subdued);
    border-radius: 0.7rem;
    background: var(--ja-canvas);
  }
  .xp-bulk-bad {
    border-color: var(--ja-red);
    background: #fdecea;
  }
  .xp-bulk-n {
    align-self: center;
    font-weight: 800;
    color: var(--ja-text-muted);
  }
  .xp-bulk-note {
    grid-column: 2 / 5;
  }
  .xp-bulk-more {
    grid-column: 2 / 4;
  }
  .xp-bulk-remove {
    min-height: 2.9rem;
    /* Always in the last column, even when a status line sits above it. */
    grid-column: -2 / -1 !important;
    justify-self: end;
  }
  .xp-bulk-status {
    grid-column: 2 / -1 !important;
    margin: 0;
    padding: 0.3rem 0.6rem !important;
    font-size: 0.85rem;
  }
  .xp-bulk-file {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 2.9rem;
    padding: 0.3rem 0.5rem;
    border: 2px dashed var(--ja-control-border-strong);
    border-radius: 0.6rem;
    background: var(--ja-surface);
    font-size: 0.8rem;
    font-weight: 700;
    text-align: center;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .xp-bulk-receipt {
    display: flex;
    gap: 0.4rem;
    min-width: 0;
  }
  .xp-bulk-receipt > .xp-bulk-file {
    flex: 1 1 0;
    min-width: 0;
  }
  .xp-bulk-camera {
    border-style: solid;
    border-color: var(--ja-ink, #24251f);
    background: var(--ja-ink, #24251f);
    color: #fff;
  }
  .xp-bulk-file.has-file {
    border-style: solid;
    border-color: var(--ja-status-success);
  }
  .xp-bulk-file:focus-within {
    outline: 3px solid var(--ja-focus-ring);
    outline-offset: 2px;
  }
  .xp-bulk-file input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
  @media (max-width: 40rem) {
    .xp-bulk-row {
      grid-template-columns: 1.25rem minmax(0, 1fr) minmax(0, 1fr);
    }
    .xp-bulk-row > :not(.xp-bulk-n) {
      grid-column: span 1;
    }
    .xp-bulk-row > .xp-bulk-n {
      grid-row: span 3;
      align-self: start;
    }
    .xp-bulk-note,
    .xp-bulk-more {
      grid-column: 2 / -1 !important;
    }
    .xp-bulk-remove {
      grid-column: 2 / -1 !important;
      justify-self: end;
      min-height: 2.5rem !important;
    }
    .xp-head-actions {
      flex-direction: column-reverse;
    }
    .xp-head-actions,
    .xp-head-actions button {
      width: 100%;
    }
  }
  .xp-add {
    min-height: 3rem;
    padding-inline: 1.25rem;
    font-size: 0.95rem;
    background: var(--ja-red, #b42318);
    border-color: var(--ja-red, #b42318);
  }
  .xp-add:hover:not(:disabled) {
    background: var(--ja-red-dark, #8f1d14);
    border-color: var(--ja-red-dark, #8f1d14);
  }
  .xp-notice,
  .xp-empty {
    margin: 0;
    padding: 1rem;
    border: 1px dashed var(--ja-border-strong);
    border-radius: var(--ja-radius);
    background: var(--ja-surface);
    color: var(--ja-text-secondary);
  }
  .xp-empty p {
    margin: 0 0 0.5rem;
  }

  .xp-field {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
    margin: 0;
    border: 0;
    padding: 0;
  }
  .xp-field > span,
  .xp-field > legend,
  .xp-label {
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--ja-text-secondary);
  }

  .xp-muted {
    color: var(--ja-text-muted);
    font-size: 0.85rem;
  }
  .xp-warn {
    color: var(--ja-status-warning-foreground);
    font-weight: 600;
  }
  .xp-week {
    border: 1px solid var(--ja-border-subdued);
    border-radius: var(--ja-radius);
    background: var(--ja-surface);
    overflow: hidden;
  }
  .xp-week-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: baseline;
    gap: 0.25rem 1rem;
    padding: 0.8rem 1rem;
    background: var(--ja-surface-raised);
  }
  .xp-week-head h3 {
    margin: 0;
    font-size: 1rem;
  }
  .xp-total {
    display: inline-grid;
    justify-items: end;
    font-variant-numeric: tabular-nums;
  }
  .xp-person + .xp-person {
    border-top: 1px solid var(--ja-border-strong);
  }
  .xp-breakdown-trigger {
    background: transparent;
    color: inherit;
    border: 0;
    text-decoration: underline;
    text-underline-offset: 0.2em;
    cursor: pointer;
  }
  .xp-breakdown-list { list-style: none; padding: 0; }
  .xp-breakdown-list button {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: baseline;
    gap: 0.25rem 1rem;
    width: 100%;
    text-align: start;
  }
  .xp-person-name {
    margin: 0;
    padding: 0.6rem 1rem 0;
    font-weight: 700;
  }
  .xp-rows {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .xp-row {
    display: grid;
    grid-template-columns: 2.25rem minmax(0, 1fr) auto;
    gap: 0.25rem 0.75rem;
    align-items: start;
    padding: 0.75rem 1rem;
  }
  .xp-row + .xp-row {
    border-top: 1px solid var(--ja-border-subdued);
  }
  .xp-icon {
    display: grid;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    border-radius: 0.6rem;
    background: var(--ja-surface-raised);
  }
  svg {
    width: 1.25rem;
    height: 1.25rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .xp-row-main p {
    margin: 0;
  }
  .xp-row-title {
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  .xp-row-meta {
    font-size: 0.85rem;
    color: var(--ja-text-secondary);
  }
  .xp-note {
    grid-column: 2 / -1;
    margin: 0.2rem 0 0;
    padding: 0.45rem 0.6rem;
    border-left: 3px solid var(--ja-status-warning);
    background: #fff7e6;
    font-size: 0.85rem;
  }
  .xp-row-side {
    display: flex;
    flex-wrap: wrap-reverse;
    align-items: center;
    justify-content: flex-end;
    gap: 0.3rem 0.6rem;
  }
  .xp-row-title a {
    color: inherit;
    text-decoration: none;
  }
  .xp-row-title a:hover,
  .xp-row-title a:focus-visible {
    text-decoration: underline;
  }
  .xp-amount {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  @media (min-width: 40.01rem) {
    .xp-row {
      grid-template-columns: 2.25rem minmax(0, 1fr) auto auto;
      align-items: center;
    }
    .xp-row-actions {
      grid-column: 4 !important;
      grid-row: 1;
      min-width: 0;
    }
  }
  .xp-row-actions {
    grid-column: 2 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .xp-row-actions:empty {
    display: none;
  }
  .xp-row-actions form {
    margin: 0;
  }
  .xp-row-actions a {
    font-weight: 700;
    font-size: 0.85rem;
  }
  .xp-row-actions .secondary-button {
    min-height: 2.5rem;
  }
  .xp-fix {
    color: var(--ja-status-warning-foreground);
  }
  .xp-submit-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    padding: 0.75rem 1rem;
    border-top: 1px solid var(--ja-border-subdued);
    background: #fbfbf9;
    font-size: 0.9rem;
  }
  .xp-submit-bar button {
    min-height: 2.9rem;
    font-size: 0.85rem;
  }
  .xp-older {
    justify-self: center;
  }

  /* form */
  .xp-form {
    display: grid;
    gap: 1rem;
  }
  .xp-form input:not([type='checkbox']):not([type='file']),
  .xp-form select,
  .xp-form textarea {
    width: 100%;
    min-height: 2.9rem;
    font-size: 1rem;
  }
  .xp-field small {
    color: var(--ja-text-muted);
    font-size: 0.8rem;
  }
  .xp-fixed {
    display: grid;
    gap: 0.15rem;
    margin: 0;
  }
  .xp-fixed span {
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--ja-text-secondary);
  }
  .xp-chips {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr));
    gap: 0.5rem;
  }
  .xp-chip {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 0.45rem;
    min-height: 3rem;
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--ja-control-border-strong);
    border-radius: 0.7rem;
    background: var(--ja-surface);
    color: var(--ja-text-primary);
    box-shadow: none;
    font-size: 0.85rem;
    font-weight: 600;
    text-align: left;
  }
  .xp-chip:hover:not(:disabled) {
    background: var(--ja-surface-raised);
    color: var(--ja-text-primary);
    border-color: var(--ja-primary);
  }
  .xp-chip[aria-pressed='true'],
  .xp-chip[aria-pressed='true']:hover:not(:disabled) {
    border-color: var(--ja-primary);
    background: var(--ja-primary);
    color: #fff;
  }
  .xp-sub {
    margin-top: 0.5rem;
  }
  .xp-amount-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 6.5rem;
    gap: 0.6rem;
  }
  .xp-amount-row-quantity {
    grid-template-columns: minmax(0, 1fr) 4.75rem 6.5rem;
  }
  .xp-quantity-help {
    display: block;
    margin-top: -0.35rem;
  }
  .xp-quantity-total {
    margin: 0;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .xp-quantity-line {
    display: block;
    font-variant-numeric: tabular-nums;
    color: var(--muted, inherit);
  }
  .xp-amount-row input[name='amount'] {
    font-size: 1.25rem !important;
    font-variant-numeric: tabular-nums;
  }
  .xp-receipt {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 4.5rem;
    padding: 0.75rem;
    border: 2px dashed var(--ja-control-border-strong);
    border-radius: 0.8rem;
    background: var(--ja-canvas);
    cursor: pointer;
    text-align: center;
  }
  .xp-receipt:focus-within {
    outline: 3px solid var(--ja-focus-ring);
    outline-offset: 2px;
  }
  .xp-receipt input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
  .xp-receipt-cta {
    font-weight: 700;
  }
  .xp-receipt-pick {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
    gap: 0.6rem;
  }
  .xp-receipt-camera {
    border-style: solid;
    border-color: var(--ja-ink, #24251f);
    background: var(--ja-ink, #24251f);
    color: #fff;
    min-height: 5.5rem;
  }
  .receipt-preview {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    overflow-wrap: anywhere;
  }
  .receipt-preview-name {
    overflow-wrap: anywhere;
    word-break: normal;
  }
  /* Suggested from the receipt: ask the person to check it (class, not inline style, for the CSP). */
  input.xp-suggested,
  select.xp-suggested {
    border: 2px solid #b26a00;
    background: #fff7e8;
    color: #1c2430;
  }
  .receipt-preview img {
    width: 4rem;
    height: 4rem;
    object-fit: cover;
    border-radius: 0.4rem;
  }
  .xp-small {
    justify-self: start;
    min-height: 2.4rem;
  }
  .xp-advanced {
    border: 1px solid var(--ja-border-subdued);
    border-radius: 0.7rem;
    padding: 0.3rem 0.8rem 0.8rem;
    display: grid;
    gap: 0.6rem;
  }
  .xp-advanced summary {
    cursor: pointer;
    padding: 0.4rem 0;
    font-weight: 700;
  }
  .xp-advanced[open] {
    gap: 0.8rem;
  }
  .xp-check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.9rem;
  }
  .xp-form-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    position: sticky;
    bottom: 0;
    padding: 0.75rem 0;
    background: var(--ja-surface);
    border-top: 1px solid var(--ja-border-subdued);
  }
  .xp-form-actions button {
    min-height: 3rem;
    padding-inline: 1.4rem;
    font-size: 0.95rem;
    margin-left: auto;
  }
  .xp-form-actions button + button {
    margin-left: 0;
  }
  .xp-form-actions .xp-save-draft {
    border: 1px solid var(--ja-control-border, #b8c0cc);
    background: var(--ja-surface);
    color: var(--ja-text);
    box-shadow: none;
  }
  /* Fields scrolled into view stop above the sticky Save bar (phone keyboard). */
  .xp-form :global(input),
  .xp-form :global(select),
  .xp-form :global(textarea) {
    scroll-margin-bottom: 7rem;
  }
  .xp-suggested-note {
    color: #8a5300 !important;
    font-weight: 600;
  }
  .xp-meta-part {
    white-space: nowrap;
  }
  .xp-has-receipt {
    display: inline;
    color: var(--ja-green-dark, #145a33);
    font-weight: 600;
  }
  .xp-has-receipt svg {
    display: inline-block;
    width: 0.95rem;
    height: 0.95rem;
    vertical-align: -0.15em;
    margin-right: 0.15rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .xp-delete {
    margin-top: 0.5rem;
  }
  .xp-delete button {
    border-color: var(--ja-red);
    background: var(--ja-surface);
    color: var(--ja-red-dark);
    box-shadow: none;
  }
  .xp-delete-confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--ja-red);
    border-radius: 0.6rem;
    background: #fdecea;
  }
  .xp-delete-confirm p {
    flex-basis: 100%;
    margin: 0;
    font-weight: 700;
    color: var(--ja-red-dark);
  }
  .xp-delete-confirm button.secondary {
    border-color: var(--ja-line, #d5dbe3);
    color: var(--ja-ink, #1c2430);
  }
  .xp-delete button:hover:not(:disabled) {
    background: #fdecea;
    color: var(--ja-red-dark);
    border-color: var(--ja-red-dark);
  }
  .xp-error {
    margin: 0;
    padding: 0.6rem 0.8rem;
    border-radius: 0.6rem;
    background: #fdecea;
    color: var(--ja-red-dark);
    font-weight: 600;
  }
  .xp-owner-extend {
    display: grid;
    gap: 0.5rem;
    justify-items: start;
  }
  .xp-owner-extend p {
    margin: 0;
    font-weight: 400;
    color: var(--ja-ink, #1c2430);
  }
  .xp-owner-extend .xp-owner-extend-save {
    min-height: 2.75rem;
  }
  .xp-ok {
    margin: 0;
    padding: 0.6rem 0.8rem;
    border-radius: 0.6rem;
    background: #eaf6ec;
    font-weight: 600;
  }
  .xp-confirm-list {
    list-style: none;
    margin: 0.5rem 0;
    padding: 0;
  }
  .xp-confirm-list li,
  .xp-confirm-total {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.45rem 0;
    border-bottom: 1px solid var(--ja-border-subdued);
  }
  .xp-confirm-total {
    margin: 0 0 0.75rem;
    border-bottom: 0;
    font-size: 1.05rem;
  }
  .xp-confirm {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.6rem;
    margin-top: 0.75rem;
  }
  .xp-confirm button {
    min-height: 3rem;
  }

  @media (max-width: 40rem) {
    .xp-head {
      align-items: stretch;
    }
    .xp-add {
      width: 100%;
    }
    .xp-row {
      padding-inline: 0.8rem;
    }
    .xp-row-side {
      flex-direction: column;
      align-items: flex-end;
    }
    .xp-submit-bar button,
    .xp-confirm button {
      width: 100%;
    }
    /* Phone: "Save and add another" on its own line, then the two buttons side by side. */
    .xp-form-actions .xp-check {
      flex: 1 1 100%;
    }
    .xp-form-actions button {
      flex: 1 1 0;
      margin-left: 0;
      padding-inline: 0.8rem;
    }
  }
</style>
