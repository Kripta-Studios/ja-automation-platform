import type { DatabaseSync } from 'node:sqlite';
import { canEditIssuerPayeeDetails, canManageBilling, newId, type Principal } from '@ja/domain';
import { issuerDocumentSettingsInputSchema } from '@ja/schemas';
import { assertActiveAccount, assertLiveSession } from '../../core/authorization.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { assertNotBackOffice } from '../../core/back-office-read.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { issuerPaymentDefaults } from './issuer-payment-defaults.ts';

type ErrorConstructor = new (message: string) => Error;
export type IssuerSettingsErrors = {
  access: ErrorConstructor;
  conflict: ErrorConstructor;
  validation: ErrorConstructor;
};
/** Bank and payee fields: company-wide, owner-only (decision D1), audited and notified. */
export const issuerPayeeFields = [
  'bankSwiftNumber',
  'bankAccountNumber',
  'bankName',
  'beneficiary',
  'bankAchRouting',
  'bankWireRouting',
  'bankSwiftEur',
] as const;
export const ISSUER_PAYEE_OWNER_REQUIRED =
  'Only the owner can change the bank and payee details printed on invoices.';
export const ISSUER_PAYEE_CHANGED_NOTIFICATION = 'issuer_payee_changed';

const fields = {
  bankSwiftNumber: 'bank_swift_number',
  bankAccountNumber: 'bank_account_number',
  bankName: 'bank_name',
  beneficiary: 'beneficiary',
  // Nullable since migration 0090: NULL = never saved, reads the issuer's starting value.
  bankAchRouting: 'bank_ach_routing_number',
  bankWireRouting: 'bank_wire_routing_number',
  bankSwiftEur: 'bank_swift_eur',
  companyDivision: 'company_division',
  companyPhone: 'company_phone',
  companyEmail: 'company_email',
  companyWebsite: 'company_website',
} as const;

export function readIssuerDocumentSettings(
  sqlite: DatabaseSync,
  legalEntityId: string,
  currency: string,
) {
  const issuer = sqlite
    .prepare('SELECT id,code,currency,status FROM legal_entity WHERE id=?')
    .get(legalEntityId);
  if (!issuer || issuer.currency !== currency)
    throw new Error('Issuing entity currency does not match document settings');
  return issuerSettingsRow(sqlite, issuer, legalEntityId, currency);
}

/**
 * Bank details an issuing company keeps for invoices printed in ANOTHER currency (per-invoice
 * currency conversion, fx-contract section 6): the (entity, other currency) settings row. Only
 * the bank and payee fields of such a row are used; company contact fields come from the
 * entity's own currency row.
 */
export function readIssuerOtherCurrencySettings(
  sqlite: DatabaseSync,
  legalEntityId: string,
  currency: string,
) {
  const issuer = sqlite
    .prepare('SELECT id,code,currency,status FROM legal_entity WHERE id=?')
    .get(legalEntityId);
  if (!issuer || issuer.currency === currency)
    throw new Error('Use the issuing company settings for its own currency');
  return issuerSettingsRow(sqlite, issuer, legalEntityId, currency);
}

/** The saved (entity, other currency) bank rows of one issuing company, by currency. */
export function listIssuerOtherCurrencySettings(sqlite: DatabaseSync, legalEntityId: string) {
  const issuer = sqlite.prepare('SELECT currency FROM legal_entity WHERE id=?').get(legalEntityId);
  if (!issuer) return [];
  const currencies = sqlite
    .prepare(
      `SELECT s.currency FROM issuer_document_settings s JOIN deployment_identity d
    ON d.tenant_id=s.tenant_id AND d.deployment_id=s.deployment_id AND d.singleton=1
    WHERE s.legal_entity_id=? AND s.currency<>? ORDER BY s.currency`,
    )
    .all(legalEntityId, String(issuer.currency)) as Array<{ currency: string }>;
  return currencies.map((row) => readIssuerOtherCurrencySettings(sqlite, legalEntityId, row.currency));
}

