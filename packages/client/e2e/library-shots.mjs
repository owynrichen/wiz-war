// UI rollout screenshots for the Library and the rules reference (phase 4): each Library section with an item open,
// and a few rules sections, in each test language and form factor; flags horizontal scroll.
// Usage: BASE=http://localhost:3000 OUT=dir [LANGS=en,pseudo,pseudo-rtl] [SIZES=1440x900,390x844] node e2e/library-shots.mjs
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT ?? 'library-shots';
const langs = (process.env.LANGS ?? 'en,pseudo,pseudo-rtl').split(',');
const sizes = (process.env.SIZES ?? '1440x900,390x844').split(',');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const problems = [];
for (const size of sizes) {
  const [w, h] = size.split('x').map(Number);
  for (const lang of langs) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const shot = async (name) => {
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) problems.push(`${size} ${lang} ${name}: horizontal scroll`);
      await page.screenshot({ path: `${out}/${name}-${size}-${lang}.png` });
    };
    await page.goto(`${base}/library/cards?lang=${lang}`);
    await page.locator('.library-nav').waitFor();
    const sections = page.locator('.library-nav ul button');
    for (let i = 0; i < (await sections.count()); i++) {
      await sections.nth(i).click();
      await page.waitForTimeout(400);
      const item = page.locator('.library-item').first();
      if (await item.count()) await item.click();
      await page.waitForTimeout(1500);
      await shot(`library-${i}`);
    }
    await page.goto(`${base}/rules/overview?lang=${lang}`);
    await page.locator('.rules-body').waitFor();
    await page.waitForTimeout(400);
    await shot('rules-overview');
    const links = page.locator('.library-nav ul a');
    await links.nth(Math.min(3, (await links.count()) - 1)).click();
    await page.waitForTimeout(400);
    await shot('rules-section');
    await page.close();
  }
}
console.log(JSON.stringify({ problems }));
await browser.close();
