import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, integrityCheck, MIGRATION_CONTRACT_MANIFEST_SHA256 } from '@ja/database';

const ROOT = resolve(process.cwd());
const MIGRATIONS = resolve(ROOT, 'migrations');
const FIXTURE = resolve(ROOT, 'tests/fixtures/b5-migration-legacy-fixture.sql');
const MANIFEST = resolve(MIGRATIONS, 'contracts/ja-b5-migration-contract-v1.json');
const CONTRACT_FILES = [
  '0019_lifecycle_security.sql',
  '0020_finance_v2.sql',
  '0021_accounting_pack_artifacts.sql',
  '0022_report_registry.sql',
  '0023_localized_pdf_variants.sql',
  '0024_accounting_pack_snapshot_bridge.sql',
  '0025_client_essential_client_fields.sql',
  '0026_client_essential_report_attachments.sql',
  '0027_client_essential_temporary_upload_cleanup.sql',
  '0028_client_essential_20260824.sql',
  '0029_period_report_reapproval.sql',
  '0030_period_report_source_binding.sql',
  '0031_finance_source_manifest.sql',
  '0032_client_essential_worker_statement_jobs.sql',
  '0033_client_essential_service_actor_namespace.sql',
  '0034_client_essential_invoice_immutability.sql',
  '0035_stalwart_mail_integration.sql',
  '0036_time_returned_correction.sql',
  '0037_production_mfa_enforcement.sql',
  '0038_customer_conformity_evidence_attachment.sql',
  '0039_mfa_optional_policy.sql',
  '0040_astra_project_closeout_revisions.sql',
  '0041_astra_period_followup.sql',
  '0042_supplier_workforce.sql',
  '0043_supplier_directory_lifecycle.sql',
  '0044_owner_record_management.sql',
  '0045_supplier_contact_directory.sql',
  '0046_worker_compensation_payments.sql',
  '0047_supplier_time_batch_idempotency.sql',
  '0048_accounting_pack_signed_credit_balances.sql',
  '0049_availability_calendar_edits.sql',
  '0050_expense_occurrence_time_shift_link.sql',
  '0051_crew_leader_time.sql',
  '0052_crew_expense_recorder.sql',
  '0053_assignment_commercial_fallback.sql',
  '0054_assignment_expense_policy.sql',
  '0055_operational_time_expense_request.sql',
  '0056_crew_shared_expense_allocation.sql',
  '0057_combined_time_expense_billing.sql',
  '0058_project_billing_setup_templates.sql',
  '0059_approved_invoice_supersession.sql',
  '0060_project_expense_budget.sql',
  '0061_invoiced_expense_reimbursement.sql',
  '0062_credit_note_overdue_repair.sql',
  '0063_planning_assignment_actions.sql',
  '0064_legacy_fx_reimbursement_settlement.sql',
  '0065_correction_draft_withdrawal.sql',
  '0066_default_ja_usd_invoice_issuer.sql',
  '0067_project_worker_reimbursement_default.sql',
] as const;
const TABLES = {
  client: [
    'id',
    'client_number',
    'legal_name',
    'display_name',
    'status',
    'currency',
    'timezone',
    'created_at',
    'updated_at',
    'version',
    'billing_email',
    'payment_terms_days',
    'notes',
  ],
  project: [
    'id',
    'project_number',
    'client_id',
    'name',
    'timezone',
    'currency',
    'status',
    'billing_model',
    'created_at',
    'updated_at',
    'version',
    'description',
    'site_name',
    'country',
    'project_manager_id',
    'expected_minutes_per_day',
    'client_daily_minimum_minutes',
    'revenue_budget_minor',
    'po_cap_minor',
    'labor_budget_minutes',
    'travel_budget_minor',
    'po_number',
    'daily_report_required',
    'technical_reporting_required',
    'budget_minor',
    'planned_minutes',
    'project_alias',
    'start_date',
    'planned_end_date',
    'actual_end_date',
    'contract_number',
    'budget_type',
    'other_cost_budget_minor',
    'weekly_close_enabled',
    'notes',
    'expected_schedule_id',
    'fixed_price_minor',
  ],
  time_entry: [
    'id',
    'project_id',
    'worker_id',
    'work_date',
    'category',
    'minutes',
    'approval_state',
    'billability_state',
    'invoice_id',
    'created_at',
    'updated_at',
    'version',
    'project_timezone',
    'activity_summary',
    'submitted_at',
    'approved_by',
    'approved_at',
    'finance_approved_by',
    'finance_approved_at',
    'start_time',
    'end_time',
    'activity_code',
    'break_minutes',
    'site',
    'billable_minutes',
    'client_rate_minor',
    'compensation_amount_minor',
    'internal_cost_minor',
    'billing_status',
    'locked_at',
    'locked_by',
    'billing_lock_id',
  ],
  expense: [
    'id',
    'project_id',
    'worker_id',
    'spent_on',
    'category',
    'currency',
    'amount_minor',
    'client_treatment',
    'approval_state',
    'invoice_id',
    'created_at',
    'updated_at',
    'version',
    'vendor',
    'description',
    'who_paid',
    'receipt_document_id',
    'receipt_required',
    'reimbursement_state',
    'submitted_at',
    'approved_by',
    'approved_at',
    'finance_approved_by',
    'finance_approved_at',
    'tax_amount_minor',
    'payment_method',
    'markup_bps',
    'project_currency_amount_minor',
    'billing_treatment',
    'billing_state',
    'billing_amount_minor',
    'billing_lock_id',
    'reimbursement_amount_minor',
    'reimbursed_at',
    'reimbursement_reference',
    'fx_rate_bps',
  ],
  daily_report: [
    'id',
    'project_id',
    'worker_id',
    'work_date',
    'summary',
    'safety_notes',
    'approval_state',
    'created_at',
    'updated_at',
    'version',
    'site_shift',
    'tasks_completed',
    'problems_found',
    'corrective_actions',
    'client_decisions',
    'downtime_minutes',
    'standby_reason',
    'blockers',
    'open_items',
    'next_day_plan',
    'safety_related',
    'customer_contact',
    'reviewed_by',
    'reviewed_at',
  ],
  technical_report: [
    'id',
    'project_id',
    'author_id',
    'system_name',
    'controller',
    'change_summary',
    'safety_related',
    'validation',
    'rollback_plan',
    'approval_state',
    'created_at',
    'updated_at',
    'version',
    'plant_site',
    'area_line',
    'station_machine',
    'system_type',
    'plc_platform',
    'hmi_scada',
    'robot_platform',
    'drive_motion',
    'network_protocol',
    'software_version',
    'program_reference',
    'production_impact',
    'validation_result',
    'open_risk',
    'reviewed_by',
    'reviewed_at',
  ],
  document: [
    'id',
    'project_id',
    'owner_id',
    'sha256',
    'media_type',
    'byte_length',
    'state',
    'storage_key',
    'created_at',
    'updated_at',
    'version',
    'original_filename',
    'description',
    'sensitive',
    'artifact_type',
    'software_version',
    'supersedes_id',
    'approved_at',
    'approved_by',
    'sensitivity',
    'safe_filename',
    'scan_status',
    'scanned_at',
    'scan_provider',
    'artifact_metadata_json',
  ],
  invoice: [
    'id',
    'project_id',
    'invoice_number',
    'stream_type',
    'state',
    'currency',
    'subtotal_minor',
    'tax_minor',
    'total_minor',
    'issued_at',
    'snapshot_json',
    'created_at',
    'updated_at',
    'version',
    'billing_rule_id',
    'period_start',
    'period_end',
    'due_at',
    'calculation_hash',
    'sent_at',
    'pdf_status',
    'pdf_storage_key',
    'pdf_sha256',
    'pdf_generated_at',
    'source_lock_at',
    'voided_at',
    'pdf_byte_length',
  ],
  payment: [
    'id',
    'invoice_id',
    'amount_minor',
    'currency',
    'received_at',
    'reference',
    'created_at',
    'idempotency_key',
  ],
  audit_event: [
    'id',
    'actor_id',
    'action',
    'entity_type',
    'entity_id',
    'occurred_at',
    'details_json',
    'project_id',
    'before_json',
    'after_json',
    'reason',
    'correlation_id',
    'metadata_json',
  ],
  job: [
    'id',
    'kind',
    'idempotency_key',
    'state',
    'run_after',
    'lease_until',
    'attempts',
    'payload_json',
    'created_at',
    'updated_at',
    'version',
  ],
  job_run: ['id', 'job_id', 'started_at', 'finished_at', 'outcome', 'error_code'],
} as const;

