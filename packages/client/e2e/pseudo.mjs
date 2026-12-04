// Pseudo-locale soak in a real browser (specs/005-localization SC-001, SC-004): for each test language, walk the
// lobby, waiting room, a whole match against the AI (2D, then 3D for a few turns), the Library and the replay,
// and report any English left on screen (text, tooltips, screen-reader labels, placeholders), any text clipped by
// its box, and, right to left, whether the layout mirrored.
// Usage: BASE=http://localhost:3000 [LANGS=pseudo,pseudo-rtl] [TURNS=12] [OUT=dir] node e2e/pseudo.mjs
import { chromium } from 'playwright';
import { tabRowInside } from './tabRow.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const langs = (process.env.LANGS ?? 'pseudo,pseudo-rtl').split(',');
const maxTurns = Number(process.env.TURNS ?? 12);
const out = process.env.OUT;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const problems = [];

/** English left on the page: whole ASCII words of 3+ letters (pseudo accents every word of every message). */
const scan = (page, where) =>
  page.evaluate((where) => {
    const SKIP = 'code, pre, script, style, .version, [data-i18n-skip]';
    const names = new Set([...document.querySelectorAll('.player strong, .seat span, .players strong')].flatMap((e) => e.textContent.split(/[^\p{L}]+/u)));
    const english = (text) =>
      text
        .split(/[^\p{L}]+/u)
        .filter((w) => w.length >= 3 && /^[A-Za-z]+$/.test(w) && !names.has(w) && !/^(and|or|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|AM|PM|Wiz|War|WebGL|Mordrax|Zephyria|Grimbald|Ostara|Quill|Vesper|Thorne|Ysolde|Wizard)$/.test(w));
    const found = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || el.closest(SKIP) || !el.checkVisibility?.()) continue;
      const w = english(n.textContent);
      if (w.length) found.push(`text "${n.textContent.trim().slice(0, 80)}" <- ${w.join(' ')}`);
    }
    for (const el of document.querySelectorAll('[title], [aria-label], [placeholder], img[alt]')) {
      if (el.closest(SKIP)) continue;
      for (const a of ['title', 'aria-label', 'placeholder', 'alt']) {
        const v = el.getAttribute(a);
        const w = v ? english(v) : [];
        if (w.length) found.push(`${a} "${v.slice(0, 80)}" <- ${w.join(' ')}`);
      }
    }
    // clipped text: a box narrower than its content that hides the rest
    for (const el of document.querySelectorAll('button, label, .tag, .badge, h1, h2, h3, legend, .menu-item, .chip')) {
      if (!el.checkVisibility?.() || el.closest(SKIP)) continue;
      const cs = getComputedStyle(el);
      if ((cs.overflow === 'hidden' || cs.textOverflow === 'ellipsis' || cs.whiteSpace === 'nowrap') && el.scrollWidth > el.clientWidth + 2)
        found.push(`clipped <${el.tagName.toLowerCase()} class="${el.className}">: "${el.textContent.trim().slice(0, 60)}"`);
    }
    // fields squeezed by long labels beside them
    for (const el of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), select')) {
      if (el.checkVisibility?.() && el.getBoundingClientRect().width < 80) found.push(`squeezed <${el.tagName.toLowerCase()}> (${Math.round(el.getBoundingClientRect().width)}px wide)`);
    }
    return [...new Set(found)].map((f) => `${where}: ${f}`);
  }, where);

for (const lang of langs) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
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
    // mirrored: the first lobby panel sits to the right of the second
    const [a, b] = await page.locator('main.lobby > section').evaluateAll((els) => els.slice(0, 2).map((e) => e.getBoundingClientRect().left));
    if (!(a > b)) problems.push(`[${lang}] lobby is not mirrored (first panel at ${a}, second at ${b})`);
  }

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
    if (await page.locator('.endgame').isVisible().catch(() => false)) break;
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
        await card.click();
        await page.waitForTimeout(300);
        await look(`card options ${turns}`);
      }
      if (turns % 4 === 0) await look(`turn ${turns}`);
      if (turns === 3) {
        // the same match in 3D (DOM clicks: an opponent's prompt can open over the panel at any moment; the board view is in the game's Menu panel; put any selected card back first)
        await page.keyboard.press('Escape');
        const menu = page.locator('.ui-floating[data-panel=menu] .ui-edgetab');
        await menu.evaluate((e) => e.click());
        await page.locator('.view-toggle button').nth(1).evaluate((e) => e.click());
        await page.locator('.board3d canvas').waitFor({ timeout: 60000 });
        await page.waitForTimeout(3000);
        await look('3D board');
        await page.keyboard.press('Escape');
        if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.evaluate((e) => e.click());
        await page.locator('.view-toggle button').nth(0).evaluate((e) => e.click());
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

  if (await page.locator('.endgame').isVisible().catch(() => false)) {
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
    await page.waitForTimeout(200);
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
