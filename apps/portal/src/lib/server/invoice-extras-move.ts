import type { DatabaseSync } from 'node:sqlite';
import {
  ConflictError,
  ReadinessError,
  ValidationError,
  extrasSeparateStreams,
  invoiceExtrasOn,
  projectExtrasPlacement,
  type ExtrasPlacement,
  type PortalRepository,
} from '@ja/database';
import { canManageBilling, type Principal } from '@ja/domain';

/**
 * "Put them on the hours invoice" / "Put them on the expenses invoice" on the invoice page of
 * an open draft (owner answer 14, plan 04 §6.5 and §6.7). The move itself is
 * `PortalRepository.moveInvoiceExtras` (one transaction, giver rebuilt before receiver).
 */
type Context = { sqlite: DatabaseSync; repository: PortalRepository; principal: Principal };

export type InvoiceExtrasMoveOffer = {
  /** Where the button puts per diem and allowances. */
  placement: ExtrasPlacement;
  missingHoursDraft?: boolean;
  /** Where they are now, for this draft's dates. */
  current: ExtrasPlacement;
  /** The move leaves this draft with nothing, so it is deleted (after confirmation). */
  deletesThis: boolean;
  /** The move leaves the other open draft with nothing, so it is deleted (after confirmation). */
  deletesOther: boolean;
};

type DraftRow = {
  id: string;
  state: string;
  stream_type: string;
  project_id: string;
  period_start: string | null;
  period_end: string | null;
  billing_rule_id: string | null;
  invoice_number: string | null;
  issued_at: string | null;
  version: number;
};

const streamPlacement = (stream: string): ExtrasPlacement => (stream === 'labor' ? 'hours' : 'expenses');
const placementStream = (placement: ExtrasPlacement) => (placement === 'hours' ? 'labor' : 'expense');

function openDraft(sqlite: DatabaseSync, invoiceId: string): DraftRow | null {
  const row = sqlite
    .prepare(
      `SELECT id,state,stream_type,project_id,period_start,period_end,billing_rule_id,invoice_number,issued_at,version
         FROM invoice WHERE id=?`,
    )
    .get(invoiceId) as DraftRow | undefined;
  if (
    !row ||
    row.state !== 'draft' ||
    !['labor', 'expense'].includes(row.stream_type) ||
    !row.billing_rule_id ||
    row.invoice_number ||
    row.issued_at ||
    !row.period_start ||
    !row.period_end
  )
    return null;
  return row;
}

function extrasLineCount(sqlite: DatabaseSync, invoiceId: string): number {
  return Number(
    (
      sqlite
        .prepare(
          `SELECT COUNT(*) n FROM invoice_line WHERE invoice_id=? AND source_type='billing_adjustment'
              AND json_extract(snapshot_json,'$.extraKind') IS NOT NULL`,
        )
        .get(invoiceId) as { n: number }
    ).n,
  );
}

/** The draft of `stream` among rebuilt ids, preferring `preferred` (ids can change on rebuild). */
function draftOfStream(sqlite: DatabaseSync, ids: readonly string[], stream: string, preferred?: string) {
  if (preferred && ids.includes(preferred)) return preferred;
  return (
    ids.find(
      (id) =>
        (sqlite.prepare('SELECT stream_type FROM invoice WHERE id=?').get(id) as { stream_type: string } | undefined)
          ?.stream_type === stream,
    ) ?? null
  );
}

/**
 * The button to show on this invoice page, or null: issued or approved invoices, other roles,
 * projects with expenses on the same invoice, drafts where a move would change nothing, and
 * moves away from an empty draft. A missing hours draft is shown as a disabled offer.
 * The answer comes from running the real move in a savepoint that is always rolled back.
 */
export function invoiceExtrasMoveOffer(context: Context, invoiceId: string): InvoiceExtrasMoveOffer | null {
  if (!canManageBilling(context.principal)) return null;
  const { sqlite } = context;
  const draft = openDraft(sqlite, invoiceId);
  if (!draft || !extrasSeparateStreams(sqlite, draft.project_id, draft.period_start!, draft.period_end!))
    return null;
  const own = invoiceExtrasOn(sqlite, draft.id);
  const current: ExtrasPlacement =
    own === 'hours' || own === 'expenses' ? own : projectExtrasPlacement(sqlite, draft.project_id);
  const here = streamPlacement(draft.stream_type);
  const carrier = current === here;
  if (carrier && extrasLineCount(sqlite, draft.id) === 0) return null;
  const placement: ExtrasPlacement = carrier ? (here === 'hours' ? 'expenses' : 'hours') : here;
  sqlite.exec('SAVEPOINT invoice_extras_move_offer');
  try {
    const moved = context.repository.moveInvoiceExtras(context.principal, {
      projectId: draft.project_id,
      periodStart: draft.period_start!,
      periodEnd: draft.period_end!,
      placement,
      deleteEmptyDraft: true,
    });
    if (!carrier) {
      const rebuilt = draftOfStream(sqlite, moved.invoiceIds, draft.stream_type, draft.id);
      if (!rebuilt || extrasLineCount(sqlite, rebuilt) === 0) return null;
    }
    const deletesThis = moved.deletedInvoiceIds.includes(draft.id);
    const receiver = draftOfStream(sqlite, moved.invoiceIds, placementStream(placement));
    if (carrier && placement === 'hours' && !receiver)
      return { placement, current, missingHoursDraft: true, deletesThis: false, deletesOther: false };
    if (deletesThis && !receiver) return null;
    return {
      placement,
      current,
      deletesThis,
      deletesOther: moved.deletedInvoiceIds.some((id) => id !== draft.id),
    };
  } catch (error) {
    if (error instanceof ConflictError || error instanceof ReadinessError || error instanceof ValidationError)
      return null;
    throw error;
  } finally {
    sqlite.exec('ROLLBACK TO invoice_extras_move_offer');
    sqlite.exec('RELEASE invoice_extras_move_offer');
  }
}

/**
 * Run the move the user confirmed on this draft's page. `deleteEmptyDraft` is sent only when the
 * confirmation said a draft with nothing else on it is deleted; otherwise such a move is refused.
 * Returns the invoice to show next: this draft (or its rebuilt id), the receiving draft when this
 * one was deleted, or null when no draft is left to show.
 */
export function moveInvoiceExtrasFromDraft(
  context: Context,
  invoiceId: string,
  input: { placement: ExtrasPlacement; expectedVersion: number; deleteEmptyDraft: boolean },
): { nextInvoiceId: string | null; deletedThis: boolean } {
  const draft = openDraft(context.sqlite, invoiceId);
  if (!draft) throw new ConflictError('Only an unissued draft can move per diem and allowances');
  if (Number(draft.version) !== Number(input.expectedVersion))
    throw new ConflictError('Invoice changed. Reload before saving.');
  const moved = context.repository.moveInvoiceExtras(context.principal, {
    projectId: draft.project_id,
    periodStart: draft.period_start!,
    periodEnd: draft.period_end!,
    placement: input.placement,
    requireHoursDraft: draft.stream_type === 'expense' && input.placement === 'hours',
    deleteEmptyDraft: input.deleteEmptyDraft,
  });
  const deletedThis = moved.deletedInvoiceIds.includes(draft.id);
  const nextInvoiceId = deletedThis
    ? draftOfStream(context.sqlite, moved.invoiceIds, placementStream(input.placement))
    : (draftOfStream(context.sqlite, moved.invoiceIds, draft.stream_type, draft.id) ?? draft.id);
  return { nextInvoiceId, deletedThis };
}
