import { createDatabase } from '@ja/database';
import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';
import { e2eDatabasePath } from './environment.js';

test('owner chooses separately whether each invitation is emailed', async ({ page }, testInfo) => {
  await signIn(page, 'owner');
  const { sqlite } = createDatabase(e2eDatabasePath);
  try {
    for (const choice of ['no', 'yes']) {
      await page.goto(portal('/projects?view=team'));
      // Team "Add person" opens the local-account form; the invitation is the alternative.
      await page.getByRole('button', { name: 'Add person', exact: true }).click();
      await page
        .getByRole('button', { name: 'Send an invitation link instead', exact: true })
        .click();
      const form = page.locator('form[action="?view=team&/createInvitation"]');
      const email = `consent-${choice}-${testInfo.project.name}@example.test`;
      await form.locator('input[name="email"]').fill(email);
      const select = form.locator('select[name="emailChoice"]');
      await expect(select).toBeVisible();
      await expect(select).toHaveValue('');
      await select.selectOption(choice);
      await form.getByRole('button', { name: 'Create invitation', exact: true }).click();
      if (choice === 'yes') {
        // The exact email is shown first; it is sent only from "Send email".
        const dialog = page.locator('[data-email-confirm-dialog]');
        await expect(dialog).toBeVisible();
        await expect(dialog.locator('[data-email-to]')).toHaveText(email);
        await expect(dialog.locator('[data-email-subject]')).toHaveText(
          'J&A Automation invitation',
        );
        await expect(dialog.locator('[data-email-body]')).toContainText(
          '[single-use activation link]',
        );
        expect(
          sqlite.prepare('SELECT id FROM invitation WHERE email=?').get(email),
        ).toBeUndefined();
        await dialog.getByRole('button', { name: 'Send email', exact: true }).click();
      }
      await expect(page.locator('[data-invitation-result] a')).toHaveAttribute(
        'href',
        /\/app\/invite\//,
      );
      const invitation = sqlite.prepare('SELECT id FROM invitation WHERE email=?').get(email);
      expect(invitation).toBeTruthy();
      const outbox = sqlite
        .prepare('SELECT payload_json FROM outbox_event WHERE aggregate_id=?')
        .get(String(invitation!.id));
      if (choice === 'no') expect(outbox).toBeUndefined();
      else
        expect(JSON.parse(String(outbox!.payload_json))).toMatchObject({
          emailConfirmed: true,
          emailFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
          email,
        });
    }
    await page.screenshot({ path: testInfo.outputPath('invitation-email-choice.png') });
  } finally {
    sqlite.close();
  }
});
