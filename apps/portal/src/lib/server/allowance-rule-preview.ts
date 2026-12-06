import {
  AssignmentExtrasRepository,
  ConflictError,
  ValidationError,
  assignmentExtrasCheck,
  payCurrencyFor,
  workerExtraChargesWithHolds,
} from '@ja/database';
import { isStrictIsoCalendarDate } from '@ja/billing-engine';
import { parseMajorToMinor } from '@ja/money';
import { runBillingPreview } from './billing-preview-transaction';
import type { openPortalRepository } from './portal-repository';

type Context = ReturnType<typeof openPortalRepository>;
export type AllowancePreviewInput = {
  projectId: string;
  assignmentId: string;
  kind: 'per_diem' | 'safety';
  effectiveFrom: string;
  periodStart: string;
  periodEnd: string;
  expectedVersion?: number;
  clientRate?: string;
  workerRate?: string;
};

function unitRate(raw: string | undefined, currency: string) {
  if (!raw?.trim()) return null;
  const amount = parseMajorToMinor(raw, currency, { maxWholeDigits: 9 });
  if (amount === null) throw new ValidationError('Invalid daily rate for ' + currency);
  return amount > 0n ? amount.toString() : null;
}

/** Apply the proposed rate in the same rollback-only transaction used by invoice previews.
 * The invoice and worker-pay engines then resolve the actual dated terms and their holds. */
export function allowanceRulePreview(context: Context, input: AllowancePreviewInput) {
  return runBillingPreview(context, (current) => {
    const { sqlite, principal, repository } = current;
    const { projectId, assignmentId, kind, effectiveFrom, periodStart, periodEnd } = input;
    if (
      ![periodStart, periodEnd, effectiveFrom].every(isStrictIsoCalendarDate) ||
      periodEnd < periodStart
    )
      throw new ValidationError('Invalid allowance dates');
    const member = sqlite
      .prepare(
        `SELECT m.user_id AS workerId,m.starts_on AS startsOn,m.ends_on AS endsOn,p.currency
         FROM project_member m JOIN project p ON p.id=m.project_id
        WHERE m.id=? AND m.project_id=? AND m.status='active'`,
      )
      .get(assignmentId, projectId) as
      | { workerId: string; startsOn: string; endsOn: string | null; currency: string }
      | undefined;
    if (!member) throw new ValidationError('Assignment not found on this project');
    if (member.endsOn && effectiveFrom > member.endsOn)
      throw new ValidationError('Choose an effective date within the assignment');
    const workerCurrency = payCurrencyFor(sqlite, assignmentId);
    const clientRate = unitRate(input.clientRate, member.currency);
    const workerRate = unitRate(input.workerRate, workerCurrency);
    const terms = new AssignmentExtrasRepository(sqlite);
    const existing = terms.get(principal, assignmentId).extras;
    if (input.expectedVersion !== undefined && (existing?.version ?? 0) !== input.expectedVersion)
      throw new ConflictError('Assignment terms have changed. Reload the assignment.');
    const oldItem = existing?.items.find((item) => item.kind === kind);
    const otherItems = existing?.items.filter((item) => item.kind !== kind) ?? [];
    terms.set(principal, {
      projectMemberId: assignmentId,
      effectiveFrom,
      expectedVersion: existing?.version ?? 0,
      overtimeClient: existing?.overtimeClient,
      overtimeWorker: existing?.overtimeWorker,
      items:
        clientRate || workerRate
          ? [
              ...otherItems,
              {
                ...oldItem,
                kind,
                counted: 'day',
                clientUnitMinor: clientRate,
                workerUnitMinor: workerRate,
              },
            ]
          : otherItems,
    });
    const check = assignmentExtrasCheck(sqlite, assignmentId, true);
    const serviceDays = check.days.filter(
      (day) => day.date >= periodStart && day.date <= periodEnd,
    );
    const validDate = (date: string) =>
      date >= effectiveFrom && date >= periodStart && date <= periodEnd;
    const approved = serviceDays
      .filter((day) => validDate(day.date) && day.status === 'approved')
      .map((day) => day.date);
    const client = repository.financeEngineUninvoicedLabor(
      principal,
      projectId,
      periodStart,
      periodEnd,
    ).extras;
    const pay = workerExtraChargesWithHolds(sqlite, {
      projectId,
      workerId: member.workerId,
      days: approved,
    });
    const selected = (charge: (typeof client)[number]) =>
      charge.projectMemberId === assignmentId && charge.itemKind === kind && charge.basis === 'day';
    const clientUnits = new Map(
      client
        .filter(selected)
        .flatMap((charge) => charge.units.map((unit) => [unit, charge.rateMinor] as const)),
    );
    const workerUnits = new Map(
      pay.charges
        .filter(selected)
        .flatMap((charge) => charge.units.map((unit) => [unit, charge.rateMinor] as const)),
    );
    const held = new Map(
      (check.heldUnits ?? [])
        .filter(
          (unit) =>
            unit.key === kind &&
            unit.counted === 'day' &&
            unit.unit >= periodStart &&
            unit.unit <= periodEnd,
        )
        .map((unit) => [unit.unit, unit]),
    );
    const claimDates = new Set(
      pay.held.filter((hold) => hold.itemKind === kind).map((hold) => hold.date),
    );
    const settlements = sqlite
      .prepare(
        `SELECT period_start AS start,period_end AS end FROM compensation_settlement
       WHERE project_id=? AND worker_id=? AND state='settled' AND period_start<=? AND period_end>=?`,
      )
      .all(projectId, member.workerId, periodEnd, periodStart) as { start: string; end: string }[];
    const dayByDate = new Map(serviceDays.map((day) => [day.date, day]));
    const dates = [...new Set([...dayByDate.keys(), ...held.keys()])].sort();
    const days = dates.map((date) => {
      const day = dayByDate.get(date);
      const frozen = held.get(date);
      const eligible = validDate(date);
      const waiting = eligible && day?.status === 'waiting_approval';
      const status = frozen
        ? 'held'
        : !eligible
          ? 'excluded'
          : clientUnits.has(date)
            ? 'included'
            : waiting
              ? 'pending'
              : 'excluded';
      const settled = settlements.some((range) => range.start <= date && range.end >= date);
      const workerStatus = !eligible
        ? 'excluded'
        : settled
          ? 'settled'
          : workerUnits.has(date)
            ? 'included'
            : claimDates.has(date)
              ? 'claim_held'
              : waiting
                ? 'pending'
                : 'excluded';
      return {
        date,
        status,
        workerStatus,
        invoice: frozen?.invoice ?? null,
        invoiceState: frozen?.invoiceState ?? null,
        reason: !eligible ? 'before_effective_date' : (day?.status ?? 'no_worked_hours'),
        clientMinor: status === 'included' ? clientUnits.get(date)!.toString() : '0',
        workerMinor: workerStatus === 'included' ? workerUnits.get(date)!.toString() : '0',
      };
    });
    return {
      clientCurrency: member.currency,
      workerCurrency,
      days,
      includedDays: days.filter((day) => day.status === 'included').length,
      workerDays: days.filter((day) => day.workerStatus === 'included').length,
      approvedDays: approved.length,
      clientMinor: days.reduce((sum, day) => sum + BigInt(day.clientMinor), 0n).toString(),
      workerMinor: days.reduce((sum, day) => sum + BigInt(day.workerMinor), 0n).toString(),
    };
  });
}
