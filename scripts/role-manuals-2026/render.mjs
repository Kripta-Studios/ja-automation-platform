#!/usr/bin/env node
/**
 * Role manuals (November 2026): one short, task-first PDF per role and language.
 *
 *   node scripts/role-manuals-2026/render.mjs [persona ...]
 *
 * Source: scripts/role-manuals-2026/content/<persona>.<locale>.json (locale en|es|pt)
 * Images: docs/manuals/assets/role-2026-11/<persona>/<locale>/*.png (paths in the JSON
 *         are relative to the repository root)
 * Output: docs/manuals/JA_<Stem>_Manual_<EN|ES|PT>.pdf and .html (portable, images inlined)
 *
 * JSON shape:
 * {
 *   "persona": "worker", "locale": "en", "revision": "2026-11-29",
 *   "title": "Worker manual", "subtitle": "What you can do in the J&A portal and how",
 *   "intro": ["short paragraph", ...],
 *   "canDo": ["one line per thing this role can do", ...],
 *   "cannotDo": ["one line per thing this role cannot see or do", ...],
 *   "sections": [
 *     { "id": "log-hours", "title": "Log your hours",
 *       "goal": "one sentence: what you achieve",
 *       "where": "Bottom bar → Time → Log hours",
 *       "steps": ["Tap …", "Choose …"],
 *       "notes": ["optional short tip or warning"],
 *       "image": "docs/manuals/assets/role-2026-11/worker/en/time.png",
 *       "imageCaption": "optional caption" }
 *   ],
 *   "help": ["where to get help, one line each"]
 * }
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const contentDir = resolve(root, 'scripts/role-manuals-2026/content');
const outDir = resolve(root, 'docs/manuals');
const require = createRequire(resolve(root, 'package.json'));
const { chromium } = require('playwright');

export const STEMS = {
  worker: 'Worker',
  chief: 'Crew_Chief',
  manager: 'Project_Manager',
  finance: 'Finance',
  owner: 'Owner',
  auditor: 'Auditor',
  'supplier-coordinator': 'Supplier_Coordinator',
  'external-technician': 'External_Technician',
};
const LOCALES = ['en', 'es', 'pt'];
const UI = {
  en: { contents: 'Contents', canDo: 'What you can do', cannotDo: 'What you cannot see or do', where: 'Where', steps: 'How', notes: 'Good to know', help: 'Need help?', revision: 'Updated', page: 'Page' },
  es: { contents: 'Índice', canDo: 'Qué puedes hacer', cannotDo: 'Qué no puedes ver ni hacer', where: 'Dónde', steps: 'Cómo', notes: 'A tener en cuenta', help: '¿Necesitas ayuda?', revision: 'Actualizado', page: 'Página' },
  pt: { contents: 'Índice', canDo: 'O que você pode fazer', cannotDo: 'O que você não pode ver nem fazer', where: 'Onde', steps: 'Como', notes: 'Bom saber', help: 'Precisa de ajuda?', revision: 'Atualizado', page: 'Página' },
};

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** **bold** and `ui label` are the only inline markups allowed in the JSON text. */
const inline = (value) =>
  esc(value)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`(.+?)`/g, '<span class="ui">$1</span>');
const dataUri = (path) => {
  const file = resolve(root, path);
  if (!existsSync(file)) throw new Error(`Missing image: ${path}`);
  const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[extname(file).toLowerCase()];
  if (!type) throw new Error(`Unsupported image type: ${path}`);
  return `data:${type};base64,${readFileSync(file).toString('base64')}`;
};
const dateText = (iso, locale) =>
  new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-US', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T12:00:00Z`));

