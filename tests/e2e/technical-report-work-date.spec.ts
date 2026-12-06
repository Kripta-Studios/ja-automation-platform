import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';

test('technical report detail displays the recorded work date after reload', async ({ page }) => {
  await signIn(page, 'worker');
  await page.goto(portal('/reports?view=technical&lang=en'), { waitUntil: 'networkidle' });
  await page
    .getByRole('button', { name: 'Technical / PLC report', exact: true })
    .click();
  const form = page.locator('form[data-report-entry-surface="technical"]');
  const project = form.locator('select[name="projectId"]');
  const projectId = await project
    .locator('option')
    .evaluateAll((options) =>
      options.map((option) => (option as HTMLOptionElement).value).find(Boolean),
    );
  if (!projectId) throw new Error('Worker needs an assigned project to record a technical report.');
  await project.selectOption(projectId);
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 1);
  const workDate = date.toISOString().slice(0, 10);
  const systemName = `UI work date audit ${randomUUID()}`;
  await form.getByLabel('Work date', { exact: true }).fill(workDate);
  await form.getByLabel('System / machine', { exact: true }).fill(systemName);
  for (const label of [
    'Problem / symptom',
    'Diagnosis / root cause',
    'Change performed',
  ])
    await form.getByLabel(label, { exact: true }).fill('Synthetic browser audit only.');
  const validation = form.locator('details').filter({ has: page.locator('[name=validationResult]') });
  await validation.locator(':scope > summary').click();
  await form.getByLabel('Validation result', { exact: true }).fill('Validated during the synthetic audit.');
  await form.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(form).toBeHidden();
  const register = page.locator('details').filter({ has: page.getByLabel('Search register', { exact: true }) });
  if ((await register.count()) && !(await page.getByLabel('Search register').isVisible())) await register.locator(':scope > summary').click();
  await page.getByRole('tab', { name: /^Technical reports/ }).click();
  await page.getByLabel('Search register', { exact: true }).fill(systemName);
  const record = page.locator('.report-register-link').filter({ hasText: systemName });
  await expect(record).toHaveCount(1);
  const displayedDate = await page.evaluate((day) => new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(day + 'T00:00:00Z')), workDate);
  await expect(record).toContainText(displayedDate);
  await record.click();
  await expect(page.locator('.record-detail-header')).toContainText(workDate);
  const history = page.locator('details.report-history-fold');
  await history.evaluate((node: HTMLDetailsElement) => { node.open = false; });
  await page.locator('[data-report-status-link]').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(url => url.hash === '#change-history-title');
  await expect(history).toHaveAttribute('open', '');
  const projectLink = page.locator('[data-report-context-project]');
  if (await projectLink.count()) {
    await projectLink.click();
    await expect(page).toHaveURL(url => url.pathname.endsWith('/projects/' + projectId));
    await page.goBack();
  } else {
    await expect(page.getByRole('link', {name:'Open project',exact:true})).toHaveCount(0);
  }
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('.record-detail-header')).toContainText(workDate);
  const reportUrl = page.url();
  await page.context().clearCookies();
  await signIn(page, 'owner');
  await page.goto(reportUrl);
  await page.locator('[data-report-context-project]').click();
  await expect(page).toHaveURL(url => url.pathname.endsWith('/projects/' + projectId));
});
