// Regenerates the README screenshots in docs/images/ (optimised WebP, 1600 px wide at most) from our own art at
// default settings: drawn cards, original illustrations and models, never the publisher's scans.
// Needs a build (npm run build) and cwebp (brew install webp). Starts its own server on a spare port.
// Usage: node tools/readme-shots.mjs [name ...]   (names: menu, game3d, board2d, tutorial, library-card,
//        library-model, library-voice, rules, phone, workshop, phone-workshop)
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, statSync, rmSync, writeFileSync } from 'node:fs';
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
const creatures = readFileSync(`${root}packages/client/e2e/creature-scenario.json`, 'utf8');
const servers = [];
async function startServer(p, sc) {
  servers.push(
    spawn('npx', ['tsx', 'packages/server/src/main.ts'], {
      cwd: root,
      env: { ...process.env, PORT: String(p), AI_DELAY: '400', PERSIST: '0', E2E_SCENARIO: sc },
      stdio: 'ignore',
    }),
  );
  for (let i = 0; ; i++) {
    if (
      await fetch(`http://localhost:${p}/api/health`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (i > 60) throw new Error('server did not start');
    await new Promise((r) => setTimeout(r, 500));
  }
}
await startServer(port, scenario);
await startServer(port + 1, creatures);
const base2 = `http://localhost:${port + 1}`;

const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const sizes = {};
let shotOverride = null;
async function save(page, name, quality = 72) {
  const png = `${tmp}/${name}.png`;
  if (shotOverride) writeFileSync(png, shotOverride);
  else await page.screenshot({ path: png });
  shotOverride = null;
  const webp = `${out}/${name}.webp`;
  // every viewport here is at most 1600 px wide in device pixels, so no resizing
  execFileSync('cwebp', ['-quiet', '-q', String(quality), '-m', '6', png, '-o', webp]);
  sizes[name] = Math.round(statSync(webp).size / 1024);
}
async function open(path, { b = base, w = 1600, h = 900, scale = 1, mobile = false, settings } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale, isMobile: mobile, hasTouch: mobile });
  if (settings) await ctx.addInitScript((s) => localStorage.setItem('wizwar.settings', JSON.stringify(s)), settings);
  const page = await ctx.newPage();
  await page.goto(`${b}${path}`);
  return page;
}
async function startMatch(page) {
  await page.locator('main.menu-screen').waitFor({ timeout: 20000 });
  await page.locator('form button[type=submit]').click();
  await page.locator('.seats').waitFor();
  await page.getByRole('button', { name: 'Start match' }).click();
  await page.getByRole('button', { name: 'End Move & Cast' }).waitFor({ timeout: 60000 });
}

/** Every image on the page loaded and decoded, and the fonts ready. */
async function waitImages(page) {
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 30000 });
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode().catch(() => {}))]));
  // list tiles draw progressively: wait until two screenshots a second apart match
  let prev = null;
  for (let i = 0; i < 20; i++) {
    const png = await page.screenshot();
    if (prev && png.equals(prev)) break;
    prev = png;
    await page.waitForTimeout(1000);
  }
}

