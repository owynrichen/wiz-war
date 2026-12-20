// The server under test for tools/protocol-fuzz.ts (spec 021 WS3): a LOCAL in-memory server in its own process, so the
// fuzzer's own load doesn't pollute the event-loop numbers. It reports to its parent over IPC: its port, then every
// second the event-loop delay (p99 and max since the last sample, ms) and memory. `gc` asks for a forced collection.
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { PackStore } from '../../packages/server/src/packs.js';
import { ReportStore } from '../../packages/server/src/reports.js';
import { startServer } from '../../packages/server/src/server.js';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { FileStore } from '../../packages/server/src/store.js';
import v8 from 'node:v8';
import vm from 'node:vm';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// not --expose-gc on the command line: Worker threads (the replay and AI pools) refuse some V8 flags in execArgv
v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc') as () => void;
const limits = JSON.parse(process.env.FUZZ_LIMITS ?? '{}');
const dir = mkdtempSync(join(tmpdir(), 'wizwar-fuzz-'));
// Like production, the server persists to a data directory; FUZZ_GUESTS returning players are already on file (every
// auth rewrites the guest list, so its size matters).
const dataDir = join(dir, 'data');
mkdirSync(join(dataDir, 'matches'), { recursive: true });
const now = Date.now();
writeFileSync(
  join(dataDir, 'guests.json'),
  JSON.stringify(
    Array.from({ length: Number(process.env.FUZZ_GUESTS ?? 3000) }, (_, i) => ({
      id: `g-old${i}`,
      token: `old-token-${i}-${'x'.repeat(20)}`,
      name: `Old ${i}`,
      matchId: null,
      lastSeen: now - i * 1000,
      tokenIssuedAt: now,
    })),
  ),
);
const srv = await startServer(Number(process.env.FUZZ_PORT ?? 0), {
  limits,
  store: new FileStore(dataDir, 30),
  dataDir,
  packs: new PackStore(null, {}),
  reports: new ReportStore(dir, { retentionDays: 1, maxReports: 50, maxBytes: 20 * 1024 * 1024 }),
  allowedOrigins: [],
  aiWorkers: Number(process.env.FUZZ_AI_WORKERS ?? 1),
});
const h = monitorEventLoopDelay({ resolution: 5 });
h.enable();
const mem = () => {
  const m = process.memoryUsage();
  return { heapUsed: m.heapUsed, rss: m.rss, external: m.external };
};
const byStatus = () => {
  const o: Record<string, number> = {};
  for (const m of srv.manager.matches.values()) o[m.status] = (o[m.status] ?? 0) + 1;
  return o;
};
setInterval(() => {
  process.send?.({ t: 'sample', p99: h.percentile(99) / 1e6, max: h.max / 1e6, ...mem(), matches: srv.manager.matches.size, guests: srv.manager.guests.size, status: byStatus() });
  h.reset();
}, 1000).unref();
process.on('message', (m: any) => {
  if (m?.t === 'gc') {
    gc();
    process.send?.({ t: 'gc', ...mem() });
  }
});
process.on('uncaughtException', (e) => {
  process.send?.({ t: 'crash', message: String(e?.stack ?? e) });
  process.exit(70);
});
process.on('unhandledRejection', (e) => {
  process.send?.({ t: 'crash', message: String((e as any)?.stack ?? e) });
  process.exit(71);
});
process.send?.({ t: 'ready', port: srv.port });
setInterval(() => {}, 1 << 30);
