import { currentExpenseSql } from '../expenses/current-expense.ts';
import type { DatabaseSync } from 'node:sqlite';
import { AssignmentExtrasResolver } from '../commercial/assignment-extras.ts';
import { extraItemKey, extraItemLabel } from '../commercial/extra-items.ts';
import type { ResolvedExtraAdjustment } from './invoice-line-overrides.ts';

/**
 * Nights (units) of an Extras item counted by quantity, added to or removed from one invoice
 * (owner decision 2026-12-05: the hotel allowance is counted by nights).
 *
 * The client side of such an item is billed from the worker's expense: "Hotel · 5 nights x
 * 100.00" (quantity x the item's client unit, `expense.assignment_extra_item_id`). On one
 * invoice the owner can change that count, with an optional note (stored in
 * `invoice_extra_adjustment`, see `QUANTITY_TOKEN`):
 *
 * - Added nights are their own line "Hotel allowance · Name · +1 night x 100.00", on this
 *   invoice only: a refreshed draft rebuilds the same line, a later invoice never sees it.
 * - Removed nights reduce the expense line(s) of this invoice (latest expense first; the
 *   line keeps `originalSubtotalMinor`, so the commercial manifest records the rest as not
 *   allocated). They stay open: the next invoice of the project carries them back as
 *   "Hotel allowance · Name · 1 night carried x 100.00", at the same client unit. A carried
 *   night is on one live invoice at a time (void / cancelled / superseded invoices release
 *   their removals and carries), so it is never billed twice.
 */

/** Encoding of a quantity in `invoice_extra_adjustment.add_units_json` / `remove_units_json`. */
export const QUANTITY_TOKEN_PREFIX = 'q:';
export const MAX_ADJUSTED_QUANTITY = 99;

export function quantityToken(quantity: number): string {
  return `${QUANTITY_TOKEN_PREFIX}${quantity}`;
}

/** The quantity stored in a units array (`["q:2"]`), or 0. Days and months are ignored. */
export function quantityFromUnits(values: readonly unknown[]): number {
  for (const value of values)
    if (typeof value === 'string' && value.startsWith(QUANTITY_TOKEN_PREFIX)) {
      const quantity = Number(value.slice(QUANTITY_TOKEN_PREFIX.length));
      if (Number.isSafeInteger(quantity) && quantity > 0 && quantity <= MAX_ADJUSTED_QUANTITY) return quantity;
    }
  return 0;
}

/** The word of one unit of an item counted by quantity: nights for a hotel. */
export function quantityUnitWord(itemKind: string | null | undefined, count: number): string {
  if (itemKind === 'hotel') return count === 1 ? 'night' : 'nights';
  return count === 1 ? 'unit' : 'units';
}

export type NightLineKind = 'added' | 'carried';

export type NightLine = Readonly<{
  kind: NightLineKind;
  workerId: string;
  itemKey: string;
  itemKind: string;
  itemName: string | null;
  itemId: string | null;
  quantity: number;
  unitMinor: bigint;
  amountMinor: bigint;
}>;

export type NightsRemoved = Readonly<{
  removed: number;
  workerId: string;
  itemKind: string;
  itemName: string | null;
  itemId: string;
}>;

export type NightsPlan = Readonly<{
  /** Nights taken off each item-priced expense line of this invoice. */
  reduce: ReadonlyMap<string, NightsRemoved>;
  /** Lines to add: owner-added nights and nights carried from an earlier invoice. */
  lines: readonly NightLine[];
}>;

const EMPTY: NightsPlan = { reduce: new Map(), lines: [] };

type BaseRow = {
  id: string;
  worker_id: string;
  spent_on: string;
  quantity: number;
  billed: string | null;
  item_id: string;
  kind: string;
  name: string | null;
};

type Group = {
  workerId: string;
  itemKey: string;
  itemKind: string;
  itemName: string | null;
  itemId: string | null;
  unitMinor: bigint | null;
  latest: string;
  expenses: Array<{ id: string; spentOn: string; quantity: number; itemId: string }>;
  carried: Map<string, number>;
};

function groupKey(workerId: string, itemKey: string): string {
  return `${workerId}\u0000${itemKey}`;
}

