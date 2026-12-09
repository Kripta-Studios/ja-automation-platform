#!/usr/bin/env node
// Money-wrap detector: finds money amounts ("$19,031.25", "EUR 1,080.00", "1.080,00 €", ...)
// that the browser renders across more than one line box (e.g. "$19,031." / "25").
//
// It does NOT start a server. Point it at a running portal with a disposable demo DB, e.g.:
//   seed:   JA_DATABASE_PATH=/tmp/claude-moneywrap-x/data/app.sqlite JA_DOCUMENT_ROOT=/tmp/claude-moneywrap-x/data/docs \
//           JA_MIGRATIONS_PATH=$PWD/migrations JA_TENANT_ID=e2e-client-essential-tenant \
//           JA_DEPLOYMENT_ID=e2e-client-essential-deployment JA_FIXTURE_RESET_DOCUMENTS=false \
//           JA_AUTH_SECRET=e2e-only-secret-do-not-use-in-production \
//           node --experimental-transform-types packages/database/src/demo-seed.ts
//           then give the demo users the password below (credential `account` rows, better-auth hashPassword).
//   serve:  same env + ORIGIN=http://127.0.0.1:47431 JA_PUBLIC_BASE_PATH=/j-aautomation JA_PORTAL_BASE_PATH=/j-aautomation/app,
//           in apps/portal: npx vite dev --port 47431 --host 127.0.0.1 --strictPort
//           (on a shared box wrap server+detector in /home/kripta/ja-invoice-line-edit-20261208/heavy.sh).
// then:
//   MONEYWRAP_BASE=http://127.0.0.1:47321/j-aautomation/app \
//   MONEYWRAP_PASSWORD=moneywrap-local-only-password-1 \
//   node tests/e2e/money-wrap-detector.mjs [--roles owner,finance,pm,worker] [--widths 320,360,390,414,768,1024,1280,1440]
//        [--pages home,billing,...] [--out /tmp/claude-moneywrap-browser] [--no-shots] [--crawl]
//        [--inflate]   (rewrite rendered amounts ~10,000x longer in-page to stress layouts)
//        [--lang es|pt] (append ?lang= so "1.080,00 €" / "US$ 1.080,00" formats are measured)
//
// Every hit has a `kind`: "wrap" (the amount spans more than one line box), "clipped" (the amount
// runs past an overflow:hidden/clip ancestor, so part of it is cut off or ellipsized) or
// "overflow" (it runs out of its own block/flex-item box into a neighbour), or
// "offscreen" (it runs past the right edge of the viewport with no scrolling ancestor).
// Output: <out>/report.json (every hit) and <out>/shots/<role>-<page>-<width>-<n>.png (hit highlighted).
// Exit code 1 when any wrapped amount is found, 2 when none was found but some page/width could not be measured.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
const flag = (name) => args.includes(`--${name}`);

const base = (process.env.MONEYWRAP_BASE ?? 'http://127.0.0.1:47321/j-aautomation/app').replace(/\/$/, '');
const password = process.env.MONEYWRAP_PASSWORD ?? 'moneywrap-local-only-password-1';
const out = arg('out', '/tmp/claude-moneywrap-browser');
const widths = arg('widths', '320,360,390,414,768,1024,1280,1440').split(',').map(Number);
const roles = arg('roles', 'owner,finance,pm,worker').split(',');
const pageFilter = arg('pages', '')?.split(',').filter(Boolean);
const shots = !flag('no-shots');
const crawl = flag('crawl');
const inflate = flag('inflate');
const lang = arg('lang', ''); // e.g. "es" or "pt" to exercise "1.080,00 €"-style formats
const withLang = (path) => (lang ? `${path}${path.includes('?') ? '&' : '?'}lang=${lang}` : path);
const executablePath = process.env.JA_PLAYWRIGHT_EXECUTABLE_PATH || undefined;

