import {
  assignmentExtrasCheck,
  AssignmentExtrasRepository,
  CommercialTerms,
  extraItemKey,
  legacyExtraItems,
  ProjectExtraDefaultsRepository,
  projectExtraDefaultsForPerson,
  workerExtraCharges,
  payCurrencyFor,
  EXTRA_COUNTED,
  EXTRA_ITEM_KINDS,
  type AssignmentExtras,
  type AssignmentExtrasInput,
  type ExtraCounted,
  type ExtraItem,
  type ExtraItemInput,
  type ExtraItemKind,
  type ExtrasExpenseChoice,
  type ExtrasSupplierExpenseChoice,
  type OvertimeExtra,
} from '@ja/database';
import { formatMinorPlain, parseMajorToMinor } from '@ja/money';
import type { openPortalRepository } from './portal-repository';

type Context = ReturnType<typeof openPortalRepository>;

/** One named Extras item as typed (plan 02 section 2.3): decimal amounts, '' = empty. */
export type ExtraItemFormValues = {
  kind: ExtraItemKind;
  /** Own name, only for 'other'. */
  name: string;
  counted: ExtraCounted;
  /** Client pays per unit (project currency). */
  client: string;
  /** Worker gets per unit (pay currency). */
  worker: string;
  invoiceText: string;
  /** Worker claim categories this item replaces. */
  replaces: string[];
};

/** Form values of the "Extras" block, as typed (decimal amounts, ×1.5 multipliers). */
export type ExtrasFormValues = {
  version: number;
  /** Named items (the per diem / allowance fields below mirror Per diem and Safety allowance). */
  items: ExtraItemFormValues[];
  /** Currency of the worker amounts (the person's pay currency). */
  workerCurrency: string;
  perDiemClient: string;
  perDiemWorker: string;
  allowanceBasis: '' | 'day' | 'month';
  allowanceClient: string;
  allowanceWorker: string;
  overtimeClientMethod: '' | 'multiplier' | 'rate';
  overtimeClient: string;
  overtimeWorkerMethod: '' | 'multiplier' | 'rate';
  overtimeWorker: string;
  /** '' = the project's expense rules apply. */
  expenses: '' | ExtrasExpenseChoice;
  /** D4: who pays an external technician's expenses ('' = not a supplier's technician). */
  supplierExpenses: '' | ExtrasSupplierExpenseChoice;
  /** Typed: first day the new values apply ('' = today). */
  effectiveFrom: string;
  /** Saved: first day the shown values apply ('' = from the start of the assignment). */
  appliesFrom: string;
  /** Saved: the values in force before `appliesFrom` (null: none or no date). */
  previous: ExtrasFormValues | null;
};

export type ExtrasFieldError = { field: keyof ExtrasFormValues; message: string };

/** Saved items → typed values (0 / empty read as ''). */
export function extraItemsFormValues(
  items: readonly Omit<ExtraItem, 'id' | 'position'>[],
  currency: string,
  workerCurrency: string,
): ExtraItemFormValues[] {
  return items.map((item) => ({
    kind: item.kind,
    name: item.name ?? '',
    counted: item.counted,
    client: item.clientUnitMinor === null ? '' : formatMinorPlain(item.clientUnitMinor, currency),
    worker:
      item.workerUnitMinor === null ? '' : formatMinorPlain(item.workerUnitMinor, workerCurrency),
    invoiceText: item.invoiceText ?? '',
    replaces: [...item.replacesCategories],
  }));
}

/**
 * Typed items (JSON posted by the sheet) → repository items. "0" and "" are empty; an item
 * with both amounts empty is not saved.
 */
