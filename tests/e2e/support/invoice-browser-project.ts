import { randomUUID } from 'node:crypto';
import type { TestInfo } from '@playwright/test';
import { createDatabase, PortalRepository, V3Repository } from '@ja/database';
import { e2eCredentials, e2eLifecycleFixturesFor } from '../auth.js';
import { readE2EFixturePointer } from '../environment.js';
import { liveSessionPrincipal } from './live-session.js';
function freshProject(info: TestInfo, tag: string, index: number) {
  const db = createDatabase(readE2EFixturePointer().databasePath);
  const repo = new PortalRepository(db.sqlite),
    v3 = new V3Repository(db.sqlite);
  const principal = (key: keyof typeof e2eCredentials) =>
    liveSessionPrincipal(
      db.sqlite,
      repo,
      db.sqlite.prepare('select id from user where email=?').get(e2eCredentials[key].email).id,
    );
  const owner = principal('owner'),
    finance = principal('finance'),
    workers = [principal('worker'), principal('worker2')];
  const clientId = e2eLifecycleFixturesFor(info.project.name).client.id;
  const project = repo.createProject(owner, {
    clientId,
    name: 'Acpt ' + tag + ' ' + randomUUID(),
    costCenterCode: tag + '-' + (8000 + index),
    currency: 'EUR',
    timezone: 'UTC',
    billingModel: 'tm',
    startDate: '2026-01-01',
  });
  if (
    db.sqlite.prepare('select status from project where id=?').get(project.id).status !== 'active'
  )
    repo.transitionProject(owner, {
      projectId: project.id,
      status: 'active',
      reason: 'Activate synthetic acceptance fixture',
    });
  for (const w of workers)
    repo.assignWorker(owner, {
      projectId: project.id,
      workerId: w.userId,
      startsOn: '2026-01-01',
    });
  repo.createProjectCommercialPolicy(owner, {
    projectId: project.id,
    effectiveFrom: '2026-01-01',
    overtimeEnabled: false,
    overtimeThresholdMinutes: null,
    travelClientBillable: true,
    customerSignoffRequired: false,
    weekStartDay: 6,
    weeklyThresholdMinutes: 2400,
    doubleTimeWeekdays: [5],
    doubleTimeMultiplierBps: 20000,
    clientOvertimeMethod: 'multiplier',
    clientOvertimeMultiplierBps: 15000,
  });
  return { db, repo, v3, owner, finance, workers, project };
}
const dateAt = (d: number) => new Date(Date.UTC(2026, 6, 4 + d)).toISOString().slice(0, 10);

export function seedInvoiceProject(info: TestInfo, tag: string) {
  const index = tag === 'BCC' ? 0 : 1;
  const { db, repo, v3, owner, finance, workers, project } = freshProject(info, tag, index);

  db.sqlite
    .prepare(
      "UPDATE client SET billing_address='123 Test Avenue',tax_id='SYNTH123' WHERE id=(SELECT client_id FROM project WHERE id=?)",
    )
    .run(project.id);
  const day = dateAt(7 * index),
    travelDay = dateAt(7 * index + 1),
    issuerCode = 'AT' + String(7000 + index);
  const entity = repo.createLegalEntity(owner, {
    code: issuerCode,
    legalName: 'Synthetic issuer ' + index,
    currency: 'EUR',
    billingAddress: 'Test Address',
    companyIdentifiers: issuerCode,
  });
  const revision = v3.createCanonicalLegalEntityRevision(finance, {
    legacyLegalEntityId: entity.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Synthetic issuer ' + index,
    taxIdentifier: issuerCode,
    addressLine1: 'Test Avenue 1',
    locality: 'Lisbon',
    postalCode: '1000',
    countryCode: 'PT',
    baseCurrency: 'EUR',
    timezone: 'UTC',
    reason: 'Synthetic layout acceptance',
    idempotencyKey: 'issuer-' + issuerCode,
  });
  v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'Synthetic layout acceptance',
    idempotencyKey: 'assign-' + issuerCode,
  });
  repo.createInvoiceNumberPolicy(owner, {
    legalEntityId: entity.id,
    prefix: issuerCode,
    digits: 6,
    effectiveFrom: '2026-01-01',
    accountantApprovedAt: '2026-01-01T00:00:00Z',
  });
  const rule = repo.createBillingRule(finance, {
    projectId: project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    cadenceType: 'custom',
    currency: 'EUR',
    effectiveFrom: '2026-01-01',
  });
  for (const person of workers) {
    v3.createClientLaborRate(finance, {
      projectId: project.id,
      workerId: person.userId,
      currency: 'EUR',
      hourlyRateMinor: 5000n,
      rateBasis: 'hourly',
      overtimeMethod: 'BASE_RATE_MULTIPLIER',
      overtimeMultiplierBps: 15000,
      effectiveFrom: '2026-01-01',
    });
    v3.createInternalCostRule(finance, {
      projectId: project.id,
      workerId: person.userId,
      currency: 'EUR',
      hourlyRateMinor: 1500n,
      overtimeMethod: 'NONE',
      effectiveFrom: '2026-01-01',
    });
    v3.createCompensationRule(finance, {
      projectId: project.id,
      workerId: person.userId,
      currency: 'EUR',
      ruleType: 'Hourly',
      rateMinor: 2000n,
      overtimeMethod: 'NONE',
      travelMethod: 'BASE',
      effectiveFrom: '2026-01-01',
    });
    const row = repo.createTimeEntry(person, {
      projectId: project.id,
      workDate: day,
      category: 'regular',
      minutes: 60,
      summary: 'Acceptance comparable hourly rate',
    });
    repo.submitTime(person, row.id, row.version);
    repo.operationalApproveTime(owner, row.id, 'approved');
    if (
      !db.sqlite.prepare('select finance_approved_at from time_entry where id=?').get(row.id)
        .finance_approved_at
    )
      repo.financeApproveTime(finance, row.id, true);
  }
  const travel = repo.createTimeEntry(workers[0], {
    projectId: project.id,
    workDate: travelDay,
    category: 'travel',
    minutes: 60,
    summary: 'Acceptance travel',
  });
  repo.submitTime(workers[0], travel.id, travel.version);
  repo.operationalApproveTime(owner, travel.id, 'approved');
  if (
    !db.sqlite.prepare('select finance_approved_at from time_entry where id=?').get(travel.id)
      .finance_approved_at
  )
    repo.financeApproveTime(finance, travel.id, true);
  return {
    db,
    repo,
    v3,
    owner,
    finance,
    workers,
    project,
    day,
    travelDay,
    rule,
  };
}
