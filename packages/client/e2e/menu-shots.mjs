// UI rollout screenshots for the menu screens (phase 3): the main menu's sections and the waiting room, in each
// test language and form factor.
// Usage: BASE=http://localhost:3000 OUT=dir [LANGS=en,pseudo,pseudo-rtl] [SIZES=1440x900,390x844] node e2e/menu-shots.mjs
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT ?? 'menu-shots';
const langs = (process.env.LANGS ?? 'en,pseudo,pseudo-rtl').split(',');
const sizes = (process.env.SIZES ?? '1440x900,390x844').split(',');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const problems = [];
for (const size of sizes) {
  const [w, h] = size.split('x').map(Number);
  for (const lang of langs) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, isMobile: w < 900 });
    const page = await ctx.newPage();
    await page.goto(`${base}/?lang=${lang}`);
    await page.locator('main.menu-screen').waitFor();
    await page.waitForTimeout(800);
    const shot = async (name) => {
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) problems.push(`${size} ${lang} ${name}: horizontal scroll`);
      await page.screenshot({ path: `${out}/${name}-${size}-${lang}.png`, fullPage: w < 900 });
    };
    await shot('menu-play');
    const gems = page.locator('.menu-buttons .ui-btn');
    for (const [i, name] of [
      [1, 'menu-join'],
      [2, 'menu-wizard'],
      [3, 'menu-replays'],
    ]) {
      await gems.nth(i).click();
      await page.waitForTimeout(400);
      await shot(name);
      if (name === 'menu-wizard') {
        // the appearance picker (its 3D preview needs WebGL; the controls are what's checked here)
        await page.locator('.wizard-form button[aria-expanded]').click();
        await page
          .locator('.look-picker')
          .waitFor({ timeout: 20000 })
          .catch(() => {});
        await page.waitForTimeout(1500);
        await shot('look-picker');
      }
    }
    await gems.nth(0).click();
    await page.locator('form button[type=submit]').click();
    await page.locator('.seats').waitFor();
    await page.waitForTimeout(500);
    await shot('waiting-room');
    await ctx.close();
  }
}
console.log(JSON.stringify({ problems }));
await browser.close();
