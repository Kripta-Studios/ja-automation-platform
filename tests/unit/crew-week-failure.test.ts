import { describe, expect, it } from 'vitest';
import { AccessDeniedError, ConflictError, ValidationError } from '@ja/database';
import { _crewWeekFailure } from '../../apps/portal/src/routes/app/crew/+page.server';

const cell = {
  workerId: 'worker-1',
  workerName: 'Maico Lubawski',
  workDate: '2026-11-24',
  category: 'regular',
};
const withCell = <T extends Error>(error: T) => Object.assign(error, { crewWeekCell: cell });
const data = (failure: unknown) => failure as { status: number; data: Record<string, unknown> };

describe('crew Whole week refusals', () => {
  it('names the person and day for the 24 h cap', () => {
    const failure = data(
      _crewWeekFailure(
        withCell(new ValidationError('A worker cannot enter more than 1440 minutes per day')),
        { projectId: 'p', weekStart: '2026-11-23', intent: 'save' },
      ),
    );
    expect(failure.status).toBe(409);
    expect(failure.data).toMatchObject({
      operation: 'saveWeek',
      messageKey: 'problem.crew.dailyCapExceeded',
      messageParams: { worker: 'Maico Lubawski', date: '2026-11-24' },
      cell,
    });
  });

  it('maps a locked or changed cell to the named crew refusal', () => {
    const failure = data(
      _crewWeekFailure(
        withCell(new ConflictError('Only an unlocked never-submitted time draft can change')),
        {},
      ),
    );
    expect(failure.data).toMatchObject({
      messageKey: 'problem.crew.batchWorkerBlockedNamed',
      messageParams: { worker: 'Maico Lubawski' },
      cell,
    });
  });

  it('keeps delegation, stale-week and nothing-to-send problems specific', () => {
    expect(
      data(
        _crewWeekFailure(
          withCell(new AccessDeniedError('Active project crew delegation required')),
          {},
        ),
      ).data,
    ).toMatchObject({ code: 'CREW_DELEGATION_NOT_ACTIVE', cell });
    expect(
      data(_crewWeekFailure(new ConflictError('Crew week changed. Reload it before saving.'), {}))
        .data,
    ).toMatchObject({ messageKey: 'problem.crew.weekChanged' });
    expect(
      data(_crewWeekFailure(new ValidationError('There are no draft hours to send this week'), {}))
        .data,
    ).toMatchObject({ messageKey: 'problem.crew.weekNothingToSend' });
    expect(
      data(_crewWeekFailure(withCell(new ConflictError('Identical time entry already exists')), {}))
        .data,
    ).toMatchObject({ messageKey: 'problem.crew.weekDuplicate', cell });
  });
});
