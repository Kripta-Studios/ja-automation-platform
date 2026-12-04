-- R2 owner fixes (plans 04 and 06): the Owner corrects hours and expenses in any state, in
-- bulk, and a record on a draft invoice leaves the draft in the same transaction; client
-- contacts are archived instead of deleted.
--
-- 1. Contract metadata rebuilt only to admit version 103 in its reviewed CHECK lists. The name
--    list also admits 'pay_currency_named_extras' (R1, version 102, owned by another work
--    packet) so this file applies whether or not 0102 ran first.
-- 2. client_contact.archived_at (NULL = active). Archive never deletes the row; Undo restores
--    it. The previous build ignores the column and keeps running on this schema.
-- 3. Reviewed audit actions: Owner edit-and-approve of hours, the expense owner verbs, the
--    release of records from a draft invoice (entity invoice), and contact archive / restore.
-- 4. invoice_composition_selection_immutable recreated: on a draft only, the new selection may
--    also be a non-empty strict subset of the old one (no new source, no duplicate, versions
--    may change). Approved and issued invoices keep the old rule. This only loosens a draft
--    rule; the previous build never writes a shorter list and keeps running on this schema.

DROP TRIGGER migration_contract_metadata_no_update;
DROP TRIGGER migration_contract_metadata_no_delete;
DROP TRIGGER migration_contract_metadata_no_replace;
DROP TRIGGER finance_v2_cutover_no_update;
DROP TRIGGER finance_v2_cutover_no_delete;
DROP TRIGGER finance_v2_cutover_no_replace;
ALTER TABLE migration_contract_metadata RENAME TO migration_contract_metadata_v103;
CREATE TABLE migration_contract_metadata(
  migration_version INTEGER PRIMARY KEY CHECK(migration_version BETWEEN 19 AND 103),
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
    'expense_occurrence_time_shift_link','crew_leader_time','crew_expense_recorder','assignment_commercial_fallback','assignment_expense_policy','operational_time_expense_request','crew_shared_expense_allocation','combined_time_expense_billing','project_billing_setup_templates','approved_invoice_supersession','project_expense_budget','invoiced_expense_reimbursement','credit_note_overdue_repair','planning_assignment_actions','legacy_fx_reimbursement_settlement','correction_draft_withdrawal','default_ja_usd_invoice_issuer','project_worker_reimbursement_default','optional_planning_publication','invoice_preview_edit_defaults','issuer_document_settings','project_person_defaults','dated_reimbursement_preferences','unused_issuing_authority_replacement','client_labor_billing_units','project_site_client_crm','invoice_composition_selection','digital_work_coordination','void_invoice_source_release','invoice_inline_overrides','scale_indexes','assignment_purchase_order','multi_currency_fx','returned_record_supersession','billing_finance_audit_fixes','projects_team_supplier_fixes','issuer_bank_routing_fields','client_project_invoice_numbers','invoice_versions_and_counter','assignment_extras','pay_and_billing_intervals','assignment_extra_effective_dates','expense_invoice_settings','supplier_expense_carrier','supplier_recovery_invoice','owner_test_data_purge','project_overtime_rules','owner_time_billing_controls','pay_currency_named_extras','owner_r2_fixes'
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
INSERT INTO migration_contract_metadata SELECT * FROM migration_contract_metadata_v103;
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
DROP TABLE migration_contract_metadata_v103;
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

ALTER TABLE client_contact ADD COLUMN archived_at TEXT CHECK(archived_at IS NULL OR length(archived_at)>0);

DROP TRIGGER audit_action_registry_manifest_guard;
INSERT INTO audit_action_registry(contract_version,action,entity_type,actor_kind,owner_packet,data_classification) VALUES
 ('B5-R4','time.owner_edit_approve','time_entry','user','OWNER_TIME','confidential'),
 ('B5-R4','expense.owner_edit','expense','user','OWNER_TIME','confidential'),
 ('B5-R4','expense.owner_edit_approve','expense','user','OWNER_TIME','confidential'),
 ('B5-R4','expense.external_invoice_mark','expense','user','OWNER_TIME','confidential'),
 ('B5-R4','expense.external_invoice_revert','expense','user','OWNER_TIME','confidential'),
 ('B5-R4','invoice.draft_source_release','invoice','user','OWNER_TIME','confidential'),
 ('B5-R4','client_contact.archive','client_contact','user','OWNER_TIME','confidential'),
 ('B5-R4','client_contact.restore','client_contact','user','OWNER_TIME','confidential');
CREATE TRIGGER audit_action_registry_manifest_guard BEFORE INSERT ON audit_action_registry WHEN NOT EXISTS(
 SELECT 1 FROM audit_action_registry reviewed WHERE reviewed.contract_version=NEW.contract_version
 AND reviewed.action=NEW.action AND reviewed.entity_type=NEW.entity_type AND reviewed.actor_kind=NEW.actor_kind
 AND reviewed.owner_packet=NEW.owner_packet AND reviewed.data_classification=NEW.data_classification
)
BEGIN SELECT RAISE(ABORT,'audit action is not in the reviewed manifest'); END;

DROP TRIGGER invoice_composition_selection_immutable;
CREATE TRIGGER invoice_composition_selection_immutable BEFORE UPDATE OF source_selection_json ON invoice
WHEN (OLD.source_selection_json IS NOT NULL OR OLD.state IN ('approved','issued','sent','partially_paid','paid','overdue','void','credited','superseded'))
  AND NEW.source_selection_json IS NOT OLD.source_selection_json
  AND NOT COALESCE((OLD.state='draft' AND OLD.source_selection_json IS NOT NULL
    AND json_type(NEW.source_selection_json)='array'
    AND ((json_array_length(NEW.source_selection_json)=json_array_length(OLD.source_selection_json)
      AND NOT EXISTS(SELECT 1 FROM json_each(OLD.source_selection_json) prior
        WHERE NOT EXISTS(SELECT 1 FROM json_each(NEW.source_selection_json) current
          WHERE json_extract(current.value,'$.type')=json_extract(prior.value,'$.type')
            AND json_extract(current.value,'$.id')=json_extract(prior.value,'$.id')
            AND json_type(current.value,'$.version')='integer'
            AND json_extract(current.value,'$.version')>0)))
    OR (json_array_length(NEW.source_selection_json)>=1
      AND json_array_length(NEW.source_selection_json)<json_array_length(OLD.source_selection_json)
      AND (SELECT COUNT(DISTINCT json_extract(value,'$.type')||'|'||json_extract(value,'$.id'))
             FROM json_each(NEW.source_selection_json))=json_array_length(NEW.source_selection_json)
      AND NOT EXISTS(SELECT 1 FROM json_each(NEW.source_selection_json) current
        WHERE json_type(current.value,'$.version') IS NOT 'integer'
          OR json_extract(current.value,'$.version')<=0
          OR NOT EXISTS(SELECT 1 FROM json_each(OLD.source_selection_json) prior
            WHERE json_extract(prior.value,'$.type')=json_extract(current.value,'$.type')
              AND json_extract(prior.value,'$.id')=json_extract(current.value,'$.id')))))),0)
BEGIN SELECT RAISE(ABORT,'invoice source selection is immutable'); END;
