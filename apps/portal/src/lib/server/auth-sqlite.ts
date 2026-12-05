import { NodeSqliteDialect } from '@better-auth/kysely-adapter/node-sqlite-dialect';
import { isDatabaseBusyError } from '@ja/database';
import type { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';

// Only acquisition is retried. Credentials, session hooks and SQL mutations run once.
async function acquireWriter(sqlite: DatabaseSync): Promise<void> {
  const deadline = performance.now() + 5000;
  let backoff = 10;
  for (;;) {
    try {
      sqlite.exec('BEGIN IMMEDIATE');
      return;
    } catch (error) {
      const remaining = deadline - performance.now();
      if (!isDatabaseBusyError(error) || remaining <= 0) throw error;
      await delay(Math.min(backoff, remaining));
      backoff = Math.min(2 * backoff, 200);
    }
  }
}

export function authSqliteDatabase(sqlite: DatabaseSync) {
  // This is the dedicated Better Auth connection. The dialect holds its
  // connection mutex until executeQuery (including asynchronous waits) settles.
  const { timeout } = sqlite.prepare('PRAGMA busy_timeout').get() as { timeout: number };
  const dialect = new NodeSqliteDialect({
    database: sqlite,
    async onCreateConnection(connection) {
      const execute = connection.executeQuery.bind(connection);
      connection.executeQuery = async function <R>(query: Parameters<typeof execute>[0]) {
        // Better Auth also runs explicit transactions (e.g. signup, across a
        // password hash). Leave their lock timing and rollback semantics intact.
        const kind = query.query.kind;
        if (
          sqlite.isTransaction ||
          (kind !== 'InsertQueryNode' && kind !== 'UpdateQueryNode' && kind !== 'DeleteQueryNode')
        )
          return execute<R>(query);

        sqlite.exec('PRAGMA busy_timeout=0');
        try {
          await acquireWriter(sqlite);
        } finally {
          sqlite.exec(`PRAGMA busy_timeout=${timeout}`);
        }
        try {
          const result = await execute<R>(query);
          sqlite.exec('COMMIT');
          return result;
        } finally {
          if (sqlite.isTransaction) sqlite.exec('ROLLBACK');
        }
      };
    },
  });
  return { dialect, type: 'sqlite' as const, transaction: true };
}
