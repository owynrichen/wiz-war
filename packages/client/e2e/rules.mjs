// Rules reference (specs/006-rules-reference): open from the top bar, browse sections, search, follow a cross-link
// to another section and to the Library and back, deep link, and the "?" help from the game screen.
// Usage: BASE=http://localhost:3000 node e2e/rules.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    errors.push(`${what}: ${String(e.message).split('\n')[0]}`);
  }
};
const heading = (text) => page.locator('.rules-body h2', { hasText: text }).waitFor({ timeout: 15000 });
const path = () => new URL(page.url()).pathname;

await page.goto(`${base}/?view=2d`);
await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 20000 });
await check('top bar link', async () => {
  await page.getByRole('button', { name: 'Rules', exact: true }).click();
  await heading('Overview');
  if (path() !== '/rules/overview') throw new Error(`url ${path()}`);
});
await check('sections', async () => {
  await page.locator('.library-nav a', { hasText: 'Reading a card' }).click();
  await heading('Reading a card');
  await page.locator('.rules-glossary dt', { hasText: 'Line of sight' }).waitFor({ timeout: 5000 });
  if (path() !== '/rules/cards') throw new Error(`url ${path()}`);
});
await check('search', async () => {
  await page.getByLabel('Search the rules').fill('door');
  const names = await page.locator('.library-nav ul a').allInnerTexts();
  if (!names.includes('Walls, doors and portals') || names.includes('Optional rules')) throw new Error(`search found ${JSON.stringify(names)}`);
  await page.getByLabel('Search the rules').fill('xyzzy');
  await page.getByText('No rules match that search.').waitFor({ timeout: 5000 });
  await page.getByLabel('Search the rules').fill('');
});
await check('see also', async () => {
  await page.locator('.library-nav a', { hasText: 'Movement' }).click();
  await heading('Movement');
  await page.locator('.rules-body a', { hasText: 'Energy and boosting' }).click();
  await heading('Energy and boosting');
  await page.goBack();
  await heading('Movement');
});
await check('to the Library and back', async () => {
  await page.locator('.library-nav a', { hasText: 'Walls, doors and portals' }).click();
  await page.locator('.rules-library a', { hasText: 'Door' }).first().click();
  await page.locator('.library-detail h2', { hasText: 'Door' }).waitFor({ timeout: 15000 });
  await page.locator('.library-rules-link').click();
  await heading('Walls, doors and portals');
});
await check('deep link', async () => {
  await page.goto(`${base}/rules/optional`);
  await heading('Optional rules');
  await page.getByText(/Treasure Hunters/).waitFor({ timeout: 5000 });
});
await check('back to lobby', async () => {
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 15000 });
});
await check('help from the game', async () => {
  await page.getByRole('button', { name: 'Create match' }).click();
  await page.getByRole('button', { name: 'Start match' }).click();
  await page.locator('.panel.turn').waitFor({ timeout: 30000 });
  await page.getByRole('link', { name: 'Rules for this phase' }).click();
  await heading('Turn structure');
  if (!(await page.locator('.rules-overlay').isVisible())) throw new Error('rules should open over the game');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.locator('.panel.turn').waitFor({ timeout: 10000 });
});
// illustrations (wiz-war-3e3.4.3): the annotated card with the painted icons, example cards that zoom and link to the
// Library, board snippets
const fig = await browser.newPage({ viewport: { width: 1280, height: 800 } });
fig.on('pageerror', (e) => errors.push(e.message));
const shot = (name) => (process.env.SHOT_DIR ? { path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true } : {});
await check('reading a card illustrated', async () => {
  await fig.goto(`${base}/rules/cards`);
  await fig.locator('.rules-callout-card img').waitFor({ timeout: 15000 });
  if ((await fig.locator('.rules-callout').count()) !== 9) throw new Error('callouts missing');
  if ((await fig.locator('.rules-callouts li').count()) !== 9) throw new Error('callout list missing');
  const icons = fig.locator('.rules-glossary img.rules-icon');
  if ((await icons.count()) < 12) throw new Error(`glossary icons: ${await icons.count()}`);
  await fig.waitForTimeout(500);
  const broken = await fig.locator('.rules-body img').evaluateAll((imgs) => imgs.filter((i) => i.complete && !i.naturalWidth).map((i) => i.src));
  if (broken.length) throw new Error(`broken images ${broken.join(', ')}`);
  await fig.screenshot(shot('rules-cards'));
});
await check('example cards zoom and link', async () => {
  await fig.goto(`${base}/rules/durations`);
  const zoom = fig.getByRole('button', { name: 'Zoom in on Glue' });
  await zoom.waitFor({ timeout: 15000 });
  await zoom.scrollIntoViewIfNeeded();
  await fig.locator('.rules-card img').first().waitFor({ timeout: 15000 });
  await fig.screenshot(shot('rules-durations'));
  await zoom.click();
  await fig.locator('dialog[open] img.rules-zoomed').waitFor({ timeout: 10000 });
  await fig.screenshot(shot('rules-durations-zoom'));
  await fig.getByRole('link', { name: 'Open Glue in the Library' }).click();
  await fig.locator('.library-detail h2', { hasText: 'Glue' }).waitFor({ timeout: 15000 });
});
for (const s of ['movement', 'walls', 'attacks', 'spells', 'energy', 'treasures']) {
  await check(`${s} illustrated`, async () => {
    await fig.goto(`${base}/rules/${s}`);
    await fig.locator('.rules-figures').waitFor({ timeout: 15000 });
    await fig.locator('.rules-card').first().scrollIntoViewIfNeeded();
    await fig.locator('.rules-card img').first().waitFor({ timeout: 15000 });
    if (['movement', 'walls', 'attacks'].includes(s)) await fig.locator('.rules-board svg.board').first().waitFor({ timeout: 5000 });
    await fig.screenshot(shot(`rules-${s}`));
  });
}
await fig.close();

