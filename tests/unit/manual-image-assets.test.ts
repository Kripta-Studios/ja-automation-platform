import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { manualCatalog } from '../../apps/portal/src/lib/server/manual-catalog';

/**
 * Incident 2026-11-30: the new role manuals were in the repository but not copied into
 * the portal image (the Dockerfile lists the PDFs one by one), so every Help download
 * failed in production while local tests, which read docs/manuals, passed.
 */
describe('Help PDFs are shipped in the portal image', () => {
  it('copies every PDF the manual catalog serves into /app/manuals', () => {
    // The Dockerfile is checked in with CRLF endings; Docker accepts `\` + CRLF as a line
    // continuation, so normalise before joining continued COPY lines.
    const dockerfile = readFileSync('deployment/Dockerfile.portal', 'utf8').replace(/\r\n/gu, '\n');
    const copyLines = dockerfile
      .replace(/\\\n/gu, ' ')
      .split('\n')
      .filter((line) => line.startsWith('COPY ') && line.trim().endsWith('./manuals/'));
    const patterns = copyLines.flatMap((line) =>
      line
        .slice(5)
        .trim()
        .split(/\s+/u)
        .slice(0, -1)
        .map((path) => path.replace(/^docs\/manuals\//u, '')),
    );
    const matches = (name: string) =>
      patterns.some((pattern) =>
        new RegExp(`^${pattern.replace(/[.]/gu, '\\.').replace(/\*/gu, '[^/]*')}$`, 'u').test(name),
      );
    const missing = manualCatalog
      .flatMap((manual) => Object.values(manual.assets).map((asset) => asset!.sourceName))
      .filter((name) => !matches(name));
    expect(missing).toEqual([]);
  });
});
