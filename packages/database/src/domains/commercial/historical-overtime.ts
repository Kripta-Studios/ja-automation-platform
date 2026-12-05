import { EXTERNALLY_INVOICED_TIME_SQL } from '../owner/owner-time-external-mark.ts';
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { isStrictIsoCalendarDate } from '@ja/billing-engine';
import { newId, type Principal } from '@ja/domain';
import { recordAuditEvent } from '../../core/audit.ts';
import { ConflictError, ValidationError } from '../../repository.ts';
import { weekStartOf } from './weekly-overtime.ts';

export type HistoricalOvertimeInput = {
  projectId: string; sourceProjectId: string; from: string; to: string;
};

function shift(date: string, days: number) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const fields = 'overtime_enabled,overtime_threshold_minutes,weekly_overtime_threshold_minutes,week_start_day,double_time_weekdays,double_time_multiplier_bps,client_overtime_method,client_overtime_multiplier_bps,client_overtime_rate_minor,worker_overtime_pay,worker_overtime_multiplier_bps';

export function historicalOvertimePreview(db: DatabaseSync, input: HistoricalOvertimeInput) {
  const { projectId, sourceProjectId, from, to } = input;
  if (!isStrictIsoCalendarDate(from) || !isStrictIsoCalendarDate(to) || from > to)
    throw new ValidationError('historicalDates');
  const projects = db.prepare(`SELECT p.start_date,p.status,p.timezone,p.currency,s.currency source_currency
    FROM project p JOIN project s ON s.id=? AND s.client_id=p.client_id WHERE p.id=? AND p.id<>s.id`).get(sourceProjectId, projectId);
  if (!projects || projects.status !== 'active' || (projects.start_date && from < String(projects.start_date)))
    throw new ValidationError('historicalProject');
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: String(projects.timezone) }).format(new Date());
  if (to > today) throw new ValidationError('historicalDates');
  const source = db.prepare(`SELECT id,version,${fields} FROM dated_project_commercial_policy
    WHERE project_id=? AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?)
    ORDER BY effective_from DESC,version DESC LIMIT 1`).get(sourceProjectId,from,from);
  if (!source || !(source.overtime_enabled || source.weekly_overtime_threshold_minutes || source.double_time_weekdays))
    throw new ValidationError('historicalSource');
  if (source.client_overtime_method === 'fixed_rate' && projects.currency !== projects.source_currency)
    throw new ValidationError('historicalCurrency');
  const originals = db.prepare(`SELECT id,version,effective_from,effective_to,week_start_day,travel_client_billable,
    customer_signoff_required,overhead_enabled FROM project_commercial_policy
    WHERE project_id=? AND historical_until IS NULL ORDER BY effective_from`).all(projectId);
  if (!originals.length) throw new ValidationError('historicalFirst');
  const starts = new Set([from]);
  for (const policy of originals) {
    for (const date of [String(policy.effective_from), policy.effective_to && shift(String(policy.effective_to),1)]) {
      if (typeof date === 'string' && date>from && date<=to) starts.add(date);
    }
  }
  const ranges = [...starts].sort();
  const segments = ranges.map((start,i) => {
    const end = i+1<ranges.length ? shift(ranges[i+1]!, -1) : to;
    const base = originals.filter((p)=>String(p.effective_from)<=start).at(-1);
    const active = base && (!base.effective_to || String(base.effective_to)>=start) ? base : undefined;
    const previous = db.prepare(`SELECT id, version, effective_from, historical_until FROM project_commercial_policy
      WHERE project_id=? AND historical_until IS NOT NULL AND effective_from<=? AND historical_until>=?
      ORDER BY version DESC`).all(projectId,end,start);
    if (previous.some((row)=>row.effective_from!==start || row.historical_until!==end))
      throw new ConflictError('historicalOverlap');
    return {start,end,version: Number(previous[0]?.version ?? base?.version ?? 0)+1,
      before:previous.length?String(previous[0]!.id):active ? String(active.id):null,
      travel: Number(active?.travel_client_billable ?? 1), signoff:Number(active?.customer_signoff_required ?? 0),
      overhead: active?.overhead_enabled==null?null:Number(active.overhead_enabled)};
  });
  // Changed regular minutes may change the next open entry in the same week.
  const possibleWeeks = new Set([Number(source.week_start_day),...originals.map(p=>Number(p.week_start_day))]);
  const last = [to,...[...possibleWeeks].map(day=>shift(weekStartOf(to,day),6))].sort().at(-1)!;
  const frozen = db.prepare(`SELECT 1 FROM (
    SELECT coalesce(period_start,'0001-01-01') lo,coalesce(period_end,'9999-12-31') hi FROM invoice WHERE project_id=:p
    UNION ALL SELECT period_start,period_end FROM billing_lock WHERE project_id=:p
    UNION ALL SELECT b.period_start,b.period_end FROM billing_period b JOIN billing_rule r ON r.id=b.billing_rule_id WHERE r.project_id=:p
    UNION ALL SELECT period_start,period_end FROM compensation_settlement WHERE project_id=:p
    UNION ALL SELECT period_start,period_end FROM compensation_settlement_revision_v2 WHERE project_id=:p
    UNION ALL SELECT work_date,work_date FROM time_entry t WHERE project_id=:p AND (${EXTERNALLY_INVOICED_TIME_SQL} OR invoice_id IS NOT NULL OR billing_lock_id IS NOT NULL OR billing_status='locked')
    UNION ALL SELECT period_start,period_end FROM period_report WHERE project_id=:p AND state='final'
    UNION ALL SELECT period_start,period_end FROM accounting_period WHERE state='closed' AND (legal_entity_id IS NULL OR
       legal_entity_id IN (SELECT r.legal_entity_id FROM billing_rule r WHERE r.project_id=:p UNION SELECT b.legacy_legal_entity_id FROM project_legal_entity_assignment a JOIN legal_entity_revision_bridge b ON b.canonical_revision_id=a.legal_entity_revision_id WHERE a.project_id=:p))
    ) WHERE lo<=:end AND hi>=:start LIMIT 1`).get({p:projectId,start:from,end:last});
  if (frozen) throw new ConflictError('historicalLocked');
  const token=createHash('sha256').update(JSON.stringify([input,source,segments,originals])).digest('hex');
  return {from,to,source,segments,token};
}