const emails = {
  owner: 'owner@demo.jaautomation.test',
  finance: 'finance@demo.jaautomation.test',
  pm: 'pm@demo.jaautomation.test',
  worker: 'worker@demo.jaautomation.test',
};

// Page list: [label, path]. "@first-invoice", "@first-project", ... are resolved from links on
// list pages so the script works against any seeded DB.
const pagesFor = {
  owner: [
    ['home', ''],
    ['billing', '/billing'],
    ['billing-invoices', '/billing?view=invoices'],
    ['invoice-detail', '@first-invoice'],
    ['invoice-new', '/billing?compose=1'],
    ['projects', '/projects'],
    ['projects-clients', '/projects?view=clients'],
    ['project-detail', '@first-project'],
    ['project-billing', '@first-project?tab=billing'],
    ['project-commercial', '@first-project?tab=commercial'],
    ['project-calculation', '@first-project/calculation'],
    ['client-detail', '@first-client'],
    ['expenses', '/expenses'],
    ['expenses-overview', '/expenses?view=overview'],
    ['expense-detail', '@first-expense'],
    ['ledger', '/ledger'],
    ['finance', '/finance'],
    ['finance-commercial', '/finance?view=commercial'],
    ['finance-economic', '/finance?view=economic'],
    ['finance-cash', '/finance/cash'],
    ['finance-conversions', '/finance/conversions'],
    ['finance-ready', '/finance/ready'],
    ['finance-activity', '@first-activity'],
    ['finance-subcontractors', '/finance/subcontractors'],
    ['accounting', '/accounting'],
    ['reports', '/reports'],
    ['report-detail', '@first-report'],
    ['pay', '/pay'],
    ['worker-pay', '/manage/worker-pay'],
    ['approvals', '/approvals'],
    ['time', '/time'],
    ['time-overview', '/time?view=overview'],
    ['planning', '/planning'],
    ['audit', '/audit'],
  ],
  finance: [
    ['home', ''],
    ['billing', '/billing'],
    ['invoice-detail', '@first-invoice'],
    ['projects', '/projects'],
    ['project-billing', '@first-project?tab=billing'],
    ['expenses', '/expenses'],
    ['ledger', '/ledger'],
    ['finance', '/finance'],
    ['finance-cash', '/finance/cash'],
    ['accounting', '/accounting'],
    ['reports', '/reports'],
    // No '/pay' here: a finance admin has no own pay (403 by design; only worker/PM do).
    ['approvals', '/approvals'],
  ],
  pm: [
    ['home', ''],
    ['projects', '/projects'],
    ['project-detail', '@first-project'],
    ['expenses', '/expenses'],
    ['reports', '/reports'],
    ['pay', '/pay'],
    ['approvals', '/approvals'],
    ['time', '/time'],
  ],
  worker: [
    ['home', ''],
    ['expenses', '/expenses'],
    ['pay', '/pay'],
    ['reports', '/reports'],
    ['time', '/time'],
  ],
};

// Each resolver: [list page, pathname pattern, keep the link's query string?] candidates, tried in order.
const expenseLink = /\/app\/expenses\/[0-9a-f]{8}-[0-9a-f-]{27}$/i;
const resolvers = {
  '@first-invoice': [['/billing?view=invoices', /\/app\/billing\/invoices\/[0-9a-f]{8}-[0-9a-f-]{27}$/i]],
  '@first-project': [['/projects', /\/app\/projects\/[0-9a-f]{8}-[0-9a-f-]{27}$/i]],
  '@first-client': [['/projects?view=clients', /\/app\/clients\/[0-9a-f]{8}-[0-9a-f-]{27}$/i]],
  // The owner's /expenses opens on a review view without row links; fall back to other lists.
  '@first-expense': [['/expenses', expenseLink], ['/finance/cash', expenseLink], ['/approvals', expenseLink]],
  '@first-report': [['/reports', /\/app\/reports\/[0-9a-f]{8}-[0-9a-f-]{27}$/i]],
  // /finance/activity answers 400 without ?metric=&currency=; take a real link from the money overview.
  // (?view=overview: a bare /finance reopens the last view the person chose, e.g. economic.)
  '@first-activity': [['/finance?view=overview', /\/app\/finance\/activity$/i, true]],
};

