import { currentInvoiceExpenseIds } from './invoice-current-expense.ts';
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { currentInvoiceVersion } from './invoice-current-version.ts';
import { invoicePresentationObject } from './invoice-draft-details.ts';
import { ValidationError } from '../../repository.ts';

export type RepeatCharge = Readonly<{
  invoiceId: string; revision: number; lineId: string; unit?: string; confirmed: true; reason: string;
}>;

export function repeatableInvoiceLines(sqlite: DatabaseSync, projectId: string, invoiceId: string) {
  const invoice = sqlite.prepare(`SELECT i.id,br.legal_entity_id FROM invoice i JOIN billing_rule br ON br.id=i.billing_rule_id
    WHERE i.id=? AND i.project_id=? AND i.state IN ('issued','sent','partially_paid','paid','overdue')
    AND i.voided_at IS NULL AND i.issued_at IS NOT NULL AND i.invoice_number IS NOT NULL`).get(invoiceId,projectId);
  const version = invoice ? currentInvoiceVersion(sqlite, invoiceId) : null;
  if (!version) return [];
  const doc = invoicePresentationObject(version.snapshotJson);
  const issuer = invoicePresentationObject(doc.legalEntity).id;
  if (!Array.isArray(doc.lines) || doc.documentType === 'credit_note' || typeof issuer !== 'string') return [];
  const expenseIds = doc.lines.map(invoicePresentationObject).filter((line) => line.source_type === 'expense').map((line) => String(line.source_id));
  const liveExpenses = currentInvoiceExpenseIds(sqlite,projectId,expenseIds);
  return doc.lines.flatMap((raw: unknown) => {
    const line = invoicePresentationObject(raw);
    const snapshot = invoicePresentationObject(line.snapshot_json ?? line.snapshot);
    const sourceType = String(line.source_type);
    if (sourceType === 'expense' && !liveExpenses.has(String(line.source_id))) return [];
    const dated = sourceType === 'billing_adjustment' && ['per_diem','allowance'].includes(String(snapshot.extraKind));
    if (!dated && sourceType !== 'time' && sourceType !== 'expense') return [];
    const amount = String(line.subtotal_minor ?? line.net_amount_minor ?? '');
    const rate = String(line.unit_price_minor ?? '');
    if (!/^\d+$/u.test(amount) || !/^\d+$/u.test(rate) || BigInt(amount) <= 0n) return [];
    const numerator = Number(line.quantity_numerator), denominator = Number(line.quantity_denominator);
    if (!Number.isSafeInteger(numerator) || numerator <= 0 || !Number.isSafeInteger(denominator) || denominator <= 0) return [];
    const units: string[] = dated && Array.isArray(snapshot.extraUnits) ? snapshot.extraUnits.map(String) : [];
    const unitAmounts: Record<string,string> = {};
    if (dated && units.length && new Set(units).size === units.length && numerator === units.length * denominator &&
        BigInt(units.length) * BigInt(rate) === BigInt(amount))
      for (const unit of units) unitAmounts[unit] = rate;
    return [{ invoiceId, revision: version.revisionNumber, invoiceNumber: version.invoiceNumber, hash: version.calculationHash,
      issuerId: issuer, purchaseNo: typeof doc.purchaseNo === 'string' && doc.purchaseNo.trim() ? doc.purchaseNo.trim() : null, lineId: String(line.id), sourceType, sourceId: String(line.source_id),
      description: String(line.description), currency: version.currency, subtotalMinor: amount, quantityNumerator: numerator,
      quantityDenominator: denominator, unitPriceMinor: rate, units, unitAmounts }];
  });
}

export function resolveRepeatCharges(sqlite: DatabaseSync, projectId: string, charges: readonly RepeatCharge[]) {
  if (charges.length > 200) throw new ValidationError('Select at most 200 previously invoiced charges.');
  const seen = new Set<string>();
  const cache = new Map<string,ReturnType<typeof repeatableInvoiceLines>>();
  return charges.map((charge) => {
    if (charge.confirmed !== true || (charge.reason != null && typeof charge.reason !== 'string') || (charge.reason?.trim().length ?? 0) > 500)
      throw new ValidationError('Confirm charging this line again. Any note must be 500 characters or fewer.');
    let lines = cache.get(charge.invoiceId);
    if (!lines) { lines = repeatableInvoiceLines(sqlite,projectId,charge.invoiceId); cache.set(charge.invoiceId,lines); }
    const original = lines.find((l) => l.lineId === charge.lineId && l.revision === charge.revision);
    if (!original) throw new ValidationError('The original invoice or line changed. Review the current invoice and confirm the charge again.');
    const dated = original.sourceType === 'billing_adjustment';
    if (dated ? !charge.unit || !Object.hasOwn(original.unitAmounts,charge.unit) : charge.unit !== undefined)
      throw new ValidationError('Select a dated unit charged at an identifiable amount on the current invoice.');
    const id = createHash('sha256').update(JSON.stringify([charge.invoiceId,charge.lineId,charge.unit ?? null])).digest('hex');
    if (seen.has(id)) throw new ValidationError('This charge is selected more than once.');
    seen.add(id);
    return { ...original, id, reference: { ...charge, reason: charge.reason?.trim() || 'Confirmed charging this previously invoiced item again' }, amount: charge.unit ? original.unitAmounts[charge.unit]! : original.subtotalMinor };
  });
}
