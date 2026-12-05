-- "Amount invoiced outside" (open point 26, Álvaro 2026-12-05; plan 08 section 3.3 rule 3).
--
-- NOT a numbered migration. The release lead turns this file into the next numbered migration
-- at integration and adds, in front of it, the usual migration_contract_metadata /
-- finance_v2_cutover rebuild that admits the new version number and the migration name
-- 'external_invoice_income' (same block as the top of migrations/0106_*.sql).
--
-- Additive only: one new table, its indexes and two reviewed audit actions. The previous
-- build ignores the table. Tests apply this exact file (tests/fixtures/ext-income-schema.ts).
-- While the table is missing the code keeps today's behaviour: hours and expenses invoiced
-- outside stay out of Profit, and typing an amount answers 409 "needs the database update".
--
-- One row = the amount the client was invoiced OUTSIDE the system for one time entry or one
-- expense that is marked "invoiced outside the system". Optional: no row = the income is not
-- known here (the entry stays out of Profit). The row only counts while the mark is live; an
-- undo, a reopen or a delete removes it. Every write and removal is audited
-- (time.external_invoice_income / expense.external_invoice_income, with before and after).
-- `amount_minor` is in `currency` (the currency of the outside invoice, any supported code);
-- the finance engine converts it once with the ECB rate of `invoice_date` (an estimate).
CREATE TABLE external_invoice_income (
  id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 200),
  time_entry_id TEXT REFERENCES time_entry(id) ON UPDATE RESTRICT ON DELETE CASCADE,
  expense_id TEXT REFERENCES expense(id) ON UPDATE RESTRICT ON DELETE CASCADE,
  amount_minor INTEGER NOT NULL CHECK(amount_minor > 0 AND amount_minor <= 999999999999999),
  currency TEXT NOT NULL CHECK(length(currency)=3 AND currency NOT GLOB '*[^A-Z]*'),
  invoice_date TEXT NOT NULL CHECK(length(invoice_date)=10 AND invoice_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  reference TEXT CHECK(reference IS NULL OR length(reference) BETWEEN 1 AND 200),
  -- Several entries typed as one total ("split by hours"): the batch and its total.
  batch_id TEXT CHECK(batch_id IS NULL OR length(batch_id) BETWEEN 1 AND 200),
  batch_total_minor INTEGER CHECK(batch_total_minor IS NULL OR batch_total_minor > 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
  created_by TEXT NOT NULL REFERENCES user(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_by TEXT NOT NULL REFERENCES user(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  updated_at TEXT NOT NULL,
  CHECK((time_entry_id IS NULL) <> (expense_id IS NULL)),
  CHECK((batch_id IS NULL) = (batch_total_minor IS NULL))
) STRICT;
CREATE UNIQUE INDEX external_invoice_income_time_uq
  ON external_invoice_income(time_entry_id) WHERE time_entry_id IS NOT NULL;
CREATE UNIQUE INDEX external_invoice_income_expense_uq
  ON external_invoice_income(expense_id) WHERE expense_id IS NOT NULL;

-- Reviewed audit actions (2 actions, 2 registry rows).
DROP TRIGGER audit_action_registry_manifest_guard;
INSERT INTO audit_action_registry(contract_version,action,entity_type,actor_kind,owner_packet,data_classification) VALUES
 ('B5-R4','time.external_invoice_income','time_entry','user','OWNER_TIME','confidential'),
 ('B5-R4','expense.external_invoice_income','expense','user','OWNER_TIME','confidential');
CREATE TRIGGER audit_action_registry_manifest_guard BEFORE INSERT ON audit_action_registry WHEN NOT EXISTS(
 SELECT 1 FROM audit_action_registry reviewed WHERE reviewed.contract_version=NEW.contract_version
 AND reviewed.action=NEW.action AND reviewed.entity_type=NEW.entity_type AND reviewed.actor_kind=NEW.actor_kind
 AND reviewed.owner_packet=NEW.owner_packet AND reviewed.data_classification=NEW.data_classification
)
BEGIN SELECT RAISE(ABORT,'audit action is not in the reviewed manifest'); END;