// Runs inside the page. Returns every money match rendered on >1 line box.
function detectInPage(inflate) {
  const money =
    /(?:[$€£]|\b(?!UTC\b|GMT\b)[A-Z]{3}\b)[\s\u00a0\u202f]?[-−]?\d+(?:[.,\u00a0\u202f']\d+)*|[-−]?\d+(?:[.,\u00a0\u202f']\d+)*[\s\u00a0\u202f]?(?:[$€£]|\b(?!UTC\b|GMT\b)[A-Z]{3}\b)/g;
  if (inflate) {
    // Stress mode: rewrite every rendered amount to a much larger one in the same format
    // ("$19,031.25" -> "$190,319,031.25", "1.080,00 €" -> "19.031.080,00 €") so long values
    // are exercised without mutating the database.
    const grow = (amount) =>
      amount.replace(/\d+(?:[.,\u00a0\u202f']\d+)*/, (number) => {
        const decimal = /([.,])(\d{1,2})$/.exec(number);
        const integer = decimal ? number.slice(0, -decimal[0].length) : number;
        const group = (/[^\d]/.exec(integer) ?? [decimal?.[1] === ',' ? '.' : ','])[0];
        const digits = ('1903' + integer.replace(/\D/g, '')).replace(/^0+/, '');
        return digits.replace(/\B(?=(\d{3})+(?!\d))/g, group) + (decimal ? decimal[0] : '');
      });
    const nodes = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (/\d/.test(n.nodeValue ?? '')) nodes.push(n);
    for (const n of nodes) {
      if (n.parentElement?.closest('script,style,template,noscript,input,textarea')) continue;
      const next = n.nodeValue.replace(money, (m) => (m.replace(/\D/g, '').length >= 2 ? grow(m) : m));
      if (next !== n.nodeValue) n.nodeValue = next;
    }
  }
  const cssPath = (el) => {
    const parts = [];
    for (let node = el; node && node.nodeType === 1 && parts.length < 7; node = node.parentElement) {
      let part = node.localName;
      if (node.id) {
        parts.unshift(`${part}#${node.id}`);
        break;
      }
      const classes = [...node.classList].filter((c) => !c.startsWith('svelte-')).slice(0, 3);
      if (classes.length) part += '.' + classes.join('.');
      parts.unshift(part);
    }
    return parts.join(' > ');
  };
  // Group glyph rects into visual lines: a rect starts a new line only when it does not overlap
  // (by more than half its height) the vertical band of any line already seen.
  const lineBands = (rects) => {
    const bands = [];
    for (const r of [...rects].sort((a, b) => a.top - b.top)) {
      const band = bands.find((b) => Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top) > Math.min(b.bottom - b.top, r.height) / 2);
      if (band) {
        band.top = Math.min(band.top, r.top);
        band.bottom = Math.max(band.bottom, r.bottom);
      } else bands.push({ top: r.top, bottom: r.bottom });
    }
    return bands.map((b) => b.top);
  };
  // An amount on one line can still be broken visually: cut by an overflow:hidden/clip ancestor
  // (or ellipsized), or pushed past the viewport edge. Horizontal scroll containers (tables)
  // are intentional and do not count.
  const viewportWidth = document.documentElement.clientWidth;
  const overflowKind = (el, box) => {
    if (box.width < 0.5 || box.height < 0.5) return null;
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === 'inline' || style.display === 'contents') continue;
      const r = node.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return null; // visually-hidden helpers
      const outside = box.right > r.right + 1 || box.left < r.left - 1;
      const ox = style.overflowX;
      if (ox === 'auto' || ox === 'scroll') return null; // intentional horizontal scroller
      if (ox !== 'visible') {
        if (outside) return 'clipped';
        if (node === el && style.textOverflow === 'ellipsis' && node.scrollWidth > node.clientWidth + 1) return 'clipped';
        return null;
      }
      // Overflow: the amount runs out of its own box or an enclosing card/cell, so it collides
      // with or is painted under a neighbour (e.g. an amount slid under a "Create invoice" button).
      if (outside) return 'overflow';
    }
    return box.right > viewportWidth + 1 ? 'offscreen' : null;
  };
  const hits = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let index = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? '';
    if (!/\d/.test(text)) continue;
    const parent = node.parentElement;
    if (!parent || parent.closest('script,style,template,noscript')) continue;
    money.lastIndex = 0;
    for (let match = money.exec(text); match; match = money.exec(text)) {
      const raw = match[0].replace(/\s+$/u, '');
      if (!/\d/.test(raw) || raw.replace(/\D/g, '').length < 2) continue;
      // Skip year/ID-like tokens such as "INV 2026" with no separator? keep: digits-only ISO amounts are money too.
      const range = document.createRange();
      range.setStart(node, match.index);
      range.setEnd(node, match.index + raw.length);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
      if (!rects.length) continue;
      const tops = lineBands(rects);
      const kind = tops.length >= 2 ? 'wrap' : overflowKind(parent, range.getBoundingClientRect());
      if (!kind) continue;
      const style = getComputedStyle(parent);
      const id = `moneywrap-hit-${index++}`;
      parent.setAttribute('data-moneywrap-hit', id);
      const box = range.getBoundingClientRect();
      hits.push({
        id,
        kind,
        amount: raw,
        lines: tops.length,
        context: (parent.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 160),
        selector: cssPath(parent),
        whiteSpace: style.whiteSpace,
        overflowWrap: style.overflowWrap,
        wordBreak: style.wordBreak,
        display: style.display,
        elementWidth: Math.round(parent.getBoundingClientRect().width),
        rect: { x: box.x + scrollX, y: box.y + scrollY, w: box.width, h: box.height },
        insideHidden: !parent.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }),
      });
    }
  }
  // Second pass: amounts split over several text nodes (e.g. <span>$</span>19,031<small>.25</small>)
  // are invisible to the per-text-node scan above, so measure small elements whose whole text is
  // one amount but which contain more than one text node.
  const whole = new RegExp(`^(?:${money.source})$`, 'u');
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('script,style,template,noscript') || el.childElementCount === 0) continue;
    const text = (el.textContent ?? '').replace(/\s+/gu, ' ').trim();
    if (text.length > 40 || !whole.test(text) || text.replace(/\D/g, '').length < 2) continue;
    if (el.querySelector('[data-moneywrap-hit]') || el.closest('[data-moneywrap-hit]')) continue;
    // Only glyph boxes of the text nodes count; element boxes (padding, inline-block chips)
    // would otherwise look like extra lines.
    const textNodes = [];
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = tw.nextNode(); t; t = tw.nextNode()) if ((t.nodeValue ?? '').trim()) textNodes.push(t);
    if (textNodes.length < 2) continue;
    const rects = textNodes.flatMap((t) => {
      const r = document.createRange();
      r.selectNodeContents(t);
      return [...r.getClientRects()].filter((x) => x.width > 0.5 && x.height > 0.5);
    });
    const range = document.createRange();
    range.selectNodeContents(el);
    const tops = lineBands(rects);
    const kind = tops.length >= 2 ? 'wrap' : overflowKind(el, range.getBoundingClientRect());
    if (!kind) continue;
    const style = getComputedStyle(el);
    const id = `moneywrap-hit-${index++}`;
    el.setAttribute('data-moneywrap-hit', id);
    const box = range.getBoundingClientRect();
    hits.push({
      id,
      kind,
      amount: text,
      lines: tops.length,
      context: text,
      selector: cssPath(el) + ' (multi-node)',
      whiteSpace: style.whiteSpace,
      overflowWrap: style.overflowWrap,
      wordBreak: style.wordBreak,
      display: style.display,
      elementWidth: Math.round(el.getBoundingClientRect().width),
      rect: { x: box.x + scrollX, y: box.y + scrollY, w: box.width, h: box.height },
      insideHidden: !el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }),
    });
  }
  return hits;
}

