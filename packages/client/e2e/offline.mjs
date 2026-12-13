// Offline play (specs/017-offline-play, docs/architecture/offline.md): the service worker caches the app shell, then
// with the network off the page still opens, and a match against the in-browser host (?offline) starts and plays.
// Runs in Chromium and WebKit (BROWSER=webkit). Usage: BASE=http://localhost:3000 node e2e/offline.mjs
import { contextOptions, launch } from './browser.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const [vw, vh] = (process.env.VIEWPORT ?? '1280x800').split('x').map(Number);
const browser = await launch();
const context = await browser.newContext(contextOptions({ viewport: { width: vw, height: vh } }));
const page = await context.newPage();
const errors = [];
const offline = { value: false };
// with the network off, art and sound not yet downloaded fail to load (WebKit reports some as page errors)
page.on('pageerror', (e) => !(offline.value && /served by service worker is an error|Cannot load|Load failed/i.test(e.message)) && errors.push(e.message));
// with the network off, failed requests to the server (version checks, telemetry) are expected; anything else isn't
page.on(
  'console',
  (m) =>
    m.type() === 'error' &&
    !(
      offline.value &&
      /Failed to load resource|net::ERR_INTERNET_DISCONNECTED|WebSocket|NetworkError|Load failed|network connection was lost|served by service worker is an error|Cannot load/i.test(m.text())
    ) &&
    errors.push(m.text()),
);
const result = { shell: false, offlineReload: false, game: false };

try {
  // ?sw: automation gets the service worker only when it asks (offline/pwa.ts)
  await page.goto(`${base}/?view=2d&sw`);
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 30000 });
  // the worker installs (precaching the shell), then controls the page from the next load
  await page.waitForFunction(() => navigator.serviceWorker?.ready.then(() => true), null, { timeout: 60000 });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 30000 });
  result.shell = true;

  // airplane mode: the page reloads from the cache, and offline play runs in the browser
  await context.setOffline(true);
  offline.value = true;
  await page.goto(`${base}/?view=2d&offline`);
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 30000 });
  result.offlineReload = true;
  await page.getByRole('button', { name: 'Create match' }).click();
  await page.getByRole('button', { name: 'Start match' }).click({ timeout: 20000 });
  // the board appears: the first state came from the in-browser host, and the game's chunks from the cache
  await page.locator('svg.board').waitFor({ timeout: 60000 });
  result.game = true;
} catch (e) {
  errors.push(String(e.message).split('\n')[0]);
}
console.log(JSON.stringify({ ...result, errors }));
await browser.close();
process.exit(errors.length || !result.game ? 1 : 0);
