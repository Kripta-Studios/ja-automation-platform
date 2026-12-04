import type { DatabaseSync } from 'node:sqlite';
import { ValidationError } from '../../repository.ts';
import { AssignmentExtrasResolver } from '../commercial/assignment-extras.ts';

/**
 * Plan 02 sections 10 and 11 (R1): expense quantity x unit on both sides, and the worker
 * claim vs per diem cover.
 *
 * - An expense may carry a quantity (1 to 999 on the forms) and the amount of one unit; the
 *   stored amount is then exactly quantity x unit (migration 0102 trigger). Old rows keep
 *   both NULL and behave as quantity 1.
 * - Client side: when the person's Extras item in force on the expense day is counted by
 *   quantity, lists the expense category in "Replaces worker claims for" and has a client
 *   unit, the client line is the same quantity x the client unit, in the project currency.
 *   Otherwise the expense is charged at cost (if the rule says so).
 * - A claim in a category replaced by an item billed per day (or the client per diem) is
 *   never charged to the client on top of it. Paying the worker the claim or the per diem is
 *   the owner's choice (audited `expense.claim_cover_choice`), never automatic.
 */

export const QUANTITY_FORM_MAX = 999;
export const QUANTITY_DB_MAX = 9999;

/** Categories the legacy per diem in Extras (no named item) replaces. */
export const PER_DIEM_COVERED_CATEGORIES: ReadonlySet<string> = new Set(['meals', 'per_diem']);

export type ExpenseQuantity = Readonly<{ quantity: number; unitAmountMinor: bigint }>;

/**
 * Validates an expense quantity against its total. Both absent: a single-amount expense
 * (unchanged meaning). Otherwise the quantity is a whole number in range and the amount is
 * exactly quantity x unit, never rounded.
 */
export function normalizeExpenseQuantity(
  amountMinor: bigint,
  quantity: number | null | undefined,
  unitAmountMinor: bigint | null | undefined,
  max = QUANTITY_DB_MAX,
): ExpenseQuantity | null {
  const hasQuantity = quantity !== null && quantity !== undefined;
  const hasUnit = unitAmountMinor !== null && unitAmountMinor !== undefined;
  if (!hasQuantity && !hasUnit) return null;
  if (!hasQuantity || !hasUnit)
    throw new ValidationError('Expense amount must equal quantity x unit amount');
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > max)
    throw new ValidationError(`Expense quantity must be a whole number from 1 to ${max}`);
  if (unitAmountMinor <= 0n) throw new ValidationError('Expense amount must be positive');
  if (BigInt(quantity) * unitAmountMinor !== amountMinor)
    throw new ValidationError('Expense amount must equal quantity x unit amount');
  return { quantity, unitAmountMinor };
}

export type ExtraItemFacts = Readonly<{
  id: string;
  kind: string;
  name: string | null;
  counted: 'day' | 'month' | 'quantity';
  clientUnitMinor: string | null;
  workerUnitMinor: string | null;
  replaces: readonly string[];
  /** Currency of the client unit (the Extras version currency). */
  currency: string;
  /** Currency of the worker unit (NULL on the version: same as `currency`). */
  workerCurrency: string;
}>;

function hasItemTable(sqlite: DatabaseSync): boolean {
  return Boolean(
    sqlite
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='assignment_extra_item'")
      .get(),
  );
}

function parseCategories(json: string): string[] {
  try {
    const value = JSON.parse(json) as unknown;
    return Array.isArray(value) ? value.filter((entry) => typeof entry === 'string') : [];
  } catch {
    return [];
  }
}

type DayKey = Readonly<{ projectId: string; workerId: string; date: string }>;

/** The named Extras items of the person's version in force on the day (read only). */
export function extraItemsOn(sqlite: DatabaseSync, key: DayKey): ExtraItemFacts[] {
  if (!hasItemTable(sqlite)) return [];
  const extras = new AssignmentExtrasResolver(sqlite, key.projectId).on(key.workerId, key.date);
  if (!extras) return [];
  const workerCurrency =
    (
      sqlite.prepare('SELECT worker_currency FROM assignment_extra WHERE id=?').get(extras.id) as
        | { worker_currency: string | null }
        | undefined
    )?.worker_currency ?? extras.currency;
  const rows = sqlite
    .prepare(
      `SELECT id,kind,name,counted,CAST(client_unit_minor AS TEXT) client_unit_minor,
              CAST(worker_unit_minor AS TEXT) worker_unit_minor,replaces_categories_json
         FROM assignment_extra_item WHERE assignment_extra_id=? ORDER BY position`,
    )
    .all(extras.id) as Array<{
    id: string;
    kind: string;
    name: string | null;
    counted: 'day' | 'month' | 'quantity';
    client_unit_minor: string | null;
    worker_unit_minor: string | null;
    replaces_categories_json: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    name: row.name,
    counted: row.counted,
    clientUnitMinor: row.client_unit_minor,
    workerUnitMinor: row.worker_unit_minor,
    replaces: parseCategories(row.replaces_categories_json),
    currency: extras.currency,
    workerCurrency,
  }));
}

