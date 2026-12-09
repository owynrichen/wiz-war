// Expansions in the lobby (specs/013-malefic-curses MC-1.2): the host turns Malefic Curses on, picks Hexcraft, a second
// player sees the badge before joining, and the match starts. axe on the waiting room. VIEWPORT=390x844 for phones.
// Usage: BASE=http://localhost:3000 node e2e/expansions.mjs
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const [w, h] = (process.env.VIEWPORT ?? '1280x800').split('x').map(Number);
const phone = w < 700;
const browser = await chromium.launch();
const ctx = () => browser.newContext({ viewport: { width: w, height: h }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
const errors = [];
const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    errors.push(`${what}: ${String(e.message).split('\n')[0]}`);
  }
};
// controlled inputs change when the server echoes the setting: click, then wait for the state
const tick = async (loc, on = true) => {
  if ((await loc.isChecked()) !== on) await loc.click();
  await loc.page().waitForFunction(([el, want]) => el.checked === want, [await loc.elementHandle(), on], { timeout: 10000 });
};
const watch = (page) => page.on('pageerror', (e) => /Transition was (skipped|aborted)/.test(e.message) || errors.push(e.message));

const a = await (await ctx()).newPage();
watch(a);
await a.goto(`${base}/?view=2d`);
await a.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 20000 });
await check('host turns Malefic Curses on and picks Hexcraft', async () => {
  await a.getByLabel('Players').selectOption('2');
  await a.getByRole('button', { name: 'Create match' }).click();
  await tick(a.getByRole('checkbox', { name: /Malefic Curses/ }));
  await tick(a.getByRole('radio', { name: 'Choose 3:' }));
  await a.getByRole('checkbox', { name: 'Hexcraft', exact: true }).waitFor({ timeout: 10000 });
  await tick(a.getByRole('checkbox', { name: 'Mentalism', exact: true }), false);
  await tick(a.getByRole('checkbox', { name: 'Hexcraft', exact: true }));
  await a.waitForFunction(() => document.querySelectorAll('fieldset.schools input[type=checkbox]:checked').length >= 4, null, { timeout: 5000 });
  await a.waitForFunction(() => document.activeElement && (document.activeElement.blur(), true));
  const r = await new AxeBuilder({ page: a }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  if (r.violations.length) throw new Error(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`).join(', '));
});
const b = await (await ctx()).newPage();
watch(b);
await check('a second player sees the badge and joins', async () => {
  await b.goto(`${base}/?view=2d`);
  await b.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 20000 });
  await b.getByRole('button', { name: /^Join a game/ }).click();
  await b.getByText('Expansions: Malefic Curses').first().waitFor({ timeout: 10000 });
  await b.getByRole('button', { name: 'Join', exact: true }).first().click();
});
await check('the match starts with Hexcraft', async () => {
  await a.getByRole('button', { name: 'Start match' }).click();
  await a.locator('svg.board').waitFor({ timeout: 30000 });
  await b.locator('svg.board').waitFor({ timeout: 30000 });
});
await browser.close();
if (errors.length) {
  console.error(`expansions${phone ? ' (phone)' : ''}: FAIL\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`expansions${phone ? ' (phone)' : ''}: ok`);
