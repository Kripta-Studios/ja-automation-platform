// Applies to the d alias in the list and the owner's correction transaction.
export const CORRECTABLE_PROJECT_DOCUMENT_SQL = `d.project_id IS NOT NULL AND d.storage_key LIKE 'uploads/%'
      AND (d.artifact_metadata_json IS NULL OR d.artifact_type='service_report') AND d.state='committed' AND d.archived_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM report_document_link WHERE document_id=d.id)
      AND NOT EXISTS (SELECT 1 FROM expense WHERE receipt_document_id=d.id)
      AND NOT EXISTS (SELECT 1 FROM customer_conformity WHERE signature_document_id=d.id)
      AND NOT EXISTS (SELECT 1 FROM customer_conformity_evidence_attachment WHERE signature_document_id=d.id)
      AND NOT EXISTS (SELECT 1 FROM upload_reservation WHERE document_id=d.id)
      AND NOT EXISTS (SELECT 1 FROM project_closeout WHERE project_id=d.project_id AND instr(document_manifest_json,d.id)>0)
      AND NOT EXISTS (SELECT 1 FROM document child WHERE child.supersedes_id=d.id)`;
