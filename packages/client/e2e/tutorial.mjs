// Tutorial walkthroughs (specs/006-rules-reference US3, wiz-war-3e3.4.2.5), driven through the UI only: the menu
// entry, every lesson of the basic tutorial and of the advanced one (with the death in lesson 8 and the restart),
// the guide's bubble (Next, Why?, Skip, Leave with its confirmation), the highlights, the end screen's choices, and
// timing: no step may wait forever (each has a deadline, scripted opponents included) and the basic tutorial must
// finish in under 10 minutes (SC-004) at the normal pace. SHOTS=<dir> saves a screenshot per lesson.
// Usage: BASE=http://localhost:3000 node e2e/tutorial.mjs   (TUTORIAL=basic|advanced|expansions|both, VIEWPORT=1280x800, TOUCH=1, BROWSER=webkit, SAFE=59,34,
// LANG_TAG=pseudo|pseudo-rtl for the i18n soak, VIEW=3d: the Malefic Curses lesson on the 3D board)
import { contextOptions, launch } from './browser.mjs';
import { mkdirSync } from 'node:fs';
import { scan } from './scanText.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const which = process.env.TUTORIAL ?? 'both';
const shots = process.env.SHOTS ?? '';
/** LANG=pseudo or pseudo-rtl: the soak (npm run soak:i18n), checking every screen for English left and clipped text */
const lang = process.env.LANG_TAG ?? '';
const q = lang ? `&lang=${lang}` : '';
const tag = lang ? `${lang}-` : '';
const [vw, vh] = (process.env.VIEWPORT ?? '1280x800').split('x').map(Number);
/** The longest any step may take, scripted wizards' turns included. */
// CI runners are slower (software WebGL on 2 CPUs): the deadlines scale
const SLOW = Number(process.env.E2E_SLOW ?? (process.env.CI ? 3 : 1));
const STEP_MS = Number(process.env.STEP_MS ?? 45000 * SLOW);
if (shots) mkdirSync(shots, { recursive: true });

// BROWSER=webkit: Safari's engine (iPhone); SAFE=top,bottom: notch and home-indicator insets in px, which Playwright
// can't emulate, applied to the stage's --safe-* (as env(safe-area-inset-*) gives them under viewport-fit=cover).
// Chromium: a Mac has a GPU to hand (Metal); elsewhere (CI) software GL. E2E_GL=--use-angle=swiftshader runs a Mac like CI
const gl = process.env.E2E_GL ?? (process.platform === 'darwin' ? '--use-angle=metal' : '--use-gl=swiftshader');
const browser = await launch({ args: [gl, '--enable-webgl', '--ignore-gpu-blocklist'] });
const [safeTop, safeBottom] = (process.env.SAFE ?? '0,0').split(',').map(Number);
const errors = [];
const timings = [];

