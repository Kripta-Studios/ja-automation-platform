import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { AssignmentExtrasRepository, ProjectBillingSetupRepository } from '@ja/database';
import { groupInvoiceLinesByWorker } from '../../packages/invoice-templates/src/index.ts';
import { renderInvoiceDocument } from '../../packages/reporting/src/invoice-document.js';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * Owner call 2026-12-04 (KHS): hours lines read "Regular / OT / DT / Travel Hours", the tax
 * (8.5 % for KHS) is charged on the hours only, and client invoice hours round UP to the next
 * full hour per invoice row when the project asks for it. Worker pay stays exact.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

type Line = {
  description: string;
  quantityNumerator: number;
  quantityDenominator: number;
  unitPriceMinor: string;
  subtotalMinor: string;
  sourceType: string;
  sourceId: string;
  snapshotJson: string | null;
};

function setup(options: { taxBps?: number; includeExpenses?: boolean; perDiem?: boolean; legacyProject?: boolean } = {}) {
  const base = createB5LifecycleSecurityFixture({ legacyProject: options.legacyProject });
  fixtures.push(base);
  const f = {
    ...base,
    owner: stepUpB5Principal(base.sqlite, base.owner, 'hours-tax'),
    finance: stepUpB5Principal(base.sqlite, base.finance, 'hours-tax'),
    worker: stepUpB5Principal(base.sqlite, base.worker, 'hours-tax'),
  };
  f.v3.createClientLaborRate(f.finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 6000n,
    rateBasis: 'hourly',
    overtimeMethod: 'BASE_RATE_MULTIPLIER',
    overtimeMultiplierBps: 15_000,
    effectiveFrom: '2026-07-01',
  });
  f.v3.createCompensationRule(f.finance, {
    workerId: f.worker.userId,
    projectId: f.project.id,
    currency: 'EUR',
    ruleType: 'Hourly',
    rateMinor: 3000n,
    overtimeMethod: 'NONE',
    travelMethod: 'BASE',
    effectiveFrom: '2026-07-01',
  });
  const entity = f.repository.createLegalEntity(f.owner, {
    code: 'HTX',
    legalName: 'Hours tax issuer',
    currency: 'EUR',
    billingAddress: 'Test address',
    companyIdentifiers: 'HTX-1',
  });
  const taxProfile = options.taxBps
    ? f.repository.createTaxProfile(f.finance, {
        legalEntityId: entity.id,
        name: 'Hours surcharge',
        currency: 'EUR',
        effectiveFrom: '2026-07-01',
        components: [{ name: 'Surcharge', basisPoints: options.taxBps }],
      })
    : null;
  const rule = f.repository.createBillingRule(f.finance, {
    projectId: f.project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    includeExpenses: options.includeExpenses ?? false,
    cadenceType: 'custom',
    currency: 'EUR',
    effectiveFrom: '2026-07-01',
    ...(taxProfile ? { taxProfileId: (taxProfile as { id: string }).id } : {}),
  });
  if (options.perDiem) {
    const member = f.sqlite
      .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
      .get(f.project.id, f.worker.userId) as { id: string };
    new AssignmentExtrasRepository(f.sqlite).set(f.owner, {
      projectMemberId: member.id,
      expectedVersion: 0,
      perDiemClientMinor: '5000',
    });
  }
  const time = (date: string, minutes: number, category = 'regular', summary = `Work ${date}`) => {
    const row = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: date,
      category,
      minutes,
      summary,
    });
    f.repository.submitTime(f.worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(f.finance, row.id, true);
    return row.id;
  };
  /** A finance-approved, classified, billable expense (decided outside this test's scope). */
  const expense = (date: string, amountMinor: bigint) => {
    const row = f.repository.createExpense(f.worker, {
      projectId: f.project.id,
      spentOn: date,
      vendor: 'Taxi',
      category: 'ground_transport',
      description: 'Airport taxi',
      currency: 'EUR',
      amountMinor,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    f.sqlite
      .prepare(
        `UPDATE expense SET approval_state='approved',finance_approved_at='2026-08-20T00:00:00Z',
           commercial_classification_state='legacy_classified',client_treatment='reimbursable',
           billing_treatment='reimbursable_at_cost',billing_state='unlocked',
           billing_amount_minor=amount_minor,project_currency_amount_minor=amount_minor
         WHERE id=?`,
      )
      .run(row.id);
    return row.id;
  };
  const roundHoursUp = () =>
    f.sqlite
      .prepare(
        `INSERT INTO project_billing_setup_revision(id,project_id,version,effective_from,mode,config_json,
           labor_rule_id,request_key,payload_hash,created_by_user_id,created_at)
         VALUES('setup-rev-1',?,1,'2026-07-01','combined',?,?,'setup-request-1',?,?,'2026-07-01T00:00:00Z')`,
      )
      .run(
        f.project.id,
        JSON.stringify({ roundHoursUp: true }),
        rule.id,
        createHash('sha256').update('setup').digest('hex'),
        f.owner.userId,
      );
  const dryRun = (start: string, end: string) => {
    const result = f.repository.invoiceDraftDryRun(f.finance, rule.id, start, end);
    if (!result.ok) throw new Error(`Dry run blocked: ${JSON.stringify(result.reasons)}`);
    return result;
  };
  const snapshot = (line: Line) => JSON.parse(line.snapshotJson ?? '{}') as Record<string, unknown>;
  return { ...f, rule, time, expense, roundHoursUp, dryRun, snapshot };
}

describe('invoice hours labels', () => {
  it('names every hours line Regular / OT / DT / Travel / Standby Hours and stores the key', () => {
    const f = setup();
    f.repository.createProjectCommercialPolicy(f.owner, {
      projectId: f.project.id,
      effectiveFrom: '2026-07-01',
      overtimeEnabled: false,
      overtimeThresholdMinutes: null,
      travelClientBillable: true,
      customerSignoffRequired: false,
      weeklyThresholdMinutes: 40 * 60,
      weekStartDay: 6,
      doubleTimeWeekdays: [5],
      doubleTimeMultiplierBps: 20_000,
      clientOvertimeMethod: 'multiplier',
      clientOvertimeMultiplierBps: 15_000,
    });
    // Saturday 2026-08-01 .. Friday 2026-08-07: 45 h Sat–Wed (5 h overtime), travel and standby
    // on Thursday (they do not count toward the weekly limit), Friday is double time.
    for (const day of ['2026-08-01', '2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05'])
      f.time(day, 9 * 60);
    f.time('2026-08-06', 120, 'travel');
    f.time('2026-08-06', 60, 'standby');
    f.time('2026-08-07', 5 * 60);
    const lines = f.dryRun('2026-08-01', '2026-08-07').lines.filter((line) => line.sourceType === 'time');
    const name = lines[0]!.description.split(' · ')[1];
    expect(lines.find((line) => line.description.startsWith('2026-08-01'))?.description).toBe(
      `2026-08-01 · ${name} · Regular Hours · Work 2026-08-01`,
    );
    const labels = lines.map((line) => [line.description.split(' · ')[0], line.description.split(' · ')[2]]);
    expect(labels).toContainEqual(['2026-08-05', 'OT Hours']);
    expect(labels).toContainEqual(['2026-08-06', 'Travel Hours']);
    expect(labels).toContainEqual(['2026-08-06', 'Standby Hours']);
    expect(labels).toContainEqual(['2026-08-07', 'DT Hours']);
    expect(lines.every((line) => !/→|overtime|double time/u.test(line.description))).toBe(true);
    expect(new Set(lines.map((line) => f.snapshot(line).hoursLabel))).toEqual(
      new Set(['regular', 'overtime', 'travel', 'standby', 'double_time']),
    );
    // Grouped by worker: one row per hour type with the same label.
    const grouped = groupInvoiceLinesByWorker(
      lines.map((line) => ({
        source_type: line.sourceType,
        source_id: line.sourceId,
        description: line.description,
        quantity_numerator: line.quantityNumerator,
        quantity_denominator: line.quantityDenominator,
        unit_price_minor: line.unitPriceMinor,
        subtotal_minor: line.subtotalMinor,
        snapshot_json: line.snapshotJson,
      })),
      'en',
    );
    expect(grouped.map((row) => String(row.description).split(' · ').find((part) => part.endsWith(' Hours')))).toEqual([
      'Regular Hours',
      'OT Hours',
      'Travel Hours',
      'Standby Hours',
      'DT Hours',
    ]);
  });

  it('labels travel and standby below the weekly limit', () => {
    const f = setup();
    f.time('2026-08-03', 120, 'travel');
    f.time('2026-08-04', 60, 'standby');
    f.time('2026-08-05', 60);
    const labels = f
      .dryRun('2026-08-03', '2026-08-05')
      .lines.filter((line) => line.sourceType === 'time')
      .map((line) => line.description.split(' · ')[2]);
    expect(labels).toEqual(['Travel Hours', 'Standby Hours', 'Regular Hours']);
  });

  it('prints the labels in the invoice language', () => {
    const line = (id: string, label: string) => ({
      id,
      description: `2026-11-16 · Leonardo · ${label} · Commissioning`,
      source_type: 'time',
      source_id: id,
      quantity_numerator: 60,
      quantity_denominator: 60,
      unit_price_minor: 5000,
      subtotal_minor: 5000,
    });
    const document = (locale: string) =>
      renderInvoiceDocument({
        state: 'draft',
        locale,
        template: 'labor-detailed',
        number: 'DRAFT PREVIEW',
        documentHeaderVersion: 2,
        client: { legalName: 'KHS', billingAddress: 'Line 1', code: 'KHS' },
        project: { number: 'KHS-001', name: 'Al Jomaih' },
        calculation: { currency: 'EUR', subtotalMinor: '25000', taxMinor: '0', totalMinor: '25000' },
        lines: [
          line('a', 'Regular Hours'),
          line('b', 'OT Hours'),
          line('c', 'DT Hours'),
          line('d', 'Travel Hours'),
          line('e', 'Standby Hours'),
        ],
      } as never).bodyHtml;
    const en = document('en');
    for (const label of ['Regular Hours', 'OT Hours', 'DT Hours', 'Travel Hours', 'Standby Hours'])
      expect(en).toContain(`2026-11-16 · Leonardo · ${label} · Commissioning`);
    const es = document('es');
    for (const label of ['Horas normales', 'Horas extra', 'Horas dobles', 'Horas de viaje', 'Horas de espera'])
      expect(es).toContain(`2026-11-16 · Leonardo · ${label} · Commissioning`);
    const pt = document('pt');
    for (const label of ['Horas normais', 'Horas extras', 'Horas em dobro', 'Horas de viagem', 'Horas de espera'])
      expect(pt).toContain(`2026-11-16 · Leonardo · ${label} · Commissioning`);
  });
});

describe('tax on hours only', () => {
  it('charges 10 % on the hours, not on expenses or per diem, and allocates it exactly', () => {
    const f = setup({ taxBps: 1000, includeExpenses: true, perDiem: true });
    f.time('2026-08-03', 8 * 60 + 7); // 8:07 × 60.00 = 487.00
    f.time('2026-08-04', 3 * 60 + 11); // 3:11 × 60.00 = 191.00
    f.expense('2026-08-04', 12345n);
    const result = f.dryRun('2026-08-01', '2026-08-31');
    const hours = result.lines
      .filter((line) => line.sourceType === 'time')
      .reduce((sum, line) => sum + BigInt(line.subtotalMinor), 0n);
    expect(hours).toBe(67800n);
    // Hours 678.00 + taxi 123.45 + 2 per diem days × 50.00.
    expect(result.totals.subtotalMinor).toBe(String(67800 + 12345 + 10000));
    expect(result.totals.taxMinor).toBe('6780');
    expect(result.totals.totalMinor).toBe(String(67800 + 12345 + 10000 + 6780));

    const draft = f.repository.createInvoiceDraft(f.finance, f.rule.id, '2026-08-01', '2026-08-31');
    const lineTaxes = f.sqlite
      .prepare('SELECT source_type,source_id,CAST(tax_minor AS TEXT) tax FROM invoice_line WHERE invoice_id=?')
      .all(draft.id) as Array<{ source_type: string; source_id: string; tax: string | null }>;
    expect(lineTaxes.filter((line) => line.source_type !== 'time').every((line) => !line.tax || line.tax === '0')).toBe(
      true,
    );
    expect(lineTaxes.reduce((sum, line) => sum + BigInt(line.tax ?? 0), 0n)).toBe(6780n);
    const allocated = f.sqlite
      .prepare(
        "SELECT CAST(COALESCE(SUM(allocated_tax_minor),0) AS TEXT) tax FROM invoice_source WHERE invoice_id=?",
      )
      .get(draft.id) as { tax: string };
    expect(allocated.tax).toBe('6780');
    const invoice = f.sqlite.prepare('SELECT CAST(tax_minor AS TEXT) tax FROM invoice WHERE id=?').get(draft.id) as {
      tax: string;
    };
    expect(invoice.tax).toBe('6780');
    if (!result.issue.ok) expect(result.issue.message).not.toMatch(/tax/iu);
  });

  it('splits an uneven tax over the hours lines so they add up exactly', () => {
    const f = setup({ taxBps: 850 });
    f.time('2026-08-03', 7); // 7.00
    f.time('2026-08-04', 7); // 7.00
    f.time('2026-08-05', 7); // 7.00
    const draft = f.repository.createInvoiceDraft(f.finance, f.rule.id, '2026-08-01', '2026-08-31');
    const invoice = f.sqlite.prepare('SELECT tax_minor tax FROM invoice WHERE id=?').get(draft.id) as { tax: number };
    // 8.5 % of 21.00 = 1.785 → 1.79 (half up).
    expect(invoice.tax).toBe(179);
    const taxes = (
      f.sqlite.prepare('SELECT tax_minor tax FROM invoice_line WHERE invoice_id=? ORDER BY rowid').all(draft.id) as Array<{
        tax: number;
      }>
    ).map((line) => line.tax);
    expect(taxes).toEqual([60, 60, 59]);
  });

  it('charges no tax on an invoice of expenses only', () => {
    const f = setup({ taxBps: 1000, includeExpenses: true });
    f.expense('2026-08-04', 12345n);
    const result = f.dryRun('2026-08-01', '2026-08-31');
    expect(result.totals).toMatchObject({ subtotalMinor: '12345', taxMinor: '0', totalMinor: '12345' });
  });

  it('is switched off for one invoice with the existing "no tax" invoice option', () => {
    const f = setup({ taxBps: 850 });
    f.time('2026-08-03', 600);
    expect(f.dryRun('2026-08-01', '2026-08-31').totals.taxMinor).toBe('5100');
    const exempt = f.repository.withInvoiceOverrides(
      { people: [], tax: { mode: 'exempt' }, purchaseNo: null },
      () => f.dryRun('2026-08-01', '2026-08-31'),
    );
    expect(exempt.totals.taxMinor).toBe('0');
  });
});

describe('round invoice hours up', () => {
  it('sums two 10:20 entries of the same worker, hour type and rate before rounding to 21 hours', () => {
    const f = setup();
    f.roundHoursUp();
    f.time('2026-08-03', 620, 'regular', 'Checks · motors');
    f.time('2026-08-04', 620, 'regular', 'Assembly · field work');
    const bill = f.dryRun('2026-08-03', '2026-08-04');
    expect(bill.lines.reduce((sum, line) => sum + line.quantityNumerator, 0)).toBe(21 * 60);
    expect(bill.totals.subtotalMinor).toBe(String(21 * 6000));
    const grouped = groupInvoiceLinesByWorker(bill.lines.map((line) => ({
      source_type: line.sourceType, description: line.description, quantity_numerator: line.quantityNumerator,
      quantity_denominator: line.quantityDenominator, unit_price_minor: line.unitPriceMinor,
      subtotal_minor: line.subtotalMinor, snapshot_json: line.snapshotJson,
    })));
    expect(grouped).toHaveLength(1);
    expect(grouped[0]).toMatchObject({ quantity_numerator: '21', quantity_denominator: '1' });
  });

  it('projects each purchase order at the same rounded amount as the draft', () => {
    const f = setup();
    f.roundHoursUp();
    f.sqlite.prepare('UPDATE project_member SET ends_on=?,po_number=? WHERE project_id=? AND user_id=?')
      .run('2026-08-03', 'PO-A', f.project.id, f.worker.userId);
    f.repository.assignWorker(f.owner, { projectId: f.project.id, workerId: f.worker.userId, startsOn: '2026-08-04' });
    f.sqlite.prepare('UPDATE project_member SET po_number=? WHERE project_id=? AND user_id=? AND starts_on=?')
      .run('PO-B', f.project.id, f.worker.userId, '2026-08-04');
    f.time('2026-08-03', 20);
    f.time('2026-08-04', 20);
    const bill = f.dryRun('2026-08-03', '2026-08-04');
    expect(bill.totals.subtotalMinor).toBe('12000');
    const live = f.repository.financeEngineUninvoicedLabor(f.finance, f.project.id, '2026-08-03', '2026-08-04');
    expect(live.rounding.map((line) => line.minutes)).toEqual([40, 40]);
    expect([...live.hours, ...live.rounding].reduce((sum, line) => sum + line.amountMinor, 0n)).toBe(12000n);
  });

  it('asks the owner once for pending billable hours and honors the selected work date', () => {
    const f = setup({ legacyProject: true });
    const service = new ProjectBillingSetupRepository(f.sqlite, f.repository);
    const project = f.project.id;
    expect(service.pendingInvoiceRoundingDate(f.owner, project)).toBeNull();
    f.time('2026-08-03', 620);
    f.time('2026-08-04', 620);
    expect(service.pendingInvoiceRoundingDate(f.owner, project)).toBe('2026-08-03');
    expect(service.pendingInvoiceRoundingDate(f.finance, project)).toBeNull();
    expect(() => service.decideInvoiceRounding(f.finance, project, '2026-08-04', true)).toThrow();
    expect(f.dryRun('2026-08-03', '2026-08-04').totals.subtotalMinor).toBe('124000');
    service.decideInvoiceRounding(f.owner, project, '2026-08-04', true);
    expect(service.pendingInvoiceRoundingDate(f.owner, project)).toBeNull();
    expect(service.invoiceHoursRoundingForSetup(f.owner, project)).toBe(true);
    expect(() => service.decideInvoiceRounding(f.owner, project, '2026-08-03', true)).toThrow();
    // 10:20 before the date keeps 620 minutes; only the second 10:20 becomes 11:00.
    expect(f.dryRun('2026-08-03', '2026-08-04').totals.subtotalMinor).toBe('128000');
    const projected = f.repository.financeEngineUninvoicedLabor(f.finance, project, '2026-08-03', '2026-08-04');
    expect(projected.rounding.map((line) => [line.minutes, line.lastDate])).toEqual([[40, '2026-08-04']]);
    expect(service.roundsPaidHoursUp(f.owner, project)).toBe(false);
  });

  it('keeps exact time and stops asking after Not now', () => {
    const f = setup({ legacyProject: true });
    const service = new ProjectBillingSetupRepository(f.sqlite, f.repository);
    f.time('2026-08-03', 620);
    service.decideInvoiceRounding(f.owner, f.project.id, '2026-08-03', false);
    expect(service.pendingInvoiceRoundingDate(f.owner, f.project.id)).toBeNull();
    expect(service.roundsInvoiceHoursUp(f.owner, f.project.id)).toBe(false);
    expect(f.dryRun('2026-08-03', '2026-08-03').totals.subtotalMinor).toBe('62000');
  });

  it('bills 32:57 as 33 h, keeps the actual minutes and leaves worker pay exact', () => {
    const f = setup({ taxBps: 1000 });
    f.roundHoursUp();
    // 32:57 over four days for one worker, regular hours.
    f.time('2026-08-03', 8 * 60 + 15);
    f.time('2026-08-04', 8 * 60 + 15);
    f.time('2026-08-05', 8 * 60 + 15);
    f.time('2026-08-06', 8 * 60 + 12);
    const result = f.dryRun('2026-08-03', '2026-08-06');
    const lines = result.lines.filter((line) => line.sourceType === 'time');
    expect(lines.reduce((sum, line) => sum + line.quantityNumerator, 0)).toBe(33 * 60);
    expect(result.totals.subtotalMinor).toBe('198000'); // 33 h × 60.00
    expect(result.totals.taxMinor).toBe('19800'); // tax on the rounded hours
    const last = f.snapshot(lines.at(-1)!);
    expect(last).toMatchObject({ roundingMinutes: 3, roundedFromMinutes: 8 * 60 + 12, sourceActualMinutes: 8 * 60 + 12 });
    expect(lines.slice(0, -1).every((line) => f.snapshot(line).roundingMinutes === undefined)).toBe(true);
    // Worker pay: 32:57 × 30.00 exactly.
    expect(f.v3.workerPay(f.worker, '2026-08-03', '2026-08-06').estimatedApprovedMinor).toBe('98850');
  });

  it('rounds each invoice row on its own (10:20 → 11 h) and bills exactly when switched off', () => {
    const f = setup();
    f.time('2026-08-03', 10 * 60 + 20);
    f.time('2026-08-04', 50, 'travel');
    expect(f.dryRun('2026-08-03', '2026-08-04').totals.subtotalMinor).toBe(String(62000 + 5000));
    f.roundHoursUp();
    const rounded = f.dryRun('2026-08-03', '2026-08-04');
    expect(rounded.lines.map((line) => [line.description.split(' · ')[2], line.quantityNumerator])).toEqual([
      ['Regular Hours', 660],
      ['Travel Hours', 60],
    ]);
    expect(rounded.totals.subtotalMinor).toBe(String(66000 + 6000));
  });
});
