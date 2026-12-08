import { createHash } from 'node:crypto';
import { billedHoursKey } from './invoice-line-overrides.ts';

/**
 * Row edits made on the New invoice composer (owner request 2026-12-08, Antonny: "couldn't
 * change this rate"). Every row the composer shows — one per hour type, per worker, or per
 * day and worker — can get a new description, billed hours and rate.
 *
 * The edits travel with the invoice-only overrides (`overrides.lines`), so the dry run, the
 * stored draft and a rebuilt draft apply them identically. The draft engine applies them to
 * its freshly priced time lines (after the PO cap, before tax and the commercial manifest), the
 * same way a draft line edit does (`applyDraftLinePricing`), and records them in the draft
 * snapshot (`lineEdits`) so a rebuild applies them again.
 *
 * Keys identify a row by its ORIGINAL identity (before edits) and carry a layout prefix:
 * - hour type: `h|<hoursLabel>|<unit>|<unit price>` (the grouping of `groupInvoiceLinesByHourType`);
 * - worker:    `w|<workerId>|<billed-hours category>|<unit>|<unit price>` (the composer's labor groups);
 * - detailed:  `d|<source id>|<commercial category>|<slice index>` (one stored line).
 *
 * An edited line keeps its original keys in its snapshot (`rowEdit.keys`), so the preview can
 * echo the same key after the rate changed.
 */
export type InvoiceLineEditLayout = 'hour_type' | 'worker' | 'detailed';

export type InvoiceLineEditInput = Readonly<{
  key: string;
  layout: InvoiceLineEditLayout;
  sourceIds?: readonly string[] | null;
  description?: string | null;
  rateMinor?: string | null;
  billedMinutes?: number | null;
}>;

export type ResolvedLineEdit = Readonly<{
  key: string;
  layout: InvoiceLineEditLayout;
  sourceIds: readonly string[];
  description: string | null;
  rateMinor: bigint | null;
  billedMinutes: number | null;
}>;

export type InvoiceLineEditKeys = Readonly<{ hour_type: string; worker: string; detailed: string }>;

/** Marker written on every stored line an edit changed (line snapshot `rowEdit`). */
export type InvoiceLineRowEdit = Readonly<{
  /** Key of the edit (the row's original key). */
  key: string;
  layout: InvoiceLineEditLayout;
  /** One id per edited row: lines of one row group together, never with another row. */
  id: string;
  /** The line's original keys (before the edit). */
  keys: InvoiceLineEditKeys;
  description?: string;
  rateMinor?: string;
  billedMinutes?: number;
}>;

export class InvoiceLineEditValidationError extends Error {}

const MAX_LINE_EDITS = 500;
const MAX_SOURCE_IDS = 2000;
const MAX_RATE_MINOR = 100_000_000n;
const MAX_BILLED_MINUTES = 10_000_000;
const KEY_PATTERN = /^[hwd]\|[^\p{Cc}]{1,600}$/u;
const SOURCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_:.-]{0,399}$/u;
const LAYOUTS: readonly InvoiceLineEditLayout[] = ['hour_type', 'worker', 'detailed'];

/** Validates the composer's row edits (shape only; matching happens in the engine). */
export function resolveLineEdits(input: ReadonlyArray<InvoiceLineEditInput> | null | undefined): ResolvedLineEdit[] {
  if (!input) return [];
  if (!Array.isArray(input)) throw new InvoiceLineEditValidationError('Invoice line changes are invalid');
  if (input.length > MAX_LINE_EDITS) throw new InvoiceLineEditValidationError('Too many invoice line changes');
  const edits: ResolvedLineEdit[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    if (!item || typeof item.key !== 'string' || !KEY_PATTERN.test(item.key))
      throw new InvoiceLineEditValidationError('Invoice line change is invalid');
    if (!LAYOUTS.includes(item.layout)) throw new InvoiceLineEditValidationError('Invoice line change is invalid');
    const sourceIds: string[] = [...new Set<string>(Array.from(item.sourceIds ?? [] as readonly unknown[], (id: unknown) => String(id)))].sort();
    if (sourceIds.length > MAX_SOURCE_IDS || sourceIds.some((id) => !SOURCE_PATTERN.test(id)))
      throw new InvoiceLineEditValidationError('Invoice line change is invalid');
    let description: string | null = null;
    if (item.description !== undefined && item.description !== null) {
      if (typeof item.description !== 'string') throw new InvoiceLineEditValidationError('Enter a description of 1 to 500 characters.');
      description = item.description.replace(/\s+/gu, ' ').trim();
      if (!description || description.length > 500)
        throw new InvoiceLineEditValidationError('Enter a description of 1 to 500 characters.');
    }
    let rateMinor: bigint | null = null;
    if (item.rateMinor !== undefined && item.rateMinor !== null) {
      if (!/^\d{1,12}$/u.test(String(item.rateMinor)))
        throw new InvoiceLineEditValidationError('Enter the rate as an amount, for example 85.00.');
      rateMinor = BigInt(item.rateMinor);
      if (rateMinor > MAX_RATE_MINOR) throw new InvoiceLineEditValidationError('Invoice override rate is too high');
    }
    let billedMinutes: number | null = null;
    if (item.billedMinutes !== undefined && item.billedMinutes !== null) {
      if (!Number.isSafeInteger(item.billedMinutes) || item.billedMinutes < 0 || item.billedMinutes > MAX_BILLED_MINUTES)
        throw new InvoiceLineEditValidationError('Billed hours must be zero or more');
      billedMinutes = item.billedMinutes;
    }
    if (description === null && rateMinor === null && billedMinutes === null) continue;
    const identity = `${item.key}\u0000${sourceIds.join(',')}`;
    if (seen.has(identity)) throw new InvoiceLineEditValidationError('The same invoice line was changed twice');
    seen.add(identity);
    edits.push({ key: item.key, layout: item.layout, sourceIds, description, rateMinor, billedMinutes });
  }
  return edits;
}

