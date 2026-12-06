import { afterEach, describe, expect, it } from 'vitest';
import { OwnerRecordManagement, OwnerTimeControls } from '@ja/database';
import { projectHourSources } from '../../apps/portal/src/lib/server/project-hour-sources';
import { projectRecords } from '../../apps/portal/src/lib/server/project-records';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  signInB5Principal,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * R2 (plan 06, sections 10 and 10.3): the project Hours tab counts records by state, lists one
 * state 25 at a time with each row's allowed actions, keeps invoiced-outside apart, is only for
 * Owner/Finance; /app/manage reads one page of records with the total.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

describe('Project Hours tab by state (R2 section 10)', () => {
  it('counts, filters, pages and gives row actions; manage pages on the server', () => {
    const f = createB5LifecycleSecurityFixture();
    fixtures.push(f);
    const owner = stepUpB5Principal(f.sqlite, f.owner, 'project-records');
    const finance = stepUpB5Principal(f.sqlite, f.finance, 'project-records');
    const worker = signInB5Principal(f.sqlite, f.worker, 'project-records');
    const entry = (day: number) =>
      f.repository.createTimeEntry(worker, {
        projectId: f.project.id,
        workDate: `2026-08-${String(day).padStart(2, '0')}`,
        category: 'regular',
        minutes: 60,
        summary: `Day ${day}`,
      });
    const version = (id: string) =>
      Number(
        (f.sqlite.prepare('SELECT version FROM time_entry WHERE id=?').get(id) as { version: number })
          .version,
      );
    const drafts = [entry(1), entry(2)];
    const waiting = Array.from({ length: 27 }, (_, index) => entry(3 + index));
    for (const row of waiting) f.repository.submitTime(worker, row.id, row.version);
    const approved = waiting.slice(0, 3);
    for (const row of approved) {
      f.repository.operationalApproveTime(f.manager, row.id, 'approved');
      f.repository.financeApproveTime(finance, row.id, true);
    }
    new OwnerTimeControls(f.sqlite).markInvoicedExternally(finance, {
      timeEntryId: approved[0]!.id,
      version: version(approved[0]!.id),
      reason: 'Invoiced by hand',
    });
    const context = { sqlite: f.sqlite, principal: owner } as never;
    const first = projectRecords(context, f.project.id, {
      kind: 'hours',
      filter: null,
      person: null,
      page: 1,
    })!;
    expect(first.counts.hours).toMatchObject({
      draft: 2,
      submitted: 24,
      approved: 3,
      outside: 1,
    });
    // Waiting is the default state while it has rows; 25 per page, newest first.
    expect(first.filter).toBe('submitted');
    expect(first.total).toBe(24);
    expect(first.rows).toHaveLength(24);
    expect(first.rows[0]!.date >= first.rows[1]!.date).toBe(true);
    const source=(range:string,page=1)=>projectHourSources(f.sqlite,f.project.id,'UTC',new URLSearchParams({hourDetail:range,hourPage:String(page)}))!;
    const all=source('client_all');
    expect(all.minutes).toBe(29*60);
    expect(all.count).toBe(29);
    expect(all.rows).toHaveLength(25);
    expect([...all.rows,...source('client_all',2).rows].reduce((sum,r)=>sum+r.minutes,0)).toBe(all.minutes);
    expect(source('project_all').minutes).toBe(all.minutes);
    expect(source('project_draft').rows.map(r=>r.id).sort()).toEqual(drafts.map(r=>r.id).sort());
    expect(source('client_waiting').rows.every(r=>r.state==='submitted')).toBe(true);
    const category=projectRecords(context,f.project.id,{kind:'hours',filter:'submitted',person:'',hourCategory:'regular',page:1})!;
    expect(category.totals).toEqual([{key:'regular',value:category.total*60}]);
    expect(projectRecords(context,f.project.id,{kind:'hours',filter:'submitted',person:'',hourCategory:'travel',page:1})!.total).toBe(0);
    const outside = projectRecords(context, f.project.id, {
      kind: 'hours',
      filter: 'outside',
      person: null,
      page: 1,
    })!;
    expect(outside.rows.map((row) => row.id)).toEqual([approved[0]!.id]);
    expect(outside.rows[0]!.ops.revert_external).toBeNull();
    expect(outside.rows[0]!.ops.mark_external?.code).toBe('already_external');
    const approvedList = projectRecords(context, f.project.id, {
      kind: 'hours',
      filter: 'approved',
      person: null,
      page: 1,
    })!;
    const hourFilter = (filter: string) => projectRecords(context, f.project.id, {
      kind: 'hours', filter, person: null, page: 1,
    })!;
    expect(hourFilter('hours_invoiced').rows.map(row => row.id)).toEqual([approved[0]!.id]);
    expect(hourFilter('hours_not_invoiced').rows.map(row => row.id).sort()).toEqual(approved.slice(1).map(row => row.id).sort());
    expect(hourFilter('hours_not_invoiced').totals).toEqual([{ key: 'regular', value: 120 }]);
    expect(approvedList.rows).toHaveLength(3);
    expect(approvedList.totals).toEqual([{ key: 'regular', value: 180 }]);
    expect(projectRecords({ sqlite: f.sqlite, principal: worker } as never, f.project.id, {
      kind: 'hours',
      filter: null,
      person: null,
      page: 1,
    })).toBeNull();
    expect(drafts).toHaveLength(2);
    const expenses = projectRecords(context, f.project.id, {
      kind: 'expenses',
      filter: 'approved',
      person: f.worker.userId,
      page: 3,
    })!;
    expect(expenses).toMatchObject({ kind: 'expenses', total: 0, page: 1, rows: [], totals: [] });
    expect(Object.values(expenses.counts.expenses).every((count) => count === 0)).toBe(true);

    const manager = new OwnerRecordManagement(f.sqlite);
    const page = manager.listPage(owner, 'time_entry', {
      projectIds: [f.project.id],
      page: 2,
      pageSize: 20,
    });
    expect(page).toMatchObject({ total: 29, page: 2, pageSize: 20 });
    expect(page.rows).toHaveLength(9);
    expect(
      manager.listPage(owner, 'time_entry', {
        projectIds: [f.project.id],
        state: 'draft',
      }).total,
    ).toBe(2);
    expect(manager.listPage(owner, 'time_entry', { projectIds: [] }).total).toBe(0);
  });

  it('submits the reviewed linked drafts once, within their project, from either tab', () => {
    const f = createB5LifecycleSecurityFixture();
    fixtures.push(f);
    const owner = stepUpB5Principal(f.sqlite, f.owner, 'review');
    const finance = stepUpB5Principal(f.sqlite, f.finance, 'review');
    const hours = { projectId: f.project.id, workDate: '2026-08-15', category: 'regular' as const, minutes: 90, summary: 'Work' };
    const meal = { vendor: 'Lunch', category: 'meals' as const, description: 'Lunch', currency: 'EUR' as const, amountMinor: 1200n, whoPaid: 'worker' as const, receiptRequired: false };
    const pair = f.repository.createTimeWithExpense(f.worker, hours, meal, 'project-review-meal-pair');
    f.repository.createTimeEntry(f.worker, { ...hours, workDate: '2026-08-14' });
    const outsideMeal = f.repository.createExpense(f.worker, { ...meal, projectId: f.project.id, spentOn: '2026-08-14' });
    f.repository.createProjectCommercialPolicy(owner, { projectId: f.project.id, effectiveFrom: '2026-07-01',
      overtimeEnabled: false, overtimeThresholdMinutes: null, travelClientBillable: true, customerSignoffRequired: false,
      weekStartDay: 6, weeklyThresholdMinutes: 2400 });
    const ctx = { sqlite: f.sqlite, principal: owner } as never;
    const query = { filter: 'draft', person: null, page: 1, weekDate: '2026-08-19' };
    const timeTab = projectRecords(ctx, f.project.id, { ...query, kind: 'hours' })!;
    const expenseTab = projectRecords(ctx, f.project.id, { ...query, kind: 'expenses' })!;
    expect(timeTab.week).toMatchObject({ weekStart: '2026-08-15', weekEnd: '2026-08-21' });
    expect(timeTab.counts.hours.draft).toBe(1);
    expect(timeTab.counts.expenses.draft).toBe(1);
    expect(timeTab.totals).toEqual([{ key: 'regular', value: 90 }]);
    expect(timeTab.rows[0]?.linkedDraft).toEqual({ id: pair.expense.id, version: 1 });
    expect(expenseTab.rows[0]?.linkedDraft).toEqual({ id: pair.time.id, version: 1 });
    const input = { projectId: f.project.id, kind: 'expenses' as const, id: pair.expense.id, version: 1,
      linkedDraft: { id: pair.time.id, version: 1 } };
    expect(() => f.repository.submitProjectRecord(finance, input)).toThrow(/owner/i);
    expect(() => f.repository.submitProjectRecord(owner, { ...input, projectId: 'other' })).toThrow();
    expect(() => f.repository.submitProjectRecord(owner, { ...input, linkedDraft: { id: pair.time.id, version: 2 } })).toThrow();
    // Each side refuses a forged request that omits its unsubmitted companion.
    expect(() => f.repository.submitProjectRecord(owner, { ...input, linkedDraft: undefined })).toThrow(/linked time/i);
    expect(() => f.repository.submitProjectRecord(owner, { projectId: f.project.id, kind: 'hours', id: pair.time.id, version: 1 })).toThrow(/submitted together/i);
    // Failing the second canonical transition rolls back the time state, version and audit.
    f.sqlite.prepare('UPDATE expense SET receipt_required=1 WHERE id=?').run(pair.expense.id);
    expect(() => f.repository.submitProjectRecord(owner, input)).toThrow(/receipt required/i);
    expect(f.sqlite.prepare('SELECT approval_state,version FROM time_entry WHERE id=?').get(pair.time.id)).toEqual({ approval_state: 'draft', version: 1 });
    expect(f.sqlite.prepare("SELECT count(*) n FROM audit_event WHERE entity_id=? AND action='time.submit'").get(pair.time.id)).toEqual({ n: 0 });
    f.sqlite.prepare('UPDATE expense SET receipt_required=0 WHERE id=?').run(pair.expense.id);
    f.repository.submitProjectRecord(owner, input);
    expect(() => f.repository.submitProjectRecord(owner, input)).toThrow();
    const waiting = projectRecords(ctx, f.project.id, { ...query, kind: 'expenses', filter: 'submitted' })!;
    expect(waiting.counts.hours.submitted).toBe(1);
    expect(waiting.counts.expenses.submitted).toBe(1);
    const events = f.sqlite.prepare("SELECT action,actor_id FROM audit_event WHERE entity_id IN (?,?) AND action IN ('expense.submit','time.submit') ORDER BY action").all(pair.time.id, pair.expense.id);
    expect(events).toEqual([{ action: 'expense.submit', actor_id: owner.userId }, { action: 'time.submit', actor_id: owner.userId }]);
    f.repository.submitProjectRecord(owner, { projectId: f.project.id, kind: 'expenses', id: outsideMeal.id, version: outsideMeal.version });
  });
});
