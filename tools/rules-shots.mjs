// Regenerates the rules reference's 3D table pictures (wiz-war-3e3.4.4) in assets/rules/: the four camera presets
// and the whole table, with where the board, a play area, a life dial and the piles fall on it
// (assets/rules/table.json, fractions of the picture, read by RulesFigures.tsx for its numbered markers). Optimised
// WebP from the game itself, so they follow the table as it changes.
// Needs a build (npm run build) and cwebp (brew install webp). Starts its own server on a spare port.
// Usage: node tools/rules-shots.mjs
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const root = new URL('..', import.meta.url).pathname;
const out = `${root}assets/rules`;
const tmp = mkdtempSync(join(tmpdir(), 'rules-shots-'));
mkdirSync(out, { recursive: true });
const port = 3900 + Math.floor(Math.random() * 200);
const base = `http://localhost:${port}`;
// a fixed start: our wizard with two items in play (so its play area has cards), nobody wins or dies meanwhile
const scenario = JSON.stringify({
  seed: 'rules',
  victoryPoints: 99,
  scenario: {
    first: 's0',
    players: {
      s0: { items: ['alchemy-speedstone', 'thaumaturgy-wizardblade'], turnsTaken: 2, minLife: 1 },
      s1: { minLife: 1 },
      s2: { minLife: 1 },
      s3: { minLife: 1 },
    },
  },
});
const server = spawn('npx', ['tsx', 'packages/server/src/main.ts'], {
  cwd: root,
  env: { ...process.env, PORT: String(port), AI_DELAY: '100000', PERSIST: '0', E2E_SCENARIO: scenario },
  stdio: 'ignore',
});
for (let i = 0; ; i++) {
  if (
    await fetch(`${base}/api/health`).then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  if (i > 60) throw new Error('server did not start');
  await new Promise((r) => setTimeout(r, 500));
}

const W = 1280;
const H = 800;
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const sizes = {};
try {
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  await ctx.addInitScript(() => localStorage.setItem('wizwar.settings', JSON.stringify({ 'graphics.cameraView': 'top', 'graphics.autoReplay': false })));
  const page = await ctx.newPage();
  await page.goto(`${base}/?view=3d&debug3d`);
  await page.locator('main.menu-screen').waitFor({ timeout: 20000 });
  await page.locator('form button[type=submit]').click();
  await page.locator('.seats').waitFor();
  await page.getByRole('button', { name: 'Start match' }).click();
  await page.getByRole('button', { name: 'End Move & Cast' }).waitFor({ timeout: 60000 });
  await page.waitForFunction(() => window.__wizwar3d?.cam, null, { timeout: 30000 });
  await page.waitForTimeout(6000);
  // only the 3D table: every panel, the hand and the bars hidden
  await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
  const settle = async () => {
    await page.waitForTimeout(800);
    await page.waitForFunction(() => !window.__wizwar3d.cam.gliding, null, { timeout: 20000 });
    await page.waitForTimeout(1500);
  };
  const clip = await page.evaluate(() => {
    const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const r = c.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  });
  const save = async (name, width, quality, png0) => {
    const png = `${tmp}/${name}.png`;
    writeFileSync(png, png0 ?? (await page.screenshot({ clip })));
    const webp = `${out}/${name}.webp`;
    execFileSync('cwebp', ['-quiet', '-q', String(quality), '-m', '6', '-resize', String(width), '0', png, '-o', webp]);
    sizes[name] = Math.round(statSync(webp).size / 1024);
  };
  // the whole table from the angled view, and where its parts fall in the picture
  await page.keyboard.press('2');
  await settle();
  await save('table', 960, 62);
  const markers = await page.evaluate(() => {
    const { cam } = window.__wizwar3d;
    const toPage = (p) => cam.project(p);
    const { width, height } = cam.boardSize();
    const areas = cam.playAreas();
    const mine = Object.values(areas)[0];
    const piles = cam.piles();
    return {
      board: toPage([width / 2, 0, height / 2]),
      dial: toPage(mine[0]),
      area: toPage(mine[Math.min(1, mine.length - 1)]),
      deck: toPage(piles.deck),
      discard: toPage(piles.discard),
    };
  });
  const round = (n) => Math.round(n * 1000) / 1000;
  const json = Object.fromEntries(Object.entries(markers).map(([k, v]) => [k, { x: round(v.x), y: round(v.y) }]));
  writeFileSync(`${out}/table.json`, `${JSON.stringify(json, null, 2)}\n`);
  for (const [key, name] of [
    ['1', 'camera-top'],
    ['2', 'camera-angle'],
    ['3', 'camera-follow'],
    ['4', 'camera-first'],
  ]) {
    await page.keyboard.press(key);
    await settle();
    if (key !== '4') {
      await save(name, 480, 58);
      continue;
    }
    // first person: look around and keep the busiest view (not a wall close up)
    let best = null;
    for (let i = 0; i < 4; i++) {
      const png = await page.screenshot({ clip });
      if (!best || png.length > best.length) best = png;
      await page.keyboard.press('e');
      await settle();
    }
    await save(name, 480, 58, best);
  }
} finally {
  await browser.close();
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(JSON.stringify(sizes));
