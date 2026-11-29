import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const detail = readFileSync(
  resolve(process.cwd(), 'apps/portal/src/routes/app/projects/[id]/+page.svelte'),
  'utf8',
);
const api = readFileSync(
  resolve(process.cwd(), 'apps/portal/src/routes/app/api/projects/[id]/finance-export/+server.ts'),
  'utf8',
);

// AUD-1 / triage item 20 (D8): the auditor downloads the project finance export
// read only. The button is offered to the auditor; invoice creation stays gated.
describe('auditor finance export button', () => {
  const panel = detail.slice(
    detail.indexOf('{#if canWriteFinance || isAuditor}'),
    detail.indexOf("t('Auditor access is read only. Finance actions remain unavailable.')"),
  );

  it('renders the export button for the auditor as well as finance', () => {
    expect(panel.length).toBeGreaterThan(0);
    expect(panel).toContain('id="finance-export-button"');
    expect(panel).toContain("{h('auditorExportNote')}");
  });

  it('keeps Create invoice draft and stream setup for finance writers only', () => {
    expect(panel).toContain('{#if canWriteFinance && activeBillingRules.length}<button');
    expect(panel).toContain('{#if canWriteFinance && !activeBillingRules.length}');
  });

  it('matches the API, which already lets the auditor download', () => {
    expect(api).toContain("'auditor_read_only'");
  });
});
