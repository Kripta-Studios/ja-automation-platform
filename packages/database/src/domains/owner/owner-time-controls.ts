import type { DatabaseSync } from 'node:sqlite';
import { isStrictIsoCalendarDate } from '@ja/billing-engine';
import { PERIOD_REPORT_TEMPLATE_VERSION, newId, type Principal } from '@ja/domain';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';
import { assertLiveSession } from '../../core/authorization.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { V3Repository } from '../../v3-repository.ts';
import { validateEffectiveTimeEntry } from '../time/time-entry-repository.ts';
import { OwnerRecordManagement } from './owner-record-management.ts';

export {
  EXTERNALLY_INVOICED_TIME_SQL,
  autoRevertExternalInvoiceMark,
  isExternallyInvoiced,
} from './owner-time-external-mark.ts';

/**
 * Owner request 2026-12-04 (BBS Mexico): approved hours that were invoiced outside the
 * platform leave the billing queue without erasing the worker's time, and the Owner can
 * correct approved hours that are not on an invoice in one audited step.
 *
 * "Invoiced outside the system" sets billability_state='non_billable' (every billing query
 * excludes it); the append-only audit event keeps the reason and the external reference.
 * The worker's hours, pay and reports are unchanged.
 *
 * Every refusal carries a stable block code (OWNER_TIME_BLOCK_CODES) next to the unchanged
 * English message, so the portal can explain it in en/es/pt and link the blocking invoice.
 * Bulk changes (applyBatch) validate every entry first and write in one transaction: any
 * blocked, stale or failing entry leaves no row and no audit change.
 */

type TimeRow = {
  id: string;
  project_id: string;
  worker_id: string;
  work_date: string;
  category: string;
  minutes: number;
  activity_summary: string;
  start_time: string | null;
  end_time: string | null;
  break_minutes: number | null;
  approval_state: string;
  billability_state: string;
  invoice_id: string | null;
  billing_status: string;
  billing_lock_id: string | null;
  locked_at: string | null;
  finance_approved_by: string | null;
  finance_approved_at: string | null;
  version: number;
} & Record<string, string | number | null>;

export const OWNER_TIME_BLOCK_CODES = [
  'not_found',
  'stale',
  'not_approved',
  'locked',
  'on_invoice',
  'on_draft_invoice',
  'correction_open',
  'correction_history',
  'final_report',
  'settled_pay',
  'already_external',
  'already_non_billable',
  'not_external',
  'owner_only',
  'record_blocked',
] as const;
export type OwnerTimeBlockCode = (typeof OWNER_TIME_BLOCK_CODES)[number];
export type OwnerTimeInvoiceRef = Readonly<{ id: string; number: string; state: string }>;
export type OwnerTimeBlock = Readonly<{
  code: OwnerTimeBlockCode;
  message: string;
  invoice: OwnerTimeInvoiceRef | null;
}>;

/** A refusal of one entry; the message is the unchanged English sentence. */
export class OwnerTimeBlockedError extends ConflictError {
  readonly block: OwnerTimeBlock;
  constructor(block: OwnerTimeBlock) {
    super(block.message);
    this.block = block;
  }
}

export type OwnerTimeBatchOperation = 'mark_external' | 'revert_external' | 'delete' | 'reopen';
export type OwnerTimeBatchBlockedItem = Readonly<{
  id: string;
  code: OwnerTimeBlockCode;
  message: string;
  invoice: OwnerTimeInvoiceRef | null;
  workDate: string | null;
  workerName: string | null;
  minutes: number | null;
}>;

/** Thrown before any write when one or more entries of a batch cannot be changed. */
export class OwnerTimeBatchBlockedError extends ConflictError {
  readonly blocked: ReadonlyArray<OwnerTimeBatchBlockedItem>;
  constructor(blocked: ReadonlyArray<OwnerTimeBatchBlockedItem>) {
    super('Some of these hours cannot be changed. Nothing was changed.');
    this.blocked = blocked;
  }
}

export type ExternalInvoiceMark = Readonly<{
  reason: string;
  reference: string | null;
  markedAt: string;
  markedByName: string | null;
}>;

export type OwnerTimeControlStatus = Readonly<{
  externalInvoice: ExternalInvoiceMark | null;
  canMarkExternal: boolean;
  markExternalBlock: string | null;
  canRevertExternal: boolean;
  canOwnerEdit: boolean;
  ownerEditBlock: string | null;
  canOwnerManage: boolean;
  ownerManageBlock: string | null;
  version: number;
  minutes: number;
  markExternalCode: OwnerTimeBlockCode | null;
  revertExternalCode: OwnerTimeBlockCode | null;
  ownerEditCode: OwnerTimeBlockCode | null;
  ownerManageCode: OwnerTimeBlockCode | null;
  blockingInvoice: OwnerTimeInvoiceRef | null;
}>;

export type OwnerTimeListStatus = Readonly<{
  id: string;
  version: number;
  minutes: number;
  workDate: string;
  workerId: string;
  projectId: string;
  billabilityState: string;
  external: Readonly<{ reference: string | null }> | null;
  ops: Readonly<Record<OwnerTimeBatchOperation, OwnerTimeBlock | null>>;
}>;

export type OwnerTimeBillingFact = Readonly<{
  held: boolean;
  replaced: boolean;
  external: Readonly<{ reference: string | null }> | null;
}>;

export type OwnerTimeEditInput = Readonly<{
  timeEntryId: string;
  version: number;
  reason: string;
  workDate: string;
  category: string;
  minutes: number;
  startTime: string | null;
  endTime: string | null;
  breakMinutes: number | null;
  summary: string;
}>;

