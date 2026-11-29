import { describe, expect, it, vi } from 'vitest';

// AUD-5: the subcontractor settlement export must check the role before it
// validates the query, so a read-only role gets 403 instead of a 400 that
// describes the expected input.
const state = vi.hoisted(() => ({ role: 'auditor_read_only', close: vi.fn() }));

vi.mock('$lib/server/portal-repository', () => ({
  openPortalRepository: () => ({
    principal: { role: state.role, userId: 'user-1', sessionId: 'session-1' },
    sqlite: {
      prepare: () => ({ get: () => ({ expires_at: '2099-01-01T00:00:00.000Z' }) }),
      close: state.close,
    },
    repository: {},
    close: state.close,
  }),
}));

import { GET } from '../../apps/portal/src/routes/app/finance/subcontractors/export/+server';

function event(query: string) {
  return {
    locals: { user: { id: 'user-1' }, session: { id: 'session-1' } },
    url: new URL(`http://localhost/app/finance/subcontractors/export?${query}`),
  } as never;
}

async function status(query: string): Promise<number> {
  try {
    await GET(event(query));
    return 200;
  } catch (failure) {
    return (failure as { status?: number }).status ?? 500;
  }
}

describe('subcontractor settlement export access order', () => {
  it('answers 403 to the auditor even when the payee is missing', async () => {
    state.role = 'auditor_read_only';
    expect(await status('format=csv&week=2026-W46')).toBe(403);
    expect(await status('format=csv')).toBe(403);
  });

  it('still answers 400 to finance when the payee is missing', async () => {
    state.role = 'finance_admin';
    expect(await status('format=csv&week=2026-W46')).toBe(400);
  });
});
