import { resolveInvoiceIssuerAuthority } from './issuer-document-settings.ts';
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { isStrictIsoCalendarDate } from '@ja/billing-engine';
import { newId, type Principal } from '@ja/domain';
import { recordAuditEvent } from '../../core/audit.ts';
import { ConflictError, ValidationError } from '../../repository.ts';

export function historicalCoveragePreview(
  db: DatabaseSync,
  projectId: string,
  from: string,
  version: number,
) {
  const project = db.prepare('SELECT start_date, status FROM project WHERE id=?').get(projectId);
  if (
    !project ||
    project.status !== 'active' ||
    !version ||
    !isStrictIsoCalendarDate(from) ||
    (project.start_date && from < String(project.start_date))
  )
    throw new ValidationError(
      'Choose an active project and a valid date on or after the project start.',
    );
  const sources = db
    .prepare(
      `SELECT r.*, date(r.effective_from,'-1 day') AS previous_day FROM billing_rule r
    WHERE project_id=? AND stream_type IN ('labor','expense') AND enabled=1
      AND effective_from=(SELECT min(effective_from) FROM billing_rule
        WHERE project_id=r.project_id AND stream_type IN ('labor','expense') AND enabled=1)
    ORDER BY r.stream_type,r.id`,
    )
    .all(projectId);
  if (!sources.length || from > String(sources[0]!.previous_day))
    throw new ValidationError('Choose a date before the earliest invoice rule.');
  const to = String(sources[0]!.previous_day);
  const labor = sources.find((r) => r.stream_type === 'labor');
  const expense = sources.find((r) => r.stream_type === 'expense');
  if (
    !labor ||
    (labor.include_expenses === 1 ? sources.length !== 1 : !expense || sources.length !== 2)
  )
    throw new ConflictError(
      'Review the original hours and expense settings before extending coverage.',
    );
  const existing = db
    .prepare(
      `SELECT 1 FROM (
    SELECT coalesce(period_start,'0001-01-01') lo, coalesce(period_end,'9999-12-31') hi FROM invoice WHERE project_id=:project
    UNION ALL SELECT b.period_start,b.period_end FROM billing_period b JOIN billing_rule r ON r.id=b.billing_rule_id WHERE r.project_id=:project
    UNION ALL SELECT period_start,period_end FROM compensation_settlement WHERE project_id=:project
    UNION ALL SELECT period_start,period_end FROM compensation_settlement_revision_v2 WHERE project_id=:project
    UNION ALL SELECT effective_from,coalesce(effective_to,'9999-12-31') FROM billing_rule
      WHERE project_id=:project AND stream_type IN ('labor','expense')
    ) WHERE lo<=:end AND hi>=:start LIMIT 1`,
    )
    .get({ project: projectId, start: from, end: to });
  if (existing)
    throw new ConflictError(
      'Choose an empty interval. Earlier rules, invoices, settlements or billing periods overlap this date range.',
    );
  for (const r of sources) {
    const issuer = resolveInvoiceIssuerAuthority(
      db,
      projectId,
      String(r.legal_entity_id),
      String(r.currency),
      from,
      to,
    );
    if (!issuer)
      throw new ConflictError('Review the issuer assignment for the entire requested interval.');
    if (
      r.tax_profile_id &&
      !db
        .prepare(
          `SELECT 1 FROM tax_profile WHERE id=? AND status='active'
      AND effective_from<=? AND coalesce(effective_to,'9999-12-31')>=?`,
        )
        .get(r.tax_profile_id, from, to)
    )
      throw new ConflictError('Review the tax profile for the entire requested interval.');
    if (
      db
        .prepare(
          `SELECT 1 FROM accounting_period WHERE state='closed' AND (legal_entity_id IS NULL OR legal_entity_id=?)
      AND period_start<=? AND period_end>=?`,
        )
        .get(r.legal_entity_id!, to, from)
    )
      throw new ConflictError('Choose dates outside the closed accounting period.');
  }
  const token = createHash('sha256')
    .update(JSON.stringify([projectId, from, to, version, sources]))
    .digest('hex');
  return {
    projectId,
    from,
    to,
    version,
    token,
    streams: sources.map((r) => ({
      sourceId: String(r.id),
      sourceVersion: Number(r.version),
      stream: String(r.stream_type),
      cadence: String(r.cadence_type),
      currency: String(r.currency),
      terms: Number(r.payment_terms_days),
      includeExpenses: r.include_expenses === 1,
      cutoff: r.monthly_cutoff_day === null ? null : Number(r.monthly_cutoff_day),
    })),
  };
}

export function insertHistoricalRules(
  db: DatabaseSync,
  principal: Principal,
  preview: ReturnType<typeof historicalCoveragePreview>,
) {
  const copied = `project_id,stream_type,cadence_type,anchor_date,tax_profile_id,currency,grouping_mode,
    legal_entity_id,template_id,recipient_email,payment_terms_days,po_number_override,semi_monthly_rule,
    policy_version,billing_contact_id,fixed_amount_minor,included_minutes,monthly_cutoff_day,include_expenses,
    invoice_preview_defaults_json,past_due_notice`;
  const insert =
    db.prepare(`INSERT INTO billing_rule(id,effective_from,effective_to,version,enabled,
    auto_generate_draft,auto_issue,auto_send,created_at,updated_at,${copied})
    SELECT ?,?,?,1,1,0,0,0,?,?,${copied} FROM billing_rule WHERE id=?`);
  const stamp = new Date().toISOString();
  for (const source of preview.streams) {
    const id = newId();
    insert.run(id, preview.from, preview.to, stamp, stamp, source.sourceId);
    recordAuditEvent(db, principal, 'billing_rule.create', 'billing_rule', id, {
      projectId: preview.projectId,
      sourceRuleId: source.sourceId,
      sourceVersion: source.sourceVersion,
      effectiveFrom: preview.from,
      effectiveTo: preview.to,
      billingSetupVersion: preview.version,
      historicalCoverageFingerprint: preview.token,
    });
  }
  recordAuditEvent(db, principal, 'project.update', 'project', preview.projectId, {
    projectId: preview.projectId,
    field: 'historicalBillingCoverage',
    effectiveFrom: preview.from,
    effectiveTo: preview.to,
    billingSetupVersion: preview.version,
    historicalCoverageFingerprint: preview.token,
  });
}
