import type { DatabaseSync } from 'node:sqlite';

/**
 * `client_contact.archived_at` (plan 04 section 9.2, R2 migration). Until the column exists
 * every contact is active and archive/restore are refused with a clear message. Only a
 * positive answer is cached: a database being upgraded gains the column later.
 * No imports from the repository, so the client repository can use it without a cycle.
 */
const supported = new WeakMap<DatabaseSync, true>();

export function clientContactArchiveSupported(sqlite: DatabaseSync): boolean {
  if (supported.get(sqlite)) return true;
  const exists = Boolean(
    sqlite.prepare("SELECT 1 FROM pragma_table_info('client_contact') WHERE name='archived_at'").get(),
  );
  if (exists) supported.set(sqlite, true);
  return exists;
}

/** SQL condition for active contacts (empty before the migration). */
export function activeClientContactSql(sqlite: DatabaseSync, alias?: string): string {
  if (!clientContactArchiveSupported(sqlite)) return '';
  if (alias !== undefined && !/^[a-z_][a-z0-9_]*$/u.test(alias)) throw new Error('Unsafe contact alias');
  return ` AND ${alias ? `${alias}.` : ''}archived_at IS NULL`;
}