type ExpenseKey = Readonly<{
  project_id: string;
  worker_id: string;
  spent_on: string;
  category: string;
  quantity: number | null;
}>;

function readExpenseKey(sqlite: DatabaseSync, expenseId: string) {
  return sqlite
    .prepare(
      `SELECT e.id,e.project_id,e.worker_id,e.spent_on,e.category,e.quantity,e.who_paid,
              CAST(e.unit_amount_minor AS TEXT) unit_amount_minor,
              CAST(e.amount_minor AS TEXT) amount_minor,e.currency,p.currency project_currency
         FROM expense e JOIN project p ON p.id=e.project_id WHERE e.id=?`,
    )
    .get(expenseId) as
    | (ExpenseKey & {
        id: string;
        who_paid: string;
        unit_amount_minor: string | null;
        amount_minor: string;
        currency: string;
        project_currency: string;
      })
    | undefined;
}

export type ClientUnitPricing = Readonly<{
  assignmentExtraItemId: string;
  itemKind: string;
  itemName: string | null;
  quantity: number;
  unitMinor: string;
  totalMinor: string;
  currency: string;
}>;

/**
 * Client line of a per-unit expense: same quantity x the client unit of the item that
 * replaces the expense category and is counted by quantity. Null: charged at cost.
 */
export function clientUnitPricingFor(
  sqlite: DatabaseSync,
  expense: ExpenseKey & { project_currency: string },
): ClientUnitPricing | null {
  const item = extraItemsOn(sqlite, {
    projectId: expense.project_id,
    workerId: expense.worker_id,
    date: expense.spent_on,
  }).find(
    (entry) =>
      entry.counted === 'quantity' &&
      entry.clientUnitMinor !== null &&
      entry.replaces.includes(expense.category) &&
      entry.currency === expense.project_currency,
  );
  if (!item || item.clientUnitMinor === null) return null;
  const quantity = expense.quantity ?? 1;
  return {
    assignmentExtraItemId: item.id,
    itemKind: item.kind,
    itemName: item.name,
    quantity,
    unitMinor: item.clientUnitMinor,
    totalMinor: (BigInt(quantity) * BigInt(item.clientUnitMinor)).toString(),
    currency: item.currency,
  };
}

export type ClaimCover = Readonly<{
  /** The item that already charges the client for this day ("Covered by {item}"). */
  client: Readonly<{ itemId: string | null; itemKind: string; itemName: string | null }> | null;
  /** The item that already pays the worker for this day: the owner chooses one payment. */
  worker: Readonly<{
    itemId: string | null;
    itemKind: string;
    itemName: string | null;
    workerUnitMinor: string;
    workerCurrency: string;
  }> | null;
}>;

const NO_COVER: ClaimCover = { client: null, worker: null };

/**
 * Whether a claim falls on a day an Extras item (billed per day or month) or the client per
 * diem already covers, on each side. A claim billed by a quantity item is never "covered":
 * it is the item's own line.
 */
