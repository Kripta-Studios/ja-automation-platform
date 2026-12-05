import type { DatabaseSync } from 'node:sqlite';

// Migration rehearsals can read a database before the view is installed.
// Cache only a positive detection, since an open connection can be upgraded.
const upgraded = new WeakSet<DatabaseSync>();
export function datedPolicyTable(db: DatabaseSync) {
  if (upgraded.has(db)) return 'dated_project_commercial_policy';
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='view' AND name='dated_project_commercial_policy'").get())
    return 'project_commercial_policy';
  upgraded.add(db);
  return 'dated_project_commercial_policy';
}