function validate(data, file) {
  const fail = (message) => {
    throw new Error(`${file}: ${message}`);
  };
  if (!STEMS[data.persona]) fail(`unknown persona ${data.persona}`);
  if (!LOCALES.includes(data.locale)) fail(`unknown locale ${data.locale}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.revision ?? '')) fail('revision must be YYYY-MM-DD');
  for (const key of ['title', 'subtitle']) if (!data[key]) fail(`missing ${key}`);
  for (const key of ['intro', 'canDo', 'cannotDo', 'sections', 'help'])
    if (!Array.isArray(data[key])) fail(`${key} must be an array`);
  if (!data.sections.length) fail('no sections');
  const ids = new Set();
  for (const section of data.sections) {
    if (!section.id || ids.has(section.id)) fail(`section id missing or duplicated: ${section.id}`);
    ids.add(section.id);
    for (const key of ['title', 'goal', 'where']) if (!section[key]) fail(`${section.id}: missing ${key}`);
    if (!Array.isArray(section.steps) || !section.steps.length) fail(`${section.id}: steps required`);
  }
  // Rates, margins and other people's pay belong only in the Owner (and Finance) manuals.
  if (!['owner', 'finance'].includes(data.persona)) {
    const text = JSON.stringify(data).toLowerCase();
    for (const word of ['margin', 'margen', 'margem', 'client rate', 'tarifa del cliente', 'taxa do cliente', 'markup'])
      if (text.includes(word)) fail(`non-owner manual mentions "${word}"`);
  }
}

function html(data) {
  const ui = UI[data.locale];
  const logo = dataUri('apps/portal/static/app/logo.png');
  const list = (items) => `<ul>${items.map((item) => `<li>${inline(item)}</li>`).join('')}</ul>`;
  const toc = data.sections
    .map((s, i) => `<li><a href="#${esc(s.id)}"><span>${i + 1}. ${esc(s.title)}</span></a></li>`)
    .join('');
  const sections = data.sections
    .map(
      (s, i) => `<section class="task" id="${esc(s.id)}">
  <div class="task-head">
  <h2><span class="num">${i + 1}</span>${esc(s.title)}</h2>
  <p class="goal">${inline(s.goal)}</p>
  <p class="where"><strong>${ui.where}:</strong> ${inline(s.where)}</p>
  <h3>${ui.steps}</h3>
  <ol>${s.steps.map((step) => `<li>${inline(step)}</li>`).join('')}</ol>
  </div>
  ${s.notes?.length ? `<div class="notes"><strong>${ui.notes}</strong>${list(s.notes)}</div>` : ''}
  ${s.image ? `<figure><img src="${dataUri(s.image)}" alt="${esc(s.imageCaption || s.title)}" />${s.imageCaption ? `<figcaption>${esc(s.imageCaption)}</figcaption>` : ''}</figure>` : ''}
</section>`,
    )
    .join('\n');
  return `<!doctype html>
<html lang="${data.locale === 'pt' ? 'pt-BR' : data.locale}"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(data.title)} · J&amp;A Automation</title>
<style>
  @page { size: A4; margin: 16mm 15mm 18mm; }
  :root { --ink:#14202e; --muted:#536173; --brand:#0d4a73; --line:#d6dde6; --soft:#f2f6fa; }
  * { box-sizing: border-box; }
  body { font: 10.5pt/1.5 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: var(--ink); margin: 0; background: #fff; }
  main { max-width: 760px; margin: 0 auto; padding: 0 4px; }
  .cover { min-height: 250mm; display: flex; flex-direction: column; justify-content: center; gap: 10mm; break-after: page; }
  .cover img { height: 22mm; width: auto; align-self: flex-start; }
  .cover h1 { font-size: 26pt; line-height: 1.15; margin: 0; color: var(--brand); }
  .cover .subtitle { font-size: 13pt; color: var(--muted); margin: 0; }
  .cover .meta { font-size: 10pt; color: var(--muted); border-top: 2px solid var(--brand); padding-top: 4mm; }
  .intro p { margin: 0 0 3mm; }
  h2 { font-size: 14pt; color: var(--brand); margin: 0 0 2mm; display: flex; gap: 3mm; align-items: baseline; break-after: avoid; }
  h2 .num { display: inline-grid; place-items: center; min-width: 8mm; height: 8mm; border-radius: 50%; background: var(--brand); color: #fff; font-size: 10.5pt; }
  h3 { font-size: 10.5pt; margin: 3mm 0 1mm; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); break-after: avoid; }
  .summary { display: grid; gap: 4mm; margin: 6mm 0; }
  .box { border: 1px solid var(--line); border-radius: 3mm; padding: 3mm 5mm; background: var(--soft); break-inside: avoid; }
  .box h2 { font-size: 12pt; }
  .box.no { background: #fff8f0; border-color: #f0d3b0; }
  .toc ol { list-style: none; padding: 0; margin: 0; columns: 2; column-gap: 8mm; }
  .toc li { margin: 0 0 1.5mm; break-inside: avoid; }
  .toc a { color: var(--ink); text-decoration: none; }
  .task { border-top: 1px solid var(--line); padding-top: 5mm; margin-top: 6mm; }
  /* Keep a task's title, goal, where and steps on one page (break-after on a flex h2 is not honoured). */
  .task-head { break-inside: avoid; }
  .goal { font-size: 11pt; margin: 0 0 2mm; }
  .where { background: var(--soft); border-left: 3px solid var(--brand); padding: 2mm 3mm; margin: 0 0 2mm; break-inside: avoid; }
  ol, ul { margin: 0 0 2mm; padding-left: 6mm; }
  li { margin: 0 0 1.2mm; }
  .ui { font-weight: 600; background: #e8eef5; border-radius: 1mm; padding: 0 1mm; white-space: nowrap; }
  .notes { border: 1px dashed var(--line); border-radius: 2mm; padding: 2mm 4mm; margin: 2mm 0; break-inside: avoid; }
  .notes ul { margin-top: 1mm; }
  figure { margin: 3mm 0 0; break-inside: avoid; }
  figure img { max-width: 100%; max-height: 120mm; border: 1px solid var(--line); border-radius: 2mm; display: block; margin: 0 auto; }
  figcaption { font-size: 9pt; color: var(--muted); text-align: center; margin-top: 1mm; }
  .help { margin-top: 8mm; break-inside: avoid; }
  @media screen { body { padding: 16px; } .cover { min-height: auto; padding: 24px 0 32px; } .toc ol { columns: 1; } }
</style></head>
<body><main>
<header class="cover">
  <img src="${logo}" alt="J&amp;A Automation" />
  <h1>${esc(data.title)}</h1>
  <p class="subtitle">${esc(data.subtitle)}</p>
  <div class="meta">J&amp;A Automation · ${ui.revision}: ${esc(dateText(data.revision, data.locale))}</div>
</header>
<div class="intro">${data.intro.map((p) => `<p>${inline(p)}</p>`).join('')}</div>
<div class="summary">
  <div class="box"><h2>${ui.canDo}</h2>${list(data.canDo)}</div>
  ${data.cannotDo.length ? `<div class="box no"><h2>${ui.cannotDo}</h2>${list(data.cannotDo)}</div>` : ''}
</div>
<nav class="toc box"><h2>${ui.contents}</h2><ol>${toc}</ol></nav>
${sections}
<div class="help box"><h2>${ui.help}</h2>${list(data.help)}</div>
</main></body></html>`;
}

async function main() {
  const wanted = new Set(process.argv.slice(2));
  const files = readdirSync(contentDir)
    .filter((name) => /^[a-z-]+\.(en|es|pt)\.json$/.test(name))
    .filter((name) => !wanted.size || wanted.has(name.split('.')[0]));
  if (!files.length) throw new Error('No content files to render');
  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch(
    process.env.JA_MANUAL_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.JA_MANUAL_CHROMIUM_EXECUTABLE_PATH }
      : {},
  );
  try {
    for (const name of files.sort()) {
      const data = JSON.parse(readFileSync(resolve(contentDir, name), 'utf8'));
      validate(data, name);
      const stem = `JA_${STEMS[data.persona]}_Manual_${data.locale.toUpperCase()}`;
      const page = html(data);
      writeFileSync(resolve(outDir, `${stem}.html`), page);
      const tab = await browser.newPage();
      await tab.setContent(page, { waitUntil: 'load' });
      await tab.pdf({
        path: resolve(outDir, `${stem}.pdf`),
        format: 'A4',
        printBackground: true,
        displayHeaderFooter: true,
        headerTemplate: '<span></span>',
        footerTemplate: `<div style="font-size:8px;width:100%;padding:0 15mm;color:#536173;display:flex;justify-content:space-between"><span>${esc(data.title)} · J&amp;A Automation</span><span>${UI[data.locale].page} <span class="pageNumber"></span>/<span class="totalPages"></span></span></div>`,
        margin: { top: '16mm', bottom: '18mm', left: '15mm', right: '15mm' },
      });
      await tab.close();
      console.log(`rendered ${stem}.pdf`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