type BatchExtra = { batch: { batchId: string; index: number; size: number } };

type MarkEvent = {
  action: string;
  reason: string | null;
  metadata: Record<string, unknown>;
  occurredAt: string;
  actorName: string | null;
};

/** Everything the block rules read besides the row, loaded with grouped queries. */
type EntryFacts = {
  sourceInvoice: OwnerTimeInvoiceRef | null;
  rowInvoice: OwnerTimeInvoiceRef | null;
  openCorrection: boolean;
  replaced: boolean;
  finalReport: boolean;
  settled: boolean;
  lastEvent: MarkEvent | null;
};

const MESSAGES = {
  notFound: 'Time entry not found',
  stale: 'These hours changed. Reload before continuing.',
  notApproved: 'Only approved hours can be changed here.',
  onInvoice: 'These hours are on an invoice. Void the invoice first.',
  lockedDraft: 'These hours are locked in a billing draft. Discard or finish the draft first.',
  correctionOpen: 'A correction of these hours is open. Finish or withdraw it first.',
  finalReport: 'These hours are in a final period report. Manage the report first.',
  settledPay: 'These hours are in a worker pay settlement. Adjust the settlement first.',
  alreadyExternal: 'These hours are already marked as invoiced outside the system.',
  alreadyNonBillable: 'These hours are already non-billable.',
  notExternal: 'These hours are not marked as invoiced outside the system.',
  ownerOnly: 'Owner administration required',
} as const;

const LIVE_INVOICE_EXCLUDED = new Set(['void', 'cancelled', 'superseded']);
const BATCH_OPERATIONS: ReadonlyArray<OwnerTimeBatchOperation> = [
  'mark_external',
  'revert_external',
  'delete',
  'reopen',
];
const CHUNK = 400;
const STATUS_MANY_LIMIT = 200;

const TIME_CATEGORIES = ['regular', 'overtime', 'travel', 'standby'];
const fail = (message: string): never => {
  throw new ValidationError(message);
};

function cleanReason(value: string): string {
  const reason = String(value ?? '').trim();
  if (reason.length < 3 || reason.length > 2000)
    throw new ValidationError('A reason between 3 and 2000 characters is required');
  return reason;
}

function block(
  code: OwnerTimeBlockCode,
  message: string,
  invoice: OwnerTimeInvoiceRef | null = null,
): OwnerTimeBlock {
  return { code, message, invoice };
}

function invoiceCode(invoice: OwnerTimeInvoiceRef): OwnerTimeBlockCode {
  return invoice.state === 'draft' ? 'on_draft_invoice' : 'on_invoice';
}

function chunks<T>(values: ReadonlyArray<T>): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < values.length; index += CHUNK)
    out.push(values.slice(index, index + CHUNK));
  return out;
}

const marks = (count: number) => Array.from({ length: count }, () => '?').join(',');

function parseMetadata(value: string | null): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value ?? '{}') as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

const staleError = () => new OwnerTimeBlockedError(block('stale', MESSAGES.stale));

/**
 * OwnerRecordManagement.managementBlock sentences mapped to block codes, in one place.
 * Unknown sentences stay blocked as record_blocked.
 */
function manageCode(
  message: string,
  invoice: OwnerTimeInvoiceRef | null,
): { code: OwnerTimeBlockCode; invoice: OwnerTimeInvoiceRef | null } {
  if (message.startsWith('This record is linked to billing'))
    return invoice ? { code: invoiceCode(invoice), invoice } : { code: 'locked', invoice: null };
  if (message.startsWith('This record is an invoice source'))
    return { code: invoice ? invoiceCode(invoice) : 'on_invoice', invoice };
  if (message.startsWith('This record belongs to a correction history'))
    return { code: 'correction_history', invoice: null };
  if (message.startsWith('This record is included in a period report'))
    return { code: 'final_report', invoice: null };
  if (message.startsWith('This time is included in a settlement'))
    return { code: 'settled_pay', invoice: null };
  return { code: 'record_blocked', invoice: null };
}

export class OwnerTimeControls {
  private readonly sqlite: DatabaseSync;
  private readonly records: OwnerRecordManagement;
  constructor(sqlite: DatabaseSync) {
    this.sqlite = sqlite;
    this.records = new OwnerRecordManagement(sqlite);
  }

  private assertOwnerOrFinance(principal: Principal): void {
    const user = this.sqlite
      .prepare('SELECT role,status FROM user WHERE id=?')
      .get(principal.userId) as { role: string; status: string } | undefined;
    if (
      !['owner_admin', 'finance_admin'].includes(principal.role) ||
      user?.role !== principal.role ||
      user.status !== 'active'
    )
      throw new AccessDeniedError('Owner or Finance role required');
    assertLiveSession(this.sqlite, principal, AccessDeniedError);
  }

  private row(id: string): TimeRow {
    const row = this.sqlite.prepare('SELECT * FROM time_entry WHERE id=?').get(id) as
      | TimeRow
      | undefined;
    if (!row) throw new ValidationError(MESSAGES.notFound);
    return row;
  }

  private rows(ids: ReadonlyArray<string>): Map<string, TimeRow & { worker_name: string | null }> {
    const out = new Map<string, TimeRow & { worker_name: string | null }>();
    for (const chunk of chunks(ids)) {
      const found = this.sqlite
        .prepare(
          `SELECT t.*,u.name worker_name FROM time_entry t LEFT JOIN user u ON u.id=t.worker_id
            WHERE t.id IN (${marks(chunk.length)})`,
        )
        .all(...chunk) as Array<TimeRow & { worker_name: string | null }>;
      for (const row of found) out.set(row.id, row);
    }
    return out;
  }