// Any Playwright call can stall on a starved renderer; never wait on one for more than `ms`.
const withTimeout = (promise, ms, what) =>
  Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${what} timed out`)), ms)),
  ]);

async function signIn(page, role) {
  // A cold `vite dev` compiles the whole shell on the first request: allow minutes, not seconds.
  await page.goto(`${base}/login`, { waitUntil: 'networkidle', timeout: 180_000 });
  await page.locator('input[name="email"]').fill(emails[role]);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Continue to workspace' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 240_000, waitUntil: 'commit' });
  await page.waitForLoadState('networkidle', { timeout: 180_000 });
}

async function resolvePath(page, path, cache) {
  const key = Object.keys(resolvers).find((k) => path.startsWith(k));
  if (!key) return path;
  if (!(key in cache)) {
    cache[key] = null;
    for (const [list, pattern, keepSearch] of resolvers[key]) {
      let hrefs = [];
      let found;
      // A loaded dev server can answer slowly: try each list page twice before giving up.
      for (let attempt = 0; attempt < 2 && !found; attempt++) {
        if (attempt) await new Promise((resolve) => setTimeout(resolve, 3000));
        await page.goto(base + list, { waitUntil: 'networkidle', timeout: 90_000 }).catch(() => {});
        hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.href)).catch(() => []);
        found = hrefs.map((h) => new URL(h)).find((u) => pattern.test(u.pathname));
      }
      if (!found) {
        console.warn(`resolver ${key}: nothing on ${list} (${hrefs.length} links, at ${page.url()})`);
        continue;
      }
      found.searchParams.delete('lang');
      cache[key] = found.pathname.replace(/^.*\/app/, '') + (keepSearch ? found.search : '');
      break;
    }
  }
  return cache[key] === null ? null : cache[key] + path.slice(key.length);
}

const browser = await chromium.launch({
  executablePath,
  args: process.getuid?.() === 0 ? ['--no-sandbox', '--disable-dev-shm-usage'] : undefined,
});
mkdirSync(join(out, 'shots'), { recursive: true });
const report = [];
const visited = [];
// Written after every page/width so an interrupted sweep still leaves its results behind.
const reportFile = join(out, `report${inflate ? '-inflated' : ''}${lang ? `-${lang}` : ''}.json`);
const writeReport = () =>
  writeFileSync(reportFile, JSON.stringify({ base, widths, inflate, visited, hits: report }, null, 2));
for (const role of roles) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  // Under `vite dev` other people's edits push HMR updates/full reloads that would reload the
  // page mid-measurement. Answer the HMR WebSocket locally (open but silent) so pages stay put.
  await context.routeWebSocket(/./, () => {});
  context.setDefaultTimeout(60_000);
  let page = await context.newPage();
  try {
    await signIn(page, role);
  } catch (error) {
    console.error(`[${role}] sign-in failed: ${error.message}`);
    visited.push({ role, label: 'sign-in', path: '/login', width: null, status: 'sign-in failed', hits: null });
    await context.close();
    continue;
  }
  const cache = {};
  let list = (pagesFor[role] ?? []).filter(([label]) => !pageFilter?.length || pageFilter.includes(label));
  if (crawl) {
    await page.goto(base, { waitUntil: 'networkidle' });
    const navLinks = await page.$$eval('nav a[href]', (as) => as.map((a) => a.getAttribute('href')));
    for (const href of navLinks) {
      const path = href?.replace(/^.*\/app/, '');
      if (path !== undefined && path.startsWith('/') && !list.some(([, p]) => p === path))
        list.push([`nav${path.replace(/[^a-z0-9]+/gi, '-')}`, path]);
    }
  }
  for (const [label, rawPath] of list) {
    const path = await resolvePath(page, rawPath, cache);
    if (path === null) {
      console.warn(`[${role}] ${label}: no link found for ${rawPath}`);
      continue;
    }
    for (const width of widths) {
      // A dev server shared with people editing the tree can answer 5xx for a moment and a
      // loaded machine can crash a renderer: retry, reopen the tab, and report what was skipped.
      let status = null;
      let hits = null;
      for (let attempt = 1; attempt <= 4 && hits === null; attempt++) {
        try {
          if (page.isClosed()) page = await context.newPage();
          await page.setViewportSize({ width, height: 900 });
          const response = await page.goto(base + withLang(path), { waitUntil: 'networkidle', timeout: 90_000 });
          status = response?.status?.() ?? null;
          if (status !== null && status >= 500 && attempt < 4) {
            await new Promise((resolve) => setTimeout(resolve, 3000 * attempt));
            continue;
          }
          await page.waitForTimeout(250);
          hits = await withTimeout(page.evaluate(detectInPage, inflate), 60_000, 'detector');
        } catch (error) {
          status = `error: ${String(error.message).split('\n')[0]}`;
          await withTimeout(page.close(), 10_000, 'close').catch(() => {});
          if (!page.isClosed()) page = await context.newPage();
          await new Promise((resolve) => setTimeout(resolve, 3000 * attempt));
        }
      }
      if (hits === null || (typeof status === 'number' && status >= 400)) {
        visited.push({ role, label, path, width, status, hits: null, url: page.isClosed() ? null : page.url() });
        console.warn(`[${role}] ${label} @${width}: NOT MEASURED (status ${status})`);
        writeReport();
        continue;
      }
      visited.push({ role, label, path, width, status, hits: hits.length, url: page.url() });
      let shotIndex = 0;
      for (const hit of hits) {
        let shot = null;
        if (shots && !hit.insideHidden) {
          shot = join(out, 'shots', `${inflate ? 'inflated-' : ''}${lang ? `${lang}-` : ''}${role}-${label}-${width}-${shotIndex++}.png`);
          await withTimeout(
            page.evaluate((id) => {
              const el = document.querySelector(`[data-moneywrap-hit="${id}"]`);
              el?.scrollIntoView({ block: 'center' });
              if (el) el.style.outline = '2px solid #e00';
            }, hit.id),
            10_000,
            'highlight',
          ).catch(() => {});
          const el = page.locator(`[data-moneywrap-hit="${hit.id}"]`);
          const card = el.locator('xpath=ancestor-or-self::*[self::article or self::section or self::li or self::tr or self::div][1]');
          await withTimeout(
            (async () => {
              await ((await card.count()) ? card.first() : el)
                .screenshot({ path: shot, timeout: 5000 })
                .catch(() => page.screenshot({ path: shot, timeout: 15_000 }));
            })(),
            30_000,
            'screenshot',
          ).catch(() => (shot = null));
        }
        report.push({ role, page: label, path, width, ...hit, shot });
      }
      console.log(`[${role}] ${label} @${width}: status ${status}, ${hits.length} wrapped amount(s)` +
        (hits.length ? ' -> ' + hits.map((h) => `${h.kind}:${JSON.stringify(h.amount)}`).join(', ') : ''));
      writeReport();
    }
  }
  await withTimeout(context.close(), 30_000, 'context close').catch(() => {});
}
await withTimeout(browser.close(), 30_000, 'browser close').catch(() => {});
writeReport();
console.log(`\n${report.length} wrapped amount(s). Report: ${reportFile}`);
const skipped = visited.filter((v) => v.hits === null);
if (skipped.length) console.log(`${skipped.length} page/width combination(s) NOT MEASURED (see "visited" in the report).`);
process.exit(report.length ? 1 : skipped.length ? 2 : 0);
