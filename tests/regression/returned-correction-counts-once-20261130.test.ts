import { afterEach, describe, expect, it } from 'vitest';
import { CrewLeaderRepository } from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  liveB5Principal,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

/**
 * Manual review 2026-11-30: a sent-back entry and its correction were counted together
 * (crew week showed 8:00 + 6:00 = 14:00), and My Pay > My hours dropped the work entirely
 * while the correction waited for review. Since migration 83 sending a correction moves its
 * original to `rejected`, so the correction is the one row that stands for that work.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
const workDate = new Date().toISOString().slice(0, 10);
afterEach(() => {
  for (const fixture of fixtures.splice(0)) closeB5LifecycleSecurityFixture(fixture);
});

function returnedCrewEntry() {
  const fixture = createB5LifecycleSecurityFixture();
  fixtures.push(fixture);
  const owner = stepUpB5Principal(fixture.sqlite, fixture.owner, 'returned-once-owner');
  fixture.repository.assignWorker(fixture.owner, {
    projectId: fixture.project.id,
    workerId: fixture.outsider.userId,
    startsOn: '2026-01-01',
  });
  const crew = new CrewLeaderRepository(fixture.sqlite);
  const chief = stepUpB5Principal(fixture.sqlite, fixture.worker, 'returned-once-chief');
  const member = fixture.outsider.userId;
  crew.grant(owner, {
    projectId: fixture.project.id,
    chiefUserId: chief.userId,
    workerUserId: member,
    startsOn: '2026-01-01',
  });
  crew.createBatch(chief, {
    requestId: 'returned-once-batch-0001',
    projectId: fixture.project.id,
    workDate,
    category: 'regular',
    workerIds: [member],
    minutes: 480,
    summary: 'Commissioning',
  });
  const [original] = crew.entries(chief, fixture.project.id, workDate, workDate);
  crew.submit(chief, original!.id, original!.version);
  fixture.repository.operationalApproveTime(owner, original!.id, 'needs_changes', 'Too long');
  const correction = crew.createCorrectedDraft(chief, {
    originalId: original!.id,
    version: original!.version + 2,
    requestId: 'returned-once-correction-0001',
    reason: 'Shorter day after review',
    workDate,
    category: 'regular',
    minutes: 360,
    summary: 'Commissioning',
  });
  return { fixture, crew, chief, member, originalId: original!.id, correction };
}

/** What the crew week grid adds up for one person and day. */
function weekTotal(rows: ReadonlyArray<{ minutes: number; replaced: boolean }>): number {
  return rows.filter((row) => !row.replaced).reduce((sum, row) => sum + row.minutes, 0);
}

describe('a returned entry and its correction count once', () => {
  it('crew week: the returned original stops counting once a correction exists', () => {
    const { fixture, crew, chief, originalId, correction } = returnedCrewEntry();
    const draftStage = crew.entries(chief, fixture.project.id, workDate, workDate);
    expect(draftStage.find((row) => row.id === originalId)).toMatchObject({
      approvalState: 'needs_changes',
      replaced: true,
    });
    expect(weekTotal(draftStage)).toBe(360);

    crew.submit(chief, correction.id, correction.version);
    const sentStage = crew.entries(chief, fixture.project.id, workDate, workDate);
    expect(sentStage.find((row) => row.id === originalId)).toMatchObject({
      approvalState: 'rejected',
      replaced: true,
    });
    expect(sentStage.find((row) => row.id === correction.id)).toMatchObject({
      approvalState: 'submitted',
      replaced: false,
    });
    expect(weekTotal(sentStage)).toBe(360);
  });

  it('My Pay > My hours keeps the sent correction while it waits for review', () => {
    const { fixture, crew, chief, member, originalId, correction } = returnedCrewEntry();
    crew.submit(chief, correction.id, correction.version);
    const worker = liveB5Principal(fixture.sqlite, fixture.repository.principalFor(member));
    const rows = fixture.repository.listWorkerStatementTime(worker, workDate, workDate);
    expect(rows.map((row) => row.id)).toEqual([correction.id]);
    expect(rows.map((row) => row.id)).not.toContain(originalId);
    expect(rows[0]).toMatchObject({ minutes: 360, approval_state: 'submitted' });
  });

  it('My Pay > My hours still shows the returned original while the correction is a draft', () => {
    const { fixture, member, originalId } = returnedCrewEntry();
    const worker = liveB5Principal(fixture.sqlite, fixture.repository.principalFor(member));
    const rows = fixture.repository.listWorkerStatementTime(worker, workDate, workDate);
    expect(rows.map((row) => row.id)).toEqual([originalId]);
  });

  it('My Pay refunds: no unsent drafts, and a sent correction replaces its original', () => {
    const fixture = createB5LifecycleSecurityFixture();
    fixtures.push(fixture);
    const { repository, worker, manager, project } = fixture;
    const expense = (vendor: string) =>
      repository.createExpense(worker, {
        projectId: project.id,
        spentOn: workDate,
        vendor,
        category: 'hotel',
        description: 'Project lodging',
        currency: 'EUR',
        amountMinor: 10_000n,
        whoPaid: 'worker',
        clientTreatment: 'reimbursable',
        receiptRequired: false,
      });
    const draft = expense('Unsent draft');
    const sent = expense('Hotel Essential');
    repository.submitExpense(worker, sent.id, sent.version);
    repository.operationalApproveExpense(manager, sent.id, 'needs_changes', 'Clarify vendor');
    const correction = repository.createCorrectionDraft(worker, {
      recordType: 'expense',
      originalId: sent.id,
      requestId: 'my-pay-refund-correction-0001',
      reason: 'Correct the vendor',
      patch: { vendor: 'Hotel Essential Central' },
    });
    repository.submitExpense(worker, correction.correctionId, 1);
    const rows = repository
      .listWorkerStatementExpenses(worker, workDate, workDate)
      .map((row) => String(row.id));
    expect(rows).toEqual([correction.correctionId]);
    expect(rows).not.toContain(draft.id);
    expect(rows).not.toContain(sent.id);
  });
});
