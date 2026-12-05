-- R5 back office and messages to workers (plan 10, sections 2.1, 4, 5.2 and 9; plan 14,
-- section 9.6). Built from docs/r-migrations/r5-schema.sql.
--
-- 0. Contract metadata rebuilt only to admit version 106 in its reviewed CHECK lists. The name
--    list also admits the names reserved by parallel work packets ('client_offices_issuer_group'
--    104, 'finance_engine_cost_lines' 105), so this file applies whichever merges first.
-- 1. user_capability: the back-office capability of a finance user, granted and switched only by
--    the active owner; revoked, never deleted; no role change while active.
-- 2. worker_message: typed messages to workers; never edited or deleted, only closed once.
-- 3. Reviewed audit actions: back-office grant / switch / revoke, back-office edits and change
--    requests of hours and expenses, worker message send / cancel.
-- Additive only: the previous build ignores the new tables and keeps running on this schema.

DROP TRIGGER migration_contract_metadata_no_update;
DROP TRIGGER migration_contract_metadata_no_delete;
DROP TRIGGER migration_contract_metadata_no_replace;
DROP TRIGGER finance_v2_cutover_no_update;
DROP TRIGGER finance_v2_cutover_no_delete;
DROP TRIGGER finance_v2_cutover_no_replace;
ALTER TABLE migration_contract_metadata RENAME TO migration_contract_metadata_v106;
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
INSERT INTO migration_contract_metadata SELECT * FROM migration_contract_metadata_v106;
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
DROP TABLE migration_contract_metadata_v106;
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

