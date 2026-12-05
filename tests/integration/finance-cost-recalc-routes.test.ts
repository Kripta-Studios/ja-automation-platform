import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackOfficeAccess, type Principal } from '@ja/database';
import {
  AL_JOMAIH_ENTRIES,
  closeFinanceEngineFixture,
  createFinanceEngineFixture,
  type FinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

/**
 * Routes of "Recalculate cost with today's rules" (plan 08 6.5): session, role, origin and
 * body checks; a back office with "sees worker pay" off is refused on the server (route block
 * list and domain check); owner gets the preview and writes revision 2 once per request key.
 */
vi.setConfig({ testTimeout: 240_000 });
const openPortalRepository = vi.fn();
vi.mock('$lib/server/portal-repository', () => ({ openPortalRepository }));

const single = await import('../../apps/portal/src/routes/app/api/invoices/[id]/cost-recalc/+server.ts');
const bulk = await import('../../apps/portal/src/routes/app/api/invoices/cost-recalc/+server.ts');
const { backOfficeRouteBlocked } = await import('../../apps/portal/src/lib/server/back-office-visibility.ts');

const origin = 'https://portal.example';
type Handler = (event: never) => Response | Promise<Response>;
const fixtures: FinanceEngineFixture[] = [];
afterEach(() => {
  openPortalRepository.mockReset();
  fixtures.splice(0).forEach(closeFinanceEngineFixture);
});

function event(
  role: string | null,
  init: { method?: string; body?: unknown; origin?: string; search?: string; id?: string; user?: Record<string, unknown> } = {},
) {
  const url = new URL(`${origin}/app/api/invoices/${init.id ?? 'inv-1'}/cost-recalc${init.search ?? ''}`);
  const request = new Request(url, {
    method: init.method ?? 'GET',
    headers: { origin: init.origin ?? origin, 'content-type': 'application/json' },
    ...(init.method && init.method !== 'GET' ? { body: JSON.stringify(init.body ?? {}) } : {}),
  });
  return {
    url,
    request,
    params: { id: init.id ?? 'inv-1' },
    locals: {
      correlationId: 'test-correlation',
      user: role ? { id: 'u1', name: 'U', email: 'u@example.test', role, ...init.user } : null,
      session: role ? { id: 's1', userId: 'u1', expiresAt: new Date(Date.now() + 60_000) } : null,
    },
  } as never;
}

const roles = ['owner_admin', 'finance_admin', 'project_manager', 'worker', 'crew_leader', 'supplier_user', 'auditor_read_only'];
const allowed = ['owner_admin', 'finance_admin'];

describe('cost recalculation routes refuse before touching the database', () => {
  it.each([
    ['single POST', single.POST as Handler],
    ['bulk POST', bulk.POST as Handler],
  ])('%s: 401, 403 for other roles and cross-origin, 400 for a bad body', async (_name, handler) => {
    expect((await handler(event(null, { method: 'POST' }))).status).toBe(401);
    for (const role of roles.filter((candidate) => !allowed.includes(candidate)))
      expect((await handler(event(role, { method: 'POST', body: {} }))).status).toBe(403);
    expect((await handler(event('owner_admin', { method: 'POST', body: {}, origin: 'https://evil.example' }))).status).toBe(403);
    const bad = await handler(event('owner_admin', { method: 'POST', body: { unexpected: true } }));
    expect(bad.status).toBe(400);
    expect(bad.headers.get('cache-control')).toBe('private, no-store');
    expect(openPortalRepository).not.toHaveBeenCalled();
  });

  it.each([
    ['single GET', single.GET as Handler, ''],
    ['bulk GET', bulk.GET as Handler, '?ids=inv-1'],
  ])('%s: 401 and 403 for other roles', async (_name, handler, search) => {
    expect((await handler(event(null, { search }))).status).toBe(401);
    for (const role of roles.filter((candidate) => !allowed.includes(candidate)))
      expect((await handler(event(role, { search }))).status).toBe(403);
    expect(openPortalRepository).not.toHaveBeenCalled();
  });

  it('the back-office block list covers both paths only while pay is hidden', () => {
    for (const path of ['/api/invoices/inv-1/cost-recalc', '/api/invoices/cost-recalc']) {
      expect(backOfficeRouteBlocked(path, new URLSearchParams(), { seesWorkerPay: false }, 'POST')).toBe(true);
      expect(backOfficeRouteBlocked(path, new URLSearchParams(), { seesWorkerPay: true }, 'POST')).toBe(false);
      expect(backOfficeRouteBlocked(path, new URLSearchParams(), null, 'POST')).toBe(false);
    }
  });
});

describe('cost recalculation routes with a database', () => {
  function seeded() {
    const f = createFinanceEngineFixture();
    fixtures.push(f);
    f.setup({ roundHoursUp: true, roundPaidHoursUp: true });
    f.perDiemPaidIn('USD', '5000', '4000');
    for (const [date, category, minutes] of AL_JOMAIH_ENTRIES) f.time(date, minutes, category);
    const invoiceId = f.issue('2026-11-27', '2026-12-02');
    // As left by the build before R4: no rows of its own (setup only lifts the guard).
    const trigger = f.sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='finance_internal_cost_snapshot_no_delete'")
      .get() as { sql: string };
    f.sqlite.exec('DROP TRIGGER finance_internal_cost_snapshot_no_delete');
    f.sqlite.prepare('DELETE FROM finance_internal_cost_snapshot WHERE invoice_id=?').run(invoiceId);
    f.sqlite.exec(trigger.sql);
    const use = (who: Principal) =>
      openPortalRepository.mockImplementation(() => ({
        sqlite: new Proxy(f.sqlite, {
          get(target, key) {
            if (key === 'close') return vi.fn();
            const member = Reflect.get(target, key, target) as unknown;
            return typeof member === 'function' ? member.bind(target) : member;
          },
        }),
        principal: who,
        repository: f.repository,
        v3: f.v3,
      }));
    return { f, invoiceId, use };
  }

  it('owner: preview, then one revision per request key', async () => {
    const { f, invoiceId, use } = seeded();
    use(f.owner);
    const preview = await (single.GET as Handler)(event('owner_admin', { id: invoiceId }));
    expect(preview.status).toBe(200);
    const body = (await preview.json()) as { preview: Record<string, unknown> };
    expect(body.preview).toMatchObject({ eligible: true, current: { costRevision: 1, costBasis: 'old_rule' } });
    const post = () =>
      (single.POST as Handler)(
        event('owner_admin', {
          id: invoiceId,
          method: 'POST',
          body: { reason: 'Per diem missing', requestKey: 'route-request-0001', expectedRevision: 1 },
        }),
      );
    const first = (await (await post()).json()) as { result: Record<string, unknown> };
    expect(first.result).toMatchObject({ replayed: false, costRevision: 2 });
    const again = (await (await post()).json()) as { result: Record<string, unknown> };
    expect(again.result).toMatchObject({ replayed: true, costRevision: 2 });
    const count = f.sqlite
      .prepare("SELECT COUNT(*) n FROM audit_event WHERE action='invoice.cost_recalculated' AND entity_id=?")
      .get(invoiceId) as { n: number };
    expect(count.n).toBe(1);
  });

  it('back office with pay hidden: 403 from the domain even past the route block list', async () => {
    const { f, invoiceId, use } = seeded();
    const access = new BackOfficeAccess(f.sqlite);
    access.set(f.owner, {
      userId: f.finance.userId,
      enabled: true,
      approvedEditsNeedOwner: true,
      seesWorkerPay: false,
      expectedVersion: access.get(f.owner, f.finance.userId).version,
    });
    const hidden = f.repository.principalFor(f.finance.userId, f.finance.sessionId);
    use(hidden);
    const preview = await (single.GET as Handler)(event('finance_admin', { id: invoiceId }));
    expect(preview.status).toBe(403);
    const write = await (single.POST as Handler)(
      event('finance_admin', {
        id: invoiceId,
        method: 'POST',
        body: { reason: 'x', requestKey: 'route-request-0002' },
      }),
    );
    expect(write.status).toBe(403);
    const bulkWrite = await (bulk.POST as Handler)(
      event('finance_admin', {
        method: 'POST',
        body: { invoiceIds: [invoiceId], reason: 'x', requestKey: 'route-bulk-0001' },
      }),
    );
    expect(bulkWrite.status).toBe(403);
    const rows = f.sqlite
      .prepare('SELECT COUNT(*) n FROM finance_internal_cost_snapshot WHERE invoice_id=?')
      .get(invoiceId) as { n: number };
    expect(rows.n).toBe(0);
  });
});
