export {
  hasEmailConsent,
  quarantineUnconfirmedEmail,
  CONFIRMABLE_EMAIL_TOPICS,
} from './core/email-policy.ts';
export {
  EmailConfirmationError,
  INVITATION_LINK_PLACEHOLDER,
  assertEmailConfirmed,
  assertEmailBatchConfirmed,
  emailPreviewFingerprint,
  invitationEmailPreview,
  invoiceAttachmentFilename,
  invoiceEmailCopy,
  invoiceEmailPreview,
  isEmailFingerprint,
  publicInquiryEmailPreview,
  withEmailFingerprint,
  workerMessageEmailPreview,
  emailBatchFingerprint,
  type ConfirmedEmailPreview,
  type EmailPreview,
  type EmailPreviewAttachment,
  type EmailPreviewKind,
} from './core/email-preview.ts';
export { createProjectWithCopiedSettings } from './domains/commercial/new-project-settings.ts';
export {
  DOCUMENT_KINDS,
  SERVICE_REPORT_ARTIFACT_TYPE,
  artifactTypeForKind,
  documentClassificationFacts,
  isDocumentKind,
  listServiceReportsForProject,
  ownTimeEntryIdsForPeriod,
  parseWorkPeriod,
  serviceReportMetadata,
  type DocumentClassificationView,
  type DocumentKind,
  type DocumentWorkPeriod,
  type ServiceReportListing,
} from './domains/documents/document-work-kind.ts';
export {
  ProjectBillingSetupRepository,
  percentToBasisPoints,
  projectCalendarDate,
  type ProjectBillingSetupInput,
  type ProjectPersonTermsInput,
  type ProjectBillingSetupSaveOutcome,
} from './domains/billing/project-billing-setup-repository.ts';
export {
  ensureIssuerReady,
  issuerHasCanonicalRevision,
  ISSUER_ASSIGNMENT_CONFLICT,
  type IssuerReadyInput,
  type IssuerReadyResult,
} from './domains/billing/issuer-readiness.ts';
export {
  clientOfficesAvailable,
  draftBillToChoice,
  resolveBillTo,
  resolveInvoiceBillTo,
  MAX_INVOICE_RECIPIENTS,
  type ClientOfficeInput,
  type ClientOfficeRow,
  type InvoiceRecipients,
  type ResolvedBillTo,
} from './domains/clients/client-offices.ts';
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  lstatSync,
  readFileSync,
  readdirSync,
  statfsSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, parse, relative, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

type DeploymentIdentity = Readonly<{ tenantId: string; deploymentId: string }>;

const DEPLOYMENT_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{2,63}$/;
const RESERVED_E2E_TENANT_ID = 'e2e-client-essential-tenant';
const RESERVED_E2E_DEPLOYMENT_ID = 'e2e-client-essential-deployment';

function resolveRequiredDeploymentIdentity(): DeploymentIdentity {
  const read = (name: 'JA_TENANT_ID' | 'JA_DEPLOYMENT_ID'): string => {
    const value = process.env[name];
    if (!value || value !== value.trim() || !DEPLOYMENT_ID_PATTERN.test(value)) {
      throw new Error(`${name} must be configured as a lowercase deployment identifier`);
    }
    return value;
  };
  const identity = { tenantId: read('JA_TENANT_ID'), deploymentId: read('JA_DEPLOYMENT_ID') };
  if (
    process.env.NODE_ENV === 'production' &&
    identity.tenantId === RESERVED_E2E_TENANT_ID &&
    identity.deploymentId === RESERVED_E2E_DEPLOYMENT_ID
  )
    throw new Error('Reserved E2E deployment identity cannot be used in production');
  return identity;
}

export function deploymentIdentityFromEnvironment(): DeploymentIdentity {
  return resolveRequiredDeploymentIdentity();
}