const SHOTS = {
  async menu() {
    const page = await open('/');
    await page.locator('main.menu-screen').waitFor({ timeout: 20000 });
    await page.waitForTimeout(2500);
    await save(page, 'menu');
  },
  async game3d() {
    // ?fxslow=8 stretches the effect so the shot lands inside it; ?debug3d records effect moments in window.__wizwarFx
    const page = await open('/?view=3d&debug3d&fxslow=8', { settings: { 'graphics.cameraView': 'angle' } });
    await startMatch(page);
    await page.waitForTimeout(6000);
    // Follow: close on our wizard, where the bolt leaves and the opponent it hits is in sight
    await page.keyboard.press('3');
    await page.waitForTimeout(2500);
    for (let attempt = 0; attempt < 3; attempt++) {
      // Zot! from the fixed start: pick it, then its damage option on the opponent from the targeted list
      await page
        .locator('.view3d .hand-row .card.usable')
        .first()
        .evaluate((e) => e.click());
      await page.locator('.card-inspect .card-target').evaluate((e) => e.click());
      await page.locator('.options details summary').evaluate((e) => e.click());
      const damage = page
        .locator('.options details .menu-item')
        .filter({ hasText: /damage/i })
        .filter({ hasNotText: /yourself|Wizard\b/ });
      await page.evaluate(() => (window.__wizwarFx = []));
      await damage.first().evaluate((e) => e.click());
      const hit = await page
        .waitForFunction(() => (window.__wizwarFx ?? []).some((m) => m.what === 'start'), null, { timeout: 20000 })
        .then(
          () => true,
          () => false,
        );
      if (hit) {
        // the slowed bolt's impact, and a few frames just after it: the busiest (largest) frame is the shot
        await page.waitForFunction(() => window.__wizwarFx.some((m) => m.what === 'impact'), null, { timeout: 30000 });
        let best = null;
        for (let i = 0; i < 4; i++) {
          const png = await page.screenshot();
          if (!best || png.length > best.length) best = png;
        }
        shotOverride = best;
        break;
      }
      await page.keyboard.press('Escape');
      if (attempt === 2) throw new Error('no spell effect reached its impact');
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
    await waitImages(page);
    await save(page, 'library-card');
  },
  async libraryModel() {
    const page = await open('/library/wizards');
    await page.waitForTimeout(1000);
    await page.locator('.library-list button, .library-list a').filter({ hasText: 'Golem' }).first().click();
    await page.waitForTimeout(12000);
    const canvas = page.locator('.library-detail canvas, canvas').first();
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -200);
    // the cast clip, caught mid-pose
    await page.getByRole('button', { name: 'cast', exact: true }).click();
    await page.waitForTimeout(900);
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
    await waitImages(page);
    await save(page, 'phone-library', 65);
  },
};
SHOTS.game3d = async () => {
  // the creature scenario (seed "creatures", Bestial Forces on): summon Grendel and shoot the table with it standing
  const page = await open('/?view=3d&debug3d&deviceTier=high', { b: base2, settings: { 'graphics.cameraView': 'angle' } });
  await page.locator('main.menu-screen').waitFor({ timeout: 20000 });
  await page.locator('form button[type=submit]').click();
  await page.locator('.seats').waitFor();
  const bf = page.getByRole('checkbox', { name: /Bestial Forces/ });
  if (!(await bf.isChecked())) await bf.click();
  await page.getByRole('button', { name: 'Start match' }).click();
  await page.locator('.action-bar .end-turn').waitFor({ timeout: 60000 });
  await page
    .locator('.board3d-setup')
    .waitFor({ state: 'detached', timeout: 60000 })
    .catch(() => {});
  await page.waitForTimeout(4000);
  const project = (p) =>
    page.evaluate((p) => {
      const w = window.__wizwar3d;
      const c = w.camera;
      c.updateMatrixWorld();
      const v = new c.position.constructor(p[0], p[1], p[2]).project(c);
      const r = w.gl.domElement.getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    }, p);
  await page
    .locator('.hand .card.usable', { hasText: 'Summon Grendel' })
    .first()
    .evaluate((e) => e.click());
  await page.locator('.card-inspect .card-target').evaluate((e) => e.click());
  await page.waitForFunction(() => window.__wizwar3dBoard?.highlights.some((h) => h.startsWith('sq:')), null, { timeout: 20000 });
  const sq = (await page.evaluate(() => window.__wizwar3dBoard.highlights.find((h) => h.startsWith('sq:')))).slice(3).split(',').map(Number);
  for (let i = 0; i < 4 && !(await page.evaluate(() => window.__wizwar3dBoard.creatures.length)); i++) {
    await page.waitForTimeout(1500);
    const at = await project([sq[0] + 0.5, 0, sq[1] + 0.5]);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(1500);
  }
  await page.waitForFunction(() => window.__wizwar3dBoard.creatures.length === 1, null, { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.keyboard.press('3'); // Follow: close on our wizard and its creature
  await page.waitForTimeout(6000);
  await save(page, 'game-3d');
};
SHOTS.workshop = async () => {
  const page = await open('/workshop', { w: 1440, h: 900 });
  await page.getByRole('heading', { name: 'Card Workshop' }).waitFor({ timeout: 20000 });
  await page.getByLabel('Search by name or school').fill('Fireball');
  await page
    .getByRole('button', { name: /^Clone Fireball/ })
    .first()
    .click();
  await page.getByRole('heading', { name: 'Edit card' }).waitFor({ timeout: 20000 });
  await page.getByLabel('Name', { exact: true }).fill('Firebolt');
  await page.waitForTimeout(4000);
  await save(page, 'workshop');
};
SHOTS.workshopPhone = async () => {
  const page = await open('/workshop', { w: 390, h: 844, scale: 2, mobile: true });
  await page.getByRole('heading', { name: 'Card Workshop' }).waitFor({ timeout: 20000 });
  await page.getByLabel('Search by name or school').fill('Fireball');
  await page
    .getByRole('button', { name: /^Clone Fireball/ })
    .first()
    .click();
  await page.getByRole('heading', { name: 'Edit card' }).waitFor({ timeout: 20000 });
  await page.getByLabel('Name', { exact: true }).fill('Firebolt');
  await page.waitForTimeout(4000);
  await save(page, 'phone-workshop', 65);
};
const names = { 'library-card': 'libraryCard', 'library-model': 'libraryModel', 'library-voice': 'libraryVoice', 'phone-workshop': 'workshopPhone' };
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
  servers.forEach((x) => x.kill());
  rmSync(tmp, { recursive: true, force: true });
}
console.log(JSON.stringify(sizes));
