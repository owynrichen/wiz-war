// Library: browse sections, search, open a card, play a wizard animation and a spell effect, open a board
// sector and layout, and follow a deep link. Usage: BASE=http://localhost:3000 node e2e/library.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    errors.push(`${what}: ${String(e.message).split('\n')[0]}`);
  }
};

await page.goto(base);
await page.getByRole('button', { name: 'Library' }).click();
await check('cards list', () => page.locator('.library-item').first().waitFor({ timeout: 15000 }));
await check('search', async () => {
  await page.getByLabel('Search').fill('fireball');
  await page.locator('.library-item', { hasText: 'Fireball' }).first().click();
  await page.locator('.library-detail h2', { hasText: 'Fireball' }).waitFor({ timeout: 15000 });
  await page.locator('.library-detail img.library-art').waitFor({ timeout: 15000 });
  if (!(await page.locator('.art-table').isVisible())) throw new Error('no art status');
  if (!new URL(page.url()).pathname.startsWith('/library/cards/')) throw new Error(`url ${page.url()}`);
});
await check('related effect link', async () => {
  await page.locator('.library-detail a', { hasText: 'Spell effect' }).click();
  await page.locator('.library-stage canvas').waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Play effect' }).click();
});
await page.getByLabel('Search').fill('');
await check('wizard animation', async () => {
  await page.getByRole('button', { name: /^Wizards & forms/ }).click();
  await page.locator('.library-item').filter({ has: page.locator('span', { hasText: /^Wizard$/ }) }).click();
  await page.locator('.library-stage canvas').waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'punch', exact: true }).click();
  if ((await page.getByRole('button', { name: 'punch', exact: true }).getAttribute('aria-pressed')) !== 'true') throw new Error('clip not selected');
  await page.waitForTimeout(1000);
  const png = await page.locator('.library-stage canvas').screenshot();
  if (png.length < 4_000) throw new Error(`preview looks blank (${png.length} bytes)`);
  // ...and how the 2D board draws it: the model seen from above (wiz-war-8ew.31)
  await page.locator('.library-2d img').waitFor({ timeout: 20000 });
});
await check('board sector and layout', async () => {
  await page.getByRole('button', { name: /^Board/ }).click();
  await page.locator('.library-item', { hasText: 'side A' }).first().click();
  await page.locator('.library-detail img.library-art').waitFor({ timeout: 15000 });
  await page.locator('.library-item', { hasText: '4-player layout' }).click();
  await page.locator('.library-layout svg.board').waitFor({ timeout: 15000 });
});
await check('art filter', async () => {
  // on the Board section every 3D piece is approved; tokens drawn from a model (sealed door, created wall,
  // rubble) share its approval (wiz-war-8ew.31); the painted sector floors (approved too) are listed alongside
  await page.getByLabel('Art status').selectOption('approved');
  const approved = (await page.locator('.library-item').allInnerTexts()).join('\n');
  const want = ['Printed wall,', 'cracked', 'broken', 'Column', 'Portal', 'Door', 'Created wall', 'Rubble'];
  const pieces = await page.locator('.library-item', { has: page.locator('.library-icon') }).count();
  if (pieces !== 8 || want.some((w) => !approved.includes(w)))
    throw new Error(`approved filter should list all eight 3D board pieces; got ${JSON.stringify(approved)}`);
  await page.getByLabel('Art status').selectOption('all');
});
await check('deep link', async () => {
  await page.goto(`${base}/library/objects/treasure`);
  await page.locator('.library-detail h2', { hasText: 'Treasure' }).waitFor({ timeout: 15000 });
  await page.locator('.library-stage canvas').waitFor({ timeout: 20000 });
});
await check('tutorial guide', async () => {
  // the guide wizard (wiz-war-3e3.4.2.7): its clips and mouth shapes play on the same component the overlay uses
  await page.goto(`${base}/library/wizards/guide`);
  await page.locator('.library-detail h2', { hasText: 'Tutorial guide' }).waitFor({ timeout: 15000 });
  await page.locator('.guide-wizard canvas').waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'wave', exact: true }).click();
  await page.getByRole('button', { name: 'A (ah)', exact: true }).click();
  if ((await page.getByRole('button', { name: 'wave', exact: true }).getAttribute('aria-pressed')) !== 'true') throw new Error('clip not selected');
  await page.waitForTimeout(1500);
  const png = await page.locator('.guide-wizard canvas').screenshot(process.env.SHOT_DIR ? { path: `${process.env.SHOT_DIR}/library-guide.png` } : {});
  if (png.length < 4_000) throw new Error(`guide looks blank (${png.length} bytes)`);
});
await check('table artifact', async () => {
  // one node of the shared artifact kit model, fitted to the stage (wiz-war-8ew.43.1)
  await page.goto(`${base}/library/table/artifact-orrery`);
  await page.locator('.library-detail h2', { hasText: 'Brass orrery' }).waitFor({ timeout: 15000 });
  await page.locator('.library-stage canvas').waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  const png = await page.locator('.library-stage canvas').screenshot(process.env.SHOT_DIR ? { path: `${process.env.SHOT_DIR}/library-artifact-orrery.png` } : {});
  if (png.length < 4_000) throw new Error(`preview looks blank (${png.length} bytes)`);
});
// the audio visualisers (wiz-war-nzy.9): audio is muted under webdriver, so the spectrum falls back to the clip's own
// spectrum at the playhead; both canvases must have drawn something
const inked = (sel) =>
  page.locator(sel).first().evaluate((c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
    return n;
  });
