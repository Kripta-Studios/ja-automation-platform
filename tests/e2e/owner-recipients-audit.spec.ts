import { expect, test } from '@playwright/test';
import { e2eLifecycleFixturesFor, portal, signIn } from './auth.js';
import { seedInvoiceProject } from './support/invoice-browser-project.js';
test('Owner freezes To and CC in quick billing and preserves explicitly empty recipients at issue', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  test.setTimeout(80000);
  const { db, repo, rule, owner, project, day, travelDay } = seedInvoiceProject(info, 'BCC');
  try {
    const clientId = e2eLifecycleFixturesFor(info.project.name).client.id;
    expect(
      db.sqlite.prepare('select billing_email from client where id=?').get(clientId).billing_email,
    ).toBeTruthy();
    const to = 'primary.recipient@example.test',
      cc = 'copies@example.test';
    for (const [name, email] of [
      ['Recipient Alpha', to],
      ['Recipient Beta', cc],
    ])
      repo.createClientContact(owner, {
        clientId,
        name,
        email,
        isBillingContact: true,
      });
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, 'owner');
    await page.goto(
      portal(
        '/billing?newInvoice=1&project=' +
          project.id +
          '&periodStart=' +
          day +
          '&periodEnd=' +
          travelDay +
          '&billingRuleId=' +
          rule.id +
          '&lang=en',
      ),
    );
    const trigger = page.locator('[data-quick-invoice-bill-to-change]');
    await trigger.click();
    const toBox = page.locator('[data-quick-invoice-recipient="' + to + '"]');
    const ccBox = page.locator('[data-quick-invoice-cc="' + cc + '"]');
    const none = page.locator('[data-quick-invoice-recipients-none]');
    await none.check();
    await toBox.check();
    await ccBox.check();
    await page.locator('[data-quick-invoice-create]').click();
    await expect(page).toHaveURL(/billing\/invoices\/[^/?]+/);
    const invoiceId = new URL(page.url()).pathname.split('/').at(-1)!;
    const readSaved = () =>
      JSON.parse(
        String(
          db.sqlite.prepare('select snapshot_json from invoice where id=?').get(invoiceId)
            .snapshot_json,
        ),
      ).recipients;
    expect(readSaved()).toEqual({ to: [to], cc: [cc] });
    await page.reload();
    await trigger.click();
    await expect(toBox).toBeChecked();
    await expect(ccBox).toBeChecked();
    await none.check();
    await page.locator('[data-invoice-bill-to-save]').click();
    await expect.poll(readSaved).toEqual({ to: [], cc: [] });
    await page.reload();
    await trigger.click();
    await expect(none).toBeChecked();
    await expect(toBox).not.toBeChecked();
    await expect(ccBox).not.toBeChecked();
    await page.locator('[data-invoice-issue-open]').click();
    await page.locator('[data-invoice-issue-confirm]').click();
    await expect(page.locator('[data-invoice-status]')).toHaveAttribute(
      'data-invoice-status',
      'issued',
    );
    const load = page.waitForResponse(
      (r) =>
        r.url().includes('/api/invoices/' + invoiceId + '/send') && r.request().method() === 'GET',
    );
    await page.locator('[data-invoice-send-panel] summary').click();
    const response = await load;
    expect(response.ok()).toBe(true);
    const send = page.locator('[data-invoice-send-review]');
    await expect(send).toBeVisible();
    await expect(send.locator('[data-invoice-send-chip]')).toHaveCount(0);
    expect(
      db.sqlite
        .prepare(
          "select count(*) n from outbox_event where topic='invoice.email.requested' and aggregate_id=?",
        )
        .get(invoiceId).n,
    ).toBe(0);
    console.log('Confirmed empty frozen recipient list after issue', invoiceId);
    await page.locator('[data-invoice-cancel-replace]').click();
    await page.locator('[data-invoice-cancel-reason]').fill('Synthetic replacement rehearsal');
    await page.locator('[data-invoice-cancel-confirm]').click();
    await expect.poll(() => new URL(page.url()).searchParams.get('replaces')).toBe(invoiceId);
    await trigger.click();
    await expect(none).toBeChecked();
    await page.goto(portal('/billing/invoices/' + invoiceId + '?lang=en'));
    await page.locator('[data-invoice-create-replacement]').click();
    await expect.poll(() => new URL(page.url()).searchParams.get('replaces')).toBe(invoiceId);
    await trigger.click();
    await expect(none).toBeChecked();
  } finally {
    db.sqlite.close();
  }
});