function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string')
    return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Legacy JSON contains a non-finite number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(',')}}`;
  }
  throw new Error('Unsupported legacy JSON value');
}

function canonicalJsonHash(value: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error('Legacy offline payload/result is not valid JSON');
  }
  return sha256(canonicalJson(parsed));
}

function installMigrationFunctions(sqlite: DatabaseSync): void {
  // 0020 validates every finance evidence blob with this deterministic UDF.
  // Register it on the same connection before any reviewed B5 SQL executes.
  sqlite.function('ja_finance_hash_v1', { deterministic: true }, (value: unknown): string => {
    if (typeof value === 'string') return sha256(value);
    if (value instanceof Uint8Array) return sha256(value);
    throw new Error('Finance evidence hash requires a text or blob value');
  });
}

function assertExistingDeploymentIdentity(
  sqlite: DatabaseSync,
  identity: DeploymentIdentity,
): void {
  const table = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='deployment_identity'")
    .get() as { name: string } | undefined;
  if (!table) return;
  const existing = sqlite
    .prepare('SELECT tenant_id,deployment_id FROM deployment_identity WHERE singleton=1')
    .get() as { tenant_id: string; deployment_id: string } | undefined;
  if (!existing) throw new Error('DEPLOYMENT_IDENTITY_MISSING');
  if (existing.tenant_id !== identity.tenantId || existing.deployment_id !== identity.deploymentId)
    throw new Error('DEPLOYMENT_IDENTITY_MISMATCH');
}

function createMigrationContext(sqlite: DatabaseSync, identity: DeploymentIdentity): void {
  sqlite.exec('DROP TABLE IF EXISTS temp.ja_migration_context');
  sqlite.exec('DROP TABLE IF EXISTS temp.technical_report_date_backfill');
  sqlite.exec('DROP TABLE IF EXISTS temp.legacy_offline_hash_backfill');
  sqlite.exec('DROP TABLE IF EXISTS temp.legacy_audit_registry_backfill');
  sqlite.exec(`
    CREATE TEMP TABLE ja_migration_context(
      singleton INTEGER PRIMARY KEY CHECK(singleton=1),
      tenant_id TEXT NOT NULL,
      deployment_id TEXT NOT NULL
    );
    CREATE TEMP TABLE technical_report_date_backfill(
      report_id TEXT PRIMARY KEY NOT NULL,
      report_date TEXT NOT NULL
    ) WITHOUT ROWID;
    CREATE TEMP TABLE legacy_offline_hash_backfill(
      source_table TEXT NOT NULL CHECK(source_table IN ('offline_mutation','mutation_receipt')),
      mutation_id TEXT NOT NULL,
      payload_sha256 TEXT NOT NULL CHECK(length(payload_sha256)=64),
      result_sha256 TEXT NOT NULL CHECK(length(result_sha256)=64),
      PRIMARY KEY(source_table,mutation_id)
    ) WITHOUT ROWID;
    CREATE TEMP TABLE legacy_audit_registry_backfill(
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      actor_kind TEXT NOT NULL CHECK(actor_kind IN ('user','service','system')),
      source_location_sha256 TEXT NOT NULL CHECK(length(source_location_sha256)=64),
      PRIMARY KEY(action,entity_type,actor_kind)
    ) WITHOUT ROWID;
  `);
  sqlite
    .prepare(
      'INSERT INTO temp.ja_migration_context(singleton,tenant_id,deployment_id) VALUES(1,?,?)',
    )
    .run(identity.tenantId, identity.deploymentId);

  const reportRows = sqlite
    .prepare(
      `SELECT tr.id,tr.created_at,p.timezone
       FROM technical_report tr JOIN project p ON p.id=tr.project_id
       ORDER BY tr.id`,
    )
    .all() as Array<{ id: string; created_at: string; timezone: string }>;
  const insertReportDate = sqlite.prepare(
    'INSERT INTO temp.technical_report_date_backfill(report_id,report_date) VALUES(?,?)',
  );
  for (const row of reportRows) {
    const instant = new Date(row.created_at);
    if (Number.isNaN(instant.valueOf()))
      throw new Error(`Invalid technical report timestamp: ${row.id}`);
    let reportDate: string;
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: row.timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(instant);
      const values = new Map(parts.map((part) => [part.type, part.value]));
      reportDate = `${values.get('year')}-${values.get('month')}-${values.get('day')}`;
    } catch {
      throw new Error(`Invalid project timezone for technical report: ${row.id}`);
    }
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(reportDate) ||
      Number.isNaN(Date.parse(`${reportDate}T00:00:00Z`))
    )
      throw new Error(`Invalid technical report date: ${row.id}`);
    insertReportDate.run(row.id, reportDate);
  }
  if (
    reportRows.length !==
    Number(
      (sqlite.prepare('SELECT count(*) count FROM technical_report').get() as { count: number })
        .count,
    )
  )
    throw new Error('TECHNICAL_REPORT_BACKFILL_COUNT_MISMATCH');

  const insertOfflineHash = sqlite.prepare(
    'INSERT INTO temp.legacy_offline_hash_backfill(source_table,mutation_id,payload_sha256,result_sha256) VALUES(?,?,?,?)',
  );
  const offlineRows = sqlite
    .prepare(
      'SELECT mutation_id,payload_json,result_json FROM offline_mutation ORDER BY mutation_id',
    )
    .all() as Array<{ mutation_id: string; payload_json: string; result_json: string }>;
  for (const row of offlineRows)
    insertOfflineHash.run(
      'offline_mutation',
      row.mutation_id,
      canonicalJsonHash(row.payload_json),
      canonicalJsonHash(row.result_json),
    );
  const receiptRows = sqlite
    .prepare('SELECT mutation_id,result_json FROM mutation_receipt ORDER BY mutation_id')
    .all() as Array<{ mutation_id: string; result_json: string }>;
  const legacyPayloadHash = (mutationId: string): string => {
    const source = offlineRows.find((row) => row.mutation_id === mutationId);
    return source
      ? canonicalJsonHash(source.payload_json)
      : sha256(JSON.stringify({ legacyMutationId: mutationId, provenance: 'payload_unavailable' }));
  };
  for (const row of receiptRows)
    insertOfflineHash.run(
      'mutation_receipt',
      row.mutation_id,
      legacyPayloadHash(row.mutation_id),
      canonicalJsonHash(row.result_json),
    );
  if (
    offlineRows.length !==
    Number(
      (sqlite.prepare('SELECT count(*) count FROM offline_mutation').get() as { count: number })
        .count,
    )
  )
    throw new Error('OFFLINE_MUTATION_BACKFILL_COUNT_MISMATCH');
  if (
    receiptRows.length !==
    Number(
      (sqlite.prepare('SELECT count(*) count FROM mutation_receipt').get() as { count: number })
        .count,
    )
  )
    throw new Error('MUTATION_RECEIPT_BACKFILL_COUNT_MISMATCH');

  const insertAudit = sqlite.prepare(
    'INSERT INTO temp.legacy_audit_registry_backfill(action,entity_type,actor_kind,source_location_sha256) VALUES(?,?,?,?)',
  );
  const auditRows = sqlite
    .prepare(
      `SELECT DISTINCT action,entity_type,
         CASE WHEN actor_id IS NULL THEN 'system' ELSE 'user' END actor_kind
       FROM audit_event ORDER BY action,entity_type,actor_kind`,
    )
    .all() as Array<{
    action: string;
    entity_type: string;
    actor_kind: 'user' | 'service' | 'system';
  }>;
  for (const row of auditRows)
    insertAudit.run(
      row.action,
      row.entity_type,
      row.actor_kind,
      sha256(`legacy-v1:${row.action}:${row.entity_type}:${row.actor_kind}`),
    );
}

const REVIEWED_B5_MIGRATION_NAMES: Readonly<Record<number, string>> = {
  19: 'lifecycle_security',
  20: 'finance_v2',
  21: 'accounting_pack_artifacts',
  22: 'report_registry',
  23: 'localized_pdf_variants',
  24: 'accounting_pack_snapshot_bridge',
  25: 'client_essential_client_fields',
  26: 'client_essential_report_attachments',
  27: 'client_essential_temporary_upload_cleanup',
  28: 'client_essential_20260824',
  29: 'period_report_reapproval',
  30: 'period_report_source_binding',
  31: 'finance_source_manifest',
  32: 'client_essential_worker_statement_jobs',
  33: 'client_essential_service_actor_namespace',
  34: 'client_essential_invoice_immutability',
  35: 'stalwart_mail_integration',
  36: 'time_returned_correction',
  37: 'production_mfa_enforcement',
  38: 'customer_conformity_evidence_attachment',
  39: 'mfa_optional_policy',
  40: 'astra_project_closeout_revisions',
  41: 'astra_period_followup',
  42: 'supplier_workforce',
  43: 'supplier_directory_lifecycle',
  44: 'owner_record_management',
  45: 'supplier_contact_directory',
  46: 'worker_compensation_payments',
  47: 'supplier_time_batch_idempotency',
  48: 'accounting_pack_signed_credit_balances',
  49: 'availability_calendar_edits',
  50: 'expense_occurrence_time_shift_link',
  51: 'crew_leader_time',
  52: 'crew_expense_recorder',
  53: 'assignment_commercial_fallback',
  54: 'assignment_expense_policy',
  55: 'operational_time_expense_request',
  56: 'crew_shared_expense_allocation',
  57: 'combined_time_expense_billing',
  58: 'project_billing_setup_templates',
  59: 'approved_invoice_supersession',
  60: 'project_expense_budget',
  61: 'invoiced_expense_reimbursement',
  62: 'credit_note_overdue_repair',
  63: 'planning_assignment_actions',
  64: 'legacy_fx_reimbursement_settlement',
  65: 'correction_draft_withdrawal',
  66: 'default_ja_usd_invoice_issuer',
  67: 'project_worker_reimbursement_default',
  68: 'optional_planning_publication',
  69: 'invoice_preview_edit_defaults',
  70: 'issuer_document_settings',
  71: 'project_person_defaults',
  72: 'dated_reimbursement_preferences',
  73: 'unused_issuing_authority_replacement',
  74: 'client_labor_billing_units',
  75: 'project_site_client_crm',
  76: 'invoice_composition_selection',
  77: 'digital_work_coordination',
  78: 'void_invoice_source_release',
  79: 'invoice_inline_overrides',
  80: 'scale_indexes',
  81: 'assignment_purchase_order',
  82: 'multi_currency_fx',
  83: 'returned_record_supersession',
  84: 'billing_finance_audit_fixes',
  85: 'projects_team_supplier_fixes',
  90: 'issuer_bank_routing_fields',
  91: 'client_project_invoice_numbers',
  92: 'invoice_versions_and_counter',
  93: 'assignment_extras',
  94: 'pay_and_billing_intervals',
  95: 'assignment_extra_effective_dates',
  96: 'expense_invoice_settings',
  97: 'supplier_expense_carrier',
  98: 'supplier_recovery_invoice',
  99: 'owner_test_data_purge',
  100: 'project_overtime_rules',
  101: 'owner_time_billing_controls',
  102: 'pay_currency_named_extras',
  103: 'owner_r2_fixes',
  104: 'client_offices_issuer_group',
  105: 'finance_engine_cost_lines',
  106: 'back_office_messages',
  107: 'external_invoice_income',
  108: 'historical_overtime_coverage',
  109: 'expense_reimbursement_override',
  110: 'time_entry_hourly_rates',
  111: 'owner_project_currency_change',
};

const MIGRATION_CONTRACT_VERSION = 'ja-migration-contract-v1';
const MIGRATION_CONTRACT_MANIFEST_RELATIVE_PATH = 'contracts/ja-b5-migration-contract-v1.json';
// This is deliberately checked in rather than calculated from the manifest at
// startup.  The manifest is a release artifact: changing it without changing
// this constant fails closed before any migration SQL can run.
export const MIGRATION_CONTRACT_MANIFEST_SHA256 =
  'ad722be49113f9a59bebbf6a03baf991cb7fc3e397c384350654a0f55995ab60';

type MigrationContractEntry = Readonly<{
  version: number;
  canonicalName: string;
  file: string;
  sha256: string;
  descriptor: string;
  descriptorSha256: string;
  projectionSha256: string;
  vectorSha256: string;
  encoderSha256: string;
  runnerSha256: string;
  heartbeatWorkerSha256: string;
  preProjectionSha256: string;
  postProjectionSha256: string;
}>;

type MigrationContractManifest = Readonly<{
  contractVersion: string;
  manifestVersion: number;
  migrations: readonly MigrationContractEntry[];
}>;

type LoadedMigrationContract = Readonly<{
  manifest: MigrationContractManifest;
  bytes: Buffer;
  sha256: string;
  entriesByVersion: ReadonlyMap<number, MigrationContractEntry>;
}>;

function isSha256(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readMigrationContract(migrationDirectory: string): LoadedMigrationContract {
  const manifestPath = resolve(migrationDirectory, MIGRATION_CONTRACT_MANIFEST_RELATIVE_PATH);
  let bytes: Buffer;
  try {
    bytes = readFileSync(manifestPath);
  } catch {
    throw new Error(`MIGRATION_CONTRACT_MANIFEST_MISSING: ${manifestPath}`);
  }
  const manifestHash = sha256(bytes);
  if (manifestHash !== MIGRATION_CONTRACT_MANIFEST_SHA256)
    throw new Error('MIGRATION_CONTRACT_MANIFEST_TAMPERED');

  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error('MIGRATION_CONTRACT_MANIFEST_INVALID_JSON');
  }
  if (
    !isRecord(parsed) ||
    parsed.contractVersion !== MIGRATION_CONTRACT_VERSION ||
    parsed.contractDescriptor !==
      'J&A B5 migration contract v1; SQL hashes cover exact shipped bytes'
  )
    throw new Error('MIGRATION_CONTRACT_VERSION_MISMATCH');
  if (parsed.manifestVersion !== 1 || !Array.isArray(parsed.migrations))
    throw new Error('MIGRATION_CONTRACT_MANIFEST_SHAPE_INVALID');

  const entries: MigrationContractEntry[] = [];
  const versions = new Set<number>();
  const files = new Set<string>();
  for (const candidate of parsed.migrations) {
    if (!isRecord(candidate)) throw new Error('MIGRATION_CONTRACT_ENTRY_INVALID');
    const fields = [
      'sha256',
      'descriptorSha256',
      'projectionSha256',
      'vectorSha256',
      'encoderSha256',
      'runnerSha256',
      'heartbeatWorkerSha256',
      'preProjectionSha256',
      'postProjectionSha256',
    ] as const;
    if (
      typeof candidate.version !== 'number' ||
      !Number.isInteger(candidate.version) ||
      typeof candidate.canonicalName !== 'string' ||
      typeof candidate.file !== 'string' ||
      typeof candidate.descriptor !== 'string' ||
      fields.some((field) => !isSha256(candidate[field]))
    )
      throw new Error('MIGRATION_CONTRACT_ENTRY_INVALID');
    const entry = candidate as unknown as MigrationContractEntry;
    const expectedName = REVIEWED_B5_MIGRATION_NAMES[entry.version];
    if (!expectedName || expectedName !== entry.canonicalName)
      throw new Error(`MIGRATION_CONTRACT_NAME_MISMATCH: ${entry.version}`);
    if (entry.file !== `${String(entry.version).padStart(4, '0')}_${entry.canonicalName}.sql`)
      throw new Error(`MIGRATION_CONTRACT_FILE_MISMATCH: ${entry.version}`);
    if (versions.has(entry.version) || files.has(entry.file))
      throw new Error(`MIGRATION_CONTRACT_DUPLICATE: ${entry.version}`);
    if (sha256(entry.descriptor) !== entry.descriptorSha256)
      throw new Error(`MIGRATION_CONTRACT_DESCRIPTOR_MISMATCH: ${entry.version}`);
    versions.add(entry.version);
    files.add(entry.file);
    entries.push(entry);
  }

  const expectedVersions = Object.keys(REVIEWED_B5_MIGRATION_NAMES).map(Number);
  if (
    entries.length !== expectedVersions.length ||
    expectedVersions.some((version) => !versions.has(version))
  )
    throw new Error('MIGRATION_CONTRACT_VERSION_SET_MISMATCH');
  return {
    manifest: parsed as unknown as MigrationContractManifest,
    bytes,
    sha256: MIGRATION_CONTRACT_MANIFEST_SHA256,
    entriesByVersion: new Map(entries.map((entry) => [entry.version, entry])),
  };
}

function verifyMigrationSql(
  contract: LoadedMigrationContract,
  file: string,
  bytes: Buffer,
): MigrationContractEntry {
  const match = /^(\d{4})_(.+)\.sql$/u.exec(file);
  if (!match) throw new Error(`UNREVIEWED_B5_MIGRATION: ${file}`);
  const version = Number(match[1]);
  const entry = contract.entriesByVersion.get(version);
  if (!entry || entry.file !== file || entry.canonicalName !== match[2])
    throw new Error(`MIGRATION_CONTRACT_FILE_MISMATCH: ${file}`);
  const actualHash = sha256(bytes);
  if (actualHash !== entry.sha256) throw new Error(`MIGRATION_CONTRACT_SQL_TAMPERED: ${file}`);
  return entry;
}

function recordMigrationMetadata(
  sqlite: DatabaseSync,
  version: number,
  entry: MigrationContractEntry,
  manifestBytes: Buffer,
  manifestSha256: string,
  appliedAt: string,
): void {
  const insert = sqlite.prepare(
    `INSERT INTO migration_contract_metadata(
       migration_version,migration_name,descriptor_version,descriptor_sha256,sql_sha256,
       projection_sha256,vector_sha256,encoder_sha256,runner_sha256,heartbeat_worker_sha256,
       schema_hash_manifest,schema_hash_manifest_sha256,pre_projection_sha256,post_projection_sha256,
       node_version,sqlite_version,applied_at
     ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  );
  insert.run(
    version,
    entry.canonicalName,
    MIGRATION_CONTRACT_VERSION,
    entry.descriptorSha256,
    entry.sha256,
    entry.projectionSha256,
    entry.vectorSha256,
    entry.encoderSha256,
    entry.runnerSha256,
    entry.heartbeatWorkerSha256,
    manifestBytes,
    manifestSha256,
    entry.preProjectionSha256,
    entry.postProjectionSha256,
    process.version,
    String(
      (sqlite.prepare('SELECT sqlite_version() version').get() as { version: string }).version,
    ),
    appliedAt,
  );
}

