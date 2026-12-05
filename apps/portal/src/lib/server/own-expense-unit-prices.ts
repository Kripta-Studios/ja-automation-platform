import type { DatabaseSync } from 'node:sqlite';
import { CommercialTerms } from '@ja/database';
import type { OwnExpenseUnitPrice } from '$lib/portal/own-unit-price';

/**
 * Plan 02 §11 rule 4 (answer 6 of 2026-12-04): the expense form prefills "Amount each" with the
 * person's OWN worker unit price of an Extras item counted by quantity whose "Replaces worker
 * claims for" list holds the expense category. Worker half only (`resolveForWorker`): no
 * client amount, no client-only item (no worker unit, no entry), only the person's own
 * assignments. The person may type another amount.
 */
export function ownExpenseUnitPrices(
  sqlite: DatabaseSync,
  workerId: string,
  projectIds: readonly string[],
  date = new Date().toISOString().slice(0, 10),
): OwnExpenseUnitPrice[] {
  let terms: CommercialTerms;
  try {
    terms = new CommercialTerms(sqlite);
  } catch {
    // A hint only: the form opens without a prefill.
    return [];
  }
  const prices: OwnExpenseUnitPrice[] = [];
  for (const projectId of new Set(projectIds)) {
    let resolved: ReturnType<CommercialTerms['resolveForWorker']>;
    try {
      resolved = terms.resolveForWorker(projectId, workerId, date);
    } catch {
      // A hint only: a project without terms on that day simply has no prefill.
      continue;
    }
    if (!resolved.assignmentId) continue;
    if (resolved.issues.some((issue) => issue.code === 'extras_worker_currency_mismatch')) continue;
    const seen = new Set<string>();
    for (const item of resolved.extras) {
      if (item.counted !== 'quantity' || item.unitMinor <= 0n) continue;
      for (const category of item.replacesCategories) {
        // The first matching item wins; a category is never prefilled from two items.
        if (seen.has(category)) continue;
        seen.add(category);
        prices.push({
          projectId,
          category,
          unitMinor: item.unitMinor.toString(),
          payCurrency: resolved.worker.currency,
        });
      }
    }
  }
  return prices;
}
