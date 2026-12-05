-- R3 (plan 04-invoicing section 10, plan 14 section 9.4): a client has several offices, each
-- with its own invoice address, tax id and main contact. A contact may belong to one office and
-- a project points to the office its invoices go to. Invoices freeze the office (name, address)
-- and the recipients in their issued snapshot JSON, so no invoice column is added.
--
-- Additive only: new table, nullable columns, triggers, audit actions. No business row is
-- updated. NULL everywhere = today's behaviour (client address, client billing e-mail).
--
-- 1. Contract metadata rebuilt only to admit version 104 in its reviewed CHECK lists. It keeps
--    the range and name list of 0106 (19..106, all names incl. 102, 103, 105, 106), so this file
--    also applies after 0105 and 0106 without narrowing what they admitted.
-- 2. client_office (archived, never deleted), client_contact.office_id,
--    project.client_office_id, legal_entity.issuer_group_id (plan 04 section 1.4).
-- 3. project_member.bill_to_client (plan 10 section 7, plan 14 section 9.4): "Not billed to
--    the client" per person on a project. Default 1 = billed = today. project_member has no
--    column-listing trigger, so none is recreated.
-- 4. invoice_extra_adjustment (plan 14 section 9.4): per-invoice per diem / allowance days.
--    A new table instead of the two columns of plan 04 section 14, so the append-only
--    invoice_line_override and its column-listing trigger stay exactly as they are. Its three
--    triggers copy invoice_line_override's (draft-only insert, append-only update where only
--    superseded_at may be set and only on a draft, retained once the invoice leaves draft).
-- 5. Reviewed audit actions for offices, the issuer group, the per-person billing switch and
--    the per-invoice days adjustment.

DROP TRIGGER migration_contract_metadata_no_update;
DROP TRIGGER migration_contract_metadata_no_delete;
DROP TRIGGER migration_contract_metadata_no_replace;
DROP TRIGGER finance_v2_cutover_no_update;
DROP TRIGGER finance_v2_cutover_no_delete;
DROP TRIGGER finance_v2_cutover_no_replace;
ALTER TABLE migration_contract_metadata RENAME TO migration_contract_metadata_v104;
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
INSERT INTO migration_contract_metadata SELECT * FROM migration_contract_metadata_v104;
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
DROP TABLE migration_contract_metadata_v104;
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

CREATE TABLE client_office(
  id TEXT PRIMARY KEY CHECK(length(id)>0),
  client_id TEXT NOT NULL REFERENCES client(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
  billing_address TEXT NOT NULL CHECK(length(trim(billing_address)) BETWEEN 1 AND 2000),
  tax_id TEXT CHECK(tax_id IS NULL OR length(tax_id)<=64),
  default_contact_id TEXT REFERENCES client_contact(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  archived_at TEXT CHECK(archived_at IS NULL OR length(archived_at)>0),
  created_at TEXT NOT NULL CHECK(length(created_at)>0),
  updated_at TEXT NOT NULL CHECK(length(updated_at)>0),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1)
) STRICT;
CREATE UNIQUE INDEX client_office_name_unique
  ON client_office(client_id, lower(trim(name))) WHERE archived_at IS NULL;
CREATE INDEX client_office_client_idx ON client_office(client_id, archived_at);
CREATE INDEX client_office_default_contact_idx ON client_office(default_contact_id);
CREATE TRIGGER client_office_no_delete BEFORE DELETE ON client_office
BEGIN SELECT RAISE(ABORT,'client office history retained'); END;
CREATE TRIGGER client_office_client_immutable BEFORE UPDATE OF client_id ON client_office
WHEN NEW.client_id<>OLD.client_id
BEGIN SELECT RAISE(ABORT,'client office cannot move to another client'); END;
CREATE TRIGGER client_office_default_contact_insert BEFORE INSERT ON client_office
WHEN NEW.default_contact_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM client_contact WHERE id=NEW.default_contact_id AND client_id=NEW.client_id)
BEGIN SELECT RAISE(ABORT,'office contact must belong to the office client'); END;
CREATE TRIGGER client_office_default_contact_update BEFORE UPDATE OF default_contact_id,client_id ON client_office
WHEN NEW.default_contact_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM client_contact WHERE id=NEW.default_contact_id AND client_id=NEW.client_id)
BEGIN SELECT RAISE(ABORT,'office contact must belong to the office client'); END;