const MIGRATION_METADATA_COLUMNS = [
  'migration_version',
  'migration_name',
  'descriptor_version',
  'descriptor_sha256',
  'sql_sha256',
  'projection_sha256',
  'vector_sha256',
  'encoder_sha256',
  'runner_sha256',
  'heartbeat_worker_sha256',
  'schema_hash_manifest',
  'schema_hash_manifest_sha256',
  'pre_projection_sha256',
  'post_projection_sha256',
  'node_version',
  'sqlite_version',
  'applied_at',
] as const;

const FINANCE_CUTOVER_COLUMNS = [
  'singleton',
  'migration_version',
  'descriptor_sha256',
  'cutover_at',
] as const;

type TriggerDefinition = Readonly<{ name: string; sql: string }>;

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function readTriggerDefinitions(sqlite: DatabaseSync, table: string): TriggerDefinition[] {
  const rows = sqlite
    .prepare(
      `SELECT name,sql FROM sqlite_master
       WHERE type='trigger' AND tbl_name=? ORDER BY name`,
    )
    .all(table) as Array<{ name: string; sql: string | null }>;
  if (rows.some((row) => !row.sql)) throw new Error(`MIGRATION_METADATA_TRIGGER_INVALID: ${table}`);
  return rows.map((row) => ({ name: row.name, sql: row.sql as string }));
}

