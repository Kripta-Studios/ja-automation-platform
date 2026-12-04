import type { DatabaseSync } from 'node:sqlite';
import { newId, type Principal } from '@ja/domain';
import { assertActiveAccount, assertLiveSession } from '../../core/authorization.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';

/**
 * Plan 04-invoicing.md 1.4 (R3): one company that invoices in several currencies. Each currency
 * stays its own `legal_entity` row (own settings, bank and numbering); `issuer_group_id` only
 * says which rows are the same company so Billing > Invoice issuers shows one card with a chip
 * per currency.
 *
 * The group is always explicit: "Add a currency" puts the copy in its source's group, the owner
 * can join or leave a group, and `ensureIssuerReady` groups an older copy with the source named
 * in its own creation audit event. Nothing is ever grouped by name. Every change writes
 * `legal_entity.group_set` with the group before and after.
 */

type GroupRow = {
  id: string;
  code: string;
  currency: string;
  status: string;
  issuer_group_id: string | null;
};

export type IssuerGroupChange = Readonly<{
  legalEntityId: string;
  issuerGroupId: string | null;
  changed: boolean;
}>;

export type IssuerGroupReason = 'owner' | 'add_currency' | 'add_currency_source';

function row(sqlite: DatabaseSync, id: string): GroupRow | undefined {
  return sqlite
    .prepare('SELECT id,code,currency,status,issuer_group_id FROM legal_entity WHERE id=?')
    .get(id) as GroupRow | undefined;
}

function activeRow(sqlite: DatabaseSync, id: string, label: string): GroupRow {
  const found = row(sqlite, id);
  if (!found || found.status !== 'active') throw new ValidationError(`${label} not found`);
  return found;
}

function writeGroup(
  sqlite: DatabaseSync,
  principal: Principal,
  entity: GroupRow,
  issuerGroupId: string | null,
  details: Record<string, unknown>,
): void {
  sqlite
    .prepare(
      'UPDATE legal_entity SET issuer_group_id=?,updated_at=?,version=version+1 WHERE id=? AND status=?',
    )
    .run(issuerGroupId, new Date().toISOString(), entity.id, 'active');
  recordAuditEvent(sqlite, principal, 'legal_entity.group_set', 'legal_entity', entity.id, {
    code: entity.code,
    currency: entity.currency,
    before: { issuerGroupId: entity.issuer_group_id },
    after: { issuerGroupId },
    ...details,
  });
}

/** The active row of the group that already invoices in `currency`, other than `exceptId`. */
function sameCurrencyMember(
  sqlite: DatabaseSync,
  issuerGroupId: string,
  currency: string,
  exceptId: string,
): { code: string } | undefined {
  return sqlite
    .prepare(
      `SELECT code FROM legal_entity
        WHERE issuer_group_id=? AND status='active' AND upper(currency)=upper(?) AND id<>?
        LIMIT 1`,
    )
    .get(issuerGroupId, currency, exceptId) as { code: string } | undefined;
}

/**
 * Puts `entity` in the group of `target`, giving `target` a new group first when it has none.
 * A company shows one chip per currency, so a group never holds two active rows in one currency.
 */
function joinGroup(
  sqlite: DatabaseSync,
  principal: Principal,
  entity: GroupRow,
  target: GroupRow,
  reason: IssuerGroupReason,
): IssuerGroupChange {
  if (entity.id === target.id)
    throw new ValidationError('Choose another currency of the same company');
  if (target.issuer_group_id && target.issuer_group_id === entity.issuer_group_id)
    return { legalEntityId: entity.id, issuerGroupId: entity.issuer_group_id, changed: false };
  if (target.currency.toUpperCase() === entity.currency.toUpperCase())
    throw new ConflictError(
      `This company already invoices in ${entity.currency.toUpperCase()} (issuer ${target.code})`,
    );
  if (target.issuer_group_id) {
    const clash = sameCurrencyMember(sqlite, target.issuer_group_id, entity.currency, entity.id);
    if (clash)
      throw new ConflictError(
        `This company already invoices in ${entity.currency.toUpperCase()} (issuer ${clash.code})`,
      );
  }
  const issuerGroupId = target.issuer_group_id ?? newId();
  if (!target.issuer_group_id)
    writeGroup(sqlite, principal, target, issuerGroupId, {
      reason,
      groupedWithLegalEntityId: entity.id,
      groupedWithCode: entity.code,
      createdGroup: true,
    });
  writeGroup(sqlite, principal, entity, issuerGroupId, {
    reason,
    groupedWithLegalEntityId: target.id,
    groupedWithCode: target.code,
    createdGroup: false,
  });
  return { legalEntityId: entity.id, issuerGroupId, changed: true };
}