function issuerSettingsRow(
  sqlite: DatabaseSync,
  issuer: Record<string, unknown>,
  legalEntityId: string,
  currency: string,
) {
  const row = sqlite
    .prepare(
      `SELECT s.* FROM issuer_document_settings s JOIN deployment_identity d
    ON d.tenant_id=s.tenant_id AND d.deployment_id=s.deployment_id AND d.singleton=1
    WHERE s.legal_entity_id=? AND s.currency=?`,
    )
    .get(legalEntityId, currency);
  const defaults = issuerPaymentDefaults(issuer.code, currency);
  return {
    legalEntityId,
    currency,
    version: Number(row?.version ?? 0),
    ...Object.fromEntries(
      Object.entries(fields).map(([name, column]) => [
        name,
        String(row?.[column] ?? defaults[name] ?? ''),
      ]),
    ),
  } as { legalEntityId: string; currency: string; version: number } & Record<
    keyof typeof fields,
    string
  >;
}

export function issuerSettingsPresentation(
  settings: ReturnType<typeof readIssuerDocumentSettings>,
) {
  return {
    termsAndInstructions: {
      bankSwiftNumber: settings.bankSwiftNumber,
      bankAccountNumber: settings.bankAccountNumber,
      bankName: settings.bankName,
      beneficiary: settings.beneficiary,
      bankAchRouting: settings.bankAchRouting,
      bankWireRouting: settings.bankWireRouting,
      bankSwiftEur: settings.bankSwiftEur,
    },
    companyInfo: {
      division: settings.companyDivision,
      phone: settings.companyPhone,
      email: settings.companyEmail,
      website: settings.companyWebsite,
    },
  };
}

/** Keep saved draft content intact while making cached artifacts and open editors stale. */
export function invalidateDraftPresentation(
  sqlite: DatabaseSync,
  predicate: string,
  values: readonly (string | number)[],
  excludeInvoiceId = '',
) {
  return sqlite
    .prepare(
      `UPDATE invoice SET pdf_status='pending',pdf_storage_key=NULL,pdf_sha256=NULL,
    pdf_generated_at=NULL,pdf_byte_length=NULL,updated_at=?,version=version+1
    WHERE state='draft' AND id<>? AND (${predicate})
    AND EXISTS(SELECT 1 FROM deployment_identity d WHERE d.singleton=1
      AND (invoice.tenant_id IS NULL OR invoice.tenant_id=d.tenant_id)
      AND (invoice.deployment_id IS NULL OR invoice.deployment_id=d.deployment_id))
    AND NOT EXISTS(SELECT 1 FROM localized_pdf_variant v WHERE v.owner_type='invoice' AND v.owner_id=invoice.id)`,
    )
    .run(new Date().toISOString(), excludeInvoiceId, ...values).changes;
}

