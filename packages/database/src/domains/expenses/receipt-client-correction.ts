import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { proportionalReceiptTax, type Principal } from '@ja/domain';
import { currentExpenseSql } from './current-expense.ts';
import { ConflictError, ValidationError, type PortalRepository } from '../../repository.ts';
import { V3Repository } from '../../v3-repository.ts';
import { OwnerRecordManagement } from '../owner/owner-record-management.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';

const issuedStates = "('issued','sent','partially_paid','paid','overdue')";
const commandKey = (input: ReceiptClientCorrectionInput) =>
  'receipt-charge:' +
  createHash('sha256')
    .update(
      JSON.stringify([
        input.expenseId,
        input.version,
        input.invoiceId,
        input.invoiceVersion,
        input.correctedChargeMinor,
        input.reason ?? '',
        ...(input.correctedTaxMinor === undefined ? [] : [input.correctedTaxMinor]),
      ]),
    )
    .digest('hex');

export type ReceiptClientCorrection = {
  invoiceId: string;
  invoiceNumber: string | null;
  invoiceState: string;
  invoiceVersion: number;
  currency: string;
  breakdown: {
    lines: Array<{ id: string; description: string; net: string; tax: string; gross: string; receipt: number }>;
    issuedAdjustments: Array<{ id: string; amount: string }>;
    invoiceTotal: string;
    grossPayments: string;
    paymentReversals: string;
    appliedCredit: string;
  };
  originalChargeMinor: string;
  currentChargeMinor: string;
  currentTaxMinor: string;
  originalTaxMinor: string;
  taxCanEdit: boolean;
  collectedMinor: string;
  outstandingMinor: string;
  pendingAdjustmentId: string | null;
  pendingAdjustmentIds: string[];
  blocked: boolean;
  blockedReason: 'unallocated_adjustment' | 'taxed_receipt' | null;
};

function chargeHistory(sqlite: DatabaseSync, expenseId: string) {
  // Read the issued lines, including a deliberate repeat, instead of re-pricing the current receipt.
  const invoices = sqlite
    .prepare(
      `SELECT i.id,i.project_id,i.invoice_number,i.version,i.currency,i.state,
            CAST(SUM(COALESCE(l.gross_amount_minor,l.subtotal_minor+COALESCE(l.tax_amount_minor,l.tax_minor,0))) AS TEXT) original,
            CAST(SUM(COALESCE(l.tax_amount_minor,l.tax_minor,0)) AS TEXT) tax
       FROM expense e JOIN invoice i ON i.project_id=e.project_id
       JOIN invoice_line l ON l.invoice_id=i.id
      WHERE e.id=? AND i.state IN ${issuedStates}
        AND ((l.source_type='expense' AND l.source_id=e.id)
          OR (l.source_type='repeat_expense' AND json_extract(l.snapshot_json,'$.repeatedFrom.sourceId')=e.id))
      GROUP BY i.id ORDER BY i.issued_at,i.id`,
    )
    .all(expenseId) as {
    id: string;
    project_id: string;
    invoice_number: string | null;
    version: number;
    currency: string;
    state: string;
    original: string;
    tax: string;
  }[];
  return invoices.map((invoice) => {
    const adjustments = sqlite
      .prepare(
        `WITH RECURSIVE tree(id) AS (
          SELECT ? UNION SELECT a.adjustment_invoice_id FROM invoice_adjustment a
            JOIN tree ON tree.id=a.original_invoice_id JOIN invoice child ON child.id=a.adjustment_invoice_id
           WHERE child.state NOT IN ('cancelled','void','superseded')
        )
        SELECT a.idempotency_key,a.original_invoice_id parentId,i.id,i.state,CAST(i.total_minor AS TEXT) amount,CAST(i.tax_minor AS TEXT) tax,
              (SELECT e.entity_id FROM audit_event e WHERE e.project_id=i.project_id AND e.entity_type='expense' AND e.action='expense.owner_edit'
                AND json_extract(e.details_json,'$.kind')='client_charge_adjustment'
                AND json_extract(e.details_json,'$.adjustmentInvoiceId')=i.id LIMIT 1) expenseId
         FROM invoice_adjustment a JOIN invoice i ON i.id=a.adjustment_invoice_id
        WHERE a.original_invoice_id IN (SELECT id FROM tree) AND i.state NOT IN ('cancelled','void','superseded') ORDER BY i.created_at,i.rowid`,
      )
      .all(invoice.id) as {
      parentId: string;
      idempotency_key: string | null;
      id: string;
      state: string;
      amount: string;
      tax: string;
      expenseId: string | null;
    }[];
    const attributed = adjustments.filter((row) => row.expenseId === expenseId);
    const pending = attributed.filter((row) => ['draft', 'approved'].includes(row.state));
    const issued = attributed.filter((row) => !['draft', 'approved'].includes(row.state));
    const current = issued.reduce((sum, row) => sum + BigInt(row.amount), BigInt(invoice.original));
    const currentTax = issued.reduce((sum,row) => sum + BigInt(row.tax), BigInt(invoice.tax));
    // Credit outstanding debit notes before the original, otherwise a paid original could
    // show no balance while a separate debit note continued to demand payment.
    const chargeDocuments = [
      ...issued.filter((row) => BigInt(row.amount) > 0n).reverse(),
      { id: invoice.id, amount: invoice.original, tax: invoice.tax },
    ].map((doc) => ({
      id: doc.id,
      tax: issued.filter(row=>row.parentId===doc.id && BigInt(row.amount)<=0n)
        .reduce((sum,credit)=>sum+BigInt(credit.tax),BigInt(doc.tax)),
      remaining: issued
        .filter((row) => row.parentId === doc.id && BigInt(row.amount) < 0n)
        .reduce((sum, credit) => sum + BigInt(credit.amount), BigInt(doc.amount)),
    }));
    const blockedReason =
      adjustments.some((row) => !row.expenseId)
          ? ('unallocated_adjustment' as const)
          : null;
    return { invoice, current, currentTax, pending, blockedReason, chargeDocuments, attributed };
  });
}

