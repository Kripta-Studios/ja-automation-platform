import type { DatabaseSync } from 'node:sqlite';
import {
  AssignmentExtrasResolver,
  assignmentExtrasVersions,
  type AssignmentExtras,
} from './assignment-extras.ts';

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

export type ExtrasCheckDay = Readonly<{
  date: string;
  minutes: number;
  status: ExtrasCheckDayStatus;
  /** Extras version in force that day (null: no extras that day, e.g. before its start). */
  extrasVersion: number | null;
  clientPerDiemMinor: string | null;
  workerPerDiemMinor: string | null;
  /** Allowance on this row: a daily allowance, or a monthly one on the month's first day. */
  allowanceBasis: 'day' | 'month' | null;
  clientAllowanceMinor: string | null;
  workerAllowanceMinor: string | null;
  /** Invoice numbers (or "draft") holding this day's client per diem / allowance. */
  invoicedPerDiem: string | null;
  invoicedAllowance: string | null;
}>;

export type ExtrasCheck = Readonly<{
  projectMemberId: string;
  workerId: string;
  currency: string | null;
  startsOn: string;
  endsOn: string | null;
  days: ExtrasCheckDay[];
  totals: Readonly<{
    approvedDays: number;
    waitingDays: number;
    clientMinor: string;
    workerMinor: string;
    clientInvoicedMinor: string;
    clientNotInvoicedMinor: string;
    clientWaitingMinor: string;
    workerWaitingMinor: string;
  }>;
  /** Days with hours before the first extras version applies (a likely wrong start date). */
  daysBeforeExtras: number;
  firstExtrasFrom: string | null;
}>;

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
              unit.value unit, invoice.invoice_number number, invoice.state state
         FROM invoice_line line JOIN invoice ON invoice.id=line.invoice_id,
              json_each(line.snapshot_json,'$.extraUnits') unit
        WHERE invoice.project_id=? AND invoice.state NOT IN ('void','cancelled','superseded')
          AND line.source_type='billing_adjustment'
          AND json_extract(line.snapshot_json,'$.workerId')=?`,
    )
    .all(projectId, workerId) as Array<{
    kind: string;
    basis: string;
    unit: string;
    number: string | null;
    state: string;
  }>;
  const map = new Map<string, string>();
  for (const row of rows)
    map.set(`${row.kind}:${row.basis}:${row.unit}`, row.number ?? `draft (${row.state})`);
  return map;
}

export function assignmentExtrasCheck(sqlite: DatabaseSync, projectMemberId: string): ExtrasCheck {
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
  const invoiced = invoicedUnits(sqlite, member.project_id, member.user_id);
  const monthAllowanceShown = new Set<string>();
  const savedVersions = assignmentExtrasVersions(sqlite, member.id);
  const currency = savedVersions[0]?.currency ?? null;
  const firstExtrasFrom = savedVersions.length
    ? savedVersions.map((version) => version.effectiveFrom ?? member.starts_on).sort()[0]!
    : null;
  let daysBeforeExtras = 0;
  const totals = {
    approvedDays: 0,
    waitingDays: 0,
    client: 0n,
    worker: 0n,
    clientInvoiced: 0n,
    clientWaiting: 0n,
    workerWaiting: 0n,
  };
  const days: ExtrasCheckDay[] = [];
  for (const [date, day] of [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const dayStatus = day.approvedMinutes > 0 ? 'approved' : status(day.states);
    const extras: AssignmentExtras | null = resolver.none
      ? null
      : resolver.on(member.user_id, date);
    if (!extras && savedVersions.length) daysBeforeExtras += 1;
    const basis = extras?.allowanceBasis ?? null;
    const month = date.slice(0, 7);
    // A monthly allowance belongs to the first counted day of its month.
    const allowanceHere =
      basis === 'day' ||
      (basis === 'month' && dayStatus === 'approved' && !monthAllowanceShown.has(month));
    if (basis === 'month' && allowanceHere) monthAllowanceShown.add(month);
    const workerPerDiem = extras?.perDiemWorkerMinor ?? null;
    const workerAllowance = allowanceHere ? (extras?.allowanceWorkerMinor ?? null) : null;
    const allowanceUnit = basis === 'month' ? month : date;
    const invoicedPerDiem = invoiced.get(`per_diem:day:${date}`) ?? null;
    const invoicedAllowance = basis
      ? (invoiced.get(`allowance:${basis}:${allowanceUnit}`) ?? null)
      : null;
    const clientPerDiem =
      billed || invoicedPerDiem ? (extras?.perDiemClientMinor ?? null) : null;
    const clientAllowance =
      allowanceHere && (billed || invoicedAllowance)
        ? (extras?.allowanceClientMinor ?? null)
        : null;
    const clientDay = BigInt(clientPerDiem ?? 0) + BigInt(clientAllowance ?? 0);
    const workerDay = BigInt(workerPerDiem ?? 0) + BigInt(workerAllowance ?? 0);
    if (dayStatus === 'approved') {
      totals.approvedDays += 1;
      totals.client += clientDay;
      totals.worker += workerDay;
      if (invoicedPerDiem) totals.clientInvoiced += BigInt(clientPerDiem ?? 0);
      if (invoicedAllowance) totals.clientInvoiced += BigInt(clientAllowance ?? 0);
    } else {
      totals.waitingDays += 1;
      totals.clientWaiting += clientDay;
      totals.workerWaiting += workerDay;
    }
    days.push({
      date,
      minutes: day.minutes,
      status: dayStatus,
      extrasVersion: extras?.version ?? null,
      clientPerDiemMinor: clientPerDiem,
      workerPerDiemMinor: workerPerDiem,
      allowanceBasis: allowanceHere ? basis : null,
      clientAllowanceMinor: clientAllowance,
      workerAllowanceMinor: workerAllowance,
      invoicedPerDiem,
      invoicedAllowance,
    });
  }
  return {
    projectMemberId: member.id,
    workerId: member.user_id,
    currency,
    startsOn: member.starts_on,
    endsOn: member.ends_on,
    days,
    totals: {
      approvedDays: totals.approvedDays,
      waitingDays: totals.waitingDays,
      clientMinor: totals.client.toString(),
      workerMinor: totals.worker.toString(),
      clientInvoicedMinor: totals.clientInvoiced.toString(),
      clientNotInvoicedMinor: (totals.client - totals.clientInvoiced).toString(),
      clientWaitingMinor: totals.clientWaiting.toString(),
      workerWaitingMinor: totals.workerWaiting.toString(),
    },
    daysBeforeExtras,
    firstExtrasFrom,
  };
}
