import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  accountingPackXlsx,
  projectFinanceXlsx,
  expenseRegisterExport,
  expenseRegisterRows,
  toCsv,
} from '@ja/reporting';
import { xlsxFromSheets } from '../packages/reporting/src/exports.ts';
import { translateFinanceExportValue } from '../packages/reporting/src/report-i18n.ts';

function unzip(bytes: Uint8Array): Map<string, string> {
  const files = new Map<string, string>();
  const buffer = Buffer.from(bytes);
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8);
    const compressedLength = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = buffer.subarray(nameStart, nameStart + nameLength).toString('utf8');
    const compressed = buffer.subarray(dataStart, dataStart + compressedLength);
    const data = method === 8 ? inflateRawSync(compressed) : Buffer.from(compressed);
    files.set(name, data.toString('utf8'));
    offset = dataStart + compressedLength;
  }
  return files;
}

function sheetNames(files: Map<string, string>): string[] {
  const workbook = files.get('xl/workbook.xml') ?? '';
  return [...workbook.matchAll(/<sheet name="([^"]+)"/g)].map((match) => match[1] ?? '');
}

function cellXml(files: Map<string, string>, sheet: number, reference: string): string {
  const xml = files.get(`xl/worksheets/sheet${sheet}.xml`) ?? '';
  const match = xml.match(new RegExp(`<c r="${reference}"(?: [^>]*)?>[\\s\\S]*?<\\/c>`));
  if (!match) throw new Error(`Missing cell ${reference} in sheet ${sheet}`);
  return match[0];
}

function cellByHeader(files: Map<string, string>, sheet: number, header: string, row = 2): string {
  const xml = files.get(`xl/worksheets/sheet${sheet}.xml`) ?? '';
  const match = [...xml.matchAll(/<c r="([A-Z]+)1"[^>]*><is><t>([^<]*)<\/t><\/is><\/c>/g)].find(
    (candidate) => candidate[2] === header,
  );
  if (!match?.[1]) throw new Error(`Missing header ${header} in sheet ${sheet}`);
  return cellXml(files, sheet, `${match[1]}${row}`);
}

function headers(files: Map<string, string>, sheet: number): string[] {
  const xml = files.get(`xl/worksheets/sheet${sheet}.xml`) ?? '';
  const first = xml.match(/<row r="1"[^>]*>([\s\S]*?)<\/row>/)?.[1] ?? '';
  return [...first.matchAll(/<t>([^<]*)<\/t>/g)].map((match) => match[1] ?? '');
}