export class InvoiceNightsError extends Error {}

/** Nights carried / removed on other live invoices of the project, per person, item and unit. */
function openNights(sqlite: DatabaseSync, projectId: string, invoiceId: string, currency: string) {
  const rows = sqlite
    .prepare(
      `SELECT line.snapshot_json snapshot FROM invoice_line line JOIN invoice ON invoice.id=line.invoice_id
        WHERE invoice.project_id=? AND invoice.id<>? AND invoice.currency=?
          AND invoice.state NOT IN ('void','cancelled','superseded')
          AND (json_extract(line.snapshot_json,'$.nightsKind')='carried'
               OR json_extract(line.snapshot_json,'$.nightsLeftOpen') IS NOT NULL)`,
    )
    .all(projectId, invoiceId, currency) as Array<{ snapshot: string }>;
  const open = new Map<string, { workerId: string; itemKey: string; itemKind: string; itemName: string | null; itemId: string | null; units: Map<string, number> }>();
  for (const row of rows) {
    let snapshot: Record<string, unknown>;
    try {
      snapshot = JSON.parse(row.snapshot) as Record<string, unknown>;
    } catch {
      continue;
    }
    const workerId = String(snapshot.nightsWorkerId ?? snapshot.workerId ?? '');
    const itemKind = String(snapshot.nightsItemKind ?? '');
    const itemName = typeof snapshot.nightsItemName === 'string' ? snapshot.nightsItemName : null;
    const unit = String(snapshot.nightsUnitMinor ?? '');
    if (!workerId || !itemKind || !/^\d+$/u.test(unit)) continue;
    const itemKey = extraItemKey({ kind: itemKind, name: itemName });
    const key = groupKey(workerId, itemKey);
    const entry = open.get(key) ?? { workerId, itemKey, itemKind, itemName, itemId: null, units: new Map() };
    entry.itemId = typeof snapshot.nightsItemId === 'string' ? snapshot.nightsItemId : entry.itemId;
    const left = Number(snapshot.nightsLeftOpen ?? 0);
    const carried = snapshot.nightsKind === 'carried' ? Number(snapshot.nightsQuantity ?? 0) : 0;
    entry.units.set(unit, (entry.units.get(unit) ?? 0) + (Number.isFinite(left) ? left : 0) - (Number.isFinite(carried) ? carried : 0));
    open.set(key, entry);
  }
  return open;
}

/** The person's item (by key) counted by quantity with a client unit, latest day of the period first. */
function itemInPeriod(
  sqlite: DatabaseSync,
  input: Readonly<{ projectId: string; workerId: string; itemKey: string; periodStart: string; periodEnd: string; currency: string }>,
) {
  const resolver = new AssignmentExtrasResolver(sqlite, input.projectId);
  if (resolver.none) return null;
  const day = new Date(`${input.periodEnd}T00:00:00Z`);
  const first = new Date(`${input.periodStart}T00:00:00Z`);
  for (let guard = 0; day >= first && guard < 400; guard += 1) {
    const date = day.toISOString().slice(0, 10);
    const extras = resolver.on(input.workerId, date);
    const item = extras?.items.find(
      (candidate) =>
        extraItemKey(candidate) === input.itemKey &&
        candidate.counted === 'quantity' &&
        candidate.clientUnitMinor !== null &&
        BigInt(candidate.clientUnitMinor) > 0n,
    );
    if (extras && item && extras.currency === input.currency)
      return { id: item.id.startsWith('legacy:') ? null : item.id, unitMinor: BigInt(item.clientUnitMinor!) };
    day.setUTCDate(day.getUTCDate() - 1);
  }
  return null;
}

/**
 * What the nights adjustments and the carried nights do to one invoice. `expenseIds` are the
 * expenses billed on it; `adjustments` are the invoice's days/nights adjustments (only the
 * quantity ones are read here).
 */
