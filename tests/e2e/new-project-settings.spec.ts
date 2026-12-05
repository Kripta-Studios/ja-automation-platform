import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createDatabase, PortalRepository, V3Repository } from '@ja/database';
import { portal, signIn, e2eCredentials, e2eLifecycleFixturesFor } from './auth.js';
import { readE2EFixturePointer } from './environment.js';
import { liveSessionPrincipal } from './support/live-session.js';

test('Owner copies commercial settings when creating a second project for the client', async ({
  page,
}, info) => {
  const db = createDatabase(readE2EFixturePointer().databasePath);
  const repo = new PortalRepository(db.sqlite),
    v3 = new V3Repository(db.sqlite);
  const ownerId = String(
    db.sqlite.prepare('select id from user where email=?').get(e2eCredentials.owner.email)!.id,
  );
  const owner = liveSessionPrincipal(db.sqlite, repo, ownerId);
  const client = e2eLifecycleFixturesFor(info.project.name).client.id;
  const foreign = String(
    db.sqlite.prepare("select id from client where id<>? and status='active' limit 1").get(client)!
      .id,
  );
  const source = (clientId: string, code: string) =>
    repo.createProject(owner, {
      clientId,
      name: 'Source ' + randomUUID(),
      costCenterCode: code,
      currency: 'EUR',
      timezone: 'UTC',
      billingModel: 'tm',
      startDate: '2026-01-01',
    });
  const selected = source(client, 'COPY-SRC-' + randomUUID().slice(0, 6));
  const other = source(foreign, 'COPY-OTHER-' + randomUUID().slice(0, 6));
  v3.createClientLaborRate(owner, {
    projectId: selected.id,
    currency: 'EUR',
    hourlyRateMinor: 6700n,
    effectiveFrom: '2026-01-01',
  });
  const target = 'Copied rules ' + randomUUID();
  try {
    await signIn(page, 'owner');
    await page.goto(portal('/projects?action=new-project&lang=en'));
    const form = page.locator('form[action="?/createProject"]');
    await form.locator('[name=clientId]').selectOption(client);
    await form.getByLabel('Copy settings from another project of this client').check();
    const picker = form.locator('select[name=copySettingsFrom]');
    await expect(picker).toHaveValue(selected.id);
    await expect(picker.locator('option[value="' + other.id + '"]')).toHaveCount(0);
    await expect(form.locator('[name=currency]')).toHaveValue('EUR');
    await form.locator('[name=name]').fill(target);
    await form.locator('[name=startDate]').fill('2026-12-01');
    await form.locator('button[type=submit]').last().click();
    await expect
      .poll(() => db.sqlite.prepare('select id from project where name=?').get(target)?.id)
      .toBeTruthy();
    const id = String(db.sqlite.prepare('select id from project where name=?').get(target)!.id);
    expect(
      db.sqlite
        .prepare('select hourly_rate_minor from client_labor_rate where project_id=?')
        .get(id)?.hourly_rate_minor,
    ).toBe(6700);
    expect(
      db.sqlite.prepare('select count(*) n from project_member where project_id=?').get(id)?.n,
    ).toBe(0);
  } finally {
    db.sqlite.close();
  }
});
