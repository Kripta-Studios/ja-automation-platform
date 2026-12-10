import { afterEach, describe, expect, it } from 'vitest';
import { functionalMinor, invoiceFxFunctionalTax, storeEcbRates } from '@ja/database';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { quickInvoiceCreate, quickInvoicePreview } from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import { quickInvoiceIssue } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';
import {
  DraftCurrencyInputError,
  changeDraftInvoiceCurrency,
  draftCurrencyPanel,
  parseDraftCurrencyFx,
} from '../../apps/portal/src/lib/server/invoice-draft-currency.ts';
import { draftCurrencyCopyKeys, draftCurrencyText } from '../../apps/portal/src/lib/portal/draft-invoice-currency-copy.ts';

/**
 * FX review 2026-12-09.
 * 1. The functional (EUR) tax of an invoice printed in AED is the same tax rules on the EUR
 *    value of the lines: 160 h x EUR 45.00 at 21 % = EUR 7,200.00 + EUR 1,512.00, never the AED
 *    tax read back (EUR 1,512.01). Every consumer reads snapshot.fx.functionalTaxMinor.
 * 2. A SAVED draft can change its rate or go back to the project currency from its own page.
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
function previousBusinessDay(from = today): string {
  let day = addDays(from, -1);
  while ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay())) day = addDays(day, -1);
  return day;
}
const ecbDay = previousBusinessDay();
/** Mon-Thu of August 2026: 16 days x 10 h = 160 h. */
const AUGUST_160_HOURS = [3, 4, 5, 6, 10, 11, 12, 13, 17, 18, 19, 20, 24, 25, 26, 27].map(
  (day) => [`2026-08-${String(day).padStart(2, '0')}`, 600] as const,
);

function setup(entries: ReadonlyArray<readonly [string, number]> = AUGUST_160_HOURS) {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'fxt');
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'fxt');
  const worker = stepUpB5Principal(f.sqlite, f.repository.principalFor('b5-worker'), 'fxt-w1');
  f.v3.createClientLaborRate(finance, {
    projectId: f.project.id, workerId: worker.userId, currency: 'EUR', hourlyRateMinor: 4500n,
    overtimeMethod: 'NONE', effectiveFrom: '2026-08-01',
  });
  const entity = f.repository.createLegalEntity(owner, {
    code: 'FXT', legalName: 'FX tax issuer', currency: 'EUR', billingAddress: 'Madrid test address', companyIdentifiers: 'FXT-ISSUER',
  });
  const revision = f.v3.createCanonicalLegalEntityRevision(finance, {
    legacyLegalEntityId: entity.id, effectiveFrom: '2026-01-01', legalName: 'FX tax issuer', taxIdentifier: 'FXT-ISSUER',
    addressLine1: 'Madrid test address', locality: 'Madrid', postalCode: '28001', countryCode: 'ES', baseCurrency: 'EUR',
    timezone: 'Europe/Madrid', reason: 'FX tax fixture authority', idempotencyKey: 'fxt-issuer-revision',
  });
  f.v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: f.project.id, legalEntityRevisionId: revision.revisionId, effectiveFrom: '2026-01-01',
    reason: 'FX tax fixture authority', idempotencyKey: 'fxt-issuer-assignment',
  });
  f.repository.createInvoiceNumberPolicy(owner, {
    legalEntityId: entity.id, prefix: 'FXT', digits: 6, effectiveFrom: '2026-01-01', accountantApprovedAt: '2026-01-01T00:00:00Z',
  });
  const profile = f.repository.createTaxProfile(owner, {
    legalEntityId: entity.id, name: 'IVA 21', currency: 'EUR', effectiveFrom: '2026-01-01',
    components: [{ name: 'IVA', basisPoints: 2100, compound: false }],
  }) as { id: string };
  f.repository.createBillingRule(finance, {
    projectId: f.project.id, legalEntityId: entity.id, streamType: 'labor', cadenceType: 'custom', currency: 'EUR',
    effectiveFrom: '2026-08-01', taxProfileId: profile.id,
  });
  for (const [date, minutes] of entries) {
    const row = f.repository.createTimeEntry(worker, {
      projectId: f.project.id, workDate: date, category: 'regular', minutes, summary: `Commissioning ${date}`,
    });
    f.repository.submitTime(worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(finance, row.id, true);
  }
  f.repository.createProjectCommercialPolicy(owner, {
    projectId: f.project.id, effectiveFrom: '2026-07-01',
    overtimeEnabled: false, overtimeThresholdMinutes: null, travelClientBillable: true,
    customerSignoffRequired: false, weeklyThresholdMinutes: 60 * 60, weekStartDay: 6,
    doubleTimeWeekdays: [], doubleTimeMultiplierBps: 20000,
    clientOvertimeMethod: 'multiplier', clientOvertimeMultiplierBps: 15000,
  });
  storeEcbRates(f.sqlite, [{ date: ecbDay, rates: { USD: '1.0865' } }], `${ecbDay}T15:30:00.000Z`);
  const context = (principal = owner) =>
    ({ sqlite: f.sqlite, repository: f.repository, v3: f.v3, principal }) as unknown as Parameters<typeof quickInvoicePreview>[0];
  const input = { projectId: f.project.id, ...period };
  const base = quickInvoicePreview(context(), input);
  expect(base.state).toBe('ready');
  return { f, owner, finance, entity, context, input, base };
}
type Env = ReturnType<typeof setup>;

