import { error, redirect } from '@sveltejs/kit';
import { AccessDeniedError, assertLiveSession } from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import { invoiceSourceHolders } from '$lib/server/invoice-source-holders';
import { splitUnbilledSources, unbilledSourceBucket } from '$lib/portal/home-inbox';
import { includesArchivedProjectHistory } from '$lib/portal/project-visibility';
import { homeProjectFinance } from '$lib/server/home-project-finance';
import type { PageServerLoad } from './$types';

type Source = Record<string, unknown>;
type Project = { id: string; name: string; project_number: string; status: string };
export const load: PageServerLoad = ({ locals, url }) => {
  if (!locals.user || !locals.session) redirect(303, '/j-aautomation/app/login');
  const context = openPortalRepository(locals);
  const { principal, sqlite, v3 } = context;
  try {
    try {
      assertLiveSession(sqlite, principal, AccessDeniedError);
    } catch {
      error(401, 'Live authenticated session required');
    }
    if (!['owner_admin', 'finance_admin', 'auditor_read_only'].includes(principal.role))
      error(403, 'Finance access required');
    const projectId = url.searchParams.get('project');
    const home = url.searchParams.get('scope') === 'home';
    const currencyFilter = url.searchParams.get('currency');
    const includeArchived = includesArchivedProjectHistory(url.searchParams);
    const holders = invoiceSourceHolders(sqlite, projectId ? new Set([projectId]) : undefined);
    const projectName = sqlite.prepare('SELECT name,project_number FROM project WHERE id=?');
    const nameFor = (id: string) => {
      const row = projectName.get(id) as Pick<Project, 'name' | 'project_number'>;
      return [row.project_number, row.name].filter(Boolean).join(' · ');
    };
    if (projectId) {
      if (!projectName.get(projectId)) error(404, 'Project not found');
      const finance = v3.projectFinance(principal, projectId);
      const sources = finance.approvedUnbilledSources as Source[];
      const workerNames = new Map(
        (
          sqlite
            .prepare('SELECT id,name FROM user WHERE id IN (SELECT value FROM json_each(?))')
            .all(
              JSON.stringify([
                ...new Set(sources.map((source) => source.workerId).filter(Boolean)),
              ]),
            ) as Array<{ id: string; name: string }>
        ).map((row) => [row.id, row.name]),
      );
      const descriptions = new Map(
        (
          sqlite
            .prepare(
              'SELECT id,name label FROM project_milestone WHERE project_id=? UNION ALL SELECT id,trim(vendor || char(32) || description) label FROM expense WHERE project_id=?',
            )
            .all(projectId, projectId) as { id: string; label: string }[]
        ).map((row) => [row.id, row.label]),
      );
      return {
        kind: 'project' as const,
        name: nameFor(projectId),
        projectId,
        currency: String(finance.currency),
        total: splitUnbilledSources(sources, holders).readyMinor,
        sources: sources
          .filter((source) => unbilledSourceBucket(source, holders) === 'ready')
          .map((source) => ({
            id: String(source.sourceId),
            type: String(source.sourceType),
            day: String(source.workDate ?? source.spentOn ?? source.dueOn ?? ''),
            worker: workerNames.get(String(source.workerId)) ?? '',
            description: descriptions.get(String(source.sourceId)) ?? '',
            amount: String(source.amountMinor),
          }))
          .sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id)),
      };
    }
    const projects = home
      ? context.repository
          .listAssignedProjects(principal)
          .filter((row) => ['active', 'paused', 'closing'].includes(String(row.status)))
          .map((project) => {
            const id = String(project.id);
            const finance = homeProjectFinance(context, id);
            return {
              projectId: id,
              currency: String(project.currency),
              approvedUnbilledSources: finance.approvedUnbilledSources ?? [],
            };
          })
      : v3.financePortfolio(principal, undefined, undefined, {
          includeArchived,
          unbilledOnly: true,
        }).projects;
    const groups = new Map<
      string,
      { total: bigint; projects: { id: string; name: string; amount: string }[] }
    >();
    for (const project of projects) {
      const currency = String(project.currency);
      if (currencyFilter && currency !== currencyFilter) continue;
      const amount = splitUnbilledSources(
        project.approvedUnbilledSources as Source[],
        holders,
      ).readyMinor;
      if (amount === '0' || (home && BigInt(amount) < 0n)) continue;
      const id = String(project.projectId);
      const group = groups.get(currency) ?? { total: 0n, projects: [] };
      group.total += BigInt(amount);
      group.projects.push({ id, name: nameFor(id), amount });
      groups.set(currency, group);
    }
    return {
      kind: 'portfolio' as const,
      groups: [...groups].map(([currency, group]) => ({
        currency,
        total: group.total.toString(),
        projects: group.projects,
      })),
    };
  } finally {
    sqlite.close();
  }
};
