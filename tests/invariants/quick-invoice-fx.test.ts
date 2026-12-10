import { afterEach, describe, expect, it } from 'vitest';
import {
  InvoiceFxError,
  invoiceFunctionalSubtotalSql,
  proposeInvoiceExchangeRate,
  standardBankForDocumentCurrency,
  storeEcbRates,
} from '@ja/database';
import { invoiceFxNoticeText, renderInvoiceTemplate } from '../../packages/invoice-templates/src/index.ts';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { quickInvoiceCreate, quickInvoicePreview } from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import { quickInvoiceIssue } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';

/**
 * Per-invoice currency (fx-contract.md, owner request 2026-12-08): the project stays in EUR,
 * one invoice is printed in AED / USD at a recorded rate (ECB, ECB x USD peg, or manual).
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));
const period = { periodStart: '2026-08-01', periodEnd: '2026-08-31' };
const today = new Date().toISOString().slice(0, 10);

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

/** The company's usual account, saved in its own currency (EUR), like J&A's Bank of America row. */
const addStandardBank = (env: ReturnType<typeof setup>) => {
  const deployment = env.f.sqlite.prepare('SELECT tenant_id,deployment_id FROM deployment_identity WHERE singleton=1').get() as {
    tenant_id: string; deployment_id: string;
  };
  env.f.sqlite
    .prepare(
      `INSERT INTO issuer_document_settings(tenant_id,deployment_id,legal_entity_id,currency,bank_swift_number,bank_account_number,
         bank_name,beneficiary,bank_ach_routing_number,bank_wire_routing_number,bank_swift_eur,version,created_at,updated_at,updated_by)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,1,?,?,?)`,
    )
    .run(deployment.tenant_id, deployment.deployment_id, env.entity.id, 'EUR', 'BOFAUS3N', '488117823145', 'Bank of America',
      'FX issuer', '111000025', '026009593', 'BOFAUS6S', new Date().toISOString(), new Date().toISOString(), env.owner.userId);
};

describe('ECB proposals for an invoice', () => {
  it('proposes ECB direct, the USD peg, a 6-decimal cross rate, manual and stale', () => {
    const { f } = setup();
    expect(proposeInvoiceExchangeRate(f.sqlite, 'EUR', 'USD', today, today)).toMatchObject({
      rate: '1.0865', source: 'ECB', rateDate: ecbDay, stale: false, peg: null,
    });
    expect(proposeInvoiceExchangeRate(f.sqlite, 'EUR', 'AED', today, today)).toMatchObject({
      rate: '3.9902', source: 'ECB_USD_PEG', rateDate: ecbDay, stale: false,
      legs: { USD: '1.0865' }, peg: { pair: 'USD/AED', rate: '3.6725' },
    });
    expect(proposeInvoiceExchangeRate(f.sqlite, 'USD', 'AED', today, today)).toMatchObject({ rate: '3.6725', source: 'ECB_USD_PEG' });
    // 19.421 / 1.0865 = 17.874827427... -> 6 decimals.
    expect(proposeInvoiceExchangeRate(f.sqlite, 'USD', 'MXN', today, today)?.rate).toBe('17.874827');
    // ARS is not published: manual entry.
    expect(proposeInvoiceExchangeRate(f.sqlite, 'EUR', 'ARS', today, today)).toBeNull();
    // Ten business days later the same ECB day is stale (more than 5 business days old).
    const stale = proposeInvoiceExchangeRate(f.sqlite, 'EUR', 'AED', addDays(today, 14), addDays(today, 14));
    expect(stale).toMatchObject({ stale: true, rate: '3.9902' });
    expect(stale!.businessDaysOld).toBeGreaterThan(5);
  });
});

