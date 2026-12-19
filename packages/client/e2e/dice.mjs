// The big die (wiz-war-v0yq): summoning Grendel rolls a die (the scenario fixes it at 3). The die appears over the
// board, lands on 3 and names the roller and the purpose; the status region reads it out; it lets input through
// within about a second and a tap skips it. VIEW=3d uses the 3D die; REDUCED=1 checks the result shows at once;
// MULTI=1 has a second player join (both screens show the same number); REPLAY=1 then opens the match's replay and
// steps to the roll; VIEWPORT=390x844 for phones. Needs a server started with E2E_SCENARIO=<dice-scenario.json>.
// Usage: BASE=http://localhost:3200 [VIEW=3d] [REDUCED=1] [MULTI=1] [REPLAY=1] node e2e/dice.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const view = process.env.VIEW === '3d' ? '3d' : '2d';
const reduced = process.env.REDUCED === '1';
const multi = process.env.MULTI === '1';
const replay = process.env.REPLAY === '1';
// DIE_GL_FAIL=1: the 3D die's canvas gets no WebGL context (as under software GL beside the board on CI): the painted
// die must take its place and land (wiz-war-mn0m)
const dieGlFail = process.env.DIE_GL_FAIL === '1';
const [w, h] = (process.env.VIEWPORT ?? '1280x800').split('x').map(Number);
const phone = w < 700;
const SLOW = Number(process.env.E2E_SLOW ?? (process.env.CI ? 3 : 1));
const gl = process.env.E2E_GL ?? (process.platform === 'darwin' ? '--use-angle=metal' : '--use-gl=swiftshader');
const browser = await chromium.launch(view === '3d' ? { args: [gl, '--enable-webgl', '--ignore-gpu-blocklist'] } : {});
const ctx = () =>
  browser.newContext({ viewport: { width: w, height: h }, reducedMotion: reduced ? 'reduce' : 'no-preference', ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
const errors = [];
const name = `dice ${view}${phone ? ' phone' : ''}${reduced ? ' reduced' : ''}${multi ? ' multiplayer' : ''}${replay ? ' replay' : ''}${dieGlFail ? ' no die GL' : ''}`;
const watch = (page) => page.on('pageerror', (e) => /Transition was (skipped|aborted)/.test(e.message) || errors.push(e.message));
const shots = process.env.SHOTS;
const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    errors.push(`${what}: ${String(e.message).split('\n')[0]}`);
    if (shots) await a.screenshot({ path: `${shots}/dice-fail-${errors.length}.png` }).catch(() => {});
  }
};
/** Every big die a page shows, recorded as it appears and as it lands (the checks then don't race its 1.5 s). */
const record = (page) =>
  page.addInitScript((glFail) => {
    if (glFail) {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
        return /webgl/.test(kind) && this.closest('.die-3d') ? null : get.call(this, kind, ...rest);
      };
    }
    window.__dice = [];
    new MutationObserver(() => {
      const el = document.querySelector('[data-testid="dice-roll"]');
      // what became of the die (wiz-war-mn0m): each class it shows, and when it left
      const prev = window.__dice.at(-1);
      if (prev && prev.el !== el && !prev.goneAt) prev.goneAt = performance.now();
      if (!el) return;
      const last = window.__dice.at(-1);
      const entry =
        last && last.el === el
          ? last
          : (window.__dice.push({ el, values: el.getAttribute('data-values'), tumbleMs: parseFloat(el.style.getPropertyValue('--die-tumble')), threeD: false, skip: false, history: [] }),
            window.__dice.at(-1));
      if (entry.history.at(-1)?.[0] !== el.className) entry.history.push([el.className, Math.round(performance.now())]);
      entry.threeD ||= !!el.querySelector('[data-testid="die-3d"]');
      entry.skip ||= !!el.querySelector('.dice-skip');
      if (el.querySelector('[data-testid="dice-result"]')) {
        entry.landedAt ??= performance.now();
        entry.caption = el.textContent;
        const r = el.querySelector('.dice-card').getBoundingClientRect();
        entry.box = { x: r.x, width: r.width };
      } else entry.tumbledAt ??= performance.now();
      entry.said = document.querySelector('[data-testid="dice-announce"]')?.textContent ?? '';
    }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  }, dieGlFail);
const tick = async (loc, on = true) => {
  if ((await loc.isChecked()) !== on) await loc.click();
  await loc.page().waitForFunction(([el, want]) => el.checked === want, [await loc.elementHandle(), on], { timeout: 10000 });
};
const url = `${base}/?view=${view}${view === '3d' ? '&quality=low' : ''}`;

