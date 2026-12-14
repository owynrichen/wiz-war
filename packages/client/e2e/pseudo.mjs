// Pseudo-locale soak in a real browser (specs/005-localization SC-001, SC-004): for each test language, walk the
// lobby, waiting room, a whole match against the AI (2D, then 3D for a few turns), the Library and the replay,
// and report any English left on screen (text, tooltips, screen-reader labels, placeholders), any text clipped by
// its box, and, right to left, whether the layout mirrored.
// Usage: BASE=http://localhost:3000 [LANGS=pseudo,pseudo-rtl] [TURNS=12] [VIEWPORT=1440x900] [OUT=dir] node e2e/pseudo.mjs
import { chromium } from 'playwright';
import { tabRowInside } from './tabRow.mjs';
import { scan } from './scanText.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const langs = (process.env.LANGS ?? 'pseudo,pseudo-rtl').split(',');
const maxTurns = Number(process.env.TURNS ?? 12);
const out = process.env.OUT;
const [vw, vh] = (process.env.VIEWPORT ?? '1440x900').split('x').map(Number);
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });

// self-check: the clip scan skips visually hidden text but still catches a visible clipped button
{
  const page = await browser.newPage();
  await page.setContent(
    `<style>.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}</style>` +
      `<fieldset><legend class="sr-only">Ŝçŕéééñ ŕéééåðéŕ ŀéĝéñð ţĥåţ ĩš ŵåý ţóó ŀóñĝ</legend></fieldset>` +
      `<button style="width:40px;overflow:hidden;white-space:nowrap">Ŵåý ţóó ŀóñĝ ƀûţţóñ ļåƀéļ</button>`,
  );
  const hits = (await scan(page, 'self-check')).filter((f) => f.includes('clipped'));
  await page.close();
  if (hits.length !== 1 || !hits[0].includes('<button')) {
    console.error('pseudo-locale soak self-check failed: clip scan should flag only the visible button, got', hits);
    process.exit(1);
  }
}
const problems = [];

