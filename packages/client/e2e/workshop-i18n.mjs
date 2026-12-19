// The redesigned Workshop in the test languages (specs/020-workshop-redesign WR-7): pseudo and pseudo-rtl at a phone and a
// desktop size, every section open, the preview, the card list and the ⋯ menu: no English left on screen, no clipped
// text, nothing wider than the screen, the layout mirrored in RTL. LANG_TAG=pseudo|pseudo-rtl, VIEWPORT=390x844.
// Usage: BASE=http://localhost:3000 LANG_TAG=pseudo-rtl node e2e/workshop-i18n.mjs
import { chromium } from 'playwright';
import { scan } from './scanText.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const lang = process.env.LANG_TAG ?? 'pseudo';
const [w, h] = (process.env.VIEWPORT ?? '1280x800').split('x').map(Number);
const phone = w < 700;
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: w, height: h }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => /Transition was (skipped|aborted)/.test(e.message) || errors.push(e.message));
const step = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    errors.push(`${what}: ${String(e.message).split('\n')[0]}`);
  }
};
const audit = async (where) => {
  errors.push(...(await scan(page, `[${lang}] ${where}`)));
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 1) errors.push(`[${lang}] ${where}: the page is ${over}px wider than the screen`);
};

await page.goto(`${base}/workshop?view=2d&lang=${lang}`);
await page.locator('.workshop').waitFor({ timeout: 30000 });
await page.waitForTimeout(1500);
await step('the empty state', async () => audit('empty state'));
await step('a new card', async () => {
  if (phone) {
    await page.locator('.workshop-bar .ui-iconbtn').last().click();
    await audit('card list sheet');
    await page.locator('dialog .wr-chips button').first().click();
  } else {
    await page.locator('.wr-listhead .wr-menu button').click();
    await audit('add menu');
    await page.locator('.wr-menu-pop button').first().click();
  }
  await page.locator('.workshop-editor').waitFor({ timeout: 10000 });
  const dir = await page.evaluate(() => getComputedStyle(document.querySelector('.workshop')).direction);
  if (dir !== (lang === 'pseudo-rtl' ? 'rtl' : 'ltr')) throw new Error(`direction ${dir}`);
});
await step('every section open', async () => {
  await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
  // the traits' "more" chips
  await page.locator('.wr-chips [aria-expanded]').first().click();
  await page.waitForTimeout(1500);
  await audit('editor');
});
await step('add a step list', async () => {
  await page.locator('.block-steps .wr-menu button').first().click();
  await audit('add a step list');
  await page.keyboard.press('Escape');
});
await step('the ⋯ menu', async () => {
  await page.locator('.wr-dock .wr-menu button').click();
  await audit('more actions menu');
  await page.keyboard.press('Escape');
});
await step('the preview', async () => {
  if (phone) await page.locator('.wr-mini button').click();
  await page.locator('.wr-pvtools [role=radio]').nth(1).click();
  await page.locator('.wr-pvtools .ui-iconbtn').click();
  await page.waitForTimeout(800);
  await audit('preview');
});
await browser.close();
if (errors.length) {
  console.error(`workshop-i18n ${lang}${phone ? ' (phone)' : ''}: FAIL\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`workshop-i18n ${lang}${phone ? ' (phone)' : ''}: ok`);
