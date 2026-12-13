// Directing a creature (Bestial Forces, specs/014-bestial-forces/creatures-design.md#2-turn-flow) in 2D: the host
// turns Bestial Forces on, summons Grendel from the scripted hand, taps it to activate it (2 movement), taps a square to
// move it and ends its activation with Escape; then focuses it with the keyboard. The creature has a screen-reader
// name. VIEWPORT=390x844 for phones. Needs a server started with E2E_SCENARIO=<creature-scenario.json>.
// Usage: BASE=http://localhost:3200 node e2e/creatures.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const [w, h] = (process.env.VIEWPORT ?? '1280x800').split('x').map(Number);
const phone = w < 700;
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce', ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) })).newPage();
const errors = [];
page.on('pageerror', (e) => /Transition was (skipped|aborted)/.test(e.message) || errors.push(e.message));
const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    errors.push(`${what}: ${String(e.message).split('\n')[0]}`);
  }
};
const tick = async (loc, on = true) => {
  if ((await loc.isChecked()) !== on) await loc.click();
  await loc.page().waitForFunction(([el, want]) => el.checked === want, [await loc.elementHandle(), on], { timeout: 10000 });
};
const tap = (loc) => (phone ? loc.tap({ timeout: 10000 }) : loc.click({ timeout: 10000 })).catch(() => loc.dispatchEvent('click'));

/** Select a hand card by name and fold its inspect panel into targeting, leaving focus on the page. */
async function select(page, name) {
  // under software GL a busy 3D frame loop can stall real input: fall back to a DOM click (the same handler)
  const card = page.locator('.hand .card.usable', { hasText: name }).first();
  // the card is playable again once the last spell resolved (an opponent's counter prompt is passed)
  for (let until = Date.now() + 60000; Date.now() < until && !(await card.count());) {
    await page
      .locator('.prompt')
      .getByRole('button', { name: /^Pass/ })
      .dispatchEvent('click', {}, { timeout: 500 })
      .catch(() => {});
    await page.waitForTimeout(500);
  }
  if (!(await card.count()))
    throw new Error(
      `${name} never became playable (${await page
        .locator('.hand .card')
        .allTextContents()
        .then((t) => t.join(' | '))})`,
    );
  // a busy software-GL frame can stall both real input and the re-render after a pass, and the hand re-renders
  // under the locator meanwhile: retry the click (real, then DOM) until the card is selected, its panel open or
  // already folded into targeting. A click toggles the selection, so each try waits long enough for a slow frame.
  const inspect = page.locator(`.card-inspect-title:has-text("${name}"), .target-chip:has-text("${name}")`);
  // A real click that Playwright reports as done can still be lost (the 3D board's drag handling takes the pointer on
  // a stalled frame): alternate real clicks with DOM clicks, so one lost path can't use up the whole window.
  for (let until = Date.now() + 90000, n = 0; Date.now() < until && !(await inspect.count()); n++) {
    await (n % 2 ? card.dispatchEvent('click', {}, { timeout: 5000 }) : card.click({ timeout: 10000 }).catch(() => card.dispatchEvent('click', {}, { timeout: 5000 }))).catch(() => {});
    await inspect
      .first()
      .waitFor({ timeout: 15000 })
      .catch(() => {});
  }
  if (!(await inspect.count()))
    throw new Error(
      `${name} could not be selected (${await page.evaluate(() =>
        JSON.stringify({
          hand: [...document.querySelectorAll('.hand .card')].map((c) => c.className),
          inspect: document.querySelector('.card-inspect')?.textContent?.slice(0, 80) ?? null,
          chip: document.querySelector('.target-chip')?.textContent ?? null,
          prompt: document.querySelector('.overlay .prompt')?.textContent?.slice(0, 80) ?? null,
        }),
      )})`,
    );
  const target = page.locator('.card-inspect .card-target');
  // the same for the button that folds the panel into targeting: it can go (the fold happened) while a click waits
  for (let until = Date.now() + 30000; Date.now() < until && (await target.isVisible().catch(() => false));) {
    await target
      .click({ timeout: 5000 })
      .catch(() => target.dispatchEvent('click', {}, { timeout: 2000 }))
      .catch(() => {});
    await target.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  }
  await page.evaluate(() => document.activeElement?.blur());
}

