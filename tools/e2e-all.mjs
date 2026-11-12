// Runs every browser test against one local server, in parallel (the same scripts as CI).
// Usage: npm run build && node tools/e2e-all.mjs [name ...]   (names: play, play3d, a11y, view, camera)
import { spawn } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;
const port = 3200 + Math.floor(Math.random() * 500);
const BASE = `http://localhost:${port}`;
const SUITES = {
  play: {},
  play3d: { script: 'play', env: { VIEW: '3d', TURNS: '3', VIEWPORT: '1024x700' } },
  a11y: {},
  view: {},
  camera: { env: { SECONDS: '20', VIEWPORT: '1024x700' } },
};
const pick = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SUITES);

const server = spawn('npx', ['tsx', 'packages/server/src/main.ts'], { cwd: root, env: { ...process.env, PORT: String(port), AI_DELAY: '100', PERSIST: '0' }, stdio: 'ignore' });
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
const results = await Promise.all(pick.map(run));
server.kill();
for (const r of results) console.log(`${r.code ? '✗' : '✓'} ${r.name} (${r.secs}s)${r.code ? `\n${r.out}` : ''}`);
process.exit(results.some((r) => r.code) ? 1 : 0);
