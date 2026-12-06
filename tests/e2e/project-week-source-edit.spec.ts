import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { createDatabase } from '@ja/database';
import { readE2EFixturePointer } from './environment.js';
import { e2eCredentials, portal } from './auth.js';
import { seedInvoiceProject } from './support/invoice-browser-project.js';

function weekSourceFixture(info: TestInfo) {
  const original = seedInvoiceProject(info, 'WEEKFROM', 35);
  const target = seedInvoiceProject(info, 'WEEKTO', 36);
  try {
    const { owner, repo, workers } = original;
    const worker = workers[0]!;
    function add(
      projectId: string,
      workDate: string,
      minutes: number,
      category: 'regular' | 'travel',
      summary: string,
    ) {
      const row = repo.createTimeEntry(worker, { projectId, workDate, minutes, category, summary });
      repo.submitTime(worker, row.id, row.version);
      repo.operationalApproveTime(owner, row.id, 'approved');
      return row.id;
    }
    const source = original.project.id,
      destination = target.project.id;
    const early = ['2026-09-05', '2026-09-06', '2026-09-07'].map((date) =>
      add(source, date, 720, 'regular', 'Threshold accumulation on ' + date),
    );
    const split = add(source, '2026-09-08', 480, 'regular', 'Entry crossing weekly threshold');
    const travel = add(source, '2026-09-09', 120, 'travel', 'Excluded travel');
    const dt = add(source, '2026-09-11', 720, 'regular', 'Friday double time');
    const otherWorker = workers[1]!;
    const other = repo.createTimeEntry(otherWorker, {
      projectId: source,
      workDate: '2026-09-08',
      minutes: 300,
      category: 'regular',
      summary: 'Another worker in the same week',
    });
    repo.submitTime(otherWorker, other.id, other.version);
    repo.operationalApproveTime(owner, other.id, 'approved');
    const toDT = add(destination, '2026-09-18', 720, 'regular', 'Destination double time');
    const toTravel = add(destination, '2026-09-16', 120, 'travel', 'Destination travel');
    return { source, destination, early, split, dt, travel, toDT, toTravel, worker: worker.userId };
  } finally {
    original.db.sqlite.close();
    target.db.sqlite.close();
  }
}

function weekUrl(project: string, worker: string, from: string, to: string) {
  return portal(
    '/time?' +
      new URLSearchParams({
        lang: 'en',
        view: 'overview',
        period: 'custom',
        project,
        worker,
        from,
        to,
      }),
  );
}

const weekly = (page: Page) => page.getByTestId('ov-weekly-hours');
const metric = (page: Page, category: string) =>
  weekly(page)
    .locator('[data-project-week-source="' + category + '"]')
    .last();
const sheet = (page: Page) => page.locator('[data-project-record-edit-sheet="hours"]');
async function openCategory(
  page: Page,
  url: string,
  category: string,
  count: number,
  expectedIds: string[],
) {
  await page.goto(url);
  const value = metric(page, category);
  await expect(value).toContainText(new RegExp('\\b' + count + '(?::00)?\\b'));
  await value.click();
  const sources = page.locator('[data-project-week-entry]');
  await expect(sources).toHaveCount(expectedIds.length);
  expect(
    (
      await sources.evaluateAll((rows) =>
        rows.map((row) => row.getAttribute('data-project-week-entry')),
      )
    ).sort(),
  ).toEqual([...expectedIds].sort());
}
async function edit(page: Page, id: string) {
  await page.locator('[data-project-week-edit="' + id + '"]').click();
  await expect(sheet(page)).toBeVisible();
}