function quotedRows(
  sqlite: DatabaseSync,
  table: string,
  columns: readonly string[],
  orderBy: string,
): Array<Record<string, string>> {
  const projection = columns
    .map((column) => `quote(${quoteIdentifier(column)}) AS ${quoteIdentifier(column)}`)
    .join(',');
  return sqlite
    .prepare(
      `SELECT ${projection} FROM ${quoteIdentifier(table)} ORDER BY ${quoteIdentifier(orderBy)}`,
    )
    .all() as Array<Record<string, string>>;
}

function tableExists(sqlite: DatabaseSync, table: string): boolean {
  return Boolean(
    sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table),
  );
}

function metadataAllowsLocalizedPdfEvidence(sqlite: DatabaseSync): boolean {
  const row = sqlite
    .prepare(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='migration_contract_metadata'",
    )
    .get() as { sql: string | null } | undefined;
  if (!row?.sql) throw new Error('MIGRATION_METADATA_TABLE_MISSING');
  // v22 databases created before the metadata contract was widened contain
  // BETWEEN 19 AND 22 and do not list localized_pdf_variants.  Do not infer
  // compatibility from the current migration files: the existing database's
  // DDL is the source of truth for this preflight.
  return (
    /CHECK\s*\(\s*migration_version\s+BETWEEN\s+19\s+AND\s+23\s*\)/iu.test(row.sql) &&
    row.sql.includes("'localized_pdf_variants'")
  );
}

function prepareLegacyMetadataForLocalizedPdf(sqlite: DatabaseSync): void {
  if (metadataAllowsLocalizedPdfEvidence(sqlite)) return;
  if (!tableExists(sqlite, 'finance_v2_cutover'))
    throw new Error('MIGRATION_METADATA_FINANCE_CUTOVER_MISSING');
  if (tableExists(sqlite, 'migration_contract_metadata_v22_preflight'))
    throw new Error('MIGRATION_METADATA_PREFLIGHT_TABLE_EXISTS');
  if (tableExists(sqlite, 'finance_v2_cutover_v20_preflight'))
    throw new Error('MIGRATION_FINANCE_CUTOVER_PREFLIGHT_TABLE_EXISTS');

  const metadataInfo = sqlite
    .prepare('PRAGMA table_info(migration_contract_metadata)')
    .all() as Array<{ name: string }>;
  if (
    metadataInfo.map((column) => column.name).join('\u0000') !==
    MIGRATION_METADATA_COLUMNS.join('\u0000')
  )
    throw new Error('MIGRATION_METADATA_SCHEMA_UNSUPPORTED');
  const cutoverInfo = sqlite.prepare('PRAGMA table_info(finance_v2_cutover)').all() as Array<{
    name: string;
  }>;
  if (
    cutoverInfo.map((column) => column.name).join('\u0000') !==
    FINANCE_CUTOVER_COLUMNS.join('\u0000')
  )
    throw new Error('MIGRATION_FINANCE_CUTOVER_SCHEMA_UNSUPPORTED');

  const foreignKeys = sqlite.prepare('PRAGMA foreign_key_list(finance_v2_cutover)').all() as Array<{
    table: string;
    from: string;
    to: string;
    on_update: string;
    on_delete: string;
  }>;
  if (
    foreignKeys.length !== 1 ||
    foreignKeys[0]?.table !== 'migration_contract_metadata' ||
    foreignKeys[0]?.from !== 'migration_version' ||
    foreignKeys[0]?.to !== 'migration_version' ||
    foreignKeys[0]?.on_update !== 'RESTRICT' ||
    foreignKeys[0]?.on_delete !== 'RESTRICT'
  )
    throw new Error('MIGRATION_METADATA_FK_TOPOLOGY_UNSUPPORTED');

  const metadataTriggers = readTriggerDefinitions(sqlite, 'migration_contract_metadata');
  const cutoverTriggers = readTriggerDefinitions(sqlite, 'finance_v2_cutover');
  if (
    metadataTriggers.length === 0 ||
    cutoverTriggers.length === 0 ||
    !metadataTriggers.some((trigger) => trigger.name === 'migration_contract_metadata_no_update') ||
    !metadataTriggers.some((trigger) => trigger.name === 'migration_contract_metadata_no_delete') ||
    !cutoverTriggers.some((trigger) => trigger.name === 'finance_v2_cutover_no_update') ||
    !cutoverTriggers.some((trigger) => trigger.name === 'finance_v2_cutover_no_delete')
  )
    throw new Error('MIGRATION_METADATA_TRIGGER_TOPOLOGY_UNSUPPORTED');

  const metadataBefore = quotedRows(
    sqlite,
    'migration_contract_metadata',
    MIGRATION_METADATA_COLUMNS,
    'migration_version',
  );
  const cutoverBefore = quotedRows(
    sqlite,
    'finance_v2_cutover',
    FINANCE_CUTOVER_COLUMNS,
    'singleton',
  );

  for (const trigger of [...metadataTriggers, ...cutoverTriggers])
    sqlite.exec(`DROP TRIGGER ${quoteIdentifier(trigger.name)}`);

  // SQLite rewrites child FKs when a parent table is renamed.  Rename the
  // child first, then the parent, so both legacy tables remain coherent while
  // the new parent/child pair is built.  The surrounding migration transaction
  // makes every DDL/data step atomic and recoverable.
  sqlite.exec(
    'ALTER TABLE finance_v2_cutover RENAME TO finance_v2_cutover_v20_preflight;\n' +
      'ALTER TABLE migration_contract_metadata RENAME TO migration_contract_metadata_v22_preflight;',
  );
  sqlite.exec(`
    CREATE TABLE migration_contract_metadata(
      migration_version INTEGER PRIMARY KEY CHECK(migration_version BETWEEN 19 AND 24),
      migration_name TEXT NOT NULL UNIQUE CHECK(migration_name IN(
        'lifecycle_security','finance_v2','accounting_pack_artifacts','report_registry',
        'localized_pdf_variants','accounting_pack_snapshot_bridge'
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
    INSERT INTO migration_contract_metadata(
      ${MIGRATION_METADATA_COLUMNS.join(',')}
    ) SELECT ${MIGRATION_METADATA_COLUMNS.join(',')}
      FROM migration_contract_metadata_v22_preflight;
  `);
  sqlite.exec(`
    CREATE TABLE finance_v2_cutover(
      singleton INTEGER PRIMARY KEY CHECK(singleton=1),
      migration_version INTEGER NOT NULL CHECK(migration_version=20)
        REFERENCES migration_contract_metadata(migration_version) ON UPDATE RESTRICT ON DELETE RESTRICT,
      descriptor_sha256 TEXT NOT NULL CHECK(length(descriptor_sha256)=64),
      cutover_at TEXT NOT NULL
    ) STRICT;
    INSERT INTO finance_v2_cutover(${FINANCE_CUTOVER_COLUMNS.join(',')})
      SELECT ${FINANCE_CUTOVER_COLUMNS.join(',')} FROM finance_v2_cutover_v20_preflight;
    DROP TABLE finance_v2_cutover_v20_preflight;
    DROP TABLE migration_contract_metadata_v22_preflight;
  `);

  for (const trigger of [...metadataTriggers, ...cutoverTriggers]) sqlite.exec(trigger.sql);

  const metadataAfter = quotedRows(
    sqlite,
    'migration_contract_metadata',
    MIGRATION_METADATA_COLUMNS,
    'migration_version',
  );
  const cutoverAfter = quotedRows(
    sqlite,
    'finance_v2_cutover',
    FINANCE_CUTOVER_COLUMNS,
    'singleton',
  );
  if (JSON.stringify(metadataAfter) !== JSON.stringify(metadataBefore))
    throw new Error('MIGRATION_METADATA_PREFLIGHT_DATA_CHANGED');
  if (JSON.stringify(cutoverAfter) !== JSON.stringify(cutoverBefore))
    throw new Error('MIGRATION_FINANCE_CUTOVER_PREFLIGHT_DATA_CHANGED');
  if (sqlite.prepare('PRAGMA foreign_key_check').all().length !== 0)
    throw new Error('MIGRATION_METADATA_PREFLIGHT_FK_CHECK_FAILED');
}

