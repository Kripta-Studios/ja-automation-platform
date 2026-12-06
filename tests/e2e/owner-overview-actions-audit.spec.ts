import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { createDatabase, PortalRepository, V3Repository } from '@ja/database';
import { signIn, portal, e2eCredentials, e2eLifecycleFixturesFor } from './auth.js';
import { readE2EFixturePointer } from './environment.js';
import { liveSessionPrincipal } from './support/live-session.js';

test('Owner bulk classifies approved records in the general expense overview', async ({
  page,
}, testInfo) => {
  await signIn(page, 'owner');
  const db = createDatabase(readE2EFixturePointer().databasePath);
  let workerName = '';
  const vendor = `Owner CRUD ${randomUUID()}`;
  const projectId = e2eLifecycleFixturesFor(testInfo.project.name).project.id;
  try {
    const repo = new PortalRepository(db.sqlite);
    const ownerId = String(
      db.sqlite.prepare('SELECT id FROM user WHERE email=?').get(e2eCredentials.owner.email)!.id,
    );
    const owner = liveSessionPrincipal(db.sqlite, repo, ownerId);
    const issuer = db.sqlite
      .prepare(
        "SELECT revision_id FROM legal_entity_revision WHERE base_currency='USD' AND effective_from<='2026-08-01' AND effective_to IS NULL ORDER BY effective_from DESC LIMIT 1",
      )
      .get();
    if (!issuer) throw new Error('The synthetic expense fixture requires a USD issuer');
    new V3Repository(db.sqlite).assignCanonicalLegalEntityToProject(owner, {
      projectId,
      legalEntityRevisionId: String(issuer.revision_id),
      effectiveFrom: '2026-08-01',
      reason: 'Enable classification for the synthetic expense project',
      idempotencyKey: 'expense-browser-issuer-' + projectId,
    });
    const worker = db.sqlite
      .prepare('SELECT id,name FROM user WHERE email=?')
      .get(e2eCredentials.worker.email)!;
    workerName = String(worker.name);
    repo.assignWorker(owner, {
      projectId,
      workerId: String(worker.id),
      startsOn: '2026-01-01',
    });
    const workerPrincipal = liveSessionPrincipal(db.sqlite, repo, String(worker.id));
    for (const spentOn of ['2026-08-10', '2026-08-11']) {
      const entry = repo.createExpense(workerPrincipal, {
        projectId,
        spentOn,
        category: 'hotel',
        currency: 'USD',
        amountMinor: 12000n,
        vendor,
        description: 'Owner browser regression',
        whoPaid: 'worker',
        receiptRequired: false,
      });
      const id = entry.id;
      repo.submitExpense(workerPrincipal, id, 1);
      repo.operationalApproveExpense(owner, id, 'approved');
    }
  } finally {
    db.sqlite.close();
  }

  await page.goto(
    portal(
      '/expenses?view=overview&period=custom&from=2026-08-01&to=2026-08-31&group=project&project=' +
        projectId +
        '&lang=en',
    ),
  );
  await page.locator('[data-expense-overview-group] > a').first().click();
  const checkboxes = page.locator('.ov-items li').filter({ hasText: vendor }).getByRole('checkbox');
  await expect(checkboxes).toHaveCount(2);
  for (const checkbox of await checkboxes.all()) await checkbox.check();
  const bar = page.locator('[data-expense-bulk-bar]');
  await expect(bar).toBeVisible();
  await bar.locator('[data-expense-bulk-op=edit]').click();
  await expect(bar.locator('input[value=category]')).toBeChecked();
  await bar.locator('[data-expense-bulk-op=delete]').click();
  await expect(bar.locator('[data-expense-bulk-apply]')).toBeEnabled();
  await bar.locator('[data-expense-bulk-op=classify]').click();
  const chargeHelp = bar.getByRole('button', { name: 'Explain charging the client' });
  await chargeHelp.focus();
  await chargeHelp.press('Enter');
  await expect(chargeHelp).toHaveAttribute('aria-expanded', 'true');
  await expect(chargeHelp).toHaveAccessibleDescription(/bill this expense to the customer/);
  await chargeHelp.press('Escape');
  await expect(chargeHelp).toHaveAttribute('aria-expanded', 'false');
  await expect(chargeHelp).toBeFocused();
  const apply = bar.locator('[data-expense-bulk-apply]');
  await expect(apply).toBeDisabled();
  await bar.getByLabel('Charge the client').selectOption('yes');
  await expect(bar.locator('[data-expense-bulk-refund]')).toHaveAccessibleName('Reimburse ' + workerName);
  await expect(bar.locator('[data-expense-bulk-refund]')).toHaveValue('');
  await bar.locator('[data-expense-bulk-refund]').selectOption('no');
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/expenses/owner-controls/batch') &&
      response.request().method() === 'POST',
  );
  await apply.click();
  const response = await saved;
  expect(response.ok(), await response.text()).toBe(true);
  const verification = createDatabase(readE2EFixturePointer().databasePath);
  try {
    expect(
      verification.sqlite
        .prepare('SELECT billing_treatment,reimbursement_override FROM expense WHERE vendor=?')
        .all(vendor),
    ).toEqual(
      Array(2).fill({ billing_treatment: 'reimbursable_at_cost', reimbursement_override: 0 }),
    );
  } finally {
    verification.sqlite.close();
  }
});