const a = await (await ctx()).newPage();
a.setDefaultTimeout(30000 * SLOW);
watch(a);
// console errors and warnings (React reports a caught render error there, not as a page error), for the die-state dump
const consoleSeen = [];
a.on('console', (m) => ['error', 'warning'].includes(m.type()) && consoleSeen.push(`${m.type()}: ${m.text().slice(0, 300)}`));
a.on('response', (r) => r.status() >= 400 && consoleSeen.push(`${r.status()}: ${r.url()}`));
// CPU_THROTTLE=n: slow the page n times (Chromium only), to approach CI's loaded runners locally
if (process.env.CPU_THROTTLE) await (await a.context().newCDPSession(a)).send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.CPU_THROTTLE) });
await record(a);
let matchId = null;
a.on('websocket', (ws) =>
  ws.on('framereceived', (f) => {
    try {
      const m = JSON.parse(String(f.payload));
      if (m.matchId) matchId = m.matchId;
    } catch {
      // binary or non-JSON frames
    }
  }),
);
await a.goto(url);
let b = null;
await check('host starts a Bestial Forces match', async () => {
  await a.getByLabel('Players').selectOption('2');
  await a.getByRole('button', { name: 'Create match' }).click({ timeout: 20000 });
  await tick(a.getByRole('checkbox', { name: /Bestial Forces/ }));
  if (multi) {
    b = await (await ctx()).newPage();
    watch(b);
    await record(b);
    await b.goto(url);
    await b.getByRole('button', { name: /^Join a game/ }).click({ timeout: 20000 });
    await b.getByRole('button', { name: 'Join', exact: true }).first().click();
  }
  await a.getByRole('button', { name: 'Start match' }).click({ timeout: 20000 });
  await a.locator('.action-bar .end-turn').waitFor({ timeout: 90000 * SLOW });
  if (b) await b.locator('.game').waitFor({ timeout: 90000 * SLOW });
  if (view === '3d') for (const p of [a, b].filter(Boolean)) await p.locator('.board3d-veil').waitFor({ state: 'detached', timeout: 180000 * SLOW });
});

await check('summon Grendel (a die roll)', async () => {
  const card = a.locator('.hand .card.usable', { hasText: 'Summon Grendel' }).first();
  const inspect = a.locator('.card-inspect-title:has-text("Summon Grendel"), .target-chip:has-text("Summon Grendel")');
  for (let until = Date.now() + 60000 * SLOW, n = 0; Date.now() < until && !(await inspect.count()); n++) {
    await (n % 2 ? card.dispatchEvent('click') : card.click({ timeout: 10000 })).catch(() => {});
    await inspect
      .first()
      .waitFor({ timeout: 5000 })
      .catch(() => {});
  }
  const target = a.locator('.card-inspect .card-target');
  if (await target.isVisible().catch(() => false)) await target.click().catch(() => target.dispatchEvent('click'));
  if (view === '3d') {
    // the target list renders after the tap: opened before it is there, its items stay hidden and a click lands on
    // nothing; and the turn panel can re-render under the click (a hand or prompt update). So pick a shown item and
    // retry until the die is rolling (wiz-war-mn0m)
    const rolled = () => a.evaluate(() => window.__dice.length > 0 || !!document.querySelector('[data-testid="dice-roll"]'));
    for (let until = Date.now() + 60000 * SLOW; !(await rolled());) {
      if (Date.now() > until) throw new Error('the summon never rolled the die');
      if (!(await inspect.count())) await card.click({ timeout: 5000 }).catch(() => card.dispatchEvent('click').catch(() => {}));
      if (await target.isVisible().catch(() => false)) await target.click().catch(() => target.dispatchEvent('click'));
      await a
        .locator('.side .options details')
        .first()
        .waitFor({ timeout: 10000 * SLOW })
        .catch(() => {});
      await a
        .locator('.side .options details')
        .evaluateAll((ds) => ds.forEach((d) => (d.open = true)))
        .catch(() => {});
      await a
        .locator('.side .options details .menu-item:visible')
        .first()
        .click({ timeout: 5000 * SLOW })
        .catch(() => {});
      const confirm = a.locator('.menu .menu-item:visible').first();
      if (await confirm.isVisible().catch(() => false)) await confirm.click({ timeout: 2000 }).catch(() => {});
      await a.waitForFunction(() => window.__dice.length > 0 || !!document.querySelector('[data-testid="dice-roll"]'), null, { timeout: 5000 * SLOW }).catch(() => {});
    }
  } else {
    const sq = a.locator('rect.sq.hl').first();
    await sq.waitFor({ timeout: 10000 });
    await (phone ? sq.tap() : sq.click()).catch(() => sq.dispatchEvent('click'));
    await a
      .locator('[data-creature]')
      .first()
      .waitFor({ timeout: 20000 * SLOW });
  }
});

