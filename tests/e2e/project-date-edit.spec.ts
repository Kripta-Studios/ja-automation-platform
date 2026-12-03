import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';

test('owner can change either or both dates on a project without a manager', async ({ page }) => {
  const projectName = `Project dates ${randomUUID()}`;
  await signIn(page, 'owner');
  await page.goto(portal('/projects?action=new-project&lang=en'));
  const create = page.locator(
    '[data-project-workflow="new-project"] form[action="?/createProject"]',
  );
  const client = create.locator('[name="clientId"]');
  const clientId = await client
    .locator('option[value]:not([value=""])')
    .first()
    .getAttribute('value');
  if (!clientId) throw new Error('Project date editing needs the active demo client');
  await client.selectOption(clientId);
  await create.locator('[name="name"]').fill(projectName);
  await create.locator('[name="costCenterCode"]').fill(`QA-DATES-${randomUUID()}`);
  await create.locator('[name="startDate"]').fill('2026-10-01');
  await create.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page.getByRole('heading', { name: projectName, exact: true })).toBeVisible();
  const settings = new URL(page.url());
  settings.search = 'tab=settings&lang=en';
  await page.goto(settings.href);

  const edit = page.locator('[data-project-edit-cta]');
  const form = page.locator('form#assistant-project-edit');
  const start = form.locator('[name="startDate"]');
  const end = form.locator('[name="plannedEndDate"]');
  const manager = form.locator('[name="projectManagerId"]');
  const save = form.getByRole('button', { name: 'Save project', exact: true });
  const schedule = page.locator('[data-hub-group="details"] .project-facts');

  await edit.click();
  await expect(manager).toHaveValue('');
  await expect(end).toHaveValue('');
  await start.fill('2026-11-06');
  await end.fill('2026-12-08');
  await save.click();
  await expect(form).toBeHidden();
  await expect(schedule).toContainText('2026-11-06 → 2026-12-08');

  await edit.click();
  await expect(start).toHaveValue('2026-11-06');
  await expect(end).toHaveValue('2026-12-08');
  await end.fill('2026-12-09');
  await save.click();
  await expect(form).toBeHidden();
  await expect(schedule).toContainText('2026-11-06 → 2026-12-09');

  await page.reload();
  await edit.click();
  await expect(start).toHaveValue('2026-11-06');
  await expect(end).toHaveValue('2026-12-09');
  await expect(manager).toHaveValue('');
});
