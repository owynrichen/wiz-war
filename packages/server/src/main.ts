import { join } from 'node:path';
import { REPO_ROOT, startServer } from './server.js';
import { FileStore } from './store.js';
import { getVersion } from '../../../scripts/version.mjs';
import { initTelemetry, log } from './telemetry.js';

const telemetry = initTelemetry({ version: getVersion() });

const dataDir = process.env.DATA_DIR ?? join(REPO_ROOT, 'var');
const store = process.env.PERSIST === '0' ? undefined : new FileStore(dataDir, Number(process.env.RETENTION_DAYS ?? 30));
// Test servers open many browser sessions from one address at once (CI, npm run e2e:all); production keeps
// the defaults. NEW_GUESTS_PER_MINUTE, CONNECTIONS_PER_IP, MATCH_CREATES_PER_MINUTE, AI_MATCHES_PER_GUEST and
// AI_MATCHES_PER_IP override the abuse limits.
const limits = {
  ...(process.env.NEW_GUESTS_PER_MINUTE ? { newGuestsPerMinute: Number(process.env.NEW_GUESTS_PER_MINUTE) } : {}),
  ...(process.env.CONNECTIONS_PER_IP ? { connectionsPerIp: Number(process.env.CONNECTIONS_PER_IP) } : {}),
  ...(process.env.MATCH_CREATES_PER_MINUTE ? { matchCreatesPerMinute: Number(process.env.MATCH_CREATES_PER_MINUTE) } : {}),
  ...(process.env.AI_MATCHES_PER_GUEST ? { aiMatchesPerGuest: Number(process.env.AI_MATCHES_PER_GUEST) } : {}),
  ...(process.env.AI_MATCHES_PER_IP ? { aiMatchesPerIp: Number(process.env.AI_MATCHES_PER_IP) } : {}),
};
const { port, manager, version } = await startServer(undefined, { store, limits });
const restored = [...manager.matches.values()].filter((m) => m.status === 'playing').length;
log('INFO', `Wiz-War server ${version} listening on http://localhost:${port}${store ? ` (data: ${dataDir}, ${restored} match(es) restored)` : ' (no persistence)'}`, {
  'server.port': port,
  'wizwar.matches.restored': restored,
  'wizwar.telemetry.exporter': telemetry.otlp ? 'otlp' : 'console',
});
for (const sig of ['SIGTERM', 'SIGINT'] as const)
  process.once(sig, () => {
    void telemetry.shutdown().finally(() => process.exit(0));
  });
