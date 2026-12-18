// Card packs (specs/012-card-creator phase 3): share a card from the Workshop (code and link), import it by its link,
// host a match with it (in place of a school), a second player sees the badge and the cards before joining, the
// match starts with the cards, and the pack's Report goes through. axe on the dialogs. VIEWPORT=390x844 for phones.
// SHOTS=dir saves screenshots. Usage: BASE=http://localhost:3000 node e2e/packs.mjs
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const [w, h] = (process.env.VIEWPORT ?? '1280x800').split('x').map(Number);
const phone = w < 700;
const shots = process.env.SHOTS;
const browser = await chromium.launch();
const ctx = (opts = {}) => browser.newContext({ viewport: { width: w, height: h }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}), ...opts });
const errors = [];
const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    errors.push(`${what}: ${String(e.message).split('\n')[0]}`);
  }
};
const watch = (page) => page.on('pageerror', (e) => /Transition was (skipped|aborted)/.test(e.message) || errors.push(e.message));
const axe = async (page) => {
  await page.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running'), null, { timeout: 10000 }).catch(() => {});
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  if (r.violations.length) throw new Error(r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0]?.target}`).join(', '));
};
const shot = async (page, name) => shots && (await page.screenshot({ path: `${shots}/${name}-${phone ? 'phone' : `${w}`}.png` }));
/** The phone's layout: the card list is a sheet (specs/020-workshop-redesign). */
const tab = async (page, name) => {
  if (!phone) return;
  if (name === 'Cards') await page.getByRole('button', { name: 'Your cards' }).click();
  else if (await page.locator('dialog.wr-sheet[open]').count()) await page.keyboard.press('Escape');
};

// --- author: clone, share -------------------------------------------------------------------
const a = await (await ctx()).newPage();
watch(a);
await a.goto(`${base}/?view=2d`);
await a.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 20000 });
let code = '';
await check('share from the Workshop', async () => {
  await a.getByRole('button', { name: 'Card Workshop' }).click();
  await tab(a, 'Edit');
  await a.getByLabel('Search by name or school').fill('Fireball');
  await a
    .getByRole('button', { name: /^Clone Fireball/ })
    .first()
    .click();
  await a.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'Fireball (copy)'), null, { timeout: 5000 });
  await a.getByLabel('Name', { exact: true }).fill('Pack Bolt');
  await a.waitForTimeout(500);
  await a.getByRole('button', { name: 'More actions' }).click();
  await a.getByRole('button', { name: 'Share cards…' }).click();
  await a.getByLabel('Pack name').fill('E2E pack');
  await a.getByRole('button', { name: 'Share', exact: true }).click();
  await a.getByText(/Anyone with this code/).waitFor({ timeout: 10000 });
  code = (await a.locator('.pack-done code').first().innerText()).trim();
  if (!/^WW-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(code)) throw new Error(`code ${code}`);
  await shot(a, 'packs-share');
  await axe(a);
  await a.getByRole('button', { name: 'Close' }).click();
});

// --- the link opens the import ------------------------------------------------------------
await check('import by link', async () => {
  const p = await (await ctx()).newPage();
  watch(p);
  await p.goto(`${base}/?cards=${code}&view=2d`);
  await p.getByRole('heading', { name: 'Cards: E2E pack' }).waitFor({ timeout: 20000 });
  await p.locator('.pack-cards img[alt="Pack Bolt"]').waitFor({ timeout: 10000 });
  await shot(p, 'packs-import');
  await axe(p);
  await p.getByRole('button', { name: 'Add to my cards' }).click();
  await p.getByText(/1 card added/).waitFor({ timeout: 5000 });
  await p.context().close();
});

// --- host with it -----------------------------------------------------------------------
await check('host a match with the pack', async () => {
  await a.getByRole('button', { name: 'Back to the menu' }).click();
  await a.getByLabel('Players').selectOption('3');
  await a.getByRole('button', { name: 'Create match' }).click();
  await a.getByLabel('Share code').fill(code.toLowerCase().replace(/-/g, ' '));
  await a.getByRole('button', { name: 'Use these cards' }).click();
  await a.getByText('Custom cards: E2E pack (1)').waitFor({ timeout: 10000 });
  await shot(a, 'packs-host');
});

// --- a second player sees it before joining, then joins -------------------------------------
const b = await (await ctx()).newPage();
watch(b);
await check('the badge and the cards before joining', async () => {
  await b.goto(`${base}/?view=2d`);
  await b.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 20000 });
  await b.getByRole('button', { name: /^Join a game/ }).click();
  await b.getByText('Custom cards: E2E pack (1)').first().waitFor({ timeout: 10000 });
  await b.getByRole('button', { name: 'Join', exact: true }).first().click();
  await b.getByRole('heading', { name: 'Cards: E2E pack' }).waitFor({ timeout: 10000 });
  await b.locator('.pack-cards img[alt="Pack Bolt"]').waitFor({ timeout: 10000 });
  await shot(b, 'packs-join');
  await axe(b);
  await b.getByRole('button', { name: 'Join with these cards' }).click();
  await b.getByText('Custom cards: E2E pack (1)').first().waitFor({ timeout: 10000 });
});
await check('report the pack', async () => {
  await b.locator('.custom-cards-field').getByRole('button', { name: 'View cards' }).click();
  await b.getByRole('button', { name: 'Report', exact: true }).click();
  await b.getByLabel("What's wrong").selectOption('broken');
  await b.getByRole('button', { name: 'Send report' }).click();
  await b.getByText('Thanks: the report was sent.').waitFor({ timeout: 10000 });
  await b.getByRole('button', { name: 'Close' }).first().click();
});
await check('the match starts with the cards', async () => {
  await a.getByRole('button', { name: 'Start match' }).click();
  await a.locator('svg.board').waitFor({ timeout: 30000 });
  await b.locator('svg.board').waitFor({ timeout: 30000 });
  await shot(a, 'packs-match');
});
await browser.close();
if (errors.length) {
  console.error(`packs${phone ? ' (phone)' : ''}: FAIL\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`packs${phone ? ' (phone)' : ''}: ok`);