  /** Latest mark/undo event per entry ('occurred_at DESC, rowid DESC', as one grouped query). */
  private lastEvents(ids: ReadonlyArray<string>): Map<string, MarkEvent> {
    const out = new Map<string, MarkEvent>();
    for (const chunk of chunks(ids)) {
      const found = this.sqlite
        .prepare(
          `SELECT entity_id,action,reason,metadata_json,occurred_at,actor_name FROM (
             SELECT e.entity_id,e.action,e.reason,e.metadata_json,e.occurred_at,u.name actor_name,
                    ROW_NUMBER() OVER (PARTITION BY e.entity_id ORDER BY e.occurred_at DESC, e.rowid DESC) position
               FROM audit_event e LEFT JOIN user u ON u.id=e.actor_id
              WHERE e.entity_type='time_entry' AND e.entity_id IN (${marks(chunk.length)})
                AND e.action IN ('time.external_invoice_mark','time.external_invoice_revert')
           ) WHERE position=1`,
        )
        .all(...chunk) as Array<{
        entity_id: string;
        action: string;
        reason: string | null;
        metadata_json: string | null;
        occurred_at: string;
        actor_name: string | null;
      }>;
      for (const event of found)
        out.set(event.entity_id, {
          action: event.action,
          reason: event.reason,
          metadata: parseMetadata(event.metadata_json),
          occurredAt: event.occurred_at,
          actorName: event.actor_name,
        });
    }
    return out;
  }

  /** The invoice holding each entry as an invoice source (at most one: UNIQUE source). */
  private sourceInvoices(ids: ReadonlyArray<string>): Map<string, OwnerTimeInvoiceRef> {
    const out = new Map<string, OwnerTimeInvoiceRef>();
    for (const chunk of chunks(ids)) {
      const found = this.sqlite
        .prepare(
          `SELECT source.source_id,invoice.id,invoice.invoice_number,invoice.state
             FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
            WHERE source.source_type='time' AND source.source_id IN (${marks(chunk.length)})`,
        )
        .all(...chunk) as Array<{
        source_id: string;
        id: string;
        invoice_number: string | null;
        state: string;
      }>;
      for (const item of found) {
        const current = out.get(item.source_id);
        // Prefer a live holder if the schema ever allows more than one link.
        if (current && !LIVE_INVOICE_EXCLUDED.has(current.state)) continue;
        out.set(item.source_id, {
          id: item.id,
          number: item.invoice_number ?? '',
          state: item.state,
        });
      }
    }
    return out;
  }

  private invoicesById(ids: ReadonlyArray<string>): Map<string, OwnerTimeInvoiceRef> {
    const out = new Map<string, OwnerTimeInvoiceRef>();
    for (const chunk of chunks([...new Set(ids)])) {
      const found = this.sqlite
        .prepare(`SELECT id,invoice_number,state FROM invoice WHERE id IN (${marks(chunk.length)})`)
        .all(...chunk) as Array<{ id: string; invoice_number: string | null; state: string }>;
      for (const item of found)
        out.set(item.id, { id: item.id, number: item.invoice_number ?? '', state: item.state });
    }
    return out;
  }

  /** Corrections of each entry: open (not rejected/void) and replacing (approved/locked). */
  private corrections(ids: ReadonlyArray<string>): {
    open: Set<string>;
    replaced: Set<string>;
  } {
    const open = new Set<string>();
    const replaced = new Set<string>();
    for (const chunk of chunks(ids)) {
      const found = this.sqlite
        .prepare(
          `SELECT link.original_id,correction.approval_state FROM record_correction_link link
             JOIN time_entry correction ON correction.id=link.correction_id
            WHERE link.record_type='time_entry' AND link.original_id IN (${marks(chunk.length)})`,
        )
        .all(...chunk) as Array<{ original_id: string; approval_state: string }>;
      for (const item of found) {
        if (!['rejected', 'void'].includes(item.approval_state)) open.add(item.original_id);
        if (['approved', 'locked'].includes(item.approval_state)) replaced.add(item.original_id);
      }
    }
    return { open, replaced };
  }

  private idSet(sql: (placeholders: string) => string, ids: ReadonlyArray<string>): Set<string> {
    const out = new Set<string>();
    for (const chunk of chunks(ids))
      for (const item of this.sqlite.prepare(sql(marks(chunk.length))).all(...chunk) as Array<{
        id: string;
      }>)
        out.add(item.id);
    return out;
  }

  private facts(rows: ReadonlyArray<TimeRow>): Map<string, EntryFacts> {
    const ids = rows.map((row) => row.id);
    const sources = this.sourceInvoices(ids);
    const rowInvoices = this.invoicesById(
      rows.map((row) => row.invoice_id).filter((id): id is string => Boolean(id)),
    );
    const corrections = this.corrections(ids);
    const finalReports = this.idSet(
      (placeholders) =>
        `SELECT DISTINCT rs.source_id id FROM report_source rs JOIN period_report pr ON pr.id=rs.report_id
          WHERE rs.source_type='time_entry' AND rs.source_id IN (${placeholders}) AND pr.state='final'`,
      ids,
    );
    const settled = this.idSet(
      (placeholders) =>
        `SELECT DISTINCT t.id FROM time_entry t JOIN compensation_settlement cs
            ON cs.worker_id=t.worker_id AND cs.project_id=t.project_id
           AND cs.period_start<=t.work_date AND cs.period_end>=t.work_date
           AND cs.state IN ('settled','paid')
          WHERE t.id IN (${placeholders})`,
      ids,
    );
    const events = this.lastEvents(ids);
    const out = new Map<string, EntryFacts>();
    for (const row of rows)
      out.set(row.id, {
        sourceInvoice: sources.get(row.id) ?? null,
        rowInvoice: row.invoice_id ? (rowInvoices.get(row.invoice_id) ?? null) : null,
        openCorrection: corrections.open.has(row.id),
        replaced: corrections.replaced.has(row.id),
        finalReport: finalReports.has(row.id),
        settled: settled.has(row.id),
        lastEvent: events.get(row.id) ?? null,
      });
    return out;
  }

