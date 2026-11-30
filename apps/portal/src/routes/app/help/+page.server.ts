import { redirect } from '@sveltejs/kit';
import { AccessDeniedError, assertLiveSession } from '@ja/database';
import { base } from '$app/paths';
import { manualRevision, manualsForPersona, personaForPrincipal } from '$lib/server/manual-catalog';
import { availableOwnerTutorial } from '$lib/server/owner-tutorial';
import { openPortalRepository } from '$lib/server/portal-repository';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, parent }) => {
  if (!locals.user || !locals.session) redirect(303, `${base}/app/login?reason=access-revoked`);

  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    assertLiveSession(context.sqlite, context.principal, AccessDeniedError);
  } catch {
    context?.sqlite.close();
    redirect(303, `${base}/app/login?reason=access-revoked`);
  }

  try {
    const { locale } = await parent();
    const persona = personaForPrincipal(context.sqlite, context.principal);
    return {
      locale,
      revision: manualRevision,
      user: {
        name: locals.user.name,
        persona,
        workforceProfile:
          persona === 'supplier-coordinator'
            ? 'supplier_coordinator'
            : persona === 'external-technician'
              ? 'external_technician'
              : undefined,
        role: context.principal.role,
      },
      // Browser review 2026-11-30: the crew chief manual only for workers who lead a crew
      // (have or had a crew delegation as chief); other workers see their own manual.
      manuals: manualsForPersona(persona).filter(
        (manual) =>
          manual.id !== 'bbs-chief-manual' ||
          persona !== 'worker' ||
          Boolean(
            context.sqlite
              .prepare('SELECT 1 FROM crew_leader_grant WHERE chief_user_id=? LIMIT 1')
              .get(context.principal.userId),
          ),
      ),
      ownerTutorial: persona === 'owner' ? availableOwnerTutorial() : null,
    };
  } finally {
    context.sqlite.close();
  }
};
