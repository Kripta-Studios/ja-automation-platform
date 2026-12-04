-- R4 finance engine (plan 08-finance-engine-and-dashboard.md sections 3.4, 6.2, 6.3).
-- Additive only: nullable columns, one index, one audit action. No table rebuild.
--
-- The lead turns this file into the numbered R4 migration at integration (after R1..R3),
-- and adds the migration name 'finance_engine_cost_lines' to the rebuilt
-- migration_contract_metadata.migration_name CHECK list in the same way 0101 did.
-- Until then the code detects the columns at runtime (finance-engine-schema.ts) and keeps
-- today's behaviour when they are missing: the freeze writes the old kinds only, the
-- engine reads issued invoices through the old kinds, and the overhead overlay stays off.
--
-- Existing columns of finance_internal_cost_snapshot keep their meaning: `currency` and
-- `amount_minor` are the amount IN THE INVOICE CURRENCY. Rows stay append-only (the
-- existing no_update / no_delete triggers are untouched).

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
