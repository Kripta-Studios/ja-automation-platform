import type { DatabaseSync } from 'node:sqlite';
import type { Principal } from '@ja/domain';
import { ConflictError, ValidationError } from '../../repository.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { invalidateDraftPresentation } from '../billing/issuer-document-settings.ts';
import { discardUnissuedInvoiceInTransaction } from './owner-invoice-management.ts';

/**
 * R2 (plan 06, section 6): a record the Owner corrects while it sits on a draft invoice leaves
 * the draft in the same transaction. The draft keeps its id; it is "stale" by construction
 * (its calculation fingerprint no longer matches the sources), so it cannot be approved or
 * issued until "Refresh draft" rebuilds it. Only invoices in state 'draft' with no locked
 * evidence are touched; approved and issued invoices are refused with their own block.
 *
 * Runs inside the caller's transaction, after the caller checked role and versions and before
 * the caller writes the record. Any later failure rolls the release back with everything else.
 */

export type DraftReleaseSourceType = 'time' | 'expense';
export type DraftReleaseCause = 'edit' | 'reopen' | 'delete' | 'mark_external';

/** The invoice holding a record as a live invoice source, with what the release may do. */
export type DraftHolder = Readonly<{
  invoiceId: string;
  state: string;
  number: string | null;
  label: string;
  /** True when the record may leave this invoice through a draft release. */
  releasable: boolean;
}>;

export type DraftReleaseResult = Readonly<{
  invoiceId: string;
  label: string;
  removedSources: number;
  emptied: boolean;
}>;

type InvoiceRow = {
  id: string;
  state: string;
  invoice_number: string | null;
  issued_at: string | null;
  source_lock_at: string | null;
  source_selection_json: string | null;
  period_start: string | null;
  period_end: string | null;
  project_id: string;
  version: number;
};

const LIVE_EXCLUDED = ['void', 'cancelled', 'superseded'];
const CHUNK = 400;
const marks = (count: number) => Array.from({ length: count }, () => '?').join(',');
function chunks<T>(values: ReadonlyArray<T>): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < values.length; index += CHUNK)
    out.push(values.slice(index, index + CHUNK));
  return out;
}

export function draftLabel(invoice: {
  id: string;
  invoice_number: string | null;
  period_start: string | null;
  period_end: string | null;
}): string {
  if (invoice.invoice_number) return invoice.invoice_number;
  if (invoice.period_start && invoice.period_end)
    return `${invoice.period_start} – ${invoice.period_end}`;
  return invoice.id.slice(0, 8);
}

function hasLocalizedPdf(sqlite: DatabaseSync, invoiceId: string): boolean {
  return Boolean(
    sqlite
      .prepare(
        "SELECT 1 FROM localized_pdf_variant WHERE owner_type='invoice' AND owner_id=? LIMIT 1",
      )
      .get(invoiceId),
  );
}

/**
 * The live invoice holding each record (UNIQUE(source_type, source_id): at most one) and
 * whether a draft release may take the record off it.
 */
export function draftHolders(
  sqlite: DatabaseSync,
  sourceType: DraftReleaseSourceType,
  sourceIds: ReadonlyArray<string>,
): Map<string, DraftHolder> {
  const out = new Map<string, DraftHolder>();
  const unique = [...new Set(sourceIds)];
  for (const chunk of chunks(unique)) {
    const rows = sqlite
      .prepare(
        `SELECT source.source_id,source.locked_at link_locked_at,i.id,i.state,i.invoice_number,i.issued_at,
                i.source_lock_at,i.period_start,i.period_end,
                EXISTS(SELECT 1 FROM invoice_commercial_source_manifest m
                        WHERE m.invoice_id=i.id AND m.source_type=source.source_type
                          AND m.source_id=source.source_id AND m.locked_at IS NOT NULL) manifest_locked,
                EXISTS(SELECT 1 FROM localized_pdf_variant v
                        WHERE v.owner_type='invoice' AND v.owner_id=i.id) pdf_variant
           FROM invoice_source source JOIN invoice i ON i.id=source.invoice_id
          WHERE source.source_type=? AND source.source_id IN (${marks(chunk.length)})
            AND i.state NOT IN (${marks(LIVE_EXCLUDED.length)})`,
      )
      .all(sourceType, ...chunk, ...LIVE_EXCLUDED) as Array<{
      source_id: string;
      link_locked_at: string | null;
      id: string;
      state: string;
      invoice_number: string | null;
      issued_at: string | null;
      source_lock_at: string | null;
      period_start: string | null;
      period_end: string | null;
      manifest_locked: number;
      pdf_variant: number;
    }>;
    for (const row of rows)
      out.set(row.source_id, {
        invoiceId: row.id,
        state: row.state,
        number: row.invoice_number,
        label: draftLabel(row),
        releasable:
          row.state === 'draft' &&
          !row.issued_at &&
          !row.source_lock_at &&
          !row.link_locked_at &&
          !row.manifest_locked &&
          !row.pdf_variant,
      });
  }
  return out;
}