-- 1. Back-office capability: a finance_admin user with one extra row.
CREATE TABLE user_capability (
  user_id TEXT NOT NULL REFERENCES user(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  capability TEXT NOT NULL,
  approved_edits_need_owner INTEGER NOT NULL DEFAULT 1 CHECK(approved_edits_need_owner IN (0,1)),
  sees_worker_pay INTEGER NOT NULL DEFAULT 0 CHECK(sees_worker_pay IN (0,1)),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')),
  granted_by TEXT NOT NULL REFERENCES user(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  granted_at TEXT NOT NULL,
  updated_by TEXT NOT NULL REFERENCES user(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  PRIMARY KEY(user_id, capability)
) STRICT;

-- The capability list lives in the trigger (replace the trigger to add one later).
CREATE TRIGGER user_capability_insert_guard BEFORE INSERT ON user_capability
WHEN NEW.capability <> 'back_office'
  OR NOT EXISTS(SELECT 1 FROM user u WHERE u.id=NEW.user_id AND u.role='finance_admin')
  OR NOT EXISTS(SELECT 1 FROM user o WHERE o.id=NEW.granted_by AND o.role='owner_admin' AND o.status='active')
  OR NOT EXISTS(SELECT 1 FROM user o WHERE o.id=NEW.updated_by AND o.role='owner_admin' AND o.status='active')
  OR NEW.version <> 1
BEGIN SELECT RAISE(ABORT,'back-office capability: finance user, granted by the active owner'); END;

CREATE TRIGGER user_capability_update_guard BEFORE UPDATE ON user_capability
WHEN NEW.user_id <> OLD.user_id
  OR NEW.capability <> OLD.capability
  OR NEW.granted_by <> OLD.granted_by
  OR NEW.granted_at <> OLD.granted_at
  OR NEW.version <> OLD.version + 1
  OR NOT EXISTS(SELECT 1 FROM user u WHERE u.id=NEW.user_id AND u.role='finance_admin')
  OR NOT EXISTS(SELECT 1 FROM user o WHERE o.id=NEW.updated_by AND o.role='owner_admin' AND o.status='active')
BEGIN SELECT RAISE(ABORT,'back-office capability: changed only by the active owner'); END;

CREATE TRIGGER user_capability_no_delete BEFORE DELETE ON user_capability
BEGIN SELECT RAISE(ABORT,'back-office capability is revoked, never deleted'); END;

-- No role change while the capability is active (the role CHECK on `user` is untouched).
CREATE TRIGGER user_role_back_office_guard BEFORE UPDATE OF role ON user
WHEN NEW.role <> OLD.role
  AND EXISTS(SELECT 1 FROM user_capability c WHERE c.user_id=OLD.id AND c.status='active')
BEGIN SELECT RAISE(ABORT,'Remove the back-office access first.'); END;

-- 2. Typed messages to workers. Never edited, never deleted; a wrong one is cancelled.
CREATE TABLE worker_message (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL,
  recipient_user_id TEXT NOT NULL REFERENCES user(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  sender_user_id TEXT NOT NULL REFERENCES user(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  sender_role TEXT NOT NULL CHECK(sender_role IN ('owner_admin','back_office')),
  project_id TEXT REFERENCES project(id),
  topic TEXT NOT NULL CHECK(topic IN ('hours','expenses','daily_report','other')),
  date_from TEXT CHECK(date_from IS NULL OR date_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  date_to TEXT CHECK(date_to IS NULL OR (date_from IS NOT NULL AND date_to >= date_from)),
  body TEXT CHECK(body IS NULL OR length(body) BETWEEN 1 AND 500),
  email_copy INTEGER NOT NULL DEFAULT 0 CHECK(email_copy IN (0,1)),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','done','cancelled')),
  done_at TEXT,
  done_by TEXT CHECK(done_by IS NULL OR done_by IN ('auto','worker','sender')),
  done_source_type TEXT,
  done_source_id TEXT,
  request_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK(topic <> 'other' OR body IS NOT NULL),
  CHECK(sender_user_id <> recipient_user_id),
  UNIQUE(sender_user_id, request_id, recipient_user_id)
) STRICT;
CREATE INDEX worker_message_recipient_idx ON worker_message(recipient_user_id, status, created_at);
CREATE INDEX worker_message_project_idx ON worker_message(project_id, topic, status);
CREATE INDEX worker_message_sender_idx ON worker_message(sender_user_id, created_at);

CREATE TRIGGER worker_message_no_delete BEFORE DELETE ON worker_message
BEGIN SELECT RAISE(ABORT,'worker messages are cancelled, never deleted'); END;

-- Only the closing fields change, and only from 'open'. The body is never edited.
CREATE TRIGGER worker_message_status_only_update BEFORE UPDATE ON worker_message
WHEN OLD.status <> 'open'
  OR NEW.status = 'open'
  OR NEW.id IS NOT OLD.id OR NEW.batch_id IS NOT OLD.batch_id
  OR NEW.recipient_user_id IS NOT OLD.recipient_user_id OR NEW.sender_user_id IS NOT OLD.sender_user_id
  OR NEW.sender_role IS NOT OLD.sender_role OR NEW.project_id IS NOT OLD.project_id
  OR NEW.topic IS NOT OLD.topic OR NEW.date_from IS NOT OLD.date_from OR NEW.date_to IS NOT OLD.date_to
  OR NEW.body IS NOT OLD.body OR NEW.email_copy IS NOT OLD.email_copy
  OR NEW.request_id IS NOT OLD.request_id OR NEW.created_at IS NOT OLD.created_at
  OR NEW.done_at IS NULL OR NEW.done_by IS NULL
  OR (NEW.status = 'cancelled' AND NEW.done_by <> 'sender')
BEGIN SELECT RAISE(ABORT,'a worker message only closes once'); END;

-- 3. Reviewed audit actions (7 actions, 9 registry rows).
DROP TRIGGER audit_action_registry_manifest_guard;
INSERT INTO audit_action_registry(contract_version,action,entity_type,actor_kind,owner_packet,data_classification) VALUES
 ('B5-R4','access.back_office_grant','user_capability','user','BACK_OFFICE','confidential'),
 ('B5-R4','access.back_office_switch','user_capability','user','BACK_OFFICE','confidential'),
 ('B5-R4','access.back_office_revoke','user_capability','user','BACK_OFFICE','confidential'),
 ('B5-R4','record.back_office_change_request','time_entry','user','BACK_OFFICE','confidential'),
 ('B5-R4','record.back_office_change_request','expense','user','BACK_OFFICE','confidential'),
 ('B5-R4','record.back_office_edit','time_entry','user','BACK_OFFICE','confidential'),
 ('B5-R4','record.back_office_edit','expense','user','BACK_OFFICE','confidential'),
 ('B5-R4','worker_message.send','worker_message','user','WORKER_MESSAGE','confidential'),
 ('B5-R4','worker_message.cancel','worker_message','user','WORKER_MESSAGE','confidential');
CREATE TRIGGER audit_action_registry_manifest_guard BEFORE INSERT ON audit_action_registry WHEN NOT EXISTS(
 SELECT 1 FROM audit_action_registry reviewed WHERE reviewed.contract_version=NEW.contract_version
 AND reviewed.action=NEW.action AND reviewed.entity_type=NEW.entity_type AND reviewed.actor_kind=NEW.actor_kind
 AND reviewed.owner_packet=NEW.owner_packet AND reviewed.data_classification=NEW.data_classification
)
BEGIN SELECT RAISE(ABORT,'audit action is not in the reviewed manifest'); END;
