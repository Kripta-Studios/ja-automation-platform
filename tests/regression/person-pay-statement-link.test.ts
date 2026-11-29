import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

/**
 * Review 2026-11-29 #19 (owner decision): the worker pay statement is Owner-only, so
 * Finance no longer gets an "Open pay statement" button that ends on Access restricted.
 */
describe('person Pay tab: pay statement link', () => {
  it('renders the link only when the viewer may open the Owner-only statement', () => {
    const panel = read('apps/portal/src/lib/portal/sections/PersonPayPanel.svelte');
    const link = panel.indexOf('/app/manage/worker-pay?worker=');
    expect(link).toBeGreaterThan(0);
    const guard = panel.lastIndexOf('{#if canOpenPayStatement}', link);
    expect(guard).toBeGreaterThan(0);
    expect(panel.indexOf('{/if}', guard)).toBeGreaterThan(link);
    expect(panel).toContain('canOpenPayStatement = false');
  });

  it('passes the Owner team-management flag, never the Finance interval view', () => {
    const team = read('apps/portal/src/lib/portal/sections/TeamDirectorySection.svelte');
    expect(team).toContain('canOpenPayStatement={canManageTeam}');
    const route = read('apps/portal/src/routes/app/manage/worker-pay/+page.server.ts');
    expect(route).toContain(
      'new OwnerRecordManagement(context.sqlite).assertOwner(context.principal)',
    );
  });
});