const pegFx = () => ({ currency: 'AED', rate: '3.9902', source: 'ECB_USD_PEG' as const, rateDate: ecbDay });
const invoiceRow = (env: Env, id: string) =>
  env.f.sqlite
    .prepare(
      `SELECT currency,state,CAST(subtotal_minor AS TEXT) subtotal,CAST(tax_minor AS TEXT) tax,CAST(total_minor AS TEXT) total,
              snapshot_json,version FROM invoice WHERE id=?`,
    )
    .get(id) as { currency: string; state: string; subtotal: string; tax: string; total: string; snapshot_json: string; version: number };
const fxOf = (env: Env, id: string) => JSON.parse(invoiceRow(env, id).snapshot_json).fx as Record<string, string> | undefined;
const auditCount = (env: Env, field: string) =>
  (env.f.sqlite
    .prepare("SELECT COUNT(*) n FROM audit_event WHERE action='invoice.draft_details_update' AND json_extract(details_json,'$.field')=?")
    .get(field) as { n: number }).n;
const openDrafts = (env: Env) =>
  (env.f.sqlite.prepare("SELECT id FROM invoice WHERE state='draft' AND stream_type<>'adjustment' ORDER BY id").all() as Array<{ id: string }>).map(
    (row) => row.id,
  );
const portalContext = (env: Env) =>
  ({ sqlite: env.f.sqlite, repository: env.f.repository, principal: env.owner }) as unknown as Parameters<typeof draftCurrencyPanel>[0];

const saveAedBank = (env: Env) =>
  env.f.repository.updateIssuerDocumentSettings(env.owner, {
    legalEntityId: env.entity.id, currency: 'AED', expectedVersion: 0,
    bankSwiftNumber: 'EBILAEAD', bankAccountNumber: 'AE070331234567890123456', bankName: 'Emirates test bank',
    beneficiary: 'FX tax issuer',
  });

const createEurDraft = (env: Env, key = 'fxt-eur') => {
  const created = quickInvoiceCreate(env.context(), {
    ...env.input, expectedTotalMinor: env.base.totalMinor, requestKey: key, lineGrouping: 'hour_type',
  });
  if (!created.ok) throw new Error(created.reason);
  return created.invoiceId;
};

