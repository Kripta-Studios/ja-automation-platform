import { test, expect, type Browser, type Page } from '@playwright/test';
import { createDatabase, CrewLeaderRepository, PortalRepository } from '@ja/database';
import { createHash, randomUUID } from 'node:crypto';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { e2eCredentials, e2eLifecycleFixturesFor, portal, signIn } from './auth';
import { e2eFixtureToken, readE2EFixturePointer } from './environment';
import { liveSessionPrincipal } from './support/live-session';
import { visibleElements, type ElementFact, type Finding } from './support/role-element-inventory';

const deployedFixture = process.env.JA_ELEMENT_DEPLOYED_IMAGE === '1';
const base = new URL(deployedFixture ? 'http://127.0.0.1:5196/j-aautomation/app/' : portal('/'));
const workspace = base.pathname.replace(/\/$/, '');
const uid = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/giu;
const supplementalEndpoint =
  /\/(?:documents\/[^/]+|profile\/password|projects\/(?:assignment-terms|delete-preview)|time\/overview-export|reports\/(?:period\/)?[^/]+\/preview|manifest\.webmanifest|service-worker\.js)$/u;
const skip =
  /\/(?:api|login|logout|sign-out|invite|mfa-enrollment|document-unavailable)(?:\/|$)|\/notifications\/[^/]+|\/download(?:\/|$)|\.csv$|\/export$|\/preview-style$/u;