describe('project finance XLSX export', () => {
  it('exports accounting worker durations as numeric hours without raw-minute columns', () => {
    const files = unzip(
      accountingPackXlsx({
        invoiceRegister: [],
        collections: [],
        expenseRegister: [],
        workerCosts: [
          {
            worker: 'Hours audit',
            currency: 'EUR',
            actualApprovedMinutes: 450,
            regularMinutes: 420,
            standbyMinutes: 30,
            overtimeMinutes: 0,
            travelMinutes: 90,
            approvedCompensationMinor: '12345',
          },
        ],
      }),
    );
    expect(headers(files, 3).join(' ')).not.toMatch(/minutes/i);
    expect(cellByHeader(files, 3, 'Approved work hours')).toContain('<v>7.5</v>');
    expect(cellByHeader(files, 3, 'Regular Hours')).toContain('<v>7</v>');
    expect(cellByHeader(files, 3, 'Standby Hours')).toContain('<v>0.5</v>');
    expect(cellByHeader(files, 3, 'Travel Hours')).toContain('<v>1.5</v>');
    expect(cellByHeader(files, 3, 'Calculated worker compensation')).toContain('<v>123.45</v>');
  });

  it('keeps declared numeric values numeric, dates sortable, and identifiers/formula-like text literal', () => {
    const bytes = xlsxFromSheets([
      {
        name: 'Typed cells',
        columns: ['recordId', 'workDate', 'minutes', 'amount', 'exactMinorUnits', 'note'],
        numericColumns: ['minutes', 'amount'],
        dateColumns: ['workDate'],
        rows: [
          {
            recordId: '00123',
            workDate: '2026-08-12',
            minutes: 90,
            amount: 12.5,
            exactMinorUnits: '9007199254740993',
            note: '=HYPERLINK("https://example.test","unsafe")',
          },
        ],
      },
    ]);

    const files = unzip(bytes);
    const sheet = files.get('xl/worksheets/sheet1.xml') ?? '';
    expect(files.get('[Content_Types].xml')).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
    );
    expect(sheet).toMatch(/r="B2" s="1"><v>\d+<\/v><\/c>/);
    expect(sheet).toContain('<c r="C2"><v>90</v></c>');
    expect(sheet).toContain('<c r="D2"><v>12.5</v></c>');
    expect(sheet).toContain('<c r="A2" t="inlineStr"><is><t>00123</t></is></c>');
    expect(sheet).toContain('9007199254740993');
    expect(sheet).toContain('=HYPERLINK');
    expect(sheet).not.toContain('<f>');
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toContain('<autoFilter ref="A1:F2"/>');
    expect(sheet).toContain('customWidth="1"');
    expect(files.get('xl/workbook.xml')).toContain('_xlnm.Print_Titles');
  });

  it('never serializes an unsafe JavaScript integer as a numeric cell', () => {
    const files = unzip(
      xlsxFromSheets([
        {
          name: 'Precision',
          rows: [{ unsafe: 9_007_199_254_740_992 }],
          numericColumns: ['unsafe'],
        },
      ]),
    );
    expect(cellByHeader(files, 1, 'unsafe')).toContain('t="inlineStr"');
  });

  it('exports sortable expense dates and numeric money without rounding high-precision amounts', () => {
    const record = {
      spent_on: '2026-09-08',
      currency: 'EUR',
      amount_minor: '12550',
      vendor: '=UNTRUSTED()',
      who_paid: 'worker',
      approval_state: 'approved',
    };
    const files = unzip(
      expenseRegisterExport(
        [record, { ...record, amount_minor: '9007199254740993' }],
        'xlsx',
        '2026-09',
      ),
    );
    expect(cellByHeader(files, 1, 'Date')).toMatch(/s="1"><v>\d+<\/v>/);
    expect(cellByHeader(files, 1, 'Recorded amount')).toContain('s="2"><v>125.5</v>');
    expect(cellByHeader(files, 1, 'Recorded amount', 3)).toContain('t="inlineStr"');
    expect(cellByHeader(files, 1, 'Recorded amount', 3)).toContain('90071992547409.93');
    expect(cellByHeader(files, 1, 'Vendor')).toContain('t="inlineStr"');
    expect(files.get('xl/worksheets/sheet1.xml')).not.toContain('<f>');
    const csv = new TextDecoder().decode(expenseRegisterExport([record], 'csv', '2026-09'));
    expect(csv).toContain(',125.50,');
    expect(csv).toContain("'=UNTRUSTED()");
    const ordinary = unzip(expenseRegisterExport([record], 'xlsx', '2026-09'));
    expect(cellByHeader(ordinary, 2, 'Recorded total')).toContain('s="2"><v>125.5</v>');
  });

  it('omits reimbursement status until an expense is approved', () => {
    const records = ['draft', 'submitted', 'needs_changes', 'rejected', 'approved'].map(
      (approval_state) => ({
        spent_on: '2026-09-24',
        currency: 'EUR',
        amount_minor: '100',
        vendor: `QA ${approval_state}`,
        who_paid: 'worker',
        approval_state,
        reimbursement_state: 'pending',
        reimbursement_amount_minor: '80',
      }),
    );
    const rows = expenseRegisterRows(records);
    expect(rows.map((row) => row['Reimbursement status'])).toEqual(['', '', '', '', 'pending']);
    expect(rows.map((row) => row['Reimbursement amount'])).toEqual(['', '', '', '', '0.80']);
    expect(rows.map((row) => row['Reimbursed amount'])).toEqual(['', '', '', '', '']);
    const csv = new TextDecoder().decode(expenseRegisterExport(records, 'csv', '2026-09'));
    expect(csv).toContain('QA draft');
    expect(csv).not.toContain('draft,0.80');
    // Amounts are numeric in CSV so spreadsheets can sum them.
    expect(csv).toContain('approved,0.80,,pending');
    expect(csv).toContain(',1.00,worker,');
    expect(csv).not.toContain("'1.00");
    const workbook = unzip(expenseRegisterExport(records, 'xlsx', '2026-09'));
    expect(cellByHeader(workbook, 1, 'Reimbursement status', 2)).not.toContain('pending');
    expect(cellByHeader(workbook, 1, 'Reimbursement status', 6)).toContain('pending');
    expect(cellByHeader(workbook, 1, 'Reimbursement amount', 6)).toContain('<v>0.8</v>');
  });

  it('keeps optional vendor blank and only labels a completed worker reimbursement as paid', () => {
    const ownPaid = {
      spent_on: '2026-09-24',
      currency: 'USD',
      amount_minor: '15000',
      reimbursement_amount_minor: '12500',
      vendor: '',
      category: 'per_diem',
      description: 'Perdiem',
      who_paid: 'worker',
      approval_state: 'approved',
      reimbursement_state: 'reimbursed',
    };
    const delegated = {
      spent_on: ownPaid.spent_on,
      currency: ownPaid.currency,
      amount_minor: ownPaid.amount_minor,
      vendor: ownPaid.vendor,
      category: ownPaid.category,
      description: ownPaid.description,
      who_paid: ownPaid.who_paid,
      approval_state: ownPaid.approval_state,
    };
    const rows = expenseRegisterRows([ownPaid, delegated]);
    expect(rows[0]).toMatchObject({
      Vendor: '',
      'Recorded amount': '150.00',
      'Reimbursement amount': '125.00',
      'Reimbursed amount': '125.00',
    });
    expect(rows[1]).not.toHaveProperty('Reimbursed amount');
    const csv = new TextDecoder().decode(expenseRegisterExport([ownPaid], 'csv', '2026-09'));
    expect(csv).toContain('Recorded amount');
    expect(csv).toContain('Reimbursed amount');
  });

  it('preserves values exceeding spreadsheet precision as literal text', () => {
    const files = unzip(
      xlsxFromSheets([
        {
          name: 'Precision',
          rows: [{ decimal: '12345678901234.56', integer: 1234567890123456 }],
          numericColumns: ['decimal', 'integer'],
        },
      ]),
    );
    expect(cellByHeader(files, 1, 'decimal')).toContain('t="inlineStr"');
    expect(cellByHeader(files, 1, 'decimal')).toContain('12345678901234.56');
    expect(cellByHeader(files, 1, 'integer')).toContain('t="inlineStr"');
    expect(cellByHeader(files, 1, 'integer')).toContain('1234567890123456');
  });

  it('uses explicit CSV numeric columns while neutralizing untrusted text and preserving signed minor units', () => {
    const csv = toCsv(
      [
        {
          amountMinor: '-123',
          identifier: '00123',
          expression: '-1+2',
          exponent: '-1E3',
          formula: '=1+1',
          tabbed: '\tSUM(A1:A2)',
          multiline: '\rmalicious',
        },
      ],
      undefined,
      { numericColumns: ['amountMinor'] },
    );

    expect(csv).toContain('-123');
    expect(csv).toContain("'00123");
    expect(csv).toContain("'-1+2");
    expect(csv).toContain("'-1E3");
    expect(csv).toContain("'=1+1");
    expect(csv).toContain("'\tSUM(A1:A2)");
    expect(csv).toContain("'\rmalicious");
  });

  it('writes real caller monetary cells as numeric major-unit values while exact minor units remain text', () => {
    const bytes = accountingPackXlsx({
      invoiceRegister: [
        {
          invoiceId: 'INV-001',
          currency: 'EUR',
          netMinor: '123456',
          taxMinor: '23456',
          grossMinor: '146912',
        },
        { invoiceId: 'INV-TOO-LARGE', currency: 'EUR', netMinor: '9007199254740993' },
      ],
      collections: [
        {
          paymentId: 'PAY-001',
          currency: 'EUR',
          grossInvoicedMinor: '146912',
          amountCollectedInMonthMinor: '-1200',
          totalCollectedToDateMinor: '120000',
          outstandingMinor: '26912',
        },
      ],
      workerCosts: [
        {
          workerId: 'worker-001',
          currency: 'EUR',
          approvedCompensationMinor: '72000',
          settledCompensationMinor: '70000',
          internalLoadedLaborCostMinor: '80000',
          reimbursementMinor: '2500',
        },
      ],
      expenseRegister: [
        {
          expenseId: 'expense-001',
          currency: 'EUR',
          amountMinor: '2500',
          reimbursementAmountMinor: '2500',
          reimbursedAmountMinor: null,
          companyCostMinor: '2500',
          taxMinor: '500',
          grossMinor: '3000',
          projectCurrency: 'EUR',
          projectCurrencyAmountMinor: '2500',
          billingAmountMinor: '3500',
        },
        {
          expenseId: 'expense-missing-money',
          currency: 'EUR',
          amountMinor: null,
          taxMinor: undefined,
          grossMinor: '',
          projectCurrency: 'EUR',
          projectCurrencyAmountMinor: 'malformed',
          billingAmountMinor: '0',
        },
      ],
    });
    const files = unzip(bytes);

    expect(cellByHeader(files, 1, 'Client invoiced before tax')).toContain('<v>1234.56</v>');
    expect(cellByHeader(files, 1, 'Invoiced before tax (minor units)')).toContain(
      '<is><t>123456</t></is>',
    );
    expect(cellByHeader(files, 1, 'Client invoiced before tax', 3)).toContain('t="inlineStr"');
    expect(cellByHeader(files, 1, 'Invoiced before tax (minor units)', 3)).toContain(
      '9007199254740993',
    );
    expect(cellByHeader(files, 2, 'Payments collected in this period')).toContain('<v>-12</v>');
    expect(cellByHeader(files, 3, 'Calculated worker compensation')).toContain('<v>720</v>');
    expect(cellByHeader(files, 4, 'Amount entered from receipt')).toContain('<v>25</v>');
    expect(cellByHeader(files, 4, 'Calculated worker reimbursement')).toContain('<v>25</v>');
    expect(cellByHeader(files, 4, 'Amount actually reimbursed')).toContain('<t></t>');
    expect(cellByHeader(files, 4, 'Approved company cost')).toContain('<v>25</v>');
    for (const header of [
      'Amount entered from receipt',
      'Recorded tax amount',
      'Receipt amount including tax',
      'Receipt amount in project currency',
    ])
      expect(cellByHeader(files, 4, header, 3)).toContain('<is><t></t></is>');
    expect(cellByHeader(files, 4, 'Calculated amount to charge client', 3)).toContain('<v>0</v>');
    expect(cellByHeader(files, 4, 'Receipt amount (minor units)', 3)).toContain('<is><t></t></is>');
    expect(cellByHeader(files, 4, 'Recorded tax (minor units)', 3)).toContain('<is><t></t></is>');
    expect(cellByHeader(files, 4, 'Receipt gross (minor units)', 3)).toContain('<is><t></t></is>');
    expect(cellByHeader(files, 4, 'Project-currency receipt (minor units)', 3)).toContain(
      '<is><t>malformed</t></is>',
    );
  });

  it('builds a labeled workbook with formatted money, hours, invoices and exact minor units', () => {
    const bytes = projectFinanceXlsx({
      project: {
        project_number: 'C-0001-P-001',
        project_name: 'Commissioning',
        client_number: 'C-0001',
        client_name: 'Northline',
        currency: 'EUR',
        period_start: '2026-08-01',
        period_end: '2026-08-31',
      },
      financial: {
        currency: 'EUR',
        billingModel: 'tm',
        state: 'ready',
        laborRevenueMinor: '123456',
        expenseRevenueMinor: '10000',
        milestoneRevenueMinor: '0',
        revenueCandidateMinor: '133456',
        directLaborCostMinor: '80000',
        travelCostMinor: '2500',
        otherDirectCostMinor: '500',
        approvedCostMinor: '83000',
        workerCompensationMinor: '72000',
        contributionMarginMinor: '50456',
        contributionMarginBps: '3780',
        actualMinutes: 90,
        approvedMinutes: 90,
        billableMinutes: 90,
        invoicedMinor: '100000',
        invoicedGrossMinor: '121000',
        paidMinor: '40000',
        receivableMinor: '81000',
        approvedUnbilledWipMinor: '33456',
        unapprovedWipMinor: '0',
        expenseBudgetMinor: '95050',
        expenseBudgetConsumedBps: '2575',
        alerts: ['MISSING_RATE'],
        reasons: [{ code: 'missing_client_rate', sourceId: 'time-1' }],
        approvedUnbilledSources: [
          {
            sourceType: 'time',
            sourceId: 'time-1',
            amountMinor: '33456',
            workDate: '2026-08-12',
            workerId: 'worker-1',
          },
        ],
        dailyMinimumAdjustments: [
          {
            workerId: 'worker-1',
            workDate: '2026-08-12',
            adjustmentMinutes: 30,
            revenueMinor: '2500',
          },
        ],
      },
      timeEconomics: [
        {
          workerName: 'Alex Worker',
          workDate: '2026-08-12',
          category: 'regular',
          actualMinutes: 90,
          clientBillableMinutes: 90,
          clientRevenueMinor: '123456',
          internalCostMinor: '80000',
          workerCompensationMinor: '72000',
          billabilityState: 'billable',
          approvalState: 'approved',
          billingStatus: 'unlocked',
          invoiceId: null,
        },
      ],
      expenseEconomics: [
        {
          workerName: 'Alex Worker',
          spentOn: '2026-08-13',
          category: 'hotel',
          paidBy: 'worker',
          recordedCurrency: 'EUR',
          recordedAmountMinor: '2500',
          classificationState: 'classified',
          reimbursementAmountMinor: '2500',
          reimbursedAmountMinor: null,
          reimbursementState: 'pending',
          treatment: 'reimbursable',
          costMinor: '2500',
          actualCostMinor: '2500',
          revenueMinor: '10000',
          pendingFinanceRevenueMinor: '0',
          approvalState: 'approved',
          financeApprovalState: 'approved',
          financeProjectionState: 'ready',
        },
        {
          workerName: 'Alex Worker',
          spentOn: '2026-08-14',
          category: 'misc',
          paidBy: 'worker',
          recordedCurrency: 'EUR',
          recordedAmountMinor: '163296',
          classificationState: 'unclassified',
          reimbursementAmountMinor: null,
          reimbursedAmountMinor: null,
          treatment: 'reimbursable',
          costMinor: null,
          actualCostMinor: undefined,
          revenueMinor: '',
          pendingFinanceRevenueMinor: 'malformed',
          approvalState: 'approved',
          financeApprovalState: 'approved',
          financeProjectionState: 'ready',
        },
      ],
      invoices: [
        {
          id: 'invoice-1',
          invoice_number: 'JA-INV-000001',
          stream_type: 'labor',
          state: 'issued',
          period_start: '2026-08-01',
          period_end: '2026-08-31',
          currency: 'EUR',
          total_minor: '121000',
          paid_minor: '40000',
          issued_at: '2026-08-20T00:00:00.000Z',
          due_at: '2026-09-19T00:00:00.000Z',
        },
      ],
      invoiceExpenseLines: [
        {
          invoice_id: 'invoice-1',
          invoice_number: 'JA-INV-000001',
          invoice_state: 'issued',
          expense_id: 'expense-1',
          description: '2026-08-15 · Meal · meals',
          currency: 'EUR',
          amount_minor: '1234',
        },
      ],
      milestones: [
        {
          name: 'FAT',
          due_on: '2026-08-30',
          approval_state: 'approved',
          amount_minor: '50000',
          currency: 'EUR',
        },
      ],
      locale: 'en',
    });

    const files = unzip(bytes);
    expect(sheetNames(files)).toEqual([
      'Summary',
      'Labor',
      'Expenses',
      'Unbilled WIP',
      'Daily minimum',
      'Invoices',
      'Invoice expenses',
      'Milestones',
      'Alerts',
    ]);

    const summary = files.get('xl/worksheets/sheet1.xml') ?? '';
    expect(summary).toContain('Potential labor charges to client');
    expect(summary).toContain('EUR');
    expect(summary).toContain('1,234.56');
    expect(summary).toContain('123456');
    expect(summary).toContain('1.50');
    expect(summary).toContain('37.80%');
    const summaryRows = [...summary.matchAll(/<row r="(\d+)"[^>]*>([\s\S]*?)<\/row>/gu)];
    const expenseBudgetRow = summaryRows.find((row) => row[2]?.includes('Expense budget</t>'));
    const expenseBudgetUsedRow = summaryRows.find((row) =>
      row[2]?.includes('Expense budget consumed</t>'),
    );
    expect(expenseBudgetRow?.[2]).toContain('<v>950.5</v>');
    expect(expenseBudgetUsedRow?.[2]).toContain('25.75%');
    expect(summary).not.toContain('laborRevenueMinor');
    expect(cellByHeader(files, 1, 'Amount in project currency', 11)).toContain('<v>1234.56</v>');
    expect(cellByHeader(files, 1, 'Exact amount in minor units', 11)).toContain(
      '<is><t>123456</t></is>',
    );
    expect(cellByHeader(files, 1, 'Hours', 22)).toContain('<v>1.5</v>');
    expect(cellByHeader(files, 1, 'Percent', 21)).toContain('<v>37.8</v>');
    expect(summary).toMatch(/<col min="4" max="4"[^>]* style="2"\/>/u);
    expect(files.get('xl/styles.xml')).toContain('numFmtId="165"');

    const labor = files.get('xl/worksheets/sheet2.xml') ?? '';
    expect(labor).toContain('Alex Worker');
    expect(labor).toContain('<c r="D2"><v>1.5</v></c>');
    expect(cellByHeader(files, 2, 'Potential amount to charge client')).toContain('<v>1234.56</v>');
    expect(headers(files, 2).join(' ')).not.toMatch(/minutes/i);
    expect(labor).toContain('123456');
    expect(cellByHeader(files, 2, 'Potential amount to charge client')).toContain('<v>1234.56</v>');
    expect(cellByHeader(files, 2, 'Calculated internal labor cost')).toContain('<v>800</v>');
    expect(cellByHeader(files, 2, 'Calculated worker compensation')).toContain('<v>720</v>');

    expect(cellByHeader(files, 3, 'Approved company cost')).toContain('<v>25</v>');
    expect(cellByHeader(files, 3, 'Currency of receipt')).toContain('EUR');
    expect(cellByHeader(files, 3, 'Amount entered from receipt')).toContain('<v>25</v>');
    expect(cellByHeader(files, 3, 'Calculated worker reimbursement')).toContain('<v>25</v>');
    expect(cellByHeader(files, 3, 'Amount actually reimbursed')).toContain('<t></t>');
    expect(cellByHeader(files, 3, 'Receipt amount (minor units)')).toContain('<t>2500</t>');
    expect(cellByHeader(files, 3, 'Finance classification status')).toContain('classified');
    expect(cellByHeader(files, 3, 'Amount entered from receipt', 3)).toContain('<v>1632.96</v>');
    expect(cellByHeader(files, 3, 'Calculated worker reimbursement', 3)).toContain('<t></t>');
    expect(cellByHeader(files, 3, 'Calculated company cost')).toContain('<v>25</v>');
    expect(cellByHeader(files, 3, 'Finance-approved client charge')).toContain('<v>100</v>');
    expect(cellByHeader(files, 3, 'Client charge awaiting finance approval')).toContain('<v>0</v>');
    for (const header of [
      'Approved company cost',
      'Calculated company cost',
      'Finance-approved client charge',
      'Client charge awaiting finance approval',
    ])
      expect(cellByHeader(files, 3, header, 3)).toContain('<is><t></t></is>');
    expect(cellByHeader(files, 3, 'Approved company cost (minor units)', 3)).toContain(
      '<is><t></t></is>',
    );
    expect(cellByHeader(files, 3, 'Calculated company cost (minor units)', 3)).toContain(
      '<is><t></t></is>',
    );
    expect(cellByHeader(files, 3, 'Finance-approved client charge (minor units)', 3)).toContain(
      '<is><t></t></is>',
    );
    expect(cellByHeader(files, 3, 'Pending client charge (minor units)', 3)).toContain(
      '<is><t>malformed</t></is>',
    );
    expect(cellByHeader(files, 4, 'Approved amount not yet invoiced')).toContain('<v>334.56</v>');
    expect(cellByHeader(files, 5, 'Potential client charge from daily minimum')).toContain(
      '<v>25</v>',
    );

    const invoices = files.get('xl/worksheets/sheet6.xml') ?? '';
    expect(invoices).toContain('JA-INV-000001');
    expect(invoices).toContain('<c r="G2" s="2"><v>1210</v></c>');
    expect(cellByHeader(files, 6, 'Expense lines on invoice')).toContain('<v>1</v>');
    expect(cellByHeader(files, 6, 'Expense lines charged to client')).toContain('<v>12.34</v>');
    expect(cellByHeader(files, 6, 'Invoiced expense lines (minor units)')).toContain('<t>1234</t>');
    expect(cellByHeader(files, 6, 'Invoice total including tax')).toContain('<v>1210</v>');
    expect(cellByHeader(files, 6, 'Payments collected')).toContain('<v>400</v>');
    expect(cellByHeader(files, 7, 'Source expense ID')).toContain('expense-1');
    expect(cellByHeader(files, 7, 'Expense amount on invoice')).toContain('<v>12.34</v>');
    expect(cellByHeader(files, 8, 'Milestone amount to charge client')).toContain('<v>500</v>');

    const alerts = files.get('xl/worksheets/sheet9.xml') ?? '';
    expect(alerts).toContain('MISSING_RATE');
    expect(alerts).toContain('missing_client_rate');
    expect(alerts).toContain('time-1');
  });

  it('keeps empty detail sheets header-only and localizes sheet names', () => {
    const bytes = projectFinanceXlsx({
      project: {
        project_number: 'C-0002-P-001',
        project_name: 'Empty',
        currency: 'EUR',
        period_start: '2026-08-01',
        period_end: '2026-08-31',
      },
      financial: { currency: 'EUR', laborRevenueMinor: '0', contributionMarginBps: '0' },
      timeEconomics: [],
      expenseEconomics: [],
      locale: 'es',
    });
    const files = unzip(bytes);
    expect(sheetNames(files)).toContain('Resumen');
    expect(sheetNames(files)).toContain('Mano de obra');
    expect(sheetNames(files)).toContain('Facturas');
    expect(files.get('xl/worksheets/sheet2.xml')).toContain('Horas registradas');
  });

  it.each(['en', 'es', 'pt'] as const)(
    'localizes all nine controlled sheet headers and summary copy in %s while preserving source and exact cells',
    (locale) => {
      const snapshot = {
        project: {
          project_number: 'QA-0001',
          // Deliberate caption collisions must remain literal source values.
          project_name: 'Invoice number',
          client_name: 'Worker',
          currency: 'USD',
          period_start: '2026-09-01',
          period_end: '2026-09-30',
        },
        financial: {
          currency: 'USD',
          billingModel: 'tm',
          forecastBasis: 'Project name',
          laborRevenueMinor: '125',
          actualMinutes: 165,
          approvedUnbilledSources: [
            {
              sourceType: 'expense',
              sourceId: 'source',
              spentOn: '2026-09-30',
              workerId: 'worker',
              amountMinor: '125',
            },
          ],
          dailyMinimumAdjustments: [
            {
              workerId: 'worker',
              workDate: '2026-09-30',
              adjustmentMinutes: 15,
              revenueMinor: '125',
            },
          ],
          reasons: [{ code: 'missing_client_rate', sourceId: 'source' }],
        },
        timeEconomics: [
          {
            worker_name: 'Worker',
            work_date: '2026-09-30',
            category: 'regular',
            actualMinutes: 165,
            clientRevenueMinor: '125',
            billabilityState: 'billable',
            approvalState: 'approved',
          },
        ],
        expenseEconomics: [
          {
            id: 'expense',
            workerName: 'Worker',
            spentOn: '2026-09-30',
            category: 'meals',
            description: 'Due date',
            paidBy: 'worker',
            recordedCurrency: 'USD',
            recordedAmountMinor: '9007199254740993',
            financeApprovalState: 'pending_review',
            classificationState: 'unclassified',
            financeProjectionState: 'missing_rate',
            approvalState: 'approved',
          },
        ],
        invoices: [
          {
            id: 'invoice',
            invoice_number: 'QA-001',
            stream_type: 'expense',
            state: 'issued',
            currency: 'USD',
            total_minor: '361',
            period_start: '2026-10-01',
            period_end: '2026-10-31',
            issued_at: '2026-09-30T01:19:21.091Z',
            due_at: '2026-10-30T01:19:21.091Z',
            paid_minor: '0',
          },
        ],
        invoiceExpenseLines: [
          {
            invoice_id: 'invoice',
            invoice_number: 'QA-001',
            invoice_state: 'issued',
            expense_id: 'expense',
            description: '=Invoice number',
            currency: 'USD',
            amount_minor: '361',
          },
        ],
        milestones: [
          {
            name: 'Milestone',
            due_on: '2026-10-31',
            approval_state: 'approved',
            amount_minor: '125',
          },
        ],
      };
      const before = JSON.stringify(snapshot);
      const english = unzip(projectFinanceXlsx({ ...snapshot, locale: 'en' }));
      const localized = unzip(projectFinanceXlsx({ ...snapshot, locale }));
      const firstHeaders = {
        en: [
          'Section',
          'Worker',
          'Expense record ID',
          'Record type',
          'Worker ID',
          'Invoice number',
          'Invoice number',
          'Milestone',
          'Finance alert code',
        ],
        es: [
          'Sección',
          'Trabajador',
          'ID del registro de gasto',
          'Tipo de registro',
          'ID del trabajador',
          'Número de factura',
          'Número de factura',
          'Hito',
          'Código de alerta financiera',
        ],
        pt: [
          'Seção',
          'Colaborador',
          'ID do registro de despesa',
          'Tipo de registro',
          'ID do colaborador',
          'Número da fatura',
          'Número da fatura',
          'Marco',
          'Código do alerta financeiro',
        ],
      };
      for (let sheet = 1; sheet <= 9; sheet++) {
        const baseline = headers(english, sheet);
        const actual = headers(localized, sheet);
        expect(actual).toHaveLength(baseline.length);
        expect(actual[0]).toBe(firstHeaders[locale][sheet - 1]);
        if (locale !== 'en')
          for (let column = 0; column < actual.length; column++)
            expect(actual[column], `sheet${sheet} column${column}: ${baseline[column]}`).not.toBe(
              baseline[column],
            );
        // Every numeric/date value and its cell reference/style remain exact.
        const numeric = (xml: string) =>
          [...xml.matchAll(/<c r="[^"]+"(?: s="[^"]+")?><v>[^<]*<\/v><\/c>/g)].map(
            (match) => match[0],
          );
        expect(numeric(localized.get(`xl/worksheets/sheet${sheet}.xml`) ?? '')).toEqual(
          numeric(english.get(`xl/worksheets/sheet${sheet}.xml`) ?? ''),
        );
      }
      const summary = localized.get('xl/worksheets/sheet1.xml') ?? '';
      if (locale !== 'en') {
        const sourceSummary = english.get('xl/worksheets/sheet1.xml') ?? '';
        for (const row of sourceSummary.matchAll(/<row r="(\d+)"[^>]*>/g)) {
          const number = Number(row[1]);
          if (number === 1) continue;
          expect(cellXml(localized, 1, `B${number}`)).not.toBe(cellXml(english, 1, `B${number}`));
          if (cellXml(english, 1, `A${number}`).includes('How to read this file'))
            expect(cellXml(localized, 1, `C${number}`)).not.toBe(cellXml(english, 1, `C${number}`));
        }
      }
      expect(summary).toContain(
        locale === 'es'
          ? 'Posibles cargos de mano de obra al cliente'
          : locale === 'pt'
            ? 'Possíveis cobranças de mão de obra ao cliente'
            : 'Potential labor charges to client',
      );
      expect(summary).toContain(
        locale === 'es'
          ? 'Cómo leer este archivo'
          : locale === 'pt'
            ? 'Como ler este arquivo'
            : 'How to read this file',
      );
      expect(summary).toContain(
        locale === 'es'
          ? 'no es prueba de pago.'
          : locale === 'pt'
            ? 'não é comprovante de pagamento.'
            : 'it is not proof of payment.',
      );
      expect(summary).toContain('<t>Invoice number</t>');
      expect(summary).toContain('<t>Project name</t>');
      expect(cellXml(localized, 2, 'A2')).toContain('<t>Worker</t>');
      // Review 2026-11-29 (#26): stored codes in the file language; free text stays literal.
      const word = (en: string, es: string, pt: string) =>
        locale === 'es' ? es : locale === 'pt' ? pt : en;
      expect(cellXml(localized, 3, 'D2')).toContain(
        `<t>${word('meals', 'Comidas', 'Refeições')}</t>`,
      );
      expect(cellXml(localized, 3, 'E2')).toContain('<t>Due date</t>');
      expect(cellXml(localized, 3, 'F2')).toContain(
        `<t>${word('worker', 'El trabajador', 'O trabalhador')}</t>`,
      );
      expect(cellXml(localized, 2, 'C2')).toContain(
        `<t>${word('regular', 'Trabajo', 'Trabalho')}</t>`,
      );
      expect(localized.get('xl/worksheets/sheet2.xml')).toContain(
        `<t>${word('billable', 'Facturable', 'Faturável')}</t>`,
      );
      expect(localized.get('xl/worksheets/sheet3.xml')).toContain(
        `<t>${word('unclassified', 'Sin clasificar', 'Não classificado')}</t>`,
      );
      expect(summary).toContain(`<t>${word('tm', 'Tiempo y materiales', 'Tempo e materiais')}</t>`);
      expect(localized.get('xl/worksheets/sheet3.xml')).toContain('<t>9007199254740993</t>');
      expect(localized.get('xl/worksheets/sheet3.xml')).toContain('<t>pending_review</t>');
      expect(cellXml(localized, 6, 'K2')).toContain('2026-09-30T01:19:21.091Z');
      expect(cellXml(localized, 6, 'L2')).toContain('2026-10-30T01:19:21.091Z');
      expect(cellXml(localized, 7, 'E2')).toContain('=Invoice number');
      expect(cellXml(localized, 8, 'A2')).toContain('<t>Milestone</t>');
      expect(cellXml(localized, 9, 'A2')).toContain('<t>missing_client_rate</t>');
      expect(cellXml(localized, 9, 'B2')).toContain('<t>source</t>');
      for (const [path, xml] of localized)
        if (path.startsWith('xl/worksheets/')) expect(xml).not.toContain('<f>');
      expect(sheetNames(localized)).toContain(
        locale === 'es' ? 'Mínimo diario' : locale === 'pt' ? 'Mínimo diário' : 'Daily minimum',
      );
      if (locale === 'pt') {
        expect(sheetNames(localized)).toContain('Mão de obra');
        expect(sheetNames(localized)).toContain('WIP não faturado');
        expect(summary).toContain('Faturamento e cobrança');
        expect(summary).toContain('Previsão');
      }
      if (locale === 'es') {
        expect(summary).toContain('Economía del proyecto');
        expect(summary).toContain('Facturación y cobro');
        expect(summary).toContain('Previsión');
      }
      expect(JSON.stringify(snapshot)).toBe(before);
    },
  );

  it('puts every stored expense billing treatment in words in ES/PT (review 2026-11-29 #26)', () => {
    for (const code of [
      'reimbursable_at_cost',
      'reimbursable_plus_markup',
      'all_in',
      'internal_non_billable',
      'client_direct',
      'allowance_per_diem',
      'informational',
    ]) {
      expect(translateFinanceExportValue('treatment', code, 'en')).toBe(code);
      for (const locale of ['es', 'pt'] as const)
        expect(translateFinanceExportValue('treatment', code, locale)).not.toBe(code);
    }
    expect(translateFinanceExportValue('treatment', 'internal_non_billable', 'es')).toBe(
      'No se cobra al cliente',
    );
  });
});