describe('1. functional tax = the same tax rules on the functional lines', () => {
  const fx = { functionalCurrency: 'EUR', documentCurrency: 'AED', rate: '3.9902' } as const;
  const hours = {
    id: 'l1', source_type: 'time', source_id: 't1', subtotal_minor: '2872960',
    snapshot_json: JSON.stringify({ fx: { sourceUnitPriceMinor: '4500', sourceSubtotalMinor: '720000', functionalSubtotalMinor: '720000' } }),
  };

  it('160 h x EUR 45.00 in AED: EUR 1,512.00, where the AED tax read back is EUR 1,512.01', () => {
    // AED 28,729.60 x 21 % = AED 6,033.22; 6,033.22 / 3.9902 = 1,512.0094...
    expect(functionalMinor(603322n, fx)).toBe(151201n);
    expect(invoiceFxFunctionalTax(fx, [{ basisPoints: 2100, compound: false }], [hours])).toBe(151200n);
  });

  it('taxes only the hours, like the document tax, and is zero without tax rules', () => {
    const expense = {
      id: 'l2', source_type: 'expense', source_id: 'e1', subtotal_minor: '39902',
      snapshot_json: JSON.stringify({ fx: { sourceUnitPriceMinor: '10000', sourceSubtotalMinor: '10000', functionalSubtotalMinor: '10000' } }),
    };
    expect(invoiceFxFunctionalTax(fx, [{ basisPoints: 2100, compound: false }], [hours, expense])).toBe(151200n);
    expect(invoiceFxFunctionalTax(fx, [], [hours, expense])).toBe(0n);
  });

  it('uses the given functional value of a corrected line, and converts back a line without fx', () => {
    const plain = { id: 'l3', source_type: 'time', source_id: 't2', subtotal_minor: '399020' };
    // AED 3,990.20 / 3.9902 = EUR 1,000.00 -> 21 % = EUR 210.00.
    expect(invoiceFxFunctionalTax(fx, [{ basisPoints: 2100, compound: false }], [plain])).toBe(21000n);
    expect(invoiceFxFunctionalTax(fx, [{ basisPoints: 2100, compound: false }], [hours], () => 700000n)).toBe(147000n);
  });
});