// the last presses and where they landed, and the guide's moves, for a failed step's report (a lost tap shows its target)
const track = (page) =>
  page.addInitScript(() => {
    window.__presses = [];
    for (const type of ['pointerdown', 'pointerup', 'click'])
      addEventListener(
        type,
        (e) => {
          const g = document.querySelector('.guide');
          const el = e.target instanceof Element ? e.target : null;
          const r = g?.getBoundingClientRect();
          const btn = el?.closest('button');
          const flags = g ? ['place', 'over', 'collapsed', 'folded'].map((k) => `${k}=${g.dataset[k] ?? '-'}`).join(' ') : '';
          window.__presses.push(
            `${type} ${el?.tagName}.${el?.getAttribute('class') ?? ''}${btn ? ` in ${btn.className}` : ''} @${Math.round(e.clientX)},${Math.round(e.clientY)} step=${g?.dataset.step} unplaced=${!!g?.hasAttribute('data-unplaced')} guide=${r ? `${Math.round(r.top)}-${Math.round(r.bottom)}` : '-'} ${flags} trusted=${e.isTrusted} t=${Math.round(performance.now())}`,
          );
          window.__presses.splice(0, window.__presses.length - 16);
        },
        true,
      );
    // where the guide was and when it moved (a tap lost to a guide that moved shows the move)
    window.__guide = [];
    let last = '';
    const watch = () => {
      const g = document.querySelector('.guide');
      const b = document.querySelector('.guide .guide-actions')?.getBoundingClientRect();
      const now = g
        ? `${g.dataset.step} ${g.dataset.place} ${g.hasAttribute('data-unplaced') ? 'unplaced ' : ''}${g.hasAttribute('data-collapsed') ? 'collapsed ' : ''}btns=${b ? `${Math.round(b.top)}-${Math.round(b.bottom)}` : '-'}`
        : '-';
      if (now !== last) window.__guide.push(`${now} t=${Math.round(performance.now())}`);
      window.__guide.splice(0, window.__guide.length - 10);
      last = now;
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });

async function open(path) {
  // TOUCH=1 on a phone size: touch, its pointer: coarse rules and sticky hover after a tap
  const phone = vw <= 600 && !!process.env.TOUCH;
  const page = await browser.newPage(contextOptions({ viewport: { width: vw, height: vh }, hasTouch: phone, isMobile: phone }));
  if (safeTop || safeBottom)
    await page.addInitScript(
      (css) => addEventListener('DOMContentLoaded', () => document.head.append(Object.assign(document.createElement('style'), { textContent: css }))),
      `.game.stage { --safe-top: ${safeTop}px !important; --safe-bottom: ${safeBottom}px !important; }`,
    );
  // the last presses and where they landed, for a failed step's report (a lost tap shows its target)
  await track(page);
  page.on('crash', () => errors.push(`the page crashed (${path})`));
  // WebKit reports the benign "ResizeObserver loop" notice as a page error (wiz-war-6rm)
  page.on('pageerror', (e) => !/^ResizeObserver loop/.test(e.message) && errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|^ResizeObserver loop/.test(m.text()) && errors.push(m.text()));
  await page.goto(`${base}${path}${q}`);
  return page;
}

const shot = async (page, name) => {
  // no card zoom from a mouse left resting on the hand
  await page.mouse.move(1, 1);
  await page.waitForTimeout(150);
  if (lang) errors.push(...(await scan(page, `[${lang}] ${name}`)));
  if (shots) await page.screenshot({ path: `${shots}/${tag}${name}.png` });
};

/** Wait for a lesson (by step id) within the step deadline, and record how long it took. */
async function lesson(page, id, t0) {
  const start = Date.now();
  await page.locator(`.guide[data-step="${id}"]`).waitFor({ timeout: STEP_MS });
  timings.push({ id, ms: Date.now() - start, at: Date.now() - t0 });
}
const myTurn = (page) => page.locator('[data-tutorial="endMoveCast"]').waitFor({ timeout: STEP_MS });
const key = async (page, ...keys) => {
  for (const k of keys) {
    await page.keyboard.press(k);
    await page.waitForTimeout(250);
  }
};
const ARROW = { N: 'ArrowUp', S: 'ArrowDown', E: 'ArrowRight', W: 'ArrowLeft' };
const walk = (page, dirs) => key(page, ...dirs.map((d) => ARROW[d]));
/**
 * Press a button in the guide's bubble. The bubble folds away by itself once its line is said (wiz-war-49z) or when
 * it crowds a phone (830.7.5.18), so it may fold between finding the button and pressing it: then the speech button
 * opens it again, and opened by the player it stays open for the rest of the line (wiz-war-gm1, 830.7.5.21). Any
 * other failure is real.
 */
async function press(page, sel) {
  for (let i = 0; i < 2; i++) {
    if (await page.locator('.guide[data-collapsed]').count()) {
      await page.locator('.guide .guide-bubble-toggle').click();
    }
    const err = await page
      .locator(sel)
      .click({ timeout: 5000 * SLOW })
      .then(
        () => null,
        (e) => e,
      );
    if (!err) return;
    if (i || !(await page.locator('.guide[data-collapsed]').count())) throw err;
  }
}
const next = (page) => press(page, '.guide-next');
/** Leave and confirm; the dialog may have folded once said (wiz-war-7et), so open it first. */
async function leave(page) {
  for (let i = 0; i < 3; i++) {
    await press(page, '.guide-leave');
    if (
      await page
        .locator('.guide-leave-confirm')
        .waitFor({ timeout: 3000 })
        .then(
          () => true,
          () => false,
        )
    )
      break;
  }
  await page.locator('.guide-leave-confirm').click();
}
/** Every action-bar button is the top element at its centre, on screen: never under the fanned hand (wiz-war-89z). */
async function onTop(page, what) {
  // a few tries: the guide may still be gliding out of the way
  let bad = [];
  for (let i = 0; i < 8 && (i === 0 || bad.length); i++) {
    if (i) await page.waitForTimeout(250);
    bad = await page.evaluate(() =>
      [...document.querySelectorAll('.action-bar button')].flatMap((b) => {
        const r = b.getBoundingClientRect();
        const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
        const top = document.elementFromPoint(x, y);
        return b.contains(top) && r.bottom <= innerHeight && r.top >= 0 ? [] : [`${b.textContent} under ${top?.className}`];
      }),
    );
  }
  if (bad.length) throw new Error(`${what} at ${vw}x${vh}: ${bad.join('; ')}`);
}
const endMove = async (page) => {
  await onTop(page, 'End Move & Cast');
  await page.locator('[data-tutorial="endMoveCast"]').click();
};
let draws = 0;
const draw = async (page) => {
  await page.locator('[data-tutorial="draw"]').first().waitFor({ timeout: STEP_MS });
  await page.waitForTimeout(400);
  await onTop(page, 'the Draw choices');
  await shot(page, `draw-${++draws}`);
  await page.locator('[data-tutorial="draw"]').first().click();
};
const hand = (page, def) => page.locator(`.hand [data-def="${def}"]`).first();
/** Tap a card in hand where it shows: on a phone the fan overlaps each card's middle with the next one. */
async function pick(page, def) {
  const card = hand(page, def);
  await card.waitFor();
  const sel = `.hand [data-def="${def}"]`;
  // no other card held up by the pointer: a lifted neighbour covers the strip of this one that shows in the fan
  await page.mouse.move(2, Math.round((page.viewportSize()?.height ?? 600) / 2));
  await page.waitForTimeout(250);
  // a point where the card is on top, once the card and what lies over the hand have held still: a point measured
  // while something moved (a card still dealing in, a bar or panel arriving over the hand) was pressed on whatever
  // came there instead, End move & cast three times over in wiz-war-d7zq
  const spot = async () => {
    let last = '';
    for (let i = 0; i < 40; i++) {
      const at = await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        // the middle of the card's visible strip on that row, with room round it, not its edge: a tilted card's edge
        // (the first card's, at the screen's edge) slid off the finger as the card lifted under the press (wiz-war-qvys)
        for (let f = 0.5; f > 0.1; f -= 0.05) {
          const row = [];
          for (let g = 0.1; g < 0.95; g += 0.1) {
            const [x, y] = [Math.round(r.left + r.width * g), Math.round(r.top + r.height * f)];
            const on = (dx, dy) => el.contains(document.elementFromPoint(x + dx, y + dy));
            if (on(0, 0) && on(-8, 0) && on(8, 0) && on(0, -8) && on(0, 8)) row.push({ x, y });
          }
          if (row.length) return { ...row[Math.floor(row.length / 2)], box: [r.left, r.top, r.width, r.height].map(Math.round).join(',') };
        }
        // a narrow strip: any point on it
        for (let f = 0.5; f > 0.1; f -= 0.05)
          for (let g = 0.1; g < 0.95; g += 0.1) {
            const [x, y] = [Math.round(r.left + r.width * g), Math.round(r.top + r.height * f)];
            if (el.contains(document.elementFromPoint(x, y))) return { x, y, box: [r.left, r.top, r.width, r.height].map(Math.round).join(',') };
          }
        return { box: 'covered' };
      }, sel);
      if (!at) return null;
      const now = JSON.stringify(at);
      if (at.x !== undefined && now === last) return at;
      last = now;
      await page.waitForTimeout(120);
    }
    throw new Error(`${def}: the card never held still with a part of it on top`);
  };
  // the press must land on the card: one that lands on something else is reported, not repeated on it. The pointer
  // rests on the card first, as a hand does: the hover lift moves the card, and a press made as it moved released
  // off it (wiz-war-d7zq)
  const tap = async () => {
    let at = await spot();
    if (!at) return;
    await page.mouse.move(at.x, at.y);
    at = (await spot()) ?? at;
    await page.evaluate((sel) => {
      window.__pickHit = 'nothing';
      addEventListener('click', (e) => (window.__pickHit = e.target instanceof Element && e.target.closest(sel) ? '' : `${e.target?.tagName}.${e.target?.getAttribute?.('class') ?? ''}`), {
        capture: true,
        once: true,
      });
    }, sel);
    await page.mouse.click(at.x, at.y);
    const hit = await page.evaluate(() => window.__pickHit);
    if (hit) throw new Error(`${def}: the tap at ${at.x},${at.y} landed on ${hit}, not the card`);
  };
  await tap();
  // WebKit (touch): a tap while the hand still deals in can miss the card; tap again until something answers it
  // (selected, an action panel, or the card gone from the hand) (wiz-war-6rm)
  const answered = () =>
    page.evaluate((sel) => {
      const el = document.querySelector(sel);
      return !el || el.classList.contains('selected') || !!document.querySelector('.card-inspect, [role="dialog"]');
    }, sel);
  for (let i = 0; i < 2; i++) {
    await page.waitForTimeout(700);
    if (await answered()) break;
    await tap();
  }
}
/**
 * The guide (its bubble, buttons and speech toggle), open or folded, settles clear of the target you must click and
 * of your wizard, in both reading directions (wiz-war-830.7.5.18). Faded over a click its bubble lets clicks through, so
 * then only its buttons count (on a desktop the faded guide is not checked).
 */
