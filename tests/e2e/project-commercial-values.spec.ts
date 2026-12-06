import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';
import { readE2EFixturePointer } from './environment.js';

test('project commercial figures open their governing fields and dated sources', async ({
  page,
}, info) => {
  test.skip(!['desktop', 'phone-390'].includes(info.project.name));
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  const db = new DatabaseSync(readE2EFixturePointer().databasePath, { readOnly: true });
  const project = db.prepare("SELECT id FROM project WHERE name LIKE 'Body Shop Line 4%'").get()!;
  const fixed = db
    .prepare("SELECT id FROM project WHERE name LIKE 'High-Speed Palletizer%'")
    .get()!;
  const invoice = db
    .prepare(
      "SELECT i.id FROM invoice i WHERE i.state='draft' AND EXISTS(SELECT 1 FROM invoice_line l WHERE l.invoice_id=i.id) ORDER BY i.created_at LIMIT 1",
    )
    .get()!;
  db.close();
  const projectPath = '/projects/' + project.id;
  await signIn(page, 'owner');
  await page.goto(portal(projectPath + '?tab=overview&lang=en'));
  await page.goto(portal(projectPath + '?tab=settings&group=schedule&lang=en'));
  const day = page.locator('[data-project-weekday]').first();
  await day.locator('summary').click();
  await expect(day.locator('p').first()).toContainText('The project schedule sets');
  await page.goto(portal(projectPath + '?tab=overview&lang=en'));
  const attention = page.locator('[data-attention-value]').first();
  const destination = await attention.getAttribute('href');
  await attention.click();
  await expect(page).toHaveURL(new URL(destination!, portal()).href);
  await page.goto(portal(projectPath + '?tab=settings&group=commercial&lang=en'));
  await page.locator('[data-commercial-fact="expectedHoursPerDay"]').click();
  await expect(page.locator('#assistant-project-edit [name="expectedHoursPerDay"]')).toBeFocused();
  await page
    .locator('#assistant-project-edit')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await page.locator('[data-commercial-fact="clientDailyMinimumHours"]').click();
  await expect(page.locator('#project-client-minimum-hours')).toBeFocused();
  await page
    .locator('#assistant-project-edit')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await page.goto(portal(projectPath + '?tab=settings&group=billing&lang=en'));
  const cap = page.locator('[data-commercial-cap]');
  if (!(await cap.count()))
    await page.getByRole('button', { name: 'Review billing setup', exact: true }).click();
  await cap.click();
  await expect(page.locator('[data-budget-field="poCapMinor"]')).toBeFocused();
  await page
    .locator('#assistant-project-edit')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await page.goto(portal(projectPath + '?tab=team&lang=en'));
  const teamRate = page.locator('[data-team-customer-rate]').first();
  const worker = await teamRate.getAttribute('data-team-customer-rate');
  await teamRate.click();
  const rateField = page.locator('[id="person-terms-' + worker + '-customerHourlyRate"]');
  await expect(rateField).toBeVisible();
  await page.locator('[data-current-customer-rate="' + worker + '"]').click();
  await expect(rateField).toBeFocused();
  await page.goto(
    portal(projectPath + '/calculation?periodStart=2026-08-01&periodEnd=2026-08-31&lang=en'),
  );
  const first = page.locator('details[id^="person-"]').first();
  if (!(await first.evaluate((node) => (node as HTMLDetailsElement).open)))
    await first.locator('summary').first().click();
  for (const kind of ['expense', 'time']) {
    await first
      .locator('[data-person-source-amount="' + kind + '"]')
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp('person=.*#person-.*-' + kind + '$'));
    await expect(page.locator('[id$="-' + kind + '"]').last()).toBeVisible();
  }
  await page.goto(
    portal(
      '/projects/' + fixed.id + '/calculation?periodStart=2026-08-01&periodEnd=2026-08-31&lang=en',
    ),
  );
  const difference = page.locator('[data-commercial-model-difference]');
  await difference.locator('summary').click();
  await expect(difference.locator('p').last()).toContainText(' = ');
  await page.goto(portal('/billing/invoices/' + invoice.id + '?lang=en'));
  const breakdown = page.locator('#invoice-calculation');
  if (!(await breakdown.evaluate((node) => (node as HTMLDetailsElement).open)))
    await breakdown.locator('summary').first().click();
  for (const key of ['subtotal', 'tax', 'total']) {
    const saved = page.locator('[data-saved-invoice-amount="' + key + '"]');
    await saved.locator('summary').click();
    await expect(saved.locator('li,dt').first()).toBeVisible();
  }
  const line = page.locator('[data-invoice-calculation-line]').first();
  const price = line.locator('[data-line-price-drilldown="unitPriceMinor"]');
  if (await price.count()) {
    await price.click();
    await expect(page.locator('[name="rate"]:visible')).toBeVisible();
  } else {
    const savedPrice = line.locator('details').first();
    await savedPrice.locator('summary').click();
    await expect(savedPrice.locator('p')).toContainText('Subtotal', { ignoreCase: true });
  }
});
