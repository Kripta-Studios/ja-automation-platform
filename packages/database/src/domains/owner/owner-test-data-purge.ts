import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { hasR4CostSnapshotSchema } from '../finance/finance-engine-schema.ts';
import { currentInvoiceColumnSql, invoiceRevisionsAvailable } from '../billing/invoice-current-version.ts';
import { createHash } from 'node:crypto';
import type { Principal } from '@ja/domain';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';
import { assertLiveSession } from '../../core/authorization.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { PROJECT_INVOICE_SEQUENCE_SCOPE } from '../billing/invoice-number-format.ts';

/**
 * Owner decision 2026-12-02: records created to try the portal (issued invoices, payments,
 * credit notes, expenses, reimbursements, hours, worker pay settlements) can be deleted for
 * good by the Owner. This is the only path that removes issued financial history, so it is
 * deliberate: a preview lists exactly what goes, the Owner gives a reason and types a
 * confirmation word, everything happens in one transaction, and an append-only audit event
 * keeps what was deleted (ids, numbers, amounts). Invoice numbers of deleted invoices become
 * free again: the number counter steps back over freed numbers at the end of its series, and
 * a freed number lower in the series can be typed on a draft ("any unused number").
 *
 * The database guards that forbid deleting issued rows stay in place for every other flow:
 * only the purge transaction suspends the BEFORE DELETE/UPDATE guards of the tables it
 * touches and recreates them, byte for byte, before it commits.
 */

export type TestDataTarget =
  | { kind: 'invoice'; id: string; includeSources?: boolean }
  | { kind: 'expense'; id: string }
  | { kind: 'time_entry'; id: string }
  | { kind: 'reimbursement'; expenseId: string }
  | { kind: 'settlement'; id: string };

export type TestDataPlanInvoice = {
  id: string;
  number: string | null;
  state: string;
  creditNote: boolean;
  totalMinor: string;
  currency: string;
  client: string;
  project: string;
  payments: number;
};

export type TestDataPlan = {
  target: TestDataTarget;
  /** Word the Owner types to confirm: the invoice number, else DELETE. */
  confirmation: string;
  invoices: TestDataPlanInvoice[];
  payments: { count: number; totalMinor: string; reversals: number };
  /** Deleted hours (also those deleted together with an invoice). */
  timeEntries: Array<{ id: string; workDate: string; worker: string; minutes: number; project: string }>;
  /** Deleted expenses. */
  expenses: Array<{ id: string; spentOn: string; worker: string; amountMinor: string; currency: string; reimbursed: boolean }>;
  /** Hours / expenses that stay and become not invoiced again. */
  released: { timeEntries: number; expenses: number; milestones: number };
  settlements: Array<{ id: string; worker: string; periodStart: string; periodEnd: string; amountMinor: string; currency: string; payments: number }>;
  /** Reimbursements removed (the expense stays, back to not reimbursed) or deleted with the expense. */
  reimbursements: Array<{ expenseId: string; amountMinor: string; currency: string }>;
  /** Invoice numbers that become available again. */
  freedNumbers: string[];
  /** Stored files removed after the deletion (invoice PDFs, receipts). */
  files: number;
  /** Why the deletion cannot run (empty = it can). */
  blockers: string[];
  /** Fingerprint of exactly this plan: confirming a changed plan is refused. */
  fingerprint: string;
};

type Row = Record<string, SQLInputValue>;
const str = (value: unknown) => (value === null || value === undefined ? '' : String(value));
const marks = (values: readonly unknown[]) => values.map(() => '?').join(',');
const PERSON = (name: unknown) => {
  const raw = str(name).trim();
  return raw.includes('@') && !/\s/u.test(raw) ? raw.split('@')[0]! : raw;
};

