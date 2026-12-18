// Settings that visibly take effect (wiz-war-3e3.14.2-.4): every tab opens; text size and high contrast change the
// computed styles; the 3D board can be turned off; a key rebound in Settings → Controls works in game (and the old
// key doesn't); a conflict is flagged; Reset guest forgets the sign-in after its confirmation.
// Usage: BASE=http://localhost:3000 node e2e/settings.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
let page = await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const fail = (m) => errors.push(m);
let dialog = page.locator('dialog.ui-dialog[open]');
const tab = (name) => dialog.getByRole('tab', { name, exact: true }).click();
const html = (fn) => page.evaluate(fn);

try {
  await page.goto(base);
  await page.locator('.settings-link').click();
  await dialog.waitFor();
  const tabs = dialog.getByRole('tab');
  if ((await tabs.count()) !== 8) fail(`settings has ${await tabs.count()} tabs, not 8`);
  for (let i = 0; i < 8; i++) {
    await tabs.nth(i).click();
    if (!(await dialog.locator('.ui-tabpanel:visible').count())) fail(`settings tab ${i} shows no panel`);
  }

  // Accessibility: text size scales the root font, high contrast swaps the ink token
  await tab('Accessibility');
  await dialog.getByLabel('Text size').selectOption('150');
  const size = await html(() => getComputedStyle(document.documentElement).fontSize);
  if (size !== '24px') fail(`text size Largest: root font is ${size}, not 24px`);
  await dialog.getByLabel('High contrast').check();
  const ink = await html(() => getComputedStyle(document.documentElement).getPropertyValue('--ui-ink').trim());
  // the CSS minifier may shorten #000000 to #000 (Lightning CSS since Vite 8)
  if (!/^#000(000)?$/.test(ink)) fail(`high contrast: --ui-ink is ${ink}`);
  await dialog.getByLabel('Text size').selectOption('100');
  // team patterns (wiz-war-ce5): on, the board and the portraits show them (checked in game below)
  await dialog.getByLabel('Team patterns').selectOption('on');

  // Gameplay: the fastest animation speed (checked on the 2D board below)
  await tab('Gameplay');
  await dialog.getByLabel('Animation speed').selectOption('faster');

  // Graphics: the 3D board off disables the 3D view
  await tab('Graphics');
  await dialog.getByLabel('3D board').uncheck();

  // Audio: every test button plays without an error
  await tab('Audio');
  for (const b of await dialog.getByRole('button', { name: /^Test / }).all()) await b.click();

  // Controls: a conflict is flagged and reset; Zoom in moves to K
  await tab('Controls');
  const row = (action) => dialog.locator(`tr[data-action=${action}]`);
  await row('settings').locator('.settings-keycap').first().click();
  await page.keyboard.press('q');
  if (
    !(await row('settings')
      .getByText(/Also used by/)
      .isVisible())
  )
    fail('binding O to Q did not flag the conflict with rotate');
  await dialog.getByRole('button', { name: 'Reset keys' }).click();
  if (await dialog.getByText(/Also used by/).count()) fail('Reset keys left a conflict');
  await page.keyboard.press('o').catch(() => {});
  if (!(await dialog.isVisible())) await page.locator('.settings-link').click();
  await tab('Controls');
  await row('zoomIn').locator('.settings-keycap').first().click();
  await page.keyboard.press('Enter');
  if (
    !(await dialog
      .getByRole('alert')
      .getByText(/can't be changed/)
      .isVisible())
  )
    fail('Enter was not refused');
  await page.keyboard.press('k');
  if ((await row('zoomIn').locator('.settings-keycap').first().textContent()) !== 'K') fail('Zoom in was not rebound to K');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  // in game: the 3D view is off, and K zooms the 2D board while R no longer does
  await page.getByRole('button', { name: 'Create match' }).click();
  await page.getByRole('button', { name: 'Start match' }).click();
  await page.locator('svg.board').waitFor();
  // team patterns: a patterned ring on each wizard, the pattern fills defined, and patterned portraits
  if (!(await page.locator('svg.board .team-pattern').count())) fail('team patterns on: no patterned rings on the 2D board');
  if (!(await page.locator('svg.board pattern[id^=team-pattern-]').count())) fail('team patterns on: no pattern fills defined');
  if (!(await page.locator('.ui-portrait-face[data-pattern]').count())) fail('team patterns on: portraits not patterned');
  // the animation speed reaches the 2D board's CSS animations (boardMotion.ts): a test animation inside it runs at 2x
  const rate = await page.evaluate(async () => {
    const svg = document.querySelector('svg.board');
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', 'fx2d');
    g.innerHTML = '<path class="fx2d-flow" d="M0 0L10 10"/>';
    svg.appendChild(g);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const a = g.getAnimations({ subtree: true })[0];
    const r = a?.playbackRate ?? -1;
    g.remove();
    return r;
  });
  if (rate !== 2) fail(`2D board animation at Faster speed has playbackRate ${rate}, not 2`);
  await page.locator('.ui-floating[data-panel=menu] .ui-edgetab').evaluate((e) => e.click());
  if (!(await page.getByRole('button', { name: '3D', exact: true }).isDisabled())) fail('3D view still available with the 3D board off');
  await page.locator('.ui-floating[data-panel=menu] .ui-edgetab').evaluate((e) => e.click());
  const cam = () => page.locator('[data-cam]').first().getAttribute('data-cam');
  await page
    .locator('body')
    .click({ position: { x: 5, y: 5 } })
    .catch(() => {});
  const before = await cam();
  await page.keyboard.press('r');
  await page.waitForTimeout(600);
  if ((await cam()) !== before) fail('R still zooms after rebinding Zoom in to K');
  await page.keyboard.press('k');
  await page.waitForTimeout(800);
  const after = await cam();
  if (Number(after.split(',')[2]) >= Number(before.split(',')[2])) fail(`K did not zoom in (${before} → ${after})`);

  // Privacy (a new guest on the main menu): Reset guest asks first, then forgets the token
  page = await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  dialog = page.locator('dialog.ui-dialog[open]');
  await page.goto(base);
  await page.waitForFunction(() => !!localStorage.getItem('wizwar.token'));
  await page.locator('.settings-link').click();
  await tab('Privacy');
  await dialog.getByRole('button', { name: 'Reset my guest name and sign-in' }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  if (!(await html(() => !!localStorage.getItem('wizwar.token')))) fail('Cancel still reset the guest');
  await dialog.getByRole('button', { name: 'Reset my guest name and sign-in' }).click();
  const token = await html(() => localStorage.getItem('wizwar.token'));
  await Promise.all([page.waitForEvent('load'), dialog.getByRole('button', { name: 'Confirm' }).click()]);
  await page
    .waitForFunction((old) => !!localStorage.getItem('wizwar.token') && localStorage.getItem('wizwar.token') !== old, token, { timeout: 15000 })
    .catch(() => fail('Reset guest did not give a new guest token'));
} catch (e) {
  fail(String(e?.stack ?? e));
}
await browser.close();
if (errors.length) {
  console.error(`settings e2e: ${errors.length} problem(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('settings e2e: ok');
