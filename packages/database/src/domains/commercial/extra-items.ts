import { ValidationError } from '../../repository.ts';

/**
 * Named Extras items (plan 02, section 2.3; migration 0102). An Extras version holds up to 20
 * items; each item has a client half (unit price in the project currency, billed on invoices)
 * and a worker half (unit price in the person's pay currency, paid in pay). Either half may be
 * empty: an empty client half bills nothing, an empty worker half pays nothing and is never
 * shown to the worker. A 0 reads and saves as empty (section 5).
 *
 * Rows written before 0102 carry two fixed slots on assignment_extra itself. They read as the
 * items "Per diem" (per_diem_*, counted per day) and "Safety allowance" (allowance_*, counted
 * by allowance_basis). New versions keep writing those columns for the kinds Per diem and
 * Safety allowance so the previous build still reads them.
 */
export const EXTRA_ITEM_KINDS = ['per_diem', 'meals', 'safety', 'hotel', 'travel', 'other'] as const;
export type ExtraItemKind = (typeof EXTRA_ITEM_KINDS)[number];
export const EXTRA_COUNTED = ['day', 'month', 'quantity'] as const;
export type ExtraCounted = (typeof EXTRA_COUNTED)[number];

export type ExtraItem = Readonly<{
  /** assignment_extra_item.id, or 'legacy:per_diem' / 'legacy:allowance' for a pre-0102 row. */
  id: string;
  position: number;
  kind: ExtraItemKind;
  /** Own name, only for kind 'other'. */
  name: string | null;
  counted: ExtraCounted;
  /** Client pays per unit (project currency); null = not charged. */
  clientUnitMinor: string | null;
  /** Worker gets per unit (pay currency); null = nothing, and the worker never sees it. */
  workerUnitMinor: string | null;
  /** Text on the invoice line; null = the kind's standard name. */
  invoiceText: string | null;
  /** Worker claim categories this item replaces on the client side. */
  replacesCategories: readonly string[];
}>;

export type ExtraItemInput = Readonly<{
  kind: ExtraItemKind;
  name?: string | null;
  counted?: ExtraCounted | null;
  clientUnitMinor?: string | null;
  workerUnitMinor?: string | null;
  invoiceText?: string | null;
  replacesCategories?: readonly string[] | null;
}>;

/** A validated item, ready to store (no id yet). */
export type ExtraItemValues = Omit<ExtraItem, 'id'>;

const MAX_ITEMS = 20;
const MAX_MINOR = 100_000_000_000n;
const CATEGORY = /^[a-z][a-z0-9_]{0,39}$/u;

/** Standard English names (invoice snapshot text; screens localize from the kind). */
export const EXTRA_KIND_NAMES: Readonly<Record<Exclude<ExtraItemKind, 'other'>, string>> = {
  per_diem: 'Per diem',
  meals: 'Meals',
  safety: 'Safety allowance',
  hotel: 'Hotel allowance',
  travel: 'Travel allowance',
};

/** One key per item in a version: the kind, or the own name for 'other'. */
export function extraItemKey(item: Readonly<{ kind: string; name?: string | null }>): string {
  return item.kind === 'other'
    ? `other:${String(item.name ?? '')
        .trim()
        .toLowerCase()}`
    : item.kind;
}

/** The name printed for an item when no invoice text is set. */
export function extraItemLabel(item: Readonly<{ kind: string; name?: string | null }>): string {
  if (item.kind === 'other') return String(item.name ?? '').trim() || 'Extra';
  return EXTRA_KIND_NAMES[item.kind as Exclude<ExtraItemKind, 'other'>] ?? 'Extra';
}

/**
 * The fixed invoice component an item belongs to (the invoice "leave out" switches and the
 * pre-R1 snapshot key `extraKind`): per diem, or every other extra under "allowance".
 */
export function extraLegacySlot(kind: ExtraItemKind): 'per_diem' | 'allowance' {
  return kind === 'per_diem' ? 'per_diem' : 'allowance';
}

/** The item key a pre-R1 invoice line (only `extraKind`) stands for. */
export function legacySnapshotItemKey(extraKind: string): string | null {
  return extraKind === 'per_diem' ? 'per_diem' : extraKind === 'allowance' ? 'safety' : null;
}

/** A stored amount, or null when empty or 0 (section 5). */
export function positiveMinor(value: string | number | bigint | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!/^\d+$/u.test(text)) return null;
  const parsed = BigInt(text);
  return parsed > 0n ? parsed.toString() : null;
}

function inputMinor(value: string | null | undefined, field: string): string | null {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const text = String(value).trim();
  if (!/^\d{1,12}$/u.test(text)) throw new ValidationError(`${field} must be an exact amount`);
  const amount = BigInt(text);
  if (amount > MAX_MINOR) throw new ValidationError(`${field} is too high`);
  return amount > 0n ? amount.toString() : null;
}

function categories(value: readonly string[] | null | undefined): string[] {
  if (!value) return [];
  if (!Array.isArray(value)) throw new ValidationError('Replaced claim categories are invalid');
  const out: string[] = [];
  for (const raw of value) {
    const category = String(raw).trim().toLowerCase();
    if (!category) continue;
    if (!CATEGORY.test(category)) throw new ValidationError('Replaced claim categories are invalid');
    if (!out.includes(category)) out.push(category);
  }
  if (out.length > 20) throw new ValidationError('Too many replaced claim categories');
  return out.sort();
}