function applyB5Migration(
  sqlite: DatabaseSync,
  version: number,
  entry: MigrationContractEntry,
  sql: string,
  identity: DeploymentIdentity,
  manifestBytes: Buffer,
  manifestSha256: string,
): void {
  sqlite.exec('BEGIN IMMEDIATE');
  let committed = false;
  try {
    // A second migrator can have committed this version while this connection
    // waited for the write lock. Only the committed schema_migration row may
    // authorize a skip; the final pass below checks its contract metadata.
    if (sqlite.prepare('SELECT 1 FROM schema_migration WHERE version=?').get(version)) {
      sqlite.exec('COMMIT');
      committed = true;
      return;
    }
    if (version === 19) {
      createMigrationContext(sqlite, identity);
    } else {
      assertExistingDeploymentIdentity(sqlite, identity);
    }
    sqlite.exec(sql);
    if (version === 23) prepareLegacyMetadataForLocalizedPdf(sqlite);
    const appliedAt = new Date().toISOString();
    // Every reviewed migration covered by the frozen manifest records the
    // exact contract evidence that was used to authorize its execution.
    recordMigrationMetadata(sqlite, version, entry, manifestBytes, manifestSha256, appliedAt);
    sqlite
      .prepare('INSERT INTO schema_migration(version,applied_at) VALUES(?,?)')
      .run(version, appliedAt);
    if (version === 20) {
      sqlite
        .prepare(
          `INSERT INTO finance_v2_cutover(singleton,migration_version,descriptor_sha256,cutover_at)
           SELECT 1,migration_version,descriptor_sha256,applied_at
           FROM migration_contract_metadata WHERE migration_version=20`,
        )
        .run();
    }
    sqlite.exec('COMMIT');
    committed = true;
  } finally {
    if (!committed) {
      try {
        sqlite.exec('ROLLBACK');
      } catch {
        // Preserve the migration failure.
      }
    }
    if (version === 19) {
      sqlite.exec('DROP TABLE IF EXISTS temp.ja_migration_context');
      sqlite.exec('DROP TABLE IF EXISTS temp.technical_report_date_backfill');
      sqlite.exec('DROP TABLE IF EXISTS temp.legacy_offline_hash_backfill');
      sqlite.exec('DROP TABLE IF EXISTS temp.legacy_audit_registry_backfill');
    }
  }
}

function applyLegacyMigration(sqlite: DatabaseSync, version: number, sql: string): void {
  // Legacy files own their transaction in the archived SQL. Move that wrapper
  // into the runner so the version check occurs after acquiring the write lock.
  // 0015 alone disables foreign keys while rebuilding the user table.
  const rebuildsUser = version === 15;
  const wrapper = rebuildsUser
    ? /^PRAGMA foreign_keys=OFF;\s*BEGIN IMMEDIATE;([\s\S]*)COMMIT;\s*PRAGMA foreign_keys=ON;\s*$/u
    : /^BEGIN IMMEDIATE;([\s\S]*)COMMIT;\s*$/u;
  const match = wrapper.exec(sql);
  const transactionCommands = [
    ...sql.matchAll(/^\s*(?:BEGIN IMMEDIATE|COMMIT|PRAGMA foreign_keys=(?:OFF|ON));\s*$/gmu),
  ];
  const body = match?.[1];
  if (body === undefined || transactionCommands.length !== (rebuildsUser ? 4 : 2))
    throw new Error(`LEGACY_MIGRATION_TRANSACTION_UNSUPPORTED: ${version}`);
  if (rebuildsUser) sqlite.exec('PRAGMA foreign_keys=OFF');
  let committed = false;
  try {
    sqlite.exec('BEGIN IMMEDIATE');
    const hasMigrationTable = Boolean(
      sqlite
        .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migration'")
        .get(),
    );
    if (
      !hasMigrationTable ||
      !sqlite.prepare('SELECT 1 FROM schema_migration WHERE version=?').get(version)
    )
      sqlite.exec(body);
    sqlite.exec('COMMIT');
    committed = true;
  } finally {
    if (!committed) {
      try {
        sqlite.exec('ROLLBACK');
      } catch {
        // Preserve the migration failure.
      }
    }
    if (rebuildsUser) sqlite.exec('PRAGMA foreign_keys=ON');
  }
}

export function openDatabase(
  path = process.env.JA_DATABASE_PATH ?? resolve(process.cwd(), 'data/app.db'),
): DatabaseSync {
  if (!path.startsWith(':')) mkdirSync(dirname(resolve(path)), { recursive: true });
  const sqlite = new DatabaseSync(path);
  sqlite.exec(
    'PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;',
  );
  const defensive = sqlite as DatabaseSync & { enableDefensive?: (enabled: boolean) => void };
  defensive.enableDefensive?.(true);
  return sqlite;
}

export function migrate(sqlite: DatabaseSync): void {
  // Portal and jobs may start together; a schema writer can outlive the request lock budget.
  const { timeout } = sqlite.prepare('PRAGMA busy_timeout').get() as { timeout: number };
  sqlite.exec('PRAGMA busy_timeout=' + Math.max(timeout, 60_000));
  try {
    applyMigrations(sqlite);
  } finally {
    sqlite.exec('PRAGMA busy_timeout=' + timeout);
  }
}

function applyMigrations(sqlite: DatabaseSync): void {
  const configured = process.env.JA_MIGRATIONS_PATH;
  const candidates = configured
    ? [resolve(configured)]
    : [resolve(process.cwd(), 'migrations'), resolve(process.cwd(), '../../migrations')];
  const migrationDirectory = candidates.find((value) => existsSync(value));
  if (!migrationDirectory) throw new Error('Migration directory was not found');
  const files = readdirSync(migrationDirectory)
    .filter((file) => /^\d{4}_.+\.sql$/.test(file))
    .sort();
  if (files.length === 0) throw new Error('No reviewed SQL migrations were found');
  const hasB5Files = files.some((file) => Number(file.slice(0, 4)) >= 19);
  const migrationContract = hasB5Files ? readMigrationContract(migrationDirectory) : undefined;
  const verifiedB5Files = new Map<string, { bytes: Buffer; entry: MigrationContractEntry }>();
  if (migrationContract) {
    for (const file of files) {
      if (Number(file.slice(0, 4)) < 19) continue;
      const bytes = readFileSync(resolve(migrationDirectory, file));
      verifiedB5Files.set(file, {
        bytes,
        entry: verifyMigrationSql(migrationContract, file, bytes),
      });
    }
  }
  installMigrationFunctions(sqlite);
  const hasMigrationTable = Boolean(
    sqlite
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migration'")
      .get(),
  );
  const applied = new Set<number>(
    hasMigrationTable
      ? (
          sqlite.prepare('SELECT version FROM schema_migration').all() as Array<{ version: number }>
        ).map((row) => row.version)
      : [],
  );
  const identity = resolveRequiredDeploymentIdentity();
  assertExistingDeploymentIdentity(sqlite, identity);
  for (const file of files) {
    const version = Number(file.slice(0, 4));
    if (applied.has(version)) continue;
    if (version >= 19) {
      const verified = verifiedB5Files.get(file);
      if (!verified || !migrationContract) throw new Error(`UNREVIEWED_B5_MIGRATION: ${file}`);
      applyB5Migration(
        sqlite,
        version,
        verified.entry,
        verified.bytes.toString('utf8'),
        identity,
        migrationContract.bytes,
        migrationContract.sha256,
      );
    } else {
      applyLegacyMigration(
        sqlite,
        version,
        readFileSync(resolve(migrationDirectory, file), 'utf8'),
      );
    }
  }
  assertExistingDeploymentIdentity(sqlite, identity);
  for (const file of files) {
    const version = Number(file.slice(0, 4));
    if (!sqlite.prepare('SELECT 1 FROM schema_migration WHERE version=?').get(version))
      throw new Error(`MIGRATION_RECORD_MISSING: ${version}`);
    if (version < 19) continue;
    const entry = verifiedB5Files.get(file)?.entry;
    if (!entry) throw new Error(`UNREVIEWED_B5_MIGRATION: ${file}`);
    const metadata = sqlite
      .prepare(
        `SELECT migration_name,descriptor_sha256,sql_sha256
         FROM migration_contract_metadata WHERE migration_version=?`,
      )
      .get(version) as
      | { migration_name: string; descriptor_sha256: string; sql_sha256: string }
      | undefined;
    if (
      !metadata ||
      metadata.migration_name !== entry.canonicalName ||
      metadata.descriptor_sha256 !== entry.descriptorSha256 ||
      metadata.sql_sha256 !== entry.sha256
    )
      throw new Error(`MIGRATION_METADATA_MISMATCH: ${version}`);
  }
  const finalVersion = Number(
    (
      sqlite.prepare('SELECT COALESCE(MAX(version),0) version FROM schema_migration').get() as {
        version: number;
      }
    ).version,
  );
  const expected = Number(files.at(-1)?.slice(0, 4) ?? 0);
  if (finalVersion !== expected) {
    throw new Error(`SCHEMA_VERSION_MISMATCH: expected ${expected}, received ${finalVersion}`);
  }
}