await check('sound visualisers', async () => {
  await page.goto(`${base}/library/sounds/ui-toast`);
  await page.locator('.sound-viz[data-ready]').first().waitFor({ timeout: 20000 });
  await page.locator('.sound-viz button').first().click();
  await page.locator('.sound-viz[data-playing]').first().waitFor({ timeout: 5000 });
  await page.waitForTimeout(400);
  const wave = await inked('.sound-viz-wave');
  const spec = await inked('.sound-viz-spectrum');
  if (wave < 50 || spec < 50) throw new Error(`visualisers look blank (wave ${wave}, spectrum ${spec} pixels)`);
  if (!/seconds/.test(await page.locator('.sound-viz-text').first().innerText())) throw new Error('no text alternative');
  if (process.env.SHOT_DIR) await page.locator('.library-detail').screenshot({ path: `${process.env.SHOT_DIR}/library-sound-ui-toast.png` });
});
await check('music visualisers', async () => {
  await page.goto(`${base}/library/music/music-menu`);
  await page.locator('.sound-viz[data-ready]').first().waitFor({ timeout: 30000 });
  const slider = page.getByRole('slider').first();
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await page.locator('.sound-viz[data-playing]').first().waitFor({ timeout: 5000 });
  await page.waitForTimeout(600);
  const spec = await inked('.sound-viz-spectrum');
  if (spec < 50) throw new Error(`spectrum looks blank (${spec} pixels)`);
  if (process.env.SHOT_DIR) await page.locator('.library-detail').screenshot({ path: `${process.env.SHOT_DIR}/library-music-menu.png` });
  await page.locator('.sound-viz button', { hasText: 'Stop' }).click();
});
await check('visualisers with reduced motion', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${base}/library/music/music-menu`);
  await page.locator('.sound-viz[data-ready]').first().waitFor({ timeout: 30000 });
  await page.locator('.sound-viz button', { hasText: 'Play' }).click();
  await page.locator('.sound-viz-text', { hasText: / of / }).waitFor({ timeout: 5000 });
  if (process.env.SHOT_DIR) await page.locator('.library-detail').screenshot({ path: `${process.env.SHOT_DIR}/library-music-reduced-motion.png` });
  await page.locator('.sound-viz button', { hasText: 'Stop' }).click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
});
await check('back to lobby', async () => {
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 15000 });
});
console.log(JSON.stringify({ errors }));
await browser.close();
if (errors.length) process.exit(1);
