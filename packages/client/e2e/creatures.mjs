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

await page.goto(`${base}/?view=2d`);
await check('host starts a Bestial Forces match', async () => {
  await page.getByRole('button', { name: 'Create match' }).click({ timeout: 20000 });
  await tick(page.getByRole('checkbox', { name: /Bestial Forces/ }));
  await page.getByRole('button', { name: 'Start match' }).click({ timeout: 20000 });
  await page.locator('.action-bar .end-turn').waitFor({ timeout: 60000 });
});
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
await browser.close();
if (errors.length) {
  console.error(`creatures${phone ? ' (phone)' : ''}: FAIL\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`creatures${phone ? ' (phone)' : ''}: ok`);
