// Runs every browser test against one local server, a few at a time (the same scripts as CI).
// E2E_PARALLEL sets how many run at once (default 3).
// Usage: npm run build && node tools/e2e-all.mjs [name ...]   (names: play, play3d, a11y, view, camera, library, pseudo, cards)
import { spawn } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;
const port = 3200 + Math.floor(Math.random() * 500);
const BASE = `http://localhost:${port}`;
const SUITES = {
  play: {},
  play3d: { script: 'play', env: { VIEW: '3d', TURNS: '3', VIEWPORT: '1024x700' } },
  a11y: {},
  view: {},
  library: {},
  rules: {},
  camera: { env: { SECONDS: '20', VIEWPORT: '1024x700' } },
  // the whole game in the test languages (pseudo, pseudo-rtl): no English left, nothing clipped, RTL mirrored
  pseudo: { env: { TURNS: '20' } },
  // every drawn card fits with real fonts (en, pseudo, pseudo-rtl), and snapshots match
  cards: {},
};
const pick = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SUITES);

const server = spawn('npx', ['tsx', 'packages/server/src/main.ts'], { cwd: root, env: { ...process.env, PORT: String(port), AI_DELAY: '100', PERSIST: '0', NEW_GUESTS_PER_MINUTE: '200', CONNECTIONS_PER_IP: '200', MATCH_CREATES_PER_MINUTE: '200', AI_MATCHES_PER_IP: '200', AI_MATCHES_PER_GUEST: '200' }, stdio: 'ignore' });
for (let i = 0; i < 60; i++) {
  if (await fetch(`${BASE}/api/health`).then((r) => r.ok, () => false)) break;
  await new Promise((r) => setTimeout(r, 500));
}
const run = (name) =>
  new Promise((ok) => {
    const s = SUITES[name];
    const t0 = Date.now();
    const p = spawn('node', [`e2e/${s.script ?? name}.mjs`], { cwd: `${root}/packages/client`, env: { ...process.env, BASE, ...s.env } });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('close', (code) => ok({ name, code, secs: Math.round((Date.now() - t0) / 1000), out: out.trim().split('\n').filter((l) => !/^\s+at /.test(l)).slice(-12).join('\n') }));
  });
// software WebGL is CPU-heavy: running every suite at once overloads a laptop and makes timings flaky
const POOL = Number(process.env.E2E_PARALLEL ?? 3);
const results = [];
const queue = [...pick];
await Promise.all(
  Array.from({ length: Math.min(POOL, queue.length) }, async () => {
    while (queue.length) results.push(await run(queue.shift()));
  }),
);
server.kill();
for (const r of results) console.log(`${r.code ? '✗' : '✓'} ${r.name} (${r.secs}s)${r.code ? `\n${r.out}` : ''}`);
process.exit(results.some((r) => r.code) ? 1 : 0);
