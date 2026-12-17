import { defineConfig } from 'vitest/config';

// Tests de bout en bout : lancent la vraie app Electron (build de prod dans .vite/).
export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.e2e.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
