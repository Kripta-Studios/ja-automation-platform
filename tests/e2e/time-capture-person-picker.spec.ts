import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createDatabase, CrewLeaderRepository, PortalRepository } from '@ja/database';
import { e2eCredentials, e2eLifecycleFixturesFor, portal, signIn } from './auth.js';
import { readE2EFixturePointer } from './environment.js';
import { liveSessionPrincipal } from './support/live-session.js';

test('time capture selects the authorized person on first entry and keeps the choice on reload', async ({
  browser,
}, info) => {
  test.skip(!['desktop', 'phone-390'].includes(info.project.name));
  const db = createDatabase(readE2EFixturePointer().databasePath);
  const repo = new PortalRepository(db.sqlite);
  const id = (role: keyof typeof e2eCredentials) =>
    String(
      db.sqlite.prepare('SELECT id FROM user WHERE email=?').get(e2eCredentials[role].email)!.id,
    );
  const today = new Date().toISOString().slice(0, 10);
  try {
    const owner = liveSessionPrincipal(db.sqlite, repo, id('owner'));
    const project = repo.createProject(owner, {
      clientId: e2eLifecycleFixturesFor(info.project.name).client.id,
      name: 'Capture people ' + randomUUID(),
      costCenterCode: 'CAP-' + randomUUID().slice(0, 8),
      currency: 'USD',
      timezone: 'UTC',
      billingModel: 'tm',
      startDate: today,
    });
    const outsiderId = randomUUID();
    const now = new Date().toISOString();
    db.sqlite
      .prepare(
        "INSERT INTO user(id,name,email,role,status,created_at,updated_at) VALUES(?,?,?,'worker','active',?,?)",
      )
      .run(outsiderId, 'Other assigned worker', outsiderId + '@example.test', now, now);
    for (const workerId of [id('worker'), id('worker2'), outsiderId]) {
      repo.assignWorker(owner, { projectId: project.id, workerId, startsOn: today });
    }
    new CrewLeaderRepository(db.sqlite).grant(owner, {
      projectId: project.id,
      chiefUserId: id('worker'),
      workerUserId: id('worker2'),
      startsOn: today,
    });
    for (const role of ['owner', 'worker', 'worker2'] as const) {
      const context = await browser.newContext({ viewport: info.project.use.viewport });
      try {
        const page = await context.newPage();
        await signIn(page, role);
        await page.goto(portal('/time?view=capture&lang=en'));
        const picker = page.getByRole('combobox', { name: 'Logging hours for' });
        if (role === 'worker2') {
          await expect(picker).toHaveCount(0);
          await page.goto(portal('/time?view=capture&worker=' + outsiderId + '&lang=en'));
          await expect(picker).toHaveCount(0);
          await expect(page.locator('form[action="?/saveTimeWeek"] [name="workerId"]')).toHaveValue(
            id(role),
          );
          continue;
        }
        await expect(picker).toBeVisible();
        await expect(picker).toHaveValue(id(role));
        if (role === 'worker') {
          await expect(picker.locator('option[value="' + outsiderId + '"]')).toHaveCount(0);
          await expect(picker.locator('option[value="' + id('owner') + '"]')).toHaveCount(0);
        } else {
          await expect(picker.locator('option[value="' + outsiderId + '"]')).toHaveCount(1);
        }
        await picker.selectOption(id('worker2'));
        await expect(page).toHaveURL(new RegExp('worker=' + id('worker2')));
        await page.reload();
        await expect(picker).toHaveValue(id('worker2'));
        await expect(page.locator('form[action="?/saveTimeWeek"] [name="workerId"]')).toHaveValue(
          id('worker2'),
        );
        if (role === 'worker') {
          await page.goto(
            portal(
              '/time?view=capture&worker=' +
                id('worker2') +
                '&project=' +
                project.id +
                '&day=' +
                today +
                '&lang=en',
            ),
          );
          await page.getByTestId('time-day-hours').fill('1:15');
          await page.getByTestId('time-day-save').click();
          await expect
            .poll(() =>
              db.sqlite
                .prepare(
                  'SELECT t.minutes AS minutes, r.recorded_by_user_id AS author FROM time_entry t JOIN crew_time_entry_recorder r ON r.time_entry_id=t.id WHERE t.project_id=? AND t.worker_id=? AND t.work_date=?',
                )
                .get(project.id, id('worker2'), today),
            )
            .toMatchObject({ minutes: 75, author: id('worker') });
          await page.goto(portal('/time?view=capture&worker=' + outsiderId + '&lang=en'));
          await expect(picker).toHaveValue(id(role));
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    db.sqlite.close();
  }
});
