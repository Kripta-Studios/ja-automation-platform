import { error, fail } from '@sveltejs/kit';
import { AccessDeniedError, ConflictError, OwnerTimeControls, ValidationError } from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params, url }) => {
  if (locals.user?.role !== 'owner_admin') error(403);
  const context = openPortalRepository(locals);
  try {
    const settlement = new OwnerTimeControls(context.sqlite).settlementReopenPreview(
      context.principal,
      params.id,
    );
    const language = url.searchParams.get('lang');
    const locale = language === 'es' || language === 'pt' ? language : 'en';
    const candidate = url.searchParams.get('time') ?? '';
    const entryId =
      candidate &&
      context.sqlite
        .prepare(
          'SELECT 1 FROM time_entry WHERE id=? AND worker_id=? AND project_id=? AND work_date BETWEEN ? AND ?',
        )
        .get(
          candidate,
          settlement.target.worker_id,
          settlement.target.project_id,
          settlement.target.period_start,
          settlement.target.period_end,
        )
        ? candidate
        : null;
    return { settlement, id: params.id, locale, entryId };
  } catch (caught) {
    if (caught instanceof AccessDeniedError) error(403);
    if (caught instanceof ValidationError) error(404);
    throw caught;
  } finally {
    context.sqlite.close();
  }
};

export const actions: Actions = {
  default: async ({ request, locals, params }) => {
    if (locals.user?.role !== 'owner_admin') error(403);
    const input = await request.formData();
    const context = openPortalRepository(locals);
    try {
      const result = new OwnerTimeControls(context.sqlite).reopenSettlement(context.principal, {
        settlementId: params.id,
        fingerprint: String(input.get('fingerprint') ?? ''),
        reason: String(input.get('reason') ?? ''),
        confirmed: input.get('confirmed') === 'yes',
      });
      return { result: 'saved' as const, count: result.count };
    } catch (caught) {
      if (caught instanceof AccessDeniedError) error(403);
      if (caught instanceof ConflictError) return fail(409, { result: 'stale' as const });
      if (caught instanceof ValidationError) return fail(400, { result: 'invalid' as const });
      throw caught;
    } finally {
      context.sqlite.close();
    }
  },
};
