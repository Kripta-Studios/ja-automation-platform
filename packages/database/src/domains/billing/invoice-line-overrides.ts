import { storedAuditReason } from '../../core/optional-audit-reason.ts';
import type { DatabaseSync } from 'node:sqlite';
import { newId } from '@ja/domain';
import type { ExtraItemKind } from '../commercial/extra-items.ts';
import { MAX_ADJUSTED_QUANTITY, quantityFromUnits, quantityToken } from './invoice-nights.ts';
import {
  InvoiceLineEditValidationError,
  lineEditsFromSnapshot,
  resolveLineEdits,
  type InvoiceLineEditInput,
  type ResolvedLineEdit,
} from './invoice-line-edits.ts';

/**
 * Invoice-only overrides ("change for this invoice only"): a client rate and/or billed hours
 * per person (optionally per commercial category), and the tax profile / purchase order of
 * one invoice. They never touch rates, time entries or the billing stream.
 *
 * The draft engine applies them while it prices the invoice, so the dry run, the stored draft,
 * its calculation fingerprint and the issued snapshot all carry the same exact amounts. Rows
 * live in the append-only `invoice_line_override` table (migration 0079): a change supersedes
 * the active row, and triggers reject any write once the invoice is no longer an unissued draft.
 */
export type InvoiceOverrideInput = Readonly<{
  people?: ReadonlyArray<
    Readonly<{
      workerId: string;
      category?: string | null;
      rateMinor?: string | null;
      billedMinutes?: number | null;
      reason?: string | null;
    }>
  >;
  tax?: Readonly<{ mode: 'profile'; taxProfileId: string }> | Readonly<{ mode: 'exempt' }> | null;
  purchaseNo?: string | null;
  /** Per diem / allowance days added to or removed from this invoice (R3), optional note. */
  extras?: ReadonlyArray<InvoiceExtraAdjustmentInput>;
  /**
   * Rows edited on the New invoice composer (description, billed hours, rate). Kept in the
   * draft snapshot (`lineEdits`), not in `invoice_line_override`; see invoice-line-edits.ts.
   */
  lines?: ReadonlyArray<InvoiceLineEditInput>;
}>;

/**
 * Days of per diem / allowance added to or removed from one invoice (plan 04 section 14, R3).
 * Units are days (YYYY-MM-DD) or, for a monthly allowance, months (YYYY-MM). Added units are
 * written on the extras line (`extraUnits`) like counted days, so the duplicate guard sees
 * them; removed units are simply not charged and stay open for a later invoice. Stored in
 * `invoice_extra_adjustment` (migration 0104), audited as `invoice.extra_days_adjust`.
 */
export type InvoiceExtraAdjustmentInput = Readonly<{
  workerId: string;
  /** A named item kind (R1, plan 02 section 2.3); 'allowance' is read as 'safety'. */
  itemKind: string;
  /** Own name of an 'other' item (required for it, ignored for the standard kinds). */
  itemName?: string | null;
  addUnits?: readonly string[] | null;
  removeUnits?: readonly string[] | null;
  /**
   * Nights (units) of an item counted by quantity, e.g. the hotel allowance (owner decision
   * 2026-12-05): added on this invoice, or removed and left open for a later one. Stored as
   * the token "q:N" in add_units_json / remove_units_json (see invoice-nights.ts).
   */
  addQuantity?: number | null;
  removeQuantity?: number | null;
  reason?: string | null;
}>;

/** The named item kinds whose days can be adjusted (any item counted by day or by month). */
export type ExtraAdjustmentKind = ExtraItemKind;

export type ResolvedExtraAdjustment = Readonly<{
  workerId: string;
  itemKind: ExtraAdjustmentKind;
  /** Own name of an 'other' item, trimmed; null for the standard kinds. */
  itemName: string | null;
  addUnits: readonly string[];
  removeUnits: readonly string[];
  /** Nights / units of an item counted by quantity (absent: none). */
  addQuantity?: number;
  removeQuantity?: number;
  reason: string;
  createdBy?: string;
}>;

/** The stored units arrays: days / months, then the quantity token (if any). */
function storedUnits(units: readonly string[], quantity: number | undefined): string[] {
  return quantity ? [...units, quantityToken(quantity)] : [...units];
}

