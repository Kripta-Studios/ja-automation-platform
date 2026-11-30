import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hoursHintText } from '../../apps/portal/src/lib/portal/sections/time-hours';
import { weekCopyPlan } from '../../apps/portal/src/lib/portal/sections/time-copy-week';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('shared hours field hint (consistency A3)', () => {
  it('shows "= 9 h 50 min" for what was typed, in any notation', () => {
    expect(hoursHintText('9.83')).toBe('= 9 h 50 min');
    expect(hoursHintText('9:50')).toBe('= 9 h 50 min');
    expect(hoursHintText('9h50')).toBe('= 9 h 50 min');
    expect(hoursHintText('7,3')).toBe('= 7 h 18 min');
    expect(hoursHintText(590)).toBe('= 9 h 50 min');
  });

  it('stays empty for whole/half hours and for empty or invalid text', () => {
    for (const value of ['8', '7.5', '7:30', '', 'abc', '25', null, undefined]) {
      expect(hoursHintText(value)).toBe('');
    }
  });

  it('is visible text on every capture form, not only a title tooltip', () => {
    const field = source('apps/portal/src/lib/portal/ui/HoursInput.svelte');
    expect(field).toContain('data-hours-hint');
    expect(field).toContain('hoursHintText');
    expect(source('apps/portal/src/lib/portal/ui/index.ts')).toContain('HoursInput');
    expect(source('apps/portal/src/lib/portal/sections/TimeSection.svelte')).toContain('<HoursInput');
    const interval = source('apps/portal/src/lib/portal/ui/TimeIntervalFields.svelte');
    expect(interval).toContain('<HoursInput');
    // Never "9.8333 h": the calculated duration reads H:MM.
    expect(interval).not.toContain('toFixed(4)');
    expect(interval).not.toContain('decimal hours');
    const crew = source('apps/portal/src/routes/app/crew/time/[id]/+page.svelte');
    // The crew correction and draft edit use the same fields (HoursInput inside).
    expect(crew).toContain('<TimeIntervalFields');
    expect(crew).not.toContain('decimal hours');
  });
});

describe('copy last week in the Time week grid (consistency B2)', () => {
  const lastWeek = [
    { projectId: 'p1', category: 'regular', dayIndex: 0, minutes: 480 },
    { projectId: 'p1', category: 'regular', dayIndex: 1, minutes: 450 },
    { projectId: 'p1', category: 'regular', dayIndex: 1, minutes: 30 },
    { projectId: 'p1', category: 'travel', dayIndex: 2, minutes: 60 },
    { projectId: 'p2', category: 'regular', dayIndex: 9, minutes: 60 },
    { projectId: 'p2', category: 'regular', dayIndex: 3, minutes: 0 },
  ];

  it('fills only the cells that are empty and editable, summing one cell', () => {
    const fills = weekCopyPlan(lastWeek, (projectId, category, dayIndex) =>
      !(projectId === 'p1' && category === 'regular' && dayIndex === 0),
    );
    expect(fills).toEqual([
      { projectId: 'p1', category: 'regular', dayIndex: 1, minutes: 480, rowKey: 'p1|regular' },
      { projectId: 'p1', category: 'travel', dayIndex: 2, minutes: 60, rowKey: 'p1|travel' },
    ]);
  });

  it('plans nothing when no cell is fillable or there is no source', () => {
    expect(weekCopyPlan(lastWeek, () => false)).toEqual([]);
    expect(weekCopyPlan(undefined, () => true)).toEqual([]);
  });

  it('never saves or sends: the grid only fills typed values', () => {
    const time = source('apps/portal/src/lib/portal/sections/TimeSection.svelte');
    const body = time.slice(time.indexOf('const copyLastWeek'), time.indexOf('const workerName'));
    expect(body).toContain('edits = {');
    expect(body).not.toMatch(/requestSubmit|fetch\(|submit\(/u);
  });
});

describe('crew time entry page up to the own entry page (consistency B1)', () => {
  const crew = source('apps/portal/src/routes/app/crew/time/[id]/+page.svelte');
  const server = source('apps/portal/src/routes/app/crew/time/[id]/+page.server.ts');
  const own = source('apps/portal/src/routes/app/time/[id]/+page.svelte');

  it('uses the shared start/end fields in both the correction and the draft edit', () => {
    expect(crew.match(/<TimeIntervalFields/gu)).toHaveLength(2);
    expect(crew).not.toContain('{#if record.startTime && record.endTime}\n          <label');
    // The draft edit posts the times; the server passes them to updateDraft.
    expect(server).toMatch(/startTime: value\('startTime'\) \|\| null/u);
    expect(server).toMatch(/endTime: value\('endTime'\) \|\| null/u);
  });

  it('explains why the entry cannot change, shows history and submitted/approved times', () => {
    expect(crew).toContain('data-crew-lock-reason');
    expect(crew).toContain('data-crew-history');
    expect(crew).toContain('data-crew-submitted-at');
    expect(crew).toContain('data-crew-approved-at');
    expect(crew).toContain('data-crew-correction-origin');
    // Approved hours are not corrected by the chief (the worker or the owner does it).
    expect(crew).toContain("record.approvalState === 'needs_changes' && !record.activeCorrectionState");
  });

  it('warns over 12 h and blocks over 24 h for the person’s whole day', () => {
    expect(crew).toContain('DAY_WARN_MINUTES');
    expect(crew).toContain('DAY_MAX_MINUTES');
    expect(crew).toMatch(/disabled=\{editDay\.level === 'block'\}/u);
    expect(crew).toMatch(/disabled=\{correctDay\.level === 'block'\}/u);
    expect(server).toContain('dayMinutes');
  });

  it('the own entry page deletes a draft with an inline confirm, not confirm()', () => {
    expect(own).not.toContain('window.confirm');
    expect(own).toContain('data-time-delete-confirm');
  });
});
