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
  /**
   * Server-side only (never accepted from the browser): the exact billed minutes of each member
   * line, by its detailed key (`d|…`). Written when the edit is first applied over the whole row,
   * so a split-by-PO part or a rebuilt draft bills each line exactly once and never re-spreads
   * the row's total over fewer lines.
   */
  memberMinutes?: Readonly<Record<string, number>> | null;
}>;

export type ResolvedLineEdit = Readonly<{
  key: string;
  layout: InvoiceLineEditLayout;
  sourceIds: readonly string[];
  description: string | null;
  rateMinor: bigint | null;
  billedMinutes: number | null;
  /** See `InvoiceLineEditInput.memberMinutes`; null: not pinned yet (spread on apply). */
  memberMinutes: Readonly<Record<string, number>> | null;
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
    let memberMinutes: Record<string, number> | null = null;
    if (billedMinutes !== null && item.memberMinutes !== undefined && item.memberMinutes !== null) {
      const entries = typeof item.memberMinutes === 'object' && !Array.isArray(item.memberMinutes)
        ? (Object.entries(item.memberMinutes) as Array<[string, unknown]>)
        : null;
      if (!entries || entries.length > MAX_SOURCE_IDS * 4 || entries.some(([key, value]) =>
        !key.startsWith('d|') || !KEY_PATTERN.test(key) || typeof value !== 'number' || !Number.isSafeInteger(value) ||
        value < 0 || value > MAX_BILLED_MINUTES))
        throw new InvoiceLineEditValidationError('Invoice line change is invalid');
      memberMinutes = Object.fromEntries(
        entries.map(([key, value]) => [key, value as number] as const).sort(([a], [b]) => a.localeCompare(b)),
      );
    }
    if (description === null && rateMinor === null && billedMinutes === null) continue;
    const identity = `${item.key}\u0000${sourceIds.join(',')}`;
    if (seen.has(identity)) throw new InvoiceLineEditValidationError('The same invoice line was changed twice');
    seen.add(identity);
    edits.push({ key: item.key, layout: item.layout, sourceIds, description, rateMinor, billedMinutes, memberMinutes });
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
    ...(edit.billedMinutes !== null && edit.memberMinutes ? { memberMinutes: { ...edit.memberMinutes } } : {}),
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
  /** The edit this line is a member of. */
  edit: ResolvedLineEdit;
}>;

const DAY_PREFIX = /^\d{4}-\d{2}-\d{2} · /u;

const editId = (edit: ResolvedLineEdit) =>
  createHash('sha256').update(`${edit.key}\u0000${edit.sourceIds.join(',')}`).digest('hex').slice(0, 16);

/** Whether `members` are exactly the records the edit lists (no list: any). */
function sameRecords(members: readonly LineLike[], edit: ResolvedLineEdit): boolean {
  if (!edit.sourceIds.length) return true;
  const memberSources = new Set(members.map((line) => text(line.source_id ?? line.sourceId)));
  return memberSources.size === edit.sourceIds.length && edit.sourceIds.every((id) => memberSources.has(id));
}