function tableExists(sqlite: DatabaseSync, name: string): boolean {
  return Boolean(sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
}
function columnExists(sqlite: DatabaseSync, table: string, column: string): boolean {
  return Boolean(sqlite.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name=?`).get(column));
}

type Closure = {
  invoices: Set<string>;
  time: Set<string>;
  expenses: Set<string>;
  settlements: Set<string>;
  /** Expenses that keep existing but lose their reimbursement. */
  reimbursementOnly: Set<string>;
  releasedTime: Set<string>;
  releasedExpenses: Set<string>;
  releasedMilestones: Set<string>;
  blockers: string[];
};

export class OwnerTestDataPurge {
  constructor(private readonly sqlite: DatabaseSync) {}

  private assertOwner(principal: Principal): void {
    const user = this.sqlite.prepare('SELECT role,status FROM user WHERE id=?').get(principal.userId) as
      | { role: string; status: string }
      | undefined;
    if (principal.role !== 'owner_admin' || user?.role !== 'owner_admin' || user.status !== 'active')
      throw new AccessDeniedError('Owner administration required');
    assertLiveSession(this.sqlite, principal, AccessDeniedError);
  }

  private all(sql: string, ...params: unknown[]): Row[] {
    return this.sqlite.prepare(sql).all(...(params as never[])) as Row[];
  }

  /** Every record a deletion of `target` reaches. */
  private closure(target: TestDataTarget): Closure {
    const c: Closure = {
      invoices: new Set(),
      time: new Set(),
      expenses: new Set(),
      settlements: new Set(),
      reimbursementOnly: new Set(),
      releasedTime: new Set(),
      releasedExpenses: new Set(),
      releasedMilestones: new Set(),
      blockers: [],
    };
    const sqlite = this.sqlite;
    if (target.kind === 'invoice') {
      if (!sqlite.prepare('SELECT 1 FROM invoice WHERE id=?').get(target.id))
        throw new ValidationError('Invoice not found');
      // The invoice and every credit note / adjustment issued against it.
      const queue = [target.id];
      while (queue.length) {
        const id = queue.pop()!;
        if (c.invoices.has(id)) continue;
        c.invoices.add(id);
        for (const row of this.all('SELECT adjustment_invoice_id id FROM invoice_adjustment WHERE original_invoice_id=?', id))
          if (row.id) queue.push(str(row.id));
      }
      const ids = [...c.invoices];
      const time = new Set<string>();
      const expenses = new Set<string>();
      for (const row of this.all(`SELECT id FROM time_entry WHERE invoice_id IN (${marks(ids)})`, ...ids)) time.add(str(row.id));
      for (const row of this.all(`SELECT id FROM expense WHERE invoice_id IN (${marks(ids)})`, ...ids)) expenses.add(str(row.id));
      for (const row of this.all(
        `SELECT source_type,source_id FROM invoice_source WHERE invoice_id IN (${marks(ids)})
         UNION SELECT source_type,source_id FROM invoice_commercial_source_manifest WHERE invoice_id IN (${marks(ids)})`,
        ...ids,
        ...ids,
      )) {
        if (row.source_type === 'time' && sqlite.prepare('SELECT 1 FROM time_entry WHERE id=?').get(str(row.source_id))) time.add(str(row.source_id));
        if (row.source_type === 'expense' && sqlite.prepare('SELECT 1 FROM expense WHERE id=?').get(str(row.source_id))) expenses.add(str(row.source_id));
      }
      if (tableExists(sqlite, 'supplier_expense_recovery'))
        for (const row of this.all(`SELECT expense_id FROM supplier_expense_recovery WHERE invoice_id IN (${marks(ids)})`, ...ids))
          expenses.add(str(row.expense_id));
      for (const row of this.all(`SELECT id FROM project_milestone WHERE invoice_id IN (${marks(ids)})`, ...ids))
        c.releasedMilestones.add(str(row.id));
      if (target.includeSources) {
        for (const id of time) this.addTime(c, id);
        for (const id of expenses) this.addExpense(c, id);
      } else {
        for (const id of time) c.releasedTime.add(id);
        for (const id of expenses) c.releasedExpenses.add(id);
      }
    } else if (target.kind === 'time_entry') {
      if (!sqlite.prepare('SELECT 1 FROM time_entry WHERE id=?').get(target.id)) throw new ValidationError('Hours not found');
      this.addTime(c, target.id);
    } else if (target.kind === 'expense') {
      if (!sqlite.prepare('SELECT 1 FROM expense WHERE id=?').get(target.id)) throw new ValidationError('Expense not found');
      this.addExpense(c, target.id);
    } else if (target.kind === 'reimbursement') {
      const expense = sqlite.prepare('SELECT reimbursement_state,reimbursed_at FROM expense WHERE id=?').get(target.expenseId) as Row | undefined;
      if (!expense) throw new ValidationError('Expense not found');
      if (expense.reimbursement_state !== 'reimbursed' && !expense.reimbursed_at && !this.hasReimbursementEvents(target.expenseId))
        c.blockers.push('This expense has no recorded reimbursement.');
      c.reimbursementOnly.add(target.expenseId);
    } else if (target.kind === 'settlement') {
      if (!sqlite.prepare('SELECT 1 FROM compensation_settlement WHERE id=?').get(target.id))
        throw new ValidationError('Settlement not found');
      c.settlements.add(target.id);
    }
    // Hours or expenses that sit on an invoice outside this deletion stay protected.
    for (const id of c.time) {
      const invoice = this.sqlite
        .prepare(
          `SELECT i.id,i.invoice_number,i.state FROM invoice i WHERE i.id IN (
             SELECT invoice_id FROM time_entry WHERE id=? AND invoice_id IS NOT NULL
             UNION SELECT invoice_id FROM invoice_source WHERE source_type='time' AND source_id=?)`,
        )
        .all(id, id) as Row[];
      for (const row of invoice.filter((row) => !c.invoices.has(str(row.id))))
        c.blockers.push(
          `These hours are on invoice ${str(row.invoice_number) || 'draft'}. Delete that invoice first (or delete it together with its hours).`,
        );
    }
    for (const id of c.expenses) {
      const invoice = this.sqlite
        .prepare(
          `SELECT i.id,i.invoice_number FROM invoice i WHERE i.id IN (
             SELECT invoice_id FROM expense WHERE id=? AND invoice_id IS NOT NULL
             UNION SELECT invoice_id FROM invoice_source WHERE source_type='expense' AND source_id=?
             ${tableExists(sqlite, 'supplier_expense_recovery') ? 'UNION SELECT invoice_id FROM supplier_expense_recovery WHERE expense_id=?' : ''})`,
        )
        .all(...(tableExists(sqlite, 'supplier_expense_recovery') ? [id, id, id] : [id, id])) as Row[];
      for (const row of invoice.filter((row) => !c.invoices.has(str(row.id))))
        c.blockers.push(
          `This expense is on invoice ${str(row.invoice_number) || 'draft'}. Delete that invoice first (or delete it together with its expenses).`,
        );
    }
    // Newer settlement records (v2) are not handled here: say so instead of leaving them half.
    if (tableExists(sqlite, 'compensation_settlement_revision_v2'))
      for (const id of c.time) {
        const row = sqlite.prepare('SELECT worker_id,project_id,work_date FROM time_entry WHERE id=?').get(id) as Row;
        if (
          sqlite
            .prepare(
              'SELECT 1 FROM compensation_settlement_revision_v2 WHERE worker_id=? AND project_id=? AND period_start<=? AND period_end>=? LIMIT 1',
            )
            .get(str(row.worker_id), str(row.project_id), str(row.work_date), str(row.work_date))
        ) {
          c.blockers.push('These hours are in a finance settlement revision that this tool cannot remove. Contact support.');
          break;
        }
      }
    c.blockers = [...new Set(c.blockers)];
    return c;
  }

  private hasReimbursementEvents(expenseId: string): boolean {
    if (!tableExists(this.sqlite, 'expense_reimbursement_event_v2')) return false;
    return Boolean(
      this.sqlite
        .prepare(
          'SELECT 1 FROM expense_reimbursement_event_v2 e JOIN reimbursement_principal_series s ON s.id=e.reimbursement_series_id WHERE s.expense_id=? LIMIT 1',
        )
        .get(expenseId),
    );
  }

  private addTime(c: Closure, id: string): void {
    c.time.add(id);
    c.releasedTime.delete(id);
    const row = this.sqlite.prepare('SELECT worker_id,project_id,work_date FROM time_entry WHERE id=?').get(id) as Row;
    // A worker pay settlement over these hours goes too (its payments with it).
    for (const settlement of this.all(
      'SELECT id FROM compensation_settlement WHERE worker_id=? AND project_id=? AND period_start<=? AND period_end>=?',
      row.worker_id,
      row.project_id,
      row.work_date,
      row.work_date,
    ))
      c.settlements.add(str(settlement.id));
  }

  private addExpense(c: Closure, id: string): void {
    c.expenses.add(id);
    c.releasedExpenses.delete(id);
  }

  preview(principal: Principal, target: TestDataTarget): TestDataPlan {
    this.assertOwner(principal);
    return this.plan(target);
  }

  private plan(target: TestDataTarget): TestDataPlan {
    const sqlite = this.sqlite;
    const c = this.closure(target);
    const invoiceIds = [...c.invoices];
    const revisions = invoiceIds.length && invoiceRevisionsAvailable(sqlite)
      ? this.all(
          `SELECT id FROM invoice_revision WHERE invoice_id IN (${marks(invoiceIds)}) ORDER BY invoice_id,revision_number`,
          ...invoiceIds,
        )
      : [];
    const invoices: TestDataPlanInvoice[] = invoiceIds.length
      ? (this.all(
          `SELECT i.id,${currentInvoiceColumnSql(sqlite, 'i', 'invoice_number')} invoice_number,i.state,i.stream_type,
                  CAST(${currentInvoiceColumnSql(sqlite, 'i', 'total_minor')} AS TEXT) total,i.currency,
                  COALESCE(cl.legal_name,'') client,COALESCE(p.name,'') project,
                  (SELECT COUNT(*) FROM payment WHERE invoice_id=i.id) payments
             FROM invoice i LEFT JOIN project p ON p.id=i.project_id LEFT JOIN client cl ON cl.id=p.client_id
            WHERE i.id IN (${marks(invoiceIds)}) ORDER BY i.created_at,i.id`,
          ...invoiceIds,
        ).map((row) => ({
          id: str(row.id),
          number: row.invoice_number === null ? null : str(row.invoice_number),
          state: str(row.state),
          creditNote: row.stream_type === 'adjustment',
          totalMinor: str(row.total),
          currency: str(row.currency),
          client: str(row.client),
          project: str(row.project),
          payments: Number(row.payments),
        })))
      : [];
    const payments = invoiceIds.length
      ? (sqlite
          .prepare(
            `SELECT COUNT(*) n,CAST(COALESCE(SUM(amount_minor),0) AS TEXT) total,
                    (SELECT COUNT(*) FROM invoice_payment_reversal_event WHERE invoice_id IN (${marks(invoiceIds)})) reversals
               FROM payment WHERE invoice_id IN (${marks(invoiceIds)})`,
          )
          .get(...invoiceIds, ...invoiceIds) as Row)
      : { n: 0, total: '0', reversals: 0 };
    const timeIds = [...c.time];
    const timeEntries = timeIds.length
      ? this.all(
          `SELECT t.id,t.work_date,t.minutes,u.name,COALESCE(p.name,'') project FROM time_entry t
             LEFT JOIN user u ON u.id=t.worker_id LEFT JOIN project p ON p.id=t.project_id
            WHERE t.id IN (${marks(timeIds)}) ORDER BY t.work_date,t.id`,
          ...timeIds,
        ).map((row) => ({
          id: str(row.id),
          workDate: str(row.work_date),
          worker: PERSON(row.name),
          minutes: Number(row.minutes),
          project: str(row.project),
        }))
      : [];
    const expenseIds = [...c.expenses];
    const expenses = expenseIds.length
      ? this.all(
          `SELECT e.id,e.spent_on,CAST(e.amount_minor AS TEXT) amount,e.currency,e.reimbursement_state,e.reimbursed_at,u.name
             FROM expense e LEFT JOIN user u ON u.id=e.worker_id WHERE e.id IN (${marks(expenseIds)}) ORDER BY e.spent_on,e.id`,
          ...expenseIds,
        ).map((row) => ({
          id: str(row.id),
          spentOn: str(row.spent_on),
          worker: PERSON(row.name),
          amountMinor: str(row.amount),
          currency: str(row.currency),
          reimbursed: row.reimbursement_state === 'reimbursed' || Boolean(row.reimbursed_at),
        }))
      : [];
    const settlementIds = [...c.settlements];
    const settlements = settlementIds.length
      ? this.all(
          `SELECT s.id,s.period_start,s.period_end,CAST(s.amount_minor AS TEXT) amount,s.currency,u.name,
                  (SELECT COUNT(*) FROM worker_compensation_payment_event WHERE settlement_id=s.id) payments
             FROM compensation_settlement s LEFT JOIN user u ON u.id=s.worker_id
            WHERE s.id IN (${marks(settlementIds)}) ORDER BY s.period_start,s.id`,
          ...settlementIds,
        ).map((row) => ({
          id: str(row.id),
          worker: PERSON(row.name),
          periodStart: str(row.period_start),
          periodEnd: str(row.period_end),
          amountMinor: str(row.amount),
          currency: str(row.currency),
          payments: Number(row.payments),
        }))
      : [];
    const reimbursementIds = [...new Set([...c.reimbursementOnly, ...expenseIds])];
    const reimbursements = reimbursementIds.length
      ? this.all(
          `SELECT id,CAST(COALESCE(reimbursement_amount_minor,amount_minor) AS TEXT) amount,currency FROM expense
            WHERE id IN (${marks(reimbursementIds)}) AND (reimbursement_state='reimbursed' OR reimbursed_at IS NOT NULL)`,
          ...reimbursementIds,
        ).map((row) => ({ expenseId: str(row.id), amountMinor: str(row.amount), currency: str(row.currency) }))
      : [];
    const files = this.storageKeys(c).length;
    const freedNumbers = [...new Set(this.invoiceNumbers(invoiceIds).map((row) => str(row.invoice_number)))];
    const primary = invoices.find((invoice) => invoice.id === (target.kind === 'invoice' ? target.id : ''));
    const plan: Omit<TestDataPlan, 'fingerprint'> = {
      target,
      confirmation: primary?.number ?? 'DELETE',
      invoices,
      payments: { count: Number(payments.n), totalMinor: str(payments.total), reversals: Number(payments.reversals) },
      timeEntries,
      expenses,
      released: {
        timeEntries: c.releasedTime.size,
        expenses: c.releasedExpenses.size,
        milestones: c.releasedMilestones.size,
      },
      settlements,
      reimbursements,
      freedNumbers,
      files,
      blockers: c.blockers,
    };
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          target,
          invoiceIds.sort(),
          timeIds.sort(),
          expenseIds.sort(),
          settlementIds.sort(),
          [...c.reimbursementOnly].sort(),
          [...c.releasedTime].sort(),
          [...c.releasedExpenses].sort(),
          invoices.map((i) => [i.id, i.state, i.number, i.totalMinor, i.payments]),
          revisions.map((revision) => revision.id),
          plan.payments,
        ]),
      )
      .digest('hex');
    return { ...plan, fingerprint };
  }

  private storageKeys(c: Closure): string[] {
    const keys = new Set<string>();
    const invoiceIds = [...c.invoices];
    if (invoiceIds.length) {
      for (const row of this.all(`SELECT pdf_storage_key k FROM invoice WHERE id IN (${marks(invoiceIds)}) AND pdf_storage_key IS NOT NULL`, ...invoiceIds))
        keys.add(str(row.k));
      for (const row of this.all(
        `SELECT storage_key k FROM localized_pdf_variant WHERE owner_type='invoice' AND owner_id IN (${marks(invoiceIds)}) AND storage_key IS NOT NULL`,
        ...invoiceIds,
      ))
        keys.add(str(row.k));
      if (tableExists(this.sqlite, 'invoice_revision_pdf'))
        for (const row of this.all(
          `SELECT p.storage_key k FROM invoice_revision_pdf p JOIN invoice_revision r ON r.id=p.revision_id WHERE r.invoice_id IN (${marks(invoiceIds)})`,
          ...invoiceIds,
        ))
          keys.add(str(row.k));
    }
    for (const doc of this.receiptDocuments(c)) if (doc.key) keys.add(doc.key);
    return [...keys].filter(Boolean);
  }

  /** Receipt documents of deleted expenses that nothing else uses. */
  private receiptDocuments(c: Closure): Array<{ id: string; key: string }> {
    const expenseIds = [...c.expenses];
    if (!expenseIds.length) return [];
    return this.all(
      `SELECT DISTINCT d.id,d.storage_key k FROM expense e JOIN document d ON d.id=e.receipt_document_id
        WHERE e.id IN (${marks(expenseIds)})
          AND NOT EXISTS (SELECT 1 FROM expense o WHERE o.receipt_document_id=d.id AND o.id NOT IN (${marks(expenseIds)}))
          AND NOT EXISTS (SELECT 1 FROM report_document_link l WHERE l.document_id=d.id)
          AND NOT EXISTS (SELECT 1 FROM document s WHERE s.supersedes_id=d.id)`,
      ...expenseIds,
      ...expenseIds,
    ).map((row) => ({ id: str(row.id), key: str(row.k) }));
  }

  /**
   * Deletes what the preview with this fingerprint listed. Returns the audit summary and the
   * storage keys to remove from disk once the transaction has committed.
   */
  purge(
    principal: Principal,
    target: TestDataTarget,
    input: { reason: string; confirmation: string; fingerprint: string },
  ): { plan: TestDataPlan; storageKeys: string[]; auditEntityId: string } {
    this.assertOwner(principal);
    const reason = str(input.reason).trim();
    if (reason.length < 3 || reason.length > 2000)
      throw new ValidationError('A reason between 3 and 2000 characters is required');
    return runImmediateTransaction(this.sqlite, 'owner-test-data-purge', () => {
      this.assertOwner(principal);
      const plan = this.plan(target);
      if (plan.fingerprint !== input.fingerprint)
        throw new ConflictError('What would be deleted changed. Review the list again before confirming.');
      if (plan.blockers.length) throw new ConflictError(plan.blockers[0]!);
      const typed = str(input.confirmation).trim();
      const accepted = [plan.confirmation, ...(plan.confirmation === 'DELETE' ? ['ELIMINAR', 'EXCLUIR'] : [])];
      if (!accepted.some((word) => word.toLocaleUpperCase() === typed.toLocaleUpperCase()))
        throw new ValidationError(`Type ${plan.confirmation} to confirm.`);
      const c = this.closure(target);
      const storageKeys = this.storageKeys(c);
      const receipts = this.receiptDocuments(c);
      const numbers = this.numberScopes([...c.invoices]);
      const touched = [
        'invoice', 'invoice_line', 'invoice_source', 'invoice_commercial_source_manifest', 'invoice_event',
        'invoice_line_override', 'invoice_void_source_release', 'invoice_chain_anchor', 'invoice_revision',
        'invoice_revision_pdf', 'invoice_adjustment', 'invoice_approved_supersession', 'invoice_replacement_link',
        'invoice_composition_request', 'billing_minimum_adjustment', 'supplier_expense_recovery',
        'supplier_expense_recharge', 'payment', 'invoice_payment_reversal_event', 'invoice_collection_batch',
        'invoice_collection_component', 'invoice_collection_allocation', 'invoice_overcredit_authorization',
        'invoice_overcredit_consumption', 'compensation_settlement_collection_batch', 'localized_pdf_variant',
        'localized_pdf_integrity_incident', 'time_entry', 'expense', 'project_milestone', 'digital_work_case',
        'report_time_link', 'report_source', 'record_correction_link', 'direct_cost_event', 'direct_cost_series',
        'finance_internal_cost_snapshot', 'currency_conversion', 'expense_classification_series',
        'expense_classification_revision', 'expense_classification_authority_event', 'reimbursement_principal_series',
        'reimbursement_principal_revision', 'reimbursement_principal_authority_event', 'expense_reimbursement_event_v2',
        'reimbursement_reversal_event', 'crew_expense_recorder', 'crew_expense_request', 'crew_shared_expense_allocation',
        'crew_shared_expense_allocation_group', 'operational_time_expense_request', 'crew_time_entry_recorder',
        'supplier_time_entry_recorder', 'compensation_settlement', 'worker_compensation_payment_event', 'document',
        'document_access_event', 'upload_reservation',
      ].filter((table) => tableExists(this.sqlite, table));
      withGuardsSuspended(this.sqlite, touched, () => {
        this.deleteInvoices(c);
        this.releaseSources(c);
        this.deleteSettlements(c);
        for (const id of c.reimbursementOnly) this.removeReimbursement(id);
        this.deleteTime(c);
        this.deleteExpenses(c, receipts.map((doc) => doc.id));
      });
      this.rewindNumbers(numbers);
      // Nothing may still point at a deleted row.
      for (const table of touched) {
        const broken = this.sqlite.prepare(`PRAGMA foreign_key_check('${table}')`).all();
        if (broken.length) throw new ConflictError(`Deletion left references in ${table}; nothing was deleted.`);
      }
      const entity =
        target.kind === 'invoice'
          ? { type: 'invoice', id: target.id }
          : target.kind === 'settlement'
            ? { type: 'compensation_settlement', id: target.id }
            : target.kind === 'reimbursement'
              ? { type: 'expense', id: target.expenseId }
              : { type: target.kind, id: target.id };
      recordAuditEvent(
        this.sqlite,
        principal,
        target.kind === 'reimbursement' ? 'owner.test_data.reimbursement_remove' : 'owner.test_data.purge',
        entity.type,
        entity.id,
        {
          reason,
          target,
          invoices: plan.invoices,
          payments: plan.payments,
          timeEntries: plan.timeEntries,
          expenses: plan.expenses,
          released: plan.released,
          settlements: plan.settlements,
          reimbursements: plan.reimbursements,
          freedNumbers: plan.freedNumbers,
          files: storageKeys,
        },
      );
      return { plan, storageKeys, auditEntityId: entity.id };
    });
  }

  private del(sql: string, ids: readonly string[], repeat = 1): void {
    if (!ids.length) return;
    this.sqlite.prepare(sql.replaceAll('(?)', `(${marks(ids)})`)).run(...(Array.from({ length: repeat }, () => ids).flat() as never[]));
  }

  private deleteInvoices(c: Closure): void {
    const ids = [...c.invoices];
    if (!ids.length) return;
    const sqlite = this.sqlite;
    const has = (table: string) => tableExists(sqlite, table);
    const paymentIds = this.all(`SELECT id FROM payment WHERE invoice_id IN (${marks(ids)})`, ...ids).map((r) => str(r.id));
    const batchIds = has('invoice_collection_batch')
      ? this.all(`SELECT id FROM invoice_collection_batch WHERE invoice_id IN (${marks(ids)})`, ...ids).map((r) => str(r.id))
      : [];
    const lineIds = this.all(`SELECT id FROM invoice_line WHERE invoice_id IN (${marks(ids)})`, ...ids).map((r) => str(r.id));
    const revisionIds = has('invoice_revision')
      ? this.all(`SELECT id FROM invoice_revision WHERE invoice_id IN (${marks(ids)})`, ...ids).map((r) => str(r.id))
      : [];
    if (has('compensation_settlement_collection_batch')) {
      this.del('DELETE FROM compensation_settlement_collection_batch WHERE collection_batch_id IN (?)', batchIds);
      this.del('DELETE FROM compensation_settlement_collection_batch WHERE payment_id IN (?)', paymentIds);
    }
    if (has('invoice_collection_allocation')) this.del('DELETE FROM invoice_collection_allocation WHERE batch_id IN (?)', batchIds);
    if (has('invoice_overcredit_consumption')) {
      this.del('DELETE FROM invoice_overcredit_consumption WHERE collection_batch_id IN (?)', batchIds);
      this.del(
        'DELETE FROM invoice_overcredit_consumption WHERE authorization_id IN (SELECT id FROM invoice_overcredit_authorization WHERE invoice_id IN (?))',
        ids,
      );
    }
    if (has('invoice_collection_component')) this.del('DELETE FROM invoice_collection_component WHERE batch_id IN (?)', batchIds);
    if (has('invoice_collection_batch')) this.del('DELETE FROM invoice_collection_batch WHERE id IN (?)', batchIds);
    if (has('invoice_overcredit_authorization')) this.del('DELETE FROM invoice_overcredit_authorization WHERE invoice_id IN (?)', ids);
    this.del('DELETE FROM invoice_payment_reversal_event WHERE invoice_id IN (?)', ids);
    this.del('DELETE FROM payment WHERE invoice_id IN (?)', ids);
    this.del('DELETE FROM invoice_event WHERE invoice_id IN (?)', ids);
    this.del('DELETE FROM invoice_line_override WHERE invoice_id IN (?)', ids);
    this.del('DELETE FROM invoice_void_source_release WHERE invoice_id IN (?)', ids);
    this.del('DELETE FROM invoice_commercial_source_manifest WHERE invoice_id IN (?)', ids);
    this.del('DELETE FROM invoice_source WHERE invoice_id IN (?)', ids);
    if (has('invoice_chain_anchor')) this.del('DELETE FROM invoice_chain_anchor WHERE invoice_id IN (?)', ids);
    if (has('invoice_revision_pdf')) this.del('DELETE FROM invoice_revision_pdf WHERE revision_id IN (?)', revisionIds);
    if (has('invoice_revision')) this.del('DELETE FROM invoice_revision WHERE invoice_id IN (?)', ids);
    this.del('DELETE FROM invoice_adjustment WHERE original_invoice_id IN (?) OR adjustment_invoice_id IN (?)', ids, 2);
    if (has('invoice_approved_supersession'))
      this.del('DELETE FROM invoice_approved_supersession WHERE prior_invoice_id IN (?) OR replacement_invoice_id IN (?)', ids, 2);
    if (has('invoice_replacement_link'))
      this.del('DELETE FROM invoice_replacement_link WHERE voided_invoice_id IN (?) OR replacement_invoice_id IN (?)', ids, 2);
    if (has('invoice_composition_request')) this.del('DELETE FROM invoice_composition_request WHERE invoice_id IN (?)', ids);
    if (has('billing_minimum_adjustment')) this.del('DELETE FROM billing_minimum_adjustment WHERE invoice_id IN (?)', ids);
    if (has('supplier_expense_recovery')) this.del('DELETE FROM supplier_expense_recovery WHERE invoice_id IN (?)', ids);
    if (has('digital_work_case'))
      this.del('UPDATE digital_work_case SET draft_invoice_id=NULL WHERE draft_invoice_id IN (?)', ids);
    if (has('localized_pdf_integrity_incident'))
      this.del("DELETE FROM localized_pdf_integrity_incident WHERE owner_type='invoice' AND owner_id IN (?)", ids);
    this.del("DELETE FROM localized_pdf_variant WHERE owner_type='invoice' AND owner_id IN (?)", ids);
    const costSources = [...ids, ...lineIds];
    this.deleteCostHistory(costSources);
    // R4 cost lines are keyed by invoice (pay rounding ids are not record ids): plan 08 7.
    if (has('finance_internal_cost_snapshot') && hasR4CostSnapshotSchema(this.sqlite))
      this.del('DELETE FROM finance_internal_cost_snapshot WHERE invoice_id IN (?)', ids);
    if (has('currency_conversion')) this.del('DELETE FROM currency_conversion WHERE source_id IN (?)', ids);
    this.del('DELETE FROM invoice_line WHERE invoice_id IN (?)', ids);
    this.del('DELETE FROM invoice WHERE id IN (?)', ids);
  }

  private deleteCostHistory(sourceIds: readonly string[]): void {
    if (!sourceIds.length) return;
    if (tableExists(this.sqlite, 'direct_cost_event')) {
      this.del('DELETE FROM direct_cost_event WHERE source_id IN (?)', sourceIds);
      this.del(
        'DELETE FROM direct_cost_event WHERE series_id IN (SELECT id FROM direct_cost_series WHERE source_id IN (?))',
        sourceIds,
      );
    }
    if (tableExists(this.sqlite, 'direct_cost_series')) this.del('DELETE FROM direct_cost_series WHERE source_id IN (?)', sourceIds);
    if (tableExists(this.sqlite, 'finance_internal_cost_snapshot'))
      this.del('DELETE FROM finance_internal_cost_snapshot WHERE source_id IN (?)', sourceIds);
  }

  /** Hours / expenses / milestones of deleted invoices that stay become not invoiced again. */
  private releaseSources(c: Closure): void {
    const at = new Date().toISOString();
    const time = [...c.releasedTime];
    if (time.length)
      this.sqlite
        .prepare(
          `UPDATE time_entry SET invoice_id=NULL,billing_status='unlocked',locked_at=NULL,locked_by=NULL,
                  billing_lock_id=NULL,updated_at=?,version=version+1 WHERE id IN (${marks(time)})`,
        )
        .run(at, ...time);
    const expenses = [...c.releasedExpenses];
    if (expenses.length)
      this.sqlite
        .prepare(
          `UPDATE expense SET invoice_id=NULL,billing_state='unlocked',billing_lock_id=NULL,updated_at=?,
                  version=version+1 WHERE id IN (${marks(expenses)})`,
        )
        .run(at, ...expenses);
    const milestones = [...c.releasedMilestones];
    if (milestones.length)
      this.sqlite
        .prepare(`UPDATE project_milestone SET invoice_id=NULL,updated_at=?,version=version+1 WHERE id IN (${marks(milestones)})`)
        .run(at, ...milestones);
  }

  private deleteSettlements(c: Closure): void {
    const ids = [...c.settlements];
    if (!ids.length) return;
    if (tableExists(this.sqlite, 'supplier_expense_recharge'))
      this.del('DELETE FROM supplier_expense_recharge WHERE settlement_id IN (?)', ids);
    this.del('DELETE FROM worker_compensation_payment_event WHERE settlement_id IN (?)', ids);
    this.del('DELETE FROM compensation_settlement WHERE id IN (?)', ids);
  }

  /** Recorded reimbursement (and its payment events) removed; the expense is owed again. */
  private removeReimbursement(expenseId: string): void {
    if (tableExists(this.sqlite, 'expense_reimbursement_event_v2')) {
      const events = this.all(
        'SELECT e.id FROM expense_reimbursement_event_v2 e JOIN reimbursement_principal_series s ON s.id=e.reimbursement_series_id WHERE s.expense_id=?',
        expenseId,
      ).map((row) => str(row.id));
      if (tableExists(this.sqlite, 'reimbursement_reversal_event'))
        this.del('DELETE FROM reimbursement_reversal_event WHERE original_event_id IN (?)', events);
      this.del('DELETE FROM expense_reimbursement_event_v2 WHERE id IN (?)', events);
    }
    this.sqlite
      .prepare(
        `UPDATE expense SET reimbursement_state='pending',reimbursed_at=NULL,reimbursement_reference=NULL,
                updated_at=?,version=version+1 WHERE id=?`,
      )
      .run(new Date().toISOString(), expenseId);
  }

  private deleteTime(c: Closure): void {
    const ids = [...c.time];
    if (!ids.length) return;
    const has = (table: string) => tableExists(this.sqlite, table);
    this.del('DELETE FROM report_time_link WHERE time_entry_id IN (?)', ids);
    this.del("DELETE FROM report_source WHERE source_type IN ('time','time_entry') AND source_id IN (?)", ids);
    this.del("DELETE FROM record_correction_link WHERE record_type IN ('time','time_entry') AND (original_id IN (?) OR correction_id IN (?))", ids, 2);
    if (has('crew_shared_expense_allocation')) this.del('DELETE FROM crew_shared_expense_allocation WHERE time_entry_id IN (?)', ids);
    if (has('operational_time_expense_request')) this.del('DELETE FROM operational_time_expense_request WHERE time_entry_id IN (?)', ids);
    if (has('crew_time_entry_recorder')) this.del('DELETE FROM crew_time_entry_recorder WHERE time_entry_id IN (?)', ids);
    if (has('supplier_time_entry_recorder')) this.del('DELETE FROM supplier_time_entry_recorder WHERE time_entry_id IN (?)', ids);
    if (columnExists(this.sqlite, 'expense', 'time_entry_id'))
      this.del('UPDATE expense SET time_entry_id=NULL WHERE time_entry_id IN (?)', ids);
    this.del("DELETE FROM invoice_commercial_source_manifest WHERE source_type='time' AND source_id IN (?)", ids);
    this.deleteCostHistory(ids);
    this.del('DELETE FROM time_entry WHERE id IN (?)', ids);
  }

  private deleteExpenses(c: Closure, receiptDocumentIds: readonly string[]): void {
    const ids = [...c.expenses];
    if (!ids.length) return;
    const has = (table: string) => tableExists(this.sqlite, table);
    for (const id of ids) this.removeReimbursement(id);
    if (has('reimbursement_principal_series')) {
      const series = this.all(`SELECT id FROM reimbursement_principal_series WHERE expense_id IN (${marks(ids)})`, ...ids).map((r) => str(r.id));
      if (has('reimbursement_principal_authority_event'))
        this.del('DELETE FROM reimbursement_principal_authority_event WHERE series_id IN (?)', series);
      if (has('reimbursement_principal_revision')) {
        this.del('DELETE FROM reimbursement_principal_revision WHERE series_id IN (?)', series);
      }
      this.del('DELETE FROM reimbursement_principal_series WHERE id IN (?)', series);
    }
    if (has('expense_classification_series')) {
      const series = this.all(`SELECT id FROM expense_classification_series WHERE expense_id IN (${marks(ids)})`, ...ids).map((r) => str(r.id));
      if (has('expense_classification_authority_event'))
        this.del('DELETE FROM expense_classification_authority_event WHERE series_id IN (?)', series);
      if (has('expense_classification_revision')) {
        this.del('DELETE FROM expense_classification_revision WHERE series_id IN (?)', series);
      }
      this.del('DELETE FROM expense_classification_series WHERE id IN (?)', series);
    }
    if (has('crew_shared_expense_allocation_group')) {
      this.del(
        'DELETE FROM crew_shared_expense_allocation WHERE group_id IN (SELECT id FROM crew_shared_expense_allocation_group WHERE expense_id IN (?))',
        ids,
      );
      this.del('DELETE FROM crew_shared_expense_allocation_group WHERE expense_id IN (?)', ids);
    }
    for (const table of ['crew_expense_recorder', 'crew_expense_request', 'operational_time_expense_request', 'supplier_expense_recharge', 'supplier_expense_recovery'])
      if (has(table)) this.del(`DELETE FROM ${table} WHERE expense_id IN (?)`, ids);
    if (has('currency_conversion')) this.del('DELETE FROM currency_conversion WHERE source_id IN (?)', ids);
    this.del("DELETE FROM report_source WHERE source_type='expense' AND source_id IN (?)", ids);
    this.del("DELETE FROM record_correction_link WHERE record_type='expense' AND (original_id IN (?) OR correction_id IN (?))", ids, 2);
    this.del("DELETE FROM invoice_commercial_source_manifest WHERE source_type='expense' AND source_id IN (?)", ids);
    this.deleteCostHistory(ids);
    this.del('DELETE FROM expense WHERE id IN (?)', ids);
    if (receiptDocumentIds.length) {
      if (tableExists(this.sqlite, 'document_access_event'))
        this.del('DELETE FROM document_access_event WHERE document_id IN (?)', receiptDocumentIds);
      if (tableExists(this.sqlite, 'upload_reservation'))
        this.del('UPDATE upload_reservation SET document_id=NULL WHERE document_id IN (?)', receiptDocumentIds);
      this.del('DELETE FROM document WHERE id IN (?)', receiptDocumentIds);
    }
  }

  /** Which number counter each deleted invoice number came from (read before deletion). */
  private invoiceNumbers(invoiceIds: readonly string[]): Row[] {
    if (!invoiceIds.length) return [];
    const revisionNumbers = invoiceRevisionsAvailable(this.sqlite)
      ? `UNION SELECT r.invoice_number,i.project_id,i.stream_type,br.legal_entity_id FROM invoice_revision r
           JOIN invoice i ON i.id=r.invoice_id LEFT JOIN billing_rule br ON br.id=i.billing_rule_id
          WHERE i.id IN (${marks(invoiceIds)})`
      : '';
    return this.all(
      `SELECT i.invoice_number,i.project_id,i.stream_type,br.legal_entity_id FROM invoice i
         LEFT JOIN billing_rule br ON br.id=i.billing_rule_id
        WHERE i.id IN (${marks(invoiceIds)}) AND i.invoice_number IS NOT NULL
        ${revisionNumbers} ORDER BY invoice_number`,
      ...invoiceIds,
      ...(revisionNumbers ? invoiceIds : []),
    );
  }

  private numberScopes(invoiceIds: readonly string[]): Array<{ number: string; scope: string; scopeId: string; sequence: number }> {
    const rows = this.invoiceNumbers(invoiceIds);
    const scopes: Array<{ number: string; scope: string; scopeId: string; sequence: number }> = [];
    for (const row of rows) {
      const number = str(row.invoice_number);
      const stem = tableExists(this.sqlite, 'project_invoice_number_series')
        ? (this.sqlite.prepare('SELECT stem FROM project_invoice_number_series WHERE project_id=?').get(str(row.project_id)) as
            | { stem: string }
            | undefined)?.stem
        : undefined;
      const project = stem && number.startsWith(`${stem}-`) ? /^(\d{1,9})$/u.exec(number.slice(stem.length + 1)) : null;
      if (project) {
        scopes.push({ number, scope: PROJECT_INVOICE_SEQUENCE_SCOPE, scopeId: str(row.project_id), sequence: Number(project[1]) });
        continue;
      }
      const yearly = /^(CN-)?(.+)-(\d{4})-(\d+)$/u.exec(number);
      if (yearly && row.legal_entity_id)
        scopes.push({
          number,
          scope: yearly[1] ? 'credit_note' : 'invoice',
          scopeId: `${str(row.legal_entity_id)}:${yearly[3]}`,
          sequence: Number(yearly[4]),
        });
    }
    return scopes;
  }

  /**
   * The counter of each series steps back over the freed numbers at its end, so the next
   * invoice gets the first freed number. A counter the Owner moved further ahead is only
   * stepped back over numbers this deletion freed.
   */
  private rewindNumbers(scopes: ReturnType<OwnerTestDataPurge['numberScopes']>): void {
    const byScope = new Map<string, { scope: string; scopeId: string; sequences: Set<number> }>();
    for (const entry of scopes) {
      const key = `${entry.scope}\u0000${entry.scopeId}`;
      const group = byScope.get(key) ?? { scope: entry.scope, scopeId: entry.scopeId, sequences: new Set<number>() };
      group.sequences.add(entry.sequence);
      byScope.set(key, group);
    }
    for (const group of byScope.values()) {
      const row = this.sqlite
        .prepare('SELECT next_value FROM number_sequence WHERE scope=? AND scope_id=?')
        .get(group.scope, group.scopeId) as { next_value: number } | undefined;
      if (!row) continue;
      let next = Number(row.next_value);
      while (next > 1 && group.sequences.has(next - 1)) next -= 1;
      if (next !== Number(row.next_value))
        this.sqlite
          .prepare('UPDATE number_sequence SET next_value=?,version=version+1 WHERE scope=? AND scope_id=?')
          .run(next, group.scope, group.scopeId);
    }
  }
}

/**
 * Runs `work` with the BEFORE DELETE/UPDATE guard triggers of `tables` suspended. Guards are
 * triggers whose whole body is `SELECT RAISE(...)`; triggers that maintain other rows keep
 * running. They are recreated from their stored SQL before the caller's transaction commits,
 * and a rollback restores them as well, so no other connection ever runs without them.
 */
export function withGuardsSuspended<T>(sqlite: DatabaseSync, tables: readonly string[], work: () => T): T {
  if (!tables.length) return work();
  const triggers = sqlite
    .prepare(`SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name IN (${marks(tables)})`)
    .all(...tables) as Array<{ name: string; sql: string }>;
  const guards = triggers.filter((trigger) => {
    const header = /^\s*CREATE\s+TRIGGER\s+(?:IF\s+NOT\s+EXISTS\s+)?\S+\s+BEFORE\s+(DELETE|UPDATE)\b/iu.exec(trigger.sql);
    if (!header) return false;
    const body = trigger.sql.slice(trigger.sql.search(/\bBEGIN\b/iu) + 5).replace(/\bEND\s*;?\s*$/iu, '');
    return /RAISE\s*\(/iu.test(body) && !/\b(INSERT|UPDATE|DELETE|REPLACE)\b/iu.test(body);
  });
  for (const guard of guards) sqlite.exec(`DROP TRIGGER "${guard.name.replaceAll('"', '""')}"`);
  try {
    return work();
  } finally {
    for (const guard of guards) sqlite.exec(guard.sql);
  }
}
