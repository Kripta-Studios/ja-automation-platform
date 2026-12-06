import { test, expect } from '@playwright/test';
import {
  BackOfficeAccess,
  createDatabase,
  CrewLeaderRepository,
  PortalRepository,
} from '@ja/database';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import {
  portalNavigationForRole,
  portalGlobalNavigationForRole,
  type PortalRole,
} from '../../apps/portal/src/lib/portal-navigation.ts';
import { e2eCredentials, e2eLifecycleFixturesFor, portal, signIn } from './auth.js';
import { readE2EFixturePointer } from './environment.js';
import { liveSessionPrincipal } from './support/live-session.js';

test('role inventory opens every projected menu destination and records its visible controls', async ({
  browser,
}, info) => {
  test.skip(
    info.project.name !== 'desktop' || process.env.JA_RUN_ROLE_UI_CENSUS !== '1',
    'Run the census by itself on a dedicated fixture',
  );
  test.setTimeout(600_000);
  const db = createDatabase(readE2EFixturePointer().databasePath);
  const repository = new PortalRepository(db.sqlite);
  const uid = (login: keyof typeof e2eCredentials) =>
    String(
      db.sqlite.prepare('select id from user where email=?').get(e2eCredentials[login].email)!.id,
    );
  const owner = liveSessionPrincipal(db.sqlite, repository, uid('owner'));
  const access = new BackOfficeAccess(db.sqlite);
  const financeId = uid('finance');
  const originalFinanceAccess = access.get(owner, financeId);
  const project = repository.createProject(owner, {
    clientId: e2eLifecycleFixturesFor('desktop').client.id,
    name: 'Synthetic crew menu ' + randomUUID(),
    costCenterCode: 'CREW-NAV-' + randomUUID().slice(0, 8),
    currency: 'USD',
    timezone: 'UTC',
    billingModel: 'tm',
    startDate: '2026-01-01',
  });
  const startsOn = new Date().toISOString().slice(0, 10);
  for (const login of ['worker', 'worker2'] as const)
    repository.assignWorker(owner, { projectId: project.id, workerId: uid(login), startsOn });
  new CrewLeaderRepository(db.sqlite).grant(owner, {
    projectId: project.id,
    chiefUserId: uid('worker'),
    workerUserId: uid('worker2'),
    startsOn,
  });
  type Persona = {
    name: string;
    login: keyof typeof e2eCredentials;
    role: PortalRole;
    crew?: boolean;
    pay?: boolean;
    review?: boolean;
  };
  const personas: Persona[] = [
    { name: 'Owner', login: 'owner', role: 'owner_admin' },
    { name: 'Worker', login: 'worker2', role: 'worker' },
    { name: 'Crew chief', login: 'worker', role: 'worker', crew: true },
    { name: 'Manager', login: 'manager', role: 'project_manager' },
    { name: 'Auditor', login: 'auditor', role: 'auditor_read_only' },
    { name: 'Finance', login: 'finance', role: 'finance_admin' },
    ...[false, true].flatMap((pay) =>
      [false, true].map((review) => ({
        name: `Back office (pay ${pay ? 'on' : 'off'}, approval ${review ? 'on' : 'off'})`,
        login: 'finance' as const,
        role: 'finance_admin' as const,
        pay,
        review,
      })),
    ),
  ];
  const inventory: Array<{
    persona: string;
    path: string;
    landed: string;
    status: number;
    controls: string[];
  }> = [];
  const file = info.outputPath('role-navigation.json');
  try {
    for (const persona of personas) {
      if (persona.pay !== undefined) {
        const prev = access.get(owner, financeId);
        access.set(owner, {
          userId: financeId,
          enabled: true,
          seesWorkerPay: persona.pay,
          approvedEditsNeedOwner: !!persona.review,
          expectedVersion: prev.version,
        });
      }
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        await signIn(page, persona.login);
        const nav = portalNavigationForRole('', persona.role, undefined, {
          crewChief: persona.crew,
          backOffice: persona.pay === undefined ? null : { seesWorkerPay: persona.pay },
        });
        const paths = new Set(
          [
            ...nav.primary,
            ...nav.secondary,
            ...nav.admin,
            ...nav.security,
            ...portalGlobalNavigationForRole(persona.role),
          ].map(
            (item) =>
              item.href?.replace(/^\/app/, '') ??
              (item.section === 'today' ? '/' : '/' + item.section),
          ),
        );
        for (const path of paths) {
          const response = await page.goto(portal(path), { waitUntil: 'domcontentloaded' });
          const main = page.getByRole('main').first();
          await main.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
          const controls = await page.evaluate(() =>
            Array.from(
              new Set(
                Array.from(
                  document.querySelectorAll<HTMLElement>(
                    'main a[href], main button, main input:not([type=hidden]), main select, main textarea, main summary',
                  ),
                )
                  .filter((el) => el.getClientRects().length)
                  .map((el) => {
                    const field = el as HTMLInputElement;
                    const label =
                      el.getAttribute('aria-label') ||
                      field.labels?.[0]?.textContent ||
                      el.textContent ||
                      el.getAttribute('name') ||
                      el.tagName;
                    return (
                      el.tagName.toLowerCase() +
                      ' ' +
                      label.trim().replace(/\s+/gu, ' ').slice(0, 120)
                    );
                  }),
              ),
            ),
          );
          const landed = new URL(page.url());
          inventory.push({
            persona: persona.name,
            path,
            landed: landed.pathname + landed.search,
            status: response?.status() ?? 0,
            controls,
          });
          writeFileSync(file, JSON.stringify(inventory, null, 2));
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    access.set(owner, {
      userId: financeId,
      enabled: originalFinanceAccess.enabled,
      seesWorkerPay: originalFinanceAccess.seesWorkerPay,
      approvedEditsNeedOwner: originalFinanceAccess.approvedEditsNeedOwner,
      expectedVersion: access.get(owner, financeId).version,
    });
    db.sqlite.close();
    await info.attach('role navigation census', { path: file, contentType: 'application/json' });
  }
  expect(
    inventory.filter((page) => page.status !== 200 || /\/login(?:\/|$)/u.test(page.landed)),
  ).toEqual([]);
});
