import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';
import { seedInvoiceProject } from './support/invoice-browser-project.js';

test('Add expense preserves the receipt form and previews distinct per diem days before saving the assignment', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const { db, repo, workers, owner, finance, project, day, travelDay } = seedInvoiceProject(
    info,
    'ALLOWENTRY',
    20,
  );
  try {
    const member = db.sqlite
      .prepare('select id from project_member where project_id=? and user_id=?')
      .get(project.id, workers[0].userId)!;
    const countExtras = () =>
      Number(
        db.sqlite
          .prepare('select count(*) n from assignment_extra where project_member_id=?')
          .get(member.id)?.n,
      );
    const countReceipts = () =>
      Number(
        db.sqlite.prepare('select count(*) n from expense where project_id=?').get(project.id)?.n,
      );
    const before = { extras: countExtras(), receipts: countReceipts() };
    // A second category on the first day still earns one daily amount.
    const extra = repo.createTimeEntry(workers[0], {
      projectId: project.id,
      workDate: day,
      category: 'travel',
      minutes: 30,
      summary: 'Allowance same-day travel',
    });
    repo.submitTime(workers[0], extra.id, extra.version);
    repo.operationalApproveTime(owner, extra.id, 'approved');
    if (
      !db.sqlite.prepare('select finance_approved_at from time_entry where id=?').get(extra.id)
        ?.finance_approved_at
    )
      repo.financeApproveTime(finance, extra.id, true);
    await signIn(page, 'owner');
    await page.goto(portal('/expenses?view=capture&lang=en&project=' + project.id));
    const sheet = page.locator('.expense-entry-sheet');
    const receipt = sheet.locator('[data-expense-entry-surface]');
    await expect(async () => {
      if (!(await receipt.isVisible())) await page.locator('[data-expense-primary-cta]').click();
      await expect(receipt).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 30_000 });
    await receipt.locator('[data-expense-amount]').fill('8.75');
    await sheet.locator('[data-expense-entry-allowance]').click();
    await expect(receipt).toBeHidden();
    await sheet.locator('[data-expense-entry-receipt]').click();
    await expect(receipt.locator('[data-expense-amount]')).toHaveValue('8.75');
    await receipt.locator('[data-expense-amount]').fill('');
    await sheet.locator('[data-expense-entry-allowance]').click();
    const allowance = sheet.locator('[data-allowance-entry]');
    await allowance.locator('[data-allowance-project]').selectOption(project.id);
    await allowance.locator('[data-allowance-assignment]').selectOption(String(member.id));
    await allowance.locator('[data-allowance-kind]').selectOption('per_diem');
    await allowance.locator('[data-allowance-effective]').fill(day);
    await allowance.locator('[data-allowance-start]').fill(day);
    await allowance.locator('[data-allowance-end]').fill(travelDay);
    await allowance.locator('[data-allowance-client]').fill('50');
    await allowance.locator('[data-allowance-worker]').fill('30');
    const preview = allowance.locator('[data-allowance-preview]');
    await expect(preview).toContainText('€100.00');
    await expect(preview).toContainText('€60.00');
    expect(countExtras()).toBe(before.extras);
    expect(countReceipts()).toBe(before.receipts);
    await allowance.locator('[data-allowance-save]').click();
    await expect.poll(countExtras).toBe(before.extras + 1);
    expect(countReceipts()).toBe(before.receipts);
    const invoice = allowance.locator('[data-allowance-invoice]');
    await expect(invoice).toBeVisible();
    const dest = new URL((await invoice.getAttribute('href'))!, page.url());
    expect(dest.searchParams.get('project')).toBe(project.id);
    expect(dest.searchParams.get('periodStart')).toBe(day);
    expect(dest.searchParams.get('periodEnd')).toBe(travelDay);
    const prompts: string[] = [];
    page.on('dialog', async (dialog) => {
      prompts.push(dialog.message());
      await dialog.accept();
    });
    await invoice.click();
    await expect(page).toHaveURL(dest.href);
    await expect(page.locator('[data-quick-invoice]')).toBeVisible();
    expect(prompts).toEqual([]);
  } finally {
    db.sqlite.close();
  }
});