async function guideClear(page, target) {
  let hit = '';
  for (let i = 0; i < 20; i++) {
    hit = await page.evaluate((sel) => {
      const g = document.querySelector('.guide');
      if (!g || (innerWidth > 600 && g.hasAttribute('data-over'))) return '';
      // faded over a click (data-over), the bubble lets clicks through: then only its buttons count
      const parts = [
        ...g.querySelectorAll(
          g.hasAttribute('data-over') ? '.guide-actions .ui-btn, .guide-bubble-toggle' : '.guide-bubble:not([hidden]), .guide-actions .ui-btn, .guide-bubble-toggle, .guide-portrait',
        ),
      ].map((e) => e.getBoundingClientRect());
      // your wizard too on a phone (elsewhere the guide only keeps off it when some corner allows)
      for (const s of innerWidth > 600 ? [sel] : [sel, '.board-wrap [data-player="you"]']) {
        const t = document.querySelector(s)?.getBoundingClientRect();
        if (!t || !t.width) continue;
        const [x, y] = [t.left + t.width / 2, t.top + t.height / 2];
        if (parts.some((r) => r.width && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) return s;
      }
      return '';
    }, target);
    if (!hit) return;
    await page.waitForTimeout(250);
  }
  if (shots) await page.screenshot({ path: `${shots}/${tag}guide-over.png` });
  throw new Error(`the guide covers ${hit} while you aim at ${target}`);
}
/**
 * Tap the first `sel` at its centre once it is the top element there. The guide glides off a panel that just opened
 * under it, and a forced click in the meantime pressed the guide's Skip instead (wiz-war-3cm).
 */
async function tapClear(page, sel) {
  const loc = page.locator(sel).first();
  await loc.waitFor({ timeout: 10000 * SLOW });
  for (let i = 0; ; i++) {
    const r = await loc.boundingBox();
    const [x, y] = r ? [r.x + r.width / 2, r.y + r.height / 2] : [0, 0];
    if (r && (await page.evaluate(([x, y, sel]) => !!document.elementFromPoint(x, y)?.closest(sel), [x, y, sel]))) return page.mouse.click(x, y);
    if (i > 40) throw new Error(`${sel} stays covered by ${await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className, [x, y])}`);
    await page.waitForTimeout(100);
  }
}
/** Select a card in hand and aim it at a board target (a wizard, a square or an edge). */
async function cast(page, def, target, { energy } = {}) {
  await pick(page, def);
  if (energy) await page.locator('.card-inspect .chip, [role="dialog"] .chip').filter({ hasText: energy }).first().click();
  const aim = page.locator('.card-target');
  if (target) {
    if (
      await aim.waitFor({ timeout: 3000 * SLOW }).then(
        () => true,
        () => false,
      )
    )
      await tapClear(page, '.card-target');
    await page.waitForTimeout(400);
    // a thin SVG edge line can read as "not visible" to Playwright: click its centre, once nothing covers it
    const loc = page.locator(target).first();
    await loc.waitFor({ state: 'attached', timeout: 10000 });
    await guideClear(page, target);
    // the board pans and zooms to frame the target as aiming starts: tap it once it holds still, or the tap lands
    // where it was (wiz-war-8230: a tap on the screen's background, then the lesson waited forever)
    let was = null;
    for (let i = 0; i < 20; i++) {
      const b = await loc.boundingBox();
      if (b && was && Math.abs(b.x - was.x) < 1 && Math.abs(b.y - was.y) < 1 && Math.abs(b.width - was.width) < 1) break;
      was = b;
      await page.waitForTimeout(150);
    }
    for (let i = 0; ; i++) {
      const r = await loc.boundingBox();
      const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
      const free = await page.evaluate(([x, y, sel]) => !!document.elementFromPoint(x, y)?.closest(sel), [x, y, target]);
      if (free) {
        await page.mouse.click(x, y);
        // still aiming after a slow frame: the tap went to what was under it a moment before (the board moving, the
        // screen behind it): aim again
        const aimed = await page
          .locator('.target-chip')
          .waitFor({ state: 'detached', timeout: 3000 * SLOW })
          .then(
            () => true,
            () => false,
          );
        if (aimed || i >= 2) break;
        continue;
      }
      if (i > 40 && shots) await page.screenshot({ path: `${shots}/${tag}covered.png` });
      if (i > 40) throw new Error(`${target} stays covered by ${await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className, [x, y])}`);
      await page.waitForTimeout(250);
    }
  } else {
    await tapClear(page, '.card-action');
  }
}
/** Counter in the respond prompt with a card. */
async function counter(page, def) {
  await page.locator(`.prompt [data-def="${def}"]`).first().click();
  // a counter with several targets asks which: the first (the spell, or yourself)
  await page.waitForTimeout(200);
  const v = page.locator('.prompt .respond-step .menu-item');
  if (await v.count()) await v.first().click();
  await page.locator('.prompt .respond-confirm').click();
}
const pass = (page) => page.locator('.prompt .ui-btn').last().click();
const promptUp = (page) => page.locator('.prompt').waitFor({ timeout: STEP_MS });
async function highlighted(page, what) {
  // the step lights something up: rings over a dimmed backdrop that doesn't take clicks
  await page.locator('.guide-highlights .guide-ring').first().waitFor({ timeout: 20000 });
  const pe = await page.locator('.guide-highlights').evaluate((el) => getComputedStyle(el).pointerEvents);
  if (pe !== 'none') throw new Error(`${what}: the highlight layer takes clicks (${pe})`);
}

/** VIEW=3d: the Malefic Curses lesson on the 3D board (the default view), with the 2D hint kept away. */
const VIEW3D = process.env.VIEW === '3d';
/**
 * A board square's centre on screen (VIEW=3d): projected through the 3D camera (window.__wizwar3d), for a square
 * {x, y}. Null when the 3D camera isn't up.
 */
const boardPoint = (page, sq) =>
  page.evaluate(
    ([x, y]) => {
      const w = window.__wizwar3d;
      if (!w) return null;
      const c = w.camera;
      c.updateMatrixWorld();
      const mul = (m, v) => [0, 1, 2, 3].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] * v[3]);
      const v = mul(c.projectionMatrix.elements, mul(c.matrixWorldInverse.elements, [x + 0.5, 0, y + 0.5, 1]));
      const r = w.gl.domElement.getBoundingClientRect();
      return { x: r.left + ((v[0] / v[3] + 1) / 2) * r.width, y: r.top + ((1 - v[1] / v[3]) / 2) * r.height };
    },
    [sq.x, sq.y],
  );