export function recordHistoricalOvertime(db: DatabaseSync, principal: Principal, input: HistoricalOvertimeInput,
    token: string, reason: string) {
  if (!reason.trim() || reason.trim().length>500) throw new ValidationError('historicalReason');
  const preview=historicalOvertimePreview(db,input);
  if (!token || token!==preview.token) throw new ConflictError('historicalChanged');
  const cols=fields.split(',');
  const insert=db.prepare(`INSERT INTO project_commercial_policy(id,project_id,effective_from,historical_until,version,created_by,created_at,
    travel_client_billable,customer_signoff_required,overhead_enabled,${fields})
    VALUES(?,?,?,?,?,?,?,?,?,?,${cols.map(()=>'?').join(',')})`);
  for (const seg of preview.segments) {
    const id=newId(); insert.run(id,input.projectId,seg.start,seg.end,seg.version,principal.userId,
      new Date().toISOString(),seg.travel,seg.signoff,seg.overhead,...cols.map(c=>preview.source[c] ?? null));
    recordAuditEvent(db,principal,'project_commercial_policy.create','project_commercial_policy',id,
      {projectId:input.projectId,from:seg.start,to:seg.end,sourceProjectId:input.sourceProjectId,
       sourcePolicyId:preview.source.id,beforePolicyId:seg.before,afterPolicyId:id,reason:reason.trim(),actorRole:principal.role});
  }
}
