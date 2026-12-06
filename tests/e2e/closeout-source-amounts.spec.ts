import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createDatabase, PortalRepository } from '@ja/database';
import { e2eCredentials, e2eLifecycleFixturesFor, portal, signIn } from './auth.js';
import { e2eDatabasePath } from './environment.js';
import { liveSessionPrincipal } from './support/live-session.js';

test('closeout opens its invoice, receipt and payment history; queue amounts lead to their own records', async ({
  page,
}) => {
  test.setTimeout(600_000);
  const db = createDatabase(e2eDatabasePath);
  const repo = new PortalRepository(db.sqlite);
  const ownerId = db.sqlite
    .prepare('SELECT id FROM user WHERE email=?')
    .get(e2eCredentials.owner.email)!.id;
  const owner = liveSessionPrincipal(db.sqlite, repo, String(ownerId));
  const invoice = db.sqlite
    .prepare(
      "SELECT i.id,i.currency,i.issued_at,i.project_id FROM invoice i WHERE i.issued_at IS NOT NULL AND i.voided_at IS NULL AND EXISTS (SELECT 1 FROM expense e WHERE e.project_id=i.project_id AND e.approval_state='approved') ORDER BY i.created_at LIMIT 1",
    )
    .get()!;
  const projectId = String(invoice.project_id);
  const reference = 'Closeout check ' + randomUUID();
  let active;
  try {
    repo.recordPayment(owner, {
      invoiceId: String(invoice.id),
      currency: invoice.currency as 'USD',
      amountMinor: 123n,
      receivedAt: String(invoice.issued_at),
      reference,
      idempotencyKey: randomUUID(),
    });
    active = Boolean(
      db.sqlite
        .prepare(
          'SELECT current_draft_revision_id draft FROM project_closeout_series WHERE project_id=?',
        )
        .get(projectId)?.draft,
    );
    if (!active) repo.prepareProjectCloseout(owner, { projectId });
  } finally {
    db.sqlite.close();
  }
  await signIn(page, 'owner');
  const closeout = portal('/projects/' + projectId + '/closeout?lang=en');
  await page.goto(closeout);
  if (active)
    await page
      .getByRole('button', { name: 'Refresh draft from current sources', exact: true })
      .click();
  for (const kind of ['invoice', 'expense', 'payment']) {
    const link =
      kind === 'payment'
        ? page
            .getByRole('listitem')
            .filter({ hasText: reference })
            .locator('[data-closeout-payment]')
        : page.locator('[data-closeout-' + kind + ']').first();
    await expect(link).toBeVisible();
    const href = await link.getAttribute('href');
    expect(href).toBeTruthy();
    await expect(link).not.toContainText('minor units');
    const target = new URL(href!, page.url());
    await link.click();
    await expect(page).toHaveURL(
      (url) => url.pathname === target.pathname && url.hash === target.hash,
    );
    if (kind === 'payment') {
      await expect(page.locator('#invoice-payment-history')).toHaveAttribute('open', '');
      await expect(page.locator('#invoice-payment-history')).toContainText('1.23');
    } else await expect(page.locator('main h1').first()).toBeVisible();
    await page.goto(closeout);
  }
  await page.goto(
    portal(
      '/finance/activity?metric=collected&currency=' + invoice.currency + '&period=all&lang=en',
    ),
  );
  await page.locator('[data-money-activity-total] a').click();
  await expect(page).toHaveURL((url) => url.hash === '#activity-contributions');
  await expect(page.locator('#activity-contributions')).toContainText(reference);
  await page.goto(portal('/finance/ready?lang=en'));
  await page.locator('[data-ready-currency-total]').first().click();
  await expect(page).toHaveURL((url) => url.hash.startsWith('#ready-currency-'));
  const readyGroup = page
    .locator('[data-ready-project]')
    .filter({ has: page.locator('[data-ready-rate][href*="/time/"]') })
    .first();
  await expect(page.locator('[data-ready-interactive]')).toHaveAttribute(
    'data-ready-interactive',
    'true',
  );
  await readyGroup.locator('header .ready-amount').click();
  await expect(readyGroup.locator('details').first()).toHaveAttribute('open', '');
  const rateLink = readyGroup.locator('[data-ready-rate][href*="/time/"]').first();
  const rateId = await rateLink.getAttribute('data-ready-rate');
  await rateLink.click();
  await expect(page).toHaveURL((url) => url.pathname.endsWith('/time/' + rateId));
  const editor = page
    .locator('details')
    .filter({ has: page.locator('[data-owner-time-edit]') })
    .last();
  if ((await editor.getAttribute('open')) === null) await editor.locator('summary').first().click();
  const duration = page.locator('[data-owner-time-edit-total]');
  await duration.locator('summary').click();
  await expect(duration.locator('p')).toBeVisible();
});

