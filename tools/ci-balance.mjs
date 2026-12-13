// Shard balance from measured suite times (docs/architecture/ci.md#timings): reads each e2e job's
// "✓ suite (123s)" lines from the last N successful CI runs on main, then prints every tools/ci-plan.mjs shard's
// expected minutes and a longest-first packing of each lane and browser into the same number of shards.
// Usage: node tools/ci-balance.mjs [runs=8] [--json]
import { execFileSync } from 'node:child_process';
import { SHARDS } from './ci-plan.mjs';

const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
const n = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 8);
const runs = JSON.parse(gh('run', 'list', '--workflow', 'ci.yml', '--branch', 'main', '--event', 'push', '--status', 'success', '--limit', String(n), '--json', 'databaseId'));

const samples = {}; // `${browser}:${suite}` -> seconds[]
for (const { databaseId } of runs) {
  for (const job of JSON.parse(gh('run', 'view', String(databaseId), '--json', 'jobs')).jobs) {
    const shard = SHARDS[/^e2e \((.+)\)$/.exec(job.name)?.[1]];
    if (!shard || job.conclusion !== 'success') continue;
    const log = gh('api', `repos/{owner}/{repo}/actions/jobs/${job.databaseId}/logs`, '--allow-escape-sequences');
    for (const [, suite, secs] of log.matchAll(/[✓⚠✗] (\w+) \((\d+)s\)/g)) (samples[`${shard.browser ?? 'chromium'}:${suite}`] ??= []).push(+secs);
  }
}
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const time = (browser, suite) => (samples[`${browser}:${suite}`] ? median(samples[`${browser}:${suite}`]) : null);
const min = (s) => Math.round(s / 6) / 10;

const shards = Object.entries(SHARDS).map(([name, s]) => {
  const b = s.browser ?? 'chromium';
  const times = s.suites.map((x) => [x, time(b, x)]);
  return { name, lane: s.lane, browser: b, minutes: min(times.reduce((t, [, v]) => t + (v ?? 0), 0)), unmeasured: times.filter(([, v]) => v == null).map(([x]) => x) };
});

// longest-processing-time packing per lane and browser, keeping the shard count
const groups = Object.groupBy(shards, (s) => `${s.lane}/${s.browser}`);
const suggestion = {};
for (const [key, list] of Object.entries(groups)) {
  const browser = key.split('/')[1];
  const suites = list
    .flatMap((s) => SHARDS[s.name].suites)
    .map((x) => [x, time(browser, x) ?? 0])
    .sort((a, b) => b[1] - a[1]);
  const bins = list.map(() => ({ secs: 0, suites: [] }));
  for (const [x, t] of suites) {
    const bin = bins.reduce((a, b) => (b.secs < a.secs ? b : a));
    bin.secs += t;
    bin.suites.push(x);
  }
  suggestion[key] = bins.map((b) => ({ minutes: min(b.secs), suites: b.suites }));
}

if (process.argv.includes('--json')) console.log(JSON.stringify({ runs: runs.length, shards, suggestion }, null, 2));
else {
  console.log(`suite medians from ${runs.length} main runs; minutes of suites per shard (add about 1 for setup):`);
  for (const s of shards.sort((a, b) => b.minutes - a.minutes))
    console.log(`${String(s.minutes).padStart(6)}  ${s.name} (${s.lane}, ${s.browser})${s.unmeasured.length ? `  unmeasured: ${s.unmeasured.join(' ')}` : ''}`);
  console.log('\nlongest-first packing into the same shard counts:');
  for (const [k, bins] of Object.entries(suggestion)) for (const b of bins) console.log(`${String(b.minutes).padStart(6)}  ${k}: ${b.suites.join(' ')}`);
}
