import { DatabaseSync } from 'node:sqlite';
import { projectFingerprints } from '../../apps/portal/src/lib/server/home-project-finance.ts';
import { recordSettledExpenseEntitlementCorrection } from '../../packages/database/src/domains/expenses/settled-expense-correction.ts';
import { readCashMovements } from '../../apps/portal/src/lib/server/cash-calendar.ts';
import { workerPayOutstanding } from '../../apps/portal/src/lib/server/worker-pay-outstanding.ts';
import { afterEach, describe, expect, it } from 'vitest';
import { quickInvoiceCreate, quickInvoicePreview } from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import {
  currentExpenseSql,
  cancelInvoiceAndPrepareReplacement,
  cancelInvoicePreview,
  ExpenseInvoiceSettingsRepository,
  OwnerExpenseControls,
  financeBreakdown,
  financeLines,
  financeSummary,
  totalsOf,
  totalsJson,
  BREAKDOWN_BY,
  type EconomicLine,
} from '@ja/database';
import {
  AL_JOMAIH_ENTRIES,
  closeFinanceEngineFixture,
  createFinanceEngineFixture,
  type FinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

/**
 * R4-RC (plan 16 section 9.1): the engine reproduces the real KHS figures of plan 08
 * section 9 and every figure is a sum of the same lines.
 */
const fixtures: FinanceEngineFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeFinanceEngineFixture));

function setup(options: Parameters<typeof createFinanceEngineFixture>[0] = {}) {
  const f = createFinanceEngineFixture(options);
  fixtures.push(f);
  return f;
}

const sum = (lines: readonly EconomicLine[], side: 'income' | 'cost') =>
  lines
    .filter((line) => line.side === side && line.basis !== 'outside' && line.kind !== 'overhead')
    .reduce((total, line) => total + BigInt(line.convertedMinor ?? '0'), 0n);

function alJomaih(f: FinanceEngineFixture, options: { payRounding: boolean }) {
  f.setup({ roundHoursUp: true, ...(options.payRounding ? { roundPaidHoursUp: true } : {}) });
  f.perDiem('5000', '4000');
  for (const [date, category, minutes] of AL_JOMAIH_ENTRIES) f.time(date, minutes, category);
}

