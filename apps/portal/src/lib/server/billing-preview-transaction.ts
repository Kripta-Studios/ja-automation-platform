import { setTimeout as delay } from 'node:timers/promises';
import { AccessDeniedError, assertLiveSession, isDatabaseBusyError } from '@ja/database';
import type { openPortalRepository } from './portal-repository';

type PreviewContext = Pick<ReturnType<typeof openPortalRepository>, 'sqlite' | 'principal' | 'repository'>;

export class BillingPreviewBusy extends Error {}

/**
 * Pricing exercises the real draft writer inside savepoints. Reserve the writer
 * before reading its inputs: a deferred WAL snapshot cannot be upgraded after
 * another connection commits. Yield between acquisition attempts so a login on
 * this same Node event loop can finish. Never replay a calculation or a command.
 */
export async function runBillingPreview<C extends PreviewContext, T>(
  context: C,
  calculate: (current: C) => T,
): Promise<T> {
  const { sqlite, principal, repository } = context;
  assertLiveSession(sqlite, principal, AccessDeniedError);
  if (!['owner_admin', 'finance_admin'].includes(principal.role))
    throw new AccessDeniedError('Active Finance or Owner role required');

  const previous = Number(sqlite.prepare('PRAGMA busy_timeout').get()!.timeout);
  const deadline = performance.now() + previous;
  let backoff = 10;
  sqlite.exec('PRAGMA busy_timeout = 0');
  try {
    for (;;) {
      try {
        sqlite.exec('BEGIN IMMEDIATE');
        break;
      } catch (error) {
        if (!isDatabaseBusyError(error)) throw error;
        const remaining = deadline - performance.now();
        if (remaining <= 0) throw new BillingPreviewBusy('Invoice preview temporarily busy', { cause: error });
        await delay(Math.min(backoff, remaining));
        backoff = Math.min(100, backoff * 2);
      }
    }
    try {
      const current = repository.principalFor(principal.userId, principal.sessionId, principal.correlationId);
      assertLiveSession(sqlite, current, AccessDeniedError);
      if (!['owner_admin', 'finance_admin'].includes(current.role))
        throw new AccessDeniedError('Active Finance or Owner role required');
      return calculate({ ...context, principal: current });
    } finally {
      sqlite.exec('ROLLBACK');
    }
  } finally {
    sqlite.exec(`PRAGMA busy_timeout = ${previous}`);
  }
}
