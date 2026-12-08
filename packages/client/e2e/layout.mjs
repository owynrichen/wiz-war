// The top-bar layout (wiz-war-n7h, wiz-war-5ae) at phone, tablet and desktop sizes:
// - the board and the hand take most of the screen: the share of sample points whose topmost element is the board or
//   the hand is at least MIN_SHARE (phones) or the desktop minimum;
// - the game's Menu chip is the top element at its centre (5ae: the fanned hand never covers it), and so are the
//   other chips;
// - the main menu: after each choice, the section's primary button is on screen and the top element at its centre;
//   the gem row shows that it scrolls (an edge fade and a "more" chevron, which scrolls it), every gem is reachable
//   by Tab, and the menu tour's data-tour names are all present.
// Usage: BASE=http://localhost:3000 [BROWSER=webkit] [OUT=dir] [SIZES=440x796,...] node e2e/layout.mjs
import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { WEBKIT, contextOptions, engine } from './browser.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT;
const SIZES = (process.env.SIZES ?? '440x796,390x844,360x640,844x390,820x1180,1024x768,1440x900').split(',').map((s) => {
  const [w, h] = s.split('x').map(Number);
  return { name: s, w, h, touch: w < 1100 && (w < 900 || h > w), phone: Math.min(w, h) < 500 };
});
/** board + hand share of the screen (wiz-war-n7h; measured 0.88 on tall phones, 0.84 at 360x640, 0.82 in phone
 * landscape, 0.87-0.91 on tablets and desktops), with a little room for font and rendering differences */
const MIN_SHARE = { tallPhone: 0.86, shortPhone: 0.8, other: 0.84 };
const TOUR = ['play', 'tutorial', 'join', 'library', 'rules', 'credits', 'settings'];
if (out) mkdirSync(out, { recursive: true });
const browser = await engine.launch();
const errors = [];
const results = [];

/** Is the element on screen and the top element at its centre? */
const tappable = (loc) =>
  loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (!r.width || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;
    const top = document.elementFromPoint(x, y);
    return !!top && (top === el || el.contains(top));
  });
/** Share of sample points whose topmost element is inside the board or the hand. */
const share = (page) =>
  page.evaluate(() => {
    const els = [...document.querySelectorAll('.board-wrap .board, .board-wrap .board2d-view, .hand-row .hand')];
    let hit = 0;
    let n = 0;
    for (let y = 2; y < innerHeight; y += 6)
      for (let x = 2; x < innerWidth; x += 6) {
        n++;
        const top = document.elementFromPoint(x, y);
        if (top && els.some((e) => e.contains(top))) hit++;
      }
    return hit / n;
  });

/** A response prompt (an opponent's spell) covers the board for its own reasons: pass it. */
async function passPrompts(page) {
  for (let i = 0; i < 8 && (await page.locator('.overlay').count()); i++) {
    await page
      .locator('.overlay .panel.prompt .row.end button')
      .last()
      .click({ timeout: 2000 })
      .catch(() => {});
    await page.waitForTimeout(800);
  }
}

