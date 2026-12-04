import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

/**
 * R5 ships its schema as reviewed SQL (docs/r-migrations/r5-schema.sql); the release lead turns
 * it into the next numbered migration at integration. Tests apply the exact same file.
 */
export const R5_SCHEMA_SQL = readFileSync(
  resolve(process.cwd(), 'docs/r-migrations/r5-schema.sql'),
  'utf8',
);

export function applyR5Schema(sqlite: DatabaseSync): void {
  sqlite.exec(R5_SCHEMA_SQL);
}
