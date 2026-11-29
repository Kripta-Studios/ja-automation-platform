#!/usr/bin/env node
/**
 * Development and test entry for the durable jobs runner (triage item 21).
 *
 * Production runs the bundled `deployment/jobs-build/jobs-run.mjs` (pnpm run jobs:build).
 * `deployment/scripts/jobs-run.mjs` imports the TypeScript sources of @ja/database and
 * @ja/reporting, which use syntax that plain `node` cannot strip
 * (ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX). This wrapper starts it with Node's documented
 * transform loader, the same way the runner tests do:
 *
 *   pnpm run ops:jobs:dev            # one cycle
 *   pnpm run ops:jobs:dev -- --loop  # keep running
 *
 * Environment (JA_DATABASE_PATH, JA_DOCUMENT_ROOT, JA_TENANT_ID, ...) is passed through.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const runner = fileURLToPath(new URL('./jobs-run.mjs', import.meta.url));
const child = spawn(
  process.execPath,
  [
    '--experimental-transform-types',
    '--disable-warning=ExperimentalWarning',
    runner,
    ...process.argv.slice(2),
  ],
  { stdio: 'inherit', env: process.env },
);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    if (!child.killed) child.kill(signal);
  });
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