for (const s of SIZES) {
  const ctx = await browser.newContext(contextOptions({ viewport: { width: s.w, height: s.h }, hasTouch: s.touch, isMobile: s.touch && s.w < 900 }));
  const page = await ctx.newPage();
  // the server's socket, through a route: the toast checks push an error message to the page (wiz-war-wsd8)
  let sock = null;
  await page.routeWebSocket(/\/ws/, (ws) => {
    sock = ws;
    ws.connectToServer();
  });
  page.on('pageerror', (e) => errors.push(`${s.name}: ${e.message}`));
  page.on('dialog', (d) => d.accept());
  const fail = (msg) => errors.push(`${s.name}: ${msg}`);
  const shot = async (name) => out && (await page.screenshot({ path: `${out}/${name}-${s.name}.png` }));
  await page.goto(`${base}/?view=2d`);
  await page.locator('main.menu-screen').waitFor();
  // the menu tour would cover the menu: skip it
  await page
    .locator('.menu-tour-skip, .menu-tour button')
    .first()
    .click({ timeout: 3000 })
    .catch(() => {});
  await page.waitForTimeout(600);
  const row = { size: s.name, menu: {} };

  // the tour's names, and every gem by keyboard
  for (const name of TOUR) if (!(await page.locator(`[data-tour="${name}"]`).count())) fail(`menu: no [data-tour=${name}]`);
  const gems = page.locator('.menu-buttons .ui-btn:not(:disabled)');
  const n = await gems.count();
  await gems.first().focus();
  for (let i = 1; i < n; i++) {
    // WebKit on macOS moves focus to buttons with Option-Tab
    await page.keyboard.press(WEBKIT ? 'Alt+Tab' : 'Tab');
    await page.waitForTimeout(600);
    const ok = await page.evaluate(() => !!document.activeElement?.closest('.menu-buttons'));
    if (!ok) {
      fail(`menu: Tab left the gem row at gem ${i + 1} of ${n}`);
      break;
    }
    const visible = await page.evaluate(() => {
      const r = document.activeElement.getBoundingClientRect();
      const t = document.activeElement.closest('.ui-scrollrow-track').getBoundingClientRect();
      return r.left >= t.left - 1 && r.right <= t.right + 1;
    });
    if (!visible) fail(`menu: focused gem ${i + 1} not scrolled into view`);
  }
  // the scroll affordances, where the row overflows
  await page.locator('.menu-buttons').evaluate((e) => e.scrollTo({ left: 0 }));
  await page.waitForTimeout(200);
  const overflow = await page.locator('.menu-buttons').evaluate((e) => e.scrollWidth > e.clientWidth + 1);
  row.menu.overflows = overflow;
  if (overflow) {
    const scroller = page.locator('.menu-scroll');
    if ((await scroller.getAttribute('data-more')) === null) fail('menu: an overflowing row without data-more');
    const mask = await page.locator('.menu-buttons').evaluate((e) => getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage);
    if (!mask || mask === 'none') fail('menu: no edge fade on an overflowing row');
    const more = page.locator('.ui-scrollrow-more');
    if (!(await more.isVisible())) fail('menu: no "more" chevron on an overflowing row');
    else {
      const before = await page.locator('.menu-buttons').evaluate((e) => Math.abs(e.scrollLeft));
      await more.click();
      await page.waitForTimeout(700);
      const after = await page.locator('.menu-buttons').evaluate((e) => Math.abs(e.scrollLeft));
      if (!(after > before)) fail('menu: the "more" chevron did not scroll the row');
      // shown once the row reports its scroll (a smooth scroll on a slow runner can still be under way here)
      const back = await page
        .locator('.ui-scrollrow-back')
        .waitFor({ timeout: 3000 })
        .then(
          () => true,
          () => false,
        );
      if (!back) fail('menu: no "back" chevron after scrolling');
    }
  }
  // each section: its primary action on screen and tappable without scrolling
  for (const [name, primary] of [
    ['play', '.menu-sheet form button[type=submit]'],
    ['tutorial', '.menu-sheet .tutorial-choice .ui-btn.primary'],
    ['wizard', '.menu-sheet .wizard-form button[type=submit]'],
  ]) {
    const gem = page.locator(`[data-tour="${name}"]`).first();
    if (!(await gem.count())) continue;
    await gem.click();
    await page.waitForTimeout(450);
    const btn = page.locator(primary).first();
    row.menu[name] = (await btn.count()) && (await tappable(btn));
    if (!row.menu[name]) fail(`menu ${name}: primary action not visible and tappable`);
    await shot(`menu-${name}`);
  }

  // a game
  await page.locator('[data-tour="play"]').first().click();
  await page.locator('.menu-sheet form button[type=submit]').first().click();
  await page.locator('.seats').waitFor({ timeout: 20000 });
  await page
    .locator('button.primary')
    .last()
    .evaluate((e) => e.click());
  await page.locator('.board-wrap .board').first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await passPrompts(page);
  // no card held up by the pointer
  await page.mouse.move(s.w / 2, s.h * 0.4);
  await page.waitForTimeout(300);
  row.share = +(await share(page)).toFixed(3);
  const min = !s.phone ? MIN_SHARE.other : s.h >= 780 ? MIN_SHARE.tallPhone : MIN_SHARE.shortPhone;
  if (row.share < min) fail(`game: board + hand ${(row.share * 100).toFixed(0)}% of the screen, under ${min * 100}%`);
  for (const id of ['menu', 'chronicle', 'wizards', 'camera']) {
    const chip = page.locator(`.ui-floating[data-panel="${id}"] .ui-edgetab`);
    if (!(await chip.count())) continue;
    if (!(await tappable(chip))) fail(`game: the ${id} chip is covered or off screen`);
  }
  // the Menu chip opens its panel by tap (5ae)
  await passPrompts(page);
  const menu = page.locator('.ui-floating[data-panel="menu"] .ui-edgetab');
  await menu.click();
  await page.waitForTimeout(500);
  if ((await menu.getAttribute('aria-expanded')) !== 'true') fail('game: the Menu chip did not open its panel');
  await shot('game-menu');
  await menu.click();
  await page.mouse.move(s.w / 2, s.h * 0.4);
  await page.waitForTimeout(400);
  await shot('game');

  // toasts during a match (wiz-war-wsd8): on phones a strip under the top bar, inside the screen; the turn's
  // actions and the chips stay tappable, also for a tap under way as one appears; swipe up dismisses; axe passes
  const toasts = page.locator('.ui-toasts .ui-toast');
  const controls = async (what) => {
    for (const b of await page.locator('.action-bar button:visible, .ui-floating[data-panel] .ui-edgetab').all())
      if (!(await tappable(b))) fail(`${what}: ${(await b.textContent())?.trim()} covered by the toast`);
  };
  const inside = () =>
    page.locator('.ui-toasts').evaluate((el) => {
      const r = el.getBoundingClientRect();
      const bar = document.querySelector('.stage .hud')?.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && (!bar || r.top >= 40);
    });
  for (const kind of ['no_reply', 'frozen', 'error', 'both']) {
    // a tap under way on the board's top edge when the toast appears goes to the board, not the toast
    const y = await page.evaluate(() => (document.querySelector('.ui-toasts')?.getBoundingClientRect().top ?? 0) + 20);
    if (kind !== 'error') await page.evaluate((k) => window.__wizwarHang(k === 'both' ? 'no_reply' : k), kind);
    if (kind === 'error' || kind === 'both') sock.send(JSON.stringify({ t: 'error', message: 'That spell needs a target in sight.' }));
    await toasts.first().waitFor({ timeout: 5000 });
    {
      const hit = await page.evaluate((y) => document.elementFromPoint(innerWidth / 2, y)?.closest('.ui-toast'), y);
      if (hit) fail(`toast ${kind}: took a tap under way as it appeared`);
    }
    await page.waitForTimeout(600);
    if (!(await inside())) fail(`toast ${kind}: outside the screen or over the top bar`);
    await controls(`toast ${kind}`);
    const axe = await new AxeBuilder({ page }).include('.ui-toasts').withTags(['wcag2a', 'wcag2aa']).analyze();
    for (const v of axe.violations) fail(`toast ${kind}: axe ${v.id}`);
    await shot(`game-toast-${kind}`);
    if (kind === 'no_reply') {
      const r = await toasts.first().boundingBox();
      await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
      await page.mouse.down();
      await page.mouse.move(r.x + r.width / 2, r.y - 20, { steps: 4 });
      await page.mouse.up();
      await page.waitForTimeout(400);
      if (await toasts.count()) fail('toast: swipe up did not dismiss it');
    }
    for (let i = 0; i < 3 && (await toasts.count()); i++)
      await toasts
        .last()
        .getByRole('button', { name: 'Dismiss' })
        .click()
        .catch(() => {});
    await page.waitForTimeout(300);
  }
  results.push(row);
  await ctx.close();
}
console.log(JSON.stringify({ results, errors }, null, 1));
await browser.close();
if (errors.length) process.exit(1);