/** Lines of `lines` that are members of `edit` (same matching as `planLineEdits`). */
function membersOf<T extends LineLike>(lines: readonly T[], edit: ResolvedLineEdit, claimed?: ReadonlySet<T>): T[] {
  const sources = new Set(edit.sourceIds);
  return lines.filter((line) => {
    if (claimed?.has(line)) return false;
    if (text(line.source_type ?? line.sourceType) !== 'time') return false;
    const keys = invoiceLineEditKeys(line);
    if (keys.hour_type !== edit.key && keys.worker !== edit.key && keys.detailed !== edit.key) return false;
    return !sources.size || sources.has(text(line.source_id ?? line.sourceId));
  });
}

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
  for (const edit of edits) {
    const members = membersOf(lines, edit, claimed);
    if (!members.length) continue;
    members.forEach((line) => claimed.add(line));
    const units = new Set(members.map((line) => text(snapshotOf(line).customerBillingUnit) || 'hourly'));
    if (edit.billedMinutes !== null && (units.size !== 1 || !units.has('hourly')))
      throw new InvoiceLineEditValidationError('Hours can be changed on hourly lines only; change the rate instead.');
    const current = members.map(lineMinutes);
    const workedOf = (line: T) => {
      const snapshot = snapshotOf(line);
      return Number(snapshot.workedMinutes ?? snapshot.commercialSliceMinutes ?? lineMinutes(line));
    };
    let parts: Array<number | undefined> | null = null;
    if (edit.billedMinutes !== null && edit.memberMinutes) {
      // Pinned when first applied over the whole row: each line keeps its own share (a PO part
      // or a rebuilt draft never re-spreads the row's total over fewer lines). A line without a
      // pinned share (its hours were changed on the draft page since) keeps its priced minutes.
      const pinned = edit.memberMinutes;
      parts = members.map((line) => pinned[invoiceLineEditKeys(line).detailed]);
      const pinnedIndexes = parts.flatMap((value, index) => (value === undefined ? [] : [index]));
      const sum = pinnedIndexes.reduce((total, index) => total + parts![index]!, 0);
      const worked = pinnedIndexes.reduce((total, index) => total + workedOf(members[index]!), 0);
      const base = pinnedIndexes.reduce((total, index) => total + current[index]!, 0);
      // Largest-remainder rounding can put one minute more on a line than its exact share.
      if (sum > Math.ceil(Math.max(worked, base) * 1.5) + pinnedIndexes.length)
        throw new InvoiceLineEditValidationError(
          'Billed hours can be at most 1.5 × the hours worked; add a manual line for more',
        );
    } else if (edit.billedMinutes !== null && sameRecords(members, edit)) {
      // First application over the whole row: spread its total once, in proportion. (A row that
      // no longer adds up exactly the records it was edited with — one was left out or
      // returned since — keeps its priced hours: its total is never re-spread over fewer lines,
      // and the screen shows the hours it really bills.)
      const worked = members.reduce((sum, line) => sum + workedOf(line), 0);
      if (edit.billedMinutes > Math.ceil(Math.max(worked, current.reduce((a, b) => a + b, 0)) * 1.5))
        throw new InvoiceLineEditValidationError(
          'Billed hours can be at most 1.5 × the hours worked; add a manual line for more',
        );
      parts = spreadLineMinutes(edit.billedMinutes, current);
    }
    const layout = layoutOfKey(edit.key);
    const id = editId(edit);
    const appliedMinutes = parts
      ? parts.reduce<number>((total, value, index) => total + (value ?? current[index]!), 0)
      : null;
    members.forEach((line, index) => {
      const marker: InvoiceLineRowEdit = {
        key: edit.key,
        layout,
        id,
        keys: invoiceLineEditKeys(line),
        ...(edit.description !== null ? { description: edit.description } : {}),
        ...(edit.rateMinor !== null ? { rateMinor: edit.rateMinor.toString() } : {}),
        // The row's hours on THIS invoice (a split-by-PO part bills its own share).
        ...(appliedMinutes !== null ? { billedMinutes: appliedMinutes } : {}),
      };
      // A worker row shown in the "per day and worker" layout prints one line per day: each
      // keeps its date in front of the typed text.
      const day = layout === 'worker' && edit.layout === 'detailed'
        ? (DAY_PREFIX.exec(text(line.description))?.[0] ?? '')
        : '';
      const minutes = parts ? parts[index] : undefined;
      planned.push({
        line,
        ...(minutes !== undefined ? { minutes } : {}),
        ...(edit.rateMinor !== null ? { rateMinor: edit.rateMinor } : {}),
        // An hour-type row keeps its lines' own wording; the grouped row prints the new label.
        ...(edit.description !== null && layout !== 'hour_type' ? { description: `${day}${edit.description}` } : {}),
        marker,
        edit,
      });
    });
  }
  return planned;
}

/**
 * The edits as they were applied, to store with the draft (snapshot `lineEdits`): only the
 * edits that changed a line of this invoice, each narrowed to the records it changed here,
 * with the billed minutes of every member line pinned (see `memberMinutes`). Edits of rows
 * that are not on this invoice (removed, another PO part) are not kept.
 */