/** A board target, in the view in use: a square {x, y} or a wizard by id; a CSS selector in 2D, a point in 3D. */
async function boardTarget(page, t) {
  if (!VIEW3D) return t.player ? `.board-wrap [data-player="${t.player}"]` : `.board-wrap [data-sq="${t.x},${t.y}"]`;
  const pos = t.player ? await page.evaluate((id) => window.__wizwar3d?.cam?.wizard(id), t.player) : [t.x + 0.5, 0, t.y + 0.5];
  return pos ? { point: await boardPoint(page, { x: pos[0] - 0.5, y: pos[2] - 0.5 }) } : { point: null };
}
/**
 * What the step asks you to use is lit, not under the guide's dim, and is the top element at its centre so a tap
 * reaches it (wiz-war-w4g0): with highlights up, its centre must sit inside a ring's hole. `sel` is a CSS selector,
 * or (3D board) { point } on the board's canvas. Returns the point to tap.
 */
async function usable(page, sel, what) {
  let res = { bad: '' };
  for (let i = 0; i < 24 && (i === 0 || res.bad); i++) {
    if (i) await page.waitForTimeout(250);
    // the 3D camera glides to the step's focus: project again each time
    if (typeof sel !== 'string' && sel.sq) sel = { ...sel, ...(await boardTarget(page, sel.sq)) };
    res = await page.evaluate((sel) => {
      let at = null;
      if (typeof sel === 'string') {
        const el = [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().width);
        if (!el) return { bad: `${sel} not shown` };
        const r = el.getBoundingClientRect();
        // a card in the fanned hand shows a strip: its visible middle, else its centre
        for (let f = 0.5; f > 0.1 && !at; f -= 0.05)
          for (let g = 0.1; g < 0.95 && !at; g += 0.1) {
            const [x, y] = [r.left + r.width * g, r.top + r.height * f];
            if (el.contains(document.elementFromPoint(x, y))) at = [x, y];
          }
        if (!at) return { bad: `${sel} is covered by ${document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.className}` };
      } else {
        if (!sel.point) return { bad: 'no 3D camera' };
        at = [sel.point.x, sel.point.y];
        const top = document.elementFromPoint(at[0], at[1]);
        if (top?.tagName !== 'CANVAS') return { bad: `the board point is covered by ${top?.tagName}.${top?.getAttribute('class')}` };
      }
      const [x, y] = at;
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return { bad: 'off screen' };
      const dim = document.querySelector('.guide-highlights .guide-dim');
      if (!dim || getComputedStyle(dim).opacity === '0') return { bad: '', at };
      const holes = [...document.querySelectorAll('.guide-highlights .guide-ring')].map((h) => h.getBoundingClientRect());
      return holes.some((h) => x >= h.left && x <= h.right && y >= h.top && y <= h.bottom) ? { bad: '', at } : { bad: `under the dim at ${Math.round(x)},${Math.round(y)}` };
    }, sel);
  }
  if (res.bad && shots) await page.screenshot({ path: `${shots}/${tag}dimmed-${what.replace(/[^\w-]+/g, '-')}.png` });
  if (res.bad) throw new Error(`${what} at ${vw}x${vh}${VIEW3D ? ' (3D)' : ''}: ${res.bad}`);
  return res.at;
}
/** Tap a board target once it's usable (2D: its element; 3D: its projected point). */
async function tapBoard(page, t, what) {
  if (!VIEW3D) {
    await guideClear(page, await boardTarget(page, t));
    await usable(page, await boardTarget(page, t), what);
    return page
      .locator(await boardTarget(page, t))
      .first()
      .click({ force: true });
  }
  // the camera glides to each step's focus: tap once it has stopped, where the square is then
  let prev = await usable(page, { sq: t }, what);
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(250);
    const now = await usable(page, { sq: t }, what);
    const still = Math.abs(now[0] - prev[0]) < 1 && Math.abs(now[1] - prev[1]) < 1;
    prev = now;
    if (still) break;
  }
  return page.mouse.click(prev[0], prev[1]);
}

