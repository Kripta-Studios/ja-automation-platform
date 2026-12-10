import { afterEach, describe, expect, it } from 'vitest';
import {
  invoiceFxProposalDate,
  proportionalFunctionalShares,
  resolveInvoiceFx,
  storeEcbRates,
} from '@ja/database';
import { issuerDocumentSettingsInputSchema, paymentInputSchema } from '@ja/schemas';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { quickInvoiceCreate, quickInvoicePreview } from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import { quickInvoiceIssue } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';
import { convertLineEditRates, previewFxRows, rowsFromApplied, type FxApplied } from '../../apps/portal/src/lib/portal/invoice-fx.ts';
import { quickInvoiceWarningText } from '../../apps/portal/src/lib/portal/billing-quick-invoice-copy.ts';

/**
 * Fixes from the code review of the deployed per-invoice currency (FX) feature, 2026-12-09:
 * AED bank details / payments, draft-page rates across a currency change, accounting-pack
 * collections of an fx invoice, clearing a saved rate, preview rounding, the rate date.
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
/** Mon-Thu of August 2026 (16 days). */
const AUGUST_MON_THU = [3, 4, 5, 6, 10, 11, 12, 13, 17, 18, 19, 20, 24, 25, 26, 27].map(
  (day) => `2026-08-${String(day).padStart(2, '0')}`,
);

