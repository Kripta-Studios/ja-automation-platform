// Disposable-DB helper for tests/e2e/money-wrap-detector.mjs.
// Gives every active demo user a local credential password (MONEYWRAP_PASSWORD, default below).
// Usage: node tests/e2e/money-wrap-seed-credentials.mjs /tmp/claude-moneywrap-x/app.sqlite
// NEVER point this at a real database.
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';

const path = process.argv[2];
if (!path || !path.startsWith('/tmp/')) {
  console.error('Pass a disposable database path under /tmp/.');
  process.exit(2);
}
const password = process.env.MONEYWRAP_PASSWORD ?? 'moneywrap-local-only-password-1';
const db = new DatabaseSync(path);
const now = new Date().toISOString();
const hash = await hashPassword(password);
for (const { id, email } of db.prepare("SELECT id,email FROM user WHERE status='active'").all()) {
  db.prepare(
    `INSERT INTO account(id,issuer,account_id,provider_id,user_id,password,created_at,updated_at)
     VALUES(?,?,?,?,?,?,?,?)
     ON CONFLICT(provider_id,account_id) DO UPDATE SET password=excluded.password, updated_at=excluded.updated_at`,
  ).run(randomUUID(), 'local:credential', id, 'credential', id, hash, now, now);
  console.log('credential set for', email);
}
db.close();
