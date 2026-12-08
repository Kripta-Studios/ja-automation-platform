#!/usr/bin/env node
// Money-wrap detector: finds money amounts ("$19,031.25", "EUR 1,080.00", "1.080,00 €", ...)
// that the browser renders across more than one line box (e.g. "$19,031." / "25").
//
// It does NOT start a server. Point it at a running portal (with a disposable demo DB):
//   MONEYWRAP_BASE=http://127.0.0.1:47321/j-aautomation/app \
//   MONEYWRAP_PASSWORD=moneywrap-local-only-password-1 \
//   node tests/e2e/money-wrap-detector.mjs [--roles owner,finance,pm,worker] [--widths 360,390,768,1024,1280,1440]
//        [--pages home,billing,...] [--out /tmp/claude-moneywrap-browser] [--no-shots] [--crawl]
//        [--inflate]   (rewrite rendered amounts ~10,000x longer in-page to stress layouts)
//
// Output: <out>/report.json (every hit) and <out>/shots/<role>-<page>-<width>-<n>.png (hit highlighted).
// Exit code 1 when any wrapped amount is found.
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
const widths = arg('widths', '360,390,768,1024,1280,1440').split(',').map(Number);
const roles = arg('roles', 'owner,finance,pm,worker').split(',');
const pageFilter = arg('pages', '')?.split(',').filter(Boolean);
const shots = !flag('no-shots');
const crawl = flag('crawl');
const inflate = flag('inflate');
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
    ['finance-activity', '/finance/activity'],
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
    ['pay', '/pay'],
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

const resolvers = {
  '@first-invoice': ['/billing?view=invoices', /\/app\/billing\/invoices\/[^/?#]+$/],
  '@first-project': ['/projects', /\/app\/projects\/[^/?#]+$/],
  '@first-client': ['/projects?view=clients', /\/app\/clients\/[^/?#]+$/],
  '@first-expense': ['/expenses', /\/app\/expenses\/[^/?#]+$/],
  '@first-report': ['/reports', /\/app\/reports\/[^/?#]+$/],
};

// Runs inside the page. Returns every money match rendered on >1 line box.
function detectInPage(inflate) {
  const money =
    /(?:[$€£]|\b[A-Z]{3}\b)[\s  ]?[-−]?\d+(?:[.,  ']\d+)*|[-−]?\d+(?:[.,  ']\d+)*[\s  ]?(?:[$€£]|\b[A-Z]{3}\b)/g;
  if (inflate) {
    // Stress mode: rewrite every rendered amount to a much larger one in the same format
    // ("$19,031.25" -> "$190,319,031.25", "1.080,00 €" -> "19.031.080,00 €") so long values
    // are exercised without mutating the database.
    const grow = (amount) =>
      amount.replace(/\d+(?:[.,  ']\d+)*/, (number) => {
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
      const tops = [];
      for (const r of rects) if (!tops.some((t) => Math.abs(t - r.top) < r.height / 2)) tops.push(r.top);
      if (tops.length < 2) continue;
      const style = getComputedStyle(parent);
      const id = `moneywrap-hit-${index++}`;
      parent.setAttribute('data-moneywrap-hit', id);
      const box = range.getBoundingClientRect();
      hits.push({
        id,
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
  return hits;
}

async function signIn(page, role) {
  await page.goto(`${base}/login`, { waitUntil: 'networkidle' });
  await page.locator('input[name="email"]').fill(emails[role]);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Continue to workspace' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 60_000, waitUntil: 'commit' });
  await page.waitForLoadState('networkidle');
}

async function resolvePath(page, path, cache) {
  const key = Object.keys(resolvers).find((k) => path.startsWith(k));
  if (!key) return path;
  if (!(key in cache)) {
    const [list, pattern] = resolvers[key];
    await page.goto(base + list, { waitUntil: 'networkidle' }).catch(() => {});
    const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.href));
    const found = hrefs.map((h) => new URL(h)).find((u) => pattern.test(u.pathname));
    cache[key] = found ? found.pathname.replace(/^.*\/app/, '') : null;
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
for (const role of roles) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    await signIn(page, role);
  } catch (error) {
    console.error(`[${role}] sign-in failed: ${error.message}`);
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
      await page.setViewportSize({ width, height: 900 });
      const response = await page.goto(base + path, { waitUntil: 'networkidle' }).catch((e) => e);
      const status = response?.status?.() ?? String(response);
      await page.waitForTimeout(250);
      const hits = await page.evaluate(detectInPage, inflate);
      visited.push({ role, label, path, width, status, hits: hits.length, url: page.url() });
      let shotIndex = 0;
      for (const hit of hits) {
        let shot = null;
        if (shots && !hit.insideHidden) {
          shot = join(out, 'shots', `${inflate ? 'inflated-' : ''}${role}-${label}-${width}-${shotIndex++}.png`);
          await page
            .evaluate((id) => {
              const el = document.querySelector(`[data-moneywrap-hit="${id}"]`);
              el?.scrollIntoView({ block: 'center' });
              if (el) el.style.outline = '2px solid #e00';
            }, hit.id)
            .catch(() => {});
          const el = page.locator(`[data-moneywrap-hit="${hit.id}"]`);
          const card = el.locator('xpath=ancestor-or-self::*[self::article or self::section or self::li or self::tr or self::div][1]');
          await (await card.count() ? card.first() : el)
            .screenshot({ path: shot, timeout: 5000 })
            .catch(() => page.screenshot({ path: shot }));
        }
        report.push({ role, page: label, path, width, ...hit, shot });
      }
      console.log(`[${role}] ${label} @${width}: status ${status}, ${hits.length} wrapped amount(s)` +
        (hits.length ? ' -> ' + hits.map((h) => JSON.stringify(h.amount)).join(', ') : ''));
    }
  }
  await context.close();
}
await browser.close();
const reportFile = join(out, inflate ? 'report-inflated.json' : 'report.json');
writeFileSync(reportFile, JSON.stringify({ base, widths, inflate, visited, hits: report }, null, 2));
console.log(`\n${report.length} wrapped amount(s). Report: ${reportFile}`);
process.exit(report.length ? 1 : 0);
