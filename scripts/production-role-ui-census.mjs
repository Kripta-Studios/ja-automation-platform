import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = new URL('https://j-aautomation.com/j-aautomation/app/');
const role = process.env.JA_CENSUS_ROLE;
const email = process.env.JA_CENSUS_EMAIL;
const password = process.env.JA_CENSUS_PASSWORD;

// Only workspace pages reached by normal rendered links. Notification detail marks
// an item read on GET; downloads, sign-out, invites and API routes are also excluded.
const staticRoutes = new Set([
  '',
  'time',
  'expenses',
  'reports',
  'crew',
  'projects',
  'pay',
  'documents',
  'profile',
  'notifications',
  'help',
  'planning',
  'approvals',
  'billing',
  'finance',
  'ledger',
  'accounting',
  'audit',
  'manage',
  'manage/worker-pay',
  'finance/cash',
  'finance/conversions',
  'finance/preview',
  'finance/ready',
  'finance/subcontractors',
  'reports/review',
  'supplier',
  'supplier/report',
  'workflow',
  'workflow/capture',
]);
const detailPatterns = [
  'time/:id',
  'expenses/:id',
  'crew/time/:id',
  'projects/:id',
  'clients/:id',
  'projects/:id/calculation',
  'projects/:id/closeout',
  'reports/:id',
  'reports/period/:id',
  'billing/invoices/:id',
  'finance/settlements/:id',
  'workflow/cases/:id',
];
const views = new Set([
  'overview',
  'list',
  'register',
  'day',
  'week',
  'calendar',
  'records',
  'projects',
  'clients',
  'team',
  'economic',
  'commercial',
  'configuration',
  'setup',
  'invoices',
  'new',
  'collections',
  'streams',
  'hours',
  'expenses',
  'reports',
  'settings',
  'people',
  'billing',
  'budget',
  'closeout',
  'profile',
]);
const labels = new Set([
  'more',
  'menu',
  'navigation',
  'account',
  'profile',
  'help',
  'search',
  'filter',
  'filters',
  'apply',
  'clear',
  'clear filters',
  'select all',
  'select all on this page',
  'view',
  'open',
  'edit',
  'delete',
  'save',
  'cancel',
  'close',
  'add',
  'create',
  'submit',
  'approve',
  'reject',
  'send back',
  'next',
  'previous',
  'download',
  'export',
  'new invoice',
  'create invoice',
  'record expense',
  'add expense',
  'add hours',
  'record time',
  'day',
  'week',
  'month',
  'view amount breakdown',
  'see calculation',
]);
const idPattern = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/iu;
function target(value) {
  let url;
  try {
    url = new URL(value, base);
  } catch {
    return null;
  }
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return null;
  const path = url.pathname.slice(base.pathname.length).replace(/\/$/u, '');
  const pattern = staticRoutes.has(path)
    ? path
    : detailPatterns.find((template) => {
        const patternParts = template.split('/');
        const parts = path.split('/');
        return (
          parts.length === patternParts.length &&
          parts.every((v, i) =>
            patternParts[i] === ':id' ? idPattern.test(v) : v === patternParts[i],
          )
        );
      });
  if (pattern === undefined) return null;
  // Each page template/view is sampled once. Drop action, search, record-context
  // and free-text query parameters; source IDs stay in memory and never enter reports.
  const key = '/' + pattern;
  const query = new URLSearchParams({ lang: 'en' });
  const viewParts = [];
  for (const name of ['view', 'tab']) {
    const v = url.searchParams.get(name);
    if (views.has(v)) {
      query.set(name, v);
      viewParts.push(name + '=' + v);
    }
  }
  url.search = query.toString();
  url.hash = '';
  return { url: url.href, key: key + (viewParts.length ? '?' + viewParts.join('&') : '') };
}

// DOM text can contain customer or payroll data. Report only fixed vocabulary
// matches, HTML control types, and known route templates. Never return raw labels.
async function inspect(page) {
  return page.evaluate(
    ({ safeLabels }) => {
      const allowed = new Set(safeLabels),
        controls = {};
      let anonymous = 0;
      for (const el of document.querySelectorAll(
        'a[href],button,input:not([type=hidden]),textarea,select,summary,[role=button]',
      )) {
        if (!el.getClientRects().length) continue;
        const isInput = el.tagName === 'INPUT';
        const knob = isInput ? 'input:' + el.type : el.tagName.toLowerCase();
        const raw = (
          el.getAttribute('aria-label') ||
          el.labels?.[0]?.textContent ||
          el.textContent ||
          ''
        )
          .trim()
          .toLowerCase();
        const key = knob + (allowed.has(raw) ? ' ' + raw : '') + (el.disabled ? ' (disabled)' : '');
        if (!raw) anonymous++;
        controls[key] = (controls[key] ?? 0) + 1;
      }
      return { controls, withoutInlineName: anonymous };
    },
    { safeLabels: [...labels] },
  );
}

