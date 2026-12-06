import { afterEach, describe, expect, it } from 'vitest';
import {
  AccessDeniedError,
  ConflictError,
  ReadinessError,
  ValidationError,
  type InvoiceCompositionSourceRef,
} from '@ja/database';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));
function setup(unit: 'hourly' | 'daily' | 'weekly' = 'hourly', combined = false) {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const f = {
    ...base,
    owner: stepUpB5Principal(base.sqlite, base.owner, 'composition'),
    finance: stepUpB5Principal(base.sqlite, base.finance, 'composition'),
    worker: stepUpB5Principal(base.sqlite, base.worker, 'composition'),
  };
  const rate = f.v3.createClientLaborRate(f.finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: unit === 'hourly' ? 6001n : 0n,
    unitRateMinor: unit === 'hourly' ? undefined : 60001n,
    rateBasis: unit,
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-08-01',
  });
  f.v3.createInternalCostRule(f.finance, {
    workerId: f.worker.userId,
    projectId: f.project.id,
    currency: 'EUR',
    hourlyRateMinor: 1500n,
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-08-01',
  });
  f.v3.createCompensationRule(f.finance, {
    workerId: f.worker.userId,
    projectId: f.project.id,
    currency: 'EUR',
    ruleType: 'Hourly',
    rateMinor: 2000n,
    overtimeMethod: 'NONE',
    travelMethod: 'BASE',
    effectiveFrom: '2026-08-01',
  });
  const entity = f.repository.createLegalEntity(f.owner, {
    code: 'COMP',
    legalName: 'Composition issuer',
    currency: 'EUR',
    billingAddress: 'Test address',
    companyIdentifiers: 'COMPOSITION',
  });
  const rule = f.repository.createBillingRule(f.finance, {
    projectId: f.project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    includeExpenses: combined,
    cadenceType: 'custom',
    currency: 'EUR',
    effectiveFrom: '2026-08-01',
  });
  const scope = {
    projectId: f.project.id,
    billingRuleId: rule.id,
    periodStart: '2026-08-01',
    periodEnd: '2026-08-31',
  };
  const ref = (type: 'time' | 'expense', id: string): InvoiceCompositionSourceRef => ({
    type,
    id,
    version: Number(
      f.sqlite
        .prepare(`SELECT version FROM ${type === 'time' ? 'time_entry' : 'expense'} WHERE id=?`)
        .get(id)!.version,
    ),
  });
  const time = (date = '2026-08-20', minutes = 60, approved = true, billable = true) => {
    const row = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: date,
      category: 'regular',
      minutes,
      summary: `Work ${date} ${minutes}`,
    });
    f.repository.submitTime(f.worker, row.id, row.version);
    if (approved) {
      f.repository.operationalApproveTime(f.manager, row.id, 'approved');
      f.repository.financeApproveTime(f.finance, row.id, billable);
    }
    return ref('time', row.id);
  };
  const minimum = (day='2026-08-20'): InvoiceCompositionSourceRef => {
    const row=f.repository.invoiceCompositionSources(f.finance,scope).sources.find(source=>source.type==='minimum_top_up' && source.date===day)!;
    return {type:row.type,id:row.id,version:row.version};
  };
  return { ...f, entity, rate, rule, scope, ref, time, minimum };
}

