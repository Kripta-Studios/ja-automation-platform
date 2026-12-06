import { error, redirect } from '@sveltejs/kit';
import { AccessDeniedError, assertLiveSession } from '@ja/database';
import { canManageBilling } from '@ja/domain';
import { openPortalRepository } from '$lib/server/portal-repository';
import { invoiceSourceHolders } from '$lib/server/invoice-source-holders';
import { splitUnbilledSources, unbilledSourceBucket } from '$lib/portal/home-inbox';
import { includesArchivedProjectHistory } from '$lib/portal/project-visibility';
import type { PageServerLoad } from './$types';

type Source = Record<string, unknown>;
type Rate = {
  category: string;
  minutes: number;
  rateMinor: string | null;
  rateBasis: string | null;
};

type ReadyRule = {
  id: string;
  project_id: string;
  currency: string;
  stream_type: string;
  include_expenses: number;
  effective_from: string;
  effective_to: string | null;
};

function readyProject(
  id: string,
  name: string,
  currency: string,
  records: Source[],
  holders: ReadonlyMap<string, string>,
  rules: ReadyRule[],
) {
  const sources = records
    .filter((source) => unbilledSourceBucket(source, holders) === 'ready')
    .map((source) => {
      const rates = (source.rates ?? []) as Rate[];
      const day = String(source.workDate ?? source.spentOn ?? source.dueOn ?? '');
      const type = String(source.sourceType);
      const eligibleRuleIds = rules
        .filter(
          (rule) =>
            rule.currency === currency &&
            ((type === 'milestone' && !day) || (rule.effective_from <= day &&
            (!rule.effective_to || rule.effective_to >= day))) &&
            (type === 'milestone' ? rule.stream_type === 'milestone'
              : type === 'time' || type === 'minimum_top_up'
              ? rule.stream_type === 'labor'
              : type === 'expense' &&
                (rule.stream_type === 'expense' ||
                  (rule.stream_type === 'labor' && rule.include_expenses === 1))),
        )
        .map((rule) => rule.id);
      return {
        version: Number(source.sourceVersion),
        eligibleRuleIds,
        canSelectForInvoice: Number.isSafeInteger(Number(source.sourceVersion)) && Number(source.sourceVersion) > 0 && eligibleRuleIds.length > 0,
        undatedRuleStarts: !day && type === 'milestone'
          ? Object.fromEntries(rules.filter(rule => eligibleRuleIds.includes(rule.id)).map(rule => [rule.id, rule.effective_from]))
          : undefined,
        id: String(source.sourceId),
        type,
        day,
        worker: String(source.worker ?? ''),
        workerId: String(source.workerId ?? ''),
        description: String(source.description ?? ''),
        amount: String(source.amountMinor),
        category: String(source.category ?? ''),
        minutes: rates.length ? rates.reduce((sum, rate) => sum + rate.minutes, 0) : null,
        rates,
        quantity: source.quantity == null ? null : Number(source.quantity),
        unitAmountMinor: source.unitAmountMinor == null ? null : String(source.unitAmountMinor),
        receiptCurrency: String(source.receiptCurrency ?? ''),
        receiptAmountMinor:
          source.receiptAmountMinor == null ? null : String(source.receiptAmountMinor),
      };
    })
    .sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
  const dated = sources.filter((source) => source.day);
  return {
    id,
    name,
    currency,
    sources,
    amount: splitUnbilledSources(records, holders).readyMinor,
    periodStart: dated[0]?.day ?? '',
    periodEnd: dated.at(-1)?.day ?? '',
  };
}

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
    const canCreateInvoice = canManageBilling(principal);
    if (!canCreateInvoice && principal.role !== 'auditor_read_only')
      error(403, 'Finance access required');
    const projectId = url.searchParams.get('project');
    const editId = url.searchParams.get('editSource');
    const editType = url.searchParams.get('sourceType');
    if (editId !== null || editType !== null) {
      if (principal.role !== 'owner_admin') error(403, 'Owner access required');
      if (!editId || !projectId || (editType !== 'time' && editType !== 'expense'))
        error(404, 'Ready record not found');
    }
    const home = url.searchParams.get('scope') === 'home';
    const currencyFilter = url.searchParams.get('currency');
    const includeArchived = includesArchivedProjectHistory(url.searchParams);
    const holders = invoiceSourceHolders(sqlite, projectId ? new Set([projectId]) : undefined);
    const canManageSources = principal.role === 'owner_admin';
    const rules = sqlite
      .prepare(
        'SELECT id,project_id,currency,stream_type,include_expenses,effective_from,effective_to FROM billing_rule WHERE enabled=1 AND (? IS NULL OR project_id=?) ORDER BY effective_from DESC,id',
      )
      .all(projectId, projectId) as ReadyRule[];
    const rulesByProject = new Map<string, ReadyRule[]>();
    for (const rule of rules) {
      const group = rulesByProject.get(rule.project_id);
      if (group) group.push(rule);
      else rulesByProject.set(rule.project_id, [rule]);
    }
    const details = { includeReadyDetails: true };
    const projectName = (number: unknown, name: unknown) =>
      [number, name].filter(Boolean).join(' · ');
    if (projectId) {
      const project = sqlite
        .prepare('SELECT name,project_number FROM project WHERE id=?')
        .get(projectId) as { name: string; project_number: string } | undefined;
      if (!project) error(404, 'Project not found');
      const finance = v3.projectFinance(principal, projectId, undefined, undefined, details);
      const breakdown = readyProject(
        projectId,
        projectName(project.project_number, project.name),
        finance.currency,
        finance.approvedUnbilledSources,
        holders,
        rulesByProject.get(projectId) ?? [],
      );
      const editIndex = editId ? breakdown.sources.findIndex(row => row.id === editId && row.type === editType) : -1;
      if (editId && editIndex < 0) error(404, 'Ready record not found for this project');
      return {
        kind: 'project' as const,
        editIndex,
        canCreateInvoice,
        canManageSources,
        projectId,
        total: breakdown.amount,
        ...breakdown,
      };
    }
    const projects = home
      ? context.repository
          .listAssignedProjects(principal)
          .filter(
            (row) =>
              ['active', 'paused', 'closing'].includes(String(row.status)) &&
              (!currencyFilter || row.currency === currencyFilter),
          )
          .map((project) => {
            const id = String(project.id);
            return {
              projectId: id,
              projectName: project.name,
              projectNumber: project.project_number,
              currency: project.currency,
              approvedUnbilledSources: v3.projectFinance(
                principal,
                id,
                undefined,
                undefined,
                details,
              ).approvedUnbilledSources,
            };
          })
      : v3.financePortfolio(principal, undefined, undefined, {
          includeArchived,
          unbilledOnly: true,
          ...details,
        }).projects;
    const groups = new Map<
      string,
      { total: bigint; projects: ReturnType<typeof readyProject>[] }
    >();
    for (const project of projects) {
      const currency = String(project.currency);
      if (currencyFilter && currency !== currencyFilter) continue;
      const breakdown = readyProject(
        String(project.projectId),
        projectName(project.projectNumber, project.projectName),
        currency,
        project.approvedUnbilledSources as Source[],
        holders,
        rulesByProject.get(String(project.projectId)) ?? [],
      );
      const amount = BigInt(breakdown.amount);
      if (amount === 0n || (home && amount < 0n)) continue;
      const group = groups.get(currency) ?? { total: 0n, projects: [] };
      group.total += amount;
      group.projects.push(breakdown);
      groups.set(currency, group);
    }
    return {
      kind: 'portfolio' as const,
      canCreateInvoice,
      canManageSources,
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