test('approval group amounts open the pending tabs and an individual time entry', async ({
  page,
}, info) => {
  const db = createDatabase(e2eDatabasePath);
  const repo = new PortalRepository(db.sqlite);
  const principal = (key: 'owner' | 'worker') =>
    liveSessionPrincipal(
      db.sqlite,
      repo,
      String(
        db.sqlite.prepare('SELECT id FROM user WHERE email=?').get(e2eCredentials[key].email)!.id,
      ),
    );
  const owner = principal('owner');
  const person = principal('worker');
  const day = '2026-07-14';
  const uid = randomUUID();
  const project = repo.createProject(owner, {
    clientId: e2eLifecycleFixturesFor(info.project.name).client.id,
    name: 'Approval source ' + uid,
    costCenterCode: 'GAP-' + uid.slice(0, 8),
    currency: 'EUR',
    timezone: 'UTC',
    billingModel: 'tm',
    startDate: '2026-01-01',
  });
  let entryId;
  try {
    if (
      db.sqlite.prepare('SELECT status FROM project WHERE id=?').get(project.id)?.status !==
      'active'
    )
      repo.transitionProject(owner, {
        projectId: project.id,
        status: 'active',
        reason: 'Activate synthetic project',
      });
    repo.assignWorker(owner, {
      projectId: project.id,
      workerId: person.userId,
      startsOn: '2026-01-01',
    });
    const row = repo.createTimeEntry(person, {
      projectId: project.id,
      workDate: day,
      category: 'travel',
      minutes: 37,
      summary: 'Approval source',
    });
    repo.submitTime(person, row.id, row.version);
    entryId = row.id;
    const expense = repo.createExpense(person, {
      projectId: project.id,
      spentOn: day,
      category: 'meals',
      vendor: 'Receipt source',
      description: 'Reconciliation receipt',
      currency: 'EUR',
      amountMinor: 1099n,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    repo.submitExpense(person, expense.id, expense.version);
  } finally {
    db.sqlite.close();
  }
  await signIn(page, 'owner');
  await page.goto(portal('/approvals?lang=en&project=' + project.id));

  await page.locator('[data-approval-expense-total]').click();
  await expect(page).toHaveURL((url) => url.searchParams.get('tab') === 'expenses');
  await page.locator('[data-approval-time-total]').click();
  await expect(page).toHaveURL((url) => url.searchParams.get('tab') === 'time');
  const group = page.locator('[data-approval-group]').first();
  const toggle = group.locator('button[aria-expanded]').first();
  await expect(async () => {
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 });
  }).toPass({ timeout: 15000 });
  const hours = group.locator('[data-approval-time-amount]').first();
  const id = await hours.getAttribute('data-approval-time-amount');
  expect(id).toBe(entryId);
  await hours.click();
  await expect(page).toHaveURL((url) => url.pathname.endsWith('/time/' + id));
});

test('aging totals and audit amounts lead to their contributing records', async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, 'owner');
  await page.goto(portal('/finance?view=overview&lang=en'));
  const draft = page.locator('[data-project-draft-amount]').first();
  const draftProject = await draft.getAttribute('data-project-draft-amount');
  await draft.click();
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get('project') === draftProject &&
      url.searchParams.get('stage') === 'drafts',
  );
  await page.goto(portal('/ledger?lang=en&currency=USD'));
  const aging = page.locator('[data-aging-currency="USD"]');
  const scope = page.locator('details').filter({ has: aging }).last();
  if ((await scope.getAttribute('open')) === null) await scope.locator('summary').first().click();
  for (const key of ['netOutstanding', 'outstanding', 'credits', 'overdue']) {
    if ((await scope.getAttribute('open')) === null) await scope.locator('summary').first().click();
    const button = aging.locator('[data-aging-metric="' + key + '"]');
    await expect(async () => {
      if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 });
    }).toPass({ timeout: 15000 });
    const list = aging.locator('#aging-sources-USD');
    await expect(list).toBeVisible();
    if (key === 'netOutstanding') {
      const first = list.getByRole('link').first();
      const target = new URL((await first.getAttribute('href'))!, page.url());
      await first.click();
      await expect(page).toHaveURL(
        (url) => url.pathname === target.pathname && url.hash === target.hash,
      );
      await page.goBack();
    }
  }
  const db = createDatabase(e2eDatabasePath);
  let entity: string;
  try {
    const row = db.sqlite
      .prepare(
        "SELECT entity_id FROM audit_event WHERE entity_id IS NOT NULL AND details_json LIKE '%amountMinor%' AND details_json LIKE '%currency%' ORDER BY occurred_at DESC LIMIT 1",
      )
      .get();
    expect(row).toBeTruthy();
    entity = String(row!.entity_id);
  } finally {
    db.sqlite.close();
  }
  await page.goto(portal('/audit?lang=en&view=all&range=all&find=' + encodeURIComponent(entity)));
  const event = page
    .locator('details.audit-event')
    .filter({ has: page.locator('[data-audit-money-history]') })
    .first();
  await event.locator('summary').first().click();
  await event.locator('[data-audit-money-history]').first().click();
  await expect(page).toHaveURL((url) => url.searchParams.get('find') === entity);
  await expect(page.locator('details.audit-event').first()).toBeVisible();
});
test('customer gross balance opens the scoped source list and invoice', async ({ page }) => {
  await signIn(page, 'owner');
  await page.goto(portal('/ledger?lang=en&currency=USD'));
  const gross = page
    .locator('[data-collections-workbench] a[href*="metric=outstanding"]:visible')
    .first();
  const target = new URL((await gross.getAttribute('href'))!, page.url());
  await gross.click();
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get('client') === target.searchParams.get('client') &&
      url.hash === '#aging-sources-USD',
  );
  const source = page.locator('#aging-sources-USD').getByRole('link').first();
  await expect(source).toBeVisible();
  const invoice = new URL((await source.getAttribute('href'))!, page.url());
  await source.click();
  await expect(page).toHaveURL(
    (url) => url.pathname === invoice.pathname && url.hash === '#invoice-balance',
  );
});
