import { defineConfig } from '@playwright/test';
import { join } from 'node:path';

/** verify6: release-4 invoice/documents send journeys (copy of document-send.browser.config.ts).
 * Local-only browser check of "Send project files" (Documents list). It needs a disposable,
 * already seeded database (demo-seed) given by JA_E2E_DATABASE_PATH / JA_E2E_DOCUMENT_ROOT and
 * JA_E2E_FIXTURE_TOKEN in the shell, and runs one `vite dev` portal on JA_DOCSEND_PORT
 * (default 4387). No mail leaves the machine: the spec delivers the queued request to an
 * in-process SMTP sink on 127.0.0.1.
 *
 *   JA_DOCSEND_BROWSER=1 pnpm exec playwright test -c tests/e2e/document-send.browser.config.ts
 */
const root = process.cwd();
const port = process.env.JA_DOCSEND_PORT ?? '4387';
const databasePath = process.env.JA_E2E_DATABASE_PATH;
const documentRoot = process.env.JA_E2E_DOCUMENT_ROOT;
if (process.env.JA_DOCSEND_BROWSER === '1' && (!databasePath || !documentRoot))
  throw new Error('Set JA_E2E_DATABASE_PATH and JA_E2E_DOCUMENT_ROOT to a disposable seeded database');

export default defineConfig({
  testDir: '.',
  testMatch: (process.env.JA_VERIFY6_MATCH ?? 'verify6-release4.browser.spec.ts').split(','),
  workers: 1,
  timeout: 300_000,
  globalSetup: './document-send.browser.setup.ts',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
    launchOptions:
      process.getuid?.() === 0
        ? { args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] }
        : undefined,
  },
  projects: [
    { name: 'laptop-1280', use: { viewport: { width: 1280, height: 800 } } },
    ...(process.env.JA_VERIFY6_PHONE === '1' ? [{ name: 'phone-390', use: { viewport: { width: 390, height: 844 } } }] : []),
  ],
  webServer: {
    // JA_DOCSEND_BUILT=1: serve an existing `vite build` output (steadier on a loaded machine).
    command:
      process.env.JA_DOCSEND_BUILT === '1'
        ? 'cd apps/portal && node build'
        : `cd apps/portal && npx vite dev --port ${port} --host 127.0.0.1 --strictPort`,
    url: `http://127.0.0.1:${port}/j-aautomation/app/login`,
    cwd: root,
    reuseExistingServer: true,
    timeout: 300_000,
    env: {
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: port,
      ORIGIN: `http://127.0.0.1:${port}`,
      JA_DATABASE_PATH: databasePath ?? '',
      JA_MIGRATIONS_PATH: join(root, 'migrations'),
      JA_DOCUMENT_ROOT: documentRoot ?? '',
      JA_TENANT_ID: 'e2e-client-essential-tenant',
      JA_DEPLOYMENT_ID: 'e2e-client-essential-deployment',
      JA_OFFLINE_ENABLED: 'false',
      JA_AUTH_RATE_LIMIT_MAX: '500',
      JA_FIXTURE_RESET_DOCUMENTS: 'false',
      JA_AUTH_SECRET: 'e2e-only-secret-do-not-use-in-production',
      JA_PUBLIC_BASE_PATH: '/j-aautomation',
      JA_PORTAL_BASE_PATH: '/j-aautomation/app',
    },
  },
});
