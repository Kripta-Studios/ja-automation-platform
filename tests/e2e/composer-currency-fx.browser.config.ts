import { defineConfig } from '@playwright/test';
import { join } from 'node:path';

/**
 * Local-only browser check of the New invoice currency seams: the project currency switch clears
 * row edits (with a note), and "Invoice in another currency" (per-invoice FX) shows, overrides and
 * applies a rate. Needs a disposable, already seeded database (demo-seed) given by
 * JA_E2E_DATABASE_PATH / JA_E2E_DOCUMENT_ROOT and JA_E2E_FIXTURE_TOKEN in the shell, and runs one
 * `vite dev` portal on JA_COMPOSERFX_PORT (default 4293). Screenshots: JA_COMPOSERFX_SHOTS.
 *
 *   JA_COMPOSERFX_BROWSER=1 pnpm exec playwright test -c tests/e2e/composer-currency-fx.browser.config.ts
 */
const root = process.cwd();
const port = process.env.JA_COMPOSERFX_PORT ?? '4293';
const databasePath = process.env.JA_E2E_DATABASE_PATH;
const documentRoot = process.env.JA_E2E_DOCUMENT_ROOT;
if (process.env.JA_COMPOSERFX_BROWSER === '1' && (!databasePath || !documentRoot))
  throw new Error('Set JA_E2E_DATABASE_PATH and JA_E2E_DOCUMENT_ROOT to a disposable seeded database');

export default defineConfig({
  testDir: '.',
  testMatch: 'composer-currency-fx.browser.spec.ts',
  workers: 1,
  timeout: 180_000,
  globalSetup: './composer-currency-fx.browser.setup.ts',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
    launchOptions:
      process.getuid?.() === 0
        ? { args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] }
        : undefined,
  },
  // One journey (it changes the project currency); the spec takes 390 px shots by resizing.
  projects: [{ name: 'laptop-1280', use: { viewport: { width: 1280, height: 800 } } }],
  webServer: {
    command: `cd apps/portal && npx vite dev --port ${port} --host 127.0.0.1 --strictPort`,
    url: `http://127.0.0.1:${port}/j-aautomation/app/login`,
    cwd: root,
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      NODE_ENV: 'development',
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
