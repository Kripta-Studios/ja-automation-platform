import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PortalRepository, V3Repository, createDatabase } from '@ja/database';
import type { Principal, Role } from '@ja/domain';
import {
  installB5TestDeploymentIdentity,
  seedB5ServiceActorBinding,
} from './b5-test-environment.js';

export type B5LifecycleSecurityFixture = ReturnType<typeof createB5LifecycleSecurityFixture>;

export function readSource(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

export function seedB5User(
  sqlite: ReturnType<typeof createDatabase>['sqlite'],
  id: string,
  role: Role,
): void {
  const timestamp = new Date().toISOString();
  sqlite
    .prepare(
      'INSERT INTO user(id,name,email,role,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',
    )
    .run(
      id,
      id,
      role === 'owner_admin' ? 'antonny.luty@j-aautomation.com' : `${id}@example.test`,
      role,
      'active',
      timestamp,
      timestamp,
    );
}

export function signInB5Principal(
  sqlite: ReturnType<typeof createDatabase>['sqlite'],
  principal: Principal,
  suffix: string,
  stepUp = false,
): Principal {
  const now = new Date().toISOString();
  const sessionId = `b5-${stepUp ? 'step-up' : 'session'}-${principal.userId}-${suffix}`;
  sqlite
    .prepare(
      'INSERT INTO session(id,token,user_id,expires_at,created_at,updated_at,step_up_at) VALUES(?,?,?,?,?,?,?)',
    )
    .run(
      sessionId,
      `${sessionId}-token`,
      principal.userId,
      new Date(Date.now() + 3_600_000).toISOString(),
      now,
      now,
      stepUp ? now : null,
    );
  return { ...principal, sessionId };
}

/** A fixture principal with a live session (works on historical session schemas too). */
export function liveB5Principal(
  sqlite: ReturnType<typeof createDatabase>['sqlite'],
  principal: Principal,
): Principal {
  const now = new Date().toISOString();
  const sessionId = `b5-fixture-session-${principal.userId}`;
  sqlite
    .prepare(
      'INSERT OR IGNORE INTO session(id,token,user_id,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?)',
    )
    .run(
      sessionId,
      `${sessionId}-token`,
      principal.userId,
      new Date(Date.now() + 24 * 3_600_000).toISOString(),
      now,
      now,
    );
  return { ...principal, sessionId };
}

export function stepUpB5Principal(
  sqlite: ReturnType<typeof createDatabase>['sqlite'],
  principal: Principal,
  suffix: string,
): Principal {
  return signInB5Principal(sqlite, principal, suffix, true);
}

export function createB5LifecycleSecurityFixture(options: { legacyProject?: boolean } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'ja-b5-lifecycle-'));
  const restoreDeploymentIdentity = installB5TestDeploymentIdentity();
  let sqlite: ReturnType<typeof createDatabase>['sqlite'];
  try {
    sqlite = createDatabase(join(directory, 'app.db')).sqlite;
  } catch (error) {
    restoreDeploymentIdentity();
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
  try {
    seedB5User(sqlite, 'b5-owner', 'owner_admin');
    seedB5User(sqlite, 'b5-manager', 'project_manager');
    seedB5User(sqlite, 'b5-worker', 'worker');
    seedB5User(sqlite, 'b5-outsider', 'worker');
    seedB5User(sqlite, 'b5-finance', 'finance_admin');
    seedB5ServiceActorBinding(sqlite, 'b5-owner');

    const repository = new PortalRepository(sqlite);
    const v3 = new V3Repository(sqlite);
    const owner: Principal = {
      userId: 'b5-owner',
      role: 'owner_admin',
      projectIds: new Set(),
    };
    const finance: Principal = {
      userId: 'b5-finance',
      role: 'finance_admin',
      projectIds: new Set(),
    };

    const client = repository.createClient(owner, {
      legalName: 'B5 Fixture Client SL',
      displayName: 'B5 Fixture Client',
      currency: 'EUR',
      timezone: 'Europe/Madrid',
      billingEmail: 'billing-b5@example.test',
      billingAddress: 'B5 Fixture Client, Calle de Prueba 1, Madrid',
      paymentTermsDays: 30,
    });
    // Upgrade tests deliberately open a database before the current migration. The
    // current repository writes on-site settings, which those historical
    // schemas cannot have yet. Seed only the historical project with columns
    // available at that version; keep the normal path exercising the API.
    const isHistoricalProjectSchema = !sqlite
      .prepare("SELECT 1 FROM pragma_table_info('project') WHERE name='onsite_contact_id'")
      .get();
    const project = isHistoricalProjectSchema || options.legacyProject
      ? (() => {
          const id = 'b5-historical-project';
          const projectNumber = `${client.clientNumber}-P-001`;
          const timestamp = new Date().toISOString();
          sqlite
            .prepare(
              `INSERT INTO project(
                 id,project_number,cost_center_code,client_id,name,timezone,currency,
                 status,billing_model,start_date,created_at,updated_at
               ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
            )
            .run(
              id,
              projectNumber,
              'QA-B5-LIFECYCLE-SECURITY-FIXTURE-1',
              client.id,
              'B5 lifecycle fixture',
              'Europe/Madrid',
              'EUR',
              'active',
              'tm',
              '2026-01-01',
              timestamp,
              timestamp,
            );
          return { id, projectNumber };
        })()
      : repository.createProject(owner, {
          costCenterCode: 'QA-B5-LIFECYCLE-SECURITY-FIXTURE-1',
          clientId: client.id,
          name: 'B5 lifecycle fixture',
          timezone: 'Europe/Madrid',
          currency: 'EUR',
          billingModel: 'tm',
          startDate: '2026-01-01',
        });
    repository.assignWorker(owner, {
      projectId: project.id,
      workerId: 'b5-manager',
      startsOn: '2026-01-01',
      canReview: true,
    });
    repository.assignWorker(owner, {
      projectId: project.id,
      workerId: 'b5-worker',
      startsOn: '2026-01-01',
    });

    // Workers and the PM act through a live session, like every real request: since
    // 2026-09-30 worker/PM operational access validates it (live-session invariant).
    const manager = liveB5Principal(sqlite, repository.principalFor('b5-manager'));
    const worker = liveB5Principal(sqlite, repository.principalFor('b5-worker'));
    const outsider = liveB5Principal(sqlite, repository.principalFor('b5-outsider'));

    return {
      directory,
      sqlite,
      restoreDeploymentIdentity,
      repository,
      v3,
      owner,
      finance,
      manager,
      worker,
      outsider,
      client,
      project,
    };
  } catch (error) {
    try {
      sqlite.close();
    } finally {
      try {
        rmSync(directory, { recursive: true, force: true });
      } finally {
        restoreDeploymentIdentity();
      }
    }
    throw error;
  }
}

export function closeB5LifecycleSecurityFixture(fixture: B5LifecycleSecurityFixture): void {
  try {
    fixture.sqlite.close();
  } finally {
    try {
      rmSync(fixture.directory, { recursive: true, force: true });
    } finally {
      fixture.restoreDeploymentIdentity();
    }
  }
}