describe('independent expense recovery and worker refunds', () => {
  it('records an explicitly repeated customer charge as new income with one receipt and one worker reimbursement', () => {
    const f = setup();
    f.setup({});
    const receipt = f.expense('2026-11-09', 'EUR', 10000n, { classify: 10000n });
    f.sqlite.prepare(`UPDATE expense SET commercial_classification_state='classified',
      expense_policy_required=0,reimbursement_override=1,reimbursement_amount_minor=10000,
      reimbursement_state='pending' WHERE id=?`).run(receipt);
    const original = f.issue('2026-11-09', '2026-11-09');
    const readOriginal = () => f.sqlite.prepare(`SELECT i.state,i.invoice_number,i.subtotal_minor,i.total_minor,
      line.id,line.snapshot_json FROM invoice i JOIN invoice_line line ON line.invoice_id=i.id
      WHERE i.id=? AND line.source_type='expense' AND line.source_id=?`).get(original, receipt)!;
    const originalLine = readOriginal();
    const ctx = { sqlite: f.sqlite, repository: f.repository, v3: f.v3, principal: f.finance } as Parameters<typeof quickInvoicePreview>[0];
    const scope = { projectId: f.project.id, billingRuleId: f.billing().id, periodStart: '2026-11-12', periodEnd: '2026-11-12', customDates: true };
    const repeat = { ...scope, repeatCharges: [{ invoiceId: original, revision: 1, lineId: String(originalLine.id),
      confirmed: true as const, reason: 'Separately agreed second customer charge' }] };
    const originalBalance = BigInt(f.v3.projectFinance(f.finance, f.project.id).receivableMinor);
    expect(quickInvoicePreview(ctx, scope).subtotalMinor).toBe('0');
    const preview = quickInvoicePreview(ctx, repeat);
    expect(preview.subtotalMinor).toBe('10000');
    const created = quickInvoiceCreate(ctx, { ...repeat, expectedTotalMinor: preview.totalMinor, requestKey: 'repeat-income-only' });
    if (!created.ok) throw new Error(created.reason);
    expect(created.invoiceId).not.toBe(original);
    const retry = quickInvoiceCreate(ctx, { ...repeat, expectedTotalMinor: preview.totalMinor, requestKey: 'repeat-income-only' });
    expect(retry).toMatchObject({ok:true, invoiceId:created.invoiceId, created:false});
    expect(() => quickInvoiceCreate(ctx, { ...repeat, repeatCharges: [{...repeat.repeatCharges[0]!, reason:'Changed request'}], expectedTotalMinor: preview.totalMinor, requestKey:'repeat-income-only' })).toThrow(/request key/i);
    const savedLine = f.sqlite.prepare("SELECT snapshot_json FROM invoice_line WHERE invoice_id=? AND source_type='repeat_expense'").get(created.invoiceId)!;
    expect(JSON.parse(String(savedLine.snapshot_json))).toMatchObject({confirmedBy:f.finance.userId, repeatedFrom:{
      invoiceId:original, revision:1, lineId:String(originalLine.id), amountMinor:'10000', reason:'Separately agreed second customer charge'}});
    expect(() => quickInvoicePreview(ctx, {...repeat, repeatCharges: [repeat.repeatCharges[0]!, repeat.repeatCharges[0]!] })).toThrow(/more than once/);
    expect(() => quickInvoicePreview(ctx, {...repeat, repeatCharges: [{...repeat.repeatCharges[0]!, revision:999}] })).toThrow(/current invoice/);
    expect(() => quickInvoicePreview(ctx, {...repeat, repeatCharges: [{...repeat.repeatCharges[0]!, invoiceId:created.invoiceId}] })).toThrow(/current invoice/);
    expect(() => quickInvoicePreview(ctx, {...repeat, repeatCharges: [{...repeat.repeatCharges[0]!, confirmed:false as unknown as true}] })).toThrow(/confirm/i);

    expect(f.v3.projectFinance(f.finance, f.project.id).receivableMinor).toBe(originalBalance.toString());
    f.repository.approveInvoiceDraft(f.finance, created.invoiceId);
    f.repository.issueInvoice(f.finance, created.invoiceId, 'en');
    expect(readOriginal()).toEqual(originalLine);
    const issued = f.v3.projectFinance(f.finance, f.project.id);
    expect(issued.receivableMinor).toBe((originalBalance + BigInt(preview.totalMinor)).toString());
    expect(issued.paidMinor).toBe('0');
    expect(f.sqlite.prepare("SELECT COUNT(*) n FROM expense WHERE project_id=?").get(f.project.id)?.n).toBe(1);
    expect(f.sqlite.prepare("SELECT invoice_id FROM invoice_source WHERE source_type='expense' AND source_id=?").all(receipt))
      .toEqual([{ invoice_id: original }]);
    expect(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_internal_cost_snapshot WHERE invoice_id=?").get(created.invoiceId)?.n).toBe(0);
    expect(f.sqlite.prepare('SELECT reimbursement_amount_minor, reimbursement_state FROM expense WHERE id=?').get(receipt))
      .toEqual({ reimbursement_amount_minor: 10000, reimbursement_state: 'pending' });
    const lines = f.engine().projectEconomics(f.project.id, '2026-11-01', '2026-11-30', f.finance).lines;
    expect(totalsJson(totalsOf(lines, 'EUR'))).toMatchObject({ incomeMinor: '20000', costMinor: '10000', profitMinor: '10000' });
    expect(quickInvoicePreview(ctx, { ...scope, periodStart: '2026-11-13', periodEnd: '2026-11-13' }).subtotalMinor).toBe('0');
    const arrangement = new ExpenseInvoiceSettingsRepository(f.sqlite,f.repository).setProjectMode(f.owner,{
      projectId:f.project.id, mode:'separate',
    });
    const date = arrangement.effectiveFrom!;
    const expenseOnly = quickInvoicePreview(ctx,{projectId:f.project.id,periodStart:date,periodEnd:date,
      customDates:true,repeatCharges:repeat.repeatCharges});
    expect(expenseOnly).toMatchObject({state:'ready',stream:{streamType:'expense'},subtotalMinor:'10000'});
    const cancellation = cancelInvoicePreview(f.sqlite, f.finance, created.invoiceId);
    cancelInvoiceAndPrepareReplacement(f.sqlite, f.finance, created.invoiceId, {
      expectedVersion: cancellation.version, expectedRevision: cancellation.revision,
      idempotencyKey: 'cancel-income-only-repeat',
    });
    expect(readOriginal()).toEqual(originalLine);
    expect(f.v3.projectFinance(f.finance, f.project.id).receivableMinor).toBe(originalBalance.toString());
    expect(f.sqlite.prepare("SELECT invoice_id FROM invoice_source WHERE source_type='expense' AND source_id=?").all(receipt))
      .toEqual([{invoice_id:original}]);
    expect(totalsJson(totalsOf(f.engine().projectEconomics(f.project.id, '2026-11-01', '2026-11-30', f.finance).lines, 'EUR')))
      .toMatchObject({incomeMinor:'10000', costMinor:'10000', profitMinor:'0'});
  });

  it('reads legacy receipt amounts before quantity and revision tracking exist', () => {
    const sqlite = new DatabaseSync(':memory:');
    try {
      sqlite.exec(
        "CREATE TABLE expense(id TEXT,amount_minor INTEGER); INSERT INTO expense VALUES('legacy',10000)",
      );
      expect(
        sqlite.prepare('SELECT amount_minor,quantity FROM ' + currentExpenseSql(sqlite)).get(),
      ).toEqual({ amount_minor: 10000, quantity: null });
    } finally {
      sqlite.close();
    }
  });
  it('replaces issued company receipt costs and preserves the invoiced amount and customer cash', () => {
    const f = setup();
    f.setup({});
    const date = '2026-11-09';
    const receipt = f.expense(date, 'EUR', 10000n, { classify: 10000n });
    f.sqlite
      .prepare("UPDATE expense SET who_paid='company',reimbursement_amount_minor=0 WHERE id=?")
      .run(receipt);
    const invoice = f.issue(date, date);
    f.repository.recordPayment(f.finance, {
      invoiceId: invoice,
      amountMinor: 2500n,
      currency: 'EUR',
      receivedAt: new Date().toISOString(),
      reference: 'Customer remittance',
      idempotencyKey: 'correct-company-cash',
    });
    const controls = new OwnerExpenseControls(f.sqlite);
    const frozen = () =>
      f.sqlite.prepare('SELECT * FROM invoice_line WHERE invoice_id=? ORDER BY id').all(invoice);
    const issuedLines = frozen();
    const before = f.v3.projectFinance(f.finance, f.project.id);
    function expectCost(amount: number) {
      const current = f.v3.projectFinance(f.finance, f.project.id);
      expect(current).toMatchObject({
        expenseCostMinor: String(amount),
        paidMinor: '2500',
        receivableMinor: before.receivableMinor,
      });
      const lines = f.engine().projectEconomics(f.project.id, date, date, f.finance).lines;
      expect(totalsJson(totalsOf(lines, 'EUR'))).toMatchObject({
        incomeMinor: '10000',
        costMinor: String(amount),
      });
      expect(frozen()).toEqual(issuedLines);
      return lines;
    }
    expectCost(10000);
    const fingerprint = () => projectFingerprints(f.sqlite).get(f.project.id);
    const first = fingerprint();
    const edited = controls.editExpense(f.owner, {
      expenseId: receipt,
      version: controls.status(f.owner, receipt).version,
      spentOn: date,
      category: 'ground_transport',
      vendor: 'Vendor',
      description: 'Reconciled taxi receipt',
      amountMinor: 12000,
      quantity: 3,
      unitAmountMinor: 4000,
      reason: '',
    });
    expect(fingerprint()).not.toBe(first);
    expect(expectCost(12000)).toContainEqual(
      expect.objectContaining({
        kind: 'company_expense',
        amountMinor: '12000',
        quantity: '3',
        unitMinor: '4000',
      }),
    );
    const second = fingerprint();
    controls.manageExpense(f.owner, {
      expenseId: receipt,
      version: edited.version,
      operation: 'delete',
      reason: '',
    });
    expect(fingerprint()).not.toBe(second);
    expectCost(0);
    expect(
      f.sqlite.prepare('SELECT amount_minor,invoice_id FROM expense WHERE id=?').get(receipt),
    ).toEqual({ amount_minor: 10000, invoice_id: invoice });
  });

  it('reconciles an issued receipt correction independently from worker cash and customer collections', () => {
    const f = setup();
    f.setup({});
    const date = '2026-11-09';
    const receipt = f.expense(date, 'EUR', 10000n, { classify: 10000n });
    f.sqlite.prepare("UPDATE expense SET commercial_classification_state='classified' WHERE id=?").run(receipt);
    f.v3.recordReimbursement(f.finance, {expenseId:receipt,reference:'Paid employee transfer'});
    const invoice = f.issue(date,date);
    f.repository.recordPayment(f.finance,{invoiceId:invoice,amountMinor:2500n,currency:'EUR',
      receivedAt:new Date().toISOString(),reference:'Customer remittance',idempotencyKey:'correction-cash'});
    const before = f.v3.projectFinance(f.finance,f.project.id);
    const version = Number(f.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(receipt)!.version);
    const change = (target: string, user=f.owner.userId, expected=version) =>
      recordSettledExpenseEntitlementCorrection(f.sqlite,{expenseId:receipt,expectedVersion:expected,correctedMinor:target,actorUserId:user});
    expect(()=>change('5000',f.finance.userId)).toThrow(/owner/i);
    expect(()=>change('5000',f.owner.userId,version-1)).toThrow(/changed/i);
    const controls = new OwnerExpenseControls(f.sqlite);
    for (const [target,payable,recoverable] of [['14000','4000','0'],['7000','0','3000'],['0','0','10000']]) {
      const prior = controls.status(f.owner,receipt);
      const input = {expenseId:receipt,version:prior.version,spentOn:date,category:'ground_transport',vendor:'Vendor',
        description:'Expense 2026-11-09 10000',correctedReimbursementMinor:target,reason:''};
      expect(controls.editExpense(f.owner,input)).toMatchObject({version:prior.version+1,changedFields:['worker_reimbursement_entitlement']});
      expect(() => controls.editExpense(f.owner,input)).toThrow();
      expect(controls.status(f.owner,receipt).workerEntitlement).toMatchObject({currency:'EUR',paidMinor:'10000',entitlementMinor:target,payableMinor:payable,recoverableMinor:recoverable});
      expect(f.v3.projectFinance(f.finance,f.project.id)).toMatchObject({paidMinor:'2500',receivableMinor:before.receivableMinor,expenseCostMinor:target});
      const detail = f.repository.listWorkerStatementExpenses(f.worker,date,date);
      expect(detail).toEqual([expect.objectContaining({reimbursementAmountMinor:target,reimbursementState:'reimbursed',
        settlementCorrection:expect.objectContaining({paidMinor:'10000',payableMinor:payable,recoverableMinor:recoverable})})]);
      expect(workerPayOutstanding([], detail)).toEqual([expect.objectContaining({currency:'EUR',reimbursementMinor:payable,...(recoverable==='0'?{}:{recoverableMinor:recoverable})})]);
      expect(f.v3.workerPay(f.worker,date,date).approvedReimbursementMinor).toBe(target);
      expect(f.sqlite.prepare('SELECT reimbursement_reference,CAST(reimbursement_amount_minor AS TEXT) paid FROM expense WHERE id=?').get(receipt))
        .toEqual({reimbursement_reference:'Paid employee transfer',paid:'10000'});
      const cash=readCashMovements({...f,principal:f.finance}).filter(line=>line.sourceId===receipt);
      expect(cash.filter(line=>line.basis==='actual')).toEqual([expect.objectContaining({amountMinor:'-10000'})]);
      expect(cash.filter(line=>line.basis==='expected')).toEqual([expect.objectContaining({amountMinor:(BigInt(recoverable)-BigInt(payable)).toString()})]);
      const economics=f.engine().projectEconomics(f.project.id,date,date,f.finance);
      expect(totalsJson(totalsOf(economics.lines,'EUR'))).toMatchObject({incomeMinor:'10000',costMinor:target});
    }
  });

  it('reopens the corrected entitlement only after an evidenced return and preserves the two actual transfers', () => {
    const f=setup();
    f.setup({});
    const date='2026-11-09';
    const receipt=f.expense(date,'EUR',10000n,{classify:10000n});
    f.sqlite.prepare("UPDATE expense SET commercial_classification_state='classified' WHERE id=?").run(receipt);
    f.v3.recordReimbursement(f.finance,{expenseId:receipt,reference:'Initial transfer'});
    const controls=new OwnerExpenseControls(f.sqlite);
    const input={expenseId:receipt,spentOn:date,category:'ground_transport',vendor:'Vendor',description:'Expense 2026-11-09 10000',reason:''};
    controls.editExpense(f.owner,{...input,version:controls.status(f.owner,receipt).version,correctedReimbursementMinor:'7000'});
    const status=controls.status(f.owner,receipt);
    controls.recordReturnedReimbursement(f.owner,{expenseId:receipt,version:status.version,reason:'',
      reference:'Return confirmed by bank',returnedOn:status.returnableReimbursement!.paidOn});
    const cash=()=>readCashMovements({...f,principal:f.finance}).filter(line=>line.sourceId===receipt);
    expect(cash().filter(row=>row.basis==='actual').map(row=>row.amountMinor).sort()).toEqual(['-10000','10000']);
    expect(cash().filter(row=>row.basis==='expected')).toEqual([expect.objectContaining({amountMinor:'-7000'})]);
    expect(()=>f.v3.recordReimbursement(f.finance,{expenseId:receipt,reference:'Initial transfer'})).toThrow(/returned/i);
    const pay=()=>f.v3.recordReimbursement(f.finance,{expenseId:receipt,reference:'Corrected transfer'});
    expect(pay()).toMatchObject({amountMinor:'7000'});
    expect(pay()).toMatchObject({amountMinor:'7000'});
    expect(cash().filter(row=>row.basis==='actual').map(row=>row.amountMinor).sort()).toEqual(['-10000','-7000','10000']);
    expect(cash().filter(row=>row.basis==='expected')).toEqual([]);
  });

  it('keeps a settled USD reimbursement and its verified cost when the receipt is corrected into EUR', () => {
    const f=setup();
    f.setup({});
    const date='2026-11-09';
    const receipt=f.expense(date,'USD',10000n,{classify:8900n});
    f.sqlite.prepare("UPDATE expense SET commercial_classification_state='classified' WHERE id=?").run(receipt);
    f.v3.recordReimbursement(f.finance,{expenseId:receipt,reference:'Paid USD 100'});
    const controls=new OwnerExpenseControls(f.sqlite);
    const status=controls.status(f.owner,receipt);
    controls.editExpense(f.owner,{expenseId:receipt,version:status.version,spentOn:date,category:'ground_transport',
      vendor:'Vendor',description:'Corrected EUR receipt',currency:'EUR',amountMinor:6000,reason:''});
    const result=f.v3.projectFinance(f.finance,f.project.id);
    expect(result.expenseEconomics).toEqual([expect.objectContaining({recordedCurrency:'EUR',recordedAmountMinor:'6000',
      reimbursementCurrency:'USD',reimbursementAmountMinor:'10000',reimbursedAmountMinor:'10000',costMinor:'8900'})]);
    expect(f.engine().projectEconomics(f.project.id,date,date,f.finance).lines.filter(line=>line.kind==='expense_refund'))
      .toEqual([expect.objectContaining({amountMinor:'10000',currency:'USD',convertedMinor:'8900'})]);
    const transfers=readCashMovements({...f,principal:f.finance}).filter(line=>line.sourceId===receipt);
    expect(transfers).toEqual([expect.objectContaining({currency:'USD',amountMinor:'-10000',basis:'actual'})]);
    expect(f.repository.listWorkerStatementExpenses(f.worker,date,date)).toEqual([
      expect.objectContaining({currency:'USD',reimbursementAmountMinor:'10000'})]);
  });

  it('keeps customer recovery, worker cost, and outstanding cash separate', () => {
    const f = setup();
    f.setup({});
    const charged = f.expense('2026-11-09', 'USD', 10000n, { classify: 8900n });
    const internal = f.expense('2026-11-10', 'EUR', 10500n, { refundOnly: 10500n });
    const classify = f.sqlite.prepare(`
      UPDATE expense SET commercial_classification_state='classified', expense_policy_required=0,
        reimbursement_override=?, reimbursement_amount_minor=?, reimbursement_state=? WHERE id=?
    `);
    classify.run(0, 0, 'not_applicable', charged);
    classify.run(1, 10500, 'pending', internal);

    const economics = () => totalsJson(totalsOf(
      f.engine().projectEconomics(f.project.id, '2026-11-09', '2026-11-10', f.finance).lines, 'EUR',
    ));
    const expected = { incomeMinor: '8900', costMinor: '10500', profitMinor: '-1600' };
    expect(economics()).toMatchObject(expected);
    const project = () => f.v3.projectFinance(f.finance, f.project.id);
    expect(project()).toMatchObject({
      expenseRevenueMinor: '8900', expenseCostMinor: '10500', paidMinor: '0', receivableMinor: '0',
    });
    const original = f.sqlite.prepare('SELECT billing_model FROM project WHERE id=?').get(f.project.id)!;
    // A fixed price covers labor; separately recoverable expenses still appear as income.
    f.sqlite.prepare("UPDATE project SET billing_model='all_in', fixed_price_minor=30000 WHERE id=?").run(f.project.id);
    expect(project().revenueCandidateMinor).toBe('38900');
    expect(f.engine().projectEconomics(f.project.id, '2026-11-09', '2026-11-10', f.finance).lines)
      .toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'expense_recharge', amountMinor: '8900' })]));
    f.sqlite.prepare('UPDATE project SET billing_model=?, fixed_price_minor=NULL WHERE id=?').run(original.billing_model!, f.project.id);
    expect(f.v3.listReimbursementQueue(f.finance, f.project.id).map((row) => row.id)).toEqual([internal]);
    expect(() => f.v3.recordReimbursement(f.finance, { expenseId: charged, reference: 'No refund' }))
      .toThrow(/reimbursement is required/i);
    const invoiceId = f.issue('2026-11-09', '2026-11-10');
    const before = project();
    expect(before).toMatchObject({ paidMinor: '0', receivableMinor: before.invoicedGrossMinor });
    expect(before.invoiceContributions).toEqual([
      expect.objectContaining({ id: invoiceId, start: '2026-11-09', end: '2026-11-10', subtotal: before.invoicedMinor, paid: '0' }),
    ]);
    expect(BigInt(before.receivableMinor)).toBeGreaterThan(0n);
    f.repository.recordPayment(f.finance, {
      invoiceId, amountMinor: 2000n, currency: 'EUR', receivedAt: new Date().toISOString(),
      reference: 'Part payment', idempotencyKey: 'expense-recovery-part-payment',
    });
    expect(project()).toMatchObject({
      paidMinor: '2000', receivableMinor: (BigInt(before.receivableMinor) - 2000n).toString(),
      invoiceContributions: [expect.objectContaining({ id: invoiceId, paid: '2000' })],
    });
    expect(economics()).toMatchObject(expected);
  });
});

