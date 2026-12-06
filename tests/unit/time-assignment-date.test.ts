import { expect, it } from 'vitest';
import { suggestedTimeAssignmentDate } from '../../apps/portal/src/lib/portal/time-assignment-date';

it('preserves valid dates and suggests an actual assignment date across gaps and open ranges', () => {
  const spans = [
    { from: '2026-01-01', through: '2026-01-31' },
    { from: '2026-03-01', through: null },
  ];
  for (const day of ['2026-01-01', '2026-01-31', '2026-03-01', '2027-01-01'])
    expect(suggestedTimeAssignmentDate(spans, day)).toBeNull();
  expect(suggestedTimeAssignmentDate(spans, '2025-12-10')).toBe('2026-01-01');
  expect(suggestedTimeAssignmentDate(spans, '2026-02-01')).toBe('2026-01-31');
  expect(suggestedTimeAssignmentDate(spans, '2026-02-26')).toBe('2026-03-01');
  expect(suggestedTimeAssignmentDate(spans, '')).toBeNull();
  expect(suggestedTimeAssignmentDate([], '2026-02-01')).toBeNull();
});
