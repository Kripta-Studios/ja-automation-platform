-- R4 finance engine (plan 08-finance-engine-and-dashboard.md sections 3.4, 6.2, 6.3).
--
-- 1. Contract metadata rebuilt only to admit versions up to 106 in its reviewed CHECK lists.
--    The name list also admits 'client_offices_issuer_group' (104), 'back_office_messages'
--    (106) and the earlier R1/R2 names, so this file applies in any merge order of the
--    parallel work packets.
-- 2. finance_internal_cost_snapshot: one frozen cost line per row with the conversion used
--    (additive nullable columns and one index). Existing columns keep their meaning:
--    `currency` and `amount_minor` are the amount IN THE INVOICE CURRENCY. Rows stay
--    append-only (the existing no_update / no_delete triggers are untouched).
-- 3. project_commercial_policy.overhead_enabled ("Add overhead per hour", NULL = off).
-- 4. Reviewed audit action invoice.cost_recalculated (owner-only "Recalculate cost with
--    today's rules", open point 25), registered now so the action needs no second migration.
-- The previous build ignores the new columns and keeps running on this schema.

DROP TRIGGER migration_contract_metadata_no_update;
DROP TRIGGER migration_contract_metadata_no_delete;
DROP TRIGGER migration_contract_metadata_no_replace;
DROP TRIGGER finance_v2_cutover_no_update;
DROP TRIGGER finance_v2_cutover_no_delete;
DROP TRIGGER finance_v2_cutover_no_replace;
ALTER TABLE migration_contract_metadata RENAME TO migration_contract_metadata_v105;
CREATE TABLE migration_contract_metadata(
  migration_version INTEGER PRIMARY KEY CHECK(migration_version BETWEEN 19 AND 106),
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
    'expense_occurrence_time_shift_link','crew_leader_time','crew_expense_recorder','assignment_commercial_fallback','assignment_expense_policy','operational_time_expense_request','crew_shared_expense_allocation','combined_time_expense_billing','project_billing_setup_templates','approved_invoice_supersession','project_expense_budget','invoiced_expense_reimbursement','credit_note_overdue_repair','planning_assignment_actions','legacy_fx_reimbursement_settlement','correction_draft_withdrawal','default_ja_usd_invoice_issuer','project_worker_reimbursement_default','optional_planning_publication','invoice_preview_edit_defaults','issuer_document_settings','project_person_defaults','dated_reimbursement_preferences','unused_issuing_authority_replacement','client_labor_billing_units','project_site_client_crm','invoice_composition_selection','digital_work_coordination','void_invoice_source_release','invoice_inline_overrides','scale_indexes','assignment_purchase_order','multi_currency_fx','returned_record_supersession','billing_finance_audit_fixes','projects_team_supplier_fixes','issuer_bank_routing_fields','client_project_invoice_numbers','invoice_versions_and_counter','assignment_extras','pay_and_billing_intervals','assignment_extra_effective_dates','expense_invoice_settings','supplier_expense_carrier','supplier_recovery_invoice','owner_test_data_purge','project_overtime_rules','owner_time_billing_controls','pay_currency_named_extras','owner_r2_fixes','client_offices_issuer_group','finance_engine_cost_lines','back_office_messages'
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
INSERT INTO migration_contract_metadata SELECT * FROM migration_contract_metadata_v105;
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
DROP TABLE migration_contract_metadata_v105;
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

-- 6.2: one frozen cost line per row, with the conversion used.
ALTER TABLE finance_internal_cost_snapshot ADD COLUMN invoice_id TEXT;
ALTER TABLE finance_internal_cost_snapshot ADD COLUMN cost_revision INTEGER
  CHECK(cost_revision IS NULL OR cost_revision>=1);
ALTER TABLE finance_internal_cost_snapshot ADD COLUMN worker_id TEXT;
ALTER TABLE finance_internal_cost_snapshot ADD COLUMN line_name TEXT
  CHECK(line_name IS NULL OR length(line_name)<=200);
ALTER TABLE finance_internal_cost_snapshot ADD COLUMN quantity INTEGER;
ALTER TABLE finance_internal_cost_snapshot ADD COLUMN quantity_unit TEXT
  CHECK(quantity_unit IS NULL OR quantity_unit IN ('minute','day','month','unit'));
ALTER TABLE finance_internal_cost_snapshot ADD COLUMN unit_amount_minor INTEGER;
ALTER TABLE finance_internal_cost_snapshot ADD COLUMN original_currency TEXT
  CHECK(original_currency IS NULL OR length(original_currency)=3);
ALTER TABLE finance_internal_cost_snapshot ADD COLUMN original_amount_minor INTEGER;
ALTER TABLE finance_internal_cost_snapshot ADD COLUMN fx_rate_decimal TEXT
  CHECK(fx_rate_decimal IS NULL OR (length(fx_rate_decimal) BETWEEN 1 AND 24
    AND fx_rate_decimal NOT GLOB '*[^0-9.]*' AND fx_rate_decimal GLOB '[0-9]*'
    AND fx_rate_decimal NOT GLOB '*.*.*' AND fx_rate_decimal NOT GLOB '*.'));
ALTER TABLE finance_internal_cost_snapshot ADD COLUMN fx_rate_date TEXT
  CHECK(fx_rate_date IS NULL OR length(fx_rate_date)=10);
ALTER TABLE finance_internal_cost_snapshot ADD COLUMN fx_source TEXT
  CHECK(fx_source IS NULL OR fx_source IN ('same','ECB','confirmed','manual'));
ALTER TABLE finance_internal_cost_snapshot ADD COLUMN terms_json TEXT;
CREATE INDEX finance_internal_cost_snapshot_invoice_idx
  ON finance_internal_cost_snapshot(invoice_id,cost_revision);

-- 3.4: "Add overhead per hour" per project, effective-dated with the rest of the policy.
-- NULL = off. Existing rules are NOT switched on (they hold the pay figure today).
ALTER TABLE project_commercial_policy ADD COLUMN overhead_enabled INTEGER
  CHECK(overhead_enabled IS NULL OR overhead_enabled IN (0,1));

-- 6.5: owner-only "Recalculate cost with today's rules" (built only after Antonny's yes,
-- open point 25). Registered now so the action needs no second migration.
DROP TRIGGER audit_action_registry_manifest_guard;
INSERT INTO audit_action_registry(contract_version,action,entity_type,actor_kind,owner_packet,data_classification) VALUES
 ('B5-R4','invoice.cost_recalculated','invoice','user','FINANCE_ENGINE','confidential');
CREATE TRIGGER audit_action_registry_manifest_guard BEFORE INSERT ON audit_action_registry WHEN NOT EXISTS(
 SELECT 1 FROM audit_action_registry reviewed WHERE reviewed.contract_version=NEW.contract_version
 AND reviewed.action=NEW.action AND reviewed.entity_type=NEW.entity_type AND reviewed.actor_kind=NEW.actor_kind
 AND reviewed.owner_packet=NEW.owner_packet AND reviewed.data_classification=NEW.data_classification
)
BEGIN SELECT RAISE(ABORT,'audit action is not in the reviewed manifest'); END;