describe('finance engine: Al Jomaih (plan 08 9.1)', () => {
  it('income 3,675.00, cost 2,130.00, profit 1,545.00, margin 4,204 bp with pay rounding on', () => {
    const f = setup();
    alJomaih(f, { payRounding: true });
    const economics = f.engine().projectEconomics(f.project.id, '2026-11-27', '2026-12-02', f.finance);
    const lines = economics.lines;
    const income = lines.filter((line) => line.side === 'income');
    const byKind = (kind: string) =>
      income.filter((line) => line.kind === kind).reduce((s, line) => s + BigInt(line.amountMinor), 0n);
    expect(byKind('travel') + income.filter((l) => l.kind === 'hours_rounding' && l.name === 'travel').reduce((s, l) => s + BigInt(l.amountMinor), 0n)).toBe(70_000n);
    expect(byKind('extra')).toBe(30_000n);
    expect(sum(lines, 'income')).toBe(367_500n);
    const cost = lines.filter((line) => line.side === 'cost');
    expect(cost.filter((line) => ['hours', 'travel', 'overtime'].includes(line.kind)).reduce((s, l) => s + BigInt(l.amountMinor), 0n)).toBe(188_700n);
    expect(cost.filter((line) => line.kind === 'pay_rounding').reduce((s, l) => s + BigInt(l.amountMinor), 0n)).toBe(300n);
    expect(cost.filter((line) => line.kind === 'extra').map((line) => line.amountMinor)).toEqual(
      Array(6).fill('4000'),
    );
    const totals = totalsJson(totalsOf(lines, 'EUR'));
    expect(totals).toMatchObject({
      incomeMinor: '367500',
      costMinor: '213000',
      profitMinor: '154500',
      marginBps: '4204',
      estimate: false,
      notInvoicedIncomeMinor: '367500',
    });
    expect(totals.payCostMinor).toBe('189000');
    expect(totals.extrasCostMinor).toBe('24000');
  });

  it('cost 2,127.00, profit 1,548.00, margin 4,212 bp with pay rounding off', () => {
    const f = setup();
    alJomaih(f, { payRounding: false });
    const totals = totalsJson(
      totalsOf(f.engine().projectEconomics(f.project.id, '2026-11-27', '2026-12-02', f.finance).lines, 'EUR'),
    );
    expect(totals).toMatchObject({ incomeMinor: '367500', costMinor: '212700', profitMinor: '154800' });
    // 154,800 x 10,000 / 367,500 = 4,212.24 -> 4,212 (the plan rounds this to 42.1 %).
    expect(totals.marginBps).toBe('4212');
  });

  it('invoice parity: the not-invoiced income equals the draft subtotal of the same records', () => {
    const f = setup();
    alJomaih(f, { payRounding: true });
    const rule = f.billing();
    const dry = f.repository.invoiceDraftDryRun(f.finance, rule.id, '2026-11-27', '2026-12-02');
    if (!dry.ok) throw new Error(JSON.stringify(dry.reasons));
    const lines = f.engine().projectEconomics(f.project.id, '2026-11-27', '2026-12-02', f.finance).lines;
    expect(sum(lines, 'income').toString()).toBe(dry.totals.subtotalMinor);
  });

  it('a draft holding the records does not double the income (priced by its own lines)', () => {
    const f = setup();
    alJomaih(f, { payRounding: true });
    f.repository.createInvoiceDraft(f.finance, f.billing().id, '2026-11-27', '2026-12-02');
    const totals = totalsJson(
      totalsOf(f.engine().projectEconomics(f.project.id, '2026-11-27', '2026-12-02', f.finance).lines, 'EUR'),
    );
    expect(totals).toMatchObject({ incomeMinor: '367500', costMinor: '213000', invoicedIncomeMinor: '0' });
  });

  it('after issue: income frozen from the invoice, the summary and the five tabs agree', () => {
    const f = setup();
    alJomaih(f, { payRounding: true });
    const invoiceId = f.issue('2026-11-27', '2026-12-02');
    const engine = f.engine();
    const period = { key: 'custom' as const, from: '2026-11-27', to: '2026-12-02' };
    const summary = financeSummary(engine, f.finance, period);
    expect(summary.currencies).toHaveLength(1);
    const eur = summary.currencies[0]!;
    expect(eur).toMatchObject({ incomeMinor: '367500', invoicedIncomeMinor: '367500', notInvoicedIncomeMinor: '0' });
    for (const by of BREAKDOWN_BY) {
      const breakdown = financeBreakdown(engine, f.finance, { by, currency: 'EUR', period, limit: 100 });
      expect(breakdown.total.incomeMinor).toBe(eur.incomeMinor);
      expect(breakdown.total.costMinor).toBe(eur.costMinor);
      const rowsIncome = breakdown.rows.reduce((s, row) => s + BigInt(row.incomeMinor ?? '0'), 0n);
      const rowsCost = breakdown.rows
        .filter((row) => !row.excludedFromProfit)
        .reduce((s, row) => s + BigInt(row.costMinor), 0n);
      expect(rowsIncome.toString()).toBe(eur.incomeMinor);
      expect(rowsCost.toString()).toBe(eur.costMinor);
    }
    const byInvoice = financeBreakdown(engine, f.finance, { by: 'invoice', currency: 'EUR', period });
    expect(byInvoice.rows[0]).toMatchObject({ key: invoiceId, incomeMinor: '367500' });
    const calc = financeLines(engine, f.finance, {
      currency: 'EUR',
      period,
      filters: { invoiceId },
      group: true,
    });
    if (!calc.grouped) throw new Error('expected groups');
    expect(calc.total.incomeMinor).toBe('367500');
    const payGroup = calc.groups.find((group) => group.side === 'cost' && group.kind === 'hours');
    expect(payGroup?.unitMinor).toBe('3000');
  });
});

