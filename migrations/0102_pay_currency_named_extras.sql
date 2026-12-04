-- J&A B5 migration 102 (R1): pay currency, named extras, expense quantity.
-- Design: plan 02 sections 1.1, 2.3.2, 10, 11; plan 14 section 9.2. Additive only: no business
-- table rebuild, no foreign keys off, no update of business rows. Every new column is NULL for
-- existing rows and NULL keeps today's meaning.
--
-- 1. Contract metadata rebuilt only to admit version 102 in its reviewed CHECK lists.
-- 2. project_member.pay_currency: the one currency a person is paid in on a project
--    (NULL = the project currency). assignment_extra.worker_currency: stored copy on each
--    Extras version, derived from pay_currency at save (NULL = same as currency).
-- 3. assignment_extra_item: named items of one Extras version (append-only, inserted with the
--    newest version only). project_extra_default / project_extra_default_item: versions of
--    "Defaults for new people" per project (append-only, versions follow one another).
-- 4. expense.quantity / unit_amount_minor (amount_minor = quantity x unit exactly, or neither
--    is set) and expense.assignment_extra_item_id (link to the item it is billed by).
-- 5. Pay currency fixed once pay of that person on that project is approved or settled.
-- 6. invoiced_expense_no_update and draft_invoice_expense_source_no_update recreated with the
--    three new expense columns (text otherwise copied from schema 101).
-- 7. Reviewed audit actions: pay currency set, project extras defaults set, claim cover choice.

DROP TRIGGER migration_contract_metadata_no_update;
DROP TRIGGER migration_contract_metadata_no_delete;
DROP TRIGGER migration_contract_metadata_no_replace;
DROP TRIGGER finance_v2_cutover_no_update;
DROP TRIGGER finance_v2_cutover_no_delete;
DROP TRIGGER finance_v2_cutover_no_replace;
ALTER TABLE migration_contract_metadata RENAME TO migration_contract_metadata_v102;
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
INSERT INTO migration_contract_metadata SELECT * FROM migration_contract_metadata_v102;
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
DROP TABLE migration_contract_metadata_v102;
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

ALTER TABLE project_member ADD COLUMN pay_currency TEXT
  CHECK(pay_currency IS NULL OR (pay_currency=upper(pay_currency) AND pay_currency GLOB '[A-Z][A-Z][A-Z]'));
ALTER TABLE assignment_extra ADD COLUMN worker_currency TEXT
  CHECK(worker_currency IS NULL OR (worker_currency=upper(worker_currency) AND worker_currency GLOB '[A-Z][A-Z][A-Z]'));

CREATE TABLE assignment_extra_item(
  id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 200),
  assignment_extra_id TEXT NOT NULL REFERENCES assignment_extra(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  position INTEGER NOT NULL CHECK(position BETWEEN 1 AND 20),
  kind TEXT NOT NULL CHECK(kind IN('per_diem','meals','safety','hotel','travel','other')),
  name TEXT CHECK(name IS NULL OR length(trim(name)) BETWEEN 1 AND 60),
  counted TEXT NOT NULL CHECK(counted IN('day','month','quantity')),
  client_unit_minor INTEGER CHECK(client_unit_minor IS NULL OR client_unit_minor BETWEEN 1 AND 100000000000),
  worker_unit_minor INTEGER CHECK(worker_unit_minor IS NULL OR worker_unit_minor BETWEEN 1 AND 100000000000),
  invoice_text TEXT CHECK(invoice_text IS NULL OR length(invoice_text)<=120),
  replaces_categories_json TEXT NOT NULL DEFAULT '[]'
    CHECK(json_valid(replaces_categories_json) AND json_type(replaces_categories_json)='array'),
  UNIQUE(assignment_extra_id,position),
  CHECK(kind<>'other' OR name IS NOT NULL),
  CHECK(client_unit_minor IS NOT NULL OR worker_unit_minor IS NOT NULL)
) STRICT;
CREATE TRIGGER assignment_extra_item_current_version BEFORE INSERT ON assignment_extra_item
WHEN EXISTS(
  SELECT 1 FROM assignment_extra parent JOIN assignment_extra newer
    ON newer.project_member_id=parent.project_member_id AND newer.version>parent.version
  WHERE parent.id=NEW.assignment_extra_id)
