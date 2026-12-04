import type { DatabaseSync } from 'node:sqlite';
import type { Principal } from '@ja/domain';
import { assertActiveAccount, assertLiveSession } from '../../core/authorization.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { V3Repository } from '../../v3-repository.ts';
import { groupCopyWithAuditedSource } from './issuer-group.ts';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';

/**
 * Owner request 2026-12-04 (plan 04-invoicing.md 1.2, master plan N1): an invoice issuer row
 * (`legal_entity`, one currency per row) can issue only with a canonical legal-entity revision,
 * its bridge row and a project assignment to that revision. "Add a currency" copies made the row
 * but none of those, so JA-EUR could be chosen in billing setup and then never issue.
 *
 * `ensureIssuerReady` creates whatever is missing through the existing finance command path
 * (`createCanonicalLegalEntityRevision`, `assignCanonicalLegalEntityToProject`), so command ids,
 * identity manifest, hash evidence and the reviewed audit actions are written exactly as the
 * "Issuing authority revision" form writes them:
 *  - revision: `canonical_legal_entity.configure`
 *  - bridge:   `legal_entity_revision_bridge.create`
 *  - project:  `project_legal_entity.assign`
 * It never changes an existing revision or assignment and never matches issuers by name: the
 * identity is copied from the source issuer named in the copy's own `legal_entity.create` audit
 * event, or from one the caller names. Nothing created means nothing audited.
 */
export type IssuerReadyInput = Readonly<{
  legalEntityId: string;
  /** Also make sure this project is assigned to the issuer (billing setup save). */
  projectId?: string;
  /** The date the project assignment must cover; default: the project start date. */
  effectiveFrom?: string;
  /** The issuer whose canonical identity is copied when the copy's audit event names none. */
  sourceLegalEntityId?: string;
}>;

export type IssuerReadyCreated = Readonly<{
  revision: boolean;
  bridge: boolean;
  assignment: boolean;
}>;

export type IssuerReadyResult =
  | Readonly<{
      status: 'ready';
      legalEntityId: string;
      currency: string;
      revisionId: string;
      assignmentId: string | null;
      created: IssuerReadyCreated;
    }>
  | Readonly<{
      /** No canonical identity to copy: the screen asks once which company to copy from. */
      status: 'needs_source';
      legalEntityId: string;
      currency: string;
      revisionId: null;
      assignmentId: null;
      created: IssuerReadyCreated;
    }>;

/** Shown when a project already invoices from another company in the period. */
export const ISSUER_ASSIGNMENT_CONFLICT =
  'This project already invoices from another company in this period.';

const NOTHING_CREATED: IssuerReadyCreated = { revision: false, bridge: false, assignment: false };

type EntityRow = { id: string; code: string; legal_name: string; currency: string; status: string };
type RevisionRow = {
  revision_id: string;
  series_id: string;
  legal_name: string;
  tax_identifier: string;
  registration_identifier: string | null;
  address_line1: string;
  address_line2: string | null;
  locality: string;
  region: string | null;
  postal_code: string;
  country_code: string;
  timezone: string;
  effective_from: string;
  effective_to: string | null;
};

const dayAfter = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function assertIssuerManager(sqlite: DatabaseSync, principal: Principal): void {
  assertActiveAccount(sqlite, principal, AccessDeniedError);
  if (principal.role !== 'owner_admin' && principal.role !== 'finance_admin')
    throw new AccessDeniedError('Finance role required');
  assertLiveSession(sqlite, principal, AccessDeniedError);
}

function deployment(sqlite: DatabaseSync): { tenant_id: string; deployment_id: string } {
  const row = sqlite
    .prepare('SELECT tenant_id,deployment_id FROM deployment_identity WHERE singleton=1')
    .get() as { tenant_id: string; deployment_id: string } | undefined;
  if (!row) throw new ValidationError('Deployment identity is not configured');
  return row;
}

