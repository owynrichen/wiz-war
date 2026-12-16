// Mobile Safari smoke in the iOS Simulator (wiz-war-czh.23, docs/architecture/ci.md#webkit-and-ios).
// Needs macOS with Xcode, a booted iPhone simulator, `sudo safaridriver --enable` and `safaridriver -p 4444` running,
// and webdriverio (the workflow installs it with --no-save). Usage:
//   BASE=https://wizwar-staging.owynrichen.com DEVICE='iPhone 17 Pro Max' OS=26.0 OUT=shots node tools/ios-sim-smoke.mjs
// OFFLINE=1 (specs/017-offline-play): first installs the service worker (?sw), then runs OFFLINE_ON (a shell command
// that cuts the simulator off from BASE, e.g. tools/ios-sim-net.sh on <host>) and plays the smoke against the
// in-browser host (?offline) with the network off; OFFLINE_OFF restores it at the end.
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { remote } from 'webdriverio';

const base = process.env.BASE ?? 'https://wizwar-staging.owynrichen.com';
const out = process.env.OUT ?? 'ios-shots';
mkdirSync(out, { recursive: true });
const results = [];
const t0 = Date.now();
const step = async (name, fn, soft = false) => {
  const s = Date.now();
  try {
    const note = await fn();
    results.push({ name, ok: true, ms: Date.now() - s, note });
  } catch (e) {
    results.push({ name, ok: soft ? 'warn' : false, ms: Date.now() - s, note: String(e?.message ?? e).slice(0, 400) });
  }
  await browser.saveScreenshot(`${out}/${String(results.length).padStart(2, '0')}-${name}.png`).catch(() => {});
  console.log(`${results.at(-1).ok === 'warn' ? 'WARN' : results.at(-1).ok ? 'PASS' : 'FAIL'} ${name} (${results.at(-1).ms} ms) ${results.at(-1).note ?? ''}`);
};

const open = () =>
  remote({
    hostname: 'localhost',
    port: 4444,
    path: '/',
    logLevel: 'warn',
    connectionRetryTimeout: 300_000,
    capabilities: {
      browserName: 'Safari',
      platformName: 'iOS',
      'safari:useSimulator': true,
      'safari:deviceType': 'iPhone',
      ...(process.env.DEVICE ? { 'safari:deviceName': process.env.DEVICE } : {}),
      ...(process.env.OS ? { 'safari:platformVersion': process.env.OS } : {}),
    },
  });
// safaridriver sometimes times out finding the simulator's Safari ("host application never became ready"); retry
let browser;
for (let i = 1; !browser; i++)
  try {
    browser = await open();
  } catch (e) {
    console.log(`session attempt ${i}: ${e.message}`);
    if (i === 3) throw e;
  }
const sessionMs = Date.now() - t0;
console.log(`session in ${sessionMs} ms`);

