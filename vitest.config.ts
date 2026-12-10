import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    exclude: ['tests/no-network/**', 'node_modules/**', 'vendor/**'],
    globalSetup: ['tests/support/build.ts'],
    testTimeout: 30_000,
    // Some beforeAll hooks run several comparisons and exports (tests/exports/schemas.test.ts runs six); on a loaded Windows
    // runner that took over Vitest's default 10 s for hooks. Hooks get the same kind of room as tests.
    hookTimeout: 60_000,
  },
});
