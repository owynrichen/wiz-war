// Rollback relay (wiz-war-czh.4, docs/runbooks/rollback.md#automatic-rollback): the Alertmanager webhook for the
// alerts that justify an automatic rollback (alerting/rollback-relay-config.yaml). For each firing notification it
// asks the public site which version is live and posts a `prod/alerts` failure status on that version's commit;
// promote.yml's watch job rolls back when one appears on the promoted commit during its window. Resolved
// notifications post success. The token can only write commit statuses, so the worst a forged alert can do is a
// rollback to the known-good previous release, once per release.
import { createServer } from 'node:http';

const token = process.env.GITHUB_STATUS_TOKEN ?? '';
const repo = process.env.GITHUB_REPOSITORY ?? 'owynrichen/wiz-war';
const site = process.env.PUBLIC_URL ?? 'https://wizwar.owynrichen.com';
const enabled = token && !token.startsWith('REPLACE');
const CONTEXT = 'prod/alerts';

async function gh(path, init = {}) {
  const r = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    ...init,
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, ...init.headers },
  });
  if (!r.ok) throw new Error(`GitHub ${path}: HTTP ${r.status}`);
  return r.json();
}

async function liveCommit() {
  const r = await fetch(new URL('/api/version', site), { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`${site}/api/version: HTTP ${r.status}`);
  const { version } = await r.json();
  const short = String(version).split('.').pop();
  if (!/^[0-9a-f]{7,40}$/.test(short)) throw new Error(`no commit in version ${version}`);
  return { version, sha: (await gh(`/commits/${short}`)).sha };
}

async function handle(body) {
  const firing = (body.alerts ?? []).filter((a) => a.status === 'firing').map((a) => a.labels?.alertname);
  const state = firing.length ? 'failure' : 'success';
  const description = (firing.length ? `firing: ${[...new Set(firing)].join(', ')}` : 'resolved').slice(0, 140);
  if (!enabled) return console.log(`GITHUB_STATUS_TOKEN not set: ${CONTEXT} ${state} (${description}) not posted`);
  const { version, sha } = await liveCommit();
  await gh(`/statuses/${sha}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ state, context: CONTEXT, description }),
  });
  console.log(`${CONTEXT} ${state} on ${version} (${sha.slice(0, 7)}): ${description}`);
}

createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/healthz') return res.end('ok');
  if (req.method !== 'POST' || req.url !== '/alert') return res.writeHead(404).end();
  let data = '';
  req.on('data', (c) => {
    data += c;
    if (data.length > 1e6) req.destroy();
  });
  req.on('end', async () => {
    try {
      await handle(JSON.parse(data));
      res.end('ok');
    } catch (e) {
      console.error(`relay failed: ${e.message}`);
      res.writeHead(500).end(); // Alertmanager retries
    }
  });
}).listen(8080, () => console.log(`rollback relay on :8080 (${enabled ? 'posting' : 'dry run'}) for ${site}`));
