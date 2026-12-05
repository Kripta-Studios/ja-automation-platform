import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { openDatabase } from '@ja/database';
import { expect, it } from 'vitest';
import { authSqliteDatabase } from '$lib/server/auth-sqlite';

it('signs in once when a concurrent writer must release its lock on the same event loop', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ja-auth-login-contention-'));
  const path = join(directory, 'auth.sqlite');
  const holder = openDatabase(path);
  const sqlite = openDatabase(path);
  let release: NodeJS.Immediate | undefined;
  let sessionAttempts = 0;
  const auth = betterAuth({
    database: authSqliteDatabase(sqlite),
    baseURL: 'http://localhost:3000',
    secret: 'integration-only-test-secret-for-sqlite-contention',
    emailAndPassword: { enabled: true, autoSignIn: false },
    databaseHooks: {
      session: {
        create: {
          before: async () => {
            sessionAttempts++;
            holder.exec('BEGIN IMMEDIATE');
            release = setImmediate(() => holder.exec('COMMIT'));
          },
        },
      },
    },
  });
  try {
    await (await getMigrations(auth.options)).runMigrations();
    const credentials = { email: 'worker@example.test', password: 'integration-password' };
    await auth.api.signUpEmail({ body: { ...credentials, name: 'Worker' } });
    const result = await auth.api.signInEmail({ body: credentials });
    expect(result.token).toBeTruthy();
    expect(sessionAttempts).toBe(1);
    expect(holder.prepare('SELECT count(*) n FROM session').get()).toEqual({ n: 1 });
    expect(sqlite.isTransaction).toBe(false);
  } finally {
    if (release) clearImmediate(release);
    holder.close();
    sqlite.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
