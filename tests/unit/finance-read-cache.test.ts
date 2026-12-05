import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { financeResultCache } from '../../apps/portal/src/lib/server/finance-read-cache';

it('reuses committed results and sees writes, rollbacks and independent connections', () => {
  const directory = mkdtempSync(join(tmpdir(), 'finance-read-cache-'));
  const path = join(directory, 'finance.db');
  const db = new DatabaseSync(path);
  const writer = new DatabaseSync(path);
  try {
    db.exec(
      'PRAGMA journal_mode=WAL; CREATE TABLE amounts (n INTEGER); INSERT INTO amounts VALUES (7)',
    );
    const cache = financeResultCache<number>();
    let reads = 0;
    const value = (key = 'owner') =>
      cache(db, key, () => {
        reads++;
        return Number(db.prepare('SELECT sum(n) n FROM amounts').get()!.n);
      });
    expect(value()).toBe(7);
    expect(value()).toBe(7);
    expect(reads).toBe(1);
    expect(value('auditor')).toBe(7);
    writer.exec('INSERT INTO amounts VALUES (8)');
    expect(value()).toBe(15);
    db.exec('BEGIN; INSERT INTO amounts VALUES (20)');
    expect(value()).toBe(35);
    db.exec('ROLLBACK');
    expect(value()).toBe(15);
    db.exec('UPDATE amounts SET n=0');
    expect(value()).toBe(0);
  } finally {
    db.close();
    writer.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