function migrationFiles(): readonly string[] {
  const configured = process.env.JA_MIGRATIONS_PATH;
  const candidates = [
    configured ? resolve(configured) : undefined,
    resolve(process.cwd(), 'migrations'),
    resolve(process.cwd(), '../../migrations'),
  ].filter((value): value is string => Boolean(value));
  const directory = candidates.find((value) => existsSync(value));
  if (!directory) return [];
  return readdirSync(directory)
    .filter((file) => /^\d{4}_.+\.sql$/.test(file))
    .sort();
}

export type ReviewedMigrationContractReadiness = Readonly<{
  directory: string;
  expectedMigrationVersion: number;
  manifestSha256: string;
  reviewedMigrationFiles: readonly string[];
}>;

/**
 * Validate the exact reviewed migration release artifact before exposing a
 * readiness result. This deliberately reuses the same manifest and SQL hash
 * verifier used by migrate(); a filename with a high numeric version cannot
 * make an unreviewed migration set appear current.
 */
export function validateReviewedMigrationContract(
  migrationDirectory?: string,
): ReviewedMigrationContractReadiness {
  const configured = migrationDirectory ?? process.env.JA_MIGRATIONS_PATH;
  const candidates = configured
    ? [resolve(configured)]
    : [resolve(process.cwd(), 'migrations'), resolve(process.cwd(), '../../migrations')];
  const directory = candidates.find((value) => existsSync(value));
  if (!directory) throw new Error('MIGRATION_DIRECTORY_UNAVAILABLE');

  let files: string[];
  try {
    files = readdirSync(directory)
      .filter((file) => /^\d{4}_.+\.sql$/u.test(file))
      .sort();
  } catch {
    throw new Error('MIGRATION_DIRECTORY_UNREADABLE');
  }
  if (files.length === 0) throw new Error('MIGRATION_FILES_UNAVAILABLE');

  const hasReviewedFiles = files.some((file) => Number(file.slice(0, 4)) >= 19);
  if (!hasReviewedFiles) throw new Error('MIGRATION_CONTRACT_REQUIRED');

  const contract = readMigrationContract(directory);
  const expectedReviewedFiles = contract.manifest.migrations.map((entry) => entry.file);
  if (expectedReviewedFiles.some((file) => !files.includes(file)))
    throw new Error('MIGRATION_CONTRACT_FILE_MISSING');
  const reviewedMigrationFiles: string[] = [];
  for (const file of files) {
    if (Number(file.slice(0, 4)) < 19) continue;
    const bytes = readFileSync(resolve(directory, file));
    verifyMigrationSql(contract, file, bytes);
    reviewedMigrationFiles.push(file);
  }

  return {
    directory,
    expectedMigrationVersion: Number(files.at(-1)?.slice(0, 4) ?? 0),
    manifestSha256: contract.sha256,
    reviewedMigrationFiles,
  };
}

export function expectedMigrationVersion(): number {
  const versions = migrationFiles().map((file) => Number(file.slice(0, 4)));
  return versions.length ? Math.max(...versions) : 0;
}

export type DatabaseReadiness = Readonly<{
  ok: boolean;
  integrity: string;
  migrationVersion: number;
  expectedMigrationVersion: number;
  writableDirectories: boolean;
  writeReady: boolean;
  diskFreeBytes: number | null;
  diskFreeThresholdBytes: number;
}>;

function isRealDirectoryPath(path: string): boolean {
  const target = resolve(path);
  const anchor = parse(target).root;
  const components = relative(anchor, target).split(/[\\/]/u).filter(Boolean);
  let cursor = anchor;
  try {
    for (const component of components) {
      cursor = resolve(cursor, component);
      const stats = lstatSync(cursor);
      if (stats.isSymbolicLink() || !stats.isDirectory()) return false;
    }
    const targetStats = lstatSync(target);
    return !targetStats.isSymbolicLink() && targetStats.isDirectory();
  } catch {
    return false;
  }
}

/**
 * Whether the main database could accept writes, checked WITHOUT taking the
 * write lock. A probe such as `BEGIN IMMEDIATE; ROLLBACK` queues behind every
 * writer (portal requests and the jobs process) and turned a busy moment into a
 * 503 from /health/ready, while also delaying real writers. Instead check that
 * the connection is not query-only and that the file, plus the directory that
 * holds its -wal/-shm files, are writable.
 */