// phones (wiz-war-830.7.5.6.6): the section picker is a dropdown above the text, not a list pushing it down
for (const [w, h] of [
  [390, 844],
  [844, 390],
]) {
  await check(`${w}x${h} phone`, async () => {
    const phone = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
    await phone.goto(`${base}/rules/overview`);
    await phone.locator('.rules-body h2', { hasText: 'Overview' }).waitFor({ timeout: 15000 });
    await phone.getByRole('combobox', { name: /^Section/ }).selectOption('walls');
    await phone.locator('.rules-body h2', { hasText: 'Walls, doors and portals' }).waitFor({ timeout: 5000 });
    const top = await phone
      .locator('.rules-body p')
      .first()
      .evaluate((el) => el.getBoundingClientRect().top);
    if (top > h * 0.6) throw new Error(`rules text starts at ${top}px`);
    if (new URL(phone.url()).pathname !== '/rules/walls') throw new Error(`url ${phone.url()}`);
    if (process.env.SHOT_DIR) await phone.screenshot({ path: `${process.env.SHOT_DIR}/rules-phone-${w}x${h}.png` });
    // the illustrations stack, nothing wider than the screen
    for (const sec of ['cards', 'walls']) {
      await phone.goto(`${base}/rules/${sec}`);
      await phone.locator('.rules-figures, .rules-example').first().waitFor({ timeout: 15000 });
      await phone.waitForTimeout(800);
      const wide = await phone.evaluate(() => document.querySelector('main.library').scrollWidth - innerWidth);
      if (wide > 1) throw new Error(`${sec}: ${wide}px wider than the screen`);
      if (process.env.SHOT_DIR) {
        await phone.locator('.rules-figures, .rules-example').first().scrollIntoViewIfNeeded();
        await phone.waitForTimeout(500);
        await phone.screenshot({ path: `${process.env.SHOT_DIR}/rules-phone-${w}x${h}-${sec}.png` });
      }
    }
    await phone.close();
  });
}
// tablets (wiz-war-830.7.5.17): a chosen section's text starts in the first viewport, nothing wider than the screen
for (const [w, h] of [
  [768, 1024],
  [820, 1180],
  [1024, 768],
  [1180, 820],
]) {
  await check(`${w}x${h} tablet`, async () => {
    const tab = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true });
    await tab.goto(`${base}/rules/walls`);
    await tab.locator('.rules-body h2', { hasText: 'Walls, doors and portals' }).waitFor({ timeout: 15000 });
    const top = await tab
      .locator('.rules-body p')
      .first()
      .evaluate((el) => el.getBoundingClientRect().top);
    if (top > h * 0.6) throw new Error(`rules text starts at ${top}px`);
    await tab.waitForTimeout(800);
    const wide = await tab.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (wide > 1) throw new Error(`${wide}px wider than the screen`);
    if (process.env.SHOT_DIR) await tab.screenshot({ path: `${process.env.SHOT_DIR}/rules-tablet-${w}x${h}.png` });
    await tab.close();
  });
}
// the section picker stays reachable on phones and tablets (wiz-war-3e3.4.5): read to the bottom of the longest section,
// then the floating "Sections" button (or the picker itself) brings it back and switching sections works
for (const [w, h] of [
  [390, 844],
  [844, 390],
  [768, 1024],
  [1024, 768],
]) {
  await check(`${w}x${h} picker reachable`, async () => {
    const pg = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 800 || h < 500 });
    await pg.goto(`${base}/rules/cards`);
    await pg.locator('.rules-body h2', { hasText: 'Reading a card' }).waitFor({ timeout: 15000 });
    await pg.locator('.rules-callout-card img').waitFor({ timeout: 15000 });
    await pg.locator('.rules-energy').scrollIntoViewIfNeeded();
    await pg.locator('.rules-body a').last().scrollIntoViewIfNeeded();
    await pg.waitForTimeout(400);
    const picker = pg.getByRole('combobox', { name: /^Section/ });
    if (await picker.count()) {
      if (!(await pg.locator('.sections-jump').isVisible())) throw new Error('no Sections button after scrolling down');
      if (process.env.SHOT_DIR) await pg.screenshot({ path: `${process.env.SHOT_DIR}/rules-jump-${w}x${h}.png` });
      await pg.locator('.sections-jump').click();
      await pg.waitForTimeout(400);
      const box = await picker.boundingBox();
      if (!box || box.y < 0 || box.y + box.height > h) throw new Error(`picker off screen: ${JSON.stringify(box)}`);
      if (!(await picker.evaluate((el) => el === document.activeElement))) throw new Error('picker not focused');
      await picker.selectOption('optional');
    } else {
      const link = pg.locator('.library-nav a', { hasText: 'Optional rules' });
      if (!(await link.isVisible())) throw new Error('section list not visible');
      await link.click();
    }
    await pg.locator('.rules-body h2', { hasText: 'Optional rules' }).waitFor({ timeout: 5000 });
    await pg.close();
  });
}
console.log(JSON.stringify({ errors }));
await browser.close();
if (errors.length) process.exit(1);
