// Samples golden fixtures from a live environment's DATA_DIR, read-only (docs/architecture/change-safety.md G7).
//   npx tsx tools/golden-sample.ts --env production|staging [--max 4]
// Only `cat`/`ls` run in the pod. Matches and guests are anonymised (guest ids, names, tokens); analytics, reports
// and packs are never read. Production has no matches in flight most of the time, so one finished sample is also
// saved cut in half as an in-progress ('playing') record.
import { execFileSync } from 'node:child_process';
import type { StoredGuest, StoredMatch } from '../packages/server/src/store.js';
import { addMatch, Anonymiser, readIndex, upsert, writeIndex, writeJson, label, releaseFor } from './golden/lib.js';

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const env = arg('env', 'production') as 'production' | 'staging';
const max = Number(arg('max', '4'));
const ns = env === 'production' ? 'wizwar' : 'wizwar-staging';
const pod = (cmd: string) => execFileSync('kubectl', ['-n', ns, 'exec', 'deploy/wizwar', '--', 'sh', '-c', cmd], { encoding: 'utf8', maxBuffer: 64 << 20 });

const files = pod('ls /data/matches')
  .split('\n')
  .filter((f) => /^[A-Za-z0-9_-]+\.json$/.test(f));
const all: StoredMatch[] = files.map((f) => JSON.parse(pod(`cat /data/matches/${f}`)));
// one per build, preferring longer games, newest builds first; in-flight matches first when there are any
const byBuild = new Map<string, StoredMatch>();
for (const m of all.sort((a, b) => Number(a.status === 'finished') - Number(b.status === 'finished') || b.actions.length - a.actions.length)) {
  const k = m.appVersion ?? `unknown-${releaseFor(undefined, m.createdAt).release}`;
  if (!byBuild.has(k)) byBuild.set(k, m);
}
const picked = [...byBuild.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, max);

const anon = new Anonymiser();
const index = readIndex();
for (const m of picked) {
  const rec = anon.match(m);
  upsert(index, addMatch(rec, env));
  console.log(`${env} ${m.id} ${m.appVersion ?? 'unknown'} ${m.status} ${m.actions.length} actions`);
}
if (!picked.some((m) => m.status === 'playing') && picked[0]) {
  const m = anon.match(picked[0]);
  const cut = { ...m, status: 'playing' as const, actions: m.actions.slice(0, Math.floor(m.actions.length / 2)) };
  upsert(index, addMatch(cut, env, { truncated: true }));
}

const guests: StoredGuest[] = JSON.parse(pod('cat /data/guests.json'));
const sample = anon.guests(guests.slice(-5), new Set(picked.map((m) => m.id)));
const app = process.env.GOLDEN_APP_VERSION ?? pod('echo $APP_VERSION').trim();
const rel = releaseFor(app, Date.now());
const gfile = `${label({ ...rel, appVersion: app })}/${env}-guests.json`;
writeJson(gfile, sample);
upsert(index, { file: gfile, kind: 'guests', source: env, appVersion: app, ...rel, guests: sample.length });
writeIndex(index);
