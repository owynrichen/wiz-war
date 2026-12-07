// The flaky-test quarantine (docs/architecture/ci.md#quarantine): tools/quarantine.json lists e2e suites and vitest
// files that run but don't fail the build. An entry is active until its expiry date; then it blocks again.
// Usage: node tools/quarantine.mjs vitest   (runs the quarantined vitest files, reports, always exits 0)
//        node tools/quarantine.mjs check    (fails on an entry without a bead or expiry, or more than 14 days out)
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const MAX_DAYS = 14;
const today = () => new Date().toISOString().slice(0, 10);

export function load(path = new URL('./quarantine.json', import.meta.url)) {
  const q = JSON.parse(readFileSync(path, 'utf8'));
  return { e2e: q.e2e ?? [], vitest: q.vitest ?? [] };
}

/** Entries still in force on `day` (an ISO date): an expired entry no longer protects its test. */
export const active = (entries, day = today()) => entries.filter((e) => e.expires >= day);

/** Problems with the list itself: every entry needs a bead and an expiry no more than MAX_DAYS after `day`. */
export function problems(q, day = today()) {
  const out = [];
  const limit = new Date(Date.parse(day) + MAX_DAYS * 864e5).toISOString().slice(0, 10);
  for (const e of [...q.e2e, ...q.vitest]) {
    const id = e.suite ?? e.file;
    if (!id) out.push('an entry has no suite or file');
    if (!/^wiz-war-[\w.]+$/.test(e.bead ?? '')) out.push(`${id}: no bead`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.expires ?? '')) out.push(`${id}: no expiry (YYYY-MM-DD)`);
    else if (e.expires > limit) out.push(`${id}: expiry ${e.expires} is more than ${MAX_DAYS} days out`);
  }
  return out;
}

export function summary(line) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const q = load();
  const cmd = process.argv[2];
  if (cmd === 'check') {
    const p = problems(q);
    for (const l of p) console.error(l);
    process.exit(p.length ? 1 : 0);
  } else if (cmd === 'vitest') {
    const files = active(q.vitest).map((e) => e.file);
    if (!files.length) process.exit(0);
    const r = spawnSync('npx', ['vitest', 'run', ...files], { stdio: 'inherit', env: { ...process.env, QUARANTINE_RUN: '1' } });
    summary(
      `### Quarantined unit tests\n\n${active(q.vitest)
        .map((e) => `- ${r.status ? '⚠ failed' : '✓ passed'} \`${e.file}\` (${e.bead}, expires ${e.expires})`)
        .join('\n')}\n`,
    );
    process.exit(0);
  } else {
    console.error('usage: node tools/quarantine.mjs check|vitest');
    process.exit(2);
  }
}
