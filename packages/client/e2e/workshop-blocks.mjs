// Workshop building blocks from card format versions 6-12 (specs/012-card-creator): one representative card per group,
// built in the editor, with its rules text, power estimate and "Uses <expansion>" notice checked, then played in "Try it"
// against a sandbox opponent that holds no counters (the set-up's own option), and the effect asserted: Ugly and damage
// reduction, a Shadow curtain, Trade Lairs, mist with a Skull Servant, a same-sector range and a marker on the board, a
// Totem Spirit summoned. The lifesteal Relic item, a creature attack and random and flash energy are checked in the
// editor and preview (and the energy card in hand). VIEWPORT=390x844 runs the phone layout.
// SHOTS=dir saves screenshots. Usage: BASE=http://localhost:3000 node e2e/workshop-blocks.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const [w, h] = (process.env.VIEWPORT ?? '1280x800').split('x').map(Number);
const phone = w < 700;
const shots = process.env.SHOTS;
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: w, height: h }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
const page = await context.newPage();
// the editor's sections start with some closed (specs/020-workshop-redesign): these runs open every one as it appears,
// and one check below presses a section's heading
await page.addInitScript(() => {
  const open = () => document.querySelectorAll('details.wr-sec:not([data-keep]), details.wr-adv').forEach((d) => (d.open = true));
  new MutationObserver(open).observe(document, { childList: true, subtree: true });
});
/** A choice in a segmented control by its group's label and the choice's value. */
const choose = (group, value) => page.locator(`[role=radiogroup][aria-label="${group}"] [data-value="${value}"]`).click();
/** Adds a step of a kind from the "Add a step" list. */
const addStep = async (kind) => {
  await page.getByRole('button', { name: 'Add a step' }).click();
  await page.locator(`.wr-menu-pop [data-value="${kind}"]`).click();
};
const errors = [];
page.on('pageerror', (e) => /Transition was (skipped|aborted)/.test(e.message) || errors.push(e.message));
const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    // a card's try-out that failed leaves the editor for the next one
    await useTool('Back to the editor').catch(() => {});
    if (process.env.DBG) await page.screenshot({ path: `${process.env.DBG}/fail-${what.replace(/\W+/g, '-').slice(0, 30)}.png` });
    errors.push(`${what}: ${String(e.message).split('\n')[0]}`);
  }
};
const shot = async (name) => shots && (await page.screenshot({ path: `${shots}/${name}-${phone ? 'phone' : w}.png` }));
/** The phone's compact layout (specs/020-workshop-redesign): the card list and the preview are sheets, opened from the bar. */
const tab = async (name) => {
  if (!phone) return;
  if (name === 'Cards') await page.getByRole('button', { name: 'Your cards' }).click();
  else if (name === 'Preview') await page.locator('.wr-mini').getByRole('button', { name: 'Preview' }).click();
  else if (await page.locator('dialog.wr-sheet[open]').count()) await page.keyboard.press('Escape');
};
/** A choice from the card list's + menu. */
const addCard = async (name) => {
  await tab('Cards');
  if (phone) return page.locator('dialog.wr-sheet').getByRole('button', { name, exact: true }).click();
  await page.getByRole('button', { name: 'Add a card' }).click();
  await page.locator('.wr-menu-pop').getByRole('button', { name, exact: true }).click();
};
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
  await addCard('New card');
  await page.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'New spell'), null, { timeout: 5000 });
  await page.getByLabel('Name', { exact: true }).fill(name);
  await choose('Type', type);
  if (targets) await page.getByLabel('What it targets').selectOption(targets);
  if (range) await choose('Range', range);
};
/** The preview: ready, the power estimate beside it, and the expansion it needs. */
const preview = async (name, expansion, power) => {
  await tab('Preview');
  await page.locator(`.workshop-preview img[alt="${name}"]`).waitFor({ timeout: 10000 });
  await page.getByText('Ready to try.').waitFor({ timeout: 20000 });
  if (expansion) await page.getByText(new RegExp(`Uses ${expansion}`)).waitFor({ timeout: 20000 });
  else if (await page.getByText(/^Uses /).count()) throw new Error('an expansion notice on a card that needs none');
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
/** A fresh practice match where the opponent holds no counters (the set-up's own option, so a cast is never canceled). */
const freshMatch = async (place = 'Your normal starting square') => {
  await useTool('Set-up');
  const dialog = page.getByRole('dialog', { name: 'Practice set-up' });
  await dialog.getByLabel('Where you start').selectOption({ label: place });
  await dialog.getByLabel(/The opponent holds no counters/).check();
  await dialog.getByRole('button', { name: 'Start' }).click();
  await page
    .getByText(/^Turn 1\b/)
    .first()
    .waitFor({ timeout: 10000 });
};
/** Try it and cast the card in a calm match. */
const tryAndCast = async (name, { target = false, place } = {}) => {
  await page.getByRole('button', { name: 'Try it' }).click({ timeout: 10000 });
  await page.locator(`img[alt="${name}"]`).first().waitFor({ state: 'attached', timeout: 30000 });
  await freshMatch(place);
  const said = await cast(name, target);
  if (/canceled/.test(said)) throw new Error(`the opponent countered the spell: ${said}`);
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

if (only('glamour'))
  await check('powers (Classic Grimoire): Fading Glamour', async () => {
    await newCard('Fading Glamour', { targets: 'self' });
    await page.getByLabel('Step 1', { exact: true }).selectOption('ugly');
    await addStep('toughen');
    if (!/flee|sight/i.test(await rules()) || !/less damage/i.test(await rules())) throw new Error(`text ${await rules()}`);
    await preview('Fading Glamour', 'Classic Grimoire', 'fair');
    const said = await tryAndCast('Fading Glamour', { target: true });
    if (!/too hideous/.test(said) || !/1 less damage/.test(said) || !/for 2 turns/.test(said)) throw new Error(`panel: ${said}`);
    await backToEditor();
  });
if (only('doors'))
  await check('walls and doors (Classic Grimoire): Shadow Passage', async () => {
    await newCard('Shadow Passage', { targets: 'edge', range: 'adjacent' });
    await page.getByLabel('Step 1', { exact: true }).selectOption('shadowWall');
    if (!/curtain of shadow/.test(await rules())) throw new Error(`text ${await rules()}`);
    await preview('Shadow Passage', 'Classic Grimoire', 'fair');
    const said = await tryAndCast('Shadow Passage', { target: true });
    if (!/curtain|shadow/i.test(said)) throw new Error(`panel: ${said}`);
    await backToEditor();
  });
if (only('lairs'))
  await check('Trade Lairs (Classic Grimoire)', async () => {
    await newCard('Lair Swap', { targets: 'wizard', range: 'anywhere' });
    await page.getByLabel('Step 1', { exact: true }).selectOption('tradeLairs');
    if (!/home/i.test(await rules())) throw new Error(`text ${await rules()}`);
    await preview('Lair Swap', 'Classic Grimoire', 'fair');
    const said = await tryAndCast('Lair Swap', { target: true, place: 'Next to the opponent' });
    if (!/trade home bases/.test(said)) throw new Error(`panel: ${said}`);
    await backToEditor();
  });
if (only('item'))
  await check('lifesteal item with the Relic trait', async () => {
    await newCard('Vampire Ring', { type: 'item' });
    await page.getByRole('button', { name: 'Add a stat' }).click();
    await page.getByLabel('Stat 1', { exact: true }).selectOption('lifesteal');
    await page.getByRole('button', { name: /^\+ \d+ more$/ }).click();
    await page.getByRole('button', { name: 'Relic', exact: true }).click();
    if (!/heals you/i.test(await rules())) throw new Error(`text ${await rules()}`);
    await preview('Vampire Ring', 'Bestial Forces', 'fair');
  });

if (only('mist'))
  await check('mist, Skull Servant, same-sector range and a marker (Malefic Curses): Grave Mist', async () => {
    await newCard('Grave Mist', { targets: 'square', range: 'sector' });
    await page.getByLabel('Step 1', { exact: true }).selectOption('createMist');
    await addStep('createObject');
    await page.getByLabel('Object', { exact: true }).selectOption('skull-servant');
    await page.getByLabel('Marker on what it leaves').selectOption({ label: 'Trap rune' });
    if (!/Prismatic Mist/i.test(await rules()) || !/Skull Servant/i.test(await rules())) throw new Error(`text ${await rules()}`);
    await preview('Grave Mist', 'Malefic Curses', 'fair');
    const said = await tryAndCast('Grave Mist', { target: true });
    if (!/Skull Servant appeared/.test(said) || !/mist/i.test(said)) throw new Error(`panel: ${said}`);
    // the marker over what the card left
    await page.locator('.card-marker:not(.card-marker-global)').first().waitFor({ state: 'attached', timeout: 10000 });
    await backToEditor();
  });
if (only('totem'))
  await check('Totem spirit and creature attacks (Bestial Forces)', async () => {
    await newCard('Spirit Call', { targets: 'square', range: 'adjacent' });
    await page.getByLabel('Step 1', { exact: true }).selectOption('summon');
    await page.getByLabel('Creature', { exact: true }).selectOption('totem-spirit');
    if (!/Totem Spirit/.test(await rules())) throw new Error(`text ${await rules()}`);
    await preview('Spirit Call', 'Bestial Forces', 'fair');
    const said = await tryAndCast('Spirit Call', { target: true });
    if (!/summons a Totem Spirit/.test(said)) throw new Error(`panel: ${said}`);
    await page.locator('[data-creature]').first().waitFor({ state: 'attached', timeout: 20000 });
    await backToEditor();
    await newCard('Beast Bolt', { type: 'attack', targets: 'wizard', range: 'los' });
    await page.getByLabel(/Also a creature attack/).check();
    await preview('Beast Bolt', 'Bestial Forces', 'fair');
  });
if (only('energy'))
  await check('random and flash energy cards', async () => {
    await addCard('Clone a card…');
    await page.getByLabel('Search by name or school').fill('Energy 4');
    await page
      .getByRole('button', { name: /^Clone Energy 4/ })
      .first()
      .click();
    await page.getByRole('heading', { name: 'Edit card' }).waitFor({ timeout: 20000 });
    await page.getByLabel('Name', { exact: true }).fill('Wild Surge');
    await choose('Kind of energy', 'random');
    await preview('Wild Surge', 'Malefic Curses', 'fair');
    await choose('Kind of energy', 'flash');
    await preview('Wild Surge', 'Bestial Forces', 'fair');
    await page.getByRole('button', { name: 'Try it' }).click({ timeout: 10000 });
    await page.locator('img[alt="Wild Surge"]').first().waitFor({ state: 'attached', timeout: 30000 });
    await backToEditor();
  });

await browser.close();
if (errors.length) {
  console.error(`workshop-blocks${phone ? ' (phone)' : ''}: FAIL\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`workshop-blocks${phone ? ' (phone)' : ''}: ok`);
