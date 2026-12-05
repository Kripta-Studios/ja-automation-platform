import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackOfficeAccess, type Principal } from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * R5 B12 / B14 (plan 10, 4.3): a back office with "sees worker pay" off still opens the mixed
 * screens (Money, Home, project page, Team, hours, expenses, Cash calendar), but their server
 * payloads carry no worker pay, internal cost, cost, profit or margin. Pay on: the same screens
 * carry what finance sees. The checks walk the real loader output, so a field added later to a
 * repository fails here instead of reaching the browser.
 */
vi.setConfig({ testTimeout: 240_000 });
const openPortalRepository = vi.fn();
vi.mock('$lib/server/portal-repository', () => ({ openPortalRepository }));
vi.mock('$lib/server/mail-directory', () => ({ listMailboxAccounts: vi.fn(() => []) }));

const { sectionLoad } = await import('../../apps/portal/src/routes/app/[section]/section-load.ts');
const { load: projectLoad } = await import(
  '../../apps/portal/src/routes/app/projects/[id]/+page.server.ts'
);
const { load: homeLoad } = await import('../../apps/portal/src/routes/app/+page.server.ts');
const { load: cashLoad } = await import(
  '../../apps/portal/src/routes/app/finance/cash/+page.server.ts'
);
const { backOfficeRouteBlocked } = await import(
  '../../apps/portal/src/lib/server/back-office-visibility.ts'
);

const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  openPortalRepository.mockReset();
  for (const value of fixtures.splice(0)) closeB5LifecycleSecurityFixture(value);
});

/** Pay rate 55.31/h; 16 approved hours = labor cost 884.96; a settled pay run of 884.96. */
const SECRETS = ['5531', '55.31', '88496', '884.96'];
const PAY_KEY =
  /cost|margin|profit|contribution|compensation|payAmount|payType|payRate|payCurrency|payMethod|internal|^payable$|^paid$|^unconfirmed$|^outgoing$|workerPerDiem|workerAllowance|perDiemWorker|allowanceWorker|overtimeWorker|personPayInterval|payIntervals/iu;
// Not pay: cost center code (project reference), refunds and "invoiced outside" flags.
const ALLOWED = /^costCenter|cost_center|^reimbursement|Reimbursement/u;

function payKeys(value: unknown, path = '$'): string[] {
  if (Array.isArray(value)) return value.flatMap((item, index) => payKeys(item, `${path}[${index}]`));
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => [
    ...(PAY_KEY.test(key) &&
    !ALLOWED.test(key) &&
    child !== null &&
    child !== undefined &&
    !(Array.isArray(child) && child.length === 0)
      ? [`${path}.${key}`]
      : []),
    ...payKeys(child, `${path}.${key}`),
  ]);
}

function seeded() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const owner = stepUpB5Principal(base.sqlite, base.owner, 'pay-hidden-owner');
  const financeSession = stepUpB5Principal(base.sqlite, base.finance, 'pay-hidden-bo');
  base.v3.createCompensationRule(financeSession, {
    workerId: base.worker.userId,
    projectId: base.project.id,
    currency: 'EUR',
    ruleType: 'Hourly',
    rateMinor: 5_531n,
    effectiveFrom: '2026-01-01',
  });
  for (const day of ['2026-08-04', '2026-08-05']) {
    const row = base.repository.createTimeEntry(base.worker, {
      projectId: base.project.id,
      workDate: day,
      category: 'regular',
      minutes: 480,
      summary: `Commissioning ${day}`,
    });
    base.repository.submitTime(base.worker, row.id, row.version);
    base.repository.operationalApproveTime(base.manager, row.id, 'approved');
    base.repository.financeApproveTime(financeSession, row.id, true);
  }
  const now = new Date().toISOString();
  base.sqlite
    .prepare(
      `INSERT INTO compensation_settlement(
         id,worker_id,project_id,compensation_rule_id,period_start,period_end,
         source_basis,source_amount_minor,amount_minor,currency,state,settled_at,
         expected_payment_on,created_at,updated_at
       ) VALUES('pay-hidden-settlement',?,?,(SELECT id FROM compensation_rule LIMIT 1),
         '2026-08-01','2026-08-15','approved_labor',88496,88496,'EUR','settled',?,'2026-08-20',?,?)`,
    )
    .run(base.worker.userId, base.project.id, now, now, now);
  const access = new BackOfficeAccess(base.sqlite);
  const grant = (seesWorkerPay: boolean) =>
    access.set(owner, {
      userId: base.finance.userId,
      enabled: true,
      approvedEditsNeedOwner: true,
      seesWorkerPay,
      expectedVersion: access.get(owner, base.finance.userId).version,
    });
  const principal = (): Principal =>
    base.repository.principalFor(base.finance.userId, financeSession.sessionId);
  const context = (who: Principal) => ({
    sqlite: {
      prepare: base.sqlite.prepare.bind(base.sqlite),
      exec: base.sqlite.exec.bind(base.sqlite),
      close: vi.fn(),
    },
    principal: who,
    repository: base.repository,
    v3: base.v3,
  });
  const locals = (who: Principal) => ({
    user: {
      id: who.userId,
      role: who.role,
      status: 'active',
      name: 'Back office',
      ...(who.backOffice ? { backOffice: who.backOffice } : {}),
    },
    session: { id: financeSession.sessionId },
    correlationId: 'pay-hidden',
  });
  /** Every mixed screen the back office opens, as the browser would receive it. */
  const screens = async (who: Principal) => {
    openPortalRepository.mockImplementation(() => context(who));
    const at = (path: string) => new URL(`http://localhost/j-aautomation/app${path}`);
    const section = (name: string, path: string) =>
      sectionLoad({ locals: locals(who), params: { section: name }, url: at(path) } as never);
    return {
      money: await section('finance', '/finance?period=this_year'),
      team: await section('projects', `/projects?view=team&person=${base.worker.userId}`),
      time: await section('time', '/time?view=review'),
      expenses: await section('expenses', '/expenses'),
      project: await projectLoad({
        locals: locals(who),
        params: { id: base.project.id },
        url: at(`/projects/${base.project.id}?tab=settings&group=billing`),
      } as never),
      home: await homeLoad({ locals: locals(who), url: at('/') } as never),
      cash: await cashLoad({ locals: locals(who), url: at('/finance/cash') } as never),
    };
  };
  return { base, grant, principal, screens };
}

