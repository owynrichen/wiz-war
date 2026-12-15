// Workshop building blocks from card format versions 6-12 (specs/012-card-creator): one representative card per group,
// built in the editor, with its rules text, power estimate and "Uses <expansion>" notice checked, then played in "Try it"
// against the sandbox AI, and the effect asserted: a creature summoned (Bestial Forces), an object placed (Malefic
// Curses Boneyard), powers shown (Classic Grimoire Ugly and damage reduction). VIEWPORT=390x844 runs the phone layout.
// SHOTS=dir saves screenshots. Usage: BASE=http://localhost:3000 node e2e/workshop-blocks.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const [w, h] = (process.env.VIEWPORT ?? '1280x800').split('x').map(Number);
const phone = w < 700;
const shots = process.env.SHOTS;
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: w, height: h }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => /Transition was (skipped|aborted)/.test(e.message) || errors.push(e.message));
const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    // a card's try-out that failed leaves the editor for the next one
    await useTool('Back to the editor').catch(() => {});
    if (process.env.DBG) await page.screenshot({ path: `${process.env.DBG}/fail-${errors.length}.png` });
    errors.push(`${what}: ${String(e.message).split('\n')[0]}`);
  }
};
const shot = async (name) => shots && (await page.screenshot({ path: `${shots}/${name}-${phone ? 'phone' : w}.png` }));
const tab = async (name) => phone && (await page.getByRole('tab', { name }).click());
const rules = async () => (await page.getByLabel('Rules text').getAttribute('placeholder')) ?? '';
const only = (n) => !process.env.ONLY || process.env.ONLY === n;
const end = page.getByRole('button', { name: 'End Move & Cast' });

/** Presses a sandbox tool: in the bar over the board, or on phones in the game's Menu panel (closed again after). */
const useTool = async (name) => {
  let button = page.locator('.sandbox-bar').getByRole('button', { name, exact: true });
  const menuButton = page.getByRole('button', { name: 'Menu', exact: true });
  const menu = page.locator('.sandbox-menu');
  if (phone) {
    await page.keyboard.press('Escape');
    if (!(await menu.isVisible())) await menuButton.evaluate((b) => b.click());
    await menu.waitFor({ timeout: 5000 });
    button = menu.getByRole('button', { name, exact: true });
  }
  await button.waitFor({ timeout: 10000 });
  await button.evaluate((b) => b.click());
  if (phone && (await menu.isVisible())) await menuButton.evaluate((b) => b.click());
};
/** Our turn: answer the opponent's prompts (Pass, or the first option) until End Move & Cast shows. */
const ourTurn = async () => {
  const until = Date.now() + 120000;
  while (!(await end.isVisible())) {
    if (Date.now() > until) throw new Error('our turn never came back');
    const stopped = page.locator('.workshop-broken pre');
    if (await stopped.count()) throw new Error(`the sandbox stopped: ${await stopped.textContent()}`);
    const prompt = page.locator('.prompt');
    if (await prompt.isVisible()) {
      const pass = prompt.getByRole('button', { name: /^Pass/ });
      if (await pass.isVisible()) await pass.evaluate((b) => b.click()).catch(() => {});
      else
        await prompt
          .locator('.options > *, .card')
          .first()
          .evaluate((b) => b.click())
          .catch(() => {});
    }
    await page.waitForTimeout(250);
  }
};
/** A new card from blank, named, of a type, with a target (and range). */
const newCard = async (name, { type = 'neutral', targets, range }) => {
  await tab('Cards');
  await page.getByRole('button', { name: 'New card' }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'New spell'), null, { timeout: 5000 });
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Type', { exact: true }).selectOption(type);
  await page.getByLabel('What it targets').selectOption(targets);
  if (range) await page.getByLabel('Range', { exact: true }).selectOption(range);
};
/** The preview: ready, the power estimate beside it, and the expansion it needs. */
const preview = async (name, expansion, power) => {
  await tab('Preview');
  await page.locator(`.workshop-preview img[alt="${name}"]`).waitFor({ timeout: 10000 });
  await page.getByText('Ready to try.').waitFor({ timeout: 5000 });
  await page.getByText(new RegExp(`Uses ${expansion}`)).waitFor({ timeout: 5000 });
  // the power estimate speaks up only when the card is outside what the game's cards reach
  const notes = (await page.locator('.workshop-power[role=note]').allInnerTexts()).join(' ');
  const said = /Stronger than any card/.test(notes) ? 'strong' : /Weaker than any card/.test(notes) ? 'weak' : 'fair';
  if (said !== power) throw new Error(`power estimate ${said}, wanted ${power}: ${notes}`);
  await shot(`blocks-${name.replace(/\W+/g, '-')}`);
  await tab('Edit');
};
/** Casts the card in hand (at the first target when it asks) and returns the sandbox's "What it did" text. */
const cast = async (name, target) => {
  await ourTurn();
  await page.keyboard.press('Escape');
  await page
    .locator('.hand .card.usable', { hasText: name })
    .first()
    .evaluate((b) => b.click());
  await page
    .locator('.card-inspect .card-action, .card-inspect .card-target')
    .first()
    .evaluate((b) => b.click());
  if (target) {
    await page.locator('.options details').first().waitFor({ timeout: 10000 });
    await page.locator('.options details').evaluateAll((ds) => ds.forEach((d) => (d.open = true)));
    await page.locator('.options details .menu-item').first().click();
  }
  const result = page.locator('.sandbox-result');
  await result.getByRole('heading', { name: `What ${name} did` }).waitFor({ timeout: 20000 });
  await ourTurn();
  await result
    .locator('summary')
    .click()
    .catch(() => {});
  const said = (await result.innerText()).replace(/\s+/g, ' ');
  if (process.env.DBG) console.log(name, '=>', said);
  return said;
};
/** A fresh practice match: far from the opponent, out of its sight. */
const freshMatch = async () => {
  await useTool('Set-up');
  const dialog = page.getByRole('dialog', { name: 'Practice set-up' });
  await dialog.getByLabel('Where you start').selectOption({ label: 'Far away, out of sight' });
  await dialog.getByRole('button', { name: 'Start' }).click();
  await page
    .getByText(/^Turn 1\b/)
    .first()
    .waitFor({ timeout: 10000 });
};
/** Try it and cast the card. The practice opponent may still counter it (Negate Neutral, Absorb Spell): a fresh
 * match, a few times. */
