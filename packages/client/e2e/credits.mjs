// About & Credits (wiz-war-d05): reachable from the main menu and the settings menu, the title screen's credit line,
// the original designer and fan-project statement shown, Back returns to the menu, and axe finds nothing.
// Usage: BASE=http://localhost:3000 node e2e/credits.mjs
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
const errors = [];
// a view transition cut short by the next screen change is not an error
page.on('pageerror', (e) => /Transition was skipped/.test(e.message) || errors.push(e.message));
const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    errors.push(`${what}: ${String(e.message).split('\n')[0]}`);
  }
};
const shown = async () => {
  await page.locator('.credits-screen h2', { hasText: 'About & Credits' }).waitFor({ timeout: 15000 });
  await page.getByText(/designed by Tom Jolly/).waitFor({ timeout: 5000 });
  await page.getByText(/not affiliated with, endorsed by or sponsored by/).waitFor({ timeout: 5000 });
  if (new URL(page.url()).pathname !== '/credits') throw new Error(`url ${page.url()}`);
};
const menu = () => page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 20000 });

await page.goto(`${base}/?view=2d`);
await menu();
await check('credit line', async () => {
  await page.locator('.menu-credit', { hasText: 'Tom Jolly' }).waitFor({ timeout: 5000 });
});
await check('from the main menu', async () => {
  await page.getByRole('button', { name: 'About & Credits' }).click();
  await shown();
  if ((await page.locator('.credits-list li').count()) < 10) throw new Error('credits lists too short');
});
await check('accessible', async () => {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  if (r.violations.length) throw new Error(r.violations.map((v) => `${v.id} (${v.nodes.length})`).join(', '));
  if (!(await page.locator('.credits-screen h2').evaluate((el) => el === document.activeElement))) throw new Error('heading not focused');
});
await check('back', async () => {
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await menu();
});
await check('from the settings menu', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'About & Credits' }).click();
  await shown();
  await page.goBack();
  await menu();
});
console.log(JSON.stringify({ errors }));
await browser.close();
if (errors.length) process.exit(1);
