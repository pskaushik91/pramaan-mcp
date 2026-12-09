// Gate G5: the scenario suite with the network modules replaced by functions that throw (SPEC §13, Security).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/conformance/**/*.test.ts', 'tests/no-network/**/*.test.ts'],
    setupFiles: ['tests/support/no-network.ts'],
    testTimeout: 30_000,
  },
});