function bridgedRevision(
  sqlite: DatabaseSync,
  scope: { tenant_id: string; deployment_id: string },
  legalEntityId: string,
): (RevisionRow & { bridge_id: string }) | undefined {
  return sqlite
    .prepare(
      `SELECT b.bridge_id,r.revision_id,r.series_id,r.legal_name,r.tax_identifier,
              r.registration_identifier,r.address_line1,r.address_line2,r.locality,r.region,
              r.postal_code,r.country_code,r.timezone,r.effective_from,r.effective_to
         FROM legal_entity_revision_bridge b
         JOIN legal_entity_revision r ON r.revision_id=b.canonical_revision_id
        WHERE b.tenant_id=? AND b.deployment_id=? AND b.legacy_legal_entity_id=?`,
    )
    .get(scope.tenant_id, scope.deployment_id, legalEntityId) as
    | (RevisionRow & { bridge_id: string })
    | undefined;
}

/** The source issuer recorded by "Add a currency" on the copy's creation audit event. */
function auditedSourceIssuer(sqlite: DatabaseSync, legalEntityId: string): string | null {
  const row = sqlite
    .prepare(
      `SELECT json_extract(details_json,'$.sourceLegalEntityId') source
         FROM audit_event
        WHERE action='legal_entity.create' AND entity_type='legal_entity' AND entity_id=?
          AND json_valid(details_json)
        ORDER BY occurred_at DESC,id DESC LIMIT 1`,
    )
    .get(legalEntityId) as { source: unknown } | undefined;
  return typeof row?.source === 'string' && row.source ? row.source : null;
}

/** The source issuer's current canonical identity (latest revision of its bridged series). */
function sourceIdentity(
  sqlite: DatabaseSync,
  scope: { tenant_id: string; deployment_id: string },
  sourceLegalEntityId: string,
): RevisionRow | undefined {
  const bridged = bridgedRevision(sqlite, scope, sourceLegalEntityId);
  if (!bridged) return undefined;
  return sqlite
    .prepare(
      `SELECT revision_id,series_id,legal_name,tax_identifier,registration_identifier,
              address_line1,address_line2,locality,region,postal_code,country_code,timezone,
              effective_from,effective_to
         FROM legal_entity_revision WHERE series_id=? ORDER BY revision_number DESC LIMIT 1`,
    )
    .get(bridged.series_id) as RevisionRow | undefined;
}

/**
 * Makes an invoice issuer able to issue: canonical revision + bridge when missing and, with
 * `projectId`, the project assignment. Idempotent: a second call creates nothing.
 */
