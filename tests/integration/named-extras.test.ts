import { afterEach, describe, expect, it } from 'vitest';
import {
  AssignmentExtrasRepository,
  ProjectExtraDefaultsRepository,
  assignmentExtrasCheck,
  assignmentExtrasVersions,
  billedItemKey,
  clientExtraCharges,
  workerExtraCharges,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * R1 named Extras items (plan 02 section 2.3): several items per Extras version, each with a
 * client half (invoices) and a worker half (pay); legacy rows read as "Per diem" and "Safety
 * allowance"; legacy snapshot keys keep blocking double billing; project "Defaults for new
 * people" are copied into a new person's first version.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

function setup() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const f = {
    ...base,
    owner: stepUpB5Principal(base.sqlite, base.owner, 'extras'),
    finance: stepUpB5Principal(base.sqlite, base.finance, 'extras'),
    worker: stepUpB5Principal(base.sqlite, base.worker, 'extras'),
  };
  f.v3.createClientLaborRate(f.finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 6000n,
    rateBasis: 'hourly',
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
    code: 'EXTR',
    legalName: 'Extras issuer',
    currency: 'EUR',
    billingAddress: 'Test address',
    companyIdentifiers: 'EXTRAS',
  });
  const rule = f.repository.createBillingRule(f.finance, {
    projectId: f.project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    includeExpenses: false,
    cadenceType: 'custom',
    currency: 'EUR',
    effectiveFrom: '2026-08-01',
  });
  const member = f.sqlite
    .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
    .get(f.project.id, f.worker.userId) as { id: string };
  const time = (date: string, minutes = 480, category = 'regular') => {
    const row = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: date,
      category,
      minutes,
      summary: `Work ${date}`,
    });
    f.repository.submitTime(f.worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(f.finance, row.id, true);
    return row.id;
  };
  const extras = new AssignmentExtrasRepository(f.sqlite);
  const dryRun = (start: string, end: string) => {
    const result = f.repository.invoiceDraftDryRun(f.finance, rule.id, start, end);
    if (!result.ok) throw new Error(`Dry run blocked: ${JSON.stringify(result.reasons)}`);
    return result;
  };
  const extraLines = (
    lines: ReadonlyArray<{
      snapshotJson: string | null;
      subtotalMinor: string;
      description: string;
    }>,
  ) =>
    lines
      .map((line) => ({
        ...line,
        snapshot: JSON.parse(line.snapshotJson ?? '{}') as Record<string, unknown>,
      }))
      .filter((line) => typeof line.snapshot.extraKind === 'string');
  return { ...f, rule, member: member.id, time, extras, dryRun, extraLines };
}


const KHS_ITEMS = [
  {
    kind: 'per_diem' as const,
    counted: 'day' as const,
    clientUnitMinor: '5000',
    workerUnitMinor: '4000',
    replacesCategories: ['meals'],
  },
  {
    kind: 'safety' as const,
    counted: 'day' as const,
    clientUnitMinor: '10000',
    workerUnitMinor: null,
  },
  {
    kind: 'hotel' as const,
    counted: 'day' as const,
    clientUnitMinor: '7000',
    workerUnitMinor: '6000',
    invoiceText: 'Hotel Erbil',
  },
];

