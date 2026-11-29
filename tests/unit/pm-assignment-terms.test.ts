import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Review 2026-11-29 #45: the manager is warned before "Assign" when no terms cover the dates. */
const scenario = vi.hoisted(() => ({
  role: 'project_manager',
  projects: [{ id: 'project-1' }] as Array<{ id: string }>,
  covered: false,
  calls: [] as unknown[][],
}));

vi.mock('$lib/server/portal-repository', () => ({
  openPortalRepository: () => ({
    principal: { role: scenario.role, userId: 'pm-1' },
    repository: { listAssignedProjects: () => scenario.projects },
    sqlite: {
      prepare: () => ({ get: () => ({ currency: 'MXN' }) }),
      close: () => {},
    },
  }),
}));
vi.mock('$lib/server/actions/assignment-finance', () => ({
  hasAssignmentFinanceCoverage: (...args: unknown[]) => {
    scenario.calls.push(args);
    return scenario.covered;
  },
}));

import { GET } from '../../apps/portal/src/routes/app/projects/assignment-terms/+server';

const call = async (query: string) => {
  const response = await GET({
    url: new URL(`http://localhost/j-aautomation/app/projects/assignment-terms?${query}`),
    locals: { user: { id: 'pm-1' }, session: { id: 's' } },
  } as never);
  return { status: response.status, body: await response.json() };
};

beforeEach(() => {
  scenario.role = 'project_manager';
  scenario.projects = [{ id: 'project-1' }];
  scenario.covered = false;
  scenario.calls = [];
});

describe('assignment terms check for a project manager', () => {
  it('answers yes/no only, for a project the manager can open', async () => {
    const missing = await call('projectId=project-1&workerId=w-1&startsOn=2026-12-01');
    expect(missing).toEqual({ status: 200, body: { covered: false } });
    expect(scenario.calls[0]).toEqual([
      expect.anything(),
      'project-1',
      'w-1',
      'MXN',
      '2026-12-01',
      undefined,
    ]);
    scenario.covered = true;
    expect(
      (await call('projectId=project-1&workerId=w-1&startsOn=2026-12-01&endsOn=2026-12-31')).body,
    ).toEqual({
      covered: true,
    });
  });

  it('refuses other projects, other roles and bad dates', async () => {
    expect((await call('projectId=project-2&workerId=w-1&startsOn=2026-12-01')).status).toBe(403);
    scenario.role = 'worker';
    expect((await call('projectId=project-1&workerId=w-1&startsOn=2026-12-01')).status).toBe(403);
    scenario.role = 'project_manager';
    expect((await call('projectId=project-1&workerId=w-1&startsOn=12/01/2026')).status).toBe(400);
    expect(
      (await call('projectId=project-1&workerId=w-1&startsOn=2026-12-05&endsOn=2026-12-01')).status,
    ).toBe(400);
  });

  it('the form warns before submit and shows no second "contact the owner" line', () => {
    const section = readFileSync(
      'apps/portal/src/lib/portal/sections/ProjectSection.svelte',
      'utf8',
    );
    expect(section).toContain('onchange={checkAssignmentTerms}');
    expect(section).toContain("(role === 'project_manager' && Boolean(assignmentTermsMissing))");
    expect(section).toContain(
      "displayedAssignmentProblem.code === 'ASSIGNMENT_FINANCE_SETUP_REQUIRED'",
    );
  });
});
