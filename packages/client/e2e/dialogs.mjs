// Every dialog fits the visible screen on phones (wiz-war-8t5): Settings (each tab), the "try 2D" suggestion, Report a
// problem and Leave tutorial, plus the top bar's panels and the report's screenshot toggle, at phone sizes in portrait and landscape. The dialog is inside the viewport, nothing
// overflows sideways, the title shows, and every action button is the top element at its centre.
// Usage: BASE=http://localhost:3000 [BROWSER=webkit] [TOUCH=1] [SIZES=440x956,...] [OUT=dir] node e2e/dialogs.mjs
import { mkdirSync } from 'node:fs';
import { contextOptions, engine } from './browser.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const sizes = (process.env.SIZES ?? '440x796,440x956,440x830,390x844,360x640,844x390').split(',');
const out = process.env.OUT;
if (out) mkdirSync(out, { recursive: true });
const browser = await engine.launch();
const problems = [];

async function check(page, name, size) {
  const dialog = page.locator('dialog.ui-dialog[open]');
  await dialog.waitFor({ timeout: 30000 });
  await page.waitForTimeout(400);
  const r = await dialog.evaluate((d) => {
    const vw = window.visualViewport?.width ?? innerWidth;
    const vh = window.visualViewport?.height ?? innerHeight;
    const box = d.getBoundingClientRect();
    const res = [];
    if (box.top < -1 || box.left < -1 || box.bottom > vh + 1 || box.right > vw + 1)
      res.push(`dialog ${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}x${Math.round(box.height)} outside ${vw}x${vh}`);
    if (document.documentElement.scrollWidth > innerWidth + 1) res.push(`page overflows sideways (${document.documentElement.scrollWidth})`);
    // what scrolls inside must not scroll sideways (the frame's ornaments may reach past the panel on purpose)
    for (const el of d.querySelectorAll('.ui-dialog-body, .ui-tabpanel'))
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'hidden')
        res.push(
          `${el.className} overflows sideways (${el.scrollWidth} > ${el.clientWidth}: ${[...el.querySelectorAll('*')]
            .filter((c) => c.getBoundingClientRect().right > el.getBoundingClientRect().right + 1)
            .map((c) => c.tagName + '.' + c.className)
            .slice(0, 3)})`,
        );
    const h = d.querySelector('.ui-heading')?.getBoundingClientRect();
    if (!h || h.top < 0 || h.bottom > vh) res.push('title not visible');
    for (const b of d.querySelectorAll('.ui-dialog-actions button, .ui-dialog-actions a')) {
      const c = b.getBoundingClientRect();
      const x = c.left + c.width / 2;
      const y = c.top + c.height / 2;
      const top = x >= 0 && y >= 0 && x <= vw && y <= vh ? document.elementFromPoint(x, y) : null;
      if (!top || !(b === top || b.contains(top))) res.push(`button "${b.textContent?.trim()}" not tappable at ${Math.round(x)},${Math.round(y)}`);
    }
    return res;
  });
  problems.push(...r.map((p) => `${engine.name()} ${size} ${name}: ${p}`));
  if (out) await page.screenshot({ path: `${out}/${engine.name()}-${size}-${name}.png` });
}

// the top bar's panels (Wizards, Camera, Chronicle, Menu) open inside the visible screen (wiz-war-7hi)
async function checkPanels(page, size) {
  const tabs = page.locator('.stage .hud .ui-floating .ui-edgetab');
  const n = await tabs.count();
  if (!n) problems.push(`${engine.name()} ${size} panels: no top-bar chips`);
  for (let i = 0; i < n; i++) {
    const tab = tabs.nth(i);
    const name = (await tab.textContent())?.trim();
    if ((await tab.getAttribute('aria-expanded')) !== 'true') await tab.evaluate((b) => b.click());
    await page.waitForTimeout(450);
    const r = await page.evaluate(() => {
      const vw = window.visualViewport?.width ?? innerWidth;
      const vh = window.visualViewport?.height ?? innerHeight;
      const body = document.querySelector('.stage .hud .ui-floating[data-open] .ui-floating-body > .ui-panel');
      if (!body) return ['did not open'];
      const b = body.getBoundingClientRect();
      const res = [];
      if (b.left < -1 || b.top < -1 || b.right > vw + 1 || b.bottom > vh + 1)
        res.push(`panel ${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)} outside ${vw}x${vh}`);
      if (document.documentElement.scrollWidth > innerWidth + 1) res.push(`page overflows sideways (${document.documentElement.scrollWidth})`);
      return res;
    });
    problems.push(...r.map((p) => `${engine.name()} ${size} panel ${name}: ${p}`));
    if (out) await page.screenshot({ path: `${out}/${engine.name()}-${size}-panel-${i}.png` });
    await tab.evaluate((b) => b.click());
    await page.waitForTimeout(300);
  }
}

