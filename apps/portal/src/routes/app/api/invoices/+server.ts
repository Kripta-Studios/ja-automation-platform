import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { filterInvoicesForList, includeCancelledFromQuery, invoiceReplacementStates } from '@ja/database';
import { deny, gate, headers, idSchema, withContext } from './lifecycle-http';

/**
 * Invoice list with cancelled invoices hidden by default (plan 04, 13.3). `?cancelled=show`
 * (or `?includeCancelled=1`) brings them back; `cancelledCount` feeds the "Show cancelled"
 * chip. Each row carries "Replaces / Replaced by" and the "Cancelled, not replaced yet" flag.
 * Same readers as the billing list: Owner, Finance, Auditor (read only).
 */
export const GET: RequestHandler = ({ locals, url }) => {
  const { correlationId, refused } = gate(locals, ['owner_admin', 'finance_admin', 'auditor_read_only'], null);
  if (refused) return refused;
  const projectParam = url.searchParams.get('projectId');
  const projectId = projectParam === null ? null : idSchema.safeParse(projectParam);
  if (projectId && !projectId.success) return deny(400, correlationId);
  return withContext(locals, correlationId, 'Invoice list', 'The invoices could not be loaded.', (context) => {
    const all = context.repository
      .listInvoices(context.principal)
      .filter((row) => !projectId || row.project_id === projectId.data);
    const { rows, cancelledCount } = filterInvoicesForList(all, {
      includeCancelled: includeCancelledFromQuery(url.searchParams),
    });
    const links = invoiceReplacementStates(
      context.sqlite,
      rows.map((row) => ({ id: String(row.id), state: String(row.state) })),
    );
    return json(
      {
        success: true,
        cancelledCount,
        invoices: rows.map((row) => ({ ...row, cancelled: row.state === 'void', ...links.get(String(row.id)) })),
      },
      { headers },
    );
  });
};