let browser;
let stage = 'configuration';
const report = {
  role: ['owner', 'worker', 'chief'].includes(role) ? role : 'invalid',
  identityVerified: false,
  delegation: 'not checked',
  routes: [],
  completed: false,
};
try {
  if (
    !['owner', 'worker', 'chief'].includes(role) ||
    typeof email !== 'string' ||
    !email.trim() ||
    !password
  )
    throw Error();
  browser = await chromium.launch();
  const context = await browser.newContext({
    locale: 'en-US',
    serviceWorkers: 'block',
    acceptDownloads: false,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  stage = 'normal portal sign-in';
  await page.goto(new URL('login?lang=en', base).href);
  const form = page.locator('form.login-card[data-hydrated="true"]');
  await form.locator('input[name=email]').fill(email);
  await form.locator('input[name=password]').fill(password);
  const [login] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url() === new URL('api/auth/sign-in/email', base).href && r.request().method() === 'POST',
    ),
    form.locator('button[type=submit]').click(),
  ]);
  if (!login.ok()) throw Error();
  await page.waitForURL((u) => u.origin === base.origin && u.pathname === base.pathname);
  stage = 'authenticated identity and role';
  const session = await page.request.get(new URL('api/auth/get-session', base).href, {
    maxRedirects: 0,
  });
  const user = session.ok() ? (await session.json())?.user : null;
  if (
    !user?.id ||
    user.email?.toLowerCase() !== email.trim().toLowerCase() ||
    user.role !== (role === 'owner' ? 'owner_admin' : 'worker')
  )
    throw Error();
  report.identityVerified = true;
  // After normal authentication refuse every write method, all cross-origin
  // traffic and every document outside the read-only page allowlist.
  await context.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (
      !['GET', 'HEAD'].includes(req.method()) ||
      url.origin !== base.origin ||
      (req.isNavigationRequest() && !target(req.url())) ||
      /\/(?:sign-out|logout|verify-email)(?:\/|$)/u.test(url.pathname) ||
      /\/notifications\/[^/]+(?:\/|$)/u.test(url.pathname)
    ) {
      await route.abort();
      return;
    }
    await route.continue();
  });
  stage = 'workforce and crew delegation';
  await page.locator('main').waitFor();
  const links = await page.locator('a[href]').evaluateAll((nodes) => nodes.map((a) => a.href));
  const hasCrew = links.some((h) => target(h)?.key === '/crew');
  const supplierProfile = links.some((h) => target(h)?.key === '/supplier/report');
  if (role !== 'owner' && (supplierProfile || hasCrew !== (role === 'chief'))) throw Error();
  // Only an active, unexpired grant on an active project produces the crew
  // navigation item. Check that the normal crew page also opens as a delegate.
  if (role === 'chief') {
    const response = await page.goto(new URL('crew?lang=en', base).href);
    if (
      response?.status() !== 200 ||
      !(await page.locator('#crew-project').count()) ||
      (await page.locator('[data-crew-operation=grant]').count())
    )
      throw Error();
  }
  report.delegation =
    role === 'chief' ? 'active' : role === 'worker' ? 'ordinary worker' : 'not applicable';
  const home = target(base.href);
  const destinations = new Map([[home.key, home]]);
  function addLinks(raw) {
    for (const href of raw) {
      const value = target(href);
      if (value && !destinations.has(value.key)) destinations.set(value.key, value);
    }
  }
  addLinks(links);
  for (const entry of destinations.values()) {
    stage = 'workspace read-only navigation';
    const response = await page.goto(entry.url, { waitUntil: 'domcontentloaded' });
    const status = response?.status() ?? 0;
    const final = target(page.url());
    const row = {
      route: entry.key,
      status,
      landed: final?.key ?? 'outside inventory',
      openedDisclosures: 0,
      links: [],
      controls: {},
    };
    report.routes.push(row);
    if (!final || status !== 200) continue;
    await page.locator('main').waitFor({ state: 'attached' });
    // Setting native details.open reveals the same panel without clicking a
    // potentially mixed-purpose trigger. Never submit forms or press edit/save.
    row.openedDisclosures = await page.locator('details:not([open])').evaluateAll((nodes) => {
      let count = 0;
      for (const node of nodes)
        if (node.getClientRects().length) {
          node.open = true;
          count++;
        }
      return count;
    });
    const discovered = await page
      .locator('a[href]')
      .evaluateAll((nodes) => nodes.filter((a) => a.getClientRects().length).map((a) => a.href));
    addLinks(discovered);
    row.links = [...new Set(discovered.map((href) => target(href)?.key).filter(Boolean))].sort();
    Object.assign(row, await inspect(page));
  }
  report.completed = report.routes.every(
    (row) => row.status === 200 && row.landed !== 'outside inventory',
  );
  if (!report.completed) {
    stage = 'one or more rendered destinations unavailable';
    throw Error();
  }
} catch {
  // Playwright errors can include URLs, HTML or field contents. Emit stage only.
  console.error('Role UI census stopped at ' + stage + '.');
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  writeFileSync('role-ui-census.json', JSON.stringify(report, null, 2) + '\n');
  console.log(
    'Verified identity: ' +
      report.identityVerified +
      '. Routes inspected: ' +
      report.routes.length +
      '.',
  );
}
