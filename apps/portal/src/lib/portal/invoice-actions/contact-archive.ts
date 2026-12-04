import { base } from '$app/paths';
import { writable } from 'svelte/store';

/**
 * Contact archive and restore (plan 04 section 9.2): the row stays, `archived_at` is set or
 * cleared, and each change is audited (`client_contact.archive` / `client_contact.restore`)
 * by POST /app/api/invoices/contacts/[contactId] `{ action }`. No confirmation dialog: the
 * 10-second Undo replaces it.
 */
export type ContactArchiveAction = 'archiveClientContact' | 'restoreClientContact';

/** Bumped after every archive or restore, so "Show archived (n)" lists reload. */
export const contactArchiveVersion = writable(0);

export type ContactArchiveResult = {
  ok: boolean;
  message: string;
  /** Projects whose billing setup still points to the archived contact. */
  inUseProjects: number;
};

export async function changeContactArchive(
  action: ContactArchiveAction,
  contactId: string,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  return (await changeContactArchiveResult(action, contactId, fetcher)).ok;
}

export async function changeContactArchiveResult(
  action: ContactArchiveAction,
  contactId: string,
  fetcher: typeof fetch = fetch,
): Promise<ContactArchiveResult> {
  try {
    const response = await fetcher(`${base}/app/api/invoices/contacts/${encodeURIComponent(contactId)}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ action: action === 'archiveClientContact' ? 'archive' : 'restore' }),
    });
    const body = (await response.json().catch(() => null)) as
      | { success?: boolean; message?: string; inUseProjects?: unknown }
      | null;
    const ok = response.ok && body?.success !== false;
    if (ok) contactArchiveVersion.update((value) => value + 1);
    const inUse = Number(body?.inUseProjects ?? 0);
    return {
      ok,
      message: typeof body?.message === 'string' ? body.message : '',
      inUseProjects: Number.isSafeInteger(inUse) && inUse > 0 ? inUse : 0,
    };
  } catch {
    return { ok: false, message: '', inUseProjects: 0 };
  }
}

export type ArchivedContact = { id: string; name: string; email: string; role: string };

/** GET /app/api/invoices/contacts?clientId=&archived=1 -> the archived contacts of one client. */
export async function loadArchivedContacts(
  clientId: string,
  fetcher: typeof fetch = fetch,
): Promise<{ contacts: ArchivedContact[]; supported: boolean } | null> {
  try {
    const response = await fetcher(
      `${base}/app/api/invoices/contacts?${new URLSearchParams({ clientId, archived: '1' })}`,
      { headers: { accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' },
    );
    if (!response.ok) return null;
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || body.success === false) return null;
    const rows = Array.isArray(body.contacts) ? (body.contacts as Array<Record<string, unknown>>) : [];
    return {
      supported: body.archiveSupported !== false,
      contacts: rows
        .filter((row) => row && typeof row === 'object' && typeof row.id === 'string')
        .map((row) => ({
          id: String(row.id),
          name: String(row.name ?? ''),
          email: String(row.email ?? ''),
          role: String(row.role ?? ''),
        })),
    };
  } catch {
    return null;
  }
}

/** Splits a client's contacts into active and archived (archived rows carry `archived_at`). */
export function splitArchived<T extends Record<string, unknown>>(
  rows: readonly T[],
): { active: T[]; archived: T[] } {
  const archived = rows.filter((row) => Boolean(row.archived_at ?? row.archivedAt));
  return { active: rows.filter((row) => !(row.archived_at ?? row.archivedAt)), archived };
}

/** How long the Undo toast stays (plan 04 section 9.2). */
export const UNDO_TOAST_MS = 10_000;