export function claimCoverFor(sqlite: DatabaseSync, expense: ExpenseKey): ClaimCover {
  const key = {
    projectId: expense.project_id,
    workerId: expense.worker_id,
    date: expense.spent_on,
  };
  const items = extraItemsOn(sqlite, key).filter((item) =>
    item.replaces.includes(expense.category),
  );
  if (items.some((item) => item.counted === 'quantity')) return NO_COVER;
  const perDay = items.filter((item) => item.counted !== 'quantity');
  const clientItem = perDay.find((item) => item.clientUnitMinor !== null);
  const workerItem = perDay.find((item) => item.workerUnitMinor !== null);
  let client: ClaimCover['client'] = clientItem
    ? { itemId: clientItem.id, itemKind: clientItem.kind, itemName: clientItem.name }
    : null;
  let worker: ClaimCover['worker'] = workerItem
    ? {
        itemId: workerItem.id,
        itemKind: workerItem.kind,
        itemName: workerItem.name,
        workerUnitMinor: workerItem.workerUnitMinor!,
        workerCurrency: workerItem.workerCurrency,
      }
    : null;
  if ((!client || !worker) && PER_DIEM_COVERED_CATEGORIES.has(expense.category)) {
    // Extras saved before named items: the per diem amounts on the version itself.
    const extras = new AssignmentExtrasResolver(sqlite, expense.project_id).on(
      expense.worker_id,
      expense.spent_on,
    );
    if (!client && extras?.perDiemClientMinor != null && BigInt(extras.perDiemClientMinor) > 0n)
      client = { itemId: null, itemKind: 'per_diem', itemName: null };
    if (!worker && extras?.perDiemWorkerMinor != null && BigInt(extras.perDiemWorkerMinor) > 0n) {
      const workerCurrency =
        (
          sqlite
            .prepare('SELECT worker_currency FROM assignment_extra WHERE id=?')
            .get(extras.id) as { worker_currency: string | null } | undefined
        )?.worker_currency ?? extras.currency;
      worker = {
        itemId: null,
        itemKind: 'per_diem',
        itemName: null,
        workerUnitMinor: extras.perDiemWorkerMinor,
        workerCurrency,
      };
    }
  }
  return { client, worker };
}

export type ClaimCoverChoice = 'per_diem' | 'claim';

/** The owner's latest audited choice for a covered claim (null: not chosen yet). */
export function claimCoverChoice(sqlite: DatabaseSync, expenseId: string): ClaimCoverChoice | null {
  const row = sqlite
    .prepare(
      `SELECT json_extract(details_json,'$.choice') choice FROM audit_event
        WHERE action='expense.claim_cover_choice' AND entity_type='expense' AND entity_id=?
        ORDER BY occurred_at DESC,rowid DESC LIMIT 1`,
    )
    .get(expenseId) as { choice: string | null } | undefined;
  return row?.choice === 'per_diem' || row?.choice === 'claim' ? row.choice : null;
}

/**
 * Worker days whose item worker units are skipped because the owner chose to pay the claim
 * instead ("Pay the claim instead"), each stored with the claim id. Read by the worker pay
 * side; a later "Pay the per diem" on the same claim releases the day again.
 */
export function claimCoverSkippedDays(
  sqlite: DatabaseSync,
  input: Readonly<{ projectId: string; workerId: string }>,
): Array<Readonly<{ expenseId: string; date: string; itemId: string | null }>> {
  const rows = sqlite
    .prepare(
      `SELECT a.entity_id expense_id,json_extract(a.details_json,'$.choice') choice,
              json_extract(a.details_json,'$.itemId') item_id,e.spent_on
         FROM audit_event a JOIN expense e ON e.id=a.entity_id
        WHERE a.action='expense.claim_cover_choice' AND a.entity_type='expense'
          AND e.project_id=? AND e.worker_id=? AND e.approval_state='approved'
        ORDER BY a.occurred_at,a.rowid`,
    )
    .all(input.projectId, input.workerId) as Array<{
    expense_id: string;
    choice: string;
    item_id: string | null;
    spent_on: string;
  }>;
  const latest = new Map<string, (typeof rows)[number]>();
  for (const row of rows) latest.set(row.expense_id, row);
  return [...latest.values()]
    .filter((row) => row.choice === 'claim')
    .map((row) => ({ expenseId: row.expense_id, date: row.spent_on, itemId: row.item_id }));
}

/** Facts of one expense for the owner's two lines and the cover flag. */
export function expenseSidesFor(sqlite: DatabaseSync, expenseId: string) {
  const expense = readExpenseKey(sqlite, expenseId);
  if (!expense) return null;
  return {
    quantity: expense.quantity,
    unitAmountMinor: expense.unit_amount_minor,
    amountMinor: expense.amount_minor,
    currency: expense.currency,
    clientPricing: clientUnitPricingFor(sqlite, expense),
    cover: expense.who_paid === 'client' ? NO_COVER : claimCoverFor(sqlite, expense),
    choice: claimCoverChoice(sqlite, expenseId),
  };
}

export { readExpenseKey as readExpenseQuantityFacts };
