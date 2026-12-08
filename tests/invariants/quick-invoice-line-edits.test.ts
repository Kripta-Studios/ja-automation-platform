import { afterEach, describe, expect, it } from 'vitest';
import { renderInvoiceTemplate } from '../../packages/invoice-templates/src/index.ts';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { quickInvoiceCreate, quickInvoicePreview } from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import { quickInvoiceIssue } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';
import { invoiceDocumentSnapshot } from '../../apps/portal/src/lib/server/invoice-draft-preview.ts';
import { amountMinorFor } from '../../apps/portal/src/lib/portal/invoice-line-edits.ts';
import { setAssignmentPurchaseOrder } from '../../apps/portal/src/lib/server/assignment-po.ts';

/**
 * New invoice row edits (owner request 2026-12-08): every composer row — one per hour type,
 * per worker — can get a new description, billed hours and rate, or be removed. The engine
 * applies them identically in the preview and on create, and a rebuilt draft keeps them.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));
const period = { periodStart: '2026-08-01', periodEnd: '2026-08-31' };

function setup() {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'line-edits');
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'line-edits');
  f.repository.assignWorker(f.owner, { projectId: f.project.id, workerId: 'b5-outsider', startsOn: '2026-01-01' });
  const workers = [
    stepUpB5Principal(f.sqlite, f.repository.principalFor('b5-worker'), 'line-edits-w1'),
    stepUpB5Principal(f.sqlite, f.repository.principalFor('b5-outsider'), 'line-edits-w2'),
  ];
  for (const worker of workers)
    f.v3.createClientLaborRate(finance, {
      projectId: f.project.id,
      workerId: worker.userId,
      currency: 'EUR',
      hourlyRateMinor: 4500n,
      overtimeMethod: 'NONE',
      effectiveFrom: '2026-08-01',
    });
  const entity = f.repository.createLegalEntity(owner, {
    code: 'LED',
    legalName: 'Line edit issuer',
    currency: 'EUR',
    billingAddress: 'Madrid test address',
    companyIdentifiers: 'LED-ISSUER',
  });
  const revision = f.v3.createCanonicalLegalEntityRevision(finance, {
    legacyLegalEntityId: entity.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Line edit issuer',
    taxIdentifier: 'LED-ISSUER',
    addressLine1: 'Madrid test address',
    locality: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR',
    timezone: 'Europe/Madrid',
    reason: 'Line edit fixture authority',
    idempotencyKey: 'line-edit-issuer-revision',
  });
  f.v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: f.project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'Line edit fixture authority',
    idempotencyKey: 'line-edit-issuer-assignment',
  });
  f.repository.createInvoiceNumberPolicy(owner, {
    legalEntityId: entity.id,
    prefix: 'LED',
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
  const entries: Record<string, string[]> = {};
  // Worker 1: 8 h + 8 h; worker 2: 8 h → "Regular Hours — 24:00 h × €45.00".
  for (const [worker, date] of [
    [workers[0]!, '2026-08-03'],
    [workers[0]!, '2026-08-04'],
    [workers[1]!, '2026-08-03'],
  ] as const) {
    const row = f.repository.createTimeEntry(worker, {
      projectId: f.project.id,
      workDate: date,
      category: 'regular',
      minutes: 480,
      summary: `Commissioning ${date}`,
    });
    f.repository.submitTime(worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(finance, row.id, true);
    (entries[worker.userId] ??= []).push(row.id);
  }
  // The hour-type layout, as for KHS.
  f.repository.createProjectCommercialPolicy(owner, {
    projectId: f.project.id, effectiveFrom: '2026-07-01',
    overtimeEnabled: false, overtimeThresholdMinutes: null, travelClientBillable: true,
    customerSignoffRequired: false, weeklyThresholdMinutes: 40 * 60, weekStartDay: 6,
    doubleTimeWeekdays: [5], doubleTimeMultiplierBps: 20000,
    clientOvertimeMethod: 'multiplier', clientOvertimeMultiplierBps: 15000,
  });
  const context = { sqlite: f.sqlite, repository: f.repository, v3: f.v3, principal: owner } as unknown as Parameters<
    typeof quickInvoicePreview
  >[0];
  const input = { projectId: f.project.id, ...period };
  const preview = quickInvoicePreview(context, input);
  expect(preview.state).toBe('ready');
  return { f, owner, context, input, preview, entries, workers };
}

const timeLines = (env: ReturnType<typeof setup>, invoiceId: string) =>
  env.f.sqlite
    .prepare(
      `SELECT source_id,quantity_numerator n,quantity_denominator d,CAST(unit_price_minor AS TEXT) price,
              CAST(subtotal_minor AS TEXT) subtotal,CAST(tax_minor AS TEXT) tax FROM invoice_line
        WHERE invoice_id=? AND source_type='time' ORDER BY rowid`,
    )
    .all(invoiceId) as Array<{ source_id: string; n: number; d: number; price: string; subtotal: string; tax: string }>;

const totals = (env: ReturnType<typeof setup>, invoiceId: string) =>
  env.f.sqlite
    .prepare(
      'SELECT CAST(subtotal_minor AS TEXT) subtotal,CAST(tax_minor AS TEXT) tax,CAST(total_minor AS TEXT) total,version,state FROM invoice WHERE id=?',
    )
    .get(invoiceId) as { subtotal: string; tax: string; total: string; version: number; state: string };

const printedRows = (env: ReturnType<typeof setup>, invoiceId: string) => {
  const snapshot = invoiceDocumentSnapshot(env.f.repository.invoicePreview(env.owner, invoiceId) as never, 'en');
  const body = renderInvoiceTemplate(snapshot).lineBody;
  return { body, rows: (body.match(/<tbody>([\s\S]*?)<\/tbody>/u)?.[1] ?? '').match(/<tr\b/gu)?.length ?? 0, snapshot };
};

describe('New invoice row edits', () => {
  it('gives every hour-type row and labor group a stable key, its records and its people', () => {
    const env = setup();
    expect(env.preview.defaultLineGrouping).toBe('hour_type');
    expect(env.preview.hourTypeRows).toHaveLength(1);
    const row = env.preview.hourTypeRows![0]!;
    expect(row).toMatchObject({
      hoursLabel: 'regular', quantity: 24, rate: '4500', amount: '108000',
      editKey: 'h|regular|hourly|4500', workerCount: 2, description: 'Regular Hours · 2 days (Aug 3, 2026 – Aug 4, 2026)',
    });
    expect(row.sourceIds).toEqual(Object.values(env.entries).flat().sort());
    expect(row.edit).toBeUndefined();
    const labor = env.preview.groups.filter((group) => group.kind === 'labor');
    expect(labor).toHaveLength(2);
    for (const group of labor) {
      expect(group.editKey).toBe(`w|${group.workerId}|regular|hourly|4500`);
      expect(group.sourceIds).toEqual([...env.entries[group.workerId!]!].sort());
      expect(group.workerCount).toBe(1);
      expect(group.description).toBeTruthy();
    }
  });

  it('changes the rate of an hour-type row that adds up two workers, in the preview and on the draft', () => {
    const env = setup();
    const row = env.preview.hourTypeRows![0]!;
    const overrides = { lines: [{ key: row.editKey, layout: 'hour_type' as const, sourceIds: row.sourceIds, rateMinor: '5000' }] };
    const preview = quickInvoicePreview(env.context, { ...env.input, overrides });
    expect(preview.hourTypeRows).toHaveLength(1);
    expect(preview.hourTypeRows![0]).toMatchObject({
      editKey: row.editKey, rate: '5000', amount: '120000', quantity: 24, workerCount: 2, edit: { rateMinor: '5000' },
    });
    expect(preview.subtotalMinor).toBe('120000');
    expect(preview.taxMinor).toBe('25200');
    expect(preview.totalMinor).toBe('145200');
    expect(preview.overrides?.lines).toEqual(overrides.lines.map((line) => ({ ...line, sourceIds: [...line.sourceIds] })));
    // Both people's groups show the new rate and the invoice-only badge.
    for (const group of preview.groups.filter((candidate) => candidate.kind === 'labor'))
      expect(group).toMatchObject({ unitPriceMinor: '5000', overrideRate: true });

    const created = quickInvoiceCreate(env.context, {
      ...env.input, overrides, expectedTotalMinor: preview.totalMinor, requestKey: 'line-edit-rate', lineGrouping: 'hour_type',
    });
    if (!created.ok) throw new Error(created.reason);
    expect(totals(env, created.invoiceId)).toMatchObject({ subtotal: '120000', tax: '25200', total: '145200', state: 'draft' });
    const lines = timeLines(env, created.invoiceId);
    expect(lines.map((line) => line.price)).toEqual(['5000', '5000', '5000']);
    expect(lines.reduce((sum, line) => sum + BigInt(line.tax), 0n)).toBe(25200n);
    const { rows, body } = printedRows(env, created.invoiceId);
    expect(rows).toBe(1);
    expect(body).toContain('1,200.00');
    // Commercial manifest stays consistent with the edited lines (approve runs its checks).
    env.f.repository.approveInvoiceDraft(env.owner, created.invoiceId);
    expect(totals(env, created.invoiceId).state).toBe('approved');
  });

  it('spreads billed hours over the members in proportion and prints the typed description as one row', () => {
    const env = setup();
    const row = env.preview.hourTypeRows![0]!;
    const edit = {
      key: row.editKey, layout: 'hour_type' as const, sourceIds: row.sourceIds,
      billedMinutes: 20 * 60, description: 'Commissioning support',
    };
    const preview = quickInvoicePreview(env.context, { ...env.input, overrides: { lines: [edit] } });
    const shown = preview.hourTypeRows![0]!;
    expect(shown).toMatchObject({
      label: 'Commissioning support', description: 'Commissioning support', quantity: 20, rate: '4500',
      amount: amountMinorFor(20 * 60, '4500'), editKey: row.editKey,
      edit: { description: 'Commissioning support', billedMinutes: 1200 },
    });
    // The edited row no longer names the hour type, so the screen prints the typed text.
    expect(shown.hoursLabel).toBeUndefined();
    const created = quickInvoiceCreate(env.context, {
      ...env.input, overrides: { lines: [edit] }, expectedTotalMinor: preview.totalMinor, requestKey: 'line-edit-hours',
      lineGrouping: 'hour_type',
    });
    if (!created.ok) throw new Error(created.reason);
    const lines = timeLines(env, created.invoiceId);
    // 480/480/480 → 400/400/400 minutes (exactly 20 h in all).
    expect(lines.map((line) => (line.n * 60) / line.d)).toEqual([400, 400, 400]);
    expect(totals(env, created.invoiceId).subtotal).toBe('90000');
    const { rows, body } = printedRows(env, created.invoiceId);
    expect(rows).toBe(1);
    expect(body).toContain('Commissioning support');
    expect(body).not.toContain('Regular Hours');
    // Spanish PDF prints the typed description too.
    const { snapshot } = printedRows(env, created.invoiceId);
    expect(renderInvoiceTemplate({ ...snapshot, locale: 'es' }).lineBody).toContain('Commissioning support');
  });

  it('keeps the edits when the draft is rebuilt', () => {
    const env = setup();
    const row = env.preview.hourTypeRows![0]!;
    const edit = { key: row.editKey, layout: 'hour_type' as const, sourceIds: row.sourceIds, rateMinor: '5000', description: 'Site work' };
    const preview = quickInvoicePreview(env.context, { ...env.input, overrides: { lines: [edit] } });
    const created = quickInvoiceCreate(env.context, {
      ...env.input, overrides: { lines: [edit] }, expectedTotalMinor: preview.totalMinor, requestKey: 'line-edit-rebuild',
      lineGrouping: 'hour_type',
    });
    if (!created.ok) throw new Error(created.reason);
    const before = totals(env, created.invoiceId);
    const rebuilt = env.f.repository.refreshInvoiceDraft(env.owner, created.invoiceId, before.version);
    const after = totals(env, rebuilt.id);
    expect(after).toMatchObject({ subtotal: before.subtotal, tax: before.tax, total: before.total });
    expect(timeLines(env, rebuilt.id).map((line) => line.price)).toEqual(['5000', '5000', '5000']);
    const { rows, body } = printedRows(env, rebuilt.id);
    expect(rows).toBe(1);
    expect(body).toContain('Site work');
  });

  it('edits one worker row only, and removing a row leaves its records open for a later invoice', () => {
    const env = setup();
    const [first, second] = env.preview.groups.filter((group) => group.kind === 'labor');
    const edits = [{ key: first!.editKey!, layout: 'worker' as const, sourceIds: first!.sourceIds!, rateMinor: '6000', description: 'Lead engineer' }];
    const preview = quickInvoicePreview(env.context, {
      ...env.input,
      overrides: { lines: edits },
      leaveOut: { hours: [], expenses: [], sources: second!.sourceIds! },
    });
    expect(preview.state).toBe('ready');
    const labor = preview.groups.filter((group) => group.kind === 'labor');
    expect(labor).toHaveLength(1);
    expect(labor[0]).toMatchObject({ workerId: first!.workerId, unitPriceMinor: '6000', editKey: first!.editKey, description: 'Lead engineer' });
    expect(preview.leaveOut?.sources).toEqual(second!.sourceIds);
    const minutes = first!.minutes;
    expect(preview.subtotalMinor).toBe(amountMinorFor(minutes, '6000'));
    const created = quickInvoiceCreate(env.context, {
      ...env.input,
      overrides: { lines: edits },
      leaveOut: { hours: [], expenses: [], sources: second!.sourceIds! },
      expectedTotalMinor: preview.totalMinor,
      requestKey: 'line-edit-remove',
      lineGrouping: 'worker',
    });
    if (!created.ok) throw new Error(created.reason);
    expect(timeLines(env, created.invoiceId).map((line) => line.source_id).sort()).toEqual([...first!.sourceIds!].sort());
    // The removed person's hours are on no invoice.
    for (const id of second!.sourceIds!)
      expect(env.f.sqlite.prepare('SELECT invoice_id FROM time_entry WHERE id=?').get(id)).toEqual({ invoice_id: null });
    expect(env.f.sqlite.prepare("SELECT COUNT(*) n FROM invoice_source WHERE source_type='time' AND source_id IN (?)").get(second!.sourceIds![0])).toEqual({ n: 0 });
    const { body } = printedRows(env, created.invoiceId);
    expect(body).toContain('Lead engineer');
    // A later invoice still finds them.
    const later = quickInvoicePreview(env.context, env.input);
    expect(later.state).toBe('ready');
    expect(later.groups.filter((group) => group.kind === 'labor').map((group) => group.workerId)).toEqual([second!.workerId]);
  });

  it('issues the edited invoice with the edited row frozen in its document', () => {
    const env = setup();
    const row = env.preview.hourTypeRows![0]!;
    const overrides = {
      lines: [{ key: row.editKey, layout: 'hour_type' as const, sourceIds: row.sourceIds, rateMinor: '5000', description: 'Field service' }],
    };
    const preview = quickInvoicePreview(env.context, { ...env.input, overrides });
    const issued = quickInvoiceIssue(env.context, {
      ...env.input, overrides, expectedTotalMinor: preview.totalMinor, requestKey: 'line-edit-issue', locale: 'en',
      lineGrouping: 'hour_type',
    });
    if (!issued.ok) throw new Error(issued.reason);
    expect(totals(env, issued.invoiceId)).toMatchObject({ total: '145200', state: 'issued' });
    const { rows, body } = printedRows(env, issued.invoiceId);
    expect(rows).toBe(1);
    expect(body).toContain('Field service');
    expect(body).toContain('1,200.00');
  });

  it('rejects billed hours beyond 1.5 × the hours worked and malformed edits', () => {
    const env = setup();
    const row = env.preview.hourTypeRows![0]!;
    expect(() =>
      quickInvoicePreview(env.context, {
        ...env.input,
        overrides: { lines: [{ key: row.editKey, layout: 'hour_type', sourceIds: row.sourceIds, billedMinutes: 37 * 60 }] },
      }),
    ).toThrow(/1\.5/u);
    expect(() =>
      quickInvoicePreview(env.context, {
        ...env.input,
        overrides: { lines: [{ key: 'nonsense', layout: 'hour_type', sourceIds: [], rateMinor: '1' }] },
      }),
    ).toThrow(/invalid/iu);
  });

  it('bills an hours-edited hour-type row once over a split by PO (each PO its own share)', () => {
    const env = setup();
    const member = (workerId: string) =>
      env.f.sqlite.prepare('SELECT id,version FROM project_member WHERE project_id=? AND user_id=?').get(env.f.project.id, workerId) as {
        id: string; version: number;
      };
    const [w1, w2] = env.workers;
    const a = member(w1!.userId);
    setAssignmentPurchaseOrder(env.context, { projectId: env.f.project.id, assignmentId: a.id, version: a.version, poNumber: 'PO-A' });
    const b = member(w2!.userId);
    setAssignmentPurchaseOrder(env.context, { projectId: env.f.project.id, assignmentId: b.id, version: b.version, poNumber: 'PO-B' });
    const base = quickInvoicePreview(env.context, env.input);
    const row = base.hourTypeRows![0]!;
    expect(row.workerCount).toBe(2);
    // 24 h → 30 h: 10 h + 10 h for worker 1 (PO-A), 10 h for worker 2 (PO-B).
    const overrides = { lines: [{ key: row.editKey, layout: 'hour_type' as const, sourceIds: row.sourceIds, billedMinutes: 30 * 60 }] };
    const preview = quickInvoicePreview(env.context, { ...env.input, overrides });
    expect(preview.subtotalMinor).toBe(amountMinorFor(30 * 60, '4500'));
    expect(preview.split?.parts).toHaveLength(2);
    const splitSubtotal = preview.split!.parts.reduce((sum, part) => sum + BigInt(part.subtotalMinor), 0n);
    expect(splitSubtotal.toString()).toBe(preview.subtotalMinor);
    expect(preview.split!.totalMinor).toBe(preview.totalMinor);
    const created = quickInvoiceCreate(env.context, {
      ...env.input, overrides, expectedTotalMinor: preview.split!.totalMinor, expectedSplit: preview.split!.signature,
      requestKey: 'line-edit-split', lineGrouping: 'hour_type',
    });
    if (!created.ok) throw new Error(created.reason);
    expect(created.invoiceIds).toHaveLength(2);
    const minutes = created.invoiceIds!.flatMap((id) => timeLines(env, id).map((line) => (line.n * 60) / line.d));
    expect(minutes.reduce((x, y) => x + y, 0)).toBe(30 * 60);
    // A rebuilt part keeps its own share.
    for (const id of created.invoiceIds!) {
      const before = totals(env, id);
      const rebuilt = env.f.repository.refreshInvoiceDraft(env.owner, id, before.version);
      expect(totals(env, rebuilt.id).subtotal).toBe(before.subtotal);
    }
  });

  it('a draft-page rate or hours change wins over the row edit without re-spreading its hours', () => {
    const env = setup();
    const row = env.preview.hourTypeRows![0]!;
    const overrides = {
      lines: [{ key: row.editKey, layout: 'hour_type' as const, sourceIds: row.sourceIds, billedMinutes: 30 * 60, rateMinor: '5000' }],
    };
    const preview = quickInvoicePreview(env.context, { ...env.input, overrides });
    const created = quickInvoiceCreate(env.context, {
      ...env.input, overrides, expectedTotalMinor: preview.totalMinor, requestKey: 'line-edit-draft-page', lineGrouping: 'hour_type',
    });
    if (!created.ok) throw new Error(created.reason);
    const w2 = env.workers[1]!.userId;
    const lineOf = (invoiceId: string, sourceId: string) =>
      env.f.sqlite.prepare("SELECT id FROM invoice_line WHERE invoice_id=? AND source_id=? AND source_type='time'").get(invoiceId, sourceId) as { id: string };
    const minutesBy = (invoiceId: string) =>
      Object.fromEntries(timeLines(env, invoiceId).map((line) => [line.source_id, [(line.n * 60) / line.d, line.price]]));
    expect(Object.values(minutesBy(created.invoiceId))).toEqual([[600, '5000'], [600, '5000'], [600, '5000']]);
    // Hours of worker 2 changed on the draft page: 5 h, the others keep 10 h each at the row rate.
    const hours = env.f.repository.updateInvoiceDraftLine(env.owner, created.invoiceId, {
      expectedVersion: totals(env, created.invoiceId).version, lineId: lineOf(created.invoiceId, env.entries[w2]![0]!).id, billedMinutes: 300,
    });
    const afterHours = minutesBy(hours.id);
    expect(afterHours[env.entries[w2]![0]!]).toEqual([300, '5000']);
    for (const id of env.entries[env.workers[0]!.userId]!) expect(afterHours[id]).toEqual([600, '5000']);
    // Rate of worker 2 changed on the draft page: 60.00, keeping the 5 h; the others unchanged.
    const rate = env.f.repository.updateInvoiceDraftLine(env.owner, hours.id, {
      expectedVersion: totals(env, hours.id).version, lineId: lineOf(hours.id, env.entries[w2]![0]!).id, rateMinor: '6000',
    });
    const afterRate = minutesBy(rate.id);
    expect(afterRate[env.entries[w2]![0]!]).toEqual([300, '6000']);
    for (const id of env.entries[env.workers[0]!.userId]!) expect(afterRate[id]).toEqual([600, '5000']);
    expect(totals(env, rate.id).subtotal).toBe(String(2 * 10 * 5000 + 5 * 6000));
  });

  it('stores only the edits of rows on the draft, pinned per line', () => {
    const env = setup();
    const [first, second] = env.preview.groups.filter((group) => group.kind === 'labor');
    const edits = [
      { key: first!.editKey!, layout: 'worker' as const, sourceIds: first!.sourceIds!, billedMinutes: first!.minutes + 60 },
      { key: second!.editKey!, layout: 'worker' as const, sourceIds: second!.sourceIds!, rateMinor: '4000' },
    ];
    const leaveOut = { hours: [], expenses: [], sources: second!.sourceIds! };
    const preview = quickInvoicePreview(env.context, { ...env.input, overrides: { lines: edits }, leaveOut });
    const created = quickInvoiceCreate(env.context, {
      ...env.input, overrides: { lines: edits }, leaveOut, expectedTotalMinor: preview.totalMinor, requestKey: 'line-edit-stored',
      lineGrouping: 'worker',
    });
    if (!created.ok) throw new Error(created.reason);
    const snapshot = JSON.parse(String((env.f.sqlite.prepare('SELECT snapshot_json s FROM invoice WHERE id=?').get(created.invoiceId) as { s: string }).s));
    expect(snapshot.lineEdits).toHaveLength(1);
    expect(snapshot.lineEdits[0]).toMatchObject({ key: first!.editKey, billedMinutes: first!.minutes + 60 });
    expect(Object.values(snapshot.lineEdits[0].memberMinutes).reduce((a: number, b) => a + Number(b), 0)).toBe(first!.minutes + 60);
  });

  it('keeps each day\'s date when a worker row is renamed in the "per day and worker" layout', () => {
    const env = setup();
    const first = env.preview.groups.find((group) => group.kind === 'labor' && group.sourceIds!.length === 2)!;
    const edits = [{ key: first.editKey!, layout: 'detailed' as const, sourceIds: first.sourceIds!, description: 'Lead engineer' }];
    const preview = quickInvoicePreview(env.context, { ...env.input, overrides: { lines: edits } });
    const created = quickInvoiceCreate(env.context, {
      ...env.input, overrides: { lines: edits }, expectedTotalMinor: preview.totalMinor, requestKey: 'line-edit-detailed',
      lineGrouping: 'detailed',
    });
    if (!created.ok) throw new Error(created.reason);
    const descriptions = (env.f.sqlite
      .prepare(`SELECT description FROM invoice_line WHERE invoice_id=? AND source_type='time' AND source_id IN (${first.sourceIds!.map(() => '?').join(',')}) ORDER BY description`)
      .all(created.invoiceId, ...first.sourceIds!) as Array<{ description: string }>).map((line) => line.description);
    expect(descriptions).toEqual(['2026-08-03 · Lead engineer', '2026-08-04 · Lead engineer']);
  });

  it('never re-spreads an hours edit over fewer records when a person is left out afterwards', () => {
    const env = setup();
    const row = env.preview.hourTypeRows![0]!;
    const overrides = { lines: [{ key: row.editKey, layout: 'hour_type' as const, sourceIds: row.sourceIds, billedMinutes: 30 * 60, rateMinor: '5000' }] };
    const preview = quickInvoicePreview(env.context, {
      ...env.input, overrides, leaveOut: { hours: [env.workers[1]!.userId], expenses: [] },
    });
    expect(preview.state).toBe('ready');
    // Worker 1's 16 h at the edited rate, not the row's 30 h.
    expect(preview.subtotalMinor).toBe(amountMinorFor(16 * 60, '5000'));
    expect(preview.hourTypeRows![0]!.edit?.billedMinutes).toBeUndefined();
  });
});
