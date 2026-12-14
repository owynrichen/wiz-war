// Visual regression (wiz-war-830.7.5.7): the key screens at phone, tablet and desktop sizes compared with baselines
// in e2e/snapshots/visual/ (half-size WebP, ~10-40 KB each). Reduced motion and a low device tier keep the menu still
// (no 3D tutor, no particles); a fixed-seed server (camera-scenario.json) keeps the game's board, hand and seats the
// same; clocks, names and live canvases are masked. Compared in the browser itself (no image tools needed): a pixel
// differs when any channel moves by more than PIXEL (of 255), and a screen fails when more than MAX_DIFF of its pixels
// differ (default 2%: fonts and WebGL anti-aliasing move ~0.3% between runs on the same OS; a real layout change moves
// 5% or more).
// Baselines are made on CI's Linux runner (macOS draws fonts differently): a failing or new screen writes its image to
// $E2E_LOGS/visual/, uploaded with the shard's logs; `npm run visual:update [run-id]` copies them in. UPDATE=1 writes
// baselines from this machine (for local before/after comparisons only, don't commit them).
// Usage: BASE=http://localhost:3000 [UPDATE=1] [ONLY=menu,game] [SIZES=390x844,...] [OUT=dir] node e2e/visual.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const update = !!process.env.UPDATE;
const snaps = new URL('./snapshots/visual/', import.meta.url).pathname;
const out = process.env.OUT ?? (process.env.E2E_LOGS ? join(process.env.E2E_LOGS, 'visual') : null);
const only = process.env.ONLY?.split(',');
const PIXEL = 48;
const MAX_DIFF = Number(process.env.MAX_DIFF ?? 0.02);
const SLOW = Number(process.env.E2E_SLOW ?? (process.env.CI ? 3 : 1));
const SIZES = (process.env.SIZES ?? '390x844,820x1180,1440x900').split(',').map((s) => {
  const [w, h] = s.split('x').map(Number);
  return { name: { '390x844': 'phone', '820x1180': 'tablet', '1440x900': 'desktop' }[s] ?? s, w, h, touch: w < 900 };
});
mkdirSync(snaps, { recursive: true });
if (out) mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const problems = [];
const report = [];
// the comparer: a blank page that encodes and diffs images
const cmp = await browser.newPage();

/** Screenshot -> half-size WebP (as base64), and its difference from the baseline. */
async function check(page, name, mask = []) {
  const masks = [
    // the turn clock, guest names, the 3D tutor and any live canvas but the board's
    '.clock',
    '.version',
    '.guest-name',
    '.menu-portrait canvas',
    ...mask,
  ].map((s) => page.locator(s));
  // no focus ring in the shot, and the masked boxes measured after layout has settled (wiz-war-j0vx)
  await page.evaluate(async () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  const png = await page.screenshot({ animations: 'disabled', caret: 'hide', mask: masks, maskColor: '#ff00ff' });
  const file = join(snaps, `${name}.webp`);
  const baseline = existsSync(file) && !update ? readFileSync(file).toString('base64') : null;
  const res = await cmp.evaluate(
    async ({ png, baseline, PIXEL }) => {
      const load = async (b64, type) => createImageBitmap(await (await fetch(`data:${type};base64,${b64}`)).blob());
      const img = await load(png, 'image/png');
      const w = Math.round(img.width / 2);
      const h = Math.round(img.height / 2);
      const c = new OffscreenCanvas(w, h);
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0, w, h);
      const blob = await c.convertToBlob({ type: 'image/webp', quality: 0.7 });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const webp = btoa(s);
      if (!baseline) return { webp };
      // compare the encoded image (both sides carry the same WebP loss)
      const now = await load(webp, 'image/webp');
      const old = await load(baseline, 'image/webp');
      if (old.width !== w || old.height !== h) return { webp, diff: 1, size: `${old.width}x${old.height} -> ${w}x${h}` };
      g.drawImage(now, 0, 0);
      const a = g.getImageData(0, 0, w, h).data;
      g.clearRect(0, 0, w, h);
      g.drawImage(old, 0, 0);
      const b = g.getImageData(0, 0, w, h).data;
      let n = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > PIXEL || Math.abs(a[i + 1] - b[i + 1]) > PIXEL || Math.abs(a[i + 2] - b[i + 2]) > PIXEL) n++;
      return { webp, diff: n / (w * h) };
    },
    { png: png.toString('base64'), baseline, PIXEL },
  );
  const buf = Buffer.from(res.webp, 'base64');
  if (update || res.diff === undefined) {
    writeFileSync(file, buf);
    if (out) writeFileSync(join(out, `${name}.webp`), buf);
    report.push(`${name}: ${update ? 'updated' : 'new baseline'}`);
    if (!update) problems.push(`${name}: no baseline (written; run npm run visual:update to take CI's)`);
    return;
  }
  report.push(`${name}: ${(res.diff * 100).toFixed(2)}%`);
  if (res.diff > MAX_DIFF) {
    problems.push(`${name}: ${res.size ? `size ${res.size}` : `${(res.diff * 100).toFixed(1)}% of pixels differ`} (max ${MAX_DIFF * 100}%)`);
    if (out) writeFileSync(join(out, `${name}.webp`), buf);
  }
}

