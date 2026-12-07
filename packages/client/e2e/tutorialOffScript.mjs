// Off-script tutorial play through the UI (wiz-war-3e3.4.2.10): every lesson of both tutorials, played the way
// players really play: acting before reading the guide, extra moves, a different order, other cards first, ending the
// turn or passing too soon (the guide's "not yet" hint, then the second press goes ahead), double clicks on Next and
// Try again, and a fall in the ambush. With ?tutorialDebug the run's trace is on window.__tutorialDebug: after each
// lesson the guide's step must match the board, and no scripted wizard may act while the guide is talking.
// SHOTS=<dir> saves the debug overlay at each lesson (review/tutorial/sync/ on the share).
// Usage: BASE=http://localhost:3000 node e2e/tutorialOffScript.mjs   (TUTORIAL=basic|advanced|both)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.env.BASE ?? 'http://localhost:3000';
const which = process.env.TUTORIAL ?? 'both';
const shots = process.env.SHOTS ?? '';
const SLOW = Number(process.env.E2E_SLOW ?? (process.env.CI ? 3 : 1));
const STEP_MS = Number(process.env.STEP_MS ?? 30000 * SLOW);
if (shots) mkdirSync(shots, { recursive: true });

const browser = await chromium.launch();
const errors = [];
let lessons = 0;