export function databaseWritable(sqlite: DatabaseSync): boolean {
  try {
    const queryOnly = sqlite.prepare('PRAGMA query_only').get() as
      | { query_only: number }
      | undefined;
    if (Number(queryOnly?.query_only ?? 0) !== 0) return false;
    const main = (
      sqlite.prepare('PRAGMA database_list').all() as Array<{ name: string; file: string }>
    ).find((row) => row.name === 'main');
    if (!main) return false;
    // In-memory and temporary databases have no file to check.
    if (!main.file) return true;
    accessSync(main.file, constants.W_OK);
    accessSync(dirname(main.file), constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

const DEFAULT_MIN_FREE_BYTES = 1_073_741_824;
const INTEGER_BYTES_PATTERN = /^(?:0|[1-9]\d*)$/u;

export function readinessCheck(
  sqlite: DatabaseSync,
  documentRoot = process.env.JA_DOCUMENT_ROOT ?? process.env.JA_FILES_ROOT ?? 'data/documents',
  options: Readonly<{ integrity?: (sqlite: DatabaseSync) => string }> = {},
): DatabaseReadiness {
  // PRAGMA integrity_check reads the whole database file. Callers that probe
  // often (container health checks) may supply a cached result instead.
  const integrity = (options.integrity ?? integrityCheck)(sqlite);
  const hasMigrationTable = Boolean(
    sqlite
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migration'")
      .get(),
  );
  const migrationRow = hasMigrationTable
    ? (sqlite.prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migration').get() as
        | { version: number }
        | undefined)
    : undefined;
  const migrationVersion = Number(migrationRow?.version ?? 0);
  const expected = expectedMigrationVersion();
  const directories = [
    'receipts',
    'reports',
    'invoices',
    'technical',
    'plc-backups',
    'exports',
    'temp',
  ];
  const writableDirectories = [
    documentRoot,
    ...directories.map((name) => resolve(documentRoot, name)),
  ].every((directory) => {
    try {
      if (!isRealDirectoryPath(directory)) return false;
      accessSync(directory, constants.W_OK);
      return true;
    } catch {
      return false;
    }
  });
  const writeReady = databaseWritable(sqlite);
  const configuredThreshold = process.env.JA_MIN_FREE_BYTES ?? String(DEFAULT_MIN_FREE_BYTES);
  const thresholdValid = INTEGER_BYTES_PATTERN.test(configuredThreshold);
  const parsedThreshold = Number(configuredThreshold);
  const diskFreeThresholdBytes =
    thresholdValid && Number.isSafeInteger(parsedThreshold) && parsedThreshold >= 0
      ? parsedThreshold
      : DEFAULT_MIN_FREE_BYTES;
  let diskFreeBytes: number | null = null;
  let diskReady = false;
  try {
    const stats = statfsSync(resolve(documentRoot));
    const freeBytes = BigInt(stats.bavail) * BigInt(stats.bsize);
    const safeMaximum = BigInt(Number.MAX_SAFE_INTEGER);
    diskFreeBytes = Number(freeBytes > safeMaximum ? safeMaximum : freeBytes);
    diskReady =
      thresholdValid &&
      Number.isSafeInteger(parsedThreshold) &&
      parsedThreshold >= 0 &&
      freeBytes >= BigInt(parsedThreshold);
  } catch {
    diskFreeBytes = null;
    diskReady = false;
  }
  return {
    ok:
      integrity === 'ok' &&
      migrationVersion === expected &&
      writableDirectories &&
      writeReady &&
      diskReady,
    integrity,
    migrationVersion,
    expectedMigrationVersion: expected,
    writableDirectories,
    writeReady,
    diskFreeBytes,
    diskFreeThresholdBytes,
  };
}

export function createDatabase(path?: string) {
  const sqlite = openDatabase(path);
  try {
    migrate(sqlite);
    return { sqlite };
  } catch (error) {
    try {
      sqlite.close();
    } catch {
      // Preserve the migration error; callers must never receive a half-open DB.
    }
    throw error;
  }
}

export function integrityCheck(sqlite: DatabaseSync): string {
  const result = sqlite.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
  return result.integrity_check;
}

export * from './repository.ts';
export type {
  InvoiceCompositionInput,
  InvoiceCompositionLine,
  InvoiceCompositionPreview,
  InvoiceCompositionScope,
  InvoiceCompositionSource,
  InvoiceCompositionSourceRef,
} from './domains/billing/invoice-composition.ts';
export type { InvoiceOverrideInput } from './domains/billing/invoice-line-overrides.ts';
export {
  describeLineEdits,
  hourTypeEditKey,
  invoiceLineEditKeys,
  lineMinutes,
  lineRowEdit,
  pinLineEdits,
  resolveLineEdits,
  spreadLineMinutes,
  workerEditKey,
  type InvoiceLineEditInput,
  type InvoiceLineEditKeys,
  type InvoiceLineEditLayout,
  type InvoiceLineRowEdit,
  type ResolvedLineEdit,
} from './domains/billing/invoice-line-edits.ts';
export {
  LEAVE_OUT_COMPONENTS,
  billedHoursKey,
  componentLeftOut,
  type InvoiceExtraAdjustmentInput,
  type LeaveOutComponent,
} from './domains/billing/invoice-line-overrides.ts';
export {
  MAX_ADJUSTED_QUANTITY,
  quantityUnitWord,
  type NightLine,
} from './domains/billing/invoice-nights.ts';
export * from './domains/commercial/assignment-extras.ts';
export * from './domains/commercial/assignment-extras-check.ts';
export * from './domains/commercial/extra-items.ts';
export * from './domains/commercial/project-extra-defaults.ts';
export { datedPolicyTable } from './domains/commercial/policy-dates.ts';
export * from './domains/commercial/bill-to-client.ts';
export * from './domains/commercial/pay-billing-intervals.ts';
export * from './domains/commercial/pay-currency.ts';
export * from './domains/commercial/project-week.ts';
export * from './domains/commercial/weekly-hours-classification.ts';
export * from './domains/billing/expense-invoice-arrangement.ts';
export * from './domains/billing/extras-placement.ts';
export {
  InvoiceLineLabels,
  expenseCategoryLabel,
  invoicePersonName,
} from './domains/billing/invoice-line-labels.ts';
export * from './v3-repository.ts';
export { recordAuditEvent } from './core/audit.ts';
export { storedAuditReason } from './core/optional-audit-reason.ts';
export { isDatabaseBusyError, logDatabaseBusyRetry } from './core/busy-retry.ts';
export { assertActiveAccount, assertLiveSession } from './core/authorization.ts';
export * from './domains/localized-artifacts/index.ts';
export * from './domains/accounting-pack/index.ts';
export * from './domains/expenses/assignment-expense-policy-repository.ts';
export * from './domains/expenses/policy-auto-classification.ts';
export * from './domains/expenses/expense-quantity.ts';
export * from './domains/expenses/claim-cover-pay.ts';
export * from './domains/expenses/supplier-expense-carrier.ts';
export * from './domains/expenses/own-reimbursement.ts';
export * from './domains/expenses/supplier-recovery-invoice.ts';
export * from './domains/worker-statements/index.ts';
export * from './domains/identity/index.ts';
export * from './domains/reports/period-followup-repository.ts';
export * from './domains/workforce/supplier-access.ts';
export * from './domains/workforce/supplier-workforce-repository.ts';
export * from './domains/workforce/offboarding-checklist.ts';
export * from './domains/workforce/crew-leader-repository.ts';
export * from './domains/expenses/crew-shared-expense-allocation-repository.ts';
export {
  projectPeriodExplanation,
  type CanonicalProjectFinance,
  type ProjectPeriodExplanationInput,
} from './domains/commercial/project-period-explanation.ts';
export {
  DURABLE_JOB_CAPABILITY_BY_KIND,
  DURABLE_JOB_CAPABILITIES,
  capabilityForJobKind,
  canonicalJobJson,
  jobPayloadHash,
  parseJobPayload,
  sameJobPayloadHash,
  type DurableJobCapability,
  type DurableJobKind,
} from './domains/jobs/job-contract.ts';
export {
  assertFencedJobExecution,
  isCanonicalDurableJobKind,
  type AuthorizedFencedJobExecution,
  type FencedJobExecution,
  type FencedJobExecutionExpectation,
  type FencedJobPayloadTarget,
} from './domains/jobs/execution-authorization.ts';
export {
  runDueConfiguredDurableJobs,
  type DurableJobCompletion,
  type DurableJobExecutionContext,
  type DurableJobOutcome,
} from './runner.ts';

export {
  queueInvoiceEmail,
  previewInvoiceEmail,
  listInvoiceEmailDeliveries,
  invoiceEmailRecipient,
  normalizeInvoiceEmailRecipients,
} from './domains/invoices/invoice-email.ts';
export * from './domains/invoices/invoice-snapshot-presentation.ts';
export * from './domains/invoices/client-contact-archive-schema.ts';
export * from './domains/invoices/owner-invoice-lifecycle.ts';
export * from './domains/invoices/invoice-delete-for-good.ts';
export * from './domains/invoices/invoice-contacts.ts';
// Project files sent by e-mail (with an invoice or from Documents).
export * from './domains/documents/document-email.ts';
// Billed documents (service reports of what is billed) ticked by default on invoice e-mails.
export * from './domains/invoices/invoice-billed-documents.ts';
export * from './domains/documents/project-documents-email.ts';
export {
  PrivateFileProofError,
  readVerifiedPrivateFile,
} from './core/private-file-read.ts';
export {
  PROJECT_DOCUMENTS_BODY_MAX,
  PROJECT_DOCUMENTS_SUBJECT_MAX,
  invoiceDocumentsLine,
  projectDocumentsEmailCopy,
  projectDocumentsEmailPreview,
  uniqueAttachmentNames,
  type EmailDocumentAttachmentInput,
} from './core/email-preview.ts';

export {
  RECEIPTS_APPENDIX_MEDIA_TYPES,
  receiptsAppendixOfSnapshot,
  type ReceiptsAppendixItem,
  type ReceiptsAppendixSnapshot,
} from './domains/invoices/invoice-receipts-snapshot.ts';

export {
  OwnerRecordManagement,
  ownerRecordTypes,
} from './domains/owner/owner-record-management.ts';

export {
  OWNER_TIME_BLOCK_CODES,
  OWNER_TIME_FIX_ACTIONS,
  OwnerTimeBatchBlockedError,
  OwnerTimeBlockedError,
  OwnerTimeControls,
  EXTERNALLY_INVOICED_TIME_SQL,
  isExternallyInvoiced,
  type ExternalInvoiceMark,
  type OwnerTimeBatchBlockedItem,
  type OwnerTimeBatchOperation,
  type OwnerTimeBillingFact,
  type OwnerTimeBlock,
  type OwnerTimeBlockCode,
  type OwnerTimeControlStatus,
  type OwnerTimeEditInput,
  type OwnerTimeInvoiceRef,
  type OwnerTimeListStatus,
  type OwnerTimeBatchChange,
  type OwnerTimeBatchResult,
  type OwnerTimeDaysChange,
  type OwnerTimeDraftInvoice,
  type OwnerTimeFix,
  type OwnerTimeFixAction,
  type OwnerTimeControlsDeps,
} from './domains/owner/owner-time-controls.ts';
export {
  assignmentCovers,
  assignmentNeed,
  type OwnerAssignmentNeed,
  type OwnerEnsureAssignment,
} from './domains/owner/owner-assignment-cover.ts';
export {
  OWNER_EDIT_NOTICE_KIND,
  notifyWorkerOfOwnerEdit,
  ownerEditChanges,
  type OwnerEditChange,
  type OwnerEditChanges,
} from './domains/owner/owner-edit-notice.ts';
export {
  EXTERNAL_INCOME_SCHEMA_MISSING_MESSAGE,
  EXTERNALLY_INVOICED_EXPENSE_SQL,
  cleanExternalIncome,
  hasExternalIncomeSchema,
  readExternalIncome,
  resetExternalIncomeSchemaDetection,
  splitByMinutes,
  type ExternalIncome,
  type ExternalIncomeInput,
  type ExternalIncomeSource,
} from './domains/owner/external-invoice-income.ts';
export {
  INVOICED_OUTSIDE_PACK_VERSION,
  INVOICED_OUTSIDE_SOURCE,
  INVOICED_OUTSIDE_TYPE,
  invoicedOutsideTotals,
  type InvoicedOutsideRow,
  type InvoicedOutsideTotal,
} from './domains/owner/invoiced-outside-register.ts';
export {
  OWNER_EXPENSE_BLOCK_CODES,
  OwnerExpenseBatchBlockedError,
  OwnerExpenseBlockedError,
  OwnerExpenseControls,
  type OwnerExpenseBatchBlockedItem,
  type OwnerExpenseBatchChange,
  type OwnerExpenseBatchOperation,
  type OwnerExpenseBatchResult,
  type OwnerExpenseBlock,
  type OwnerExpenseBlockCode,
  type OwnerExpenseControlStatus,
  type OwnerExpenseControlsDeps,
  type OwnerExpenseDraftInvoice,
  type OwnerExpenseEditInput,
  type OwnerExpenseExternalMark,
  type OwnerExpenseFix,
  type OwnerExpenseFixAction,
  type OwnerExpenseInvoiceRef,
  type OwnerExpenseListStatus,
  type OwnerExpenseOperation,
} from './domains/owner/owner-expense-controls.ts';
export {
  draftHolders,
  releaseFromDraftInvoices,
  type DraftHolder,
  type DraftReleaseCause,
  type DraftReleaseResult,
  type DraftReleaseSourceType,
} from './domains/owner/owner-draft-release.ts';

export {
  WORKER_MESSAGE_DAILY_LIMIT,
  WORKER_MESSAGE_EMAIL_TOPIC,
  WORKER_MESSAGE_MAX_RECIPIENTS,
  WorkerMessageRepository,
  workerMessageEmailFingerprint,
  workerMessageSchemaReady,
  type WorkerMessageEmailPreview,
  type WorkerMessageInput,
  type WorkerMessagePreview,
  type WorkerMessageRow,
  type WorkerMessageSendResult,
  type WorkerMessageSkipCode,
} from './domains/notifications/worker-message-repository.ts';
export { resolveWorkerMessages } from './domains/notifications/worker-message-resolve.ts';
export {
  PM_APPROVAL_KIND,
  listOwnerPmApprovalNotices,
  type PmApprovalNotice,
  type PmApprovalNoticeRecord,
} from './domains/notifications/pm-approval-notice.ts';
export {
  expectedWorkDays,
  type ExpectedWorkDay,
  type ExpectedWorkQuery,
} from './domains/notifications/expected-work.ts';

export {
  BackOfficeChanges,
  type BackOfficeTimeEditResult,
} from './domains/owner/back-office-changes.ts';

export { OwnerCatalogManagement, ownerCatalogs } from './domains/owner/owner-catalog-management.ts';
export {
  OwnerTestDataPurge,
  withGuardsSuspended,
  type TestDataPlan,
  type TestDataTarget,
} from './domains/owner/owner-test-data-purge.ts';

export * from './domains/commercial/project-person-defaults.ts';
export { withCommercialRuleSnapshot } from './domains/commercial/assignment-commercial-terms.ts';
export * from './domains/commercial/commercial-terms.ts';
export type {
  ProjectOverheadInput,
  ProjectOverheadState,
} from './domains/commercial/project-commercial-policy-repository.ts';

export {
  resolveInvoiceIssuerAuthority,
  invoiceIssuerCoverageIssue,
  issuerPayeeFields,
  purchaseReferenceOrNull,
  ISSUER_PAYEE_OWNER_REQUIRED,
  ISSUER_PAYEE_CHANGED_NOTIFICATION,
} from './domains/billing/issuer-document-settings.ts';
export { INVOICE_DRAFT_ISSUER_FIELDS_COMPANY_WIDE } from './domains/billing/invoice-draft-details.ts';

export * from './domains/field-capture/index.ts';
export * from './domains/digital-workers/index.ts';
export * from './domains/fx/exchange-rates.ts';
export * from './domains/fx/currency-conversion.ts';
export type { PurgeSummary } from './domains/projects/project-purge.ts';
export * from './domains/finance/economic-lines.ts';
export * from './domains/finance/finance-engine.ts';
export * from './domains/finance/finance-reports.ts';
export * from './domains/finance/finance-engine-schema.ts';
export * from './domains/finance/pay-terms-adapter.ts';
export * from './domains/finance/finance-cost-freeze.ts';
export * from './domains/finance/finance-cost-recalc.ts';
export { canonicalJson } from './core/canonical-json.ts';
export { currentInvoiceExpenseSql, currentInvoiceExpenseIds } from './domains/billing/invoice-current-expense.ts';
export { repeatableInvoiceLines, resolveRepeatCharges, type RepeatCharge } from './domains/billing/invoice-repeat-charges.ts';
export { currentExpenseSql, correctedExpenseIds } from './domains/expenses/current-expense.ts';

export { listReceiptClientCorrections, stageReceiptClientCorrection, saveReceiptWithClientCorrections, type ReceiptClientCorrection, type ReceiptClientCorrectionInput } from './domains/expenses/receipt-client-correction.ts';
export * from './domains/billing/invoice-fx.ts';
export * from './domains/invoices/invoice-receipts-overflow.ts';
