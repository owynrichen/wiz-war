// Offline and PWA adversity harness (spec 021 WS5, wiz-war-nhll.5, docs/architecture/offline-adversity.md): the service
// worker, the in-browser host and the online game under a flapping network, a deploy mid-session, a full disk, saves
// from other builds, two tabs and page lifecycle events. It starts its own server on localhost (two builds for the
// deploy case) and has no --url, so it can never touch prod or staging.
// Usage: npm run build && node tools/offline-adversity.mjs [--browser chromium|webkit] [--runs 20] [--seed 1]
//          [--cases flap,flapOnline,deploy,quota,oldSaves,twoTabs,lifecycle] [--out offline-adversity-out] [--summary file]
// Exit code 1 when any run has a finding.
import { spawn } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const browserName = arg('browser', 'chromium');
process.env.BROWSER = browserName;
process.env.E2E_IGNORE_DISPLAY ??= '1';
const runs = Number(arg('runs', 1));
const seed0 = Number(arg('seed', 1));
const ALL = ['flap', 'flapOnline', 'deploy', 'quota', 'oldSaves', 'twoTabs', 'lifecycle'];
const cases = arg('cases', ALL.join(',')).split(',');
const out = resolve(arg('out', 'offline-adversity-out'));
const summary = arg('summary', '');
const dist = `${root}packages/client/dist`;
if (!existsSync(dist)) {
  console.error('packages/client/dist is missing: run npm run build first');
  process.exit(2);
}
mkdirSync(out, { recursive: true });
const { launch, contextOptions } = await import(`${root}packages/client/e2e/browser.mjs`);

// ---- servers: build A is dist, build B a "next deploy" of it (every hashed file renamed, new version)
const UNSAFE = new Set([3659, 4045, 4190]);
let port = 4600 + Math.floor(Math.random() * 300);
while (UNSAFE.has(port)) port++;
const base = `http://localhost:${port}`;

function buildB() {
  const dir = mkdtempSync(join(tmpdir(), 'wizwar-buildB-'));
  cpSync(dist, dir, { recursive: true });
  const version = JSON.parse(readFileSync(join(dir, 'version.json'), 'utf8')).version;
  const names = new Map();
  for (const f of readdirSync(join(dir, 'static'))) {
    const m = f.match(/^(.*)-([A-Za-z0-9_-]{8})(\.[a-z.]+)$/);
    if (!m) continue;
    const next = `${m[1]}-${[...m[2]].reverse().join('')}${m[3]}`;
    if (next === f) continue;
    names.set(f, next);
    renameSync(join(dir, 'static', f), join(dir, 'static', next));
  }
  const re = new RegExp([...names.keys()].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  const walk = (d) =>
    readdirSync(d).flatMap((f) => {
      const p = join(d, f);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });
  for (const p of walk(dir).filter((f) => /\.(js|css|html|json|webmanifest)$/.test(f))) {
    let s = readFileSync(p, 'utf8');
    let t = s
      .replace(re, (n) => names.get(n))
      .split(version)
      .join(`${version}-b`);
    if (p.endsWith('sw.js')) t = t.replace(/(url:"index\.html",revision:")([^"]+)/, '$1$2b').replace(/(url:"\/?index\.html",revision:)null/, '$1"b"') + '\n/* build B */';
    if (t !== s) writeFileSync(p, t);
  }
  return dir;
}
const distB = buildB();
const namesB = new Set(readdirSync(join(distB, 'static')));