/** Wait until every finite animation and transition has ended (reduced motion leaves few). */
const settle = (page, ms = 800) =>
  page
    .waitForLoadState('networkidle')
    .then(() => page.waitForTimeout(ms * SLOW))
    .then(() =>
      page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
        await Promise.all(
          document
            .getAnimations()
            .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
            .map((a) => a.finished.catch(() => {})),
        );
      }),
    );

/** Wait until the element stops moving (the tutor's bubble finds its place after the board's layout). */
async function still(page, sel) {
  let last = '';
  for (let i = 0; i < 40; i++) {
    const r = await page
      .locator(sel)
      .first()
      .evaluate((e) => JSON.stringify(e.getBoundingClientRect()))
      .catch(() => '');
    if (r && r === last) return;
    last = r;
    await page.waitForTimeout(500);
  }
}

/** The 2D board draws its pieces as top-down model renders, one by one: wait until none is queued and their count
 * has settled. */
async function renders(page) {
  let last = -1;
  let since = Date.now();
  for (const t0 = Date.now(); Date.now() - t0 < 60000 * SLOW; await page.waitForTimeout(200)) {
    const n = await page.evaluate(() => (window.wizwarTopDownBusy?.() ? -2 : document.querySelectorAll('svg.board image.model-img').length));
    if (n === -2 || n !== last) [last, since] = [n, Date.now()];
    else if (Date.now() - since > 3000 * SLOW) return;
  }
}

async function fresh(s, view = '2d', tier = 'low') {
  const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, hasTouch: s.touch, isMobile: s.touch && s.w < 600, reducedMotion: 'reduce', deviceScaleFactor: 1 });
  // the tutor's dialog stays open (it folds after a reading time otherwise); a fixed guest name
  await ctx.addInitScript(() => {
    if (!localStorage.getItem('wizwar.settings')) localStorage.setItem('wizwar.settings', JSON.stringify({ v: 3, values: { 'accessibility.keepBubble': true } }));
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000 * SLOW);
  page.on('pageerror', (e) => problems.push(`${s.name}: page error ${e.message}`));
  page.on('dialog', (d) => d.accept());
  await page.goto(`${base}/?view=${view}&deviceTier=${tier}`);
  await page.locator('main.menu-screen').waitFor();
  await page
    .locator('.menu-tour-skip')
    .click({ timeout: 1500 })
    .catch(() => {});
  return { ctx, page };
}

async function menu(s) {
  const { ctx, page } = await fresh(s);
  await settle(page);
  await check(page, `menu-home-${s.name}`);
  for (const id of ['play', 'tutorial', 'wizard', 'join']) {
    const gem = page.locator(`[data-tour="${id}"]`).first();
    if (!(await gem.count())) continue;
    await gem.click();
    await settle(page);
    await check(page, `menu-${id}-${s.name}`);
  }
  await page.locator('[data-tour="settings"]').first().click();
  const dialog = page.locator('dialog.ui-dialog[open]');
  await dialog.waitFor();
  for (const [i, tab] of [
    [0, 'graphics'],
    [2, 'accessibility'],
  ]) {
    await dialog.getByRole('tab').nth(i).click();
    await settle(page);
    await check(page, `settings-${tab}-${s.name}`);
  }
  await page.keyboard.press('Escape');
  for (const [id, wait] of [
    ['rules', '.rules-screen, main.rules'],
    ['credits', '.credits-screen h2'],
  ]) {
    await page.locator(`[data-tour="${id}"]`).first().click();
    await page.locator(wait).first().waitFor();
    await settle(page, 1200);
    // the rules' example boards draw their pieces as top-down renders too, one by one (a half-drawn board was 3.4 %)
    if (id === 'rules') await renders(page);
    await check(page, `${id}-${s.name}`);
    await page.goBack();
    await page.locator('main.menu-screen').waitFor();
  }
  await ctx.close();
}

async function library(s) {
  const { ctx, page } = await fresh(s);
  await page.goto(`${base}/library/cards/elemental-fireball?deviceTier=low`);
  await page.locator('.library-detail img.library-art').waitFor();
  await settle(page, 1500);
  await check(page, `library-card-${s.name}`);
  await page.goto(`${base}/library/boards/layout-4?deviceTier=low`);
  await page.locator('.library-layout svg.board').waitFor();
  await renders(page);
  await settle(page, 1500);
  await check(page, `library-board-${s.name}`);
  await ctx.close();
}