const EXPECTED_FIXTURE_SHA256 = '2c34f6360fa86df895fcf52596defdf481a2883d6502742691a33fdaa1ec69cc';
const EXPECTED_PROJECTIONS: Record<string, { rowCount: number; sha256: string }> = {
  client: {
    rowCount: 1,
    sha256: '685f4b74dfa1f99892fcbd36f7effbdedd70c55ea0810dc106c38c88e808ac43',
  },
  project: {
    rowCount: 1,
    sha256: 'ba3eb35afd6ffda5852839f1c83b67d6ac2142b8974a3f95becc1122d64eb1fc',
  },
  time_entry: {
    rowCount: 1,
    sha256: 'cd7787460066a4c1d19405ece54c8c2feb4429fd786d439063b34c0ede0abc48',
  },
  expense: {
    rowCount: 1,
    sha256: 'f61d3b391b9320f113fbc8139ced116760c409ea6481913d00219f07e4f1ca56',
  },
  daily_report: {
    rowCount: 1,
    sha256: 'dd4ffad1cd1dc371627ede6f841f1a5caff2723b880ccffdf24f5c6101113665',
  },
  technical_report: {
    rowCount: 1,
    sha256: 'be8d20e6925b9ce9381507467827dd7e4738fc8343147cd93361e6a3dcc63723',
  },
  document: {
    rowCount: 1,
    sha256: '463a08eed97a436ce2e0436e42b33569782639aa40fb2c803eb9146dbac86fac',
  },
  invoice: {
    rowCount: 1,
    sha256: 'eb9b9bb30c67e51c54978a4690e38a620f58838a8df335e2f444b045b747fb27',
  },
  payment: {
    rowCount: 1,
    sha256: '8542b9451154abfb19ede5d3d3a9849b3c0dc21f59e5e3368439bc0f8a588914',
  },
  audit_event: {
    rowCount: 1,
    sha256: 'c9f75ea0a6137593a993d5c6c63f06d8c7953cba9da7ed92a852d344fa62d75d',
  },
  job: { rowCount: 1, sha256: '44f9ed38ce1e9a76b8c40523c548279c8fd51347727debe60f9e3d2cad47dc20' },
  job_run: {
    rowCount: 1,
    sha256: '1b4d05f536d30146c62eaeb83cd3a3f4d698c829fa11675f0c80aeeb0600a0e2',
  },
};
const EXPECTED_MANIFEST_SHA256 = 'ad722be49113f9a59bebbf6a03baf991cb7fc3e397c384350654a0f55995ab60';
const EXPECTED_MIGRATION_HASHES: Record<string, string> = {
  '0019_lifecycle_security.sql': '93a56b070237e6be436ff1b0b2ae3bf3a78767bdef58f03619f634520dac1b8c',
  '0020_finance_v2.sql': '21c8e230e98c71d96dbf790284ed56fa6d417638443d17e0ccd9b580655824db',
  '0021_accounting_pack_artifacts.sql':
    '3217b609b94fa0aa7e9da4e1b24bc12fc43fae0a9269b2b8426ee64e940d8d76',
  '0022_report_registry.sql': '70822a3aed026f3ba7723a195ff26459f7d8403c7fde48e90e5a25aa850c18a8',
  '0023_localized_pdf_variants.sql':
    '7e688361d3b3a0055f7243af2982892608be2e67ea17754214ba0a2eb70001ca',
  '0024_accounting_pack_snapshot_bridge.sql':
    '486dd15160811fa4a7e61839eec037553b5d78c72b387289405dbeb18322180f',
  '0025_client_essential_client_fields.sql':
    '9fde5787ae6d9b30f6d522f912481034a22d0d1eedbf088b5fe5ffb25e228af9',
  '0026_client_essential_report_attachments.sql':
    '730189c6df8e44cbd99ce564481ad4d48d55a30c6fc2c0dc6fe06f4861361195',
  '0027_client_essential_temporary_upload_cleanup.sql':
    '462bc9a9040b5197a874c0f3a17cf265ead19747c41d40df7dd67ac52a3c9536',
  '0028_client_essential_20260824.sql':
    'd9ee382d6c7d4925be360c0b58f25b4bccfeb6760819220a8ff4cabe3cbaa0c7',
  '0029_period_report_reapproval.sql':
    'cb548d8f5c179f2392b763b7d49910e9998c5bcee5fa38f1021c244b3704dfb9',
  '0030_period_report_source_binding.sql':
    '8e0accef11bc0755e19c93324323c7821612ea9f57d0374cb7e1827e9efb99ea',
  '0031_finance_source_manifest.sql':
    '07096c3408e7021234cda4ee0463f5ea6dd411fef83e741473ae3b60b46a50aa',
  '0032_client_essential_worker_statement_jobs.sql':
    '230d62c5f75f665a0e2befa123e60c497a55f0bfed5a676c98175f6d9445adb9',
  '0033_client_essential_service_actor_namespace.sql':
    '6e0780640401b4c02deb6d8aa0b8ce7315dad568d2594484baee03c529ffe2d5',
  '0034_client_essential_invoice_immutability.sql':
    'de81409516c144c9cb2f40dd7128c6f717684b24f11283ddc5c8767d4311333b',
  '0035_stalwart_mail_integration.sql':
    '84204bde235a19071599a36eae9db9d8d4295cadd59445ec1892bfece0b87b20',
  '0036_time_returned_correction.sql':
    '4c89d1b06c5b4f4de31d466f7a97077ba982b610c9695950bf531dfb317d6719',
  '0037_production_mfa_enforcement.sql':
    '7a47d856d87fb1aaf29407630a2e16e6eb5829cf7f007d78a10817a4a61b7137',
  '0038_customer_conformity_evidence_attachment.sql':
    'dac4743859d1218d5aeb28e4276b0b7bc406f4fb19a1965e908489c89130563b',
  '0039_mfa_optional_policy.sql':
    'fa16e3dea4c7822fba1c3f41c72396c9f5d616e3614eda5da280664c42cee5c4',
  '0040_astra_project_closeout_revisions.sql':
    '34830b0a470ca87a1fa9dd6d965ce8e34520e3b25e5b8e67955443493f9d81eb',
  '0041_astra_period_followup.sql':
    '6beda397c59d516bc9079bd2778b24446fd60aa9d3ca0f113782c70fb08ce044',
  '0043_supplier_directory_lifecycle.sql':
    '120fa36be6570f9eea00fca3bb65105674a2f3bfc3477dd22913cc34bf00c3f5',
  '0042_supplier_workforce.sql': '6a6d43b7317a198ab42fb2c846dcf94f3c031d57f45a38160ca9523e212c8a9c',
  '0044_owner_record_management.sql':
    'af2c3534b8a5c46ff663434a3a6237be097b5a36ff9c050b18fbb0e16bb2744e',
  '0045_supplier_contact_directory.sql':
    'd98976eea3b20524dbfbad10ea4969a7d295f02e43ecee4f6ae1ac39f5eb2c4e',
  '0046_worker_compensation_payments.sql':
    'a60f14340d54cf9d31371852e6cf55619c240fa17065552782960ac4f566757c',
  '0047_supplier_time_batch_idempotency.sql':
    '192643d9dadeee98d6333c2d9dfc77d847ecb4c884429628f57f18b57b5c6490',
  '0048_accounting_pack_signed_credit_balances.sql':
    '1f134cc853222b5685311057137fb5cb1aeb4fc68dc3849a2bae0e6124d52455',
  '0049_availability_calendar_edits.sql':
    '32b5f4bf8bb4a713f40ec71e2431eb477027dce7b69071b3545dd13c443b3b8c',
  '0050_expense_occurrence_time_shift_link.sql':
    'd9ce827594dbabafd1b0ffe416119e93da50190d0f1de312f0f55d0e92018998',
  '0051_crew_leader_time.sql': '4c7f0f428636b27e2be9572db73e3a604309a775a724c27d7295f358010a6285',
  '0052_crew_expense_recorder.sql':
    '0503338e6567a74f2d34d63721e3d43e4c74e8de8e8333746e09109de3101b28',
  '0053_assignment_commercial_fallback.sql':
    '0da06c27afde0a80150551cbca534253931ed4fc013f9f20e7a82a6f62476ebb',
  '0054_assignment_expense_policy.sql':
    'ba8f0c4814c8ec0678a5b15352c06baa28bd96cb5337115ff1079cc7e043f876',
  '0055_operational_time_expense_request.sql':
    'ff8daf490b956368fe0c2d4a5112197cf787ee977969d483c779f90956140803',
  '0056_crew_shared_expense_allocation.sql':
    'ea5a43f3b081a9f1a0fe2d9f45c8dfe25c9f87dce16c9eea375cd3b6348c79cb',
  '0057_combined_time_expense_billing.sql':
    '55db40af7c64f6e5c9a611520793af9d20e1cbfbf66a90416b2305a1dcd573bc',
  '0058_project_billing_setup_templates.sql':
    '6bc2cf0f26e13bb4d126406f3819c1be689683f432b2eda9b628a6f3861bf7d8',
  '0059_approved_invoice_supersession.sql':
    'd90d15b32e2dc00df4a7b609fbecbd0fb430a7f1a178cdae192731caec3c29bb',
  '0060_project_expense_budget.sql':
    'b1c10947c653333364f767ebab3f0d73d1201f1497b287435298bcf96c2fd3e3',
  '0061_invoiced_expense_reimbursement.sql':
    '20262a58c3d9cfe3d67a091e63484c7d54da63d10db22d293af4fe965712d57b',
  '0062_credit_note_overdue_repair.sql':
    '1874976e3cd3e07c6e267f3656dbdb36a3d3175b5784d197867018cf41d6c49b',
  '0063_planning_assignment_actions.sql':
    '515c55cc6d89c999dffe272aeafcc41874503d9f154f7340cd6f3ab6f3e00f25',
  '0064_legacy_fx_reimbursement_settlement.sql':
    'c55fc66c9239b94c74bdcf7b84bc1275c1adad44f49dde14a1ee1d3535e073ab',
  '0065_correction_draft_withdrawal.sql':
    'a9011ee65d3c2e3cbaeac1bdef0869f1f256f644d33783482966b651123c8c97',
  '0066_default_ja_usd_invoice_issuer.sql':
    'c64140b80f456f896ff27bf7dcb73f64ccdcf341e5f67bbe971cbf2b230a8f5d',
  '0067_project_worker_reimbursement_default.sql':
    '83c4f7c554b4820cd9f109970f99e7c0d89a5f01e2f0cdeffe2baa0e7c099bec',
  '0068_optional_planning_publication.sql':
    '1c0bfcb45377553b6e33296796af562b31b29938a3fda8de2682ce73e9a6c99c',
  '0069_invoice_preview_edit_defaults.sql':
    '2d65bc556aa187f97864e107f656acad9ecc079b6088b892c9130ff0b28dd5a8',
  '0070_issuer_document_settings.sql':
    '47d2b841fbe194bb03c65c0cab31743ba0829254b7b207db96c163b9365f71ee',
  '0071_project_person_defaults.sql':
    '63604af2d6cb87383cbd3cb1394662f7aaadfe2ee1d0dfc41d87cf223bb19e82',
  '0072_dated_reimbursement_preferences.sql':
    '4317e277920633b1abd03142fb5a3b675dd22723c1c0a481f028a2ffa66bfadf',
  '0073_unused_issuing_authority_replacement.sql':
    '6e085dc5675890f47daa2d4ec65e60cc2edcfe93d0388dc61cfdfc16d6a2e4c2',
  '0074_client_labor_billing_units.sql':
    '96c4199587473f2c5b267eada4696fdd7f56556f746a00eb3331c141847c6efd',
  '0075_project_site_client_crm.sql':
    'afc85161a9fc55e00ef02ea3cee9fec202a43c689dec6171a734ab7459b0b4c6',
  '0076_invoice_composition_selection.sql':
    '47c82ab2b5cc846be34a65b3bdae2a65e814cb9a1ba388b8908fe3925f9860e2',
  '0077_digital_work_coordination.sql':
    '06c38f455a60e179aa919c825adc615e5bc61cbf7b9f998980c3639dd858503d',
  '0078_void_invoice_source_release.sql':
    '60d95c02e18c8f4c00f26d7e6abfe81d0c6724e8ef1c0516fca29f4903e22e48',
  '0079_invoice_inline_overrides.sql':
    '4f0b5e5cb8c26d1aa1071824d9398cb6467b78f75f4a830ea828519626dc7fe1',
  '0080_scale_indexes.sql': 'b13f32279bfb7a51d949dd9f1aeda6a72fc5bc2467e6c4805c6014739aef3a2e',
  '0081_assignment_purchase_order.sql':
    '6d264468487af9b2d7ce9c3d2bc8fec8d4ac067cf918908f61a0dd8094212647',
  '0082_multi_currency_fx.sql': 'ec0d7781d274c89a6f702512ddcd7b844cb30532d168edbfdc006edc1da98fc3',
  '0083_returned_record_supersession.sql':
    'd9971fb44ca31bf982035d811f3f7264f9d0823f3331109711df3f20ee8efd9f',
  '0084_billing_finance_audit_fixes.sql':
    '4a6943ab7409fb3152b683ded16d1acc2c7e6fdfa5c69b1499d037d11b75aa73',
  '0085_projects_team_supplier_fixes.sql':
    '5b533dd46c29ee28323147ab564d84495db524cffeafe37b78c855f55297761b',
  '0090_issuer_bank_routing_fields.sql':
    '6c335590386be886736bcca0b0a19e68851bfc8b3457dd35b54face971dbc9bf',
  '0091_client_project_invoice_numbers.sql':
    'a80dd622d0cb11ad51d00d8159efe2540ff2b9cd8b784bae732f60f1ea5db107',
  '0092_invoice_versions_and_counter.sql':
    '71a0fdb39973c80f900be92262adf0fc7e6c43285a4a15162cbc615cd58bcf76',
  '0093_assignment_extras.sql':
    'fdf01d9018349a057a8e290f051206abd7097841eb593970178e91170320f5d3',
  '0094_pay_and_billing_intervals.sql':
    'c85ff6d7f02d3b2f524a8a625c7fbf29d66f460bcaa28d24d1692dcf46945cd7',
  '0095_assignment_extra_effective_dates.sql':
    '83b5b9ea3da19eb507dffde5c9e222ecd3804243d7b946965e050439c985db4a',
  '0096_expense_invoice_settings.sql':
    'd0f5fe583467843ac2dd4c70753acfe8617d457bf010d4fba8c0f9d27c6bfa92',
  '0097_supplier_expense_carrier.sql':
    'c1d60cabf871e2c17cf892788a0c92b59c95048939242d74298aa5d5736e5f63',
  '0098_supplier_recovery_invoice.sql':
    'e82045d20a22fbf7ade1c8af4c1f73e59cff6c368c5c542f4d430f0ad9a8b72f',
  '0099_owner_test_data_purge.sql':
    'b7f1636e9342b85c2a2ee92b6a30c8a26d8900b6814acfd1a0a2af7cbb674e55',
  '0100_project_overtime_rules.sql':
    'f027322361726069db0eefbe9509f14e1208521388ae768de92c9ca1d8d67ff6',
  '0101_owner_time_billing_controls.sql':
    '28569aabca76a4819971b5c02c1b0fe19e34cfb657113c1b05d2ae826f515a74',
  '0102_pay_currency_named_extras.sql':
    'f6190e7b1a0c0a9ec3d4d0d6f87a72ea888ce5f920fb62867d74e16bd3b12e22',
  '0103_owner_r2_fixes.sql':
    'c82d28f08db8c6a07ca06efbfec0df100fb9611921b0deaccbad1ce6c2647090',
  '0104_client_offices_issuer_group.sql':
    'f79650869aadd82d6b50fc6195473dc80bd359b0d981a4887fd124edc6dfbe6a',
  '0105_finance_engine_cost_lines.sql':
    '7fbdb36968e62071aa825b82b8e9d292f9634558dba65cbf956d5645a132753c',
  '0106_back_office_messages.sql':
    '59b8981812bd71cae5b2951e0eef2eb639f1e4b71ce54b69ef5ceb915814b932',
  '0107_external_invoice_income.sql':
    '9729cbe8bd4c95eef6ad6f982eb874b986604f12b0c6f586495386fb944da991',
  '0109_expense_reimbursement_override.sql':
    'd0360a15e64e23242f96114f8c6eb580a110157b5914ca8011b9dee33ecb2ce3',
  '0110_time_entry_hourly_rates.sql':
    'd84bb543375fb19e0cbd2d56e96951c6bc3c0956a8ab2b2e6648a7f1006b5a50',
  '0108_historical_overtime_coverage.sql':
    '55067a5ea9dfff1afe22a35c5aa4e8ffad0aed4896c032c5c49a47f5e71539db',
  '0111_owner_project_currency_change.sql':
    'cbd6b397545068201cf294390ce67186c74986d5f6604842ff2081f5aece818a',
};
const EXPECTED_METADATA = Object.keys(EXPECTED_MIGRATION_HASHES)
  .sort()
  .map((file) => ({
    migration_version: Number(file.slice(0, 4)),
    migration_name: file.slice(5, -4),
  }));