describe('an invoice in another currency', () => {
  it('converts an EUR draft to AED via the USD peg: rates, amounts, tax, functional totals', () => {
    const env = setup();
    const row = env.base.hourTypeRows![0]!;
    expect(row).toMatchObject({ rate: '4500', amount: '47250', editKey: 'h|regular|hourly|4500' });
    const preview = quickInvoicePreview(env.context, { ...env.input, fx: pegFx() });
    expect(preview.currency).toBe('AED');
    const converted = preview.hourTypeRows![0]!;
    // EUR 45.00/h -> AED 179.56/h; 10.5 h -> AED 1,885.38. The key keeps the EUR price.
    expect(converted).toMatchObject({ rate: '17956', amount: '188538', editKey: 'h|regular|hourly|4500' });
    expect(preview.subtotalMinor).toBe('188538');
    expect(preview.taxMinor).toBe('39593');
    expect(preview.fx).toMatchObject({
      functionalCurrency: 'EUR', documentCurrency: 'AED', rate: '3.9902', rateSource: 'ECB_USD_PEG', rateDate: ecbDay,
      functionalSubtotalMinor: '47250', bank: { ok: false, source: 'missing' },
      blockers: ['issuer_bank_details_missing_for_currency'],
    });
    expect(preview.fx!.lines.map((line) => [line.fromUnitMinor, line.toUnitMinor])).toEqual([['4500', '17956'], ['4500', '17956']]);
    addAedBank(env);
    const banked = quickInvoicePreview(env.context, { ...env.input, fx: pegFx() });
    expect(banked.fx).toMatchObject({ bank: { ok: true, source: 'own' }, blockers: [] });
    // Nothing was written: the dry run rolled back.
    expect(env.f.sqlite.prepare("SELECT COUNT(*) n FROM audit_event WHERE action='invoice.draft_details_update' AND json_extract(details_json,'$.field')='fx_apply'").get()).toEqual({ n: 0 });
  });

  it('converts EUR -> USD at the ECB rate and accepts an owner rate as manual', () => {
    const env = setup();
    const usd = quickInvoicePreview(env.context, {
      ...env.input, fx: { currency: 'USD', rate: '1.0865', source: 'ECB', rateDate: ecbDay },
    });
    expect(usd.currency).toBe('USD');
    expect(usd.hourTypeRows![0]).toMatchObject({ rate: '4889' });
    const manual = quickInvoicePreview(env.context, {
      ...env.input, fx: { currency: 'AED', rate: '4', source: 'manual', rateDate: null, note: 'Agreed with client' },
    });
    expect(manual.hourTypeRows![0]).toMatchObject({ rate: '18000', amount: '189000' });
    expect(manual.fx).toMatchObject({ rateSource: 'manual', rate: '4', rateDate: today, stale: false });
  });

  it('rejects a changed proposal, an unconfirmed stale rate and the project currency', () => {
    const env = setup();
    const wrong = () => quickInvoicePreview(env.context, { ...env.input, fx: { ...pegFx(), rate: '3.9' } });
    expect(wrong).toThrow(InvoiceFxError);
    try {
      wrong();
    } catch (error) {
      expect((error as InvoiceFxError).code).toBe('FX_PROPOSAL_CHANGED');
      expect((error as InvoiceFxError).proposal?.rate).toBe('3.9902');
    }
    expect(() =>
      quickInvoicePreview(env.context, { ...env.input, fx: { currency: 'EUR', rate: '1', source: 'manual', rateDate: null } }),
    ).toThrow(/already in the project currency/u);
    expect(() =>
      quickInvoicePreview(env.context, { ...env.input, fx: { currency: 'ARS', rate: '1000', source: 'ECB', rateDate: ecbDay } }),
    ).toThrow(/type the rate/u);
  });

  it('requires a confirmation for a stale ECB rate', () => {
    const env = setup({ rates: false });
    const old = previousBusinessDay(addDays(today, -12));
    storeEcbRates(env.f.sqlite, [{ date: old, rates: { USD: '1.0700' } }], `${old}T15:30:00.000Z`);
    const fx = { currency: 'USD', rate: '1.07', source: 'ECB' as const, rateDate: old };
    try {
      quickInvoicePreview(env.context, { ...env.input, fx });
      throw new Error('expected a stale error');
    } catch (error) {
      expect((error as InvoiceFxError).code).toBe('FX_STALE_UNCONFIRMED');
    }
    const confirmed = quickInvoicePreview(env.context, { ...env.input, fx: { ...fx, staleAcknowledged: true } });
    expect(confirmed.fx).toMatchObject({ stale: true, staleAcknowledged: true });
  });

  it('applies row edits typed in AED after the conversion and keeps the functional value exact', () => {
    const env = setup();
    const row = env.base.hourTypeRows![0]!;
    const overrides = {
      lines: [{ key: row.editKey, layout: 'hour_type' as const, sourceIds: row.sourceIds, rateMinor: '18000' }],
    };
    const preview = quickInvoicePreview(env.context, {
      ...env.input, overrides, fx: pegFx(), lineEditCurrencies: ['AED'],
    });
    expect(preview.hourTypeRows![0]).toMatchObject({ rate: '18000', amount: '189000', editKey: row.editKey });
    // AED 1,890.00 / 3.9902 = EUR 473.66.
    expect(preview.fx!.functionalSubtotalMinor).toBe('47366');
    // Back to EUR: the AED rate is dropped (not applied as EUR), the row keeps its EUR price.
    const reset = quickInvoicePreview(env.context, { ...env.input, overrides, fx: null, lineEditCurrencies: ['AED'] });
    expect(reset.currency).toBe('EUR');
    expect(reset.hourTypeRows![0]).toMatchObject({ rate: '4500', amount: '47250' });
    expect(reset.warnings.some((warning) => warning.code === 'line_rate_currency_changed')).toBe(true);
    expect(reset.fx ?? null).toBeNull();
  });

  it('records the rate on the draft, audits it, and a rebuild keeps it (no re-proposal)', () => {
    const env = setup();
    const preview = quickInvoicePreview(env.context, { ...env.input, fx: pegFx() });
    const created = quickInvoiceCreate(env.context, {
      ...env.input, fx: pegFx(), expectedTotalMinor: preview.totalMinor, requestKey: 'fx-create', lineGrouping: 'hour_type',
    });
    if (!created.ok) throw new Error(created.reason);
    const draft = invoiceRow(env, created.invoiceId);
    expect(draft).toMatchObject({ currency: 'AED', subtotal: '188538', tax: '39593', total: '228131', state: 'draft' });
    const fx = JSON.parse(draft.snapshot_json).fx;
    expect(fx).toMatchObject({
      version: 1, functionalCurrency: 'EUR', documentCurrency: 'AED', rate: '3.9902', rateSource: 'ECB_USD_PEG',
      rateDate: ecbDay, functionalSubtotalMinor: '47250', confirmedBy: env.owner.userId,
      proposal: { rate: '3.9902', legs: { USD: '1.0865' }, peg: { pair: 'USD/AED', rate: '3.6725' }, stale: false },
    });
    const lines = timeLines(env, created.invoiceId);
    expect(lines.map((line) => line.price)).toEqual(['17956', '17956']);
    expect(lines.map((line) => JSON.parse(line.snapshot_json).fx)).toEqual([
      expect.objectContaining({ sourceCurrency: 'EUR', sourceUnitPriceMinor: '4500', sourceSubtotalMinor: '36000', method: 'unit_price', functionalSubtotalMinor: '36000' }),
      expect.objectContaining({ sourceUnitPriceMinor: '4500', sourceSubtotalMinor: '11250', functionalSubtotalMinor: '11250' }),
    ]);
    const audits = env.f.sqlite.prepare("SELECT details_json FROM audit_event WHERE action='invoice.draft_details_update' AND json_extract(details_json,'$.field')='fx_apply' AND entity_id=?").all(created.invoiceId) as Array<{ details_json: string }>;
    expect(audits).toHaveLength(1);
    expect(JSON.parse(audits[0]!.details_json)).toMatchObject({ rate: '3.9902', rateSource: 'ECB_USD_PEG', documentTotalMinor: '228131' });
    // The functional subtotal is what the PO cap / budgets read.
    expect(env.f.sqlite.prepare(`SELECT CAST(${invoiceFunctionalSubtotalSql()} AS TEXT) v FROM invoice WHERE id=?`).get(created.invoiceId)).toEqual({ v: '47250' });
    // A new ECB rate the next day does not change the rebuilt draft.
    storeEcbRates(env.f.sqlite, [{ date: today, rates: { USD: '1.2000' } }], `${today}T15:30:00.000Z`);
    expect(proposeInvoiceExchangeRate(env.f.sqlite, 'EUR', 'AED', today, today)?.rate).toBe('4.407');
    const rebuilt = env.f.repository.refreshInvoiceDraft(env.owner, created.invoiceId, draft.version);
    const after = invoiceRow(env, rebuilt.id);
    expect(after).toMatchObject({ currency: 'AED', subtotal: '188538', total: '228131' });
    expect(JSON.parse(after.snapshot_json).fx).toMatchObject({ rate: '3.9902', rateSource: 'ECB_USD_PEG' });
    // A rebuild with the same rate audits nothing new.
    expect(env.f.sqlite.prepare("SELECT COUNT(*) n FROM audit_event WHERE action='invoice.draft_details_update' AND json_extract(details_json,'$.field')='fx_apply'").get()).toEqual({ n: 1 });
  });

  it('blocks issue until there are bank details for AED, then issues with the EUR authority and the rate copied', () => {
    const env = setup();
    const preview = quickInvoicePreview(env.context, { ...env.input, fx: pegFx() });
    const blocked = quickInvoiceIssue(env.context, {
      ...env.input, fx: pegFx(), expectedTotalMinor: preview.totalMinor, requestKey: 'fx-issue-blocked', locale: 'en',
      lineGrouping: 'hour_type',
    });
    if (blocked.ok) throw new Error('expected the issue to be blocked');
    expect(blocked).toMatchObject({ reason: 'issue_failed' });
    expect((blocked as { message?: string }).message).toMatch(/company’s bank details/u);
    // The owner adds the AED bank account; the approved draft now issues.
    addAedBank(env);
    const issuedId = (blocked as { invoiceId: string }).invoiceId;
    env.f.repository.issueInvoice(env.owner, issuedId, 'en');
    const issued = { invoiceId: issuedId };
    const row = invoiceRow(env, issued.invoiceId);
    expect(row).toMatchObject({ currency: 'AED', state: 'issued', total: '228131' });
    expect(row.legal_entity_revision_id).toBeTruthy();
    const snapshot = JSON.parse(row.snapshot_json);
    expect(snapshot.fx).toMatchObject({ rate: '3.9902', rateSource: 'ECB_USD_PEG', documentCurrency: 'AED' });
    expect(snapshot.calculation).toMatchObject({
      currency: 'AED', subtotalMinor: '188538', functional: { currency: 'EUR', subtotalMinor: '47250' },
    });
    expect(snapshot.termsAndInstructions).toMatchObject({ bankName: 'Emirates test bank' });
    const rendered = renderInvoiceTemplate(snapshot);
    expect(rendered.totalsBody).toContain('data-invoice-fx-notice');
    expect(invoiceFxNoticeText(snapshot, 'en')).toBe(
      `Rates converted from EUR at 1 EUR = 3.9902 AED (ECB ${ecbDay.slice(8, 10)}/${ecbDay.slice(5, 7)}/${ecbDay.slice(0, 4)}, derived via the USD peg 3.6725).`,
    );
    // A credit note keeps the same rate: its functional reversal is exact.
    const credit = env.f.repository.createInvoiceAdjustment(env.finance, {
      originalInvoiceId: issued.invoiceId, adjustmentType: 'credit', amountMinor: 39902n, reason: 'Goodwill credit',
      idempotencyKey: 'fx-credit-1',
    });
    const creditFx = JSON.parse(invoiceRow(env, credit.id).snapshot_json).fx;
    expect(invoiceRow(env, credit.id).currency).toBe('AED');
    expect(creditFx).toMatchObject({ rate: '3.9902', functionalTotalMinor: '-10000' });
    // A correction (version 2) keeps the rate too.
    const lineId = (snapshot.lines as Array<{ id: string; source_type: string }>).find((line) => line.source_type === 'time')!.id;
    env.f.repository.correctIssuedInvoice(env.owner, issued.invoiceId, {
      expectedRevision: 1, field: 'line', lineId, amountMinor: 143640n, reason: 'Rounded day',
    });
    const versions = env.f.sqlite.prepare('SELECT snapshot_json FROM invoice_revision WHERE invoice_id=? ORDER BY revision_number').all(issued.invoiceId) as Array<{ snapshot_json: string }>;
    const latest = JSON.parse(versions.at(-1)!.snapshot_json);
    expect(latest.fx).toMatchObject({ rate: '3.9902' });
    // AED -0.08 / 3.9902 = EUR -0.02.
    expect(latest.fx.functionalSubtotalMinor).toBe('47248');
    expect(latest.calculation.functional).toMatchObject({ currency: 'EUR', subtotalMinor: '47248' });
  });

  it('leaves invoices without fx byte-identical (no fx keys anywhere)', () => {
    const env = setup();
    const created = quickInvoiceCreate(env.context, {
      ...env.input, expectedTotalMinor: env.base.totalMinor, requestKey: 'fx-none', lineGrouping: 'hour_type',
    });
    if (!created.ok) throw new Error(created.reason);
    const row = invoiceRow(env, created.invoiceId);
    expect(row).toMatchObject({ currency: 'EUR', subtotal: '47250' });
    expect(row.snapshot_json).not.toContain('"fx"');
    expect(timeLines(env, created.invoiceId).every((line) => !line.snapshot_json.includes('"fx"'))).toBe(true);
    expect(env.base.fx ?? null).toBeNull();
    const again = quickInvoicePreview(env.context, env.input);
    expect(again.fx ?? null).toBeNull();
    expect(renderInvoiceTemplate(JSON.parse(row.snapshot_json)).totalsBody).not.toContain('fx-notice');
  });
});