describe('named extras items', () => {
  it('hotel + safety + per diem together: stored items, legacy columns, invoice and pay', () => {
    const f = setup();
    const saved = f.extras.set(f.owner, { projectMemberId: f.member, expectedVersion: 0, items: KHS_ITEMS });
    // Items stored with the version; the previous build still reads per diem and safety.
    expect(saved.extras?.items.map((item) => [item.kind, item.clientUnitMinor, item.workerUnitMinor])).toEqual([
      ['per_diem', '5000', '4000'],
      ['safety', '10000', null],
      ['hotel', '7000', '6000'],
    ]);
    expect(
      f.sqlite
        .prepare(
          `SELECT CAST(per_diem_client_minor AS TEXT) pc,CAST(per_diem_worker_minor AS TEXT) pw,allowance_basis b,
                  CAST(allowance_client_minor AS TEXT) ac,allowance_worker_minor aw,worker_currency wc
             FROM assignment_extra`,
        )
        .get(),
    ).toEqual({ pc: '5000', pw: '4000', b: 'day', ac: '10000', aw: null, wc: 'EUR' });
    const audit = f.sqlite
      .prepare("SELECT details_json FROM audit_event WHERE action='assignment.extras_set'")
      .get() as { details_json: string };
    expect(JSON.parse(audit.details_json).after.items).toHaveLength(3);
    // Saving the same items again writes nothing.
    f.extras.set(f.owner, { projectMemberId: f.member, expectedVersion: 1, items: KHS_ITEMS });
    expect(assignmentExtrasVersions(f.sqlite, f.member)).toHaveLength(1);

    f.time('2026-08-03');
    f.time('2026-08-04');
    const draft = f.dryRun('2026-08-01', '2026-08-15');
    const lines = f.extraLines(draft.lines);
    expect(
      lines.map((line) => [line.snapshot.extraKind, line.snapshot.extraItemKind, line.subtotalMinor]),
    ).toEqual([
      ['allowance', 'hotel', '14000'],
      ['allowance', 'safety', '20000'],
      ['per_diem', 'per_diem', '10000'],
    ]);
    expect(lines[0]!.description).toMatch(/^Hotel Erbil · .+ · 2 days/u);
    expect(lines[1]!.description).toMatch(/^Safety allowance · /u);
    // Worker pay: per diem and hotel only, in the worker currency; never the client side.
    const pay = workerExtraCharges(f.sqlite, {
      projectId: f.project.id,
      workerId: f.worker.userId,
      days: ['2026-08-03', '2026-08-04'],
    });
    expect(pay.map((charge) => [charge.itemKind, charge.amountMinor, charge.currency])).toEqual([
      ['hotel', 12000n, 'EUR'],
      ['per_diem', 8000n, 'EUR'],
    ]);
    const week = f.v3.workerPay(f.worker, '2026-08-01', '2026-08-09');
    expect(week.extras?.map((row) => row.itemKind).sort()).toEqual(['hotel', 'per_diem']);
    // Per-day check panel: one column pair per item, totals over all items.
    const check = assignmentExtrasCheck(f.sqlite, f.member);
    expect(check.itemColumns.map((column) => column.key)).toEqual(['per_diem', 'safety', 'hotel']);
    expect(check.days[0]!.items.map((item) => [item.key, item.clientMinor, item.workerMinor])).toEqual([
      ['per_diem', '5000', '4000'],
      ['safety', '10000', null],
      ['hotel', '7000', '6000'],
    ]);
    expect(check.totals).toMatchObject({ approvedDays: 2, clientMinor: '44000', workerMinor: '20000' });
  });

  it('reads a legacy row (no items) as Per diem and Safety allowance; 0 reads as empty', () => {
    const f = setup();
    f.sqlite
      .prepare(
        `INSERT INTO assignment_extra(id,project_member_id,version,currency,per_diem_client_minor,
           per_diem_worker_minor,allowance_basis,allowance_client_minor,allowance_worker_minor,
           reason,effective_from,created_by,created_at)
         VALUES('legacy-x',?,1,'EUR',5000,4000,'month',100000,0,NULL,NULL,?,?)`,
      )
      .run(f.member, f.owner.userId, new Date().toISOString());
    const [version] = assignmentExtrasVersions(f.sqlite, f.member);
    expect(version!.items).toEqual([
      expect.objectContaining({ id: 'legacy:per_diem', kind: 'per_diem', counted: 'day', workerUnitMinor: '4000' }),
      expect.objectContaining({
        id: 'legacy:allowance',
        kind: 'safety',
        counted: 'month',
        clientUnitMinor: '100000',
        workerUnitMinor: null,
      }),
    ]);
    expect(version!.workerCurrency).toBe('EUR');
    f.time('2026-08-03');
    const lines = f.extraLines(f.dryRun('2026-08-01', '2026-08-15').lines);
    expect(lines.map((line) => [line.snapshot.extraKind, line.snapshot.extraItemKind])).toEqual([
      ['allowance', 'safety'],
      ['per_diem', 'per_diem'],
    ]);
    // No worker row for the 0 allowance.
    expect(
      workerExtraCharges(f.sqlite, { projectId: f.project.id, workerId: f.worker.userId, days: ['2026-08-03'] }).map(
        (charge) => charge.itemKind,
      ),
    ).toEqual(['per_diem']);
  });

  it('duplicate guard across invoices: a unit billed under the old slot or the item is not billed again', () => {
    // A pre-R1 line (only extraKind) stands for the item it was.
    expect(billedItemKey({ kind: 'allowance', item_kind: null, item_name: null })).toBe('safety');
    expect(billedItemKey({ kind: 'per_diem', item_kind: null, item_name: null })).toBe('per_diem');
    expect(billedItemKey({ kind: 'allowance', item_kind: 'other', item_name: 'Danger Bonus' })).toBe(
      'other:danger bonus',
    );
    const f = setup();
    f.extras.set(f.owner, {
      projectMemberId: f.member,
      expectedVersion: 0,
      perDiemClientMinor: '5000',
      allowanceBasis: 'day',
      allowanceClientMinor: '10000',
    });
    f.time('2026-08-03');
    f.repository.createInvoiceDraft(f.finance, f.rule.id, '2026-08-01', '2026-08-15');
    // R1: the owner re-saves the same terms as named items and adds a hotel allowance.
    f.extras.set(f.owner, { projectMemberId: f.member, expectedVersion: 1, items: KHS_ITEMS });
    f.time('2026-08-20');
    // Pricing both days for a new invoice: 3 Aug per diem and safety are on the first live
    // invoice (written before the items existed), so only hotel is new for 3 Aug.
    const charges = clientExtraCharges(f.sqlite, {
      projectId: f.project.id,
      invoiceId: 'new-invoice',
      workedDays: [
        { workerId: f.worker.userId, date: '2026-08-03' },
        { workerId: f.worker.userId, date: '2026-08-20' },
      ],
    });
    expect(
      charges
        .map((charge) => [charge.itemKind, charge.units])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ).toEqual([
      ['hotel', ['2026-08-03', '2026-08-20']],
      ['per_diem', ['2026-08-20']],
      ['safety', ['2026-08-20']],
    ]);
  });

  it('defaults for new people: audited versions, copied into a new person only, in his currency', () => {
    const f = setup();
    const defaults = new ProjectExtraDefaultsRepository(f.sqlite);
    expect(() =>
      defaults.set(f.worker, { projectId: f.project.id, expectedVersion: 0, items: KHS_ITEMS }),
    ).toThrow();
    const saved = defaults.set(f.owner, { projectId: f.project.id, expectedVersion: 0, items: KHS_ITEMS });
    expect(saved?.version).toBe(1);
    expect(saved?.items.map((item) => [item.kind, item.workerCurrency])).toEqual([
      ['per_diem', 'EUR'],
      ['safety', 'EUR'],
      ['hotel', 'EUR'],
    ]);
    expect(
      f.sqlite.prepare("SELECT count(*) n FROM audit_event WHERE action='project.extra_defaults_set'").get(),
    ).toEqual({ n: 1 });
    // The person has no Extras yet: the defaults become his first version.
    const applied = defaults.applyToAssignment(f.owner, f.member);
    expect(applied?.extras?.items.map((item) => item.kind)).toEqual(['per_diem', 'safety', 'hotel']);
    expect(applied?.extras?.reason).toBe('Defaults for new people');
    // Applying again, or changing the defaults later, does not change him.
    expect(defaults.applyToAssignment(f.owner, f.member)).toBeNull();
    defaults.set(f.owner, {
      projectId: f.project.id,
      expectedVersion: 1,
      items: [{ kind: 'per_diem', counted: 'day', clientUnitMinor: '9900', workerUnitMinor: '9900' }],
    });
    expect(assignmentExtrasVersions(f.sqlite, f.member)).toHaveLength(1);
    expect(assignmentExtrasVersions(f.sqlite, f.member)[0]!.items[0]!.clientUnitMinor).toBe('5000');
  });

  it('defaults: a worker amount in another currency is not copied (never converted)', () => {
    const f = setup();
    const defaults = new ProjectExtraDefaultsRepository(f.sqlite);
    defaults.set(f.owner, { projectId: f.project.id, expectedVersion: 0, items: KHS_ITEMS });
    f.sqlite.prepare("UPDATE project_member SET pay_currency='USD' WHERE id=?").run(f.member);
    const applied = defaults.applyToAssignment(f.owner, f.member);
    expect(
      applied?.extras?.items.map((item) => [item.kind, item.clientUnitMinor, item.workerUnitMinor]),
    ).toEqual([
      ['per_diem', '5000', null],
      ['safety', '10000', null],
      ['hotel', '7000', null],
    ]);
    expect(applied?.extras?.workerCurrency).toBe('USD');
  });
});
