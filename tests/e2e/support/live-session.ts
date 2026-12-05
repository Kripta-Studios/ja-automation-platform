import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { PortalRepository } from '@ja/database';
import type { Principal } from '@ja/domain';

/**
 * Worker writes are scoped by a live session (project-access.ts `assertLiveSession`), so a
 * fixture acting as a worker needs a real, unexpired session row in the disposable database.
 */
export function liveSessionPrincipal(
  sqlite: DatabaseSync,
  repository: PortalRepository,
  userId: string,
): Principal {
  const sessionId = randomUUID();
  const now = new Date().toISOString();
  sqlite
    .prepare(
      'INSERT INTO session(id,token,user_id,expires_at,created_at,updated_at,step_up_at) VALUES(?,?,?,?,?,?,NULL)',
    )
    .run(sessionId, randomUUID(), userId, new Date(Date.now() + 3_600_000).toISOString(), now, now);
  return repository.principalFor(userId, sessionId);
}
