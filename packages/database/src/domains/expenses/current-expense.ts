import type { DatabaseSync } from 'node:sqlite';
import { currentCurrencyConversion } from '../fx/currency-conversion.ts';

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
  const select = columns
    .map((column) => {
      if (!hasRevisions) return 'base.' + column;
      if (column === 'version')
        return "base.version+COALESCE(json_extract(rev.details_json,'$.revisionCount'),0) AS version";
      if (column === 'updated_at') return 'COALESCE(rev.occurred_at,base.updated_at) AS updated_at';
      if (!fields.has(column)) return 'base.' + column;
      return (
        `CASE WHEN rev.id IS NULL OR json_type(rev.after_json,'$.${column}') IS NULL THEN base.` +
        column +
        " ELSE json_extract(rev.after_json,'$." +
        column +
        "') END AS " +
        column
      );
    })
    .concat(optional.map((column) => 'NULL AS ' + column))
    .join(',');
  if (!hasRevisions) return '(SELECT ' + select + ' FROM expense base)';
  const relation =
    '(SELECT ' +
    select +
    ' FROM expense base LEFT JOIN audit_event rev ON rev.id=(SELECT id FROM audit_event WHERE entity_id=base.id AND ' +
    sourceRevision +
    ' ORDER BY occurred_at DESC,rowid DESC LIMIT 1))';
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
    fx_rate_bps: n(row.fx_rate_bps),
    approval_state: String(row.approval_state),
  };
}

export function originalReceiptRevision(sqlite: DatabaseSync, id: string) {
  const row = sqlite
    .prepare(
      'SELECT before_json, count(*) OVER () AS revisions FROM audit_event WHERE entity_id=? AND ' +
        sourceRevision +
        ' ORDER BY occurred_at,rowid LIMIT 1',
    )
    .get(id);
  if (!row) return null;
  return {
    original: JSON.parse(String(row.before_json)) as ReceiptSnapshot,
    revisionCount: Number(row.revisions),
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
  if (target === after.currency) {
    after.project_currency_amount_minor = after.amount_minor;
    return;
  }
  const conversion = currentCurrencyConversion(sqlite, 'expense', id, target);
  after.project_currency_amount_minor =
    conversion?.sourceCurrency === after.currency &&
    conversion.documentDate === after.spent_on &&
    conversion.sourceAmountMinor === String(after.amount_minor)
      ? Number(conversion.targetAmountMinor)
      : null;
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
