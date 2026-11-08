import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    testTimeout: 60000,
    include: ['packages/*/src/**/*.test.ts', 'packages/*/test/**/*.test.ts'],
    coverage: {
      include: ['packages/engine/src/**/*.ts'],
      exclude: ['**/*.test.ts'],
    },
  },
});
