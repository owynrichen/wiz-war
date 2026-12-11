// The one-time "try 2D" suggestion (wiz-war-egf): a weak device (forced with ?deviceTier=low) is asked once, before
// its first match or tutorial, and the answer is applied and kept; a capable one (?deviceTier=high) never is and gets
// the 3D board by default. A 3D board that freezes or runs slowly offers the same dialog from a toast (wiz-war-iyf).
// Usage: BASE=http://localhost:3000 node e2e/viewHint.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const errors = [];
const fail = (m) => errors.push(m);
const TITLE = 'Try the 2D board?';

let last = null;
async function fresh() {
  // one match at a time: the server caps AI matches per address
  await last?.context().close();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  last = page;
  return page;
}
const hint = (page) => page.locator('dialog.ui-dialog[open]').filter({ hasText: TITLE });
async function startMatch(page, q) {
  await page.goto(`${base}/${q}`);
  await page.getByRole('button', { name: 'Create match' }).click();
  await page.getByRole('button', { name: 'Start match' }).click();
}
const stored = (page) => page.evaluate(() => [localStorage.getItem('wizwar.view'), localStorage.getItem('wizwar.viewHint')]);

try {
  // weak device, match first: asked before play, the board under it 2D; Switch to 2D is kept
  {
    const page = await fresh();
    await startMatch(page, '?deviceTier=low');
    await hint(page)
      .waitFor({ timeout: 15000 })
      .catch(() => fail('low tier: no 2D suggestion before the first match'));
    if (await page.locator('.board3d canvas').count()) fail('low tier: the 3D board loaded under the suggestion');
    if (!(await hint(page).getByText('Board view').count())) fail('the suggestion does not say how to switch in game');
    if (
      !(await hint(page)
        .getByText(/Settings › Graphics/)
        .count())
    )
      fail('the suggestion does not say how to switch in Settings');
    await hint(page).getByRole('button', { name: 'Switch to 2D' }).click();
    await page.locator('svg.board').waitFor({ timeout: 15000 });
    if (await hint(page).count()) fail('the suggestion stayed open after answering');
    const [view, shown] = await stored(page);
    if (view !== '2d' || shown !== 'shown') fail(`Switch to 2D saved view=${view} hint=${shown}`);
    // the tutorial afterwards: not asked again
    await page.goto(`${base}/tutorial/basic?deviceTier=low`);
    await page.locator('svg.board').waitFor({ timeout: 20000 });
    await page.waitForTimeout(1500);
    if (await hint(page).count()) fail('low tier: asked a second time (tutorial)');
    await page.reload();
    await page.locator('svg.board').waitFor({ timeout: 20000 });
    await page.waitForTimeout(1000);
    if (await hint(page).count()) fail('low tier: asked again after a reload');
  }

  // weak device, tutorial first: asked before the tutorial; Esc keeps 3D
  {
    const page = await fresh();
    await page.goto(`${base}/tutorial/basic?deviceTier=low`);
    await hint(page)
      .waitFor({ timeout: 20000 })
      .catch(() => fail('low tier: no 2D suggestion before the first tutorial'));
    await page.keyboard.press('Escape');
    await page
      .locator('.board3d canvas')
      .waitFor({ timeout: 30000 })
      .catch(() => fail('Esc did not keep the 3D board'));
    const [view] = await stored(page);
    if (view !== '3d') fail(`Esc saved view=${view}`);
    await startMatch(page, '?deviceTier=low');
    await page.locator('.board3d canvas').waitFor({ timeout: 30000 });
    if (await hint(page).count()) fail('low tier: asked again before the match');
  }

  // an explicit earlier choice wins
  {
    const page = await fresh();
    await startMatch(page, '?deviceTier=low&view=3d');
    await page.locator('.board3d canvas').waitFor({ timeout: 30000 });
    if (await hint(page).count()) fail('asked despite ?view=3d');
  }

  // capable device: never asked, 3D by default
  {
    const page = await fresh();
    await startMatch(page, '?deviceTier=high');
    await page
      .locator('.board3d canvas')
      .waitFor({ timeout: 30000 })
      .catch(() => fail('high tier: the board is not 3D by default'));
    if (await hint(page).count()) fail('high tier: asked to switch to 2D');
  }

  // the board struggles in 3D (wiz-war-iyf): a toast offers the dialog once, without interrupting; answering it is kept
  {
    const page = await fresh();
    await startMatch(page, '?deviceTier=high');
    await page.locator('.board3d canvas').waitFor({ timeout: 30000 });
    const offer = page.locator('.ui-toast').filter({ hasText: 'running slowly' });
    await page.evaluate(() => window.__wizwarSlow('slow_frames'));
    await offer.waitFor({ timeout: 20000 }).catch(() => fail('slow 3D board: no 2D offer'));
    if (await hint(page).count()) fail('slow 3D board: the dialog opened without being asked');
    await offer.getByRole('button', { name: 'Try 2D?' }).click();
    await hint(page)
      .waitFor({ timeout: 10000 })
      .catch(() => fail('the offer did not open the 2D suggestion'));
    if (!(await page.locator('.board3d canvas').count())) fail('the 3D board went away under the offered dialog');
    await hint(page).getByRole('button', { name: 'Switch to 2D' }).click();
    await page.locator('svg.board').waitFor({ timeout: 15000 });
    const [view, shown] = await stored(page);
    if (view !== '2d' || shown !== 'shown') fail(`offer: Switch to 2D saved view=${view} hint=${shown}`);
    // never again once shown, and not in 2D
    await page.evaluate(() => window.__wizwarSlow('frozen'));
    await page.waitForTimeout(500);
    if (await offer.count()) fail('offered again after the dialog was shown');
  }

  // dismissed: not offered again on the page, and no dialog
  {
    const page = await fresh();
    await startMatch(page, '?deviceTier=high');
    await page.locator('.board3d canvas').waitFor({ timeout: 30000 });
    const offer = page.locator('.ui-toast').filter({ hasText: 'running slowly' });
    await page.evaluate(() => window.__wizwarSlow('frozen'));
    await offer.waitFor({ timeout: 20000 }).catch(() => fail('frozen 3D board: no 2D offer'));
    await offer.getByRole('button', { name: /dismiss|close/i }).click();
    await page.evaluate(() => window.__wizwarSlow('slow_frames'));
    await page.waitForTimeout(500);
    if (await offer.count()) fail('offered again after being dismissed');
    if (await hint(page).count()) fail('dismissing the offer opened the dialog');
    const [, shown, last] = await page.evaluate(() => [0, localStorage.getItem('wizwar.viewHint'), localStorage.getItem('wizwar.viewHintOffer')]);
    if (shown || !last) fail(`dismissed offer stored hint=${shown} offer=${last}`);
  }
} catch (e) {
  fail(String(e?.message ?? e));
}

console.log(JSON.stringify({ errors }));
await browser.close();
if (errors.length) process.exit(1);
