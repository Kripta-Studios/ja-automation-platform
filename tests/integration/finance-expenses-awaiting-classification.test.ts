import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { expensesAwaitingClassification } from '../../apps/portal/src/lib/server/approved-expenses-waiting.ts';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * Item 18 (FIN-3): the owner approved two expenses that need a person expense policy
 * classification. Finance Home said "Billing decisions 0 · Nothing waiting" and
 * Approvals › Finance review listed nothing. Both now list them with a Classify link.
 */
const fixtures: Array<ReturnType<typeof createB5LifecycleSecurityFixture>> = [];
afterEach(() => {
  for (const f of fixtures.splice(0)) closeB5LifecycleSecurityFixture(f);
});
const stamp = '2026-11-20T00:00:00.000Z';

function expense(
  f: ReturnType<typeof createB5LifecycleSecurityFixture>,
  id: string,
  values: { required: number; state: string; approval?: string },
) {
  f.sqlite
    .prepare(
      `INSERT INTO expense(id,project_id,worker_id,spent_on,category,currency,amount_minor,client_treatment,
         approval_state,created_at,updated_at,vendor,who_paid,finance_approved_at,
         expense_policy_required,commercial_classification_state)
       VALUES(?,?,?,'2026-11-18','hotel','EUR',12000,'non_billable',?,?,?,'Hotel','worker',?,?,?)`,
    )
    .run(
      id,
      f.project.id,
      f.worker.userId,
      values.approval ?? 'approved',
      stamp,
      stamp,
      stamp,
      values.required,
      values.state,
    );
}

describe('approved expenses awaiting Finance classification', () => {
  it('lists approved, unclassified, policy-required expenses only', () => {
    const f = createB5LifecycleSecurityFixture();
    fixtures.push(f);
    expense(f, 'wait-1', { required: 1, state: 'unclassified' });
    expense(f, 'done-1', { required: 1, state: 'classified' });
    expense(f, 'legacy-1', { required: 0, state: 'legacy_classified' });
    expense(f, 'draft-1', { required: 1, state: 'unclassified', approval: 'submitted' });
    const rows = expensesAwaitingClassification(f.sqlite, [f.project.id]);
    expect(rows.map((row) => row.id)).toEqual(['wait-1']);
    expect(rows[0]).toMatchObject({
      type: 'expense',
      review_stage: 'finance',
      commercial_classification_state: 'unclassified',
      project_id: f.project.id,
    });
    expect(expensesAwaitingClassification(f.sqlite, ['another-project'])).toEqual([]);
    expect(expensesAwaitingClassification(f.sqlite, [])).toEqual([]);
  });

  it('feeds Finance review and a Finance Home row with a Classify action', () => {
    const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
    expect(read('apps/portal/src/lib/server/approval-queue.ts')).toContain(
      'expensesAwaitingClassification(context.sqlite',
    );
    expect(read('apps/portal/src/routes/app/+page.server.ts')).toContain('expensesToClassify');
    const today = read('apps/portal/src/lib/portal/sections/TodaySection.svelte');
    expect(today).toContain("id: 'expenses-to-classify'");
    expect(today).toContain("action: h('classifyExpenses')");
  });
});
