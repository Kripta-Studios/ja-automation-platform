import { afterEach, describe, expect, it } from 'vitest';
import { allowanceRulePreview } from '../../apps/portal/src/lib/server/allowance-rule-preview.ts';
import { extrasFields } from '../../apps/portal/src/lib/portal/assignment-extras-copy.ts';
import { saveAssignmentExtras } from '../../apps/portal/src/lib/server/assignment-extras-form.ts';
import { AssignmentExtrasRepository, resolveRepeatCharges } from '@ja/database';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import {
  quickInvoiceCreate,
  quickInvoicePreview,
  quickInvoiceProjectExtras,
  quickInvoiceAssignmentTerms,
} from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';

/**
 * Per-invoice overrides, R3 (plan 04 section 14, plan 14 section 9.4): billed hours per hour
 * type with travel as its own key, and per diem / allowance days added to or removed from one
 * invoice with an optional note. Added days are written as units on the extras line, so the
 * duplicate guard sees them; removed days stay open for a later invoice. Draft-only.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));
const period = { periodStart: '2026-08-01', periodEnd: '2026-08-31' };

function setup() {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'extra-days');
  const worker = stepUpB5Principal(f.sqlite, f.worker, 'extra-days');
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'extra-days');
  f.v3.createClientLaborRate(finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 10000n,
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-08-01',
  });
  const entity = f.repository.createLegalEntity(owner, {
    code: 'XDAY',
    legalName: 'Extra days issuer',
    currency: 'EUR',
    billingAddress: 'Madrid test address',
    companyIdentifiers: 'EXTRA-DAYS-ISSUER',
  });
  f.repository.createBillingRule(finance, {
    projectId: f.project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    cadenceType: 'custom',
    currency: 'EUR',
    effectiveFrom: '2026-08-01',
  });
  const member = (
    f.sqlite
      .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
      .get(f.project.id, f.worker.userId) as { id: string }
  ).id;
  // Per diem 50.00 a day, safety allowance 30.00 a day.
  new AssignmentExtrasRepository(f.sqlite).set(owner, {
    projectMemberId: member,
    expectedVersion: 0,
    perDiemClientMinor: '5000',
    allowanceBasis: 'day',
    allowanceClientMinor: '3000',
  });
  const time = (date: string, minutes: number, category = 'regular') => {
    const row = f.repository.createTimeEntry(worker, {
      projectId: f.project.id,
      workDate: date,
      category,
      minutes,
      summary: 'Extra days labor',
    });
    f.repository.submitTime(worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(finance, row.id, true);
    return row.id;
  };
  const context = {
    sqlite: f.sqlite,
    repository: f.repository,
    v3: f.v3,
    principal: finance,
  } as unknown as Parameters<typeof quickInvoicePreview>[0];
  return { f, finance, time, context, workerId: f.worker.userId };
}

function extraLines(s: ReturnType<typeof setup>, invoiceId: string) {
  return (
    s.f.sqlite
      .prepare("SELECT snapshot_json FROM invoice_line WHERE invoice_id=? AND source_type='billing_adjustment'")
      .all(invoiceId) as Array<{ snapshot_json: string }>
  )
    .map((line) => JSON.parse(line.snapshot_json) as { extraKind?: string; extraUnits?: string[] })
    .filter((snapshot) => snapshot.extraKind)
    .map((snapshot) => [snapshot.extraKind, snapshot.extraUnits])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

describe('quick invoice: days of per diem / allowance on this invoice', () => {
  it('previews open approved allowance days without duplicating hours, reserving sources, or changing the saved rates', async () => {
    const s = setup();
    const projectId = s.f.project.id;
    const assignment = quickInvoiceAssignmentTerms(s.context, projectId).people.find(row => row.workerId === s.workerId)!;
    s.time('2026-08-03', 60);
    const heldScope = { projectId, periodStart: '2026-08-03', periodEnd: '2026-08-03', customDates: true };
    const quote = quickInvoicePreview(s.context, heldScope);
    const draft = quickInvoiceCreate(s.context, { ...heldScope, expectedTotalMinor: quote.totalMinor, requestKey: 'hold-allowance-day' });
    expect(draft.ok).toBe(true);
    s.time('2026-08-04', 60);
    s.time('2026-08-04', 30);
    const pending = s.f.repository.createTimeEntry(stepUpB5Principal(s.f.sqlite, s.f.worker, 'allowance-pending'), {
      projectId, workDate: '2026-08-05', category: 'regular', minutes: 45, summary: 'Waiting for approval',
    });
    s.f.repository.submitTime(s.f.worker, pending.id, pending.version);
    const input = { ...period, projectId, assignmentId: assignment.id, kind: 'per_diem' as const, clientRate: '150', workerRate: '20', effectiveFrom: '2026-08-03' };
    const before = () => s.f.sqlite.prepare('SELECT (SELECT COUNT(*) FROM assignment_extra) AS versions, (SELECT COUNT(*) FROM expense) AS receipts, (SELECT COUNT(*) FROM invoice) AS invoices, (SELECT COUNT(*) FROM audit_event) AS events').get();
    const counts = before();
    const result = await allowanceRulePreview(s.context, input);
    expect(result).toMatchObject({ includedDays: 1, workerDays: 2, clientMinor: '15000', workerMinor: '4000' });
    expect(result.days.map(row => [row.date, row.status, row.workerStatus])).toEqual([
      ['2026-08-03', 'held', 'included'], ['2026-08-04', 'included', 'included'], ['2026-08-05', 'pending', 'pending'],
    ]);
    const safety = await allowanceRulePreview(s.context, { ...input, effectiveFrom: '2026-08-04', kind: 'safety', clientRate: '100' });
    expect(safety).toMatchObject({ includedDays: 1, workerDays: 1, clientMinor: '10000', workerMinor: '2000' });
    await expect(allowanceRulePreview(s.context, { ...input, clientRate: '-5' })).rejects.toThrow();
    await expect(allowanceRulePreview(s.context, { ...input, expectedVersion: 999 })).rejects.toThrow();
    const fromStart = await allowanceRulePreview(s.context, { ...input, effectiveFrom: '2000-01-01' });
    expect(fromStart).toMatchObject({ includedDays: 1, workerDays: 2 });
    await expect(allowanceRulePreview(s.context, { ...input, projectId: 'wrong-project' })).rejects.toThrow();
    await expect(allowanceRulePreview({ ...s.context, principal: s.f.worker }, input)).rejects.toThrow();
    expect(before()).toEqual(counts);
    s.f.sqlite.prepare(`INSERT INTO compensation_rule(id,worker_id,project_id,currency,rate_minor,rate_basis,effective_from,created_at,updated_at)
      VALUES('preview-settled-rule',?,?,'EUR',2500,'hourly','2026-01-01','2026-01-01','2026-01-01')`).run(s.workerId, projectId);
    s.f.sqlite.prepare(`INSERT INTO compensation_settlement(id,worker_id,project_id,compensation_rule_id,period_start,period_end,source_basis,source_amount_minor,percentage_bps,amount_minor,currency,state,settled_at,created_at,updated_at)
      VALUES('preview-settled',?,?,'preview-settled-rule','2026-08-03','2026-08-03','hours',0,0,2500,'EUR','settled','2026-09-01','2026-09-01','2026-09-01')`).run(s.workerId, projectId);
    const settled = await allowanceRulePreview(s.context, input);
    expect(settled).toMatchObject({ workerDays: 1, workerMinor: '2000', includedDays: 1, clientMinor: '15000' });
    expect(settled.days.find(row => row.date === '2026-08-03')).toMatchObject({ status: 'held', workerStatus: 'settled' });

  });

  it('updates the assignment per diem from the invoice editor, preserving the previous work date', () => {
    const s = setup();
    s.time('2026-08-03',60);
    s.time('2026-08-04',60);
    const agreement = quickInvoiceAssignmentTerms(s.context,s.f.project.id);
    const worker = agreement.people.find(row => row.workerId === s.workerId)!;
    const values = worker.values!;
    const changed = { ...values, effectiveFrom:'2026-08-04', items: values.items!.map(item =>
      item.kind === 'per_diem' ? {...item, client:'70', worker:'35'} : item) };
    const saved = saveAssignmentExtras(s.context,s.f.project.id,{ ...extrasFields(changed),assignmentId:worker.id });
    expect(saved).toMatchObject({ok:true});
    const result = quickInvoiceProjectExtras(s.context,s.f.project.id).find(row => row.id === worker.id)!;
    const perDiem = (day:string) => result.days.find(row => row.date === day)?.items.find(item => item.key === 'per_diem')?.clientMinor;
    expect(perDiem('2026-08-03')).toBe('5000');
    expect(perDiem('2026-08-04')).toBe('7000');
    const refreshed = quickInvoiceAssignmentTerms(s.context,s.f.project.id).people.find(row => row.id === worker.id)!;
    expect(refreshed.values?.items?.find(item => item.kind === 'per_diem')?.worker).toMatch(/^35(?:[.]0+)?$/);
  });

  it('lists manual held days without any time entry and blocks a second charge from legacy item snapshots', () => {
    const s = setup();
    const scope = { projectId:s.f.project.id,periodStart:'2026-08-10',periodEnd:'2026-08-12',customDates:true };
    const input = {...scope, overrides:{extras:[{workerId:s.workerId,itemKind:'per_diem',addUnits:['2026-08-06'],reason:'Agreed travel day'}]}};
    const preview = quickInvoicePreview(s.context,input);
    const saved = quickInvoiceCreate(s.context,{...input,expectedTotalMinor:preview.totalMinor,requestKey:'manual-held-unit'});
    if (!saved.ok) throw new Error(saved.reason);
    // Older line formats lack named-item and assignment keys. The duplicate identity is still worker, item and service unit.
    s.f.sqlite.prepare(`UPDATE invoice_line SET snapshot_json=json_set(
      json_remove(snapshot_json,'$.workerId','$.projectMemberId','$.extraItemKind','$.extraItemName'),'$.worker_id',?)
      WHERE invoice_id=? AND source_type='billing_adjustment'`).run(s.workerId,saved.invoiceId);
    const member = quickInvoiceProjectExtras(s.context,scope.projectId).find(row => row.workerId === s.workerId)!;
    expect(member.units).toContainEqual(expect.objectContaining({key:'per_diem',unit:'2026-08-06',clientMinor:'5000',invoiceId:saved.invoiceId}));
    expect(member.days.some(row => row.date === '2026-08-06')).toBe(false);
    expect(() => quickInvoicePreview(s.context,{...input,periodStart:'2026-08-15',periodEnd:'2026-08-16'})).toThrow(/already billed/);
  });
  it('links legacy sent per diem and safety units to their numbered invoice and rejects charging them again', () => {
    const s = setup();
    const day = '2026-08-03';
    const hourId = s.time(day,60);
    const input = {projectId:s.f.project.id,periodStart:day,periodEnd:day,customDates:true};
    const preview = quickInvoicePreview(s.context,input);
    const saved = quickInvoiceCreate(s.context,{...input,expectedTotalMinor:preview.totalMinor,requestKey:'historical-issued'});
    if (!saved.ok) throw new Error(saved.reason);
    // Reproduce the historical sent record: camel-case workerId and the original extraKind / extraBasis / extraUnits keys.
    s.f.sqlite.prepare(`UPDATE invoice_line SET snapshot_json=json_remove(snapshot_json,'$.extraItemKind','$.extraItemName','$.extraItemId')
       WHERE invoice_id=? AND source_type='billing_adjustment'`).run(saved.invoiceId);
    const sentLines = s.f.sqlite.prepare('SELECT * FROM invoice_line WHERE invoice_id=?').all(saved.invoiceId);
    s.f.sqlite.prepare("UPDATE invoice SET state='sent',invoice_number='ERB-2026-0042',issued_at=?,sent_at=?,snapshot_json=json_set(snapshot_json,'$.lines',json(?),'$.legalEntity',json_object('id',(SELECT legal_entity_id FROM billing_rule WHERE id=invoice.billing_rule_id))) WHERE id=?")
      .run('2026-08-05T00:00:00Z','2026-08-06T00:00:00Z',JSON.stringify(sentLines),saved.invoiceId);
    const later = { ...input, periodStart: '2026-09-10', periodEnd: '2026-09-11' };
    const normal = quickInvoicePreview(s.context, later);
    const inspected = quickInvoicePreview(s.context, { ...later, focusHour: hourId });
    expect(normal.hourRecords?.some(row => row.id === hourId)).toBe(false);
    expect(inspected.hourRecords?.find(row => row.id === hourId)).toMatchObject({
      containingInvoice: { id: saved.invoiceId }, repeatLines: [expect.objectContaining({ amountMinor: '10000' })],
    });
    expect(inspected.totalMinor).toBe(normal.totalMinor);
    const worker = quickInvoiceProjectExtras(s.context,input.projectId).find(row => row.workerId === s.workerId)!;
    for (const [key,amount] of [['per_diem','5000'],['safety','3000']] as const) {
      expect(worker.units).toContainEqual(expect.objectContaining({key,unit:day,clientMinor:amount,
        invoice:'ERB-2026-0042',invoiceId:saved.invoiceId,repeat:{revision:1,amountMinor:amount}}));
      const held = worker.units.find(row => row.key === key && row.unit === day)!;
      const ref = {invoiceId:saved.invoiceId,revision:1,lineId:held.lineId!,unit:day,confirmed:true as const,reason:'Confirmed additional client charge'};
      expect(resolveRepeatCharges(s.f.sqlite,input.projectId,[ref])).toMatchObject([{amount}]);
      const next = {...input,periodStart:'2026-08-12',periodEnd:'2026-08-13',
        overrides:{extras:[{workerId:s.workerId,itemKind:key,addUnits:[day],reason:'Attempt to charge again'}]}};
      expect(() => quickInvoicePreview(s.context,next)).toThrow(/already billed/);
    }
    const heldUnit = worker.units.find(row => row.key === 'per_diem' && row.unit === day)!;
    const repeat = {invoiceId:saved.invoiceId,revision:1,lineId:heldUnit.lineId!,unit:day,confirmed:true as const,reason:'Confirmed additional EUR 50 from ERB-2026-0042'};
    const repeatInput = {...input,periodStart:'2026-08-21',periodEnd:'2026-08-22',repeatCharges:[repeat]};
    const repeatPreview = quickInvoicePreview(s.context,repeatInput);
    expect(repeatPreview).toMatchObject({state:'ready',subtotalMinor:'5000'});
    const repeatDraft = quickInvoiceCreate(s.context,{...repeatInput,expectedTotalMinor:repeatPreview.totalMinor,requestKey:'historical-confirmed-repeat'});
    if (!repeatDraft.ok) throw new Error(repeatDraft.reason);
    const copy = s.f.sqlite.prepare("SELECT source_type,snapshot_json FROM invoice_line WHERE invoice_id=?").all(repeatDraft.invoiceId);
    expect(copy).toHaveLength(1);
    expect(copy[0]?.source_type).toBe('repeat_billing_adjustment');
    expect(JSON.parse(String(copy[0]?.snapshot_json)).repeatedFrom).toMatchObject({...repeat,amountMinor:'5000'});
    // A selected day outside this same covered period can be invoiced as a separate draft.
    const extraDay='2026-08-08';
    const extraInput = {...input,overrides:{extras:[{workerId:s.workerId,itemKind:'per_diem',addUnits:[extraDay],reason:'Additional trip'}]}};
    const extraPreview = quickInvoicePreview(s.context,extraInput);
    expect(extraPreview).toMatchObject({state:'ready',subtotalMinor:'5000'});
    const additional = quickInvoiceCreate(s.context,{...extraInput,expectedTotalMinor:extraPreview.totalMinor,requestKey:'historical-followup'});
    if (!additional.ok) throw new Error(additional.reason);
    expect(additional.invoiceId).not.toBe(saved.invoiceId);
    expect(s.f.sqlite.prepare('SELECT state,invoice_number FROM invoice WHERE id=?').get(saved.invoiceId))
      .toMatchObject({state:'sent',invoice_number:'ERB-2026-0042'});
  });
  it('picks an approved allowance and time outside the invoice dates at their actual service rates', () => {
    const s = setup();
    const id = s.time('2026-08-03', 60);
    const workerDays = quickInvoiceProjectExtras(s.context, s.f.project.id).find((row) => row.workerId === s.workerId);
    expect(workerDays?.days).toContainEqual(expect.objectContaining({
      date: '2026-08-03', status: 'approved', items: expect.arrayContaining([expect.objectContaining({ key: 'per_diem', clientMinor: '5000' })]),
    }));
    const scope = { projectId: s.f.project.id, periodStart: '2026-08-10', periodEnd: '2026-08-12', customDates: true };
    const ruleId = String(s.f.sqlite.prepare("SELECT id FROM billing_rule WHERE project_id=? AND stream_type='labor'").get(s.f.project.id)?.id);
    const source = s.f.sqlite.prepare('SELECT version FROM time_entry WHERE id=?').get(id)!;
    const time = s.f.repository.invoiceDraftDryRun(s.finance, ruleId, scope.periodStart, scope.periodEnd, [
      { type: 'time', id, version: Number(source.version) },
    ]);
    expect(time).toMatchObject({ ok: true, totals: { subtotalMinor: '10000' } });
    const input = {
      ...scope, overrides: { extras: [{ workerId: s.workerId, itemKind: 'per_diem', addUnits: ['2026-08-03'], reason: 'Agreed day' }] },
    };
    const preview = quickInvoicePreview(s.context, input);
    expect(preview).toMatchObject({ state: 'ready', subtotalMinor: '5000' });
    const saved = quickInvoiceCreate(s.context, { ...input, expectedTotalMinor: preview.totalMinor, requestKey: 'dated-allowance' });
    if (!saved.ok) throw new Error(saved.reason);
    const line = s.f.sqlite.prepare("SELECT snapshot_json FROM invoice_line WHERE invoice_id=? AND source_type='billing_adjustment'").get(saved.invoiceId)!;
    expect(JSON.parse(String(line.snapshot_json)).extraUnits).toEqual(['2026-08-03']);
    expect(() => quickInvoicePreview(s.context, { ...input, periodStart: '2026-08-15', periodEnd: '2026-08-16' }))
      .toThrow(/already billed/);
  });
  it('bills an added safety day not backed by hours once and blocks it on the next invoice', () => {
    const s = setup();
    s.time('2026-08-03', 480);
    const reason = 'Agreed with the client';
    const input = {
      projectId: s.f.project.id,
      ...period,
      overrides: {
        people: [],
        extras: [{ workerId: s.workerId, itemKind: 'safety', addUnits: ['2026-08-04'], reason }],
      },
    };
    const preview = quickInvoicePreview(s.context, input);
    expect(preview.state).toBe('ready');
    // 8 h × 100.00 + 1 per diem day × 50.00 + 2 safety days × 30.00
    expect(preview.subtotalMinor).toBe(String(80000 + 5000 + 6000));
    expect(preview.groups.find((group) => group.extraKind === 'allowance')).toMatchObject({
      units: 2,
      unitList: ['2026-08-03', '2026-08-04'],
    });
    // Named items (R1): the allowance is the item "Safety allowance".
    expect(preview.overrides?.extras).toEqual([
      { workerId: s.workerId, itemKind: 'safety', addDays: ['2026-08-04'], removeDays: [], reason },
    ]);
    // Previews write nothing.
    expect(s.f.sqlite.prepare('SELECT count(*) n FROM invoice_extra_adjustment').get()).toEqual({ n: 0 });

    const created = quickInvoiceCreate(s.context, {
      ...input,
      expectedTotalMinor: preview.totalMinor,
      requestKey: 'extra-days-add-1',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    // The added day is a unit on the extras line, like a counted day.
    expect(extraLines(s, created.invoiceId)).toEqual([
      ['allowance', ['2026-08-03', '2026-08-04']],
      ['per_diem', ['2026-08-03']],
    ]);
    expect(
      s.f.sqlite
        .prepare(
          'SELECT worker_id,item_kind,add_units_json,remove_units_json,reason FROM invoice_extra_adjustment WHERE invoice_id=? AND superseded_at IS NULL',
        )
        .all(created.invoiceId),
    ).toEqual([
      {
        worker_id: s.workerId,
        item_kind: 'safety',
        add_units_json: '["2026-08-04"]',
        remove_units_json: '[]',
        reason,
      },
    ]);
    const audit = s.f.sqlite
      .prepare("SELECT entity_id,details_json FROM audit_event WHERE action='invoice.extra_days_adjust'")
      .all() as Array<{ entity_id: string; details_json: string }>;
    expect(audit).toHaveLength(1);
    expect(audit[0]!.entity_id).toBe(created.invoiceId);
    expect(audit[0]!.details_json).toContain(reason);
    // The reason is printed nowhere: not on the lines, not in the invoice snapshot.
    const invoice = s.f.sqlite.prepare('SELECT snapshot_json FROM invoice WHERE id=?').get(created.invoiceId) as {
      snapshot_json: string;
    };
    expect(invoice.snapshot_json).not.toContain(reason);
    expect(JSON.parse(invoice.snapshot_json).invoiceOverrides.extras).toEqual([
      { workerId: s.workerId, itemKind: 'safety', addUnits: ['2026-08-04'], removeUnits: [] },
    ]);

    s.f.repository.approveInvoiceDraft(s.finance, created.invoiceId);
    // Hours for 8/4 arrive later: the next invoice bills them and the per diem, but the safety
    // day 8/4 is already on the first invoice.
    s.time('2026-08-04', 240);
    const next = quickInvoicePreview(s.context, { projectId: s.f.project.id, ...period });
    expect(next.state).toBe('ready');
    expect(next.subtotalMinor).toBe(String(40000 + 5000));
    expect(next.groups.some((group) => group.extraKind === 'allowance')).toBe(false);
    // Adding it again is refused.
    expect(() =>
      quickInvoicePreview(s.context, {
        projectId: s.f.project.id,
        ...period,
        overrides: { extras: [{ workerId: s.workerId, itemKind: 'allowance', addUnits: ['2026-08-04'], reason }] },
      }),
    ).toThrow(/already billed/u);
  });

  it('a removed day is not billed and stays billable on the next invoice', () => {
    const s = setup();
    s.time('2026-08-03', 480);
    s.time('2026-08-04', 480);
    const input = {
      projectId: s.f.project.id,
      ...period,
      overrides: {
        extras: [
          { workerId: s.workerId, itemKind: 'per_diem', removeUnits: ['2026-08-04'], reason: 'Lunch paid by the client' },
        ],
      },
    };
    const preview = quickInvoicePreview(s.context, input);
    expect(preview.subtotalMinor).toBe(String(160000 + 5000 + 6000));
    const created = quickInvoiceCreate(s.context, {
      ...input,
      expectedTotalMinor: preview.totalMinor,
      requestKey: 'extra-days-remove-1',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(extraLines(s, created.invoiceId)).toEqual([
      ['allowance', ['2026-08-03', '2026-08-04']],
      ['per_diem', ['2026-08-03']],
    ]);
    s.f.repository.approveInvoiceDraft(s.finance, created.invoiceId);
    const next = quickInvoicePreview(s.context, { projectId: s.f.project.id, ...period });
    expect(next.state).toBe('ready');
    expect(next.subtotalMinor).toBe('5000');
    expect(next.groups.filter((group) => group.extraKind)).toEqual([
      expect.objectContaining({ extraKind: 'per_diem', units: 1, unitList: ['2026-08-04'] }),
    ]);
  });

  it('accepts missing or short notes and validates dated allowances outside the invoice dates', () => {
    const s = setup();
    s.time('2026-08-03', 480);
    const run = (extra: Record<string, unknown>) => () =>
      quickInvoicePreview(s.context, {
        projectId: s.f.project.id,
        ...period,
        overrides: { extras: [{ workerId: s.workerId, itemKind: 'per_diem', ...extra }] as never },
      });
    expect(run({ addUnits: ['2026-08-05'] })).not.toThrow();
    for (const reason of ['', ' ', 'a', 'OK']) expect(run({ addUnits: ['2026-08-05'], reason })).not.toThrow();
    expect(run({ addUnits: ['2026-09-05'], reason: 'Agreed' })).not.toThrow();
    expect(run({ addUnits: ['2026-08-05'], removeUnits: ['2026-08-05'], reason: 'Agreed' })).toThrow(
      /added and removed/iu,
    );
    expect(run({ addUnits: ['2026-08'], reason: 'Agreed' })).toThrow(/by day/iu);
    // Nothing in an empty adjustment: no reason needed, nothing changes.
    expect(run({ addUnits: [] })().subtotalMinor).toBe(String(80000 + 5000 + 3000));
  });

  it('adjusts one named item (R1) by its own key: an "other" item, a hotel, a monthly item', () => {
    const s = setup();
    const member = (
      s.f.sqlite
        .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
        .get(s.f.project.id, s.workerId) as { id: string }
    ).id;
    const owner = stepUpB5Principal(s.f.sqlite, s.f.owner, 'extra-days-named');
    // Hotel and Parking at the same price stay two items; the safety allowance is monthly.
    new AssignmentExtrasRepository(s.f.sqlite).set(owner, {
      projectMemberId: member,
      expectedVersion: 1,
      items: [
        { kind: 'hotel', counted: 'day', clientUnitMinor: '4000' },
        { kind: 'other', name: 'Parking', counted: 'day', clientUnitMinor: '4000' },
        { kind: 'safety', counted: 'month', clientUnitMinor: '20000' },
      ],
    });
    s.time('2026-08-03', 480);
    const reason = 'Agreed with the client';
    const named = (invoiceId: string) =>
      (
        s.f.sqlite
          .prepare("SELECT snapshot_json FROM invoice_line WHERE invoice_id=? AND source_type='billing_adjustment'")
          .all(invoiceId) as Array<{ snapshot_json: string }>
      )
        .map((line) => JSON.parse(line.snapshot_json) as { extraItemKind?: string; extraItemName?: string | null; extraUnits?: string[] })
        .filter((snapshot) => snapshot.extraItemKind)
        .map((snapshot) => [snapshot.extraItemKind, snapshot.extraItemName ?? null, snapshot.extraUnits])
        .sort((a, b) => `${String(a[0])}${String(a[1])}`.localeCompare(`${String(b[0])}${String(b[1])}`));
    const input = {
      projectId: s.f.project.id,
      ...period,
      overrides: {
        people: [],
        extras: [
          { workerId: s.workerId, itemKind: 'other', itemName: 'Parking', addUnits: ['2026-08-04'], reason },
          { workerId: s.workerId, itemKind: 'hotel', removeUnits: ['2026-08-03'], reason: 'Hotel paid by the client' },
        ],
      },
    };
    const preview = quickInvoicePreview(s.context, input);
    expect(preview.state).toBe('ready');
    // 8 h × 100.00 + 2 Parking days × 40.00 + no hotel day + 1 safety month × 200.00
    expect(preview.subtotalMinor).toBe(String(80000 + 8000 + 20000));
    expect(preview.overrides?.extras).toEqual([
      { workerId: s.workerId, itemKind: 'other', itemName: 'Parking', addDays: ['2026-08-04'], removeDays: [], reason },
      { workerId: s.workerId, itemKind: 'hotel', addDays: [], removeDays: ['2026-08-03'], reason: 'Hotel paid by the client' },
    ]);
    const created = quickInvoiceCreate(s.context, {
      ...input,
      expectedTotalMinor: preview.totalMinor,
      requestKey: 'extra-days-named-1',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(named(created.invoiceId)).toEqual([
      ['other', 'Parking', ['2026-08-03', '2026-08-04']],
      ['safety', null, ['2026-08']],
    ]);
    expect(
      s.f.sqlite
        .prepare(
          'SELECT item_kind,item_name,add_units_json,remove_units_json FROM invoice_extra_adjustment WHERE invoice_id=? AND superseded_at IS NULL ORDER BY item_kind',
        )
        .all(created.invoiceId),
    ).toEqual([
      { item_kind: 'hotel', item_name: null, add_units_json: '[]', remove_units_json: '["2026-08-03"]' },
      { item_kind: 'other', item_name: 'Parking', add_units_json: '["2026-08-04"]', remove_units_json: '[]' },
    ]);
    s.f.repository.approveInvoiceDraft(s.finance, created.invoiceId);
    // The removed hotel day stays open; the added Parking day is on the first invoice.
    const next = quickInvoicePreview(s.context, { projectId: s.f.project.id, ...period });
    expect(next.state).toBe('ready');
    expect(next.subtotalMinor).toBe('4000');
    expect(() =>
      quickInvoicePreview(s.context, {
        projectId: s.f.project.id,
        ...period,
        overrides: {
          extras: [{ workerId: s.workerId, itemKind: 'other', itemName: 'parking ', addUnits: ['2026-08-04'], reason }],
        },
      }),
    ).toThrow(/already billed/u);
    // A daily item is added by day, a monthly one by month; an unnamed "other" is refused.
    const run = (extra: Record<string, unknown>) => () =>
      quickInvoicePreview(s.context, {
        projectId: s.f.project.id,
        ...period,
        overrides: { extras: [{ workerId: s.workerId, reason, ...extra }] as never },
      });
    expect(run({ itemKind: 'hotel', addUnits: ['2026-08'] })).toThrow(/by day/iu);
    expect(run({ itemKind: 'safety', addUnits: ['2026-08-05'] })).toThrow(/by month/iu);
    expect(run({ itemKind: 'other', addUnits: ['2026-08-05'] })).toThrow(/invalid/iu);
    expect(run({ itemKind: 'meals', addUnits: ['2026-08-05'] })).toThrow(/no daily/iu);
  });

  it('is draft-only: adjustments are frozen once the invoice leaves draft', () => {
    const s = setup();
    s.time('2026-08-03', 480);
    const input = {
      projectId: s.f.project.id,
      ...period,
      overrides: {
        extras: [{ workerId: s.workerId, itemKind: 'per_diem', addUnits: ['2026-08-05'], reason: 'Agreed' }],
      },
    };
    const preview = quickInvoicePreview(s.context, input);
    const created = quickInvoiceCreate(s.context, {
      ...input,
      expectedTotalMinor: preview.totalMinor,
      requestKey: 'extra-days-frozen',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    s.f.repository.approveInvoiceDraft(s.finance, created.invoiceId);
    expect(() =>
      s.f.sqlite
        .prepare(
          `INSERT INTO invoice_extra_adjustment(id,invoice_id,worker_id,item_kind,add_units_json,reason,created_by,created_at)
           VALUES('late-adjustment',?,?,'per_diem','["2026-08-06"]','Too late',?,'2026-12-04T00:00:00Z')`,
        )
        .run(created.invoiceId, s.workerId, s.finance.userId),
    ).toThrow(/unissued draft/u);
    expect(() =>
      s.f.sqlite
        .prepare("UPDATE invoice_extra_adjustment SET superseded_at='2026-12-04T00:00:00Z' WHERE invoice_id=?")
        .run(created.invoiceId),
    ).toThrow(/append-only/u);
    expect(
      s.f.sqlite
        .prepare('SELECT count(*) n FROM invoice_extra_adjustment WHERE invoice_id=? AND superseded_at IS NULL')
        .get(created.invoiceId),
    ).toEqual({ n: 1 });
  });
});

describe('quick invoice: billed hours per hour type, travel on its own', () => {
  it('adjusts travel hours without moving regular hours, and the other way round', () => {
    const s = setup();
    s.time('2026-08-03', 480);
    s.time('2026-08-04', 240, 'travel');
    const base = { projectId: s.f.project.id, ...period };
    const extras = 2 * 5000 + 2 * 3000;
    const full = quickInvoicePreview(s.context, base);
    expect(full.subtotalMinor).toBe(String(80000 + 40000 + extras));
    const labor = (preview: typeof full) =>
      preview.groups
        .filter((group) => group.kind === 'labor')
        .map((group) => [group.category, group.minutes])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    expect(labor(full)).toEqual([
      ['regular', 480],
      ['travel', 240],
    ]);

    const travel = quickInvoicePreview(s.context, {
      ...base,
      overrides: { people: [{ workerId: s.workerId, category: 'travel', billedMinutes: 120 }] },
    });
    expect(labor(travel)).toEqual([
      ['regular', 480],
      ['travel', 120],
    ]);
    expect(travel.subtotalMinor).toBe(String(80000 + 20000 + extras));

    const regular = quickInvoicePreview(s.context, {
      ...base,
      overrides: { people: [{ workerId: s.workerId, category: 'regular', billedMinutes: 420 }] },
    });
    expect(labor(regular)).toEqual([
      ['regular', 420],
      ['travel', 240],
    ]);
    expect(regular.subtotalMinor).toBe(String(70000 + 40000 + extras));

    const created = quickInvoiceCreate(s.context, {
      ...base,
      overrides: { people: [{ workerId: s.workerId, category: 'travel', billedMinutes: 120 }] },
      expectedTotalMinor: travel.totalMinor,
      requestKey: 'travel-hours-1',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(
      s.f.sqlite
        .prepare(
          'SELECT category,billed_minutes,worked_minutes FROM invoice_line_override WHERE invoice_id=? AND superseded_at IS NULL',
        )
        .all(created.invoiceId),
    ).toEqual([{ category: 'travel', billed_minutes: 120, worked_minutes: 240 }]);
  });
});
