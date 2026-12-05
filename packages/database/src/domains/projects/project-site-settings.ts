import type { DatabaseSync } from 'node:sqlite';
import { assertOfficeForClient, clientOfficesAvailable } from '../clients/client-offices.ts';

export type ProjectSiteInput = Readonly<{
  onsiteManager?: string | null;
  siteLocation?: string | null;
  onsiteContactId?: string | null;
  /** Office of the client the project's invoices go to (migration 0104); null = client address. */
  clientOfficeId?: string | null;
}>;

/** Optional operating-site information is independent of the bill-to client. */
export function projectSiteSettings(
  sqlite: DatabaseSync,
  clientId: string,
  input: ProjectSiteInput,
  existing: Record<string, unknown>,
  validation: (message: string) => never,
): Array<[string, string | null]> {
  const text = (value: string | null | undefined, key: string, label: string, max: number) => {
    if (value === undefined) return (existing[key] as string | null | undefined) ?? null;
    const normalized = value?.trim() || null;
    if (normalized && normalized.length > max) return validation(`${label} is too long`);
    return normalized;
  };
  const contactId = text(input.onsiteContactId, 'onsite_contact_id', 'On-site contact', 100);
  if (
    contactId &&
    !sqlite
      .prepare('SELECT 1 FROM client_contact WHERE id=? AND client_id=?')
      .get(contactId, clientId)
  )
    return validation('On-site contact must belong to the project client');
  const settings: Array<[string, string | null]> = [
    ['onsite_manager', text(input.onsiteManager, 'onsite_manager', 'On-site manager', 200)],
    ['site_location', text(input.siteLocation, 'site_location', 'Site location', 500)],
    ['onsite_contact_id', contactId],
  ];
  // Office (migration 0104): absent on an older schema, which then behaves as before.
  if (!clientOfficesAvailable(sqlite)) return settings;
  const currentOfficeId = (existing.client_office_id as string | null | undefined) ?? null;
  const officeId =
    input.clientOfficeId === undefined
      ? currentOfficeId
      : assertOfficeForClient(
          sqlite,
          input.clientOfficeId?.trim() || null,
          clientId,
          currentOfficeId,
          validation,
        );
  return [...settings, ['client_office_id', officeId]];
}
