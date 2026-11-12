// Per-job and per-step timings of a CI run, to spot slow steps and regressions.
// Usage: node tools/ci-timings.mjs [run-id]   (default: latest run on the current branch)
import { execSync } from 'node:child_process';

const sh = (c) => execSync(c, { encoding: 'utf8' }).trim();
const id = process.argv[2] ?? sh(`gh run list --branch "$(git branch --show-current)" --limit 1 --json databaseId -q '.[0].databaseId'`);
const { jobs } = JSON.parse(sh(`gh run view ${id} --json jobs`));
const secs = (a, b) => (a && b ? Math.round((new Date(b) - new Date(a)) / 1000) : 0);
for (const j of jobs) {
  console.log(`${String(secs(j.startedAt, j.completedAt)).padStart(5)}s  ${j.name} (${j.conclusion})`);
  for (const s of j.steps) if (secs(s.startedAt, s.completedAt) >= 3) console.log(`${String(secs(s.startedAt, s.completedAt)).padStart(5)}s    ${s.name}`);
}
