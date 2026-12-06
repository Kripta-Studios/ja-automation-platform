import { defineConfig } from '@playwright/test';
import base from './playwright.config';

const deployed = process.env.JA_ELEMENT_DEPLOYED_IMAGE === '1';
const servers = Array.isArray(base.webServer) ? base.webServer : [base.webServer];
export default defineConfig({
  ...base,
  globalSetup: deployed ? undefined : base.globalSetup,
  webServer: deployed
    ? undefined
    : servers.filter((server): server is NonNullable<typeof server> =>
        Boolean(server?.url?.includes(':4174/')),
      ),
  testMatch: '**/role-element-inventory.spec.ts',
  workers: 1,
  retries: 0,
  projects: base.projects?.filter((project) => project.name === 'desktop'),
  use: { ...base.use, trace: 'off', screenshot: 'off', video: 'off' },
});