function safeTarget(raw: string) {
  if (!raw) return null;
  const u = new URL(raw, base);
  if (
    u.origin !== base.origin ||
    !(u.pathname === workspace || u.pathname.startsWith(workspace + '/')) ||
    skip.test(u.pathname) ||
    supplementalEndpoint.test(u.pathname)
  )
    return null;
  if (u.searchParams.has('token') || [...u.searchParams.keys()].some((n) => n.startsWith('/')))
    return null;
  return u;
}
function routeKey(u: URL) {
  const q = new URLSearchParams();
  for (const name of [
    'view',
    'tab',
    'mode',
    'open',
    'by',
    'section',
    'newInvoice',
    'status',
    'review',
  ]) {
    const value = u.searchParams.get(name);
    if (value && /^[\w-]{1,48}$/u.test(value)) q.set(name, value);
  }
  return (
    (u.pathname.slice(workspace.length).replace(uid, ':id').replace(/\/$/u, '') || '/') +
    (q.size ? '?' + q : '')
  );
}
function displayURL(raw: string) {
  const u = safeTarget(raw);
  return u ? routeKey(u) + (u.hash && u.hash.search(uid) < 0 ? u.hash : '') : '';
}
function makeFinding(f: ElementFact, role: string, route: string, state: string): Finding {
  const expected =
    f.kind === 'action'
      ? f.disabled
        ? 'Control stays unavailable in this state'
        : f.href
          ? 'Open the advertised destination'
          : f.tag === 'summary' || f.expanded !== null
            ? 'Toggle the associated content'
            : f.tag === 'input' || f.tag === 'select' || f.tag === 'textarea'
              ? 'Field accepts its documented input'
              : 'Perform the labelled action and show its result'
      : f.kind === 'amount' || f.kind === 'duration'
        ? 'Explain or link the displayed amount or duration to its contributing records'
        : 'Show the labelled value in its record context';
  return {
    ...f,
    href: displayURL(f.href),
    role,
    route,
    state,
    expected,
    clicked: false,
    observed: f.disabled ? 'Rendered disabled' : 'Rendered in the synthetic browser',
    status: 'unverified',
  };
}
async function headings(page: Page) {
  const h = page.locator('h1,h2,[role=heading]').filter({ visible: true }).first();
  return ((await h.textContent({ timeout: 750 }).catch(() => '')) || '')
    .trim()
    .replace(/\s+/gu, ' ')
    .slice(0, 100);
}
async function harvest(
  browser: Browser,
  role: string,
  login: keyof typeof e2eCredentials,
  output: string,
) {
  const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block' }),
    page = await context.newPage();
  page.setDefaultTimeout(2500);
  page.setDefaultNavigationTimeout(20000);
  const results: Finding[] = [];
  const screens: Array<{ route: string; http: number; landed: string }> = [];
  // A checkpoint is produced only from an explicitly named, disposable fixture. Published
  // results never reuse a checkpoint from another deployment or role.
  const fixture = createHash('sha256')
    .update('element-inventory-v1:' + base.origin + ':' + e2eFixtureToken)
    .digest('hex');
  const resume = process.env.JA_ELEMENT_CHECKPOINT;
  const previous = resume
    ? (JSON.parse(readFileSync(join(resume, role + '.json'), 'utf8')) as {
        fixture: string;
        role: string;
        screens: typeof screens;
        rows: Finding[];
      })
    : null;
  if (previous) {
    expect(previous.role).toBe(role);
    expect(previous.fixture).toBe(fixture);
    screens.push(...previous.screens);
    results.push(...previous.rows);
  }
  const recorded = new Set(screens.map((x) => x.route));
  const previousLinks = new Map<string, Set<string>>();
  for (const row of results) {
    const links = previousLinks.get(row.route) || new Set<string>();
    if (row.href) links.add(row.href.split('#')[0]);
    previousLinks.set(row.route, links);
  }
  const byKey = new Map<string, URL>(),
    probed = new Set<string>();
  const add = (url: URL) => {
    const key = routeKey(url);
    // Some historical fixture IDs are textual. Sample one reachable record for each view.
    const normalized = key.replace(/^\/(clients|billing\/invoices)\/[^/?#]+/u, '/$1/:id');
    if (normalized !== key && (byKey.has(normalized) || recorded.has(normalized))) return;
    if (!byKey.has(key)) byKey.set(key, url);
  };
  try {
    await signIn(page, login, new URL(base.href.replace(/\/$/u, '')));
    const session = await page.request.get(new URL('api/auth/get-session', base).href);
    const u = (await session.json()).user;
    expect(u.email).toBe(e2eCredentials[login].email);
    expect(u.role).toBe(role === 'owner' ? 'owner_admin' : 'worker');
    const crew = await page.locator('a[href*="/app/crew"]').count();
    if (role !== 'owner') expect(crew > 0).toBe(role === 'chief');
    const immutableAssets = new Map<
      string,
      { body: Buffer; headers: Record<string, string>; status: number }
    >();
    await context.route('**/*', async (r) => {
      const req = r.request(),
        url = new URL(req.url());
      if (
        url.origin !== base.origin ||
        !['GET', 'HEAD'].includes(req.method()) ||
        (req.isNavigationRequest() && !safeTarget(req.url())) ||
        (skip.test(url.pathname) && url.pathname.includes('/notifications/'))
      )
        return r.abort();
      // Destination-only tabs verify the real server-rendered heading and route. Source
      // screens load the complete app and exercise hydrated controls.
      if (!req.isNavigationRequest() && req.frame().page() !== page) return r.abort();
      if (url.pathname.includes('/_app/immutable/') && req.method() === 'GET') {
        let asset = immutableAssets.get(req.url());
        if (!asset) {
          const response = await r.fetch({ maxRetries: 2, timeout: 10000 }).catch(() => null);
          if (!response) return r.continue().catch(() => undefined);
          if (!response.ok()) return r.fulfill({ response });
          asset = {
            body: await response.body(),
            headers: response.headers(),
            status: response.status(),
          };
          immutableAssets.set(req.url(), asset);
        }
        return r.fulfill(asset).catch(() => undefined);
      }
      return r.continue();
    });
    add(base);
    if (previous) writeFileSync(join(output, role + '.json'), JSON.stringify(previous));
    // Browser-generated links supply object IDs and role-scoped routes. A representative record of each template is sampled.
    for (const [route, url] of byKey) {
      const response = await page
        .goto(url.href, { waitUntil: 'domcontentloaded' })
        .catch(() => null);
      if (!response) {
        if (!recorded.has(route)) screens.push({ route, http: 0, landed: 'navigation unverified' });
        continue;
      }
      if (recorded.has(route)) {
        const linked = previousLinks.get(route);
        for (const raw of await page
          .locator('a[href]')
          .evaluateAll((nodes) =>
            nodes.map((a) => new URL(a.getAttribute('href') || '', a.baseURI).href),
          )) {
          const value = safeTarget(raw);
          if (value && linked?.has(routeKey(value))) add(value);
        }
        continue;
      }
      const landed = safeTarget(page.url());
      screens.push({
        route,
        http: response?.status() || 0,
        landed: landed ? routeKey(landed) : 'outside workspace',
      });
      if (!response?.ok() || !landed) continue;
      const pool = new Map<string, { fact: ElementFact; row: Finding }>(),
        opened = new Set<string>();
      const capture = async (state: string) => {
        for (const f of await visibleElements(page)) {
          const key = [f.selector, f.kind, f.label].join('|');
          if (!pool.has(key)) pool.set(key, { fact: f, row: makeFinding(f, role, route, state) });
          if (f.href) {
            const target = safeTarget(f.href);
            if (target) add(target);
          }
        }
      };
      await capture('initial');
      if (process.env.JA_ELEMENT_DISCOVERY_PASS === '1') {
        // Discover every visible disclosure across the route tree without waiting on
        // new-tab probes. Keep native DOM activation distinct from pointer evidence.
        for (let depth = 0; depth < 8; depth++) {
          const items = [...pool.values()].filter(
            ({ fact: f }) =>
              !opened.has(f.selector) &&
              !f.disabled &&
              (f.tag === 'summary' ||
                (f.tag === 'button' && f.inputType === 'button' && f.expanded === 'false')),
          );
          if (!items.length) break;
          const outcomes = await page
            .evaluate(
              async (selectors) => {
                const out: Record<string, { opened: boolean; visible: boolean }> = {};
                for (const selector of selectors) {
                  const n = document.querySelector(selector);
                  if (!(n instanceof HTMLElement) || !n.getClientRects().length) continue;
                  const host = n.parentElement;
                  const native = n.tagName === 'SUMMARY' && host instanceof HTMLDetailsElement;
                  if (
                    (native && host.open) ||
                    (!native && n.getAttribute('aria-expanded') !== 'false')
                  )
                    continue;
                  n.click();
                  await new Promise((resolve) => requestAnimationFrame(resolve));
                  const opened = native ? host.open : n.getAttribute('aria-expanded') === 'true';
                  const id = n.getAttribute('aria-controls'),
                    target = id ? document.getElementById(id) : null;
                  out[selector] = { opened, visible: !id || !!target?.getClientRects().length };
                }
                return out;
              },
              items.map((x) => x.fact.selector),
            )
            .catch(() => ({}) as Record<string, { opened: boolean; visible: boolean }>);
          for (const { fact: f, row } of items) {
            opened.add(f.selector);
            const outcome = outcomes[f.selector];
            if (!outcome) continue;
            row.clicked = true;
            row.status = outcome.opened && outcome.visible ? 'pass' : 'unverified';
            row.observed =
              row.status === 'pass'
                ? 'DOM click opened disclosure; expanded state observed in browser'
                : 'DOM click attempted; expanded content unverified';
          }
          await capture('after opening disclosures');
        }
      } else {
        for (let depth = 0; depth < 4; depth++) {
          let changed = false;
          for (const { fact: f, row } of [...pool.values()]) {
            if (f.tag !== 'summary' || opened.has(f.selector)) continue;
            opened.add(f.selector);
            const el = page.locator(f.selector);
            if (!(await el.isVisible().catch(() => false))) continue;
            const before = await el
              .evaluate((n) => (n.parentElement as HTMLDetailsElement).open)
              .catch(() => true);
            if (before) continue;
            try {
              await el.click({ timeout: 900 });
              row.clicked = true;
              await page
                .waitForFunction(
                  (s) => (document.querySelector(s)?.parentElement as HTMLDetailsElement)?.open,
                  f.selector,
                  { timeout: 650 },
                )
                .catch(() => undefined);
              const after = await el.evaluate((n) => (n.parentElement as HTMLDetailsElement).open);
              row.observed = after
                ? 'Disclosure opened; associated content rendered'
                : 'Disclosure stayed closed';
              row.status = after ? 'pass' : 'unverified';
              changed ||= after;
            } catch {
              row.observed = 'Could not activate this disclosure in the sampled state';
            }
          }
          if (!changed) break;
          await capture('after opening disclosures');
        }
        // Only expand non-submitting button disclosures on this fixture. Do not execute arbitrary
        // save, delete, payment or communication buttons as part of exploratory coverage.
        for (const { fact: f, row } of [...pool.values()]) {
          if (
            f.tag !== 'button' ||
            f.inputType !== 'button' ||
            f.expanded !== 'false' ||
            f.disabled
          )
            continue;
          const el = page.locator(f.selector);
          if (!(await el.isVisible().catch(() => false))) continue;
          const id = await el.getAttribute('aria-controls').catch(() => null);
          try {
            await el.click({ timeout: 800 });
            row.clicked = true;
            await page
              .waitForFunction(
                (selector) =>
                  document.querySelector(selector)?.getAttribute('aria-expanded') === 'true',
                f.selector,
                { timeout: 1000 },
              )
              .catch(() => undefined);
            const state = await el.evaluate((n, id) => {
              const target = id ? document.getElementById(id) : null;
              return {
                expanded: n.getAttribute('aria-expanded'),
                visible: !!target?.getClientRects().length,
                text: target?.textContent?.trim().replace(/\s+/gu, ' ').slice(0, 160) || '',
              };
            }, id);
            row.observed = 'Expanded=' + state.expanded + ' | ' + state.text;
            row.status =
              state.expanded === 'true' && (id === null || state.visible) ? 'pass' : 'unverified';
            if (row.status === 'pass') await capture('after ' + f.label.slice(0, 70));
            if ((await el.isVisible()) && (await el.getAttribute('aria-expanded')) === 'true')
              await el.click({ timeout: 800 });
          } catch {
            row.observed = 'Disclosure could not be exercised or restored in this fixture';
          }
        }

        for (const { fact: f, row } of [...pool.values()]) {
          if (f.tag !== 'button' || f.inputType !== 'button' || f.disabled || f.expanded !== null)
            continue;
          if (
            !/^(?:edit|review|view details|see calculation|show breakdown|open details)(?:$|\s)/iu.test(
              f.label,
            )
          )
            continue;
          const el = page.locator(f.selector);
          if ((await el.count()) !== 1 || !(await el.isVisible())) continue;

          const dialog = page.locator('dialog[open], [role="dialog"]:visible').first();
          if (await dialog.count()) continue;
          try {
            await el.click({ timeout: 900 });
            row.clicked = true;
            if (await dialog.isVisible()) {
              row.observed =
                'Dialog: ' +
                ((await dialog.getAttribute('aria-label')) ||
                  (await dialog
                    .locator('h1,h2,h3')
                    .first()
                    .textContent({ timeout: 250 })
                    .catch(() => '')) ||
                  'open') +
                ' | ' +
                (await dialog.locator('input,select,textarea').count()) +
                ' inputs';
              row.status = 'pass';
              await capture('inside ' + f.label.slice(0, 70));
              await page.keyboard.press('Escape');
              if (await dialog.isVisible()) break;
            } else {
              row.observed =
                'The click did not expose a dialog with an observable title; visual outcome unverified';
            }
          } catch {
            row.observed = 'Could not verify the editing or review panel';
          }
        }
        // Preserve source disclosure state by opening the same advertised href in a new tab.
        // Keep every source occurrence; reuse identical label and concrete destination within each role and shell/content scope.
        for (const { fact: f, row } of [...pool.values()]) {
          if (f.disabled || f.kind !== 'action') continue;
          const el = page.locator(f.selector);
          if (
            ['input', 'textarea', 'select'].includes(f.tag) &&
            ![
              'submit',
              'checkbox',
              'radio',
              'button',
              'file',
              'image',
              'reset',
              'hidden',
              'color',
              'date',
              'time',
              'month',
              'week',
              'datetime-local',
              'range',
            ].includes(f.inputType)
          ) {
            if ((await el.count()) !== 1 || !(await el.isVisible().catch(() => false))) continue;
            try {
              await el.click({ timeout: 750 });
              row.clicked = true;
              const focused = await el.evaluate((n) => document.activeElement === n);
              row.observed = focused
                ? 'Field received browser focus; value preserved'
                : 'Click registered; focus unverified';
              row.status = focused ? 'pass' : 'unverified';
              await page.keyboard.press('Escape');
            } catch {
              row.observed = 'Field focus could not be verified';
            }
            continue;
          }
          const target = f.href && safeTarget(f.href);
          if (!target || !['a', 'area'].includes(f.tag)) continue;
          if ((await el.count()) !== 1 || !(await el.isVisible().catch(() => false))) continue;
          if (
            process.env.JA_ELEMENT_ROUTE_PASS === '1' &&
            probed.has('route:' + displayURL(f.href))
          ) {
            row.observed =
              'Another control advertised this route and fragment. This occurrence was not clicked in the route pass.';
            continue;
          }
          const attr = await el
            .evaluate((n) => ({
              href: new URL(n.getAttribute('href') || '', n.baseURI).href,
              download: n.hasAttribute('download'),
              shell: !!n.closest('nav,header,aside'),
              target: n.getAttribute('target'),
            }))
            .catch(() => null);
          if (!attr || attr.download || attr.href !== f.href) continue;
          const fingerprint = JSON.stringify([
            attr.shell ? 'navigation shell' : 'page content',
            f.label,
            f.href,
          ]);
          if (probed.has(fingerprint)) {
            row.observed =
              'Equivalent advertised link already probed in this role and scope; occurrence not clicked';
            continue;
          }
          let tab: Page | null = null;
          try {
            await el.evaluate((n) => n.setAttribute('target', '_blank'));
            const opened = context.waitForEvent('page', { timeout: 3500 }).catch(() => null);
            await el.click({ timeout: 1200 });
            row.clicked = true;
            tab = await opened;
            if (!tab) {
              row.observed = 'Click registered; independent target tab not observed';
              continue;
            }
            const match = (u: URL) =>
              u.pathname.replace(/\/$/u, '') === target.pathname.replace(/\/$/u, '') &&
              [...target.searchParams].every(([k, v]) => u.searchParams.getAll(k).includes(v)) &&
              (!target.hash || u.hash === target.hash);
            await tab
              .waitForURL(match, { timeout: 3500, waitUntil: 'domcontentloaded' })
              .catch(() => undefined);
            const landed = new URL(tab.url());
            row.observed =
              'Browser link click (separate tab) reached ' +
              displayURL(landed.href) +
              ' | ' +
              (await headings(tab));
            row.status = match(landed) ? 'pass' : 'unverified';
            if (row.status === 'pass') {
              probed.add(fingerprint);
              probed.add('route:' + displayURL(f.href));
            }
          } catch {
            row.observed = 'Advertised destination could not be independently confirmed';
          } finally {
            if (tab) await tab.close().catch(() => undefined);
            await el
              .evaluate(
                (n, t) => (t === null ? n.removeAttribute('target') : n.setAttribute('target', t)),
                attr.target,
              )
              .catch(() => undefined);
          }
        }
      }
      const controls = new Map(
        [...pool.values()]
          .filter((x) => x.fact.kind === 'action')
          .map((x) => [x.fact.selector, x.row]),
      );
      for (const { fact: f, row } of pool.values()) {
        if (f.disabled) {
          row.status = 'pass';
          row.observed = 'Browser exposed disabled state; action was not submitted';
        }
        if (f.kind !== 'action') {
          const control = controls.get(f.ownerControl);
          if (control) {
            row.observed = 'Nested in ' + control.selector + ' | ' + control.observed;
            row.status = control.status;
          } else if (f.kind === 'amount' || f.kind === 'duration') {
            row.status = 'gap';
            row.observed =
              'Value has no enclosing link or operable control. An adjacent or separate explanation may exist.';
          } else {
            row.observed =
              'Visible text observed; semantic correctness and any associated action remain unverified';
          }
        }
        results.push(row);
      }
      writeFileSync(
        join(output, role + '.json'),
        JSON.stringify({ fixture, role, screens, rows: results }),
      );
    }
  } finally {
    await context.close();
  }
  return { role, screens, rows: results };
}

test('element inventory audits three signed-in personas on the disposable portal', async ({
  browser,
}, info) => {
  test.skip(
    process.env.JA_RUN_ELEMENT_INVENTORY !== '1' || info.project.name !== 'desktop',
    'Explicit isolated synthetic audit',
  );
  test.setTimeout(3 * 60 * 60 * 1000);
  expect(base.hostname).toBe('127.0.0.1');
  if (!deployedFixture && !process.env.JA_ELEMENT_CHECKPOINT) {
    const ptr = readE2EFixturePointer(),
      db = createDatabase(ptr.databasePath),
      repo = new PortalRepository(db.sqlite);
    const user = (key: keyof typeof e2eCredentials) =>
      String(
        db.sqlite.prepare('select id from user where email=?').get(e2eCredentials[key].email)!.id,
      );
    try {
      const owner = liveSessionPrincipal(db.sqlite, repo, user('owner')),
        today = new Date().toISOString().slice(0, 10);
      const project = repo.createProject(owner, {
        clientId: e2eLifecycleFixturesFor('desktop').client.id,
        name: 'Synthetic element census',
        costCenterCode: 'ELEM-' + randomUUID().slice(0, 8),
        currency: 'EUR',
        timezone: 'UTC',
        billingModel: 'tm',
        startDate: '2026-01-01',
      });
      for (const key of ['worker', 'worker2'] as const)
        repo.assignWorker(owner, { projectId: project.id, workerId: user(key), startsOn: today });
      new CrewLeaderRepository(db.sqlite).grant(owner, {
        projectId: project.id,
        chiefUserId: user('worker'),
        workerUserId: user('worker2'),
        startsOn: today,
      });
    } finally {
      db.sqlite.close();
    }
  }
  const out = info.outputPath('element-inventory');
  mkdirSync(out, { recursive: true });
  const all = await Promise.all([
    harvest(browser, 'owner', 'owner', out),
    harvest(browser, 'worker', 'worker2', out),
    harvest(browser, 'chief', 'worker', out),
  ]);
  for (const r of all) {
    expect(r.screens.length).toBeGreaterThan(5);
    expect(r.rows.some((x) => x.clicked)).toBe(true);
    await info.attach(r.role + ' element registry', {
      path: join(out, r.role + '.json'),
      contentType: 'application/json',
    });
  }
});

test('element collector resolves SVG and HTML link destinations without merging repeated controls', async ({
  page,
}) => {
  await page.setContent(`<base href="http://127.0.0.1:4174/j-aautomation/app/"><main>
    <svg width="100" height="100"><a href="finance/cash?filter=payable" aria-label="Payments due"><circle cx="50" cy="50" r="35"/></a></svg>
    <a href="billing">Open</a><a href="projects">Open</a>
  </main>`);
  const actions = (await visibleElements(page)).filter((e) => e.kind === 'action');
  expect(actions.map((x) => x.href)).toEqual([
    'http://127.0.0.1:4174/j-aautomation/app/finance/cash?filter=payable',
    'http://127.0.0.1:4174/j-aautomation/app/billing',
    'http://127.0.0.1:4174/j-aautomation/app/projects',
  ]);
  expect(new Set(actions.map((x) => x.selector)).size).toBe(3);
  for (const action of actions) await expect(page.locator(action.selector)).toHaveCount(1);
});
