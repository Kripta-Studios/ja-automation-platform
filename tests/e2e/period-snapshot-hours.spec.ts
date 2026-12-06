import { test, expect } from '@playwright/test';
import { createDatabase } from '@ja/database';
import { portal, signIn } from './auth.js';
import { readE2EFixturePointer } from './environment.js';

test('approved hours opens the contributing rows from the saved period report', async ({
  page,
}) => {
  const db = createDatabase(readE2EFixturePointer().databasePath);
  let fixture: { id: string; minutes: number; count: number; version: number };
  try {
    const row = db.sqlite
      .prepare(
        `SELECT id,snapshot_version,snapshot_json FROM period_report
      WHERE audience='customer' AND EXISTS (SELECT 1 FROM json_each(snapshot_json,'$.timeSummary') item
        WHERE json_extract(item.value,'$.approvalState') IN ('approved','locked') AND json_extract(item.value,'$.minutes')>0)
      ORDER BY id LIMIT 1`,
      )
      .get() as { id: string; snapshot_version: number; snapshot_json: string };
    const lines = (
      JSON.parse(row.snapshot_json).timeSummary as { minutes: number; approvalState: string }[]
    ).filter((r) => r.minutes > 0 && ['approved', 'locked'].includes(r.approvalState));
    fixture = {
      id: row.id,
      version: row.snapshot_version,
      minutes: lines.reduce((n, r) => n + r.minutes, 0),
      count: lines.length,
    };
  } finally {
    db.sqlite.close();
  }
  await signIn(page, 'owner');
  await page.goto(portal('/reports/period/' + fixture.id + '?lang=en'));
  const detail = page.locator('[data-period-hour-detail="approved"]');
  await detail.locator('summary').click();
  await expect(detail).toHaveAttribute('open', '');
  await expect(detail.locator('li')).toHaveCount(fixture.count);
  await expect(detail).toContainText('Saved report · v' + fixture.version);
  const sum = await detail
    .locator('li')
    .evaluateAll((lines) =>
      lines.reduce((n, row) => n + Number(row.getAttribute('data-snapshot-minutes')), 0),
    );
  expect(sum).toBe(fixture.minutes);
});
