// Re-run and cancellation rates of CI on main, per ISO week (docs/architecture/ci.md#quarantine): the target is zero
// re-runs. With --jobs, also the jobs that failed on attempt 1 of each re-run run (one API call per run).
// Usage: node tools/ci-reruns.mjs [--limit 200] [--branch main] [--jobs]
import { execFileSync } from 'node:child_process';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const gh = (...a) => JSON.parse(execFileSync('gh', a, { encoding: 'utf8', maxBuffer: 64 << 20 }));
const runs = gh('run', 'list', '--workflow', 'ci', '--branch', arg('branch', 'main'), '--limit', arg('limit', '200'), '--json', 'databaseId,attempt,conclusion,createdAt,event,headSha');

const week = (iso) => {
  const d = new Date(iso);
  const day = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10);
};
const weeks = new Map();
for (const r of runs) {
  const w = weeks.get(week(r.createdAt)) ?? { runs: 0, reruns: 0, cancelled: 0, failed: 0 };
  w.runs++;
  if (r.attempt > 1) w.reruns++;
  if (r.conclusion === 'cancelled') w.cancelled++;
  if (r.conclusion === 'failure') w.failed++;
  weeks.set(week(r.createdAt), w);
}
const pct = (n, d) => `${d ? Math.round((100 * n) / d) : 0}%`;
console.log('week of      runs  re-run      cancelled   failed');
for (const [w, s] of [...weeks].sort())
  console.log(`${w}  ${String(s.runs).padStart(5)}  ${`${s.reruns} (${pct(s.reruns, s.runs)})`.padEnd(10)}  ${`${s.cancelled} (${pct(s.cancelled, s.runs)})`.padEnd(10)}  ${s.failed}`);

if (process.argv.includes('--jobs')) {
  const count = new Map();
  for (const r of runs.filter((x) => x.attempt > 1)) {
    const { jobs } = gh('run', 'view', String(r.databaseId), '--attempt', '1', '--json', 'jobs');
    for (const j of jobs.filter((x) => x.conclusion === 'failure')) count.set(j.name, (count.get(j.name) ?? 0) + 1);
  }
  console.log('\nfailed on attempt 1 of a re-run run:');
  for (const [n, c] of [...count].sort((a, b) => b[1] - a[1])) console.log(`${String(c).padStart(4)}  ${n}`);
}