async function basic() {
  const page = await open('/?view=2d');
  // the menu's Tutorial entry
  await page.locator('.menu-buttons .ui-btn').nth(1).click();
  await page.locator('.tutorial-menu').waitFor({ timeout: 20000 });
  await shot(page, 'basic-00-menu');
  await page.locator('[data-tutorial-id="basic"] .ui-btn').click();
  const t0 = Date.now();
  await lesson(page, 'welcome', t0);
  if (new URL(page.url()).pathname !== '/tutorial/basic') throw new Error(`url ${page.url()}`);
  // the bubble is announced and Next has focus
  await page.locator('.guide [role="status"]', { hasText: '11' }).waitFor({ timeout: 15000 * SLOW });
  // (or, once the words have folded on a slow runner, the speech button that opens them again: focus is never dropped)
  if (!(await page.locator('.guide-next, .guide[data-collapsed] .guide-bubble-toggle').evaluateAll((els) => els.includes(document.activeElement)))) throw new Error('Next is not focused');
  await highlighted(page, 'welcome');
  await shot(page, 'basic-01-welcome');
  // wiz-war-49z: once said (no voice here: its reading time) the words fold away; Next, the highlights and the
  // speech button stay, on screen and off the lit targets, and the button opens the words again
  {
    await page.locator('.guide[data-collapsed]').waitFor({ timeout: 25000 * SLOW });
    if (await page.locator('.guide .guide-say').isVisible()) throw new Error('collapse: the words still show');
    const toggle = page.locator('.guide .guide-bubble-toggle');
    if ((await toggle.getAttribute('aria-expanded')) !== 'false') throw new Error('collapse: the speech button is not aria-expanded=false');
    if (!(await page.locator('.guide-highlights .guide-ring').count())) throw new Error('collapse: the highlights went away');
    const vps = page.viewportSize();
    // wiz-war-7et: the whole dialog hides; only the speech button stays
    for (const sel of ['.guide .guide-bubble', '.guide-title', '.guide-next', '.guide-skip', '.guide-leave']) if (await page.locator(sel).isVisible()) throw new Error(`collapse: ${sel} still shows`);
    if ((await toggle.getAttribute('aria-controls')) !== 'guide-dialog') throw new Error('collapse: aria-controls is not the dialog');
    {
      const b = await toggle.boundingBox();
      if (!b || b.y < 0 || b.y + b.height > vps.height + 1 || b.x < 0 || b.x + b.width > vps.width + 1) throw new Error('collapse: the speech button is not on screen');
    }
    await shot(page, 'basic-01b-collapsed');
    await toggle.click();
    if (!(await page.locator('.guide .guide-say').isVisible())) throw new Error('collapse: the speech button did not open the words');
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') throw new Error('collapse: reopened, but aria-expanded is not true');
    if (!(await page.locator('.guide-next').isVisible())) throw new Error('collapse: reopening did not bring Next back');
  }
  // Why? opens the rules over the tutorial, and closing them comes back to the same lesson
  await page.locator('.guide-why').click();
  await page
    .locator('.rules-body h2')
    .first()
    .waitFor({ timeout: 15000 })
    .catch(async (e) => {
      // wiz-war-3ctg: seen once in webkit-phone; say where the page was and what it showed
      const seen = await page
        .evaluate(
          () =>
            `${location.pathname} main: ${document.querySelector('main')?.className} h2s: ${[...document.querySelectorAll('h2')].map((h) => h.className + ':' + h.textContent).join('|')} loading: ${!!document.querySelector('.loading')}`,
        )
        .catch(() => 'page gone');
      throw new Error(`${e.message}\nafter Why?: ${seen}`);
    });
  await page.goBack();
  await lesson(page, 'welcome', t0);
  // Leave asks first
  await press(page, '.guide-leave');
  await page.locator('dialog.ui-dialog[open]').waitFor({ timeout: 5000 * SLOW });
  await shot(page, 'basic-01b-leave');
  await page.locator('dialog[open] .ui-btn:not(.guide-leave-confirm)').click();
  await next(page);

  await lesson(page, 'move', t0);
  await highlighted(page, 'move');
  await shot(page, 'basic-02-move');
  await walk(page, ['E', 'S', 'E']);

  await lesson(page, 'endPhase', t0);
  await shot(page, 'basic-03-endPhase');
  await endMove(page);
  await draw(page);

  // Grimbald walks over (paced) and casts Zot!
  await lesson(page, 'counter', t0);
  await promptUp(page);
  await shot(page, 'basic-04-counter');
  await counter(page, 'conjuring-shield');

  await lesson(page, 'attack', t0);
  await myTurn(page);
  await shot(page, 'basic-05-attack');
  await cast(page, 'elemental-fireball', '.board-wrap [data-player="grimbald"]');

  await lesson(page, 'treasure', t0);
  await shot(page, 'basic-06-treasure');
  await walk(page, ['S']);
  await page.locator('[data-tutorial="pickUp"]').click();

  // after the pickup the guide asks you to end your turn and waits for it (wiz-war-n8h)
  await lesson(page, 'endTurn', t0);
  await shot(page, 'basic-06b-endTurn');
  await page.waitForTimeout(1500);
  if ((await page.locator('.guide').getAttribute('data-step')) !== 'endTurn') throw new Error('endTurn: the guide moved on before the turn ended');
  await draw(page);

  await lesson(page, 'energy', t0);
  await shot(page, 'basic-07-energy');
  await myTurn(page);
  await cast(page, 'cantrip-create-wall', '.board-wrap [data-edge="h:4,3"]');

  await lesson(page, 'items', t0);
  await shot(page, 'basic-08-items');
  await cast(page, 'alchemy-speedstone');

  await lesson(page, 'home', t0);
  await shot(page, 'basic-09-home');
  await walk(page, ['N', 'W', 'N']);
  await endMove(page);
  await draw(page);
  await myTurn(page);
  await walk(page, ['W']);
  await page.locator('[data-tutorial="drop"]').click();

  // the end screen: three choices, the first focused; the game's own end screen stays hidden
  await page.locator('.guide-end').waitFor({ timeout: STEP_MS });
  timings.push({ id: 'next', ms: 0, at: Date.now() - t0 });
  const choices = await page.locator('.guide-end [data-choice]').evaluateAll((els) => els.map((e) => e.getAttribute('data-choice')));
  if (choices.join() !== 'advanced,match,rules') throw new Error(`choices ${choices}`);
  if (await page.locator('.endgame').count()) throw new Error('the match end screen shows over the tutorial');
  await shot(page, 'basic-10-end');
  const total = Date.now() - t0;
  console.log(`basic: ${Math.round(total / 1000)}s`);
  if (total > 10 * 60 * 1000) throw new Error(`basic tutorial took ${Math.round(total / 1000)}s (SC-004: under 10 minutes)`);
  // Advanced tutorial goes straight on
  await page.locator('.guide-end [data-choice="advanced"]').click();
  await page.locator('.guide[data-step="welcome"]').waitFor({ timeout: 15000 });
  if (new URL(page.url()).pathname !== '/tutorial/advanced') throw new Error(`url ${page.url()}`);
  // and the menu now marks Basic finished
  await leave(page);
  await page.locator('.menu-buttons .ui-btn').nth(1).click();
  await page.locator('[data-tutorial-id="basic"] .tag').waitFor({ timeout: 5000 * SLOW });
  await page.close();
}

