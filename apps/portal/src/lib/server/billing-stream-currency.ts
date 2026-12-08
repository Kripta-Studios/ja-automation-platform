/**
 * "Use <CUR> for this project's invoices" from New invoice (owner requests 2026-12-08).
 *
 * One currency per project is the domain rule: the project, its billing streams, the issuing
 * company (legal_entity.currency), the stream tax profile, client hourly rates and the
 * project's issuing authority (legal_entity_revision.base_currency) all use it. Nothing is
 * converted: client rates in the old currency stop applying (the engine reports
 * `missing_client_rate`, which New invoice lets the user fix per person).
 *
 * Two paths:
 *  - No money recorded yet (no invoice of any state, no classified receipt, settlement or
 *    snapshot): Finance or the owner switch directly; an unused issuing authority is replaced.
 *  - Money recorded: only the owner, after an explicit confirmation of the listed
 *    consequences (`confirmed: true` + the project version). Finance keeps the old refusal.
 *    Issued invoices keep their own stored currency and amounts. Open drafts and unnumbered
 *    approved invoices are discarded (their hours and receipts go back to "not invoiced" and are
 *    rebuilt in the new currency), so no draft ever mixes currencies. An unissued invoice that
 *    cannot be discarded (it has a number, a kept PDF or a payment) never blocks the owner: it is
 *    kept exactly as it is in the old currency, and the new currency starts after its last day
 *    (it can still be issued, or voided after issue, in the old currency). Unbilled receipts lose their
 *    old-currency project amounts so they are converted again. The issuing authority in the old
 *    currency ends the day after the last invoiced day (migration 0111,
 *    project_legal_entity_assignment_end) and the chosen company's record starts the next day.
 *    Audited `project.currency_change` with the counts shown to the owner.
 *
 * Both paths keep each person's pay currency (NULL pay_currency = project currency, so it is
 * pinned to the old currency first) and move every enabled stream to the new currency, the
 * chosen issuer and tax profile (audited `project.update` / `billing_rule.update`).
 */
import {
  AccessDeniedError,
  ConflictError,
  ValidationError,
  assertLiveSession,
  currentExpenseSql,
  recordAuditEvent,
} from '@ja/database';
import { isCurrency } from '@ja/billing-engine';
import type { openPortalRepository } from './portal-repository';
import { withAssignmentFinanceTransaction } from './actions/assignment-finance';
import { ensureProjectIssuer } from './billing-quick-invoice-fixes';

type Context = ReturnType<typeof openPortalRepository>;
type Row = Record<string, unknown>;

export type StreamCurrencyBlocker =
  | 'same_currency'
  | 'project_inactive'
  | 'open_invoice'
  | 'issued_invoice'
  | 'financial_history'
  | 'period_in_progress'
  | 'no_issuer'
  | 'open_invoice_locked';

export type StreamCurrencyIssuer = {
  id: string;
  code: string;
  name: string;
  /** Has a complete company record (canonical revision) in the new currency. */
  canIssue: boolean;
  /** Bank name and account printed on its invoices in the new currency. */
  hasBank: boolean;
  /** Same company as the project's current issuer (issuer group or legal name). */
  sameCompany: boolean;
  /** Its record starts after the date the new currency would apply from. */
  startsTooLate: boolean;
  usable: boolean;
};

export type StreamCurrencyConsequences = {
  /** Issued/sent/paid invoices: they keep their own currency and totals. */
  issuedInvoices: number;
  issuedTotals: Array<{ currency: string; totalMinor: string }>;
  /** Open drafts and unnumbered approved invoices, discarded by the change (sources released). */
  openInvoices: number;
  /**
   * Owner: unissued invoices that cannot be discarded (number, kept PDF, payment...). They are
   * kept exactly as they are, in the old currency, and the new currency starts after their days.
   */
  lockedOpenInvoices: Array<{ id: string; reason: string }>;
  /** Unbilled receipts whose old-currency project amounts are cleared (to convert again). */
  unbilledReceipts: number;
  /** Already-billed receipts (stay exactly as billed). */
  billedReceipts: number;
  /** Approved or settled pay of people on the project (stays in the old currency). */
  settlements: number;
  /** Billing periods in progress (they keep their dates; totals rebuild in the new currency). */
  periodsInProgress: number;
  /** Other recorded money (cost snapshots, classifications...). */
  financialRecords: number;
  /** The new currency applies to work from this day (null = all work). */
  appliesFrom: string | null;
  /** Unbilled hours/receipts dated before `appliesFrom`: no invoice can include them any more. */
  strandedHours: number;
  strandedReceipts: number;
};

