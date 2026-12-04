// UI rollout screenshots for the end of a match and the replay viewer (phase 5), in each test language and form
// factor. The server must run with E2E_SCENARIO=e2e/endgame-scenario.json (an enemy treasure starts in your home
// base and the match is to 1 point, so it is won at once); REPLAY=<file> (tools/make-replay.ts) is opened in the replay viewer from the main menu (a match won at its start
// has no replay; play.mjs covers Watch replay after a real match).
// Usage: BASE=http://localhost:3000 OUT=dir REPLAY=replay.json [LANGS=en,pseudo,pseudo-rtl] [SIZES=1440x900,390x844] node e2e/end-shots.mjs
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT ?? 'end-shots';
const replay = process.env.REPLAY;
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
    const shot = async (name) => {
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) problems.push(`${size} ${lang} ${name}: horizontal scroll`);
      await page.screenshot({ path: `${out}/${name}-${size}-${lang}.png` });
    };
    try {
      await page.goto(`${base}/?lang=${lang}&view=2d`);
      const create = page.locator('form', { has: page.locator('option[value="competitive"]') }).first();
      await create.locator('button[type=submit]').click();
      await page.locator('.seats').waitFor();
      await page
        .locator('button.primary')
        .last()
        .evaluate((e) => e.click());
      // an enemy treasure already lies in your home base and the match is to 1 point: the match is won at once
      await page.locator('.endgame').waitFor({ timeout: 30000 });
      await page.waitForTimeout(600);
      await shot('endgame');
    } catch (e) {
      problems.push(`${size} ${lang}: ${e.message.split('\n')[0]}`);
      await page.screenshot({ path: `${out}/fail-${size}-${lang}.png` }).catch(() => {});
    }
    await ctx.close();
    if (replay) {
      const ctx2 = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, isMobile: w < 900 });
      const page = await ctx2.newPage();
      const shot = async (name) => page.screenshot({ path: `${out}/${name}-${size}-${lang}.png` });
      await page.goto(`${base}/?lang=${lang}&view=2d`);
      await page
        .locator('.menu-buttons .ui-btn')
        .nth(3)
        .evaluate((e) => e.click());
      await page.locator('input[type=file]').setInputFiles(replay);
      await page.locator('.replay-controls').waitFor({ timeout: 30000 });
      await page.locator('input[type=range]').fill('120');
      await page.waitForTimeout(2500);
      await shot('replay-file');
      await ctx2.close();
    }
  }
}
console.log(JSON.stringify({ problems }));
await browser.close();
