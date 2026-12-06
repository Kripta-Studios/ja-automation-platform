import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createDatabase, PortalRepository } from '@ja/database';
import { portal, signIn, e2eCredentials, e2eLifecycleFixturesFor, e2eLifecycleProjectNames } from './auth.js';
import { readE2EFixturePointer } from './environment.js';
test('Worker and crew permissions retain project scope and cannot approve submitted hours', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(150000);
  const db = createDatabase(readE2EFixturePointer().databasePath);
  const repo = new PortalRepository(db.sqlite);
  const byEmail = (email) => db.sqlite.prepare('select id,role from user where email=?').get(email);
  const owner = repo.principalFor(byEmail(e2eCredentials.owner.email).id),
    chief = byEmail(e2eCredentials.worker.email),
    worker = byEmail(e2eCredentials.worker2.email);
  expect(chief.role).toBe('worker');
  expect(worker.role).toBe('worker');
  // Each browser records an interval for the same seeded worker. Keep the dates independent.
  const viewportIndex = e2eLifecycleProjectNames.findIndex((name) => name === info.project.name);
  const day = '2026-11-' + String(12 + viewportIndex).padStart(2, '0'),
    note = 'Field check ' + randomUUID();
  const make = (key) => {
    const project = repo.createProject(owner, {
      clientId: e2eLifecycleFixturesFor(info.project.name).client.id,
      name: 'Role scope ' + key + ' ' + randomUUID(),
      costCenterCode: 'SCOPE-' + key,
      currency: 'EUR',
      timezone: 'UTC',
      billingModel: 'tm',
      startDate: '2026-01-01',
    });
    if (
      db.sqlite.prepare('select status from project where id=?').get(project.id).status !== 'active'
    )
      repo.transitionProject(owner, {
        projectId: project.id,
        status: 'active',
        reason: 'Activate synthetic role fixture',
      });
    return project;
  };
  const assigned = make('517'),
    foreign = make('518');
  for (const id of [worker.id, chief.id])
    repo.assignWorker(owner, { projectId: assigned.id, workerId: id, startsOn: '2026-01-01' });
  await signIn(page, 'owner');
  await page.goto(portal('/crew?project=' + assigned.id + '&date=' + day));
  const grant = page.locator('form[action^="?/grant"]');
  await grant.getByLabel('Chief').selectOption(chief.id);
  await grant.locator('input[name=workerUserIds][value="' + worker.id + '"]').check();
  await grant.getByLabel('Effective from').fill('2026-01-01');
  await grant.getByRole('button', { name: 'Assign chief' }).click();
  await expect
    .poll(
      () =>
        db.sqlite
          .prepare(
            "select count(*) n from crew_leader_grant where project_id=? and chief_user_id=? and worker_user_id=? and status='active'",
          )
          .get(assigned.id, chief.id, worker.id).n,
    )
    .toBe(1);
  for (const role of ['worker2', 'worker']) {
    const c = await browser.newContext();
    try {
      const p = await c.newPage();
      await signIn(p, role);
      await p.goto(portal('/time?mode=day&day=' + day + '&lang=en'));
      const form = p.getByTestId('time-day-form');
      const choices = p.getByTestId('time-day-project');
      if (await choices.count()) {
        await expect(choices.locator('option[value="' + foreign.id + '"]')).toHaveCount(0);
        await choices.selectOption(assigned.id);
      } else {
        await expect(
          form.locator('input[name="dayProject"][value="' + foreign.id + '"]'),
        ).toHaveCount(0);
        await form.locator('input[name="dayProject"][value="' + assigned.id + '"]').check();
      }
      if (role === 'worker2') {
        await form.getByTestId('time-day-hours').fill('1:00');
        await form.getByTestId('time-day-save').click();
        await expect(form.getByTestId('time-day-done')).toBeVisible();
        await form.getByTestId('time-detail-toggle').click();
        await form.getByTestId('time-detail-start').fill('07:18');
        await form.getByTestId('time-detail-end').fill('09:18');
        await form.getByTestId('time-detail-note').fill(note);
        await form.getByTestId('time-detail-done').click();
        // Pause the post-save reload with the previous draft version still on screen.
        const refreshedData = (url: URL) => url.pathname.endsWith('/time/__data.json');
        const refreshRequested = p.waitForRequest((req) => refreshedData(new URL(req.url())));
        const { promise: resume, resolve: release } = Promise.withResolvers<void>();
        await p.route(refreshedData, async (route) => {
          await resume;
          await route.continue();
        }, { times: 1 });
        try {
          await form.getByTestId('time-day-save').click();
          await refreshRequested;
          await expect(form.getByTestId('time-day-send')).toBeDisabled();
        } finally {
          release();
        }
        await form.getByTestId('time-day-send').click();
        await expect
          .poll(
            () =>
              db.sqlite
                .prepare(
                  'select approval_state from time_entry where project_id=? and worker_id=? and work_date=? and activity_summary=?',
                )
                .get(assigned.id, worker.id, day, note)?.approval_state,
          )
          .toBe('submitted');
      }
      await p.goto(portal('/crew?project=' + assigned.id + '&date=' + day));
      if (role === 'worker') {
        await expect(p.locator('form[action^="?/createBatch"]')).toBeVisible();
        await expect(p.locator('input[name=workerIds][value="' + worker.id + '"]')).toHaveCount(1);
      } else {
        await expect(p.locator('form[action^="?/createBatch"]')).toHaveCount(0);
      }
      await expect(p.getByRole('button', { name: /^Approve( all)?$/i })).toHaveCount(0);
      await expect(p.locator('form[action^="?/grant"]')).toHaveCount(0);
      await p.goto(portal('/reports?lang=en'));
      await expect(
        p.getByRole('button', { name: 'Technical / PLC report', exact: true }),
      ).toBeVisible();
      await expect(p.getByRole('button', { name: /^Approve( all)?$/i })).toHaveCount(0);
      await expect(p.getByRole('link', { name: /^Approve$/i })).toHaveCount(0);
    } finally {
      await c.close();
    }
  }
  db.sqlite.close();
});
