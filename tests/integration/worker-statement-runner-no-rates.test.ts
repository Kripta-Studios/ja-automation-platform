import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WorkerStatementRepository } from '@ja/database';
import {
  buildWorkerStatementSnapshot,
  workerStatementRequestInput,
} from '../../apps/portal/src/routes/app/api/worker-statement/worker-statement-api.ts';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { B5_TEST_DEPLOYMENT_ID, B5_TEST_TENANT_ID } from '../fixtures/b5-test-environment.js';
import { createBackup } from '../../deployment/scripts/backup.mjs';

/**
 * Triage item 21: no tester could render a worker statement because the jobs runner fails
 * under plain node. This starts the real runner through the dev wrapper
 * (deployment/scripts/jobs-run-dev.mjs, Node's transform loader), renders the worker's own
 * statement files and checks that no pay rate or pay amount is inside them.
 */
const fixtures: Array<ReturnType<typeof createB5LifecycleSecurityFixture>> = [];
afterEach(() => {
  for (const f of fixtures.splice(0)) closeB5LifecycleSecurityFixture(f);
});

const RATE = 4137; // 41.37 per hour: a marker that must never reach the worker's files
const DIEM = 3333; // 33.33 per day
const stamp = '2026-11-01T00:00:00.000Z';

/** Text of a PDF file, extracted with pdftotext like the reporting tests do. */
function pdfText(path: string): string {
  return execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' });
}

describe('worker statement rendered by the jobs runner', { timeout: 240_000 }, () => {
  it('runs under the dev wrapper and the files carry hours but no rates', async () => {
    const f = createB5LifecycleSecurityFixture();
    fixtures.push(f);
    const documentRoot = join(f.directory, 'documents');
    for (const directory of ['', 'receipts', 'reports', 'invoices', 'exports', 'temp'])
      mkdirSync(join(documentRoot, directory), { recursive: true });
    f.sqlite
      .prepare(
        `INSERT INTO compensation_rule(id,worker_id,project_id,currency,rate_minor,rate_basis,effective_from,created_at,updated_at)
         VALUES('item21-pay',?,?,'EUR',?,'hourly','2026-01-01',?,?)`,
      )
      .run(f.worker.userId, f.project.id, RATE, stamp, stamp);
    for (const day of ['2026-11-16', '2026-11-17'])
      f.sqlite
        .prepare(
          `INSERT INTO time_entry(id,project_id,worker_id,work_date,category,minutes,approval_state,billability_state,activity_summary,created_at,updated_at)
           VALUES(?,?,?,?,'regular',480,'approved','billable','Panel wiring',?,?)`,
        )
        .run(`item21-time-${day}`, f.project.id, f.worker.userId, day, stamp, stamp);

    const snapshot = buildWorkerStatementSnapshot(
      { principal: f.worker, sqlite: f.sqlite, v3: f.v3, repository: f.repository },
      { id: f.worker.userId, name: 'B5 Worker' },
      '2026-11-01',
      '2026-11-30',
    );
    expect(snapshot.compensationHidden).toBe(true);
    expect(snapshot.approvedMinutes).toBe(960);
    const statements = new WorkerStatementRepository(f.sqlite, {
      verify: () => ({ exists: false, byteLength: null, contentSha256: null }),
    });
    const artifacts = statements.requestArtifacts(
      f.worker,
      workerStatementRequestInput(snapshot, { requestKey: 'item21-statement' }),
      (artifact) => {
        f.v3.enqueueJob(
          'worker_statement_artifact_render',
          `worker-statement:${artifact.artifactId}:attempt:${artifact.currentAttemptNumber}`,
          { artifactId: artifact.artifactId, requestedAttempt: artifact.currentAttemptNumber },
        );
      },
    );
    expect(artifacts.map((artifact) => artifact.format).sort()).toEqual(['csv', 'pdf']);

    // The cycle's backup_verify job reads JA_BACKUP_ROOT (default: the host's real
    // /var/backups/jaautomation); give it an isolated, fresh backup of this fixture.
    const backupRoot = join(f.directory, 'backups');
    await createBackup({ databasePath: join(f.directory, 'app.db'), documentRoot, backupRoot });
    const environment: NodeJS.ProcessEnv = {
      ...process.env,
      JA_DATABASE_PATH: join(f.directory, 'app.db'),
      JA_DOCUMENT_ROOT: documentRoot,
      JA_BACKUP_ROOT: backupRoot,
      JA_TENANT_ID: B5_TEST_TENANT_ID,
      JA_DEPLOYMENT_ID: B5_TEST_DEPLOYMENT_ID,
      JA_MIN_FREE_BYTES: '0',
      NODE_ENV: 'test',
    };
    delete environment.JA_JOB_ACTOR_ID;
    delete environment.JA_OUTBOX_WEBHOOK_URL;
    const result = spawnSync(process.execPath, [resolve('deployment/scripts/jobs-run-dev.mjs')], {
      cwd: resolve('.'),
      env: environment,
      encoding: 'utf8',
    });
    const output = `${result.stdout}\n${result.stderr}`;
    expect(output).not.toContain('ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX');

    const rows = f.sqlite
      .prepare(
        `SELECT format,status,storage_key FROM worker_statement_artifact
          WHERE artifact_id IN (${artifacts.map(() => '?').join(',')}) ORDER BY format`,
      )
      .all(...artifacts.map((artifact) => artifact.artifactId)) as Array<{
      format: string;
      status: string;
      storage_key: string;
    }>;
    expect(
      rows.map((row) => row.status),
      output,
    ).toEqual(['ready', 'ready']);
    const files = Object.fromEntries(
      rows.map((row) => {
        const path = join(documentRoot, row.storage_key);
        expect(existsSync(path)).toBe(true);
        return [row.format, path];
      }),
    ) as Record<'csv' | 'pdf', string>;
    const csv = readFileSync(files.csv, 'utf8');
    const pdf = pdfText(files.pdf);
    // Hours are there.
    expect(csv).toContain('Panel wiring');
    expect(csv).toContain(',8.00,');
    expect(pdf).toContain('Panel wiring');
    const pay = (RATE * 16).toString(); // 66192 → 661.92 for 16 h
    for (const text of [csv, pdf])
      for (const forbidden of [
        String(RATE),
        '41.37',
        '41,37',
        String(DIEM),
        '33.33',
        '33,33',
        pay,
        '661.92',
        '661,92',
      ])
        expect(text).not.toContain(forbidden);
    expect(result.status, output).toBe(0);
  });
});
