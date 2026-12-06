import { expect, test } from '@playwright/test';
import { e2eLifecycleFixturesFor, portal, signIn } from './auth.js';

test('Owner opens the sources behind directory counts and a project setting', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await signIn(page, 'owner');
  await page.goto(portal('/manage?lang=en&includeInactive=1&includeArchived=1'));
  const domain = page
    .locator('.management-domain')
    .filter({ has: page.getByRole('link', { name: 'Projects and assignments', exact: true }) });
  const count = domain.locator('summary');
  const total = Number((await count.innerText()).match(/\d+/)![0]);
  await count.focus();
  await page.keyboard.press('Enter');
  const parts = await domain.locator('dd').allTextContents();
  expect(parts).toHaveLength(4);
  expect(parts.reduce((sum, n) => sum + Number(n), 0)).toEqual(total);
  await domain.getByRole('link', { name: 'Milestones', exact: true }).click();
  await expect(page).toHaveURL(/[?&]area=project_milestone/);
  expect(new URL(page.url()).searchParams.get('includeInactive')).toBe('1');
  expect(new URL(page.url()).searchParams.get('includeArchived')).toBe('1');
  const project = e2eLifecycleFixturesFor(testInfo.project.name).project;
  await page.goto(portal('/projects?lang=en&q=' + encodeURIComponent(project.projectNumber)));
  const roster = page
    .locator('a[href*="' + project.id + '"][href*="tab=team"][aria-label]')
    .filter({ visible: true })
    .first();
  await expect(roster).toBeVisible();
  await roster.click();
  await expect(page.locator('#project-panel-team')).toBeVisible();
  await page.goBack();
  await page
    .locator('a[href*="' + project.id + '"][href*="group=details"]')
    .filter({ visible: true })
    .first()
    .click();
  const details = page.locator('[data-hub-group="details"]');
  await expect(details).toHaveAttribute('open', '');
  await details.getByRole('button', { name: /schedule/i }).click();
  await expect(page.locator('#assistant-project-edit [name="startDate"]')).toBeFocused();
  await page.keyboard.press('Escape');
});

test('Worker cannot edit project details or open owner data management', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await signIn(page, 'worker');
  const response = await page.goto(portal('/manage'));
  expect(response?.status()).toBe(403);
  const project = e2eLifecycleFixturesFor(testInfo.project.name).project;
  await page.goto(portal('/projects/' + project.id + '?tab=settings&group=details'));
  await expect(page.locator('[data-project-edit-cta],.project-fact-edit')).toHaveCount(0);
});

test('Client hours total opens the same project sources', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await signIn(page, 'owner');
  const { client, project } = e2eLifecycleFixturesFor(testInfo.project.name);
  await page.goto(portal('/clients/' + client.id + '?lang=en'));
  const all = page.locator(
    '[data-client-projects] a[href*="' + project.id + '"][href*="hourDetail=client_all"]',
  );
  const total = (await all.innerText()).match(/\d+:\d{2} h/)![0];
  await all.click();
  const sources = page.locator('#hour-sources');
  await expect(sources.getByRole('heading')).toContainText(total);
  await expect(sources).toContainText('All time');
  await expect(sources).toContainText('Draft, submitted, sent back, approved or locked');
  await expect(page).toHaveURL(new RegExp(project.id + '.*hourDetail=client_all'));
});
