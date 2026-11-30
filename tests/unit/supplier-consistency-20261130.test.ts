import { describe, expect, it } from 'vitest';
import {
  supplierCopyLastWeek,
  supplierDayChecks,
  supplierDayLevel,
  supplierDayMinutes,
  supplierHoursHint,
  supplierWeekTotals,
} from '../../apps/portal/src/lib/portal/supplier-person-hours';
import {
  DIRECTORY_STEP,
  directoryFiltersFromUrl,
  directoryLimitFromParam,
  directoryUrl,
} from '../../apps/portal/src/routes/app/supplier/directory-url';
import { supplierCopy, supplierDraftCopy } from '../../apps/portal/src/routes/app/supplier/copy';
import { clockHoursFromMinutes } from '../../apps/portal/src/lib/portal/minute-hours';

describe('A3 supplier hours hint', () => {
  it('confirms values that are not whole or half hours', () => {
    expect(supplierHoursHint('9.83')).toBe('= 9 h 50 min');
    expect(supplierHoursHint('7:20')).toBe('= 7 h 20 min');
    expect(supplierHoursHint('7,25')).toBe('= 7 h 15 min');
  });
  it('stays quiet for whole/half hours, empty and invalid text', () => {
    for (const value of ['8', '7.5', '7:30', '', 'abc', '25'])
      expect(supplierHoursHint(value)).toBe('');
  });
});

describe('B1 supplier day totals', () => {
  const rows = [
    { workerId: 'a', workDate: '2026-11-23', minutes: 600, state: 'submitted' },
    { workerId: 'a', workDate: '2026-11-23', minutes: 120, state: 'rejected' },
    { workerId: 'a', workDate: '2026-11-23', minutes: 60, state: 'approved', isSuperseded: 1 },
    { workerId: 'b', workDate: '2026-11-23', minutes: 1380, state: 'draft' },
  ];
  it('counts only hours that count toward the day', () => {
    expect(supplierDayMinutes(rows)).toEqual({ 'a|2026-11-23': 600, 'b|2026-11-23': 1380 });
  });
  it('warns above 12 h and blocks above 24 h per person-day', () => {
    const day = supplierDayMinutes(rows);
    const result = supplierDayChecks(day, '2026-11-23', [
      { workerId: 'a', minutes: 180 },
      { workerId: 'b', minutes: 120 },
      { workerId: 'c', minutes: 480 },
    ]);
    expect(result.warn).toEqual([{ workerId: 'a', minutes: 780 }]);
    expect(result.block).toEqual([{ workerId: 'b', minutes: 1500 }]);
  });
  it('checks one edited entry against the rest of its day', () => {
    expect(supplierDayLevel(600, 60).level).toBe('ok');
    expect(supplierDayLevel(600, 180)).toEqual({ level: 'warn', total: 780 });
    expect(supplierDayLevel(1400, 60)).toEqual({ level: 'block', total: 1460 });
    expect(supplierDayLevel(600, null).level).toBe('ok');
  });
});

describe('B2 copy last week', () => {
  const dayMinutes = {
    'a|2026-11-23': 480,
    'b|2026-11-23': 450,
    'b|2026-11-30': 60,
    'c|2026-11-23': 500,
  };
  it('fills only technicians without hours on the date and empty fields, never more', () => {
    const plan = supplierCopyLastWeek({
      dayMinutes,
      workDate: '2026-11-30',
      eligibleIds: ['a', 'b', 'c', 'd'],
      selectedIds: ['c'],
      workerHours: { c: '6:00' },
      hoursText: clockHoursFromMinutes,
    });
    expect(plan.sourceDate).toBe('2026-11-23');
    // b already has hours on the 30th; c was typed by hand; d had no hours last week.
    expect(plan.filled).toEqual(['a']);
    expect(plan.selectedIds).toEqual(['c', 'a']);
    expect(plan.workerHours).toEqual({ c: '6:00', a: '8:00' });
  });
  it('respects the batch limit', () => {
    const plan = supplierCopyLastWeek({
      dayMinutes,
      workDate: '2026-11-30',
      eligibleIds: ['a', 'c'],
      selectedIds: [],
      workerHours: {},
      hoursText: clockHoursFromMinutes,
      limit: 1,
    });
    expect(plan.filled).toEqual(['a']);
  });
});

