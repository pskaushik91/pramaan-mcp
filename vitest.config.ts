import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    exclude: ['tests/no-network/**', 'node_modules/**', 'vendor/**'],
    globalSetup: ['tests/support/build.ts'],
    testTimeout: 30_000,
  },
});
