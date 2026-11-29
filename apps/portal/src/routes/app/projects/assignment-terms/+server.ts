import { json, type RequestHandler } from '@sveltejs/kit';
import { AccessDeniedError } from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import { hasAssignmentFinanceCoverage } from '$lib/server/actions/assignment-finance';

const reply = (value: unknown, status = 200) =>
  json(value, { status, headers: { 'cache-control': 'private, no-store' } });
const isoDate = /^\d{4}-\d{2}-\d{2}$/u;

/**
 * Review 2026-11-29 (#45): before a project manager submits "Assign worker",
 * tell whether the owner's internal cost and pay terms already cover the
 * chosen dates (the only way a manager's assignment can succeed). Answers a
 * yes/no only: never a rate, amount or rule.
 */
export const GET: RequestHandler = ({ url, locals }) => {
  if (!locals.user || !locals.session) return reply({ error: 'sign_in' }, 401);
  const projectId = url.searchParams.get('projectId') ?? '';
  const workerId = url.searchParams.get('workerId') ?? '';
  const startsOn = url.searchParams.get('startsOn') ?? '';
  const endsOn = url.searchParams.get('endsOn') ?? '';
  if (
    !projectId ||
    !workerId ||
    !isoDate.test(startsOn) ||
    (endsOn && (!isoDate.test(endsOn) || endsOn < startsOn))
  )
    return reply({ error: 'invalid' }, 400);
  const context = openPortalRepository(locals);
  try {
    if (!['owner_admin', 'project_manager'].includes(context.principal.role))
      return reply({ error: 'access' }, 403);
    const projects = context.repository.listAssignedProjects(context.principal) as Array<{
      id: unknown;
      currency?: unknown;
    }>;
    const project = projects.find((candidate) => String(candidate.id) === projectId);
    if (!project) return reply({ error: 'access' }, 403);
    const currency =
      (
        context.sqlite.prepare('SELECT currency FROM project WHERE id=?').get(projectId) as
          | { currency: string }
          | undefined
      )?.currency ?? '';
    return reply({
      covered:
        Boolean(currency) &&
        hasAssignmentFinanceCoverage(
          context.sqlite,
          projectId,
          workerId,
          currency,
          startsOn,
          endsOn || undefined,
        ),
    });
  } catch (error) {
    if (error instanceof AccessDeniedError) return reply({ error: 'access' }, 403);
    throw error;
  } finally {
    context.sqlite.close();
  }
};