const tryAndCast = async (name, { target = false } = {}) => {
  await page.getByRole('button', { name: 'Try it' }).click({ timeout: 10000 });
  await page.locator(`img[alt="${name}"]`).first().waitFor({ state: 'attached', timeout: 30000 });
  let said = '';
  for (let tries = 0; tries < 5; tries++) {
    await freshMatch();
    said = await cast(name, target);
    if (!/canceled/.test(said)) break;
  }
  return said;
};
const backToEditor = async () => {
  await useTool('Back to the editor');
  await page.getByRole('heading', { name: 'Edit card' }).waitFor({ timeout: 10000 });
};

await page.goto(`${base}/?view=2d`);
await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 20000 });
await page.getByRole('button', { name: 'Card Workshop' }).click();
await page.getByRole('heading', { name: 'Card Workshop' }).waitFor({ timeout: 15000 });

only('grendel') &&
  (await check('summons (Bestial Forces): Call Grendel', async () => {
    await newCard('Call Grendel', { targets: 'square', range: 'adjacent' });
    await page.getByLabel('Step 1', { exact: true }).selectOption('summon');
    await page.getByLabel('Creature', { exact: true }).selectOption('grendel');
    if (!/Grendel/.test(await rules())) throw new Error(`text ${await rules()}`);
    await preview('Call Grendel', 'Bestial Forces', 'fair');
    const said = await tryAndCast('Call Grendel', { target: true });
    await page.locator('[data-creature]').first().waitFor({ state: 'attached', timeout: 20000 });
    if (!/summons a Grendel/.test(said)) throw new Error(`panel: ${said}`);
    if (!/Grendel/.test((await page.locator('[data-creature]').first().getAttribute('aria-label')) ?? '')) throw new Error(`creature label; panel: ${said}`);
    await backToEditor();
  }));
only('bone') &&
  (await check('objects (Malefic Curses): Bone Garden', async () => {
    await newCard('Bone Garden', { targets: 'square', range: 'adjacent' });
    await page.getByLabel('Step 1', { exact: true }).selectOption('createObject');
    await page.getByLabel('Object', { exact: true }).selectOption('boneyard');
    if (!/Boneyard/i.test(await rules())) throw new Error(`text ${await rules()}`);
    await preview('Bone Garden', 'Malefic Curses', 'fair');
    const said = await tryAndCast('Bone Garden', { target: true });
    if (!/A Boneyard appeared/.test(said)) throw new Error(`panel: ${said}`);
    await backToEditor();
  }));
only('glamour') &&
  (await check('powers (Classic Grimoire): Fading Glamour', async () => {
    await newCard('Fading Glamour', { targets: 'self' });
    await page.getByLabel('Step 1', { exact: true }).selectOption('ugly');
    await page.getByRole('button', { name: 'Add a step' }).click();
    await page.getByLabel('Step 2', { exact: true }).selectOption('toughen');
    if (!/flee|sight/i.test(await rules()) || !/less damage/i.test(await rules())) throw new Error(`text ${await rules()}`);
    await preview('Fading Glamour', 'Classic Grimoire', 'fair');
    const said = await tryAndCast('Fading Glamour', { target: true });
    if (!/too hideous/.test(said) || !/1 less damage/.test(said) || !/for 2 turns/.test(said)) throw new Error(`panel: ${said}`);
    await backToEditor();
  }));
await browser.close();
if (errors.length) {
  console.error(`workshop-blocks${phone ? ' (phone)' : ''}: FAIL\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`workshop-blocks${phone ? ' (phone)' : ''}: ok`);