describe('an invoice in a currency without its own bank account (owner decision 2026-12-10)', () => {
  it('issues an AED invoice with the company’s usual account: account, SWIFT and wire routing, no ACH or EUR SWIFT', () => {
    const env = setup();
    addStandardBank(env);
    const preview = quickInvoicePreview(env.context, { ...env.input, fx: pegFx() });
    expect(preview.fx).toMatchObject({ documentCurrency: 'AED', bank: { ok: true, source: 'standard' }, blockers: [] });
    const issued = quickInvoiceIssue(env.context, {
      ...env.input, fx: pegFx(), expectedTotalMinor: preview.totalMinor, requestKey: 'fx-standard-bank', locale: 'en',
      lineGrouping: 'hour_type',
    });
    if (!issued.ok) throw new Error(JSON.stringify(issued));
    const row = invoiceRow(env, (issued as unknown as { invoiceId: string }).invoiceId);
    expect(row).toMatchObject({ currency: 'AED', state: 'issued' });
    const snapshot = JSON.parse(row.snapshot_json);
    expect(snapshot.fx.bank).toMatchObject({ legalEntityId: env.entity.id, currency: 'EUR', source: 'standard' });
    expect(snapshot.termsAndInstructions).toMatchObject({
      bankAccountNumber: '488117823145', bankSwiftNumber: 'BOFAUS3N', bankName: 'Bank of America', beneficiary: 'FX issuer',
      bankWireRouting: '026009593', bankAchRouting: '', bankSwiftEur: '',
    });
    const html = Object.values(renderInvoiceTemplate(snapshot)).join('');
    expect(html).toContain('data-invoice-field="bankAccountNumber"');
    expect(html).toContain('data-invoice-field="bankSwiftNumber"');
    expect(html).toContain('data-invoice-field="bankWireRouting"');
    expect(html).not.toContain('data-invoice-field="bankAchRouting"');
    expect(html).not.toContain('data-invoice-field="bankSwiftEur"');
  });

  it('still prints a saved AED account first (the optional override wins over the usual account)', () => {
    const env = setup();
    addStandardBank(env);
    addAedBank(env);
    const preview = quickInvoicePreview(env.context, { ...env.input, fx: pegFx() });
    expect(preview.fx).toMatchObject({ bank: { ok: true, source: 'own' }, blockers: [] });
    const issued = quickInvoiceIssue(env.context, {
      ...env.input, fx: pegFx(), expectedTotalMinor: preview.totalMinor, requestKey: 'fx-override-bank', locale: 'en',
      lineGrouping: 'hour_type',
    });
    if (!issued.ok) throw new Error(JSON.stringify(issued));
    const snapshot = JSON.parse(invoiceRow(env, (issued as unknown as { invoiceId: string }).invoiceId).snapshot_json);
    expect(snapshot.fx.bank).toMatchObject({ source: 'own', currency: 'AED' });
    expect(snapshot.termsAndInstructions).toMatchObject({
      bankName: 'Emirates test bank', bankAccountNumber: 'AE07 0331 2345 6789 0123 456', bankSwiftNumber: 'AEDSWIFT',
    });
  });

  it('keeps the ACH routing on a USD invoice and the EUR SWIFT only on EUR', () => {
    const terms = { bankAchRouting: '111000025', bankWireRouting: '026009593', bankSwiftEur: 'BOFAUS6S' };
    expect(standardBankForDocumentCurrency(terms, 'USD')).toEqual({ ...terms, bankSwiftEur: '' });
    expect(standardBankForDocumentCurrency(terms, 'AED')).toEqual({ ...terms, bankAchRouting: '', bankSwiftEur: '' });
    expect(standardBankForDocumentCurrency(terms, 'EUR')).toEqual({ ...terms, bankAchRouting: '', bankWireRouting: '' });
  });
});