export function planInvoiceNights(
  sqlite: DatabaseSync,
  input: Readonly<{
    projectId: string;
    invoiceId: string;
    currency: string;
    periodStart: string;
    periodEnd: string;
    expenseIds: readonly string[];
    adjustments: readonly ResolvedExtraAdjustment[];
  }>,
): NightsPlan {
  const quantityAdjustments = input.adjustments.filter((item) => item.addQuantity || item.removeQuantity);
  const hasNightLines = Boolean(
    sqlite
      .prepare(
        `SELECT 1 FROM invoice_line line JOIN invoice ON invoice.id=line.invoice_id
          WHERE invoice.project_id=? AND invoice.id<>?
            AND (json_extract(line.snapshot_json,'$.nightsKind') IS NOT NULL
                 OR json_extract(line.snapshot_json,'$.nightsLeftOpen') IS NOT NULL) LIMIT 1`,
      )
      .get(input.projectId, input.invoiceId),
  );
  if (!quantityAdjustments.length && !hasNightLines) return EMPTY;

  const groups = new Map<string, Group>();
  const group = (workerId: string, itemKind: string, itemName: string | null) => {
    const itemKey = extraItemKey({ kind: itemKind, name: itemName });
    const key = groupKey(workerId, itemKey);
    let entry = groups.get(key);
    if (!entry) {
      entry = {
        workerId,
        itemKey,
        itemKind,
        itemName: itemKind === 'other' ? itemName : null,
        itemId: null,
        unitMinor: null,
        latest: '',
        expenses: [],
        carried: new Map(),
      };
      groups.set(key, entry);
    }
    return entry;
  };

  // Item-priced expenses on this invoice (quantity x the item's client unit).
  const ids = [...new Set(input.expenseIds)];
  for (let start = 0; start < ids.length; start += 500) {
    const chunk = ids.slice(start, start + 500);
    const rows = sqlite
      .prepare(
        `SELECT e.id,e.worker_id,e.spent_on,e.quantity,CAST(e.billing_amount_minor AS TEXT) billed,
                i.id item_id,i.kind,i.name
           FROM ${currentExpenseSql(sqlite)} e JOIN assignment_extra_item i ON i.id=e.assignment_extra_item_id
          WHERE e.id IN (${chunk.map(() => '?').join(',')}) AND e.quantity IS NOT NULL AND e.quantity>0
            AND i.counted='quantity'`,
      )
      .all(...chunk) as BaseRow[];
    for (const row of rows) {
      if (row.billed === null || BigInt(row.billed) % BigInt(row.quantity) !== 0n) continue;
      const entry = group(row.worker_id, row.kind, row.name);
      entry.expenses.push({ id: row.id, spentOn: row.spent_on, quantity: row.quantity, itemId: row.item_id });
      const unit = BigInt(row.billed) / BigInt(row.quantity);
      // The unit of the latest expense prices added nights.
      if (entry.unitMinor === null || row.spent_on >= entry.latest) {
        entry.latest = row.spent_on;
        entry.unitMinor = unit;
        entry.itemId = row.item_id;
      }
    }
  }

  // Nights removed from an earlier live invoice and not carried yet.
  for (const open of openNights(sqlite, input.projectId, input.invoiceId, input.currency).values()) {
    for (const [unit, nights] of open.units) {
      if (nights <= 0) continue;
      const entry = group(open.workerId, open.itemKind, open.itemName);
      entry.carried.set(unit, (entry.carried.get(unit) ?? 0) + nights);
      entry.itemId ??= open.itemId;
    }
  }

  const reduce = new Map<string, NightsRemoved>();
  const lines: NightLine[] = [];
  for (const adjustment of quantityAdjustments) {
    const itemKey = extraItemKey({ kind: adjustment.itemKind, name: adjustment.itemName });
    const entry = group(adjustment.workerId, adjustment.itemKind, adjustment.itemName);
    const label = extraItemLabel({ kind: adjustment.itemKind, name: adjustment.itemName });
    const added = adjustment.addQuantity ?? 0;
    const removed = adjustment.removeQuantity ?? 0;
    if (added > 0) {
      let unitMinor = entry.unitMinor;
      let itemId = entry.itemId;
      if (unitMinor === null) {
        const item = itemInPeriod(sqlite, {
          projectId: input.projectId,
          workerId: adjustment.workerId,
          itemKey,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          currency: input.currency,
        });
        if (!item)
          throw new InvoiceNightsError(
            `This person has no ${label} counted by ${quantityUnitWord(adjustment.itemKind, 2)} in this period`,
          );
        unitMinor = item.unitMinor;
        itemId = item.id;
      }
      lines.push({
        kind: 'added',
        workerId: adjustment.workerId,
        itemKey,
        itemKind: entry.itemKind,
        itemName: entry.itemName,
        itemId,
        quantity: added,
        unitMinor,
        amountMinor: unitMinor * BigInt(added),
      });
    }
    if (removed > 0) {
      const carriedTotal = [...entry.carried.values()].reduce((sum, value) => sum + value, 0);
      const onInvoice = entry.expenses.reduce((sum, expense) => sum + expense.quantity, 0) + carriedTotal;
      if (removed > onInvoice)
        throw new InvoiceNightsError(
          `Only ${onInvoice} ${quantityUnitWord(adjustment.itemKind, onInvoice)} of ${label} are on this invoice`,
        );
      // Carried nights are taken off first (they stay open), then the latest expenses.
      let left = removed;
      for (const [unit, nights] of [...entry.carried].sort((a, b) => a[0].localeCompare(b[0]))) {
        const take = Math.min(nights, left);
        entry.carried.set(unit, nights - take);
        left -= take;
        if (!left) break;
      }
      for (const expense of [...entry.expenses].sort(
        (a, b) => b.spentOn.localeCompare(a.spentOn) || b.id.localeCompare(a.id),
      )) {
        if (!left) break;
        const take = Math.min(expense.quantity, left);
        reduce.set(expense.id, {
          removed: take,
          workerId: entry.workerId,
          itemKind: entry.itemKind,
          itemName: entry.itemName,
          itemId: expense.itemId,
        });
        left -= take;
      }
    }
  }
  for (const entry of groups.values())
    for (const [unit, nights] of [...entry.carried].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (nights <= 0) continue;
      const unitMinor = BigInt(unit);
      lines.push({
        kind: 'carried',
        workerId: entry.workerId,
        itemKey: entry.itemKey,
        itemKind: entry.itemKind,
        itemName: entry.itemName,
        itemId: entry.itemId,
        quantity: nights,
        unitMinor,
        amountMinor: unitMinor * BigInt(nights),
      });
    }
  lines.sort(
    (a, b) =>
      a.workerId.localeCompare(b.workerId) ||
      a.itemKey.localeCompare(b.itemKey) ||
      a.kind.localeCompare(b.kind) ||
      (a.unitMinor < b.unitMinor ? -1 : a.unitMinor > b.unitMinor ? 1 : 0),
  );
  return { reduce, lines };
}

