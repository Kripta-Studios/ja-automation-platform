import { createDatabase, V3Repository } from '@ja/database';
import { runArtifactJobs } from '@ja/reporting';
import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';
import { e2eDatabasePath, e2eDocumentRoot } from './environment.js';

test('Finance queues a PDF email only after the confirmation dialog, without marking it sent', async ({
  page,
}, testInfo) => {
  await signIn(page, 'finance');
  const { sqlite } = createDatabase(e2eDatabasePath);
  try {
    runArtifactJobs({
      documentRoot: e2eDocumentRoot,
      repository: { createInvoiceDraftFromJob: () => undefined },
      v3: new V3Repository(sqlite),
    });
    // QA-WARN-* invoices are owner-billing-management fixtures whose "ready" PDF is a stub.
    const invoice = sqlite
      .prepare(
        "SELECT id,state,sent_at FROM invoice WHERE state IN ('issued','sent','partially_paid','paid','overdue') AND pdf_status='ready' AND COALESCE(invoice_number,'') NOT LIKE 'QA-WARN-%' ORDER BY created_at DESC LIMIT 1",
      )
      .get() as { id: string; state: string; sent_at: string | null };
    expect(invoice).toBeTruthy();
    const openInvoice = async () => {
      await page.goto(portal('/billing'));
      const card = page.locator(`[data-row="${invoice.id}"]`);
      // Phone cards: the "Open invoice" link goes to the invoice page; tapping the card body
      // opens the same management sheet as the desktop row's "Manage" button.
      if (await card.isVisible()) await card.locator('[data-label="Invoice"]').click();
      else
        await page
          .locator(`tr[data-invoice-row="${invoice.id}"]`)
          .getByRole('button', { name: 'Manage', exact: true })
          .click();
    };
    await openInvoice();
    const row = page.locator(`article[data-invoice-row="${invoice.id}"]`);
    await expect(row).toBeVisible();
    await row.locator('summary').filter({ hasText: 'Send by email' }).click();
    // R2 send form: To / CC chips (prefilled from the client's contacts), "Send" only loads
    // the exact email into EmailConfirmDialog; its "Send email" queues one email per address.
    const form = row.locator('form[data-invoice-send-review]');
    const recipient = `finance-${testInfo.project.name}@example.test`;
    const queuedCount = () =>
      sqlite
        .prepare(
          "SELECT count(*) n FROM outbox_event WHERE topic='invoice.email.requested' AND aggregate_id=? AND json_extract(payload_json,'$.recipient')=?",
        )
        .get(invoice.id, recipient);
    const queuedTotal = () =>
      sqlite
        .prepare(
          "SELECT count(*) n FROM outbox_event WHERE topic='invoice.email.requested' AND aggregate_id=?",
        )
        .get(invoice.id) as { n: number };
    await expect(form).toBeVisible();
    // Only this test's address: remove the prefilled chips from both lists.
    const chips = form.locator('[data-invoice-send-chip] button');
    while ((await chips.count()) > 0) await chips.first().click();
    const toInput = form.locator('[data-invoice-send-input="to"]');
    await toInput.fill(recipient);
    await toInput.press('Enter');
    await expect(form.locator('[data-invoice-send-chip="to"]')).toHaveCount(1);
    await expect(form.locator('[data-invoice-send-chip="to"]')).toContainText(recipient);
    const sendButton = form.locator('button[data-invoice-send]');
    await expect(sendButton).toHaveText('Send');
    const box = await sendButton.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(40);
    const before = queuedTotal();
    // The dialog shows recipients, subject, text and the PDF name; Cancel sends nothing.
    const preview = () => page.waitForResponse((r) => r.url().includes('/email-preview'));
    let previewed = preview();
    await sendButton.click();
    expect((await previewed).status()).toBe(200);
    const dialog = page.locator('[data-email-confirm-dialog]');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('[data-email-to]')).toHaveText(recipient);
    await expect(dialog.locator('[data-email-cc]')).toHaveText('None');
    await expect(dialog.locator('[data-email-subject]')).toContainText('J&A Automation invoice');
    await expect(dialog.locator('[data-email-body]')).toContainText('invoice attached');
    await expect(dialog.locator('[data-email-attachments]')).toContainText('.pdf');
    await expect(dialog.locator('[data-email-confirm-note]').first()).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(queuedCount()).toEqual({ n: 0 });
    expect(queuedTotal()).toEqual(before);
    previewed = preview();
    await sendButton.click();
    await previewed;
    await expect(dialog).toBeVisible();
    const response = page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().includes('emailInvoice'),
    );
    await dialog.locator('button[data-email-confirm-send]').click();
    expect((await response).status()).toBe(200);
    await expect(dialog).toBeHidden();
    await expect(form.locator('[data-invoice-send-done]')).toContainText('Sent to');
    const after = sqlite.prepare('SELECT id,state,sent_at FROM invoice WHERE id=?').get(invoice.id);
    expect(after).toEqual(invoice);
    expect(queuedCount()).toEqual({ n: 1 });
    expect(queuedTotal()).toEqual({ n: before.n + 1 });
    await openInvoice();
    await page
      .locator(`article[data-invoice-row="${invoice.id}"] summary`)
      .filter({ hasText: 'Send by email' })
      .click();
    await expect(row).toContainText('Email queued');
    await page.screenshot({
      path: testInfo.outputPath('invoice-email-queued.png'),
      fullPage: false,
    });
  } finally {
    sqlite.close();
  }
});
