import { activeClientContactSql, clientOfficesAvailable, resolveBillTo, type InvoiceRecipients } from '@ja/database';
import type { openPortalRepository } from './portal-repository';

type Context = ReturnType<typeof openPortalRepository>;

/**
 * "Bill to" on New invoice (R3, plan 04 section 10.3): the project office, the other active
 * offices of the client, the client's contacts and, for every office choice, who receives the
 * invoice by default. Finance-only screen; the route has already authorized the caller.
 */
export type QuickInvoiceBillTo = {
  clientName: string;
  projectOfficeId: string | null;
  offices: Array<{ id: string; name: string; address: string; archived: boolean }>;
  contacts: Array<{ id: string; name: string; email: string; officeId: string | null }>;
  /** Default recipients per office choice: 'project' (no change), '' (no office) or an office id. */
  defaults: Record<string, { officeName: string | null; address: string | null; to: string[]; names: string[] }>;
};

export function quickInvoiceBillTo(
  context: Context,
  projectId: string,
  billingRuleId: string | null,
): QuickInvoiceBillTo | null {
  const { sqlite } = context;
  if (!clientOfficesAvailable(sqlite)) return null;
  const project = sqlite
    .prepare(
      `SELECT p.client_id,p.client_office_id,c.display_name,c.legal_name,c.billing_email,c.billing_address
         FROM project p JOIN client c ON c.id=p.client_id WHERE p.id=?`,
    )
    .get(projectId) as
    | {
        client_id: string;
        client_office_id: string | null;
        display_name: string | null;
        legal_name: string;
        billing_email: string | null;
        billing_address: string | null;
      }
    | undefined;
  if (!project) return null;
  const rule = billingRuleId
    ? (sqlite
        .prepare('SELECT billing_contact_id,recipient_email FROM billing_rule WHERE id=? AND project_id=?')
        .get(billingRuleId, projectId) as
        | { billing_contact_id: string | null; recipient_email: string | null }
        | undefined)
    : undefined;
  const offices = (
    sqlite
      .prepare(
        'SELECT id,name,billing_address,archived_at FROM client_office WHERE client_id=? ORDER BY lower(name)',
      )
      .all(project.client_id) as Array<{
      id: string;
      name: string;
      billing_address: string;
      archived_at: string | null;
    }>
  )
    // Archived offices are not offered, except the one the project still points to.
    .filter((office) => !office.archived_at || office.id === project.client_office_id)
    .map((office) => ({
      id: office.id,
      name: office.name,
      address: office.billing_address,
      archived: Boolean(office.archived_at),
    }));
  const contacts = (
    sqlite
      .prepare(
        `SELECT id,name,email,office_id FROM client_contact
          WHERE client_id=? AND email IS NOT NULL AND trim(email)<>''${activeClientContactSql(sqlite)} ORDER BY name`,
      )
      .all(project.client_id) as Array<{ id: string; name: string; email: string; office_id: string | null }>
  ).map((row) => ({ id: row.id, name: row.name, email: row.email.toLowerCase(), officeId: row.office_id }));
  const resolve = (choice: { officeId?: string | null; recipients?: InvoiceRecipients }) => {
    const resolved = resolveBillTo(sqlite, {
      clientId: project.client_id,
      projectOfficeId: project.client_office_id,
      billingContactId: rule?.billing_contact_id ?? null,
      recipientEmail: rule?.recipient_email ?? null,
      clientBillingEmail: project.billing_email,
      choice,
    });
    return {
      officeName: resolved.officeName,
      address: resolved.officeAddress ?? project.billing_address,
      to: resolved.recipients.to,
      names: resolved.recipientNames,
    };
  };
  const defaults: QuickInvoiceBillTo['defaults'] = { project: resolve({}), '': resolve({ officeId: null }) };
  for (const office of offices) defaults[office.id] = resolve({ officeId: office.id });
  return {
    clientName: project.display_name || project.legal_name,
    projectOfficeId: project.client_office_id,
    offices,
    contacts,
    defaults,
  };
}
