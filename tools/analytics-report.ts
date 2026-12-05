// npm run analytics:report [-- --json] [--data <dir>]: print the gameplay analytics aggregates (wiz-war-zkq) from
// DATA_DIR (default <repo>/var). Admin only: reads the server's files directly, never over the network.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnalyticsStore, formatReport } from '../packages/server/src/analytics.js';

const args = process.argv.slice(2);
const at = args.indexOf('--data');
const dataDir = at >= 0 ? args[at + 1] : (process.env.DATA_DIR ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'var'));
const store = new AnalyticsStore(dataDir, Number(process.env.ANALYTICS_RETENTION_DAYS ?? 30));
const report = store.report();
process.stdout.write(args.includes('--json') ? JSON.stringify(report, null, 2) + '\n' : formatReport(report));
