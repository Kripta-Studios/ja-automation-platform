import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Requirement coverage: V31-011/013/014/016, V32-001 and V33-017.

const readSource = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8');

const shellSource = (): string => readSource('apps/portal/src/lib/PortalShell.svelte');

const sectionBlock = (source: string, section: string): string => {
  const start = source.indexOf(`{:else if data.section === '${section}'}`);
  if (start < 0) return '';
  const end = source.indexOf("{:else if data.section === '", start + 1);
  return source.slice(start, end < 0 ? source.length : end);
};

describe('requested portal UI regressions (RED characterization)', () => {
  it('derives the page heading from section plus query view for Clients, Team, Invoices and PLC', () => {
    const source = shellSource();
    const titleBinding = source.match(/const currentTitle\s*=\s*\$derived\(([\s\S]*?)\);/);
    expect(titleBinding, 'PortalShell must expose one reactive current-title binding').toBeTruthy();
    expect(
      titleBinding?.[1],
      'the h1 binding must react to the current query view, not only data.section',
    ).toMatch(/view|url|searchParams|titleFor/i);

    const navigation = readSource('apps/portal/src/lib/portal-navigation.ts');
    const routeSource = `${source}\n${navigation}`;
    expect(navigation).toMatch(
      /projects:\s*\{[\s\S]*?clients:\s*'Clients',[\s\S]*?team:\s*'Team'/,
    );
    expect(navigation).toMatch(/reports:\s*\{[\s\S]*?technical:\s*'PLC \/ technical reports'/);
    expect(navigation).toMatch(/billing:\s*\{[\s\S]*?invoices:\s*'Invoices'/);
    expect(routeSource).toContain('portalTitleFor(data.section, currentView)');
  });

  it('places project actions under the page title and before Authorized projects', () => {
    const projects = sectionBlock(shellSource(), 'projects');
    const workflowActions = projects.indexOf('class="project-toolbar"');
    const authorized = projects.indexOf("title={translate('Authorized projects')}");
    const firstAdminPanel = projects.indexOf('data-project-more-tools');
    expect(workflowActions, 'Projects must expose the management toolbar').toBeGreaterThan(
      -1,
    );
    expect(authorized, 'Projects must render the authorized-projects surface').toBeGreaterThan(-1);
    expect(firstAdminPanel, 'Projects must retain its administrative panels').toBeGreaterThan(-1);
    expect(
      workflowActions,
      'action buttons should sit under J&A / PROJECTS, above Authorized projects',
    ).toBeLessThan(authorized);
    expect(
      authorized,
      'authorized projects should still precede collapsible admin panels',
    ).toBeLessThan(firstAdminPanel);
  });

  it('keeps the period report register in the collapsible report flow so it can reflow upward', () => {
    const report = readSource('apps/portal/src/lib/portal/sections/ReportSection.svelte');
    const css = readSource('apps/portal/src/styles/portal/primitives.css');
    const generator = report.indexOf('class="report-generator"');
    const register = report.indexOf('class="report-period-register"');
    expect(
      generator,
      'the period generator must remain in the report document flow',
    ).toBeGreaterThan(-1);
    expect(
      register,
      'the generated period register must remain in the report document flow',
    ).toBeGreaterThan(generator);
    expect(css).toMatch(/\.report-page\s*\{[\s\S]*?display\s*:\s*grid[\s\S]*?gap\s*:/i);
    expect(css).not.toMatch(/\.report-period-register\s*\{[\s\S]*?grid-(?:row|column)\s*:/i);
  });

  it('hides portal chrome in print media and exposes Print Report on source records', () => {
    const responsive = readSource('apps/portal/src/styles/portal/responsive.css');
    const printRule = responsive.match(/@media print[\s\S]*$/)?.[0] ?? '';
    expect(printRule).toMatch(/portal-layout\s*>\s*aside/);
    expect(printRule).toMatch(/portal-layout\s*>\s*header/);
    expect(printRule).toMatch(/portal-layout\s*>\s*main/);

    for (const route of [
      'apps/portal/src/routes/app/reports/[id]/+page.svelte',
      'apps/portal/src/routes/app/time/[id]/+page.svelte',
      'apps/portal/src/routes/app/expenses/[id]/+page.svelte',
    ]) {
      const source = readSource(route);
      expect(source, `${route} needs a real print action`).toMatch(/Print Report/i);
      expect(source, `${route} needs a window.print implementation`).toMatch(/window\.print\s*\(/);
      expect(source, `${route} print controls must be excluded from the document`).toMatch(
        /no-print/,
      );
    }
  });

  it('uses SVG chevrons and a centered settings-wheel hole instead of text glyphs', () => {
    const chrome = readSource('apps/portal/src/lib/PortalChrome.svelte');
    expect(chrome).not.toMatch(/class="account-chevron"[^>]*>[\s\S]*[⌄⌃]/);
    expect(chrome).toMatch(/class="account-chevron"[\s\S]*?<svg[\s\S]*?<path/);

    // Icon paths live in the shared nav-icons module (sidebar and phone bar).
    const icons = readSource('apps/portal/src/lib/portal/nav-icons.ts');
    const settingsPath = icons.match(/Settings:\s*['"]([^'"]+)['"]/)?.[1] ?? '';
    expect(settingsPath, 'Settings must use the centered gear path').toContain('M12 8a4');
    const navIcon = readSource('apps/portal/src/lib/PortalNavIcon.svelte');
    expect(navIcon).toMatch(/<circle\s+cx="12"\s+cy="12"/);
  });

  it('uses a stylesheet-backed drawer scroll lock instead of CSP-blocked inline styles', () => {
    const chrome = readSource('apps/portal/src/lib/PortalChrome.svelte');
    const shell = readSource('apps/portal/src/styles/portal/shell.css');
    expect(chrome).not.toMatch(/(?:document\.(?:documentElement|body)|\b(?:root|body))\.style\./);
    expect(chrome).toMatch(/classList\.add\(drawerScrollLockClass\)/);
    expect(chrome).toMatch(/classList\.remove\(drawerScrollLockClass\)/);
    expect(shell).toMatch(
      /html\.portal-drawer-open\s*,\s*body\.portal-drawer-open\s*\{[\s\S]*?overflow:\s*hidden\s*;/,
    );
  });

  it('renders client-contact actions from record ids rather than asking users to type UUIDs', () => {
    const projects = readSource('apps/portal/src/lib/portal/sections/ClientDirectorySection.svelte');
    expect(projects).toContain('client-directory__contact-list');
    expect(projects).toMatch(/each relatedContacts as contact/);
    expect(projects).toMatch(/(?:Edit|Update) contact/i);
    // R2 (plan 04 section 9.2): a contact is archived with Undo, never hard-deleted.
    expect(projects).toContain('<ContactArchiveButton');
    expect(projects).not.toMatch(/Delete contact/i);
    expect(projects).not.toMatch(/Contact UUID/);
    expect(
      projects,
      'contact update/delete actions must carry the selected contact id from the rendered record',
    ).toMatch(/type="hidden" name="contactId" value=\{value\(contact, \'id\'\)\}/);
  });

  it('gives owner/admin the worker selector needed to manage skills and availability', () => {
    const load = readSource('apps/portal/src/routes/app/[section]/section-load.ts');
    const profile = sectionBlock(shellSource(), 'profile');
    const profileStart = load.indexOf("case 'profile':");
    const profileEnd = load.indexOf("case 'notifications':", profileStart + 1);
    const profileLoad = load.slice(profileStart, profileEnd < 0 ? load.length : profileEnd);
    expect(profileLoad).toMatch(/workers\s*:/);
    expect(profileLoad).toMatch(/listAllWorkers/);
    expect(profile).toMatch(/Expertise and availability/);
    expect(profile).toMatch(/name="workerId"/);
    expect(profile).toMatch(/name="worker"[\s\S]*?each data\.workers/);
  });
});