  private factsOf(row: TimeRow): EntryFacts {
    return this.facts([row]).get(row.id)!;
  }

  /** The latest mark/undo decides; a mark counts only while the entry is still non-billable. */
  private externalMark(row: TimeRow, facts: EntryFacts): ExternalInvoiceMark | null {
    const event = facts.lastEvent;
    if (!event || event.action !== 'time.external_invoice_mark') return null;
    if (
      row.billability_state !== 'non_billable' ||
      !['approved', 'locked'].includes(row.approval_state)
    )
      return null;
    const reference =
      typeof event.metadata.reference === 'string' && event.metadata.reference
        ? event.metadata.reference
        : null;
    return {
      reason: event.reason ?? '',
      reference,
      markedAt: event.occurredAt,
      markedByName: event.actorName,
    };
  }

  private liveSourceInvoice(facts: EntryFacts): OwnerTimeInvoiceRef | null {
    return facts.sourceInvoice && !LIVE_INVOICE_EXCLUDED.has(facts.sourceInvoice.state)
      ? facts.sourceInvoice
      : null;
  }

  /** Billing links that keep approved time out of reach of these actions. */
  private billingBlockInfo(row: TimeRow, facts: EntryFacts): OwnerTimeBlock | null {
    if (row.approval_state !== 'approved') return block('not_approved', MESSAGES.notApproved);
    if (row.invoice_id) {
      const invoice = facts.rowInvoice ?? this.liveSourceInvoice(facts);
      return block(invoice ? invoiceCode(invoice) : 'on_invoice', MESSAGES.onInvoice, invoice);
    }
    if (row.billing_lock_id || row.billing_status !== 'unlocked' || row.locked_at) {
      const invoice = this.liveSourceInvoice(facts);
      return invoice && invoice.state === 'draft'
        ? block('on_draft_invoice', MESSAGES.lockedDraft, invoice)
        : block('locked', MESSAGES.lockedDraft, invoice);
    }
    const live = this.liveSourceInvoice(facts);
    if (live) return block(invoiceCode(live), MESSAGES.onInvoice, live);
    if (facts.openCorrection) return block('correction_open', MESSAGES.correctionOpen);
    return null;
  }

  private ownerEditBlockInfo(row: TimeRow, facts: EntryFacts): OwnerTimeBlock | null {
    const billing = this.billingBlockInfo(row, facts);
    if (billing) return billing;
    if (facts.finalReport) return block('final_report', MESSAGES.finalReport);
    if (facts.settled) return block('settled_pay', MESSAGES.settledPay);
    return null;
  }

  /** Hours moved to another day must not land in a closed report or a settled pay period. */
  private newDateBlockInfo(row: TimeRow, workDate: string): OwnerTimeBlock | null {
    if (
      this.sqlite
        .prepare(
          `SELECT 1 FROM period_report WHERE project_id=? AND state='final'
            AND period_start<=? AND period_end>=? LIMIT 1`,
        )
        .get(row.project_id, workDate, workDate)
    )
      return block('final_report', MESSAGES.finalReport);
    if (
      this.sqlite
        .prepare(
          `SELECT 1 FROM compensation_settlement WHERE worker_id=? AND project_id=?
            AND period_start<=? AND period_end>=? AND state IN ('settled','paid') LIMIT 1`,
        )
        .get(row.worker_id, row.project_id, workDate, workDate)
    )
      return block('settled_pay', MESSAGES.settledPay);
    return null;
  }

  private markBlockInfo(
    row: TimeRow,
    facts: EntryFacts,
    external: ExternalInvoiceMark | null,
  ): OwnerTimeBlock | null {
    const billing = this.billingBlockInfo(row, facts);
    if (billing) return billing;
    if (row.billability_state === 'non_billable')
      return external
        ? block('already_external', MESSAGES.alreadyExternal)
        : block('already_non_billable', MESSAGES.alreadyNonBillable);
    return null;
  }

  private revertBlockInfo(
    row: TimeRow,
    facts: EntryFacts,
    external: ExternalInvoiceMark | null,
  ): OwnerTimeBlock | null {
    if (!external) return block('not_external', MESSAGES.notExternal);
    return this.billingBlockInfo(row, facts);
  }

  /**
   * Why the Owner cannot delete or reopen these hours (record management blocks). Hours marked
   * as invoiced outside can be deleted or reopened; a reopen ends the mark
   * (autoRevertExternalInvoiceMark in OwnerRecordManagement.mutate).
   */
  private manageBlockInfo(row: TimeRow, facts: EntryFacts): OwnerTimeBlock | null {
    const message = this.records.managementBlock('time_entry', row);
    if (!message) return null;
    const mapped = manageCode(message, facts.rowInvoice ?? facts.sourceInvoice);
    return block(mapped.code, message, mapped.invoice);
  }

