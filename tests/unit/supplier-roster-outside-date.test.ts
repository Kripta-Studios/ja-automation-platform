import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  supplierRosterForDate,
  supplierRosterOutsideDate,
} from '../../apps/portal/src/lib/portal/supplier-roster';

/** Review 2026-11-29 #47: a technician outside his assignment on the date stays listed, greyed. */
const roster = [
  { id: 'ux', name: 'UX Audit External Technician', startsOn: '2026-11-20', endsOn: null },
  { id: 'old', name: 'Former technician', startsOn: '2026-09-01', endsOn: '2026-10-31' },
  { id: 'now', name: 'Current technician', startsOn: '2026-01-01', endsOn: null },
];

describe('supplier roster outside the work date', () => {
  it('explains "from" a later start and "until" an earlier end', () => {
    expect(supplierRosterForDate(roster, '2026-11-10').map((row) => row.id)).toEqual(['now']);
    expect(
      supplierRosterOutsideDate(roster, '2026-11-10').map(({ technician, reason, date }) => [
        technician.id,
        reason,
        date,
      ]),
    ).toEqual([
      ['ux', 'before', '2026-11-20'],
      ['old', 'after', '2026-10-31'],
    ]);
    expect(supplierRosterOutsideDate(roster, '')).toEqual([]);
  });

  it('uses the next period when a person rejoins later', () => {
    const rejoin = [
      { id: 'r', name: 'R', startsOn: '2026-01-01', endsOn: '2026-02-01' },
      { id: 'r', name: 'R', startsOn: '2026-12-01', endsOn: null },
    ];
    expect(supplierRosterOutsideDate(rejoin, '2026-06-01')).toEqual([
      { technician: rejoin[1], reason: 'before', date: '2026-12-01' },
    ]);
  });

  it('the page lists them greyed with the date in every language and holds the tick', () => {
    const page = readFileSync('apps/portal/src/routes/app/supplier/+page.svelte', 'utf8');
    expect(page).toContain('data-supplier-outside');
    expect(page).toContain('heldWorkerIds');
    const copy = readFileSync('apps/portal/src/routes/app/supplier/copy.ts', 'utf8');
    expect(copy.match(/notOnTeamFrom:/gu)).toHaveLength(3);
    expect(copy.match(/notOnTeamUntil:/gu)).toHaveLength(3);
  });
});