async function advanced() {
  const page = await open('/tutorial/advanced?view=2d');
  const t0 = Date.now();
  await lesson(page, 'welcome', t0);
  await shot(page, 'advanced-01-welcome');
  await next(page);

  await lesson(page, 'boost', t0);
  await shot(page, 'advanced-02-boost');
  await pick(page, 'elemental-energy-4');
  await tapClear(page, '.card-action');
  await walk(page, ['S', 'S', 'E', 'E']);

  await lesson(page, 'portal', t0);
  await shot(page, 'advanced-03-portal');
  await walk(page, ['S']);

  await lesson(page, 'durations', t0);
  await shot(page, 'advanced-04-durations');
  await cast(page, 'thaumaturgy-invisible', '.board-wrap [data-player="you"]');
  await endMove(page);
  await draw(page);

  await lesson(page, 'evade', t0);
  await myTurn(page);
  await shot(page, 'advanced-05-evade');
  await endMove(page);
  await draw(page);
  await promptUp(page);
  await counter(page, 'thaumaturgy-invisible');
  await promptUp(page).catch(() => {});
  if (await page.locator('.prompt').count()) await pass(page);

  await lesson(page, 'opponents', t0);
  await myTurn(page);
  await shot(page, 'advanced-06-opponents');
  await walk(page, ['E', 'W']);
  await endMove(page);

  await lesson(page, 'infighting', t0);
  await shot(page, 'advanced-07-infighting');
  await draw(page);

  // the ambush: let it through, fall, and try again from just before it
  await lesson(page, 'ambush', t0);
  await promptUp(page);
  await shot(page, 'advanced-08-ambush');
  // passing is held once with the guide's "not yet" hint (wiz-war-3e3.4.2.10); the second press goes ahead
  await pass(page);
  await page.locator('.guide-hint').waitFor({ timeout: 5000 * SLOW });
  await page.waitForTimeout(700);
  await pass(page);
  await page.locator('.guide[data-fallen]').waitFor({ timeout: STEP_MS });
  if (!(await page.locator('.guide-next, .guide[data-collapsed] .guide-bubble-toggle').evaluateAll((els) => els.includes(document.activeElement)))) throw new Error('Try again is not focused');
  await shot(page, 'advanced-08b-fallen');
  await next(page);
  await lesson(page, 'ambush', t0);
  if (await page.locator('.guide[data-fallen]').count()) throw new Error('still fallen after Try again');
  await promptUp(page);
  await counter(page, 'thaumaturgy-full-shield');

  await lesson(page, 'win', t0);
  await myTurn(page);
  await shot(page, 'advanced-09-win');
  await cast(page, 'elemental-fireball', '.board-wrap [data-player="morwen"]');

  await page.locator('.guide-end').waitFor({ timeout: STEP_MS });
  const choices = await page.locator('.guide-end [data-choice]').evaluateAll((els) => els.map((e) => e.getAttribute('data-choice')));
  if (choices.join() !== 'match,rules') throw new Error(`choices ${choices}`);
  await shot(page, 'advanced-10-end');
  console.log(`advanced: ${Math.round((Date.now() - t0) / 1000)}s`);
  // Play a match: back to the menu
  await page.locator('.guide-end [data-choice="match"]').click();
  await page.locator('main.lobby').waitFor({ timeout: 15000 });
  await page.close();
}

