import { test, expect } from '@playwright/test';
import { createDatabase } from '@ja/database';
import { portal, signIn } from './auth.js';
import { readE2EFixturePointer } from './environment.js';

test('owner can open signed cash contributions and the operands of project forecast and profit', async ({
  page,
}) => {
  const db = createDatabase(readE2EFixturePointer().databasePath);
  let project: string;
  try {
    project = String(
      db.sqlite
        .prepare(
          "SELECT project_id FROM period_report WHERE audience='customer' ORDER BY id LIMIT 1",
        )
        .get()?.project_id,
    );
  } finally {
    db.sqlite.close();
  }
  await signIn(page, 'owner');
  await page.goto(portal('/finance/cash?lang=en'));
  const detail = page
    .locator('details[data-cash-amount]')
    .filter({ has: page.locator('li a') })
    .first();
  await detail.locator('summary').click();
  const links = detail.locator('li a');
  await expect(links.first()).toBeVisible();
  expect(
    await links.evaluateAll((rows) =>
      rows.reduce((s, a) => s + BigInt(a.getAttribute('data-source-minor')!), 0n).toString(),
    ),
  ).toBe(await detail.getAttribute('data-total-minor'));
  const target = await links.first().getAttribute('href');
  await links.first().click();
  await expect(page).toHaveURL(new URL(target!, portal()).href);
  await page.goto(portal('/finance?view=economic&project=' + project + '&lang=en'));
  await page.locator('.finance-overview__projection-details > summary').click();
  for (const [metric, text] of [
    ['etc-direct-cost', 'Remaining labor cost'],
    ['eac-direct-cost', 'Direct cost to date'],
    ['expected-final-margin', 'Expected revenue at completion'],
    ['contribution', 'Revenue candidate minus'],
    ['unapproved-wip', 'Pending labor value'],
  ]) {
    const figure = page.locator('[data-forecast-amount="' + metric + '"]');
    await figure.locator('summary').click();
    await expect(figure).toContainText(text!);
    expect(await figure.locator('li').count()).toBeGreaterThan(1);
  }

  const projectRow = page.locator('[data-finance-project-row="' + project + '"]');
  const profit = projectRow.locator('a[href*="measure=profit"]');
  const shown = await profit.innerText();
  await profit.click();
  const projectFact = page.locator('[data-portfolio-measure="profit"]');
  await expect(projectFact).toContainText(shown);
  await expect(projectFact).toContainText('Direct cost');
});
