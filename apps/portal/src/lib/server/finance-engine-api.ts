/**
 * Server side of the R4 finance endpoints (plan 08 sections 8 and 11): access, the shared
 * per-project cache and the request parsing. Read-only; no audit rows (exports record
 * `artifact.access` in their own route).
 *
 * Access: owner_admin and finance_admin; auditor_read_only keeps its read-only finance access.
 * Never project managers, workers, crew leaders or supplier users: they get 403 before any
 * figure is computed. TODO(R5): a back-office user sees cost / profit / margin only with the
 * owner's "pay visibility" switch; without it the handlers must drop those keys (not zero
 * them). There is no back-office role yet, so nobody else reaches these handlers today.
 */
import { json } from '@sveltejs/kit';
import type { DatabaseSync } from 'node:sqlite';
import {
  AccessDeniedError,
  FinanceAccessError,
  FinanceEngine,
  FinanceInputError,
  assertLiveSession,
  financePeriod,
  financeSummary,
  type FinancePeriod,
  type FinanceSummary,
  type ProjectEconomics,
  type ProjectEconomicsLoader,
} from '@ja/database';
import { openPortalRepository } from './portal-repository';
import { databaseKey, projectFingerprints } from './home-project-finance';
import { financeDatabaseGeneration, financeResultCache } from './finance-read-cache';
import { hidesWorkerPay } from './back-office-visibility';

export const financeApiHeaders = {
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
};

export const FINANCE_READ_ROLES: ReadonlySet<string> = new Set([
  'owner_admin',
  'finance_admin',
  'auditor_read_only',
]);

/**
 * Who may read the finance engine (cost, profit, margin): the finance roles, minus a back
 * office whose "sees worker pay" switch is off (R5, plan 10 4.3).
 */
export function canReadFinanceEngine(principal: Parameters<typeof hidesWorkerPay>[0]): boolean {
  return Boolean(principal && FINANCE_READ_ROLES.has(principal.role) && !hidesWorkerPay(principal));
}

export function financeApiError(status: number, code: string, message: string) {
  return json({ ok: false, code, message }, { status, headers: financeApiHeaders });
}

type Context = ReturnType<typeof openPortalRepository>;

export function openFinanceEngineContext(
  locals: App.Locals,
): { error: Response; context?: never } | { context: Context; error?: never } {
  if (!locals.user || !locals.session) return { error: financeApiError(401, 'SIGN_IN', 'Sign in required') };
  let context: Context;
  try {
    context = openPortalRepository(locals);
  } catch {
    return { error: financeApiError(401, 'SIGN_IN', 'Sign in required') };
  }
  try {
    assertLiveSession(context.sqlite, context.principal, AccessDeniedError);
  } catch {
    context.sqlite.close();
    return { error: financeApiError(401, 'SIGN_IN', 'Live authenticated session required') };
  }
  if (!canReadFinanceEngine(context.principal)) {
    context.sqlite.close();
    return { error: financeApiError(403, 'FINANCE_ONLY', 'Owner or finance access required') };
  }
  return { context };
}

// ---- Shared per-project cache ---------------------------------------------------------------
const MAX_AGE_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 400;
const cache = new Map<string, { fingerprint: string; at: number; generation?: object; value: ProjectEconomics }>();
const extraFingerprints = new WeakMap<DatabaseSync, Map<string, string>>();
let summaryCache = financeResultCache<FinanceSummary>();
let computeCount = 0;

/** Test hook: how many project calculations ran (a change in one project recomputes it only). */
export function financeEngineComputeCount(): number {
  return computeCount;
}
export function clearFinanceEngineCache(): void {
  cache.clear();
  summaryCache = financeResultCache<FinanceSummary>();
}

const R4_PER_PROJECT = [
  `SELECT m.project_id id,'ax',count(*),max(a.created_at) FROM assignment_extra a
     JOIN project_member m ON m.id=a.project_member_id GROUP BY m.project_id`,
  `SELECT m.project_id id,'ai',count(*),max(i.rowid) FROM assignment_extra_item i
     JOIN assignment_extra a ON a.id=i.assignment_extra_id
     JOIN project_member m ON m.id=a.project_member_id GROUP BY m.project_id`,
  `SELECT i.project_id id,'il',count(*),max(l.rowid),total(l.subtotal_minor) FROM invoice_line l
     JOIN invoice i ON i.id=l.invoice_id GROUP BY i.project_id`,
  `SELECT project_id id,'fs',count(*),max(rowid) FROM finance_internal_cost_snapshot GROUP BY project_id`,
  `SELECT project_id id,'cc',count(*),max(rowid) FROM currency_conversion GROUP BY project_id`,
  `SELECT project_id id,'bs',count(*),max(version) FROM project_billing_setup_revision GROUP BY project_id`,
] as const;
const R4_GLOBAL = [
  `SELECT 'fx',max(rate_date),count(*) FROM exchange_rate`,
  `SELECT 'xm',count(*),max(rowid) FROM audit_event
    WHERE entity_type IN ('time_entry','expense') AND action IN ('time.external_invoice_mark','time.external_invoice_revert',
     'expense.external_invoice_mark','expense.external_invoice_revert',
     'time.external_invoice_income','expense.external_invoice_income')`,
] as const;

function safeRows(sqlite: DatabaseSync, sql: string): Array<Record<string, unknown>> {
  try {
    return sqlite.prepare(sql).all() as Array<Record<string, unknown>>;
  } catch {
    return [];
  }
}

