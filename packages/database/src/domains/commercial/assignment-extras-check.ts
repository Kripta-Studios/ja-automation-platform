import type { DatabaseSync } from 'node:sqlite';
import { currentInvoiceColumnSql } from '../billing/invoice-current-version.ts';
import {
  AssignmentExtrasResolver,
  assignmentExtrasVersions,
  billedItemKey,
  type AssignmentExtras,
} from './assignment-extras.ts';
import { extraItemKey, type ExtraCounted, type ExtraItemKind } from './extra-items.ts';

/**
 * Read-only check of one person's per diem and allowances on one project (owner request
 * 2026-12-04: "the calculation must be visible and checkable"). One row per day with logged
 * hours: the extras version in force, what the client is charged and what the worker earns
 * for that day, and whether the client side is already on an invoice.
 *
 * It uses the same resolver and effective-dated versions as invoices and My Pay, and the same
 * eligibility: a day counts once it has approved hours (any category). Days still waiting for
 * approval are listed with the amounts they will get once approved. Nothing is written.
 * Owner/Finance only: callers must authorize before calling (client amounts are inside).
 */
export type ExtrasCheckDayStatus = 'approved' | 'waiting_approval' | 'sent_back' | 'draft';

/** One named item on one day (a monthly item only on the first counted day of its month). */
export type ExtrasCheckItem = Readonly<{
  key: string;
  kind: ExtraItemKind;
  name: string | null;
  counted: Exclude<ExtraCounted, 'quantity'>;
  clientMinor: string | null;
  workerMinor: string | null;
  /** Invoice number (or "draft (state)") holding this item's client unit. */
  invoiced: string | null;
}>;

export type ExtrasCheckDay = Readonly<{
  date: string;
  minutes: number;
  status: ExtrasCheckDayStatus;
  /** Extras version in force that day (null: no extras that day, e.g. before its start). */
  extrasVersion: number | null;
  workerCurrency: string | null;
  clientPerDiemMinor: string | null;
  workerPerDiemMinor: string | null;
  /** Allowance on this row: a daily allowance, or a monthly one on the month's first day. */
  allowanceBasis: 'day' | 'month' | null;
  clientAllowanceMinor: string | null;
  workerAllowanceMinor: string | null;
  /** Invoice numbers (or "draft") holding this day's client per diem / allowance. */
  invoicedPerDiem: string | null;
  invoicedAllowance: string | null;
  /** Every item counted on this day (per diem and safety allowance included). */
  items: readonly ExtrasCheckItem[];
}>;

/**
 * Nights (units) of an item counted by quantity, e.g. the hotel allowance (owner decision
 * 2026-12-05): one row per approved expense linked to the item, "5 nights x 80.00 USD" on the
 * worker side and the same nights x the client unit on the client side.
 */
export type ExtrasCheckNights = Readonly<{
  date: string;
  expenseId: string;
  key: string;
  kind: ExtraItemKind;
  name: string | null;
  nights: number;
  /** Client unit (project currency); null when the expense is not billed by the item. */
  clientUnitMinor: string | null;
  /** The worker's own unit, in the expense currency. */
  workerUnitMinor: string | null;
  workerCurrency: string;
  /** Invoice number (or "draft (state)") holding the expense. */
  invoiced: string | null;
}>;

type HeldExtraUnit = {
  key: string;
  kind: string;
  name: string | null;
  counted: string;
  unit: string;
  memberId: string | null;
  clientMinor: string | null;
  invoiceId: string;
  lineId: string;
  invoiceState: string;
  invoice: string;
};
export type ExtrasCheck = Readonly<{
  projectMemberId: string;
  workerId: string;
  currency: string | null;
  /** R1: currency of the worker amounts (the person's pay currency when the extras were saved). */
  workerCurrency: string | null;
  startsOn: string;
  endsOn: string | null;
  days: ExtrasCheckDay[];
  totals: Readonly<{
    approvedDays: number;
    waitingDays: number;
    clientMinor: string;
    /** A scalar is only meaningful when the days use a single pay currency. */
    workerMinor: string | null;
    workerByCurrency: Record<string, string>;
    clientInvoicedMinor: string;
    clientNotInvoicedMinor: string;
    clientWaitingMinor: string;
    workerWaitingMinor: string | null;
    workerWaitingByCurrency: Record<string, string>;
  }>;
  /** Items seen on any day, in first-seen order (columns of the check table). */
  itemColumns: ReadonlyArray<
    Readonly<{ key: string; kind: ExtraItemKind; name: string | null; counted: 'day' | 'month' }>
  >;
  /** Days with hours before the first extras version applies (a likely wrong start date). */
  daysBeforeExtras: number;
  firstExtrasFrom: string | null;
  /** Nights of items counted by quantity (absent when there are none). */
  nights?: readonly ExtrasCheckNights[];
  heldUnits?: readonly HeldExtraUnit[];
}>;

