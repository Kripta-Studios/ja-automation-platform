import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';
import { seedInvoiceProject } from './support/invoice-browser-project.js';

test('hours and approval summary totals open their contributing records', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  const { db, repo, workers, project, day } = seedInvoiceProject(info, 'HTOT', -4);
  try {
    const pending = workers.map((person, index) => {
      const row = repo.createTimeEntry(person, {
        projectId: project.id, workDate: day, category: 'travel', minutes: index ? 150 : 390,
        summary: 'Approval contribution ' + index,
      });
      repo.submitTime(person, row.id, row.version);
      return row.id;
    });
    const approved = db.sqlite.prepare(
      "SELECT id FROM time_entry WHERE approval_state='approved' AND project_id=? AND worker_id=? AND work_date=?",
    ).get(project.id, workers[0].userId, day)!.id;
    await signIn(page, 'owner');
    await page.goto(portal(`/time?lang=en&view=overview&period=custom&from=${day}&to=${day}&project=${project.id}&worker=${workers[0].userId}`));
    const total = page.getByTestId('ov-grand-total');
    await expect(total).toContainText('7:30');
    await total.click();
    const drill = page.getByTestId('ov-drill');
    await expect(drill.locator(`a[href*="/time/${approved}"]`).first()).toBeVisible();
    await expect(drill.locator(`a[href*="/time/${pending[0]}"]`).first()).toBeVisible();
    await expect(drill.locator(`a[href*="/time/${pending[1]}"]`)).toHaveCount(0);
    await page.locator('.ov-status-list [data-status="submitted"] a').click();
    await expect(drill.locator(`a[href*="/time/${pending[0]}"]`).first()).toBeVisible();
    await expect(drill.locator(`a[href*="/time/${approved}"]`)).toHaveCount(0);

    await page.goto(portal(`/approvals?lang=en&tab=time&project=${project.id}`));
    const scope = page.locator('[data-approval-scope] button');
    await expect(scope).toContainText('9:00');
    await scope.click();
    for (const id of pending) {
      await expect(page.locator(`.aq-groups a[href*="/time/${id}"]`).first()).toBeVisible();
      expect(db.sqlite.prepare('SELECT approval_state FROM time_entry WHERE id=?').get(id)?.approval_state).toBe('submitted');
    }
    await expect(page.locator(`.aq-groups a[href*="/time/${approved}"]`)).toHaveCount(0);
  } finally {
    db.sqlite.close();
  }
});
