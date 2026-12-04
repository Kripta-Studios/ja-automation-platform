import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@ja/domain';
import {
  closeFinanceEngineFixture,
  createFinanceEngineFixture,
  type FinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

const state = vi.hoisted(() => ({ context: null as unknown }));
vi.mock('$lib/server/portal-repository', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  openPortalRepository: () => state.context,
}));
import { GET as summaryGet } from '../../apps/portal/src/routes/app/api/finance/summary/+server.ts';
import { GET as breakdownGet } from '../../apps/portal/src/routes/app/api/finance/breakdown/+server.ts';
import { GET as linesGet } from '../../apps/portal/src/routes/app/api/finance/lines/+server.ts';
import { clearFinanceEngineCache } from '../../apps/portal/src/lib/server/finance-engine-api.ts';

/**
 * R4 plan 08 section 11: the budget is a test, not a hope. A request fails when it takes
 * more than twice its budget (server time, warm and cold) or when its payload is above the
 * limit. Fixture: the KHS-shaped project with R4_PERF_ENTRIES approved time entries spread
 * over 2026 (default 5,000; the plan's 50-project / 20,000-entry run is
 * R4_PERF_ENTRIES=20000). R4_PERF_SLACK multiplies the limits on a busy machine.
 */
const ENTRIES = Number(process.env.R4_PERF_ENTRIES ?? 5000);
const SLACK = Number(process.env.R4_PERF_SLACK ?? 1);
const BUDGET = {
  summary: { warm: 300, cold: 1500, bytes: 20_000 },
  breakdown: { warm: 200, cold: 800, bytes: 100_000 },
  lines: { warm: 150, cold: 500, bytes: 60_000 },
} as const;

let f: FinanceEngineFixture;

function locals(principal: Principal) {
  const sqlite = new Proxy(f.sqlite, {
    get(target, name) {
      if (name === 'close') return () => undefined;
      const value = Reflect.get(target, name);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  state.context = { sqlite, repository: f.repository, v3: f.v3, principal };
  return { user: { id: principal.userId }, session: { id: principal.sessionId }, correlationId: 'perf' };
}

async function timed(handler: typeof summaryGet, path: string) {
  const start = performance.now();
  const response = await handler({
    locals: locals(f.finance),
    url: new URL(`http://localhost/app/api/finance/${path}`),
  } as never);
  const text = await response.text();
  const ms = performance.now() - start;
  expect(response.status).toBe(200);
  return { ms, bytes: Buffer.byteLength(text), body: JSON.parse(text) as Record<string, unknown> };
}

const period = 'period=custom&from=2026-01-01&to=2026-12-02';

beforeAll(() => {
  f = createFinanceEngineFixture({ r4Schema: true });
  f.setup({ roundHoursUp: true, roundPaidHoursUp: true });
  f.perDiem('5000', '4000');
  const template = f.time('2026-01-05', 480);
  const insert = f.sqlite.prepare(
    `INSERT INTO time_entry(id,project_id,worker_id,work_date,category,minutes,approval_state,billability_state,
       invoice_id,created_at,updated_at,version,project_timezone,activity_summary,submitted_at,approved_by,
       approved_at,finance_approved_by,finance_approved_at,billing_status)
     SELECT ?,project_id,worker_id,?,?,?,approval_state,billability_state,NULL,created_at,updated_at,version,
            project_timezone,activity_summary,submitted_at,approved_by,approved_at,finance_approved_by,
            finance_approved_at,billing_status
       FROM time_entry WHERE id=?`,
  );
  const days: string[] = [];
  for (let time = Date.UTC(2026, 0, 6); time <= Date.UTC(2026, 11, 2); time += 86_400_000)
    days.push(new Date(time).toISOString().slice(0, 10));
  f.sqlite.exec('BEGIN');
  for (let index = 1; index < ENTRIES; index += 1)
    insert.run(
      randomUUID(),
      days[index % days.length]!,
      index % 7 === 0 ? 'travel' : 'regular',
      60 + (index % 8) * 30,
      template,
    );
  f.sqlite.exec('COMMIT');
}, 600_000);

afterAll(() => {
  state.context = null;
  closeFinanceEngineFixture(f);
});

describe(`finance engine performance (${ENTRIES} entries)`, () => {
  it('summary, one breakdown tab and one page of lines stay within twice their budget', async () => {
    const results: Record<string, { cold: number; warm: number; bytes: number }> = {};
    const cases = [
      ['summary', summaryGet, `summary?${period}`],
      ['breakdown', breakdownGet, `breakdown?by=worker&currency=EUR&${period}&limit=25`],
      ['lines', linesGet, `lines?currency=EUR&${period}&projectId=${f.project.id}&limit=50`],
    ] as const;
    for (const [name, handler, path] of cases) {
      clearFinanceEngineCache();
      const cold = await timed(handler, path);
      const warm = Math.min(...(await Promise.all([0, 1, 2].map(() => timed(handler, path)))).map((r) => r.ms));
      results[name] = { cold: Math.round(cold.ms), warm: Math.round(warm), bytes: cold.bytes };
    }
    // Recorded with the run so a regression shows its numbers.
    expect.soft(results).toBeDefined();
    process.stdout.write(`R4 performance ${ENTRIES} entries: ${JSON.stringify(results)}\n`);
    for (const [name, result] of Object.entries(results)) {
      const budget = BUDGET[name as keyof typeof BUDGET];
      expect(result.warm, `${name} warm ms`).toBeLessThanOrEqual(budget.warm * 2 * SLACK);
      expect(result.cold, `${name} cold ms`).toBeLessThanOrEqual(budget.cold * 2 * SLACK);
      expect(result.bytes, `${name} payload bytes`).toBeLessThanOrEqual(budget.bytes);
    }
  }, 600_000);

  it('never returns more than one page of lines and keeps every figure exact', async () => {
    const lines = await timed(linesGet, `lines?currency=EUR&${period}&projectId=${f.project.id}&limit=500`);
    expect((lines.body.lines as unknown[]).length).toBeLessThanOrEqual(50);
    expect(lines.body.nextCursor).not.toBeNull();
    const summary = await timed(summaryGet, `summary?${period}`);
    const [eur] = summary.body.currencies as Array<Record<string, string>>;
    expect(eur!.incomeMinor).toMatch(/^\d+$/u);
    for (const by of ['project', 'month', 'worker'])
      expect(
        ((await timed(breakdownGet, `breakdown?by=${by}&currency=EUR&${period}`)).body.total as Record<string, string>)
          .incomeMinor,
      ).toBe(eur!.incomeMinor);
  }, 600_000);
});
