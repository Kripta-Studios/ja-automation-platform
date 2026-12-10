import { afterEach, describe, expect, it } from 'vitest';
import { FinanceEngine, storeEcbRates } from '@ja/database';
import { renderInvoiceTemplate } from '../../packages/invoice-templates/src/index.ts';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { quickInvoiceCreate, quickInvoicePreview } from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import { quickInvoiceIssue } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';
import { draftInvoiceTemplateSnapshot, invoiceDocumentSnapshot } from '../../apps/portal/src/lib/server/invoice-draft-preview.ts';
import { draftInvoiceProfits } from '../../apps/portal/src/lib/server/invoice-profit.ts';

/**
 * FX overlay gaps (fx-contract.md): an AED invoice on an EUR project keeps every functional
 * (project currency) figure in EUR: frozen costs, finance engine income, accounting pack; the
 * draft screen / PDF show the conversion notice; header edits of an FX draft work.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));
const period = { periodStart: '2026-08-01', periodEnd: '2026-08-31' };
const today = new Date().toISOString().slice(0, 10);
/** The pack period up to today in the project's own timezone: just after local midnight an invoice
 * is already issued "tomorrow" compared with the UTC date, so a UTC period would leave it out. */
function packPeriod(env: { f: { sqlite: { prepare(sql: string): { get(...args: unknown[]): unknown } }; project: { id: string } } }): [string, string] {
  const row = env.f.sqlite.prepare('SELECT timezone FROM project WHERE id=?').get(env.f.project.id) as { timezone: string | null } | undefined;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: row?.timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return [`${day.slice(0, 8)}01`, day];
}

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
/** The latest weekday strictly before today (1 business day old). */
function previousBusinessDay(from = today): string {
  let day = addDays(from, -1);
  while ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay())) day = addDays(day, -1);
  return day;
}
const ecbDay = previousBusinessDay();

function setup(options: { rates?: boolean } = {}) {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'fx');
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'fx');
  const worker = stepUpB5Principal(f.sqlite, f.repository.principalFor('b5-worker'), 'fx-w1');
  f.v3.createClientLaborRate(finance, {
    projectId: f.project.id,
    workerId: worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 4500n,
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-08-01',
  });
  const entity = f.repository.createLegalEntity(owner, {
    code: 'FXE',
    legalName: 'FX issuer',
    currency: 'EUR',
    billingAddress: 'Madrid test address',
    companyIdentifiers: 'FXE-ISSUER',
  });
  const revision = f.v3.createCanonicalLegalEntityRevision(finance, {
    legacyLegalEntityId: entity.id,
    effectiveFrom: '2026-01-01',
    legalName: 'FX issuer',
    taxIdentifier: 'FXE-ISSUER',
    addressLine1: 'Madrid test address',
    locality: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR',
    timezone: 'Europe/Madrid',
    reason: 'FX fixture authority',
    idempotencyKey: 'fx-issuer-revision',
  });
  f.v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: f.project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'FX fixture authority',
    idempotencyKey: 'fx-issuer-assignment',
  });
  f.repository.createInvoiceNumberPolicy(owner, {
    legalEntityId: entity.id,
    prefix: 'FXE',
    digits: 6,
    effectiveFrom: '2026-01-01',
    accountantApprovedAt: '2026-01-01T00:00:00Z',
  });
  const profile = f.repository.createTaxProfile(owner, {
    legalEntityId: entity.id,
    name: 'IVA 21',
    currency: 'EUR',
    effectiveFrom: '2026-01-01',
    components: [{ name: 'IVA', basisPoints: 2100, compound: false }],
  }) as { id: string };
  f.repository.createBillingRule(finance, {
    projectId: f.project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    cadenceType: 'custom',
    currency: 'EUR',
    effectiveFrom: '2026-08-01',
    taxProfileId: profile.id,
  });
  // 10.5 h: 8 h + 2.5 h of regular time at EUR 45.00.
  for (const [date, minutes] of [
    ['2026-08-03', 480],
    ['2026-08-04', 150],
  ] as const) {
    const row = f.repository.createTimeEntry(worker, {
      projectId: f.project.id,
      workDate: date,
      category: 'regular',
      minutes,
      summary: `Commissioning ${date}`,
    });
    f.repository.submitTime(worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(finance, row.id, true);
  }
  f.repository.createProjectCommercialPolicy(owner, {
    projectId: f.project.id, effectiveFrom: '2026-07-01',
    overtimeEnabled: false, overtimeThresholdMinutes: null, travelClientBillable: true,
    customerSignoffRequired: false, weeklyThresholdMinutes: 40 * 60, weekStartDay: 6,
    doubleTimeWeekdays: [5], doubleTimeMultiplierBps: 20000,
    clientOvertimeMethod: 'multiplier', clientOvertimeMultiplierBps: 15000,
  });
  if (options.rates !== false)
    storeEcbRates(f.sqlite, [{ date: ecbDay, rates: { USD: '1.0865', MXN: '19.421' } }], `${ecbDay}T15:30:00.000Z`);
  const context = { sqlite: f.sqlite, repository: f.repository, v3: f.v3, principal: owner } as unknown as Parameters<
    typeof quickInvoicePreview
  >[0];
  const input = { projectId: f.project.id, ...period };
  const base = quickInvoicePreview(context, input);
  expect(base.state).toBe('ready');
  return { f, owner, finance, entity, context, input, base };
}

