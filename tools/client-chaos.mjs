// Runs the client chaos test (packages/client/e2e/chaos.mjs) against a server it starts itself on localhost.
// It has no --url: the target can never be prod or staging (spec 021 rules of engagement).
// Usage: npm run build && node tools/client-chaos.mjs [--seed 1] [--minutes 15] [--browser chromium|webkit|both]
//          [--size phone,tablet,desktop] [--runs 1] [--out chaos-out] [--summary file]
// Run n of a combination uses seed + n. Exit code 1 when any run has a finding.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const seed = Number(arg('seed', 1));
const minutes = Number(arg('minutes', 2));
const browsers = arg('browser', 'chromium') === 'both' ? ['chromium', 'webkit'] : [arg('browser', 'chromium')];
const sizes = arg('size', 'phone,tablet,desktop').split(',');
const runs = Number(arg('runs', 1));
const out = resolve(arg('out', 'chaos-out'));
const summary = arg('summary', '');
const UNSAFE = new Set([3659, 4045, 4190]);
let port = 3600 + Math.floor(Math.random() * 400);
while (UNSAFE.has(port)) port++;
if (!existsSync(`${root}packages/client/dist`)) {
  console.error('packages/client/dist is missing: run npm run build first');
  process.exit(2);
}

const server = spawn(`${root}node_modules/.bin/tsx`, ['packages/server/src/main.ts'], {
  cwd: root,
  env: {
    ...process.env,
    PORT: String(port),
    AI_DELAY: '100',
    PERSIST: '0',
    NEW_GUESTS_PER_MINUTE: '5000',
    CONNECTIONS_PER_IP: '500',
    MATCH_CREATES_PER_MINUTE: '5000',
    AI_MATCHES_PER_IP: '500',
    AI_MATCHES_PER_GUEST: '500',
  },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const stop = () => server.kill();
process.on('exit', stop);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));
const base = `http://localhost:${port}`;
for (let i = 0; ; i++) {
  if (
    await fetch(base).then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  if (i > 60) {
    console.error('server did not start');
    process.exit(2);
  }
  await new Promise((r) => setTimeout(r, 500));
}

let failed = 0;
const rows = [];
for (const b of browsers)
  for (const size of sizes)
    for (let n = 0; n < runs; n++) {
      const s = seed + n;
      const dir = `${out}/${b}-${size}-${s}`;
      const code = await new Promise((res) => {
        const p = spawn('node', ['e2e/chaos.mjs'], {
          cwd: `${root}packages/client`,
          env: { ...process.env, BASE: base, SEED: String(s), MINUTES: String(minutes), SIZE: size, BROWSER: b, OUT: dir, CI: process.env.CI ?? '' },
          stdio: 'inherit',
        });
        p.on('exit', (c) => res(c ?? 1));
      });
      const f = existsSync(`${dir}/findings.json`)
        ? JSON.parse(readFileSync(`${dir}/findings.json`, 'utf8'))
        : [{ class: 'crash', severity: 'P1', msg: `the run exited ${code} without a report`, step: 0 }];
      if (code !== 0 || f.length) failed++;
      rows.push(`| ${b} | ${size} | ${s} | ${f.length} | ${f.map((x) => `${x.severity} ${x.class}: ${x.msg.replace(/\|/g, '/').slice(0, 120)}`).join('<br>')} |`);
    }
if (summary) appendFileSync(summary, `### Client chaos\n\n| browser | size | seed | findings | what |\n| --- | --- | --- | --- | --- |\n${rows.join('\n')}\n`);
process.exit(failed ? 1 : 0);
