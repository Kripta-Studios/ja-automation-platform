// Disposable-DB helper for tests/e2e/money-wrap-detector.mjs.
// Makes a freshly seeded demo database "long-amount heavy" so wrapping bugs show up:
//   - every *_minor money column is multiplied by MONEYWRAP_FACTOR (default 100, so a
//     $19,031.25 total becomes 1,903,125.00),
//   - every USD currency column becomes AED (long code: "AED 1,903,125.00"),
//   - every other expense becomes SAR (foreign-currency receipts).
// Append-only guard triggers are dropped for the update and recreated afterwards.
// Usage: node tests/e2e/money-wrap-inflate-db.mjs /tmp/claude-moneywrap-x/app.sqlite
// NEVER point this at a real database.
import { DatabaseSync } from 'node:sqlite';

const path = process.argv[2];
if (!path || !path.startsWith('/tmp/')) {
  console.error('Pass a disposable database path under /tmp/.');
  process.exit(2);
}
const factor = Number(process.env.MONEYWRAP_FACTOR ?? 100);
const db = new DatabaseSync(path);
const triggers = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='trigger' AND sql IS NOT NULL").all();
const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
  .all()
  .map((row) => row.name);
db.exec('PRAGMA foreign_keys=OFF; BEGIN');
for (const { name } of triggers) db.exec(`DROP TRIGGER "${name}"`);
let columns = 0;
for (const table of tables) {
  const info = db.prepare(`PRAGMA table_info("${table}")`).all();
  const sets = [];
  for (const { name, type } of info) {
    if (/_minor$/.test(name) && /INT/i.test(type || 'INTEGER')) sets.push(`"${name}" = "${name}" * ${factor}`);
    else if (/currency$/.test(name) && !/^exchange_rate$/.test(table))
      sets.push(`"${name}" = CASE WHEN "${name}" = 'USD' THEN 'AED' ELSE "${name}" END`);
  }
  if (!sets.length) continue;
  columns += sets.length;
  db.exec(`UPDATE "${table}" SET ${sets.join(', ')}`);
}
db.exec("UPDATE expense SET currency = 'SAR' WHERE rowid % 2 = 0");
for (const { sql } of triggers) db.exec(sql);
db.exec('COMMIT');
console.log(`inflated ${columns} column(s) in ${path} (x${factor}, USD->AED, half the expenses SAR)`);
db.close();
