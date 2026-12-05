import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { resetExternalIncomeSchemaDetection } from '@ja/database';

/**
 * "Amount invoiced outside" ships its schema as reviewed SQL
 * (docs/r-migrations/ext-income-schema.sql); the release lead turns it into the next numbered
 * migration at integration. Tests apply the exact same file.
 */
export const EXT_INCOME_SCHEMA_SQL = readFileSync(
  resolve(process.cwd(), 'docs/r-migrations/ext-income-schema.sql'),
  'utf8',
);

export function applyExtIncomeSchema(sqlite: DatabaseSync): void {
  sqlite.exec(EXT_INCOME_SCHEMA_SQL);
  resetExternalIncomeSchemaDetection(sqlite);
}
