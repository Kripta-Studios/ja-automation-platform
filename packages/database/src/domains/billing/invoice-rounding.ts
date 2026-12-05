import type { DatabaseSync } from 'node:sqlite';

export const ALL_WORK_DATES = '0001-01-01';

export function invoiceRoundingFrom(sqlite: DatabaseSync, projectId: string): string | null {
  // A later opt-out ends the dated choice. Turning rounding on again through normal
  // billing setup uses the existing per-invoice-row rule.
  const row = sqlite.prepare(
    `WITH choice AS (
       SELECT json_extract(details_json,'$.invoiceHoursRoundingFrom') AS starts,
              json_extract(details_json,'$.billingSetupVersion') AS version
       FROM audit_event WHERE entity_type='project' AND entity_id=? AND action='project.update'
         AND json_extract(details_json,'$.field')='invoiceHoursRoundingPrompt'
       ORDER BY occurred_at DESC, rowid DESC LIMIT 1
     )
     SELECT COALESCE(
       (SELECT starts FROM choice WHERE starts IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM project_billing_setup_revision r WHERE r.project_id=?
           AND r.version>choice.version AND COALESCE(json_extract(r.config_json,'$.roundHoursUp'),0)=0
       )),
       (SELECT CASE WHEN json_extract(config_json,'$.roundHoursUp')=1 THEN ? END
        FROM project_billing_setup_revision WHERE project_id=? ORDER BY version DESC LIMIT 1)
     ) AS starts`,
  ).get(projectId, projectId, ALL_WORK_DATES, projectId) as { starts: string | null };
  return row.starts;
}

/** The commercial invoice row shared by the draft and the uninvoiced income projection. */
export function invoiceRoundingRow(workerId: string, hourType: string, purchaseOrder: string | null, rate: string): string {
  return JSON.stringify([workerId, hourType, purchaseOrder, rate]);
}