const VIEW3D = process.env.VIEW === '3d';
// CI's software GL is slow: longer waits there
const SLOW = Number(process.env.E2E_SLOW ?? (process.env.CI ? 3 : 1));
/** wait for `fn` (in the page), clicking `again` each time it hasn't happened yet: a tap during a slow frame can be lost */
const until = async (fn, arg, again, tries = 3) => {
  for (let i = 0; i < tries; i++) {
    if (
      await page.waitForFunction(fn, arg, { timeout: 10000 * SLOW }).then(
        () => true,
        () => false,
      )
    )
      return;
    if (i < tries - 1) await again();
  }
  throw new Error('timed out');
};
/** 3D: a world point on screen through the board camera (window.__wizwar3d, ?debug3d). */
const project = (p) =>
  page.evaluate((p) => {
    const w = window.__wizwar3d;
    const c = w.camera;
    c.updateMatrixWorld();
    const v = new c.position.constructor(p[0], p[1], p[2]).project(c);
    const r = w.gl.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }, p);
const board = () => page.evaluate(() => window.__wizwar3dBoard);
/** the point once the camera has stopped gliding (it frames what just happened) */
const steady = async (p) => {
  let at = await project(p);
  for (let i = 0; i < 40 * SLOW; i++) {
    await page.waitForTimeout(250);
    const next = await project(p);
    if (Math.abs(next.x - at.x) < 1 && Math.abs(next.y - at.y) < 1) return next;
    at = next;
  }
  return at;
};
let lastTap = null;
/** what a failed tap hit: the element under the point, the board's last pick and what it offered */
const why = async () =>
  JSON.stringify(
    await page.evaluate((at) => {
      const el = at && document.elementFromPoint(at.x, at.y);
      const w = window.__wizwar3d;
      const st = w?.r3f?.();
      const r = w?.gl.domElement.getBoundingClientRect();
      return {
        at,
        under: el && `${el.tagName}.${el.className}`,
        last: window.__wizwar3dLastTarget,
        board: window.__wizwar3dBoard,
        prompt: document.querySelector('.prompt, .toast')?.textContent,
        gesture: w?.gesture,
        size: st && { r3f: [st.size.left, st.size.top, st.size.width, st.size.height], dom: r && [r.left, r.top, r.width, r.height] },
        events: st && { enabled: st.events.enabled, hits: st.internal.initialHits.length, interaction: st.internal.interaction.length },
        seen: window.__ev3d,
      };
    }, lastTap),
  );
const click3d = async (p) => {
  const at = await steady(p);
  // what the canvas saw of each tap, for why()
  await page.evaluate(() => {
    if (window.__ev3d) return;
    window.__ev3d = [];
    for (const ty of ['pointerdown', 'pointerup', 'click'])
      addEventListener(ty, (e) => window.__ev3d.push(`${ty} ${e.target?.tagName} ${Math.round(e.clientX)},${Math.round(e.clientY)} t=${Math.round(performance.now())}`), true);
  });
  lastTap = at;
  const seen = await page.evaluate(() => window.__ev3d.length);
  if (phone) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  // Headless Chromium on software GL, with the runner loaded, can stop delivering mouse presses to the page while
  // moves still arrive: no pointerdown, mousedown or click reaches even the window, from Playwright or raw CDP, for
  // the rest of the run (wiz-war-gtjs; nothing in the page is inert, captured or in a transition). A press the page
  // never saw is then made in the page, the same pointer events the board's handlers take.
  await page.waitForTimeout(300);
  if ((await page.evaluate(() => window.__ev3d.length)) === seen)
    await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      const o = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, view: window };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...o, buttons: 1 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 }));
      el.dispatchEvent(new MouseEvent('click', { ...o, buttons: 0, detail: 1 }));
    }, at);
};
/** 3D: wait until the board is up and the camera has settled */
const settle = async () => {
  await page.locator('.board3d canvas').waitFor({ timeout: 60000 });
  await page
    .locator('.board3d-setup')
    .waitFor({ state: 'detached', timeout: 60000 })
    .catch(() => {});
  await page.waitForTimeout(1500);
};

