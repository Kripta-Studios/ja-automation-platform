import { rmSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveInvoiceIssuerAuthority } from '@ja/database';
import { installB5TestDeploymentIdentity } from '../fixtures/b5-test-environment.js';
import {
  invoiceNumberingDirectories,
  setupInvoiceNumbering,
} from '../fixtures/invoice-numbering-fixture';
const state = vi.hoisted(() => ({ context: null as unknown }));
vi.mock('$lib/server/portal-repository', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  openPortalRepository: () => state.context,
}));
import { GET, POST } from '../../apps/portal/src/routes/app/api/billing/stream-currency/+server.ts';

/**
 * Product decision 2026-12-08: the owner can always change a project's currency, also after
 * invoices were sent, after confirming the consequences. Issued invoices keep their currency.
 */
const restores: (() => void)[] = [];
const databases: ReturnType<typeof setupInvoiceNumbering>['sqlite'][] = [];
beforeEach(() => restores.push(installB5TestDeploymentIdentity()));
afterEach(() => {
  state.context = null;
  vi.useRealTimers();
  for (const db of databases.splice(0)) db.close();
  for (const directory of invoiceNumberingDirectories.splice(0))
    rmSync(directory, { recursive: true, force: true });
  for (const restore of restores.splice(0).reverse()) restore();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON response bodies in assertions
type Body = Record<string, any>;

function setup() {
  const f = setupInvoiceNumbering('client_project_sequence');
  databases.push(f.sqlite);
  const p = f.project('001');
  const invoice = f.issue(p.ruleId, '2026-08-01', '2026-08-31');
  const eur = f.repository.createLegalEntity(f.owner, {
    code: 'CPNUM-EUR',
    legalName: 'Numbering Entity',
    currency: 'EUR',
    billingAddress: 'Configured address',
    companyIdentifiers: 'Configured identifiers',
  });
  f.v3.createCanonicalLegalEntityRevision(f.finance, {
    legacyLegalEntityId: eur.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Numbering Entity',
    taxIdentifier: 'USCPNUM001',
    addressLine1: 'Configured address',
    locality: 'Austin',
    postalCode: '78701',
    countryCode: 'US',
    baseCurrency: 'EUR',
    timezone: 'UTC',
    reason: 'EUR issuer',
    idempotencyKey: 'cp-numbers:revision-eur',
  });
  const sqlite = new Proxy(f.sqlite, {
    get(target, name) {
      if (name === 'close') return () => undefined;
      const value = Reflect.get(target, name);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const context = { sqlite, repository: f.repository, v3: f.v3, principal: f.owner };
  state.context = context;
  const locals = () => ({
    user: { id: context.principal.userId },
    session: { id: context.principal.sessionId },
    correlationId: 'stream-currency-owner',
  });
  const check = async (currency: string) => {
    const url = new URL(
      `http://localhost/app/api/billing/stream-currency?projectId=${p.id}&currency=${currency}`,
    );
    const response = await GET({ locals: locals(), url } as never);
    return { status: response.status, body: (await response.json()) as Body };
  };
  const save = async (body: unknown) => {
    const url = new URL('http://localhost/app/api/billing/stream-currency');
    const response = await POST({
      locals: locals(),
      url,
      request: new Request(url, {
        method: 'POST',
        headers: { origin: 'http://localhost', 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    } as never);
    return { status: response.status, body: (await response.json()) as Body };
  };
  const invoiceRow = () =>
    f.sqlite
      .prepare(
        'SELECT currency,state,invoice_number,total_minor,subtotal_minor,snapshot_json,calculation_hash,billing_rule_id FROM invoice WHERE id=?',
      )
      .get(invoice.id) as Record<string, unknown>;
  return { ...f, p, invoice, eur, context, check, save, invoiceRow };
}

describe('owner changes the currency of a project with a sent invoice', () => {
  it('requires confirmation, refuses Finance, and keeps the sent invoice in USD', async () => {
    const f = setup();
    const before = f.invoiceRow();
    expect(before).toMatchObject({ currency: 'USD', invoice_number: 'CP-IMPC-001' });
    // An open USD draft for the next period: discarded by the change, never re-currencied.
    const draft = f.repository.createInvoiceDraft(f.finance, f.p.ruleId, '2026-09-01', '2026-09-30');

    const pre = await f.check('EUR');
    expect(pre.status).toBe(200);
    const value = pre.body.check;
    expect(value.owner).toBe(true);
    expect(value.confirmationRequired).toBe(true);
    expect(value.blockers).toEqual([]);
    expect(value.consequences).toMatchObject({
      issuedInvoices: 1,
      issuedTotals: [{ currency: 'USD', totalMinor: String(before.total_minor) }],
      openInvoices: 1,
      appliesFrom: '2026-09-01',
    });
    expect(value.issuer.suggested).toBe(f.eur.id);
    const body = {
      projectId: f.p.id,
      currency: 'EUR',
      expectedProjectVersion: value.projectVersion,
      legalEntityId: f.eur.id,
    };

    // A client that skipped the warning is refused by the server.
    const unconfirmed = await f.save(body);
    expect(unconfirmed.status).toBe(409);
    expect(f.sqlite.prepare('SELECT currency FROM project WHERE id=?').get(f.p.id)).toEqual({ currency: 'USD' });

    // Finance keeps the safe rule: a project with invoices cannot change currency.
    f.context.principal = f.finance;
    const financeCheck = await f.check('EUR');
    expect(financeCheck.body.check.blockers).toEqual([
      { code: 'open_invoice', count: 1 },
      { code: 'issued_invoice', count: 1 },
    ]);
    expect((await f.save({ ...body, confirmed: true })).status).toBe(409);
    expect(f.sqlite.prepare('SELECT currency FROM project WHERE id=?').get(f.p.id)).toEqual({ currency: 'USD' });

    f.context.principal = f.owner;
    const saved = await f.save({ ...body, confirmed: true });
    expect(saved.status).toBe(200);
    expect(saved.body.result).toMatchObject({ currency: 'EUR', previousCurrency: 'USD', appliesFrom: '2026-09-01' });
    expect(saved.body.result.discardedInvoices).toBe(1);
    expect(f.sqlite.prepare('SELECT 1 FROM invoice WHERE id=?').get(draft.id)).toBeUndefined();
    expect(f.sqlite.prepare("SELECT DISTINCT currency FROM invoice WHERE project_id=?").all(f.p.id)).toEqual([{ currency: 'USD' }]);

    // The sent invoice is exactly as issued: same currency, totals, snapshot and stream.
    expect(f.invoiceRow()).toEqual(before);
    const oldRule = f.sqlite
      .prepare('SELECT currency,effective_to,legal_entity_id FROM billing_rule WHERE id=?')
      .get(f.p.ruleId) as Record<string, unknown>;
    expect(oldRule).toMatchObject({ currency: 'USD', effective_to: '2026-08-31' });
    const newRule = f.sqlite
      .prepare("SELECT currency,effective_from,legal_entity_id FROM billing_rule WHERE project_id=? AND enabled=1 AND id<>?")
      .get(f.p.id, f.p.ruleId);
    expect(newRule).toEqual({ currency: 'EUR', effective_from: '2026-09-01', legal_entity_id: f.eur.id });
    expect(f.sqlite.prepare('SELECT currency FROM project WHERE id=?').get(f.p.id)).toEqual({ currency: 'EUR' });

    // The old period keeps its USD authority (credit notes, packs); new work has EUR authority.
    expect(
      resolveInvoiceIssuerAuthority(f.sqlite, f.p.id, String(oldRule.legal_entity_id), 'USD', '2026-08-01', '2026-08-31'),
    ).toBeTruthy();
    expect(
      resolveInvoiceIssuerAuthority(f.sqlite, f.p.id, f.eur.id, 'EUR', '2026-09-01', '2026-09-30'),
    ).toBeTruthy();
    expect(
      resolveInvoiceIssuerAuthority(f.sqlite, f.p.id, f.eur.id, 'EUR', '2026-08-01', '2026-08-31'),
    ).toBeFalsy();

    const audit = f.sqlite
      .prepare("SELECT before_json,after_json,details_json FROM audit_event WHERE action='project.currency_change' AND entity_id=?")
      .get(f.p.id) as Record<string, string>;
    expect(JSON.parse(audit.before_json)).toEqual({ currency: 'USD' });
    expect(JSON.parse(audit.after_json)).toMatchObject({ currency: 'EUR', appliesFrom: '2026-09-01' });
    expect(JSON.parse(audit.details_json)).toMatchObject({ confirmed: true, shownToOwner: { issuedInvoices: 1 } });

    // The issuing authority end cannot be written outside an owner currency change.
    expect(() =>
      f.sqlite
        .prepare(
          `INSERT INTO project_legal_entity_assignment_end(assignment_id,project_id,effective_to,from_currency,to_currency,reason,principal_id,created_at)
           SELECT assignment_id,project_id,'2026-07-31','EUR','USD','Not allowed here','finance',? FROM project_legal_entity_assignment WHERE project_id=? LIMIT 1`,
        )
        .run(new Date().toISOString(), f.p.id),
    ).toThrow(/unavailable|UNIQUE|constraint/u);
  });

  it('keeps an undiscardable unissued invoice in USD instead of blocking the owner', async () => {
    const f = setup();
    // An approved September invoice whose sources were locked (as after an interrupted issue):
    // the owner's discard refuses it, so the change must keep it instead of saying "void it first".
    const kept = f.repository.createInvoiceDraft(f.finance, f.p.ruleId, '2026-09-01', '2026-09-30');
    f.repository.approveInvoiceDraft(f.finance, kept.id);
    f.sqlite.prepare('UPDATE invoice SET source_lock_at=? WHERE id=?').run(new Date().toISOString(), kept.id);
    expect(() => f.repository.deleteInvoice(f.owner, kept.id, 'Probe')).toThrow();
    const keptBefore = f.sqlite.prepare('SELECT * FROM invoice WHERE id=?').get(kept.id);

    const pre = await f.check('EUR');
    expect(pre.status).toBe(200);
    const value = pre.body.check;
    expect(value.blockers).toEqual([]);
    expect(value.confirmationRequired).toBe(true);
    expect(value.consequences.openInvoices).toBe(0);
    expect(value.consequences.lockedOpenInvoices.map((row: Body) => row.id)).toEqual([kept.id]);
    // EUR starts after the kept invoice's days.
    expect(value.consequences.appliesFrom).toBe('2026-10-01');
    // The pre-flight changed nothing.
    expect(f.sqlite.prepare('SELECT * FROM invoice WHERE id=?').get(kept.id)).toEqual(keptBefore);

    const saved = await f.save({
      projectId: f.p.id,
      currency: 'EUR',
      expectedProjectVersion: value.projectVersion,
      legalEntityId: f.eur.id,
      confirmed: true,
    });
    expect(saved.status).toBe(200);
    expect(saved.body.result).toMatchObject({ currency: 'EUR', discardedInvoices: 0, appliesFrom: '2026-10-01' });
    expect(f.sqlite.prepare('SELECT * FROM invoice WHERE id=?').get(kept.id)).toEqual(keptBefore);
    expect(f.sqlite.prepare('SELECT currency FROM project WHERE id=?').get(f.p.id)).toEqual({ currency: 'EUR' });
    const oldRule = f.sqlite
      .prepare('SELECT currency,effective_to,legal_entity_id FROM billing_rule WHERE id=?')
      .get(f.p.ruleId) as Record<string, unknown>;
    expect(oldRule).toMatchObject({ currency: 'USD', effective_to: '2026-09-30' });
    // The kept invoice's month keeps its USD authority; EUR starts in October.
    expect(
      resolveInvoiceIssuerAuthority(f.sqlite, f.p.id, String(oldRule.legal_entity_id), 'USD', '2026-09-01', '2026-09-30'),
    ).toBeTruthy();
    expect(
      resolveInvoiceIssuerAuthority(f.sqlite, f.p.id, f.eur.id, 'EUR', '2026-10-01', '2026-10-31'),
    ).toBeTruthy();
    const audit = f.sqlite
      .prepare("SELECT details_json FROM audit_event WHERE action='project.currency_change' AND entity_id=?")
      .get(f.p.id) as Record<string, string>;
    expect(JSON.parse(audit.details_json)).toMatchObject({ shownToOwner: { keptOpenInvoices: [kept.id] } });
  });
});
