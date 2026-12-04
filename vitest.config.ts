import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'tests/**/*.test.ts',
      'apps/portal/src/lib/i18n/**/*.test.ts',
      'apps/portal/src/lib/portal/ui/form-validation.test.ts',
      'apps/portal/src/lib/portal/assistant/**/*.test.ts',
    ],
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
