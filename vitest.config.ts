import { configDefaults, defineConfig } from 'vitest/config';
import { active, load } from './tools/quarantine.mjs';

// quarantined files run separately and non-blocking (tools/quarantine.mjs vitest, docs/architecture/ci.md#quarantine)
const quarantined = process.env.QUARANTINE_RUN ? [] : active(load().vitest).map((e: { file: string }) => e.file);

export default defineConfig({
  test: {
    testTimeout: 60000,
    setupFiles: ['test/yieldBetweenTests.ts', 'test/clientEngineText.ts'],
    include: ['packages/*/src/**/*.test.ts', 'packages/*/test/**/*.test.ts'],
    exclude: [...configDefaults.exclude, ...quarantined],
    coverage: {
      provider: 'v8',
      // The React client (packages/client) is exercised by the Playwright E2E
      // (packages/client/e2e/play.mjs), not unit tests, so it is excluded from
      // this gate. Process entry points contain no logic.
      include: ['packages/engine/src/**/*.ts', 'packages/ai/src/**/*.ts', 'packages/host/src/**/*.ts', 'packages/server/src/**/*.ts'],
      exclude: ['**/*.test.ts', 'packages/server/src/main.ts', 'packages/server/src/index.ts'],
      reporter: ['text-summary', 'text', 'json-summary'],
      // Constitution principle II: 90% project-level coverage.
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 80 },
    },
  },
});