export function updateIssuerDocumentSettings(
  sqlite: DatabaseSync,
  principal: Principal,
  input: unknown,
  errors: IssuerSettingsErrors,
  excludeInvoiceId = '',
): { success: boolean; settings: ReturnType<typeof readIssuerDocumentSettings>; affectedDrafts: number; changedFields: string[] } {
  assertActiveAccount(sqlite, principal, errors.access);
  assertLiveSession(sqlite, principal, errors.access);
  if (!canManageBilling(principal)) throw new errors.access('Finance role required');
  // R5: issuer details are read-only for the back office (canEditIssuer).
  assertNotBackOffice(sqlite, principal, errors.access);
  const parsed = issuerDocumentSettingsInputSchema.safeParse(input);
  if (!parsed.success)
    throw new errors.validation('Check the issuing company payment and contact fields.');
  const data = parsed.data;
  return runImmediateTransaction(sqlite, 'issuer-document-settings', () => {
    assertActiveAccount(sqlite, principal, errors.access);
    assertLiveSession(sqlite, principal, errors.access);
    const role = sqlite.prepare('SELECT role FROM user WHERE id=?').get(principal.userId)?.role;
    if (role !== 'owner_admin' && role !== 'finance_admin')
      throw new errors.access('Finance role required');
    if (data.propagateTo?.length) {
      if (principal.role !== 'owner_admin' || role !== 'owner_admin')
        throw new errors.access('Only an owner can apply issuer changes to other currencies.');
      const { propagateTo, ...source } = data;
      const result = updateIssuerDocumentSettings(sqlite, principal, source, errors, excludeInvoiceId);
      const changedValues = Object.fromEntries(result.changedFields.map((field) => [
        field, result.settings[field as keyof typeof fields],
      ]));
      const seen = new Set([source.legalEntityId]);
      for (const target of propagateTo) {
        const member = sqlite.prepare(
          "SELECT 1 FROM legal_entity s JOIN legal_entity t ON t.issuer_group_id=s.issuer_group_id " +
          "WHERE s.id=? AND t.id=? AND t.currency=? AND t.status='active' AND t.currency<>s.currency",
        ).get(source.legalEntityId, target.legalEntityId, target.currency);
        if (!member || seen.has(target.legalEntityId))
          throw new errors.validation('Select each active currency of this issuer only once.');
        seen.add(target.legalEntityId);
        const saved = updateIssuerDocumentSettings(sqlite, principal, { ...target, ...changedValues }, errors);
        result.affectedDrafts += saved.affectedDrafts;
      }
      return result;
    }
    const issuer = sqlite
      .prepare("SELECT id,currency FROM legal_entity WHERE id=? AND status='active'")
      .get(data.legalEntityId);
    if (!issuer) throw new errors.validation('Active issuing company with matching currency required');
    // Bank details in another currency (an invoice of this company printed in AED, for example):
    // owner only, bank and payee fields only.
    const otherCurrency = issuer.currency !== data.currency;
    if (otherCurrency && role !== 'owner_admin') throw new errors.access(ISSUER_PAYEE_OWNER_REQUIRED);
    const before = otherCurrency
      ? readIssuerOtherCurrencySettings(sqlite, data.legalEntityId, data.currency)
      : readIssuerDocumentSettings(sqlite, data.legalEntityId, data.currency);
    if (before.version !== data.expectedVersion)
      throw new errors.conflict(
        'The issuing company payment or contact settings changed. Refresh before saving.',
      );
    const after = { ...before };
    for (const name of Object.keys(fields) as Array<keyof typeof fields>)
      if (
        data[name] !== undefined &&
        (!otherCurrency || (issuerPayeeFields as readonly string[]).includes(name))
      )
        after[name] = data[name]!;
    const changed = (Object.keys(fields) as Array<keyof typeof fields>).filter(
      (name) => after[name] !== before[name],
    );
    if (!changed.length)
      return { success: true, settings: before, affectedDrafts: 0, changedFields: [] as string[] };
    const payeeChanged = changed.filter((name) =>
      (issuerPayeeFields as readonly string[]).includes(name),
    );
    if (payeeChanged.length && !canEditIssuerPayeeDetails({ role: role as Principal['role'] }))
      throw new errors.access(ISSUER_PAYEE_OWNER_REQUIRED);
    const deployment = sqlite
      .prepare('SELECT tenant_id,deployment_id FROM deployment_identity WHERE singleton=1')
      .get();
    if (!deployment) throw new errors.validation('Deployment identity is not configured');
    const timestamp = new Date().toISOString();
    const values = (Object.keys(fields) as Array<keyof typeof fields>).map((name) => after[name]);
    if (before.version === 0) {
      sqlite
        .prepare(
          `INSERT INTO issuer_document_settings(tenant_id,deployment_id,legal_entity_id,currency,
        ${Object.values(fields).join(',')},version,created_at,updated_at,updated_by)
        VALUES(?,?,?,?,${Object.values(fields)
          .map(() => '?')
          .join(',')},1,?,?,?)`,
        )
        .run(
          String(deployment.tenant_id),
          String(deployment.deployment_id),
          data.legalEntityId,
          data.currency,
          ...values,
          timestamp,
          timestamp,
          principal.userId,
        );
    } else {
      const result = sqlite
        .prepare(
          `UPDATE issuer_document_settings SET ${Object.values(fields)
            .map((column) => `${column}=?`)
            .join(',')},
        version=version+1,updated_at=?,updated_by=? WHERE tenant_id=? AND deployment_id=? AND legal_entity_id=? AND currency=? AND version=?`,
        )
        .run(
          ...values,
          timestamp,
          principal.userId,
          String(deployment.tenant_id),
          String(deployment.deployment_id),
          data.legalEntityId,
          data.currency,
          before.version,
        );
      if (result.changes !== 1)
        throw new errors.conflict(
          'The issuing company payment or contact settings changed. Refresh before saving.',
        );
    }
    after.version += 1;
    const affectedDrafts = invalidateDraftPresentation(
      sqlite,
      'currency=? AND billing_rule_id IN (SELECT id FROM billing_rule WHERE legal_entity_id=?)',
      [data.currency, data.legalEntityId],
      excludeInvoiceId,
    );
    recordAuditEvent(
      sqlite,
      principal,
      'issuer_document_settings.update',
      'issuer_document_settings',
      `${data.legalEntityId}:${data.currency}`,
      { before, after, changedFields: changed, payeeChanged, affectedDrafts },
    );
    if (payeeChanged.length) {
      // Security notice: every owner sees in-app that the payee details changed (and by whom
      // in the audit log), including the owner who made the change.
      const owners = sqlite
        .prepare("SELECT id FROM user WHERE role='owner_admin' AND status='active'")
        .all() as Array<{ id: string }>;
      const subjectId = `${data.legalEntityId}:${data.currency}:v${after.version}`;
      for (const owner of owners)
        sqlite
          .prepare(
            'INSERT OR IGNORE INTO notification(id,user_id,kind,subject_id,created_at) VALUES(?,?,?,?,?)',
          )
          .run(newId(), owner.id, ISSUER_PAYEE_CHANGED_NOTIFICATION, subjectId, timestamp);
    }
    return { success: true, settings: after, affectedDrafts: Number(affectedDrafts), changedFields: changed as string[] };
  });
}