export type StreamCurrencyCheck = {
  projectId: string;
  projectVersion: number;
  current: string;
  target: string;
  /** The caller is the owner (may switch a project that has money recorded). */
  owner: boolean;
  /** Money exists: the save needs `confirmed: true` and only the owner may proceed. */
  confirmationRequired: boolean;
  blockers: Array<{ code: StreamCurrencyBlocker; count: number }>;
  consequences: StreamCurrencyConsequences;
  /** Enabled billing streams that move to the new currency. */
  streams: number;
  issuer: {
    currentId: string | null;
    currentName: string | null;
    /** An issuer in the new currency is required (streams or an issuing authority exist). */
    required: boolean;
    choices: StreamCurrencyIssuer[];
    suggested: string | null;
  };
  tax: {
    /** At least one stream has a tax profile today: choose one in the new currency or none. */
    needed: boolean;
    currentName: string | null;
    currentBasisPoints: number | null;
    /** Active profiles in the new currency; legalEntityId null = any issuer. */
    choices: Array<{ id: string; name: string; basisPoints: number; legalEntityId: string | null }>;
    /** Suggested profile per issuer choice (same rate, same name first). */
    suggested: Record<string, string | null>;
  };
  rates: {
    /** Current or future client rate rules of this project in the new currency. */
    inTarget: number;
    /** Current or future client rate rules in the old currency (they stop applying). */
    inCurrent: number;
    /** Unbilled hours with a per-entry client rate in the old currency (stops applying). */
    entryRates: number;
  };
  /** People whose pay currency is pinned to the old currency so their pay does not change. */
  payKept: number;
};

const OPEN_STATES = "('draft','approved')";
const NOT_ISSUED = "('draft','approved','void')";

function authorize(context: Context): void {
  assertLiveSession(context.sqlite, context.principal, AccessDeniedError);
  if (!['owner_admin', 'finance_admin'].includes(context.principal.role))
    throw new AccessDeniedError('Active Finance or Owner role required');
}

function isOwner(context: Context): boolean {
  if (context.principal.role !== 'owner_admin') return false;
  const user = context.sqlite
    .prepare('SELECT role,status FROM user WHERE id=?')
    .get(context.principal.userId) as { role: string; status: string } | undefined;
  return user?.role === 'owner_admin' && user.status === 'active';
}

