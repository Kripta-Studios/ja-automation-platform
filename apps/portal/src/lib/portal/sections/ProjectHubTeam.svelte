<script lang="ts">
  import RateAssignmentDateHelp from './RateAssignmentDateHelp.svelte';
  import type { RateAssignmentWindow } from '../rate-assignment-window';
  import { SvelteDate, SvelteMap } from 'svelte/reactivity';
  /**
   * Project hub Team tab (owner round 2026-11-16): who is on the project, their
   * role and client rate, "Add people" (multi-select) and "End assignment".
   * Writes reuse the existing server actions (projects ?/assignWorker,
   * ?/removeAssignment and this project's ?/setClientRate); every one of them
   * re-checks authorization on the server.
   */
  import { base } from '$app/paths';
  import { page } from '$app/state';
  import { deserialize } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { hubText, type ProjectHubCopyKey } from '$lib/portal/project-hub-copy';
  import { personDisplayName } from '$lib/portal/display-name';
  import { isSystemAccount } from '$lib/portal/system-accounts';
  import { assignmentText, type AssignmentEditCopyKey } from '$lib/portal/assignment-edit-copy';
  import {
    assignmentAction,
    previewRemoval,
    type RemovalPreview,
  } from '$lib/portal/assignment-requests';
  import AssignmentEndPanel from './AssignmentEndPanel.svelte';
  import AssignmentDatesPanel from './AssignmentDatesPanel.svelte';
  import { intervalCopy, intervalLabel, type IntervalCopyKey } from '../interval-copy';
  import PayCurrencyRow from './PayCurrencyRow.svelte';
  import ClientPaysWorkerGetsSheet from './ClientPaysWorkerGetsSheet.svelte';
  import { extraItemDisplayName, termsText } from '$lib/portal/client-worker-terms-copy';
  import {
    supplierCarrierLabel,
    supplierExpenseText,
    supplierSourceLabel,
    type SupplierExpenseCopyKey,
  } from '$lib/portal/supplier-expense-copy';
  import {
    emptyExtras,
    extrasChosen,
    extrasFields,
    extrasSummary,
    extrasText,
    type AssignmentExtrasCopyKey,
    type ExtraItemValues,
    type ExtrasValues,
  } from '$lib/portal/assignment-extras-copy';
  import { notBilledText, type NotBilledCopyKey } from '$lib/portal/not-billed-copy';

  type Assignment = {
    id: string;
    version: number;
    workerId: string;
    name: string;
    role: string | null;
    startsOn: string;
    endsOn: string | null;
    poNumber?: string | null;
    /** Item 30, finance-visible roles only: "Billed to the client" (absent for others). */
    billToClient?: boolean;
  };
  type RatePerson = { id: string; customerRate: string | null; customerRateAmount: string; customerRateBasis: string };
  // Office review 2026-11-30: amounts in the page's number format ("US$ 70,00", not "USD 70.00").
  const rateMoney = (amount: string): string => {
    const value = Number(amount);
    if (!Number.isFinite(value)) return `${currency}\u00a0${amount}`;
    try {
      return new Intl.NumberFormat(locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-US', {
        style: 'currency',
        currency,
      }).format(value);
    } catch {
      return `${currency}\u00a0${amount}`;
    }
  };
  type Worker = Record<string, unknown>;

  let {
    projectId,
    currency,
    locale,
    role,
    assignments,
    endedAssignments = [],
    lastEndedOn = {},
    workers = [],
    ratePeople = null,
    hasPersonDefaults = false,
    projectStart = '',
    projectEnd = '',
    today,
    canSetRates = false,
    extras = null,
    extrasChecks = null,
    sheets = null,
    newPersonExtras = [],
    supplierExpenses = null,
    supplierPayers = null,
    payIntervals = null,
    payCurrencies = null,
    viewerId = '',
    roleLabel,
    formatDate,
    describe,
    notify,
  }: {
    projectId: string;
    currency: string;
    locale: string;
    role: string;
    assignments: Assignment[];
    /** Removed assignments (status inactive) that can still be re-dated or re-opened. */
    endedAssignments?: Assignment[];
    lastEndedOn?: Record<string, string>;
    workers?: Worker[];
    ratePeople?: RatePerson[] | null;
    hasPersonDefaults?: boolean;
    projectStart?: string;
    projectEnd?: string;
    today: string;
    canSetRates?: boolean;
    /** Owner/Finance: optional per-person extras by assignment id (null: not shown). */
    extras?: Record<string, ExtrasValues> | null;
    /** Owner/Finance, R1 sheet: hours of both sides and the worker preview per assignment. */
    sheets?: Record<
      string,
      {
        workerCurrency: string;
        hours: { clientRate: string; clientSource: string; workerPay: string; workerSource: string };
        approvedDays: number;
        approvedMonths: number;
        workerLines: Record<
          string,
          {
            counted: 'day' | 'month' | 'quantity';
            units: number;
            unitMinor: string | null;
            unit: string;
            total: string;
            totalMinor: string;
            currency: string;
          }
        >;
      }
    > | null;
    /** Owner/Finance: the items a person added now starts with (project defaults). */
    newPersonExtras?: ExtraItemValues[];
    /** Owner/Finance: per diem check per assignment id (owner request 2026-12-04). */
    extrasChecks?: Record<
      string,
      {
        currency: string;
        workerCurrencies: string[];
        startsOn: string;
        firstExtrasFrom: string | null;
        daysBeforeExtras: number;
        /** R1: one client / worker column pair per item seen on any day. */
        columns?: Array<{ key: string; kind: string; name: string | null; counted: 'day' | 'month' }>;
        days: Array<{
          workerCurrency: string;
          date: string;
          hours: string;
          status: string;
          version: number | null;
          clientPerDiem: string;
          clientAllowance: string;
          workerPerDiem: string;
          workerAllowance: string;
          invoice: string;
          items?: Record<string, { client: string; worker: string; invoice: string }>;
        }>;
        /** Nights of an item counted by quantity (the hotel), one row per approved expense. */
        nights?: Array<{
          date: string;
          kind: string;
          name: string | null;
          nights: number;
          client: string;
          worker: string;
          workerCurrency: string;
          invoice: string;
        }>;
        totals: {
          approvedDays: number;
          waitingDays: number;
          client: string;
          worker: string;
          clientInvoiced: string;
          clientNotInvoiced: string;
          clientWaiting: string;
          workerWaiting: string;
        };
      }
    > | null;
    /** D4, Owner/Finance: who pays external technicians' expenses (null: not shown). */
    supplierExpenses?: {
      project: { carrier: 'ja' | 'supplier' | null; effectiveFrom: string | null };
      projectNext: { carrier: 'ja' | 'supplier' | null; effectiveFrom: string } | null;
      technicians: ReadonlyArray<{
        projectMemberId: string;
        workerId: string;
        supplierName: string;
        person: 'ja' | 'supplier' | null;
        personFrom: string | null;
        effective: { carrier: 'ja' | 'supplier'; source: string; effectiveFrom: string | null };
      }>;
    } | null;
    /** Item 46, project manager: who pays back each external technician (payer only). */
    supplierPayers?: ReadonlyArray<{
      workerId: string;
      carrier: 'ja' | 'supplier';
      supplierName: string;
      since: string | null;
      previousCarrier: 'ja' | 'supplier' | null;
      next: { carrier: 'ja' | 'supplier'; from: string } | null;
    }> | null;
    /** Owner/Finance: pay interval per assignment id (null: not shown). */
    payIntervals?: Record<
      string,
      {
        interval: string | null;
        anchorDate: string | null;
        version: number;
        personInterval: string | null;
      }
    > | null;
    /** R1, Owner/Finance: pay currency per assignment id (null: not shown). */
    payCurrencies?: Record<
      string,
      { projectCurrency: string; payCurrency: string; differs: boolean; locked: boolean }
    > | null;
    /** Signed-in user id (hides "End assignment" on a manager's own row). */
    viewerId?: string;
    roleLabel: (value: unknown) => string;
    formatDate: (value: unknown) => string;
    describe: (result: unknown) => string;
    notify: (message: string, variant: 'success' | 'danger') => void;
  } = $props();

  const h = (key: ProjectHubCopyKey, params: Record<string, string | number> = {}) =>
    hubText(locale, key, params);
  const isOwner = $derived(role === 'owner_admin');
  const canManage = $derived(role === 'owner_admin' || role === 'project_manager');
  const projectHref = $derived(`${base}/app/projects/${encodeURIComponent(projectId)}`);

  // Assignments whose end date has passed are history: they are not counted
  // as the current team and cannot be ended again.
  const currentAssignments = $derived(
    assignments.filter((row) => !row.endsOn || row.endsOn >= today),
  );
  const pastAssignments = $derived(
    [
      ...assignments.filter((row) => Boolean(row.endsOn) && String(row.endsOn) < today),
      ...endedAssignments,
    ].sort((x, y) => String(y.endsOn ?? '').localeCompare(String(x.endsOn ?? ''))),
  );
  const missingAssignment = $derived.by(() => {
    const worker = page.url.searchParams.get('worker');
    const day = page.url.searchParams.get('day');
    if (!worker || !day) return undefined;
    return [...currentAssignments, ...pastAssignments].find(row => row.workerId === worker && row.startsOn <= day && (!row.endsOn || row.endsOn >= day))?.id;
  });
  const teamCount = $derived(new Set(currentAssignments.map((row) => row.workerId)).size);

  const rateFor = (workerId: string) => ratePeople?.find((person) => person.id === workerId);
  const anyRate = $derived((ratePeople ?? []).some((person) => person.customerRate !== null));
  // People on the team with no client rate at all. The project-wide rate stays on offer
  // while anyone is missing one, even when others already have a personal rate.
  const missingRateCount = $derived(
    ratePeople
      ? currentAssignments.filter((row) => {
          // D3: PM and supplier-coordinator scopes are not billed, so no rate is missing.
          if (row.role === 'project_manager' || row.role === 'supplier_coordinator') return false;
          const rate = rateFor(row.workerId);
          return !rate || rate.customerRate === null;
        }).length
      : 0,
  );

  // ---------- add people ----------
  let addOpen = $state(false);
  let search = $state('');
  let selected = $state<Record<string, boolean>>({});
  let startsOn = $state('');
  // T32: an optional last day, for people who join only for a known period.
  let endsOn = $state('');
  let payMode = $derived<'defaults' | 'existing' | 'enter'>(
    hasPersonDefaults ? 'defaults' : 'existing',
  );
  let internalCost = $state('');
  let workerPay = $state('');
  let busy = $state(false);
  let addErrors = $state<string[]>([]);
  // Owner request 2026-11-25: optional extras for the people being added.
  // R1: a person added now starts with the project's "Defaults for new people".
  const startExtras = (): ExtrasValues => ({
    ...emptyExtras(),
    items: newPersonExtras.map((item) => ({ ...item, replaces: [...item.replaces] })),
  });
  let addExtras = $state<ExtrasValues>(startExtras());
  const x = (key: AssignmentExtrasCopyKey, params: Record<string, string | number> = {}) =>
    extrasText(locale, key, params);

  // T32 (role audit 2026-11-22): new people start today, so a quick "Add"
  // never back-dates an assignment by months; a project that has not started
  // yet starts on its first day. The owner can still type an earlier date.
  // Always inside the project dates.
  const baseStart = $derived.by(() => {
    let start = projectStart && projectStart > today ? projectStart : today;
    if (projectEnd && start > projectEnd) start = projectEnd;
    return start;
  });
  // X1/Y7: once the owner types a date, that exact date is sent for every
  // selected person (the server rejects overlaps and names the dates).
  let startTouched = $state(false);
  // People that "use saved rules" could not cover: the owner sets their
  // cost and pay inline and adds them again.
  let needsTerms = $state<string[]>([]);

  const assignedIds = $derived(new Set(currentAssignments.map((row) => row.workerId)));
  // Last day each former member was on this project (W10): adding them again
  // starts the day after, so the new assignment cannot overlap the old one.
  // (Server-computed: also counts assignments that were removed.)
  function dayAfter(date: string): string {
    const value = new SvelteDate(`${date}T00:00:00.000Z`);
    value.setUTCDate(value.getUTCDate() + 1);
    return value.toISOString().slice(0, 10);
  }
  /** Default start for a former member: never inside their earlier assignment. */
  function rejoinDefault(workerId: string): string {
    const ended = lastEndedOn[workerId];
    if (!ended || baseStart > ended) return baseStart;
    // The day after they left, or today when that is later.
    const next = dayAfter(ended);
    return next > today ? next : today;
  }
  /** Start date actually sent for one person: the typed date, else their default. */
  function startFor(workerId: string): string {
    return startTouched ? startsOn : rejoinDefault(workerId);
  }
  /** Typed date falls inside this person's earlier time on the project. */
  function overlapsEarlier(workerId: string): boolean {
    const ended = lastEndedOn[workerId];
    return Boolean(startTouched && ended && startsOn && startsOn <= ended);
  }
  // People only (P3): active, eligible, no shared/system mailboxes; display
  // names, with the e-mail added when two people share the same name (P2).
  const available = $derived.by(() => {
    const people = workers
      .filter(
        (worker) =>
          String(worker.status ?? 'active') === 'active' &&
          ['worker', 'project_manager'].includes(String(worker.role ?? 'worker')) &&
          !isSystemAccount(worker) &&
          !assignedIds.has(String(worker.id)),
      )
      .map((worker) => ({
        id: String(worker.id),
        name: personDisplayName(worker.name, worker.email),
        email: String(worker.email ?? ''),
      }));
    const counts = new SvelteMap<string, number>();
    for (const person of people) counts.set(person.name, (counts.get(person.name) ?? 0) + 1);
    return people
      .map((person) => ({
        id: person.id,
        name: person.name,
        // T32: the e-mail is always shown under the name to tell look-alike
        // names apart (for example a login and a display name of one person).
        email: person.email,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });
  const visible = $derived(
    available.filter((worker) =>
      `${worker.name} ${worker.email}`
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
    ),
  );
  const selectedIds = $derived(Object.keys(selected).filter((id) => selected[id]));
  // The field shows the date that will really be used: the project default,
  // or (when only former members are picked) the day they can start again.
  $effect(() => {
    if (startTouched) return;
    const starts = selectedIds.map(rejoinDefault);
    startsOn =
      starts.length && starts.every((date) => date !== baseStart)
        ? starts.reduce((latest, date) => (date > latest ? date : latest))
        : baseStart;
  });

  async function post(url: string, fields: Record<string, string>) {
    const body = new FormData();
    for (const [key, value] of Object.entries(fields)) body.set(key, value);
    const response = await fetch(url, {
      method: 'POST',
      body,
      headers: { 'x-sveltekit-action': 'true', accept: 'application/json' },
    });
    return deserialize(await response.text());
  }

  async function addPeople(event: SubmitEvent) {
    event.preventDefault();
    if (!selectedIds.length || busy) return;
    busy = true;
    addErrors = [];
    const missingTerms: string[] = [];
    let added = 0;
    for (const workerId of selectedIds) {
      const personStart = startFor(workerId);
      const fields: Record<string, string> = { projectId, workerId, startsOn: personStart };
      if (endsOn) fields.endsOn = endsOn;
      if (isOwner && payMode === 'defaults') fields.useProjectDefaults = 'on';
      if (isOwner && payMode === 'existing') fields.useExistingFinanceRules = 'on';
      if (isOwner && payMode === 'enter') {
        fields.internalCostHourlyRate = internalCost;
        fields.compensationRate = workerPay;
        fields.compensationBasis = 'hourly';
        fields.financeEffectiveFrom = personStart;
        fields.financeEffectiveTo = endsOn;
      }
      try {
        const result = await post(`${base}/app/projects?/assignWorker`, fields);
        if (result.type === 'success') {
          added++;
          selected[workerId] = false;
          if (extrasChosen(addExtras)) {
            const saved = await post(`${projectHref}?/setAssignmentExtras`, {
              // New assignment: the extras apply from its first day.
              ...extrasFields({ ...addExtras, version: 0, effectiveFrom: personStart }),
              workerId,
              startsOn: personStart,
            });
            if (saved.type !== 'success') {
              const name = available.find((worker) => worker.id === workerId)?.name ?? workerId;
              const data = saved.type === 'failure' ? (saved.data as { extrasMessage?: string } | null) : null;
              addErrors.push(x('addedNoExtras', { name, message: data?.extrasMessage ?? describe(data) }));
            }
          }
        } else {
          const name = available.find((worker) => worker.id === workerId)?.name ?? workerId;
          const data = result.type === 'failure' ? result.data : null;
          const code = (data as { code?: unknown } | null)?.code;
          const params = (data as { params?: Record<string, unknown> } | null)?.params ?? {};
          if (isOwner && payMode !== 'enter' && code === 'ASSIGNMENT_FINANCE_SETUP_REQUIRED')
            missingTerms.push(name);
          else if (code === 'PROJECT_ASSIGNMENT_OVERLAP' && typeof params.ends === 'string')
            // Name the colliding dates in the owner's language (X1/Y7).
            addErrors.push(
              h('overlapFailed', {
                name,
                starts: formatDate(params.starts),
                ends: formatDate(params.ends),
              }),
            );
          else addErrors.push(h('addFailed', { name, message: describe(data) }));
        }
      } catch {
        addErrors.push(h('addFailed', { name: workerId, message: describe(null) }));
      }
    }
    busy = false;
    needsTerms = missingTerms;
    if (missingTerms.length) payMode = 'enter';
    if (added) {
      notify(h('added', { count: added }), 'success');
      await invalidateAll();
      if (!addErrors.length && !missingTerms.length) {
        addOpen = false;
        addExtras = startExtras();
      }
    }
  }

  // ---------- pay interval of one assignment (owner request 2026-11-25) ----------
  let payFor = $state('');
  let payChoice = $state('');
  let payError = $state('');
  const ic = (key: IntervalCopyKey, params: Record<string, string | number> = {}) =>
    intervalCopy(locale, key, params);
  function payText(row: Assignment): string {
    const value = payIntervals?.[row.id];
    if (value?.interval) return intervalLabel(locale, value.interval);
    return value?.personInterval
      ? ic('sameAsPersonWith', { interval: intervalLabel(locale, value.personInterval) })
      : ic('sameAsPerson');
  }
  async function savePay(event: SubmitEvent, row: Assignment) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    payError = '';
    try {
      const result = await post(`${projectHref}?/setAssignmentPayInterval`, {
        assignmentId: row.id,
        payInterval: payChoice,
        expectedVersion: String(payIntervals?.[row.id]?.version ?? 0),
      });
      if (result.type === 'success') {
        notify(ic('saved'), 'success');
        payFor = '';
        await invalidateAll();
      } else payError = describe(result.type === 'failure' ? result.data : null);
    } catch {
      payError = describe(null);
    } finally {
      busy = false;
    }
  }

  // ---------- extras of one assignment (owner request 2026-11-25) ----------
  let extrasFor = $state('');
  let extrasDraft = $state<ExtrasValues>(emptyExtras());
  let extrasError = $state('');
  function openExtras(row: Assignment) {
    if (extrasFor === row.id) {
      extrasFor = '';
      return;
    }
    extrasFor = row.id;
    extrasError = '';
    // Changed values apply from today unless the owner picks another day. The first extras of
    // an assignment apply from its first day (owner report 2026-12-04: per diem set on 4 Dec
    // for work since 6 Nov priced nothing before 4 Dec).
    const saved = extras?.[row.id] ?? emptyExtras();
    extrasDraft = {
      ...saved,
      // Own copies: editing the draft must not change the loaded page data.
      items: (saved.items ?? []).map((item) => ({ ...item, replaces: [...item.replaces] })),
      effectiveFrom: saved.version > 0 ? today : row.startsOn || today,
    };
    endingId = '';
    datesId = '';
  }
  async function saveExtras(event: SubmitEvent, row: Assignment) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    extrasError = '';
    try {
      const result = await post(`${projectHref}?/setAssignmentExtras`, {
        ...extrasFields(extrasDraft),
        assignmentId: row.id,
      });
      if (result.type === 'success') {
        notify(x('saved', { name: row.name }), 'success');
        extrasFor = '';
        await invalidateAll();
      } else {
        const data = result.type === 'failure' ? (result.data as { extrasMessage?: string } | null) : null;
        extrasError = data?.extrasMessage ?? describe(data);
      }
    } catch {
      extrasError = describe(null);
    } finally {
      busy = false;
    }
  }

  // ---------- D4: who pays external technicians' expenses (project rule) ----------
  const se = (key: SupplierExpenseCopyKey, params: Record<string, string | number> = {}) =>
    supplierExpenseText(locale, key, params);
  let supplierEditing = $state(false);
  /** Item 46: plain payer words for the project manager's read-only line. */
  function payerLabel(carrier: 'ja' | 'supplier', supplierName: string): string {
    return carrier === 'supplier' ? se('pmSupplier', { supplier: supplierName }) : se('ja');
  }
  let supplierChoice = $state<'' | 'ja' | 'supplier'>('');
  let supplierFrom = $state('');
  let supplierError = $state('');
  const technicianRule = (memberId: string) =>
    supplierExpenses?.technicians.find((row) => row.projectMemberId === memberId) ?? null;
  async function saveSupplierRule(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    supplierError = '';
    try {
      const result = await post(`${projectHref}?/setSupplierExpenseRule`, {
        carrier: supplierChoice,
        effectiveFrom: supplierFrom,
      });
      if (result.type === 'success') {
        notify(se('saved'), 'success');
        supplierEditing = false;
        await invalidateAll();
      } else {
        const data =
          result.type === 'failure' ? (result.data as { supplierExpenseMessage?: string } | null) : null;
        supplierError = data?.supplierExpenseMessage ?? describe(data);
      }
    } catch {
      supplierError = describe(null);
    } finally {
      busy = false;
    }
  }

  // ---------- end assignment / dates (owner request 2026-11-25) ----------
  const a = (key: AssignmentEditCopyKey, params: Record<string, string | number> = {}) =>
    assignmentText(locale, key, params);
  let endingId = $state('');
  let datesId = $state('');
  // D5/T42: supplier staff assignments are the owner's (and the supplier's).
  const isSupplierStaff = (row: Assignment) =>
    row.role === 'external_technician' || row.role === 'supplier_coordinator';
  /** Same rules as the server: D5 for managers, Y5 a manager does not end their own row. */
  const canChange = (row: Assignment) =>
    canManage && (isOwner || (!isSupplierStaff(row) && row.workerId !== viewerId));
  async function finished(message: string, variant: 'success' | 'danger') {
    notify(message, variant);
    endingId = '';
    datesId = '';
    await invalidateAll();
  }

  // ---------- bulk removal ----------
  let picked = $state<Record<string, boolean>>({});
  const removable = $derived(currentAssignments.filter(canChange));
  const pickedRows = $derived(removable.filter((row) => picked[row.id]));
  let bulkOpen = $state(false);
  // svelte-ignore state_referenced_locally
  let bulkEnd = $state(today);
  let bulkReason = $state('');
  let bulkPreview = $state<Record<string, RemovalPreview | string>>({});
  let bulkChecking = $state(false);
  let bulkSequence = 0;
  $effect(() => {
    if (!bulkOpen) return;
    const rows = pickedRows.map((row) => ({ id: row.id, started: row.startsOn <= today }));
    const day = bulkEnd;
    const mine = ++bulkSequence;
    bulkChecking = true;
    void Promise.all(
      rows.map(async (row) => {
        const result = await previewRemoval(row.id, row.started ? day : '');
        return [row.id, result.preview ?? describe(result.failure)] as const;
      }),
    ).then((entries) => {
      if (mine !== bulkSequence) return;
      bulkPreview = Object.fromEntries(entries);
      bulkChecking = false;
    });
  });
  function openBulk() {
    bulkOpen = true;
    bulkEnd = today;
    bulkReason = h('reasonDefault');
    endingId = '';
    datesId = '';
  }
  async function removeSelected() {
    if (busy || !pickedRows.length) return;
    busy = true;
    const rows = [...pickedRows];
    const failed: string[] = [];
    let done = 0;
    for (const row of rows) {
      const preview = bulkPreview[row.id];
      const count = typeof preview === 'object' ? preview.resolvableLaterTime : 0;
      const result = await assignmentAction('removeAssignment', {
        assignmentId: row.id,
        version: String(row.version),
        reason: bulkReason.trim() || h('reasonDefault'),
        ...(row.startsOn <= today && bulkEnd ? { endsOn: bulkEnd } : {}),
        ...(count > 0 ? { resolveLaterTime: 'yes' } : {}),
      });
      if (result.ok) {
        done++;
        picked[row.id] = false;
      } else failed.push(`${row.name} (${describe(result.data)})`);
    }
    busy = false;
    notify(
      [
        a('bulkDone', { done, total: rows.length }),
        failed.length ? a('bulkFailed', { list: failed.join('; ') }) : '',
      ]
        .filter(Boolean)
        .join(' '),
      failed.length ? 'danger' : 'success',
    );
    if (!failed.length) bulkOpen = false;
    if (done) await invalidateAll();
  }

  // ---------- PO per assignment (owner decision 2026-11-17) ----------
  let poFor = $state('');
  let poValue = $state('');
  async function savePo(event: SubmitEvent, row: Assignment) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    try {
      const result = await post(`${projectHref}?/setAssignmentPo`, {
        assignmentId: row.id,
        version: String(row.version),
        poNumber: poValue.trim(),
      });
      if (result.type === 'success') {
        notify(h('poSaved'), 'success');
        poFor = '';
        await invalidateAll();
      } else notify(describe(result.type === 'failure' ? result.data : null), 'danger');
    } catch {
      notify(describe(null), 'danger');
    } finally {
      busy = false;
    }
  }

  // ---------- "Billed to the client" per person (item 30) ----------
  const nb = (key: NotBilledCopyKey, params: Record<string, string | number> = {}) =>
    notBilledText(locale, key, params);
  let billFor = $state('');
  let billReason = $state('');
  let billConfirm = $state<{ entries: number; minutes: number; drafts: number } | null>(null);
  function openBill(row: Assignment) {
    billFor = billFor === row.id ? '' : row.id;
    billReason = '';
    billConfirm = null;
  }
  const hoursText = (minutes: number) =>
    (Math.round((minutes / 60) * 100) / 100).toLocaleString(
      locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-US',
    );
  async function saveBill(event: SubmitEvent, row: Assignment) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    try {
      const result = await post(`${projectHref}?/setAssignmentBillToClient`, {
        assignmentId: row.id,
        version: String(row.version),
        billToClient: row.billToClient === false ? 'yes' : 'no',
        reason: billReason.trim(),
        confirmed: billConfirm ? 'yes' : 'no',
      });
      if (result.type === 'success') {
        const params = ((result.data as Record<string, unknown> | undefined)?.messageParams ?? {}) as Record<
          string,
          string
        >;
        if (params.saved === 'no') {
          billConfirm = {
            entries: Number(params.entries ?? 0),
            minutes: Number(params.minutes ?? 0),
            drafts: Number(params.drafts ?? 0),
          };
          return;
        }
        notify(nb('saved'), 'success');
        billFor = '';
        billConfirm = null;
        await invalidateAll();
      } else notify(describe(result.type === 'failure' ? result.data : null), 'danger');
    } catch {
      notify(describe(null), 'danger');
    } finally {
      busy = false;
    }
  }

  // ---------- inline client rate ----------
  let rateFormFor = $state<string | null>(null); // workerId, or '' for the whole project
  let rateValue = $state('');
  let rateFrom = $state('');
  let rateAssignment = $state<RateAssignmentWindow | undefined>();
  function openRate(workerId: string, from: string) {
    rateAssignment = undefined;
    rateFormFor = workerId;
    rateValue = '';
    rateFrom = from || projectStart || today;
  }
  async function saveRate(event: SubmitEvent) {
    event.preventDefault();
    if (busy || rateFormFor === null) return;
    rateAssignment = undefined;
    busy = true;
    try {
      const result = await post(`${projectHref}?/setClientRate`, {
        workerId: rateFormFor,
        rate: rateValue,
        effectiveFrom: rateFrom,
      });
      if (result.type === 'success') {
        notify(h('rateSaved'), 'success');
        rateFormFor = null;
        await invalidateAll();
      } else {
        const data = result.type === 'failure' ? result.data : null;
        rateAssignment = data?.rateAssignment as RateAssignmentWindow | undefined;
        if (!rateAssignment) notify(describe(data), 'danger');
      }
    } catch {
      notify(describe(null), 'danger');
    } finally {
      busy = false;
    }
  }
