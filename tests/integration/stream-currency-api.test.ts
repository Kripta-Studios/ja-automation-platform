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
import { GET, POST } from '../../apps/portal/src/routes/app/api/billing/stream-currency/+server.ts';

/**
 * Owner request 2026-12-08: change the invoice currency from New invoice (EUR → USD) in one
 * step. Project, stream, issuer, tax profile and issuing authority move together; pay stays.
 */
const JA_USA = 'legal-entity-ja-usa';
let fixture: B5LifecycleSecurityFixture;
let context: {
  sqlite: B5LifecycleSecurityFixture['sqlite'];
  repository: B5LifecycleSecurityFixture['repository'];
  v3: B5LifecycleSecurityFixture['v3'];
  principal: B5LifecycleSecurityFixture['owner'];
};
let ids: { ruleId: string; eurIssuer: string; usdTax: string; eurTax: string };
let financePrincipal: B5LifecycleSecurityFixture['finance'];

function revision(principal: B5LifecycleSecurityFixture['owner'], legalEntityId: string, currency: 'EUR' | 'USD') {
  return fixture.v3.createCanonicalLegalEntityRevision(principal, {
    legacyLegalEntityId: legalEntityId,
    effectiveFrom: '2026-01-01',
    legalName: `Issuer ${currency}`,
    taxIdentifier: '',
    addressLine1: '1 Main Street',
    locality: 'Houston',
    region: 'TX',
    postalCode: '77001',
    countryCode: 'US',
    baseCurrency: currency,
    timezone: 'America/Chicago',
    reason: 'Test issuer record',
    idempotencyKey: `test:${legalEntityId}`,
  });
}

