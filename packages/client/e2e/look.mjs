// Wizard appearance (spec 002): choose a look in the lobby, start a match with a second player, and check
// that both players' clients (and chest styles, wiz-war-8ew.5.2) receive both looks in the game state and that the 3D view renders without errors.
// Usage: BASE=http://localhost:3000 node e2e/look.mjs
import { viewTracker } from './stateViews.mjs';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const errors = [];

async function player(name) {
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const page = await context.newPage();
  const states = [];
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('websocket', (ws) => {
    const viewOf = viewTracker();
    ws.on('framereceived', (f) => {
      try {
        const msg = JSON.parse(f.payload);
        const view = viewOf(msg);
        if (view) states.push(view);
      } catch {}
    });
  });
  await page.goto(`${base}/?view=2d`);
  // the main menu's sections: My wizard (name, appearance), Play (create), Join a game
  await page.getByRole('button', { name: 'My wizard' }).click();
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  return { page, states };
}

async function choose(page, look) {
  await page.getByRole('button', { name: 'Appearance' }).click();
  for (const [slot, value] of Object.entries(look)) await page.getByRole('group', { name: slot, exact: true }).getByRole('button', { name: value, exact: true }).click();
  await page.waitForFunction((l) => document.querySelector('.look-picker [aria-live]')?.textContent?.includes(l), `${look.Body}, ${look.Hat} hat`);
  await page.getByRole('button', { name: 'Done' }).click();
}

try {
  const ann = await player('Ann');
  const bo = await player('Bo');
  await choose(ann.page, { Body: 'female', Hat: 'mushroom', Robe: 'cloak', 'Held item': 'lantern', 'Treasure chest': 'hoard' });
  await choose(bo.page, { Body: 'male', Hat: 'floppy', Robe: 'belted', 'Held item': 'book', 'Treasure chest': 'gilded' });
  // the choice survives a reload
  await ann.page.reload();
  await ann.page.getByRole('button', { name: 'My wizard' }).click();
  await ann.page.getByRole('button', { name: 'Appearance' }).click();
  const kept = await ann.page.locator('.look-picker [aria-live]').innerText();
  if (!kept.includes('female, mushroom hat, cloak robe, lantern; hoard treasure chest')) errors.push(`look not kept after reload: ${kept}`);
  await ann.page.getByRole('button', { name: 'Done' }).click();

  await ann.page.getByRole('button', { name: 'Play', exact: true }).click();
  await ann.page.getByRole('button', { name: 'Create match' }).click();
  await ann.page.getByText('Start match').waitFor();
  await bo.page.getByRole('button', { name: /^Join a game/ }).click();
  await bo.page.locator('.matchlist').getByRole('button', { name: /^Join/ }).first().click();
  await bo.page
    .getByText('Waiting')
    .first()
    .waitFor()
    .catch(() => {});
  // US4: Bo changes look in the waiting room (Randomise, then a fixed choice); Ann sees it within 2 s
  await bo.page.getByRole('button', { name: 'Change look' }).click();
  await bo.page.getByRole('button', { name: 'Randomise' }).click();
  await bo.page.getByRole('group', { name: 'Hat', exact: true }).getByRole('button', { name: 'pointed', exact: true }).click();
  await ann.page
    .locator('.seats')
    .getByText('pointed hat')
    .waitFor({ timeout: 2000 })
    .catch(() => errors.push("Ann didn't see Bo's new hat within 2 s"));
  await bo.page.getByRole('group', { name: 'Hat', exact: true }).getByRole('button', { name: 'floppy', exact: true }).click();
  for (const [slot, v] of [
    ['Body', 'male'],
    ['Robe', 'belted'],
    ['Held item', 'book'],
    ['Treasure chest', 'gilded'],
  ])
    await bo.page.getByRole('group', { name: slot, exact: true }).getByRole('button', { name: v, exact: true }).click();
  await ann.page
    .locator('.seats')
    .getByText('male, floppy hat, belted robe, book')
    .waitFor({ timeout: 2000 })
    .catch(() => errors.push("Ann didn't see Bo's final look"));
  await ann.page.getByRole('button', { name: 'Start match' }).click();
  await ann.page.locator('svg.board').waitFor();
  await bo.page.locator('svg.board').waitFor();
  await ann.page.waitForTimeout(1000);

  for (const [who, p] of [
    ['Ann', ann],
    ['Bo', bo],
  ]) {
    const view = p.states.at(-1);
    const byName = Object.fromEntries((view?.players ?? []).map((x) => [x.name, x.look]));
    if (byName.Ann?.hat !== 'mushroom' || byName.Ann?.prop !== 'lantern') errors.push(`${who} sees Ann as ${JSON.stringify(byName.Ann)}`);
    if (byName.Bo?.hat !== 'floppy' || byName.Bo?.prop !== 'book') errors.push(`${who} sees Bo as ${JSON.stringify(byName.Bo)}`);
    // wiz-war-8ew.5.2: the chest styles are fixed into the match
    if (byName.Ann?.chest !== 'hoard' || byName.Bo?.chest !== 'gilded') errors.push(`${who} sees chests ${byName.Ann?.chest}, ${byName.Bo?.chest}`);
    // and each player's treasure is drawn in their style on the 2D board
    for (const c of ['chest-hoard', 'chest-gilded']) if (!(await p.page.locator(`svg.board [data-treasure][data-chest="${c}"]`).count())) errors.push(`${who}: no ${c} treasure on the 2D board`);
    if ((view?.players ?? []).some((x) => !x.look)) errors.push(`${who}: a seat has no look`);
  }

  // the board view is in the game's Menu panel. DOM clicks: a decision prompt (the game's modal .overlay, e.g. a
  // choice dealt at the start) can be open over the panel, as in pseudo.mjs (CI run 47258498507)
  await ann.page.locator('.ui-floating[data-panel=menu] .ui-edgetab').evaluate((e) => e.click());
  await ann.page.getByRole('button', { name: '3D', exact: true }).evaluate((e) => e.click());
  await ann.page.locator('canvas').first().waitFor({ timeout: 20000 });
  await ann.page.waitForTimeout(3000);
} catch (e) {
  errors.push(e.message);
}
console.log(JSON.stringify({ errors }));
await browser.close();
process.exit(errors.length ? 1 : 0);