export function parseExtraItems(
  json: string,
  currency: string,
  workerCurrency: string,
): { ok: true; items: ExtraItemInput[] } | { ok: false; message: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, message: 'Reload the page and try again.' };
  }
  if (!Array.isArray(raw) || raw.length > 20)
    return { ok: false, message: 'Up to 20 extras per person.' };
  const items: ExtraItemInput[] = [];
  const seen = new Set<string>();
  for (const entry of raw as Array<Partial<ExtraItemFormValues>>) {
    const kind = String(entry?.kind ?? '') as ExtraItemKind;
    if (!EXTRA_ITEM_KINDS.includes(kind)) return { ok: false, message: 'Choose what this extra is.' };
    const counted = String(entry?.counted || 'day') as ExtraCounted;
    if (!EXTRA_COUNTED.includes(counted))
      return { ok: false, message: 'Choose how this extra is counted.' };
    const amount = (text: unknown, money: string): string | null | false => {
      const typed = String(text ?? '').trim();
      if (!typed) return null;
      const parsed = parseMajorToMinor(typed, money, { maxWholeDigits: 9 });
      if (parsed === null) return false;
      return parsed > 0n ? parsed.toString() : null;
    };
    const client = amount(entry?.client, currency);
    const worker = amount(entry?.worker, workerCurrency);
    if (client === false || worker === false)
      return { ok: false, message: 'Enter an amount such as 50 or 50.00.' };
    const name = String(entry?.name ?? '').trim();
    if (client === null && worker === null) continue;
    if (kind === 'other' && !name) return { ok: false, message: 'Give this extra a name.' };
    const key = extraItemKey({ kind, name });
    if (seen.has(key)) return { ok: false, message: 'The same extra is on this list twice.' };
    seen.add(key);
    items.push({
      kind,
      name: kind === 'other' ? name : null,
      counted,
      clientUnitMinor: client,
      workerUnitMinor: worker,
      invoiceText: String(entry?.invoiceText ?? '').trim() || null,
      replacesCategories: Array.isArray(entry?.replaces) ? entry.replaces.map(String) : [],
    });
  }
  return { ok: true, items };
}

const EXPENSES = new Set(['none', 'worker', 'client', 'both']);
const SUPPLIER_EXPENSES = new Set(['project', 'ja', 'supplier']);

/** "1.5" / "1,5" / "x1.5" → 15000 basis points (up to 4 decimals). */
export function parseMultiplierBps(text: string): string | null {
  const match = /^[x×]?\s*(\d{1,2})(?:[.,](\d{1,4}))?$/iu.exec(text.trim());
  if (!match) return null;
  return (BigInt(match[1]!) * 10_000n + BigInt((match[2] ?? '').padEnd(4, '0'))).toString();
}