/**
 * Owner action: the issuer `legalEntityId` is the same company as `sameCompanyAsLegalEntityId`
 * (joins its group), or, with null, its own company again (leaves its group). Idempotent: a
 * request that changes nothing writes nothing and audits nothing.
 */
export function setIssuerGroup(
  sqlite: DatabaseSync,
  principal: Principal,
  input: Readonly<{ legalEntityId: string; sameCompanyAsLegalEntityId: string | null }>,
): IssuerGroupChange {
  assertActiveAccount(sqlite, principal, AccessDeniedError);
  if (principal.role !== 'owner_admin') throw new AccessDeniedError('Owner role required');
  assertLiveSession(sqlite, principal, AccessDeniedError);
  return runImmediateTransaction(sqlite, 'issuer-group', () => {
    const entity = activeRow(sqlite, input.legalEntityId, 'Active invoice issuer');
    if (input.sameCompanyAsLegalEntityId === null) {
      if (!entity.issuer_group_id)
        return { legalEntityId: entity.id, issuerGroupId: null, changed: false };
      writeGroup(sqlite, principal, entity, null, { reason: 'owner', cleared: true });
      return { legalEntityId: entity.id, issuerGroupId: null, changed: true };
    }
    const target = activeRow(sqlite, input.sameCompanyAsLegalEntityId, 'Active invoice issuer');
    return joinGroup(sqlite, principal, entity, target, 'owner');
  });
}

/**
 * "Add a currency": the copy joins the source's group (the source gets one when it has none).
 * The caller has already authorised the copy and runs inside its transaction.
 */
export function groupCurrencyCopy(
  sqlite: DatabaseSync,
  principal: Principal,
  input: Readonly<{ sourceLegalEntityId: string; copyLegalEntityId: string }>,
): IssuerGroupChange {
  return runImmediateTransaction(sqlite, 'issuer-group', () =>
    joinGroup(
      sqlite,
      principal,
      activeRow(sqlite, input.copyLegalEntityId, 'Active invoice issuer'),
      activeRow(sqlite, input.sourceLegalEntityId, 'Active invoice issuer'),
      'add_currency',
    ),
  );
}

/**
 * Older "Add a currency" copies (made before the group existed): group the copy with the source
 * its creation audit event names. Skipped when the row was ever grouped or ungrouped before (an
 * owner choice is never undone), when the source is gone, or when the source's company already
 * has this currency. Returns null when nothing changed.
 */
export function groupCopyWithAuditedSource(
  sqlite: DatabaseSync,
  principal: Principal,
  legalEntityId: string,
  sourceLegalEntityId: string | null,
): IssuerGroupChange | null {
  if (!sourceLegalEntityId || sourceLegalEntityId === legalEntityId) return null;
  const entity = row(sqlite, legalEntityId);
  const source = row(sqlite, sourceLegalEntityId);
  if (!entity || !source || entity.status !== 'active' || source.status !== 'active') return null;
  if (entity.issuer_group_id) return null;
  const decided = sqlite
    .prepare(
      `SELECT 1 FROM audit_event WHERE action='legal_entity.group_set'
         AND entity_type='legal_entity' AND entity_id=? LIMIT 1`,
    )
    .get(entity.id);
  if (decided) return null;
  if (source.currency.toUpperCase() === entity.currency.toUpperCase()) return null;
  if (
    source.issuer_group_id &&
    sameCurrencyMember(sqlite, source.issuer_group_id, entity.currency, entity.id)
  )
    return null;
  return joinGroup(sqlite, principal, entity, source, 'add_currency_source');
}