  /** Eligibility of one batch operation; shared by statusMany and applyBatch. */
  private operationBlock(
    operation: OwnerTimeBatchOperation,
    row: TimeRow,
    facts: EntryFacts,
    isOwner: boolean,
  ): OwnerTimeBlock | null {
    const external = this.externalMark(row, facts);
    if (operation === 'mark_external') return this.markBlockInfo(row, facts, external);
    if (operation === 'revert_external') return this.revertBlockInfo(row, facts, external);
    if (!isOwner) return block('owner_only', MESSAGES.ownerOnly);
    if (row.approval_state !== 'approved') return block('not_approved', MESSAGES.notApproved);
    return this.manageBlockInfo(row, facts);
  }

  status(principal: Principal, timeEntryId: string): OwnerTimeControlStatus {
    this.assertOwnerOrFinance(principal);
    const row = this.row(timeEntryId);
    const facts = this.factsOf(row);
    const externalInvoice = this.externalMark(row, facts);
    const billing = this.billingBlockInfo(row, facts);
    const mark = this.markBlockInfo(row, facts, externalInvoice);
    const revert = this.revertBlockInfo(row, facts, externalInvoice);
    const isOwner = principal.role === 'owner_admin';
    const ownerOnly = block('owner_only', MESSAGES.ownerOnly);
    const edit = isOwner ? this.ownerEditBlockInfo(row, facts) : ownerOnly;
    const manage = isOwner ? this.manageBlockInfo(row, facts) : ownerOnly;
    return {
      externalInvoice,
      canMarkExternal: mark === null,
      markExternalBlock: mark?.message ?? null,
      canRevertExternal: Boolean(externalInvoice) && billing === null,
      canOwnerEdit: isOwner && edit === null,
      ownerEditBlock: edit?.message ?? null,
      canOwnerManage: isOwner && manage === null && row.approval_state !== 'void',
      ownerManageBlock: manage?.message ?? null,
      version: row.version,
      minutes: row.minutes,
      markExternalCode: mark?.code ?? null,
      revertExternalCode: revert?.code ?? null,
      ownerEditCode: edit?.code ?? null,
      ownerManageCode: manage?.code ?? null,
      blockingInvoice:
        billing?.invoice ?? mark?.invoice ?? edit?.invoice ?? manage?.invoice ?? null,
    };
  }

  /** Per-operation eligibility of up to 200 list rows for this principal. */
  statusMany(principal: Principal, ids: ReadonlyArray<string>): Map<string, OwnerTimeListStatus> {
    this.assertOwnerOrFinance(principal);
    const unique = [...new Set(ids.map(String))];
    if (unique.length > STATUS_MANY_LIMIT)
      throw new ValidationError('Choose up to 200 time entries');
    const out = new Map<string, OwnerTimeListStatus>();
    if (!unique.length) return out;
    const rows = this.rows(unique);
    const facts = this.facts([...rows.values()]);
    const isOwner = principal.role === 'owner_admin';
    for (const id of unique) {
      const row = rows.get(id);
      if (!row) continue;
      const entryFacts = facts.get(id)!;
      const external = this.externalMark(row, entryFacts);
      const ops = Object.fromEntries(
        BATCH_OPERATIONS.map((operation) => [
          operation,
          this.operationBlock(operation, row, entryFacts, isOwner),
        ]),
      ) as Record<OwnerTimeBatchOperation, OwnerTimeBlock | null>;
      out.set(id, {
        id,
        version: row.version,
        minutes: row.minutes,
        workDate: row.work_date,
        workerId: row.worker_id,
        projectId: row.project_id,
        billabilityState: row.billability_state,
        external: external ? { reference: external.reference } : null,
        ops,
      });
    }
    return out;
  }

  /** Billing facts for filtering and badges; any number of ids, chunked grouped queries. */
  billingFacts(
    principal: Principal,
    ids: ReadonlyArray<string>,
  ): Map<string, OwnerTimeBillingFact> {
    this.assertOwnerOrFinance(principal);
    const unique = [...new Set(ids.map(String))];
    const out = new Map<string, OwnerTimeBillingFact>();
    if (!unique.length) return out;
    const billability = new Map<string, string>();
    for (const chunk of chunks(unique))
      for (const row of this.sqlite
        .prepare(`SELECT id,billability_state FROM time_entry WHERE id IN (${marks(chunk.length)})`)
        .all(...chunk) as Array<{ id: string; billability_state: string }>)
        billability.set(row.id, row.billability_state);
    const present = unique.filter((id) => billability.has(id));
    const held = this.idSet(
      (placeholders) =>
        `SELECT DISTINCT source.source_id id FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
          WHERE source.source_type='time' AND source.source_id IN (${placeholders})
            AND invoice.state NOT IN ('void','cancelled','superseded')`,
      present,
    );
    const { replaced } = this.corrections(present);
    const events = this.lastEvents(present);
    for (const id of present) {
      const event = events.get(id);
      const external =
        event?.action === 'time.external_invoice_mark' && billability.get(id) === 'non_billable'
          ? {
              reference:
                typeof event.metadata.reference === 'string' && event.metadata.reference
                  ? event.metadata.reference
                  : null,
            }
          : null;
      out.set(id, { held: held.has(id), replaced: replaced.has(id), external });
    }
    return out;
  }

  private batchAudit(principal: Principal, extra?: BatchExtra): Record<string, unknown> {
    if (!extra?.batch) return {};
    return {
      batch: {
        batchId: extra.batch.batchId,
        index: extra.batch.index,
        size: extra.batch.size,
      },
      correlationId: principal.correlationId ?? extra.batch.batchId,
    };
  }

