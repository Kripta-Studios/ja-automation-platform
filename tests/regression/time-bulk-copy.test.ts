import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OWNER_TIME_BLOCK_CODES } from '@ja/database';
import {
  TIME_BULK_BLOCK_CODES,
  TIME_BULK_COPY_KEYS,
  timeBulkBlockText,
  timeBulkText,
} from '../../apps/portal/src/lib/portal/time-bulk-copy';

/**
 * Owner request 2026-12-04 (BBS Mexico): the Hours list bulk changes speak en/es/pt, with an
 * explanation for every reason an entry cannot be changed, and only Owner/Finance get the
 * billing payload.
 */
const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
// Texts that are the same in every language on purpose (none today).
const invariant = new Set<string>([]);

describe('Hours list bulk copy', () => {
  it('has three non-empty, translated texts for every key', () => {
    expect(TIME_BULK_COPY_KEYS.length).toBeGreaterThan(60);
    for (const key of TIME_BULK_COPY_KEYS) {
      const [en, es, pt] = (['en', 'es', 'pt'] as const).map((locale) => timeBulkText(locale, key));
      for (const value of [en, es, pt]) expect(value.trim(), key).not.toBe('');
      if (invariant.has(key)) continue;
      expect(es, key).not.toBe(en);
      expect(pt, key).not.toBe(en);
    }
  });

  it('uses the singular text for one entry', () => {
    expect(timeBulkText('en', 'blockedCount', { count: 1 })).toBe("1 entry can't be changed here");
    expect(timeBulkText('en', 'blockedCount', { count: 3 })).toBe(
      "3 entries can't be changed here",
    );
    expect(timeBulkText('es', 'confirmDelete', { count: 1 })).toBe('Eliminar 1 entrada');
    expect(timeBulkText('pt', 'confirmDelete', { count: 0 })).toBe('Excluir 0 entradas');
    expect(timeBulkText('en', 'confirmMark', { hours: '16:00' })).toBe(
      'Remove 16:00 h from billing',
    );
  });

  it('explains every block code in every language, with a generic fallback', () => {
    expect([...TIME_BULK_BLOCK_CODES].sort()).toEqual([...OWNER_TIME_BLOCK_CODES].sort());
    for (const code of OWNER_TIME_BLOCK_CODES)
      for (const locale of ['en', 'es', 'pt'] as const) {
        const text = timeBulkBlockText(locale, code, { number: 'CP-IMPC-001' });
        expect(text.trim(), `${locale}:${code}`).not.toBe('');
        expect(text, `${locale}:${code}`).not.toContain('{');
      }
    expect(timeBulkBlockText('en', 'on_invoice', { number: 'CP-IMPC-001' })).toBe(
      'On invoice CP-IMPC-001',
    );
    expect(timeBulkBlockText('es', 'something_new')).toBe(
      timeBulkBlockText('es', 'record_blocked'),
    );
    expect(timeBulkBlockText('pt', 'on_invoice')).not.toContain('{number}');
  });

  it('builds drill.billing only for owner_admin and finance_admin', () => {
    const load = read('apps/portal/src/routes/app/[section]/section-load.ts');
    expect(load).toMatch(
      /const billingViewer = \['owner_admin', 'finance_admin'\]\.includes\(context\.principal\.role\);/u,
    );
    expect(load).toMatch(
      /if \(billingViewer && ownerTime && overview\.drill\?\.entries\.length\)/u,
    );
    expect(load.match(/overview\.drill\.billing = /gu)).toHaveLength(1);
    const exporter = read('apps/portal/src/routes/app/time/overview-export/+server.ts');
    expect(exporter).toMatch(
      /\['owner_admin', 'finance_admin'\]\.includes\(context\.principal\.role\)/u,
    );
  });

  it('uses alias b for its copy and keeps the overview hooks', () => {
    const overview = read('apps/portal/src/lib/portal/sections/TimeOverview.svelte');
    const bulk = read('apps/portal/src/lib/portal/sections/TimeOverviewBulk.svelte');
    expect(bulk).not.toMatch(/\b(?:t|translate|portalText)\(/u);
    expect(bulk).not.toContain('window.confirm');
    expect(overview).not.toContain('window.confirm');
    for (const hook of ['ov-drill', 'ov-entry-detail', 'ov-drill-range', 'ov-drill-next'])
      expect(overview).toContain(`data-testid="${hook}"`);
    // Never an interactive element inside the row link.
    expect(overview).toMatch(
      /<label class="ov-check-hit">[\s\S]*?<\/label>\s*\{@render entryLink/u,
    );
  });
});
