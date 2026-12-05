import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import { PortalRepository } from '@ja/database';
import { vi } from 'vitest';
import { stepUpB5Principal } from '../fixtures/b5-lifecycle-security-fixture.ts';
import {
  createFinanceEngineFixture,
  closeFinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

export function positiveInteger(name: string, fallback: number) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Invalid ' + name);
  return value;
}

function requestLocals(sqlite: DatabaseSync, projectId: string, start: string, end: string) {
  const user = sqlite
    .prepare(
      "SELECT id,role,status,name,email FROM user WHERE role IN ('finance_admin','owner_admin') AND status='active' ORDER BY CASE role WHEN 'owner_admin' THEN 0 ELSE 1 END,id LIMIT 1",
    )
    .get();
  if (!user) throw new Error('The performance copy needs an active finance user');
  const repository = new PortalRepository(sqlite);
  const principal = stepUpB5Principal(
    sqlite,
    repository.principalFor(String(user.id)),
    randomUUID(),
  );
  return {
    locals: { user, session: { id: principal.sessionId }, correlationId: 'r4-performance' },
    projectId,
    start,
    end,
  };
}

export async function financeAcceptanceDataset() {
  const input = process.env.R4_PERF_SNAPSHOT;
  if (input) {
    const project = process.env.R4_PERF_PROJECT;
    const start = process.env.R4_PERF_FROM;
    const end = process.env.R4_PERF_TO;
    if (!project || !start || !end)
      throw new Error(
        'Set R4_PERF_PROJECT, R4_PERF_FROM and R4_PERF_TO for a ready invoice preview',
      );
    const directory = mkdtempSync(join(tmpdir(), 'ja-finance-acceptance-'));
    const path = join(directory, 'app.db');
    const source = new DatabaseSync(input, { readOnly: true });
    try {
      await backup(source, path);
      const sqlite = new DatabaseSync(path);
      try {
        const identity = sqlite
          .prepare('SELECT tenant_id,deployment_id FROM deployment_identity WHERE singleton=1')
          .get()!;
        vi.stubEnv('JA_TENANT_ID', String(identity.tenant_id));
        vi.stubEnv('JA_DEPLOYMENT_ID', String(identity.deployment_id));
        vi.stubEnv('JA_DATABASE_PATH', path);
        return {
          ...requestLocals(sqlite, project, start, end),
          label: 'private SQLite copy',
          close: () => rmSync(directory, { recursive: true, force: true }),
        };
      } finally {
        sqlite.close();
      }
    } catch (error) {
      rmSync(directory, { recursive: true, force: true });
      throw error;
    } finally {
      source.close();
    }
  }
  const projects = positiveInteger('R4_PERF_PROJECTS', 50);
  const entries = positiveInteger('R4_PERF_ENTRIES', 20_000);
  if (entries < projects) throw new Error('Need at least one entry per project');
  const f = createFinanceEngineFixture();
  try {
    f.setup({ roundHoursUp: true, roundPaidHoursUp: true });
    f.perDiem('5000', '4000');
    const date = '2026-11-02';
    const template = f.time(date, 480);
    const ids = [f.project.id];
    const insert = f.sqlite.prepare(`
      INSERT INTO time_entry(id,project_id,worker_id,work_date,category,minutes,approval_state,billability_state,
        created_at,updated_at,version,project_timezone,activity_summary,submitted_at,approved_by,
        approved_at,finance_approved_by,finance_approved_at,billing_status)
      SELECT ?,?,worker_id,?,category,minutes,approval_state,billability_state,created_at,updated_at,version,
        project_timezone,activity_summary,submitted_at,approved_by,approved_at,finance_approved_by,
        finance_approved_at,billing_status FROM time_entry WHERE id=?`);
    for (let i = 1; i < projects; i++) {
      const p = f.repository.createProject(f.owner, {
        costCenterCode: 'PERF-' + i,
        clientId: f.client.id,
        name: 'Finance acceptance ' + i,
        timezone: 'Europe/Madrid',
        currency: 'EUR',
        billingModel: 'tm',
        startDate: '2026-01-01',
      });
      f.repository.assignWorker(f.owner, {
        projectId: p.id,
        workerId: f.worker.userId,
        startsOn: '2026-01-01',
      });
      f.v3.createClientLaborRate(f.finance, {
        projectId: p.id,
        workerId: f.worker.userId,
        currency: 'EUR',
        hourlyRateMinor: 5000n,
        rateBasis: 'hourly',
        effectiveFrom: '2026-01-01',
        overtimeMethod: 'NONE',
        travelMethod: 'BASE',
      });
      f.v3.createCompensationRule(f.finance, {
        projectId: p.id,
        workerId: f.worker.userId,
        currency: 'EUR',
        ruleType: 'Hourly',
        rateMinor: 3000n,
        effectiveFrom: '2026-01-01',
        overtimeMethod: 'NONE',
        travelMethod: 'BASE',
      });
      ids.push(p.id);
    }
    f.sqlite.exec('BEGIN');
    for (let i = 1; i < entries; i++) {
      const day = new Date(Date.UTC(2026, 10, 2 + (Math.floor(i / projects) % 30)))
        .toISOString()
        .slice(0, 10);
      insert.run(randomUUID(), ids[i % projects]!, day, template);
    }
    f.sqlite.exec('COMMIT');
    vi.stubEnv('JA_DATABASE_PATH', join(f.directory, 'app.db'));
    return {
      ...requestLocals(f.sqlite, f.project.id, date, date),
      label: projects + ' projects / ' + entries + ' entries',
      close: () => closeFinanceEngineFixture(f),
    };
  } catch (error) {
    closeFinanceEngineFixture(f);
    throw error;
  }
}