describe('back office with "sees worker pay" off (B12)', () => {
  it('mixed screens carry no pay, cost, profit or margin; pay on shows what finance sees (B14)', async () => {
    const { grant, principal, screens } = seeded();
    grant(false);
    const hidden = await screens(principal());
    for (const [name, data] of Object.entries(hidden)) {
      const json = JSON.stringify(data);
      expect({ name, keys: payKeys(JSON.parse(json)) }).toEqual({ name, keys: [] });
      for (const secret of SECRETS) expect({ name, secret, found: json.includes(secret) }).toEqual({
        name,
        secret,
        found: false,
      });
    }
    // Still useful: income side of Money and the Client pays sheet are there.
    const money = (hidden.money as { moneyOverview: { currencies: unknown[]; payHidden?: boolean } })
      .moneyOverview;
    expect(money.payHidden).toBe(true);
    const project = hidden.project as {
      payHidden: boolean;
      billingSetup: { people: Array<{ name: string }> } | null;
    };
    expect(project.payHidden).toBe(true);

    // Pay on: the same back office sees cost and the pay rule like finance.
    grant(true);
    const shown = await screens(principal());
    const shownMoney = (shown.money as { moneyOverview: { currencies: Array<Record<string, unknown>> } })
      .moneyOverview;
    expect(shownMoney.currencies[0]).toHaveProperty('costsMinor');
    expect(shownMoney.currencies[0]).toHaveProperty('marginMinor');
    const shownProject = shown.project as {
      payHidden: boolean;
      billingSetup: { people: Array<Record<string, unknown>> } | null;
    };
    expect(shownProject.payHidden).toBe(false);
    expect(JSON.stringify(shownProject.billingSetup?.people)).toContain('55.31');
    expect(JSON.stringify(shown.home)).toContain('payable');
    expect(JSON.stringify(shown.cash)).toContain('worker_compensation');
  });
});

describe('pay routes and pay-writing actions (B11)', () => {
  const off = { seesWorkerPay: false };
  const on = { seesWorkerPay: true };
  const blocked = (route: string, method = 'GET', back = off) => {
    const url = new URL(`http://localhost${route}`);
    return backOfficeRouteBlocked(url.pathname, url.searchParams, back, method);
  };
  it('refuses the cost calculation, worked examples and pay-writing form actions with pay off', () => {
    expect(blocked('/projects/p1/calculation')).toBe(true);
    expect(blocked('/finance/preview')).toBe(true);
    // R4 finance engine: Income / Cost / Profit API and the overhead switch.
    for (const route of ['/api/finance/summary', '/api/finance/breakdown', '/api/finance/lines'])
      expect({ route, blocked: blocked(route) }).toEqual({ route, blocked: true });
    expect(blocked('/api/projects/p1/overhead', 'POST')).toBe(true);
    expect(blocked('/api/finance/summary', 'GET', on)).toBe(false);
    for (const action of [
      'savePersonTerms',
      'savePeopleTerms',
      'saveProjectPersonDefaults',
      'setAssignmentExtras',
      'setAssignmentPayInterval',
      // R1: pay currency and the Extras defaults ("Worker gets") are pay too.
      'setAssignmentPayCurrency',
      'setProjectExtraDefaults',
      'setPersonPayInterval',
      'createCompensationRule',
      'createInternalCostRule',
    ])
      expect({ action, blocked: blocked(`/projects/p1?/${action}`, 'POST') }).toEqual({
        action,
        blocked: true,
      });
    // The client price, invoices and the page itself stay open.
    expect(blocked('/projects/p1?/setClientRate', 'POST')).toBe(false);
    expect(blocked('/projects/p1?/createInvoiceDraft', 'POST')).toBe(false);
    expect(blocked('/projects/p1')).toBe(false);
    expect(blocked('/finance')).toBe(false);
    // Pay on: allowed like finance; no back office: never blocked here.
    expect(blocked('/projects/p1?/savePersonTerms', 'POST', on)).toBe(false);
    expect(blocked('/projects/p1/calculation', 'GET', on)).toBe(false);
    expect(
      backOfficeRouteBlocked('/projects/p1/calculation', new URLSearchParams(), null, 'GET'),
    ).toBe(false);
  });
});