const tempDirectories: string[] = [];
const previousEnvironment = {
  tenant: process.env.JA_TENANT_ID,
  deployment: process.env.JA_DEPLOYMENT_ID,
  migrations: process.env.JA_MIGRATIONS_PATH,
};

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function encodeU64(value: number): Buffer {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(BigInt(value));
  return bytes;
}

function encodeCanonValue(value: unknown): Buffer {
  if (value === null || value === undefined) return Buffer.from([0]);
  if (typeof value === 'number' || typeof value === 'bigint') {
    const bytes = Buffer.alloc(9);
    bytes[0] = 1;
    bytes.writeBigInt64BE(BigInt(value), 1);
    return bytes;
  }
  if (typeof value === 'string') {
    const bytes = Buffer.from(value, 'utf8');
    return Buffer.concat([Buffer.from([2]), encodeU64(bytes.length), bytes]);
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    const bytes = Buffer.from(value);
    return Buffer.concat([Buffer.from([3]), encodeU64(bytes.length), bytes]);
  }
  throw new Error(`Unsupported SQLite storage class: ${typeof value}`);
}

function projection(sqlite: DatabaseSync, table: string, columns: readonly string[]) {
  const rows = sqlite
    .prepare(`SELECT ${columns.join(',')} FROM ${table} ORDER BY id COLLATE BINARY`)
    .all() as Array<Record<string, unknown>>;
  const bytes = Buffer.concat(
    rows.flatMap((row) => columns.map((column) => encodeCanonValue(row[column]))),
  );
  return { rowCount: rows.length, sha256: sha256(bytes) };
}

