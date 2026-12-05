import { inflateRawSync } from 'node:zlib';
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

const { GET: ledgerExport } = await import(
  '../../apps/portal/src/routes/app/api/invoice-collection-ledger/[format]/+server.ts'
);
const financeEngineFixtureModule = await import('../fixtures/finance-engine-fixture.ts');

function unzip(bytes: Uint8Array): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  const buffer = Buffer.from(bytes);
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8);
    const compressedLength = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = buffer.subarray(nameStart, nameStart + nameLength).toString('utf8');
    const compressed = buffer.subarray(dataStart, dataStart + compressedLength);
    files.set(name, method === 8 ? inflateRawSync(compressed) : Buffer.from(compressed));
    offset = dataStart + compressedLength;
  }
  return files;
}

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
      // Rates "Worker gets" (R5 follow-up: was missing from the list).
      'saveWorkerPay',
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

/**
 * R5 follow-up (R5 merge report): the invoice ledger. Billing's invoice lists and the Master
 * ledger read masterLedger, whose rows carry R4's frozen invoice cost (worker pay + extras),
 * contribution (profit) and margin, and the ledger CSV / XLSX export appends the cost basis,
 * freeze time and extras cost. A back office with pay off keeps the ledger (collections need
 * it) without any of those fields or columns; owner, finance and a back office with pay on
 * keep them.
 */