function quantityOf(value: unknown): number {
  if (value === undefined || value === null || value === '') return 0;
  const quantity = Number(value);
  if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > MAX_ADJUSTED_QUANTITY)
    throw new InvoiceOverrideValidationError(`Nights must be a whole number from 0 to ${MAX_ADJUSTED_QUANTITY}`);
  return quantity;
}

export type ResolvedPersonOverride = Readonly<{
  workerId: string;
  category: string | null;
  rateMinor: bigint | null;
  billedMinutes: number | null;
  reason: string | null;
  createdBy?: string;
}>;

export type ResolvedInvoiceOverrides = Readonly<{
  people: readonly ResolvedPersonOverride[];
  tax: Readonly<{ mode: 'profile'; taxProfileId: string }> | Readonly<{ mode: 'exempt' }> | null;
  purchaseNo: string | null;
  invoiceCreatedBy?: string;
  /** Absent or empty: no days adjustment (older callers, every invoice before R3). */
  extras?: readonly ResolvedExtraAdjustment[];
  /** Absent or empty: no composer row edits. Not part of `hasInvoiceOverrides` (fingerprints). */
  lines?: readonly ResolvedLineEdit[];
}>;

export const MAX_OVERRIDE_RATE_MINOR = 100_000_000n; // 1,000,000.00 per unit
const idPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/u;
const categoryPattern = /^[a-z][a-z0-9_]{0,63}$/u;

export class InvoiceOverrideValidationError extends Error {}

export function hasInvoiceOverrides(value: ResolvedInvoiceOverrides | null | undefined): boolean {
  return Boolean(value && (value.people.length || value.tax || value.purchaseNo || value.extras?.length));
}

/**
 * The key billed hours are set under for one priced slice: travel is its own key (R3), even
 * where the commercial engine prices it as regular time. Every other slice keeps its
 * commercial category (regular, overtime, double_time).
 */
export function billedHoursKey(timeCategory: string | null | undefined, commercialCategory: string): string {
  return timeCategory === 'travel' && commercialCategory === 'regular' ? 'travel' : commercialCategory;
}

const MAX_ADJUSTED_UNITS = 62;
/**
 * Item kinds of the named-items model (R1). 'allowance' (the pre-R1 slot) stands for the item
 * "Safety allowance", like `legacySnapshotItemKey`, so one person's allowance has one key.
 */
const EXTRA_KIND_ALIASES: Readonly<Record<string, ExtraAdjustmentKind>> = {
  per_diem: 'per_diem',
  meals: 'meals',
  safety: 'safety',
  allowance: 'safety',
  hotel: 'hotel',
  travel: 'travel',
  other: 'other',
};
const MAX_EXTRA_NAME = 60;

/** One key per adjusted item: the kind, or 'other:<name>' (same as `extraItemKey`). */
export function extraAdjustmentItemKey(item: Readonly<{ itemKind: string; itemName?: string | null }>): string {
  return item.itemKind === 'other' ? `other:${String(item.itemName ?? '').trim().toLowerCase()}` : item.itemKind;
}

/** The invoice component an adjusted item belongs to (per diem, or any other extra). */
export function extraAdjustmentComponent(itemKind: string): 'per_diem' | 'allowance' {
  return itemKind === 'per_diem' ? 'per_diem' : 'allowance';
}