let server = null;
async function serve(clientDir) {
  if (server) await stopServer();
  server = spawn(`${root}node_modules/.bin/tsx`, ['packages/server/src/main.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      CLIENT_DIR: clientDir,
      AI_DELAY: '100',
      PERSIST: '0',
      NEW_GUESTS_PER_MINUTE: '5000',
      CONNECTIONS_PER_IP: '500',
      MATCH_CREATES_PER_MINUTE: '5000',
      AI_MATCHES_PER_IP: '500',
      AI_MATCHES_PER_GUEST: '500',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; ; i++) {
    if (
      await fetch(base).then(
        (r) => r.ok,
        () => false,
      )
    )
      return;
    if (i > 80) throw new Error('server did not start');
    await new Promise((r) => setTimeout(r, 250));
  }
}
const stopServer = () =>
  new Promise((ok) => {
    const s = server;
    server = null;
    if (!s || s.exitCode !== null) return ok();
    s.once('exit', ok);
    s.kill();
  });
process.on('exit', () => server?.kill());
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));

// ---- helpers
const mulberry = (a) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// what a dropped network legitimately logs; anything else is a finding
const NETWORK =
  /Failed to load resource|ERR_INTERNET_DISCONNECTED|WebSocket|NetworkError|Load failed|network connection was lost|internal error|served by service worker is an error|Cannot load|due to access control checks|api\/telemetry|keepalive requests|Fetch API cannot load|Failed to fetch|A server with the specified hostname could not be found|offline|ERR_CONNECTION_REFUSED/i;
const linuxWebkitTexture = /^THREE\.GLTFLoader: Couldn't load texture blob:/;

async function session(browser, { size = [1280, 800], context, allow = [] } = {}) {
  const ctx = context ?? (await browser.newContext(contextOptions({ viewport: { width: size[0], height: size[1] } })));
  const page = await ctx.newPage();
  const errors = [];
  const s = { ctx, page, errors, flaky: true, allow };
  const bad = (text) => !linuxWebkitTexture.test(text) && !(s.flaky && NETWORK.test(text)) && !allow.some((r) => r.test(text));
  page.on('pageerror', (e) => bad(e.message) && errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && bad(m.text()) && errors.push(`console: ${m.text()}`));
  return s;
}
async function newPage(s, allow = s.allow) {
  const page = await s.ctx.newPage();
  const bad = (text) => !linuxWebkitTexture.test(text) && !(s.flaky && NETWORK.test(text)) && !allow.some((r) => r.test(text));
  page.on('pageerror', (e) => bad(e.message) && s.errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && bad(m.text()) && s.errors.push(`console: ${m.text()}`));
  return page;
}

/** Install the service worker and let it control the page, as a returning player has it. */
async function boot(page, query = 'view=2d') {
  await page.goto(`${base}/?${query}&sw`);
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 45000 });
  await page.waitForFunction(() => navigator.serviceWorker?.ready.then(() => true), null, { timeout: 60000 });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 30000 });
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 45000 });
}

/** Create and start a match: offline (the in-browser host) or online (the server) against the AI. */
async function startMatch(page, { offline = true, query = 'view=2d' } = {}) {
  await page.goto(`${base}/?${query}${offline ? '&offline' : ''}`);
  await page.getByLabel('Players').selectOption('2');
  await page.getByLabel('Fill empty seats with').selectOption(offline ? 'none' : 'casual');
  await page.getByRole('button', { name: 'Create match' }).click();
  await page.getByRole('button', { name: 'Start match' }).waitFor({ timeout: 30000 });
  if (offline) await page.getByLabel(/Reconnect window/).fill('');
  await page.getByRole('button', { name: 'Start match' }).click({ timeout: 20000 });
  await page.locator('svg.board').waitFor({ timeout: 60000 });
}

const visible = async (l) =>
  (await l.count().catch(() => 0)) > 0 &&
  (await l
    .first()
    .isVisible()
    .catch(() => false));
