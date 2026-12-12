// Loading indicator (wiz-war-bnho): with every script chunk slowed after the menu, each lazy entry point shows the
// shared rune (aria-busy, a polite "Loading…"), then its content; reduced motion pulses instead of spinning; axe is clean.
// Usage: BASE=http://localhost:3200 node e2e/loading.mjs
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const browser = await chromium.launch();
const errors = [];
const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    errors.push(`${what}: ${String(e.message).split('\n')[0]}`);
  }
};

const open = async (reducedMotion) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion });
  const page = await context.newPage();
  page.on('pageerror', (e) => /Transition was skipped/.test(e.message) || errors.push(e.message));
  await page.goto(`${base}/?view=2d`);
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 20000 });
  // from here on every script chunk is slow, so each lazy screen has to wait
  await page.route(/\.js(\?|$)/, async (route) => {
    await new Promise((r) => setTimeout(r, 1200));
    await route.continue();
  });
  return { context, page };
};

const ENTRIES = [
  { name: 'Library', open: (p) => p.getByRole('button', { name: 'Library', exact: true }).click(), done: (p) => p.locator('.library').first() },
  { name: 'Rules', open: (p) => p.getByRole('button', { name: 'Rules', exact: true }).click(), done: (p) => p.locator('.rules').first() },
  { name: 'Credits', open: (p) => p.getByRole('button', { name: 'About & Credits' }).click(), done: (p) => p.locator('.credits-screen h2') },
  {
    name: 'Workshop',
    open: (p) =>
      p
        .getByRole('button', { name: /Workshop/ })
        .first()
        .click(),
    done: (p) => p.locator('.workshop').first(),
  },
];

for (const entry of ENTRIES) {
  const { context, page } = await open('no-preference');
  await check(entry.name, async () => {
    await entry.open(page);
    const ind = page.locator('[data-testid=loading][data-shown]').first();
    await ind.waitFor({ timeout: 5000 });
    if ((await ind.getAttribute('aria-busy')) !== 'true') throw new Error('no aria-busy');
    if (!(await ind.locator('[role=status][aria-live=polite]').count())) throw new Error('no polite status');
    if (entry.name === 'Library') {
      const r = await new AxeBuilder({ page }).include('[data-testid=loading]').withTags(['wcag2a', 'wcag2aa']).analyze();
      if (r.violations.length) throw new Error(r.violations.map((v) => v.id).join(', '));
    }
    await entry.done(page).waitFor({ timeout: 30000 });
  });
  await context.close();
}

await check('reduced motion', async () => {
  const { context, page } = await open('reduce');
  await ENTRIES[0].open(page);
  const rune = page.locator('[data-testid=loading][data-shown] .ui-loading-rune').first();
  await rune.waitFor({ timeout: 5000 });
  const anim = await rune.evaluate((el) => getComputedStyle(el).animationName);
  if (anim !== 'ui-loading-pulse') throw new Error(`animation ${anim}`);
  await context.close();
});

await check('look picker when starting a match', async () => {
  const { context, page } = await open('no-preference');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Create match' }).click();
  await page.locator('[data-testid=loading][data-shown]').first().waitFor({ timeout: 5000 });
  await page.getByText('Start match').waitFor({ timeout: 30000 });
  await context.close();
});

console.log(JSON.stringify({ errors }));
await browser.close();
if (errors.length) process.exit(1);
