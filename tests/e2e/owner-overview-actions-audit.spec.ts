import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { createDatabase, PortalRepository } from '@ja/database';
import { signIn, portal, e2eCredentials, e2eLifecycleFixturesFor } from './auth.js';
import { readE2EFixturePointer } from './environment.js';
import { liveSessionPrincipal } from './support/live-session.js';

test('Owner selects approvals in the general expense overview', async ({
  page,
}, testInfo) => {
  await signIn(page, 'owner');
  const db = createDatabase(readE2EFixturePointer().databasePath);
  const vendor = `Owner CRUD ${randomUUID()}`;
  let id: string;
  const projectId = e2eLifecycleFixturesFor(testInfo.project.name).project.id;
  try {
    const repo = new PortalRepository(db.sqlite);
    const ownerId = String(
      db.sqlite.prepare('SELECT id FROM user WHERE email=?').get(e2eCredentials.owner.email)!.id,
    );
    const owner = liveSessionPrincipal(db.sqlite, repo, ownerId);
    const projectId = e2eLifecycleFixturesFor(testInfo.project.name).project.id;
    const worker = db.sqlite
      .prepare('SELECT id FROM user WHERE email=?')
      .get(e2eCredentials.worker.email)!;
    repo.assignWorker(owner, { projectId, workerId: String(worker.id), startsOn: '2026-01-01' });
    const workerPrincipal = liveSessionPrincipal(db.sqlite, repo, String(worker.id));
    const entry = repo.createExpense(workerPrincipal, {
      projectId,
      spentOn: '2026-08-10',
      category: 'hotel',
      currency: 'EUR',
      amountMinor: 12000n,
      vendor,
      description: 'Owner browser regression',
      whoPaid: 'worker',
      receiptRequired: false,
    });
    id = entry.id;
    repo.submitExpense(workerPrincipal, id, 1);
    repo.operationalApproveExpense(owner, id, 'approved');
  } finally {
    db.sqlite.close();
  }

  await page.goto(portal('/expenses?view=overview&period=custom&from=2026-08-01&to=2026-08-31&group=project&project='+projectId+'&lang=en'));
  await page.locator('[data-expense-overview-group] > a').first().click();
  const item=page.locator('.ov-items li').filter({hasText:vendor});
  await item.locator('input[type=checkbox]').check();
  const bar=page.locator('[data-expense-bulk-bar]');await expect(bar).toBeVisible();
  await bar.locator('[data-expense-bulk-op=edit]').click();await expect(bar.locator('input[value=category]')).toBeChecked();
  await bar.locator('[data-expense-bulk-op=delete]').click();await expect(bar.locator('input[required]')).toBeVisible();
});
