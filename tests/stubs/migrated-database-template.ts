/**
 * Integration-suite speed-up: reuse one fully migrated database per migration
 * set and deployment identity instead of replaying every migration for each
 * fixture (about 7-10 s per fixture, most of the integration suite's runtime).
 *
 * Enabled only when JA_TEST_DB_TEMPLATE=1 (set by `pnpm run test:integration`
 * and by the CI integration job). Semantics are kept:
 * - the template itself is produced by the real `createDatabase()` (all
 *   migrations, contract verification, identity binding);
 * - each copy is then opened by the real `createDatabase()`, which re-runs the
 *   migrator's verification pass (identity, schema_migration rows, contract
 *   metadata hashes, final version) on the copy;
 * - anything unusual (in-memory or existing database, missing/invalid identity,
 *   a template that fails to build) falls back to the real `createDatabase()`
 *   unchanged, so fail-closed tests still see the original error.
 *
 * The cache key covers the migration directory contents, the database package
 * source and the deployment identity, so a stale template is never reused.
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { vi } from 'vitest';

type DatabaseModule = typeof import('@ja/database');

const IDENTITY_PATTERN = /^[a-z0-9][a-z0-9-]{2,62}$/;
const cacheDirectory = join(tmpdir(), 'ja-test-db-templates');
const databaseSourceRoot = resolve(process.cwd(), 'packages/database/src');
let databaseSourceDigest: string | undefined;

function hashTree(hash: ReturnType<typeof createHash>, directory: string): void {
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) hashTree(hash, path);
    else if (entry.isFile()) hash.update(entry.name).update(readFileSync(path));
  }
}

function migrationDirectory(): string | undefined {
  const configured = process.env.JA_MIGRATIONS_PATH;
  const candidates = configured
    ? [resolve(configured)]
    : [resolve(process.cwd(), 'migrations'), resolve(process.cwd(), '../../migrations')];
  return candidates.find((value) => existsSync(value));
}

function templateKey(): string | undefined {
  const tenant = process.env.JA_TENANT_ID;
  const deployment = process.env.JA_DEPLOYMENT_ID;
  if (
    !tenant ||
    !deployment ||
    !IDENTITY_PATTERN.test(tenant) ||
    !IDENTITY_PATTERN.test(deployment)
  )
    return undefined;
  const migrations = migrationDirectory();
  if (!migrations) return undefined;
  if (databaseSourceDigest === undefined) {
    const sourceHash = createHash('sha256');
    hashTree(sourceHash, databaseSourceRoot);
    databaseSourceDigest = sourceHash.digest('hex');
  }
  const hash = createHash('sha256')
    .update(databaseSourceDigest)
    .update(`\0${tenant}\0${deployment}\0${process.env.NODE_ENV ?? ''}\0`);
  hashTree(hash, migrations);
  return hash.digest('hex').slice(0, 32);
}

function isFreshPath(path: string | undefined): path is string {
  if (!path || path.startsWith(':') || path.startsWith('file:')) return false;
  try {
    return statSync(path).size === 0;
  } catch {
    return true;
  }
}

function buildTemplate(real: DatabaseModule['createDatabase'], target: string): void {
  const scratch = join(
    cacheDirectory,
    `build-${process.pid}-${Math.random().toString(36).slice(2)}`,
  );
  mkdirSync(scratch, { recursive: true });
  try {
    const { sqlite } = real(join(scratch, 'template.db'));
    const staged = join(scratch, 'staged.db');
    try {
      sqlite.prepare('VACUUM INTO ?').run(staged);
    } finally {
      sqlite.close();
    }
    // rename() is atomic, so concurrent workers never read a partial template.
    renameSync(staged, target);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

vi.mock('@ja/database', async (importOriginal) => {
  const original = await importOriginal<DatabaseModule>();
  const real = original.createDatabase;
  const createDatabase: DatabaseModule['createDatabase'] = (path) => {
    const target = path === undefined ? undefined : resolve(path);
    const key = isFreshPath(target) ? templateKey() : undefined;
    if (!target || !key) return real(path);
    const template = join(cacheDirectory, `${key}.db`);
    try {
      if (!existsSync(template)) {
        mkdirSync(cacheDirectory, { recursive: true });
        buildTemplate(real, template);
      }
      mkdirSync(dirname(target), { recursive: true });
      rmSync(target, { force: true });
      copyFileSync(template, target);
    } catch {
      rmSync(target, { force: true });
      return real(path);
    }
    return real(path);
  };
  return { ...original, createDatabase };
});
