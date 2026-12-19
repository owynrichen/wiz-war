// The 9th edition options in the waiting room (specs/018, wiz-war-420k): the host turns Refill to 7, Treasures on the
// Lair and Attack again after a counter on and off one by one, then the "9th edition feel" preset turns all five of
// its rules on and off at once; the Classic Grimoire offers its school; the 9th edition deck replaces school choice;
// axe on the waiting room; a match started with the deck and the preset deals 7 cards; players and spectators see
// the match's rules in the Menu panel, each linked to its rules paragraph (wiz-war-wu30).
// Usage: BASE=http://localhost:3000 node e2e/houseRules.mjs
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const [w, h] = (process.env.VIEWPORT ?? '1280x800').split('x').map(Number);
const phone = w < 700;
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
const errors = [];
const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    const lines = String(e.message).split('\n');
    const blocker = lines.filter((l) => /intercepts pointer events|not visible|not stable/.test(l)).slice(-1);
    errors.push(`${what}: ${[lines[0], ...blocker].join(' ').trim()}`);
  }
};
// controlled inputs change when the server echoes the setting: click, then wait for the state
const tick = async (loc, on = true) => {
  if ((await loc.isChecked()) !== on) await loc.click();
  await loc.page().waitForFunction(([el, want]) => el.checked === want, [await loc.elementHandle(), on], { timeout: 10000 });
};

// the AI may attack us on its turn: pass any counter prompt so it doesn't cover the screen, then click
const clickPast = async (page, loc, ms = 30000) => {
  const pass = page.locator('.overlay .prompt').getByRole('button', { name: /^Pass/ });
  const end = Date.now() + ms;
  for (;;) {
    if (await pass.isVisible().catch(() => false)) await pass.click().catch(() => {});
    else if (await loc.isEnabled({ timeout: 500 }).catch(() => false)) {
      if (
        await loc.click({ timeout: 2000 }).then(
          () => true,
          () => false,
        )
      )
        return;
    } else await page.waitForTimeout(250);
    if (Date.now() > end)
      return loc.click({ timeout: 1000 }).catch(async (e) => {
        // what is in the way, if anything
        const seen = await loc
          .evaluate((el) => {
            const r = el.getBoundingClientRect();
            const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return { box: [r.x, r.y, r.width, r.height].map(Math.round), top: top && `${top.tagName}.${top.className}`, viewport: [innerWidth, innerHeight] };
          })
          .catch((x) => String(x).slice(0, 200));
        throw new Error(`${e.message.split('\n')[0]} ${JSON.stringify(seen)}`);
      });
  }
};

const NEW = [/^Refill to 7/, /^Treasures on the Lair/, /^Attack again after a counter/];
const PRESET = [/^Heavy Items/, /^Permanent Creations/, ...NEW];
const a = await ctx.newPage();
a.on('pageerror', (e) => /Transition was (skipped|aborted)/.test(e.message) || errors.push(e.message));
await a.goto(`${base}/?view=2d`);
await a.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 20000 });
await a.getByLabel('Players').selectOption('2');
await a.getByLabel('Fill empty seats with').selectOption('casual');
await a.getByRole('button', { name: 'Create match' }).click();
const box = (name) => a.getByRole('checkbox', { name });
const preset = box(/^9th edition feel/);