// taking the screenshot out and putting it back, or removing an attached picture (each resizes the dialog under the
// finger, and iOS may then deliver a late click where the panel was), never closes the dialog (wiz-war-aku)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC', 'base64');
async function toggleShot(page, size) {
  const dialog = page.locator('dialog.ui-dialog[open]');
  const tap = (l) => (process.env.TOUCH ? l.tap() : l.click());
  const still = async (what) => {
    await page.waitForTimeout(120);
    if (await dialog.count()) return true;
    problems.push(`${engine.name()} ${size} report: closed after ${what}`);
    return false;
  };
  // the page screenshot (in WebKit too since wiz-war-05j: the capture used to tie the page up for minutes)
  // let the capture finish first (up to 15 s, then its fallback): on a loaded CI runner it holds the main thread, and an
  // attachment picked meanwhile isn't decoded within the wait below
  await dialog
    .locator('.report-shot-wait')
    .waitFor({ state: 'detached', timeout: 30000 })
    .catch(() => {});
  const box = dialog.locator('.report-shot input[type=checkbox]:enabled').first();
  if (
    await box.waitFor({ timeout: 8000 }).then(
      () => true,
      () => false,
    )
  )
    for (let i = 0; i < 10; i++) {
      await tap(box);
      if (!(await still(`toggling the screenshot ${i + 1}x`))) return;
    }
  for (let i = 0; i < 10; i++) {
    await dialog.locator('.report-attach-input').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: PNG });
    const remove = dialog.locator('.report-attached button').first();
    await remove.waitFor({ timeout: 20000 });
    const at = await remove.boundingBox();
    await tap(remove);
    // the late click iOS sends to where the button was, with no press of its own
    await dialog.evaluate((d, p) => d.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: p.x, clientY: p.y })), { x: at.x + at.width / 2, y: at.y + at.height / 2 });
    if (!(await still(`removing a picture ${i + 1}x`))) return;
  }
  // a tap on the backdrop itself still closes an untouched form
  await page.mouse.click(2, 2);
  await page.waitForTimeout(200);
  if (await dialog.count()) problems.push(`${engine.name()} ${size} report: backdrop tap did not close`);
}

for (const size of sizes) {
  const [width, height] = size.split('x').map(Number);
  const ctx = await browser.newContext(contextOptions({ viewport: { width, height }, hasTouch: !!process.env.TOUCH, isMobile: !!process.env.TOUCH }));
  const page = await ctx.newPage();
  // the tutor's dialog folds once said (wiz-war-7et); this walk-through keeps it open
  await page.addInitScript(() => localStorage.getItem('wizwar.settings') || localStorage.setItem('wizwar.settings', JSON.stringify({ v: 3, values: { 'accessibility.keepBubble': true } })));
  page.on('pageerror', (e) => problems.push(`${size} page error: ${e.message}`));
  let step = 'settings';
  try {
    await page.goto(`${base}/?view=2d`);
    await page.locator('.settings-link').first().click();
    const tabs = page.locator('dialog.ui-dialog[open]').getByRole('tab');
    await tabs.first().waitFor();
    for (let i = 0; i < (await tabs.count()); i++) {
      await tabs.nth(i).click();
      await check(page, `settings-${i}`, size);
    }
    await page.keyboard.press('Escape');

    await page.goto(`${base}/?deviceTier=low`);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByRole('button', { name: 'Create match' }).click();
    await page.getByRole('button', { name: 'Start match' }).click();
    step = 'viewhint';
    await check(page, 'viewhint', size);
    step = 'board';
    await page.locator('dialog.ui-dialog[open]').getByRole('button', { name: 'Switch to 2D' }).click();
    await page.locator('svg.board').waitFor({ timeout: 20000 });
    step = 'panels';
    await checkPanels(page, size);
    step = 'report';
    const link = page.locator('.game-menu .report-link');
    // (at 360x640 the hand covers the Menu tab: wiz-war-5ae tracks it; this test is about the dialog)
    if (!(await link.isVisible().catch(() => false))) await page.getByRole('button', { name: 'Menu', exact: true }).evaluate((b) => b.click());
    await link.evaluate((b) => b.click());
    await check(page, 'report', size);
    step = 'report-shot';
    await toggleShot(page, size);
    await page.keyboard.press('Escape');

    step = 'tutorial';
    await page.goto(`${base}/tutorial/basic?view=2d`);
    const leave = page.locator('.guide-leave');
    await leave.waitFor({ timeout: 20000 });
    await leave.click();
    await check(page, 'leave-tutorial', size);
  } catch (e) {
    if (out) await page.screenshot({ path: `${out}/${engine.name()}-${size}-failed-${step}.png` }).catch(() => {});
    problems.push(`${engine.name()} ${size} ${step}: ${e.message.split('\n')[0]}`);
  }
  await ctx.close();
}
console.log(JSON.stringify({ problems }, null, 1));
await browser.close();
process.exit(problems.length ? 1 : 0);