/** A real calendar day (YYYY-MM-DD) or month (YYYY-MM). */
export function isExtraUnit(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (/^\d{4}-(0[1-9]|1[0-2])$/u.test(value)) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function extraUnits(values: readonly string[] | null | undefined): string[] {
  const units = [...new Set((values ?? []).map((value) => String(value).trim()))];
  if (units.length > MAX_ADJUSTED_UNITS)
    throw new InvoiceOverrideValidationError(`At most ${MAX_ADJUSTED_UNITS} days can be changed per item`);
  for (const unit of units)
    if (!isExtraUnit(unit)) throw new InvoiceOverrideValidationError('Choose valid days to add or remove');
  return units.sort();
}

function resolveExtraAdjustments(
  input: ReadonlyArray<InvoiceExtraAdjustmentInput> | undefined,
): ResolvedExtraAdjustment[] {
  const seen = new Set<string>();
  const extras: ResolvedExtraAdjustment[] = [];
  for (const item of input ?? []) {
    if (!item || typeof item.workerId !== 'string' || !idPattern.test(item.workerId))
      throw new InvoiceOverrideValidationError('Days adjustment person is invalid');
    const itemKind = EXTRA_KIND_ALIASES[String(item.itemKind ?? '')];
    if (!itemKind) throw new InvoiceOverrideValidationError('Days adjustment item is invalid');
    const itemName = itemKind === 'other' ? (typeof item.itemName === 'string' ? item.itemName.trim() : '') : null;
    if (itemName !== null && (!itemName || itemName.length > MAX_EXTRA_NAME))
      throw new InvoiceOverrideValidationError('Days adjustment item is invalid');
    const key = `${item.workerId}\u0000${extraAdjustmentItemKey({ itemKind, itemName })}`;
    if (seen.has(key)) throw new InvoiceOverrideValidationError('Duplicate days adjustment');
    seen.add(key);
    const addUnits = extraUnits(item.addUnits);
    const removeUnits = extraUnits(item.removeUnits);
    if (addUnits.some((unit) => removeUnits.includes(unit)))
      throw new InvoiceOverrideValidationError('A day cannot be added and removed at the same time');
    const addQuantity = quantityOf(item.addQuantity);
    const removeQuantity = quantityOf(item.removeQuantity);
    if (addQuantity && removeQuantity)
      throw new InvoiceOverrideValidationError('Nights cannot be added and removed at the same time');
    if ((addQuantity || removeQuantity) && (addUnits.length || removeUnits.length))
      throw new InvoiceOverrideValidationError('Change either days or nights of one item, not both');
    if (!addUnits.length && !removeUnits.length && !addQuantity && !removeQuantity) continue;
    const reason = typeof item.reason === 'string' ? item.reason.trim() : '';
    if (reason.length > 2000) throw new InvoiceOverrideValidationError('The reason is too long');
    extras.push({
      workerId: item.workerId,
      itemKind,
      itemName,
      addUnits,
      removeUnits,
      ...(addQuantity ? { addQuantity } : {}),
      ...(removeQuantity ? { removeQuantity } : {}),
      reason,
    });
  }
  return extras.sort(
    (a, b) => a.workerId.localeCompare(b.workerId) || extraAdjustmentItemKey(a).localeCompare(extraAdjustmentItemKey(b)),
  );
}

/** Validates the shape of a request's overrides (scope checks happen in the engine). */
export function resolveInvoiceOverrides(
  input: InvoiceOverrideInput | null | undefined,
): ResolvedInvoiceOverrides | null {
  if (!input) return null;
  const seen = new Set<string>();
  const people: ResolvedPersonOverride[] = [];
  for (const person of input.people ?? []) {
    if (!person || typeof person.workerId !== 'string' || !idPattern.test(person.workerId))
      throw new InvoiceOverrideValidationError('Invoice override person is invalid');
    const category =
      person.category === undefined || person.category === null || person.category === ''
        ? null
        : String(person.category);
    if (category !== null && !categoryPattern.test(category))
      throw new InvoiceOverrideValidationError('Invoice override category is invalid');
    const key = `${person.workerId}\u0000${category ?? ''}`;
    if (seen.has(key)) throw new InvoiceOverrideValidationError('Duplicate invoice override');
    seen.add(key);
    let rateMinor: bigint | null = null;
    if (person.rateMinor !== undefined && person.rateMinor !== null) {
      if (!/^\d{1,12}$/u.test(String(person.rateMinor)))
        throw new InvoiceOverrideValidationError('Invoice override rate is invalid');
      rateMinor = BigInt(person.rateMinor);
      if (rateMinor > MAX_OVERRIDE_RATE_MINOR)
        throw new InvoiceOverrideValidationError('Invoice override rate is too high');
    }
    let billedMinutes: number | null = null;
    if (person.billedMinutes !== undefined && person.billedMinutes !== null) {
      if (!Number.isSafeInteger(person.billedMinutes) || person.billedMinutes < 0)
        throw new InvoiceOverrideValidationError('Billed hours must be zero or more');
      billedMinutes = person.billedMinutes;
    }
    if (rateMinor === null && billedMinutes === null) continue;
    const reason = typeof person.reason === 'string' ? person.reason.trim().slice(0, 2000) || null : null;
    people.push({ workerId: person.workerId, category, rateMinor, billedMinutes, reason });
  }
  let tax: ResolvedInvoiceOverrides['tax'] = null;
  if (input.tax) {
    if (input.tax.mode === 'exempt') tax = { mode: 'exempt' };
    else if (input.tax.mode === 'profile' && idPattern.test(String(input.tax.taxProfileId)))
      tax = { mode: 'profile', taxProfileId: String(input.tax.taxProfileId) };
    else throw new InvoiceOverrideValidationError('Invoice tax override is invalid');
  }
  const purchaseNo =
    typeof input.purchaseNo === 'string' && input.purchaseNo.trim()
      ? input.purchaseNo.trim().slice(0, 200)
      : null;
  people.sort((a, b) => a.workerId.localeCompare(b.workerId) || (a.category ?? '').localeCompare(b.category ?? ''));
  const extras = resolveExtraAdjustments(input.extras);
  let lines: ResolvedLineEdit[];
  try {
    lines = resolveLineEdits(input.lines);
  } catch (error) {
    if (error instanceof InvoiceLineEditValidationError) throw new InvoiceOverrideValidationError(error.message);
    throw error;
  }
  return { people, tax, purchaseNo, ...(extras.length ? { extras } : {}), ...(lines.length ? { lines } : {}) };
}

type OverrideRow = {
  id: string;
  target_kind: 'person' | 'invoice';
  worker_id: string | null;
  category: string | null;
  rate_minor: number | bigint | null;
  billed_minutes: number | null;
  worked_minutes: number | null;
  tax_mode: 'profile' | 'exempt' | null;
  tax_profile_id: string | null;
  purchase_no: string | null;
  reason: string | null;
  created_by: string;
  created_at: string;
};

function activeRows(sqlite: DatabaseSync, invoiceId: string): OverrideRow[] {
  const exists = sqlite
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='invoice_line_override'")
    .get();
  if (!exists) return [];
  return sqlite
    .prepare(
      `SELECT id,target_kind,worker_id,category,CAST(rate_minor AS TEXT) rate_minor,billed_minutes,worked_minutes,
              tax_mode,tax_profile_id,purchase_no,reason,created_by,created_at
         FROM invoice_line_override WHERE invoice_id=? AND superseded_at IS NULL
        ORDER BY target_kind,worker_id,category,id`,
    )
    .all(invoiceId) as OverrideRow[];
}

/** The overrides currently recorded on an invoice (draft or frozen), or null when none. */
export function loadInvoiceOverrides(
  sqlite: DatabaseSync,
  invoiceId: string,
): ResolvedInvoiceOverrides | null {
  const rows = activeRows(sqlite, invoiceId);
  const extras = activeExtraAdjustments(sqlite, invoiceId);
  const lines = lineEditsFromSnapshot(
    (sqlite.prepare('SELECT snapshot_json FROM invoice WHERE id=?').get(invoiceId) as { snapshot_json?: unknown } | undefined)
      ?.snapshot_json,
  );
  if (!rows.length && !extras.length && !lines.length) return null;
  const invoiceRow = rows.find((row) => row.target_kind === 'invoice');
  return {
    ...(extras.length ? { extras } : {}),
    ...(lines.length ? { lines } : {}),
    people: rows
      .filter((row) => row.target_kind === 'person')
      .map((row) => ({
        workerId: String(row.worker_id),
        category: row.category,
        rateMinor: row.rate_minor === null ? null : BigInt(row.rate_minor),
        billedMinutes: row.billed_minutes,
        reason: row.reason,
        createdBy: row.created_by,
      })),
    tax: invoiceRow?.tax_mode
      ? invoiceRow.tax_mode === 'exempt'
        ? { mode: 'exempt' }
        : { mode: 'profile', taxProfileId: String(invoiceRow.tax_profile_id) }
      : null,
    purchaseNo: invoiceRow?.purchase_no ?? null,
    ...(invoiceRow ? { invoiceCreatedBy: invoiceRow.created_by } : {}),
  };
}

/** Stable, JSON-safe description (fingerprints, snapshots, audit). */
export function describeInvoiceOverrides(value: ResolvedInvoiceOverrides) {
  return {
    people: value.people.map((person) => ({
      workerId: person.workerId,
      category: person.category,
      rateMinor: person.rateMinor === null ? null : person.rateMinor.toString(),
      billedMinutes: person.billedMinutes,
    })),
    tax: value.tax,
    purchaseNo: value.purchaseNo,
    // Present only when days are adjusted, so every other fingerprint stays byte-for-byte.
    ...(value.extras?.length
      ? {
          extras: value.extras.map((item) => ({
            workerId: item.workerId,
            itemKind: item.itemKind,
            ...(item.itemName ? { itemName: item.itemName } : {}),
            addUnits: [...item.addUnits],
            removeUnits: [...item.removeUnits],
            ...(item.addQuantity ? { addQuantity: item.addQuantity } : {}),
            ...(item.removeQuantity ? { removeQuantity: item.removeQuantity } : {}),
          })),
        }
      : {}),
  };
}

/**
 * Invoice components a person can leave out of one invoice (owner request 2026-11-25). They are
 * recorded as a billed quantity of zero for that component, so the existing append-only
 * override rows, fingerprints and audit cover them: overtime is not charged (its hours stay on
 * the invoice at no charge), per diem / allowance days stay open for a later invoice.
 */
export const LEAVE_OUT_COMPONENTS = ['overtime', 'per_diem', 'allowance'] as const;
export type LeaveOutComponent = (typeof LEAVE_OUT_COMPONENTS)[number];

export function componentLeftOut(
  value: ResolvedInvoiceOverrides | null,
  workerId: string,
  component: LeaveOutComponent,
): boolean {
  return Boolean(
    value?.people.some(
      (person) =>
        person.workerId === workerId &&
        person.category === component &&
        person.billedMinutes === 0 &&
        person.rateMinor === null,
    ),
  );
}

/** Per diem / allowance rows are component switches, not billed-hours changes. */
export function isExtraComponentOverride(person: { category: string | null }): boolean {
  return person.category === 'per_diem' || person.category === 'allowance';
}

/** Rate for one priced slice: an exact category match wins over the person's general override. */
export function overrideRateFor(
  value: ResolvedInvoiceOverrides | null,
  workerId: string,
  category: string,
  timeCategory?: string | null,
): bigint | null {
  if (!value) return null;
  // Travel has its own key (R3); without a travel rate it keeps the regular one.
  const key = billedHoursKey(timeCategory, category);
  if (key !== category) {
    const travel = value.people.find(
      (person) => person.workerId === workerId && person.category === key && person.rateMinor !== null,
    );
    if (travel) return travel.rateMinor;
  }
  const exact = value.people.find(
    (person) => person.workerId === workerId && person.category === category && person.rateMinor !== null,
  );
  if (exact) return exact.rateMinor;
  return (
    value.people.find(
      (person) => person.workerId === workerId && person.category === null && person.rateMinor !== null,
    )?.rateMinor ?? null
  );
}

export type BilledMinutesSlice = Readonly<{ key: string; workerId: string; category: string; minutes: number }>;

/**
 * Billed hours per person (× category): the person's priced slices keep their order and are
 * filled up to the billed total, so a write-down trims the latest work and a write-up (at most
 * 1.5 × worked) is added to the last slice. Returns slice key → billed minutes, plus the worked
 * total per override for the audit trail. Slices without an override are not in the map.
 */
export function planBilledMinutes(
  value: ResolvedInvoiceOverrides | null,
  slices: readonly BilledMinutesSlice[],
): { minutes: Map<string, number>; worked: Map<string, number> } {
  const minutes = new Map<string, number>();
  const worked = new Map<string, number>();
  if (!value) return { minutes, worked };
  const targets = value.people.filter((person) => person.billedMinutes !== null);
  // Exact category overrides first; a general one covers the person's remaining categories.
  const ordered = [...targets].sort((a, b) => Number(a.category === null) - Number(b.category === null));
  const claimed = new Set<string>();
  for (const target of ordered) {
    const mine = slices.filter(
      (slice) =>
        slice.workerId === target.workerId &&
        !claimed.has(slice.key) &&
        (target.category === null || slice.category === target.category),
    );
    const total = mine.reduce((sum, slice) => sum + slice.minutes, 0);
    const key = `${target.workerId}\u0000${target.category ?? ''}`;
    worked.set(key, total);
    if (!mine.length) continue;
    const billed = target.billedMinutes ?? total;
    if (billed > Math.ceil(total * 1.5))
      throw new InvoiceOverrideValidationError(
        'Billed hours can be at most 1.5 × the hours worked; add a manual line for more',
      );
    let remaining = billed;
    mine.forEach((slice, index) => {
      claimed.add(slice.key);
      const last = index === mine.length - 1;
      const take = last ? remaining : Math.min(slice.minutes, remaining);
      minutes.set(slice.key, Math.max(0, take));
      remaining -= Math.max(0, take);
    });
  }
  return { minutes, worked };
}

function personKey(row: { worker_id: string | null; category: string | null }): string {
  return `${row.worker_id ?? ''}\u0000${row.category ?? ''}`;
}

/**
 * Make the invoice's active overrides equal to `desired`: changed or removed rows are
 * superseded, new values are appended. Returns what changed for the audit trail.
 */
export function persistInvoiceOverrides(
  sqlite: DatabaseSync,
  input: Readonly<{
    invoiceId: string;
    desired: ResolvedInvoiceOverrides;
    actorUserId: string;
    worked: ReadonlyMap<string, number>;
    timestamp: string;
  }>,
): { created: Record<string, unknown>[]; superseded: Record<string, unknown>[] } {
  const current = activeRows(sqlite, input.invoiceId);
  const created: Record<string, unknown>[] = [];
  const superseded: Record<string, unknown>[] = [];
  const supersede = sqlite.prepare(
    'UPDATE invoice_line_override SET superseded_at=? WHERE id=? AND superseded_at IS NULL',
  );
  const insert = sqlite.prepare(
    `INSERT INTO invoice_line_override(id,invoice_id,target_kind,worker_id,category,rate_minor,billed_minutes,
       worked_minutes,tax_mode,tax_profile_id,purchase_no,reason,created_by,created_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  );
  const desiredPeople = new Map(
    input.desired.people.map((person) => [`${person.workerId}\u0000${person.category ?? ''}`, person]),
  );
  for (const row of current.filter((candidate) => candidate.target_kind === 'person')) {
    const wanted = desiredPeople.get(personKey(row));
    const same =
      wanted &&
      (wanted.rateMinor === null ? row.rate_minor === null : row.rate_minor !== null && BigInt(row.rate_minor) === wanted.rateMinor) &&
      (wanted.billedMinutes ?? null) === (row.billed_minutes ?? null);
    if (same) {
      desiredPeople.delete(personKey(row));
      continue;
    }
    supersede.run(input.timestamp, row.id);
    superseded.push({ id: row.id, workerId: row.worker_id, category: row.category, rateMinor: row.rate_minor === null ? null : String(row.rate_minor), billedMinutes: row.billed_minutes });
  }
  for (const [key, person] of desiredPeople) {
    const id = newId();
    const workedMinutes = person.billedMinutes === null ? null : (input.worked.get(key) ?? null);
    insert.run(
      id,
      input.invoiceId,
      'person',
      person.workerId,
      person.category,
      person.rateMinor === null ? null : person.rateMinor.toString(),
      person.billedMinutes,
      workedMinutes,
      null,
      null,
      null,
      person.reason,
      person.createdBy ?? input.actorUserId,
      input.timestamp,
    );
    created.push({
      id,
      target: 'person',
      workerId: person.workerId,
      category: person.category,
      rateMinor: person.rateMinor === null ? null : person.rateMinor.toString(),
      billedMinutes: person.billedMinutes,
      workedMinutes,
    });
  }
  const invoiceRow = current.find((row) => row.target_kind === 'invoice');
  const wantedTax = input.desired.tax;
  const wantedPo = input.desired.purchaseNo;
  const sameInvoice =
    invoiceRow
      ? (invoiceRow.tax_mode ?? null) === (wantedTax?.mode ?? null) &&
        (invoiceRow.tax_profile_id ?? null) === (wantedTax?.mode === 'profile' ? wantedTax.taxProfileId : null) &&
        (invoiceRow.purchase_no ?? null) === wantedPo
      : !wantedTax && !wantedPo;
  if (!sameInvoice) {
    if (invoiceRow) {
      supersede.run(input.timestamp, invoiceRow.id);
      superseded.push({ id: invoiceRow.id, target: 'invoice', tax: invoiceRow.tax_mode, taxProfileId: invoiceRow.tax_profile_id, purchaseNo: invoiceRow.purchase_no });
    }
    if (wantedTax || wantedPo) {
      const id = newId();
      insert.run(
        id,
        input.invoiceId,
        'invoice',
        null,
        null,
        null,
        null,
        null,
        wantedTax?.mode ?? null,
        wantedTax?.mode === 'profile' ? wantedTax.taxProfileId : null,
        wantedPo,
        null,
        input.desired.invoiceCreatedBy ?? input.actorUserId,
        input.timestamp,
      );
      created.push({ id, target: 'invoice', tax: wantedTax, purchaseNo: wantedPo });
    }
  }
  return { created, superseded };
}

/** Active overrides as stored rows (invoice screen and issued snapshot). */
export function invoiceOverrideRows(sqlite: DatabaseSync, invoiceId: string) {
  return activeRows(sqlite, invoiceId).map((row) => ({
    id: row.id,
    target: row.target_kind,
    workerId: row.worker_id,
    category: row.category,
    rateMinor: row.rate_minor === null ? null : String(row.rate_minor),
    billedMinutes: row.billed_minutes,
    workedMinutes: row.worked_minutes,
    tax: row.tax_mode,
    taxProfileId: row.tax_profile_id,
    purchaseNo: row.purchase_no,
    reason: row.reason,
    createdBy: row.created_by,
    createdAt: row.created_at,
  }));
}

type ExtraAdjustmentRow = {
  id: string;
  worker_id: string;
  item_kind: string;
  item_name: string | null;
  add_units_json: string;
  remove_units_json: string;
  reason: string;
  created_by: string;
  created_at: string;
};

function hasExtraAdjustmentTable(sqlite: DatabaseSync): boolean {
  return Boolean(
    sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='invoice_extra_adjustment'").get(),
  );
}

function activeExtraAdjustmentRows(sqlite: DatabaseSync, invoiceId: string): ExtraAdjustmentRow[] {
  if (!hasExtraAdjustmentTable(sqlite)) return [];
  return sqlite
    .prepare(
      `SELECT id,worker_id,item_kind,item_name,add_units_json,remove_units_json,reason,created_by,created_at
         FROM invoice_extra_adjustment WHERE invoice_id=? AND superseded_at IS NULL
        ORDER BY worker_id,item_kind,item_name,id`,
    )
    .all(invoiceId) as ExtraAdjustmentRow[];
}

function unitList(json: string): string[] {
  try {
    const value = JSON.parse(json) as unknown;
    return Array.isArray(value) ? value.filter(isExtraUnit).sort() : [];
  } catch {
    return [];
  }
}

function rawList(json: string): unknown[] {
  try {
    const value = JSON.parse(json) as unknown;
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function activeExtraAdjustments(sqlite: DatabaseSync, invoiceId: string): ResolvedExtraAdjustment[] {
  return activeExtraAdjustmentRows(sqlite, invoiceId)
    .filter((row) => EXTRA_KIND_ALIASES[row.item_kind] !== undefined)
    .map((row) => {
      const addQuantity = quantityFromUnits(rawList(row.add_units_json));
      const removeQuantity = quantityFromUnits(rawList(row.remove_units_json));
      return {
        workerId: row.worker_id,
        itemKind: EXTRA_KIND_ALIASES[row.item_kind]!,
        itemName: EXTRA_KIND_ALIASES[row.item_kind] === 'other' ? (row.item_name ?? '').trim() : null,
        addUnits: unitList(row.add_units_json),
        removeUnits: unitList(row.remove_units_json),
        ...(addQuantity ? { addQuantity } : {}),
        ...(removeQuantity ? { removeQuantity } : {}),
        reason: row.reason,
        createdBy: row.created_by,
      };
    });
}

/**
 * Make the invoice's active days adjustments equal to `desired` (append-only: a changed or
 * removed adjustment is superseded, a new one appended). Triggers refuse any write once the
 * invoice leaves draft. Returns what changed for the `invoice.extra_days_adjust` audit event.
 */
export function persistInvoiceExtraAdjustments(
  sqlite: DatabaseSync,
  input: Readonly<{
    invoiceId: string;
    desired: readonly ResolvedExtraAdjustment[];
    actorUserId: string;
    timestamp: string;
  }>,
): { created: Record<string, unknown>[]; superseded: Record<string, unknown>[] } {
  const created: Record<string, unknown>[] = [];
  const superseded: Record<string, unknown>[] = [];
  if (!hasExtraAdjustmentTable(sqlite)) {
    if (input.desired.length)
      throw new InvoiceOverrideValidationError('Days adjustments need the current database version');
    return { created, superseded };
  }
  const rowKey = (workerId: string, itemKind: string, itemName: string | null) =>
    `${workerId}\u0000${extraAdjustmentItemKey({ itemKind: EXTRA_KIND_ALIASES[itemKind] ?? itemKind, itemName })}`;
  const wanted = new Map(input.desired.map((item) => [rowKey(item.workerId, item.itemKind, item.itemName), item]));
  const supersede = sqlite.prepare(
    'UPDATE invoice_extra_adjustment SET superseded_at=? WHERE id=? AND superseded_at IS NULL',
  );
  for (const row of activeExtraAdjustmentRows(sqlite, input.invoiceId)) {
    const key = rowKey(row.worker_id, row.item_kind, row.item_name);
    const item = wanted.get(key);
    const addUnits = unitList(row.add_units_json);
    const removeUnits = unitList(row.remove_units_json);
    const addQuantity = quantityFromUnits(rawList(row.add_units_json));
    const removeQuantity = quantityFromUnits(rawList(row.remove_units_json));
    if (
      item &&
      JSON.stringify(item.addUnits) === JSON.stringify(addUnits) &&
      JSON.stringify(item.removeUnits) === JSON.stringify(removeUnits) &&
      (item.addQuantity ?? 0) === addQuantity &&
      (item.removeQuantity ?? 0) === removeQuantity &&
      storedAuditReason(item.reason, 3) === row.reason
    ) {
      wanted.delete(key);
      continue;
    }
    supersede.run(input.timestamp, row.id);
    superseded.push({
      id: row.id,
      workerId: row.worker_id,
      itemKind: row.item_kind,
      ...(row.item_name ? { itemName: row.item_name } : {}),
      addUnits,
      removeUnits,
      ...(addQuantity ? { addQuantity } : {}),
      ...(removeQuantity ? { removeQuantity } : {}),
      reason: row.reason,
    });
  }
  const insert = sqlite.prepare(
    `INSERT INTO invoice_extra_adjustment(id,invoice_id,worker_id,item_kind,item_name,add_units_json,
       remove_units_json,reason,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
  );
  for (const item of wanted.values()) {
    const id = newId();
    insert.run(
      id,
      input.invoiceId,
      item.workerId,
      item.itemKind,
      item.itemName,
      JSON.stringify(storedUnits(item.addUnits, item.addQuantity)),
      JSON.stringify(storedUnits(item.removeUnits, item.removeQuantity)),
      storedAuditReason(item.reason, 3),
      item.createdBy ?? input.actorUserId,
      input.timestamp,
    );
    created.push({
      id,
      workerId: item.workerId,
      itemKind: item.itemKind,
      ...(item.itemName ? { itemName: item.itemName } : {}),
      addUnits: [...item.addUnits],
      removeUnits: [...item.removeUnits],
      ...(item.addQuantity ? { addQuantity: item.addQuantity } : {}),
      ...(item.removeQuantity ? { removeQuantity: item.removeQuantity } : {}),
      reason: item.reason,
    });
  }
  return { created, superseded };
}

/** Active days adjustments as stored rows (invoice screen, preview echo). */
export function invoiceExtraAdjustmentRows(sqlite: DatabaseSync, invoiceId: string) {
  return activeExtraAdjustmentRows(sqlite, invoiceId).map((row) => ({
    id: row.id,
    workerId: row.worker_id,
    itemKind: row.item_kind,
    itemName: row.item_name,
    addUnits: unitList(row.add_units_json),
    removeUnits: unitList(row.remove_units_json),
    addQuantity: quantityFromUnits(rawList(row.add_units_json)),
    removeQuantity: quantityFromUnits(rawList(row.remove_units_json)),
    reason: row.reason,
    createdBy: row.created_by,
    createdAt: row.created_at,
  }));
}