function migrationMetadata(sqlite: DatabaseSync): Array<{
  migration_version: number;
  migration_name: string;
}> {
  return sqlite
    .prepare(
      `SELECT migration_version,migration_name
       FROM migration_contract_metadata ORDER BY migration_version`,
    )
    .all() as Array<{ migration_version: number; migration_name: string }>;
}

function buildLegacyDatabase(path: string, migrationDirectory = MIGRATIONS): void {
  const sqlite = new DatabaseSync(path);
  sqlite.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  for (const file of readdirSync(migrationDirectory)
    .filter(
      (candidate) => /^\d{4}_.+\.sql$/u.test(candidate) && Number(candidate.slice(0, 4)) <= 18,
    )
    .sort())
    sqlite.exec(readFileSync(join(migrationDirectory, file), 'utf8'));
  sqlite.exec(readFileSync(FIXTURE, 'utf8'));
  sqlite.close();
}

function rewriteV22MetadataConstraint(sqlite: DatabaseSync): void {
  // A production v22 database may have been created before the localized PDF
  // evidence row was added to the reviewed metadata contract.  This fixture
  // keeps the real v22 table/FK/trigger shape but restores that historical
  // CHECK so the runner's compatibility preflight is exercised against an
  // actual persisted schema, not a mocked insert failure.
  sqlite.exec(`
    BEGIN IMMEDIATE;
    DROP TRIGGER migration_contract_metadata_no_update;
    DROP TRIGGER migration_contract_metadata_no_delete;
    DROP TRIGGER finance_v2_cutover_no_update;
    DROP TRIGGER finance_v2_cutover_no_delete;
    ALTER TABLE finance_v2_cutover RENAME TO finance_v2_cutover_legacy_fixture;
    ALTER TABLE migration_contract_metadata RENAME TO migration_contract_metadata_legacy_fixture;
    CREATE TABLE migration_contract_metadata(
      migration_version INTEGER PRIMARY KEY CHECK(migration_version BETWEEN 19 AND 22),
      migration_name TEXT NOT NULL UNIQUE CHECK(migration_name IN(
        'lifecycle_security','finance_v2','accounting_pack_artifacts','report_registry'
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
    INSERT INTO migration_contract_metadata SELECT * FROM migration_contract_metadata_legacy_fixture;
    CREATE TABLE finance_v2_cutover(
      singleton INTEGER PRIMARY KEY CHECK(singleton=1),
      migration_version INTEGER NOT NULL CHECK(migration_version=20)
        REFERENCES migration_contract_metadata(migration_version) ON UPDATE RESTRICT ON DELETE RESTRICT,
      descriptor_sha256 TEXT NOT NULL CHECK(length(descriptor_sha256)=64),
      cutover_at TEXT NOT NULL
    ) STRICT;
    INSERT INTO finance_v2_cutover SELECT * FROM finance_v2_cutover_legacy_fixture;
    DROP TABLE finance_v2_cutover_legacy_fixture;
    DROP TABLE migration_contract_metadata_legacy_fixture;
    CREATE TRIGGER migration_contract_metadata_no_update BEFORE UPDATE ON migration_contract_metadata
    BEGIN SELECT RAISE(ABORT,'migration metadata immutable'); END;
    CREATE TRIGGER migration_contract_metadata_no_delete BEFORE DELETE ON migration_contract_metadata
    BEGIN SELECT RAISE(ABORT,'migration metadata immutable'); END;
    CREATE TRIGGER finance_v2_cutover_no_update BEFORE UPDATE ON finance_v2_cutover
    BEGIN SELECT RAISE(ABORT,'finance cutover immutable'); END;
    CREATE TRIGGER finance_v2_cutover_no_delete BEFORE DELETE ON finance_v2_cutover
    BEGIN SELECT RAISE(ABORT,'finance cutover immutable'); END;
    COMMIT;
  `);
}

