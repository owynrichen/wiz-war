import { chromium } from 'playwright';
const base = process.env.BASE ?? 'http://localhost:3123';
const out = process.env.OUT ?? '.';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${base}/?view=2d`);
await page.getByRole('button', { name: 'Create match' }).click();
await page.getByRole('button', { name: 'Start match' }).click();
await page.locator('svg.board').waitFor();
// wait until it's our turn
await page.getByRole('button', { name: 'End Move & Cast' }).waitFor({ timeout: 60000 });
const usable = page.locator('.hand .card.usable');
const n = await usable.count();
console.log('usable cards', n);
for (let i = 0; i < n; i++) {
  await usable.nth(i).click();
  await page.waitForTimeout(300);
  const name = await page
    .locator('.card-inspect-title')
    .first()
    .textContent()
    .catch(() => null);
  const hl = await page.locator('.sq.hl, .edge-hl, .ring').count();
  const opts = await page.locator('.card-inspect .card-action').count();
  console.log('card', i, name, 'highlights', hl, 'options', opts);
  await page.screenshot({ path: `${out}/cast-${i}.png` });
  await page.keyboard.press('Escape');
}
console.log('errors', JSON.stringify(errors));
await browser.close();