describe('project finance XLSX: R4 finance engine (plan 08 section 12)', () => {
  const base = {
    project: {
      project_number: 'KHS-009',
      project_name: 'Al Jomaih',
      currency: 'EUR',
      period_start: '2026-11-27',
      period_end: '2026-12-02',
    },
    financial: { currency: 'EUR', laborRevenueMinor: '367500', contributionMarginBps: '4204' },
    timeEconomics: [],
    expenseEconomics: [],
  };
  const economics = {
    totals: {
      incomeMinor: '367500',
      costMinor: '213000',
      profitMinor: '154500',
      marginBps: '4204',
      overheadMinor: null,
      profitAfterOverheadMinor: null,
    },
    lines: [
      {
        date: '2026-11-29',
        side: 'cost',
        kind: 'hours',
        workerName: 'Izac Andrade',
        name: null,
        quantity: '659',
        unit: 'minute',
        unitMinor: '3000',
        amountMinor: '32950',
        currency: 'EUR',
        convertedMinor: '32950',
        convertedCurrency: 'EUR',
        rate: null,
        rateDate: null,
        state: 'estimate',
      },
    ],
  };

  it('keeps every existing sheet byte-identical and appends the lines sheet', () => {
    const before = unzip(projectFinanceXlsx({ ...base, locale: 'en' }));
    const after = unzip(projectFinanceXlsx({ ...base, locale: 'en', economics }));
    const names = sheetNames(after);
    expect(names.at(-1)).toBe('Income and cost lines');
    expect(names.slice(0, -1)).toEqual(sheetNames(before));
    // Sheets 2..n (details) are unchanged; the summary only gains rows at its end.
    for (let index = 2; index <= sheetNames(before).length; index += 1)
      expect(after.get(`xl/worksheets/sheet${index}.xml`)).toBe(before.get(`xl/worksheets/sheet${index}.xml`));
    const summaryBefore = before.get('xl/worksheets/sheet1.xml')!;
    const summaryAfter = after.get('xl/worksheets/sheet1.xml')!;
    const rowsBefore = summaryBefore.match(/<row [^>]*>.*?<\/row>/gsu) ?? [];
    const rowsAfter = summaryAfter.match(/<row [^>]*>.*?<\/row>/gsu) ?? [];
    expect(rowsAfter.slice(0, rowsBefore.length)).toEqual(rowsBefore);
    const appended = rowsAfter.slice(rowsBefore.length).join('');
    for (const metric of ['Income', 'Cost', 'Profit', 'Margin']) expect(appended).toContain(`<t>${metric}</t>`);
    expect(appended).toContain('154500');
    expect(appended).not.toContain('Profit after overhead');
    const lines = after.get(`xl/worksheets/sheet${names.length}.xml`)!;
    expect(lines).toContain('Izac Andrade');
    expect(lines).toContain('10.98');
    expect(lines).toContain('Estimate');
  });

  it('adds Overhead and Profit after overhead when the switch is on, in es and pt', () => {
    const on = {
      ...economics,
      totals: { ...economics.totals, overheadMinor: '5000', profitAfterOverheadMinor: '149500' },
    };
    const es = unzip(projectFinanceXlsx({ ...base, locale: 'es', economics: on }));
    expect(sheetNames(es).at(-1)).toBe('Líneas de ingresos y costes');
    expect(es.get('xl/worksheets/sheet1.xml')).toContain('Ganancia después de gastos generales');
    const pt = unzip(projectFinanceXlsx({ ...base, locale: 'pt', economics: on }));
    expect(sheetNames(pt).at(-1)).toBe('Linhas de receita e custo');
    expect(pt.get(`xl/worksheets/sheet${sheetNames(pt).length}.xml`)).toContain('Estimativa');
  });
});