async function open(path) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  // the tutor's dialog folds once said (wiz-war-7et); this walk-through keeps it open
  await page.addInitScript(() => localStorage.getItem('wizwar.settings') || localStorage.setItem('wizwar.settings', JSON.stringify({ v: 3, values: { 'accessibility.keepBubble': true } })));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto(`${base}${path}`);
  return page;
}
const dbg = (page) => page.evaluate(() => window.__tutorialDebug);
const shot = async (page, name) => {
  if (!shots) return;
  await page.mouse.move(1, 1);
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${shots}/${name}.png` });
};

/** The guide shows this lesson (within the deadline), and the trace agrees with it. */
async function lesson(page, id, tag) {
  await page.locator(`.guide[data-step="${id}"], .guide-end`).first().waitFor({ timeout: STEP_MS });
  await consistent(page, id);
  lessons++;
  await shot(page, `${tag}-${id}`);
}
/** No scripted wizard acted during a read-only step (the guide talking), and the debug overlay is up to date. */
async function consistent(page, where) {
  const d = await dbg(page);
  if (!d) throw new Error(`${where}: no window.__tutorialDebug (is ?tutorialDebug on?)`);
  const talking = new Set(['welcome', 'next']);
  const bad = d.trace.filter((e) => e.scripted && talking.has(e.step));
  if (bad.length) throw new Error(`${where}: scripted actions while the guide talked: ${JSON.stringify(bad)}`);
  const shown = await page.locator('.tutorial-debug').getAttribute('data-step');
  if (shown !== d.step) throw new Error(`${where}: debug overlay shows ${shown}, run is on ${d.step}`);
}
const myTurn = (page) => page.locator('[data-tutorial="endMoveCast"]').waitFor({ timeout: STEP_MS });
const ARROW = { N: 'ArrowUp', S: 'ArrowDown', E: 'ArrowRight', W: 'ArrowLeft' };
async function walk(page, dirs) {
  for (const d of dirs) {
    await page.keyboard.press(ARROW[d]);
    await page.waitForTimeout(250);
  }
}
const next = (page) => page.locator('.guide-next').click();
const endMove = (page) => page.locator('[data-tutorial="endMoveCast"]').click();
const draw = (page) => page.locator('[data-tutorial="draw"]').first().click();
const hand = (page, def) => page.locator(`.hand [data-def="${def}"]`).first();
/** Select a hand card and wait for its actions (a click while the screen is still settling, or one that lands on the
 * hover zoom, is tried again). */
async function pick(page, def) {
  for (let i = 0; ; i++) {
    await hand(page, def).click();
    if (
      await page
        .locator('.card-action')
        .first()
        .waitFor({ timeout: 5000 })
        .then(
          () => true,
          () => false,
        )
    )
      return;
    if (i >= 3) throw new Error(`${def}: its actions never opened`);
    await page.mouse.move(1, 1);
  }
}
async function cast(page, def, target) {
  await pick(page, def);
  if (!target) return page.locator('.card-action').first().click();
  const aim = page.locator('.card-target');
  if (
    await aim.waitFor({ timeout: 3000 }).then(
      () => true,
      () => false,
    )
  )
    await aim.click();
  await page.waitForTimeout(400);
  const loc = page.locator(target).first();
  await loc.waitFor({ state: 'attached', timeout: 10000 });
  for (let i = 0; ; i++) {
    const r = await loc.boundingBox();
    const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
    if (await page.evaluate(([x, y, sel]) => !!document.elementFromPoint(x, y)?.closest(sel), [x, y, target])) {
      await page.mouse.click(x, y);
      return;
    }
    if (i > 40) throw new Error(`${target} stays covered`);
    await page.waitForTimeout(250);
  }
}
async function counter(page, def) {
  await page.locator(`.prompt [data-def="${def}"]`).first().click();
  await page.waitForTimeout(200);
  const v = page.locator('.prompt .respond-step .menu-item');
  if (await v.count()) await v.first().click();
  await page.locator('.prompt .respond-confirm').click();
}
const passBtn = (page) => page.locator('.prompt .ui-btn').last();
const promptUp = (page) => page.locator('.prompt').waitFor({ timeout: STEP_MS });
/** A double click on an action outside the lesson: the guide's "not yet" hint, and nothing else happens. */
async function heldWithHint(page, loc, kind, where) {
  const before = (await dbg(page)).trace.length;
  await loc.dblclick();
  await page.locator(`.guide-hint[data-hint="tutorial.guard.${kind}"]`).waitFor({ timeout: 5000 });
  await page.waitForTimeout(300);
  const acted = (await dbg(page)).trace.slice(before).filter((e) => e.who !== 'guide');
  if (acted.length) throw new Error(`${where}: the held action went through: ${JSON.stringify(acted)}`);
  await page.waitForTimeout(700);
}

async function basic() {
  const page = await open('/tutorial/basic?view=2d&pace=150&tutorialDebug');
  await lesson(page, 'welcome', 'basic-01');
  // act before reading: walk through the door while the guide still welcomes you; nobody else moves
  await walk(page, ['E', 'S', 'E']);
  await page.waitForTimeout(500);
  if ((await dbg(page)).step !== 'welcome') throw new Error('walking moved the guide on before Next');
  await shot(page, 'basic-01b-walked-while-reading');
  // a double click on Next: one step, and the move lesson is already done
  await page.locator('.guide-next').dblclick();
  await lesson(page, 'endPhase', 'basic-03');
  await endMove(page);
  await draw(page);

  // pass on the Zot! first: held with a hint; then Shield
  await lesson(page, 'counter', 'basic-04');
  await promptUp(page);
  await heldWithHint(page, passBtn(page), 'pass', 'counter');
  await shot(page, 'basic-04b-hint-pass');
  await counter(page, 'conjuring-shield');

  // ending the turn before attacking: held with a hint; then Fireball
  await lesson(page, 'attack', 'basic-05');
  await myTurn(page);
  await heldWithHint(page, page.locator('[data-tutorial="endMoveCast"]'), 'endTurn', 'attack');
  await shot(page, 'basic-05b-hint-endTurn');
  await cast(page, 'elemental-fireball', '.board-wrap [data-player="grimbald"]');

  // extra moves on the way to the treasure
  await lesson(page, 'treasure', 'basic-06');
  await walk(page, ['S', 'N', 'S']);
  await page.locator('[data-tutorial="pickUp"]').click();
  await lesson(page, 'endTurn', 'basic-06b');
  await draw(page);

  // out of order: the Speedstone before the wall; the items lesson is then already done
  await lesson(page, 'energy', 'basic-07');
  await myTurn(page);
  await cast(page, 'alchemy-speedstone');
  await page.waitForTimeout(400);
  if ((await dbg(page)).step !== 'energy') throw new Error('the Speedstone moved the energy lesson on');
  await cast(page, 'cantrip-create-wall', '.board-wrap [data-edge="h:4,3"]');
  await lesson(page, 'home', 'basic-09');
  const d = await dbg(page);
  if (!d.trace.some((e) => e.who === 'guide' && e.what === 'step items')) throw new Error('items lesson not passed through');

  await walk(page, ['N', 'W', 'N']);
  await endMove(page);
  await draw(page);
  await myTurn(page);
  await walk(page, ['W']);
  await page.locator('[data-tutorial="drop"]').click();
  await page.locator('.guide-end').waitFor({ timeout: STEP_MS });
  lessons++;
  await shot(page, 'basic-10-end');
  await page.close();
}

/** Ending the turn before the door: the guide says so, and Grimbald waits for Next before he plays. */
async function basicEarlyEnd() {
  const page = await open('/tutorial/basic?view=2d&pace=150&tutorialDebug');
  await lesson(page, 'welcome', 'basic-early-01');
  await next(page);
  await lesson(page, 'move', 'basic-early-02');
  await walk(page, ['E']);
  await heldWithHint(page, page.locator('[data-tutorial="endMoveCast"]'), 'endTurn', 'move');
  await endMove(page);
  await draw(page);
  await page.locator('.guide[data-missed]').waitFor({ timeout: STEP_MS });
  await page.waitForTimeout(1500);
  const d = await dbg(page);
  if (d.trace.some((e) => e.scripted)) throw new Error(`Grimbald acted while the guide explained the missed move: ${JSON.stringify(d.trace.filter((e) => e.scripted))}`);
  await shot(page, 'basic-early-02b-missed');
  await next(page);
  // now Grimbald plays: the counter lesson (his Zot!, or the guide saying he couldn't see you)
  await lesson(page, 'counter', 'basic-early-04');
  await page.locator('.prompt, .guide[data-missed]').first().waitFor({ timeout: STEP_MS });
  await consistent(page, 'counter after an early end');
  await page.close();
}

async function advanced() {
  const page = await open('/tutorial/advanced?view=2d&pace=150&tutorialDebug');
  await lesson(page, 'welcome', 'advanced-01');
  // act before reading: boost and walk through the portal while the guide welcomes you
  await pick(page, 'elemental-energy-4');
  await page.locator('.card-action').first().click();
  await walk(page, ['S', 'S', 'E', 'E', 'S']);
  await page.waitForTimeout(500);
  if ((await dbg(page)).step !== 'welcome') throw new Error('acting moved the guide on before Next');
  await next(page);
  // the boost and portal lessons were done already
  await lesson(page, 'durations', 'advanced-04');
  await heldWithHint(page, page.locator('[data-tutorial="endMoveCast"]'), 'endTurn', 'durations');
  await cast(page, 'thaumaturgy-invisible', '.board-wrap [data-player="you"]');
  await endMove(page);
  await draw(page);

  await lesson(page, 'evade', 'advanced-05');
  await myTurn(page);
  await endMove(page);
  await draw(page);
  await promptUp(page);
  await heldWithHint(page, passBtn(page), 'pass', 'evade');
  await counter(page, 'thaumaturgy-invisible');
  await promptUp(page).catch(() => {});
  if (await page.locator('.prompt').count()) await passBtn(page).click();

  await lesson(page, 'opponents', 'advanced-06');
  await myTurn(page);
  await walk(page, ['E', 'W']);
  await endMove(page);

  await lesson(page, 'infighting', 'advanced-07');
  await draw(page);

  // the ambush: pass (held once), pass again, fall; a double click on Try again restarts once
  await lesson(page, 'ambush', 'advanced-08');
  await promptUp(page);
  await heldWithHint(page, passBtn(page), 'pass', 'ambush');
  await passBtn(page).click();
  await page.locator('.guide[data-fallen]').waitFor({ timeout: STEP_MS });
  await shot(page, 'advanced-08b-fallen');
  await page.waitForTimeout(500);
  await page.locator('.guide-next').dblclick();
  await lesson(page, 'ambush', 'advanced-08c');
  const d = await dbg(page);
  if (d.trace.filter((e) => e.what.startsWith('restart')).length !== 1 || d.fallen)
    throw new Error(`Try again did not restart exactly once: ${JSON.stringify(d.trace.filter((e) => e.who === 'guide').slice(-8))}`);
  await promptUp(page);
  await counter(page, 'thaumaturgy-full-shield');

  await lesson(page, 'win', 'advanced-09');
  await myTurn(page);
  await cast(page, 'elemental-fireball', '.board-wrap [data-player="morwen"]');
  await page.locator('.guide-end').waitFor({ timeout: STEP_MS });
  lessons++;
  await shot(page, 'advanced-10-end');
  await page.close();
}

const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    errors.push(`${what}: ${String(e.message).split('\n').slice(0, 14).join(' | ')}`);
  }
};
if (which !== 'advanced') await check('basic off script', basic);
if (which !== 'advanced') await check('basic: ending the turn early', basicEarlyEnd);
if (which !== 'basic') await check('advanced off script', advanced);
await browser.close();
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`tutorial off-script e2e ok (${lessons} lessons checked)`);
