-- Owner-confirmed project currency change (owner request 2026-12-08): end the project's issuing authority
-- after the last invoiced day so the old-currency history keeps its authority and new work invoices in the new currency.
DROP TRIGGER migration_contract_metadata_no_update;
DROP TRIGGER migration_contract_metadata_no_delete;
DROP TRIGGER migration_contract_metadata_no_replace;
DROP TRIGGER finance_v2_cutover_no_update;
DROP TRIGGER finance_v2_cutover_no_delete;
DROP TRIGGER finance_v2_cutover_no_replace;
ALTER TABLE migration_contract_metadata RENAME TO migration_contract_metadata_v111;
CREATE TABLE migration_contract_metadata(
  migration_version INTEGER PRIMARY KEY CHECK(migration_version BETWEEN 19 AND 111),
  migration_name TEXT NOT NULL UNIQUE CHECK(migration_name IN(
    'lifecycle_security','finance_v2','accounting_pack_artifacts','report_registry',
    'localized_pdf_variants','accounting_pack_snapshot_bridge','client_essential_client_fields',
    'client_essential_report_attachments','client_essential_temporary_upload_cleanup',
    'client_essential_20260824','period_report_reapproval','period_report_source_binding',
    'finance_source_manifest','client_essential_worker_statement_jobs',
    'client_essential_service_actor_namespace','client_essential_invoice_immutability',
    'stalwart_mail_integration','time_returned_correction','production_mfa_enforcement',
    'customer_conformity_evidence_attachment','mfa_optional_policy','astra_project_closeout_revisions',
    'astra_period_followup','supplier_workforce','supplier_directory_lifecycle','owner_record_management',
    'supplier_contact_directory','worker_compensation_payments','supplier_time_batch_idempotency',
    'accounting_pack_signed_credit_balances','availability_calendar_edits',
    'expense_occurrence_time_shift_link','crew_leader_time','crew_expense_recorder','assignment_commercial_fallback','assignment_expense_policy','operational_time_expense_request','crew_shared_expense_allocation','combined_time_expense_billing','project_billing_setup_templates','approved_invoice_supersession','project_expense_budget','invoiced_expense_reimbursement','credit_note_overdue_repair','planning_assignment_actions','legacy_fx_reimbursement_settlement','correction_draft_withdrawal','default_ja_usd_invoice_issuer','project_worker_reimbursement_default','optional_planning_publication','invoice_preview_edit_defaults','issuer_document_settings','project_person_defaults','dated_reimbursement_preferences','unused_issuing_authority_replacement','client_labor_billing_units','project_site_client_crm','invoice_composition_selection','digital_work_coordination','void_invoice_source_release','invoice_inline_overrides','scale_indexes','assignment_purchase_order','multi_currency_fx','returned_record_supersession','billing_finance_audit_fixes','projects_team_supplier_fixes','issuer_bank_routing_fields','client_project_invoice_numbers','invoice_versions_and_counter','assignment_extras','pay_and_billing_intervals','assignment_extra_effective_dates','expense_invoice_settings','supplier_expense_carrier','supplier_recovery_invoice','owner_test_data_purge','project_overtime_rules','owner_time_billing_controls','pay_currency_named_extras','owner_r2_fixes','client_offices_issuer_group','finance_engine_cost_lines','back_office_messages','external_invoice_income','historical_overtime_coverage','expense_reimbursement_override','time_entry_hourly_rates','owner_project_currency_change'
  )),
  descriptor_version TEXT NOT NULL CHECK(descriptor_version='ja-migration-contract-v1'),
  descriptor_sha256 TEXT NOT NULL CHECK(length(descriptor_sha256)=64 AND descriptor_sha256 NOT GLOB '*[^0-9a-f]*'),
  sql_sha256 TEXT NOT NULL CHECK(length(sql_sha256)=64 AND sql_sha256 NOT GLOB '*[^0-9a-f]*'),
  projection_sha256 TEXT NOT NULL CHECK(length(projection_sha256)=64 AND projection_sha256 NOT GLOB '*[^0-9a-f]*'),
  vector_sha256 TEXT NOT NULL CHECK(length(vector_sha256)=64 AND vector_sha256 NOT GLOB '*[^0-9a-f]*'),
  encoder_sha256 TEXT NOT NULL CHECK(length(encoder_sha256)=64 AND encoder_sha256 NOT GLOB '*[^0-9a-f]*'),
  runner_sha256 TEXT NOT NULL CHECK(length(runner_sha256)=64 AND runner_sha256 NOT GLOB '*[^0-9a-f]*'),
  heartbeat_worker_sha256 TEXT NOT NULL CHECK(length(heartbeat_worker_sha256)=64 AND heartbeat_worker_sha256 NOT GLOB '*[^0-9a-f]*'),
  schema_hash_manifest BLOB NOT NULL CHECK(typeof(schema_hash_manifest)='blob'),
  schema_hash_manifest_sha256 TEXT NOT NULL CHECK(length(schema_hash_manifest_sha256)=64 AND schema_hash_manifest_sha256 NOT GLOB '*[^0-9a-f]*'),
  pre_projection_sha256 TEXT NOT NULL CHECK(length(pre_projection_sha256)=64 AND pre_projection_sha256 NOT GLOB '*[^0-9a-f]*'),
  post_projection_sha256 TEXT NOT NULL CHECK(length(post_projection_sha256)=64 AND post_projection_sha256 NOT GLOB '*[^0-9a-f]*'),
  node_version TEXT NOT NULL CHECK(length(node_version)>0),
  sqlite_version TEXT NOT NULL CHECK(length(sqlite_version)>0),
  applied_at TEXT NOT NULL CHECK(length(applied_at)>0)
) STRICT;
INSERT INTO migration_contract_metadata SELECT * FROM migration_contract_metadata_v111;
ALTER TABLE finance_v2_cutover RENAME TO finance_v2_cutover_v20;
CREATE TABLE finance_v2_cutover(
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  migration_version INTEGER NOT NULL CHECK(migration_version=20)
    REFERENCES migration_contract_metadata(migration_version) ON UPDATE RESTRICT ON DELETE RESTRICT,
  descriptor_sha256 TEXT NOT NULL CHECK(length(descriptor_sha256)=64 AND descriptor_sha256 NOT GLOB '*[^0-9a-f]*'),
  cutover_at TEXT NOT NULL CHECK(length(cutover_at)>0)
) STRICT;
INSERT INTO finance_v2_cutover SELECT * FROM finance_v2_cutover_v20;
DROP TABLE finance_v2_cutover_v20;
DROP TABLE migration_contract_metadata_v111;
CREATE TRIGGER migration_contract_metadata_no_update BEFORE UPDATE ON migration_contract_metadata
BEGIN SELECT RAISE(ABORT,'migration metadata immutable'); END;
CREATE TRIGGER migration_contract_metadata_no_delete BEFORE DELETE ON migration_contract_metadata
BEGIN SELECT RAISE(ABORT,'migration metadata immutable'); END;
CREATE TRIGGER migration_contract_metadata_no_replace BEFORE INSERT ON migration_contract_metadata
WHEN EXISTS(SELECT 1 FROM migration_contract_metadata existing WHERE existing.migration_version=NEW.migration_version OR existing.migration_name=NEW.migration_name)
BEGIN SELECT RAISE(ABORT,'migration metadata immutable'); END;
CREATE TRIGGER finance_v2_cutover_no_update BEFORE UPDATE ON finance_v2_cutover
BEGIN SELECT RAISE(ABORT,'finance cutover immutable'); END;
CREATE TRIGGER finance_v2_cutover_no_delete BEFORE DELETE ON finance_v2_cutover
BEGIN SELECT RAISE(ABORT,'finance cutover immutable'); END;
CREATE TRIGGER finance_v2_cutover_no_replace BEFORE INSERT ON finance_v2_cutover
WHEN EXISTS(SELECT 1 FROM finance_v2_cutover existing WHERE existing.singleton=NEW.singleton)
BEGIN SELECT RAISE(ABORT,'finance cutover immutable'); END;