type IssuerInterval = Record<string, unknown> & {
  revision_id: string;
  assignment_from: string;
  assignment_to: string | null;
  effective_from: string;
  effective_to: string | null;
};
function issuerIntervals(
  sqlite: DatabaseSync,
  projectId: string,
  legalEntityId: string,
  currency: string,
  periodStart: string,
  periodEnd: string,
): IssuerInterval[] {
  return sqlite
    .prepare(
      `SELECT rev.*,bridge.legacy_legal_entity_id,a.effective_from assignment_from,a.effective_to assignment_to
    FROM effective_project_legal_entity_assignment a JOIN legal_entity_revision rev ON rev.revision_id=a.legal_entity_revision_id
    JOIN legal_entity_revision genesis ON genesis.series_id=rev.series_id AND genesis.predecessor_revision_id IS NULL
    JOIN legal_entity_revision_bridge bridge ON bridge.canonical_revision_id=genesis.revision_id
    JOIN deployment_identity d ON d.singleton=1 AND d.tenant_id=a.tenant_id AND d.deployment_id=a.deployment_id
      AND d.tenant_id=rev.tenant_id AND d.deployment_id=rev.deployment_id
      AND d.tenant_id=bridge.tenant_id AND d.deployment_id=bridge.deployment_id
    WHERE a.project_id=? AND bridge.legacy_legal_entity_id=? AND rev.base_currency=?
      AND a.effective_from<=? AND (a.effective_to IS NULL OR a.effective_to>=?)
      AND rev.effective_from<=? AND (rev.effective_to IS NULL OR rev.effective_to>=?)
    ORDER BY rev.revision_number DESC,a.effective_from,a.assignment_id`,
    )
    .all(
      projectId,
      legalEntityId,
      currency,
      periodEnd,
      periodStart,
      periodEnd,
      periodStart,
    ) as IssuerInterval[];
}
const followingDay = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const precedingDay = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** Adjacent assignments of the same reviewed revision provide continuous authority.
 * Gaps, different revisions, currencies and deployment identities never merge. */
export function resolveInvoiceIssuerAuthority(
  sqlite: DatabaseSync,
  projectId: string,
  legalEntityId: string,
  currency: string,
  periodStart: string,
  periodEnd: string,
) {
  const candidates = issuerIntervals(
    sqlite,
    projectId,
    legalEntityId,
    currency,
    periodStart,
    periodEnd,
  ).filter(
    (row) =>
      row.effective_from <= periodStart && (!row.effective_to || row.effective_to >= periodEnd),
  );
  for (const revisionId of new Set(candidates.map((row) => row.revision_id))) {
    const intervals = candidates.filter((row) => row.revision_id === revisionId);
    let cursor = periodStart;
    for (const interval of intervals) {
      if (interval.assignment_from > cursor) break;
      const end = interval.assignment_to ?? '9999-12-31';
      if (end < cursor) continue;
      if (end >= periodEnd) return intervals[0];
      cursor = followingDay(end);
    }
  }
  return undefined;
}

/** Safe date-only diagnostics; call only after invoice finance authorization. */
export function invoiceIssuerCoverageIssue(
  sqlite: DatabaseSync,
  projectId: string,
  legalEntityId: string,
  currency: string,
  periodStart: string,
  periodEnd: string,
) {
  const intervals = issuerIntervals(
    sqlite,
    projectId,
    legalEntityId,
    currency,
    periodStart,
    periodEnd,
  )
    .map((row) => ({
      start: row.assignment_from > row.effective_from ? row.assignment_from : row.effective_from,
      end:
        (row.assignment_to ?? '9999-12-31') < (row.effective_to ?? '9999-12-31')
          ? (row.assignment_to ?? '9999-12-31')
          : (row.effective_to ?? '9999-12-31'),
    }))
    .filter((row) => row.end >= row.start)
    .sort((a, b) => a.start.localeCompare(b.start));
  let cursor = periodStart;
  for (const interval of intervals) {
    if (interval.end < cursor) continue;
    if (interval.start > cursor)
      return {
        kind: 'gap',
        missingFrom: cursor,
        missingTo: interval.start > periodEnd ? periodEnd : precedingDay(interval.start),
      } as const;
    if (interval.end >= periodEnd) return { kind: 'revision_change' } as const;
    cursor = followingDay(interval.end);
  }
  return { kind: 'gap', missingFrom: cursor, missingTo: periodEnd } as const;
}

