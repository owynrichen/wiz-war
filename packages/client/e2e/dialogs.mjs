// Every dialog fits the visible screen on phones (wiz-war-8t5): Settings (each tab), the "try 2D" suggestion, Report a
// problem and Leave tutorial, at phone sizes in portrait and landscape. The dialog is inside the viewport, nothing
// overflows sideways, the title shows, and every action button is the top element at its centre.
// Usage: BASE=http://localhost:3000 [BROWSER=webkit] [TOUCH=1] [SIZES=440x956,...] [OUT=dir] node e2e/dialogs.mjs
import { mkdirSync } from 'node:fs';
import { chromium, webkit } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const sizes = (process.env.SIZES ?? '440x956,440x830,390x844,360x640,844x390').split(',');
const out = process.env.OUT;
if (out) mkdirSync(out, { recursive: true });
const engine = process.env.BROWSER === 'webkit' ? webkit : chromium;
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

for (const size of sizes) {
  const [width, height] = size.split('x').map(Number);
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: !!process.env.TOUCH, isMobile: !!process.env.TOUCH && engine === chromium });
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
    const link = page.locator('.game-menu .report-link');
    // (at 360x640 the hand covers the Menu tab: wiz-war-5ae tracks it; this test is about the dialog)
    if (!(await link.isVisible().catch(() => false))) await page.getByRole('button', { name: 'Menu', exact: true }).evaluate((b) => b.click());
    await link.evaluate((b) => b.click());
    await check(page, 'report', size);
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