await page.goto(`${base}/?view=${VIEW3D ? '3d&debug3d&deviceTier=high' : '2d'}`);
await check('host starts a Bestial Forces match', async () => {
  await page.getByRole('button', { name: 'Create match' }).click({ timeout: 20000 });
  await tick(page.getByRole('checkbox', { name: /Bestial Forces/ }));
  await page.getByRole('button', { name: 'Start match' }).click({ timeout: 20000 });
  await page.locator('.action-bar .end-turn').waitFor({ timeout: 60000 });
  if (VIEW3D) await settle();
});
if (VIEW3D) {
  await check('summon Grendel next to the wizard (3D)', async () => {
    await select(page, 'Summon Grendel');
    await page.waitForFunction(() => window.__wizwar3dBoard?.highlights.some((h) => h.startsWith('sq:')), null, { timeout: 20000 * SLOW });
    const sq = (await board()).highlights
      .find((h) => h.startsWith('sq:'))
      .slice(3)
      .split(',')
      .map(Number);
    await page.waitForTimeout(600);
    const at = [sq[0] + 0.5, 0, sq[1] + 0.5];
    await click3d(at);
    await until(
      () => window.__wizwar3dBoard?.creatures.length === 1,
      null,
      () => click3d(at),
    ).catch(async () => {
      throw new Error(`no creature: ${await why()}`);
    });
  });
  await check('tap the creature itself: it activates (3D)', async () => {
    const c = (await board()).creatures[0];
    // the board offers it once the summoning die has rolled
    await page.waitForFunction((id) => window.__wizwar3dBoard?.highlights.includes(`cr:${id}`), c.id, { timeout: 20000 * SLOW });
    const tapIt = async () => click3d(await page.evaluate((id) => window.__wizwar3d.cam.creature(id), c.id));
    await tapIt();
    await until((id) => window.__wizwar3dBoard?.acting === id, c.id, tapIt).catch(async () => {
      throw new Error(`not activated; last target ${JSON.stringify(await page.evaluate(() => window.__wizwar3dLastTarget))}`);
    });
  });
  await check('then a square: it moves (3D)', async () => {
    const before = (await board()).creatures[0].pos;
    const k = (await board()).moveSquares[0];
    if (!k) throw new Error('no square to move to');
    const [x, y] = k.split(',').map(Number);
    const go = () => click3d([x + 0.5, 0, y + 0.5]);
    await go();
    await until(
      (b) => {
        const p = window.__wizwar3dBoard?.creatures[0]?.pos;
        return p && (p.x !== b.x || p.y !== b.y);
      },
      before,
      go,
    ).catch(async () => {
      throw new Error(`did not move to ${k}; board ${JSON.stringify(await board())}; last target ${JSON.stringify(await page.evaluate(() => window.__wizwar3dLastTarget))}`);
    });
  });
  await check('Escape ends the activation (3D)', async () => {
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.__wizwar3dBoard?.acting, null, { timeout: 10000 * SLOW });
  });
} else {
  await check('summon Grendel next to the wizard', async () => {
    await select(page, 'Summon Grendel');
    await tap(page.locator('rect.sq.hl').first());
    await page.locator('[data-creature]').waitFor({ timeout: 20000 });
  });
  await check('the creature has a screen-reader name', async () => {
    const label = await page.locator('[data-creature]').getAttribute('aria-label');
    if (!/Grendel/.test(label ?? '') || !/life/.test(label ?? '')) throw new Error(`label: ${label}`);
  });
  await check('tap the creature, then a square: it moves', async () => {
    await tap(page.locator('[data-creature].hl'));
    const before = await page.locator('[data-creature] title').textContent();
    const to = page.locator('rect.sq.mv').first();
    await to.waitFor({ timeout: 10000 });
    await tap(to);
    await page.waitForFunction((b) => document.querySelector('[data-creature] title')?.textContent !== b, before, { timeout: 10000 });
  });
  await check('Escape ends the activation', async () => {
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-creature] .active-ring'), null, { timeout: 10000 });
  });
}
await browser.close();
if (errors.length) {
  console.error(`creatures${VIEW3D ? ' 3D' : ''}${phone ? ' (phone)' : ''}: FAIL\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`creatures${VIEW3D ? ' 3D' : ''}${phone ? ' (phone)' : ''}: ok`);
