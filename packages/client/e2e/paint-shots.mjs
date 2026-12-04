// Painterly rendering exploration shots (wiz-war-8ew.48): every ?paint mode in Top, Angled and Follow, a close-up of
// your wizard, an effect (an instant replay of a key moment) in every mode, and frame strips of the effect in two
// modes, plus a contact sheet. Runs headed on the real GPU unless SOFT=1.
// Usage: BASE=http://localhost:3160 OUT=/Volumes/Shared_Drive/wiz-war-art/review/paint STRIP=hybrid,kuwahara node e2e/paint-shots.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { pressCamera } from './cameraPanel.mjs';

const base = process.env.BASE ?? 'http://localhost:3160';
const out = process.env.OUT ?? './paint-shots';
const MODES = ['off', 'kuwahara', 'paper', 'toon', 'watercolour', 'hybrid'];
const STRIP = (process.env.STRIP ?? 'hybrid,kuwahara').split(',');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch(
  process.env.SOFT
    ? { args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] }
    : { headless: false, args: ['--ignore-gpu-blocklist', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'] },
);
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.goto(`${base}/?view=3d&debug3d&quality=high`);
await page.getByLabel('Players').selectOption('4');
await page.getByLabel('Fill empty seats with').selectOption('competitive');
await page.getByRole('button', { name: 'Create match' }).dispatchEvent('click');
await page.getByRole('button', { name: 'Start match' }).dispatchEvent('click');
await page.waitForFunction(() => window.__wizwar3d?.cam && window.__wizwarPaint, null, { timeout: 90000 });
await page
  .locator('.board3d-setup')
  .waitFor({ state: 'detached', timeout: 60000 })
  .catch(() => {});
await page.waitForTimeout(10000);
const canvas = page.locator('.board3d canvas');
const setMode = (m) => page.evaluate((m) => window.__wizwarPaint.set(m), m);
const shot = async (name) => {
  await canvas.screenshot({ path: `${out}/${name}.png` });
  console.log(name);
};
const rows = [];
for (const v of ['Top', 'Angled', 'Follow']) {
  await pressCamera(page, v);
  await page.waitForTimeout(3500);
  for (const m of MODES) {
    await setMode(m);
    await page.waitForTimeout(400);
    await shot(`${v.toLowerCase()}-${m}`);
  }
  rows.push(v.toLowerCase());
}
// close-up of your wizard: Follow, zoomed in
await pressCamera(page, 'Follow');
await page.waitForTimeout(2000);
await page.evaluate(() => {
  const { camera, controls } = window.__wizwar3d;
  camera.position.lerp(controls.target, 0.6);
  controls.update();
});
await page.waitForTimeout(800);
for (const m of MODES) {
  await setMode(m);
  await page.waitForTimeout(400);
  await shot(`wizard-${m}`);
}
rows.push('wizard');
// let the AIs play so there is a key moment to replay
const play = async () => {
  const pass = page.locator('.prompt').getByRole('button', { name: /^Pass/ });
  if (await pass.isVisible().catch(() => false)) await pass.click({ timeout: 3000 }).catch(() => {});
  else if (
    await page
      .getByRole('button', { name: 'End Move & Cast' })
      .isVisible()
      .catch(() => false)
  )
    await page
      .getByRole('button', { name: 'End Move & Cast' })
      .click({ timeout: 3000 })
      .catch(() => {});
  else if (
    await page
      .getByRole('button', { name: /^End turn/ })
      .isVisible()
      .catch(() => false)
  )
    await page
      .getByRole('button', { name: /^End turn/ })
      .click({ timeout: 3000 })
      .catch(() => {});
  else {
    const draw = page.locator('.discard-draw button.primary');
    if (await draw.isVisible().catch(() => false))
      await draw
        .first()
        .click({ timeout: 3000 })
        .catch(() => {});
  }
  await page.waitForTimeout(300);
};
await setMode('off');
const until = Date.now() + Number(process.env.PLAY ?? 60000);
while (Date.now() < until) await play();
const replay = async () => {
  await page
    .locator('body')
    .click({ position: { x: 5, y: 5 } })
    .catch(() => {});
  await page.keyboard.press('p');
  await page.waitForTimeout(Number(process.env.FX_AT ?? 1400));
};
// an effect in every mode: one replay, switching modes between frames (slow motion keeps them close)
await replay();
for (const m of MODES) {
  await setMode(m);
  await page.waitForTimeout(150);
  await shot(`effect-${m}`);
}
rows.push('effect');
// frame strips for the two leading modes
for (const m of STRIP) {
  await setMode(m);
  await replay();
  const frames = [];
  for (let i = 0; i < 12; i++) {
    const f = `${out}/clip-${m}-${String(i).padStart(2, '0')}.png`;
    await canvas.screenshot({ path: f });
    frames.push(f);
    await page.waitForTimeout(180);
  }
  execFileSync('magick', ['-delay', '15', '-loop', '0', ...frames, '-resize', '50%', `${out}/clip-${m}.gif`]);
  execFileSync('magick', [...frames.filter((_, i) => i % 2 === 0), '-resize', '25%', '+append', `${out}/strip-${m}.png`]);
  console.log(`clip-${m}.gif`);
}
await ctx.close();
// contact sheet: a row per view, a column per mode
const sheet = await browser.newPage({ viewport: { width: 2000, height: 1200 } });
const cell = (f) => `<td><img src="${f}.png"></td>`;
writeFileSync(
  `${out}/contact-sheet.html`,
  `<style>body{background:#1b140e;color:#f3e6c8;font:14px Georgia}img{width:320px}td,th{padding:3px}</style><table><tr><th></th>${MODES.map((m) => `<th>${m}</th>`).join('')}</tr>${rows
    .map((r) => `<tr><th>${r}</th>${MODES.map((m) => cell(`${r}-${m}`)).join('')}</tr>`)
    .join('')}</table>`,
);
await sheet.goto(`file://${out}/contact-sheet.html`);
await sheet.waitForTimeout(1500);
await sheet.screenshot({ path: `${out}/contact-sheet.png`, fullPage: true });
writeFileSync(`${out}/index.txt`, `rows: ${rows.join(', ')}\nmodes: ${MODES.join(', ')}\nclips: ${STRIP.join(', ')}\n`);
console.log('contact-sheet.png');
await browser.close();