describe('finance engine: currencies (plan 08 9.2, 9.3)', () => {
  it('40.00 USD paid and 50.00 EUR invoiced per day: 107.24 EUR cost, 42.76 EUR profit, estimate', () => {
    const f = setup({ weeklyRules: false });
    // R1: the Extras worker side is in USD (assignment_extra.worker_currency).
    f.perDiemPaidIn('USD', '5000', '4000');
    f.time('2026-11-08', 420, 'travel');
    f.time('2026-11-09', 480, 'travel');
    f.time('2026-11-10', 540, 'regular');
    const lines = f.engine().projectEconomics(f.project.id, '2026-11-08', '2026-11-10', f.finance).lines;
    const extrasCost = lines.filter((line) => line.side === 'cost' && line.kind === 'extra');
    expect(extrasCost.map((line) => [line.date, line.currency, line.amountMinor, line.convertedMinor, line.rateDate])).toEqual([
      ['2026-11-08', 'USD', '4000', '3583', '2026-11-06'],
      ['2026-11-09', 'USD', '4000', '3574', '2026-11-09'],
      ['2026-11-10', 'USD', '4000', '3567', '2026-11-10'],
    ]);
    expect(extrasCost.every((line) => line.state === 'estimate' && line.rateSource === 'ECB')).toBe(true);
    const extrasIncome = lines.filter((line) => line.side === 'income' && line.kind === 'extra');
    const income = extrasIncome.reduce((s, line) => s + BigInt(line.convertedMinor!), 0n);
    const cost = extrasCost.reduce((s, line) => s + BigInt(line.convertedMinor!), 0n);
    expect([income, cost, income - cost]).toEqual([15_000n, 10_724n, 4_276n]);
    // Never "150 - 120 = 30": no total adds amountMinor across currencies.
    expect(totalsJson(totalsOf(lines, 'EUR')).estimate).toBe(true);
  });

  it('Alesayi with the conversions confirmed: 1,568.15 / 1,045.16 / 522.99 (3,335 bp)', () => {
    const f = setup({ weeklyRules: false });
    // The client-only per diem; the approved meals claim is the payment (open point 9).
    f.perDiem('5000', null);
    f.time('2026-11-08', 420, 'travel');
    f.time('2026-11-09', 480, 'travel');
    f.time('2026-11-10', 540, 'regular');
    f.expense('2026-11-08', 'USD', 8857n, { classify: 7933n });
    f.expense('2026-11-09', 'USD', 10533n, { classify: 9410n });
    f.expense('2026-11-09', 'USD', 5006n, { classify: 4472n });
    f.expense('2026-11-10', 'USD', 12000n, { refundOnly: 10701n, category: 'meals' });
    const totals = totalsJson(
      totalsOf(f.engine().projectEconomics(f.project.id, '2026-11-08', '2026-11-10', f.finance).lines, 'EUR'),
    );
    expect(totals).toMatchObject({
      incomeMinor: '156815',
      costMinor: '104516',
      profitMinor: '52299',
      marginBps: '3335',
      estimate: false,
    });
  });

  it('an unconfirmed foreign expense is a cost estimate in "To decide", never income', () => {
    const f = setup({ weeklyRules: false });
    f.expense('2026-11-08', 'USD', 8857n);
    const lines = f.engine().projectEconomics(f.project.id, '2026-11-01', '2026-11-30', f.finance).lines;
    expect(lines.filter((line) => line.side === 'income')).toEqual([]);
    const [cost] = lines;
    expect(cost).toMatchObject({
      kind: 'expense_refund',
      currency: 'USD',
      amountMinor: '8857',
      convertedMinor: '7933',
      state: 'estimate',
      rateDate: '2026-11-06',
    });
    expect(cost!.flags).toEqual(expect.arrayContaining(['unclassified', 'to_decide', 'conversion_not_confirmed']));
    const totals = totalsJson(totalsOf(lines, 'EUR'));
    expect(totals.toDecide).toEqual({ count: 1, costMinor: '7933' });
    expect(totals.marginBps).toBeNull();
  });

  it('a currency without an ECB rate is left out of the totals and listed under "No exchange rate"', () => {
    const f = setup({ weeklyRules: false });
    f.expense('2026-11-08', 'USD', 8857n);
    f.sqlite.exec("DROP TRIGGER exchange_rate_no_delete; DELETE FROM exchange_rate;");
    const totals = totalsJson(
      totalsOf(f.engine().projectEconomics(f.project.id, '2026-11-01', '2026-11-30', f.finance).lines, 'EUR'),
    );
    expect(totals.costMinor).toBe('0');
    expect(totals.unconverted).toEqual([{ currency: 'USD', amountMinor: '8857' }]);
  });
});

