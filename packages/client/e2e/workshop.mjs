// Card Workshop (specs/012-card-creator phase 1): from the main menu, clone Fireball, change its name and damage, see
// the preview and the "Write it for me" text follow, reload and find the draft, try it in the sandbox and cast it,
// back to the editor; axe finds nothing; RTL mirrors. VIEW=3d runs it on the 3D table. VIEWPORT=390x844 runs the phone layout (tabs).
// SHOTS=dir saves screenshots. Usage: BASE=http://localhost:3000 node e2e/workshop.mjs
import AxeBuilder from '@axe-core/playwright';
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
// a view transition cut short (the next screen, or the phone's viewport settling) is not an error
page.on('pageerror', (e) => /Transition was (skipped|aborted)/.test(e.message) || errors.push(e.message));
const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    if (process.env.DBG) await page.screenshot({ path: `${process.env.DBG}/fail-${errors.length}.png` });
    errors.push(`${what}: ${String(e.message).split('\n')[0]}`);
  }
};
const shot = async (name) => shots && (await page.screenshot({ path: `${shots}/${name}-${phone ? 'phone' : `${w}`}.png` }));
/** Back to the editor: the sandbox's tool (the bar over the board, or the Menu panel on phones). */
const backFromSandbox = async () => {
  await useTool('Back to the editor');
  await page.getByRole('heading', { name: 'Edit card' }).waitFor({ timeout: 10000 });
};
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
const axe = async () => {
  // a tab or screen still fading in blends its text with the background: audit once every animation has finished
  await page.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running'), null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(200);
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  if (r.violations.length) throw new Error(r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0]?.target} ${v.nodes[0]?.failureSummary?.split('\n')[1] ?? ''}`).join(', '));
};

await page.goto(`${base}/?view=${process.env.VIEW ?? '2d'}`);
await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 20000 });
await check('open from the menu', async () => {
  await page.getByRole('button', { name: 'Card Workshop' }).click();
  await page.getByRole('heading', { name: 'Card Workshop' }).waitFor({ timeout: 15000 });
  if (new URL(page.url()).pathname !== '/workshop') throw new Error(`url ${page.url()}`);
});
await check('clone Fireball', async () => {
  await tab('Edit');
  await page.getByLabel('Search by name or school').fill('Fireball');
  await shot('browse');
  await page
    .getByRole('button', { name: /^Clone Fireball/ })
    .first()
    .click();
  await page.getByRole('heading', { name: 'Edit card' }).waitFor({ timeout: 20000 });
});
await check('edit the name and damage', async () => {
  await page.getByLabel('Name', { exact: true }).fill('Firebolt');
  const dmg = page.getByLabel('Damage', { exact: true });
  if ((await dmg.inputValue()) !== '5') throw new Error(`damage ${await dmg.inputValue()}`);
  await page.getByRole('button', { name: 'Less' }).first().click();
  await page.getByRole('button', { name: 'Less' }).first().click();
  if ((await dmg.inputValue()) !== '3') throw new Error(`damage after Less ${await dmg.inputValue()}`);
  const text = await page.getByLabel('Rules text').getAttribute('placeholder');
  if (!/\b3\b/.test(text ?? '') || /\b5\b/.test(text ?? '')) throw new Error(`generated text ${text}`);
  await shot('edit');
});
await check('preview', async () => {
  await tab('Preview');
  await page.locator('.workshop-preview img[alt="Firebolt"]').waitFor({ timeout: 10000 });
  await page.getByText('Ready to try.').waitFor({ timeout: 20000 });
  await shot('preview');
});
await check('sections: a heading closes and opens its section, and the closed one says what is in it', async () => {
  await tab('Edit');
  const sec = page.locator('details.wr-sec').first();
  await sec.evaluate((d) => d.setAttribute('data-keep', ''));
  await sec.locator('summary').click();
  if (await sec.evaluate((d) => d.open)) throw new Error('the section stays open');
  if (!(await sec.locator('summary .wr-sum').innerText()).trim()) throw new Error('a closed section has no summary');
  await sec.locator('summary').click();
  if (!(await sec.evaluate((d) => d.open))) throw new Error('the section does not open again');
  await sec.evaluate((d) => d.removeAttribute('data-keep'));
});
await check('validation', async () => {
  await tab('Edit');
  await page.getByLabel('Name', { exact: true }).fill('');
  await page.getByText('give the card a name').first().waitFor({ timeout: 5000 });
  if (!(await page.getByRole('button', { name: 'Try it' }).isDisabled())) throw new Error('Try it enabled on an invalid card');
  await page.getByLabel('Name', { exact: true }).fill('Firebolt');
});
// the look in play (specs/016-workshop-improvements WS-3): an effect suggests its paintings, a colour, sounds, a preview
await check('look in play: effect, paintings, colour, sounds, preview', async () => {
  await tab('Edit');
  const fx = page.getByRole('group', { name: 'In play' });
  await fx.getByRole('radio', { name: 'Beam', exact: true }).click({ timeout: 15000 });
  // the Painting section lists the effect's paintings first, as thumbnails
  const art = page.getByRole('radiogroup', { name: 'Painting', exact: true });
  await page.getByRole('radio', { name: 'Suggested for Beam' }).waitFor({ timeout: 5000 });
  await page.getByRole('radio', { name: 'Suggested for Beam' }).click();
  await art.getByRole('radio', { name: 'Mental Force' }).click();
  if ((await art.getByRole('radio', { checked: true }).getAttribute('aria-label')) !== 'Mental Force') throw new Error('the painting was not chosen');
  await fx.getByRole('radio', { name: 'Another colour' }).click();
  await fx.getByLabel('Pick a colour').fill('#202020');
  await fx.getByText('hard to see on the board').waitFor({ timeout: 5000 });
  await fx.getByRole('radio', { name: 'Rose', exact: true }).click();
  if (await fx.getByText('hard to see').count()) throw new Error('warning stays on a palette colour');
  await fx.getByLabel('Impact sound', { exact: true }).selectOption({ label: 'Silent' });
  await fx.getByLabel('Cast sound', { exact: true }).selectOption({ label: 'Portal' });
  await shot('fx-picker');
  // the preview plays it on a small board, beside the card
  await tab('Preview');
  await page.getByText('Ready to try.').waitFor({ timeout: 20000 });
  await page.locator('.workshop-preview').getByRole('button', { name: 'Play effect' }).click({ timeout: 10000 });
  await page.locator('.workshop-fx-preview svg').first().waitFor({ timeout: 10000 });
  await shot('fx-preview');
  // the card is one choice away, and the picker is a radio group of Card, 2D and 3D
  await page.locator('.workshop-preview').getByRole('radio', { name: 'Card', exact: true }).click();
  await page.locator('.workshop-preview img[alt="Firebolt"]').waitFor({ timeout: 20000 });
  await page.locator('.workshop-preview').getByRole('radio', { name: '2D', exact: true }).click();
  // the 3D vignette (workshop3d runs with WebGL): the same effect on a 3D stage, its own lazy chunk; 2D keeps the board
  if (process.env.VIEW === '3d') {
    const view3d = page.locator('.workshop-preview').getByRole('radio', { name: '3D', exact: true });
    await view3d.click({ timeout: 10000 });
    await page.locator('.workshop-fx-stage canvas').waitFor({ timeout: 20000 });
    await page.locator('.workshop-preview').getByRole('button', { name: 'Play effect' }).click();
    if (await page.locator('.workshop-fx-preview svg').count()) throw new Error('the 2D board stays beside the 3D stage');
    await shot('fx-preview-3d');
    await page.locator('.workshop-preview').getByRole('radio', { name: '2D', exact: true }).click();
    await page.locator('.workshop-fx-preview svg').first().waitFor({ timeout: 10000 });
  }
  await tab('Edit');
});
await check('accessible', axe);
await check('drafts persist', async () => {
  await page.waitForTimeout(600);
  await page.reload();
  await page.getByRole('heading', { name: 'Card Workshop' }).waitFor({ timeout: 15000 });
  await tab('Cards');
  await page.locator('.workshop-draft', { hasText: 'Firebolt' }).first().waitFor({ timeout: 5000 });
});
await check('sandbox: the card in hand', async () => {
  await page.locator('.workshop-draft', { hasText: 'Firebolt' }).first().click();
  await tab('Edit');
  await page.getByRole('button', { name: 'Try it' }).click();
  await page.locator('.game, .board, [data-board]').first().waitFor({ timeout: 30000 });
  // the hand's faces are drawn once the table is up (slow on a busy phone runner)
  await page.locator('img[alt="Firebolt"]').first().waitFor({ state: 'attached', timeout: 30000 });
  await page.waitForTimeout(500);
  await shot('sandbox');
});
// the practice opponent takes its turn and hands it back, so the card can be cast again (wiz-war-6hqg)
const end = page.getByRole('button', { name: 'End Move & Cast' });
const turn = async () =>
  Number(
    (
      await page
        .getByText(/^Turn \d+/)
        .first()
        .textContent({ timeout: 5000 })
    )?.match(/\d+/)?.[0],
  );
// the match is over (a wizard died): the turn line ends in 'Game over'
const over = async () =>
  /Game over/.test(
    (await page
      .getByText(/^Turn \d+/)
      .first()
      .textContent({ timeout: 2000 })
      .catch(() => '')) ?? '',
  );
// our turn again: answer the opponent's spells on the way (Pass, or confirm whatever a prompt asks). Returns false
// when the match ended instead (`orOver`; three Firebolts and the AI's own spells can kill either wizard)
const D3 = process.env.VIEW === '3d';
const ourTurn = async ({ orOver = false } = {}) => {
  const started = Date.now();
  let pressed = 'nothing';
  // the 3D table on software GL blocks the page for seconds per frame under load (a DOM click on a prompt's button
  // timed out at 2 s, wiz-war-96rd): each answer there takes several seconds, so the 3D run waits longer and per press
  const until = started + (D3 ? 300000 : 120000);
  while (!(await end.isVisible())) {
    if (orOver && (await over())) return false;
    if (Date.now() > until) {
      const line = await page
        .getByText(/^Turn \d+/)
        .first()
        .textContent({ timeout: 2000 })
        .catch(() => '?');
      const asked = await page
        .locator('.prompt')
        .first()
        .innerText({ timeout: 2000 })
        .catch(() => null);
      const said = await page
        .locator('.ui-toast, [role=alert]')
        .first()
        .textContent({ timeout: 500 })
        .catch(() => null);
      throw new Error(`our turn never came back (${line}; prompt ${asked === null ? 'none' : JSON.stringify(asked.slice(0, 300))}; last pressed ${pressed}; error ${said})`);
    }
    // the software-rendered 3D table in CI draws every one of the opponent's moves slowly: after 45 s of its real
    // turn, skip the rest (the 2D and phone runs watch whole turns)
    if (process.env.VIEW === '3d' && Date.now() - started > 45000 && !(await page.locator('.prompt').isVisible())) await useTool('Skip their turn', { ifEnabled: true }).catch(() => {});
    // a stopped sandbox says why
    const stopped = page.locator('.workshop-broken pre');
    if (await stopped.count()) throw new Error(`the sandbox stopped: ${await stopped.textContent()}`);
    const prompt = page.locator('.prompt');
    if (await prompt.isVisible()) {
      const pass = prompt.getByRole('button', { name: /^Pass/ });
      // a real click, else the button's own (the 3D table redraws under a slow frame and the button never holds still)
      const press = async (l) => {
        const what = await l.textContent({ timeout: 1000 }).catch(() => null);
        pressed = `${what?.slice(0, 40)}: ${await l
          .click({ timeout: 2000 })
          .then(() => 'clicked')
          .catch(() =>
            l
              .evaluate((b) => b.click(), null, { timeout: D3 ? 15000 : 2000 })
              .then(
                () => 'DOM click',
                (e) => e.message.split('\n')[0],
              ),
          )}`;
      };
      if (await pass.isVisible()) await press(pass);
      else {
        await press(prompt.locator('.options > *, .card').first());
        // a pick-several prompt confirms (not an option that happens to start with Discard, like Brain Burn's)
        const confirm = prompt
          .locator('.row.end')
          .getByRole('button', { name: /^(Confirm|Discard)/ })
          .first();
        if (await confirm.isVisible().catch(() => false)) await press(confirm);
      }
    }
    await page.waitForTimeout(250);
  }
  return true;
};
/** Casts the Firebolt in hand, at `at` when it's one of the targets (else the first), and ends the turn. */
const castFirebolt = async (at, { must = true } = {}) => {
  await page.keyboard.press('Escape'); // a card zoomed by the last tap (phones)
  const card = page.locator('.hand .card.usable', { hasText: 'Firebolt' }).first();
  // the opponent can take the copies (a stolen card, a forced discard): later cycles just pass the turn then
  if (!must && !(await card.count())) return false;
  // the fanned phone hand overlaps its cards: press the button itself
  await card.evaluate((b) => b.click());
  const step = (what) => (e) => {
    throw new Error(`${what}: ${e.message.replace(/\s*\n\s*/g, ' | ').slice(0, 1500)}`);
  };
  // the button itself: a real click on the busy 3D table can hang after it lands (waiting for navigations)
  await page
    .locator('.card-inspect .card-target')
    .evaluate((b) => b.click())
    .catch(step('the target button'));
  // the target list renders after the tap: open its groups only once they are there, or the items stay hidden
  await page.locator('.options details').first().waitFor({ timeout: 10000 }).catch(step('the target list'));
  await page.locator('.options details').evaluateAll((ds) => ds.forEach((d) => (d.open = true)));
  const items = page.locator('.options details .menu-item');
  const wanted = at ? items.filter({ hasText: at }) : items;
  await ((await wanted.count()) ? wanted : items).first().click().catch(step('a target'));
  return true;
};
const endTurn = async () => {
  // the opponent may answer the cast first: End Move & Cast is back once that's settled
  await ourTurn();
  // on the 3D table a real click can land and then hang (Chromium stops answering presses there under load, see
  // creatures.mjs): press the button itself
  await (D3 ? end.evaluate((b) => b.click()) : end.click()).catch((e) => {
    throw new Error(`End Move & Cast: ${e.message.replace(/\s*\n\s*/g, ' | ').slice(0, 1500)}`);
  });
  // draw the card's next copy from the top of the deck
  const draw = page.getByRole('button', { name: /^Draw \d/ }).first();
  await draw.waitFor({ timeout: 10000 });
  await draw.evaluate((b) => b.click()); // the 3D table keeps its buttons moving
};
/** Presses a sandbox tool: in the bar over the board, or on phones in the game's Menu panel (closed again after).
 * `ifEnabled`: only when it can be pressed; returns whether it was. */
const useTool = async (name, { ifEnabled = false } = {}) => {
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
  const go = !ifEnabled || (await button.isEnabled().catch(() => false));
  // the Menu panel slides in and the 3D table keeps moving: press the button itself rather than wait for it to settle
  if (go) await button.evaluate((b) => b.click());
  if (phone && (await menu.isVisible())) await menuButton.evaluate((b) => b.click());
  return go;
};
await check('sandbox: cast, the AI plays, cast again (3 cycles)', async () => {
  for (let c = 1; c <= 3; c++) {
    await ourTurn();
    const before = await turn();
    await castFirebolt(undefined, { must: c === 1 });
    // the Firebolt (or an answer to it) can end the match too
    if (!(await ourTurn({ orOver: true }))) break;
    await endTurn();
    // a wizard died: the AI did hand the turn back until then (the next step starts a fresh set-up)
    if (!(await ourTurn({ orOver: true }))) break;
    if ((await turn()) <= before) throw new Error(`cycle ${c}: the turn did not come back (turn ${before})`);
  }
  if (await page.getByRole('heading', { name: 'The practice match stopped' }).count()) throw new Error('sandbox broke');
});
// the test bench (specs/016-workshop-improvements WS-1): a set-up, what the card did, Cast again, Skip, Reset
await check('sandbox: set-up next to the opponent, what the card did', async () => {
  await useTool('Set-up');
  const dialog = page.getByRole('dialog', { name: 'Practice set-up' });
  await dialog.getByLabel('Where you start').selectOption({ label: 'Next to the opponent' });
  await dialog.getByLabel('Energy in your hand').selectOption({ label: 'Lots (4, 4, 5 and 5)' });
  await dialog.getByRole('button', { name: 'Start' }).click();
  await page
    .getByText(/^Turn 1\b/)
    .first()
    .waitFor({ timeout: 10000 });
  await ourTurn();
  await castFirebolt('Practice wizard');
  const result = page.locator('.sandbox-result');
  await result.getByRole('heading', { name: 'What Firebolt did' }).waitFor({ timeout: 10000 });
  await ourTurn(); // the opponent may answer the spell
  // the lines, or 'Nothing has changed yet.' (a countered or missed spell)
  await result.locator('li, p').first().waitFor({ timeout: 10000 });
  if (!(await page.locator('.log-highlight').count()) && !(await result.locator('details li').count())) throw new Error('no Chronicle line highlighted');
  await shot('sandbox-result');
  await new AxeBuilder({ page })
    .include('.sandbox-result')
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze()
    .then((r) => {
      if (r.violations.length) throw new Error(r.violations.map((v) => v.id).join(', '));
    });
});
await check('sandbox: Cast again, Skip their turn, Reset', async () => {
  await useTool('Cast again');
  await page.locator('.sandbox-result').waitFor({ state: 'detached', timeout: 5000 });
  const copies = await page.locator('.hand .card', { hasText: 'Firebolt' }).count();
  if (copies !== 2) throw new Error(`Cast again: ${copies} Firebolts in hand`);
  await endTurn();
  // the opponent may already be answering: skip as soon as it is its turn
  const t0 = Date.now();
  while (!(await end.isVisible()) && Date.now() - t0 < 20000) {
    if (!(await page.locator('.prompt').isVisible()) && (await useTool('Skip their turn', { ifEnabled: true }))) break;
    await page.waitForTimeout(300);
  }
  await ourTurn();
  if ((await turn()) < 2) throw new Error('Skip: the turn did not come back');
  await useTool('Reset');
  await page
    .getByText(/^Turn 1\b/)
    .first()
    .waitFor({ timeout: 10000 });
  await ourTurn();
  await backFromSandbox();
});
await check('blocks: a new card from blank', async () => {
  await addCard('New card');
  // the new card's editor (not the one open before it)
  await page.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'New spell'), null, { timeout: 5000 });
  // a new card takes the keyboard focus in its name field
  await page.waitForFunction(() => document.activeElement?.matches?.('.workshop-editor input') && document.activeElement.value === 'New spell', null, { timeout: 5000 });
  await page.getByLabel('Name', { exact: true }).fill('Thunderclap');
  await page.getByLabel('Number', { exact: true }).first().fill('4');
  await addStep('stun');
  const text = await page.getByLabel('Rules text').getAttribute('placeholder');
  if (!/Deal 4 magical damage/.test(text ?? '') || !/stunned/.test(text ?? '')) throw new Error(`generated text ${text}`);
  await page.getByRole('button', { name: 'Move step 2 up' }).click();
  if ((await page.getByLabel('Step 1', { exact: true }).inputValue()) !== 'stun') throw new Error('step not moved');
  await shot('blocks');
  await tab('Preview');
  await page.locator('.workshop-preview img[alt="Thunderclap"]').waitFor({ timeout: 10000 });
  await page.getByText('Ready to try.').waitFor({ timeout: 20000 });
  await tab('Edit');
  await page.getByLabel('Number', { exact: true }).first().fill('6');
  await page.getByLabel('Number', { exact: true }).nth(1).fill('12');
  await tab('Preview');
  await page.getByText(/Stronger than any card in the game/).waitFor({ timeout: 20000 });
  await shot('blocks-preview');
  await tab('Edit');
});
await check('blocks: accessible', axe);
// the editor's dropdowns (a select's list is painted by the page, so an ancestor that clips it hides it): each one is opened
// and chosen from with the mouse, and the card's rules text follows. A list that never shows fails the option's click
const rulesText = async () => (await page.getByLabel('Rules text').getAttribute('placeholder')) ?? '';
const pick = async (label, option, expected) => {
  const select = page.getByLabel(label, { exact: true });
  await select.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {
    throw new Error(`${label}: no such dropdown`);
  });
  await select.click();
  await select
    .locator('option')
    .filter({ hasText: option })
    .first()
    .click({ timeout: 5000 })
    .catch((e) => {
      throw new Error(`${label}: the list does not open to ${option}: ${String(e.message).split('\n')[0]}`);
    });
  await page
    .waitForFunction(([re, flags]) => new RegExp(re, flags).test(document.querySelector('textarea[placeholder]')?.getAttribute('placeholder') ?? ''), [expected.source, expected.flags], {
      timeout: 5000,
    })
    .catch(async () => {
      throw new Error(`${label} → ${option}: rules text did not change to ${expected}: ${await rulesText()}`);
    });
};
await check('dropdowns: What it does lists open and a pick changes the card', async () => {
  await tab('Edit');
  await pick('Kind of damage', 'Physical', /physical damage/i);
  await pick('Element', 'Fire', /fire/i);
  await pick('Step 1', 'Heal', /heal/i);
  await addStep('discard');
  await pick('What it targets', 'Yourself', /yourself|you /i);
  await pick('Step 1', 'Give yourself a power', /strong/i);
  const before = await rulesText();
  await pick('Power', 'Ward', /blocked/i);
  if ((await rulesText()) === before) throw new Error('the power pick left the rules text as it was');
  await pick('What it targets', 'A square', /square/i);
  await pick('Step 1', 'Create an object', /\b(rosebush|thornbush|stone block|dust cloud)\b/i);
  await pick('Object', 'Stone Block', /stone block/i);
});
/** Every dropdown on the screen opens its list on the page: the first option answers a hit test at its centre. */
const unpainted = async () => {
  const bad = [];
  const selects = page.locator('.workshop select:visible');
  for (let i = 0; i < (await selects.count()); i++) {
    const select = selects.nth(i);
    await select.scrollIntoViewIfNeeded();
    await select.click();
    const shown = await select.evaluate((s) => {
      const r = s.options[0].getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return Boolean(hit) && s.contains(hit);
    });
    if (!shown) bad.push(await select.evaluate((s) => s.labels?.[0]?.textContent ?? s.id));
    await page.keyboard.press('Escape');
  }
  return bad;
};
await check('dropdowns: every list in the editor is painted', async () => {
  const bad = await unpainted();
  if (bad.length) throw new Error(`lists that do not show: ${bad.join(', ')}`);
});
// the keyboard alone (specs/020-workshop-redesign FR-3): a choice is one tab stop and its arrows choose; Space presses a chip;
await check('keyboard: arrows choose, Space toggles a trait chip', async () => {
  await tab('Edit');
  const type = page.locator('[role=radiogroup][aria-label="Type"]');
  await type.locator('[aria-checked=true]').focus();
  const now = () => type.locator('[aria-checked=true]').getAttribute('data-value');
  await page.keyboard.press('ArrowRight');
  if ((await now()) !== 'neutral') throw new Error(`ArrowRight chose ${await now()}`);
  await page.keyboard.press('End');
  if ((await now()) !== 'item') throw new Error(`End chose ${await now()}`);
  await page.keyboard.press('Home');
  if ((await now()) !== 'attack') throw new Error(`Home chose ${await now()}`);
  if ((await type.locator('[role=radio][tabindex="0"]').count()) !== 1) throw new Error('a choice is not one tab stop');
  const fire = page.getByRole('button', { name: 'Fire', exact: true });
  await fire.focus();
  await page.keyboard.press('Space');
  if ((await fire.getAttribute('aria-pressed')) !== 'true') throw new Error('Space did not press the chip');
  await page.keyboard.press('Space');
});
await check('v6: expansion and Grimoire blocks', async () => {
  await addCard('New card');
  await page.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'New spell'), null, { timeout: 5000 });
  await page.getByLabel('Name', { exact: true }).fill('Sector Twist');
  await choose('Type', 'neutral');
  await page.getByLabel('What it targets').selectOption({ label: 'A sector board' });
  await page.getByLabel('Step 1', { exact: true }).selectOption({ label: 'Swap with another sector (Classic Grimoire)' });
  const text = await page.getByLabel('Rules text').getAttribute('placeholder');
  if (!/Swap it with another sector/.test(text ?? '')) throw new Error(`v6 text ${text}`);
  await tab('Preview');
  await page.getByText(/Uses Classic Grimoire/).waitFor({ timeout: 20000 });
  await shot('v6-swap');
  await tab('Edit');
});
await check('v6: accessible', axe);
await check('v2: an item, an area attack and a global effect', async () => {
  await addCard('New card');
  await page.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'New spell'), null, { timeout: 5000 });
  await page.getByLabel('Name', { exact: true }).fill('Swiftstone');
  await choose('Type', 'item');
  await page.getByRole('button', { name: 'Add a use' }).waitFor({ timeout: 10000 });
  const itemText = await page.getByLabel('Rules text').getAttribute('placeholder');
  if (!/While carried: speed plus 1\./.test(itemText ?? '')) throw new Error(`item text ${itemText}`);
  await shot('v2-item');
  // an area attack
  await choose('Type', 'attack');
  await page.getByLabel('What it targets').selectOption({ label: 'Every wizard in an area' });
  await page.getByLabel('Area', { exact: true }).selectOption({ label: 'Next to you' });
  const areaText = await page.getByLabel('Rules text').getAttribute('placeholder');
  if (!/Every wizard next to you is a target/.test(areaText ?? '')) throw new Error(`area text ${areaText}`);
  // a global effect: the whole board, sight limited to 2 squares, everyone drops everything
  await choose('Type', 'neutral');
  await page.getByLabel('What it targets').selectOption({ label: 'The whole board (a global effect)' });
  await page.getByLabel('Squares of sight').fill('2');
  await page.getByRole('button', { name: 'Add an effect as it starts' }).click();
  // its marker and tint over the board (specs/016-workshop-improvements WS-4)
  await page.getByLabel('Marker over the board').selectOption({ label: 'Gravity rune' });
  await page.getByLabel('Board tint while it lasts').selectOption({ label: 'Gold' });
  const globalText = await page.getByLabel('Rules text').getAttribute('placeholder');
  if (!/No one can see farther than 2 squares/.test(globalText ?? '') || !/drops all items/.test(globalText ?? '')) throw new Error(`global text ${globalText}`);
  await tab('Preview');
  await page.getByText('Ready to try.').waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500); // the card face redraws after the text
  await shot('v2-global');
  await tab('Edit');
});
await check('v2: accessible', axe);
await check('v2: try the global effect', async () => {
  await page.getByRole('button', { name: 'Try it' }).click({ timeout: 10000 });
  await page.locator('img[alt="Swiftstone"]').first().waitFor({ state: 'attached', timeout: 30000 });
  // cast it: the board shows its marker and tint
  await page.keyboard.press('Escape');
  await page
    .locator('.hand .card.usable', { hasText: 'Swiftstone' })
    .first()
    .evaluate((b) => b.click());
  const act = page.locator('.card-inspect .card-action, .card-inspect .card-target').first();
  await act.evaluate((b) => b.click());
  // the 2D board draws it in the page; the 3D table in its canvas (the result panel shows the cast happened)
  if (process.env.VIEW === '3d') await page.locator('.sandbox-result').waitFor({ timeout: 20000 });
  // the practice opponent may answer it: pass on any prompt that asks us (wiz-war-1ve4.7: the marker waited for
  // our answer), then the marker shows unless the answer canceled the spell
  else {
    await ourTurn();
    const marker = page.locator('.card-marker-global').first();
    if (
      !(await marker.waitFor({ state: 'attached', timeout: 20000 }).then(
        () => true,
        () => false,
      )) &&
      !(await page.getByText(/Swiftstone is canceled/).count())
    )
      throw new Error('no global marker, and the spell was not canceled');
  }
  await shot('v2-sandbox');
  await backFromSandbox();
});
// a practice opponent that can't start stops the sandbox with its message, never silently (WS-1.5)
await check('sandbox: a broken opponent shows its error', async () => {
  await page.route('**/sandbox.worker*', (r) => r.abort());
  try {
    await page.getByRole('button', { name: 'Try it' }).click({ timeout: 10000 });
    await end.waitFor({ timeout: 60000 });
    await endTurn();
    await page.getByRole('heading', { name: 'The practice match stopped' }).waitFor({ timeout: 75000 });
    for (const name of ['Reset', 'Copy details', 'Back to the editor']) await page.getByRole('button', { name, exact: true }).waitFor({ timeout: 5000 });
    await page.getByText("The practice opponent couldn't play.").waitFor({ timeout: 5000 });
    await shot('sandbox-broken');
    await page.getByRole('button', { name: 'Back to the editor', exact: true }).click();
    await page.getByRole('heading', { name: 'Edit card' }).waitFor({ timeout: 10000 });
  } finally {
    await page.unroute('**/sandbox.worker*');
  }
});
await check('right to left', async () => {
  await page.evaluate(() => (document.documentElement.dir = 'rtl'));
  await shot('rtl');
  const dir = await page.locator('.workshop').evaluate((el) => getComputedStyle(el).direction);
  if (dir !== 'rtl') throw new Error(`direction ${dir}`);
  await page.evaluate(() => (document.documentElement.dir = 'ltr'));
});
await check('back to the menu', async () => {
  await page.getByRole('button', { name: 'Back to the menu' }).click();
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 10000 });
});
await browser.close();
if (errors.length) {
  console.error(`workshop${phone ? ' (phone)' : ''}: FAIL\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`workshop${phone ? ' (phone)' : ''}: ok`);
