import { join } from 'node:path';
import { REPO_ROOT, startServer } from './server.js';
import { PackStore } from './packs.js';
import { FileStore } from './store.js';
import { getVersion } from '../../../scripts/version.mjs';
import { initTelemetry, log } from './telemetry.js';
import { PrometheusReader } from './metrics.js';
import { AnalyticsStore } from './analytics.js';
import { IssueQueue } from './githubIssues.js';
import { ReportStore } from './reports.js';
import { checkStartup } from './startupGuards.js';

// NODE_ENV=production (or WIZWAR_ENV=production): refuse to start on unsafe settings, warn on risky ones.
const startup = checkStartup();
for (const w of startup.warnings) console.warn(`WARN production config: ${w}`);
if (startup.errors.length) {
  for (const e of startup.errors) console.error(`ERROR production config: ${e}`);
  console.error('Refusing to start in production mode (NODE_ENV/WIZWAR_ENV=production). Fix the settings above.');
  process.exit(1);
}

// PROMETHEUS_METRICS=1 serves GET /metrics (Prometheus text format) beside any OTLP metrics export.
const prometheus = process.env.PROMETHEUS_METRICS === '1' ? new PrometheusReader() : undefined;
const telemetry = initTelemetry({ version: getVersion(), metricReaders: prometheus ? [prometheus] : [] });

const dataDir = process.env.DATA_DIR ?? join(REPO_ROOT, 'var');
const store = process.env.PERSIST === '0' ? undefined : new FileStore(dataDir, Number(process.env.RETENTION_DAYS ?? 30));
// Gameplay analytics (wiz-war-zkq): ANALYTICS=0 turns it off; raw data is folded into aggregates and deleted after
// ANALYTICS_RETENTION_DAYS (default 30), checked at start and every 6 hours.
const analytics = store && process.env.ANALYTICS !== '0' ? new AnalyticsStore(dataDir, Number(process.env.ANALYTICS_RETENTION_DAYS ?? 30)) : undefined;
if (analytics) {
  analytics.purge();
  setInterval(() => analytics.purge(), 6 * 3_600_000).unref();
}
// Problem reports (wiz-war-3e3.16): DATA_DIR/reports, REPORTS=0 turns them off; kept REPORTS_RETENTION_DAYS (90),
// at most REPORTS_MAX (500) and REPORTS_MAX_MB (200), oldest deleted first; checked on each report and daily.
const reports =
  store && process.env.REPORTS !== '0'
    ? new ReportStore(dataDir, {
        retentionDays: Number(process.env.REPORTS_RETENTION_DAYS ?? 90),
        maxReports: Number(process.env.REPORTS_MAX ?? 500),
        maxBytes: Number(process.env.REPORTS_MAX_MB ?? 200) * 1024 * 1024,
      })
    : undefined;
if (reports) {
  reports.purge();
  setInterval(() => reports.purge(), 24 * 3_600_000).unref();
}
// GitHub issues for problem reports (wiz-war-a6k): on with GITHUB_ISSUES=1 and GITHUB_ISSUES_TOKEN (a fine-grained
// token with Issues read/write on GITHUB_ISSUES_REPO only); GITHUB_ISSUES_PER_HOUR (20) caps new issues.
const issuesToken = process.env.GITHUB_ISSUES_TOKEN ?? '';
const issues =
  reports && process.env.GITHUB_ISSUES === '1' && issuesToken && !issuesToken.startsWith('REPLACE')
    ? new IssueQueue({
        token: issuesToken,
        repo: process.env.GITHUB_ISSUES_REPO || 'owynrichen/wiz-war',
        ...(process.env.GITHUB_ISSUES_API ? { api: process.env.GITHUB_ISSUES_API } : {}),
        perHour: Number(process.env.GITHUB_ISSUES_PER_HOUR ?? 20),
        load: (id) => reports.get(id)?.issue,
        save: (id, st) => reports.setIssue(id, st),
        pending: () => reports.pendingIssues(),
      })
    : undefined;
// Test servers open many browser sessions from one address at once (CI, npm run e2e:all); production keeps
// the defaults. NEW_GUESTS_PER_MINUTE, CONNECTIONS_PER_IP, MATCH_CREATES_PER_MINUTE, AI_MATCHES_PER_GUEST and
// AI_MATCHES_PER_IP override the abuse limits.
const limits = {
  ...(process.env.NEW_GUESTS_PER_MINUTE ? { newGuestsPerMinute: Number(process.env.NEW_GUESTS_PER_MINUTE) } : {}),
  ...(process.env.CONNECTIONS_PER_IP ? { connectionsPerIp: Number(process.env.CONNECTIONS_PER_IP) } : {}),
  ...(process.env.MATCH_CREATES_PER_MINUTE ? { matchCreatesPerMinute: Number(process.env.MATCH_CREATES_PER_MINUTE) } : {}),
  ...(process.env.AI_MATCHES_PER_GUEST ? { aiMatchesPerGuest: Number(process.env.AI_MATCHES_PER_GUEST) } : {}),
  ...(process.env.REPORTS_PER_HOUR ? { reportsPerHour: Number(process.env.REPORTS_PER_HOUR) } : {}),
  ...(process.env.AI_MATCHES_PER_IP ? { aiMatchesPerIp: Number(process.env.AI_MATCHES_PER_IP) } : {}),
};
// Card packs (specs/012-card-creator): DATA_DIR/packs, PACKS=0 turns sharing off; kept 180 days after last use
// (PACKS_RETENTION_DAYS), or while a stored match uses them, or for good once a moderator promotes them.
// Without persistence (PERSIST=0: tests, dev) they live in memory.
const packs = process.env.PACKS !== '0' ? new PackStore(store ? dataDir : null, { retentionDays: Number(process.env.PACKS_RETENTION_DAYS ?? 180) }) : undefined;
const { port, manager, version } = await startServer(undefined, {
  store,
  ...(store ? { dataDir } : {}),
  ...(process.env.CLIENT_DIR ? { clientDir: process.env.CLIENT_DIR } : {}),
  limits,
  prometheus,
  analytics,
  reports,
  issues,
  packs,
});
const restored = [...manager.matches.values()].filter((m) => m.status === 'playing').length;
log('INFO', `Wiz-War server ${version} listening on http://localhost:${port}${store ? ` (data: ${dataDir}, ${restored} match(es) restored)` : ' (no persistence)'}`, {
  'server.port': port,
  'wizwar.matches.restored': restored,
  'wizwar.telemetry.exporter': telemetry.otlp ? 'otlp' : 'console',
  'wizwar.telemetry.traces': telemetry.exporting.traces ? 'otlp' : 'none',
  'wizwar.telemetry.metrics': [telemetry.exporting.metrics ? 'otlp' : '', prometheus ? 'prometheus' : ''].filter(Boolean).join(',') || 'none',
});
for (const sig of ['SIGTERM', 'SIGINT'] as const)
  process.once(sig, () => {
    void telemetry.shutdown().finally(() => process.exit(0));
  });