describe('finance engine: special rows', () => {
  it('waiting entries are counted apart and are in no total', () => {
    const f = setup({ weeklyRules: false });
    f.time('2026-11-10', 120, 'regular', false);
    const economics = f.engine().projectEconomics(f.project.id, '2026-11-01', '2026-11-30', f.finance);
    expect(economics.lines).toEqual([]);
    expect(economics.waiting.timeCount).toBe(1);
  });

  it('a client-only extra is income with no cost line (Erbil safety allowance shape)', () => {
    const f = setup({ weeklyRules: false });
    f.perDiem('10000', null);
    f.time('2026-11-16', 600);
    f.time('2026-11-17', 600);
    const lines = f.engine().projectEconomics(f.project.id, '2026-11-01', '2026-11-30', f.finance).lines;
    expect(lines.filter((line) => line.kind === 'extra' && line.side === 'income')).toHaveLength(2);
    expect(lines.filter((line) => line.kind === 'extra' && line.side === 'cost')).toHaveLength(0);
  });

  it('old keys of projectFinanceCore do not move (parity with the previous figures)', () => {
    const f = setup();
    alJomaih(f, { payRounding: false });
    const before = f.v3.projectFinance(f.finance, f.project.id, '2026-11-27', '2026-12-02');
    const after = f.v3.financeEngineProjectInput(f.project.id, '2026-11-27', '2026-12-02').finance;
    for (const key of [
      'laborRevenueMinor',
      'expenseRevenueMinor',
      'directLaborCostMinor',
      'expenseCostMinor',
      'workerCompensationMinor',
      'contributionMarginMinor',
    ] as const)
      expect(after[key]).toBe(before[key]);
  });
});