ALTER TABLE client_contact ADD COLUMN office_id TEXT REFERENCES client_office(id) ON DELETE RESTRICT;
CREATE INDEX client_contact_office_idx ON client_contact(office_id);
CREATE TRIGGER client_contact_office_insert BEFORE INSERT ON client_contact
WHEN NEW.office_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM client_office WHERE id=NEW.office_id AND client_id=NEW.client_id)
BEGIN SELECT RAISE(ABORT,'contact office must belong to the contact client'); END;
CREATE TRIGGER client_contact_office_update BEFORE UPDATE OF office_id,client_id ON client_contact
WHEN NEW.office_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM client_office WHERE id=NEW.office_id AND client_id=NEW.client_id)
BEGIN SELECT RAISE(ABORT,'contact office must belong to the contact client'); END;
CREATE TRIGGER client_contact_office_default_client_update BEFORE UPDATE OF client_id ON client_contact
WHEN EXISTS(SELECT 1 FROM client_office WHERE default_contact_id=OLD.id AND client_id<>NEW.client_id)
BEGIN SELECT RAISE(ABORT,'office contact must remain under the office client'); END;

ALTER TABLE project ADD COLUMN client_office_id TEXT REFERENCES client_office(id) ON DELETE RESTRICT;
CREATE INDEX project_client_office_idx ON project(client_office_id);
CREATE TRIGGER project_client_office_insert BEFORE INSERT ON project
WHEN NEW.client_office_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM client_office WHERE id=NEW.client_office_id AND client_id=NEW.client_id)
BEGIN SELECT RAISE(ABORT,'project office must belong to the project client'); END;
CREATE TRIGGER project_client_office_update BEFORE UPDATE OF client_office_id,client_id ON project
WHEN NEW.client_office_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM client_office WHERE id=NEW.client_office_id AND client_id=NEW.client_id)
BEGIN SELECT RAISE(ABORT,'project office must belong to the project client'); END;

-- One company that invoices in several currencies (plan 04 section 1.4). NULL = its own company.
-- legal_entity_archive_guard already refuses any change to an archived row.
ALTER TABLE legal_entity ADD COLUMN issuer_group_id TEXT CHECK(issuer_group_id IS NULL OR length(issuer_group_id) BETWEEN 1 AND 100);
CREATE INDEX legal_entity_issuer_group_idx ON legal_entity(issuer_group_id) WHERE issuer_group_id IS NOT NULL;

-- "Not billed to the client" per person on a project (1 = billed, as today).
ALTER TABLE project_member ADD COLUMN bill_to_client INTEGER NOT NULL DEFAULT 1 CHECK(bill_to_client IN (0,1));

-- Per diem / allowance days added to or removed from one invoice, with a required reason.
CREATE TABLE invoice_extra_adjustment(
  id TEXT PRIMARY KEY CHECK(length(id)>0),
  invoice_id TEXT NOT NULL REFERENCES invoice(id) ON UPDATE RESTRICT ON DELETE CASCADE,
  worker_id TEXT NOT NULL REFERENCES user(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  item_kind TEXT NOT NULL CHECK(length(item_kind) BETWEEN 1 AND 64),
  item_name TEXT CHECK(item_name IS NULL OR length(item_name)<=60),
  add_units_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(add_units_json) AND json_type(add_units_json)='array'),
  remove_units_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(remove_units_json) AND json_type(remove_units_json)='array'),
  reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 3 AND 2000),
  created_by TEXT NOT NULL REFERENCES user(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  created_at TEXT NOT NULL CHECK(length(created_at)>0),
  superseded_at TEXT CHECK(superseded_at IS NULL OR length(superseded_at)>0)
) STRICT;
CREATE UNIQUE INDEX invoice_extra_adjustment_active_uq
  ON invoice_extra_adjustment(invoice_id,worker_id,item_kind,COALESCE(item_name,''))
  WHERE superseded_at IS NULL;