/** Skip goes on without doing the lesson; the reduced-motion guide holds still and its rings don't pulse. */
async function skipAndMotion() {
  const ctx = await browser.newContext(contextOptions({ viewport: { width: vw, height: vh }, reducedMotion: 'reduce' }));
  const page = await ctx.newPage();
  await track(page);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/tutorial/basic?view=2d${q}`);
  await page.locator('.guide[data-step="welcome"]').waitFor({ timeout: 20000 });
  // the deadlines scale with the runner (a Next pressed while the welcome is still settling is pressed again)
  for (let i = 0; ; i++) {
    await next(page);
    const moved = await page
      .locator('.guide[data-step="move"]')
      .waitFor({ timeout: 5000 * SLOW })
      .then(
        () => true,
        () => false,
      );
    if (moved) break;
    if (i >= 2) throw new Error('Next did not move on from the welcome');
  }
  const anim = await page
    .locator('.guide-ring')
    .first()
    .evaluate((el) => getComputedStyle(el).animationName);
  if (anim !== 'none') throw new Error(`rings pulse under reduced motion (${anim})`);
  await press(page, '.guide-skip');
  await page.locator('.guide[data-step="endPhase"]').waitFor({ timeout: 5000 * SLOW });
  await ctx.close();
}

/**
 * Choosing your tutor (wiz-war-3e3.4.2.9.3): the picker on the Tutorial sheet (both portraits, a hello with lip sync
 * in that guide's voice), then a lesson with each guide: the Moon aunt chosen in the picker, the Star sage chosen
 * back in Settings > Gameplay. Each loads its own model and voice lines; the choice is remembered on this device.
 */
async function guides() {
  const page = await open('/?view=2d');
  const requests = [];
  page.on('request', (r) => requests.push(new URL(r.url()).pathname));
  const fetched = (re) => requests.some((u) => re.test(u));
  await page.locator('.menu-buttons .ui-btn').nth(1).click();
  const picker = page.locator('.guide-picker');
  await picker.waitFor({ timeout: 20000 });
  if ((await picker.locator('.guide-option').count()) !== 2) throw new Error('the picker does not show both guides');
  if ((await picker.getAttribute('data-guide')) !== 'guide') throw new Error('the Star sage is not the default guide');
  await page.locator('.guide-option[data-guide="guide-moon"] .guide-option-portrait canvas').waitFor({ timeout: 20000 });
  // her model drawn (its first frame builds its shaders, which would hold up the mouth's first samples)
  await page
    .locator('.guide-option[data-guide="guide-moon"] .guide-wizard[data-ready]')
    .waitFor({ timeout: 20000 * SLOW })
    .catch(() => {});
  await shot(page, 'guides-01-picker');
  // hello from the Moon aunt: her voice's lip sync, and the mouth moves. Everything is recorded from before the click
  // (a short line on a slow runner can end between two samples): the mouth shapes, the line starting, being voiced
  await page.evaluate(() => {
    const rec = { shapes: [], started: false, voiced: false, said: false };
    window.__hello = rec;
    const opt = document.querySelector('.guide-option[data-guide="guide-moon"]');
    const look = () => {
      const portrait = opt.querySelector('.guide-option-portrait');
      const v = portrait?.getAttribute('data-viseme');
      if (v && !rec.shapes.includes(v)) rec.shapes.push(v);
      if (portrait?.getAttribute('data-line') === 'playing') rec.started = true;
      const say = opt.querySelector('.guide-option-say');
      if (say) rec.said = true;
      if (say?.hasAttribute('data-voiced')) rec.voiced = true;
    };
    new MutationObserver(look).observe(opt, { subtree: true, childList: true, attributes: true });
  });
  await page.locator('.guide-option[data-guide="guide-moon"] .guide-hello').click();
  await page.waitForFunction(() => window.__hello.said, null, { timeout: 15000 * SLOW });
  if (!lang) {
    // her line starts (its lip sync loaded, the mouth clock running), then the mouth moves through it
    await page.waitForFunction(() => window.__hello.started, null, { timeout: 20000 * SLOW });
    await page.waitForFunction(() => window.__hello.shapes.length >= 3, null, { timeout: 20000 * SLOW }).catch(() => {});
    const rec = await page.evaluate(() => window.__hello);
    if (!rec.voiced) throw new Error('the Moon aunt has no hello in English');
    if (rec.shapes.length < 3) throw new Error(`the Moon aunt's mouth did not move: ${rec.shapes}`);
    if (!fetched(/voice\/en\/guide-moon\/tutorial\.basic\.welcome\.say-.*\.lipsync\.json$/)) throw new Error('her lip sync was not loaded');
  }
  await shot(page, 'guides-02-hello');
  // stop it if it's still speaking (Stop), not start it again
  if (await page.locator('.guide-option[data-guide="guide-moon"][data-speaking]').count()) await page.locator('.guide-option[data-guide="guide-moon"] .guide-hello').click();
  // choose her (the radio) and start: her model and her lines
  await page.locator('.guide-option[data-guide="guide-moon"] input[type="radio"]').check();
  await page.locator('[data-tutorial-id="basic"] .ui-btn').click();
  await page.locator('.guide[data-step="welcome"][data-guide="guide-moon"]').waitFor({ timeout: STEP_MS });
  await page.waitForTimeout(1500);
  await page.locator('.guide .guide-wizard[data-model="guide-moon"] canvas').waitFor({ timeout: 20000 });
  if (!lang && (await page.locator('.guide').getAttribute('data-recorded')) === null) throw new Error('the welcome is not voiced by the Moon aunt');
  if (!lang && !fetched(/voice\/en\/guide-moon\/tutorial\.basic\.welcome\.say/)) throw new Error('the welcome did not use her lines');
  await shot(page, 'guides-03-moon-welcome');
  await next(page);
  await lesson(page, 'move', Date.now());
  await walk(page, ['E', 'S', 'E']);
  await lesson(page, 'endPhase', Date.now());
  // back to the Star sage in Settings > Gameplay; remembered after a reload
  await leave(page);
  await page.locator('main.lobby').waitFor({ timeout: 15000 });
  await page.keyboard.press('o');
  await page.locator('dialog[open] [role="tab"]').nth(2).click();
  const select = page.locator('dialog[open] select').first();
  if ((await select.inputValue()) !== 'guide-moon') throw new Error('Settings does not show the Moon aunt chosen');
  await shot(page, 'guides-04-settings');
  await select.selectOption('guide');
  await page.keyboard.press('Escape');
  requests.length = 0;
  await page.goto(`${base}/tutorial/basic?view=2d${q}`);
  await page.locator('.guide[data-step="welcome"][data-guide="guide"]').waitFor({ timeout: STEP_MS });
  await page.waitForTimeout(1500);
  await page.locator('.guide .guide-wizard[data-model="guide"] canvas').waitFor({ timeout: 20000 });
  if (fetched(/guide-moon/)) throw new Error(`the Moon aunt's files were loaded for the Star sage: ${requests.filter((u) => /guide-moon/.test(u))}`);
  if (!lang && !fetched(/voice\/en\/guide\/tutorial\.basic\.welcome\.say/)) throw new Error("the welcome did not use the Star sage's lines");
  await next(page);
  await lesson(page, 'move', Date.now());
  await walk(page, ['E', 'S', 'E']);
  await lesson(page, 'endPhase', Date.now());
  await page.close();
}

/** Expansions: Malefic Curses (wiz-war-pjh.3): from the menu, random energy, flash energy, a hex, the teleport, the end. */
async function expansions() {
  // the menu's carousel moves on a phone: there the lesson opens from its address
  const v = VIEW3D ? 'view=3d&deviceTier=high&debug3d' : 'view=2d';
  // (3D: straight to the lesson, so the test hooks in its address stay)
  const viaMenu = vw > 600 && !VIEW3D;
  const page = await open(viaMenu ? `/?${v}` : `/tutorial/malefic-curses?${v}`);
  if (viaMenu) {
    await page.locator('.menu-buttons .ui-btn').nth(1).click();
    await page.locator('[data-tutorial-id="malefic-curses"] .ui-btn').click();
  }
  const t0 = Date.now();
  await lesson(page, 'welcome', t0);
  if (new URL(page.url()).pathname !== '/tutorial/malefic-curses') throw new Error(`url ${page.url()}`);
  // nothing is lit while the 3D board is still veiled
  if (VIEW3D) await page.locator('.board3d-setup').waitFor({ state: 'detached', timeout: 60000 * SLOW });
  await page.locator('.guide [role="status"]', { hasText: '7' }).waitFor({ timeout: 15000 * SLOW });
  await highlighted(page, 'welcome');
  await shot(page, 'mc-01-welcome');
  await next(page);

  await lesson(page, 'random', t0);
  await highlighted(page, 'random');
  await shot(page, 'mc-02-random');
  // Flash Energy offers no boost: only the Random Energy card can boost speed
  await pick(page, 'hexcraft-flash-energy-6');
  await page.waitForTimeout(300);
  if (await page.locator('.card-inspect .card-action').count()) throw new Error('Flash Energy offers a speed boost');
  await page.keyboard.press('Escape');
  await usable(page, '.hand [data-def="chaos-random-energy-2"]', 'random: the card');
  await pick(page, 'chaos-random-energy-2');
  await usable(page, '.card-inspect .card-action', 'random: boost');
  await tapClear(page, '.card-action');

  await lesson(page, 'flash', t0);
  await shot(page, 'mc-03-flash');
  await usable(page, '.hand [data-def="elemental-fireball"]', 'flash: Fireball');
  await usable(page, '.hand [data-def="hexcraft-flash-energy-6"]', 'flash: Flash Energy');
  await pick(page, 'elemental-fireball');
  await usable(page, '.card-inspect .card-inspect-list [role="group"] .chip', 'flash: energy choice');
  await page.locator('.card-inspect .card-inspect-list [role="group"] .chip').nth(1).click();
  await usable(page, '.card-target', 'flash: aim');
  await tapClear(page, '.card-target');
  await page.waitForTimeout(400);
  await tapBoard(page, { player: 'grimbald' }, 'flash: Grimbald');

  await lesson(page, 'hex', t0);
  await shot(page, 'mc-04-hex');
  await usable(page, '.hand [data-def="hexcraft-hex-of-teleportation"]', 'hex: the card');
  await pick(page, 'hexcraft-hex-of-teleportation');
  await usable(page, '.card-target', 'hex: aim');
  await tapClear(page, '.card-target');
  await page.waitForTimeout(400);
  await tapBoard(page, { x: 3, y: 2 }, 'hex: the square');

  await lesson(page, 'trigger', t0);
  await shot(page, 'mc-05-trigger');
  await usable(page, VIEW3D ? { sq: { x: 3, y: 2 } } : await boardTarget(page, { x: 3, y: 2 }), 'trigger: the hex square');
  await usable(page, VIEW3D ? { sq: { player: 'you' } } : await boardTarget(page, { player: 'you' }), 'trigger: your wizard');
  await walk(page, ['E']);

  await lesson(page, 'teleport', t0);
  await highlighted(page, 'teleport');
  await shot(page, 'mc-06-teleport');
  await next(page);

  await page.locator('.guide-end-choices [data-choice="match"]').waitFor({ timeout: STEP_MS });
  await shot(page, 'mc-07-end');
  await page.close();
}