/**
 * Validates the items of one version. An item with both amounts empty (or 0) is not saved;
 * the same kind (or, for 'other', the same name) twice is refused.
 */
export function normalizeExtraItems(inputs: readonly ExtraItemInput[]): ExtraItemValues[] {
  if (!Array.isArray(inputs)) throw new ValidationError('Extras items are invalid');
  const out: ExtraItemValues[] = [];
  const seen = new Set<string>();
  for (const input of inputs) {
    if (!input || !EXTRA_ITEM_KINDS.includes(input.kind))
      throw new ValidationError('Choose what this extra is');
    const counted = input.counted ?? 'day';
    if (!EXTRA_COUNTED.includes(counted))
      throw new ValidationError('Choose how this extra is counted');
    const name =
      input.kind === 'other' ? String(input.name ?? '').trim().replace(/\s+/gu, ' ') : null;
    if (input.kind === 'other' && (!name || name.length > 60))
      throw new ValidationError('Give this extra a name (up to 60 characters)');
    const label = extraItemLabel({ kind: input.kind, name });
    const client = inputMinor(input.clientUnitMinor, `${label} billed to the client`);
    const worker = inputMinor(input.workerUnitMinor, `${label} paid to the worker`);
    if (client === null && worker === null) continue;
    const key = extraItemKey({ kind: input.kind, name });
    if (seen.has(key)) throw new ValidationError(`${label} is already on this list`);
    seen.add(key);
    const invoiceText = String(input.invoiceText ?? '').trim().replace(/\s+/gu, ' ') || null;
    if (invoiceText && invoiceText.length > 120)
      throw new ValidationError('Invoice text can have up to 120 characters');
    out.push({
      position: out.length + 1,
      kind: input.kind,
      name,
      counted,
      clientUnitMinor: client,
      workerUnitMinor: worker,
      invoiceText,
      replacesCategories: categories(input.replacesCategories),
    });
  }
  if (out.length > MAX_ITEMS) throw new ValidationError(`Up to ${MAX_ITEMS} extras per person`);
  return out;
}

/** Two item lists say the same (positions and ids ignored). */
export function sameExtraItems(
  a: readonly Omit<ExtraItem, 'id' | 'position'>[],
  b: readonly Omit<ExtraItem, 'id' | 'position'>[],
): boolean {
  const norm = (items: readonly Omit<ExtraItem, 'id' | 'position'>[]) =>
    JSON.stringify(
      items
        .map((item) => [
          extraItemKey(item),
          item.counted,
          item.clientUnitMinor,
          item.workerUnitMinor,
          item.invoiceText,
          [...item.replacesCategories].sort(),
        ])
        .sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
    );
  return norm(a) === norm(b);
}

export type LegacyExtraColumns = Readonly<{
  perDiemClientMinor: string | null;
  perDiemWorkerMinor: string | null;
  allowanceBasis: 'day' | 'month' | null;
  allowanceClientMinor: string | null;
  allowanceWorkerMinor: string | null;
}>;

/** Items "Per diem" and "Safety allowance" read from the pre-0102 columns (0 = empty). */
export function legacyExtraItems(columns: LegacyExtraColumns): ExtraItem[] {
  const items: ExtraItem[] = [];
  const perDiemClient = positiveMinor(columns.perDiemClientMinor);
  const perDiemWorker = positiveMinor(columns.perDiemWorkerMinor);
  if (perDiemClient !== null || perDiemWorker !== null)
    items.push({
      id: 'legacy:per_diem',
      position: items.length + 1,
      kind: 'per_diem',
      name: null,
      counted: 'day',
      clientUnitMinor: perDiemClient,
      workerUnitMinor: perDiemWorker,
      invoiceText: null,
      replacesCategories: [],
    });
  const allowanceClient = positiveMinor(columns.allowanceClientMinor);
  const allowanceWorker = positiveMinor(columns.allowanceWorkerMinor);
  if ((allowanceClient !== null || allowanceWorker !== null) && columns.allowanceBasis)
    items.push({
      id: 'legacy:allowance',
      position: items.length + 1,
      kind: 'safety',
      name: null,
      counted: columns.allowanceBasis,
      clientUnitMinor: allowanceClient,
      workerUnitMinor: allowanceWorker,
      invoiceText: null,
      replacesCategories: [],
    });
  return items;
}

/**
 * The pre-0102 columns written next to the items, so the previous build reads the same per
 * diem (counted per day) and safety allowance (per day or per month). Other kinds and other
 * counting modes have no column.
 */
export function legacyColumnsFromItems(
  items: readonly Omit<ExtraItem, 'id' | 'position'>[],
): LegacyExtraColumns {
  const perDiem = items.find((item) => item.kind === 'per_diem' && item.counted === 'day');
  const safety = items.find((item) => item.kind === 'safety' && item.counted !== 'quantity');
  return {
    perDiemClientMinor: perDiem?.clientUnitMinor ?? null,
    perDiemWorkerMinor: perDiem?.workerUnitMinor ?? null,
    allowanceBasis: safety ? (safety.counted as 'day' | 'month') : null,
    allowanceClientMinor: safety?.clientUnitMinor ?? null,
    allowanceWorkerMinor: safety?.workerUnitMinor ?? null,
  };
}

export function parseCategoriesJson(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}
