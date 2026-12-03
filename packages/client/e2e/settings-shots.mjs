// UI rollout screenshots for the settings menu: every tab in each test language and form factor, and a check that
// the tab row (tabs and scroll arrows) stays inside the dialog's frame.
// Usage: BASE=http://localhost:3000 OUT=dir [LANGS=en,pseudo,pseudo-rtl] [SIZES=1440x900,390x844] node e2e/settings-shots.mjs
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { tabRowInside } from './tabRow.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT ?? 'settings-shots';
const langs = (process.env.LANGS ?? 'en,pseudo,pseudo-rtl').split(',');
const sizes = (process.env.SIZES ?? '1440x900,390x844').split(',');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const problems = [];
for (const size of sizes) {
  const [w, h] = size.split('x').map(Number);
  for (const lang of langs) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.goto(`${base}/?lang=${lang}`);
    await page.locator('.settings-link').first().click();
    const dialog = page.locator('dialog.ui-dialog[open]');
    await dialog.waitFor();
    const tabs = dialog.getByRole('tab');
    for (let i = 0; i < (await tabs.count()); i++) {
      await tabs.nth(i).click();
      await page.waitForTimeout(300);
      problems.push(...(await tabRowInside(dialog)).map((p) => `${size} ${lang} tab ${i}: ${p}`));
      await page.screenshot({ path: `${out}/settings-${i}-${size}-${lang}.png` });
    }
    await page.close();
  }
}
console.log(JSON.stringify({ problems }));
await browser.close();
process.exit(problems.length ? 1 : 0);
