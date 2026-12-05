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
  sqlite.exec('PRAGMA busy_timeout=0');
  const dialect = new NodeSqliteDialect({
    database: sqlite,
    async onCreateConnection(connection) {
      const execute = connection.executeQuery.bind(connection);
      connection.executeQuery = async function <R>(query: Parameters<typeof execute>[0]) {
        // The driver starts explicit Better Auth transactions using raw "begin".
        // Take the writer slot before reading a snapshot that will be updated.
        if (query.sql === 'begin') {
          await acquireWriter(sqlite);
          return { rows: [] };
        }
        const kind = query.query.kind;
        if (
          sqlite.isTransaction ||
          (kind !== 'InsertQueryNode' && kind !== 'UpdateQueryNode' && kind !== 'DeleteQueryNode')
        )
          return execute<R>(query);

        await acquireWriter(sqlite);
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
