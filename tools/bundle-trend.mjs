// Bundle size trend (wiz-war-czh.17): the gzipped sizes check-bundle logged (its `bundle-sizes:` line) on the last N
// main CI runs, as a Markdown table for the promote readiness summary. No artifacts or data branch: the build job
// logs are the record (kept for the repo's log retention).
// Usage: node tools/bundle-trend.mjs [N=5]   (needs gh; GH_TOKEN in CI)
import { execFileSync } from 'node:child_process';

const n = Number(process.argv[2] ?? 5);
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
const runs = JSON.parse(gh('run', 'list', '--workflow', 'ci.yml', '--branch', 'main', '--event', 'push', '--limit', String(n * 3), '--json', 'databaseId,headSha'));
const cols = [];
for (const r of runs) {
  if (cols.length >= n) break;
  try {
    const jobs = JSON.parse(gh('run', 'view', String(r.databaseId), '--json', 'jobs')).jobs;
    const build = jobs.find((j) => j.name.startsWith('typecheck, lint'));
    if (!build) continue;
    const line = gh('run', 'view', '--job', String(build.databaseId), '--log')
      .split('\n')
      .find((l) => l.includes('bundle-sizes: {'));
    if (line) cols.push({ sha: r.headSha.slice(0, 7), sizes: JSON.parse(line.slice(line.indexOf('{'))) });
  } catch {
    // a run without logs (expired, in progress): skip it
  }
}
if (!cols.length) {
  console.log('- bundle trend: no main runs with sizes yet');
  process.exit(0);
}
cols.reverse(); // oldest first
const names = [...new Set(cols.flatMap((c) => Object.keys(c.sizes)))];
console.log(`<details><summary>bundle sizes, last ${cols.length} main runs (KB gzipped)</summary>\n`);
console.log(`| budget | ${cols.map((c) => `\`${c.sha}\``).join(' | ')} |`);
console.log(`|---|${cols.map(() => '---:').join('|')}|`);
for (const name of names) console.log(`| ${name} | ${cols.map((c) => c.sizes[name] ?? '').join(' | ')} |`);
console.log('\n</details>');
