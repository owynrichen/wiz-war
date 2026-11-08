import { join } from 'node:path';
import { REPO_ROOT, startServer } from './server.js';
import { FileStore } from './store.js';

const dataDir = process.env.DATA_DIR ?? join(REPO_ROOT, 'var');
const store = process.env.PERSIST === '0' ? undefined : new FileStore(dataDir, Number(process.env.RETENTION_DAYS ?? 30));
const { port, manager, version } = await startServer(undefined, { store });
const restored = [...manager.matches.values()].filter((m) => m.status === 'playing').length;
console.log(`Wiz-War server ${version} listening on http://localhost:${port}${store ? ` (data: ${dataDir}, ${restored} match(es) restored)` : ' (no persistence)'}`);