/** One best-effort step of a human turn: answer a prompt, cast a usable card, or end the move. Returns what it did. */
async function act(page, rng) {
  const t = { timeout: 1500 };
  const prompt = page.locator('.prompt');
  if (await visible(prompt)) {
    const title =
      (await prompt
        .locator('h3')
        .textContent(t)
        .catch(() => '')) ?? '';
    if (title.startsWith('Respond'))
      await prompt
        .getByRole('button', { name: /^Pass/ })
        .click(t)
        .catch(() => {});
    else if (title.startsWith('Discard')) {
      const need = Number(title.match(/\d+/)?.[0] ?? 1);
      for (let i = 0; i < need; i++)
        await prompt
          .locator('.card')
          .nth(i)
          .click(t)
          .catch(() => {});
      await prompt
        .getByRole('button', { name: /^Discard/ })
        .click(t)
        .catch(() => {});
    } else {
      await prompt
        .locator('.options > *')
        .first()
        .click(t)
        .catch(() => {});
      await prompt
        .getByRole('button', { name: /^Confirm/ })
        .click(t)
        .catch(() => {});
    }
    return 'prompt';
  }
  if (await visible(page.locator('.endgame'))) return 'over';
  const draw = page.locator('.discard-draw button.primary');
  if (await visible(draw))
    return (await draw.click(t).then(
      () => true,
      () => false,
    ))
      ? 'draw'
      : 'wait';
  const end = page.getByRole('button', { name: 'End Move & Cast' });
  if (!(await visible(end))) {
    // a board question (a trap's token, a destination): the highlighted squares are the answers
    await page
      .locator('svg .sq.hl, svg .edge-hl, svg .wiz.hl, svg .obj.hl')
      .first()
      .click({ ...t, force: true })
      .catch(() => {});
    return 'wait';
  }
  const usable = page.locator('.hand .card.usable');
  if ((await usable.count().catch(() => 0)) && rng() < 0.6) {
    if (
      await usable
        .nth(Math.floor(rng() * (await usable.count())))
        .click(t)
        .then(
          () => true,
          () => false,
        )
    ) {
      await page
        .locator('.card-inspect .card-target')
        .click(t)
        .catch(() => {});
      await page
        .locator('svg .sq.hl, svg .edge-hl, svg .wiz.hl, svg .obj.hl')
        .first()
        .click(t)
        .catch(() => {});
      await page
        .locator('.card-inspect .card-action')
        .first()
        .click(t)
        .catch(() => {});
    }
  }
  return (await end.click(t).then(
    () => true,
    () => false,
  ))
    ? 'end'
    : 'wait';
}
/** Play until `n` of this player's turns have ended (or the time runs out); returns how many did. */
async function play(page, rng, n, ms = 60000) {
  let ended = 0;
  const t0 = Date.now();
  while (ended < n && Date.now() - t0 < ms) {
    const r = await act(page, rng);
    if (r === 'end') ended++;
    else if (r === 'over') return Math.max(ended, 1);
    else if (r === 'wait') await sleep(250);
  }
  return ended;
}
const stuck = async (page, why) => {
  // after any adversity the game must give the human a turn or a prompt again
  const ok = await page
    .waitForFunction(
      () =>
        !!document.querySelector('.prompt') ||
        [...document.querySelectorAll('button')].some((b) => b.textContent === 'End Move & Cast' || /^Draw \d+ card/.test(b.textContent)) ||
        !!document.querySelector('.endgame'),
      null,
      { timeout: 45000 },
    )
    .then(
      () => true,
      () => false,
    );
  if (ok) return null;
  await page.screenshot({ path: join(out, `stuck-${Date.now()}.png`) }).catch(() => {});
  return `stuck: no turn or prompt came back ${why} (${(await text(page)).replace(/\s+/g, ' ').slice(0, 160)})`;
};
const idb = (page, store) =>
  page.evaluate(
    (store) =>
      new Promise((ok, fail) => {
        const r = indexedDB.open('wizwar-offline');
        r.onerror = () => fail(r.error);
        r.onsuccess = () => {
          const g = r.result.transaction(store).objectStore(store).getAll();
          g.onsuccess = () => (r.result.close(), ok(g.result));
        };
      }),
    store,
  );