function quotedMetadataRows(sqlite: DatabaseSync): Array<Record<string, string>> {
  return sqlite
    .prepare(
      `SELECT migration_version,migration_name,descriptor_version,
         quote(descriptor_sha256) descriptor_sha256,quote(sql_sha256) sql_sha256,
         quote(projection_sha256) projection_sha256,quote(vector_sha256) vector_sha256,
         quote(encoder_sha256) encoder_sha256,quote(runner_sha256) runner_sha256,
         quote(heartbeat_worker_sha256) heartbeat_worker_sha256,
         quote(schema_hash_manifest) schema_hash_manifest,
         quote(schema_hash_manifest_sha256) schema_hash_manifest_sha256,
         quote(pre_projection_sha256) pre_projection_sha256,
         quote(post_projection_sha256) post_projection_sha256,
         quote(node_version) node_version,quote(sqlite_version) sqlite_version,
         quote(applied_at) applied_at
       FROM migration_contract_metadata ORDER BY migration_version`,
    )
    .all() as Array<Record<string, string>>;
}

function copyMigrationTree(maxVersion = Number.POSITIVE_INFINITY): string {
  const root = mkdtempSync(join(tmpdir(), 'ja-b5-contract-migrations-'));
  tempDirectories.push(root);
  for (const entry of readdirSync(MIGRATIONS, { withFileTypes: true })) {
    if (entry.isFile() && /^\d{4}_.+\.sql$/u.test(entry.name)) {
      const version = Number(entry.name.slice(0, 4));
      if (version > maxVersion) continue;
    }
    const source = join(MIGRATIONS, entry.name);
    const destination = join(root, entry.name);
    if (entry.isDirectory()) {
      mkdirSync(destination, { recursive: true });
      for (const child of readdirSync(source))
        copyFileSync(join(source, child), join(destination, child));
    } else copyFileSync(source, destination);
  }
  return root;
}

function restoreEnvironment(): void {
  if (previousEnvironment.tenant === undefined) delete process.env.JA_TENANT_ID;
  else process.env.JA_TENANT_ID = previousEnvironment.tenant;
  if (previousEnvironment.deployment === undefined) delete process.env.JA_DEPLOYMENT_ID;
  else process.env.JA_DEPLOYMENT_ID = previousEnvironment.deployment;
  if (previousEnvironment.migrations === undefined) delete process.env.JA_MIGRATIONS_PATH;
  else process.env.JA_MIGRATIONS_PATH = previousEnvironment.migrations;
}

