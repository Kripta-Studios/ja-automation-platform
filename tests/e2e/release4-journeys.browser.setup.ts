import { seedE2ECredentialAccounts } from './auth.js';

/** Sign-in accounts in the disposable database of release4-journeys.browser.config.ts. */
export default async function setup(): Promise<void> {
  if (process.env.JA_JOURNEYS_BROWSER !== '1') return;
  await seedE2ECredentialAccounts(process.env.JA_E2E_DATABASE_PATH!);
}