describe('explicit canonical invoice composition', () => {
  it('keeps printed dates independent from selected work with a monthly cycle configured', () => {
    const f = setup();
    f.sqlite.prepare("UPDATE billing_rule SET cadence_type='monthly' WHERE id=?").run(f.rule.id);
    const chosen = f.time('2026-08-20');
    const omitted = f.time('2026-08-21');
    const printed = { ...f.scope, periodStart: '2026-09-07', periodEnd: '2026-09-12' };
    const inventory = f.repository.invoiceCompositionSources(f.finance, {
      ...printed, includeAllProjectTime: true, includeAllProjectExpenses: true,
    });
    expect(inventory.sources.map(source => source.id)).toEqual(expect.arrayContaining([chosen.id, omitted.id]));
    const draft = f.repository.createSelectedInvoiceDraft(f.finance, {
      ...printed, sources: [chosen], requestKey: 'monthly-with-independent-dates',
    });
    expect(f.sqlite.prepare('SELECT period_start,period_end,source_selection_json FROM invoice WHERE id=?')
      .get(draft.id)).toEqual({ period_start: printed.periodStart, period_end: printed.periodEnd,
        source_selection_json: JSON.stringify([chosen]) });
  });

  it('links reserved sources to their draft without writes and releases the link when Owner discards it', () => {
    const f = setup();
    const chosen = f.time();
    const other = f.time('2026-08-21');
    const draft = f.repository.createSelectedInvoiceDraft(f.finance, {
      ...f.scope,
      sources: [chosen],
      requestKey: 'linked-draft',
    });
    const stored = f.sqlite.prepare('SELECT * FROM invoice WHERE id=?').get(draft.id)!;
    const auditCount = f.sqlite.prepare('SELECT count(*) count FROM audit_event').get();
    const inventory = f.repository.invoiceCompositionSources(f.finance, f.scope);
    expect(inventory.sources.find((source) => source.id === chosen.id)).toMatchObject({
      billingState: 'draft',
      containingInvoice: {
        id: draft.id,
        state: 'draft',
        number: null,
        version: Number(stored.version),
      },
    });
    expect(
      inventory.sources.find((source) => source.id === other.id)?.containingInvoice,
    ).toBeNull();
    expect(f.sqlite.prepare('SELECT * FROM invoice WHERE id=?').get(draft.id)).toEqual(stored);
    expect(f.sqlite.prepare('SELECT count(*) count FROM audit_event').get()).toEqual(auditCount);
    f.repository.deleteInvoice(f.owner, draft.id, 'Discard selected draft', Number(stored.version));
    expect(
      f.repository
        .invoiceCompositionSources(f.finance, f.scope)
        .sources.find((source) => source.id === chosen.id),
    ).toMatchObject({ containingInvoice: null, billingState: 'unlocked' });
  });

  it.each(['cancelled', 'superseded'])('does not link a source to a %s invoice', (state) => {
    const f = setup();
    const chosen = f.time();
    const draft = f.repository.createSelectedInvoiceDraft(f.finance, {
      ...f.scope,
      sources: [chosen],
      requestKey: `excluded-link-${state}`,
    });
    f.sqlite.prepare('UPDATE invoice SET state=? WHERE id=?').run(state, draft.id);
    expect(
      f.repository
        .invoiceCompositionSources(f.finance, f.scope)
        .sources.find((source) => source.id === chosen.id),
    ).toMatchObject({ containingInvoice: null, billingState: 'unlocked' });
  });

  it('does not expose another project invoice through a mismatched source reservation', () => {
    const f = setup();
    const chosen = f.time();
    const draft = f.repository.createSelectedInvoiceDraft(f.finance, {
      ...f.scope,
      sources: [chosen],
      requestKey: 'cross-project-link',
    });
    const otherProject = f.repository.createProject(f.owner, {
      costCenterCode: 'OTHER-INVOICE-LINK-2',
      clientId: f.client.id,
      name: 'Other project',
      timezone: 'Europe/Madrid',
      currency: 'EUR',
      billingModel: 'tm',
      startDate: '2026-01-01',
    });
    f.sqlite.prepare('UPDATE invoice SET project_id=? WHERE id=?').run(otherProject.id, draft.id);
    expect(
      f.repository
        .invoiceCompositionSources(f.finance, f.scope)
        .sources.find((source) => source.id === chosen.id),
    ).toMatchObject({ containingInvoice: null, billingState: 'unlocked' });
  });

  it('quotes exactly the chosen sources and performs no persistent preview writes', () => {
    const f = setup();
    const first = f.time('2026-08-20', 30);
    f.time('2026-08-21', 45, false);
    f.repository.assignWorker(f.owner, {
      projectId: f.project.id,
      workerId: f.outsider.userId,
      startsOn: '2026-08-01',
    });
    const unrated = f.repository.createTimeEntry(
      f.owner,
      {
        projectId: f.project.id,
        workDate: '2026-08-22',
        category: 'regular',
        minutes: 60,
        summary: 'Unchosen worker without client rate',
      },
      f.outsider.userId,
    );
    f.repository.submitTime(f.owner, unrated.id, unrated.version);
    f.repository.operationalApproveTime(f.manager, unrated.id, 'approved');
    f.repository.financeApproveTime(f.finance, unrated.id, true);
    const before = f.sqlite.prepare('SELECT count(*) count FROM audit_event').get();
    const quote = f.repository.invoiceCompositionPreview(f.finance, {
      ...f.scope,
      sources: [first],
    });
    expect(quote).toMatchObject({ state: 'ready', subtotalMinor: '3001', totalMinor: '3001' });
    expect(quote.lines).toHaveLength(1);
    expect(f.sqlite.prepare('SELECT count(*) count FROM invoice').get()).toEqual({ count: 0 });
    expect(f.sqlite.prepare('SELECT count(*) count FROM invoice_source').get()).toEqual({
      count: 0,
    });
    expect(f.sqlite.prepare('SELECT count(*) count FROM audit_event').get()).toEqual(before);
  });

  it('allows two invoices in the same rule/period, preserves selection and retries stably', () => {
    const f = setup();
    const first = f.time();
    const second = f.time('2026-08-21');
    const input = { ...f.scope, sources: [first], requestKey: 'composition-request-1' };
    const one = f.repository.createSelectedInvoiceDraft(f.finance, input);
    const two = f.repository.createSelectedInvoiceDraft(f.finance, {
      ...input,
      sources: [second],
      requestKey: 'composition-request-2',
    });
    expect(two.id).not.toBe(one.id);
    expect(f.repository.createSelectedInvoiceDraft(f.finance, input)).toMatchObject({
      id: one.id,
      created: false,
    });
    expect(() =>
      f.repository.createSelectedInvoiceDraft(f.finance, { ...input, sources: [second] }),
    ).toThrow(ConflictError);
    expect(() =>
      f.repository.createSelectedInvoiceDraft(f.finance, {
        ...input,
        requestKey: 'composition-request-3',
      }),
    ).toThrow(ReadinessError);
    expect(
      JSON.parse(
        String(
          f.sqlite.prepare('SELECT source_selection_json FROM invoice WHERE id=?').get(one.id)!
            .source_selection_json,
        ),
      ),
    ).toEqual([first]);
    expect(f.sqlite.prepare('SELECT count(*) count FROM invoice').get()).toEqual({ count: 2 });
  });

  it('does not let unrelated pending records block selection or stale its approval', () => {
    const f = setup();
    const chosen = f.time();
    const other = f.time('2026-08-21', 30, false);
    const draft = f.repository.createSelectedInvoiceDraft(f.finance, {
      ...f.scope,
      sources: [chosen],
      requestKey: 'unrelated-selection',
    });
    f.sqlite
      .prepare('UPDATE time_entry SET activity_summary=?,version=version+1 WHERE id=?')
      .run('Unchosen changed', other.id);
    expect(() => f.repository.approveInvoiceDraft(f.finance, draft.id)).not.toThrow();
    expect(f.sqlite.prepare('SELECT state FROM invoice WHERE id=?').get(draft.id)).toEqual({
      state: 'approved',
    });
  });

  it('invalidates selected source or commercial configuration changes', () => {
    const f = setup();
    const chosen = f.time();
    const draft = f.repository.createSelectedInvoiceDraft(f.finance, {
      ...f.scope,
      sources: [chosen],
      requestKey: 'stale-selection',
    });
    expect(() =>
      f.sqlite
        .prepare('UPDATE time_entry SET activity_summary=?,version=version+1 WHERE id=?')
        .run('Chosen changed', chosen.id),
    ).toThrow('immutable');
    f.sqlite
      .prepare('UPDATE client_labor_rate SET hourly_rate_minor=7001,version=version+1 WHERE id=?')
      .run(f.rate.id);
    expect(() => f.repository.approveInvoiceDraft(f.finance, draft.id)).toThrow(ReadinessError);
  });

  it('atomically approves submitted Owner records and rejects a stale batch before any mutation', () => {
    const f = setup();
    const first = f.time('2026-08-20', 60, false);
    const second = f.time('2026-08-21', 60, false);
    const refs = [first, { ...second, version: second.version - 1 }];
    expect(() =>
      f.repository.approveInvoiceCompositionSources(f.owner, {
        projectId: f.project.id,
        sources: refs,
      }),
    ).toThrow(ConflictError);
    expect(
      f.sqlite.prepare('SELECT approval_state FROM time_entry WHERE id=?').get(first.id),
    ).toEqual({ approval_state: 'submitted' });
    expect(
      f.repository.approveInvoiceCompositionSources(f.owner, {
        projectId: f.project.id,
        sources: [first, second],
      }),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: first.id,
          approvalState: 'approved',
          financeAccepted: true,
          version: 4,
        }),
      ]),
    );
  });

  it('retains Owner/Finance lifecycle separation, live authority and submission requirements', () => {
    const f = setup();
    const submitted = f.time('2026-08-20', 60, false);
    const input = { projectId: f.project.id, sources: [submitted] };
    expect(() => f.repository.approveInvoiceCompositionSources(f.manager, input)).toThrow(
      AccessDeniedError,
    );
    // D6 (2026-11-23, replaces the 2026-11-17 rule): the operational approval is the Owner's or
    // the project manager's; Finance only takes the finance step on records they approved.
    const forFinance = f.time('2026-08-22', 30, false);
    expect(() =>
      f.repository.approveInvoiceCompositionSources(f.finance, {
        projectId: f.project.id,
        sources: [forFinance],
      }),
    ).toThrow(AccessDeniedError);
    expect(
      f.sqlite.prepare('SELECT approval_state FROM time_entry WHERE id=?').get(forFinance.id),
    ).toEqual({ approval_state: 'submitted' });
    f.repository.operationalApproveTime(f.manager, forFinance.id, 'approved');
    expect(
      f.repository.approveInvoiceCompositionSources(f.finance, {
        projectId: f.project.id,
        sources: [f.ref('time', forFinance.id)],
      })[0],
    ).toMatchObject({ approvalState: 'approved', financeAccepted: true });
    expect(() => f.repository.invoiceCompositionSources(f.worker, f.scope)).toThrow(
      AccessDeniedError,
    );
    expect(() =>
      f.repository.invoiceCompositionSources({ ...f.worker, role: 'finance_admin' }, f.scope),
    ).toThrow(AccessDeniedError);
    expect(() => f.repository.invoiceCompositionSources(baseOwner(f), f.scope)).toThrow(
      AccessDeniedError,
    );
    f.repository.operationalApproveTime(f.manager, submitted.id, 'approved');
    const accepted = f.repository.approveInvoiceCompositionSources(f.owner, {
      ...input,
      sources: [f.ref('time', submitted.id)],
    });
    expect(accepted[0]).toMatchObject({ financeAccepted: true });
    const draft = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: '2026-08-21',
      category: 'regular',
      minutes: 30,
      summary: 'Unsubmitted',
    });
    // "Approve & include" also submits a worker's draft on their behalf (audited).
    expect(
      f.repository.approveInvoiceCompositionSources(f.owner, {
        ...input,
        sources: [f.ref('time', draft.id)],
      })[0],
    ).toMatchObject({ approvalState: 'approved', financeAccepted: true });
    expect(
      f.sqlite
        .prepare(
          "SELECT COUNT(*) n FROM audit_event WHERE action='time.submit' AND entity_id=? AND actor_id=?",
        )
        .get(draft.id, f.owner.userId),
    ).toEqual({ n: 1 });
  });

  it.each(['daily', 'weekly'] as const)('requires complete %s person groups', (unit) => {
    const f = setup(unit);
    const first = f.time('2026-08-20', 30);
    const second = f.time(unit === 'daily' ? '2026-08-20' : '2026-08-21', 45);
    expect(
      f.repository.invoiceCompositionPreview(f.finance, { ...f.scope, sources: [first] }),
    ).toMatchObject({
      state: 'incomplete',
      reasons: expect.arrayContaining([
        { code: 'complete_client_billing_group_required', sourceId: first.id },
      ]),
    });
    expect(
      f.repository.invoiceCompositionPreview(f.finance, { ...f.scope, sources: [first, second] }),
    ).toMatchObject({ state: 'ready', subtotalMinor: '60001' });
  });

  it('combines selected labor and legacy classified expenses without taking unchosen expenses', () => {
    const f = setup('hourly', true);
    const printedDates = { ...f.scope, periodStart: '2026-09-07', periodEnd: '2026-09-12' };
    const chosen = f.time();
    const createExpense = (amount: bigint, date: string) => {
      const row = f.repository.createExpense(f.worker, {
        projectId: f.project.id,
        spentOn: date,
        vendor: 'Travel vendor',
        category: 'travel',
        description: 'Customer reimbursable transport',
        currency: 'EUR',
        amountMinor: amount,
        whoPaid: 'worker',
        receiptRequired: false,
      });
      f.repository.submitExpense(f.worker, row.id, row.version);
      f.repository.operationalApproveExpense(f.manager, row.id, 'approved');
      // A supported historical classified source, with its original exact money.
      f.sqlite
        .prepare(
          "UPDATE expense SET commercial_classification_state='legacy_classified',client_treatment='reimbursable',billing_treatment='reimbursable_at_cost',finance_approved_by=?,finance_approved_at=? WHERE id=?",
        )
        .run(f.finance.userId, new Date().toISOString(), row.id);
      return f.ref('expense', row.id);
    };
    const expense = createExpense(12345n, '2026-08-20');
    createExpense(900n, '2026-08-21');
    const preview = f.repository.invoiceCompositionPreview(f.finance, {
      ...printedDates,
      sources: [chosen, expense],
    });
    expect(preview).toMatchObject({ state: 'ready', subtotalMinor: '18346' });
    expect(preview.lines).toHaveLength(2);
    const invoice = f.repository.createSelectedInvoiceDraft(f.finance, {
      ...printedDates,
      sources: [chosen, expense],
      requestKey: 'combined-selection',
    });
    expect(
      f.sqlite
        .prepare(
          'SELECT source_type,source_id FROM invoice_source WHERE invoice_id=? ORDER BY source_type',
        )
        .all(invoice.id),
    ).toEqual([
      { source_type: 'expense', source_id: expense.id },
      { source_type: 'time', source_id: chosen.id },
    ]);
  });

  it('allows individual hours, allocates one exact selected top-up, and stales on new group members', () => {
    const f = setup();
    f.sqlite
      .prepare('UPDATE project SET client_daily_minimum_minutes=120 WHERE id=?')
      .run(f.project.id);
    const first = f.time('2026-08-20', 30);
    const second = f.time('2026-08-20', 45);
    expect(
      f.repository.invoiceCompositionPreview(f.finance, { ...f.scope, sources: [first] }),
    ).toMatchObject({state:'ready',subtotalMinor:'3001'});
    const invoice = f.repository.createSelectedInvoiceDraft(f.finance, {
      ...f.scope,
      sources: [first, second, f.minimum()],
      requestKey: 'minimum-selection',
    });
    expect(
      f.sqlite.prepare('SELECT subtotal_minor FROM invoice WHERE id=?').get(invoice.id),
    ).toEqual({ subtotal_minor: 12002 });
    // 2 h minimum at 60.01/h = 120.02 exactly: the 30 + 45 min lines add up to 75.01
    // (cumulative rounding), the top-up is the remaining 45.01, never a cent more.
    expect(
      f.sqlite
        .prepare(
          'SELECT source_type,subtotal_minor FROM invoice_line WHERE invoice_id=? ORDER BY rowid',
        )
        .all(invoice.id),
    ).toEqual([
      { source_type: 'time', subtotal_minor: 3001 },
      { source_type: 'time', subtotal_minor: 4500 },
      { source_type: 'billing_adjustment', subtotal_minor: 4501 },
    ]);
    expect(
      f.sqlite
        .prepare(
          "SELECT count(*) count FROM invoice_line WHERE invoice_id=? AND source_type='billing_adjustment'",
        )
        .get(invoice.id),
    ).toEqual({ count: 1 });
    f.time('2026-08-20', 15);
    expect(() => f.repository.approveInvoiceDraft(f.finance, invoice.id)).toThrow(ReadinessError);
    expect(() =>
      f.sqlite
        .prepare('UPDATE invoice SET source_selection_json=? WHERE id=?')
        .run('[]', invoice.id),
    ).toThrow('selection is immutable');
  });

  it('charges only the chosen daily minimum or hours and cannot reserve a minimum twice', () => {
    const f = setup();
    f.repository.createInvoiceNumberPolicy(f.owner,{
      legalEntityId:f.entity.id,prefix:'DM',digits:6,effectiveFrom:'2026-01-01',accountantApprovedAt:'2026-01-01T00:00:00.000Z',
    });
    const issuer = f.v3.createCanonicalLegalEntityRevision(f.finance, {
      legacyLegalEntityId: f.entity.id,
      effectiveFrom: '2026-01-01',
      legalName: 'Composition issuer',
      taxIdentifier: 'ES123456789',
      registrationIdentifier: 'TEST-COMP',
      addressLine1: '14 Example',
      locality: 'Madrid',
      region: 'Madrid',
      postalCode: '28001',
      countryCode: 'ES',
      baseCurrency: 'EUR',
      timezone: 'Europe/Madrid',
      reason: 'Test invoice issuer',
      idempotencyKey: 'minimum:issuer',
    });
    f.v3.assignCanonicalLegalEntityToProject(f.finance, {
      projectId: f.project.id,
      legalEntityRevisionId: issuer.revisionId,
      effectiveFrom: '2026-01-01',
      reason: 'Test invoice issuer',
      idempotencyKey: 'minimum:issuer:assignment',
    });
    f.sqlite
      .prepare('UPDATE project SET client_daily_minimum_minutes=120 WHERE id=?')
      .run(f.project.id);
    const time = f.time('2026-08-20', 75);
    const minimum: InvoiceCompositionSourceRef = f.minimum();
    const subtotal = (sources: InvoiceCompositionSourceRef[]) =>
      f.repository.invoiceCompositionPreview(f.finance, { ...f.scope, sources }).subtotalMinor;
    expect(subtotal([time])).toBe('7501');
    expect(subtotal([minimum])).toBe('4501');
    const draft = f.repository.createSelectedInvoiceDraft(f.finance, {
      ...f.scope,
      sources: [minimum],
      requestKey: 'min-only',
    });
    expect(
      f.sqlite
        .prepare('SELECT source_type,subtotal_minor FROM invoice_line WHERE invoice_id=?')
        .all(draft.id),
    ).toEqual([{ source_type: 'billing_adjustment', subtotal_minor: 4501 }]);
    expect(
      f.repository.invoiceCompositionPreview(f.finance, { ...f.scope, sources: [minimum] }).state,
    ).toBe('incomplete');
    expect(subtotal([time])).toBe('7501');
    const active = f.v3.projectFinance(
      f.finance,
      f.project.id,
      f.scope.periodStart,
      f.scope.periodEnd,
    );
    expect(
      active.approvedUnbilledSources.find((source) => source.sourceId === minimum.id),
    ).toMatchObject({ amountMinor: '4501' });
    f.repository.approveInvoiceDraft(f.finance, draft.id);
    f.repository.issueInvoice(f.finance, draft.id);
    const issued = f.v3.projectFinance(
      f.finance,
      f.project.id,
      f.scope.periodStart,
      f.scope.periodEnd,
    );
    expect(issued.approvedUnbilledSources.some((source) => source.sourceId === minimum.id)).toBe(
      false,
    );
  });
  it('derives selected overtime after the full worked day, without fabricating actual hours', () => {
    const f = setup();
    f.repository.createProjectCommercialPolicy(f.finance, {
      projectId: f.project.id,
      effectiveFrom: '2026-08-01',
      overtimeEnabled: true,
      overtimeThresholdMinutes: 60,
      travelClientBillable: true,
      customerSignoffRequired: false,
    });
    f.v3.createClientLaborRate(f.finance, {
      projectId: f.project.id,
      workerId: f.worker.userId,
      category: 'overtime',
      currency: 'EUR',
      hourlyRateMinor: 12002n,
      overtimeMethod: 'NONE',
      effectiveFrom: '2026-08-01',
    });
    f.time('2026-08-20', 60);
    const chosen = f.time('2026-08-20', 30);
    const preview = f.repository.invoiceCompositionPreview(f.finance, {
      ...f.scope,
      sources: [chosen],
    });
    expect(preview).toMatchObject({ state: 'ready', subtotalMinor: '6001' });
    expect(f.sqlite.prepare('SELECT SUM(minutes) minutes FROM time_entry').get()).toEqual({
      minutes: 90,
    });
  });

  it('recalculates approved selections without pulling in later unchosen records', () => {
    const f = setup();
    const chosen = f.time();
    const draft = f.repository.createSelectedInvoiceDraft(f.finance, {
      ...f.scope,
      sources: [chosen],
      requestKey: 'recalculate-selection',
    });
    f.repository.approveInvoiceDraft(f.finance, draft.id);
    f.time('2026-08-21');
    f.sqlite
      .prepare('UPDATE client_labor_rate SET hourly_rate_minor=7001,version=version+1 WHERE id=?')
      .run(f.rate.id);
    const version = Number(
      f.sqlite.prepare('SELECT version FROM invoice WHERE id=?').get(draft.id)!.version,
    );
    const replacement = f.repository.recalculateApprovedInvoice(
      f.finance,
      draft.id,
      version,
      'Refresh the selected approved sources',
    );
    expect(replacement.id).not.toBe(draft.id);
    expect(
      f.repository
        .invoiceCompositionSources(f.finance, f.scope)
        .sources.find((source) => source.id === chosen.id),
    ).toMatchObject({
      billingState: 'draft',
      containingInvoice: { id: replacement.id, state: 'draft', number: null },
    });
    expect(
      f.sqlite.prepare('SELECT subtotal_minor FROM invoice WHERE id=?').get(replacement.id),
    ).toEqual({ subtotal_minor: 7001 });
    expect(
      f.sqlite
        .prepare('SELECT source_id FROM invoice_source WHERE invoice_id=?')
        .all(replacement.id),
    ).toEqual([{ source_id: chosen.id }]);
    expect(
      JSON.parse(
        String(
          f.sqlite
            .prepare('SELECT source_selection_json FROM invoice WHERE id=?')
            .get(replacement.id)!.source_selection_json,
        ),
      )[0].id,
    ).toBe(chosen.id);
  });

  it('accepts PM-approved unclassified expenses as an explicit Owner decision and keeps classification blocked', () => {
    const f = setup('hourly', true);
    const expense = f.repository.createExpense(f.worker, {
      projectId: f.project.id,
      spentOn: '2026-08-20',
      vendor: 'Hotel',
      category: 'hotel',
      description: 'Real lodging',
      currency: 'EUR',
      amountMinor: 12345n,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    f.repository.submitExpense(f.worker, expense.id, expense.version);
    f.repository.operationalApproveExpense(f.manager, expense.id, 'approved');
    const before = f.sqlite
      .prepare(
        'SELECT amount_minor,billing_amount_minor,commercial_classification_state FROM expense WHERE id=?',
      )
      .get(expense.id);
    expect(() =>
      f.repository.approveInvoiceCompositionSources(f.finance, {
        projectId: f.project.id,
        sources: [f.ref('expense', expense.id)],
      }),
    ).toThrow(ConflictError);
    const result = f.repository.approveInvoiceCompositionSources(f.owner, {
      projectId: f.project.id,
      sources: [f.ref('expense', expense.id)],
    });
    expect(result[0]).toMatchObject({ approvalState: 'approved', financeAccepted: true });
    expect(
      f.sqlite
        .prepare(
          'SELECT amount_minor,billing_amount_minor,commercial_classification_state FROM expense WHERE id=?',
        )
        .get(expense.id),
    ).toEqual(before);
    const audit = f.sqlite
      .prepare(
        "SELECT details_json FROM audit_event WHERE entity_id=? AND action='expense.finance_approve'",
      )
      .get(expense.id)!;
    expect(JSON.parse(String(audit.details_json))).toMatchObject({
      origin: 'invoice_composition',
      policyReconciliation: false,
      originalApprovedBy: f.manager.userId,
    });
    expect(
      f.repository
        .invoiceCompositionSources(f.owner, f.scope)
        .sources.find((source) => source.id === expense.id)?.blockers,
    ).toEqual(
      expect.arrayContaining([{ code: 'missing_expense_classification', sourceId: expense.id }]),
    );
    expect(
      f.repository
        .invoiceCompositionSources(f.owner, f.scope)
        .sources.find((source) => source.id === expense.id)?.blockers,
    ).not.toEqual(expect.arrayContaining([{ code: 'source_not_billable', sourceId: expense.id }]));
  });

  it('refreshes the same selected draft and retry identity, reprices exact money and rolls back failed refresh', () => {
    const f = setup();
    const chosen = f.time();
    const other = f.time('2026-08-21');
    const input = { ...f.scope, sources: [chosen], requestKey: 'refresh-selection' };
    const draft = f.repository.createSelectedInvoiceDraft(f.finance, input);
    const version = Number(
      f.sqlite.prepare('SELECT version FROM invoice WHERE id=?').get(draft.id)!.version,
    );
    f.sqlite
      .prepare('UPDATE client_labor_rate SET hourly_rate_minor=7001,version=version+1 WHERE id=?')
      .run(f.rate.id);
    expect(() =>
      f.repository.refreshSelectedInvoiceDraft(f.finance, draft.id, version + 1),
    ).toThrow(ConflictError);
    const refreshed = f.repository.refreshSelectedInvoiceDraft(f.finance, draft.id, version);
    expect(refreshed).toMatchObject({ id: draft.id, created: false, refreshed: true });
    expect(f.sqlite.prepare('SELECT subtotal_minor FROM invoice WHERE id=?').get(draft.id)).toEqual(
      { subtotal_minor: 7001 },
    );
    expect(
      f.sqlite.prepare('SELECT source_id FROM invoice_source WHERE invoice_id=?').all(draft.id),
    ).toEqual([{ source_id: chosen.id }]);
    expect(f.repository.createSelectedInvoiceDraft(f.finance, input).id).toBe(draft.id);
    expect(
      f.repository
        .invoiceCompositionSources(f.finance, f.scope)
        .sources.find((source) => source.id === other.id)?.billingState,
    ).toBe('unlocked');
    expect(() =>
      f.sqlite.prepare('UPDATE invoice SET source_selection_json=NULL WHERE id=?').run(draft.id),
    ).toThrow('selection is immutable');
    const currentVersion = Number(
      f.sqlite.prepare('SELECT version FROM invoice WHERE id=?').get(draft.id)!.version,
    );
    f.sqlite
      .prepare('UPDATE client_labor_rate SET effective_to=? WHERE id=?')
      .run('2026-08-19', f.rate.id);
    const preserved = f.sqlite
      .prepare('SELECT * FROM invoice_line WHERE invoice_id=?')
      .all(draft.id);
    expect(() =>
      f.repository.refreshSelectedInvoiceDraft(f.finance, draft.id, currentVersion),
    ).toThrow(ReadinessError);
    expect(f.sqlite.prepare('SELECT * FROM invoice_line WHERE invoice_id=?').all(draft.id)).toEqual(
      preserved,
    );
    expect(
      f.sqlite.prepare('SELECT source_id FROM invoice_source WHERE invoice_id=?').all(draft.id),
    ).toEqual([{ source_id: chosen.id }]);
  });

  it('keeps time and expense identities separate when their table-local IDs coincide', () => {
    const f = setup('hourly', true);
    const time = f.time();
    const created = f.repository.createExpense(f.worker, {
      projectId: f.project.id,
      spentOn: '2026-08-20',
      vendor: 'Travel',
      category: 'travel',
      description: 'Actual transport',
      currency: 'EUR',
      amountMinor: 12345n,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    f.repository.submitExpense(f.worker, created.id, created.version);
    f.sqlite
      .prepare(
        "UPDATE expense SET id=?,client_treatment='reimbursable',billing_treatment='reimbursable_at_cost' WHERE id=?",
      )
      .run(time.id, created.id);
    const inventory = f.repository.invoiceCompositionSources(f.finance, f.scope);
    expect(
      inventory.sources.find((source) => source.type === 'time' && source.id === time.id)?.blockers,
    ).toEqual([]);
    expect(
      inventory.sources.find((source) => source.type === 'expense' && source.id === time.id)
        ?.blockers,
    ).toEqual(
      expect.arrayContaining([{ code: 'missing_expense_classification', sourceId: time.id }]),
    );
    expect(
      f.repository.invoiceCompositionPreview(f.finance, { ...f.scope, sources: [time] }),
    ).toMatchObject({ state: 'ready', subtotalMinor: '6001' });
    f.repository.operationalApproveExpense(f.manager, time.id, 'approved');
    f.sqlite
      .prepare(
        "UPDATE expense SET commercial_classification_state='legacy_classified',finance_approved_by=?,finance_approved_at=? WHERE id=?",
      )
      .run(f.finance.userId, new Date().toISOString(), time.id);
    f.sqlite
      .prepare(
        "UPDATE time_entry SET approval_state='submitted',billability_state='pending',finance_approved_by=NULL,finance_approved_at=NULL,version=version+1 WHERE id=?",
      )
      .run(time.id);
    const expense = f.ref('expense', time.id);
    expect(
      f.repository
        .invoiceCompositionSources(f.finance, f.scope)
        .sources.find((source) => source.type === 'expense' && source.id === time.id)?.blockers,
    ).toEqual([]);
    expect(
      f.repository.invoiceCompositionPreview(f.finance, { ...f.scope, sources: [expense] }),
    ).toMatchObject({ state: 'ready', subtotalMinor: '12345' });
  });

  it.each(['daily', 'weekly', 'minimum'] as const)(
    'excludes explicit nonbillable siblings from the complete %s commercial group',
    (group) => {
      const f = setup(group === 'minimum' ? 'hourly' : group);
      if (group === 'minimum')
        f.sqlite
          .prepare('UPDATE project SET client_daily_minimum_minutes=120 WHERE id=?')
          .run(f.project.id);
      const chosen = f.time('2026-08-20', 30);
      const excluded = f.time(group === 'weekly' ? '2026-08-21' : '2026-08-20', 45, true, false);
      const source = f.repository
        .invoiceCompositionSources(f.finance, f.scope)
        .sources.find((row) => row.id === chosen.id)!;
      expect(source.selectedDependencies).toEqual([chosen.id]);
      const preview = f.repository.invoiceCompositionPreview(f.finance, {
        ...f.scope,
        sources: group === 'minimum' ? [chosen, f.minimum()] : [chosen],
      });
      expect(preview).toMatchObject({
        state: 'ready',
        // The minimum day is the rate × 2 h rounded once (120.02), however the time is split.
        subtotalMinor: group === 'minimum' ? '12002' : '60001',
      });
      expect(
        preview.lines.filter((line) => line.sourceType === 'time').map((line) => line.sourceId),
      ).toEqual([chosen.id]);
      expect(
        f.sqlite
          .prepare('SELECT billability_state,invoice_id FROM time_entry WHERE id=?')
          .get(excluded.id),
      ).toEqual({ billability_state: 'non_billable', invoice_id: null });
      expect(f.sqlite.prepare('SELECT SUM(minutes) minutes FROM time_entry').get()).toEqual({
        minutes: 75,
      });
    },
  );

  it('pairs known expense projections with their billing currency and preserves the original receipt money', () => {
    const f = setup('hourly', true);
    const row = f.repository.createExpense(f.worker, {
      projectId: f.project.id,
      spentOn: '2026-08-20',
      vendor: 'Foreign vendor',
      category: 'travel',
      description: 'Explicit historical conversion fixture',
      currency: 'USD',
      amountMinor: 10000n,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    f.repository.submitExpense(f.worker, row.id, row.version);
    f.repository.operationalApproveExpense(f.manager, row.id, 'approved');
    // Finance supplied this explicit historical projection; the composer derives no FX.
    f.sqlite
      .prepare(
        "UPDATE expense SET client_treatment='reimbursable',billing_treatment='reimbursable_at_cost',commercial_classification_state='legacy_classified',project_currency_amount_minor=9000,billing_amount_minor=9000,finance_approved_by=?,finance_approved_at=? WHERE id=?",
      )
      .run(f.finance.userId, new Date().toISOString(), row.id);
    const source = f.repository
      .invoiceCompositionSources(f.finance, f.scope)
      .sources.find((source) => source.type === 'expense' && source.id === row.id)!;
    expect(source).toMatchObject({
      amountMinor: '9000',
      currency: 'EUR',
      originalAmountMinor: '10000',
      originalCurrency: 'USD',
    });
    expect(
      f.repository.invoiceCompositionPreview(f.finance, {
        ...f.scope,
        sources: [f.ref('expense', row.id)],
      }),
    ).toMatchObject({ state: 'ready', subtotalMinor: '9000', currency: 'EUR' });
  });

  it('rejects empty, duplicated, stale and outside-project typed identities', () => {
    const f = setup();
    const chosen = f.time();
    expect(() =>
      f.repository.invoiceCompositionPreview(f.finance, { ...f.scope, sources: [] }),
    ).toThrow(ValidationError);
    expect(() =>
      f.repository.invoiceCompositionPreview(f.finance, { ...f.scope, sources: [chosen, chosen] }),
    ).toThrow(ValidationError);
    expect(() =>
      f.repository.invoiceCompositionPreview(f.finance, {
        ...f.scope,
        sources: [{ ...chosen, version: 1 }],
      }),
    ).toThrow(ConflictError);
    expect(() =>
      f.repository.invoiceCompositionPreview(f.finance, {
        ...f.scope,
        projectId: 'other-project',
        sources: [chosen],
      }),
    ).toThrow(ValidationError);
  });
});
function baseOwner(f: ReturnType<typeof setup>) {
  return { ...f.owner, sessionId: undefined };
}