afterEach(() => {
  restoreEnvironment();
  for (const directory of tempDirectories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

describe('frozen B5 migration contract', () => {
  it('matches the checked-in fixture bytes and literal projection evidence', () => {
    expect(sha256(readFileSync(MANIFEST))).toBe(EXPECTED_MANIFEST_SHA256);
    expect(MIGRATION_CONTRACT_MANIFEST_SHA256).toBe(EXPECTED_MANIFEST_SHA256);
    expect(sha256(readFileSync(FIXTURE))).toBe(EXPECTED_FIXTURE_SHA256);
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as {
      legacyFixture: {
        file: string;
        sha256: string;
        projectionEncoder: string;
        tables: Record<string, { rowCount: number; sha256: string }>;
      };
      migrations: Array<{ version: number; canonicalName: string; file: string; sha256: string }>;
    };
    expect(manifest.legacyFixture).toMatchObject({
      file: '../../tests/fixtures/b5-migration-legacy-fixture.sql',
      sha256: EXPECTED_FIXTURE_SHA256,
      projectionEncoder: 'CANON-V1',
    });
    expect(manifest.legacyFixture.tables).toEqual(EXPECTED_PROJECTIONS);
    expect(
      manifest.migrations.map(({ version, canonicalName, file, sha256 }) => ({
        version,
        canonicalName,
        file,
        sha256,
      })),
    ).toEqual(
      EXPECTED_METADATA.map(({ migration_version, migration_name }) => {
        const file = `${String(migration_version).padStart(4, '0')}_${migration_name}.sql`;
        return {
          version: migration_version,
          canonicalName: migration_name,
          file,
          sha256: EXPECTED_MIGRATION_HASHES[file],
        };
      }),
    );
    for (const [file, expectedHash] of Object.entries(EXPECTED_MIGRATION_HASHES))
      expect(sha256(readFileSync(join(MIGRATIONS, file))), file).toBe(expectedHash);
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec('PRAGMA foreign_keys=ON;');
    for (const file of readdirSync(MIGRATIONS)
      .filter(
        (candidate) => /^\d{4}_.+\.sql$/u.test(candidate) && Number(candidate.slice(0, 4)) <= 18,
      )
      .sort())
      sqlite.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
    sqlite.exec(readFileSync(FIXTURE, 'utf8'));
    for (const [table, columns] of Object.entries(TABLES))
      expect(projection(sqlite, table, columns), table).toEqual(EXPECTED_PROJECTIONS[table]);
    sqlite.close();
  });

  it('creates the Client Essential fields and reviewed invite audit identity on a fresh database', () => {
    process.env.JA_TENANT_ID = 'test-tenant';
    process.env.JA_DEPLOYMENT_ID = 'test-deployment';
    const { sqlite } = createDatabase(':memory:');
    try {
      expect(
        sqlite
          .prepare('PRAGMA table_info(client)')
          .all()
          .map((column) => (column as { name: string }).name),
      ).toContain('billing_address');
      expect(
        sqlite
          .prepare('PRAGMA table_info(client)')
          .all()
          .map((column) => (column as { name: string }).name),
      ).toContain('po_reference');
      expect(
        sqlite
          .prepare(
            "SELECT contract_version,action,entity_type,actor_kind,owner_packet,data_classification FROM audit_action_registry WHERE action='invitation.accept'",
          )
          .get(),
      ).toEqual({
        contract_version: 'B5-R4',
        action: 'invitation.accept',
        entity_type: 'invitation',
        actor_kind: 'system',
        owner_packet: 'CE-CORE01',
        data_classification: 'confidential',
      });
      expect(sqlite.prepare('SELECT MAX(version) AS version FROM schema_migration').get()).toEqual({
        version: 111,
      });
      expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(integrityCheck(sqlite)).toBe('ok');
    } finally {
      sqlite.close();
    }
  });

  it('permits the reserved synthetic Owner only for its persisted E2E deployment identity', () => {
    const insertOwner = (sqlite: DatabaseSync, id: string, email: string) => {
      const now = '2026-09-06T09:00:00.000Z';
      return sqlite
        .prepare(
          `INSERT INTO user(
             id,name,email,email_verified,role,status,mfa_enrolled,mfa_required,created_at,updated_at,version
           ) VALUES(?,?,?,1,'owner_admin','active',0,1,?,?,1)`,
        )
        .run(id, 'Fixture Owner', email, now, now);
    };

    process.env.JA_TENANT_ID = 'e2e-client-essential-tenant';
    process.env.JA_DEPLOYMENT_ID = 'e2e-client-essential-deployment';
    const synthetic = createDatabase(':memory:').sqlite;
    try {
      expect(() =>
        insertOwner(synthetic, 'synthetic-owner', 'owner@demo.jaautomation.test'),
      ).not.toThrow();
      expect(() =>
        insertOwner(synthetic, 'canonical-owner', 'antonny.luty@j-aautomation.com'),
      ).toThrow(/designated deployment Owner/u);
    } finally {
      synthetic.close();
    }

    process.env.JA_TENANT_ID = 'test-tenant';
    process.env.JA_DEPLOYMENT_ID = 'test-deployment';
    const productionShape = createDatabase(':memory:').sqlite;
    try {
      expect(() =>
        insertOwner(productionShape, 'synthetic-owner', 'owner@demo.jaautomation.test'),
      ).toThrow(/designated deployment Owner/u);
      expect(() =>
        insertOwner(productionShape, 'canonical-owner', 'antonny.luty@j-aautomation.com'),
      ).not.toThrow();
    } finally {
      productionShape.close();
    }
  });

  it('preserves v18 legacy job-run outcomes and free-text errors during B5 upgrade', () => {
    process.env.JA_TENANT_ID = 'test-tenant';
    process.env.JA_DEPLOYMENT_ID = 'test-deployment';
    const directory = mkdtempSync(join(tmpdir(), 'ja-b5-legacy-job-run-upgrade-'));
    tempDirectories.push(directory);
    const databasePath = join(directory, 'app.db');
    buildLegacyDatabase(databasePath);

    const legacy = new DatabaseSync(databasePath);
    try {
      legacy.exec(`
        UPDATE job_run
        SET outcome='success', error_code=NULL
        WHERE id='legacy-job-run';

        INSERT INTO job_run(id,job_id,started_at,finished_at,outcome,error_code)
        VALUES(
          'legacy-job-run-failure',
          'legacy-job',
          '2026-08-05T09:03:00.000Z',
          '2026-08-05T09:04:00.000Z',
          'failure',
          'Chromium PDF rendering failed: legacy diagnostic'
        );
      `);
    } finally {
      legacy.close();
    }

    const { sqlite } = createDatabase(databasePath);
    try {
      expect(
        sqlite
          .prepare(
            `SELECT id,outcome,error_code,contract_version
             FROM job_run
             WHERE id IN ('legacy-job-run','legacy-job-run-failure')
             ORDER BY id`,
          )
          .all(),
      ).toEqual([
        {
          id: 'legacy-job-run',
          outcome: 'success',
          error_code: null,
          contract_version: 'legacy',
        },
        {
          id: 'legacy-job-run-failure',
          outcome: 'failure',
          error_code: 'Chromium PDF rendering failed: legacy diagnostic',
          contract_version: 'legacy',
        },
      ]);
      expect(sqlite.prepare('SELECT MAX(version) AS version FROM schema_migration').get()).toEqual({
        version: 111,
      });
      expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(integrityCheck(sqlite)).toBe('ok');
    } finally {
      sqlite.close();
    }
  });
  it('upgrades populated supplier schema 42 and retains records, metadata and audit guards', () => {
    process.env.JA_TENANT_ID = 'test-tenant';
    process.env.JA_DEPLOYMENT_ID = 'test-deployment';
    const oldMigrations = copyMigrationTree(42);
    const allMigrations = copyMigrationTree();
    const directory = mkdtempSync(join(tmpdir(), 'ja-supplier-directory-upgrade-'));
    tempDirectories.push(directory);
    const path = join(directory, 'app.db');
    buildLegacyDatabase(path);
    process.env.JA_MIGRATIONS_PATH = oldMigrations;
    const previous = createDatabase(path);
    previous.sqlite
      .prepare(
        "INSERT INTO supplier(id,name,status,created_at,updated_at) VALUES('retained-supplier','Retained supplier','active','2026-01-01','2026-01-01')",
      )
      .run();
    const metadata = previous.sqlite
      .prepare('SELECT * FROM migration_contract_metadata ORDER BY migration_version')
      .all();
    const history = previous.sqlite.prepare('SELECT * FROM time_entry ORDER BY id').all();
    previous.sqlite.close();
    process.env.JA_MIGRATIONS_PATH = allMigrations;
    const upgraded = createDatabase(path);
    try {
      expect(
        upgraded.sqlite.prepare('SELECT MAX(version) version FROM schema_migration').get(),
      ).toEqual({ version: 111 });
      expect(
        upgraded.sqlite
          .prepare(
            'SELECT * FROM migration_contract_metadata WHERE migration_version<=42 ORDER BY migration_version',
          )
          .all(),
      ).toEqual(metadata);
      expect(upgraded.sqlite.prepare('SELECT * FROM time_entry ORDER BY id').all()).toEqual(
        history.map((row) => ({ ...row, client_hourly_override_minor: null, client_hourly_override_currency: null,
        worker_hourly_override_minor: null, worker_hourly_override_currency: null })),
      );
      expect(
        upgraded.sqlite
          .prepare("SELECT name,status FROM supplier WHERE id='retained-supplier'")
          .get(),
      ).toEqual({ name: 'Retained supplier', status: 'active' });
      expect(
        upgraded.sqlite
          .prepare(
            "SELECT count(*) n FROM audit_action_registry WHERE owner_packet='SUPPLIER-DIRECTORY'",
          )
          .get(),
      ).toEqual({ n: 4 });
      expect(() =>
        upgraded.sqlite
          .prepare(
            "INSERT INTO audit_action_registry(contract_version,action,entity_type,actor_kind,owner_packet,data_classification) VALUES('B5-R4','unreviewed','user','user','SUPPLIER-DIRECTORY','confidential')",
          )
          .run(),
      ).toThrow();
      expect(upgraded.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(integrityCheck(upgraded.sqlite)).toBe('ok');
    } finally {
      upgraded.sqlite.close();
    }
  });

  it('upgrades a populated schema-30 database without fabricating historical source manifests', () => {
    process.env.JA_TENANT_ID = 'test-tenant';
    process.env.JA_DEPLOYMENT_ID = 'test-deployment';
    const v30Migrations = copyMigrationTree(30);
    const allMigrations = copyMigrationTree();
    const directory = mkdtempSync(join(tmpdir(), 'ja-b5-v30-finance-manifest-upgrade-'));
    tempDirectories.push(directory);
    const databasePath = join(directory, 'app.db');
    buildLegacyDatabase(databasePath);

    process.env.JA_MIGRATIONS_PATH = v30Migrations;
    const v30 = createDatabase(databasePath);
    const historicalInvoices = v30.sqlite
      .prepare('SELECT id,state,snapshot_json,calculation_hash FROM invoice ORDER BY id')
      .all();
    // Stage pre-enforcement human identities as a populated production upgrade
    // would contain. Their business history remains in place; only the
    // current MFA policy projection is corrected by migration 37.
    v30.sqlite
      .prepare("UPDATE user SET mfa_required=0 WHERE id IN ('legacy-owner','legacy-worker')")
      .run();
    v30.sqlite
      .prepare(
        `INSERT INTO user(
           id,name,email,email_verified,role,status,mfa_enrolled,mfa_required,created_at,updated_at,version
         ) VALUES('legacy-invited','Legacy Invited','legacy.invited@example.test',0,'auditor_read_only','invited',0,0,?,?,1)`,
      )
      .run('2026-08-05T09:00:00.000Z', '2026-08-05T09:00:00.000Z');
    expect(v30.sqlite.prepare('SELECT MAX(version) version FROM schema_migration').get()).toEqual({
      version: 30,
    });
    v30.sqlite.close();

    process.env.JA_MIGRATIONS_PATH = allMigrations;
    const upgraded = createDatabase(databasePath);
    try {
      expect(
        upgraded.sqlite.prepare('SELECT MAX(version) version FROM schema_migration').get(),
      ).toEqual({ version: 111 });
      expect(
        upgraded.sqlite
          .prepare('SELECT id,state,snapshot_json,calculation_hash FROM invoice ORDER BY id')
          .all(),
      ).toEqual(historicalInvoices);
      expect(
        upgraded.sqlite
          .prepare('SELECT COUNT(*) count FROM invoice_commercial_source_manifest')
          .get(),
      ).toEqual({ count: 0 });
      expect(
        upgraded.sqlite.prepare('SELECT idempotency_key FROM invoice_adjustment ORDER BY id').all(),
      ).toEqual([]);
      expect(
        upgraded.sqlite
          .prepare("SELECT id,status,mfa_required FROM user WHERE id LIKE 'legacy-%' ORDER BY id")
          .all(),
      ).toEqual([
        { id: 'legacy-invited', status: 'invited', mfa_required: 0 },
        { id: 'legacy-owner', status: 'active', mfa_required: 0 },
        { id: 'legacy-worker', status: 'active', mfa_required: 0 },
      ]);
      expect(upgraded.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(integrityCheck(upgraded.sqlite)).toBe('ok');
    } finally {
      upgraded.sqlite.close();
    }
  });
  it('upgrades a populated schema-18 copy transactionally through migration 110', () => {
    process.env.JA_TENANT_ID = 'test-tenant';
    process.env.JA_DEPLOYMENT_ID = 'test-deployment';
    const directory = mkdtempSync(join(tmpdir(), 'ja-b5-populated-upgrade-'));
    tempDirectories.push(directory);
    const databasePath = join(directory, 'app.db');
    buildLegacyDatabase(databasePath);
    const before = new DatabaseSync(databasePath);
    const beforeProjections = Object.fromEntries(
      Object.entries(TABLES).map(([table, columns]) => [table, projection(before, table, columns)]),
    );
    before.close();

    const { sqlite } = createDatabase(databasePath);
    try {
      expect(
        sqlite
          .prepare('SELECT MIN(version) min,MAX(version) max,COUNT(*) count FROM schema_migration')
          .get(),
      ).toEqual({ min: 1, max: 111, count: 107 });
      expect(
        sqlite.prepare('SELECT tenant_id,deployment_id FROM deployment_identity').get(),
      ).toEqual({
        tenant_id: 'test-tenant',
        deployment_id: 'test-deployment',
      });
      expect(
        sqlite.prepare('SELECT COUNT(*) count FROM migration_contract_metadata').get(),
      ).toEqual({ count: 89 });
      for (const [table, columns] of Object.entries(TABLES))
        expect(projection(sqlite, table, columns), table).toEqual(beforeProjections[table]);
      expect(
        sqlite.prepare('SELECT status FROM legal_entity WHERE id=?').get('legacy-entity'),
      ).toEqual({
        status: 'active',
      });
      expect(sqlite.prepare('SELECT COUNT(*) count FROM localized_pdf_variant').get()).toEqual({
        count: 0,
      });
      expect(
        sqlite
          .prepare('SELECT billing_address,po_reference FROM client WHERE id=?')
          .get('legacy-client'),
      ).toEqual({ billing_address: null, po_reference: null });
      expect(
        sqlite
          .prepare(
            "SELECT contract_version,action,entity_type,actor_kind,owner_packet,data_classification FROM audit_action_registry WHERE action='invitation.accept'",
          )
          .get(),
      ).toEqual({
        contract_version: 'B5-R4',
        action: 'invitation.accept',
        entity_type: 'invitation',
        actor_kind: 'system',
        owner_packet: 'CE-CORE01',
        data_classification: 'confidential',
      });
      expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(integrityCheck(sqlite)).toBe('ok');
    } finally {
      sqlite.close();
    }
  });

  it('upgrades a populated v23 copy and rolls back a failed v24 retry atomically', { timeout: 90_000 }, () => {
    process.env.JA_TENANT_ID = 'test-tenant';
    process.env.JA_DEPLOYMENT_ID = 'test-deployment';
    const v23Migrations = copyMigrationTree(23);
    const allMigrations = copyMigrationTree();
    const directory = mkdtempSync(join(tmpdir(), 'ja-b5-v23-upgrade-'));
    tempDirectories.push(directory);
    const databasePath = join(directory, 'app.db');
    buildLegacyDatabase(databasePath);
    const before = new DatabaseSync(databasePath);
    const beforeProjections = Object.fromEntries(
      Object.entries(TABLES).map(([table, columns]) => [table, projection(before, table, columns)]),
    );
    before.close();

    process.env.JA_MIGRATIONS_PATH = v23Migrations;
    const v23 = createDatabase(databasePath);
    try {
      expect(
        v23.sqlite.prepare('SELECT MAX(version) max,COUNT(*) count FROM schema_migration').get(),
      ).toEqual({ max: 23, count: 23 });
      expect(
        v23.sqlite.prepare('SELECT COUNT(*) count FROM migration_contract_metadata').get(),
      ).toEqual({ count: 5 });
      expect(migrationMetadata(v23.sqlite)).toEqual([
        { migration_version: 19, migration_name: 'lifecycle_security' },
        { migration_version: 20, migration_name: 'finance_v2' },
        { migration_version: 21, migration_name: 'accounting_pack_artifacts' },
        { migration_version: 22, migration_name: 'report_registry' },
        { migration_version: 23, migration_name: 'localized_pdf_variants' },
      ]);
      for (const [table, columns] of Object.entries(TABLES))
        expect(projection(v23.sqlite, table, columns), table).toEqual(beforeProjections[table]);
    } finally {
      v23.sqlite.close();
    }

    process.env.JA_MIGRATIONS_PATH = allMigrations;
    const upgraded = createDatabase(databasePath);
    try {
      expect(
        upgraded.sqlite
          .prepare('SELECT MAX(version) max,COUNT(*) count FROM schema_migration')
          .get(),
      ).toEqual({ max: 111, count: 107 });
      expect(
        upgraded.sqlite.prepare('SELECT COUNT(*) count FROM migration_contract_metadata').get(),
      ).toEqual({ count: 89 });
      expect(migrationMetadata(upgraded.sqlite)).toEqual(EXPECTED_METADATA);
      for (const [table, columns] of Object.entries(TABLES))
        expect(projection(upgraded.sqlite, table, columns), table).toEqual(
          beforeProjections[table],
        );
      expect(upgraded.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(integrityCheck(upgraded.sqlite)).toBe('ok');
    } finally {
      upgraded.sqlite.close();
    }

    const rollbackPath = join(directory, 'rollback.db');
    buildLegacyDatabase(rollbackPath);
    process.env.JA_MIGRATIONS_PATH = v23Migrations;
    const rollbackV23 = createDatabase(rollbackPath);
    rollbackV23.sqlite.close();
    const conflicting = new DatabaseSync(rollbackPath);
    conflicting.exec('CREATE TABLE accounting_pack_legacy_run_bridge(id TEXT PRIMARY KEY) STRICT;');
    conflicting.close();

    process.env.JA_MIGRATIONS_PATH = allMigrations;
    expect(() => createDatabase(rollbackPath)).toThrow(/accounting_pack_legacy_run_bridge/u);
    const afterFailure = new DatabaseSync(rollbackPath);
    try {
      expect(
        afterFailure.prepare('SELECT MAX(version) max,COUNT(*) count FROM schema_migration').get(),
      ).toEqual({ max: 23, count: 23 });
      expect(
        afterFailure.prepare('SELECT COUNT(*) count FROM migration_contract_metadata').get(),
      ).toEqual({ count: 5 });
      expect(migrationMetadata(afterFailure)).toEqual([
        { migration_version: 19, migration_name: 'lifecycle_security' },
        { migration_version: 20, migration_name: 'finance_v2' },
        { migration_version: 21, migration_name: 'accounting_pack_artifacts' },
        { migration_version: 22, migration_name: 'report_registry' },
        { migration_version: 23, migration_name: 'localized_pdf_variants' },
      ]);
      expect(
        afterFailure
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name IN('legal_entity_revision_bridge','accounting_pack_revision_snapshot') ORDER BY name",
          )
          .all(),
      ).toEqual([]);
      expect(afterFailure.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(integrityCheck(afterFailure)).toBe('ok');
      for (const [table, columns] of Object.entries(TABLES))
        expect(projection(afterFailure, table, columns), table).toEqual(beforeProjections[table]);
    } finally {
      afterFailure.close();
    }

    const removeConflict = new DatabaseSync(rollbackPath);
    removeConflict.exec('DROP TABLE accounting_pack_legacy_run_bridge');
    removeConflict.close();
    const retried = createDatabase(rollbackPath);
    try {
      expect(
        retried.sqlite
          .prepare('SELECT MAX(version) max,COUNT(*) count FROM schema_migration')
          .get(),
      ).toEqual({ max: 111, count: 107 });
      expect(
        retried.sqlite.prepare('SELECT COUNT(*) count FROM migration_contract_metadata').get(),
      ).toEqual({ count: 89 });
      expect(migrationMetadata(retried.sqlite)).toEqual(EXPECTED_METADATA);
      expect(retried.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(integrityCheck(retried.sqlite)).toBe('ok');
    } finally {
      retried.sqlite.close();
    }
  });

  it('upgrades a populated v22 copy with the historical metadata CHECK through 110', () => {
    process.env.JA_TENANT_ID = 'test-tenant';
    process.env.JA_DEPLOYMENT_ID = 'test-deployment';
    const v22Migrations = copyMigrationTree(22);
    const allMigrations = copyMigrationTree();
    const directory = mkdtempSync(join(tmpdir(), 'ja-b5-v22-upgrade-'));
    tempDirectories.push(directory);
    const databasePath = join(directory, 'app.db');
    buildLegacyDatabase(databasePath);

    process.env.JA_MIGRATIONS_PATH = v22Migrations;
    const v22 = createDatabase(databasePath);
    const beforeMetadata = quotedMetadataRows(v22.sqlite);
    expect(beforeMetadata).toHaveLength(4);
    expect(
      v22.sqlite
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type='table' AND name='migration_contract_metadata'",
        )
        .get(),
    ).toMatchObject({ sql: expect.stringContaining('BETWEEN 19 AND 23') });
    rewriteV22MetadataConstraint(v22.sqlite);
    expect(
      v22.sqlite
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type='table' AND name='migration_contract_metadata'",
        )
        .get(),
    ).toMatchObject({ sql: expect.stringContaining('BETWEEN 19 AND 22') });
    expect(v22.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    v22.sqlite.close();

    process.env.JA_MIGRATIONS_PATH = allMigrations;
    const upgraded = createDatabase(databasePath);
    try {
      expect(
        upgraded.sqlite
          .prepare('SELECT MAX(version) max,COUNT(*) count FROM schema_migration')
          .get(),
      ).toEqual({ max: 111, count: 107 });
      expect(quotedMetadataRows(upgraded.sqlite).slice(0, 4)).toEqual(beforeMetadata);
      expect(quotedMetadataRows(upgraded.sqlite)).toHaveLength(89);
      expect(
        upgraded.sqlite
          .prepare(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='migration_contract_metadata'",
          )
          .get(),
      ).toMatchObject({ sql: expect.stringContaining('BETWEEN 19 AND 111') });
      expect(upgraded.sqlite.prepare('PRAGMA foreign_key_list(finance_v2_cutover)').all()).toEqual([
        expect.objectContaining({
          table: 'migration_contract_metadata',
          from: 'migration_version',
          to: 'migration_version',
          on_update: 'RESTRICT',
          on_delete: 'RESTRICT',
        }),
      ]);
      expect(
        upgraded.sqlite
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='trigger' AND name IN(?, ?, ?, ?) ORDER BY name",
          )
          .all(
            'migration_contract_metadata_no_delete',
            'migration_contract_metadata_no_update',
            'finance_v2_cutover_no_delete',
            'finance_v2_cutover_no_update',
          )
          .map((row) => (row as { name: string }).name),
      ).toEqual([
        'finance_v2_cutover_no_delete',
        'finance_v2_cutover_no_update',
        'migration_contract_metadata_no_delete',
        'migration_contract_metadata_no_update',
      ]);
      expect(upgraded.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(integrityCheck(upgraded.sqlite)).toBe('ok');
    } finally {
      upgraded.sqlite.close();
    }
  });

  it.each([
    [
      'SQL bytes',
      (directory: string) => {
        const path = join(directory, CONTRACT_FILES[0]);
        const bytes = readFileSync(path);
        bytes[bytes.length - 1] ^= 1;
        writeFileSync(path, bytes);
      },
      'MIGRATION_CONTRACT_SQL_TAMPERED',
    ],
    [
      '0024 SQL bytes',
      (directory: string) => {
        const path = join(directory, CONTRACT_FILES[5]);
        const bytes = readFileSync(path);
        bytes[bytes.length - 1] ^= 1;
        writeFileSync(path, bytes);
      },
      'MIGRATION_CONTRACT_SQL_TAMPERED',
    ],
    [
      'CRLF conversion',
      (directory: string) => {
        const path = join(directory, CONTRACT_FILES[0]);
        writeFileSync(path, readFileSync(path, 'utf8').replace(/\n/g, '\r\n'), 'utf8');
      },
      'MIGRATION_CONTRACT_SQL_TAMPERED',
    ],
    [
      'file name',
      (directory: string) => {
        const path = join(directory, CONTRACT_FILES[0]);
        const renamed = join(directory, '0019_tampered.sql');
        copyFileSync(path, renamed);
        rmSync(path);
      },
      'MIGRATION_CONTRACT_FILE_MISMATCH',
    ],
    [
      'manifest bytes',
      (directory: string) => {
        const bytes = readFileSync(join(directory, 'contracts/ja-b5-migration-contract-v1.json'));
        bytes[bytes.length - 2] ^= 1;
        writeFileSync(join(directory, 'contracts/ja-b5-migration-contract-v1.json'), bytes);
      },
      'MIGRATION_CONTRACT_MANIFEST_TAMPERED',
    ],
  ])('fails closed on %s before applying B5 SQL', (_label, mutate, errorCode) => {
    process.env.JA_TENANT_ID = 'test-tenant';
    process.env.JA_DEPLOYMENT_ID = 'test-deployment';
    const migrationDirectory = copyMigrationTree();
    mutate(migrationDirectory);
    const directory = mkdtempSync(join(tmpdir(), 'ja-b5-tamper-'));
    tempDirectories.push(directory);
    const databasePath = join(directory, 'app.db');
    buildLegacyDatabase(databasePath);
    process.env.JA_MIGRATIONS_PATH = migrationDirectory;
    expect(() => createDatabase(databasePath)).toThrow(new RegExp(errorCode));
    const sqlite = new DatabaseSync(databasePath);
    try {
      expect(sqlite.prepare('SELECT MAX(version) version FROM schema_migration').get()).toEqual({
        version: 18,
      });
      expect(
        sqlite
          .prepare("SELECT name FROM sqlite_master WHERE name='migration_contract_metadata'")
          .get(),
      ).toBeUndefined();
    } finally {
      sqlite.close();
    }
  });
});