function multiplierText(bps: string): string {
  const value = BigInt(bps);
  const whole = value / 10_000n;
  const fraction = (value % 10_000n).toString().padStart(4, '0').replace(/0+$/u, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/** Saved extras → form values (amounts in the project currency, decimal text). */
export function extrasFormValues(
  extras: AssignmentExtras | null,
  expenses: ExtrasExpenseChoice | null,
  currency: string,
  previous: AssignmentExtras | null = null,
  supplierExpenses: ExtrasSupplierExpenseChoice | null = null,
  workerCurrency: string = extras?.workerCurrency ?? currency,
): ExtrasFormValues {
  const money = (value: string | null) => (value === null ? '' : formatMinorPlain(value, currency));
  const overtime = (value: OvertimeExtra | null) =>
    value === null
      ? ''
      : value.method === 'multiplier'
        ? multiplierText(value.value)
        : money(value.value);
  const items =
    extras?.items ??
    (extras
      ? legacyExtraItems({
          perDiemClientMinor: extras.perDiemClientMinor,
          perDiemWorkerMinor: extras.perDiemWorkerMinor,
          allowanceBasis: extras.allowanceBasis,
          allowanceClientMinor: extras.allowanceClientMinor,
          allowanceWorkerMinor: extras.allowanceWorkerMinor,
        })
      : []);
  return {
    version: extras?.version ?? 0,
    items: extraItemsFormValues(items, currency, workerCurrency),
    workerCurrency,
    perDiemClient: money(extras?.perDiemClientMinor ?? null),
    perDiemWorker: money(extras?.perDiemWorkerMinor ?? null),
    allowanceBasis: extras?.allowanceBasis ?? '',
    allowanceClient: money(extras?.allowanceClientMinor ?? null),
    allowanceWorker: money(extras?.allowanceWorkerMinor ?? null),
    overtimeClientMethod: extras?.overtimeClient?.method ?? '',
    overtimeClient: overtime(extras?.overtimeClient ?? null),
    overtimeWorkerMethod: extras?.overtimeWorker?.method ?? '',
    overtimeWorker: overtime(extras?.overtimeWorker ?? null),
    expenses: expenses ?? '',
    supplierExpenses: supplierExpenses ?? '',
    effectiveFrom: '',
    appliesFrom: extras?.effectiveFrom ?? '',
    previous:
      extras?.effectiveFrom && previous
        ? {
            ...extrasFormValues(previous, null, currency, null, null, workerCurrency),
            version: previous.version,
          }
        : null,
  };
}

/** Typed form → repository input. Empty fields mean "not used". */
export function parseExtrasForm(
  values: Record<string, string>,
  currency: string,
  workerCurrency: string = currency,
):
  | { ok: true; input: Omit<AssignmentExtrasInput, 'projectMemberId'> }
  | { ok: false; error: ExtrasFieldError } {
  const fail = (field: keyof ExtrasFormValues, message: string) => ({
    ok: false as const,
    error: { field, message },
  });
  const money = (field: keyof ExtrasFormValues): string | null | false => {
    const text = (values[field] ?? '').trim();
    if (!text) return null;
    const parsed = parseMajorToMinor(text, currency, { maxWholeDigits: 9 });
    return parsed === null ? false : parsed.toString();
  };
  const fields = ['perDiemClient', 'perDiemWorker', 'allowanceClient', 'allowanceWorker'] as const;
  const amounts: Record<string, string | null> = {};
  for (const field of fields) {
    const parsed = money(field);
    if (parsed === false) return fail(field, 'Enter an amount such as 50 or 50.00.');
    amounts[field] = parsed;
  }
  const basis = (values.allowanceBasis ?? '').trim();
  if (basis && basis !== 'day' && basis !== 'month')
    return fail('allowanceBasis', 'Choose per day or per month.');
  if ((amounts.allowanceClient !== null || amounts.allowanceWorker !== null) && !basis)
    return fail('allowanceBasis', 'Choose per day or per month.');
  const overtime = (side: 'Client' | 'Worker'): OvertimeExtra | null | ExtrasFieldError => {
    const methodField = `overtime${side}Method` as const;
    const valueField = `overtime${side}` as const;
    const method = (values[methodField] ?? '').trim();
    const text = (values[valueField] ?? '').trim();
    if (!method || !text) return null;
    if (method === 'multiplier') {
      const bps = parseMultiplierBps(text);
      if (bps === null || BigInt(bps) < 10_000n || BigInt(bps) > 100_000n)
        return { field: valueField, message: 'Enter a multiplier between 1 and 10, such as 1.5.' };
      return { method: 'multiplier', value: bps };
    }
    if (method === 'rate') {
      const parsed = parseMajorToMinor(text, currency, { maxWholeDigits: 9 });
      if (parsed === null)
        return { field: valueField, message: 'Enter an hourly rate such as 90 or 90.00.' };
      return { method: 'rate', value: parsed.toString() };
    }
    return { field: methodField, message: 'Choose a rate or a multiplier.' };
  };
  const overtimeClient = overtime('Client');
  if (overtimeClient && 'field' in overtimeClient) return { ok: false, error: overtimeClient };
  const overtimeWorker = overtime('Worker');
  if (overtimeWorker && 'field' in overtimeWorker) return { ok: false, error: overtimeWorker };
  const expenses = (values.expenses ?? '').trim();
  if (expenses && !EXPENSES.has(expenses))
    return fail('expenses', 'Choose how expenses are handled.');
  const supplierExpenses = (values.supplierExpenses ?? '').trim();
  if (supplierExpenses && !SUPPLIER_EXPENSES.has(supplierExpenses))
    return fail('supplierExpenses', 'Choose who pays this technician’s expenses.');
  const effectiveFrom = (values.effectiveFrom ?? '').trim();
  if (effectiveFrom && !/^\d{4}-\d{2}-\d{2}$/u.test(effectiveFrom))
    return fail('effectiveFrom', 'Choose the date the new values start.');
  const version = Number(values.version ?? '0');
  if (!Number.isSafeInteger(version) || version < 0)
    return fail('version', 'Reload the page and try again.');
  // The "Client pays / Worker gets" sheet posts the named items; older forms post the slots.
  if (typeof values.items === 'string' && values.items.trim()) {
    const items = parseExtraItems(values.items, currency, workerCurrency);
    if (!items.ok) return fail('items', items.message);
    return {
      ok: true,
      input: {
        expectedVersion: version,
        items: items.items,
        overtimeClient: overtimeClient as OvertimeExtra | null,
        overtimeWorker: overtimeWorker as OvertimeExtra | null,
        ...(expenses ? { expenses: expenses as ExtrasExpenseChoice } : {}),
        ...(supplierExpenses
          ? { supplierExpenses: supplierExpenses as ExtrasSupplierExpenseChoice }
          : {}),
        ...(effectiveFrom ? { effectiveFrom } : {}),
      },
    };
  }
  return {
    ok: true,
    input: {
      expectedVersion: version,
      perDiemClientMinor: amounts.perDiemClient,
      perDiemWorkerMinor: amounts.perDiemWorker,
      allowanceBasis:
        amounts.allowanceClient !== null || amounts.allowanceWorker !== null
          ? (basis as 'day' | 'month')
          : null,
      allowanceClientMinor: amounts.allowanceClient,
      allowanceWorkerMinor: amounts.allowanceWorker,
      overtimeClient: overtimeClient as OvertimeExtra | null,
      overtimeWorker: overtimeWorker as OvertimeExtra | null,
      ...(expenses ? { expenses: expenses as ExtrasExpenseChoice } : {}),
      ...(supplierExpenses
        ? { supplierExpenses: supplierExpenses as ExtrasSupplierExpenseChoice }
        : {}),
      ...(effectiveFrom ? { effectiveFrom } : {}),
    },
  };
}

/** Owner/Finance: the extras of every assignment of a project, as form values. */
export function projectExtrasValues(
  context: Context,
  projectId: string,
  currency: string,
): Record<string, ExtrasFormValues> {
  const rows = new AssignmentExtrasRepository(context.sqlite).listForProject(
    context.principal,
    projectId,
  );
  return Object.fromEntries(
    rows.map((row) => {
      const workerCurrency = payCurrencyOf(context, row.projectMemberId, currency);
      const values = extrasFormValues(
        row.extras,
        row.expenses,
        currency,
        row.previous,
        row.supplierExpenses,
        row.extras?.workerCurrency ?? workerCurrency,
      );
      return [row.projectMemberId, values];
    }),
  );
}

/** Pay currency of one assignment (payCurrencyFor: pay_currency, else the project currency). */
function payCurrencyOf(context: Context, projectMemberId: string, currency: string): string {
  try {
    return payCurrencyFor(context.sqlite, projectMemberId);
  } catch {
    return currency;
  }
}

/** What the worker reads today for one of his items (from the same worker extras as My Pay). */
export type WorkerExtraPreview = {
  counted: ExtraCounted;
  units: number;
  /** Unit price in minor units, when every counted unit has the same price. */
  unitMinor: string | null;
  unit: string;
  total: string;
  /** Exact total in minor units of `currency`, formatted per page language on screen. */
  totalMinor: string;
  currency: string;
};

/** Read-only context of the sheet for one person: hours of both sides and the worker preview. */
export type ClientWorkerSheetContext = {
  workerCurrency: string;
  hours: {
    clientRate: string;
    clientSource: string;
    workerPay: string;
    workerSource: string;
  };
  approvedDays: number;
  approvedMonths: number;
  /** By item key: the worker's real line so far (only items with a worker amount). */
  workerLines: Record<string, WorkerExtraPreview>;
};

/**
 * Owner/Finance: per assignment, the hours terms (client rate / worker pay, with their level)
 * and what the worker sees of his extras, built by workerExtraCharges, the function that
 * builds his My Pay rows, so the preview cannot drift from what he reads.
 */
export function projectSheetContexts(
  context: Context,
  projectId: string,
  currency: string,
): Record<string, ClientWorkerSheetContext> | null {
  if (context.principal.role !== 'owner_admin' && context.principal.role !== 'finance_admin')
    return null;
  const members = context.sqlite
    .prepare(
      `SELECT id,user_id,starts_on,ends_on FROM project_member WHERE project_id=? ORDER BY starts_on,id`,
    )
    .all(projectId) as Array<{ id: string; user_id: string; starts_on: string; ends_on: string | null }>;
  const terms = new CommercialTerms(context.sqlite);
  const today = new Date().toISOString().slice(0, 10);
  const out: Record<string, ClientWorkerSheetContext> = {};
  for (const member of members) {
    const workerCurrency = payCurrencyOf(context, member.id, currency);
    const on =
      member.starts_on > today
        ? member.starts_on
        : member.ends_on && member.ends_on < today
          ? member.ends_on
          : today;
    let hours = { clientRate: '', clientSource: 'default', workerPay: '', workerSource: 'default' };
    try {
      const resolved = terms.resolve(projectId, member.user_id, on);
      hours = {
        clientRate: resolved.client.hourly.value
          ? formatMinorPlain(resolved.client.hourly.value.rateMinor, resolved.client.currency)
          : '',
        clientSource: resolved.client.hourly.source,
        workerPay: resolved.worker.hourly.value
          ? formatMinorPlain(resolved.worker.hourly.value.rateMinor, resolved.worker.currency)
          : '',
        workerSource: resolved.worker.hourly.source,
      };
    } catch {
      // A read-only hint; the sheet still opens.
    }
    const days = (
      context.sqlite
        .prepare(
          `SELECT DISTINCT work_date day FROM time_entry WHERE project_id=? AND worker_id=?
              AND approval_state IN ('approved','locked') AND minutes>0
              AND work_date>=? AND (? IS NULL OR work_date<=?) ORDER BY work_date`,
        )
        .all(projectId, member.user_id, member.starts_on, member.ends_on, member.ends_on) as Array<{
        day: string;
      }>
    ).map((row) => row.day);
    const workerLines: Record<string, WorkerExtraPreview> = {};
    const sums = new Map<string, { units: number; amount: bigint; rate: bigint | null }>();
    for (const charge of days.length
      ? workerExtraCharges(context.sqlite, { projectId, workerId: member.user_id, days })
      : []) {
      if (charge.projectMemberId !== member.id) continue;
      const sum = sums.get(charge.itemKey);
      const next = {
        units: (sum?.units ?? 0) + charge.units.length,
        amount: (sum?.amount ?? 0n) + charge.amountMinor,
        rate: !sum || sum.rate === charge.rateMinor ? charge.rateMinor : null,
      };
      sums.set(charge.itemKey, next);
      workerLines[charge.itemKey] = {
        counted: charge.basis,
        units: next.units,
        unitMinor: next.rate === null ? null : next.rate.toString(),
        unit:
          next.rate === null ? '' : `${formatMinorPlain(next.rate, charge.currency)} ${charge.currency}`,
        total: `${formatMinorPlain(next.amount, charge.currency)} ${charge.currency}`,
        totalMinor: next.amount.toString(),
        currency: charge.currency,
      };
    }
    out[member.id] = {
      workerCurrency,
      hours,
      approvedDays: days.length,
      approvedMonths: new Set(days.map((day) => day.slice(0, 7))).size,
      workerLines,
    };
  }
  return out;
}

/** Project Settings > Defaults for new people: the Extras items as typed values. */
export function projectExtraDefaultsValues(
  context: Context,
  projectId: string,
  currency: string,
): { version: number; items: ExtraItemFormValues[] } | null {
  if (context.principal.role !== 'owner_admin' && context.principal.role !== 'finance_admin')
    return null;
  const defaults = new ProjectExtraDefaultsRepository(context.sqlite).get(context.principal, projectId);
  return {
    version: defaults?.version ?? 0,
    items: extraItemsFormValues(defaults?.items ?? [], currency, currency),
  };
}

/** The defaults as the starting items of a person added now (paid in the project currency). */
export function newPersonExtraItems(
  context: Context,
  projectId: string,
  currency: string,
): ExtraItemFormValues[] {
  if (context.principal.role !== 'owner_admin' && context.principal.role !== 'finance_admin')
    return [];
  const defaults = new ProjectExtraDefaultsRepository(context.sqlite).get(context.principal, projectId);
  const items = projectExtraDefaultsForPerson(defaults, currency).map((item, index) => ({
    id: `default:${index}`,
    position: index + 1,
    kind: item.kind,
    name: item.name ?? null,
    counted: item.counted ?? 'day',
    clientUnitMinor: item.clientUnitMinor ?? null,
    workerUnitMinor: item.workerUnitMinor ?? null,
    invoiceText: item.invoiceText ?? null,
    replacesCategories: item.replacesCategories ?? [],
  }));
  return extraItemsFormValues(items, currency, currency);
}

/** Save Project Settings > Defaults for new people (Extras items). */
export function saveProjectExtraDefaults(
  context: Context,
  projectId: string,
  values: Record<string, string>,
):
  | { ok: true; values: { version: number; items: ExtraItemFormValues[] } }
  | { ok: false; message: string } {
  const project = context.sqlite
    .prepare('SELECT currency FROM project WHERE id=?')
    .get(projectId) as { currency: string } | undefined;
  if (!project) return { ok: false, message: 'Project not found.' };
  const version = Number(values.version ?? '0');
  if (!Number.isSafeInteger(version) || version < 0)
    return { ok: false, message: 'Reload the page and try again.' };
  const items = parseExtraItems(values.items ?? '[]', project.currency, project.currency);
  if (!items.ok) return items;
  const saved = new ProjectExtraDefaultsRepository(context.sqlite).set(context.principal, {
    projectId,
    expectedVersion: version,
    items: items.items,
  });
  return {
    ok: true,
    values: {
      version: saved?.version ?? 0,
      items: extraItemsFormValues(saved?.items ?? [], project.currency, project.currency),
    },
  };
}

/** One day of the per diem check, amounts already formatted in the extras currency. */
export type ExtrasCheckDayView = {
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
  /** By item key: both sides of that item on this day ('' = nothing). */
  items: Record<string, { client: string; worker: string; invoice: string }>;
};

export type ExtrasCheckView = {
  workerCurrencies: string[];
  currency: string;
  startsOn: string;
  firstExtrasFrom: string | null;
  daysBeforeExtras: number;
  /** One column pair (client / worker) per item seen on any day. */
  columns: Array<{ key: string; kind: ExtraItemKind; name: string | null; counted: 'day' | 'month' }>;
  days: ExtrasCheckDayView[];
  /**
   * Nights of an item counted by quantity (the hotel), one row per approved expense: both
   * units already formatted (client in the extras currency, worker in the expense currency).
   */
  nights?: Array<{
    date: string;
    kind: ExtraItemKind;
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
};

/**
 * Owner request 2026-12-04: the per diem / allowance calculation per person and day, both
 * sides, so the owner can check it. Owner and Finance only (client amounts inside).
 */
export function projectExtrasChecks(
  context: Pick<Context, 'principal' | 'sqlite'>,
  projectId: string,
): Record<string, ExtrasCheckView> | null {
  if (context.principal.role !== 'owner_admin' && context.principal.role !== 'finance_admin')
    return null;
  const members = context.sqlite
    .prepare(
      `SELECT DISTINCT pm.id FROM assignment_extra x
         JOIN project_member pm ON pm.id=x.project_member_id WHERE pm.project_id=?`,
    )
    .all(projectId) as Array<{ id: string }>;
  const views: Record<string, ExtrasCheckView> = {};
  for (const { id } of members) {
    const check = assignmentExtrasCheck(context.sqlite, id);
    const currency = check.currency ?? '';
    const payCurrency = check.workerCurrency ?? currency;
    const workerCurrencies = [
      ...new Set(check.days.flatMap((day) => (day.workerCurrency ? [day.workerCurrency] : []))),
    ];
    if (!workerCurrencies.length) workerCurrencies.push(payCurrency);
    const workerTotal = (amounts: Record<string, string>) =>
      Object.entries(amounts)
        .map(([code, minor]) => `${formatMinorPlain(minor, code)} ${code}`)
        .join(' + ') || `0 ${payCurrency}`.trim();
    const money = (minor: string | null) =>
      minor === null || minor === '0' || !currency ? '' : formatMinorPlain(minor, currency);
    views[id] = {
      currency,
      workerCurrencies,
      startsOn: check.startsOn,
      firstExtrasFrom: check.firstExtrasFrom,
      daysBeforeExtras: check.daysBeforeExtras,
      columns: check.itemColumns.map((column) => ({ ...column })),
      days: check.days.map((day) => {
        const workerCurrency = day.workerCurrency ?? payCurrency;
        const workerMoney = (minor: string | null) =>
          minor === null || minor === '0' || !workerCurrency ? '' : formatMinorPlain(minor, workerCurrency);
        return {
          workerCurrency,
          date: day.date,
          hours: (day.minutes / 60).toFixed(2),
          status: day.status,
          version: day.extrasVersion,
          clientPerDiem: money(day.clientPerDiemMinor),
          clientAllowance: money(day.clientAllowanceMinor),
          workerPerDiem: workerMoney(day.workerPerDiemMinor),
          workerAllowance: workerMoney(day.workerAllowanceMinor),
          invoice: day.items
            .map((item) => item.invoiced)
            .filter((value, index, all): value is string => !!value && all.indexOf(value) === index)
            .join(', '),
          items: Object.fromEntries(
            day.items.map((item) => [
              item.key,
              {
                client: money(item.clientMinor),
                // Worker amounts are in the worker (pay) currency of that version.
                worker: workerMoney(item.workerMinor),
                invoice: item.invoiced ?? '',
              },
            ]),
          ),
        };
      }),
      ...(check.nights?.length
        ? {
            nights: check.nights.map((row) => ({
              date: row.date,
              kind: row.kind,
              name: row.name,
              nights: row.nights,
              client: money(row.clientUnitMinor),
              worker:
                row.workerUnitMinor === null || row.workerUnitMinor === '0'
                  ? ''
                  : formatMinorPlain(row.workerUnitMinor, row.workerCurrency),
              workerCurrency: row.workerCurrency,
              invoice: row.invoiced ?? '',
            })),
          }
        : {}),
      totals: {
        approvedDays: check.totals.approvedDays,
        waitingDays: check.totals.waitingDays,
        client: money(check.totals.clientMinor) || '0',
        worker: workerTotal(check.totals.workerByCurrency),
        clientInvoiced: money(check.totals.clientInvoicedMinor) || '0',
        clientNotInvoiced: money(check.totals.clientNotInvoicedMinor) || '0',
        clientWaiting: money(check.totals.clientWaitingMinor) || '0',
        workerWaiting: workerTotal(check.totals.workerWaitingByCurrency),
      },
    };
  }
  return views;
}

/**
 * Save the Extras block of one assignment. The assignment is named by id, or (just after
 * "Add people") by person and start date.
 */
export function saveAssignmentExtras(
  context: Context,
  projectId: string,
  values: Record<string, string>,
) {
  const project = context.sqlite
    .prepare('SELECT currency FROM project WHERE id=?')
    .get(projectId) as { currency: string } | undefined;
  if (!project)
    return {
      ok: false as const,
      error: { field: 'version' as const, message: 'Project not found.' },
    };
  let memberId = (values.assignmentId ?? '').trim();
  if (!memberId && values.workerId) {
    const row = context.sqlite
      .prepare(
        `SELECT id FROM project_member WHERE project_id=? AND user_id=? AND status='active'
            AND starts_on<=COALESCE(NULLIF(?,''),starts_on) AND (ends_on IS NULL OR ends_on>=COALESCE(NULLIF(?,''),starts_on))
          ORDER BY starts_on DESC LIMIT 1`,
      )
      .get(projectId, values.workerId, values.startsOn ?? '', values.startsOn ?? '') as
      | { id: string }
      | undefined;
    memberId = row?.id ?? '';
  }
  const member = context.sqlite
    .prepare('SELECT id FROM project_member WHERE id=? AND project_id=?')
    .get(memberId, projectId) as { id: string } | undefined;
  if (!member)
    return {
      ok: false as const,
      error: { field: 'version' as const, message: 'Assignment not found on this project.' },
    };
  const workerCurrency = payCurrencyOf(context, member.id, project.currency);
  // Just after "Add people" the project defaults may already be this person's first version:
  // the values typed on top of them (shown prefilled) replace it.
  const fields =
    !values.assignmentId && values.workerId && (values.version ?? '0') === '0'
      ? {
          ...values,
          version: String(
            new AssignmentExtrasRepository(context.sqlite).get(context.principal, member.id).extras
              ?.version ?? 0,
          ),
        }
      : values;
  const parsed = parseExtrasForm(fields, project.currency, workerCurrency);
  if (!parsed.ok) return parsed;
  const saved = new AssignmentExtrasRepository(context.sqlite).set(context.principal, {
    projectMemberId: member.id,
    ...parsed.input,
  });
  return {
    ok: true as const,
    assignmentId: member.id,
    values: extrasFormValues(
      saved.extras,
      saved.expenses,
      project.currency,
      saved.previous,
      saved.supplierExpenses,
      saved.extras?.workerCurrency ?? workerCurrency,
    ),
  };
}
