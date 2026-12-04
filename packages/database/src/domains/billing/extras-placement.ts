import type { DatabaseSync } from 'node:sqlite';

/**
 * Which invoice carries per diem and allowances (owner answer 14, 2026-12-04).
 *
 * - Expenses on the same invoice (or no separate expense stream): the hours invoice, as before.
 * - Expenses on a separate invoice: the expenses invoice by default, or the hours invoice when the
 *   project says so (billing setup revision `config_json.extrasPlacement = 'hours'`, written only
 *   when 'hours' so older request hashes stay equal) or one invoice says so (draft snapshot
 *   `extrasPlacement`: 'setting' | 'hours' | 'expenses', sent by New invoice as `extrasOn`).
 *
 * Lines keep the same source type, source id format and snapshot keys on either stream, so the
 * project-wide duplicate guard (`billedUnits`) holds across streams: a day billed on any live
 * invoice of the project is skipped everywhere. They are never taxed (tax is on hours only).
 */
export type ExtrasPlacement = 'hours' | 'expenses';
export type ExtrasOn = 'setting' | ExtrasPlacement;
export const EXTRAS_ON_VALUES: readonly ExtrasOn[] = ['setting', 'hours', 'expenses'];

export const isExtrasOn = (value: unknown): value is ExtrasOn =>
  value === 'setting' || value === 'hours' || value === 'expenses';

/** The project's own placement (latest billing setup revision), default the expenses invoice. */
export function projectExtrasPlacement(sqlite: DatabaseSync, projectId: string): ExtrasPlacement {
  const row = sqlite
    .prepare(
      `SELECT json_extract(config_json,'$.extrasPlacement') placement
         FROM project_billing_setup_revision WHERE project_id=? ORDER BY version DESC LIMIT 1`,
    )
    .get(projectId) as { placement: string | null } | undefined;
  return row?.placement === 'hours' ? 'hours' : 'expenses';
}

/** True when an enabled separate expense stream of the project covers part of these dates. */
export function extrasSeparateStreams(
  sqlite: DatabaseSync,
  projectId: string,
  periodStart: string,
  periodEnd: string,
): boolean {
  return Boolean(
    sqlite
      .prepare(
        `SELECT 1 FROM billing_rule WHERE project_id=? AND enabled=1 AND stream_type='expense'
           AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?) LIMIT 1`,
      )
      .get(projectId, periodEnd, periodStart),
  );
}

/**
 * What an invoice row says about its own placement: its snapshot value, or 'legacy' for an
 * approved/issued invoice made before placement existed (it was priced with the extras on the
 * hours invoice and must keep that calculation), or null (no row, or a draft without a value).
 */
export function invoiceExtrasOn(
  sqlite: DatabaseSync,
  invoiceId: string | null | undefined,
): ExtrasOn | 'legacy' | null {
  if (!invoiceId) return null;
  const row = sqlite
    .prepare(`SELECT state,snapshot_json FROM invoice WHERE id=?`)
    .get(invoiceId) as { state: string; snapshot_json: string | null } | undefined;
  if (!row) return null;
  let stored: unknown;
  try {
    stored = row.snapshot_json ? (JSON.parse(row.snapshot_json) as Record<string, unknown>).extrasPlacement : undefined;
  } catch {
    stored = undefined;
  }
  if (isExtrasOn(stored)) return stored;
  return row.state === 'draft' || !row.snapshot_json ? null : 'legacy';
}
