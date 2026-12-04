-- R5: back office, messages to workers (design: plan/10-roles-back-office-messaging-navigation.md
-- sections 2.1, 5.2, 9; plan/14-data-fixes-and-migrations.md section 9.6).
--
-- NOT a numbered migration. The release lead turns this file into the next numbered migration
-- at integration time and adds, in front of it, the usual migration_contract_metadata /
-- finance_v2_cutover rebuild that admits the new version number and the migration name
-- 'back_office_worker_messages' (same block as the top of migrations/0101_*.sql).
--
-- Additive only: two new tables, their guard triggers and indexes, one new trigger on `user`
-- (no column and no CHECK change on `user`), and reviewed audit actions.
-- Notification kinds 'worker_message' and 'back_office_change' and the outbox topic
-- 'worker-message.email.requested' need no schema change (no CHECK on those columns).
--
-- Tests apply this exact file (tests/fixtures/r5-schema.ts). The code detects the tables and
-- answers 409 "needs the database update" (or hides the feature) while they are missing.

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

-- 3. Reviewed audit actions (7 actions, 8 registry rows).
DROP TRIGGER audit_action_registry_manifest_guard;
INSERT INTO audit_action_registry(contract_version,action,entity_type,actor_kind,owner_packet,data_classification) VALUES
 ('B5-R4','access.back_office_grant','user_capability','user','BACK_OFFICE','confidential'),
 ('B5-R4','access.back_office_switch','user_capability','user','BACK_OFFICE','confidential'),
 ('B5-R4','access.back_office_revoke','user_capability','user','BACK_OFFICE','confidential'),
 ('B5-R4','record.back_office_change_request','time_entry','user','BACK_OFFICE','confidential'),
 ('B5-R4','record.back_office_change_request','expense','user','BACK_OFFICE','confidential'),
 ('B5-R4','record.back_office_edit','time_entry','user','BACK_OFFICE','confidential'),
 ('B5-R4','worker_message.send','worker_message','user','WORKER_MESSAGE','confidential'),
 ('B5-R4','worker_message.cancel','worker_message','user','WORKER_MESSAGE','confidential');
CREATE TRIGGER audit_action_registry_manifest_guard BEFORE INSERT ON audit_action_registry WHEN NOT EXISTS(
 SELECT 1 FROM audit_action_registry reviewed WHERE reviewed.contract_version=NEW.contract_version
 AND reviewed.action=NEW.action AND reviewed.entity_type=NEW.entity_type AND reviewed.actor_kind=NEW.actor_kind
 AND reviewed.owner_packet=NEW.owner_packet AND reviewed.data_classification=NEW.data_classification
)
BEGIN SELECT RAISE(ABORT,'audit action is not in the reviewed manifest'); END;