const pegFx = () => ({ currency: 'AED', rate: '3.9902', source: 'ECB_USD_PEG' as const, rateDate: ecbDay });

const invoiceRow = (env: ReturnType<typeof setup>, id: string) =>
  env.f.sqlite
    .prepare(
      `SELECT currency,state,CAST(subtotal_minor AS TEXT) subtotal,CAST(tax_minor AS TEXT) tax,CAST(total_minor AS TEXT) total,
              snapshot_json,version,legal_entity_revision_id FROM invoice WHERE id=?`,
    )
    .get(id) as {
    currency: string; state: string; subtotal: string; tax: string; total: string; snapshot_json: string; version: number;
    legal_entity_revision_id: string | null;
  };
const timeLines = (env: ReturnType<typeof setup>, id: string) =>
  env.f.sqlite
    .prepare(
      `SELECT quantity_numerator n,quantity_denominator d,CAST(unit_price_minor AS TEXT) price,CAST(subtotal_minor AS TEXT) subtotal,
              CAST(unit_amount_minor AS TEXT) unitAmount,CAST(net_amount_minor AS TEXT) netAmount,snapshot_json
         FROM invoice_line WHERE invoice_id=? AND source_type='time' ORDER BY rowid`,
    )
    .all(id) as Array<{ n: number; d: number; price: string; subtotal: string; unitAmount: string | null; netAmount: string | null; snapshot_json: string }>;
const addAedBank = (env: ReturnType<typeof setup>) => {
  const deployment = env.f.sqlite.prepare('SELECT tenant_id,deployment_id FROM deployment_identity WHERE singleton=1').get() as {
    tenant_id: string; deployment_id: string;
  };
  env.f.sqlite
    .prepare(
      `INSERT INTO issuer_document_settings(tenant_id,deployment_id,legal_entity_id,currency,bank_swift_number,bank_account_number,
         bank_name,beneficiary,version,created_at,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?,1,?,?,?)`,
    )
    .run(deployment.tenant_id, deployment.deployment_id, env.entity.id, 'AED', 'AEDSWIFT', 'AE07 0331 2345 6789 0123 456',
      'Emirates test bank', 'FX issuer', new Date().toISOString(), new Date().toISOString(), env.owner.userId);
};