const idbSet = (page, store, rec) =>
  page.evaluate(
    ([store, rec]) =>
      new Promise((ok, fail) => {
        const r = indexedDB.open('wizwar-offline');
        r.onsuccess = () => {
          const tx = r.result.transaction(store, 'readwrite');
          tx.objectStore(store).put(rec);
          tx.oncomplete = () => (r.result.close(), ok());
          tx.onerror = () => fail(tx.error);
        };
      }),
    [store, rec],
  );
const idbDel = (page, store, key) =>
  page.evaluate(
    ([store, key]) =>
      new Promise((ok) => {
        const r = indexedDB.open('wizwar-offline');
        r.onsuccess = () => {
          const tx = r.result.transaction(store, 'readwrite');
          tx.objectStore(store).delete(key);
          tx.oncomplete = () => (r.result.close(), ok());
        };
      }),
    [store, key],
  );
const text = (page) =>
  page
    .locator('body')
    .innerText({ timeout: 5000 })
    .catch(() => '');
const snap = async (page) => ` (${(await text(page)).replace(/\s+/g, ' ').slice(0, 200)})`;
const crashed = async (page) => (/Something went wrong|expansion code not loaded|server\.local-fault/.test(await text(page)) ? 'the page shows "Something went wrong"' : null);

// ---- cases: each returns an array of problems (strings); `s.errors` is added by the runner
const CASES = {
  // the in-browser host while the network goes off and on, every few seconds, during moves, casts and saves
  async flap({ browser, rng }) {
    const s = await session(browser);
    const p = [];
    await boot(s.page);
    await startMatch(s.page);
    let ended = 0;
    for (let i = 0; i < 10; i++) {
      await s.ctx.setOffline(i % 2 === 0);
      const until = Date.now() + 300 + rng() * 2500;
      while (Date.now() < until) {
        if ((await act(s.page, rng)) === 'end') ended++;
        else await sleep(120);
      }
      if (rng() < 0.15) await s.page.reload().catch(() => {}); // a reload in the middle of a flap
      if (!(await visible(s.page.locator('svg.board'))))
        await s.page
          .locator('svg.board')
          .waitFor({ timeout: 30000 })
          .catch(() => p.push(`board gone after flap ${i}`));
    }
    await s.ctx.setOffline(false);
    ended += await play(s.page, rng, 2);
    if (!ended) p.push('no turn could be ended during the flaps');
    p.push(await stuck(s.page, 'after the network flapped'), await crashed(s.page));
    const saves = await idb(s.page, 'saves').catch((e) => (p.push(`saves unreadable: ${e}`), []));
    if (saves.length !== 1) p.push(`expected 1 autosave, found ${saves.length}`);
    await s.ctx.close();
    return [...p, ...s.errors];
  },

  // a match on the server while the socket drops and reconnects
  async flapOnline({ browser, rng }) {
    const s = await session(browser);
    const p = [];
    await startMatch(s.page, { offline: false });
    let ended = 0;
    for (let i = 0; i < 8; i++) {
      await s.ctx.setOffline(i % 2 === 0);
      const until = Date.now() + 400 + rng() * 2500;
      while (Date.now() < until) {
        if ((await act(s.page, rng)) === 'end') ended++;
        else await sleep(120);
      }
    }
    await s.ctx.setOffline(false);
    const before = ended;
    ended += await play(s.page, rng, 2, 90000);
    if (ended - before < 1) p.push(`the match did not take a turn after the network came back${await snap(s.page)}`);
    p.push(await stuck(s.page, 'after the socket flapped'), await crashed(s.page));
    await s.ctx.close();
    return [...p, ...s.errors];
  },

  // a new build served mid-session: an old service worker and old tab, new chunks, the update prompt
  async deploy({ browser, rng }) {
    await serve(dist);
    const s = await session(browser);
    const p = [];
    await boot(s.page);
    const oldVersion = await s.page.evaluate(() =>
      fetch('/version.json', { cache: 'no-store' })
        .then((r) => r.json())
        .then((j) => j.version),
    );
    await startMatch(s.page); // an offline match is running in this tab while the deploy happens
    await play(s.page, rng, 1);
    const stale = await newPage(s); // an online menu tab, left open across the deploy
    await stale.goto(`${base}/?view=2d`);
    await stale.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 30000 });
    await serve(distB);
    const newVersion = await s.page.evaluate(() =>
      fetch('/version.json', { cache: 'no-store' })
        .then((r) => r.json())
        .then((j) => j.version),
    );
    if (newVersion === oldVersion) p.push('the second build has the same version (harness)');
    s.flaky = true;
    // the tab comes back into view: it must notice, and must not interrupt this player's own turn
    await s.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await s.page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()));
    await play(s.page, rng, 1); // the old host keeps playing from its precache
    p.push(await stuck(s.page, 'after the deploy'), await crashed(s.page));
    // a lazy chunk the old build has no copy of: gone from the server, so a lost chunk, which must offer the update
    await s.page.evaluate(() => import(/* @vite-ignore */ '/static/Library-gone0000.js').catch(() => {}));
    await stale.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    const told = await stale
      .getByText(/A new version of Wiz-War is available|Wiz-War was updated/)
      .first()
      .waitFor({ timeout: 40000 })
      .then(
        () => true,
        () => false,
      );
    if (!told) p.push(`the stale menu tab was not told about the new build${await snap(stale)}`);
    await stale.close();
    // on a menu the stale tab is told, and a reload through the old service worker is the new build: no mixing
    const menu = await newPage(s);
    await menu.goto(`${base}/?view=2d`);
    await menu.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 30000 });
    const shell = await menu.evaluate(() => document.querySelector('script[type=module]')?.getAttribute('src') ?? '');
    if (!namesB.has(shell.split('/').pop())) p.push(`a reload after the deploy was served the old shell (${shell})`);
    await menu.close();
    // reloading gets the new build, in one step, with the match back
    await s.page.goto(`${base}/?view=2d&offline`);
    await s.page
      .locator('svg.board')
      .waitFor({ timeout: 60000 })
      .catch(() => p.push('the offline match did not resume on the new build'));
    const served = await s.page.evaluate(() =>
      fetch('/version.json', { cache: 'no-store' })
        .then((r) => r.json())
        .then((j) => j.version),
    );
    if (served !== newVersion) p.push(`server serves ${served}, expected ${newVersion}`);
    // the service worker moves on: the new one installs, and after it takes over every page of the shell loads
    await s.page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()));
    await s.page
      .waitForFunction(async () => (await navigator.serviceWorker.getRegistration())?.waiting || (await navigator.serviceWorker.getRegistration())?.active, null, { timeout: 20000 })
      .catch(() => {});
    await s.page.evaluate(async () => {
      const r = await navigator.serviceWorker.getRegistration();
      r?.waiting?.postMessage({ type: 'SKIP_WAITING' });
    });
    await sleep(2500);
    await s.ctx.setOffline(true);
    await s.page.goto(`${base}/?view=2d&offline`);
    await s.page
      .locator('svg.board, button:has-text("Create match")')
      .first()
      .waitFor({ timeout: 45000 })
      .catch(() => p.push('offline start failed after the new build took over'));
    p.push(await crashed(s.page));
    await s.ctx.setOffline(false);
    // a clean tab on the new build never asks for an update: no loop
    await s.page.goto(`${base}/?view=2d`);
    await sleep(3000);
    if (/A new version of Wiz-War is available|Wiz-War was updated/.test(await text(s.page))) p.push('update loop: a tab on the newest build asks to update again');
    await serve(dist); // leave build A for the next run
    await s.ctx.close();
    return [...p, ...s.errors];
  },

  // a full disk: Cache Storage refuses writes (IndexedDB's commits aborting is in the unit tests: a worker can't be patched from here)
  async quota({ browser, rng }) {
    const s = await session(browser, { allow: [/offline save failed/i] });
    const p = [];
    await boot(s.page);
    // every page from now on (a worker can't be patched this way: the host worker's failed writes are in the unit tests)
    await s.ctx.addInitScript(() => {
      const cput = Cache.prototype.put;
      Cache.prototype.put = function (...a) {
        if (localStorage.getItem('__full')) return Promise.reject(new DOMException('full', 'QuotaExceededError'));
        return cput.apply(this, a);
      };
    });
    await startMatch(s.page);
    await play(s.page, rng, 1);
    await s.page.evaluate(() => localStorage.setItem('__full', '1'));
    await s.page.reload();
    await s.page
      .locator('svg.board')
      .waitFor({ timeout: 45000 })
      .catch(() => p.push('the match did not come back while the disk is full'));
    p.push(await crashed(s.page));
    // a pack download with a full cache: a clear refusal, no partial pack left behind
    await s.page.keyboard.press('Escape').catch(() => {});
    await s.page.goto(`${base}/?view=2d`);
    await s.page.locator('.settings-link').first().click();
    const dialog = s.page.locator('dialog.ui-dialog[open]');
    await dialog.getByRole('tab', { name: 'Offline play', exact: true }).click();
    const boxes = dialog.locator('.offline-pack-list input[type=checkbox]');
    await boxes.first().waitFor({ timeout: 30000 });
    for (let i = 1; i < (await boxes.count()); i++) await boxes.nth(i).uncheck();
    await dialog.getByRole('button', { name: /^Download 1 pack/ }).click();
    if (
      !(await dialog
        .getByText(/space on this device/)
        .waitFor({ timeout: 30000 })
        .then(
          () => true,
          () => false,
        ))
    )
      p.push('no "not enough space" message when the cache refuses writes');
    const caches = await s.page.evaluate(async () => (await window.caches.keys()).filter((k) => k.startsWith('wizwar-pack-')));
    if (caches.length) p.push(`a partial pack was left behind: ${caches.join(',')}`);
    const records = await idb(s.page, 'packs').catch(() => []);
    if (records.some((r) => r.status !== 'complete') && !/Downloaded|Download/.test(await text(s.page))) p.push('a partial pack record with no way to resume');
    p.push(await crashed(s.page));
    // the disk frees up: saving works again
    await s.page.evaluate(() => localStorage.removeItem('__full'));
    await s.page.keyboard.press('Escape').catch(() => {});
    await s.ctx.close();
    return [...p, ...s.errors];
  },

  // a save made by another build: older rules or app version, a newer one, and a broken one
  async oldSaves({ browser, rng }) {
    const s = await session(browser);
    const p = [];
    await boot(s.page);
    await startMatch(s.page);
    await play(s.page, rng, 2);
    await sleep(800);
    const [save] = await idb(s.page, 'saves');
    if (!save) return ['no autosave to start from'];
    const reopen = async (label, expectBoard) => {
      await s.page.goto(`${base}/?view=2d&offline`);
      const board = await s.page
        .locator('svg.board')
        .waitFor({ timeout: expectBoard ? 30000 : 6000 })
        .then(
          () => true,
          () => false,
        );
      if (board !== expectBoard) p.push(`${label}: ${expectBoard ? 'the match did not resume' : 'the match resumed but should not have'}`);
      return crashed(s.page).then((c) => c && p.push(`${label}: ${c}`));
    };
    // older builds: a lower rules version and an unknown app version replay with today's engine
    for (const [label, patch] of [
      ['older rules', { rulesVersion: Math.max(1, (save.rulesVersion ?? 2) - 1), appVersion: '0.1.0-1.old' }],
      ['store before versions', { appVersion: 'unknown', rulesVersion: 1 }],
    ]) {
      await idbSet(s.page, 'saves', { ...save, ...patch });
      await reopen(label, true);
      await idbSet(s.page, 'saves', { ...save, ...patch }); // the resumed match saved over it; put the old one back
    }
    // a newer build's save: not replayed, and not deleted (another tab, or a rollback, owns it)
    await idbSet(s.page, 'saves', { ...save, rulesVersion: (save.rulesVersion ?? 5) + 1, appVersion: 'newer' });
    await reopen('newer rules', false);
    if (!(await idb(s.page, 'saves')).some((x) => x.id === save.id)) p.push('a save from a newer build was deleted');
    // a save this build can't play: an outdated replay, the save dropped, no crash
    await idbSet(s.page, 'saves', { ...save, actions: [...save.actions.slice(0, 2), { playerId: 'nobody', action: { type: 'endTurn' } }] });
    await reopen('broken actions', false);
    const left = await idb(s.page, 'saves');
    if (left.some((x) => x.id === save.id)) p.push('an unplayable save is still in saves');
    if (!(await idb(s.page, 'replays')).some((r) => r.id === save.id && r.outdated)) p.push('an unplayable save did not become an outdated replay');
    // nonsense in the store: no crash, the menu still works
    await idbSet(s.page, 'saves', { id: 'junk', version: 2, mode: 'ai', status: 'playing', seats: [], settings: {}, actions: [] });
    await idbSet(s.page, 'saves', { id: 'junk2' });
    await s.page.goto(`${base}/?view=2d&offline`);
    await s.page
      .getByRole('button', { name: 'Create match' })
      .waitFor({ timeout: 30000 })
      .catch(() => p.push('the offline menu does not open with junk in saves'));
    p.push(await crashed(s.page));
    await s.ctx.close();
    return [...p, ...s.errors];
  },

  // two tabs of one browser: both offline, and one online with one offline
  async twoTabs({ browser, rng }) {
    const s = await session(browser);
    const p = [];
    await boot(s.page);
    const a = s.page;
    const b = await newPage(s);
    await startMatch(a);
    await play(a, rng, 2);
    await sleep(600);
    const lenA = (await idb(a, 'saves'))[0]?.actions.length ?? 0;
    // a second tab on the offline host: it should not start a second host over the first one's match
    await b.goto(`${base}/?view=2d&offline`);
    const forked = await b
      .locator('svg.board')
      .waitFor({ timeout: 12000 })
      .then(
        () => true,
        () => false,
      );
    if (forked) {
      await play(b, rng, 1);
      await sleep(800);
      const lenB = (await idb(a, 'saves'))[0]?.actions.length ?? 0;
      p.push(
        `known: wiz-war-nhll.5.4 a second tab hosts its own copy of the first tab's match (${lenA} actions in the save, ${lenB} after the second tab moved)${lenB < lenA ? ': progress lost' : ''}`,
      );
    } else await startMatch(b);
    for (let i = 0; i < 4; i++) {
      await Promise.all([act(a, rng), act(b, rng)]);
      await sleep(150);
    }
    await Promise.all([play(a, rng, 1), play(b, rng, 1)]);
    p.push(await stuck(a, 'in tab A'), await stuck(b, 'in tab B'));
    const saves = await idb(a, 'saves');
    if (saves.length > 1) p.push(`two tabs left ${saves.length} autosaves of one mode`);
    // both reload: each opens without a crash, and at least the newest match resumes
    await Promise.all([a.reload(), b.reload()]);
    const shown = await Promise.all(
      [a, b].map((pg) =>
        pg
          .locator('svg.board')
          .waitFor({ timeout: 30000 })
          .then(
            () => true,
            () => false,
          ),
      ),
    );
    if (!shown.some(Boolean)) p.push('after reloading both tabs no match resumed');
    p.push(await crashed(a), await crashed(b));
    // one online, one offline: the offline host and the server don't mix
    await b.goto(`${base}/?view=2d`);
    await b.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 30000 });
    await startMatch(b, { offline: false });
    await Promise.all([act(a, rng), act(b, rng)]);
    await a.reload();
    await a
      .locator('svg.board')
      .waitFor({ timeout: 30000 })
      .catch(() => p.push('the offline tab lost its match when an online tab started one'));
    await b.reload();
    await b
      .locator('svg.board, button:has-text("Create match")')
      .first()
      .waitFor({ timeout: 30000 })
      .catch(() => p.push('the online tab did not come back'));
    p.push(await crashed(a), await crashed(b));
    await s.ctx.close();
    return [...p, ...s.errors];
  },

  // background, foreground and the back/forward cache
  async lifecycle({ browser, rng }) {
    const s = await session(browser);
    const p = [];
    await boot(s.page);
    for (const offline of [true, false]) {
      await startMatch(s.page, { offline });
      await play(s.page, rng, 1);
      // backgrounded: hidden for a while (timers throttle), then shown
      await s.page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('pagehide'));
      });
      await s.ctx.setOffline(true); // a phone loses the network while it sleeps
      await sleep(2500);
      await s.ctx.setOffline(false);
      await s.page.evaluate(() => {
        delete document.visibilityState;
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      });
      if (!(await play(s.page, rng, 1, 60000))) p.push(`${offline ? 'offline' : 'online'}: no turn after coming back to the foreground${await snap(s.page)}`);
      p.push(await stuck(s.page, `after backgrounding (${offline ? 'offline' : 'online'})`), await crashed(s.page));
      // leave and come back with the browser's own history (the bfcache where the engine has one)
      await s.page.goto(`${base}/?view=2d&x=${offline ? 'off' : 'on'}`);
      await s.page.goBack().catch(() => {});
      await s.page
        .locator('svg.board, button:has-text("Create match")')
        .first()
        .waitFor({ timeout: 45000 })
        .catch(() => p.push(`${offline ? 'offline' : 'online'}: nothing on screen after going back`));
      await s.page.goForward().catch(() => {});
      await s.page.goBack().catch(() => {});
      await sleep(1500);
      p.push(await crashed(s.page));
    }
    await s.ctx.close();
    return [...p, ...s.errors];
  },
};