/**
 * Takes the given records off the draft invoices that hold them (plan 06, section 6.3).
 * Records not on any invoice are ignored. Refuses, before writing anything, when one of them
 * is held by an invoice that is not a releasable draft.
 */
export function releaseFromDraftInvoices(
  sqlite: DatabaseSync,
  principal: Principal,
  input: Readonly<{
    sourceType: DraftReleaseSourceType;
    sourceIds: ReadonlyArray<string>;
    cause: DraftReleaseCause;
    reason: string;
    /** Batch context copied onto each draft event (batchId is also the correlation id). */
    batch?: Readonly<{ batchId: string; size: number }>;
  }>,
): DraftReleaseResult[] {
  if (!['time', 'expense'].includes(input.sourceType))
    throw new ValidationError('Invalid source type');
  if (!['edit', 'reopen', 'delete', 'mark_external'].includes(input.cause))
    throw new ValidationError('Invalid release cause');
  const reason = String(input.reason ?? '').trim();
  if (reason.length < 3 || reason.length > 2000)
    throw new ValidationError('A reason between 3 and 2000 characters is required');
  const holders = draftHolders(sqlite, input.sourceType, input.sourceIds);
  // 2. Refuse before any write.
  for (const holder of holders.values())
    if (!holder.releasable)
      throw new ConflictError(
        holder.state === 'draft'
          ? 'This draft invoice has finalized evidence. Open the invoice to manage it.'
          : 'This invoice is approved or issued. Open the invoice to manage it.',
      );
  const byInvoice = new Map<string, string[]>();
  for (const [sourceId, holder] of holders) {
    const list = byInvoice.get(holder.invoiceId) ?? [];
    list.push(sourceId);
    byInvoice.set(holder.invoiceId, list);
  }
  const results: DraftReleaseResult[] = [];
  const timestamp = new Date().toISOString();
  for (const [invoiceId, sourceIds] of [...byInvoice.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const invoice = sqlite
      .prepare(
        `SELECT id,state,invoice_number,issued_at,source_lock_at,source_selection_json,period_start,
                period_end,project_id,version FROM invoice WHERE id=?`,
      )
      .get(invoiceId) as InvoiceRow | undefined;
    if (!invoice || invoice.state !== 'draft' || invoice.issued_at || invoice.source_lock_at)
      throw new ConflictError('This invoice changed. Reload before continuing.');
    const label = draftLabel(invoice);
    // 3. Keep a copy of what is removed, and the draft totals, for the audit event.
    const links = sqlite
      .prepare(
        `SELECT * FROM invoice_source WHERE invoice_id=? AND source_type=?
          AND source_id IN (${marks(sourceIds.length)}) ORDER BY source_id`,
      )
      .all(invoiceId, input.sourceType, ...sourceIds) as Array<Record<string, unknown>>;
    const manifest = sqlite
      .prepare(
        `SELECT * FROM invoice_commercial_source_manifest WHERE invoice_id=? AND source_type=?
          AND source_id IN (${marks(sourceIds.length)}) ORDER BY source_id`,
      )
      .all(invoiceId, input.sourceType, ...sourceIds) as Array<Record<string, unknown>>;
    if (links.some((link) => link.locked_at) || manifest.some((row) => row.locked_at))
      throw new ConflictError(
        'This draft invoice has finalized evidence. Open the invoice to manage it.',
      );
    const totals = sqlite
      .prepare(
        `SELECT COUNT(*) lines,CAST(COALESCE(SUM(subtotal_minor),0) AS TEXT) subtotal_minor
           FROM invoice_line WHERE invoice_id=?`,
      )
      .get(invoiceId) as { lines: number; subtotal_minor: string };
    // 4. Manifest rows first, then the source link (the time/expense guards key on the link).
    sqlite
      .prepare(
        `DELETE FROM invoice_commercial_source_manifest WHERE invoice_id=? AND source_type=?
          AND source_id IN (${marks(sourceIds.length)})`,
      )
      .run(invoiceId, input.sourceType, ...sourceIds);
    const removed = sqlite
      .prepare(
        `DELETE FROM invoice_source WHERE invoice_id=? AND source_type=?
          AND source_id IN (${marks(sourceIds.length)})`,
      )
      .run(invoiceId, input.sourceType, ...sourceIds).changes;
    // 5. Clear the billing lock on the records (columns outside the guarded lists).
    if (input.sourceType === 'time')
      sqlite
        .prepare(
          `UPDATE time_entry SET billing_status='unlocked',locked_at=NULL,locked_by=NULL,billing_lock_id=NULL
            WHERE id IN (${marks(sourceIds.length)}) AND invoice_id IS NULL
              AND (billing_status<>'unlocked' OR locked_at IS NOT NULL OR billing_lock_id IS NOT NULL)`,
        )
        .run(...sourceIds);
    else
      sqlite
        .prepare(
          `UPDATE expense SET billing_state='unlocked',billing_lock_id=NULL
            WHERE id IN (${marks(sourceIds.length)}) AND invoice_id IS NULL
              AND (billing_state<>'unlocked' OR billing_lock_id IS NOT NULL)`,
        )
        .run(...sourceIds);
    // 6. A selected draft drops records that will not come back; an edited one comes back on
    // refresh, so its selection is kept.
    const selectionBefore =
      typeof invoice.source_selection_json === 'string'
        ? (JSON.parse(invoice.source_selection_json) as Array<{
            type: string;
            id: string;
            version: number;
          }>)
        : null;
    let selectionAfter = selectionBefore;
    if (selectionBefore && input.cause !== 'edit') {
      const leaving = new Set(sourceIds);
      selectionAfter = selectionBefore.filter(
        (ref) => !(ref.type === input.sourceType && leaving.has(ref.id)),
      );
    }
    const remainingSources = Number(
      (
        sqlite
          .prepare('SELECT COUNT(*) count FROM invoice_source WHERE invoice_id=?')
          .get(invoiceId) as { count: number }
      ).count,
    );
    const otherLines = Number(
      (
        sqlite
          .prepare(
            `SELECT COUNT(*) count FROM invoice_line line WHERE line.invoice_id=?
              AND line.id NOT IN (${links.length ? marks(links.length) : "''"})`,
          )
          .get(invoiceId, ...links.map((link) => String(link.invoice_line_id ?? ''))) as {
          count: number;
        }
      ).count,
    );
    const nothingLeft = selectionAfter
      ? selectionAfter.length === 0
      : remainingSources === 0 && otherLines === 0;
    // 8. A draft with nothing left is removed like "Delete draft" (only when it can be, and
    // only for the Owner, who alone may delete drafts; otherwise it stays, empty and stale).
    const canDiscard =
      principal.role === 'owner_admin' &&
      !invoice.invoice_number &&
      !hasLocalizedPdf(sqlite, invoiceId);
    const emptied = nothingLeft && canDiscard;
    const draftAudit = {
      projectId: invoice.project_id,
      reason,
      cause: input.cause,
      sourceType: input.sourceType,
      sourceIds: [...sourceIds].sort(),
      emptied,
      actorRole: principal.role,
      ...(input.batch
        ? {
            batch: { batchId: input.batch.batchId, size: input.batch.size },
            correlationId: principal.correlationId ?? input.batch.batchId,
          }
        : {}),
    };
    if (emptied) {
      // The selection is not shortened first: the row is deleted with its selection.
      recordAuditEvent(sqlite, principal, 'invoice.draft_source_release', 'invoice', invoiceId, {
        ...draftAudit,
        before: {
          links,
          manifest,
          totals,
          selection: selectionBefore,
          version: invoice.version,
        },
        after: { links: [], manifest: [], selection: selectionAfter, deleted: true },
      });
      discardUnissuedInvoiceInTransaction(
        sqlite,
        principal,
        invoiceId,
        `Draft emptied by an Owner correction: ${reason}`.slice(0, 2000),
        undefined,
        { actorRole: principal.role, releasedSources: [...sourceIds].sort() },
      );
    } else {
      // A selection is never written empty (the database refuses it): a draft that cannot be
      // removed here keeps its list and stays stale until the Owner deletes it.
      if (
        selectionBefore &&
        selectionAfter &&
        selectionAfter.length > 0 &&
        selectionAfter.length !== selectionBefore.length
      )
        sqlite
          .prepare(
            "UPDATE invoice SET source_selection_json=?,updated_at=? WHERE id=? AND state='draft'",
          )
          .run(JSON.stringify(selectionAfter), timestamp, invoiceId);
      // 7. No stale preview is served; the version moves so open editors reload.
      const invalidated = invalidateDraftPresentation(sqlite, 'id=?', [invoiceId]);
      if (!invalidated)
        sqlite
          .prepare("UPDATE invoice SET updated_at=?,version=version+1 WHERE id=? AND state='draft'")
          .run(timestamp, invoiceId);
      recordAuditEvent(sqlite, principal, 'invoice.draft_source_release', 'invoice', invoiceId, {
        ...draftAudit,
        before: {
          links,
          manifest,
          totals,
          selection: selectionBefore,
          version: invoice.version,
        },
        after: {
          remainingSources,
          selection: selectionAfter,
          needsRefresh: true,
          version: invoice.version + 1,
        },
      });
    }
    results.push({ invoiceId, label, removedSources: Number(removed), emptied });
  }
  return results;
}