/** The big die on one screen: shown, lands on 3, names the roller and the purpose, and is announced. */
async function seesTheRoll(page, who) {
  await page
    .waitForFunction(() => window.__dice?.some((d) => d.landedAt), null, { timeout: 30000 * SLOW })
    .catch(async (e) => {
      // what the die did instead of landing (wiz-war-mn0m: shown, then never landed, once on CI)
      const seen = await page
        .evaluate(() => ({
          dice: window.__dice.map(({ el, ...x }) => ({ ...x, attached: el.isConnected, cls: el.className })),
          now: performance.now(),
          game: !!document.querySelector('.game'),
          board3d: !!document.querySelector('.board3d canvas'),
          screen: document.body.innerText.slice(0, 200),
        }))
        .catch(() => null);
      throw new Error(`${e.message.split('\n')[0]} ${JSON.stringify({ ...seen, console: consoleSeen.slice(-8) })}`);
    });
  const d = await page.evaluate(() => {
    const { el, ...x } = window.__dice.find((d) => d.landedAt);
    return x;
  });
  if (d.values !== '3') throw new Error(`${who}: die shows ${d.values}, want 3`);
  if (reduced && d.tumbledAt) throw new Error(`${who}: reduced motion still tumbles`);
  if (!reduced && !d.tumbledAt) throw new Error(`${who}: no tumble`);
  if (!/summoning/.test(d.caption ?? '')) throw new Error(`${who}: caption "${d.caption}"`);
  if (view === '3d' && !dieGlFail && !d.threeD) throw new Error(`${who}: no 3D die ${JSON.stringify({ history: d.history, console: consoleSeen.slice(-8) })}`);
  if (!/rolled 3 for summoning/.test(d.said)) throw new Error(`${who}: announced "${d.said}"`);
  if (!d.box || d.box.x < 0 || d.box.x + d.box.width > w + 1) throw new Error(`${who}: die off screen ${JSON.stringify(d.box)}`);
  // input goes through again within about a second (only the tumble takes taps); the wall clock is loose for busy CI
  if (d.tumbleMs > 1000) throw new Error(`${who}: the tumble is ${d.tumbleMs} ms`);
  if (d.tumbledAt && d.landedAt - d.tumbledAt > 4000 * SLOW) throw new Error(`${who}: the tumble held input for ${Math.round(d.landedAt - d.tumbledAt)} ms`);
}

// SHOTS=dir: the die mid-tumble and landed, for the art review page
if (shots) {
  const tag = `${view}${phone ? '-phone' : ''}${reduced ? '-reduced' : ''}`;
  await a
    .locator('[data-testid="dice-roll"]')
    .waitFor({ timeout: 20000 * SLOW })
    .then(() => a.screenshot({ path: `${shots}/dice-${tag}-tumble.png` }))
    .catch(() => {});
  await a
    .locator('[data-testid="dice-result"]')
    .waitFor({ timeout: 5000 * SLOW })
    .then(() => a.screenshot({ path: `${shots}/dice-${tag}-landed.png` }))
    .catch(() => {});
}
await check('the roller sees the die land on 3', () => seesTheRoll(a, 'roller'));
if (b) await check('the other player sees the same number', () => seesTheRoll(b, 'other player'));
if (!reduced && !replay)
  await check('the die goes away by itself', async () => {
    await a.locator('[data-testid="dice-roll"]').waitFor({ state: 'detached', timeout: 5000 * SLOW });
  });

if (replay)
  await check('the replay shows the die at the roll', async () => {
    if (!matchId) throw new Error('no match id seen');
    // replays open once a match is over: leave (forfeit) to end it
    a.once('dialog', (d) => d.accept());
    await a.getByRole('button', { name: 'Leave', exact: true }).click();
    await a.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 20000 * SLOW });
    const r = await (await ctx()).newPage();
    watch(r);
    await record(r);
    await r.goto(`${url}&replay=${encodeURIComponent(matchId)}`);
    await r
      .locator(view === '3d' ? '.board3d canvas' : 'svg.board')
      .waitFor({ timeout: 60000 * SLOW })
      .catch(async (e) => {
        if (shots) await r.screenshot({ path: `${shots}/dice-replay.png` });
        throw e;
      });
    for (let i = 0; i < 40 && !(await r.evaluate(() => window.__dice.length)); i++) {
      await r.keyboard.press('ArrowRight');
      await r.waitForTimeout(150);
    }
    await seesTheRoll(r, 'replay');
    // a tap skips the tumble
    await r.keyboard.press('ArrowLeft');
    await r.keyboard.press('ArrowRight');
    const skip = r.locator('.dice-skip');
    if (!reduced && (await skip.count())) {
      await skip.click().catch(() => {});
      await r.locator('[data-testid="dice-result"]').waitFor({ timeout: 1000 * SLOW });
    }
  });

await browser.close();
if (errors.length) {
  console.error(`${name}: FAIL\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`${name}: ok`);
