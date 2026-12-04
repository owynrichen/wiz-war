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
    await phone.close();
  });
}
console.log(JSON.stringify({ errors }));
await browser.close();
if (errors.length) process.exit(1);