  markInvoicedExternally(
    principal: Principal,
    input: { timeEntryId: string; version: number; reason: string; reference?: string | null },
    extra?: BatchExtra,
  ): { id: string; version: number } {
    return runImmediateTransaction(this.sqlite, 'owner-time-controls', () => {
      this.assertOwnerOrFinance(principal);
      const reason = cleanReason(input.reason);
      const reference = String(input.reference ?? '').trim();
      if (reference.length > 200)
        throw new ValidationError('The external invoice reference can have up to 200 characters');
      const row = this.row(input.timeEntryId);
      if (row.version !== input.version) throw staleError();
      const facts = this.factsOf(row);
      const blocked = this.markBlockInfo(row, facts, this.externalMark(row, facts));
      if (blocked) throw new OwnerTimeBlockedError(blocked);
      const timestamp = new Date().toISOString();
      const changed = this.sqlite
        .prepare(
          `UPDATE time_entry SET billability_state='non_billable',
              finance_approved_by=COALESCE(finance_approved_by,?),
              finance_approved_at=COALESCE(finance_approved_at,?),
              billable_minutes=NULL,client_rate_minor=NULL,
              updated_at=?,version=version+1
            WHERE id=? AND version=? AND approval_state='approved' AND invoice_id IS NULL
              AND billing_status='unlocked' AND billing_lock_id IS NULL AND locked_at IS NULL`,
        )
        .run(principal.userId, timestamp, timestamp, row.id, row.version);
      if (changed.changes !== 1) throw staleError();
      recordAuditEvent(this.sqlite, principal, 'time.external_invoice_mark', 'time_entry', row.id, {
        projectId: row.project_id,
        workerId: row.worker_id,
        workDate: row.work_date,
        minutes: row.minutes,
        reason,
        reference: reference || null,
        actorRole: principal.role,
        // The undo restores these: the billability and whether this mark closed Finance review.
        setFinanceApprovedBy: row.finance_approved_by === null,
        setFinanceApprovedAt: row.finance_approved_at === null,
        before: {
          billabilityState: row.billability_state,
          financeApprovedBy: row.finance_approved_by,
          financeApprovedAt: row.finance_approved_at,
          version: row.version,
        },
        after: { billabilityState: 'non_billable', version: row.version + 1 },
        ...this.batchAudit(principal, extra),
      });
      return { id: row.id, version: row.version + 1 };
    });
  }

  revertInvoicedExternally(
    principal: Principal,
    input: { timeEntryId: string; version: number; reason: string },
    extra?: BatchExtra,
  ): { id: string; version: number } {
    return runImmediateTransaction(this.sqlite, 'owner-time-controls', () => {
      this.assertOwnerOrFinance(principal);
      const reason = cleanReason(input.reason);
      const row = this.row(input.timeEntryId);
      if (row.version !== input.version) throw staleError();
      const facts = this.factsOf(row);
      const blocked = this.revertBlockInfo(row, facts, this.externalMark(row, facts));
      if (blocked) throw new OwnerTimeBlockedError(blocked);
      const restore = this.markRestore(row.id);
      const timestamp = new Date().toISOString();
      const changed = this.sqlite
        .prepare(
          `UPDATE time_entry SET billability_state=?,
              finance_approved_by=CASE WHEN ? THEN NULL ELSE finance_approved_by END,
              finance_approved_at=CASE WHEN ? THEN NULL ELSE finance_approved_at END,
              updated_at=?,version=version+1
            WHERE id=? AND version=? AND billability_state='non_billable' AND invoice_id IS NULL
              AND billing_status='unlocked' AND billing_lock_id IS NULL AND locked_at IS NULL`,
        )
        .run(
          restore.billabilityState,
          restore.clearFinanceApprovedBy ? 1 : 0,
          restore.clearFinanceApprovedAt ? 1 : 0,
          timestamp,
          row.id,
          row.version,
        );
      if (changed.changes !== 1) throw staleError();
      recordAuditEvent(
        this.sqlite,
        principal,
        'time.external_invoice_revert',
        'time_entry',
        row.id,
        {
          projectId: row.project_id,
          workerId: row.worker_id,
          workDate: row.work_date,
          minutes: row.minutes,
          reason,
          actorRole: principal.role,
          before: {
            billabilityState: 'non_billable',
            financeApprovedBy: row.finance_approved_by,
            financeApprovedAt: row.finance_approved_at,
            version: row.version,
          },
          after: {
            billabilityState: restore.billabilityState,
            financeApprovedBy: restore.clearFinanceApprovedBy ? null : row.finance_approved_by,
            financeApprovedAt: restore.clearFinanceApprovedAt ? null : row.finance_approved_at,
            version: row.version + 1,
          },
          ...this.batchAudit(principal, extra),
        },
      );
      return { id: row.id, version: row.version + 1 };
    });
  }

  /**
   * What the undo restores, from the latest mark's audit event: the billability before the
   * mark (pending or billable) and whether the mark itself closed the Finance review. Marks
   * recorded before these fields existed fall back to billable with Finance review kept.
   */
  private markRestore(timeEntryId: string): {
    billabilityState: 'pending' | 'billable';
    clearFinanceApprovedBy: boolean;
    clearFinanceApprovedAt: boolean;
  } {
    const event = this.sqlite
      .prepare(
        `SELECT metadata_json FROM audit_event
          WHERE entity_type='time_entry' AND entity_id=? AND action='time.external_invoice_mark'
          ORDER BY occurred_at DESC, rowid DESC LIMIT 1`,
      )
      .get(timeEntryId) as { metadata_json: string | null } | undefined;
    let metadata: {
      before?: { billabilityState?: unknown };
      setFinanceApprovedBy?: unknown;
      setFinanceApprovedAt?: unknown;
    } = {};
    try {
      const parsed = JSON.parse(event?.metadata_json ?? '{}') as unknown;
      if (parsed && typeof parsed === 'object') metadata = parsed as typeof metadata;
    } catch {
      metadata = {};
    }
    return {
      billabilityState: metadata.before?.billabilityState === 'pending' ? 'pending' : 'billable',
      clearFinanceApprovedBy: metadata.setFinanceApprovedBy === true,
      clearFinanceApprovedAt: metadata.setFinanceApprovedAt === true,
    };
  }

