import { afterEach, describe, expect, it, vi } from 'vitest';
import { projectCalendarDate } from '@ja/database';
import {
  AccessDeniedError,
  ConflictError,
  ValidationError,
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  seedB5User,
  signInB5Principal,
  readSource,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

const fixtures: B5LifecycleSecurityFixture[] = [];

afterEach(() => {
  for (const fixture of fixtures.splice(0)) closeB5LifecycleSecurityFixture(fixture);
});

function fixture(): B5LifecycleSecurityFixture {
  const value = createB5LifecycleSecurityFixture();
  fixtures.push(value);
  return value;
}

describe('Client Essential CORE-02 clients, projects and assignments', () => {
  it('shows an assignment on the project civil date before UTC midnight', () => {
    const value = fixture();
    value.sqlite
      .prepare('UPDATE project SET timezone=? WHERE id=?')
      .run('Europe/Madrid', value.project.id);
    value.repository.assignWorker(value.owner, {
      projectId: value.project.id,
      workerId: 'b5-outsider',
      startsOn: '2026-09-24',
    });
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-09-23T23:00:00.000Z'));
      // Workers see their projects only with a live session.
      const worker = signInB5Principal(
        value.sqlite,
        value.repository.principalFor('b5-outsider'),
        'civil-date',
      );
      expect(value.repository.listAssignedProjects(worker)).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: value.project.id })]),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a blank end date open-ended and permits the assigned worker to record time', () => {
    const value = fixture();
    const assignment = value.repository.assignWorker(value.owner, {
      projectId: value.project.id,
      workerId: 'b5-outsider',
      startsOn: '2026-01-01',
      endsOn: '',
    });
    expect(
      value.sqlite.prepare('SELECT ends_on FROM project_member WHERE id=?').get(assignment.id),
    ).toEqual({ ends_on: null });
    const worker = signInB5Principal(
      value.sqlite,
      value.repository.principalFor('b5-outsider'),
      'open-ended',
    );
    expect(value.repository.listAssignedProjects(worker)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: value.project.id })]),
    );
    const entry = value.repository.createTimeEntry(worker, {
      projectId: value.project.id,
      workDate: '2026-08-24',
      category: 'regular',
      minutes: 60,
      summary: 'Open-ended assignment regression',
    });
    expect(
      value.sqlite.prepare('SELECT worker_id,minutes FROM time_entry WHERE id=?').get(entry.id),
    ).toEqual({ worker_id: 'b5-outsider', minutes: 60 });
  });

  it('rejects calendar-rollover dates at workforce assignment boundaries', () => {
    const value = fixture();
    expect(() =>
      value.repository.assignWorker(value.owner, {
        projectId: value.project.id,
        workerId: 'b5-outsider',
        startsOn: '2026-02-30',
      }),
    ).toThrow(ValidationError);
  });

  it('requires minimum bill-to data for new clients and persists the controlled fields', () => {
    const value = fixture();

    expect(() =>
      value.repository.createClient(value.owner, {
        legalName: 'Missing Address Client',
        displayName: 'Missing Address Client',
        currency: 'EUR',
        timezone: 'Europe/Madrid',
        billingEmail: 'billing@example.test',
        billingAddress: '   ',
      }),
    ).toThrow(ValidationError);
    expect(() =>
      value.repository.createClient(value.owner, {
        legalName: 'Invalid Terms Client',
        displayName: 'Invalid Terms Client',
        currency: 'EUR',
        timezone: 'Europe/Madrid',
        billingEmail: 'billing@example.test',
        billingAddress: 'Calle de la Industria 10, Madrid',
        paymentTermsDays: 366,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      value.repository.createClient(value.owner, {
        legalName: 'Invalid Email Client',
        displayName: 'Invalid Email Client',
        currency: 'EUR',
        timezone: 'Europe/Madrid',
        billingEmail: 'not-an-email',
        billingAddress: 'Calle de la Industria 10, Madrid',
      }),
    ).toThrow(ValidationError);

    const created = value.repository.createClient(value.owner, {
      legalName: 'Essential Client SL',
      displayName: 'Essential Client',
      currency: 'EUR',
      timezone: 'Europe/Madrid',
      billingEmail: 'accounts@essential.example',
      billingContactName: 'Accounts Payable',
      billingAddress: 'Calle de la Industria 10, Madrid',
      paymentTermsDays: 45,
      poReference: 'PO-ESSENTIAL-42',
      notes: 'Keep client-facing billing correspondence in the finance mailbox.',
    });

    const row = value.sqlite
      .prepare(
        'SELECT billing_address,po_reference,payment_terms_days,notes FROM client WHERE id=?',
      )
      .get(created.id) as {
      billing_address: string;
      po_reference: string;
      payment_terms_days: number;
      notes: string;
    };
    expect(row).toEqual({
      billing_address: 'Calle de la Industria 10, Madrid',
      po_reference: 'PO-ESSENTIAL-42',
      payment_terms_days: 45,
      notes: 'Keep client-facing billing correspondence in the finance mailbox.',
    });
    expect(
      value.sqlite
        .prepare(
          'SELECT name,email,is_billing_contact,is_primary FROM client_contact WHERE client_id=?',
        )
        .get(created.id),
    ).toMatchObject({
      name: 'Accounts Payable',
      email: 'accounts@essential.example',
      is_billing_contact: 1,
      is_primary: 1,
    });
  });

  it('archives and restores clients through versioned lifecycle events', () => {
    const value = fixture();
    const current = value.sqlite
      .prepare('SELECT version,status FROM client WHERE id=?')
      .get(value.client.id) as { version: number; status: string };

    const archived = value.repository.transitionClient(value.owner, {
      clientId: value.client.id,
      status: 'archived',
      version: current.version,
      reason: 'x',
    });
    expect(archived.status).toBe('archived');
    expect(value.repository.listClients(value.owner)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: value.client.id, status: 'archived' }),
      ]),
    );

    expect(() =>
      value.repository.transitionClient(value.owner, {
        clientId: value.client.id,
        status: 'restore',
        version: current.version,
        reason: 'Stale restore attempt',
      }),
    ).toThrow(ConflictError);

    const restored = value.repository.transitionClient(value.owner, {
      clientId: value.client.id,
      status: 'restore',
      version: archived.version,
      reason: '',
    });
    expect(restored.status).toBe('active');
    expect(
      value.sqlite
        .prepare(
          "SELECT from_state,to_state,reason FROM entity_lifecycle_event WHERE entity_type='client' AND entity_id=? ORDER BY version_after",
        )
        .all(value.client.id),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from_state: 'active', to_state: 'archived', reason: 'Note: x' }),
        expect.objectContaining({ from_state: 'archived', to_state: 'active', reason: null }),
      ]),
    );
  });

  it('creates an effective project-manager membership and exposes the project version in assigned listings', () => {
    const value = fixture();
    const created = value.repository.createProject(value.owner, {
      costCenterCode: 'QA-CLIENT-PROJECT-ESSENTIAL-TEST-5',
      clientId: value.client.id,
      name: 'Managed project',
      timezone: 'Europe/Madrid',
      currency: 'EUR',
      billingModel: 'tm',
      projectManagerId: 'b5-manager',
      startDate: '2026-01-01',
    });

    expect(
      value.sqlite
        .prepare(
          'SELECT COUNT(*) AS count,assignment_role,can_review,status,starts_on FROM project_member WHERE project_id=? AND user_id=?',
        )
        .get(created.id, 'b5-manager'),
    ).toMatchObject({
      count: 1,
      assignment_role: 'project_manager',
      can_review: 1,
      status: 'active',
      starts_on: '2026-01-01',
    });

    const manager = value.repository.principalFor('b5-manager');
    expect(manager.projectIds.has(created.id)).toBe(true);
    expect(value.repository.listAssignedProjects(manager)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: created.id, version: 1 })]),
    );

    value.repository.updateProject(value.owner, {
      projectId: created.id,
      version: 1,
      name: 'Managed project revised',
    });
    expect(
      value.repository.listAssignedProjects(value.repository.principalFor('b5-manager')),
    ).toEqual(expect.arrayContaining([expect.objectContaining({ id: created.id, version: 2 })]));
    expect(
      value.sqlite
        .prepare(
          "SELECT COUNT(*) AS count FROM project_member WHERE project_id=? AND user_id=? AND status='active'",
        )
        .get(created.id, 'b5-manager'),
    ).toEqual({ count: 1 });
  });

  it('synchronizes project-manager replacement and clearing without rewriting worker history', () => {
    const value = fixture();
    seedB5User(value.sqlite, 'b5-manager-2', 'project_manager');
    seedB5User(value.sqlite, 'b5-manager-3', 'project_manager');
    const workerMembership = value.sqlite
      .prepare(
        "SELECT id,status,assignment_role FROM project_member WHERE project_id=? AND user_id='b5-manager' AND assignment_role='worker' AND status='active'",
      )
      .get(value.project.id) as { id: string; status: string; assignment_role: string };

    const before = value.sqlite
      .prepare('SELECT version FROM project WHERE id=?')
      .get(value.project.id) as { version: number };
    value.repository.updateProject(value.owner, {
      projectId: value.project.id,
      version: before.version,
      projectManagerId: 'b5-manager-2',
    });
    const first = value.sqlite
      .prepare('SELECT version,project_manager_id FROM project WHERE id=?')
      .get(value.project.id) as { version: number; project_manager_id: string };
    expect(first.project_manager_id).toBe('b5-manager-2');
    expect(
      value.sqlite
        .prepare(
          "SELECT assignment_role,can_review,status FROM project_member WHERE project_id=? AND user_id='b5-manager-2' AND assignment_role='project_manager' AND status='active'",
        )
        .get(value.project.id),
    ).toEqual({ assignment_role: 'project_manager', can_review: 1, status: 'active' });

    value.repository.updateProject(value.owner, {
      projectId: value.project.id,
      version: first.version,
      projectManagerId: 'b5-manager-3',
    });
    const second = value.sqlite
      .prepare('SELECT version,project_manager_id FROM project WHERE id=?')
      .get(value.project.id) as { version: number; project_manager_id: string };
    expect(second.project_manager_id).toBe('b5-manager-3');
    const replaced = value.sqlite
      .prepare(
        "SELECT starts_on,ends_on,status,assignment_role FROM project_member WHERE project_id=? AND user_id='b5-manager-2' AND assignment_role='project_manager'",
      )
      .get(value.project.id) as {
      starts_on: string;
      ends_on: string;
      status: string;
      assignment_role: string;
    };
    expect(replaced.status).toBe('inactive');
    expect(replaced.assignment_role).toBe('project_manager');
    expect(replaced.ends_on >= replaced.starts_on).toBe(true);
    expect(
      value.sqlite
        .prepare('SELECT assignment_role,status FROM project_member WHERE id=?')
        .get(workerMembership.id),
    ).toEqual({ assignment_role: 'worker', status: 'active' });

    value.repository.updateProject(value.owner, {
      projectId: value.project.id,
      version: second.version,
      projectManagerId: null,
    });
    expect(
      value.sqlite
        .prepare('SELECT project_manager_id FROM project WHERE id=?')
        .get(value.project.id),
    ).toEqual({ project_manager_id: null });
    const cleared = value.sqlite
      .prepare(
        "SELECT starts_on,ends_on,status FROM project_member WHERE project_id=? AND user_id='b5-manager-3' AND assignment_role='project_manager'",
      )
      .get(value.project.id) as { starts_on: string; ends_on: string; status: string };
    expect(cleared.status).toBe('inactive');
    expect(cleared.ends_on >= cleared.starts_on).toBe(true);
  });

  it('reuses an existing team membership when that person becomes project manager (R1)', () => {
    const value = fixture();
    seedB5User(value.sqlite, 'b5-manager-2', 'project_manager');
    value.sqlite
      .prepare(
        "UPDATE project_member SET can_review=0 WHERE project_id=? AND user_id='b5-manager' AND status='active'",
      )
      .run(value.project.id);
    const activeRows = () =>
      value.sqlite
        .prepare(
          "SELECT id,assignment_role,can_review FROM project_member WHERE project_id=? AND user_id='b5-manager' AND status='active'",
        )
        .all(value.project.id) as Array<{
        id: string;
        assignment_role: string;
        can_review: number;
      }>;
    const teamRows = activeRows();
    expect(teamRows).toHaveLength(1);
    const version = () =>
      (
        value.sqlite.prepare('SELECT version FROM project WHERE id=?').get(value.project.id) as {
          version: number;
        }
      ).version;
    value.repository.updateProject(value.owner, {
      projectId: value.project.id,
      version: version(),
      projectManagerId: 'b5-manager',
    });
    expect(activeRows()).toEqual([
      { id: teamRows[0]!.id, assignment_role: teamRows[0]!.assignment_role, can_review: 1 },
    ]);
    const manager = value.repository.principalFor('b5-manager');
    const listed = value.repository
      .listAssignedProjects(manager)
      .filter((project) => String(project.id) === value.project.id);
    expect(listed).toHaveLength(1);

    value.repository.updateProject(value.owner, {
      projectId: value.project.id,
      version: version(),
      projectManagerId: 'b5-manager-2',
    });
    expect(activeRows()).toEqual([
      { id: teamRows[0]!.id, assignment_role: teamRows[0]!.assignment_role, can_review: 0 },
    ]);
  });

  it('lists a project once even when legacy duplicate memberships exist (R1)', () => {
    const value = fixture();
    const row = value.sqlite
      .prepare(
        "SELECT starts_on FROM project_member WHERE project_id=? AND user_id='b5-manager' AND status='active' LIMIT 1",
      )
      .get(value.project.id) as { starts_on: string };
    value.sqlite
      .prepare(
        "INSERT INTO project_member(id,project_id,user_id,assignment_role,starts_on,ends_on,planned_minutes,can_review,status,created_at,updated_at) VALUES('dup-pm-row',?,'b5-manager','project_manager',?,NULL,NULL,1,'active',?,?)",
      )
      .run(
        value.project.id,
        row.starts_on < '2026-01-02' ? '2025-12-31' : '2026-01-01',
        new Date().toISOString(),
        new Date().toISOString(),
      );
    const ids = value.repository
      .listAssignedProjects(value.repository.principalFor('b5-manager'))
      .map((project) => String(project.id));
    expect(ids.filter((id) => id === value.project.id)).toHaveLength(1);
  });

  it('removes archived projects from worker operational scope while preserving restore access', () => {
    const value = fixture();
    // A signed-in worker: the archive must hide the project, not a missing session.
    const worker = signInB5Principal(value.sqlite, value.worker, 'archive-scope');
    const current = value.sqlite
      .prepare('SELECT version FROM project WHERE id=?')
      .get(value.project.id) as { version: number };
    const closing = value.repository.transitionProject(value.owner, {
      projectId: value.project.id,
      status: 'closing',
      version: current.version,
      reason: 'Operational archive scope test started',
    });
    const closed = value.repository.transitionProject(value.owner, {
      projectId: value.project.id,
      status: 'closed',
      version: closing.version,
      reason: 'Operational archive scope test closed',
    });
    const archived = value.repository.transitionProject(value.owner, {
      projectId: value.project.id,
      status: 'archived',
      version: closed.version,
      reason: 'Operational archive scope test archived',
    });
    expect(value.repository.listAssignedProjects(worker)).toEqual([]);
    expect(value.repository.listTimeForScope(worker)).toEqual([]);
    expect(() =>
      value.repository.createTimeEntry(worker, {
        projectId: value.project.id,
        workDate: '2026-08-23',
        category: 'regular',
        minutes: 30,
        summary: 'Archived project write must be denied',
      }),
    ).toThrow(AccessDeniedError);

    const restored = value.repository.transitionProject(value.owner, {
      projectId: value.project.id,
      status: 'restore',
      version: archived.version,
      reason: 'Operational archive scope test restored',
    });
    expect(restored.status).toBe('closed');
    expect(value.repository.listAssignedProjects(worker)).toEqual([]);
    expect(value.repository.listTimeForScope(worker)).toEqual([]);
    expect(value.repository.listAssignedProjects(value.owner)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: value.project.id,
          status: 'closed',
          version: restored.version,
        }),
      ]),
    );
  });

  it('rejects schedule and planning writes for closed and archived projects', () => {
    const value = fixture();
    const scheduleBaseline = value.sqlite
      .prepare('SELECT COUNT(*) AS count FROM schedule WHERE project_id=?')
      .get(value.project.id);
    const planningBaseline = value.sqlite
      .prepare('SELECT COUNT(*) AS count FROM planning_assignment WHERE project_id=?')
      .get(value.project.id);
    const current = value.sqlite
      .prepare('SELECT version FROM project WHERE id=?')
      .get(value.project.id) as { version: number };
    const closing = value.repository.transitionProject(value.owner, {
      projectId: value.project.id,
      status: 'closing',
      version: current.version,
      reason: 'Close project before planning-state denial checks',
    });
    const closed = value.repository.transitionProject(value.owner, {
      projectId: value.project.id,
      status: 'closed',
      version: closing.version,
      reason: 'Closed project before planning-state denial checks',
    });

    const scheduleInput = {
      projectId: value.project.id,
      timezone: 'Europe/Madrid',
      mondayMinutes: 600,
      tuesdayMinutes: 600,
      wednesdayMinutes: 600,
      thursdayMinutes: 600,
      fridayMinutes: 600,
      saturdayMinutes: 0,
      sundayMinutes: 0,
      effectiveFrom: '2026-08-24',
    } as const;
    const planningInput = {
      projectId: value.project.id,
      workerId: 'b5-worker',
      startsAt: '2026-08-24T08:00:00.000Z',
      endsAt: '2026-08-24T16:00:00.000Z',
      plannedMinutes: 480,
      site: 'Madrid',
    } as const;
    for (const status of ['closed', 'archived'] as const) {
      if (status === 'archived') {
        value.repository.transitionProject(value.owner, {
          projectId: value.project.id,
          status: 'archived',
          version: closed.version,
          reason: 'Archive project before planning-state denial checks',
        });
      }
      expect(() => value.repository.updateProjectSchedule(value.owner, scheduleInput)).toThrow(
        ConflictError,
      );
      expect(() => value.repository.createPlanningAssignment(value.owner, planningInput)).toThrow(
        ConflictError,
      );
    }
    expect(
      value.sqlite
        .prepare('SELECT COUNT(*) AS count FROM schedule WHERE project_id=?')
        .get(value.project.id),
    ).toEqual(scheduleBaseline);
    expect(
      value.sqlite
        .prepare('SELECT COUNT(*) AS count FROM planning_assignment WHERE project_id=?')
        .get(value.project.id),
    ).toEqual(planningBaseline);
  });

  it('keeps project management controls owner/finance gated and selectors operational-only', () => {
    const portalShell = readSource('apps/portal/src/lib/PortalShell.svelte');
    expect(portalShell).toContain('const canManageProjects = $derived(');
    expect(portalShell).toContain('const canManageClientContacts = $derived(');
    expect(portalShell).toContain('const canManageAssignmentControls = $derived(');
    expect(portalShell).toContain('{#if canManageProjects}');
    // Client contacts moved into ClientDirectorySection; the shell passes the gate down.
    expect(portalShell).toContain('canManageContacts={canManageClientContacts}');
    const clientDirectory = readSource(
      'apps/portal/src/lib/portal/sections/ClientDirectorySection.svelte',
    );
    expect(clientDirectory).toContain('canManageContacts = false,');
    expect(clientDirectory).toContain('{#if canManageContacts}');
    expect(portalShell).toContain('{#if canManageAssignmentControls}');
    expect(portalShell).toContain(
      "data.user.role === 'owner_admin' || data.user.role === 'project_manager'",
    );
    expect(portalShell).toContain('{#each operationalProjects as project}');
    const planningStart = portalShell.indexOf("{:else if data.section === 'planning'}");
    const planningEnd = portalShell.indexOf("{:else if data.section === 'approvals'}");
    expect(planningStart).toBeGreaterThanOrEqual(0);
    expect(planningEnd).toBeGreaterThan(planningStart);
    expect(portalShell.slice(planningStart, planningEnd)).not.toContain('availableProjects');
    const scheduleStart = portalShell.indexOf("translate('Expected working schedule')");
    const scheduleEnd = portalShell.indexOf('assignment-history-list', scheduleStart);
    expect(scheduleStart).toBeGreaterThanOrEqual(0);
    expect(scheduleEnd).toBeGreaterThan(scheduleStart);
    expect(portalShell.slice(scheduleStart, scheduleEnd)).toContain('operationalProjects');
    expect(portalShell.slice(scheduleStart, scheduleEnd)).not.toContain('availableProjects');
    expect(portalShell).toContain("['active', 'planned', 'paused'].includes");
    expect(portalShell).not.toContain('{#if data.clients && !isAuditor}');
    const detail = readSource('apps/portal/src/routes/app/projects/[id]/+page.svelte');
    expect(detail).not.toContain('name="status"');
    expect(detail).not.toContain('name="actualEndDate"');
  });

  it('uses client optimistic concurrency and preserves the final bill-to invariant', () => {
    const value = fixture();
    const current = value.sqlite
      .prepare('SELECT version,display_name FROM client WHERE id=?')
      .get(value.client.id) as { version: number; display_name: string };

    value.repository.updateClient(
      value.owner,
      value.client.id,
      { displayName: 'Updated once' },
      current.version,
    );
    expect(() =>
      value.repository.updateClient(
        value.owner,
        value.client.id,
        { displayName: 'Stale overwrite' },
        current.version,
      ),
    ).toThrow(ConflictError);

    expect(
      value.sqlite
        .prepare('SELECT version,display_name FROM client WHERE id=?')
        .get(value.client.id),
    ).toEqual({ version: current.version + 1, display_name: 'Updated once' });
    expect(() =>
      value.repository.updateClient(
        value.owner,
        value.client.id,
        { billingEmail: '' },
        current.version + 1,
      ),
    ).toThrow(ValidationError);
  });

  it('rejects generic project status writes and records the actual close date', () => {
    const value = fixture();
    expect(() =>
      value.repository.updateProject(value.owner, {
        projectId: value.project.id,
        status: 'closed',
      }),
    ).toThrow(ConflictError);

    const current = value.sqlite
      .prepare('SELECT version,status FROM project WHERE id=?')
      .get(value.project.id) as { version: number; status: 'active' };
    const closing = value.repository.transitionProject(value.owner, {
      projectId: value.project.id,
      status: 'closing',
      version: current.version,
      reason: 'Operations complete; final review started',
    });
    const closed = value.repository.transitionProject(value.owner, {
      projectId: value.project.id,
      status: 'closed',
      version: closing.version,
      reason: 'Final review accepted',
    });
    expect(closed.status).toBe('closed');
    const row = value.sqlite
      .prepare('SELECT status,actual_end_date FROM project WHERE id=?')
      .get(value.project.id) as { status: string; actual_end_date: string | null };
    expect(row.status).toBe('closed');
    expect(row.actual_end_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('records client and project transitions without an operator note', () => {
    const value = fixture();
    const version = (table: 'client' | 'project', id: string) =>
      Number(value.sqlite.prepare(`SELECT version FROM ${table} WHERE id=?`).get(id)!.version);
    const project = value.repository.transitionProject(value.owner, {
      projectId: value.project.id,
      status: 'closing',
      version: version('project', value.project.id),
    });
    const client = value.repository.transitionClient(value.owner, {
      clientId: value.client.id,
      status: 'archived',
      version: version('client', value.client.id),
      reason: '   ',
    });
    expect(project.status).toBe('closing');
    expect(client.status).toBe('archived');
    for (const [type, id, status] of [['project', value.project.id, 'closing'], ['client', value.client.id, 'archived']] as const) {
      expect(value.sqlite.prepare(
        'SELECT actor_user_id,reason FROM entity_lifecycle_event WHERE entity_type=? AND entity_id=? AND to_state=?',
      ).get(type, id, status)).toEqual({ actor_user_id: value.owner.userId, reason: null });
    }

  });

  it('protects client bill-to truth when a sole billing contact is demoted or deleted', () => {
    const value = fixture();
    const created = value.repository.createClient(value.owner, {
      legalName: 'Contact-only Client',
      displayName: 'Contact-only Client',
      currency: 'EUR',
      timezone: 'Europe/Madrid',
      billingContactName: 'Sole Billing Contact',
      billingAddress: 'Calle de la Industria 11, Madrid',
    });
    const contact = value.sqlite
      .prepare('SELECT id FROM client_contact WHERE client_id=? AND is_billing_contact=1')
      .get(created.id) as { id: string };

    expect(() =>
      value.repository.updateClientContact(value.owner, contact.id, { isBillingContact: false }),
    ).toThrow(ValidationError);
    expect(() => value.repository.deleteClientContact(value.owner, contact.id)).toThrow(
      ValidationError,
    );
    expect(
      value.sqlite
        .prepare('SELECT is_billing_contact FROM client_contact WHERE id=?')
        .get(contact.id),
    ).toEqual({ is_billing_contact: 1 });
  });

  it('removes assignments by ending the row and denies new current-scope access', () => {
    const value = fixture();
    const assignment = value.sqlite
      .prepare(
        "SELECT id,version FROM project_member WHERE project_id=? AND user_id=? AND status='active' LIMIT 1",
      )
      .get(value.project.id, value.worker.userId) as { id: string; version: number };

    value.repository.removeAssignment(value.owner, assignment.id, {
      endsOn: '2026-08-23',
      version: assignment.version,
      reason: 'Worker rotation completed',
    });

    const row = value.sqlite
      .prepare('SELECT status,ends_on,version FROM project_member WHERE id=?')
      .get(assignment.id) as { status: string; ends_on: string; version: number };
    expect(row).toMatchObject({ status: 'inactive', ends_on: '2026-08-23', version: 2 });
    expect(() =>
      value.repository.createTimeEntry(value.worker, {
        projectId: value.project.id,
        workDate: '2026-08-23',
        category: 'regular',
        minutes: 30,
        summary: 'Must be denied after assignment removal',
      }),
    ).toThrow(AccessDeniedError);
    expect(
      value.sqlite
        .prepare(
          "SELECT details_json FROM audit_event WHERE action='assignment.delete' AND entity_id=? ORDER BY occurred_at DESC LIMIT 1",
        )
        .get(assignment.id),
    ).toMatchObject({ details_json: expect.stringContaining('Worker rotation completed') });
  });

  it('keeps assignment update and audit atomic under optimistic concurrency', () => {
    const value = fixture();
    const assignment = value.sqlite
      .prepare(
        "SELECT id,version,starts_on FROM project_member WHERE project_id=? AND user_id=? AND status='active' LIMIT 1",
      )
      .get(value.project.id, value.worker.userId) as {
      id: string;
      version: number;
      starts_on: string;
    };

    expect(() =>
      value.repository.updateAssignment(value.owner, assignment.id, {
        plannedMinutes: 45,
      } as unknown as { plannedMinutes: number; version: number }),
    ).toThrow(ValidationError);

    value.repository.updateAssignment(value.owner, assignment.id, {
      plannedMinutes: 60,
      version: assignment.version,
    });
    expect(() =>
      value.repository.updateAssignment(value.owner, assignment.id, {
        plannedMinutes: 90,
        version: assignment.version,
      }),
    ).toThrow(ConflictError);
    expect(
      value.sqlite
        .prepare('SELECT planned_minutes,version,status FROM project_member WHERE id=?')
        .get(assignment.id),
    ).toEqual({ planned_minutes: 60, version: assignment.version + 1, status: 'active' });

    const today = projectCalendarDate('Europe/Madrid');
    const tomorrow = new Date(`${today}T00:00:00.000Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const tomorrowIso = tomorrow.toISOString().slice(0, 10);
    expect(() =>
      value.repository.removeAssignment(value.owner, assignment.id, {
        endsOn: tomorrowIso,
        version: assignment.version + 1,
        reason: 'Immediate removal cannot be future dated',
      }),
    ).toThrow(ValidationError);
    expect(
      value.sqlite
        .prepare('SELECT status,version FROM project_member WHERE id=?')
        .get(assignment.id),
    ).toEqual({ status: 'active', version: assignment.version + 1 });

    const futureStartDate = new Date(`${today}T00:00:00.000Z`);
    futureStartDate.setUTCDate(futureStartDate.getUTCDate() + 2);
    const futureStart = futureStartDate.toISOString().slice(0, 10);
    const futureAssignment = value.repository.assignWorker(value.owner, {
      projectId: value.project.id,
      workerId: 'b5-outsider',
      startsOn: futureStart,
    }) as { id: string };
    expect(() =>
      value.repository.removeAssignment(value.owner, futureAssignment.id, {
        endsOn: today,
        version: 1,
        reason: 'Premature end date must be rejected',
      }),
    ).toThrow(ValidationError);
    value.repository.deleteAssignment(value.owner, futureAssignment.id);
    const cancelled = value.sqlite
      .prepare('SELECT status,starts_on,ends_on FROM project_member WHERE id=?')
      .get(futureAssignment.id) as { status: string; starts_on: string; ends_on: string };
    // Cancelled before it starts: an empty interval (ends before it starts), so no day of it
    // ever counts as a worked or history assignment.
    expect(cancelled).toEqual({ status: 'inactive', starts_on: futureStart, ends_on: today });
  });

  it('rejects assignment creation for closed or archived projects and rolls back audit failures', () => {
    const value = fixture();
    const triggerName = 'b5_assignment_audit_failure';
    value.sqlite.exec(
      `CREATE TEMP TRIGGER ${triggerName} BEFORE INSERT ON audit_event BEGIN SELECT RAISE(ABORT, 'forced assignment audit failure'); END;`,
    );
    expect(() =>
      value.repository.assignWorker(value.owner, {
        projectId: value.project.id,
        workerId: 'b5-outsider',
        startsOn: '2026-01-01',
      }),
    ).toThrow(/forced assignment audit failure/);
    expect(
      value.sqlite
        .prepare('SELECT COUNT(*) AS count FROM project_member WHERE project_id=? AND user_id=?')
        .get(value.project.id, 'b5-outsider'),
    ).toEqual({ count: 0 });
    value.sqlite.exec(`DROP TRIGGER ${triggerName}`);

    const current = value.sqlite
      .prepare('SELECT version FROM project WHERE id=?')
      .get(value.project.id) as { version: number };
    const closing = value.repository.transitionProject(value.owner, {
      projectId: value.project.id,
      status: 'closing',
      version: current.version,
      reason: 'Close before assignment guard test',
    });
    const closed = value.repository.transitionProject(value.owner, {
      projectId: value.project.id,
      status: 'closed',
      version: closing.version,
      reason: 'Closed before assignment guard test',
    });
    expect(() =>
      value.repository.assignWorker(value.owner, {
        projectId: value.project.id,
        workerId: 'b5-outsider',
        startsOn: '2026-01-01',
      }),
    ).toThrow(ConflictError);
    const archived = value.repository.transitionProject(value.owner, {
      projectId: value.project.id,
      status: 'archived',
      version: closed.version,
      reason: 'Archived before assignment guard test',
    });
    expect(archived.status).toBe('archived');
    expect(() =>
      value.repository.assignWorker(value.owner, {
        projectId: value.project.id,
        workerId: 'b5-outsider',
        startsOn: '2026-01-01',
      }),
    ).toThrow(ConflictError);
  });

  it('lets only the owner permanently delete projects and clients with all their records', () => {
    // Owner decision 2026-11-16: permanent deletion is always allowed for owner_admin.
    const value = fixture();

    const client = value.repository.createClient(value.owner, {
      legalName: 'Temporary Client S.L.',
      displayName: 'Temporary Client',
      currency: 'EUR',
      timezone: 'Europe/Madrid',
      billingEmail: 'temp@example.test',
      billingAddress: 'Calle de Prueba 123, Madrid',
    });
    const emptyProject = value.repository.createProject(value.owner, {
      costCenterCode: 'QA-CLIENT-PROJECT-ESSENTIAL-TEST-2',
      clientId: client.id,
      name: 'Mistaken Test Project',
      timezone: 'Europe/Madrid',
      currency: 'EUR',
      billingModel: 'tm',
    });

    // Non-owners cannot preview or delete.
    expect(() => value.repository.deleteProject(value.worker, emptyProject.id)).toThrow(
      AccessDeniedError,
    );
    expect(() => value.repository.deleteClient(value.worker, client.id)).toThrow(AccessDeniedError);
    expect(() =>
      value.repository.previewPermanentDeletion(value.worker, { projectId: emptyProject.id }),
    ).toThrow(AccessDeniedError);

    // A wrong typed confirmation is rejected and nothing changes.
    expect(() => value.repository.deleteProject(value.owner, value.project.id, 'WRONG')).toThrow(
      ValidationError,
    );

    // A project with recorded activity is deleted completely.
    const projectId = value.project.id;
    const preview = value.repository.previewPermanentDeletion(value.owner, { projectId });
    expect(preview.projects).toBe(1);
    const auditBefore = (
      value.sqlite
        .prepare('SELECT COUNT(*) n FROM audit_event WHERE project_id=?')
        .get(projectId) as { n: number }
    ).n;
    const triggersBefore = value.sqlite
      .prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' ORDER BY name")
      .all();
    const deletedProject = value.repository.deleteProject(
      value.owner,
      projectId,
      preview.confirmationText,
    );
    expect(deletedProject.summary.totalRows).toBeGreaterThan(1);
    for (const table of ['project', 'time_entry', 'expense', 'project_member', 'schedule'])
      expect(
        value.sqlite
          .prepare(
            `SELECT COUNT(*) n FROM ${table} WHERE ${table === 'project' ? 'id' : 'project_id'}=?`,
          )
          .get(projectId),
      ).toEqual({ n: 0 });
    // Audit history is kept (detached) and the deletion itself is audited.
    expect(
      (
        value.sqlite
          .prepare('SELECT COUNT(*) n FROM audit_event WHERE project_id=?')
          .get(projectId) as { n: number }
      ).n,
    ).toBe(0);
    expect(auditBefore).toBeGreaterThan(0);
    const deletion = value.sqlite
      .prepare(
        "SELECT actor_id,details_json FROM audit_event WHERE entity_type='project' AND entity_id=? AND action='lifecycle.transition' ORDER BY occurred_at DESC LIMIT 1",
      )
      .get(projectId) as { actor_id: string; details_json: string };
    expect(deletion.actor_id).toBe(value.owner.userId);
    expect(JSON.parse(deletion.details_json)).toMatchObject({
      toState: 'deleted',
      operation: 'permanent_delete',
    });
    // Guard triggers are restored exactly.
    expect(
      value.sqlite
        .prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' ORDER BY name")
        .all(),
    ).toEqual(triggersBefore);
    expect(() => value.sqlite.prepare('DELETE FROM audit_event').run()).toThrow(/immutable/);
    expect(value.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    // A client is deleted together with its projects.
    const deletedClient = value.repository.deleteClient(value.owner, client.id);
    expect(deletedClient.summary.projects).toBe(1);
    expect(value.sqlite.prepare('SELECT COUNT(*) n FROM client WHERE id=?').get(client.id)).toEqual(
      {
        n: 0,
      },
    );
    expect(
      value.sqlite.prepare('SELECT COUNT(*) n FROM project WHERE id=?').get(emptyProject.id),
    ).toEqual({ n: 0 });
  });

  it('accepts decimal hours for expectedHoursPerDay and clientDailyMinimumHours and stores exact minutes in DB', () => {
    const value = fixture();
    const project = value.repository.createProject(value.owner, {
      costCenterCode: 'QA-CLIENT-PROJECT-ESSENTIAL-TEST-3',
      clientId: value.client.id,
      name: 'Decimal Hours Project',
      timezone: 'Europe/Madrid',
      currency: 'EUR',
      billingModel: 'tm',
      expectedHoursPerDay: 8.5,
      clientDailyMinimumHours: 7.25,
    });

    const stored = value.sqlite
      .prepare(
        'SELECT expected_minutes_per_day, client_daily_minimum_minutes FROM project WHERE id = ?',
      )
      .get(project.id) as {
      expected_minutes_per_day: number;
      client_daily_minimum_minutes: number;
    };

    expect(stored.expected_minutes_per_day).toBe(510); // 8.5 * 60
    expect(stored.client_daily_minimum_minutes).toBe(435); // 7.25 * 60

    // Update with new decimal hours
    value.repository.updateProject(value.owner, {
      projectId: project.id,
      expectedHoursPerDay: 10.5,
      clientDailyMinimumHours: 8,
    });

    const updated = value.sqlite
      .prepare(
        'SELECT expected_minutes_per_day, client_daily_minimum_minutes FROM project WHERE id = ?',
      )
      .get(project.id) as {
      expected_minutes_per_day: number;
      client_daily_minimum_minutes: number;
    };

    expect(updated.expected_minutes_per_day).toBe(630); // 10.5 * 60
    expect(updated.client_daily_minimum_minutes).toBe(480); // 8 * 60

    // Validation prevents > 24 hours
    expect(() =>
      value.repository.createProject(value.owner, {
        costCenterCode: 'QA-CLIENT-PROJECT-ESSENTIAL-TEST-4',
        clientId: value.client.id,
        name: 'Invalid Hours Project',
        timezone: 'Europe/Madrid',
        currency: 'EUR',
        billingModel: 'tm',
        expectedHoursPerDay: 25,
      }),
    ).toThrow(ValidationError);
  });
});
