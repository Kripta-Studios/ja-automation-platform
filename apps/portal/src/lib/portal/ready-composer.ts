import { isStrictIsoCalendarDate } from '@ja/billing-engine';
import { parseReadySelection, type ReadySourceRef } from './ready-selection';

export type ReadyComposerSelection = {
  projectId: string;
  billingRuleId: string;
  currency: string;
  periodStart: string;
  periodEnd: string;
  sources: ReadySourceRef[];
};

export function readReadyComposerSelection(url: URL, hash: string): ReadyComposerSelection | null {
  const sources = parseReadySelection(hash);
  const projectId = url.searchParams.get('project') ?? '';
  const billingRuleId = url.searchParams.get('billingRuleId') ?? '';
  const currency = url.searchParams.get('currency') ?? '';
  const periodStart = url.searchParams.get('periodStart') ?? '';
  const periodEnd = url.searchParams.get('periodEnd') ?? '';
  if (
    !sources ||
    !projectId ||
    !billingRuleId ||
    !/^[A-Z]{3}$/u.test(currency) ||
    !isStrictIsoCalendarDate(periodStart) ||
    !isStrictIsoCalendarDate(periodEnd) ||
    periodStart > periodEnd
  )
    return null;
  return { sources, projectId, billingRuleId, currency, periodStart, periodEnd };
}

type InventoryRow = Pick<ReadySourceRef, 'type' | 'id' | 'version'> & {
  billingState: string;
  containingInvoice: unknown;
  selectedDependencies: readonly string[];
};

export function readyComposerKeys(
  selection: ReadyComposerSelection,
  currency: string,
  rows: readonly InventoryRow[],
): string[] | null {
  if (selection.currency !== currency) return null;
  const keys = selection.sources.map((ref) => ref.type + ':' + ref.id);
  const requested = new Set(keys);
  const inventory = new Map(rows.map((row) => [row.type + ':' + row.id, row]));
  for (const ref of selection.sources) {
    const row = inventory.get(ref.type + ':' + ref.id);
    if (
      !row ||
      row.version !== ref.version ||
      row.containingInvoice ||
      !['unlocked', 'locked'].includes(row.billingState) ||
      (row.type === 'time' && row.selectedDependencies.some((id) => !requested.has('time:' + id)))
    )
      return null;
  }
  return keys;
}