/** "5 nights x 100.00" / "1 night x 80.00": the count with its unit word. */
export function quantityText(itemKind: string | null | undefined, quantity: number, unitText: string): string {
  return `${quantity} ${quantityUnitWord(itemKind, quantity)} x ${unitText}`;
}

/** Snapshot keys of an item-priced expense line with removed nights (see `openNights`). */
export function reducedExpenseSnapshot(
  input: NightsRemoved & Readonly<{ unitMinor: bigint; originalMinor: bigint }>,
) {
  return {
    originalSubtotalMinor: input.originalMinor.toString(),
    nightsWorkerId: input.workerId,
    nightsItemKind: input.itemKind,
    nightsItemName: input.itemName,
    nightsItemId: input.itemId,
    nightsUnitMinor: input.unitMinor.toString(),
    nightsLeftOpen: input.removed,
  };
}

/** Snapshot of an added / carried nights line. */
export function nightLineSnapshot(line: NightLine, projectId: string) {
  return {
    projectId,
    workerId: line.workerId,
    nightsKind: line.kind,
    nightsWorkerId: line.workerId,
    nightsItemKind: line.itemKind,
    nightsItemName: line.itemName,
    nightsItemId: line.itemId,
    nightsQuantity: line.quantity,
    nightsUnitMinor: line.unitMinor.toString(),
    rateMinor: line.unitMinor.toString(),
    amountMinor: line.amountMinor.toString(),
  };
}

export function nightLineSourceId(line: NightLine, projectId: string): string {
  return `${projectId}:${line.workerId}:nights:${line.itemKey}:${line.kind}:${line.unitMinor}`;
}