async function bestial() {
  const v = VIEW3D ? 'view=3d&deviceTier=high&debug3d' : 'view=2d';
  const page = await open(`/tutorial/bestial-forces?${v}`);
  const t0 = Date.now();
  await lesson(page, 'welcome', t0);
  if (VIEW3D) await page.locator('.board3d-setup').waitFor({ state: 'detached', timeout: 60000 * SLOW });
  await highlighted(page, 'welcome');
  await shot(page, 'bf-01-welcome');
  await next(page);

  await lesson(page, 'summon', t0);
  await shot(page, 'bf-02-summon');
  await usable(page, '.hand [data-def="mythology-summon-grendel"]', 'summon: the card');
  await pick(page, 'mythology-summon-grendel');
  await usable(page, '.card-target', 'summon: aim');
  await tapClear(page, '.card-target');
  await page.waitForTimeout(400);
  await tapBoard(page, { x: 2, y: 1 }, 'summon: the square');

  await lesson(page, 'activate', t0);
  await shot(page, 'bf-03-activate');
  // a tap on your creature's square activates it, once the board offers that (after the summoning die has rolled)
  if (VIEW3D) await page.waitForFunction(() => window.__wizwar3dBoard?.highlights.some((h) => h.startsWith('cr:')), null, { timeout: 20000 * SLOW });
  else await page.locator('.board-wrap [data-creature].hl').waitFor({ timeout: 20000 * SLOW });
  await tapBoard(page, { x: 2, y: 1 }, 'activate: Grendel');

  await lesson(page, 'move', t0);
  await shot(page, 'bf-04-move');
  await tapBoard(page, { x: 3, y: 1 }, 'move: the square');

  await lesson(page, 'attack', t0);
  await shot(page, 'bf-05-attack');
  await tapBoard(page, { player: 'grimbald' }, 'attack: Grimbald');

  await lesson(page, 'done', t0);
  await shot(page, 'bf-06-done');
  await usable(page, '[data-tutorial="endActivation"]', 'done: the button');
  await tapClear(page, '[data-tutorial="endActivation"]');

  await lesson(page, 'relic', t0);
  await shot(page, 'bf-07-relic');
  await usable(page, '.hand [data-def="mythology-eye-of-horus"]', 'relic: the card');
  await pick(page, 'mythology-eye-of-horus');
  await usable(page, '.card-inspect .card-action', 'relic: play');
  await tapClear(page, '.card-action');

  await lesson(page, 'spirit', t0);
  await shot(page, 'bf-08-spirit');
  await usable(page, '.hand [data-def="totem-spirit-of-the-bear"]', 'spirit: the card');
  await pick(page, 'totem-spirit-of-the-bear');
  await usable(page, '.card-target', 'spirit: aim');
  await tapClear(page, '.card-target');
  await page.waitForTimeout(400);
  await tapBoard(page, { x: 3, y: 2 }, 'spirit: the square');

  await page.locator('.guide-end-choices [data-choice="match"]').waitFor({ timeout: STEP_MS });
  await shot(page, 'bf-09-end');
  await page.close();
}

const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    // the screens and the viewport (a zoomed or scrolled page misplaces clicks) as the step failed; CI keeps E2E_LOGS
    const dir = shots || process.env.E2E_LOGS;
    const pages = browser.contexts().flatMap((c) => c.pages());
    if (dir) await Promise.all(pages.map((p, i) => p.screenshot({ path: `${dir}/${tag}FAIL-${what}-${vw}x${vh}-${i}.png` }).catch(() => {})));
    const views = await Promise.all(
      pages.map((p) => p.evaluate(() => ({ scale: visualViewport?.scale, w: innerWidth, h: innerHeight, scrollW: document.documentElement.scrollWidth, x: scrollX, y: scrollY })).catch(() => null)),
    );
    const presses = await Promise.all(pages.map((p) => p.evaluate(() => window.__presses).catch(() => null)));
    const moves = await Promise.all(pages.map((p) => p.evaluate(() => window.__guide).catch(() => null)));
    errors.push(`${what}: ${String(e.message).split('\n').slice(0, 14).join(' | ')} | viewport ${JSON.stringify(views)} | presses ${JSON.stringify(presses)} | guide ${JSON.stringify(moves)}`);
  }
};
if (which !== 'advanced' && which !== 'guides' && which !== 'expansions') await check('basic', basic);
if (which !== 'basic' && which !== 'guides' && which !== 'expansions') await check('advanced', advanced);
if (which === 'both' || which === 'expansions') await check('expansions-malefic-curses', expansions);
if (which === 'both' || which === 'expansions' || which === 'bestial') await check('expansions-bestial-forces', bestial);
if (which === 'both') await check('skip and reduced motion', skipAndMotion);
if (which === 'both' || which === 'guides') await check('choosing your guide', guides);
await browser.close();
const slow = timings.filter((x) => x.ms > STEP_MS * 0.8);
if (slow.length) errors.push(`steps near the deadline: ${JSON.stringify(slow)}`);
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`tutorial e2e ok (${timings.length} lessons reached)`);