BEGIN SELECT RAISE(ABORT,'extras items can only be added to the current version'); END;
CREATE TRIGGER assignment_extra_item_no_update BEFORE UPDATE ON assignment_extra_item
BEGIN SELECT RAISE(ABORT,'assignment extras are append-only'); END;
CREATE TRIGGER assignment_extra_item_no_delete BEFORE DELETE ON assignment_extra_item
BEGIN SELECT RAISE(ABORT,'assignment extras are append-only'); END;

CREATE TABLE project_extra_default(
  id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 200),
  project_id TEXT NOT NULL REFERENCES project(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  version INTEGER NOT NULL CHECK(version>=1),
  effective_from TEXT CHECK(effective_from IS NULL OR (
    length(effective_from)=10 AND effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'
    AND date(effective_from) IS NOT NULL AND date(effective_from)=effective_from)),
  created_by TEXT NOT NULL REFERENCES user(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  created_at TEXT NOT NULL CHECK(length(created_at)>0),
  UNIQUE(project_id,version)
) STRICT;
CREATE TRIGGER project_extra_default_no_update BEFORE UPDATE ON project_extra_default
BEGIN SELECT RAISE(ABORT,'project extras defaults are append-only'); END;
CREATE TRIGGER project_extra_default_no_delete BEFORE DELETE ON project_extra_default
BEGIN SELECT RAISE(ABORT,'project extras defaults are append-only'); END;
CREATE TRIGGER project_extra_default_version_guard BEFORE INSERT ON project_extra_default
WHEN NEW.version<>COALESCE((SELECT MAX(d.version) FROM project_extra_default d WHERE d.project_id=NEW.project_id),0)+1
BEGIN SELECT RAISE(ABORT,'project extras defaults version does not follow the current version'); END;

CREATE TABLE project_extra_default_item(
  id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 200),
  project_extra_default_id TEXT NOT NULL REFERENCES project_extra_default(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  position INTEGER NOT NULL CHECK(position BETWEEN 1 AND 20),
  kind TEXT NOT NULL CHECK(kind IN('per_diem','meals','safety','hotel','travel','other')),
  name TEXT CHECK(name IS NULL OR length(trim(name)) BETWEEN 1 AND 60),
  counted TEXT NOT NULL CHECK(counted IN('day','month','quantity')),
  client_unit_minor INTEGER CHECK(client_unit_minor IS NULL OR client_unit_minor BETWEEN 1 AND 100000000000),
  worker_unit_minor INTEGER CHECK(worker_unit_minor IS NULL OR worker_unit_minor BETWEEN 1 AND 100000000000),
  invoice_text TEXT CHECK(invoice_text IS NULL OR length(invoice_text)<=120),
  replaces_categories_json TEXT NOT NULL DEFAULT '[]'
    CHECK(json_valid(replaces_categories_json) AND json_type(replaces_categories_json)='array'),
  worker_currency TEXT CHECK(worker_currency IS NULL OR (worker_currency=upper(worker_currency) AND worker_currency GLOB '[A-Z][A-Z][A-Z]')),
  UNIQUE(project_extra_default_id,position),
  CHECK(kind<>'other' OR name IS NOT NULL),
  CHECK(client_unit_minor IS NOT NULL OR worker_unit_minor IS NOT NULL)
) STRICT;
CREATE TRIGGER project_extra_default_item_no_update BEFORE UPDATE ON project_extra_default_item
BEGIN SELECT RAISE(ABORT,'project extras defaults are append-only'); END;
CREATE TRIGGER project_extra_default_item_no_delete BEFORE DELETE ON project_extra_default_item
BEGIN SELECT RAISE(ABORT,'project extras defaults are append-only'); END;

ALTER TABLE expense ADD COLUMN quantity INTEGER CHECK(quantity IS NULL OR quantity BETWEEN 1 AND 9999);
ALTER TABLE expense ADD COLUMN unit_amount_minor INTEGER CHECK(unit_amount_minor IS NULL OR unit_amount_minor >= 0);
ALTER TABLE expense ADD COLUMN assignment_extra_item_id TEXT REFERENCES assignment_extra_item(id);
CREATE INDEX expense_assignment_extra_item_idx ON expense(assignment_extra_item_id)
  WHERE assignment_extra_item_id IS NOT NULL;
CREATE TRIGGER expense_quantity_exact_insert BEFORE INSERT ON expense
WHEN (NEW.quantity IS NULL) <> (NEW.unit_amount_minor IS NULL)
  OR (NEW.quantity IS NOT NULL AND NEW.amount_minor <> NEW.quantity*NEW.unit_amount_minor)
BEGIN SELECT RAISE(ABORT,'expense amount must equal quantity x unit amount'); END;
CREATE TRIGGER expense_quantity_exact_update BEFORE UPDATE OF amount_minor,quantity,unit_amount_minor ON expense
WHEN (NEW.quantity IS NULL) <> (NEW.unit_amount_minor IS NULL)
  OR (NEW.quantity IS NOT NULL AND NEW.amount_minor <> NEW.quantity*NEW.unit_amount_minor)
BEGIN SELECT RAISE(ABORT,'expense amount must equal quantity x unit amount'); END;

CREATE TRIGGER project_member_pay_currency_guard BEFORE UPDATE OF pay_currency ON project_member
WHEN NEW.pay_currency IS NOT OLD.pay_currency AND EXISTS(
  SELECT 1 FROM compensation_settlement s
  WHERE s.worker_id=OLD.user_id AND s.project_id=OLD.project_id AND s.state IN ('approved','settled'))
BEGIN SELECT RAISE(ABORT,'pay currency is fixed once pay is settled'); END;

DROP TRIGGER invoiced_expense_no_update;
CREATE TRIGGER invoiced_expense_no_update
BEFORE UPDATE ON expense
WHEN OLD.invoice_id IS NOT NULL AND (
  NEW.id IS NOT OLD.id OR
  NEW.project_id IS NOT OLD.project_id OR
  NEW.worker_id IS NOT OLD.worker_id OR
  NEW.spent_on IS NOT OLD.spent_on OR
  NEW.category IS NOT OLD.category OR
  NEW.currency IS NOT OLD.currency OR
  NEW.amount_minor IS NOT OLD.amount_minor OR
  NEW.client_treatment IS NOT OLD.client_treatment OR
  NEW.approval_state IS NOT OLD.approval_state OR
  (NEW.invoice_id IS NOT OLD.invoice_id AND NOT (NEW.invoice_id IS NULL AND EXISTS(SELECT 1 FROM invoice_void_source_release r WHERE r.invoice_id=OLD.invoice_id AND r.source_type='expense' AND r.source_id=OLD.id))) OR
  NEW.created_at IS NOT OLD.created_at OR
  NEW.vendor IS NOT OLD.vendor OR
  NEW.description IS NOT OLD.description OR
  NEW.who_paid IS NOT OLD.who_paid OR
  NEW.receipt_document_id IS NOT OLD.receipt_document_id OR
  NEW.receipt_required IS NOT OLD.receipt_required OR
  NEW.submitted_at IS NOT OLD.submitted_at OR
  NEW.approved_by IS NOT OLD.approved_by OR
  NEW.approved_at IS NOT OLD.approved_at OR
  NEW.finance_approved_by IS NOT OLD.finance_approved_by OR
  NEW.finance_approved_at IS NOT OLD.finance_approved_at OR
  NEW.tax_amount_minor IS NOT OLD.tax_amount_minor OR
  NEW.payment_method IS NOT OLD.payment_method OR
  NEW.markup_bps IS NOT OLD.markup_bps OR
  NEW.project_currency_amount_minor IS NOT OLD.project_currency_amount_minor OR
  NEW.billing_treatment IS NOT OLD.billing_treatment OR
  (NEW.billing_state IS NOT OLD.billing_state AND NOT (NEW.invoice_id IS NULL AND EXISTS(SELECT 1 FROM invoice_void_source_release r WHERE r.invoice_id=OLD.invoice_id AND r.source_type='expense' AND r.source_id=OLD.id))) OR
  NEW.billing_amount_minor IS NOT OLD.billing_amount_minor OR
  (NEW.billing_lock_id IS NOT OLD.billing_lock_id AND NOT (NEW.invoice_id IS NULL AND EXISTS(SELECT 1 FROM invoice_void_source_release r WHERE r.invoice_id=OLD.invoice_id AND r.source_type='expense' AND r.source_id=OLD.id))) OR
  NEW.fx_rate_bps IS NOT OLD.fx_rate_bps OR
  NEW.expected_reimbursement_on IS NOT OLD.expected_reimbursement_on OR
  NEW.expected_recovery_on IS NOT OLD.expected_recovery_on OR
  NEW.commercial_classification_state IS NOT OLD.commercial_classification_state OR
  NEW.occurred_time_local IS NOT OLD.occurred_time_local OR
  NEW.time_entry_id IS NOT OLD.time_entry_id OR
  NEW.expense_policy_required IS NOT OLD.expense_policy_required OR
  NEW.assignment_expense_policy_id IS NOT OLD.assignment_expense_policy_id OR
  NEW.quantity IS NOT OLD.quantity OR
  NEW.unit_amount_minor IS NOT OLD.unit_amount_minor OR
  NEW.assignment_extra_item_id IS NOT OLD.assignment_extra_item_id OR
  (NEW.reimbursement_amount_minor IS NOT OLD.reimbursement_amount_minor AND
    NOT ((OLD.reimbursement_amount_minor IS NULL AND NEW.reimbursement_amount_minor = OLD.amount_minor) OR
      (OLD.expense_policy_required=0 AND OLD.reimbursement_state<>'reimbursed' AND
       NEW.reimbursement_state='reimbursed' AND NEW.reimbursement_amount_minor=OLD.amount_minor)))
)
BEGIN
  SELECT RAISE(ABORT, 'invoiced expense is immutable; create an adjustment');
END;
DROP TRIGGER draft_invoice_expense_source_no_update;
CREATE TRIGGER draft_invoice_expense_source_no_update
BEFORE UPDATE ON expense
WHEN EXISTS(
  SELECT 1 FROM invoice_source s JOIN invoice i ON i.id=s.invoice_id
  WHERE s.source_type='expense' AND s.source_id=OLD.id AND i.state IN('draft','approved')
)
AND(
  NEW.project_id IS NOT OLD.project_id OR NEW.worker_id IS NOT OLD.worker_id OR
  NEW.spent_on IS NOT OLD.spent_on OR NEW.category IS NOT OLD.category OR NEW.vendor IS NOT OLD.vendor OR
  NEW.description IS NOT OLD.description OR NEW.currency IS NOT OLD.currency OR NEW.amount_minor IS NOT OLD.amount_minor OR
  NEW.client_treatment IS NOT OLD.client_treatment OR NEW.who_paid IS NOT OLD.who_paid OR
  NEW.payment_method IS NOT OLD.payment_method OR NEW.receipt_required IS NOT OLD.receipt_required OR
  NEW.receipt_document_id IS NOT OLD.receipt_document_id OR NEW.tax_amount_minor IS NOT OLD.tax_amount_minor OR
  NEW.markup_bps IS NOT OLD.markup_bps OR NEW.project_currency_amount_minor IS NOT OLD.project_currency_amount_minor OR
  NEW.billing_treatment IS NOT OLD.billing_treatment OR NEW.billing_amount_minor IS NOT OLD.billing_amount_minor OR
  NEW.fx_rate_bps IS NOT OLD.fx_rate_bps OR
  NEW.quantity IS NOT OLD.quantity OR NEW.unit_amount_minor IS NOT OLD.unit_amount_minor OR
  NEW.assignment_extra_item_id IS NOT OLD.assignment_extra_item_id
)
BEGIN SELECT RAISE(ABORT,'draft invoice expense source is immutable'); END;

DROP TRIGGER audit_action_registry_manifest_guard;
INSERT INTO audit_action_registry(contract_version,action,entity_type,actor_kind,owner_packet,data_classification) VALUES
 ('B5-R4','assignment.pay_currency_set','project_member','user','WP-EXTRAS','restricted'),
 ('B5-R4','project.extra_defaults_set','project','user','WP-EXTRAS','restricted'),
 ('B5-R4','expense.claim_cover_choice','expense','user','WP-EXTRAS','restricted');
CREATE TRIGGER audit_action_registry_manifest_guard BEFORE INSERT ON audit_action_registry WHEN NOT EXISTS(
 SELECT 1 FROM audit_action_registry reviewed WHERE reviewed.contract_version=NEW.contract_version
 AND reviewed.action=NEW.action AND reviewed.entity_type=NEW.entity_type AND reviewed.actor_kind=NEW.actor_kind
 AND reviewed.owner_packet=NEW.owner_packet AND reviewed.data_classification=NEW.data_classification
)
BEGIN SELECT RAISE(ABORT,'audit action is not in the reviewed manifest'); END;