/**
 * The project PO changed: billing streams whose PO override is just a copy of the previous
 * project PO (stream setup used to prefill it) follow the project again instead of printing
 * the stale reference. Streams with their own, different PO keep it. Open drafts are marked
 * stale so their preview/PDF is rebuilt; issued invoices are snapshots and never change.
 */
export function releaseCopiedStreamPurchaseOrders(
  sqlite: DatabaseSync,
  principal: Principal,
  projectId: string,
  previousPo: string | null | undefined,
): number {
  const previous = typeof previousPo === 'string' ? previousPo.trim() : '';
  if (!previous) return 0;
  const rules = sqlite
    .prepare(
      `SELECT id,po_number_override FROM billing_rule WHERE project_id=? AND TRIM(po_number_override)=?`,
    )
    .all(projectId, previous) as Array<{ id: string; po_number_override: string }>;
  const timestamp = new Date().toISOString();
  for (const rule of rules) {
    sqlite
      .prepare(
        'UPDATE billing_rule SET po_number_override=NULL,updated_at=?,version=version+1 WHERE id=?',
      )
      .run(timestamp, rule.id);
    recordAuditEvent(sqlite, principal, 'billing_rule.update', 'billing_rule', rule.id, {
      projectId,
      before: { poNumberOverride: rule.po_number_override },
      after: { poNumberOverride: null },
      reason: 'Project PO changed: the stream follows the project PO again',
    });
  }
  if (rules.length) invalidateDraftPresentation(sqlite, 'project_id=?', [projectId]);
  return rules.length;
}

/**
 * The payment block of a draft follows the current issuer settings (final verify 2026-11-26:
 * drafts saved before the bank-field change mixed the old SWIFT/account with the new routing
 * defaults). Bank and payee lines cannot be changed per draft (D1), so the copy a draft saved
 * is only a cache. Only a payee field this draft explicitly overrides (listed in its
 * `draftOnlyOverrides`) is kept, and the draft then reads as out of date.
 */
export function draftTermsWithoutStalePayee(
  snapshotTerms: unknown,
  draftOnlyOverrides: unknown,
): Record<string, unknown> {
  if (!snapshotTerms || typeof snapshotTerms !== 'object' || Array.isArray(snapshotTerms)) return {};
  const explicit = new Set(Array.isArray(draftOnlyOverrides) ? draftOnlyOverrides.map(String) : []);
  return Object.fromEntries(
    Object.entries(snapshotTerms as Record<string, unknown>).filter(
      ([name]) => !(issuerPayeeFields as readonly string[]).includes(name) || explicit.has(name),
    ),
  );
}

export type ProjectIdentity = Readonly<{ name?: unknown; number?: unknown; alias?: unknown }>;

/**
 * A purchase order value as it may be printed. A project name or number typed into a PO
 * field is not a purchase order (audit T11: "PURCHASE NO. BBS Mexico"): the composer shows
 * "No PO number" for it, so new issues, versions and previews must not print it either.
 */
export function purchaseReferenceOrNull(
  value: unknown,
  project: ProjectIdentity | null | undefined,
): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text === '—') return null;
  const identity = [project?.name, project?.number, project?.alias]
    .map((part) => (typeof part === 'string' ? part.trim().toLocaleLowerCase() : ''))
    .filter(Boolean);
  return identity.includes(text.toLocaleLowerCase()) ? null : text;
}

export function effectivePurchaseReference(
  stream: unknown,
  project: unknown,
  client: unknown = null,
  identity?: ProjectIdentity,
): string | null {
  for (const value of [stream, project, client]) {
    const reference = identity
      ? purchaseReferenceOrNull(value, identity)
      : typeof value === 'string' && value.trim()
        ? value.trim()
        : null;
    if (reference) return reference;
  }
  return null;
}
