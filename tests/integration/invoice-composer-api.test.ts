import { AssignmentExpensePolicyRepository } from '@ja/database';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
const state = vi.hoisted(() => ({ context: null as unknown }));
vi.mock('$lib/server/portal-repository', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  openPortalRepository: () => state.context,
}));
import { GET, POST } from '../../apps/portal/src/routes/app/api/billing/composer/+server.ts';

let fixture: B5LifecycleSecurityFixture;
let scope: { projectId: string; billingRuleId: string; periodStart: string; periodEnd: string };
let context: {
  sqlite: B5LifecycleSecurityFixture['sqlite'];
  repository: B5LifecycleSecurityFixture['repository'];
  v3: B5LifecycleSecurityFixture['v3'];
  principal: B5LifecycleSecurityFixture['owner'];
};
beforeEach(() => {
  fixture = createB5LifecycleSecurityFixture();
  fixture.worker = stepUpB5Principal(fixture.sqlite, fixture.worker, 'composer-api-worker');
  const owner = stepUpB5Principal(fixture.sqlite, fixture.owner, 'composer-api-owner');
  const sqlite = new Proxy(fixture.sqlite, {
    get(target, name) {
      if (name === 'close') return () => undefined;
      const value = Reflect.get(target, name);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  context = { sqlite, repository: fixture.repository, v3: fixture.v3, principal: owner };
  state.context = context;
  const issuer = fixture.repository.createLegalEntity(owner, {
    code: 'API',
    legalName: 'API issuer',
    currency: 'EUR',
    billingAddress: 'Address',
    companyIdentifiers: 'API',
  });
  const rule = fixture.repository.createBillingRule(owner, {
    projectId: fixture.project.id,
    legalEntityId: issuer.id,
    streamType: 'labor',
    cadenceType: 'custom',
    currency: 'EUR',
    effectiveFrom: '2026-08-01',
  });
  scope = {
    projectId: fixture.project.id,
    billingRuleId: rule.id,
    periodStart: '2026-08-01',
    periodEnd: '2026-08-31',
  };
  fixture.v3.createClientLaborRate(owner, {
    projectId: fixture.project.id,
    workerId: fixture.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 6000n,
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-08-01',
  });
  fixture.v3.createInternalCostRule(owner, {
    projectId: fixture.project.id,
    workerId: fixture.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 2000n,
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-08-01',
  });
  fixture.v3.createCompensationRule(owner, {
    projectId: fixture.project.id,
    workerId: fixture.worker.userId,
    currency: 'EUR',
    ruleType: 'Hourly',
    rateMinor: 1000n,
    overtimeMethod: 'NONE',
    travelMethod: 'BASE',
    effectiveFrom: '2026-08-01',
  });
});
afterEach(() => {
  state.context = null;
  closeB5LifecycleSecurityFixture(fixture);
});
const locals = () => ({
  user: { id: context.principal.userId },
  session: { id: context.principal.sessionId },
  correlationId: 'composer-api-test',
});
async function post(body: unknown, origin = 'http://localhost') {
  const url = new URL('http://localhost/j-aautomation/app/api/billing/composer');
  return POST({
    locals: locals(),
    url,
    request: new Request(url, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  } as never);
}
function time(minutes: number, workDate = '2026-08-20') {
  const row = fixture.repository.createTimeEntry(fixture.worker, {
    projectId: fixture.project.id,
    workDate,
    category: 'regular',
    minutes,
    summary: 'Actual API work',
  });
  fixture.repository.submitTime(fixture.worker, row.id, row.version);
  const version = Number(
    fixture.sqlite.prepare('SELECT version FROM time_entry WHERE id=?').get(row.id)!.version,
  );
  return { type: 'time' as const, id: row.id, version };
}
describe('invoice composer HTTP lifecycle and boundaries', () => {
  it('reads the actual dated client and internal pay terms for the chosen worker during invoicing', async () => {
    const read = async (rateWorker: string,date: string) => {
      const query = new URLSearchParams({projectId:scope.projectId,rateWorker,category:'regular',date});
      return GET({locals:locals(),url:new URL('http://localhost/app/api/billing/composer?' + query)} as never);
    };
    const accepted = await read(fixture.worker.userId,'2026-08-20');
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toMatchObject({success:true,terms:{
      client: {amount:'6000',currency:'EUR',from:'2026-08-01'},
      cost: {amount:'2000',currency:'EUR',from:'2026-08-01'},
      pay: {amount:'1000',currency:'EUR',from:'2026-08-01'},
    }});
    expect((await read('unassigned','2026-08-20')).status).toBe(409);
    expect((await read(fixture.worker.userId,'not-a-date')).status).toBe(400);
  });
  it('returns operational source rows and issuing requirements to a live Owner without creating invoices', async () => {
    time(60);
    const response = await GET({
      locals: locals(),
      url: new URL(
        `http://localhost/j-aautomation/app/api/billing/composer?${new URLSearchParams(scope)}`,
      ),
    } as never);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      sources: [{ approvalState: 'submitted', financeAccepted: false }],
      issuing: {
        issues: expect.arrayContaining([
          'canonical_legal_entity_revision_required',
          'missing_accountant_approved_number_policy',
        ]),
      },
    });
    expect(fixture.sqlite.prepare('SELECT COUNT(*) n FROM invoice').get()!.n).toBe(0);
  });
  it('shows all project dates and saves exactly the checked out-of-period hours', async () => {
    const chosen = time(60);
    const omitted = time(30);
    const invoiceScope = { ...scope, periodStart: '2026-09-10', periodEnd: '2026-09-11' };
    const load = async (all: boolean) => {
      const query = new URLSearchParams(invoiceScope);
      if (all) query.set('inventory', 'project');
      const response = await GET({ locals: locals(), url: new URL('http://localhost/app/api/billing/composer?' + query) } as never);
      expect(response.status).toBe(200);
      return (await response.json()).sources;
    };
    expect(await load(false)).toHaveLength(0);
    expect(await load(true)).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: chosen.id, date: '2026-08-20' }),
      expect.objectContaining({ id: omitted.id }),
    ]));
    const approval = await post({ operation: 'approveSources', projectId: scope.projectId, sources: [chosen] });
    expect(approval.status).toBe(200);
    const [approved] = (await approval.json()).sources;
    const selection = { ...invoiceScope, sources: [{ type: 'time', id: chosen.id, version: approved.version }] };
    const preview = await post({ operation: 'preview', ...selection });
    expect(await preview.json()).toMatchObject({ success: true, state: 'ready', subtotalMinor: '6000' });
    const create = await post({ operation: 'create', ...selection, requestKey: 'composer-api-manual-outside-period' });
    const result = await create.json();
    expect(result).toMatchObject({ success: true, invoice: { id: expect.any(String) } });
    expect(fixture.sqlite.prepare('SELECT source_id FROM invoice_source WHERE invoice_id=? AND source_type=?').all(result.invoice.id, 'time')).toEqual([{ source_id: chosen.id }]);
  });
  it('invoices only the reviewed 350 and 450 charges and rolls back an amount mismatch', async () => {
    const rows = [time(350, '2026-08-17'), time(400, '2026-08-18'), time(450, '2026-08-19')];
    const approved = await post({ operation: 'approveSources', projectId: scope.projectId, sources: rows });
    expect(approved.status).toBe(200);
    const approvedRefs = (await approved.json()).sources as Array<{ type: 'time'; id: string; version: number }>;
    const refs = [rows[0]!, rows[2]!].map(row => {
      const current = approvedRefs.find(ref => ref.id === row.id)!;
      return { type: 'time' as const, id: current.id, version: current.version };
    });
    const checked = refs.map((ref,index) => ({...ref, amountMinor: index === 0 ? '35000' : '45000'}));
    const create = { operation:'create', requestKey:'exact-ready-350-plus-450', ...scope, sources: refs };
    for (const expectedReady of [
      { currency: 'USD', sources: checked },
      { currency: 'EUR', sources: checked.map((row,i) => ({...row,amountMinor: i ? '44999' : '35001'})) },
      { currency: 'EUR', sources: checked.slice(0,1) },
    ]) {
      const mismatch = await post({...create, expectedReady});
      expect(mismatch.status).toBeGreaterThanOrEqual(400);
      expect(fixture.sqlite.prepare('SELECT 1 FROM invoice_source WHERE source_id=?').get(rows[0]!.id)).toBeUndefined();
    }
    const expectedReady = {currency:'EUR', sources: checked};
    const preview = await post({operation:'preview', ...scope, sources:refs, expectedReady});
    expect(await preview.json()).toMatchObject({success:true, state:'ready', subtotalMinor:'80000'});
    const response = await post({...create,expectedReady});
    const result = await response.json();
    expect(result).toMatchObject({success:true, invoice:{totalMinor:'80000'}});
    expect(fixture.sqlite.prepare('SELECT source_id FROM invoice_source WHERE invoice_id=? ORDER BY source_id').all(result.invoice.id))
      .toEqual(refs.map(ref => ref.id).sort().map(source_id => ({source_id})));
  });
  it('approves only selected pending hours and preserves exact preview/retry identity', async () => {
    const chosen = time(60);
    const unchosen = time(30);
    const approved = await post({
      operation: 'approveSources',
      projectId: scope.projectId,
      sources: [chosen],
    });
    expect(approved.status).toBe(200);
    const source = (await approved.json()).sources[0];
    expect(
      fixture.sqlite.prepare('SELECT approval_state FROM time_entry WHERE id=?').get(unchosen.id)!
        .approval_state,
    ).toBe('submitted');
    const selection = {
      ...scope,
      sources: [{ type: source.type, id: source.id, version: source.version }],
    };
    const preview = await post({ operation: 'preview', ...selection });
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({
      success: true,
      state: 'ready',
      subtotalMinor: '6000',
      totalMinor: '6000',
    });
    expect(fixture.sqlite.prepare('SELECT COUNT(*) n FROM invoice').get()!.n).toBe(0);
    const create = { operation: 'create', ...selection, requestKey: 'composer-api-stable-request' };
    const first = await post(create);
    expect(first.status).toBe(200);
    const invoice = (await first.json()).invoice;
    const replay = await post(create);
    expect(replay.status).toBe(200);
    expect((await replay.json()).invoice.id).toBe(invoice.id);
    expect(fixture.sqlite.prepare('SELECT COUNT(*) n FROM invoice').get()!.n).toBe(1);
  });
  it.each(['worker', 'manager'] as const)(
    'does not expose sources or money to %s',
    async (role) => {
      context.principal = stepUpB5Principal(
        fixture.sqlite,
        fixture[role],
        `composer-api-boundary-${role}`,
      );
      const response = await GET({
        locals: locals(),
        url: new URL(
          `http://localhost/j-aautomation/app/api/billing/composer?${new URLSearchParams(scope)}`,
        ),
      } as never);
      expect(response.status).toBe(403);
      expect(await response.json()).not.toHaveProperty('sources');
      const rateQuery = new URLSearchParams({
        projectId: scope.projectId,
        rateWorker: fixture.worker.userId,
        category: 'regular',
        date: scope.periodStart,
      });
      const rates = await GET({
        locals: locals(),
        url: new URL('http://localhost/app/api/billing/composer?' + rateQuery),
      } as never);
      expect(rates.status).toBe(403);
      expect(await rates.json()).not.toHaveProperty('terms');
    },
  );
  it('applies actual configured expense conditions once and recovers an exact completed retry', async () => {
    const issuerId = String(
      fixture.repository
        .listBillingRules(context.principal)
        .find((row) => row.id === scope.billingRuleId)!.legal_entity_id,
    );
    const revision = fixture.v3.createCanonicalLegalEntityRevision(context.principal, {
      legacyLegalEntityId: issuerId,
      effectiveFrom: '2026-01-01',
      legalName: 'API issuer',
      taxIdentifier: 'API-TAX',
      addressLine1: 'Address',
      locality: 'Madrid',
      postalCode: '28001',
      countryCode: 'ES',
      baseCurrency: 'EUR',
      timezone: 'Europe/Madrid',
      reason: 'Verified fixture issuer',
      idempotencyKey: 'composer-expense-issuer',
    });
    fixture.v3.assignCanonicalLegalEntityToProject(context.principal, {
      projectId: scope.projectId,
      legalEntityRevisionId: revision.revisionId,
      effectiveFrom: '2026-01-01',
      reason: 'Verified fixture assignment',
      idempotencyKey: 'composer-expense-authority',
    });
    const membership = fixture.sqlite
      .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
      .get(scope.projectId, fixture.worker.userId)!;
    new AssignmentExpensePolicyRepository(fixture.sqlite).create(context.principal, {
      projectMemberId: String(membership.id),
      payer: 'worker',
      effectiveFrom: '2026-01-01',
      workerReimbursement: 'at_cost',
      clientRecovery: 'at_cost',
      reason: 'Configured expense terms',
    });
    const expense = fixture.repository.createExpense(fixture.worker, {
      projectId: scope.projectId,
      spentOn: '2026-08-20',
      vendor: 'Transport',
      category: 'travel',
      description: 'Actual travel receipt',
      currency: 'EUR',
      amountMinor: 1234n,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    fixture.repository.submitExpense(fixture.worker, expense.id, expense.version);
    const version = Number(
      fixture.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(expense.id)!.version,
    );
    const body = {
      operation: 'applyExpenseConditions',
      projectId: scope.projectId,
      source: { type: 'expense', id: expense.id, version },
      requestKey: '  composer-expense-stable-request  ',
    };
    const first = await post(body);
    expect(first.status).toBe(200);
    const row = fixture.sqlite
      .prepare(
        'SELECT version,billing_amount_minor,commercial_classification_state FROM expense WHERE id=?',
      )
      .get(expense.id)!;
    expect(row).toMatchObject({
      version: version + 1,
      billing_amount_minor: 1234,
      commercial_classification_state: 'classified',
    });
    const replay = await post(body);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({
      success: true,
      version: version + 1,
      replayed: true,
    });
    expect(
      fixture.sqlite
        .prepare('SELECT COUNT(*) n FROM expense_classification_revision WHERE expense_id=?')
        .get(expense.id)!.n,
    ).toBe(1);
    const conflict = await post({ ...body, source: { ...body.source, version: version + 1 } });
    expect(conflict.status).toBe(409);
  });

  it('rejects a cross-origin write before lifecycle mutation', async () => {
    const source = time(60);
    expect(
      (
        await post(
          { operation: 'approveSources', projectId: scope.projectId, sources: [source] },
          'https://unrelated.example',
        )
      ).status,
    ).toBe(403);
    expect(
      fixture.sqlite.prepare('SELECT approval_state FROM time_entry WHERE id=?').get(source.id)!
        .approval_state,
    ).toBe('submitted');
  });
  it('returns visible structured failures for stale selected records', async () => {
    const source = time(60);
    const response = await post({
      operation: 'approveSources',
      projectId: scope.projectId,
      sources: [{ ...source, version: source.version + 1 }],
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      success: false,
      correlationId: 'composer-api-test',
    });
    expect(
      fixture.sqlite.prepare('SELECT approval_state FROM time_entry WHERE id=?').get(source.id)!
        .approval_state,
    ).toBe('submitted');
  });
});