function quantityNights(sqlite: DatabaseSync, member: Member): ExtrasCheckNights[] {
  const rows = sqlite
    .prepare(
      `SELECT e.id,e.spent_on,e.quantity,e.currency,CAST(e.unit_amount_minor AS TEXT) unit,
              CAST(e.billing_amount_minor AS TEXT) billed,i.kind,i.name,
              inv.invoice_number number,inv.state state
         FROM expense e JOIN assignment_extra_item i ON i.id=e.assignment_extra_item_id
         LEFT JOIN invoice inv ON inv.id=e.invoice_id
        WHERE e.project_id=? AND e.worker_id=? AND e.approval_state='approved'
          AND e.quantity IS NOT NULL AND i.counted='quantity'
          AND e.spent_on>=? AND (? IS NULL OR e.spent_on<=?)
        ORDER BY e.spent_on,e.id`,
    )
    .all(
      member.project_id,
      member.user_id,
      member.starts_on,
      member.ends_on,
      member.ends_on,
    ) as Array<{
    id: string;
    spent_on: string;
    quantity: number;
    currency: string;
    unit: string | null;
    billed: string | null;
    kind: ExtraItemKind;
    name: string | null;
    number: string | null;
    state: string | null;
  }>;
  return rows.map((row) => ({
    date: row.spent_on,
    expenseId: row.id,
    key: extraItemKey({ kind: row.kind, name: row.name }),
    kind: row.kind,
    name: row.kind === 'other' ? row.name : null,
    nights: row.quantity,
    clientUnitMinor:
      row.billed !== null && BigInt(row.billed) % BigInt(row.quantity) === 0n
        ? (BigInt(row.billed) / BigInt(row.quantity)).toString()
        : null,
    workerUnitMinor: row.unit,
    workerCurrency: row.currency,
    invoiced:
      row.state && !['void', 'cancelled', 'superseded'].includes(row.state)
        ? (row.number ?? `draft (${row.state})`)
        : null,
  }));
}

type Member = {
  id: string;
  project_id: string;
  user_id: string;
  starts_on: string;
  ends_on: string | null;
};

function status(states: Set<string>): ExtrasCheckDayStatus {
  if (states.has('approved') || states.has('locked')) return 'approved';
  if (states.has('submitted')) return 'waiting_approval';
  if (states.has('needs_changes')) return 'sent_back';
  return 'draft';
}

/** Invoice number per (kind, basis, unit) for this worker's live extras lines. */
function invoicedUnits(sqlite: DatabaseSync, projectId: string, workerId: string) {
  const rows = sqlite
    .prepare(
      `SELECT json_extract(line.snapshot_json,'$.extraKind') kind,
              json_extract(line.snapshot_json,'$.extraBasis') basis,
              json_extract(line.snapshot_json,'$.extraItemKind') item_kind,
              json_extract(line.snapshot_json,'$.extraItemName') item_name,
              unit.value unit, line.id line_id, invoice.id invoice_id, ${currentInvoiceColumnSql(sqlite, 'invoice', 'invoice_number')} number, invoice.state state,
              json_extract(line.snapshot_json,'$.projectMemberId') member_id,
              CAST(json_extract(line.snapshot_json,'$.rateMinor') AS TEXT) rate_minor
         FROM invoice_line line JOIN invoice ON invoice.id=line.invoice_id,
              json_each(line.snapshot_json,'$.extraUnits') unit
        WHERE invoice.project_id=? AND invoice.state NOT IN ('void','cancelled','superseded')
          AND line.source_type='billing_adjustment'
          AND json_extract(line.snapshot_json,'$.extraKind') IS NOT NULL
          AND COALESCE(json_extract(line.snapshot_json,'$.workerId'),json_extract(line.snapshot_json,'$.worker_id'))=?`,
    )
    .all(projectId, workerId) as Array<{
    kind: string;
    basis: string;
    item_kind: string | null;
    item_name: string | null;
    unit: string;
    number: string | null;
    state: string;
    invoice_id: string;
    line_id: string;
    member_id: string | null;
    rate_minor: string | null;
  }>;
  const labels = new Map<string, string>();
  const units: HeldExtraUnit[] = [];
  for (const row of rows) {
    const key = billedItemKey(row);
    const basis = row.basis ?? 'day';
    if (!key || !['day', 'month'].includes(basis)) continue;
    const invoice = row.number ?? `draft (${row.state})`;
    labels.set(`${key}:${basis}:${row.unit}`, invoice);
    units.push({
      key,
      kind: row.item_kind ?? key,
      name: row.item_name,
      counted: basis,
      unit: row.unit,
      memberId: row.member_id,
      clientMinor: row.rate_minor,
      invoiceId: row.invoice_id,
      lineId: row.line_id,
      invoiceState: row.state,
      invoice,
    });
  }
  return { labels, units };
}

