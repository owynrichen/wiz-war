import { configDefaults, defineConfig } from 'vitest/config';

// The engine's own tests only, for the mutation run (stryker.config.json, docs/architecture/change-safety.md).
export default defineConfig({
  test: {
    testTimeout: 60000,
    setupFiles: ['test/yieldBetweenTests.ts'],
    include: ['packages/engine/test/**/*.test.ts'],
    exclude: [...configDefaults.exclude, 'packages/engine/test/properties.test.ts', 'packages/engine/test/fuzz*.test.ts', 'packages/engine/test/golden.test.ts'],
  },
});