describe('A6 supplier week totals', () => {
  it('groups by technician and Monday week, leaving out rows that do not count', () => {
    const totals = supplierWeekTotals([
      { workerId: 'a', workerName: 'Ana', workDate: '2026-11-23', minutes: 480, state: 'draft' },
      { workerId: 'a', workerName: 'Ana', workDate: '2026-11-29', minutes: 90, state: 'submitted' },
      { workerId: 'a', workerName: 'Ana', workDate: '2026-11-30', minutes: 60, state: 'draft' },
      { workerId: 'b', workerName: 'Bea', workDate: '2026-11-24', minutes: 30, state: 'rejected' },
    ]);
    expect(totals).toEqual([
      { workerId: 'a', workerName: 'Ana', weekStart: '2026-11-23', minutes: 570, count: 2 },
      { workerId: 'a', workerName: 'Ana', weekStart: '2026-11-30', minutes: 60, count: 1 },
    ]);
  });
});

describe('B12 supplier directory URL', () => {
  it('reads filters and the list window from the URL', () => {
    const filters = directoryFiltersFromUrl(
      new URLSearchParams(
        'directoryQ=acme&directoryProjectId=p1&directoryStatus=all&directoryLimit=120',
      ),
    );
    expect(filters).toEqual({
      search: 'acme',
      projectId: 'p1',
      supplierId: '',
      technicianId: '',
      status: 'all',
      limit: 150,
    });
    expect(directoryFiltersFromUrl(new URLSearchParams('directoryStatus=bogus')).status).toBe(
      'active',
    );
  });
  it('clamps the window to steps of 50', () => {
    expect(directoryLimitFromParam(null)).toBe(DIRECTORY_STEP);
    expect(directoryLimitFromParam('-5')).toBe(DIRECTORY_STEP);
    expect(directoryLimitFromParam('99999')).toBe(2000);
  });
  it('writes only non-default filters and keeps the other parameters', () => {
    const url = directoryUrl(
      new URL('https://x.test/app/supplier?lang=es&directoryQ=old#supplier-directory'),
      {
        search: ' ',
        projectId: '',
        supplierId: 's1',
        technicianId: '',
        status: 'active',
        limit: 100,
      },
    );
    expect(url.search).toBe('?lang=es&directorySupplierId=s1&directoryLimit=100');
    expect(url.hash).toBe('#supplier-directory');
  });
});

describe('supplier copy for the consistency fixes', () => {
  it('has every new key in EN, ES and PT', () => {
    for (const key of [
      'dayOver12',
      'dayOver24',
      'dayOver12Person',
      'dayOver24Person',
      'copyLastWeek',
      'copyLastWeekHelp',
      'copyLastWeekDone',
      'copyLastWeekDoneOne',
      'copyLastWeekNone',
      'weekTotals',
      'showMoreEntries',
    ] as const) {
      const values = (['en', 'es', 'pt'] as const).map((locale) => supplierCopy[locale][key]);
      expect(
        values.every((value) => typeof value === 'string' && value.length > 0),
        key,
      ).toBe(true);
      expect(new Set(values).size, key).toBe(3);
    }
    // "Mostrando {shown} de {count} registros" is the same in Spanish and Portuguese.
    for (const key of ['shownEntries', 'directoryShown'] as const)
      for (const locale of ['en', 'es', 'pt'] as const)
        expect(supplierCopy[locale][key]).toMatch(/\{shown\}.*\{count\}/u);
    for (const key of ['sendDraft', 'selectedDrafts', 'noDraftSelected', 'sendBackHelp'] as const) {
      const values = (['en', 'es', 'pt'] as const).map((locale) => supplierDraftCopy[locale][key]);
      expect(new Set(values).size, key).toBe(3);
    }
  });
});