beforeEach(() => {
  fixture = createB5LifecycleSecurityFixture();
  const owner = stepUpB5Principal(fixture.sqlite, fixture.owner, 'stream-currency-owner');
  const finance = stepUpB5Principal(fixture.sqlite, fixture.finance, 'stream-currency-finance');
  financePrincipal = finance;
  const sqlite = new Proxy(fixture.sqlite, {
    get(target, name) {
      if (name === 'close') return () => undefined;
      const value = Reflect.get(target, name);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  context = { sqlite, repository: fixture.repository, v3: fixture.v3, principal: owner };
  state.context = context;
  const eur = fixture.repository.createLegalEntity(owner, {
    code: 'API-EUR',
    legalName: 'API issuer',
    currency: 'EUR',
    billingAddress: 'Address',
    companyIdentifiers: 'API',
  });
  const eurRevision = revision(finance, eur.id, 'EUR');
  revision(finance, JA_USA, 'USD');
  const eurTax = fixture.repository.createTaxProfile(owner, {
    name: 'VAT',
    legalEntityId: eur.id,
    effectiveFrom: '2026-01-01',
    currency: 'EUR',
    components: [{ name: 'VAT', basisPoints: 2000 }],
  });
  const usdTax = fixture.repository.createTaxProfile(owner, {
    name: 'VAT',
    legalEntityId: JA_USA,
    effectiveFrom: '2026-01-01',
    currency: 'USD',
    components: [{ name: 'VAT', basisPoints: 2000 }],
  });
  const rule = fixture.repository.createBillingRule(owner, {
    projectId: fixture.project.id,
    legalEntityId: eur.id,
    streamType: 'labor',
    cadenceType: 'custom',
    currency: 'EUR',
    taxProfileId: eurTax.id,
    effectiveFrom: '2026-08-01',
  });
  fixture.v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: fixture.project.id,
    legalEntityRevisionId: eurRevision.revisionId,
    effectiveFrom: '2026-02-01',
    reason: 'Test issuing authority',
    idempotencyKey: 'test:eur-authority',
  });
  fixture.v3.createClientLaborRate(owner, {
    projectId: fixture.project.id,
    workerId: fixture.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 6000n,
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-08-01',
  });
  ids = { ruleId: rule.id, eurIssuer: eur.id, usdTax: usdTax.id, eurTax: eurTax.id };
});
afterEach(() => {
  state.context = null;
  closeB5LifecycleSecurityFixture(fixture);
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON response bodies in assertions
type Body = Record<string, any>;
const locals = () => ({
  user: { id: context.principal.userId },
  session: { id: context.principal.sessionId },
  correlationId: 'stream-currency-test',
});
async function check(currency: string) {
  const url = new URL(
    `http://localhost/app/api/billing/stream-currency?projectId=${fixture.project.id}&currency=${currency}`,
  );
  const response = await GET({ locals: locals(), url } as never);
  return { status: response.status, body: (await response.json()) as Body };
}
async function save(body: unknown, origin = 'http://localhost') {
  const url = new URL('http://localhost/app/api/billing/stream-currency');
  const response = await POST({
    locals: locals(),
    url,
    request: new Request(url, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  } as never);
  return { status: response.status, body: (await response.json()) as Body };
}

describe('New invoice: change the invoice currency', () => {
  it('pre-flights and moves project, stream, issuer, tax and authority to USD; pay stays EUR', async () => {
    const pre = await check('USD');
    expect(pre.status).toBe(200);
    const value = pre.body.check;
    expect(value.blockers).toEqual([]);
    expect(value.current).toBe('EUR');
    expect(value.streams).toBe(1);
    expect(value.issuer.required).toBe(true);
    expect(value.issuer.suggested).toBe(JA_USA);
    expect(value.tax.needed).toBe(true);
    expect(value.tax.suggested[JA_USA]).toBe(ids.usdTax);
    expect(value.rates).toEqual({ inTarget: 0, inCurrent: 1, entryRates: 0 });
    expect(value.payKept).toBeGreaterThan(0);
    expect(value.confirmationRequired).toBe(false);

    expect((await save({ projectId: fixture.project.id, currency: 'USD', expectedProjectVersion: value.projectVersion, legalEntityId: JA_USA, taxProfileId: ids.usdTax }, 'https://evil.test')).status).toBe(403);
    const stale = await save({ projectId: fixture.project.id, currency: 'USD', expectedProjectVersion: value.projectVersion + 7, legalEntityId: JA_USA, taxProfileId: ids.usdTax });
    expect(stale.status).toBe(409);
    const missingTax = await save({ projectId: fixture.project.id, currency: 'USD', expectedProjectVersion: value.projectVersion, legalEntityId: JA_USA });
    expect(missingTax.status).toBe(400);

    const saved = await save({
      projectId: fixture.project.id,
      currency: 'USD',
      expectedProjectVersion: value.projectVersion,
      legalEntityId: JA_USA,
      taxProfileId: ids.usdTax,
    });
    expect(saved.status).toBe(200);
    expect(saved.body.result).toMatchObject({ currency: 'USD', previousCurrency: 'EUR', streams: 1 });
    const sqlite = fixture.sqlite;
    expect(sqlite.prepare('SELECT currency FROM project WHERE id=?').get(fixture.project.id)).toEqual({ currency: 'USD' });
    expect(
      sqlite.prepare('SELECT currency,legal_entity_id,tax_profile_id FROM billing_rule WHERE id=?').get(ids.ruleId),
    ).toEqual({ currency: 'USD', legal_entity_id: JA_USA, tax_profile_id: ids.usdTax });
    const authority = sqlite
      .prepare(
        `SELECT r.base_currency FROM effective_project_legal_entity_assignment a
           JOIN legal_entity_revision r ON r.revision_id=a.legal_entity_revision_id WHERE a.project_id=?`,
      )
      .all(fixture.project.id);
    expect(authority).toEqual([{ base_currency: 'USD' }]);
    const pay = sqlite
      .prepare('SELECT DISTINCT pay_currency FROM project_member WHERE project_id=?')
      .all(fixture.project.id);
    expect(pay).toEqual([{ pay_currency: 'EUR' }]);
    const actions = (
      sqlite
        .prepare(
          "SELECT action FROM audit_event WHERE project_id=? AND reason LIKE 'Invoice currency changed%' ORDER BY action",
        )
        .all(fixture.project.id) as Array<{ action: string }>
    ).map((row) => row.action);
    expect(actions).toContain('project.update');
    expect(actions).toContain('billing_rule.update');
    expect(actions).toContain('assignment.pay_currency_set');

    // The engine sees a consistent USD setup: no currency mismatch, nothing converted.
    const readiness = fixture.repository.billingReadiness(
      context.principal,
      ids.ruleId,
      '2026-08-01',
      '2026-08-31',
    ) as { reasons: Array<{ code: string }> };
    const codes = readiness.reasons.map((reason) => reason.code);
    expect(codes).not.toContain('legal_entity_currency_mismatch');
    expect(codes).not.toContain('tax_profile_currency_mismatch');
    expect(codes).not.toContain('canonical_legal_entity_revision_required');

    // Switching to the same currency again is refused with a reason.
    const again = await check('USD');
    expect(again.body.check.blockers).toEqual([{ code: 'same_currency', count: 1 }]);
  });

  it('keeps the safe rules for Finance (period in progress) and refuses non-finance users', async () => {
    context.principal = financePrincipal;
    const now = new Date().toISOString();
    fixture.sqlite
      .prepare(
        "INSERT INTO billing_period(id,billing_rule_id,period_start,period_end,state,reasons_json,created_at,updated_at) VALUES('bp-test',?,'2026-08-01','2026-08-31','blocked','[]',?,?)",
      )
      .run(ids.ruleId, now, now);
    const pre = await check('USD');
    expect(pre.body.check.blockers).toEqual([{ code: 'period_in_progress', count: 1 }]);
    expect(pre.body.check.owner).toBe(false);
    const refused = await save({
      projectId: fixture.project.id,
      currency: 'USD',
      expectedProjectVersion: pre.body.check.projectVersion,
      legalEntityId: JA_USA,
      taxProfileId: ids.usdTax,
    });
    expect(refused.status).toBe(409);
    expect(fixture.sqlite.prepare('SELECT currency FROM project WHERE id=?').get(fixture.project.id)).toEqual({ currency: 'EUR' });

    context.principal = fixture.worker;
    expect((await check('USD')).status).toBe(403);
  });
});