export function appliedLineEdits<T extends LineLike>(planned: readonly PlannedLineEdit<T>[]): ResolvedLineEdit[] {
  const byEdit = new Map<ResolvedLineEdit, PlannedLineEdit<T>[]>();
  for (const item of planned) byEdit.set(item.edit, [...(byEdit.get(item.edit) ?? []), item]);
  return [...byEdit.entries()].map(([edit, items]) => {
    const sourceIds = edit.sourceIds.length
      ? [...new Set(items.map((item) => text(item.line.source_id ?? item.line.sourceId)))].sort()
      : [];
    if (edit.billedMinutes === null) return { ...edit, sourceIds };
    const memberMinutes: Record<string, number> = {};
    for (const item of items)
      if (item.minutes !== undefined) memberMinutes[invoiceLineEditKeys(item.line).detailed] = item.minutes;
    const billedMinutes = Object.values(memberMinutes).reduce((a, b) => a + b, 0);
    return Object.keys(memberMinutes).length
      ? { ...edit, sourceIds, billedMinutes, memberMinutes }
      : { ...edit, sourceIds, billedMinutes: null, memberMinutes: null };
  }).filter((edit) => edit.description !== null || edit.rateMinor !== null || edit.billedMinutes !== null);
}

/**
 * The edits in force pinned over `lines` (the whole invoice they were previewed on), so the
 * same edits can be applied to a subset of those lines (a split-by-PO part) without spreading a
 * row's billed hours again.
 */
export function pinLineEdits(lines: readonly LineLike[], edits: readonly ResolvedLineEdit[]): ResolvedLineEdit[] {
  const pinned = new Map<ResolvedLineEdit, Record<string, number>>();
  const claimed = new Set<LineLike>();
  for (const edit of edits) {
    const members = membersOf(lines, edit, claimed);
    members.forEach((line) => claimed.add(line));
    if (edit.billedMinutes === null || edit.memberMinutes) continue;
    const id = editId(edit);
    const minutes: Record<string, number> = {};
    for (const line of members)
      if (lineRowEdit(line)?.id === id) minutes[invoiceLineEditKeys(line).detailed] = lineMinutes(line);
    if (Object.keys(minutes).length) pinned.set(edit, minutes);
  }
  return edits.map((edit) => (pinned.has(edit) ? { ...edit, memberMinutes: pinned.get(edit)! } : edit));
}

/**
 * A draft-page change of one person's rate or hours wins over the New invoice row edit it
 * touches (`lines`: the draft's current lines; `changed`: the lines of the edited person and
 * category). A rate change takes those records out of the row edit; an hours change only
 * drops their pinned hours (the row's description and rate still apply).
 */
export function rebaseLineEdits(
  lines: readonly LineLike[],
  edits: readonly ResolvedLineEdit[],
  changed: readonly LineLike[],
  change: Readonly<{ rate: boolean; hours: boolean }>,
): ResolvedLineEdit[] {
  if (!change.rate && !change.hours) return [...edits];
  const pinnedEdits = pinLineEdits(lines, edits);
  const touched = new Set(changed);
  const claimed = new Set<LineLike>();
  const result: ResolvedLineEdit[] = [];
  for (const edit of pinnedEdits) {
    const members = membersOf(lines, edit, claimed);
    members.forEach((line) => claimed.add(line));
    const hit = members.filter((line) => touched.has(line));
    if (!hit.length) {
      result.push(edit);
      continue;
    }
    const hitKeys = new Set(hit.map((line) => invoiceLineEditKeys(line).detailed));
    let sourceIds = edit.sourceIds.length
      ? [...edit.sourceIds]
      : [...new Set(members.map((line) => text(line.source_id ?? line.sourceId)))].sort();
    if (change.rate) {
      const hitSources = new Set(hit.map((line) => text(line.source_id ?? line.sourceId)));
      sourceIds = sourceIds.filter((id) => !hitSources.has(id));
    }
    let memberMinutes = edit.memberMinutes;
    let billedMinutes = edit.billedMinutes;
    if (memberMinutes) {
      memberMinutes = Object.fromEntries(Object.entries(memberMinutes).filter(([key]) => !hitKeys.has(key)));
      billedMinutes = Object.values(memberMinutes).reduce((a, b) => a + b, 0);
      if (!Object.keys(memberMinutes).length) {
        memberMinutes = null;
        billedMinutes = null;
      }
    }
    if (!sourceIds.length) continue;
    const next = { ...edit, sourceIds, memberMinutes, billedMinutes };
    if (next.description === null && next.rateMinor === null && next.billedMinutes === null) continue;
    result.push(next);
  }
  return result;
}