/** JSON-safe form (draft snapshot `lineEdits`, the composer echo, audit). */
export function describeLineEdits(edits: readonly ResolvedLineEdit[]) {
  return edits.map((edit) => ({
    key: edit.key,
    layout: edit.layout,
    sourceIds: [...edit.sourceIds],
    ...(edit.description !== null ? { description: edit.description } : {}),
    ...(edit.rateMinor !== null ? { rateMinor: edit.rateMinor.toString() } : {}),
    ...(edit.billedMinutes !== null ? { billedMinutes: edit.billedMinutes } : {}),
  }));
}

/** The edits recorded in an invoice snapshot (invalid or absent: none). */
export function lineEditsFromSnapshot(snapshotJson: unknown): ResolvedLineEdit[] {
  if (typeof snapshotJson !== 'string' || !snapshotJson) return [];
  try {
    const parsed = JSON.parse(snapshotJson) as { lineEdits?: unknown };
    return Array.isArray(parsed?.lineEdits) ? resolveLineEdits(parsed.lineEdits as InvoiceLineEditInput[]) : [];
  } catch {
    return [];
  }
}

type LineLike = Readonly<Record<string, unknown>>;

function snapshotOf(line: LineLike): Record<string, unknown> {
  const raw = line.snapshot_json ?? line.snapshotJson;
  if (typeof raw === 'string' && raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

const text = (value: unknown): string => (value === undefined || value === null ? '' : String(value));

/** The edit marker of a stored line (absent: not edited on the composer). */
export function lineRowEdit(line: LineLike): InvoiceLineRowEdit | null {
  const value = snapshotOf(line).rowEdit as Partial<InvoiceLineRowEdit> | undefined;
  if (!value || typeof value !== 'object' || typeof value.key !== 'string' || typeof value.id !== 'string') return null;
  if (!value.keys || typeof value.keys !== 'object') return null;
  return value as InvoiceLineRowEdit;
}

export function hourTypeEditKey(hoursLabel: unknown, unit: unknown, unitPriceMinor: unknown): string {
  return `h|${text(hoursLabel)}|${text(unit) || 'hourly'}|${text(unitPriceMinor)}`;
}

export function workerEditKey(workerId: unknown, category: unknown, unit: unknown, unitPriceMinor: unknown): string {
  return `w|${text(workerId)}|${text(category)}|${text(unit) || 'hourly'}|${text(unitPriceMinor)}`;
}

/** The three keys of one stored time line (its original ones when it was edited). */
export function invoiceLineEditKeys(line: LineLike): InvoiceLineEditKeys {
  const marker = lineRowEdit(line);
  if (marker) return marker.keys;
  const snapshot = snapshotOf(line);
  const price = line.unit_price_minor ?? line.unitPriceMinor;
  const unit = text(snapshot.customerBillingUnit) || 'hourly';
  const category = billedHoursKey(
    text(snapshot.category),
    text(snapshot.commercialCategory ?? snapshot.category) || 'regular',
  );
  const sourceId = text(line.source_id ?? line.sourceId);
  return {
    hour_type: hourTypeEditKey(snapshot.hoursLabel, unit, price),
    worker: workerEditKey(snapshot.worker_id, category, unit, price),
    detailed: `d|${sourceId}|${text(snapshot.commercialCategory ?? snapshot.category)}|${text(snapshot.commercialSliceIndex ?? 0)}`,
  };
}

/** Minutes of an hourly line (quantity in hours as a fraction). */
export function lineMinutes(line: LineLike): number {
  const numerator = Number(line.quantity_numerator ?? line.quantityNumerator ?? 0);
  const denominator = Number(line.quantity_denominator ?? line.quantityDenominator ?? 1) || 1;
  return Math.round((numerator * 60) / denominator);
}

/**
 * Splits `total` minutes over members in proportion to their minutes (largest remainder), so
 * the parts add up exactly. Same as the composer's `spreadMinutes`.
 */
export function spreadLineMinutes(total: number, members: readonly number[]): number[] {
  if (!members.length) return [];
  const sum = members.reduce((a, b) => a + b, 0);
  if (sum <= 0) return members.map((_, i) => (i === members.length - 1 ? total : 0));
  const raw = members.map((m) => (total * m) / sum);
  const parts = raw.map(Math.floor);
  let left = total - parts.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    parts[i]! += 1;
    left -= 1;
  }
  return parts;
}

const layoutOfKey = (key: string): InvoiceLineEditLayout =>
  key.startsWith('h|') ? 'hour_type' : key.startsWith('w|') ? 'worker' : 'detailed';

export type PlannedLineEdit<T extends LineLike> = Readonly<{
  line: T;
  /** New billed minutes of this line (hourly lines; absent: unchanged). */
  minutes?: number;
  /** New unit price (absent: unchanged). */
  rateMinor?: bigint;
  /** New stored description (worker / detailed rows; absent: unchanged). */
  description?: string;
  marker: InvoiceLineRowEdit;
}>;

/**
 * Which stored time lines each edit changes, and how. A line matches an edit when one of its
 * keys is the edit's key and (when the edit lists records) its source is one of them. Each line
 * takes the first edit that matches it; edits that match nothing are ignored (the row is gone).
 */
export function planLineEdits<T extends LineLike>(
  lines: readonly T[],
  edits: readonly ResolvedLineEdit[],
): PlannedLineEdit<T>[] {
  const claimed = new Set<T>();
  const planned: PlannedLineEdit<T>[] = [];
  const timeLines = lines.filter((line) => text(line.source_type ?? line.sourceType) === 'time');
  for (const edit of edits) {
    const sources = new Set(edit.sourceIds);
    const members = timeLines.filter((line) => {
      if (claimed.has(line)) return false;
      const keys = invoiceLineEditKeys(line);
      if (keys.hour_type !== edit.key && keys.worker !== edit.key && keys.detailed !== edit.key) return false;
      return !sources.size || sources.has(text(line.source_id ?? line.sourceId));
    });
    if (!members.length) continue;
    members.forEach((line) => claimed.add(line));
    const units = new Set(members.map((line) => text(snapshotOf(line).customerBillingUnit) || 'hourly'));
    if (edit.billedMinutes !== null && (units.size !== 1 || !units.has('hourly')))
      throw new InvoiceLineEditValidationError('Hours can be changed on hourly lines only; change the rate instead.');
    const current = members.map(lineMinutes);
    let parts: number[] | null = null;
    if (edit.billedMinutes !== null) {
      const worked = members.reduce(
        (sum, line) => {
          const snapshot = snapshotOf(line);
          return sum + Number(snapshot.workedMinutes ?? snapshot.commercialSliceMinutes ?? lineMinutes(line));
        },
        0,
      );
      if (edit.billedMinutes > Math.ceil(Math.max(worked, current.reduce((a, b) => a + b, 0)) * 1.5))
        throw new InvoiceLineEditValidationError(
          'Billed hours can be at most 1.5 × the hours worked; add a manual line for more',
        );
      parts = spreadLineMinutes(edit.billedMinutes, current);
    }
    const layout = layoutOfKey(edit.key);
    const id = createHash('sha256').update(`${edit.key}\u0000${edit.sourceIds.join(',')}`).digest('hex').slice(0, 16);
    members.forEach((line, index) => {
      const marker: InvoiceLineRowEdit = {
        key: edit.key,
        layout,
        id,
        keys: invoiceLineEditKeys(line),
        ...(edit.description !== null ? { description: edit.description } : {}),
        ...(edit.rateMinor !== null ? { rateMinor: edit.rateMinor.toString() } : {}),
        ...(edit.billedMinutes !== null ? { billedMinutes: edit.billedMinutes } : {}),
      };
      planned.push({
        line,
        ...(parts ? { minutes: parts[index]! } : {}),
        ...(edit.rateMinor !== null ? { rateMinor: edit.rateMinor } : {}),
        // An hour-type row keeps its lines' own wording; the grouped row prints the new label.
        ...(edit.description !== null && layout !== 'hour_type' ? { description: edit.description } : {}),
        marker,
      });
    });
  }
  return planned;
}