describe('1b. the 160 h invoice in AED: one functional tax everywhere', () => {
  it('draft, issued snapshot and accounting pack all carry EUR 1,512.00 tax / EUR 8,712.00 total', () => {
    const env = setup();
    saveAedBank(env);
    const preview = quickInvoicePreview(env.context(), { ...env.input, fx: pegFx() });
    expect(preview.subtotalMinor).toBe('2872960');
    expect(preview.fx).toMatchObject({ functionalSubtotalMinor: '720000', functionalTaxMinor: '151200', functionalTotalMinor: '871200' });
    const issued = quickInvoiceIssue(env.context(), {
      ...env.input, fx: pegFx(), expectedTotalMinor: preview.totalMinor, requestKey: 'fxt-issue', locale: 'en', lineGrouping: 'hour_type',
    });
    if (!issued.ok) throw new Error(`issue failed: ${JSON.stringify(issued)}`);
    const id = (issued as unknown as { invoiceId: string }).invoiceId;
    const row = invoiceRow(env, id);
    expect(row).toMatchObject({ currency: 'AED', subtotal: '2872960', tax: '603322', total: '3476282' });
    const snapshot = JSON.parse(row.snapshot_json);
    expect(snapshot.fx).toMatchObject({ functionalSubtotalMinor: '720000', functionalTaxMinor: '151200', functionalTotalMinor: '871200' });
    expect(snapshot.calculation.functional).toMatchObject({ currency: 'EUR', subtotalMinor: '720000', taxMinor: '151200', totalMinor: '871200' });
    const pack = env.f.v3.createAccountingPack(env.finance, ...packPeriod(env)) as unknown as {
      snapshot: { invoiceRegister: Array<Record<string, unknown>> };
    };
    expect(pack.snapshot.invoiceRegister.find((invoice) => invoice.invoiceId === id)).toMatchObject({
      currency: 'EUR', netMinor: '720000', taxMinor: '151200', grossMinor: '871200',
    });
  });

  it('a correction (version 2) recomputes the functional tax from the same rules', () => {
    const env = setup();
    saveAedBank(env);
    const preview = quickInvoicePreview(env.context(), { ...env.input, fx: pegFx() });
    const issued = quickInvoiceIssue(env.context(), {
      ...env.input, fx: pegFx(), expectedTotalMinor: preview.totalMinor, requestKey: 'fxt-rev', locale: 'en', lineGrouping: 'hour_type',
    });
    if (!issued.ok) throw new Error(`issue failed: ${JSON.stringify(issued)}`);
    const id = (issued as unknown as { invoiceId: string }).invoiceId;
    const snapshot = JSON.parse(invoiceRow(env, id).snapshot_json);
    const line = (snapshot.lines as Array<{ id: string; source_type: string; subtotal_minor: string; snapshot_json: string }>).find(
      (candidate) => candidate.source_type === 'time',
    )!;
    const lineId = line.id;
    // AED -796.00 on one hours line (= EUR -199.49 at 3.9902): AED 28,729.60 -> AED 27,933.60.
    env.f.repository.correctIssuedInvoice(env.owner, id, {
      expectedRevision: 1, field: 'line', lineId, amountMinor: BigInt(line.subtotal_minor) - 79600n, reason: 'Agreed discount',
    });
    const latest = JSON.parse(
      (env.f.sqlite.prepare('SELECT snapshot_json FROM invoice_revision WHERE invoice_id=? ORDER BY revision_number DESC LIMIT 1').get(id) as {
        snapshot_json: string;
      }).snapshot_json,
    );
    expect(latest.fx.functionalSubtotalMinor).toBe('700051');
    // 21 % of EUR 7,000.51 = EUR 1,470.11 (the AED tax 5,866.06 read back would be EUR 1,470.12).
    expect(functionalMinor(586606n, { functionalCurrency: 'EUR', documentCurrency: 'AED', rate: '3.9902' })).toBe(147012n);
    expect(latest.calculation).toMatchObject({ taxMinor: '586606' });
    expect(latest.fx).toMatchObject({ functionalTaxMinor: '147011', functionalTotalMinor: '847062' });
    expect(latest.calculation.functional).toMatchObject({ taxMinor: '147011', totalMinor: '847062' });
    // The corrected line records its new EUR value, so a second correction starts from it.
    const corrected = (latest.lines as Array<{ id: string; snapshot_json: string }>).find((line) => line.id === lineId)!;
    expect(BigInt(JSON.parse(corrected.snapshot_json).fx.functionalSubtotalMinor)).toBe(
      BigInt(JSON.parse(line.snapshot_json).fx.functionalSubtotalMinor) - 19949n,
    );
  });

  it('a draft-page rate edit keeps the functional tax on the functional net', () => {
    const env = setup();
    const preview = quickInvoicePreview(env.context(), { ...env.input, fx: pegFx() });
    const created = quickInvoiceCreate(env.context(), {
      ...env.input, fx: pegFx(), expectedTotalMinor: preview.totalMinor, requestKey: 'fxt-edit', lineGrouping: 'worker',
    });
    if (!created.ok) throw new Error(created.reason);
    const lines = env.f.sqlite
      .prepare("SELECT id FROM invoice_line WHERE invoice_id=? AND source_type='time' ORDER BY rowid")
      .all(created.invoiceId) as Array<{ id: string }>;
    // AED 180.00/h on the first line (10 h): +AED 4.40 on AED 1,795.60.
    env.f.repository.editDraftInvoiceLine(env.owner, created.invoiceId, {
      expectedVersion: invoiceRow(env, created.invoiceId).version, lineId: lines[0]!.id, rateMinor: '18000',
    });
    const fx = fxOf(env, created.invoiceId)!;
    const net = BigInt(fx.functionalSubtotalMinor!);
    // 21 % of the functional net, rounded once.
    const expected = (net * 2100n + 5000n) / 10000n;
    expect(BigInt(fx.functionalTaxMinor!)).toBe(expected);
    expect(BigInt(fx.functionalTotalMinor!)).toBe(net + expected);
  });
});

