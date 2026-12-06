import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';
import { seedInvoiceProject } from './support/invoice-browser-project.js';

test('worker follows statement totals and weekly hours back to their own records', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  const { db, repo, workers, owner, project, day } = seedInvoiceProject(info, 'WDR', -2);
  try {
    const ids = workers.map((worker) => String(db.sqlite.prepare(
      'SELECT id FROM time_entry WHERE project_id=? AND worker_id=? AND work_date=?',
    ).get(project.id, worker.userId, day)!.id));
    const expense = repo.createExpense(workers[0], {
      projectId: project.id, spentOn: day, category: 'meals', vendor: 'Worker statement lunch',
      description: 'Lunch receipt for source navigation', currency: 'EUR', amountMinor: 1250n,
      whoPaid: 'worker', receiptRequired: false,
    });
    repo.submitExpense(workers[0], expense.id, expense.version);
    repo.operationalApproveExpense(owner, expense.id, 'approved');
    const pending = repo.createTimeEntry(workers[0], {
      projectId: project.id, workDate: day, category: 'travel', minutes: 45,
      summary: 'Waiting for approval on the same day',
    });
    repo.submitTime(workers[0], pending.id, pending.version);
    const foreign = repo.createExpense(workers[0], {
      projectId: project.id, spentOn: day, category: 'parking', vendor: 'Worker USD parking',
      currency: 'USD', amountMinor: 425n, whoPaid: 'worker', receiptRequired: false,
      description: 'USD source for currency filter',
    });
    repo.submitExpense(workers[0], foreign.id, foreign.version);
    repo.operationalApproveExpense(owner, foreign.id, 'approved');
    await signIn(page, 'worker');
    const pay = portal(`/pay?lang=en&start=${day}&end=${day}`);
    await page.goto(pay);
    const approved = page.locator('[data-pay-amounts-hidden] .is-earned');
    await approved.click();
    await expect(page).toHaveURL(/payFocus=approved#pay-activity-title$/u);
    const activity = page.locator('.pay-activity');
    await expect(activity.locator(`a[href*="${ids[1]}"]`)).toHaveCount(0);
    await expect(activity.locator(`a[href*="${pending.id}"]`)).toHaveCount(0);
    await page.locator('[data-pay-amounts-hidden] a[href*="payFocus=waiting"]').click();
    await expect(activity.locator(`a[href*="${pending.id}"]`)).toBeVisible();
    await expect(activity.locator(`a[href*="${ids[0]}"]`)).toHaveCount(0);
    await approved.click();
    await activity.locator(`a[href*="${ids[0]}"]`).click();
    await expect(page).toHaveURL(portal(`/time/${ids[0]}?lang=en`));
    await expect(page.locator('main')).toContainText('Acceptance comparable hourly rate');
    await page.goto(pay);
    const eurRefunds = page.locator('[data-pay-amounts-hidden] a[href*="refundCurrency=EUR"]');
    await expect(eurRefunds).toContainText('€12.50');
    await eurRefunds.click();
    await expect(page).toHaveURL(/refundCurrency=EUR#pay-reimbursements-title$/u);
    await expect(page.locator(`.pay-reimbursements a[href*="${foreign.id}"]`)).toHaveCount(0);
    await page.getByRole('link', { name: 'All refunds in this period' }).click();
    await expect(page.locator(`.pay-reimbursements a[href*="${foreign.id}"]`)).toBeVisible();
    await eurRefunds.click();
    await page.locator(`.pay-reimbursements a[href*="${expense.id}"]`).click();
    await expect(page).toHaveURL(portal(`/expenses/${expense.id}?lang=en`));
    await expect(page.locator('main')).toContainText('Worker statement lunch');
    await page.goto(portal(`/time?lang=en&mode=week&week=${day}`));
    const categoryTotal = page.locator('[data-time-project-category-total]').filter({ has: page.locator(`a[href*="/time/${ids[0]}"]`) });
    await categoryTotal.locator('summary').click();
    await expect(categoryTotal.locator(`a[href*="/time/${ids[0]}"]`)).toBeVisible();
    await expect(categoryTotal.locator(`a[href*="/time/${pending.id}"]`)).toHaveCount(0);
    await categoryTotal.locator(`a[href*="/time/${ids[0]}"]`).click();
    await expect(page.locator('main')).toContainText('Acceptance comparable hourly rate');
    await page.goBack();
    await page.locator(`tfoot a[href*="day=${day}"]`).click();
    await expect(page.getByTestId('time-day-label')).toBeVisible();
    await expect(page.locator(`a[href*="/time/${ids[0]}"]`)).toBeVisible();
    await page.locator('.day-actions .week-summary a').click();
    await expect(page.getByTestId('week-total')).toBeVisible();
    const approvals = await page.goto(portal('/approvals?lang=en'));
    expect(approvals?.status()).toBe(403);
    await expect(page.locator('[data-approve-all-open]')).toHaveCount(0);
  } finally {
    db.sqlite.close();
  }
});