</script>

{#snippet rateForm(label: string)}
  <form class="hub-inline-form" onsubmit={saveRate} data-hub-rate-form>
    <label
      >{label}<input
        name="rate"
        inputmode="decimal"
        autocomplete="off"
        placeholder="85.00"
        required
        bind:value={rateValue}
      /></label
    >
    <label>{h('rateFrom')}<input type="date" name="effectiveFrom" required bind:value={rateFrom} /></label>
    {#if rateAssignment}
      <RateAssignmentDateHelp {locale} assignment={rateAssignment} onuse={(date, button) => {
        rateFrom = date;
        rateAssignment = undefined;
        const field = button.form?.elements.namedItem('effectiveFrom');
        if (field instanceof HTMLInputElement) field.focus();
      }} />
    {/if}
    <div class="hub-inline-actions">
      <button type="button" class="secondary-button" onclick={() => (rateFormFor = null)}
        >{h('cancel')}</button
      >
      <button type="submit" class="primary-button" disabled={busy}>{h('rateSave')}</button>
    </div>
  </form>
{/snippet}

<section class="project-surface hub-team" aria-labelledby="hub-team-title" data-hub-team>
  <div class="surface-heading">
    <div>
      <h2 id="hub-team-title">{h('tabTeam')} · {teamCount}</h2>
      <p class="surface-intro">{h('teamIntro')}</p>
    </div>
    {#if isOwner}
      <button
        type="button"
        class="primary-button"
        data-hub-add-people
        aria-expanded={addOpen}
        onclick={() => {
          addOpen = !addOpen;
          startTouched = false;
        }}>{h('addPeople')}</button
      >
    {:else if canManage}
      <a
        class="primary-button"
        href={`${base}/app/projects?action=assign-worker&project=${encodeURIComponent(projectId)}#project-assignment`}
        >{h('addPeople')}</a
      >
    {/if}
  </div>

  {#if addOpen && isOwner}
    <form class="hub-add-people" onsubmit={addPeople} data-hub-add-form>
      <h3>{h('addPeopleTitle')}</h3>
      {#if available.length === 0}
        <p class="surface-intro">{h('noneAvailable')}</p>
      {:else}
        <label class="hub-search"
          >{h('searchPeople')}<input type="search" bind:value={search} autocomplete="off" /></label
        >
        <div class="hub-people-pick" role="group" aria-label={h('addPeopleTitle')}>
          {#each visible as worker (worker.id)}
            <label class="hub-pick"
              ><input type="checkbox" bind:checked={selected[worker.id]} data-hub-pick={worker.id} />
              <span
                >{worker.name}{#if worker.email}<small class="hub-pick-email">{worker.email}</small
                  >{/if}{#if lastEndedOn[worker.id]}{#if overlapsEarlier(worker.id)}<small
                      class="hub-pick-note hub-pick-note--warn"
                      data-hub-overlap={worker.id}
                      >{h('rejoinOverlap', { ended: formatDate(lastEndedOn[worker.id]) })}</small
                    >{:else if startTouched}<small class="hub-pick-note"
                      >{h('rejoinUntil', { ended: formatDate(lastEndedOn[worker.id]) })}</small
                    >{:else}<small class="hub-pick-note"
                      >{h('rejoinNote', {
                        ended: formatDate(lastEndedOn[worker.id]),
                        start: formatDate(startFor(worker.id)),
                      })}</small
                    >{/if}{/if}</span
              ></label
            >
          {/each}
        </div>
        <div class="hub-add-fields">
          <label
            >{h('startsOn')}<input
              type="date"
              required
              min={projectStart || undefined}
              max={projectEnd || undefined}
              bind:value={startsOn}
              oninput={() => (startTouched = true)}
              data-hub-starts-on
            /><small class="surface-intro">{h('startsOnHelp')}</small></label
          >
          <label
            >{h('endsOnOptional')}<input
              type="date"
              min={startsOn || projectStart || undefined}
              max={projectEnd || undefined}
              bind:value={endsOn}
              data-hub-ends-on
            /><small class="surface-intro">{h('endsOnHelp')}</small></label
          >
          <fieldset>
            <legend>{h('payTerms')}</legend>
            {#if hasPersonDefaults}
              <label class="hub-radio"
                ><input type="radio" value="defaults" bind:group={payMode} />{h('payDefaults')}</label
              >
            {/if}
            <label class="hub-radio"
              ><input type="radio" value="existing" bind:group={payMode} />{h('payExisting')}</label
            >
            <label class="hub-radio"
              ><input type="radio" value="enter" bind:group={payMode} />{h('payEnter')}</label
            >
          </fieldset>
          {#if needsTerms.length}
            <div class="hub-needs-terms" role="status" data-hub-needs-terms>
              <strong>{h('needsTermsTitle', { names: needsTerms.join(', ') })}</strong>
              <p>{h('needsTermsHelp')}</p>
            </div>
          {/if}
          {#if payMode === 'enter'}
            <label
              >{h('internalCost', { currency })}<input
                inputmode="decimal"
                required
                bind:value={internalCost}
              /></label
            >
            <label
              >{h('workerPay', { currency })}<input
                inputmode="decimal"
                required
                bind:value={workerPay}
              /></label
            >
          {/if}
        </div>
        {#if extras !== null}
          <details class="hub-extras" data-hub-add-extras>
            <summary>{x('extras')}{#if extrasChosen(addExtras)}<small>{' '}· {extrasSummary(locale, addExtras)}</small>{/if}</summary>
            <ClientPaysWorkerGetsSheet bind:values={addExtras} {currency} {locale} idPrefix="add" />
          </details>
        {/if}
        {#if addErrors.length}
          <ul class="hub-errors" role="alert">
            {#each addErrors as message}<li>{message}</li>{/each}
          </ul>
        {/if}
        <div class="hub-inline-actions">
          <button type="button" class="secondary-button" onclick={() => (addOpen = false)}
            >{h('cancel')}</button
          >
          <button
            type="submit"
            class="primary-button"
            disabled={busy || selectedIds.length === 0}
            data-hub-add-submit
            >{busy
              ? h('adding')
              : selectedIds.length === 1
                ? h('addOne')
                : h('addSelected', { count: selectedIds.length })}</button
          >
        </div>
      {/if}
    </form>
  {/if}

  {#if canSetRates && ratePeople && currentAssignments.length > 0 && (!anyRate || missingRateCount > 0)}
    <div class="hub-rate-banner" data-hub-project-rate>
      <p>
        {anyRate ? h('projectRateSome', { count: missingRateCount }) : h('attMissingRate')}
      </p>
      {#if rateFormFor === ''}
        {@render rateForm(h('rateForProject', { currency }))}
      {:else}
        <button type="button" class="primary-button" onclick={() => openRate('', projectStart)}
          >{h('attMissingRateAction')}</button
        >
      {/if}
    </div>
  {:else if canSetRates && ratePeople && currentAssignments.length > 0}
    <!-- T62: once every person has a rate, the project rate can still be changed here. -->
    <div class="hub-rate-banner hub-rate-banner--set" data-hub-project-rate-change>
      <p>{h('projectRateAllSet')}</p>
      {#if rateFormFor === ''}
        {@render rateForm(h('rateForProject', { currency }))}
      {:else}
        <button type="button" class="secondary-button" onclick={() => openRate('', today)}
          >{h('projectRateChange')}</button
        >
      {/if}
    </div>
  {/if}

  {#if currentAssignments.length === 0}
    <p class="empty-state">{h('noTeam')}</p>
  {:else}
    {#if removable.length > 1}
      <div class="hub-bulk-bar" data-hub-bulk>
        <label class="hub-check hub-check-all"
          ><input
            type="checkbox"
            checked={pickedRows.length === removable.length}
            indeterminate={pickedRows.length > 0 && pickedRows.length < removable.length}
            onchange={(event) => {
              const on = (event.currentTarget as HTMLInputElement).checked;
              for (const row of removable) picked[row.id] = on;
            }}
            data-hub-pick-all
          />{a('selectAll')}</label
        >
        <button
          type="button"
          class="secondary-button"
          disabled={pickedRows.length === 0 || busy}
          aria-expanded={bulkOpen}
          onclick={openBulk}
          data-hub-remove-selected>{a('removeSelected', { count: pickedRows.length })}</button
        >
      </div>
    {/if}
    {#if bulkOpen && pickedRows.length}
      <div class="hub-row-panel hub-bulk-panel" role="group" aria-label={a('bulkTitle', { count: pickedRows.length })} data-hub-bulk-panel>
        <strong>{a('bulkTitle', { count: pickedRows.length })}</strong>
        <p>{a('bulkHelp')}</p>
        <div class="hub-bulk-fields">
          <label
            >{a('lastDay')}<input type="date" bind:value={bulkEnd} max={today} required data-hub-bulk-date /></label
          >
          <label>{a('reasonOptional')}<input bind:value={bulkReason} maxlength="2000" placeholder={h('reasonDefault')} /></label>
        </div>
        <ul class="hub-bulk-list" role="status">
          {#each pickedRows as row (row.id)}
            {@const preview = bulkPreview[row.id]}
            <li data-hub-bulk-row={row.workerId}>
              <strong>{row.name}</strong>
              {#if bulkChecking || preview === undefined}
                <span>{a('checking')}</span>
              {:else if typeof preview === 'string'}
                <span class="hub-warn">{preview}</span>
              {:else if preview.blockedByRecords}
                <span class="hub-warn">{a('blocked')}</span>
              {:else if preview.cancelBeforeStart}
                <span>{a('notStarted')}</span>
              {:else if preview.resolvableLaterTime > 0}
                <span>{preview.resolvableLaterTime === 1 ? a('laterOne') : a('laterMany', { count: preview.resolvableLaterTime })}</span>
              {:else}
                <span>{a('nothingLater')}</span>
              {/if}
            </li>
          {/each}
        </ul>
        <div class="hub-inline-actions">
          <button type="button" class="secondary-button" onclick={() => (bulkOpen = false)}>{h('cancel')}</button>
          <button
            type="button"
            class="danger-button"
            disabled={busy || bulkChecking || !bulkEnd}
            onclick={removeSelected}
            data-hub-bulk-confirm>{busy ? a('working') : a('confirmEndCount', { count: pickedRows.length })}</button
          >
        </div>
      </div>
    {/if}
    {#if supplierExpenses !== null}
      {@const rule = supplierExpenses.project}
      <div class="hub-supplier-expenses" data-hub-supplier-expenses={rule.carrier ?? 'none'}>
        <p class="hub-supplier-expenses__line">
          <strong>{se('title')}: {supplierCarrierLabel(locale, rule.carrier)}</strong
          >{#if rule.carrier && rule.effectiveFrom}<small
              >{' '}· {se('since', { date: formatDate(rule.effectiveFrom) })}</small
            >{/if}
          {#if !supplierEditing}
            <button
              type="button"
              class="quiet-button"
              data-hub-supplier-expenses-edit
              onclick={() => {
                supplierChoice = rule.carrier ?? '';
                supplierFrom = today;
                supplierError = '';
                supplierEditing = true;
              }}>{se('change')}</button
            >
          {/if}
        </p>
        <small class="surface-intro"
          >{rule.carrier === 'supplier' ? se('supplierHelp') : se('jaHelp')}
          {se('clientIndependent')}</small
        >
        {#if supplierExpenses.projectNext}
          <small class="surface-intro" data-hub-supplier-expenses-next
            >{se('next', {
              date: formatDate(supplierExpenses.projectNext.effectiveFrom),
              value: supplierCarrierLabel(locale, supplierExpenses.projectNext.carrier),
            })}</small
          >
        {/if}
        {#if supplierExpenses.technicians.length === 0}
          <small class="surface-intro">{se('noTechnicians')}</small>
        {/if}
        {#if supplierEditing}
          <form class="hub-supplier-expenses__form" onsubmit={saveSupplierRule} data-hub-supplier-expenses-form>
            <fieldset class="hub-supplier-expenses__choices">
              <legend class="hub-sr-only">{se('title')}</legend>
              {#each [['ja', se('ja'), se('jaHelp')], ['supplier', se('supplier'), se('supplierHelp')], ['', se('notSet'), '']] as [value, label, help] (value)}
                <label class="hub-supplier-expenses__option"
                  ><input
                    type="radio"
                    name="supplierCarrier"
                    {value}
                    bind:group={supplierChoice}
                    data-hub-supplier-expenses-option={value || 'none'}
                  /><span><strong>{label}</strong>{#if help}<small>{help}</small>{/if}</span></label
                >
              {/each}
            </fieldset>
            <label
              >{se('appliesFrom')}<input
                type="date"
                required
                bind:value={supplierFrom}
                data-hub-supplier-expenses-from
              /></label
            >
            <small class="surface-intro">{se('appliesFromHelp')} {se('intro')}</small>
            {#if supplierError}<p class="hub-warn" role="alert">{supplierError}</p>{/if}
            <div class="hub-inline-actions">
              <button type="button" class="secondary-button" onclick={() => (supplierEditing = false)}
                >{se('cancel')}</button
              >
              <button type="submit" class="primary-button" disabled={busy} data-hub-supplier-expenses-save
                >{busy ? se('saving') : se('save')}</button
              >
            </div>
          </form>
        {/if}
      </div>
    {/if}
    <ul class="hub-team-list">
      {#each currentAssignments as row (row.id)}
        {@const rate = rateFor(row.workerId)}
        <li id={missingAssignment === row.id ? 'missing-assignment' : undefined} class="hub-team-row" data-hub-member={row.workerId}>
          <div class="hub-team-main">
            {#if removable.length > 1 && canChange(row)}
              <label class="hub-check hub-pick-row"
                ><input
                  type="checkbox"
                  bind:checked={picked[row.id]}
                  aria-label={a('select', { name: row.name })}
                  data-hub-pick-member={row.workerId}
                /><strong>{row.name}</strong></label
              >
            {:else}
              <strong>{row.name}</strong>
            {/if}
            <small
              >{roleLabel(row.role)} · {h('since')}
              {formatDate(row.startsOn)}{row.endsOn ? ' ' + h('until', { date: formatDate(row.endsOn) }) : ''}</small
            >
          </div>
          {#if ratePeople}
            <div class="hub-team-rate">
              <span class="hub-label">{h('clientRate')}</span>
              {#if row.role === 'project_manager' || row.role === 'supplier_coordinator'}
                <!-- D3: management and coordinator scopes record no billable client hours. -->
                <span class="hub-missing-text" data-hub-not-billed>{h('notBilledRole')}</span>
              {:else if rate?.customerRate !== null && rate}
                {#if canSetRates}
                  <a data-team-customer-rate={row.workerId} href={`${projectHref}?tab=settings&group=billing&billingStep=people&billingPerson=${encodeURIComponent(row.workerId)}&lang=${locale}#person-terms-${encodeURIComponent(row.workerId)}-customerHourlyRate`}>{rateMoney(rate.customerRateAmount)}/{rate.customerRateBasis === 'hourly' ? 'h' : rate.customerRateBasis}</a>
                {:else}<strong>{rateMoney(rate.customerRateAmount)}/{rate.customerRateBasis === 'hourly' ? 'h' : rate.customerRateBasis}</strong>{/if}
              {:else if canSetRates}
                <button
                  type="button"
                  class="hub-missing"
                  data-hub-set-rate={row.workerId}
                  onclick={() => openRate(row.workerId, row.startsOn)}
                  >{h('rateMissing')} · {h('rateSet')}</button
                >
              {:else}
                <span class="hub-missing-text">{h('rateMissing')}</span>
              {/if}
            </div>
          {/if}
          {#if canSetRates || row.poNumber}
            <div class="hub-team-rate" data-hub-po={row.workerId}>
              <span class="hub-label">{h('poLabel')}</span>
              {#if row.poNumber}<strong>{row.poNumber}</strong>{:else}<span class="hub-missing-text">{h('poProjectDefault')}</span>{/if}
              {#if canSetRates}
                <button
                  type="button"
                  class="quiet-button"
                  data-hub-po-edit={row.workerId}
                  aria-expanded={poFor === row.id}
                  onclick={() => {
                    poFor = poFor === row.id ? '' : row.id;
                    poValue = row.poNumber ?? '';
                  }}>{row.poNumber ? h('poChange') : h('poEdit')}</button
                >
              {/if}
            </div>
          {/if}
          {#if row.billToClient !== undefined && row.role !== 'project_manager' && row.role !== 'supplier_coordinator'}
            <div class="hub-team-rate" data-hub-bill-to-client={row.workerId}>
              <span class="hub-label">{nb('label')}</span>
              {#if row.billToClient}<span>{nb('billed')}</span>{:else}<strong data-hub-not-billed-tag
                  >{nb('notBilled')}</strong
                >{/if}
              {#if canSetRates}
                <button
                  type="button"
                  class="quiet-button"
                  aria-expanded={billFor === row.id}
                  data-hub-bill-edit={row.workerId}
                  onclick={() => openBill(row)}>{row.billToClient ? nb('turnOff') : nb('turnOn')}</button
                >
              {/if}
            </div>
          {/if}
          {#if billFor === row.id && canSetRates}
            <div class="hub-row-panel" data-hub-bill-panel={row.workerId}>
              <form class="hub-inline-form" onsubmit={(event) => saveBill(event, row)}>
                <strong>{row.billToClient ? nb('notBilled') : nb('billed')} · {row.name}</strong>
                <small class="surface-intro">{nb('help')} {nb('workerSeesSame')}</small>
                <label
                  >{nb('reason')}<input
                    name="reason"
                    maxlength="500"
                    autocomplete="off"
                    bind:value={billReason}
                    data-hub-bill-reason
                  /></label
                >
                {#if billConfirm}
                  <p class="hub-warn" role="status" data-hub-bill-confirm>
                    {#if billConfirm.entries > 0}{nb(row.billToClient ? 'confirmOff' : 'confirmOn', {
                        n: billConfirm.entries,
                        hours: hoursText(billConfirm.minutes),
                      })}{/if}
                    {#if billConfirm.drafts > 0}{nb(row.billToClient ? 'draftNote' : 'draftNoteOn')}{/if}
                  </p>
                {/if}
                <div class="hub-inline-actions">
                  <button type="button" class="secondary-button" onclick={() => (billFor = '')}>{nb('cancel')}</button>
                  <button type="submit" class="primary-button" disabled={busy} data-hub-bill-save
                    >{billConfirm ? nb('confirm') : row.billToClient ? nb('turnOff') : nb('turnOn')}</button
                  >
                </div>
              </form>
            </div>
          {/if}
          {#if extras !== null}
            {@const saved = extras[row.id]}
            <div class="hub-team-rate hub-team-extras" data-hub-extras={row.workerId}>
              <span class="hub-label">{x('extrasButton')}</span>
              <span class="hub-extras-summary"
                >{extrasSummary(locale, saved) || x('extrasNone')}{#if saved?.appliesFrom}<small
                    class="hub-extras-from"
                    data-hub-extras-from={row.workerId}
                    >{x('appliesFrom', { date: formatDate(saved.appliesFrom) })}</small
                  ><small class="hub-extras-from"
                    >{x('before', {
                      summary: extrasSummary(locale, saved.previous ?? undefined) || x('extrasNone'),
                    })}</small
                  >{/if}</span
              >
              <button
                type="button"
                class="quiet-button"
                aria-expanded={extrasFor === row.id}
                onclick={() => openExtras(row)}
                data-hub-extras-edit={row.workerId}>{x('edit')}</button
              >
            </div>
            {@const check = extrasChecks?.[row.id]}
            {#if check}
              {#if check.daysBeforeExtras > 0 && check.firstExtrasFrom}
                <p class="hub-extras-warning" role="status" data-hub-extras-before={row.workerId}>
                  {x('checkBeforeStart', {
                    count: check.daysBeforeExtras,
                    date: formatDate(check.firstExtrasFrom),
                    start: formatDate(check.startsOn),
                  })}
                </p>
              {/if}
              <details class="hub-extras-check" data-hub-extras-check={row.workerId}>
                <summary>{x('checkTitle')}</summary>
                <p class="hub-extras-from">
                  {x('checkTotals', {
                    days: check.totals.approvedDays,
                    client: check.totals.client,
                    invoiced: check.totals.clientInvoiced,
                    open: check.totals.clientNotInvoiced,
                    worker: check.totals.worker,
                    currency: check.currency,
                  })}
                  {#if check.totals.waitingDays > 0}<br />{x('checkWaitingTotals', {
                      days: check.totals.waitingDays,
                      client: check.totals.clientWaiting,
                      worker: check.totals.workerWaiting,
                      currency: check.currency,
                    })}{/if}
                </p>
                {#if check.nights?.length}
                  <ul class="hub-extras-from" data-hub-extras-nights={row.workerId}>
                    {#each check.nights as night, nightIndex (nightIndex)}
                      <li>
                        {x(night.kind === 'hotel' ? (night.nights === 1 ? 'checkNightOne' : 'checkNights') : 'checkUnits', {
                          date: formatDate(night.date),
                          item: extraItemDisplayName(locale, night.kind, night.name),
                          n: night.nights,
                        })}{#if night.client}{` · ${termsText(locale, 'colClient', { currency: check.currency })} ${night.client}`}{/if}{#if night.worker}{` · ${termsText(locale, 'colWorker', { currency: night.workerCurrency })} ${night.worker}`}{/if}{#if night.invoice}{` · ${night.invoice}`}{/if}
                      </li>
                    {/each}
                  </ul>
                {/if}
                {#if check.days.length}
                  <div class="hub-extras-check-scroll">
                    <table class="hub-extras-check-table">
                      <thead>
                        <tr>
                          <th scope="col">{x('checkDate')}</th>
                          <th scope="col">{x('checkHours')}</th>
                          <th scope="col">{x('checkStatus')}</th>
                          {#if check.columns}
                            {#each check.columns as column (column.key)}
                              <th scope="col" data-hub-extras-check-column={column.key}
                                >{extraItemDisplayName(locale, column.kind, column.name)} · {termsText(locale, 'colClient', { currency: check.currency })}</th
                              >
                              <th scope="col"
                                >{extraItemDisplayName(locale, column.kind, column.name)} · {termsText(locale, 'colWorker', {
                                  currency: check.workerCurrencies.join(' / '),
                                })}</th
                              >
                            {/each}
                          {:else}
                            <th scope="col">{x('checkClientPerDiem')}</th>
                            <th scope="col">{x('checkClientAllowance')}</th>
                            <th scope="col">{x('checkWorkerPerDiem')}</th>
                            <th scope="col">{x('checkWorkerAllowance')}</th>
                          {/if}
                          <th scope="col">{x('checkInvoice')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {#each check.days as day (day.date)}
                          <tr class:hub-extras-check-none={day.version === null}>
                            <td data-label={x('checkDate')}>{formatDate(day.date)}</td>
                            <td data-label={x('checkHours')}>{day.hours}</td>
                            <td data-label={x('checkStatus')}
                              >{x(
                                day.status === 'approved'
                                  ? 'checkApproved'
                                  : day.status === 'waiting_approval'
                                    ? 'checkWaiting'
                                    : day.status === 'sent_back'
                                      ? 'checkSentBack'
                                      : 'checkDraft',
                              )}</td
                            >
                            {#if check.columns}
                              {#each check.columns as column (column.key)}
                                {@const name = extraItemDisplayName(locale, column.kind, column.name)}
                                <td data-label={`${name} · ${termsText(locale, 'colClient', { currency: check.currency })}`}
                                  >{day.items?.[column.key]?.client || '—'}</td
                                >
                                <td data-label={`${name} · ${termsText(locale, 'colWorker', { currency: day.workerCurrency })}`}
                                  >{day.items?.[column.key]?.worker || '—'}{#if check.workerCurrencies.length > 1 && day.items?.[column.key]?.worker} {day.workerCurrency}{/if}</td
                                >
                              {/each}
                            {:else}
                              <td data-label={x('checkClientPerDiem')}>{day.clientPerDiem || '—'}</td>
                              <td data-label={x('checkClientAllowance')}
                                >{day.clientAllowance || '—'}</td
                              >
                              <td data-label={x('checkWorkerPerDiem')}>{day.workerPerDiem || '—'}</td>
                              <td data-label={x('checkWorkerAllowance')}
                                >{day.workerAllowance || '—'}</td
                              >
                            {/if}
                            <td data-label={x('checkInvoice')}>{day.invoice || '—'}</td>
                          </tr>
                        {/each}
                      </tbody>
                    </table>
                  </div>
                {:else}
                  <p class="hub-extras-from">{x('checkNoDays')}</p>
                {/if}
                <p class="hub-extras-from">{x('checkPrivacy')}</p>
              </details>
            {/if}
          {/if}
          {#if technicianRule(row.id)}
            {@const own = technicianRule(row.id)!}
            <div class="hub-team-rate" data-hub-supplier-expense-person={row.workerId}>
              <span class="hub-label">{se('title')}</span>
              <span
                >{supplierCarrierLabel(locale, own.effective.carrier)}
                <small class="hub-extras-from"
                  >{supplierSourceLabel(locale, own.effective.source)}{#if own.effective.effectiveFrom}&nbsp;· {se('since', {
                      date: formatDate(own.effective.effectiveFrom),
                    })}{/if}</small
                ></span
              >
            </div>
          {/if}
          {#if payIntervals !== null && row.role !== 'project_manager' && row.role !== 'supplier_coordinator'}
            <!-- Project managers and supplier coordinators are not paid on this project. -->
            <div class="hub-team-rate" data-hub-pay-interval={row.workerId}>
              <span class="hub-label">{ic('payIntervalLabel')}</span>
              <span>{payText(row)}</span>
              <button
                type="button"
                class="quiet-button"
                aria-expanded={payFor === row.id}
                onclick={() => {
                  payFor = payFor === row.id ? '' : row.id;
                  payChoice = payIntervals?.[row.id]?.interval ?? '';
                  payError = '';
                }}
                data-hub-pay-interval-edit={row.workerId}>{ic('change')}</button
              >
            </div>
            {#if payFor === row.id}
              <div class="hub-row-panel" data-hub-pay-interval-panel={row.workerId}>
                <form class="hub-inline-form" onsubmit={(event) => savePay(event, row)}>
                  <label
                    >{ic('payIntervalLabel')} · {row.name}<select
                      bind:value={payChoice}
                      data-hub-pay-interval-select
                    >
                      <option value=""
                        >{payIntervals?.[row.id]?.personInterval
                          ? ic('sameAsPersonWith', {
                              interval: intervalLabel(locale, payIntervals[row.id]!.personInterval),
                            })
                          : ic('sameAsPerson')}</option
                      >
                      <option value="weekly">{ic('weekly')}</option>
                      <option value="every_14_days">{ic('every_14_days')}</option>
                      <option value="semi_monthly">{ic('semi_monthly')}</option>
                      <option value="monthly">{ic('monthly')}</option>
                    </select></label
                  >
                  <small class="surface-intro">{ic('payIntervalIntro')}</small>
                  {#if payError}<p class="hub-warn" role="alert">{payError}</p>{/if}
                  <div class="hub-inline-actions">
                    <button type="button" class="secondary-button" onclick={() => (payFor = '')}
                      >{ic('cancel')}</button
                    >
                    <button
                      type="submit"
                      class="primary-button"
                      disabled={busy}
                      data-hub-pay-interval-save>{ic('save')}</button
                    >
                  </div>
                </form>
              </div>
            {/if}
          {/if}
          {#if payCurrencies?.[row.id] && row.role !== 'project_manager' && row.role !== 'supplier_coordinator'}
            <PayCurrencyRow
              {projectHref}
              assignmentId={row.id}
              workerId={row.workerId}
              name={row.name}
              {locale}
              value={payCurrencies[row.id]!}
              {describe}
              {notify}
            />
          {/if}
          {#if supplierPayers?.find((payer) => payer.workerId === row.workerId)}
            {@const payer = supplierPayers.find((item) => item.workerId === row.workerId)!}
            <div class="hub-team-rate hub-team-payer" data-hub-supplier-expense-payer={row.workerId}>
              <span class="hub-label">{se('title')}</span>
              <span
                >{payerLabel(payer.carrier, payer.supplierName)}{#if payer.since || payer.next}<small
                    class="hub-extras-from"
                    >{#if payer.since}{se('since', { date: formatDate(payer.since) })}{#if payer.previousCarrier}&nbsp;· {se(
                          'pmBefore',
                          { value: payerLabel(payer.previousCarrier, payer.supplierName) },
                        )}{/if}{/if}{#if payer.next}{payer.since ? ' · ' : ''}{se('next', {
                        date: formatDate(payer.next.from),
                        value: payerLabel(payer.next.carrier, payer.supplierName),
                      })}{/if}</small
                  >{/if}</span
              >
            </div>
          {/if}
          {#if canManage && !isOwner && isSupplierStaff(row)}
            <!-- pm-4: its own full-width line, never drawn over the role line. -->
            <small class="surface-intro hub-team-note">{h('supplierStaffByOwner')}</small>
          {:else if canChange(row)}
            <!-- Y5: a project manager does not end their own membership (the owner does). -->
            <div class="hub-row-buttons">
              <button
                type="button"
                class="quiet-button hub-end"
                data-hub-dates={row.workerId}
                aria-expanded={datesId === row.id}
                onclick={() => {
                  datesId = datesId === row.id ? '' : row.id;
                  endingId = '';
                }}>{a('changeDates')}</button
              >
              <button
                type="button"
                class="quiet-button hub-end"
                data-hub-end={row.workerId}
                aria-expanded={endingId === row.id}
                onclick={() => {
                  endingId = endingId === row.id ? '' : row.id;
                  datesId = '';
                }}>{h('endAssignment')}</button
              >
            </div>
          {/if}
          {#if poFor === row.id}
            <div class="hub-row-panel">
              <form class="hub-inline-form" onsubmit={(event) => savePo(event, row)} data-hub-po-form>
                <label
                  >{h('poFor', { name: row.name })}<input
                    name="poNumber"
                    maxlength="200"
                    autocomplete="off"
                    placeholder="1722812"
                    bind:value={poValue}
                    data-hub-po-input
                  /></label
                >
                <small class="surface-intro">{h('poHelp')}</small>
                <div class="hub-inline-actions">
                  <button type="button" class="secondary-button" onclick={() => (poFor = '')}>{h('cancel')}</button>
                  <button type="submit" class="primary-button" disabled={busy} data-hub-po-save>{h('poSave')}</button>
                </div>
              </form>
            </div>
          {/if}
          {#if extrasFor === row.id}
            <div class="hub-row-panel" data-hub-extras-panel={row.workerId}>
              <form class="hub-extras-form" onsubmit={(event) => saveExtras(event, row)}>
                <strong>{termsText(locale, 'title')} · {row.name}</strong>
                <ClientPaysWorkerGetsSheet
                  bind:values={extrasDraft}
                  {currency}
                  workerCurrency={sheets?.[row.id]?.workerCurrency ?? extrasDraft.workerCurrency ?? currency}
                  sheet={sheets?.[row.id] ?? null}
                  {locale}
                  idPrefix={row.id}
                  showEffectiveFrom
                  maxDate={row.endsOn ?? ''}
                  supplierProjectCarrier={supplierExpenses?.project.carrier ?? null}
                  clientDisabledNote={row.billToClient === false ? nb('greyed') : ''}
                />
                {#if extrasError}<p class="hub-warn" role="alert">{extrasError}</p>{/if}
                <div class="hub-inline-actions">
                  <button type="button" class="secondary-button" onclick={() => (extrasFor = '')}>{x('cancel')}</button>
                  <button type="submit" class="primary-button" disabled={busy} data-hub-extras-save
                    >{busy ? x('saving') : x('save')}</button
                  >
                </div>
              </form>
            </div>
          {/if}
          {#if rateFormFor === row.workerId}
            <div class="hub-row-panel">
              {@render rateForm(h('rateForPerson', { name: row.name, currency }))}
            </div>
          {/if}
          {#if endingId === row.id}
            <AssignmentEndPanel
              assignment={row}
              name={row.name}
              title={h('endAssignmentTitle', { name: row.name })}
              {locale}
              {today}
              defaultReason={h('reasonDefault')}
              allowDelete
              {describe}
              onDone={finished}
              onCancel={() => (endingId = '')}
            />
          {/if}
          {#if datesId === row.id}
            <AssignmentDatesPanel
              assignment={row}
              name={row.name}
              {locale}
              formatDate={(value) => formatDate(value)}
              {describe}
              onDone={finished}
              onCancel={() => (datesId = '')}
            />
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if pastAssignments.length}
    <details class="hub-past-team" open={pastAssignments.some(row => row.id === missingAssignment)} data-hub-past-team>
      <summary>{h('pastTeam', { count: pastAssignments.length })}</summary>
      <ul class="hub-team-list">
        {#each pastAssignments as row (row.id)}
          <li id={missingAssignment === row.id ? 'missing-assignment' : undefined} class="hub-team-row hub-team-row-past" data-hub-past-member={row.workerId}>
            <div class="hub-team-main">
              <strong>{row.name}</strong>
              <small
                >{roleLabel(row.role)} · {formatDate(row.startsOn)} – {h('endedOn', {
                  date: formatDate(row.endsOn),
                })}</small
              >
            </div>
            {#if canChange(row)}
              <button
                type="button"
                class="quiet-button hub-end"
                data-hub-reopen={row.workerId}
                aria-expanded={datesId === row.id}
                onclick={() => (datesId = datesId === row.id ? '' : row.id)}>{a('reopen')}</button
              >
            {/if}
            {#if datesId === row.id}
              <AssignmentDatesPanel
                assignment={row}
                name={row.name}
                {locale}
                formatDate={(value) => formatDate(value)}
                {describe}
                onDone={finished}
                onCancel={() => (datesId = '')}
              />
            {/if}
          </li>
        {/each}
      </ul>
    </details>
  {/if}

  {#if canSetRates && ratePeople && anyRate}
    <p class="surface-intro">{h('rateInherited')}</p>
  {/if}
  <p class="hub-links">
    {#if canSetRates}
      <a href={`${projectHref}?tab=settings&group=billing#project-person-conditions`}>{h('allRates')} →</a>
    {/if}
    {#if isOwner}
      <!-- Crew hours is an owner screen (a project manager gets 403 there, Y5). -->
      <a href={`${base}/app/crew?project=${encodeURIComponent(projectId)}`}>{h('crewHours')} →</a>
    {/if}
    {#if canManage}
      <a
        href={`${base}/app/projects?action=update-assignment&project=${encodeURIComponent(projectId)}#project-assignment-list`}
        >{h('advancedAssignments')} →</a
      >
    {/if}
  </p>
</section>

<style>
  .hub-team {
    min-width: 0;
    padding: clamp(1rem, 2vw, 1.4rem);
    border: 1px solid var(--project-line, #e4e4e2);
    background: var(--project-surface, #fff);
  }
  .hub-team .surface-heading {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-start;
    gap: 0.75rem;
    margin-bottom: 1rem;
  }
  .hub-team h2 {
    margin: 0 0 0.25rem;
    font-size: 1.15rem;
  }
  .surface-intro {
    margin: 0;
    color: var(--project-muted, #77756d);
  }
  .empty-state {
    color: var(--project-muted, #77756d);
  }
  .hub-team-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0;
  }
  .hub-team-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) repeat(4, auto);
    gap: 0.5rem 1rem;
    align-items: center;
    padding: 0.75rem 0;
    border-top: 1px solid var(--project-line, #e4e4e2);
  }
  .hub-team-main {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
  }
  .hub-team-main small,
  .hub-label {
    color: var(--project-muted, #77756d);
    font-size: 0.85rem;
  }
  .hub-team-rate {
    display: grid;
    justify-items: end;
    gap: 0.1rem;
  }
  .hub-missing {
    min-height: var(--ja-target-min, 2.75rem);
    border: 1px solid #d97706;
    background: #fff7ed;
    color: #9a3412;
    border-radius: 0.5rem;
    padding: 0.25rem 0.75rem;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .hub-missing-text {
    color: #9a3412;
    font-weight: 600;
  }
  .hub-end {
    min-height: var(--ja-target-min, 2.75rem);
  }
  .hub-row-panel {
    grid-column: 1 / -1;
    display: grid;
    gap: 0.5rem;
    padding: 0.75rem;
    border-radius: 0.5rem;
    background: var(--project-soft, #f8f8f7);
  }
  .hub-row-panel p {
    margin: 0;
  }
  .hub-add-people,
  .hub-rate-banner {
    display: grid;
    gap: 0.75rem;
    padding: 1rem;
    margin-bottom: 1rem;
    border: 1px solid var(--project-line, #e4e4e2);
    border-radius: 0.75rem;
    background: var(--project-soft, #f8f8f7);
  }
  .hub-rate-banner {
    border-color: #fdba74;
    background: #fff7ed;
  }
  .hub-rate-banner p,
  .hub-add-people h3 {
    margin: 0;
  }
  .hub-people-pick {
    display: grid;
    /* other-1: wide enough for a name and an e-mail; long e-mails wrap. */
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 16.25rem), 1fr));
    gap: 0.25rem 0.75rem;
    max-height: 16rem;
    overflow: auto;
  }
  .hub-pick,
  .hub-radio {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: var(--ja-target-min, 2.75rem);
    cursor: pointer;
  }
  .hub-pick > span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .hub-pick-note {
    display: block;
    color: var(--muted, #5f6368);
    font-weight: 400;
  }
  .hub-pick-note--warn {
    color: var(--danger, #b3261e);
    font-weight: 600;
  }
  .hub-pick input,
  .hub-radio input {
    width: 1.2rem;
    height: 1.2rem;
  }
  .hub-add-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    gap: 0.75rem;
    align-items: start;
  }
  .hub-add-fields fieldset {
    border: 0;
    margin: 0;
    padding: 0;
  }
  .hub-add-fields legend {
    font-weight: 600;
    margin-bottom: 0.25rem;
  }
  .hub-inline-form {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    gap: 0.75rem;
    align-items: end;
  }
  .hub-inline-form label,
  .hub-add-fields > label,
  .hub-search,
  .hub-row-panel label {
    display: grid;
    gap: 0.3rem;
    font-weight: 600;
  }
  .hub-inline-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: flex-end;
  }
  .hub-needs-terms {
    grid-column: 1 / -1;
    padding: 0.75rem;
    border: 1px solid #fdba74;
    border-radius: 0.5rem;
    background: #fff7ed;
    color: #7c2d12;
  }
  .hub-needs-terms p {
    margin: 0.25rem 0 0;
  }
  .hub-add-fields > label small {
    font-weight: 400;
  }
  .hub-past-team {
    margin-top: 1rem;
  }
  .hub-past-team summary {
    cursor: pointer;
    min-height: var(--ja-target-min, 2.75rem);
    display: flex;
    align-items: center;
    font-weight: 600;
    color: var(--project-muted, #77756d);
  }
  .hub-team-payer {
    grid-column: 1 / -1;
    justify-items: start;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .hub-team-payer small {
    display: block;
  }
  .hub-team-note {
    grid-column: 1 / -1;
    display: block;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .hub-team-row-past {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .hub-row-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    justify-content: flex-end;
  }
  .hub-bulk-bar {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
  }
  .hub-check-all,
  .hub-pick-row {
    align-items: center;
    margin: 0;
    min-height: var(--ja-target-min, 2.75rem);
    cursor: pointer;
  }
  .hub-check-all input,
  .hub-pick-row input {
    width: 1.2rem;
    height: 1.2rem;
  }
  .hub-bulk-panel {
    margin-bottom: 0.75rem;
  }
  .hub-bulk-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    gap: 0.75rem;
  }
  .hub-bulk-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.4rem;
  }
  .hub-bulk-list li {
    display: grid;
    gap: 0.1rem;
  }
  .hub-warn {
    color: #b42318;
    font-weight: 600;
  }
  .hub-errors {
    margin: 0;
    color: #b42318;
  }
  .hub-links {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.25rem;
    margin: 1rem 0 0;
  }
  .hub-pick-email {
    display: block;
    color: var(--ja-muted, #667085);
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }
  .hub-check {
    display: flex;
    gap: 0.5rem;
    align-items: flex-start;
    margin: 0.5rem 0;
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
  :focus-visible {
    outline: 3px solid var(--ja-focus, #2563eb);
    outline-offset: 2px;
  }
  .hub-sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .hub-supplier-expenses {
    display: grid;
    gap: 0.35rem;
    margin: 0 0 0.75rem;
    padding: 0.75rem;
    border: 1px solid var(--project-line, #e4e4e2);
    border-radius: 0.5rem;
    min-width: 0;
  }
  .hub-supplier-expenses__line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.5rem;
    margin: 0;
  }
  .hub-supplier-expenses__form {
    display: grid;
    gap: 0.6rem;
    max-width: 40rem;
    min-width: 0;
  }
  .hub-supplier-expenses__form label:not(.hub-supplier-expenses__option) {
    display: grid;
    gap: 0.25rem;
    max-width: 16rem;
  }
  .hub-supplier-expenses__form input[type='date'] {
    min-height: var(--ja-target-min, 2.75rem);
  }
  .hub-supplier-expenses__choices {
    display: grid;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  .hub-supplier-expenses__option {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
    min-height: 2.75rem;
    padding: 0.6rem 0.75rem;
    border: 1px solid var(--project-line, #e4e4e2);
    border-radius: 0.6rem;
    cursor: pointer;
  }
  .hub-supplier-expenses__option input {
    flex: none;
    width: 1.15rem;
    height: 1.15rem;
    margin-top: 0.15rem;
  }
  .hub-supplier-expenses__option span {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
  }
  .hub-supplier-expenses__option small {
    color: var(--project-muted, #77756d);
  }
  .hub-extras-form {
    display: grid;
    gap: 0.75rem;
    max-width: 48rem;
    min-width: 0;
  }
  .hub-extras-summary {
    max-width: 16rem;
    text-align: end;
    font-size: 0.9rem;
  }
  .hub-extras-from {
    display: block;
    color: var(--project-muted, #77756d);
  }
  /* Per diem check (owner request 2026-12-04). */
  .hub-extras-warning {
    margin: 0.25rem 0;
    padding: 0.5rem 0.75rem;
    border-left: 3px solid var(--project-warning, #b45309);
    background: var(--project-warning-surface, #fff7ed);
  }
  .hub-extras-check > summary {
    cursor: pointer;
    min-height: 2.75rem;
    display: flex;
    align-items: center;
  }
  .hub-extras-check-scroll {
    overflow-x: auto;
  }
  .hub-extras-check-table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  .hub-extras-check-table th,
  .hub-extras-check-table td {
    padding: 0.35rem 0.5rem;
    border-bottom: 1px solid var(--project-line, #e4e4e2);
    text-align: left;
    white-space: nowrap;
  }
  .hub-extras-check-none td {
    color: var(--project-muted, #77756d);
  }
  @media (max-width: 640px) {
    .hub-extras-check-table thead {
      display: none;
    }
    .hub-extras-check-table tr {
      display: block;
      padding: 0.5rem 0;
      border-bottom: 1px solid var(--project-line, #e4e4e2);
    }
    .hub-extras-check-table td {
      display: flex;
      justify-content: space-between;
      border: 0;
      white-space: normal;
    }
    .hub-extras-check-table td::before {
      content: attr(data-label);
      color: var(--project-muted, #77756d);
      margin-right: 1rem;
    }
  }
  .hub-extras {
    border: 1px solid var(--project-line, #e4e4e2);
    border-radius: 0.5rem;
    padding: 0.5rem 0.75rem;
    background: var(--project-surface, #fff);
  }
  .hub-extras > summary {
    min-height: var(--ja-target-min, 2.75rem);
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.25rem;
    cursor: pointer;
    font-weight: 600;
  }
  .hub-extras > summary small {
    font-weight: 400;
    color: var(--project-muted, #77756d);
  }
  @media (max-width: 640px) {
    .hub-team-row {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .hub-extras-summary {
      text-align: start;
      max-width: none;
    }
    .hub-team-extras {
      grid-column: 1 / -1;
    }
    .hub-team-rate {
      justify-items: start;
    }
    .hub-end,
    .hub-row-buttons {
      grid-column: 1 / -1;
      justify-self: start;
      justify-content: flex-start;
    }
  }
</style>