// ---- runner
const results = [];
let failed = 0;
await serve(dist);
const browser = await launch();
for (const name of cases) {
  if (!CASES[name]) {
    console.error(`unknown case ${name}`);
    process.exit(2);
  }
  for (let n = 0; n < runs; n++) {
    const seed = seed0 + n;
    const t0 = Date.now();
    let problems;
    try {
      await serve(dist);
      problems = (await CASES[name]({ browser, rng: mulberry(seed) })).filter(Boolean);
    } catch (e) {
      problems = [`harness: ${String(e.message ?? e).split('\n')[0]}`];
    }
    const ok = problems.every((x) => x.startsWith('known:'));
    if (!ok) failed++;
    results.push({ case: name, seed, ok, problems, ms: Date.now() - t0 });
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${browserName} ${name} seed ${seed} (${Math.round((Date.now() - t0) / 1000)} s)${problems.length ? `\n     ${[...new Set(problems)].join('\n     ')}` : ''}`);
  }
}
await browser.close();
await stopServer();
writeFileSync(join(out, `results-${browserName}.json`), JSON.stringify(results, null, 1));
if (summary) {
  const rows = cases.map((c) => {
    const r = results.filter((x) => x.case === c);
    const probs = [...new Set(r.flatMap((x) => x.problems))].slice(0, 6);
    return `| ${c} | ${r.filter((x) => x.ok).length}/${r.length} | ${probs.map((x) => x.replace(/\|/g, '/').slice(0, 140)).join('<br>')} |`;
  });
  appendFileSync(summary, `### Offline adversity (${browserName})\n\n| case | passed | problems |\n| --- | --- | --- |\n${rows.join('\n')}\n\n`);
}
console.log(`${results.length - failed}/${results.length} runs clean`);
process.exit(failed ? 1 : 0);
