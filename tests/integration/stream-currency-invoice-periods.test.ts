import { afterEach, describe, expect, it } from 'vitest';
import { ExpenseInvoiceSettingsRepository, currentCurrencyConversion, recordCurrencyConversion } from '@ja/database';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { quickInvoiceCreate, quickInvoicePreview, quickInvoiceProjects } from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import { quickInvoiceSetExpenseTreatment } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';
import { changeStreamCurrency, streamCurrencyCheck } from '../../apps/portal/src/lib/server/billing-stream-currency.ts';

/**
 * Owner currency change after invoicing (bug 2026-12-09, demo C-0003-P-003): the project issued
 * an hours + expenses pair in the old currency, then the owner switched it. The confirmation
 * promised "what is already invoiced stays in the old currency, and the project invoices in the
 * new one from <start>"; days before <start> are closed. New invoice must agree everywhere:
 * every invoice it builds uses the stream covering its dates in the project currency, and
 * receipts are converted to that same currency. (Mirrored here as EUR -> USD: the B5 fixture
 * is an EUR project; the rule is the same both ways.)
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

function setup() {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'currency-periods');
  const worker = stepUpB5Principal(f.sqlite, f.worker, 'currency-periods');
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'currency-periods');
  f.v3.createClientLaborRate(finance, {
    projectId: f.project.id, workerId: f.worker.userId, currency: 'EUR', hourlyRateMinor: 10000n,
    overtimeMethod: 'NONE', effectiveFrom: '2026-08-01',
  });
  const issuer = (code: string, currency: string) => {
    const entity = f.repository.createLegalEntity(owner, {
      code, legalName: `Issuer ${code}`, currency, billingAddress: 'Madrid test address', companyIdentifiers: code,
    });
    const revision = f.v3.createCanonicalLegalEntityRevision(finance, {
      legacyLegalEntityId: entity.id, effectiveFrom: '2026-01-01', legalName: `Issuer ${code}`, taxIdentifier: code,
      addressLine1: 'Madrid test address', locality: 'Madrid', postalCode: '28001', countryCode: 'ES',
      baseCurrency: currency, timezone: 'Europe/Madrid', reason: 'Currency periods fixture', idempotencyKey: `cp-${code}`,
    });
    f.repository.createInvoiceNumberPolicy(owner, {
      legalEntityId: entity.id, prefix: code, digits: 6, effectiveFrom: '2026-01-01',
      accountantApprovedAt: '2026-01-01T00:00:00Z',
    });
    return { entity, revision };
  };
  const eur = issuer('CPEUR', 'EUR');
  const usd = issuer('CPUSD', 'USD');
  f.v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: f.project.id, legalEntityRevisionId: eur.revision.revisionId, effectiveFrom: '2026-01-01',
    reason: 'Currency periods fixture', idempotencyKey: 'cp-assignment',
  });
  const labor = f.repository.createBillingRule(finance, {
    projectId: f.project.id, legalEntityId: eur.entity.id, streamType: 'labor', cadenceType: 'monthly',
    currency: 'EUR', effectiveFrom: '2026-08-01', paymentTermsDays: 30,
  });
  const settings = new ExpenseInvoiceSettingsRepository(f.sqlite, f.repository);
  settings.setProjectMode(owner, { projectId: f.project.id, mode: 'separate' });
  const time = (date: string, minutes: number) => {
    const row = f.repository.createTimeEntry(worker, {
      projectId: f.project.id, workDate: date, category: 'regular', minutes, summary: 'Currency periods labor',
    });
    f.repository.submitTime(worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(finance, row.id, true);
    return row.id;
  };
  const version = (id: string) =>
    (f.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(id) as { version: number }).version;
  const context = (principal: typeof finance) =>
    ({ sqlite: f.sqlite, repository: f.repository, v3: f.v3, principal }) as unknown as Parameters<
      typeof quickInvoicePreview
    >[0];
  const expense = (date: string, amountMinor: bigint, currency = 'EUR') => {
    const row = f.repository.createExpense(worker, {
      projectId: f.project.id, spentOn: date, vendor: 'Hotel', category: 'hotel', description: 'Worker paid stay',
      currency, amountMinor, whoPaid: 'worker', receiptRequired: false,
    } as never);
    f.repository.submitExpense(worker, row.id, version(row.id));
    quickInvoiceSetExpenseTreatment(context(owner), {
      projectId: f.project.id, source: { type: 'expense', id: row.id, version: version(row.id) },
      treatment: 'reimbursable', markupBps: 0, requestKey: `cp-classify-${row.id}`,
    });
    f.repository.operationalApproveExpense(f.manager, row.id, 'approved');
    f.repository.financeApproveExpense(finance, row.id);
    return row.id;
  };
  return { f, finance, owner, worker, eur, usd, labor, time, expense, context, settings, version };
}

describe('owner switches EUR to USD after an issued hours + expenses pair', () => {
  function switched() {
    const env = setup();
    const { f, owner, context } = env;
    const ctx = context(owner);
    env.time('2026-08-03', 480);
    env.expense('2026-08-04', 12000n);
    const august = { projectId: f.project.id, periodStart: '2026-08-01', periodEnd: '2026-08-31', expenseInvoice: 'setting' as const };
    const pre = quickInvoicePreview(ctx, august);
    expect(pre.companion?.state).toBe('ready');
    const created = quickInvoiceCreate(ctx, {
      ...august, expectedTotalMinor: pre.totalMinor, expectedCompanionTotalMinor: pre.companion!.totalMinor, requestKey: 'cp-pair',
    });
    if (!created.ok) throw new Error(created.reason);
    expect(created.invoiceIds).toHaveLength(2);
    for (const id of created.invoiceIds!) {
      f.repository.approveInvoiceDraft(env.finance, id);
      f.repository.issueInvoice(env.finance, id, 'en');
    }
    // Unbilled work before and after the day the new currency will start.
    const lateHours = env.time('2026-08-20', 120);
    const lateReceipt = env.expense('2026-08-21', 3000n);
    const septHours = env.time('2026-09-03', 240);
    const septReceipt = env.expense('2026-09-04', 5000n);
    const check = streamCurrencyCheck(ctx as never, { projectId: f.project.id, currency: 'USD' });
    // What the owner is told before confirming.
    expect(check.consequences).toMatchObject({
      issuedInvoices: 2, appliesFrom: '2026-09-01', strandedHours: 1, strandedReceipts: 1, unbilledReceipts: 2,
    });
    const issuedBefore = f.sqlite
      .prepare('SELECT id,currency,total_minor,snapshot_json FROM invoice WHERE project_id=? ORDER BY id')
      .all(f.project.id);
    const saved = changeStreamCurrency(ctx as never, {
      projectId: f.project.id, currency: 'USD', expectedProjectVersion: check.projectVersion,
      legalEntityId: env.usd.entity.id, taxProfileId: null, confirmed: true,
    });
    expect(saved).toMatchObject({ currency: 'USD', previousCurrency: 'EUR', appliesFrom: '2026-09-01' });
    f.v3.createClientLaborRate(env.finance, {
      projectId: f.project.id, workerId: f.worker.userId, currency: 'USD', hourlyRateMinor: 11000n,
      overtimeMethod: 'NONE', effectiveFrom: '2026-09-01',
    });
    const streams = f.sqlite
      .prepare('SELECT id,stream_type,currency,effective_from,effective_to FROM billing_rule WHERE project_id=? AND enabled=1 ORDER BY effective_from,stream_type')
      .all(f.project.id) as Array<{ id: string; stream_type: string; currency: string; effective_from: string; effective_to: string | null }>;
    expect(streams.map((row) => [row.stream_type, row.currency, row.effective_from, row.effective_to])).toEqual([
      ['expense', 'EUR', '2026-08-01', '2026-08-31'],
      ['labor', 'EUR', '2026-08-01', '2026-08-31'],
      ['expense', 'USD', '2026-09-01', null],
      ['labor', 'USD', '2026-09-01', null],
    ]);
    const oldExpense = streams.find((row) => row.stream_type === 'expense' && row.currency === 'EUR')!.id;
    const newExpense = streams.find((row) => row.stream_type === 'expense' && row.currency === 'USD')!.id;
    return { ...env, ctx, issuedBefore, lateHours, lateReceipt, septHours, septReceipt, oldExpense, newExpense };
  }
  const closedWarning = (preview: ReturnType<typeof quickInvoicePreview>) =>
    preview.warnings.find((warning) => warning.code === 'currency_closed_days');

  it('prices the hours and the expenses invoice of the new period in USD, receipts converted to USD', () => {
    const env = switched();
    const { f, ctx } = env;
    const september = { projectId: f.project.id, periodStart: '2026-09-01', periodEnd: '2026-09-30', expenseInvoice: 'setting' as const };
    const first = quickInvoicePreview(ctx, september);
    expect(first).toMatchObject({ state: 'ready', currency: 'USD', periodStart: '2026-09-01', totalMinor: '44000' });
    expect(first.stream).toMatchObject({ streamType: 'labor', currency: 'USD' });
    expect(first.fx).toBeUndefined();
    // The EUR receipt of September needs a conversion to USD: the currency of the expense
    // invoice, which is also the FX panel's own currency (no "stays in EUR").
    expect(first.companion).toMatchObject({ currency: 'USD', billingRuleId: env.newExpense });
    // The August receipt is listed only because it is on the issued EUR invoice.
    expect(first.expenseRows.map((row) => [row.date, row.currency, row.foreign]).sort()).toEqual([
      ['2026-08-04', 'EUR', true],
      ['2026-09-04', 'EUR', true],
    ]);
    expect(first.expenseRows.find((row) => row.date === '2026-08-04')?.containingInvoice).not.toBeNull();
    expect(first.expenseRows.some((row) => row.ref.id === env.lateReceipt)).toBe(false);
    expect(closedWarning(first)).toBeUndefined();

    quickInvoiceSetExpenseTreatment(ctx, {
      projectId: f.project.id, source: { type: 'expense', id: env.septReceipt, version: env.version(env.septReceipt) },
      treatment: 'reimbursable', markupBps: 0, requestKey: 'cp-convert-sept', conversion: { rate: '1.1' },
    });
    expect(currentCurrencyConversion(f.sqlite, 'expense', env.septReceipt, 'USD')).toMatchObject({ targetAmountMinor: '5500' });
    const converted = quickInvoicePreview(ctx, september);
    expect(converted.companion).toMatchObject({ state: 'ready', currency: 'USD', totalMinor: '5500' });
    expect(converted.expenseRows.find((row) => row.ref.id === env.septReceipt)?.conversion).toMatchObject({ amountMinor: '5500' });
    // The expenses invoice on its own ("Review the expenses invoice"): same currency, same amount.
    const expenses = quickInvoicePreview(ctx, { projectId: f.project.id, periodStart: '2026-09-01', periodEnd: '2026-09-30', billingRuleId: env.newExpense });
    expect(expenses).toMatchObject({ state: 'ready', currency: 'USD', totalMinor: '5500' });
    expect(expenses.stream).toMatchObject({ streamType: 'expense', currency: 'USD' });
    expect(expenses.fx).toBeUndefined();
    expect(expenses.warnings.map((warning) => warning.code)).not.toContain('canonical_legal_entity_revision_required');

    // Creating the pair keeps both in USD; the issued EUR invoices are untouched.
    const created = quickInvoiceCreate(ctx, {
      ...september, expectedTotalMinor: converted.totalMinor, expectedCompanionTotalMinor: converted.companion!.totalMinor,
      requestKey: 'cp-pair-usd',
    });
    if (!created.ok) throw new Error(created.reason);
    const drafts = f.sqlite
      .prepare("SELECT stream_type,currency,period_start,CAST(total_minor AS TEXT) total FROM invoice WHERE project_id=? AND state='draft' ORDER BY stream_type")
      .all(f.project.id);
    expect(drafts).toEqual([
      { stream_type: 'expense', currency: 'USD', period_start: '2026-09-01', total: '5500' },
      { stream_type: 'labor', currency: 'USD', period_start: '2026-09-01', total: '44000' },
    ]);
    expect(
      f.sqlite.prepare("SELECT id,currency,total_minor,snapshot_json FROM invoice WHERE project_id=? AND state<>'draft' ORDER BY id").all(f.project.id),
    ).toEqual(env.issuedBefore);
  });

  it('keeps the days before the switch closed, as the confirmation said, and says why', () => {
    const env = switched();
    const { f, ctx } = env;
    // August: every stream that could still invoice is in USD from September; nothing to do
    // here, no EUR expense invoice, no receipt asking for a USD conversion.
    const august = quickInvoicePreview(ctx, { projectId: f.project.id, periodStart: '2026-08-01', periodEnd: '2026-08-31', expenseInvoice: 'setting' });
    expect(august.state).toBe('empty');
    expect(august.currency).toBe('USD');
    expect(august.stream?.currency).toBe('USD');
    expect(august.groups).toEqual([]);
    expect((august.suggestedPeriod?.start ?? '') >= '2026-09-01').toBe(true);
    expect(august.expenseRows.some((row) => row.ref.id === env.lateReceipt)).toBe(false);
    expect(closedWarning(august)).toMatchObject({
      severity: 'info', count: 2, params: { day: '2026-09-01', currency: 'EUR', projectCurrency: 'USD' },
    });
    expect(august.attention).toContainEqual(expect.objectContaining({
      kind: 'other', code: 'currency_closed_days', blocks: 'none', params: { day: '2026-09-01', currency: 'EUR', projectCurrency: 'USD' },
    }));
    // The old EUR expense stream cannot make a new invoice (for August or for later dates).
    for (const period of [['2026-08-01', '2026-08-31'], ['2026-09-01', '2026-09-30']] as const)
      expect(() => quickInvoicePreview(ctx, { projectId: f.project.id, periodStart: period[0], periodEnd: period[1], billingRuleId: env.oldExpense }))
        .toThrow(/invoices in USD from 2026-09-01.*stay in EUR/u);
    // Dates across the switch start on the first USD day; the late August receipt is never
    // picked, even when asked for explicitly.
    quickInvoiceSetExpenseTreatment(ctx, {
      projectId: f.project.id, source: { type: 'expense', id: env.septReceipt, version: env.version(env.septReceipt) },
      treatment: 'reimbursable', markupBps: 0, requestKey: 'cp-convert-sept-2', conversion: { rate: '1.1' },
    });
    const across = quickInvoicePreview(ctx, {
      projectId: f.project.id, periodStart: '2026-08-15', periodEnd: '2026-09-30', customDates: true,
      expenseInvoice: 'setting', includedExpenseIds: [env.lateReceipt],
    });
    expect(across).toMatchObject({ state: 'ready', currency: 'USD', periodStart: '2026-09-01', totalMinor: '44000' });
    expect(across.companion).toMatchObject({ state: 'ready', currency: 'USD', totalMinor: '5500', periodStart: '2026-09-01' });
    expect(closedWarning(across)).toMatchObject({ count: 2 });
    const expenseOnly = quickInvoicePreview(ctx, {
      projectId: f.project.id, periodStart: '2026-08-01', periodEnd: '2026-09-30', billingRuleId: env.newExpense,
      includedExpenseIds: [env.lateReceipt],
    });
    expect(expenseOnly).toMatchObject({ state: 'ready', currency: 'USD', periodStart: '2026-09-01', totalMinor: '5500' });
    // Money > Currency conversions refuses a USD conversion for the closed receipt (it would be
    // billed at the wrong amount), and New invoice's project list starts after the switch.
    expect(() =>
      recordCurrencyConversion(f.sqlite, env.finance, {
        sourceKind: 'expense', sourceId: env.lateReceipt, targetCurrency: 'USD', rate: '1.1', rateSource: 'manual',
        idempotencyKey: 'cp-late-money', expectedCurrentId: null,
      }),
    ).toThrow(/dated before 2026-09-01/u);
    const listed = quickInvoiceProjects(ctx).find((project) => project.id === f.project.id)!;
    expect(listed.currency).toBe('USD');
    expect(listed.streams.map((stream) => stream.currency)).toEqual(['USD', 'USD']);
    expect(listed.unbilledFrom).toBe('2026-09-03');
    expect(listed.openFrom).toBe('2026-09-03');
    // The same rule outside New invoice: Billing > Create draft (and automatic drafts, same
    // engine path) refuse the closed days on the old stream and on the new one.
    const oldLabor = f.sqlite
      .prepare("SELECT id FROM billing_rule WHERE project_id=? AND stream_type='labor' AND currency='EUR'")
      .get(f.project.id) as { id: string };
    const newLabor = f.sqlite
      .prepare("SELECT id FROM billing_rule WHERE project_id=? AND stream_type='labor' AND currency='USD'")
      .get(f.project.id) as { id: string };
    expect(() => f.repository.createInvoiceDraft(env.finance, oldLabor.id, '2026-08-20', '2026-08-31'))
      .toThrow(/invoices in USD from 2026-09-01\. Days before that stay in EUR and cannot be invoiced any more/u);
    expect(() => f.repository.createInvoiceDraft(env.finance, newLabor.id, '2026-08-15', '2026-09-30'))
      .toThrow(/Start this invoice on 2026-09-01 or later/u);
    expect(f.repository.billingReadiness(env.finance, oldLabor.id, '2026-08-20', '2026-08-31', true).reasons)
      .toContainEqual({ code: 'billing_period_currency_closed' });
    // The issued August period keeps its own status (no new reason on it).
    expect(f.repository.billingReadiness(env.finance, oldLabor.id, '2026-08-01', '2026-08-31').reasons)
      .not.toContainEqual({ code: 'billing_period_currency_closed' });
    expect(f.repository.billingReadiness(env.finance, newLabor.id, '2026-09-01', '2026-09-30').reasons)
      .not.toContainEqual({ code: 'billing_period_currency_closed' });
    // A client decision for the closed receipt says why in plain words.
    expect(() => quickInvoiceSetExpenseTreatment(ctx, {
      projectId: f.project.id, source: { type: 'expense', id: env.lateReceipt, version: env.version(env.lateReceipt) },
      treatment: 'reimbursable', markupBps: 0, requestKey: 'cp-late-decision', conversion: { rate: '1.1' },
    })).toThrow(/dated before 2026-09-01, when the project started invoicing in USD\. Those days stay in EUR/u);
    // The classification itself (a USD receipt of a closed day: no conversion involved) says the same.
    expect(() => env.expense('2026-08-22', 1500n, 'USD'))
      .toThrow(/dated before 2026-09-01, when the project started invoicing in USD\. Those days stay in EUR and cannot be invoiced any more/u);
    // Nothing was created for the closed days.
    expect(f.sqlite.prepare("SELECT COUNT(*) n FROM invoice WHERE project_id=? AND state='draft'").get(f.project.id)).toEqual({ n: 0 });
    expect(f.sqlite.prepare('SELECT invoice_id FROM time_entry WHERE id=?').get(env.lateHours)).toEqual({ invoice_id: null });
  });
});
