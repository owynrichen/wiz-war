// Airplane mode (specs/017-offline-play, docs/architecture/offline.md): the service worker caches the app shell, the
// core pack is downloaded from Settings → Offline play, then with the network off the page opens, a match against
// the AI starts in the in-browser host, survives a reload mid-game (the autosave), and the downloaded art shows.
// Runs in Chromium and WebKit (BROWSER=webkit). Usage: BASE=http://localhost:3000 node e2e/offline.mjs
import { contextOptions, launch, WEBKIT } from './browser.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const [vw, vh] = (process.env.VIEWPORT ?? '1280x800').split('x').map(Number);
const browser = await launch();
const context = await browser.newContext(contextOptions({ viewport: { width: vw, height: vh } }));
const page = await context.newPage();
const errors = [];
let offline = false;
// with the network off, art and sound not downloaded fail to load (WebKit reports some as page errors)
page.on('pageerror', (e) => !(offline && expected.test(e.message)) && !telemetry.test(e.message) && errors.push(e.message));
// with the network off, failed requests to the server (version checks, telemetry, the socket) are expected
const expected =
  /Failed to load resource|ERR_INTERNET_DISCONNECTED|WebSocket|NetworkError|Load failed|network connection was lost|internal error|served by service worker is an error|Cannot load|due to access control checks/i;
// the telemetry relay's own hiccups (WebKit's keepalive quota, a cancelled beacon) aren't what this test checks
// Linux WebKit (Playwright's build in CI) can't decode the models' WebP textures from blob URLs, so the top-down piece
// renders on the 2D board log this from GLTFLoader (wiz-war-k6uj, bug wiz-war-y4np). macOS WebKit 27 (Safari's engine) and
// Chromium load them fine in this test; every other error stays fatal.
const linuxWebkitTexture = WEBKIT && process.platform === 'linux' ? /^THREE\.GLTFLoader: Couldn't load texture blob:/ : /(?!)/;
const telemetry = /api\/telemetry\/|keepalive requests/i;
page.on('console', (m) => m.type() === 'error' && !linuxWebkitTexture.test(m.text()) && !(offline && expected.test(m.text())) && !telemetry.test(m.text()) && errors.push(m.text()));
const result = { shell: false, pack: false, chunks: false, game3d: false, offlineReload: false, game: false, resumed: false, art: false };
const dialog = page.locator('dialog.ui-dialog[open]');

try {
  // ?sw: automation gets the service worker only when it asks (offline/pwa.ts)
  await page.goto(`${base}/?view=2d&sw`);
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 30000 });
  // the worker installs (precaching the shell), then controls the page from the next load
  await page.waitForFunction(() => navigator.serviceWorker?.ready.then(() => true), null, { timeout: 60000 });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 30000 });
  result.shell = true;

  // Settings → Offline play: the core pack only
  await page.locator('.settings-link').first().click();
  await dialog.getByRole('tab', { name: 'Offline play', exact: true }).click();
  const boxes = dialog.locator('.offline-pack-list input[type=checkbox]');
  await boxes.first().waitFor({ timeout: 30000 });
  for (let i = 1; i < (await boxes.count()); i++) await boxes.nth(i).uncheck();
  await dialog.getByRole('button', { name: /^Download 1 pack/ }).click();
  await dialog.getByText('Downloaded. You can play offline now.').waitFor({ timeout: 180000 });
  result.pack = true;
  // the core pack also stored the lazy chunks the precache leaves out (3D board, Library, Workshop; wiz-war-vu2z)
  const cached = await page.evaluate(async () => (await (await caches.open('wizwar-chunks')).keys()).map((r) => new URL(r.url).pathname));
  result.chunks = ['Board3D', 'Library', 'Workshop', 'three.module'].every((n) => cached.some((u) => u.startsWith(`/static/${n}-`)));
  if (!result.chunks) errors.push(`lazy chunks not stored by the download (${cached.length} cached)`);
  await page.keyboard.press('Escape');

  // airplane mode: the page reloads from the cache, and offline play runs in the browser
  // the flag first: a request already in flight fails the moment the network goes (seen in CI)
  offline = true;
  await context.setOffline(true);
  await page.goto(`${base}/?view=2d&offline`);
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 30000 });
  result.offlineReload = true;
  await page.getByLabel('Players').selectOption('2');
  // GH #315: no AI fill chosen, so the open seat is the AI's offline; and a blank reconnect window is the default
  await page.getByLabel('Fill empty seats with').selectOption('none');
  await page.getByRole('button', { name: 'Create match' }).click();
  // expansions on, with the network cut: their school code must load in the in-browser host (wiz-war-a06e, GH #324)
  for (const n of [/^Classic Grimoire/, /Bestial Forces/]) {
    const box = page.getByRole('checkbox', { name: n });
    await box.waitFor({ timeout: 20000 });
    await box.click();
    await page.waitForFunction((el) => el.checked, await box.elementHandle(), { timeout: 10000 });
  }
  await page.getByRole('button', { name: 'Start match' }).waitFor({ timeout: 20000 });
  if ((await page.getByRole('option', { name: 'Open for a human' }).count()) > 0) errors.push('offline waiting room offers an open seat for a human');
  await page.getByLabel(/Reconnect window/).fill('');
  await page.getByRole('button', { name: 'Start match' }).click({ timeout: 20000 });
  // the board appears: the first state came from the in-browser host, and the game's chunks from the cache
  await page.locator('svg.board').waitFor({ timeout: 60000 });
  result.game = true;
  if (await page.getByText(/expansion code not loaded|Something went wrong/).count()) errors.push('the host refused the expansion match');

  // the app is closed mid-game and opened again: the autosave brings the match back
  await page.waitForTimeout(3000);
  await page.reload();
  await page.locator('svg.board').waitFor({ timeout: 60000 });
  result.resumed = true;

  // the 3D board from the cached chunks and the downloaded models, network still cut. Chromium only: WebKit's
  // GLTFLoader can't decode the models' textures in automation even online (wiz-war-k6uj), so there it stops at the
  // stored-chunks check above.
  if (!WEBKIT) {
    await page.goto(`${base}/?view=3d&offline`);
    result.game3d = await page
      .locator('canvas')
      .first()
      .waitFor({ timeout: 90000 })
      .then(
        () => true,
        () => false,
      );
    if (!result.game3d) errors.push('the 3D board did not open offline');
  }
  await page.goto(`${base}/?view=2d&offline`);
  await page.locator('svg.board').waitFor({ timeout: 60000 });

  // a card illustration or board picture from the downloaded pack loads with the network off
  result.art = await page
    .waitForFunction(
      () => [...document.querySelectorAll('img, image')].some((i) => /\/assets\//.test(i.getAttribute('src') ?? i.getAttribute('href') ?? '') && (i.naturalWidth ?? i.getBBox?.().width ?? 0) > 0),
      null,
      { timeout: 20000 },
    )
    .then(
      () => true,
      () => false,
    );
  if (!result.art) errors.push('no downloaded art showed offline');
} catch (e) {
  errors.push(String(e.message).split('\n')[0]);
}
console.log(JSON.stringify({ ...result, errors }));
await browser.close();
process.exit(errors.length || !result.resumed ? 1 : 0);
