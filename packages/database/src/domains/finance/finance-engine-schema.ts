import type { DatabaseSync } from 'node:sqlite';

/**
 * Runtime detection of the R4 schema (docs/r-migrations/R4-schema.sql). The numbered
 * migration is created by the lead at integration; until it is applied every R4 write is
 * skipped and every R4 read falls back to today's behaviour:
 * - the invoice freeze writes the 0020 kinds (`time`, `expense`) exactly as before;
 * - issued invoices are read through those kinds (label "Cost frozen with the old rule");
 * - the overhead overlay is off.
 * Results are cached per connection once present (columns are never dropped).
 */
const ready = new WeakMap<DatabaseSync, { snapshot: boolean; overhead: boolean }>();

function columns(sqlite: DatabaseSync, table: string): Set<string> {
  try {
    return new Set(
      (sqlite.prepare(`SELECT name FROM pragma_table_info(?)`).all(table) as Array<{ name: string }>).map(
        (row) => row.name,
      ),
    );
  } catch {
    return new Set();
  }
}

function detect(sqlite: DatabaseSync): { snapshot: boolean; overhead: boolean } {
  const cached = ready.get(sqlite);
  if (cached && cached.snapshot && cached.overhead) return cached;
  const snapshot = columns(sqlite, 'finance_internal_cost_snapshot');
  const policy = columns(sqlite, 'project_commercial_policy');
  const result = {
    snapshot: ['invoice_id', 'cost_revision', 'original_currency', 'fx_rate_decimal', 'fx_source', 'terms_json'].every(
      (name) => snapshot.has(name),
    ),
    overhead: policy.has('overhead_enabled'),
  };
  ready.set(sqlite, result);
  return result;
}

/** The fx / revision columns of finance_internal_cost_snapshot exist (plan 6.2). */
export function hasR4CostSnapshotSchema(sqlite: DatabaseSync): boolean {
  return detect(sqlite).snapshot;
}

/** project_commercial_policy.overhead_enabled exists (plan 3.4). */
export function hasR4OverheadSchema(sqlite: DatabaseSync): boolean {
  return detect(sqlite).overhead;
}

/** Message of the 409 an R4-only action answers while the schema is missing. */
export const R4_SCHEMA_MISSING_MESSAGE = 'This needs the database update of the finance release.';

/** Test hook: forget what was detected for a connection (after applying the R4 SQL). */
export function resetR4SchemaDetection(sqlite: DatabaseSync): void {
  ready.delete(sqlite);
}
