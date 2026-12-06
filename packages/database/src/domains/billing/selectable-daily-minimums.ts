import type { Principal } from '@ja/domain';
import type { DatabaseSync } from 'node:sqlite';
import { V3Repository } from '../../v3-repository.ts';
import type { InvoiceCompositionScope, InvoiceCompositionSource } from './invoice-composition.ts';

import { dailyMinimumHolders, dailyMinimumLineId } from './daily-minimum-holders.ts';

export function selectableDailyMinimums(
  sqlite: DatabaseSync,
  principal: Principal,
  input: InvoiceCompositionScope,
  pickedMinimumIds: readonly string[] = [],
): (InvoiceCompositionSource & {
  rateMinor: string;
  workedMinutes: number;
  minimumMinutes: number;
})[] {
  const project = sqlite
    .prepare(
      `SELECT p.currency,p.client_daily_minimum_minutes AS minimum FROM project p JOIN billing_rule b ON b.project_id=p.id
     WHERE p.id=? AND b.id=? AND b.stream_type='labor' AND p.client_daily_minimum_minutes>0`,
    )
    .get(input.projectId, input.billingRuleId) as { currency: string; minimum: number } | undefined;
  if (!project) return [];
  let start = input.periodStart,
    end = input.periodEnd;
  for (const id of pickedMinimumIds) {
    const date = id.slice(-10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      if (date < start) start = date;
      if (date > end) end = date;
    }
  }
  const whole = input.includeAllProjectTime;
  const finance = new V3Repository(sqlite).projectFinance(
    principal,
    input.projectId,
    whole ? undefined : start,
    whole ? undefined : end,
  );
  const held = dailyMinimumHolders(sqlite, input.projectId);
  return finance.dailyMinimumAdjustments.map((row) => {
    const workerId = String(row.workerId),
      date = String(row.workDate);
    const id = `daily-minimum:${input.projectId}:${workerId}:${date}`;
    const invoice = held.get(dailyMinimumLineId(input.projectId, workerId, date)) ?? null;
    return {
      type: 'minimum_top_up' as const,
      id,
      version: Number(row.sourceVersion),
      workerId,
      workerName: String(row.workerName ?? workerId),
      date,
      summary: 'Contractual daily minimum',
      category: 'minimum_top_up',
      minutes: Number(row.adjustmentMinutes),
      amountMinor: String(row.revenueMinor),
      rateMinor: String(row.rateMinor),
      workedMinutes: project.minimum - Number(row.adjustmentMinutes),
      minimumMinutes: project.minimum,
      currency: project.currency,
      approvalState: 'approved',
      financeAccepted: true,
      billingState: invoice ? 'locked' : 'unlocked',
      containingInvoice: invoice
        ? { id: invoice.id, state: invoice.state, number: invoice.number, version: invoice.version }
        : null,
      groupKey: id,
      selectedDependencies: row.sourceTimeIds as string[],
      blockers: invoice ? [{ code: 'client_daily_minimum_already_billed', sourceId: id }] : [],
    };
  });
}