/** Read-only, live owner scope. Amounts that belong to the whole invoice stay explicit. */
export function listReceiptClientCorrections(
  sqlite: DatabaseSync,
  principal: Principal,
  expenseId: string,
): ReceiptClientCorrection[] {
  new OwnerRecordManagement(sqlite).assertOwner(principal);
  const history = chargeHistory(sqlite, expenseId);
  if (!history.length) return [];
  const ledger = new V3Repository(sqlite).masterLedger(principal, {
    projectId: history[0]!.invoice.project_id,
  });
  return history.map(({ invoice, current, currentTax, pending, blockedReason, attributed }) => {
    const balance = ledger.find((row) => row.invoiceId === invoice.id);
    if (!balance) throw new ConflictError('Invoice balance could not be verified');
    return {
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoice_number,
      invoiceState: invoice.state,
      invoiceVersion: invoice.version,
      currency: invoice.currency,
      breakdown: {
        lines: sqlite.prepare(`SELECT l.id,l.description,
          CAST(l.subtotal_minor AS TEXT) net,CAST(COALESCE(l.tax_amount_minor,l.tax_minor,0) AS TEXT) tax,
          CAST(COALESCE(l.gross_amount_minor,l.subtotal_minor+COALESCE(l.tax_amount_minor,l.tax_minor,0)) AS TEXT) gross,
          CASE WHEN (l.source_type='expense' AND l.source_id=?)
                 OR (l.source_type='repeat_expense' AND json_extract(l.snapshot_json,'$.repeatedFrom.sourceId')=?)
               THEN 1 ELSE 0 END receipt
          FROM invoice_line l WHERE l.invoice_id=? ORDER BY l.rowid`)
          .all(expenseId, expenseId, invoice.id) as ReceiptClientCorrection['breakdown']['lines'],
        issuedAdjustments: attributed.filter(note => !['draft','approved'].includes(note.state))
          .map(({ id, amount }) => ({ id, amount })),
        invoiceTotal: String(balance.totalMinor),
        grossPayments: String(balance.grossPaymentsMinor),
        paymentReversals: String(balance.paymentReversalsMinor),
        appliedCredit: String(balance.appliedCreditMinor),
      },
      originalChargeMinor: invoice.original,
      currentChargeMinor: current.toString(),
      currentTaxMinor: currentTax.toString(),
      originalTaxMinor: invoice.tax,
      taxCanEdit: !blockedReason,
      collectedMinor: String(balance.netCollectedMinor),
      outstandingMinor: String(balance.netOutstandingMinor),
      pendingAdjustmentId: pending[0]?.id ?? null,
      pendingAdjustmentIds: pending.map((note) => note.id),
      blocked: Boolean(blockedReason),
      blockedReason,
    };
  });
}

