// Regenerates the README screenshots in docs/images/ (optimised WebP, 1600 px wide at most) from our own art at
// default settings: drawn cards, original illustrations and models, never the publisher's scans.
// Needs a build (npm run build) and cwebp (brew install webp). Starts its own server on a spare port.
// Usage: node tools/readme-shots.mjs [name ...]   (names: menu, game3d, board2d, tutorial, library-card,
//        library-model, library-voice, rules, phone)
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const root = new URL('..', import.meta.url).pathname;
const out = `${root}docs/images`;
const tmp = mkdtempSync(join(tmpdir(), 'readme-shots-'));
mkdirSync(out, { recursive: true });
const port = 3700 + Math.floor(Math.random() * 200);
const base = `http://localhost:${port}`;
const scenario = readFileSync(`${root}packages/client/e2e/camera-scenario.json`, 'utf8');
const server = spawn('npx', ['tsx', 'packages/server/src/main.ts'], {
  cwd: root,
  env: { ...process.env, PORT: String(port), AI_DELAY: '400', PERSIST: '0', E2E_SCENARIO: scenario },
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

const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const sizes = {};
async function save(page, name, quality = 72) {
  const png = `${tmp}/${name}.png`;
  await page.screenshot({ path: png });
  const webp = `${out}/${name}.webp`;
  // every viewport here is at most 1600 px wide in device pixels, so no resizing
  execFileSync('cwebp', ['-quiet', '-q', String(quality), '-m', '6', png, '-o', webp]);
  sizes[name] = Math.round(statSync(webp).size / 1024);
}
async function open(path, { w = 1600, h = 900, scale = 1, mobile = false, settings } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale, isMobile: mobile, hasTouch: mobile });
  if (settings) await ctx.addInitScript((s) => localStorage.setItem('wizwar.settings', JSON.stringify(s)), settings);
  const page = await ctx.newPage();
  await page.goto(`${base}${path}`);
  return page;
}
async function startMatch(page) {
  await page.locator('main.menu-screen').waitFor({ timeout: 20000 });
  await page.locator('form button[type=submit]').click();
  await page.locator('.seats').waitFor();
  await page.getByRole('button', { name: 'Start match' }).click();
  await page.getByRole('button', { name: 'End Move & Cast' }).waitFor({ timeout: 60000 });
}

const SHOTS = {
  async menu() {
    const page = await open('/');
    await page.locator('main.menu-screen').waitFor({ timeout: 20000 });
    await page.waitForTimeout(2500);
    await save(page, 'menu');
  },
  async game3d() {
    const page = await open('/?view=3d&debug3d', { settings: { 'graphics.cameraView': 'angle' } });
    await startMatch(page);
    await page.waitForTimeout(6000);
    // cast Zot at the opponent (the fixed start puts them in sight) and catch its effect
    await page
      .locator('.view3d .hand-row .card.usable')
      .first()
      .evaluate((e) => e.click());
    await page.locator('.card-inspect .card-target').evaluate((e) => e.click());
    await page.waitForTimeout(1500);
    const foe = await page.evaluate(() => {
      const { camera, cam } = window.__wizwar3d;
      const id = window.__wizwar3dBoard.highlights.find((h) => h.startsWith('wz:'));
      const w = id && cam.wizard(id.slice(3));
      if (!w) return null;
      camera.updateMatrixWorld();
      const c = document.querySelector('.board3d canvas').getBoundingClientRect();
      const v = new camera.position.constructor(w[0], 0.35, w[2]).project(camera);
      return { x: c.left + ((v.x + 1) / 2) * c.width, y: c.top + ((1 - v.y) / 2) * c.height };
    });
    if (foe) {
      await page.mouse.click(foe.x, foe.y);
      await page
        .locator('.menu[role="menu"] button')
        .first()
        .click({ timeout: 3000 })
        .catch(() => {});
      await page.waitForTimeout(900);
    }
    await save(page, 'game-3d');
  },
  async board2d() {
    const page = await open('/?view=2d');
    await startMatch(page);
    await page.waitForTimeout(1500);
    await page.locator('.hand .card.usable').first().click();
    await page.waitForTimeout(600);
    await save(page, 'board-2d');
  },
  async tutorial() {
    const page = await open('/tutorial/basic?view=2d');
    await page.locator('.guide[data-step="welcome"]').waitFor({ timeout: 30000 });
    await page.locator('.guide-next').click();
    await page.locator('.guide[data-step="move"]').waitFor({ timeout: 10000 });
    await page.waitForTimeout(2500);
    await save(page, 'tutorial');
  },
  async libraryCard() {
    const page = await open('/library/cards/elemental-fireball');
    await page.waitForTimeout(3000);
    await save(page, 'library-card');
  },
  async libraryModel() {
    const page = await open('/library/wizards');
    await page.waitForTimeout(1000);
    await page.locator('.library-list button, .library-list a').filter({ hasText: 'Werewolf' }).first().click();
    await page.waitForTimeout(12000);
    const box = await page.locator('.library-detail canvas, canvas').first().boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -200);
      await page.waitForTimeout(2000);
    }
    await save(page, 'library-model');
  },
  async libraryVoice() {
    const page = await open('/library/voice');
    await page.waitForTimeout(1500);
    await page.locator('.library-list button, .library-list a').first().click();
    await page.waitForTimeout(1500);
    await save(page, 'library-voice');
  },
  async rules() {
    const page = await open('/rules/movement');
    await page.waitForTimeout(2500);
    await save(page, 'rules');
  },
  async phone() {
    const page = await open('/library/cards/elemental-fireball', { w: 390, h: 844, scale: 2, mobile: true });
    await page.waitForTimeout(3000);
    await save(page, 'phone-library', 65);
  },
};
const names = { 'library-card': 'libraryCard', 'library-model': 'libraryModel', 'library-voice': 'libraryVoice' };
const pick = process.argv.slice(2).map((n) => names[n] ?? n);
try {
  for (const name of pick.length ? pick : Object.keys(SHOTS)) {
    try {
      await SHOTS[name]();
    } catch (e) {
      console.error(`${name}: ${e.message.split('\n')[0]}`);
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(JSON.stringify(sizes));