  /**
   * Owner delete/reopen of hours, through OwnerRecordManagement (same blocks, approval event
   * and owner.record.* audit). Hours marked as invoiced outside must be unmarked first.
   */
  manageApprovedTime(
    principal: Principal,
    input: { timeEntryId: string; version: number; operation: 'delete' | 'reopen'; reason: string },
    extra?: BatchExtra,
  ): ReturnType<OwnerRecordManagement['mutate']> {
    return runImmediateTransaction(this.sqlite, 'owner-time-controls', () => {
      this.records.assertOwner(principal);
      if (!['delete', 'reopen'].includes(input.operation))
        throw new ValidationError('Invalid management operation');
      const reason = cleanReason(input.reason);
      const row = this.row(input.timeEntryId);
      if (row.version !== input.version) throw staleError();
      const facts = this.factsOf(row);
      const blocked = this.manageBlockInfo(row, facts);
      if (blocked) throw new OwnerTimeBlockedError(blocked);
      const audit = this.batchAudit(principal, extra);
      return this.records.mutate(
        principal,
        {
          recordType: 'time_entry',
          id: row.id,
          version: input.version,
          operation: input.operation,
          reason,
        },
        Object.keys(audit).length ? { audit } : undefined,
      );
    });
  }

  /**
   * One change for many entries. Validates every entry before writing and throws
   * OwnerTimeBatchBlockedError listing all blocked entries; otherwise applies the single-entry
   * operation to each (one registered audit event per entry with batch metadata) inside one
   * transaction, so any failure rolls back every entry.
   */
  applyBatch(
    principal: Principal,
    input: {
      operation: OwnerTimeBatchOperation;
      reason: string;
      reference?: string | null;
      items: ReadonlyArray<{ id: string; version: number }>;
    },
  ): {
    batchId: string;
    operation: OwnerTimeBatchOperation;
    applied: Array<{ id: string; version: number | null }>;
    count: number;
    minutes: number;
  } {
    const operation = input?.operation;
    if (!BATCH_OPERATIONS.includes(operation)) throw new ValidationError('Invalid batch operation');
    const items = Array.isArray(input.items) ? input.items : [];
    const limit = operation === 'delete' || operation === 'reopen' ? 50 : 200;
    if (items.length < 1 || items.length > limit)
      throw new ValidationError(`Choose between 1 and ${limit} time entries`);
    const seen = new Set<string>();
    for (const item of items) {
      if (
        !item ||
        typeof item.id !== 'string' ||
        !item.id ||
        item.id.length > 200 ||
        !Number.isSafeInteger(item.version) ||
        item.version < 1
      )
        throw new ValidationError('Invalid time entry in the selection');
      if (seen.has(item.id)) throw new ValidationError('Each time entry can be chosen only once');
      seen.add(item.id);
    }
    const reason = cleanReason(input.reason);
    if (operation !== 'mark_external' && input.reference !== undefined && input.reference !== null)
      throw new ValidationError('An external invoice reference is only used for invoiced outside');
    const reference =
      operation === 'mark_external' ? String(input.reference ?? '').trim() || null : null;
    if (reference && reference.length > 200)
      throw new ValidationError('The external invoice reference can have up to 200 characters');

    return runImmediateTransaction(this.sqlite, 'owner-time-batch', () => {
      this.assertOwnerOrFinance(principal);
      if (operation === 'delete' || operation === 'reopen') this.records.assertOwner(principal);
      const isOwner = principal.role === 'owner_admin';
      const rows = this.rows(items.map((item) => item.id));
      const facts = this.facts([...rows.values()]);
      const blocked: OwnerTimeBatchBlockedItem[] = [];
      for (const item of items) {
        const row = rows.get(item.id);
        const found = !row
          ? block('not_found', MESSAGES.notFound)
          : row.version !== item.version
            ? block('stale', MESSAGES.stale)
            : this.operationBlock(operation, row, facts.get(row.id)!, isOwner);
        if (found)
          blocked.push({
            id: item.id,
            code: found.code,
            message: found.message,
            invoice: found.invoice,
            workDate: row?.work_date ?? null,
            workerName: row?.worker_name ?? null,
            minutes: row?.minutes ?? null,
          });
      }
      if (blocked.length) throw new OwnerTimeBatchBlockedError(blocked);

      const batchId = newId();
      const size = items.length;
      const applied: Array<{ id: string; version: number | null }> = [];
      let minutes = 0;
      items.forEach((item, index) => {
        const extra: BatchExtra = { batch: { batchId, index, size } };
        if (operation === 'mark_external')
          applied.push(
            this.markInvoicedExternally(
              principal,
              { timeEntryId: item.id, version: item.version, reason, reference },
              extra,
            ),
          );
        else if (operation === 'revert_external')
          applied.push(
            this.revertInvoicedExternally(
              principal,
              { timeEntryId: item.id, version: item.version, reason },
              extra,
            ),
          );
        else {
          this.manageApprovedTime(
            principal,
            { timeEntryId: item.id, version: item.version, operation, reason },
            extra,
          );
          applied.push({
            id: item.id,
            version: operation === 'delete' ? null : item.version + 1,
          });
        }
        minutes += Number(rows.get(item.id)!.minutes);
      });
      return { batchId, operation, applied, count: applied.length, minutes };
    });
  }