export type ReceiptClientCorrectionInput = {
  expenseId: string;
  version: number;
  invoiceId: string;
  invoiceVersion: number;
  correctedChargeMinor: string;
  correctedTaxMinor?: string;
  reason?: string;
};

/** Stage a credit/debit for this source only. The official issued invoice and bank payments keep their original history. */
export function stageReceiptClientCorrection(
  sqlite: DatabaseSync,
  repository: PortalRepository,
  principal: Principal,
  input: ReceiptClientCorrectionInput,
) {
  return runImmediateTransaction(sqlite, 'receipt-client-correction', () => {
    new OwnerRecordManagement(sqlite).assertOwner(principal);
    if (
      !/^(?:0|[1-9]\d{0,15})$/u.test(input.correctedChargeMinor) ||
      BigInt(input.correctedChargeMinor) > BigInt(Number.MAX_SAFE_INTEGER)
    )
      throw new ValidationError('Enter the corrected receipt charge in the invoice currency');
    const receipt = sqlite
      .prepare(`SELECT version FROM ${currentExpenseSql(sqlite)} WHERE id=?`)
      .get(input.expenseId);
    if (!receipt || receipt.version !== input.version)
      throw new ConflictError('The receipt changed. Reload the current charge.');
    const found = chargeHistory(sqlite, input.expenseId).find(
      (row) => row.invoice.id === input.invoiceId,
    );
    if (!found)
      throw new ConflictError('This receipt has no charge on the selected issued invoice');
    const { invoice, current, currentTax, pending, blockedReason, chargeDocuments } = found;
    const target = BigInt(input.correctedChargeMinor);
    const key = commandKey(input);
    const previous = found.attributed.filter((note) => note.idempotency_key?.startsWith(key + ':'));
    if (previous.length) {
      const expected = sqlite
        .prepare(
          `SELECT json_extract(details_json,'$.adjustmentInvoiceId') id,
                json_extract(after_json,'$.adjustmentMinor') amount, COALESCE(json_extract(after_json,'$.adjustmentTaxMinor'),'0') tax
         FROM audit_event WHERE project_id=? AND entity_type='expense' AND entity_id=? AND action='expense.owner_edit'
           AND json_extract(details_json,'$.requestHash')=?`,
        )
        .all(invoice.project_id, input.expenseId, key);
      if (
        previous.length !== expected.length ||
        expected.some(
          (row) => !previous.some((note) => note.id === row.id && note.amount === row.amount && note.tax === row.tax),
        )
      )
        throw new ConflictError('A correction document changed. Reload the current charges.');
      return {
        adjustmentInvoiceId: previous[0]!.id,
        adjustmentInvoiceIds: previous.map((note) => note.id),
        amountMinor: previous.reduce((sum, note) => sum + BigInt(note.amount), 0n).toString(),
      };
    }
    if (invoice.version !== input.invoiceVersion || pending.length)
      throw new ConflictError(
        'The invoice changed. Review the current charge and any open adjustment.',
      );
    if (blockedReason)
      throw new ConflictError(
        'Review the original invoice tax or unallocated adjustment before correcting this receipt.',
      );
    if (input.correctedTaxMinor !== undefined && !/^(?:0|[1-9]\d{0,15})$/u.test(input.correctedTaxMinor))
      throw new ValidationError('Enter the corrected tax in the invoice currency');
    // Keep the effective tax share of the existing charge when only a gross amount is changed.
    // If all of it was credited, retain the original rate for an intentionally reinstated charge.
    const basis = current > 0n ? current : BigInt(invoice.original);
    const basisTax = current > 0n ? currentTax : BigInt(invoice.tax);
    const targetTax = input.correctedTaxMinor === undefined
      ? proportionalReceiptTax(target,basis,basisTax)
      : BigInt(input.correctedTaxMinor);
    if (targetTax < 0n || targetTax > target)
      throw new ValidationError('Corrected tax cannot exceed the corrected gross charge');
    const delta = target - current;
    const taxDelta = targetTax - currentTax;
    if (!delta && !taxDelta) throw new ValidationError('The corrected charge equals the current charge');
    const parts: { id: string; amount: bigint; tax: bigint }[] = [];
    const min=(a:bigint,b:bigint)=>a<b?a:b;
    const max=(a:bigint,b:bigint)=>a>b?a:b;
    const remainingDocs=chargeDocuments.map(doc=>({...doc}));
    if (remainingDocs.some(doc=>doc.tax<0n || doc.tax>doc.remaining))
      throw new ConflictError('The remaining source tax does not reconcile with its issued documents');
    let remainingTax = taxDelta;
    if (delta>0n) {
      const tax=min(max(remainingTax,0n),delta);
      parts.push({id:invoice.id,amount:delta,tax});
      remainingTax-=tax;
    } else {
      let remainingCredit=-delta;
      for(const doc of remainingDocs) {
        const gross=min(doc.remaining,remainingCredit);
        if (!gross) continue;
        // A credit may consume at most the tax and net still present on its own parent.
        const tax=min(min(gross,doc.tax),max(-remainingTax,max(0n,gross-(doc.remaining-doc.tax))));
        parts.push({id:doc.id,amount:-gross,tax:-tax});
        doc.remaining-=gross;
        doc.tax-=tax;
        remainingCredit-=gross;
        remainingTax+=tax;
      }
    }
    // A change in the tax share can leave gross unchanged. Reclassify the uncredited
    // charge on its own document to preserve outstanding balances and transferred cash.
    for(const doc of remainingDocs) {
      if (!remainingTax) break;
      const tax=remainingTax>0n ? min(remainingTax,doc.remaining-doc.tax) : -min(-remainingTax,doc.tax);
      if (!tax) continue;
      parts.push({id:doc.id,amount:0n,tax});
      remainingTax-=tax;
    }
    if (parts.reduce((sum,p)=>sum+p.amount,0n)!==delta || parts.reduce((sum,p)=>sum+p.tax,0n)!==taxDelta)
      throw new ConflictError('The source charge and tax do not reconcile with the issued documents');
    const ids = parts.map(({ id, amount, tax }) => {
      const adjustment = repository.createInvoiceAdjustment(principal, {
        originalInvoiceId: id,
        adjustmentType: amount < 0n ? 'credit' : amount > 0n ? 'debit' : 'correction',
        amountMinor: amount,
        taxMinor: amount < 0n ? -tax : tax,
        reason: input.reason,
        idempotencyKey: key + ':' + createHash('sha256').update(id + (amount < 0n ? ':credit' : amount > 0n ? ':debit' : ':tax')).digest('hex'),
      });
      if (!adjustment.created)
        throw new ConflictError('An adjustment already used this request. Reload the invoice.');
      recordAuditEvent(sqlite, principal, 'expense.owner_edit', 'expense', input.expenseId, {
        kind: 'client_charge_adjustment',
        requestHash: key,
        projectId: invoice.project_id,
        invoiceId: invoice.id,
        adjustedInvoiceId: id,
        adjustmentInvoiceId: adjustment.id,
        currency: invoice.currency,
        before: { chargeMinor: current.toString(), taxMinor: currentTax.toString() },
        after: { requestedChargeMinor: target.toString(), requestedTaxMinor: targetTax.toString(), adjustmentMinor: amount.toString(), adjustmentTaxMinor: tax.toString() },
        reason: input.reason ?? '',
      });
      return adjustment.id;
    });
    if (!parts.some((part) => part.id === invoice.id)) {
      // The root's correction context changed even when only a child debit received a credit.
      sqlite
        .prepare('UPDATE invoice SET version=version+1,updated_at=? WHERE id=? AND version=?')
        .run(new Date().toISOString(), invoice.id, invoice.version);
    }
    return {
      adjustmentInvoiceId: ids[0]!,
      adjustmentInvoiceIds: ids,
      amountMinor: delta.toString(),
    };
  });
}

/** A failed source save (including a stale version) rolls back every staged adjustment. */
export function saveReceiptWithClientCorrections<T extends object>(
  sqlite: DatabaseSync,
  repository: PortalRepository,
  principal: Principal,
  source: { expenseId: string; version: number; reason: string },
  targets: ReadonlyArray<
    Pick<ReceiptClientCorrectionInput, 'invoiceId' | 'invoiceVersion' | 'correctedChargeMinor' | 'correctedTaxMinor'>
  >,
  save: (hasClientAdjustments: boolean) => T,
) {
  if (!targets.length) return save(false);
  return runImmediateTransaction(sqlite, 'expense-source-and-client-corrections', () => {
    const seen = new Set<string>();
    const clientAdjustments = targets.map((target) => {
      if (seen.has(target.invoiceId)) throw new ValidationError('Choose each invoice once.');
      seen.add(target.invoiceId);
      return stageReceiptClientCorrection(sqlite, repository, principal, { ...source, ...target });
    });
    return { ...save(true), clientAdjustments };
  });
}