const issueAed = (env: ReturnType<typeof setup>, key: string) => {
  addAedBank(env);
  const preview = quickInvoicePreview(env.context, { ...env.input, fx: pegFx() });
  const issued = quickInvoiceIssue(env.context, {
    ...env.input, fx: pegFx(), expectedTotalMinor: preview.totalMinor, requestKey: key, locale: 'en',
    lineGrouping: 'hour_type',
  });
  if (!issued.ok) throw new Error(`issue failed: ${JSON.stringify(issued)}`);
  const id = (issued as unknown as { invoiceId: string }).invoiceId;
  expect(invoiceRow(env, id)).toMatchObject({ currency: 'AED', state: 'issued', subtotal: '188538' });
  return id;
};

describe('an AED invoice on an EUR project keeps its project figures in EUR', () => {
  it('freezes its costs in EUR and the finance engine books its income in EUR', () => {
    const env = setup();
    const id = issueAed(env, 'fx-gap-cost');
    const frozen = env.f.sqlite
      .prepare('SELECT currency,original_currency FROM finance_internal_cost_snapshot WHERE invoice_id=? OR source_id IN (SELECT source_id FROM invoice_source WHERE invoice_id=?)')
      .all(id, id) as Array<{ currency: string; original_currency: string | null }>;
    expect(frozen.length).toBeGreaterThan(0);
    expect(frozen.every((row) => row.currency === 'EUR')).toBe(true);
    const economics = new FinanceEngine(env.f.sqlite).projectEconomics(env.f.project.id, '2026-08-01', '2026-08-31', null);
    const income = economics.lines.filter((line) => line.side === 'income' && line.invoiceId === id);
    expect(income.length).toBeGreaterThan(0);
    for (const line of income)
      expect(line).toMatchObject({ currency: 'AED', convertedCurrency: 'EUR', rateSource: 'confirmed', rateDate: ecbDay, confirmedRateSource: 'manual' });
    expect(income.reduce((sum, line) => sum + BigInt(line.amountMinor), 0n)).toBe(188538n);
    // EUR 472.50 exact: the functional value of the converted lines, not AED 1,885.38 read as EUR.
    expect(income.reduce((sum, line) => sum + BigInt(line.convertedMinor!), 0n)).toBe(47250n);
  });

  it('books the invoice in the EUR accounting pack at its EUR amounts, printed AED amounts kept', () => {
    const env = setup();
    const id = issueAed(env, 'fx-gap-pack');
    const pack = env.f.v3.createAccountingPack(env.finance, ...packPeriod(env)) as unknown as {
      snapshot: {
        totalsByCurrency: Array<Record<string, unknown>>;
        invoiceRegister: Array<Record<string, unknown>>;
        sourceItems: Array<Record<string, unknown>>;
      };
      reconciliation: Record<string, unknown> & { canonicalRevision?: { status: string; reason?: string } };
    };
    expect(pack.snapshot.totalsByCurrency.map((row) => row.currency)).toEqual(['EUR']);
    expect(pack.snapshot.totalsByCurrency[0]).toMatchObject({ totalInvoicedMinor: '47250', taxInvoicedMinor: '9923' });
    const row = pack.snapshot.invoiceRegister.find((invoice) => invoice.invoiceId === id)!;
    expect(row).toMatchObject({
      currency: 'EUR', netMinor: '47250', taxMinor: '9923', grossMinor: '57173',
      documentCurrency: 'AED', documentNetMinor: '188538', documentTaxMinor: '39593', documentGrossMinor: '228131',
      fxRate: '3.9902',
    });
    expect(pack.snapshot.sourceItems.filter((item) => item.currency === 'AED')).toEqual([]);
    expect(pack.reconciliation).toMatchObject({ reconciles: true, canonicalRevision: { status: 'current', missingCurrencies: [] } });
  });

  it('books an AED payment in the EUR pack at its EUR value', () => {
    const env = setup();
    const id = issueAed(env, 'fx-gap-pack-paid');
    env.f.v3.recordPayment(env.finance, {
      invoiceId: id, amountMinor: 100000n, currency: 'AED', receivedAt: new Date().toISOString(),
      idempotencyKey: 'fx-gap-payment',
    });
    const pack = env.f.v3.createAccountingPack(env.finance, ...packPeriod(env)) as unknown as {
      snapshot: { totalsByCurrency: Array<Record<string, unknown>>; collections: Array<Record<string, unknown>> };
      reconciliation: Record<string, unknown>;
    };
    // AED 1,000.00 / 3.9902 = EUR 250.61; EUR 571.73 - 250.61 = 321.12 still owed.
    expect(pack.snapshot.totalsByCurrency).toEqual([
      expect.objectContaining({ currency: 'EUR', collectedMinor: '25061', outstandingMinor: '32112' }),
    ]);
    expect(pack.snapshot.collections).toEqual([
      expect.objectContaining({ currency: 'EUR', amountCollectedInMonthMinor: '25061' }),
    ]);
    expect(pack.reconciliation).toMatchObject({ reconciles: true, canonicalRevision: { status: 'current', missingCurrencies: [] } });
  });

  it('shows the conversion notice on the draft screen / draft PDF, and header edits work', () => {
    const env = setup();
    addAedBank(env);
    const preview = quickInvoicePreview(env.context, { ...env.input, fx: pegFx() });
    const created = quickInvoiceCreate(env.context, {
      ...env.input, fx: pegFx(), expectedTotalMinor: preview.totalMinor, requestKey: 'fx-gap-draft', lineGrouping: 'hour_type',
    });
    if (!created.ok) throw new Error(created.reason);
    const draft = env.f.repository.invoicePreview(env.owner, created.invoiceId) as unknown as Parameters<typeof invoiceDocumentSnapshot>[0];
    const screen = invoiceDocumentSnapshot(draft, 'en');
    expect(screen.fx).toMatchObject({ rate: '3.9902', documentCurrency: 'AED', functionalCurrency: 'EUR' });
    expect(renderInvoiceTemplate(screen).totalsBody).toContain('data-invoice-fx-notice');
    // The draft PDF: the issuing authority is EUR, the invoice AED, and that is valid.
    const pdf = draftInvoiceTemplateSnapshot(draft, 'en', true);
    expect(renderInvoiceTemplate(pdf).totalsBody).toContain('data-invoice-fx-notice');
    // Header edit of an FX draft (was: "currency does not match the issuing company").
    const version = invoiceRow(env, created.invoiceId).version;
    env.f.repository.updateInvoiceDraftCustomizations(env.owner, created.invoiceId, {
      expectedVersion: version, purchaseNo: 'PO-FX-1',
    });
    const after = JSON.parse(invoiceRow(env, created.invoiceId).snapshot_json);
    expect(after.purchaseNo).toBe('PO-FX-1');
    expect(after.fx).toMatchObject({ rate: '3.9902' });
    expect(after.termsAndInstructions).toMatchObject({ bankName: 'Emirates test bank' });
    // Invoice list: the draft's cost and profit are in EUR (the project currency), from the
    // EUR subtotal 472.50, not from AED 1,885.38.
    const profit = draftInvoiceProfits({ sqlite: env.f.sqlite, principal: env.owner }, [created.invoiceId])[created.invoiceId]!;
    expect(profit.currency).toBe('EUR');
    expect(profit.profitMinor).toBe((47250n - BigInt(profit.costMinor)).toString());
  });

  it('changes nothing for an invoice in the project currency', () => {
    const env = setup();
    const created = quickInvoiceCreate(env.context, {
      ...env.input, expectedTotalMinor: env.base.totalMinor, requestKey: 'fx-gap-none', lineGrouping: 'hour_type',
    });
    if (!created.ok) throw new Error(created.reason);
    const draft = env.f.repository.invoicePreview(env.owner, created.invoiceId) as unknown as Parameters<typeof invoiceDocumentSnapshot>[0];
    expect('fx' in invoiceDocumentSnapshot(draft, 'en')).toBe(false);
    const profit = draftInvoiceProfits({ sqlite: env.f.sqlite, principal: env.owner }, [created.invoiceId])[created.invoiceId];
    if (profit) expect(profit).toMatchObject({ currency: 'EUR', profitMinor: (47250n - BigInt(profit.costMinor)).toString() });
    const economics = new FinanceEngine(env.f.sqlite).projectEconomics(env.f.project.id, '2026-08-01', '2026-08-31', null);
    const income = economics.lines.filter((line) => line.side === 'income' && line.invoiceId === created.invoiceId);
    for (const line of income) expect(line).toMatchObject({ currency: 'EUR', rateSource: 'same', convertedMinor: line.amountMinor });
  });
});

