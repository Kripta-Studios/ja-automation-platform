import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  crewCopyPlan,
  crewDayWarnings,
  crewHoursInput,
  resetCrewEntryControls,
  type CrewFormControl,
} from '../../apps/portal/src/lib/portal/crew-entry-form';
import { portalText } from '../../apps/portal/src/lib/portal-i18n';

const crewPage = readFileSync('apps/portal/src/routes/app/crew/+page.svelte', 'utf8');

describe('crew form defaults after another crew action (review #6)', () => {
  it('ticks "Send for approval now" again and clears typed values and confirmations', () => {
    const controls: CrewFormControl[] = [
      { tagName: 'INPUT', type: 'hidden', name: 'requestId', value: 'old-request' },
      { tagName: 'INPUT', type: 'checkbox', name: 'workerIds', value: 'w1', checked: true },
      { tagName: 'INPUT', type: 'checkbox', name: 'submit', value: 'yes', checked: false },
      { tagName: 'INPUT', type: 'checkbox', name: 'separateWork', value: 'on', checked: true },
      {
        tagName: 'INPUT',
        type: 'checkbox',
        name: 'allowExactDuplicate',
        value: 'on',
        checked: true,
      },
      { tagName: 'INPUT', type: 'radio', name: 'mode', value: 'shared', checked: false },
      { tagName: 'INPUT', type: 'radio', name: 'mode', value: 'individual', checked: true },
      { tagName: 'INPUT', type: 'text', name: 'sharedHours', value: '8' },
      { tagName: 'INPUT', type: 'text', name: 'hours_w1', value: '7.5' },
      { tagName: 'SELECT', name: 'category', value: 'overtime' },
      { tagName: 'TEXTAREA', name: 'summary', value: 'Panel wiring' },
    ];
    resetCrewEntryControls(controls, () => 'new-request');
    const by = (name: string, value?: string) =>
      controls.find(
        (control) => control.name === name && (value ? control.value === value : true),
      )!;
    expect(by('submit').checked).toBe(true);
    expect(by('separateWork').checked).toBe(false);
    expect(by('allowExactDuplicate').checked).toBe(false);
    // Who is ticked follows the page's bound selection (reset to everyone), not this helper.
    expect(by('workerIds').checked).toBe(true);
    expect(by('mode', 'shared').checked).toBe(true);
    expect(by('mode', 'individual').checked).toBe(false);
    expect(by('sharedHours').value).toBe('');
    expect(by('hours_w1').value).toBe('');
    expect(by('category').value).toBe('regular');
    expect(by('summary').value).toBe('');
    expect(by('requestId').value).toBe('new-request');
  });

  it('the page resets to everyone selected, never to an empty selection', () => {
    const reset = crewPage.slice(crewPage.indexOf('function clearCrewEntries'));
    expect(reset.slice(0, 400)).toContain('selected = everyoneAssigned()');
    expect(reset.slice(0, 600)).toContain('resetCrewEntryControls(');
    expect(crewPage).not.toMatch(/selected = \[\];/u);
  });
});

describe('crew day warnings (CC-3)', () => {
  it('names only ticked members who already have hours that day, with the total', () => {
    const chief = [{ workerId: 'lucas', workDate: '2026-11-03', minutes: 120 }];
    const own = [
      { workerId: 'lucas', workDate: '2026-11-03', minutes: 630 },
      { workerId: 'maico', workDate: '2026-11-04', minutes: 480 },
    ];
    expect(crewDayWarnings(['lucas', 'maico', 'lucas'], '2026-11-03', chief, own)).toEqual([
      { workerId: 'lucas', minutes: 750 },
    ]);
    expect(crewDayWarnings(['maico'], '2026-11-03', chief, own)).toEqual([]);
  });

  it('reads "Lucas already has 10:30 h on 3 Nov" in every language', () => {
    const params = { name: 'Lucas', hours: '10:30', day: '3 Nov' };
    const render = (locale: 'en' | 'es' | 'pt') =>
      portalText(locale, '{name} already has {hours} h on {day}.').replace(
        /\{(\w+)\}/gu,
        (_, key: keyof typeof params) => params[key],
      );
    expect(render('en')).toBe('Lucas already has 10:30 h on 3 Nov.');
    expect(render('es')).toBe('Lucas ya tiene 10:30 h el 3 Nov.');
    expect(render('pt')).toBe('Lucas já tem 10:30 h em 3 Nov.');
  });

  it('shows members’ own hours apart, hours only, and blocks Save until confirmed', () => {
    expect(crewPage).toContain('data-crew-own-hours');
    expect(crewPage).toContain('data.memberOwnWeek');
    expect(crewPage).toMatch(/dayWarnings\.length > 0 && !separateWorkConfirmed/u);
  });
});