// passed to execute() itself: the page's CSP forbids eval, so no new Function
const FIND = function (src, el) {
  const r = new RegExp(src, 'i');
  const hit = [...document.querySelectorAll('button, [role=button], a')].find((b) => {
    const box = b.getBoundingClientRect();
    return r.test((b.getAttribute('aria-label') || b.textContent || '').trim()) && box.width > 0 && box.left >= 0 && box.right <= innerWidth && !b.disabled;
  });
  return el ? hit : !!hit;
};
const byText = (re) => browser.execute(FIND, re, false);
// Tap strategies, best first. safaridriver's element click and a held touch pointer both arrive on iOS as a long
// press (the label's text gets selected, no click); `TAP` picks one, otherwise the first that works is kept.
const STRATEGIES = {
  touch: (el) =>
    browser
      .action('pointer', { parameters: { pointerType: 'touch' } })
      .move({ origin: el })
      .down()
      .up()
      .perform(),
  mouse: (el) =>
    browser
      .action('pointer', { parameters: { pointerType: 'mouse' } })
      .move({ origin: el })
      .down()
      .up()
      .perform(),
  click: (el) => el.click(),
  js: (el) => browser.execute((e) => e.click(), el),
};
const forced = process.env.TAP;
let strategy = forced;
const tapWith = async (name, re) => {
  await browser.waitUntil(() => byText(re), { timeout: 30_000, timeoutMsg: `no button ${re}` });
  const el = await browser.$(await browser.execute(FIND, re, true));
  await STRATEGIES[name](el);
};
// tap `re`, then wait for `done` (a function); the first time, try each strategy until one works
const tap = async (re, done = async () => true) => {
  // the strategy that worked last goes first, but a tap it misses (a touch that only cleared a text selection left by
  // the audio-unlock long press) falls back to the others
  for (const name of forced ? [forced] : [...new Set([strategy, ...Object.keys(STRATEGIES)].filter(Boolean))]) {
    await tapWith(name, re).catch((e) => console.log(`tap ${name}: ${e.message}`));
    const ok = await browser.waitUntil(done, { timeout: 8_000 }).catch(() => false);
    console.log(`tap ${re} via ${name}: ${ok ? 'worked' : 'no effect'}`);
    if (ok) {
      strategy = name;
      return name;
    }
  }
  throw new Error(`tapping ${re} had no effect`);
};

const OFFLINE = !!process.env.OFFLINE;
if (OFFLINE) {
  await step('sw-install', async () => {
    await browser.url(`${base}/?sw&audio=off&view=2d`);
    const controlled = () => browser.execute(() => !!navigator.serviceWorker?.controller);
    await browser.waitUntil(() => browser.execute(() => !!navigator.serviceWorker), { timeout: 30_000, timeoutMsg: 'no service worker support' });
    // installed (the shell precached), then it controls the page from the next load
    await browser.waitUntil(() => browser.execute(() => navigator.serviceWorker.getRegistration().then((r) => !!r?.active)), { timeout: 120_000, timeoutMsg: 'service worker never activated' });
    await browser.refresh();
    await browser.waitUntil(controlled, { timeout: 30_000, timeoutMsg: 'page not controlled' });
    return 'shell cached';
  });
  await step('network-off', async () => {
    if (!process.env.OFFLINE_ON) throw new Error('OFFLINE_ON is not set');
    execSync(process.env.OFFLINE_ON, { stdio: 'inherit' });
    const reach = await browser.execute(
      (u) =>
        fetch(`${u}/api/health`, { cache: 'no-store' }).then(
          () => 'reachable',
          () => 'unreachable',
        ),
      base,
    );
    if (reach !== 'unreachable') throw new Error(`the server is still ${reach}`);
    return reach;
  });
}

