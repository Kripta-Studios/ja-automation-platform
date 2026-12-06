import type { DatabaseSync } from 'node:sqlite';
import { isCurrency } from '@ja/money';
import { currentCurrencyConversion, convertedExpenseProjection } from '../fx/currency-conversion.ts';

const sourceRevision =
  "entity_type='expense' AND action='expense.owner_edit' AND json_extract(details_json,'$.kind')='linked_receipt_revision'";
const fields = new Set([
  'spent_on',
  'category',
  'vendor',
  'description',
  'amount_minor',
  'currency',
  'quantity',
  'unit_amount_minor',
  'assignment_extra_item_id',
  'project_currency_amount_minor',
  'billing_amount_minor',
  'tax_amount_minor',
  'fx_rate_bps',
  'approval_state',
]);
const relations = new WeakMap<DatabaseSync, string>();
const revisionSchemas = new WeakSet<DatabaseSync>();

function hasReceiptRevisions(sqlite: DatabaseSync) {
  if (revisionSchemas.has(sqlite)) return true;
  const columns = sqlite
    .prepare(
      "SELECT count(*) AS found FROM pragma_table_info('audit_event') WHERE name IN ('id','entity_id','project_id','entity_type','action','details_json','after_json','occurred_at')",
    )
    .get();
  if (Number(columns?.found) !== 8) return false;
  revisionSchemas.add(sqlite);
  return true;
}