export function assignmentExtrasCheck(
  sqlite: DatabaseSync,
  projectMemberId: string,
  includeHeldUnits = false,
): ExtrasCheck {
  const member = sqlite
    .prepare(
      'SELECT id,project_id,user_id,starts_on,ends_on,bill_to_client FROM project_member WHERE id=?',
    )
    .get(projectMemberId) as (Member & { bill_to_client?: number }) | undefined;
  if (!member) throw new Error('Project assignment not found');
  // "Not billed to the client" (item 30): no client per diem / allowance for his days, except
  // what an issued or draft invoice already holds (history never changes). Worker side unchanged.
  const billed = Number(member.bill_to_client ?? 1) === 1;
  const entries = sqlite
    .prepare(
      `SELECT work_date,minutes,approval_state FROM time_entry
        WHERE project_id=? AND worker_id=? AND work_date>=? AND (? IS NULL OR work_date<=?)
          AND minutes>0 AND approval_state NOT IN ('rejected','void','deleted')
        ORDER BY work_date`,
    )
    .all(
      member.project_id,
      member.user_id,
      member.starts_on,
      member.ends_on,
      member.ends_on,
    ) as Array<{ work_date: string; minutes: number; approval_state: string }>;
  const byDay = new Map<
    string,
    { minutes: number; approvedMinutes: number; states: Set<string> }
  >();
  for (const entry of entries) {
    const day = byDay.get(entry.work_date) ?? { minutes: 0, approvedMinutes: 0, states: new Set() };
    day.states.add(entry.approval_state);
    day.minutes += entry.minutes;
    if (['approved', 'locked'].includes(entry.approval_state)) day.approvedMinutes += entry.minutes;
    byDay.set(entry.work_date, day);
  }
  const resolver = new AssignmentExtrasResolver(sqlite, member.project_id);
  const nights = resolver.none ? [] : quantityNights(sqlite, member);
  const invoiced = invoicedUnits(sqlite, member.project_id, member.user_id);
  const monthShown = new Set<string>();
  const savedVersions = assignmentExtrasVersions(sqlite, member.id);
  const currency = savedVersions[0]?.currency ?? null;
  const workerCurrency = savedVersions[0]?.workerCurrency ?? null;
  const firstExtrasFrom = savedVersions.length
    ? savedVersions.map((version) => version.effectiveFrom ?? member.starts_on).sort()[0]!
    : null;
  let daysBeforeExtras = 0;
  const totals = {
    approvedDays: 0,
    waitingDays: 0,
    client: 0n,
    worker: new Map<string, bigint>(),
    clientInvoiced: 0n,
    clientWaiting: 0n,
    workerWaiting: new Map<string, bigint>(),
  };
  const columns = new Map<
    string,
    { key: string; kind: ExtraItemKind; name: string | null; counted: 'day' | 'month' }
  >();
  const days: ExtrasCheckDay[] = [];
  for (const [date, day] of [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const dayStatus = day.approvedMinutes > 0 ? 'approved' : status(day.states);
    const extras: AssignmentExtras | null = resolver.none
      ? null
      : resolver.on(member.user_id, date);
    if (!extras && savedVersions.length) daysBeforeExtras += 1;
    const month = date.slice(0, 7);
    const items: ExtrasCheckItem[] = [];
    for (const item of extras?.items ?? []) {
      // Counted by quantity: billed from the worker's expense, not from days.
      if (item.counted === 'quantity') continue;
      const key = extraItemKey(item);
      // A monthly item belongs to the first counted day of its month.
      if (item.counted === 'month') {
        const claim = `${key}:${month}`;
        if (dayStatus !== 'approved' || monthShown.has(claim)) continue;
        monthShown.add(claim);
      }
      const unit = item.counted === 'month' ? month : date;
      if (!columns.has(key))
        columns.set(key, { key, kind: item.kind, name: item.name, counted: item.counted });
      const invoicedOn = item.clientUnitMinor
        ? (invoiced.labels.get(`${key}:${item.counted}:${unit}`) ?? null)
        : null;
      items.push({
        key,
        kind: item.kind,
        name: item.name,
        counted: item.counted,
        // "Not billed to the client": no client amount unless an invoice already holds the unit.
        clientMinor: billed || invoicedOn ? item.clientUnitMinor : null,
        workerMinor: item.workerUnitMinor,
        invoiced: invoicedOn,
      });
    }
    const perDiem = items.find((item) => item.kind === 'per_diem' && item.counted === 'day');
    const allowance = items.find((item) => item.kind === 'safety');
    const clientDay = items.reduce((sum, item) => sum + BigInt(item.clientMinor ?? 0), 0n);
    const workerDay = items.reduce((sum, item) => sum + BigInt(item.workerMinor ?? 0), 0n);
    if (extras && workerDay > 0n) {
      const byCurrency = dayStatus === 'approved' ? totals.worker : totals.workerWaiting;
      byCurrency.set(
        extras.workerCurrency,
        (byCurrency.get(extras.workerCurrency) ?? 0n) + workerDay,
      );
    }
    if (dayStatus === 'approved') {
      totals.approvedDays += 1;
      totals.client += clientDay;
      for (const item of items)
        if (item.invoiced) totals.clientInvoiced += BigInt(item.clientMinor ?? 0);
    } else {
      totals.waitingDays += 1;
      totals.clientWaiting += clientDay;
    }
    days.push({
      date,
      minutes: day.minutes,
      status: dayStatus,
      extrasVersion: extras?.version ?? null,
      workerCurrency: extras?.workerCurrency ?? null,
      clientPerDiemMinor: perDiem?.clientMinor ?? null,
      workerPerDiemMinor: perDiem?.workerMinor ?? null,
      allowanceBasis: allowance?.counted ?? null,
      clientAllowanceMinor: allowance?.clientMinor ?? null,
      workerAllowanceMinor: allowance?.workerMinor ?? null,
      invoicedPerDiem: perDiem?.invoiced ?? null,
      invoicedAllowance: allowance?.invoiced ?? null,
      items,
    });
  }
  const scalar = (amounts: Map<string, bigint>) =>
    amounts.size > 1 ? null : (amounts.values().next().value ?? 0n).toString();
  const byCurrency = (amounts: Map<string, bigint>) =>
    Object.fromEntries([...amounts].map(([code, amount]) => [code, amount.toString()]));
  return {
    projectMemberId: member.id,
    workerId: member.user_id,
    currency,
    workerCurrency,
    startsOn: member.starts_on,
    endsOn: member.ends_on,
    days,
    totals: {
      approvedDays: totals.approvedDays,
      waitingDays: totals.waitingDays,
      clientMinor: totals.client.toString(),
      workerMinor: scalar(totals.worker),
      workerByCurrency: byCurrency(totals.worker),
      clientInvoicedMinor: totals.clientInvoiced.toString(),
      clientNotInvoicedMinor: (totals.client - totals.clientInvoiced).toString(),
      clientWaitingMinor: totals.clientWaiting.toString(),
      workerWaitingMinor: scalar(totals.workerWaiting),
      workerWaitingByCurrency: byCurrency(totals.workerWaiting),
    },
    itemColumns: [...columns.values()],
    daysBeforeExtras,
    firstExtrasFrom,
    ...(nights.length ? { nights } : {}),
    ...(includeHeldUnits
      ? {
          heldUnits: invoiced.units.filter((row) =>
            row.memberId
              ? row.memberId === member.id
              : row.unit >= member.starts_on.slice(0, row.unit.length) &&
                (!member.ends_on || row.unit <= member.ends_on.slice(0, row.unit.length)),
          ),
        }
      : {}),
  };
}
