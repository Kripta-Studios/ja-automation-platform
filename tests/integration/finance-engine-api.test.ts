import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@ja/domain';
import { stepUpB5Principal } from '../fixtures/b5-lifecycle-security-fixture.ts';
import {
  AL_JOMAIH_ENTRIES,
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
import {
  clearFinanceEngineCache,
  financeEngineComputeCount,
  moneyWorkProjects,
} from '../../apps/portal/src/lib/server/finance-engine-api.ts';

/** R4-PV (plan 16 9.4) and RE1/RE3 through HTTP. */
let f: FinanceEngineFixture;
beforeEach(() => {
  clearFinanceEngineCache();
  f = createFinanceEngineFixture();
  f.setup({ roundHoursUp: true, roundPaidHoursUp: true });
  f.perDiem('5000', '4000');
  for (const [date, category, minutes] of AL_JOMAIH_ENTRIES) f.time(date, minutes, category);
});
afterEach(() => {
  state.context = null;
  closeFinanceEngineFixture(f);
});

function as(principal: Principal) {
  const sqlite = new Proxy(f.sqlite, {
    get(target, name) {
      if (name === 'close') return () => undefined;
      const value = Reflect.get(target, name);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  state.context = { sqlite, repository: f.repository, v3: f.v3, principal };
  return { user: { id: principal.userId }, session: { id: principal.sessionId }, correlationId: 'finance-api' };
}

const period = 'period=custom&from=2026-11-27&to=2026-12-02';
async function call(handler: typeof summaryGet, path: string, locals: unknown) {
  const response = await handler({ locals, url: new URL(`http://localhost/app/api/finance/${path}`) } as never);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe('finance endpoints', () => {
  it('owner and finance read the tiles; the five tabs and the lines add up to them', async () => {
    const locals = as(f.finance);
    const summary = await call(summaryGet, `summary?${period}`, locals);
    expect(summary.status).toBe(200);
    const [eur] = summary.body.currencies as Array<Record<string, string>>;
    expect(eur).toMatchObject({ incomeMinor: '367500', costMinor: '213000', profitMinor: '154500', marginBps: '4204' });
    for (const by of ['project', 'client', 'month', 'invoice', 'worker']) {
      const tab = await call(breakdownGet, `breakdown?by=${by}&currency=EUR&${period}`, locals);
      expect(tab.status).toBe(200);
      expect((tab.body.total as Record<string, string>).incomeMinor).toBe('367500');
      expect((tab.body.total as Record<string, string>).costMinor).toBe('213000');
    }
    const lines = await call(linesGet, `lines?currency=EUR&${period}&projectId=${f.project.id}&limit=50`, locals);
    expect(lines.status).toBe(200);
    expect((lines.body.total as Record<string, string>).incomeMinor).toBe('367500');
    expect((lines.body.lines as unknown[]).length).toBeLessThanOrEqual(50);
    const owner = await call(summaryGet, `summary?${period}`, as(f.owner));
    expect(owner.status).toBe(200);
  });

  it('refuses project managers and workers (403), and a request without a session (401)', async () => {
    const manager = stepUpB5Principal(f.sqlite, f.manager, 'finance-api-pm');
    for (const principal of [manager, f.worker]) {
      for (const [handler, path] of [
        [summaryGet, `summary?${period}`],
        [breakdownGet, `breakdown?by=worker&currency=EUR&${period}`],
        [linesGet, `lines?currency=EUR&${period}&projectId=${f.project.id}`],
      ] as const) {
        const result = await call(handler, path, as(principal));
        expect(result.status).toBe(403);
        expect(JSON.stringify(result.body)).not.toMatch(/incomeMinor|costMinor|profit/u);
      }
    }
    const anonymous = await call(summaryGet, `summary?${period}`, {});
    expect(anonymous.status).toBe(401);
  });

  it('an unknown project answers like no data, and an unbounded lines request is refused', async () => {
    const locals = as(f.finance);
    const unknown = await call(summaryGet, `summary?${period}&projectId=unknown-project`, locals);
    expect(unknown.status).toBe(200);
    expect(unknown.body.currencies).toEqual([]);
    const unbounded = await call(linesGet, `lines?currency=EUR&${period}`, locals);
    expect(unbounded.status).toBe(400);
  });

  it('reuses the cached project figures until the project changes', async () => {
    const locals = as(f.finance);
    await call(summaryGet, `summary?${period}`, locals);
    const first = financeEngineComputeCount();
    const ids = new Set([f.project.id]);
    const window = { from: '2026-11-27', to: '2026-12-02' };
    const ctx = state.context as Parameters<typeof moneyWorkProjects>[0];
    const work = moneyWorkProjects(ctx, ids, window);
    expect(work).toHaveLength(1);
    const expected = f.v3.financePortfolio(f.finance, window.from, window.to).projects;
    expect(expected.find((project) => project.projectId === f.project.id)).toMatchObject(work![0]!);
    expect(moneyWorkProjects(ctx, ids, { ...window, from: '2026-11-26' })).toBeUndefined();

    await call(breakdownGet, `breakdown?by=project&currency=EUR&${period}`, locals);
    expect(financeEngineComputeCount()).toBe(first);
    f.time('2026-12-02', 60);
    expect(moneyWorkProjects(ctx, ids, window)).toBeUndefined();
    // A new connection-level read sees the change (the fingerprint follows the tables).
    await call(summaryGet, `summary?${period}`, as(f.finance));
    expect(financeEngineComputeCount()).toBe(first + 1);
    // A named item may be appended to the current extras version without a new parent row.
    const extra = f.sqlite.prepare(
      'SELECT e.id FROM assignment_extra e JOIN project_member m ON m.id=e.project_member_id WHERE m.project_id=? AND m.user_id=? ORDER BY e.version DESC LIMIT 1',
    ).get(f.project.id, f.worker.userId)!;
    f.sqlite.prepare(`
      INSERT INTO assignment_extra_item(id,assignment_extra_id,position,kind,counted,worker_unit_minor)
      SELECT 'cache-extra-meals',?,COALESCE(MAX(position),0)+1,'meals','day',400
        FROM assignment_extra_item WHERE assignment_extra_id=?
    `).run(extra.id!, extra.id!);
    await call(summaryGet, `summary?${period}`, as(f.finance));
    expect(financeEngineComputeCount()).toBe(first + 2);
  });
});