describe('bank details of another company of the group (owner opt-in)', () => {
  const addUsdSibling = (env: ReturnType<typeof setup>) => {
    // "Add a currency": the USD company joins the EUR company's issuer group (audited path).
    const usd = env.f.repository.addLegalEntityCurrency(env.owner, { sourceLegalEntityId: env.entity.id, currency: 'USD' }) as {
      id: string;
    };
    const deployment = env.f.sqlite.prepare('SELECT tenant_id,deployment_id FROM deployment_identity WHERE singleton=1').get() as {
      tenant_id: string; deployment_id: string;
    };
    env.f.sqlite
      .prepare(
        `INSERT INTO issuer_document_settings(tenant_id,deployment_id,legal_entity_id,currency,bank_swift_number,bank_account_number,
           bank_name,beneficiary,version,created_at,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?,1,?,?,?)`,
      )
      .run(deployment.tenant_id, deployment.deployment_id, usd.id, 'USD', 'USSWIFT', '000123456789', 'US test bank', 'FX issuer USA',
        new Date().toISOString(), new Date().toISOString(), env.owner.userId);
  };
  const usdFx = { currency: 'USD', rate: '1.0865', source: 'ECB' as const, rateDate: ecbDay };
  const previous = process.env.JA_FX_ALLOW_GROUP_BANK_FALLBACK;
  afterEach(() => {
    if (previous === undefined) delete process.env.JA_FX_ALLOW_GROUP_BANK_FALLBACK;
    else process.env.JA_FX_ALLOW_GROUP_BANK_FALLBACK = previous;
  });

  it('is off by default: a USD invoice of the EUR company is blocked without its own USD account', () => {
    delete process.env.JA_FX_ALLOW_GROUP_BANK_FALLBACK;
    const env = setup();
    addUsdSibling(env);
    const preview = quickInvoicePreview(env.context, { ...env.input, fx: usdFx });
    expect(preview.fx).toMatchObject({ bank: { ok: false, source: 'missing' }, blockers: ['issuer_bank_details_missing_for_currency'] });
    const blocked = quickInvoiceIssue(env.context, {
      ...env.input, fx: usdFx, expectedTotalMinor: preview.totalMinor, requestKey: 'fx-gap-usd-off', locale: 'en', lineGrouping: 'hour_type',
    });
    expect(blocked.ok).toBe(false);
    expect((blocked as { message?: string }).message).toMatch(/company’s bank details/u);
  });

  it('with JA_FX_ALLOW_GROUP_BANK_FALLBACK=1 prints the group company USD account', () => {
    process.env.JA_FX_ALLOW_GROUP_BANK_FALLBACK = '1';
    const env = setup();
    addUsdSibling(env);
    const preview = quickInvoicePreview(env.context, { ...env.input, fx: usdFx });
    expect(preview.fx).toMatchObject({ bank: { ok: true, source: 'issuer_group' }, blockers: [] });
    const issued = quickInvoiceIssue(env.context, {
      ...env.input, fx: usdFx, expectedTotalMinor: preview.totalMinor, requestKey: 'fx-gap-usd-on', locale: 'en', lineGrouping: 'hour_type',
    });
    if (!issued.ok) throw new Error(JSON.stringify(issued));
    const row = invoiceRow(env, (issued as unknown as { invoiceId: string }).invoiceId);
    expect(row).toMatchObject({ currency: 'USD', state: 'issued' });
    expect(JSON.parse(row.snapshot_json).termsAndInstructions).toMatchObject({ bankName: 'US test bank' });
  });
});
