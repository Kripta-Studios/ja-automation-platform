import { afterEach, describe, expect, it } from 'vitest';
import { renderInvoiceTemplate, groupInvoiceLinesByHourType, groupInvoiceLinesByWorker } from '../../packages/invoice-templates/src/index.ts';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { quickInvoiceCreate, quickInvoicePreview } from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import { quickInvoiceIssue } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';
import { invoiceDocumentSnapshot } from '../../apps/portal/src/lib/server/invoice-draft-preview.ts';

/**
 * Time lines one row per worker by default, one row per day and worker on request
 * (owner request 2026-12-02). Presentation only: stored lines and totals never change.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));
const period = { periodStart: '2026-08-01', periodEnd: '2026-08-31' };

function setup() {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'line-grouping');
  const worker = stepUpB5Principal(f.sqlite, f.worker, 'line-grouping');
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'line-grouping');
  f.v3.createClientLaborRate(finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 10000n,
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-08-01',
  });
  const entity = f.repository.createLegalEntity(owner, {
    code: 'GRP',
    legalName: 'Grouping issuer',
    currency: 'EUR',
    billingAddress: 'Madrid test address',
    companyIdentifiers: 'GRP-ISSUER',
  });
  const revision = f.v3.createCanonicalLegalEntityRevision(finance, {
    legacyLegalEntityId: entity.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Grouping issuer',
    taxIdentifier: 'GRP-ISSUER',
    addressLine1: 'Madrid test address',
    locality: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR',
    timezone: 'Europe/Madrid',
    reason: 'Grouping fixture authority',
    idempotencyKey: 'grouping-issuer-revision',
  });
  f.v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: f.project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'Grouping fixture authority',
    idempotencyKey: 'grouping-issuer-assignment',
  });
  f.repository.createInvoiceNumberPolicy(owner, {
    legalEntityId: entity.id,
    prefix: 'GRP',
    digits: 6,
    effectiveFrom: '2026-01-01',
    accountantApprovedAt: '2026-01-01T00:00:00Z',
  });
  f.repository.createBillingRule(finance, {
    projectId: f.project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    cadenceType: 'custom',
    currency: 'EUR',
    effectiveFrom: '2026-08-01',
  });
  for (const [date, minutes] of [
    ['2026-08-03', 480],
    ['2026-08-04', 450],
    ['2026-08-05', 510],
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
  const context = { sqlite: f.sqlite, repository: f.repository, v3: f.v3, principal: owner } as unknown as Parameters<
    typeof quickInvoicePreview
  >[0];
  const preview = quickInvoicePreview(context, { projectId: f.project.id, ...period });
  expect(preview.state).toBe('ready');
  return { f, owner, context, preview };
}

const documentRows = (env: ReturnType<typeof setup>, invoiceId: string) => {
  const snapshot = invoiceDocumentSnapshot(env.f.repository.invoicePreview(env.owner, invoiceId) as never, 'en');
  const body = renderInvoiceTemplate(snapshot).lineBody;
  return { snapshot, rows: (body.match(/<tbody>([\s\S]*?)<\/tbody>/u)?.[1] ?? '').match(/<tr\b/gu)?.length ?? 0, body };
};

describe('invoice time lines grouped by worker', () => {
  it('prints one row per worker by default, with the summed hours and amount', () => {
    const env = setup();
    const created = quickInvoiceCreate(env.context, {
      projectId: env.f.project.id,
      ...period,
      expectedTotalMinor: env.preview.totalMinor,
      requestKey: 'grouping-default',
    });
    if (!created.ok) throw new Error(created.reason);
    // Stored lines stay one per time entry.
    expect(env.f.sqlite.prepare("SELECT COUNT(*) n FROM invoice_line WHERE invoice_id=? AND source_type='time'").get(created.invoiceId)).toEqual({ n: 3 });
    const { rows, body, snapshot } = documentRows(env, created.invoiceId);
    expect(snapshot.lineGrouping).toBe('worker');
    expect(rows).toBe(1);
    expect(body).toContain('24.00');
    expect(body).toContain('3 days (Aug 3, 2026 – Aug 5, 2026)');
    expect(body).not.toContain('Commissioning 2026-08-04');
  });

  it('keeps one row per day and worker when grouping is turned off, also after issue', () => {
    const env = setup();
    const issued = quickInvoiceIssue(env.context, {
      projectId: env.f.project.id,
      ...period,
      expectedTotalMinor: env.preview.totalMinor,
      requestKey: 'grouping-detailed',
      locale: 'en',
      lineGrouping: 'detailed',
    });
    if (!issued.ok) throw new Error(issued.reason);
    const { rows, snapshot } = documentRows(env, issued.invoiceId);
    expect(snapshot.lineGrouping).toBeUndefined();
    expect(rows).toBe(3);
  });

  it('freezes the grouped layout on issue; older issued snapshots keep their rows', () => {
    const env = setup();
    const issued = quickInvoiceIssue(env.context, {
      projectId: env.f.project.id,
      ...period,
      expectedTotalMinor: env.preview.totalMinor,
      requestKey: 'grouping-issued',
      locale: 'en',
    });
    if (!issued.ok) throw new Error(issued.reason);
    const frozen = JSON.parse(
      (env.f.sqlite.prepare('SELECT snapshot_json s FROM invoice WHERE id=?').get(issued.invoiceId) as { s: string }).s,
    );
    expect(frozen.lineGrouping).toBe('worker');
    expect(frozen.documentTotalsVersion).toBe(2);
    expect(documentRows(env, issued.invoiceId).rows).toBe(1);
    // A snapshot without the field (issued before this change) renders per entry.
    const { lineGrouping: _drop, ...legacy } = frozen;
    expect((renderInvoiceTemplate(legacy).lineBody.match(/<tr data-invoice-source-type="time"/gu) ?? []).length).toBe(3);
  });


  it('uses the hour-type layout for a new overtime project and freezes the choice on issue', () => {
    const env = setup();
    env.f.repository.createProjectCommercialPolicy(env.owner, {
      projectId: env.f.project.id, effectiveFrom: '2026-07-01',
      overtimeEnabled: false, overtimeThresholdMinutes: null, travelClientBillable: true,
      customerSignoffRequired: false, weeklyThresholdMinutes: 40 * 60, weekStartDay: 6,
      doubleTimeWeekdays: [5], doubleTimeMultiplierBps: 20000,
      clientOvertimeMethod: 'multiplier', clientOvertimeMultiplierBps: 15000,
    });
    const input = { projectId: env.f.project.id, ...period };
    const preview = quickInvoicePreview(env.context, input);
    expect(preview.defaultLineGrouping).toBe('hour_type');
    expect(preview.hourTypeRows).toMatchObject([{ hoursLabel: 'regular', quantity: 24, amount: '240000' }]);
    const issued = quickInvoiceIssue(env.context, {
      ...input, expectedTotalMinor: preview.totalMinor, requestKey: 'grouping-overtime', locale: 'es',
    });
    if (!issued.ok) throw new Error(issued.reason);
    const snapshot = documentRows(env, issued.invoiceId).snapshot;
    expect(snapshot.lineGrouping).toBe('hour_type');
    expect(renderInvoiceTemplate({ ...snapshot, locale: 'es' }).lineBody).toContain('Horas normales');
  });

  it('combines compatible time across workers, preserves separate rates and capped lines, and localises the PDF', () => {
    const time = (worker: string, rate: string, label = 'regular', capped = false) => ({
      source_type: 'time', worker_id: worker, description: '2026-12-01 · ' + worker + ' · ' + (label === 'regular' ? 'Regular Hours' : 'Travel Hours'),
      hoursLabel: label, quantity_numerator: 45, quantity_denominator: 60,
      unit_price_minor: rate, subtotal_minor: (BigInt(rate) * 3n / 4n).toString(),
      customerBillingUnit: 'hourly', capApplied: capped,
    });
    const capped = time('A', '10000', 'regular', true);
    const lines = [time('A','10000'), time('B','10000'), time('B','12000'), time('A','10000','travel'), capped];
    const grouped = groupInvoiceLinesByHourType(lines, 'pt');
    expect(grouped).toHaveLength(4);
    expect(grouped[0]).toMatchObject({ description: 'Horas normais', quantity_numerator: '3', quantity_denominator: '2', subtotal_minor: '15000' });
    expect(grouped[1]).toMatchObject({ unit_price_minor: '12000', subtotal_minor: '9000' });
    expect(grouped[2]).toMatchObject({ description: 'Horas de viagem' });
    expect(grouped[3]).toBe(capped);
    expect(groupInvoiceLinesByWorker(lines, 'pt')).toHaveLength(5);
  });

  it('adds quantities exactly and keeps different rates on separate rows', () => {
    const line = (date: string, minutes: number, price: string, subtotal: string) => ({
      source_type: 'time',
      description: `${date} · Ana Ruiz · Task`,
      quantity_numerator: minutes,
      quantity_denominator: 60,
      unit_price_minor: price,
      subtotal_minor: subtotal,
      snapshot_json: JSON.stringify({ worker_id: 'w1', work_date: date, activity_summary: 'Task', customerBillingUnit: 'hourly' }),
    });
    const grouped = groupInvoiceLinesByWorker([
      line('2026-08-03', 20, '10000', '3333'),
      line('2026-08-04', 20, '10000', '3333'),
      line('2026-08-05', 20, '10000', '3334'),
      line('2026-08-06', 60, '12000', '12000'),
    ]);
    expect(grouped).toHaveLength(2);
    expect(grouped[0]).toMatchObject({ quantity_numerator: '1', quantity_denominator: '1', subtotal_minor: '10000' });
    expect(grouped[0]!.description).toBe('Ana Ruiz · 3 days (Aug 3, 2026 – Aug 5, 2026)');
    expect(grouped[1]).toMatchObject({ subtotal_minor: '12000' });
  });
});