function count(context: Context, sql: string, ...args: Array<string | number>): number {
  const row = context.sqlite.prepare(sql).get(...args) as { n: number | bigint } | undefined;
  return Number(row?.n ?? 0);
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function shiftDay(day: string, days: number): string {
  const value = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** Not held by one of the kept (old-currency, undiscardable) invoices. */
function notKeptSql(type: 'time' | 'expense', alias: string, kept: string[]): string {
  if (!kept.length) return '';
  const ids = kept.map((id) => `'${id.replaceAll("'", "''")}'`).join(',');
  return ` AND NOT EXISTS(SELECT 1 FROM invoice_source held WHERE held.source_type='${type}'
       AND held.source_id=${alias}.id AND held.invoice_id IN (${ids}))`;
}

/** Unbilled receipts carrying amounts already worked out in the project currency. */
function projectedReceiptsSql(context: Context, kept: string[] = []): string {
  return `SELECT id FROM ${currentExpenseSql(context.sqlite)} AS expense
     WHERE project_id=? AND invoice_id IS NULL AND approval_state NOT IN ('void','rejected')
       AND (project_currency_amount_minor IS NOT NULL OR billing_amount_minor IS NOT NULL)${notKeptSql('expense', 'expense', kept)}`;
}

/**
 * Day the new currency applies from: after the last day an old-currency invoice holds. An
 * invoice printed in another currency (snapshot.fx) belongs to its project (functional)
 * currency: the 0111 trigger only sees invoice.currency, so this check counts it here.
 */
function appliesFrom(context: Context, projectId: string, current: string, kept: string[] = []): string | null {
  const last = (
    context.sqlite
      .prepare(
        `SELECT MAX(COALESCE(period_end,substr(created_at,1,10))) d FROM invoice
          WHERE project_id=? AND upper(COALESCE(json_extract(snapshot_json,'$.fx.functionalCurrency'),currency))=upper(?)
            AND ((state NOT IN ('draft','void')
                  AND NOT (state='approved' AND invoice_number IS NULL AND issued_at IS NULL))
                 OR id IN (SELECT value FROM json_each(?)))`,
      )
      .get(projectId, current, JSON.stringify(kept)) as { d: string | null }
  ).d;
  return last ? shiftDay(last, 1) : null;
}

/**
 * Which open invoices the owner's discard refuses (numbered, PDF kept, payments...), found by
 * running the real discard inside a transaction (or savepoint) that is always rolled back.
 * The owner's change keeps these exactly as they are in the old currency.
 */
function lockedOpenInvoices(context: Context, ids: string[]): Array<{ id: string; reason: string }> {
  if (!ids.length || !isOwner(context)) return [];
  const locked: Array<{ id: string; reason: string }> = [];
  const sqlite = context.sqlite;
  const nested = (sqlite as unknown as { isTransaction: boolean }).isTransaction;
  sqlite.exec(nested ? 'SAVEPOINT currency_dry_run_all' : 'BEGIN IMMEDIATE');
  try {
    for (const id of ids) {
      sqlite.exec('SAVEPOINT currency_dry_run');
      try {
        context.repository.deleteInvoice(context.principal, id, 'Currency change pre-flight');
      } catch (error) {
        locked.push({ id, reason: error instanceof Error ? error.message.slice(0, 200) : 'locked' });
      }
      sqlite.exec('ROLLBACK TO SAVEPOINT currency_dry_run');
      sqlite.exec('RELEASE SAVEPOINT currency_dry_run');
    }
  } finally {
    if (nested) {
      sqlite.exec('ROLLBACK TO SAVEPOINT currency_dry_run_all');
      sqlite.exec('RELEASE SAVEPOINT currency_dry_run_all');
    } else sqlite.exec('ROLLBACK');
  }
  return locked;
}

function buildCheck(
  context: Context,
  projectId: string,
  target: string,
  options: { dryRunDiscard: boolean },
): StreamCurrencyCheck {
  const project = context.sqlite
    .prepare('SELECT id,currency,status,version FROM project WHERE id=?')
    .get(projectId) as { id: string; currency: string; status: string; version: number } | undefined;
  if (!project) throw new ValidationError('Project not found');
  const owner = isOwner(context);
  const current = String(project.currency);
  const blockers: StreamCurrencyCheck['blockers'] = [];
  const block = (code: StreamCurrencyBlocker, n = 1) => {
    if (n > 0) blockers.push({ code, count: n });
  };
  if (current === target) block('same_currency');
  if (['archived', 'closed'].includes(String(project.status))) block('project_inactive');

  const openIds = (
    context.sqlite
      .prepare(`SELECT id FROM invoice WHERE project_id=? AND state IN ${OPEN_STATES} ORDER BY created_at,id`)
      .all(projectId) as Array<{ id: string }>
  ).map((row) => row.id);
  const issuedTotals = (
    context.sqlite
      .prepare(
        `SELECT currency,CAST(SUM(total_minor) AS TEXT) total,COUNT(*) n FROM invoice
          WHERE project_id=? AND state NOT IN ${NOT_ISSUED} GROUP BY currency ORDER BY currency`,
      )
      .all(projectId) as Array<{ currency: string; total: string; n: number }>
  );
  const issued = issuedTotals.reduce((sum, row) => sum + Number(row.n), 0);
  const financialRecords = count(
    context,
    "SELECT COUNT(*) n FROM project_issuing_authority_financial_use WHERE project_id=? AND source_kind<>'invoice'",
    projectId,
  );
  const periodsInProgress = count(
    context,
    `SELECT COUNT(*) n FROM billing_period bp JOIN billing_rule br ON br.id=bp.billing_rule_id
      WHERE br.project_id=? AND bp.state IN ('ready','incomplete','blocked')`,
    projectId,
  );
  const moneyExists = openIds.length > 0 || issued > 0 || financialRecords > 0;
  if (!owner) {
    // Finance keeps the safe rule: only a project without recorded money can switch.
    block('open_invoice', openIds.length);
    block('issued_invoice', issued);
    if (!openIds.length && !issued) block('financial_history', financialRecords);
    block('period_in_progress', periodsInProgress);
  }
  // Owner: an unissued invoice the discard refuses (it has a number, a kept PDF, a payment...)
  // never blocks the change; it stays exactly as it is, in the old currency.
  const locked = options.dryRunDiscard && owner && current !== target ? lockedOpenInvoices(context, openIds) : [];
  const kept = locked.map((row) => row.id);

  const streams = context.sqlite
    .prepare(
      `SELECT br.id,br.legal_entity_id,br.tax_profile_id,tp.name tax_name,
              COALESCE((SELECT SUM(basis_points) FROM tax_component tc WHERE tc.tax_profile_id=tp.id),0) bps
         FROM billing_rule br LEFT JOIN tax_profile tp ON tp.id=br.tax_profile_id
        WHERE br.project_id=? AND br.enabled=1
        ORDER BY (br.effective_to IS NULL) DESC,br.effective_from DESC`,
    )
    .all(projectId) as Array<{
    id: string;
    legal_entity_id: string;
    tax_profile_id: string | null;
    tax_name: string | null;
    bps: number;
  }>;
  const assignments = context.sqlite
    .prepare(
      'SELECT assignment_id,effective_from FROM effective_project_legal_entity_assignment WHERE project_id=?',
    )
    .all(projectId) as Array<{ assignment_id: string; effective_from: string }>;
  const authorityFrom = assignments.map((row) => row.effective_from.slice(0, 10)).sort()[0] ?? null;
  // Money recorded: the old authority ends after the last invoiced day (never replaced).
  const from = moneyExists ? appliesFrom(context, projectId, current, kept) : null;
  const newFrom = from ?? authorityFrom;

  const entities = context.repository.listLegalEntities(context.principal) as unknown as Row[];
  const currentId = streams[0]?.legal_entity_id ?? null;
  const currentEntity =
    entities.find((row) => String(row.id) === currentId) ??
    (currentId
      ? (context.sqlite
          .prepare('SELECT id,legal_name,issuer_group_id FROM legal_entity WHERE id=?')
          .get(currentId) as Row | undefined)
      : undefined);
  const currentGroup = currentEntity?.issuer_group_id ? String(currentEntity.issuer_group_id) : null;
  const revisionFrom = context.sqlite.prepare(
    `SELECT MIN(r.effective_from) d FROM legal_entity_revision_bridge b
       JOIN legal_entity_revision r ON r.revision_id=b.canonical_revision_id
      WHERE b.legacy_legal_entity_id=? AND r.base_currency=? AND r.effective_to IS NULL`,
  );
  const choices: StreamCurrencyIssuer[] = entities
    .filter((row) => String(row.currency) === target && String(row.status ?? 'active') === 'active')
    .map((row) => {
      const id = String(row.id);
      const start = (revisionFrom.get(id, target) as { d: string | null } | undefined)?.d ?? null;
      const settings = (row.document_settings ?? {}) as Row;
      // With money recorded a later record only moves the start of the new currency.
      const startsTooLate = Boolean(start && newFrom && !moneyExists && start.slice(0, 10) > newFrom);
      return {
        id,
        code: String(row.code),
        name: String(row.legal_name),
        canIssue: start !== null,
        hasBank:
          String(settings.bankName ?? '').trim() !== '' &&
          String(settings.bankAccountNumber ?? '').trim() !== '',
        sameCompany:
          (currentGroup !== null && String(row.issuer_group_id ?? '') === currentGroup) ||
          (currentEntity !== undefined &&
            String(row.legal_name).trim().toLowerCase() ===
              String(currentEntity.legal_name ?? '').trim().toLowerCase()),
        startsTooLate,
        usable: start !== null && !startsTooLate,
      };
    })
    .sort(
      (a, b) =>
        Number(b.usable) - Number(a.usable) ||
        Number(b.sameCompany) - Number(a.sameCompany) ||
        Number(b.hasBank) - Number(a.hasBank) ||
        a.code.localeCompare(b.code),
    );
  const required = streams.length > 0 || assignments.length > 0;
  if (required && !choices.some((choice) => choice.usable)) block('no_issuer');

  const taxed = streams.find((row) => row.tax_profile_id);
  const taxChoices = (
    context.sqlite
      .prepare(
        `SELECT tp.id,tp.name,tp.legal_entity_id,
                COALESCE((SELECT SUM(basis_points) FROM tax_component tc WHERE tc.tax_profile_id=tp.id),0) bps
           FROM tax_profile tp WHERE tp.status='active' AND tp.currency=? ORDER BY tp.name,tp.id LIMIT 100`,
      )
      .all(target) as Array<{ id: string; name: string; legal_entity_id: string | null; bps: number }>
  ).map((row) => ({
    id: row.id,
    name: row.name,
    basisPoints: Number(row.bps),
    legalEntityId: row.legal_entity_id ?? null,
  }));
  const suggested: Record<string, string | null> = {};
  for (const choice of choices) {
    const own = taxChoices.filter(
      (profile) => profile.legalEntityId === null || profile.legalEntityId === choice.id,
    );
    const sameRate = own.filter((profile) => taxed && profile.basisPoints === Number(taxed.bps));
    suggested[choice.id] = taxed
      ? (sameRate.find(
          (profile) =>
            profile.name.trim().toLowerCase() === String(taxed.tax_name ?? '').trim().toLowerCase(),
        )?.id ??
        sameRate[0]?.id ??
        null)
      : null;
  }

  const rates = context.sqlite
    .prepare(
      `SELECT currency,COUNT(*) n FROM client_labor_rate
        WHERE project_id=? AND (effective_to IS NULL OR effective_to>=?) GROUP BY currency`,
    )
    .all(projectId, today()) as Array<{ currency: string; n: number }>;
  const ratesIn = (code: string) => Number(rates.find((row) => row.currency === code)?.n ?? 0);

  const expenses = currentExpenseSql(context.sqlite);
  return {
    projectId,
    projectVersion: Number(project.version),
    current,
    target,
    owner,
    confirmationRequired: moneyExists,
    blockers,
    consequences: {
      issuedInvoices: issued,
      issuedTotals: issuedTotals.map((row) => ({ currency: row.currency, totalMinor: row.total })),
      openInvoices: openIds.length - kept.length,
      lockedOpenInvoices: locked,
      unbilledReceipts: count(context, `SELECT COUNT(*) n FROM (${projectedReceiptsSql(context, kept)})`, projectId),
      billedReceipts: count(
        context,
        `SELECT COUNT(*) n FROM ${expenses} AS expense WHERE project_id=? AND invoice_id IS NOT NULL`,
        projectId,
      ),
      settlements: count(
        context,
        "SELECT COUNT(*) n FROM compensation_settlement WHERE project_id=? AND state IN ('approved','settled')",
        projectId,
      ),
      periodsInProgress,
      financialRecords,
      appliesFrom: from,
      strandedHours: from
        ? count(
            context,
            `SELECT COUNT(*) n FROM time_entry WHERE project_id=? AND invoice_id IS NULL AND work_date<?
               AND approval_state NOT IN ('void','rejected')${notKeptSql('time', 'time_entry', kept)}`,
            projectId,
            from,
          )
        : 0,
      strandedReceipts: from
        ? count(
            context,
            `SELECT COUNT(*) n FROM ${expenses} AS expense WHERE project_id=? AND invoice_id IS NULL AND spent_on<?
               AND approval_state NOT IN ('void','rejected')${notKeptSql('expense', 'expense', kept)}`,
            projectId,
            from,
          )
        : 0,
    },
    streams: streams.length,
    issuer: {
      currentId,
      currentName: currentEntity ? String(currentEntity.legal_name ?? '') || null : null,
      required,
      choices,
      suggested: choices.find((choice) => choice.usable)?.id ?? null,
    },
    tax: {
      needed: Boolean(taxed),
      currentName: taxed?.tax_name ?? null,
      currentBasisPoints: taxed ? Number(taxed.bps) : null,
      choices: taxChoices,
      suggested,
    },
    rates: {
      inTarget: ratesIn(target),
      inCurrent: ratesIn(current),
      entryRates: count(
        context,
        `SELECT COUNT(*) n FROM time_entry WHERE project_id=? AND invoice_id IS NULL
           AND client_hourly_override_minor IS NOT NULL AND client_hourly_override_currency=?`,
        projectId,
        current,
      ),
    },
    payKept: count(
      context,
      'SELECT COUNT(DISTINCT user_id) n FROM project_member WHERE project_id=? AND pay_currency IS NULL',
      projectId,
    ),
  };
}

function visibleProject(context: Context, projectId: string): void {
  const visible = context.repository
    .listFinanceProjects(context.principal)
    .some((row) => String(row.id) === projectId);
  if (!visible) throw new AccessDeniedError('Project is not available');
}

/** Pre-flight shown before saving: what changes, what it does to recorded money, what blocks. */
export function streamCurrencyCheck(
  context: Context,
  input: { projectId: string; currency: string },
): StreamCurrencyCheck {
  authorize(context);
  if (!isCurrency(input.currency)) throw new ValidationError('Choose a supported currency');
  visibleProject(context, input.projectId);
  return buildCheck(context, input.projectId, input.currency, { dryRunDiscard: true });
}

const BLOCKER_TEXT: Record<StreamCurrencyBlocker, string> = {
  same_currency: 'The project already invoices in this currency',
  project_inactive: 'Closed or archived projects keep their currency',
  open_invoice: 'Finish or delete the open invoice draft of this project before changing its currency',
  issued_invoice:
    'This project already issued invoices in its currency. Only the owner can change its currency now',
  financial_history:
    'This project already has amounts recorded in its currency. Only the owner can change its currency now',
  period_in_progress: 'Close the billing period in progress before changing the currency',
  no_issuer: 'No issuing company with a complete company record uses this currency yet',
  // Kept for older clients; the owner path no longer reports it (such invoices are kept as is).
  open_invoice_locked:
    'An unissued invoice of this project has a number, a kept PDF or a payment and cannot be discarded',
};

/** Save: the project and all its enabled billing streams invoice in `currency` from now on. */
export function changeStreamCurrency(
  context: Context,
  input: {
    projectId: string;
    currency: string;
    expectedProjectVersion: number;
    legalEntityId?: string | null;
    /** Required when a stream has a tax profile: a profile in the new currency, or null = none. */
    taxProfileId?: string | null;
    /** Required when money is recorded: the owner confirmed the listed consequences. */
    confirmed?: boolean;
  },
): {
  projectId: string;
  currency: string;
  previousCurrency: string;
  streams: number;
  discardedInvoices: number;
  clearedReceipts: number;
  appliesFrom: string | null;
} {
  authorize(context);
  if (!isCurrency(input.currency)) throw new ValidationError('Choose a supported currency');
  visibleProject(context, input.projectId);
  const target = input.currency;
  return withAssignmentFinanceTransaction(context.sqlite, () => {
    // Same dry run as the pre-flight, inside this transaction: the same invoices are kept.
    const check = buildCheck(context, input.projectId, target, { dryRunDiscard: true });
    const kept = new Set(check.consequences.lockedOpenInvoices.map((row) => row.id));
    if (check.projectVersion !== input.expectedProjectVersion)
      throw new ConflictError('The project changed while you were reviewing. Review the change again.');
    const blocker = check.blockers[0];
    if (blocker) throw new ConflictError(BLOCKER_TEXT[blocker.code]);
    if (check.confirmationRequired && !check.owner)
      throw new AccessDeniedError('Owner administration required');
    if (check.confirmationRequired && input.confirmed !== true)
      throw new ConflictError(
        'This project already has money recorded. Review the consequences and confirm the change.',
      );
    const issuer = check.issuer.required
      ? check.issuer.choices.find((choice) => choice.id === input.legalEntityId)
      : undefined;
    if (check.issuer.required && !issuer?.usable)
      throw new ValidationError(`Choose an issuing company that invoices in ${target}`);
    let taxProfileId: string | null = null;
    if (check.tax.needed) {
      if (input.taxProfileId === undefined)
        throw new ValidationError(`Choose a tax profile in ${target}, or no tax`);
      if (input.taxProfileId !== null) {
        const profile = check.tax.choices.find((choice) => choice.id === input.taxProfileId);
        if (!profile || (profile.legalEntityId !== null && profile.legalEntityId !== issuer?.id))
          throw new ValidationError(
            'Choose an active tax profile of the issuing company in the new currency',
          );
        taxProfileId = profile.id;
      }
    }
    const sqlite = context.sqlite;
    const principal = context.principal;
    const timestamp = new Date().toISOString();
    const reason = `Invoice currency changed from ${check.current} to ${target} on New invoice`;

    // 0. Owner path: open drafts / unnumbered approved invoices are discarded (their hours and
    //    receipts return to "not invoiced"), then unbilled receipts lose their old-currency
    //    project amounts. Issued invoices are never touched. Unissued invoices that cannot be
    //    discarded (number, kept PDF, payment...) are kept as they are, with their hours and
    //    receipts, in the old currency; the new currency starts after their last day.
    let discarded = 0;
    let cleared = 0;
    if (check.confirmationRequired) {
      const open = sqlite
        .prepare(`SELECT id,version FROM invoice WHERE project_id=? AND state IN ${OPEN_STATES} ORDER BY created_at,id`)
        .all(input.projectId) as Array<{ id: string; version: number }>;
      for (const invoice of open) {
        if (kept.has(invoice.id)) continue;
        try {
          context.repository.deleteInvoice(principal, invoice.id, `${reason}: discarded, rebuild in ${target}`, Number(invoice.version));
        } catch (error) {
          throw new ConflictError(
            `An open invoice of this project changed while you were reviewing. Review the change again. (${error instanceof Error ? error.message : 'locked'})`,
          );
        }
        discarded += 1;
      }
      const receipts = (
        sqlite.prepare(projectedReceiptsSql(context, [...kept])).all(input.projectId) as Array<{ id: string }>
      ).map((row) => row.id);
      const clear = sqlite.prepare(
        `UPDATE expense SET project_currency_amount_minor=NULL,billing_amount_minor=NULL,fx_rate_bps=NULL,
           updated_at=?,version=version+1 WHERE id=? AND invoice_id IS NULL`,
      );
      for (const id of receipts) clear.run(timestamp, id);
      cleared = receipts.length;
      const left = count(context, `SELECT COUNT(*) n FROM (${projectedReceiptsSql(context, [...kept])})`, input.projectId);
      if (left)
        throw new ConflictError(
          'A receipt of this project keeps its converted amount in an edited version. Review it in Money › Currency conversions first.',
        );
    }

    // 1. Pay stays in the old currency: NULL means "project currency", so pin it first.
    const unpinned = sqlite
      .prepare(
        'SELECT id,user_id FROM project_member WHERE project_id=? AND pay_currency IS NULL ORDER BY user_id,id',
      )
      .all(input.projectId) as Array<{ id: string; user_id: string }>;
    const pin = sqlite.prepare('UPDATE project_member SET pay_currency=?,updated_at=? WHERE id=?');
    for (const workerId of new Set(unpinned.map((row) => row.user_id))) {
      const rows = unpinned.filter((row) => row.user_id === workerId);
      for (const row of rows) pin.run(check.current, timestamp, row.id);
      recordAuditEvent(sqlite, principal, 'assignment.pay_currency_set', 'project_member', rows[0]!.id, {
        projectId: input.projectId,
        workerId,
        projectCurrency: target,
        projectMemberIds: rows.map((row) => row.id),
        before: { payCurrency: check.current },
        after: { payCurrency: check.current },
        reason: `${reason}: pay keeps ${check.current}`,
      });
    }

    // 2. The project currency.
    const changed = sqlite
      .prepare(
        'UPDATE project SET currency=?,updated_at=?,version=version+1 WHERE id=? AND version=? AND currency=?',
      )
      .run(target, timestamp, input.projectId, input.expectedProjectVersion, check.current);
    if (Number(changed.changes) !== 1)
      throw new ConflictError('The project changed while you were reviewing. Review the change again.');
    recordAuditEvent(sqlite, principal, 'project.update', 'project', input.projectId, {
      projectId: input.projectId,
      before: { currency: check.current },
      after: { currency: target },
      reason,
    });

    // 3. The issuing company's record in the new currency and the day the new currency applies
    //    from (money recorded: after the last invoiced day, never before the record starts).
    const revision = issuer
      ? (sqlite
          .prepare(
            `SELECT r.revision_id,r.effective_from FROM legal_entity_revision_bridge b
               JOIN legal_entity_revision r ON r.revision_id=b.canonical_revision_id
              WHERE b.legacy_legal_entity_id=? AND r.base_currency=? AND r.effective_to IS NULL
              ORDER BY r.effective_from DESC,r.revision_number DESC LIMIT 1`,
          )
          .get(issuer.id, target) as { revision_id: string; effective_from: string } | undefined)
      : undefined;
    if (issuer && !revision) throw new ValidationError(BLOCKER_TEXT.no_issuer);
    const assignments = sqlite
      .prepare(
        `SELECT assignment_id,effective_from,effective_to FROM effective_project_legal_entity_assignment
          WHERE project_id=? ORDER BY effective_from`,
      )
      .all(input.projectId) as Array<{ assignment_id: string; effective_from: string; effective_to: string | null }>;
    const firstFrom = assignments[0]?.effective_from.slice(0, 10) ?? null;
    const start =
      check.confirmationRequired && revision
        ? [check.consequences.appliesFrom ?? firstFrom ?? revision.effective_from.slice(0, 10), revision.effective_from.slice(0, 10)]
            .sort()
            .at(-1)!
        : null;

    // 4. Every enabled stream moves to the new currency, issuer and tax profile. A stream that
    //    invoices already point to is superseded from `start` instead (a new stream with the same
    //    terms), so those invoices keep their issuer and tax profile for credit notes and packs.
    const streams = sqlite
      .prepare(
        `SELECT * FROM billing_rule WHERE project_id=? AND enabled=1
          ORDER BY CASE stream_type WHEN 'labor' THEN 0 ELSE 1 END,effective_from`,
      )
      .all(input.projectId) as Row[];
    const updateRule = sqlite.prepare(
      'UPDATE billing_rule SET currency=?,legal_entity_id=?,tax_profile_id=?,updated_at=?,version=version+1 WHERE id=?',
    );
    const optional = (value: unknown) =>
      value === null || value === undefined || value === '' ? undefined : String(value);
    for (const stream of streams) {
      const id = String(stream.id);
      const nextTax = stream.tax_profile_id ? taxProfileId : null;
      const referenced = Boolean(sqlite.prepare('SELECT 1 FROM invoice WHERE billing_rule_id=? LIMIT 1').get(id));
      if (start && stream.effective_to && String(stream.effective_to) < start) continue;
      if (start && referenced && String(stream.effective_from) < start) {
        const created = context.repository.createBillingRule(principal, {
          projectId: input.projectId,
          legalEntityId: issuer!.id,
          streamType: String(stream.stream_type) as 'labor' | 'expense' | 'milestone' | 'other',
          includeExpenses: Number(stream.include_expenses) === 1,
          cadenceType: String(stream.cadence_type),
          anchorDate: optional(stream.anchor_date),
          ...(nextTax ? { taxProfileId: nextTax } : {}),
          currency: target as never,
          effectiveFrom: start,
          templateId: optional(stream.template_id),
          recipientEmail: optional(stream.recipient_email),
          ...(stream.payment_terms_days != null ? { paymentTermsDays: Number(stream.payment_terms_days) } : {}),
          pastDueNotice: optional(stream.past_due_notice),
          poNumberOverride: optional(stream.po_number_override),
          semiMonthlyRule: optional(stream.semi_monthly_rule),
          groupingMode: optional(stream.grouping_mode),
          ...(stream.included_minutes != null ? { includedMinutes: Number(stream.included_minutes) } : {}),
          ...(stream.monthly_cutoff_day ? { monthlyCutoffDay: Number(stream.monthly_cutoff_day) } : {}),
          autoGenerateDraft: Number(stream.auto_generate_draft) === 1,
          billingContactId: optional(stream.billing_contact_id),
          ...(stream.fixed_amount_minor != null ? { fixedAmountMinor: BigInt(String(stream.fixed_amount_minor)) } : {}),
        });
        recordAuditEvent(sqlite, principal, 'billing_rule.update', 'billing_rule', id, {
          projectId: input.projectId,
          before: { currency: stream.currency, effectiveTo: stream.effective_to ?? null },
          after: { currency: stream.currency, effectiveTo: shiftDay(start, -1), successorRuleId: created.id },
          reason: `${reason}: invoices in ${check.current} keep this stream; ${target} from ${start}`,
        });
        continue;
      }
      updateRule.run(target, issuer!.id, nextTax, timestamp, id);
      recordAuditEvent(sqlite, principal, 'billing_rule.update', 'billing_rule', id, {
        projectId: input.projectId,
        before: {
          currency: stream.currency,
          legalEntityId: stream.legal_entity_id,
          taxProfileId: stream.tax_profile_id,
        },
        after: { currency: target, legalEntityId: issuer!.id, taxProfileId: nextTax },
        reason,
      });
    }

    // 5. Issuing authority.
    let newFrom: string | null = null;
    if (issuer && revision) {
      if (!check.confirmationRequired) {
        // Nothing recorded yet: the unused authority is replaced from its own start.
        for (const assignment of assignments)
          context.v3.replaceUnusedProjectIssuingAuthority(principal, {
            originalAssignmentId: assignment.assignment_id,
            legalEntityRevisionId: revision.revision_id,
            reason,
            idempotencyKey: `stream-currency:${target}:${assignment.assignment_id}`.slice(0, 240),
          });
        if (!assignments.length) ensureProjectIssuer(context, input.projectId, issuer.id, target, false);
      } else if (assignments.length && start) {
        // Money recorded: the old authority ends after the last invoiced day; history keeps it.
        const end = sqlite.prepare(
          `INSERT INTO project_legal_entity_assignment_end(assignment_id,project_id,effective_to,from_currency,to_currency,reason,principal_id,created_at)
           VALUES(?,?,?,?,?,?,?,?)`,
        );
        for (const assignment of assignments) {
          if (assignment.effective_to && assignment.effective_to.slice(0, 10) < start) continue;
          const own = assignment.effective_from.slice(0, 10);
          const endOn = own <= shiftDay(start, -1) ? shiftDay(start, -1) : shiftDay(own, -1);
          end.run(assignment.assignment_id, input.projectId, endOn, check.current, target, reason, principal.userId, timestamp);
        }
        context.v3.assignCanonicalLegalEntityToProject(principal, {
          projectId: input.projectId,
          legalEntityRevisionId: revision.revision_id,
          effectiveFrom: start,
          reason,
          idempotencyKey: `stream-currency:${input.projectId}:${target}:${start}`.slice(0, 240),
        });
        newFrom = start;
      } else ensureProjectIssuer(context, input.projectId, issuer.id, target, false);
    }

    if (check.confirmationRequired)
      recordAuditEvent(sqlite, principal, 'project.currency_change', 'project', input.projectId, {
        projectId: input.projectId,
        before: { currency: check.current },
        after: { currency: target, legalEntityId: issuer?.id ?? null, taxProfileId, appliesFrom: newFrom },
        confirmed: true,
        shownToOwner: {
          issuedInvoices: check.consequences.issuedInvoices,
          issuedTotals: check.consequences.issuedTotals,
          openInvoices: check.consequences.openInvoices,
          keptOpenInvoices: check.consequences.lockedOpenInvoices.map((row) => row.id),
          unbilledReceipts: check.consequences.unbilledReceipts,
          billedReceipts: check.consequences.billedReceipts,
          settlements: check.consequences.settlements,
          periodsInProgress: check.consequences.periodsInProgress,
          financialRecords: check.consequences.financialRecords,
          strandedHours: check.consequences.strandedHours,
          strandedReceipts: check.consequences.strandedReceipts,
        },
        discardedInvoices: discarded,
        clearedReceipts: cleared,
        reason,
      });
    return {
      projectId: input.projectId,
      currency: target,
      previousCurrency: check.current,
      streams: streams.length,
      discardedInvoices: discarded,
      clearedReceipts: cleared,
      appliesFrom: newFrom,
    };
  });
}
