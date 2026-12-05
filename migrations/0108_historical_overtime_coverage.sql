-- Bounded, owner-confirmed corrections to overtime in open periods.
DROP TRIGGER migration_contract_metadata_no_update;
DROP TRIGGER migration_contract_metadata_no_delete;
DROP TRIGGER migration_contract_metadata_no_replace;
DROP TRIGGER finance_v2_cutover_no_update;
DROP TRIGGER finance_v2_cutover_no_delete;
DROP TRIGGER finance_v2_cutover_no_replace;
ALTER TABLE migration_contract_metadata RENAME TO migration_contract_metadata_v108;
CREATE TABLE migration_contract_metadata(
  migration_version INTEGER PRIMARY KEY CHECK(migration_version BETWEEN 19 AND 108),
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
    'expense_occurrence_time_shift_link','crew_leader_time','crew_expense_recorder','assignment_commercial_fallback','assignment_expense_policy','operational_time_expense_request','crew_shared_expense_allocation','combined_time_expense_billing','project_billing_setup_templates','approved_invoice_supersession','project_expense_budget','invoiced_expense_reimbursement','credit_note_overdue_repair','planning_assignment_actions','legacy_fx_reimbursement_settlement','correction_draft_withdrawal','default_ja_usd_invoice_issuer','project_worker_reimbursement_default','optional_planning_publication','invoice_preview_edit_defaults','issuer_document_settings','project_person_defaults','dated_reimbursement_preferences','unused_issuing_authority_replacement','client_labor_billing_units','project_site_client_crm','invoice_composition_selection','digital_work_coordination','void_invoice_source_release','invoice_inline_overrides','scale_indexes','assignment_purchase_order','multi_currency_fx','returned_record_supersession','billing_finance_audit_fixes','projects_team_supplier_fixes','issuer_bank_routing_fields','client_project_invoice_numbers','invoice_versions_and_counter','assignment_extras','pay_and_billing_intervals','assignment_extra_effective_dates','expense_invoice_settings','supplier_expense_carrier','supplier_recovery_invoice','owner_test_data_purge','project_overtime_rules','owner_time_billing_controls','pay_currency_named_extras','owner_r2_fixes','client_offices_issuer_group','finance_engine_cost_lines','back_office_messages','external_invoice_income','historical_overtime_coverage'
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
INSERT INTO migration_contract_metadata SELECT * FROM migration_contract_metadata_v108;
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
DROP TABLE migration_contract_metadata_v108;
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

ALTER TABLE project_commercial_policy ADD COLUMN historical_until TEXT CHECK(
 historical_until IS NULL OR (length(historical_until)=10 AND date(historical_until)=historical_until
 AND historical_until>=effective_from AND effective_to IS NULL AND supersedes_policy_id IS NULL));
-- Original rules use a strictly increasing chain. A reviewed correction is a separate
-- immutable row. It cannot overlap another correction or cross an original version boundary.
DROP TRIGGER project_commercial_policy_chain_guard;
CREATE TRIGGER project_commercial_policy_chain_guard
BEFORE INSERT ON project_commercial_policy
WHEN
 (NEW.historical_until IS NOT NULL AND (
   NOT EXISTS(SELECT 1 FROM project_commercial_policy p WHERE p.project_id=NEW.project_id AND p.historical_until IS NULL)
   OR NEW.version<>1+COALESCE((SELECT p.version FROM project_commercial_policy p
      WHERE p.project_id=NEW.project_id AND p.effective_from<=NEW.effective_from AND
        (p.historical_until IS NULL OR (p.effective_from=NEW.effective_from AND p.historical_until=NEW.historical_until))
      ORDER BY p.effective_from DESC,p.version DESC LIMIT 1),0)
   OR EXISTS(SELECT 1 FROM project_commercial_policy p WHERE p.project_id=NEW.project_id AND (
      (p.historical_until IS NOT NULL AND p.effective_from<=NEW.historical_until AND p.historical_until>=NEW.effective_from
         AND NOT(p.effective_from=NEW.effective_from AND p.historical_until=NEW.historical_until))
      OR (p.historical_until IS NULL AND p.effective_from>NEW.effective_from AND p.effective_from<=NEW.historical_until)))
 )) OR
 (NEW.historical_until IS NULL AND (
   EXISTS(SELECT 1 FROM project_commercial_policy h WHERE h.project_id=NEW.project_id
          AND h.historical_until IS NOT NULL AND NEW.effective_from<=h.historical_until)
   OR (NEW.supersedes_policy_id IS NULL AND (NEW.version<>1 OR EXISTS(
       SELECT 1 FROM project_commercial_policy p WHERE p.project_id=NEW.project_id)))
   OR (NEW.supersedes_policy_id IS NOT NULL AND NOT EXISTS(
      SELECT 1 FROM project_commercial_policy p WHERE p.id=NEW.supersedes_policy_id
      AND p.historical_until IS NULL AND p.project_id=NEW.project_id AND p.version+1=NEW.version
      AND p.effective_from<NEW.effective_from AND (p.effective_to IS NULL OR p.effective_to<NEW.effective_from)
      AND NOT EXISTS(SELECT 1 FROM project_commercial_policy branch WHERE branch.supersedes_policy_id=p.id)))
 ))
BEGIN SELECT RAISE(ABORT,'commercial policy must extend the current project policy chain'); END;

-- One inclusive date range for every reader, including corrections for a single day.
CREATE VIEW dated_project_commercial_policy AS SELECT
 id,project_id,supersedes_policy_id,effective_from,coalesce(historical_until,effective_to) AS effective_to,overtime_enabled,overtime_threshold_minutes,travel_client_billable,customer_signoff_required,created_by,created_at,version,weekly_overtime_threshold_minutes,week_start_day,double_time_weekdays,double_time_multiplier_bps,client_overtime_method,client_overtime_multiplier_bps,client_overtime_rate_minor,worker_overtime_pay,worker_overtime_multiplier_bps,overhead_enabled,historical_until
 FROM project_commercial_policy;
