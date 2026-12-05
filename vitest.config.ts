import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'tests/**/*.test.ts',
      ...(process.env.R4_ACCEPTANCE === '1' ? ['tests/performance/finance-acceptance.ts'] : []),
      'apps/portal/src/lib/i18n/**/*.test.ts',
      'apps/portal/src/lib/portal/ui/form-validation.test.ts',
      'apps/portal/src/lib/portal/assistant/**/*.test.ts',
    ],
    // Integration runs reuse a migrated database template (see the stub for the
    // equivalence argument); every other run migrates each fixture from scratch.
    setupFiles:
      process.env.JA_TEST_DB_TEMPLATE === '1' ? ['tests/stubs/migrated-database-template.ts'] : [],
    testTimeout: 30_000,
    // Fixture setup builds a migrated database; under CI load it can pass the 10 s default.
    hookTimeout: 30_000,
    coverage: { reporter: ['text', 'json'] },
  },
  resolve: {
    alias: {
      '$app/paths': resolve(process.cwd(), 'tests/stubs/app-paths.ts'),
      $lib: resolve(process.cwd(), 'apps/portal/src/lib'),
    },
  },
});