function setup(entries: ReadonlyArray<readonly [string, number]> = [['2026-08-03', 480], ['2026-08-04', 150]]) {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'fx');
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'fx');
  const worker = stepUpB5Principal(f.sqlite, f.repository.principalFor('b5-worker'), 'fx-w1');
  f.v3.createClientLaborRate(finance, {
    projectId: f.project.id, workerId: worker.userId, currency: 'EUR', hourlyRateMinor: 4500n,
    overtimeMethod: 'NONE', effectiveFrom: '2026-08-01',
  });
  const entity = f.repository.createLegalEntity(owner, {
    code: 'FXE', legalName: 'FX issuer', currency: 'EUR', billingAddress: 'Madrid test address', companyIdentifiers: 'FXE-ISSUER',
  });
  const revision = f.v3.createCanonicalLegalEntityRevision(finance, {
    legacyLegalEntityId: entity.id, effectiveFrom: '2026-01-01', legalName: 'FX issuer', taxIdentifier: 'FXE-ISSUER',
    addressLine1: 'Madrid test address', locality: 'Madrid', postalCode: '28001', countryCode: 'ES', baseCurrency: 'EUR',
    timezone: 'Europe/Madrid', reason: 'FX fixture authority', idempotencyKey: 'fx-issuer-revision',
  });
  f.v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: f.project.id, legalEntityRevisionId: revision.revisionId, effectiveFrom: '2026-01-01',
    reason: 'FX fixture authority', idempotencyKey: 'fx-issuer-assignment',
  });
  f.repository.createInvoiceNumberPolicy(owner, {
    legalEntityId: entity.id, prefix: 'FXE', digits: 6, effectiveFrom: '2026-01-01', accountantApprovedAt: '2026-01-01T00:00:00Z',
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

/** The owner saves AED bank details for the EUR company through the settings editor path. */
const saveAedBank = (env: Env) =>
  env.f.repository.updateIssuerDocumentSettings(env.owner, {
    legalEntityId: env.entity.id, currency: 'AED', expectedVersion: 0,
    bankSwiftNumber: 'EBILAEAD', bankAccountNumber: 'AE070331234567890123456', bankName: 'Emirates test bank',
    beneficiary: 'FX issuer',
  });

const issueAed = (env: Env, key: string) => {
  saveAedBank(env);
  const preview = quickInvoicePreview(env.context(), { ...env.input, fx: pegFx() });
  const issued = quickInvoiceIssue(env.context(), {
    ...env.input, fx: pegFx(), expectedTotalMinor: preview.totalMinor, requestKey: key, locale: 'en', lineGrouping: 'hour_type',
  });
  if (!issued.ok) throw new Error(`issue failed: ${JSON.stringify(issued)}`);
  return (issued as unknown as { invoiceId: string }).invoiceId;
};

describe('1. AED bank details and payments', () => {
  it('accepts AED in the payment and issuer-settings inputs', () => {
    expect(paymentInputSchema.safeParse({
      invoiceId: '00000000-0000-4000-8000-000000000001', amountMinor: '1000', currency: 'AED',
      receivedAt: new Date().toISOString(), reference: 'Wire', idempotencyKey: 'aed-payment-1',
    }).success).toBe(true);
    expect(issuerDocumentSettingsInputSchema.safeParse({ legalEntityId: 'abc', currency: 'AED', expectedVersion: 0 }).success).toBe(true);
  });

  it('lets the owner save AED bank details for the EUR company (finance cannot), then issue in AED and record an AED payment', () => {
    const env = setup();
    // Finance may not set bank details, and not for another currency either.
    expect(() =>
      env.f.repository.updateIssuerDocumentSettings(env.finance, {
        legalEntityId: env.entity.id, currency: 'AED', expectedVersion: 0, bankAccountNumber: 'AE070331234567890123456',
      }),
    ).toThrow(/Only the owner/u);
    const saved = saveAedBank(env);
    expect(saved).toMatchObject({ success: true, settings: { currency: 'AED', version: 1, bankName: 'Emirates test bank' } });
    // Company contact fields are not stored on another-currency row (they come from the EUR row).
    env.f.repository.updateIssuerDocumentSettings(env.owner, {
      legalEntityId: env.entity.id, currency: 'AED', expectedVersion: 1, companyPhone: '+971 1', bankName: 'Emirates NBD test',
    });
    const entity = (env.f.repository.listLegalEntities(env.owner) as Array<Record<string, unknown>>).find((row) => row.id === env.entity.id)!;
    expect(entity.other_currency_settings).toEqual([
      expect.objectContaining({ currency: 'AED', version: 2, bankName: 'Emirates NBD test', bankAccountNumber: 'AE070331234567890123456', companyPhone: '' }),
    ]);
    // The EUR row is untouched.
    expect((entity.document_settings as Record<string, unknown>).currency).toBe('EUR');
    const audit = env.f.sqlite
      .prepare("SELECT entity_id FROM audit_event WHERE action='issuer_document_settings.update' ORDER BY rowid")
      .all() as Array<{ entity_id: string }>;
    expect(audit.map((row) => row.entity_id)).toContain(`${env.entity.id}:AED`);

    const preview = quickInvoicePreview(env.context(), { ...env.input, fx: pegFx() });
    expect(preview.fx).toMatchObject({ bank: { ok: true, source: 'own' }, blockers: [] });
    const issued = quickInvoiceIssue(env.context(), {
      ...env.input, fx: pegFx(), expectedTotalMinor: preview.totalMinor, requestKey: 'aed-issue', locale: 'en', lineGrouping: 'hour_type',
    });
    expect(issued.ok).toBe(true);
    const id = (issued as unknown as { invoiceId: string }).invoiceId;
    const row = invoiceRow(env, id);
    expect(row).toMatchObject({ currency: 'AED', state: 'issued' });
    expect(JSON.parse(row.snapshot_json).termsAndInstructions).toMatchObject({ bankName: 'Emirates NBD test' });
    const payment = paymentInputSchema.parse({
      invoiceId: id, amountMinor: '50000', currency: 'AED', receivedAt: new Date().toISOString(), reference: 'Wire AED',
      idempotencyKey: 'aed-payment-ok',
    });
    expect(env.f.v3.recordPayment(env.finance, payment)).toMatchObject({ created: true });
    expect(() =>
      env.f.v3.recordPayment(env.finance, { ...payment, currency: 'EUR', idempotencyKey: 'eur-payment-no' }),
    ).toThrow();
  });
});

describe('2. draft-page rates and a currency change', () => {
  it('stores the currency of a draft-page rate and drops it (keeping hours) when the invoice moves to AED', () => {
    const env = setup();
    const created = quickInvoiceCreate(env.context(), {
      ...env.input, expectedTotalMinor: env.base.totalMinor, requestKey: 'eur-draft', lineGrouping: 'worker',
    });
    if (!created.ok) throw new Error(created.reason);
    const draft = invoiceRow(env, created.invoiceId);
    const line = env.f.sqlite
      .prepare("SELECT id FROM invoice_line WHERE invoice_id=? AND source_type='time' ORDER BY rowid LIMIT 1")
      .get(created.invoiceId) as { id: string };
    // EUR 50.00/h typed on the draft page.
    env.f.repository.editDraftInvoiceLine(env.owner, created.invoiceId, { expectedVersion: draft.version, lineId: line.id, rateMinor: '5000' });
    const edited = JSON.parse(invoiceRow(env, created.invoiceId).snapshot_json).linePricing as Record<string, Record<string, string>>;
    expect(Object.values(edited)).toEqual([{ rateMinor: '5000', currency: 'EUR' }]);
    const eurAgain = quickInvoicePreview(env.context(), env.input);
    expect(eurAgain.warnings.some((warning) => warning.code === 'line_rate_currency_changed')).toBe(false);

    // Converted to AED: the EUR 50.00 is NOT read as AED 50.00; the line is converted instead.
    const preview = quickInvoicePreview(env.context(), { ...env.input, fx: pegFx() });
    expect(preview.currency).toBe('AED');
    const dropped = preview.warnings.find((warning) => warning.code === 'line_rate_currency_changed');
    expect(dropped).toMatchObject({ severity: 'info', count: 1 });
    expect(quickInvoiceWarningText('en', { code: 'line_rate_currency_changed', count: 1, minutes: 0 })).toMatch(/another currency/u);
    expect(quickInvoiceWarningText('es', { code: 'line_rate_currency_changed', count: 2, minutes: 0 })).toMatch(/otra moneda/u);
    expect(quickInvoiceWarningText('pt', { code: 'line_rate_currency_changed', count: 1, minutes: 0 })).toMatch(/outra moeda/u);
    // EUR 45.00 -> AED 179.56 on both lines (8 h + 2.5 h): AED 1,885.38.
    expect(preview.subtotalMinor).toBe('188538');

    const converted = quickInvoiceCreate(env.context(), {
      ...env.input, fx: pegFx(), expectedTotalMinor: preview.totalMinor, requestKey: 'aed-draft', lineGrouping: 'worker',
    });
    if (!converted.ok) throw new Error(converted.reason);
    const after = JSON.parse(invoiceRow(env, converted.invoiceId).snapshot_json);
    expect(after.linePricing ?? {}).toEqual({});
    expect(invoiceRow(env, converted.invoiceId)).toMatchObject({ currency: 'AED', subtotal: '188538' });
  });

  it('keeps a draft-page quantity across the change and applies an AED rate typed on the AED draft', () => {
    const env = setup();
    const preview = quickInvoicePreview(env.context(), { ...env.input, fx: pegFx() });
    const created = quickInvoiceCreate(env.context(), {
      ...env.input, fx: pegFx(), expectedTotalMinor: preview.totalMinor, requestKey: 'aed-draft-2', lineGrouping: 'worker',
    });
    if (!created.ok) throw new Error(created.reason);
    const line = env.f.sqlite
      .prepare("SELECT id FROM invoice_line WHERE invoice_id=? AND source_type='time' ORDER BY rowid LIMIT 1")
      .get(created.invoiceId) as { id: string };
    env.f.repository.editDraftInvoiceLine(env.owner, created.invoiceId, {
      expectedVersion: invoiceRow(env, created.invoiceId).version, lineId: line.id, rateMinor: '18000', quantity: '9',
    });
    const pricing = Object.values(JSON.parse(invoiceRow(env, created.invoiceId).snapshot_json).linePricing as Record<string, unknown>);
    expect(pricing).toEqual([{ rateMinor: '18000', quantity: '9', currency: 'AED' }]);
    // A rebuild in AED keeps the AED rate.
    const rebuilt = env.f.repository.refreshInvoiceDraft(env.owner, created.invoiceId, invoiceRow(env, created.invoiceId).version);
    expect(Object.values(JSON.parse(invoiceRow(env, rebuilt.id).snapshot_json).linePricing as Record<string, unknown>)).toEqual([
      { rateMinor: '18000', quantity: '9', currency: 'AED' },
    ]);
    // Back to EUR: the AED rate is dropped, the 9 h stay.
    const eur = quickInvoicePreview(env.context(), { ...env.input, fx: null });
    expect(eur.currency).toBe('EUR');
    expect(eur.warnings.find((warning) => warning.code === 'line_rate_currency_changed')).toMatchObject({ count: 1 });
    const back = quickInvoiceCreate(env.context(), {
      ...env.input, fx: null, expectedTotalMinor: eur.totalMinor, requestKey: 'eur-back', lineGrouping: 'worker',
    });
    if (!back.ok) throw new Error(back.reason);
    expect(Object.values(JSON.parse(invoiceRow(env, back.invoiceId).snapshot_json).linePricing as Record<string, unknown>)).toEqual([
      { quantity: '9' },
    ]);
    // 9 h + 2.5 h at EUR 45.00.
    expect(invoiceRow(env, back.invoiceId)).toMatchObject({ currency: 'EUR', subtotal: '51750' });
  });
});

describe('3. accounting pack: collections of an fx invoice', () => {
  it('splits payments in proportion so they add up to the functional total exactly', () => {
    const whole = { documentMinor: 3476282n, functionalMinor: 871200n };
    expect(proportionalFunctionalShares([3476282n], whole)).toEqual([871200n]);
    const split = proportionalFunctionalShares([1000000n, 1000000n, 1476282n], whole);
    expect(split.reduce((sum, value) => sum + value, 0n)).toBe(871200n);
    // A reversal books back what its payment counted.
    const reversed = proportionalFunctionalShares([1000000n, -1000000n], whole);
    expect(reversed[0]).toBe(reversed[1]);
  });

  const pack = (env: Env) =>
    env.f.v3.createAccountingPack(env.finance, ...packPeriod(env)) as unknown as {
      snapshot: { totalsByCurrency: Array<Record<string, unknown>>; invoiceRegister: Array<Record<string, unknown>> };
      reconciliation: Record<string, unknown> & { reasons?: string[] };
    };

  for (const [name, parts] of [
    ['one full payment', [1]],
    ['three split payments', [3]],
  ] as const)
    it(`160 h at EUR 45.00 in AED (3.9902), ${name}: nothing left to collect`, () => {
      const env = setup(AUGUST_MON_THU.map((date) => [date, 600] as const));
      const id = issueAed(env, `fx-pack-${parts[0]}`);
      const row = invoiceRow(env, id);
      const snapshot = JSON.parse(row.snapshot_json);
      // EUR 7,200.00 + EUR 1,512.00 tax (21 % of the EUR net; not the AED tax read back, EUR 1,512.01).
      expect(snapshot.fx).toMatchObject({ functionalSubtotalMinor: '720000', functionalTotalMinor: '871200' });
      const functionalTotal = String(snapshot.fx.functionalTotalMinor);
      expect(row.subtotal).toBe('2872960');
      const total = BigInt(row.total);
      const amounts = parts[0] === 1 ? [total] : [1000000n, 1000000n, total - 2000000n];
      amounts.forEach((amount, index) =>
        env.f.v3.recordPayment(env.finance, {
          invoiceId: id, amountMinor: amount, currency: 'AED', reference: `Wire ${index + 1}`,
          receivedAt: new Date().toISOString(), idempotencyKey: `fx-pack-pay-${parts[0]}-${index}`,
        }),
      );
      const built = pack(env);
      expect(built.snapshot.totalsByCurrency).toEqual([
        expect.objectContaining({ currency: 'EUR', collectedMinor: functionalTotal, outstandingMinor: '0' }),
      ]);
      expect(built.snapshot.invoiceRegister.find((invoice) => invoice.invoiceId === id)).toMatchObject({
        currency: 'EUR', grossMinor: functionalTotal,
      });
      expect(JSON.stringify(built.reconciliation)).not.toContain('negative_outstanding_balance');
      expect(built.reconciliation).toMatchObject({ reconciles: true });
      // Project economics count the same EUR amount collected.
      const finance = env.f.v3.projectFinance(env.finance, env.f.project.id) as unknown as Record<string, string>;
      expect(finance).toMatchObject({ paidMinor: functionalTotal, receivableMinor: '0' });
    });
});

describe('4. back to the project currency clears a saved draft', () => {
  it('fx: null clears the recorded rate of a saved draft and audits fx_clear', () => {
    const env = setup();
    const preview = quickInvoicePreview(env.context(), { ...env.input, fx: pegFx() });
    const created = quickInvoiceCreate(env.context(), {
      ...env.input, fx: pegFx(), expectedTotalMinor: preview.totalMinor, requestKey: 'fx-saved', lineGrouping: 'hour_type',
    });
    if (!created.ok) throw new Error(created.reason);
    const eur = quickInvoicePreview(env.context(), { ...env.input, fx: null });
    expect(eur.currency).toBe('EUR');
    const cleared = quickInvoiceCreate(env.context(), {
      ...env.input, fx: null, expectedTotalMinor: eur.totalMinor, requestKey: 'fx-cleared', lineGrouping: 'hour_type',
    });
    if (!cleared.ok) throw new Error(cleared.reason);
    const row = invoiceRow(env, cleared.invoiceId);
    expect(row).toMatchObject({ currency: 'EUR', subtotal: '47250' });
    expect(JSON.parse(row.snapshot_json).fx).toBeUndefined();
    expect(
      env.f.sqlite
        .prepare("SELECT COUNT(*) n FROM audit_event WHERE action='invoice.draft_details_update' AND json_extract(details_json,'$.field')='fx_clear'")
        .get(),
    ).toEqual({ n: 1 });
  });
});

describe('6. the "Change rate" preview equals the server', () => {
  it('prices unit-price lines from their quantity, like the server', () => {
    const env = setup();
    const preview = quickInvoicePreview(env.context(), { ...env.input, fx: pegFx() });
    const applied = preview.fx as unknown as FxApplied;
    expect(applied.lines!.every((line) => line.method === 'unit_price' && line.quantityNumerator! > 0)).toBe(true);
    const rows = rowsFromApplied(applied);
    expect(rows.every((row) => row.hourly && row.priced)).toBe(true);
    // At the same rate the preview reproduces every server line exactly (8 h: AED 1,436.48, not
    // the amount converted directly, AED 1,436.47).
    const again = previewFxRows(rows, 'EUR', 'AED', '3.9902');
    expect(again.map((row) => row.toAmountMinor)).toEqual(applied.lines!.map((line) => line.toSubtotalMinor));
    expect(again[0]!.toAmountMinor).toBe('143648');
  });
});

describe('follow-up 1. a rate typed on a row: the preview and Apply agree', () => {
  it('converts the typed EUR rate at the chosen rate, and the server bills exactly the previewed amount', () => {
    const env = setup();
    const row = env.base.hourTypeRows![0]!;
    const edit = { key: row.editKey!, layout: 'hour_type' as const, sourceIds: row.sourceIds!, rateMinor: '5000' };
    const eur = quickInvoicePreview(env.context(), { ...env.input, overrides: { lines: [edit] } });
    const shown = eur.hourTypeRows![0]!;
    expect(shown).toMatchObject({ rate: '5000', amount: '52500' });
    // What the composer feeds the "What changes" preview (fxRows) for that row.
    const [previewed] = previewFxRows(
      [{ id: 'h', name: 'Regular', hourly: true, minutes: Math.round(shown.quantity * 60), unitMinor: shown.rate, amountMinor: shown.amount }],
      'EUR', 'AED', '4.1',
    );
    const fx = { currency: 'AED', rate: '4.1', source: 'manual' as const, rateDate: null };
    const applied = convertLineEditRates([edit], { functional: 'EUR', appliedRate: null, target: fx });
    const after = quickInvoicePreview(env.context(), {
      ...env.input, fx, overrides: { lines: applied.lines }, lineEditCurrencies: applied.lines.map((line) => line.currency ?? null),
    });
    expect(after.warnings.some((warning) => warning.code === 'line_rate_currency_changed')).toBe(false);
    expect(after.hourTypeRows![0]).toMatchObject({ rate: previewed!.toUnitMinor, amount: previewed!.toAmountMinor });
    expect(after.hourTypeRows![0]).toMatchObject({ rate: '20500', amount: '215250' });
  });
});

describe('7. the rate date of a USD-pegged proposal', () => {
  it('uses the screen date within one day of the server date', () => {
    expect(invoiceFxProposalDate('2026-12-08', '2026-12-09')).toBe('2026-12-08');
    expect(invoiceFxProposalDate('2026-12-10', '2026-12-09')).toBe('2026-12-10');
    expect(invoiceFxProposalDate('2026-12-05', '2026-12-09')).toBe('2026-12-09');
    expect(invoiceFxProposalDate(undefined, '2026-12-09')).toBe('2026-12-09');
    expect(invoiceFxProposalDate('junk', '2026-12-09')).toBe('2026-12-09');
  });

  it('accepts USD -> AED at the peg whatever the day the screen asked for (US evening)', () => {
    const env = setup();
    const serverToday = '2026-12-09';
    const screenDay = '2026-12-08';
    const resolved = resolveInvoiceFx(
      env.f.sqlite,
      { currency: 'AED', rate: '3.6725', source: 'ECB_USD_PEG', rateDate: screenDay, invoiceDate: screenDay },
      { functionalCurrency: 'USD', invoiceDate: invoiceFxProposalDate(screenDay, serverToday), today: serverToday, actorUserId: null, at: `${serverToday}T02:00:00.000Z` },
    );
    expect(resolved).toMatchObject({ rate: '3.6725', rateSource: 'ECB_USD_PEG', rateDate: screenDay });
    // Even with the server's own date, the peg-only rate is not refused for its date.
    expect(
      resolveInvoiceFx(
        env.f.sqlite,
        { currency: 'AED', rate: '3.6725', source: 'ECB_USD_PEG', rateDate: screenDay },
        { functionalCurrency: 'USD', invoiceDate: serverToday, today: serverToday, actorUserId: null, at: `${serverToday}T02:00:00.000Z` },
      ),
    ).toMatchObject({ rate: '3.6725' });
  });
});