await check('each new option turns on and off, and is off by default', async () => {
  await preset.waitFor({ timeout: 10000 });
  for (const n of [...NEW, /^9th edition feel/]) if (await box(n).isChecked()) throw new Error(`${n} is on by default`);
  for (const n of NEW) {
    await tick(box(n));
    await tick(box(n), false);
  }
});
await check('the preset turns its five rules on and off', async () => {
  await tick(preset);
  for (const n of PRESET) if (!(await box(n).isChecked())) throw new Error(`${n} is off with the preset on`);
  if (await box(/^Treasure Hunters/).isChecked()) throw new Error('the preset turned Treasure Hunters on');
  // one rule off: the preset no longer shows on
  await tick(box(NEW[0]), false);
  if (await preset.isChecked()) throw new Error('the preset still shows on with a rule off');
  await tick(preset);
  await tick(preset, false);
  for (const n of PRESET) if (await box(n).isChecked()) throw new Error(`${n} is still on with the preset off`);
});
await check('Classic Grimoire offers its school', async () => {
  await tick(box(/^Classic Grimoire/));
  await tick(a.getByRole('radio', { name: 'Choose 3:' }));
  await a.getByRole('checkbox', { name: 'Grimoire', exact: true }).waitFor({ timeout: 10000 });
  await tick(a.getByRole('radio', { name: /random schools/ }));
  await tick(box(/^Classic Grimoire/), false);
});
await check('axe on the waiting room', async () => {
  await a.waitForFunction(() => document.activeElement && (document.activeElement.blur(), true));
  const r = await new AxeBuilder({ page: a }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  if (r.violations.length) throw new Error(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`).join(', '));
});
await check('the 9th edition deck replaces school choice and expansions', async () => {
  await tick(a.getByRole('radio', { name: /^9th edition deck/ }));
  await a.getByText(/also turn on the 9th edition feel/).waitFor({ timeout: 10000 });
  if (await box(/^Classic Grimoire/).isEnabled()) throw new Error('expansions stay enabled with the 9th edition deck');
});
let invite = null;
await check('a match with the 9th edition deck and the preset starts with 7 cards', async () => {
  await tick(preset);
  invite = await a
    .locator('code', { hasText: '?join=' })
    .innerText({ timeout: 5000 })
    .catch(() => null);
  await a.getByRole('button', { name: 'Start match' }).click();
  await a.locator('svg.board').waitFor({ timeout: 30000 });
  // the AI may move first: the human's hand is 7 until their own first draw
  await a.waitForFunction(() => document.querySelectorAll('.hand .card').length === 7, null, { timeout: 15000 });
});
// the match's rules during play, for players and spectators, each linked to its rules paragraph (wiz-war-wu30)
const rulesListed = async (page, who) => {
  const list = page.getByTestId('match-rules');
  if (!(await list.isVisible().catch(() => false))) await clickPast(page, page.locator('.ui-floating[data-panel="menu"] .ui-edgetab'));
  await list.waitFor({ timeout: 10000 });
  for (const n of ['9th edition feel', '9th edition deck']) if (!(await list.getByRole('link', { name: n }).isVisible())) throw new Error(`${who}: "${n}" not listed`);
  if (await list.getByRole('link', { name: 'Refill to 7' }).count()) throw new Error(`${who}: the preset's rules are listed one by one too`);
};
await check('players see the match rules in the Menu panel', () => rulesListed(a, 'player'));
await check('spectators see the match rules', async () => {
  if (!invite) throw new Error('no invite link');
  const sctx = await browser.newContext({ viewport: { width: w, height: h }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  const sp = await sctx.newPage();
  await sp.goto(invite.replace(/^.*\?/, `${base}/?view=2d&`));
  await sp.locator('svg.board').waitFor({ timeout: 30000 });
  await rulesListed(sp, 'spectator');
  await sctx.close();
});
await check('a match rule links to its rules paragraph', async () => {
  await clickPast(a, a.getByTestId('match-rules').getByRole('link', { name: '9th edition feel' }));
  await a.waitForURL(/\/rules\/optional#optional-p11$/, { timeout: 10000 });
  await a.locator('#optional-p11', { hasText: '9th edition feel' }).waitFor({ timeout: 10000 });
  await a.goBack();
  await a.locator('.rules-body').waitFor({ state: 'detached', timeout: 10000 });
  if (await a.getByTestId('match-rules').isVisible()) await clickPast(a, a.locator('.ui-floating[data-panel="menu"] .ui-edgetab'));
});
await check('the hand refills to 7 after a discard on later turns, not just the opening deal (wiz-war-qwx6)', async () => {
  for (const [turn, k] of [
    [1, 3],
    [2, 2],
  ]) {
    await clickPast(a, a.getByRole('button', { name: 'End Move & Cast' }), 90000);
    const bar = a.locator('.action-bar.discard-draw');
    await bar.waitFor({ timeout: 15000 });
    const cards = a.locator('.hand .card');
    // the AI's turn can take or add cards (a theft, a forced discard), so the hand isn't always 7 here
    const before = await cards.count();
    for (let i = 0; i < k; i++) await clickPast(a, cards.nth(i), 15000);
    await clickPast(a, bar.getByRole('button', { name: `Discard ${k}` }), 15000);
    await a.waitForFunction((n) => document.querySelectorAll('.hand .card').length === n, before - k, { timeout: 10000 });
    const draw = bar.getByRole('button', { name: new RegExp(`^Draw ${7 - before + k} card`) });
    if (!(await draw.isVisible())) throw new Error(`turn ${turn}: no "Draw ${7 - before + k}" refill offered`);
    await clickPast(a, draw, 15000);
    await a.waitForFunction(() => document.querySelectorAll('.hand .card').length === 7, null, { timeout: 10000 });
  }
});
await browser.close();
if (errors.length) {
  console.error(`houseRules${phone ? ' (phone)' : ''}: FAIL\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`houseRules${phone ? ' (phone)' : ''}: ok`);
