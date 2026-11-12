import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    testTimeout: 60000,
    // Vitest leaves one CPU idle by default; on 2-CPU CI runners that meant running every file in series.
    // Several suites also spend time waiting on servers and timers, so use every CPU (at least 2).
    maxWorkers: Math.max(2, availableParallelism()),
    minWorkers: 1,
    include: ['packages/*/src/**/*.test.ts', 'packages/*/test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      // The React client (packages/client) is exercised by the Playwright E2E
      // (packages/client/e2e/play.mjs), not unit tests, so it is excluded from
      // this gate. Process entry points contain no logic.
      include: ['packages/engine/src/**/*.ts', 'packages/ai/src/**/*.ts', 'packages/server/src/**/*.ts'],
      exclude: ['**/*.test.ts', 'packages/server/src/main.ts', 'packages/server/src/index.ts'],
      reporter: ['text-summary', 'text', 'json-summary'],
      // Constitution principle II: 90% project-level coverage.
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 80 },
    },
  },
});