describe('copy the previous crew day (#51)', () => {
  it('copies equal hours as one shared value for members still on the crew', () => {
    expect(
      crewCopyPlan(
        {
          date: '2026-11-02',
          category: 'regular',
          rows: [
            { workerId: 'a', minutes: 480 },
            { workerId: 'b', minutes: 480 },
            { workerId: 'gone', minutes: 480 },
          ],
        },
        ['a', 'b', 'c'],
      ),
    ).toEqual({
      selected: ['a', 'b'],
      mode: 'shared',
      sharedMinutes: 480,
      minutesByWorker: { a: 480, b: 480 },
      category: 'regular',
    });
  });

  it('uses one value per member when the hours differ, and nothing without a source', () => {
    const plan = crewCopyPlan(
      {
        date: '2026-11-02',
        category: 'overtime',
        rows: [
          { workerId: 'a', minutes: 480 },
          { workerId: 'b', minutes: 450 },
        ],
      },
      ['b', 'a'],
    );
    expect(plan).toMatchObject({ mode: 'individual', sharedMinutes: null, selected: ['b', 'a'] });
    expect(crewCopyPlan(null, ['a'])).toBeNull();
    expect(crewCopyPlan({ date: '2026-11-02', category: 'regular', rows: [] }, ['a'])).toBeNull();
    expect(crewHoursInput(450)).toBe('7:30');
  });
});

describe('crew page polish (#38)', () => {
  it('discarding a crew draft asks inline, without the browser confirm()', () => {
    const detail = readFileSync('apps/portal/src/routes/app/crew/time/[id]/+page.svelte', 'utf8');
    expect(detail).not.toContain('confirmBeforeSubmit');
    expect(detail).toContain('data-crew-discard-confirm');
    expect(portalText('es', 'Yes, discard')).toBe('Sí, descartar');
  });

  it('asks inline instead of the browser confirm()', () => {
    expect(crewPage).not.toMatch(/window\.confirm\(/u);
    expect(crewPage).toContain('data-crew-leave-confirm');
  });

  it('day links are at least 40px, the selected day scrolls into view, Save is sticky on phone', () => {
    expect(crewPage).toMatch(/\.crew-week thead a \{[^}]*min-height: 2\.5rem/u);
    expect(crewPage).toContain("querySelector<HTMLElement>('thead th.is-selected')");
    expect(crewPage).toMatch(/\.crew-save-bar \{\s*position: sticky;/u);
  });

  it('shows the hours problem once, worded for the chosen mode', () => {
    expect(crewPage).toMatch(
      /!displayedProblem|displayedProblem && !allocationProblem && !hoursProblem/u,
    );
    expect(crewPage).toContain('!hoursOnly');
    // The raw server message must not reappear as the top notice either.
    expect(crewPage).toContain('{:else if form?.message && !hoursProblem}');
    for (const locale of ['es', 'pt'] as const) {
      expect(
        portalText(
          locale,
          'Enter the hours per member: more than 0 and up to 24, for example 7.5 or 7:30.',
        ),
      ).not.toMatch(/compartid/u);
    }
  });

  it('Back on Crew hours goes to Today, not to the same page', () => {
    const layout = readFileSync('apps/portal/src/routes/app/+layout.svelte', 'utf8');
    expect(layout).toContain("$page.route.id === '/app/crew' ? `${base}/app`");
  });
});

describe('"Entered by <chief>" on the time detail (review #31)', () => {
  it('shows the badge in the full detail view, not only in the review-only view', () => {
    const detail = readFileSync('apps/portal/src/routes/app/time/[id]/+page.svelte', 'utf8');
    const fullView = detail.slice(detail.indexOf('<main class="record-detail-page">'));
    expect(fullView).toContain('data-time-entered-by');
    expect(detail.match(/data-time-entered-by/gu)).toHaveLength(2);
  });
});