-- An end date for one issuing-authority assignment, written only by the owner while changing
-- the project currency. Assignments stay immutable; the effective view applies the end.
CREATE TABLE project_legal_entity_assignment_end(
  assignment_id TEXT PRIMARY KEY REFERENCES project_legal_entity_assignment(assignment_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  project_id TEXT NOT NULL REFERENCES project(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  effective_to TEXT NOT NULL CHECK(length(effective_to)=10 AND effective_to GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  from_currency TEXT NOT NULL CHECK(length(from_currency)=3),
  to_currency TEXT NOT NULL CHECK(length(to_currency)=3 AND to_currency<>from_currency),
  reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 5 AND 2000),
  principal_id TEXT NOT NULL REFERENCES user(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  created_at TEXT NOT NULL CHECK(length(created_at)>0)
) STRICT;
CREATE TRIGGER project_legal_entity_assignment_end_no_update BEFORE UPDATE ON project_legal_entity_assignment_end
BEGIN SELECT RAISE(ABORT,'project issuing authority end immutable'); END;
CREATE TRIGGER project_legal_entity_assignment_end_no_delete BEFORE DELETE ON project_legal_entity_assignment_end
BEGIN SELECT RAISE(ABORT,'project issuing authority end immutable'); END;
-- Only an active owner, only as part of a currency change (the project already uses the new
-- currency, the assignment the old one), never inside a period an invoice already holds.
CREATE TRIGGER project_legal_entity_assignment_end_insert_guard BEFORE INSERT ON project_legal_entity_assignment_end
WHEN NOT EXISTS(
  SELECT 1 FROM project_legal_entity_assignment a
  JOIN legal_entity_revision r ON r.revision_id=a.legal_entity_revision_id
  JOIN project p ON p.id=a.project_id
  JOIN user u ON u.id=NEW.principal_id AND u.status='active' AND u.role='owner_admin'
  WHERE a.assignment_id=NEW.assignment_id AND a.project_id=NEW.project_id
    AND upper(r.base_currency)=upper(NEW.from_currency)
    AND upper(p.currency)=upper(NEW.to_currency)
    AND NEW.effective_to>=date(substr(a.effective_from,1,10),'-1 day')
    AND (a.effective_to IS NULL OR NEW.effective_to<substr(a.effective_to,1,10))
)
OR EXISTS(SELECT 1 FROM project_legal_entity_assignment_replacement x WHERE x.original_assignment_id=NEW.assignment_id)
OR EXISTS(
  SELECT 1 FROM invoice i
  WHERE i.project_id=NEW.project_id AND i.state NOT IN ('draft','void')
    AND upper(i.currency)=upper(NEW.from_currency)
    AND COALESCE(i.period_end,substr(i.created_at,1,10))>NEW.effective_to
)
BEGIN SELECT RAISE(ABORT,'project issuing authority end unavailable'); END;

DROP VIEW effective_project_legal_entity_assignment;
CREATE VIEW effective_project_legal_entity_assignment AS
SELECT assignment.assignment_id,assignment.project_id,assignment.legal_entity_revision_id,
       assignment.tenant_id,assignment.deployment_id,assignment.effective_from,
       COALESCE(ending.effective_to,assignment.effective_to) AS effective_to,
       assignment.created_at,assignment.command_id
FROM project_legal_entity_assignment assignment
LEFT JOIN project_legal_entity_assignment_end ending ON ending.assignment_id=assignment.assignment_id
WHERE NOT EXISTS(SELECT 1 FROM project_legal_entity_assignment_replacement replacement
  WHERE replacement.original_assignment_id=assignment.assignment_id)
  AND (ending.assignment_id IS NULL OR ending.effective_to>=substr(assignment.effective_from,1,10));

-- Keeping a person's pay in the currency it already is (NULL = the project currency, pinned to
-- that same currency right before the project currency changes) is not a change of pay currency.
DROP TRIGGER project_member_pay_currency_guard;
CREATE TRIGGER project_member_pay_currency_guard BEFORE UPDATE OF pay_currency ON project_member
WHEN NEW.pay_currency IS NOT OLD.pay_currency
  AND NOT (OLD.pay_currency IS NULL AND NEW.pay_currency=(SELECT p.currency FROM project p WHERE p.id=OLD.project_id))
  AND EXISTS(
  SELECT 1 FROM compensation_settlement s
  WHERE s.worker_id=OLD.user_id AND s.project_id=OLD.project_id AND s.state IN ('approved','settled'))
BEGIN SELECT RAISE(ABORT,'pay currency is fixed once pay is settled'); END;

DROP TRIGGER audit_action_registry_manifest_guard;
INSERT INTO audit_action_registry(contract_version,action,entity_type,actor_kind,owner_packet,data_classification) VALUES
 ('B5-R4','project.currency_change','project','user','OWNER_CURRENCY','restricted');
CREATE TRIGGER audit_action_registry_manifest_guard BEFORE INSERT ON audit_action_registry WHEN NOT EXISTS(
 SELECT 1 FROM audit_action_registry reviewed WHERE reviewed.contract_version=NEW.contract_version
 AND reviewed.action=NEW.action AND reviewed.entity_type=NEW.entity_type AND reviewed.actor_kind=NEW.actor_kind
 AND reviewed.owner_packet=NEW.owner_packet AND reviewed.data_classification=NEW.data_classification
)
BEGIN SELECT RAISE(ABORT,'audit action is not in the reviewed manifest'); END;