  /** Owner edits approved, not-invoiced hours in place; approval and billability stay. */
  editApprovedTime(principal: Principal, input: OwnerTimeEditInput) {
    return runImmediateTransaction(this.sqlite, 'owner-time-controls', () => {
      this.records.assertOwner(principal);
      const reason = cleanReason(input.reason);
      const row = this.row(input.timeEntryId);
      if (row.version !== input.version) throw staleError();
      const blocked = this.ownerEditBlockInfo(row, this.factsOf(row));
      if (blocked) throw new OwnerTimeBlockedError(blocked);
      if (!isStrictIsoCalendarDate(input.workDate)) throw new ValidationError('Enter a valid date');
      // The Owner may move hours outside the worker's assignment window, as in the regular
      // Owner time edit (updateTimeEntry: assertEffectiveMembership with the Owner bypass).
      if (input.workDate !== row.work_date) {
        const dateBlocked = this.newDateBlockInfo(row, input.workDate);
        if (dateBlocked) throw new OwnerTimeBlockedError(dateBlocked);
      }
      if (!TIME_CATEGORIES.includes(input.category) && input.category !== row.category)
        throw new ValidationError('Choose a valid time category');
      if (!Number.isInteger(input.minutes) || input.minutes < 1 || input.minutes > 1440)
        throw new ValidationError('Enter hours greater than 0 and no more than 24');
      const summary = String(input.summary ?? '').trim();
      if (summary.length > 5000)
        throw new ValidationError('Enter a summary of up to 5000 characters');
      const startTime = input.startTime || null;
      const endTime = input.endTime || null;
      const breakMinutes = startTime && endTime ? (input.breakMinutes ?? 0) : null;
      validateEffectiveTimeEntry(this.sqlite, fail, {
        id: row.id,
        workerId: row.worker_id,
        workDate: input.workDate,
        minutes: input.minutes,
        startTime,
        endTime,
        breakMinutes,
      });
      const after = {
        work_date: input.workDate,
        category: input.category,
        minutes: input.minutes,
        start_time: startTime,
        end_time: endTime,
        break_minutes: breakMinutes,
        activity_summary: summary,
      };
      const before = {
        work_date: row.work_date,
        category: row.category,
        minutes: row.minutes,
        start_time: row.start_time,
        end_time: row.end_time,
        break_minutes: row.break_minutes,
        activity_summary: row.activity_summary,
      };
      const changedFields = (Object.keys(after) as Array<keyof typeof after>).filter(
        (key) => (after[key] ?? null) !== (before[key] ?? null),
      );
      if (!changedFields.length) throw new ValidationError('Nothing changed');
      if (
        after.work_date !== before.work_date &&
        this.sqlite
          .prepare('SELECT 1 FROM crew_shared_expense_allocation WHERE time_entry_id=? LIMIT 1')
          .get(row.id)
      )
        throw new ConflictError(
          'This crew time is linked to an allocated receipt; its work date cannot change',
        );
      const timestamp = new Date().toISOString();
      const result = this.sqlite
        .prepare(
          `UPDATE time_entry SET work_date=?,category=?,minutes=?,start_time=?,end_time=?,break_minutes=?,
              activity_summary=?,billable_minutes=NULL,client_rate_minor=NULL,compensation_amount_minor=NULL,
              internal_cost_minor=NULL,updated_at=?,version=version+1
            WHERE id=? AND version=? AND approval_state='approved' AND invoice_id IS NULL
              AND billing_status='unlocked' AND billing_lock_id IS NULL AND locked_at IS NULL`,
        )
        .run(
          after.work_date,
          after.category,
          after.minutes,
          after.start_time,
          after.end_time,
          after.break_minutes,
          after.activity_summary,
          timestamp,
          row.id,
          row.version,
        );
      if (result.changes !== 1) throw staleError();
      // Draft period reports that include these hours, or cover their new date, are rebuilt,
      // as for other Owner changes.
      const reports = this.sqlite
        .prepare(
          `SELECT DISTINCT pr.project_id,pr.period_start,pr.period_end
             FROM report_source rs JOIN period_report pr ON pr.id=rs.report_id
            WHERE rs.source_type='time_entry' AND rs.source_id=? AND pr.state<>'final'
           UNION
           SELECT DISTINCT pr.project_id,pr.period_start,pr.period_end FROM period_report pr
            WHERE pr.project_id=? AND pr.state<>'final' AND pr.period_start<=? AND pr.period_end>=?`,
        )
        .all(row.id, row.project_id, after.work_date, after.work_date) as Array<{
        project_id: string;
        period_start: string;
        period_end: string;
      }>;
      const v3 = new V3Repository(this.sqlite);
      for (const report of reports) {
        const period = {
          projectId: String(report.project_id),
          periodStart: String(report.period_start),
          periodEnd: String(report.period_end),
          templateVersion: PERIOD_REPORT_TEMPLATE_VERSION,
        };
        v3.refreshPeriodReports(principal, period);
        v3.enqueueJob(
          'period_close_report',
          `owner-time-edit:${row.id}:${row.version}:${report.period_start}:${report.period_end}`,
          period,
        );
      }
      recordAuditEvent(this.sqlite, principal, 'time.owner_edit', 'time_entry', row.id, {
        projectId: row.project_id,
        workerId: row.worker_id,
        reason,
        changedFields,
        before: { ...before, version: row.version },
        after: { ...after, version: row.version + 1 },
        refreshedReports: reports,
      });
      return { id: row.id, version: row.version + 1, changedFields };
    });
  }
}
