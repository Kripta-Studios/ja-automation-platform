import { statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

type Observation = {
  path: string;
  inode: bigint;
  device: bigint;
  reader: DatabaseSync;
  version: number;
  generation: object;
};
let current: Observation | undefined;

/** data_version is comparable only on the same connection. A separate read-only observer
 * sees commits from every request, including the writer that owns the next read. */
export function financeDatabaseGeneration(db: DatabaseSync): object | undefined {
  const path = db.location?.();
  if (!path || db.isTransaction) return;
  try {
    const file = statSync(path, { bigint: true });
    if (
      !current ||
      current.path !== path ||
      current.inode !== file.ino ||
      current.device !== file.dev
    ) {
      current?.reader.close();
      current = undefined;
      const reader = new DatabaseSync(path, { readOnly: true });
      current = { path, inode: file.ino, device: file.dev, reader, version: -1, generation: {} };
    }
    const version = Number(current.reader.prepare('PRAGMA data_version').get()!.data_version);
    if (version !== current.version) {
      current.generation = {};
      current.version = version;
    }
    return current.generation;
  } catch {
    // In-memory databases and connections without an observer always use the normal read.
    return undefined;
  }
}

/** Cache small derived values only for the lifetime of a committed database version.
 * The caller supplies the authorized viewer scope and all non-database inputs in its key. */
export function financeResultCache<T>() {
  const byVersion = new WeakMap<object, Map<string, { at: number; value: T }>>();
  return (db: DatabaseSync, key: string, compute: () => T): T => {
    const version = financeDatabaseGeneration(db);
    if (!version) return compute();
    let entries = byVersion.get(version);
    const hit = entries?.get(key);
    const now = Date.now();
    if (hit && now - hit.at < 5 * 60 * 1000) return hit.value;
    const value = compute();
    if (version !== financeDatabaseGeneration(db)) return value;
    if (!entries) {
      entries = new Map();
      byVersion.set(version, entries);
    }
    if (entries.size >= 64) entries.delete(entries.keys().next().value!);
    entries.set(key, { at: now, value });
    return value;
  };
}