test('project week hour labels open exact entries and recompute after owner edit, move and delete', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  test.setTimeout(120_000);
  const f = weekSourceFixture(info);
  const source = weekUrl(f.source, f.worker, '2026-09-05', '2026-09-11');
  const target = weekUrl(f.destination, f.worker, '2026-09-12', '2026-09-18');
  const login = await page.request.post(portal('/api/auth/sign-in/email'), {
    headers: { origin: new URL(portal()).origin },
    data: e2eCredentials.owner,
  });
  expect(login.ok()).toBe(true);
  await openCategory(page, source, 'all', 58, [...f.early, f.split, f.dt, f.travel]);
  await openCategory(page, source, 'counted', 44, [...f.early, f.split]);
  await openCategory(page, source, 'regular', 40, [...f.early, f.split]);
  await expect(page.locator('[data-project-week-entry="' + f.split + '"]')).toHaveAttribute(
    'data-project-week-minutes',
    '240',
  );
  await openCategory(page, source, 'doubletime', 12, [f.dt]);
  await openCategory(page, source, 'travel', 2, [f.travel]);
  await openCategory(page, target, 'regular', 0, []);
  await openCategory(page, target, 'doubletime', 12, [f.toDT]);
  await openCategory(page, source, 'overtime', 4, [f.split]);
  await expect(page.locator('[data-project-week-entry="' + f.split + '"]')).toHaveAttribute(
    'data-project-week-minutes',
    '240',
  );
  await edit(page, f.split);
  const form = sheet(page).locator('[data-owner-time-edit]');
  await form.locator('select[name="projectId"]').selectOption(f.destination);

  await form.locator('[name="hours"]').fill('7:00');
  await form.locator('[name="summary"]').fill('Transferred weekly source');
  const editDay = form.locator('[name="workDate"]');
  await editDay.fill('2025-12-31');
  const dates = form.locator('[data-owner-time-assignment-dates]');
  await expect(dates).toContainText('2026-01-01');
  await dates.getByRole('button', { name: /2026-01-01/ }).click();
  await expect(editDay).toHaveValue('2026-01-01');
  await expect(form.locator('[name="summary"]')).toHaveValue('Transferred weekly source');
  await expect(form.locator('[name="hours"]')).toHaveValue('7:00');
  await editDay.fill('2026-09-15');
  await form.locator('[data-owner-time-edit-submit]').click();
  await expect(sheet(page)).toBeHidden();
  await openCategory(page, source, 'overtime', 0, []);
  await openCategory(page, source, 'regular', 36, f.early);
  await openCategory(page, target, 'regular', 7, [f.split]);
  await edit(page, f.split);
  await expect(form.locator('[name="workDate"]')).toHaveValue('2026-09-15');
  await expect(form.locator('[name="summary"]')).toHaveValue('Transferred weekly source');
  await expect(form.locator('[name="hours"]')).toHaveValue('7:00');
  await expect(form.locator('select[name="projectId"]')).toHaveValue(f.destination);
  const clientRate = sheet(page).getByLabel(/What we charge the client per hour/);
  const workerRate = sheet(page).getByLabel(/What we pay the worker per hour/);
  await clientRate.fill('61');
  await workerRate.fill('27');
  await sheet(page).getByRole('button', { name: 'Save hourly rates' }).click();
  await expect(sheet(page)).toBeHidden();
  await openCategory(page, target, 'all', 21, [f.split, f.toDT, f.toTravel]);
  await edit(page, f.split);
  await expect(clientRate).toHaveValue('61.00');
  await expect(workerRate).toHaveValue('27.00');
  const saved = createDatabase(readE2EFixturePointer().databasePath);
  try {
    expect(saved.sqlite.prepare('SELECT billability_state, finance_approved_at FROM time_entry WHERE id=?').get(f.split)).toMatchObject({billability_state:'pending',finance_approved_at:null});
  } finally { saved.sqlite.close(); }
  page.once('dialog', (dialog) => dialog.accept());
  await sheet(page).locator('[data-owner-time-delete]').click();
  await expect(sheet(page)).toBeHidden();
  await openCategory(page, target, 'all', 14, [f.toDT, f.toTravel]);
  await openCategory(page, target, 'regular', 0, []);
});
