import { test, expect } from '@playwright/test';
import { signIn, portal, e2eLifecycleFixturesFor } from './auth.js';
test('Owner reviews current register filters', async ({ page }, info) => {
  await signIn(page, 'owner');
  const id = e2eLifecycleFixturesFor(info.project.name).project.id;
  for (const route of ['time', 'expenses']) {
    await page.goto(portal('/' + route + '?lang=en&view=overview'));
    const form = page.locator(route === 'time' ? '.ov-filters' : '.ov-form');
    await form.locator('select[name=project]').selectOption(id);
    await expect.poll(() => new URL(page.url()).searchParams.get('project')).toBe(id);
    await page.reload();
    await expect(form.locator('select[name=project]')).toHaveValue(id);
    await form.locator('select[name=project]').selectOption('');
    await expect.poll(() => new URL(page.url()).searchParams.get('project') || '').toBe('');
    await expect(form.locator('select[name=project]')).toHaveValue('');
  }
});
test('Owner replaces a registered document and can retrieve both original and corrected bytes', async ({
  page,
}, info) => {
  const project = e2eLifecycleFixturesFor(info.project.name).project.id;
  const stamp = Date.now();
  const docNames = ['original-' + stamp + '.txt', 'corrected-' + stamp + '.txt'];
  await signIn(page, 'owner');
  for (const name of docNames) {
    await page.goto(portal('/documents?project=' + project + '&lang=en'));
    await page.getByText('Register a private artifact', { exact: true }).click();
    await page.locator('#doc-project').selectOption(project);
    await page.locator('#doc-type-kind').selectOption('other');
    await page.locator('#doc-type-other').fill('workspace');
    await page.locator('#doc-description').fill('Audit file ' + name);
    await page.locator('#doc-file').setInputFiles({
      name,
      mimeType: 'text/plain',
      buffer: Buffer.from(name),
    });
    await page.getByRole('button', { name: 'Upload and register hash' }).click();
    await expect(page.locator('article.document-entry').filter({ hasText: name })).toBeVisible();
  }
  const old = page.locator('article.document-entry').filter({ hasText: docNames[0] });
  const oldHref = await old
    .getByRole('link', { name: 'Download', exact: true })
    .getAttribute('href');
  await old.locator('a[href*="correct="]').click();
  const form = page.locator('form[action*="replaceProjectDocument"]');
  await form.locator('select').selectOption({ label: docNames[1] });
  await form.locator('[name=reason]').fill('Updated synthetic report');
  await form.locator('button').click();
  const newer = page.locator('article.document-entry').filter({ hasText: docNames[1] });
  await expect(newer).toBeVisible();
  const newerHref = await newer
    .getByRole('link', { name: 'Download', exact: true })
    .getAttribute('href');
  await expect(newer.locator('a[href="' + oldHref + '"]')).toHaveCount(1);
  for (const [url, name] of [
    [oldHref, docNames[0]],
    [newerHref, docNames[1]],
  ]) {
    const r = await page.request.get(new URL(url!, page.url()).href);
    expect(r.ok()).toBe(true);
    expect(await r.text()).toBe(name);
  }
});