for (const lang of langs) {
  const page = await browser.newPage({ viewport: { width: vw, height: vh } });
  // the tutor's dialog folds once said (wiz-war-7et); the scan reads it open
  await page.addInitScript(() => localStorage.getItem('wizwar.settings') || localStorage.setItem('wizwar.settings', JSON.stringify({ v: 3, values: { 'accessibility.keepBubble': true } })));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const look = async (where) => {
    problems.push(...(await scan(page, `[${lang}] ${where}`)));
    if (out) await page.screenshot({ path: `${out}/${lang}-${where.replace(/\W+/g, '-')}.png` });
  };

  // lobby
  await page.goto(`${base}/?lang=${lang}&view=2d`);
  await page.locator('main.lobby').waitFor();
  await page.waitForTimeout(500);
  const dir = await page.evaluate(() => document.documentElement.dir);
  if (dir !== (lang.endsWith('rtl') ? 'rtl' : 'ltr')) problems.push(`[${lang}] <html dir> is ${dir}`);
  await look('lobby');
  if (lang.endsWith('rtl')) {
    // mirrored: in the menu's bar the title (at the start) sits to the right of the gem row (wiz-war-n7h)
    const [a, b] = await page.locator('.menu-panel > .ui-title, .menu-panel > .menu-nav').evaluateAll((els) => els.slice(0, 2).map((e) => e.getBoundingClientRect().left));
    // (a phone stacks them: there both start at the same edge, and the bar's direction is checked)
    const stacked = a === b && (await page.locator('.menu-panel').evaluate((e) => getComputedStyle(e).direction === 'rtl'));
    if (!(a > b) && !stacked) problems.push(`[${lang}] lobby is not mirrored (title at ${a}, gems at ${b})`);
  }

  // the tutorials (wiz-war-3e3.4.2.4): the menu sheet, the guide's bubble, the Leave confirmation and the end screen; right to left, the guide sits in the right-hand corner
  await page.locator('.menu-buttons button').nth(1).click();
  await page.locator('.tutorial-menu').waitFor();
  await look('tutorial-menu');
  await page.goto(`${base}/tutorial/basic?lang=${lang}&view=2d`);
  await page.locator('.guide[data-step="welcome"]').waitFor({ timeout: 30000 });
  await page.waitForTimeout(800);
  await look('tutorial-welcome');
  // (a phone has no corner: the guide spans the width there)
  if (page.viewportSize().width > 600) {
    // the guide's corner (the reserved slot) is the start corner: on the right, right to left
    const r = await page.locator('.tutorial-slot').boundingBox();
    if (lang.endsWith('rtl') ? r.x < 720 : r.x > 720) problems.push(`[${lang}] tutorial guide's corner is on the wrong side (x ${Math.round(r.x)})`);
    const place = await page.locator('.guide').getAttribute('data-place');
    const b = await page.locator('.guide-portrait').boundingBox();
    const startSide = lang.endsWith('rtl') ? b.x > 720 : b.x < 720;
    if ((place === 'home' || place === 'top') !== startSide) problems.push(`[${lang}] guide placed ${place} but drawn on the other side`);
  }
  await page.locator('.guide-next').click();
  await page.locator('.guide[data-step="move"]').waitFor();
  await page.waitForTimeout(500);
  await look('tutorial-move');
  await page.locator('.guide-leave').click();
  await page.locator('dialog.ui-dialog[open]').waitFor();
  await look('tutorial-leave');
  await page.keyboard.press('Escape');
  for (let i = 0; i < 8; i++) await page.locator('.guide-skip').click();
  await page.locator('.guide-end').waitFor({ timeout: 15000 });
  await look('tutorial-end');
  await page.goto(`${base}/?lang=${lang}&view=2d`);
  await page.locator('main.lobby').waitFor();

  // the settings menu (wiz-war-3e3.14.1): every tab, then a change kept across a reload (?lang stays an override)
  await page.locator('.settings-link').click();
  const settings = page.locator('dialog.ui-dialog[open]');
  const stabs = settings.getByRole('tab');
  for (let i = 0; i < (await stabs.count()); i++) {
    await stabs.nth(i).click();
    await look(`settings tab ${i}`);
    // the tab row (tabs and scroll arrows) stays inside the dialog's frame
    problems.push(...(await tabRowInside(settings)).map((m) => `[${lang}] settings tab ${i}: ${m}`));
  }
  await stabs.first().click();
  await settings.locator('select').first().selectOption('high');
  await page.keyboard.press('Escape');
  await page.reload();
  await page.locator('main.lobby').waitFor();
  await page.keyboard.press('o');
  if ((await settings.locator('select').first().inputValue()) !== 'high') problems.push(`[${lang}] settings: quality did not survive a reload`);
  if ((await page.evaluate(() => document.documentElement.dir)) !== dir) problems.push(`[${lang}] settings: language lost after a reload`);
  await settings.locator('.ui-dialog-actions button').nth(1).click();
  await page.keyboard.press('Escape');

  // waiting room, then a match against the AI
  // the create form's selects: players, board side, fill empty seats
  const create = page.locator('form', { has: page.locator('option[value="competitive"]') }).first();
  await create.locator('select').nth(0).selectOption('3');
  await create.locator('select').nth(2).selectOption('competitive');
  await create.locator('button[type=submit]').click();
  await page.locator('.seats').waitFor();
  await look('waiting room');
  await page.locator('button.primary').last().click();
  await page.locator('svg.board').waitFor({ timeout: 30000 });

  let turns = 0;
  const t0 = Date.now();
  while (turns < maxTurns && Date.now() - t0 < 6 * 60_000) {
    if (
      await page
        .locator('.endgame')
        .isVisible()
        .catch(() => false)
    )
      break;
    const prompt = page.locator('.prompt');
    if (await prompt.isVisible().catch(() => false)) {
      await look(`prompt ${turns}`);
      const pick = prompt.locator('.menu-item, .hand .card.usable').first();
      if (await pick.isVisible().catch(() => false)) await pick.click().catch(() => {});
      const ok = prompt.locator('button.primary:not([disabled])');
      if (await ok.isVisible().catch(() => false)) await ok.click().catch(() => {});
      await page.waitForTimeout(300);
      continue;
    }
    const end = page.locator('.action-bar .end-turn').first();
    if (await end.isVisible().catch(() => false)) {
      // select a usable card now and then, to show the card panel and its options
      const card = page.locator('.hand .card.usable').first();
      if (turns % 3 === 1 && (await card.isVisible().catch(() => false))) {
        // a DOM click: on a phone the hand is fanned and the next card overlaps this one's centre (wiz-war-830.7.5.19)
        await card.evaluate((e) => e.click());
        await page.waitForTimeout(300);
        await look(`card options ${turns}`);
      }
      if (turns % 4 === 0) await look(`turn ${turns}`);
      if (turns === 3) {
        // the same match in 3D (DOM clicks: an opponent's prompt can open over the panel at any moment; the board view is in the game's Menu panel; put any selected card back first)
        await page.keyboard.press('Escape');
        const menu = page.locator('.ui-floating[data-panel=menu] .ui-edgetab');
        await menu.evaluate((e) => e.click());
        await page
          .locator('.view-toggle button')
          .nth(1)
          .evaluate((e) => e.click());
        await page.locator('.board3d canvas').waitFor({ timeout: 60000 });
        await page.waitForTimeout(3000);
        await look('3D board');
        await page.keyboard.press('Escape');
        if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.evaluate((e) => e.click());
        await page
          .locator('.view-toggle button')
          .nth(0)
          .evaluate((e) => e.click());
        await page.locator('svg.board').waitFor();
        await menu.evaluate((e) => e.click());
      }
      await end.click().catch(() => {});
      turns++;
    }
    const draw = page.locator('.discard-draw button.primary');
    if (await draw.isVisible().catch(() => false)) await draw.click().catch(() => {});
    await page.waitForTimeout(400);
  }
  await look('game log');

  if (
    await page
      .locator('.endgame')
      .isVisible()
      .catch(() => false)
  ) {
    await look('end of game');
    await page.locator('.endgame button').first().click();
    await page.locator('main.replay').waitFor({ timeout: 30000 });
    await page.waitForTimeout(800);
    await look('replay');
    await page.locator('main.replay .row.spread button.small').first().click();
    await page.locator('.endgame button.primary').click();
  } else {
    page.once('dialog', (d) => d.accept());
    await page.locator('.panel.turn .row.spread button.small:not(.game-prompt-fold)').click();
  }
  await page.locator('main.lobby').waitFor({ timeout: 20000 });
  await page.locator('.library-link').click();
  await page.locator('.library-nav').waitFor();
  const sections = await page.locator('.library-nav ul button').count();
  for (let i = 0; i < sections; i++) {
    await page.locator('.library-nav ul button').nth(i).click();
    await page.waitForTimeout(300);
    const items = page.locator('.library-item');
    for (let j = 0; j < Math.min(3, await items.count()); j++) {
      await items.nth(j).click();
      await page.waitForTimeout(j === 0 ? 1500 : 300);
      await look(`library ${i}.${j}`);
    }
  }
  // the rules reference: every section
  await page.locator('.rules-link').click();
  await page.locator('.rules-body').waitFor();
  const rulesSections = await page.locator('.library-nav ul a').count();
  for (let i = 0; i < rulesSections; i++) {
    await page.locator('.library-nav ul a').nth(i).click();
    // the illustrations load after the text (wiz-war-3e3.4.3)
    await page.waitForTimeout(600);
    await look(`rules ${i}`);
  }
  // the style page (spec 007 FR-010): every shared component
  await page.goto(`${base}/?ui=gallery&lang=${lang}`);
  await page.locator('.ui-gallery').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await look('ui gallery');
  if (errors.length) problems.push(...errors.map((e) => `[${lang}] page error: ${e}`));
  await page.close();
}

await browser.close();
const unique = [...new Set(problems)];
console.log(unique.length ? unique.join('\n') : 'pseudo-locale soak: no English left, nothing clipped');
console.log(`${unique.length} problem(s) across ${langs.join(', ')}`);
process.exit(unique.length ? 1 : 0);
