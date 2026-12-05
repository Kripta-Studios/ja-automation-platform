import type { DatabaseSync } from 'node:sqlite';
import { payCurrencyForWorker, withCommercialRuleSnapshot, type V3Repository } from '@ja/database';
import type { Principal } from '@ja/domain';
import { timeCategoryOptions } from '../portal/time-category-options';
import { personDisplayName } from '../portal/display-name';
import type { RatesOverview } from '../portal/money-overview-types';
import { hidesWorkerPay } from './back-office-visibility';

export function buildPersonRates(
  sqlite: DatabaseSync,
  v3: V3Repository,
  principal: Principal,
  visible: ReadonlyMap<string, Record<string, unknown>>,
  projectLabel: (id: string) => string,
  options: { workerId?: string; workDate?: string },
  today: string,
): NonNullable<RatesOverview['personRates']> {
  const requestedDate = options.workDate ?? '';
  const parsedDate = new Date(`${requestedDate}T00:00:00Z`);
  const date =
    /^\d{4}-\d{2}-\d{2}$/u.test(requestedDate) &&
    Number.isFinite(parsedDate.getTime()) &&
    parsedDate.toISOString().slice(0, 10) === requestedDate
      ? requestedDate
      : today;
  const assignments = (
    sqlite
      .prepare(
        `SELECT pm.project_id,pm.user_id,u.name,u.email,pm.starts_on,pm.ends_on
       FROM project_member pm JOIN user u ON u.id=pm.user_id
      WHERE pm.status='active' OR (pm.status='inactive' AND pm.ends_on IS NOT NULL)
      ORDER BY u.name,pm.starts_on,pm.id`,
      )
      .all() as {
      project_id: string;
      user_id: string;
      name: string;
      email: string;
      starts_on: string;
      ends_on: string | null;
    }[]
  ).filter((row) => visible.has(row.project_id));
  const names = new Map(
    assignments.map((row) => [row.user_id, personDisplayName(row.name, row.email) || row.name]),
  );
  const workerId = options.workerId && names.has(options.workerId) ? options.workerId : '';
  const payVisible = !hidesWorkerPay(principal);
  const personProjects: NonNullable<RatesOverview['personRates']>['projects'] = [];
  if (workerId)
    withCommercialRuleSnapshot(sqlite, () => {
      const own = assignments.filter((row) => row.user_id === workerId);
      for (const id of new Set(own.map((row) => row.project_id))) {
        const spans = own
          .filter((row) => row.project_id === id)
          .map((row) => ({ from: row.starts_on, to: row.ends_on }));
        const active = spans.some((span) => span.from <= date && (!span.to || span.to >= date));
        const projectCategories = sqlite
          .prepare(
            `SELECT category FROM client_labor_rate WHERE project_id=? AND (worker_id=? OR worker_id IS NULL) AND category IS NOT NULL
           UNION SELECT category FROM time_entry WHERE project_id=? AND worker_id=?
           ORDER BY category`,
          )
          .all(id, workerId, id, workerId) as { category: string }[];
        const categories = new Set<string>(timeCategoryOptions.map(([code]) => code));
        for (const { category } of projectCategories) if (category) categories.add(category);
        const rows = active
          ? [...categories].map((category) => {
              const terms = v3.resolveAssignmentCommercialTerms(
                principal,
                id,
                workerId,
                category,
                date,
              );
              const client = terms.clientLaborRate;
              const pay = payVisible ? terms.workerCompensation : null;
              const cost = payVisible ? terms.internalCost : null;
              return {
                category,
                client: client
                  ? {
                      amount: String(
                        client.rateBasis === 'hourly'
                          ? client.hourlyRateMinor
                          : client.unitRateMinor,
                      ),
                      basis: client.rateBasis,
                      source: client.provenance.source,
                      from: client.provenance.effectiveFrom,
                    }
                  : null,
                pay: pay
                  ? {
                      amount: String(pay.rateMinor),
                      currency: pay.currency,
                      basis: pay.rateBasis,
                      type: pay.ruleType,
                      percentageBps: pay.percentageBps ?? null,
                      from: pay.provenance.effectiveFrom,
                    }
                  : null,
                cost: cost
                  ? { amount: String(cost.hourlyRateMinor), currency: cost.currency, from: cost.provenance.effectiveFrom }
                  : null,
              };
            })
          : [];
        personProjects.push({
          id,
          label: projectLabel(id),
          currency: String(visible.get(id)?.currency),
          payCurrency: payVisible ? payCurrencyForWorker(sqlite, id, workerId) ?? String(visible.get(id)?.currency) : null,
          spans,
          rows,
        });
      }
    });
  personProjects.sort((a, b) => a.label.localeCompare(b.label));
  return {
    options: [...names].map(([id, name]) => ({ id, name })),
    workerId,
    date,
    payVisible,
    projects: personProjects,
  };
}