function r4Fingerprints(sqlite: DatabaseSync): Map<string, string> {
  const known = extraFingerprints.get(sqlite);
  if (known) return known;
  const parts = new Map<string, string[]>();
  for (const sql of R4_PER_PROJECT)
    for (const row of safeRows(sqlite, sql)) {
      const id = String(row.id ?? '');
      const list = parts.get(id) ?? [];
      list.push(JSON.stringify(Object.values(row)));
      parts.set(id, list);
    }
  const global = R4_GLOBAL.map((sql) => JSON.stringify(safeRows(sqlite, sql).map((row) => Object.values(row))));
  const result = new Map<string, string>();
  result.set('', global.join('|'));
  for (const [id, list] of parts) result.set(id, list.join('|'));
  extraFingerprints.set(sqlite, result);
  return result;
}

/**
 * Loader for the reports: one calculation per (database, project, period, role) while the
 * project's finance inputs are unchanged. The role is part of the key, so a value computed
 * for one role is never served to another (plan 16 FP6).
 */
export function cachedEconomicsLoader(context: Context, engine: FinanceEngine): ProjectEconomicsLoader {
  const generation = financeDatabaseGeneration(context.sqlite);
  const database = databaseKey(context.sqlite);
  return (projectId, from, to, principal) => {
    const key = [database, principal.role, projectId, from, to].join('\u0000');
    const hit = cache.get(key);
    const now = Date.now();
    if (generation && hit?.generation === generation && now - hit.at < MAX_AGE_MS) return hit.value;
    const base = projectFingerprints(context.sqlite).get(projectId) ?? '';
    const extra = r4Fingerprints(context.sqlite);
    const fingerprint = `${base}#${extra.get('') ?? ''}#${extra.get(projectId) ?? ''}`;
    if (hit && hit.fingerprint === fingerprint && now - hit.at < MAX_AGE_MS) {
      hit.generation = generation;
      return hit.value;
    }
    computeCount += 1;
    const value = engine.projectEconomics(projectId, from, to, principal);
    if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!);
    cache.set(key, { fingerprint, at: now, generation, value });
    return value;
  };
}

/** Read the work-value inputs already priced by Money's finance summary during this load.
 * Fall back to the repository whenever any visible project is absent or has changed. */
export function moneyWorkProjects(
  context: Context,
  projectIds: ReadonlySet<string>,
  period: Pick<FinancePeriod, 'from' | 'to'>,
): Array<Record<string, unknown>> | undefined {
  if (!canReadFinanceEngine(context.principal)) return;
  const generation = financeDatabaseGeneration(context.sqlite);
  if (!generation) return;
  const database = databaseKey(context.sqlite);
  const projects: Array<Record<string, unknown>> = [];
  for (const id of projectIds) {
    const key = [database, context.principal.role, id, period.from, period.to].join('\u0000');
    const hit = cache.get(key);
    if (!hit || hit.generation !== generation || Date.now() - hit.at >= MAX_AGE_MS) return;
    const project = hit.value;
    projects.push({
      projectId: id,
      projectNumber: project.projectNumber,
      projectName: project.projectName,
      clientName: project.clientName,
      currency: project.currency,
      ...project.workOverview,
    });
  }
  return projects;
}

export function requestPeriod(url: URL, today = new Date().toISOString().slice(0, 10)): FinancePeriod {
  return financePeriod(
    url.searchParams.get('period'),
    today,
    url.searchParams.get('from'),
    url.searchParams.get('to'),
  );
}

const ID = /^[A-Za-z0-9_.:-]{1,120}$/u;
export function requestId(url: URL, name: string): string | null {
  const value = url.searchParams.get(name);
  if (value === null || value === '') return null;
  if (!ID.test(value)) throw new FinanceInputError(`Invalid ${name}`);
  return value;
}

export function requestCurrency(url: URL): string {
  const value = url.searchParams.get('currency') ?? '';
  if (!/^[A-Z]{3}$/u.test(value)) throw new FinanceInputError('Choose a currency');
  return value;
}

export function financeHandlerError(error: unknown): Response {
  if (error instanceof FinanceInputError) return financeApiError(400, 'INVALID', error.message);
  if (error instanceof FinanceAccessError) return financeApiError(403, 'FINANCE_ONLY', 'Owner or finance access required');
  throw error;
}

/** Bigint-safe JSON (the engine already returns decimal strings; this is a guard). */
export function financeJson(value: unknown): Response {
  return new Response(
    JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? item.toString() : item)),
    { headers: { ...financeApiHeaders, 'content-type': 'application/json; charset=utf-8' } },
  );
}

/**
 * Income / Cost / Profit of the Money page and Home (same period windows as Money, same
 * cache): page data carries this summary only, never lines or breakdown rows (plan 08 11).
 * Null when the engine cannot run (it never blocks the page).
 */
export function moneyFinanceSummary(
  context: Context,
  periodKey: string | null,
  today = new Date().toISOString().slice(0, 10),
): FinanceSummary | null {
  if (!canReadFinanceEngine(context.principal)) return null;
  try {
    const period = financePeriod(
      ['this_month', 'last_month', 'this_year', 'last_year'].includes(periodKey ?? '') ? periodKey : 'this_month',
      today,
    );
    const key = JSON.stringify([context.principal.userId, context.principal.role, period]);
    return summaryCache(context.sqlite, key, () => {
      const engine = new FinanceEngine(context.sqlite);
      return financeSummary(engine, context.principal, period, {}, cachedEconomicsLoader(context, engine));
    });
  } catch (error) {
    console.error('finance summary unavailable', error instanceof Error ? error.message : error);
    return null;
  }
}
