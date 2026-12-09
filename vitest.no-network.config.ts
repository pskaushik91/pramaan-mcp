// Gate G5: the scenario suite and the suites of the discovery and comparison tools with the network modules replaced by functions that throw (SPEC §13, Security).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/conformance/**/*.test.ts', 'tests/discovery/**/*.test.ts', 'tests/formats/**/*.test.ts', 'tests/differential/**/*.test.ts', 'tests/results/**/*.test.ts', 'tests/exports/**/*.test.ts', 'tests/security/**/*.test.ts', 'tests/no-network/**/*.test.ts'],
    setupFiles: ['tests/support/no-network.ts'],
    testTimeout: 30_000,
  },
});
