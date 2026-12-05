import { describe, expect, it, vi } from 'vitest';
import { MailIdentityRepository } from '@ja/database';
import { accessActions } from '../../apps/portal/src/lib/server/actions/access-actions';

vi.mock('$lib/server/portal-repository', () => ({
  openPortalRepository: () => ({ principal: { role: 'owner_admin' }, sqlite: { close: vi.fn() } }),
}));

function ownerEvent(action: string, fields: Record<string, string>) {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.set(name, value);
  return {
    params: { section: 'projects' },
    locals: {
      correlationId: 'access-precheck-qa',
      user: { email: 'antonny.luty@j-aautomation.com', role: 'owner_admin' },
      session: { id: 'session-1' },
    },
    request: new Request(`https://example.test/app/projects?/${action}`, {
      method: 'POST',
      body,
    }),
  } as never;
}

describe('owner access prechecks', () => {
  it('points to a mismatched confirmation and preserves the intended role and reason', async () => {
    const result = await accessActions.changeMailboxRole(
      ownerEvent('changeMailboxRole', {
        portalUserId: '00000000-0000-4000-8000-000000000001',
        email: 'worker@example.test',
        confirmation: 'other@example.test',
        role: 'project_manager',
        reason: 'New project responsibility',
      }),
    );
    expect(result).toMatchObject({
      status: 400,
      data: {
        code: 'ACCESS_ROLE_CHANGE_FIELDS_INVALID',
        actionName: 'changeMailboxRole',
        values: { role: 'project_manager', reason: 'New project responsibility' },
        fieldErrors: { confirmation: ['problem.access.confirmationMismatch'] },
        remedies: [{ id: 'review_user_access' }],
      },
    });
  });

  it('allows confirmed offboarding without a note while preserving the mailbox', async () => {
    const offboard = vi
      .spyOn(MailIdentityRepository.prototype, 'offboardPortalUser')
      .mockImplementation(() => {});
    try {
      const result = await accessActions.deprovisionMailboxUser(
        ownerEvent('deprovisionMailboxUser', {
          portalUserId: '00000000-0000-4000-8000-000000000001',
          email: 'worker@example.test',
          confirmation: 'worker@example.test',
          mailbox: 'keep',
        }),
      );
      expect(result).toMatchObject({
        success: true,
        actionName: 'deprovisionMailboxUser',
        mailboxOutcome: 'kept',
      });
      expect(offboard).toHaveBeenCalledWith(
        expect.objectContaining({ role: 'owner_admin' }),
        '00000000-0000-4000-8000-000000000001',
        'worker@example.test',
        '',
      );
    } finally {
      offboard.mockRestore();
    }
  });
});
