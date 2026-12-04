// The painterly looks in the Library (wiz-war-8ew.48): a wizard, an artifact and an effect in every Look, picked with
// the preview's Look chooser, plus each look's GPU cost in the preview, and a contact sheet. Headed (real GPU) unless SOFT=1.
// Usage: BASE=http://localhost:3160 OUT=/Volumes/Shared_Drive/wiz-war-art/review/paint node e2e/library-paint-shots.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3160';
const out = process.env.OUT ?? './paint-shots';
const LOOKS = ['Off', 'Kuwahara', 'Paper', 'Toon', 'Watercolour', 'Hybrid'];
const SUBJECTS = { wizard: 'wizards/wizard', artifact: 'table/artifact-orrery', effect: 'effects/fireball' };
mkdirSync(out, { recursive: true });
const browser = await chromium.launch(
  process.env.SOFT
    ? { args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] }
    : { headless: false, args: ['--ignore-gpu-blocklist', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'] },
);
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const costs = [];
for (const [name, path] of Object.entries(SUBJECTS)) {
  await page.goto(`${base}/library/${path}`);
  const stage = page.locator('.library-stage').first();
  await stage.locator('canvas').waitFor({ timeout: 30000 });
  await page.waitForTimeout(4000);
  for (const look of LOOKS) {
    await page.getByRole('group', { name: 'Look (same as Settings › Graphics › Look)' }).getByRole('button', { name: look, exact: true }).click();
    if (name === 'effect')
      await page
        .getByRole('button', { name: 'Play effect' })
        .click()
        .catch(() => {});
    await page.waitForTimeout(name === 'effect' ? 700 : 1500);
    await stage.screenshot({ path: `${out}/library-${name}-${look.toLowerCase()}.png` });
    if (name === 'wizard') {
      await page.evaluate(() => window.__wizwarPaint?.gpu());
      await page.waitForTimeout(2000);
      costs.push({ look, ...(await page.evaluate(() => window.__wizwarPaint?.gpu() ?? null)), canvas: await stage.locator('canvas').evaluate((c) => `${c.width}x${c.height}`) });
    }
    console.log(name, look);
  }
}
console.log(JSON.stringify(costs));
writeFileSync(`${out}/library-costs.json`, JSON.stringify(costs, null, 2));
writeFileSync(
  `${out}/library-contact-sheet.html`,
  `<style>body{background:#1b140e;color:#f3e6c8;font:14px Georgia}img{width:300px}td,th{padding:3px}</style><table><tr><th></th>${LOOKS.map((m) => `<th>${m}</th>`).join('')}</tr>${Object.keys(
    SUBJECTS,
  )
    .map((r) => `<tr><th>${r}</th>${LOOKS.map((m) => `<td><img src="library-${r}-${m.toLowerCase()}.png"></td>`).join('')}</tr>`)
    .join('')}</table>`,
);
await page.goto(`file://${out}/library-contact-sheet.html`);
await page.waitForTimeout(1000);
await page.screenshot({ path: `${out}/library-contact-sheet.png`, fullPage: true });
await browser.close();