describe('invoice ledger with "sees worker pay" off (R5 follow-up)', () => {
  const { createFinanceEngineFixture, closeFinanceEngineFixture } = financeEngineFixtureModule;
  const engineFixtures: Array<ReturnType<typeof createFinanceEngineFixture>> = [];
  afterEach(() => engineFixtures.splice(0).forEach(closeFinanceEngineFixture));

  /** 16 h paid at 30.00 = cost 480.00; invoiced 1,200.00 (Saturday at 2x): profit 720.00, 60%. */
  const COST_SECRETS = ['48000', '72000', '480.00', '720.00', '6000'];
  const LEDGER_COST_KEY = /cost|contribution|margin|profit/iu;

  function issued() {
    const f = createFinanceEngineFixture();
    engineFixtures.push(f);
    f.setup({});
    f.time('2026-11-27', 480);
    f.time('2026-11-28', 480);
    const invoiceId = f.issue('2026-11-27', '2026-11-30');
    const access = new BackOfficeAccess(f.sqlite);
    const grant = (seesWorkerPay: boolean) =>
      access.set(f.owner, {
        userId: f.finance.userId,
        enabled: true,
        approvedEditsNeedOwner: true,
        seesWorkerPay,
        expectedVersion: access.get(f.owner, f.finance.userId).version,
      });
    const backOffice = (): Principal =>
      f.repository.principalFor(f.finance.userId, f.finance.sessionId);
    const context = (who: Principal) => ({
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
    });
    const locals = (who: Principal) => ({
      user: {
        id: who.userId,
        role: who.role,
        status: 'active',
        name: 'Finance',
        ...(who.backOffice ? { backOffice: who.backOffice } : {}),
      },
      session: { id: f.finance.sessionId },
      correlationId: 'ledger-pay-hidden',
    });
    const at = (path: string) => new URL(`http://localhost/j-aautomation/app${path}`);
    const ledgers = async (who: Principal) => {
      openPortalRepository.mockImplementation(() => context(who));
      const section = (name: string) =>
        sectionLoad({ locals: locals(who), params: { section: name }, url: at(`/${name}`) } as never);
      const billing = (await section('billing')) as {
        ledger: Array<Record<string, unknown>>;
        ledgerCostHidden?: boolean;
        draftProfit: Record<string, unknown>;
      };
      const ledger = (await section('ledger')) as {
        ledger: Array<Record<string, unknown>>;
        ledgerCostHidden?: boolean;
      };
      return { billing, ledger };
    };
    const exported = async (who: Principal, format: 'csv' | 'xlsx', query = '') => {
      openPortalRepository.mockImplementation(() => context(who));
      const response = await ledgerExport({
        locals: locals(who),
        params: { format },
        url: at(`/api/invoice-collection-ledger/${format}${query}`),
      } as never);
      expect(response.status).toBe(200);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (format === 'csv') return new TextDecoder().decode(bytes);
      return [...unzip(bytes).entries()]
        .filter(([name]) => name.startsWith('xl/'))
        .map(([, data]) => data.toString('utf8'))
        .join('\n');
    };
    return { f, invoiceId, grant, backOffice, ledgers, exported };
  }

  it('Billing and Master ledger rows carry no cost, profit or margin; pay on and finance keep them', async () => {
    const { f, invoiceId, grant, backOffice, ledgers } = issued();
    // Finance (no back office) and owner: the R4 cost columns are there.
    for (const who of [f.finance, f.owner]) {
      const shown = await ledgers(f.repository.principalFor(who.userId, who.sessionId));
      for (const rows of [shown.billing.ledger, shown.ledger.ledger]) {
        const row = rows.find((candidate) => candidate.invoiceId === invoiceId)!;
        expect(row).toMatchObject({ directCostMinor: '48000', contributionMinor: '72000', costBasis: 'pay' });
        expect(row).toHaveProperty('contributionMarginBps', '6000');
      }
      expect(shown.billing.ledgerCostHidden).toBe(false);
    }

    grant(false);
    const hidden = await ledgers(backOffice());
    expect(hidden.billing.ledgerCostHidden).toBe(true);
    expect(hidden.ledger.ledgerCostHidden).toBe(true);
    expect(hidden.billing.draftProfit).toEqual({});
    for (const rows of [hidden.billing.ledger, hidden.ledger.ledger]) {
      const row = rows.find((candidate) => candidate.invoiceId === invoiceId)!;
      // Still the collections ledger: amounts, balances and status are there.
      expect(row).toMatchObject({ subtotalMinor: '120000', currency: 'EUR' });
      expect(row).toHaveProperty('outstandingMinor');
      expect(row).toHaveProperty('paymentStatus');
      expect(Object.keys(row).filter((key) => LEDGER_COST_KEY.test(key))).toEqual([]);
      expect(payKeys(JSON.parse(JSON.stringify(rows)))).toEqual([]);
      for (const secret of ['48000', '72000'])
        expect({ secret, found: JSON.stringify(rows).includes(secret) }).toEqual({ secret, found: false });
    }

    grant(true);
    const visible = await ledgers(backOffice());
    expect(visible.billing.ledgerCostHidden).toBe(false);
    for (const rows of [visible.billing.ledger, visible.ledger.ledger])
      expect(rows.find((candidate) => candidate.invoiceId === invoiceId)).toMatchObject({
        directCostMinor: '48000',
        contributionMinor: '72000',
        contributionMarginBps: '6000',
      });
  });

  it('the ledger export leaves out every cost column for a back office with pay off only', async () => {
    const { f, grant, backOffice, exported } = issued();
    const costHeaders = /costBasis|costFrozenAt|extrasCostMinor|directCost|contribution|direct cost|Contribution|Cost basis|Cost frozen|extras cost|Cost is an estimate/u;
    const financePrincipal = f.repository.principalFor(f.finance.userId, f.finance.sessionId);
    const raw = await exported(financePrincipal, 'csv', '?layout=raw');
    expect(raw).toMatch(/costBasis/u);
    expect(raw).toMatch(/contributionMinor/u);
    expect(raw).toContain('48000');
    const xlsx = await exported(financePrincipal, 'xlsx');
    expect(xlsx).toMatch(/Total direct cost/u);
    expect(xlsx).toMatch(/Cost basis/u);

    grant(false);
    const who = backOffice();
    const hiddenRaw = await exported(who, 'csv', '?layout=raw');
    const hiddenReadable = await exported(who, 'csv');
    const hiddenXlsx = await exported(who, 'xlsx');
    for (const [name, text] of Object.entries({ hiddenRaw, hiddenReadable, hiddenXlsx })) {
      expect({ name, costHeader: costHeaders.test(text) }).toEqual({ name, costHeader: false });
      for (const secret of COST_SECRETS)
        expect({ name, secret, found: text.includes(secret) }).toEqual({ name, secret, found: false });
    }
    // The ledger itself is still exported: invoiced amount and outstanding balance.
    expect(hiddenRaw).toMatch(/subtotalMinor/u);
    expect(hiddenRaw).toContain('120000');
    expect(hiddenRaw).toMatch(/outstandingMinor/u);
    expect(hiddenXlsx).toMatch(/Outstanding client balance/u);

    grant(true);
    const shownRaw = await exported(backOffice(), 'csv', '?layout=raw');
    expect(shownRaw).toMatch(/costBasis/u);
    expect(shownRaw).toContain('48000');
  });

  it('internal period reports (labor cost, pay, contribution) are closed to a back office with pay off', () => {
    const { f, grant, backOffice } = issued();
    const now = new Date().toISOString();
    const insert = (id: string, audience: 'internal' | 'customer') =>
      f.sqlite
        .prepare(
          `INSERT INTO period_report(
             id,project_id,period_start,period_end,audience,report_type,state,snapshot_json,
             created_by,created_at,updated_at
           ) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          id,
          f.project.id,
          '2026-11-01',
          '2026-11-30',
          audience,
          'period_summary',
          'review',
          JSON.stringify({ finance: { workerCompensationMinor: '48000', approvedCostMinor: '48000' } }),
          f.owner.userId,
          now,
          now,
        );
    insert('pay-hidden-internal-report', 'internal');
    const financePrincipal = f.repository.principalFor(f.finance.userId, f.finance.sessionId);
    expect(f.v3.periodReportSnapshot(financePrincipal, 'pay-hidden-internal-report')).toHaveProperty('finance');
    expect(f.v3.listPeriodReports(financePrincipal).map((row) => row.id)).toContain('pay-hidden-internal-report');

    grant(false);
    const hidden = backOffice();
    expect(() => f.v3.periodReportSnapshot(hidden, 'pay-hidden-internal-report')).toThrow(
      /Internal report access required/u,
    );
    expect(f.v3.listPeriodReports(hidden).map((row) => row.id)).not.toContain('pay-hidden-internal-report');

    grant(true);
    expect(f.v3.periodReportSnapshot(backOffice(), 'pay-hidden-internal-report')).toHaveProperty('finance');
  });

  it('the Rates / New invoice pay and internal cost save refuses a back office with pay off', async () => {
    const { f, grant, backOffice } = issued();
    const { saveWorkerPay, saveWorkerCost, RateSaveError } = await import(
      '../../apps/portal/src/lib/server/rates-core.ts'
    );
    grant(false);
    const input = {
      projectId: f.project.id,
      workerId: f.worker.userId,
      amount: '99.00',
      basis: 'hourly',
      effectiveFrom: '2026-12-01',
    };
    for (const save of [saveWorkerPay, saveWorkerCost]) {
      let caught: unknown;
      try {
        save(f.sqlite, f.v3, backOffice(), input);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(RateSaveError);
      expect((caught as { code: string }).code).toBe('forbidden');
    }
    const rules = f.sqlite
      .prepare('SELECT COUNT(*) n FROM compensation_rule WHERE rate_minor=9900')
      .get() as { n: number };
    expect(rules.n).toBe(0);
  });
});

describe('period reports started by a back office with pay off', () => {
  it('the create response and the refresh result carry no internal figures', async () => {
    const { base, grant, principal } = seeded();
    grant(false);
    const hidden = principal();
    const input = {
      projectId: base.project.id,
      periodStart: '2026-08-01',
      periodEnd: '2026-08-31',
      reportLocale: 'en' as const,
      contentMode: 'hours_activity_all_technical' as const,
      technicalReportIds: [],
    };
    // Repository: both reports are created (the customer report needs the refresh), the
    // internal one comes back with no snapshot at all.
    const result = base.v3.refreshAndQueuePeriodReports(hidden, input);
    expect(result.reports.map((report) => report.audience).sort()).toEqual(['customer', 'internal']);
    const internal = result.reports.find((report) => report.audience === 'internal')!;
    expect(internal.snapshot).toEqual({});
    for (const secret of SECRETS) expect(JSON.stringify(result)).not.toContain(secret);
    expect(payKeys(JSON.parse(JSON.stringify(result)))).toEqual([]);
    const refreshed = base.v3.refreshPeriodReports(hidden, input);
    expect(refreshed.find((report) => report.audience === 'internal')!.snapshot).toEqual({});
    expect(JSON.stringify(refreshed)).not.toMatch(/financialSummary|timeEconomics/u);
    // The stored internal snapshot is complete: with pay on the same person gets it.
    grant(true);
    const stored = base.v3
      .refreshPeriodReports(principal(), input)
      .find((report) => report.audience === 'internal')!;
    expect(stored.snapshot).toHaveProperty('financialSummary');

    // Portal form action (Reports > period): counts and the job only.
    grant(false);
    const { reportActions } = await import(
      '../../apps/portal/src/lib/server/actions/operations-actions.ts'
    );
    openPortalRepository.mockImplementation(() => ({
      sqlite: { prepare: base.sqlite.prepare.bind(base.sqlite), close: vi.fn() },
      principal: principal(),
      repository: base.repository,
      v3: base.v3,
    }));
    const form = new FormData();
    for (const [key, value] of Object.entries(input))
      if (typeof value === 'string') form.set(key, value);
    const response = await reportActions.generatePeriodReports({
      locals: { user: { id: base.finance.userId, role: 'finance_admin', status: 'active' } },
      params: { section: 'reports' },
      request: new Request('http://localhost/j-aautomation/app/reports?/generatePeriodReports', {
        method: 'POST',
        body: form,
      }),
    } as never);
    const json = JSON.stringify(response);
    expect(json).not.toMatch(/snapshot|financialSummary|timeEconomics/u);
    for (const secret of SECRETS) expect(json).not.toContain(secret);
  });
});