CREATE INDEX invoice_extra_adjustment_invoice_idx ON invoice_extra_adjustment(invoice_id,created_at);
CREATE TRIGGER invoice_extra_adjustment_draft_insert BEFORE INSERT ON invoice_extra_adjustment
WHEN NEW.superseded_at IS NOT NULL OR NOT EXISTS(
  SELECT 1 FROM invoice WHERE id=NEW.invoice_id AND state='draft' AND invoice_number IS NULL AND issued_at IS NULL
)
BEGIN SELECT RAISE(ABORT,'invoice extra adjustments can only be added to an unissued draft'); END;
CREATE TRIGGER invoice_extra_adjustment_append_only BEFORE UPDATE ON invoice_extra_adjustment
WHEN OLD.superseded_at IS NOT NULL OR NEW.superseded_at IS NULL
  OR NEW.id IS NOT OLD.id OR NEW.invoice_id IS NOT OLD.invoice_id OR NEW.worker_id IS NOT OLD.worker_id
  OR NEW.item_kind IS NOT OLD.item_kind OR NEW.item_name IS NOT OLD.item_name
  OR NEW.add_units_json IS NOT OLD.add_units_json OR NEW.remove_units_json IS NOT OLD.remove_units_json
  OR NEW.reason IS NOT OLD.reason OR NEW.created_by IS NOT OLD.created_by OR NEW.created_at IS NOT OLD.created_at
  OR NOT EXISTS(SELECT 1 FROM invoice WHERE id=OLD.invoice_id AND state='draft' AND invoice_number IS NULL AND issued_at IS NULL)
BEGIN SELECT RAISE(ABORT,'invoice extra adjustments are append-only and frozen once the invoice leaves draft'); END;
CREATE TRIGGER invoice_extra_adjustment_retained BEFORE DELETE ON invoice_extra_adjustment
WHEN EXISTS(SELECT 1 FROM invoice WHERE id=OLD.invoice_id AND (state<>'draft' OR invoice_number IS NOT NULL OR issued_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT,'invoice extra adjustments of an approved or issued invoice are retained'); END;

DROP TRIGGER audit_action_registry_manifest_guard;
INSERT INTO audit_action_registry(contract_version,action,entity_type,actor_kind,owner_packet,data_classification) VALUES
 ('B5-R4','client_office.create','client_office','user','R3_OFFICES','confidential'),
 ('B5-R4','client_office.update','client_office','user','R3_OFFICES','confidential'),
 ('B5-R4','client_office.archive','client_office','user','R3_OFFICES','confidential'),
 ('B5-R4','client_office.restore','client_office','user','R3_OFFICES','confidential'),
 ('B5-R4','legal_entity.group_set','legal_entity','user','R3_OFFICES','restricted'),
 ('B5-R4','assignment.bill_to_client_change','project_member','user','R3_OFFICES','confidential'),
 ('B5-R4','invoice.extra_days_adjust','invoice','user','R3_OFFICES','restricted');
CREATE TRIGGER audit_action_registry_manifest_guard BEFORE INSERT ON audit_action_registry WHEN NOT EXISTS(
 SELECT 1 FROM audit_action_registry reviewed WHERE reviewed.contract_version=NEW.contract_version
 AND reviewed.action=NEW.action AND reviewed.entity_type=NEW.entity_type AND reviewed.actor_kind=NEW.actor_kind
 AND reviewed.owner_packet=NEW.owner_packet AND reviewed.data_classification=NEW.data_classification
)
BEGIN SELECT RAISE(ABORT,'audit action is not in the reviewed manifest'); END;
