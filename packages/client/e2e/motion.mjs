// The 2D UI's motion (wiz-war-830.7.5.4, docs/architecture/ui-design-system.md "Motion"): screen changes and the
// card deal finish with nothing stuck half-animated (opacity, translate, scale), no card ghost or turn banner is
// left behind, the animation speed setting scales the token durations, and reduced motion plays no animations at
// all. The game's hand, panels and prompts stay usable while animations run (nothing waits on them).
// Usage: BASE=http://localhost:3000 [OUT=dir] node e2e/motion.mjs  (servers: tools/e2e-all.mjs)
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT;
const SLOW = Number(process.env.E2E_SLOW ?? (process.env.CI ? 3 : 1));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const errors = [];
const results = [];

/** Wait for every finite animation to end (looping ones never do). */
const settle = (page) =>
  page.evaluate(
    (ms) =>
      Promise.race([
        Promise.all(
          document
            .getAnimations()
            .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
            .map((a) => a.finished.catch(() => {})),
        ),
        new Promise((r) => setTimeout(r, ms)),
      ]),
    5000 * SLOW,
  );

/** Elements left mid-animation: not fully opaque, or still carrying a FLIP translate or scale. */
const stuck = (page, selector) =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)]
        .map((el) => {
          const cs = getComputedStyle(el);
          const bad = [];
          // hand cards that can't be played now are dimmed by design: only their motion is checked
          if (cs.opacity !== '1' && !el.matches('.card')) bad.push(`opacity ${cs.opacity}`);
          if (cs.translate !== 'none' && cs.translate !== '0px') bad.push(`translate ${cs.translate}`);
          if (cs.scale !== 'none' && cs.scale !== '1') bad.push(`scale ${cs.scale}`);
          return bad.length ? `${el.className}: ${bad.join(', ')}` : null;
        })
        .filter(Boolean),
    selector,
  );

/** How many script animations (WAAPI) and CSS animations started on the page so far. */
const COUNT_ANIMATIONS = () => {
  window.__anims = 0;
  window.__names = [];
  const orig = Element.prototype.animate;
  Element.prototype.animate = function (...a) {
    window.__anims++;
    window.__names.push('script');
    return orig.apply(this, a);
  };
  document.addEventListener(
    'animationstart',
    (e) => {
      const d = getComputedStyle(e.target)
        .animationDuration.split(',')
        .some((x) => parseFloat(x) > 0);
      if (!d) return;
      window.__anims++;
      window.__names.push(e.animationName);
    },
    true,
  );
};

async function run(name, { reduced = false, speed = 'normal' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  await ctx.addInitScript(COUNT_ANIMATIONS);
  if (speed !== 'normal') await ctx.addInitScript((s) => localStorage.setItem('wizwar.settings', JSON.stringify({ v: 2, values: { 'gameplay.animSpeed': s } })), speed);
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000 * SLOW);
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  const r = { run: name };
  try {
    await page.goto(`${base}/?view=2d`);
    await page.locator('.ui-screen').waitFor();
    // motion.css loads just after the first screen
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.ui-screen')).animationName !== 'none');
    // the speed setting reaches the CSS tokens: the screen entrance lasts --ui-dur-screen scaled
    r.screenDuration = await page.evaluate(() => getComputedStyle(document.querySelector('.ui-screen')).animationDuration);
    const want = reduced ? '0s' : { normal: '0.36s', fast: '0.24s', faster: '0.18s' }[speed];
    if (parseFloat(r.screenDuration) !== parseFloat(want)) errors.push(`${name}: screen entrance ${r.screenDuration}, want ${want}`);

    // menu -> Library -> menu: the screen ends fully shown
    await page.getByRole('button', { name: 'Library', exact: true }).first().click();
    await page.locator('.ui-screen[data-screen="library"]').waitFor();
    await settle(page);
    for (const s of await stuck(page, '.ui-screen')) errors.push(`${name} library: ${s}`);
    await page.getByRole('button', { name: 'Back', exact: true }).first().click();
    await page.locator('.ui-screen[data-screen="menu"]').waitFor();
    await settle(page);
    for (const s of await stuck(page, '.ui-screen')) errors.push(`${name} menu: ${s}`);

    // a match: waiting room -> game, the deal, then a card played or the turn ended
    const create = page.locator('form', { has: page.locator('option[value="competitive"]') }).first();
    await create.locator('button[type=submit]').click();
    await page.locator('.seats').waitFor({ timeout: 20000 * SLOW });
    await page
      .locator('button.primary')
      .last()
      .evaluate((e) => e.click());
    await page.locator('svg.board').waitFor({ timeout: 30000 * SLOW });
    await page.locator('.hand .card').first().waitFor();
    // input is not held up by the deal: the first card can be selected at once
    const usable = page.locator('.hand .card.usable').first();
    if (await usable.count()) {
      // a click that lands as the hand re-renders (a late deal step, a turn change) is tried again
      for (let i = 0; ; i++) {
        await usable.click({ timeout: 2000 * SLOW, force: true });
        const open = await page
          .locator('.card-inspect')
          .waitFor({ timeout: 3000 * SLOW })
          .then(
            () => true,
            () => false,
          );
        if (open) break;
        if (i >= 2) throw new Error('a usable card did not open its inspect view');
      }
      await page.keyboard.press('Escape');
    }
    if (out) await page.screenshot({ path: `${out}/motion-${name}-deal.png` });
    await settle(page);
    await page.waitForTimeout(1600 * SLOW); // the turn banner's hold
    for (const s of await stuck(page, '.ui-screen, .hand .card, .card-inspect, .ui-floating-body, .ui-dialog[open]')) errors.push(`${name} game: ${s}`);
    // one may be playing right now (a new turn, an AI move): only one no longer animating is stuck
    const leftovers = await page.evaluate(() =>
      [...document.querySelectorAll('.ui-ghost, .ui-turn-banner')].filter((e) => !e.getAnimations().some((a) => a.playState === 'running')).map((e) => e.className),
    );
    if (leftovers.length) errors.push(`${name}: left on screen: ${leftovers.join(', ')}`);
    r.animations = await page.evaluate(() => window.__anims);
    if (reduced) {
      // reduced motion is instant, or a crossfade at most (the 2D board's effects fade): nothing moves or scales
      const running = await page.evaluate(() =>
        document
          .getAnimations()
          .filter((a) => a.playState === 'running' && a.effect?.getKeyframes().some((k) => Object.keys(k).some((p) => !['offset', 'computedOffset', 'easing', 'composite', 'opacity'].includes(p))))
          .map((a) => `${a.animationName ?? 'script'} on ${a.effect?.target?.className?.baseVal ?? a.effect?.target?.className}`),
      );
      if (running.length) errors.push(`${name}: ${running.length} animation(s) running under reduced motion: ${running.join(', ')}`);
      const ui = (await page.evaluate(() => window.__names)).filter((n) => n.startsWith('ui-') || n.startsWith('card-') || n === 'script');
      if (ui.length) errors.push(`${name}: UI animation(s) played under reduced motion: ${[...new Set(ui)].join(', ')}`);
    } else if (!r.animations) errors.push(`${name}: no animations played`);
  } catch (e) {
    errors.push(`${name}: ${e.message.split('\n')[0]}`);
    if (out) await page.screenshot({ path: `${out}/motion-fail-${name}.png` }).catch(() => {});
  }
  results.push(r);
  await ctx.close();
}

await run('normal');
await run('faster', { speed: 'faster' });
await run('reduced', { reduced: true });
await browser.close();
console.log(JSON.stringify(results, null, 2));
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log('motion: OK');