export function ensureIssuerReady(
  sqlite: DatabaseSync,
  principal: Principal,
  input: IssuerReadyInput,
): IssuerReadyResult {
  assertIssuerManager(sqlite, principal);
  return runImmediateTransaction(sqlite, 'issuer-readiness', () => {
    const entity = sqlite
      .prepare('SELECT id,code,legal_name,currency,status FROM legal_entity WHERE id=?')
      .get(input.legalEntityId) as EntityRow | undefined;
    if (!entity) throw new ValidationError('Invoice issuer not found');
    if (entity.status !== 'active')
      throw new ValidationError('An archived invoice issuer cannot be set up');
    // Plan 04 1.4: an older "Add a currency" copy joins the company of the source its own
    // creation audit event names (never by name; never after an owner grouping choice).
    groupCopyWithAuditedSource(
      sqlite,
      principal,
      entity.id,
      auditedSourceIssuer(sqlite, entity.id),
    );
    const currency = entity.currency.toUpperCase();
    const scope = deployment(sqlite);
    const v3 = new V3Repository(sqlite);
    let created = { ...NOTHING_CREATED };

    let revision = bridgedRevision(sqlite, scope, entity.id);
    if (!revision) {
      const sourceId = input.sourceLegalEntityId ?? auditedSourceIssuer(sqlite, entity.id);
      const source =
        sourceId && sourceId !== entity.id ? sourceIdentity(sqlite, scope, sourceId) : undefined;
      if (!source)
        return {
          status: 'needs_source',
          legalEntityId: entity.id,
          currency,
          revisionId: null,
          assignmentId: null,
          created,
        };
      const sourceCode =
        (
          sqlite.prepare('SELECT code FROM legal_entity WHERE id=?').get(sourceId) as
            | { code: string }
            | undefined
        )?.code ?? sourceId;
      const result = v3.createCanonicalLegalEntityRevision(principal, {
        legacyLegalEntityId: entity.id,
        effectiveFrom: source.effective_from,
        ...(source.effective_to ? { effectiveTo: source.effective_to } : {}),
        legalName: source.legal_name,
        taxIdentifier: source.tax_identifier,
        ...(source.registration_identifier
          ? { registrationIdentifier: source.registration_identifier }
          : {}),
        addressLine1: source.address_line1,
        ...(source.address_line2 ? { addressLine2: source.address_line2 } : {}),
        locality: source.locality,
        ...(source.region ? { region: source.region } : {}),
        postalCode: source.postal_code,
        countryCode: source.country_code,
        baseCurrency: currency,
        timezone: source.timezone,
        reason: `Invoice issuer ${entity.code} (${currency}) uses the company identity of ${sourceCode}`,
        idempotencyKey: `issuer-ready:${entity.id}`,
      });
      revision = bridgedRevision(sqlite, scope, entity.id);
      if (!revision) throw new ConflictError('The invoice issuer bridge was not created');
      created = { ...created, revision: !result.idempotent, bridge: true };
    }

    let assignmentId: string | null = null;
    if (input.projectId) {
      const project = sqlite
        .prepare('SELECT id,currency,start_date FROM project WHERE id=?')
        .get(input.projectId) as
        | { id: string; currency: string; start_date: string | null }
        | undefined;
      if (!project) throw new ValidationError('Project not found');
      if (project.currency.toUpperCase() !== currency)
        throw new ValidationError('The invoice issuer must use the project currency');
      const today = new Date().toISOString().slice(0, 10);
      const start = project.start_date ?? input.effectiveFrom ?? today;
      // The date that must be covered, and the earliest date the assignment can start.
      let anchor = input.effectiveFrom ?? start;
      if (anchor < revision.effective_from) anchor = revision.effective_from;
      let from = start < anchor ? start : anchor;
      if (from < revision.effective_from) from = revision.effective_from;
      const overlapping = sqlite
        .prepare(
          `SELECT a.assignment_id,a.effective_from,a.effective_to,r.series_id
             FROM effective_project_legal_entity_assignment a
             JOIN legal_entity_revision r ON r.revision_id=a.legal_entity_revision_id
            WHERE a.project_id=? AND a.tenant_id=? AND a.deployment_id=?
              AND COALESCE(a.effective_to,'9999-12-31')>=?
            ORDER BY a.effective_from`,
        )
        .all(project.id, scope.tenant_id, scope.deployment_id, from) as Array<{
        assignment_id: string;
        effective_from: string;
        effective_to: string | null;
        series_id: string;
      }>;
      const covering = overlapping.find(
        (row) => row.effective_from <= anchor && (row.effective_to ?? '9999-12-31') >= anchor,
      );
      if (covering) {
        if (covering.series_id !== revision.series_id)
          throw new ConflictError(ISSUER_ASSIGNMENT_CONFLICT);
        assignmentId = covering.assignment_id;
      } else {
        if (overlapping.some((row) => row.effective_from > anchor))
          throw new ConflictError(ISSUER_ASSIGNMENT_CONFLICT);
        // Earlier, closed assignments stay as they are: start the day after the last one.
        for (const row of overlapping)
          if (row.effective_to && row.effective_to >= from) from = dayAfter(row.effective_to);
        const assignment = v3.assignCanonicalLegalEntityToProject(principal, {
          projectId: project.id,
          legalEntityRevisionId: revision.revision_id,
          effectiveFrom: from,
          ...(revision.effective_to ? { effectiveTo: revision.effective_to } : {}),
          reason: `Billing setup issues invoices from ${entity.code} (${currency})`,
          idempotencyKey: `issuer-ready:${project.id}:${revision.revision_id}:${from}`,
        });
        assignmentId = assignment.assignmentId;
        created = { ...created, assignment: !assignment.idempotent };
      }
    }
    return {
      status: 'ready',
      legalEntityId: entity.id,
      currency,
      revisionId: revision.revision_id,
      assignmentId,
      created,
    };
  });
}

/** True when the issuer has its canonical revision and bridge (it can be assigned and issue). */
export function issuerHasCanonicalRevision(sqlite: DatabaseSync, legalEntityId: string): boolean {
  const scope = sqlite
    .prepare('SELECT tenant_id,deployment_id FROM deployment_identity WHERE singleton=1')
    .get() as { tenant_id: string; deployment_id: string } | undefined;
  return Boolean(scope && bridgedRevision(sqlite, scope, legalEntityId));
}