/** A match on the fixed-seed server: our move first, the board, the top-bar panels, the report dialog. */
async function game(s, view) {
  const { ctx, page } = await fresh(s, view, view === '3d' ? 'high' : 'low');
  await page.locator('[data-tour="play"]').first().click();
  await page.locator('.menu-sheet form button[type=submit]').first().click();
  await page.locator('.seats').waitFor();
  await page
    .locator('button.primary')
    .last()
    .evaluate((e) => e.click());
  if (view === '3d') {
    // the "try 2D" suggestion on a slow device: stay in 3D
    await page
      .locator('dialog.ui-dialog[open] .ui-dialog-actions button')
      .first()
      .click({ timeout: 4000 * SLOW })
      .catch(() => {});
    await page.locator('.board3d canvas').waitFor();
    await page.waitForTimeout(8000 * SLOW);
  } else {
    await page.locator('.board-wrap .board').first().waitFor();
    await renders(page);
  }
  await page.getByRole('button', { name: 'End Move & Cast' }).waitFor();
  await page.mouse.move(s.w / 2, s.h * 0.4);
  await settle(page, 1500);
  const name = `game-${view}`;
  // the 3D board: software GL's shadows and anti-aliasing shift between runs, the UI round it is checked
  const live = view === '3d' ? ['.board3d canvas'] : [];
  await check(page, `${name}-${s.name}`, live);
  if (view === '3d') return ctx.close();
  for (const id of ['menu', 'chronicle', 'wizards']) {
    const chip = page.locator(`.ui-floating[data-panel="${id}"] .ui-edgetab`);
    if (!(await chip.count())) continue;
    await chip.evaluate((b) => b.click());
    await settle(page);
    // the chronicle lists the AI's moves with times
    await check(page, `${name}-panel-${id}-${s.name}`, id === 'chronicle' ? ['.ui-floating[data-panel="chronicle"] .ui-floating-body'] : []);
    if (id === 'menu') {
      await page.locator('.game-menu .report-link').evaluate((b) => b.click());
      await page.locator('dialog.ui-dialog[open]').waitFor();
      // the board's screenshot is taken after the dialog opens, and can time out on a slow machine: wait for it to end,
      // then leave it out (with or without it, the form below is the same)
      await page.locator('dialog.ui-dialog[open] .report-form [role=status]').waitFor({ state: 'detached', timeout: 20000 * SLOW });
      await page.addStyleTag({ content: '.report-shot { display: none !important; }' });
      await settle(page);
      await check(page, `${name}-dialog-report-${s.name}`);
      await page.keyboard.press('Escape');
      await settle(page, 300);
    }
    if (await chip.getAttribute('aria-expanded').then((v) => v === 'true')) await chip.evaluate((b) => b.click());
    await settle(page, 300);
  }
  await ctx.close();
}

async function tutorial(s) {
  const { ctx, page } = await fresh(s);
  await page.goto(`${base}/tutorial/basic?view=2d&deviceTier=low`);
  await page.locator('.guide[data-step]').first().waitFor();
  await renders(page);
  await settle(page, 1500);
  await still(page, '.guide[data-step]');
  await still(page, '.guide-portrait');
  await check(page, `tutorial-start-${s.name}`, ['.guide-portrait .guide-wizard']);
  await page.locator('.guide-leave').click();
  await page.locator('dialog.ui-dialog[open]').waitFor();
  await settle(page);
  await check(page, `tutorial-dialog-leave-${s.name}`, ['.guide-portrait .guide-wizard']);
  await ctx.close();
}

// 3D at desktop size only: software GL at phone and tablet sizes takes minutes on CI's runners (perf3d and the camera
// suites cover the 3D board on a phone)
const JOBS = { menu, library, game2d: (s) => game(s, '2d'), game3d: (s) => s.name === 'desktop' && game(s, '3d'), tutorial };
// the menu at every size first: the join section lists the matches in progress, and the game screens leave some
for (const [job, fn] of Object.entries(JOBS))
  for (const s of SIZES) {
    if (only && !only.includes(job)) continue;
    try {
      // a stuck step fails its job, not the whole run
      await Promise.race([fn(s), new Promise((_, no) => setTimeout(() => no(new Error('timed out')), 180000 * SLOW))]);
    } catch (e) {
      for (const c of browser.contexts()) if (c !== cmp.context()) await c.close().catch(() => {});
      problems.push(`${job} ${s.name}: ${e.message.split('\n')[0]}`);
    }
  }
await browser.close();
console.log(report.join('\n'));
console.log(problems.length ? `\n${problems.join('\n')}` : `\nvisual: ${report.length} screens match their baselines`);
process.exit(problems.length ? 1 : 0);
