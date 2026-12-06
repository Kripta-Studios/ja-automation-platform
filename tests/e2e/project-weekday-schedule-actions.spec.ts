import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { createDatabase, CrewLeaderRepository, PortalRepository } from '@ja/database';
import { e2eCredentials, e2eLifecycleFixturesFor, portal, signIn } from './auth.js';
import { readE2EFixturePointer } from './environment.js';
import { liveSessionPrincipal } from './support/live-session.js';

test('workers, crew chiefs and managers can inspect an expected weekday and follow their published shift', async ({
  page,
}, info) => {
  const db = createDatabase(readE2EFixturePointer().databasePath);
  const repo = new PortalRepository(db.sqlite);
  const uid = (role: keyof typeof e2eCredentials) =>
    String(
      db.sqlite.prepare('SELECT id FROM user WHERE email=?').get(e2eCredentials[role].email)!.id,
    );
  const owner = liveSessionPrincipal(db.sqlite, repo, uid('owner'));
  const today = new Date().toISOString().slice(0, 10);
  const monday = new Date(today + 'T12:00:00Z');
  monday.setUTCDate(monday.getUTCDate() + ((8 - monday.getUTCDay()) % 7 || 7));
  const day = monday.toISOString().slice(0, 10);
  try {
    const projectName = 'Weekday schedule ' + randomUUID();
    const project = repo.createProject(owner, {
      clientId: e2eLifecycleFixturesFor(info.project.name).client.id,
      name: projectName,
      expectedMinutesPerDay: 600,
      costCenterCode: 'SCHED-' + randomUUID().slice(0, 8),
      currency: 'USD',
      timezone: 'UTC',
      billingModel: 'tm',
      startDate: today,
      projectManagerId: uid('manager'),
    });
    for (const role of ['worker', 'worker2'] as const) {
      repo.assignWorker(owner, { projectId: project.id, workerId: uid(role), startsOn: today });
    }
    new CrewLeaderRepository(db.sqlite).grant(owner, {
      projectId: project.id,
      chiefUserId: uid('worker'),
      workerUserId: uid('worker2'),
      startsOn: today,
    });
    const shifts = new Map<string, string>();
    for (const role of ['worker', 'worker2'] as const) {
      const shift = repo.createPlanningAssignment(owner, {
        projectId: project.id,
        workerId: uid(role),
        startsAt: day + 'T08:00:00Z',
        endsAt: day + 'T10:00:00Z',
        plannedMinutes: 120,
      });
      shifts.set(role, shift.id);
    }
    for (const role of ['worker2', 'worker', 'manager'] as const) {
      await page.context().clearCookies();
      await signIn(page, role);
      const projectPage = portal(
        '/projects/' +
          project.id +
          (role === 'manager' ? '?tab=settings&group=schedule&lang=en' : '?tab=overview&lang=en'),
      );
      await page.goto(projectPage);
      const planning = page.locator('section[aria-labelledby="planning-title"]');
      const weekday = planning.locator('[data-project-weekday="0"]');
      await weekday.locator('summary').focus();
      await page.keyboard.press('Enter');
      await expect(weekday).toHaveAttribute('open', '');
      await expect(weekday.locator('summary')).toContainText('10:00');
      await expect(weekday).toContainText('project schedule');
      const shiftId = shifts.get(role === 'manager' ? 'worker' : role)!;
      const shift = weekday.locator('a[href*="focus=' + shiftId + '"]');
      await expect(shift).toContainText(day);
      await shift.click();
      await expect(page).toHaveURL(
        (url) => url.searchParams.get('focus') === shiftId && url.searchParams.get('date') === day,
      );
      if (role === 'manager') {
        await expect(page.locator('#planning-assignment-' + shiftId)).toBeVisible();
        await page.goto(projectPage);
        await planning.locator('[data-project-planning-count]').click();
        await expect(page).toHaveURL(
          (url) =>
            url.pathname.endsWith('/planning') && url.searchParams.get('project') === project.id,
        );
        const rowLink = page.locator(
          '#planning-assignment-' + shiftId + ' [data-planning-source-link]',
        );
        await rowLink.focus();
        await page.keyboard.press('Enter');
        await expect(page).toHaveURL((url) => url.hash === '#planning-assignment-' + shiftId);
      } else {
        await expect(page.locator('#planning-shift-detail')).toContainText(projectName);
      }
    }
  } finally {
    db.sqlite.close();
  }
});