/** Current operational receipt, retaining the physical row for every issued/paid snapshot. */
export function currentExpenseSql(sqlite: DatabaseSync): string {
  const cached = relations.get(sqlite);
  if (cached) return cached;
  const columns = sqlite
    .prepare('PRAGMA table_info(expense)')
    .all()
    .map((row) => String(row.name));
  const hasRevisions = hasReceiptRevisions(sqlite);
  const optional = ['quantity', 'unit_amount_minor'].filter((column) => !columns.includes(column));
  const fx = hasRevisions && Boolean(sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='currency_conversion'").get());
  const after = fx ? 'COALESCE(fx.after_json,rev.after_json)' : 'rev.after_json';
  const details = fx ? 'COALESCE(fx.details_json,rev.details_json)' : 'rev.details_json';
  const select = columns
    .map((column) => {
      if (!hasRevisions) return 'base.' + column;
      if (column === 'version')
        return `base.version+COALESCE(json_extract(${details},'$.revisionCount'),0) AS version`;
      if (column === 'updated_at') return (fx ? 'COALESCE(fx.occurred_at,rev.occurred_at,base.updated_at)' : 'COALESCE(rev.occurred_at,base.updated_at)') + ' AS updated_at';
      if (!fields.has(column)) return 'base.' + column;
      if ((column === 'billing_amount_minor' || column === 'tax_amount_minor') && columns.includes('invoice_id')) {
        // A pre-projection receipt revision cannot authorize the previous customer amount after a monetary edit.
        return `CASE WHEN rev.id IS NULL THEN base.${column}
          WHEN json_type(${after},'$.${column}') IS NOT NULL THEN json_extract(${after},'$.${column}')
          WHEN base.invoice_id IS NULL AND (base.amount_minor IS NOT json_extract(${after},'$.amount_minor')
             OR base.currency IS NOT json_extract(${after},'$.currency') OR base.spent_on IS NOT json_extract(${after},'$.spent_on'))
          THEN NULL ELSE base.${column} END AS ${column}`;
      }
      return (
        `CASE WHEN rev.id IS NULL OR json_type(${after},'$.${column}') IS NULL THEN base.` +
        column +
        ` ELSE json_extract(${after},'$.` +
        column +
        "') END AS " +
        column
      );
    })
    .concat(optional.map((column) => 'NULL AS ' + column))
    .join(',');
  if (!hasRevisions) return '(SELECT ' + select + ',0 AS source_receipt_removed FROM expense base)';
  const relation =
    '(SELECT ' +
    select +
    ",CASE WHEN json_extract(rev.after_json,'$.approval_state')='void' THEN 1 ELSE 0 END AS source_receipt_removed" +
    ' FROM expense base LEFT JOIN audit_event rev ON rev.id=(SELECT id FROM audit_event WHERE entity_id=base.id AND ' +
    sourceRevision +
    ' ORDER BY occurred_at DESC,rowid DESC LIMIT 1)' +
    (fx ? ` LEFT JOIN audit_event fx ON fx.id=(SELECT a.id FROM currency_conversion c JOIN audit_event a ON a.entity_type='currency_conversion' AND a.entity_id=c.id AND a.action='currency_conversion.confirm'
       WHERE rev.id IS NOT NULL AND c.source_kind='expense' AND c.source_id=base.id AND json_extract(a.details_json,'$.receiptRevisionId')=rev.id ORDER BY a.occurred_at DESC,a.rowid DESC LIMIT 1)` : '') + ')';
  if (!optional.length) relations.set(sqlite, relation);
  return relation;
}

export type ReceiptSnapshot = {
  spent_on: string;
  category: string;
  vendor: string;
  description: string;
  currency: string;
  amount_minor: number;
  quantity: number | null;
  unit_amount_minor: number | null;
  assignment_extra_item_id: string | null;
  project_currency_amount_minor: number | null;
  billing_amount_minor: number | null;
  tax_amount_minor: number | null;
  fx_rate_bps: number | null;
  approval_state: string;
};

export function receiptSnapshot(row: Record<string, unknown>): ReceiptSnapshot {
  const n = (value: unknown) => (value == null ? null : Number(value));
  return {
    spent_on: String(row.spent_on),
    category: String(row.category),
    vendor: String(row.vendor ?? ''),
    description: String(row.description ?? ''),
    currency: String(row.currency),
    amount_minor: Number(row.amount_minor),
    quantity: n(row.quantity),
    unit_amount_minor: n(row.unit_amount_minor),
    assignment_extra_item_id:
      row.assignment_extra_item_id == null ? null : String(row.assignment_extra_item_id),
    project_currency_amount_minor: n(row.project_currency_amount_minor),
    billing_amount_minor: n(row.billing_amount_minor),
    tax_amount_minor: n(row.tax_amount_minor),
    fx_rate_bps: n(row.fx_rate_bps),
    approval_state: String(row.approval_state),
  };
}

export function originalReceiptRevision(sqlite: DatabaseSync, id: string) {
  if (!hasReceiptRevisions(sqlite)) return null;
  const row = sqlite
    .prepare(
      'SELECT before_json, last_value(id) OVER (ORDER BY occurred_at,rowid ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS latestId FROM audit_event WHERE entity_id=? AND ' +
        sourceRevision +
        ' ORDER BY occurred_at,rowid LIMIT 1',
    )
    .get(id);
  if (!row) return null;
  return {
    original: JSON.parse(String(row.before_json)) as ReceiptSnapshot,
    latestId: String(row.latestId),
    revisionCount: Number(sqlite.prepare(`SELECT current.version-base.version AS count FROM ${currentExpenseSql(sqlite)} current JOIN expense base ON base.id=current.id WHERE current.id=?`).get(id)?.count ?? 0),
  };
}

export function recheckReceiptConversion(
  sqlite: DatabaseSync,
  id: string,
  projectId: string,
  after: ReceiptSnapshot,
) {
  const target = String(
    sqlite.prepare('SELECT currency FROM project WHERE id=?').get(projectId)!.currency,
  );
  after.fx_rate_bps = null;
  const conversion = target === after.currency ? null : currentCurrencyConversion(sqlite, 'expense', id, target);
  after.project_currency_amount_minor = target === after.currency ? after.amount_minor :
    conversion?.sourceCurrency === after.currency &&
    conversion.documentDate === after.spent_on &&
    conversion.sourceAmountMinor === String(after.amount_minor)
      ? Number(conversion.targetAmountMinor)
      : null;
  const row = sqlite.prepare(
    'SELECT client_treatment,billing_treatment,markup_bps,commercial_classification_state,invoice_id FROM expense WHERE id=?',
  ).get(id);
  if (!row || row.invoice_id || row.commercial_classification_state === 'unclassified' || !isCurrency(target)) return;
  const item = after.assignment_extra_item_id
    ? sqlite.prepare('SELECT client_unit_minor FROM assignment_extra_item WHERE id=?').get(after.assignment_extra_item_id)
    : null;
  const unitCharge = item?.client_unit_minor == null ? undefined : BigInt(String(item.client_unit_minor)) * BigInt(after.quantity ?? 1);
  if (after.project_currency_amount_minor === null) {
    after.billing_amount_minor = null;
    after.tax_amount_minor = null;
    return;
  }
  const tax = sqlite.prepare('SELECT tax_bps FROM expense_classification_revision WHERE expense_id=? ORDER BY revision_number DESC LIMIT 1').get(id);
  const projection = convertedExpenseProjection(BigInt(after.project_currency_amount_minor), target, {
    client_treatment: String(row.client_treatment), billing_treatment: String(row.billing_treatment),
    markup_bps: Number(row.markup_bps ?? 0),
  }, Number(tax?.tax_bps ?? 0), unitCharge);
  after.billing_amount_minor = Number(projection.billingAmountMinor);
  after.tax_amount_minor = Number(projection.taxAmountMinor);
}

export function correctedExpenseIds(sqlite: DatabaseSync, projectId: string): Set<string> {
  if (!hasReceiptRevisions(sqlite)) return new Set();
  return new Set(
    sqlite
      .prepare(
        'SELECT DISTINCT entity_id FROM audit_event WHERE project_id=? AND ' + sourceRevision,
      )
      .all(projectId)
      .map((row) => String(row.entity_id)),
  );
}