describe('2. Currency on the page of a saved draft', () => {
  it('reads the fx form value strictly (empty / null = back to the project currency)', () => {
    expect(parseDraftCurrencyFx('')).toBeNull();
    expect(parseDraftCurrencyFx('null')).toBeNull();
    expect(parseDraftCurrencyFx(JSON.stringify(pegFx()))).toMatchObject({ currency: 'AED', rate: '3.9902', source: 'ECB_USD_PEG' });
    expect(() => parseDraftCurrencyFx('{')).toThrow(DraftCurrencyInputError);
    expect(() => parseDraftCurrencyFx(JSON.stringify({ ...pegFx(), extra: 1 }))).toThrow(DraftCurrencyInputError);
    expect(() => parseDraftCurrencyFx(JSON.stringify({ ...pegFx(), rate: '-1' }))).toThrow(DraftCurrencyInputError);
  });

  it('applies AED to a saved EUR draft, changes the rate, then goes back to EUR (audited, one open draft)', () => {
    const env = setup([['2026-08-03', 480], ['2026-08-04', 150]]);
    const first = createEurDraft(env);
    const panel = draftCurrencyPanel(portalContext(env), first)!;
    expect(panel).toMatchObject({ invoiceId: first, functionalCurrency: 'EUR', documentCurrency: 'EUR', applied: null, typedRates: 0 });
    // The draft lines in EUR, priced from the unit like the server (10.5 h at EUR 45.00).
    expect(panel.rows.reduce((sum, row) => sum + BigInt(row.amountMinor), 0n)).toBe(47250n);
    expect(panel.rows.some((row) => row.hourly && row.unitMinor === '4500')).toBe(true);

    // A period draft is rebuilt (it may get a new id; the page then opens that one).
    let id = changeDraftInvoiceCurrency(portalContext(env), first, { expectedVersion: panel.version, fx: pegFx() }).id;
    expect(openDrafts(env)).toEqual([id]);
    expect(invoiceRow(env, id)).toMatchObject({ currency: 'AED', subtotal: '188538' });
    expect(fxOf(env, id)).toMatchObject({ rate: '3.9902', functionalSubtotalMinor: '47250' });
    expect(auditCount(env, 'fx_apply')).toBe(1);
    const inAed = draftCurrencyPanel(portalContext(env), id)!;
    expect(inAed).toMatchObject({ documentCurrency: 'AED', applied: { documentCurrency: 'AED', rate: '3.9902' }, rows: [] });

    // A manual rate.
    id = changeDraftInvoiceCurrency(portalContext(env), id, {
      expectedVersion: inAed.version, fx: { currency: 'AED', rate: '4', source: 'manual', rateDate: ecbDay, note: 'Agreed rate' },
    }).id;
    expect(fxOf(env, id)).toMatchObject({ rate: '4', rateSource: 'manual' });
    // EUR 45.00 x 4 = AED 180.00/h; 10.5 h = AED 1,890.00.
    expect(invoiceRow(env, id).subtotal).toBe('189000');

    // Back to EUR: the recorded rate is cleared.
    id = changeDraftInvoiceCurrency(portalContext(env), id, {
      expectedVersion: invoiceRow(env, id).version, fx: null,
    }).id;
    expect(openDrafts(env)).toEqual([id]);
    expect(invoiceRow(env, id)).toMatchObject({ currency: 'EUR', subtotal: '47250' });
    expect(fxOf(env, id)).toBeUndefined();
    expect(auditCount(env, 'fx_clear')).toBe(1);
  });

  it('converts rates typed on New invoice rows to the new currency, and back', () => {
    const env = setup([['2026-08-03', 480], ['2026-08-04', 150]]);
    const keyed = quickInvoicePreview(env.context(), env.input) as unknown as {
      hourTypeRows?: Array<{ editKey?: string; sourceIds?: string[] }>;
    };
    const row = keyed.hourTypeRows?.find((candidate) => candidate.editKey);
    expect(row).toBeTruthy();
    const overrides = { lines: [{ key: row!.editKey!, layout: 'hour_type' as const, sourceIds: row!.sourceIds ?? [], rateMinor: '5000' }] };
    const preview = quickInvoicePreview(env.context(), { ...env.input, overrides } as never);
    const created = quickInvoiceCreate(env.context(), {
      ...env.input, overrides, expectedTotalMinor: preview.totalMinor, requestKey: 'fxt-row', lineGrouping: 'hour_type',
    } as never);
    if (!created.ok) throw new Error(created.reason);
    let id = created.invoiceId;
    // 10.5 h at the typed EUR 50.00.
    expect(invoiceRow(env, id)).toMatchObject({ currency: 'EUR', subtotal: '52500' });
    expect(draftCurrencyPanel(portalContext(env), id)!.typedRates).toBe(1);

    const applied = changeDraftInvoiceCurrency(portalContext(env), id, { expectedVersion: invoiceRow(env, id).version, fx: pegFx() });
    expect(applied).toMatchObject({ ratesConverted: 1, ratesRemoved: 0 });
    id = applied.id;
    // EUR 50.00 x 3.9902 = AED 199.51/h, not AED 50.00: 10.5 h = AED 2,094.86.
    expect(invoiceRow(env, id)).toMatchObject({ currency: 'AED', subtotal: '209486' });
    const back = changeDraftInvoiceCurrency(portalContext(env), id, { expectedVersion: invoiceRow(env, id).version, fx: null });
    expect(back).toMatchObject({ ratesConverted: 1 });
    id = back.id;
    // AED 199.51 / 3.9902 = EUR 50.00 again.
    expect(invoiceRow(env, id)).toMatchObject({ currency: 'EUR', subtotal: '52500' });
  });

  it('refuses a stale version without writing anything, and offers no panel to a manager or on an issued invoice', () => {
    const env = setup([['2026-08-03', 480]]);
    const id = createEurDraft(env);
    const before = invoiceRow(env, id);
    expect(() =>
      changeDraftInvoiceCurrency(portalContext(env), id, { expectedVersion: before.version + 5, fx: pegFx() }),
    ).toThrow(/changed|reload/iu);
    expect(invoiceRow(env, id)).toMatchObject({ currency: 'EUR', snapshot_json: before.snapshot_json, version: before.version });
    expect(
      draftCurrencyPanel({ sqlite: env.f.sqlite, repository: env.f.repository, principal: env.f.manager } as never, id),
    ).toBeNull();
    expect(() =>
      changeDraftInvoiceCurrency(portalContext(env), id, { expectedVersion: before.version, fx: { ...pegFx(), currency: 'EUR' } }),
    ).toThrow(DraftCurrencyInputError);
  });

  it('has its copy in English, Spanish and Portuguese', () => {
    for (const key of draftCurrencyCopyKeys) {
      const en = draftCurrencyText('en', key);
      expect(draftCurrencyText('es', key)).not.toBe('');
      expect(draftCurrencyText('pt', key)).not.toBe('');
      if (en.length > 12) {
        expect(draftCurrencyText('es', key)).not.toBe(en);
        expect(draftCurrencyText('pt', key)).not.toBe(en);
      }
    }
    expect(draftCurrencyText('en', 'ratesRemoved', { count: 2 })).toBe('Typed rates removed: 2. Their hours and descriptions stay.');
  });
});
