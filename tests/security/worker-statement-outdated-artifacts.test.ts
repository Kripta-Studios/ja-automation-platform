import { afterEach, describe, expect, it } from 'vitest';
import { ConflictError, WorkerStatementRepository } from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { workerStatementFailure } from '../../apps/portal/src/routes/app/api/worker-statement/worker-statement-api.ts';

/**
 * Review 2026-11-29 item 22: statements stored before pay amounts were hidden
 * (no `compensationHidden: true` in the snapshot) may contain pay amounts. The
 * worker or PM can no longer download or retry them; a new one is generated.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  for (const f of fixtures.splice(0)) closeB5LifecycleSecurityFixture(f);
});

function request(
  f: B5LifecycleSecurityFixture,
  principal: B5LifecycleSecurityFixture['worker'],
  hidden: boolean,
) {
  return new WorkerStatementRepository(f.sqlite).requestArtifacts(principal, {
    snapshot: {
      worker: { id: principal.userId, name: 'Own statement' },
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      estimatedApprovedMinor: hidden ? '0' : '8250',
      ...(hidden ? { compensationHidden: true } : {}),
      lines: [],
    },
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    templateVersion: 'statement-v1',
    generationVersion: hidden ? 'g-hidden' : 'g-old',
  });
}

describe('old worker statements with pay amounts (item 22)', () => {
  it.each(['worker', 'manager'] as const)(
    'refuses download and retry of an old statement for the %s',
    async (who) => {
      const f = createB5LifecycleSecurityFixture();
      fixtures.push(f);
      const principal = f[who];
      const repository = new WorkerStatementRepository(f.sqlite);
      const [old] = request(f, principal, false);
      expect(old).toBeDefined();
      expect(() => repository.resolveDownload(principal, old!.artifactId)).toThrow(
        'Worker statement predates hidden pay amounts',
      );
      // The old-layout check comes before any state check: never re-rendered either.
      expect(() => repository.retryArtifact(principal, old!.artifactId)).toThrow(ConflictError);
      expect(() => repository.retryArtifact(principal, old!.artifactId)).toThrow(
        'Worker statement predates hidden pay amounts',
      );
      const audit = f.sqlite
        .prepare(
          "SELECT details_json FROM audit_event WHERE action='artifact.access' AND entity_id=?",
        )
        .all(old!.artifactId) as Array<{ details_json: string }>;
      expect(audit.some((row) => row.details_json.includes('compensation_not_hidden'))).toBe(true);
      // The person is told to generate a new statement, not that something broke.
      let error: unknown;
      try {
        repository.resolveDownload(principal, old!.artifactId);
      } catch (caught) {
        error = caught;
      }
      const response = workerStatementFailure(error);
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: 'WORKER_STATEMENT_OUTDATED' });
    },
  );

  it('keeps the normal flow for a statement without pay amounts', () => {
    const f = createB5LifecycleSecurityFixture();
    fixtures.push(f);
    const repository = new WorkerStatementRepository(f.sqlite);
    const [current] = request(f, f.worker, true);
    expect(() => repository.resolveDownload(f.worker, current!.artifactId)).toThrow(
      'Worker statement artifact is not ready',
    );
    expect(() => repository.retryArtifact(f.worker, current!.artifactId)).toThrow(
      'Only failed worker statements can be retried',
    );
  });
});