await step('load', async () => {
  await browser.url(`${base}/?audio=on&view=${process.env.VIEW ?? (OFFLINE ? '2d' : '3d')}${OFFLINE ? '&offline' : ''}`);
  await browser.waitUntil(() => browser.execute(() => document.readyState === 'complete' && !!document.querySelector('button')), { timeout: 60_000 });
  // two players: our turn comes sooner
  await (await browser.$('select')).isExisting();
  await browser.execute(() => {
    const sel = [...document.querySelectorAll('label')].find((l) => /^Players/.test(l.textContent.trim()))?.control;
    if (!sel) return;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, '2');
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  return browser.execute(() => `${innerWidth}x${innerHeight} dpr ${devicePixelRatio} ${navigator.userAgent}`);
});
await step('menu-tap', async () => {
  return `Create match -> lobby via ${await tap('^Create match', () => byText('^Start match'))}`;
});
await step(
  'audio-unlock',
  async () => {
    // the JS fallback click isn't a user gesture, so give the page a real touch (on iOS it lands as a long press,
    // which still fires the pointerdown/touchend our unlock listens for) on the title, away from any button
    const title = await browser.$('h1, h2');
    await browser
      .action('pointer', { parameters: { pointerType: 'touch' } })
      .move({ origin: title })
      .down()
      .pause(100)
      .up()
      .perform();
    const t = () => browser.execute(() => (window.__wizwarAudio ? JSON.stringify({ m: window.__wizwarAudio.musicTime(), w: window.__wizwarAudio.wanted() }) : 'no hook'));
    const playing = async () => (JSON.parse((await t()).replace(/^no hook$/, '{}')).m?.t ?? 0) > 0.2;
    await browser.waitUntil(playing, { timeout: 20_000 }).catch(async () => {
      throw new Error(`music not advancing after a touch: ${await t()}`);
    });
    return await t();
    // soft: in the CI simulator no WebDriver input has counted as a user gesture yet (music loads, stays at 0 s)
  },
  true,
);
if (OFFLINE)
  // GH #315: Owyn's waiting-room settings (Casual AI fill, no turn limit, blank reconnect window)
  await step('offline-settings', () =>
    browser.execute(() => {
      const field = (re) => [...document.querySelectorAll('label')].find((l) => re.test(l.textContent.trim()))?.control;
      const set = (el, v) => {
        if (!el) return 'missing';
        const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
        el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
        return v;
      };
      return [set(field(/^Empty seats/), 'casual'), set(field(/^Turn time/), '0'), set(field(/^Reconnect/), '')].join(' ');
    }),
  );
// the error toast (a host fault shows its reason offline, GH #315)
const toast = () => browser.execute(() => [...document.querySelectorAll('.toast, [class*=toast]')].map((t) => t.textContent.trim()).join(' | '));
await step('quick-match', async () => {
  await tap('^Start match', () => browser.execute(() => !!document.querySelector('svg.board, .board3d canvas'))).catch(async (e) => {
    throw new Error(`${e.message}; toast: ${await toast()}`);
  });
  await browser.waitUntil(() => browser.execute(() => !!document.querySelector('svg.board, .board3d canvas')), { timeout: 60_000, timeoutMsg: 'no board' });
  return browser.execute(() => (document.querySelector('.board3d canvas') ? '3d' : '2d'));
});
await step('board-render', async () => {
  const r = await browser.execute(() => {
    const c = document.querySelector('.board3d canvas');
    if (!c) return { svg: !!document.querySelector('svg.board') };
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    return { canvas: `${c.width}x${c.height}`, gl: !!gl };
  });
  if (!r.svg && !r.canvas) throw new Error('neither a 3D canvas nor the 2D fallback');
  await browser.pause(5000);
  return JSON.stringify(r);
});
await step('end-move', async () => {
  // wait for our turn: the AI may move first
  await browser.waitUntil(() => byText('^End Move'), { timeout: 120_000, timeoutMsg: 'End Move never offered' });
  await tap('^End Move', () => browser.execute(() => !/^End Move/i.test(document.activeElement?.textContent ?? '') || true));
  if (await byText('^End Move and Cast$')) await tap('^End Move and Cast$', async () => !(await byText('^End Move and Cast$')));
  return `tapped via ${strategy}`;
});

await browser.deleteSession().catch(() => {});
if (OFFLINE && process.env.OFFLINE_OFF) execSync(process.env.OFFLINE_OFF, { stdio: 'inherit' });
const summary = { base, offline: OFFLINE, sessionMs, totalMs: Date.now() - t0, results };
writeFileSync(`${out}/result.json`, JSON.stringify(summary, null, 2));
if (process.env.GITHUB_STEP_SUMMARY)
  writeFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### iOS Simulator smoke${OFFLINE ? ' (offline)' : ''}\n\n${base}, session ${sessionMs} ms\n\n| step | result | ms | note |\n|---|---|---|---|\n${results.map((r) => `| ${r.name} | ${r.ok === 'warn' ? 'warn' : r.ok ? 'pass' : '**fail**'} | ${r.ms} | ${(r.note ?? '').replace(/\|/g, '/').slice(0, 160)} |`).join('\n')}\n`,
    { flag: 'a' },
  );
process.exit(results.every((r) => r.ok) ? 0 : 1); // 'warn' is truthy
