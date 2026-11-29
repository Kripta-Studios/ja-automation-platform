import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { expensePolicyIssueSentence } from '../../apps/portal/src/lib/portal/expense-policy-issues';
import { approvalQueueText } from '../../apps/portal/src/lib/portal/sections/approval-queue-copy';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

// Item 17 (owner-8, FIN-12; owner decision): no automatic default policy. The queue warns
// and links to a prefilled policy form; the blocker has one final period; "Effective to"
// shows Required for a bounded assignment.
describe('missing person expense policy guidance', () => {
  it('ends the blocker sentence with a single period', () => {
    const same = (value: string) => value;
    expect(expensePolicyIssueSentence(['missing_policy'], same)).toBe(
      'No person expense policy matches this payer, category and expense date.',
    );
    expect(expensePolicyIssueSentence(['missing_policy', 'fx_required'], same)).not.toMatch(
      /\.\./u,
    );
    expect(expensePolicyIssueSentence([], same)).toBe('No matching policy.');
  });

  it('names the person in EN, ES and PT', () => {
    expect(approvalQueueText('en', 'setUpPolicy', { person: 'Jose Raul' })).toBe(
      'Set up how Jose Raul’s expenses are paid',
    );
    expect(approvalQueueText('es', 'setUpPolicy', { person: 'Jose Raul' })).toContain('Jose Raul');
    expect(approvalQueueText('pt', 'policyMissing', { person: 'Jose Raul' })).toContain(
      'Jose Raul',
    );
  });

  it('warns in Finance review with a link to the prefilled form, never a default policy', () => {
    const queue = read('apps/portal/src/lib/server/approval-queue.ts');
    expect(queue).toContain("issues.includes('missing_policy')");
    expect(queue).not.toMatch(/createPolicy|createAssignmentExpensePolicy/u);
    const section = read('apps/portal/src/lib/portal/sections/ApprovalSection.svelte');
    expect(section).toContain('data-expense-policy-missing');
    expect(section).toContain('#person-expense-policies');
    const form = read('apps/portal/src/lib/portal/sections/FinanceConfigurationSection.svelte');
    expect(form).toContain("$page.url.searchParams.get('expense')");
    expect(form).toContain('selectedPolicyMemberId = policyPrefill.memberId;');
    expect(form).toContain('required={Boolean(policyAssignmentEnd)}');
  });
});
