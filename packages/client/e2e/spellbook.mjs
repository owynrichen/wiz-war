// Custom Spellbook (specs/015): the host turns it on, drafts a school for the White Cantrip group (the AI drafts for
// the other), and the match starts with two decks. axe on the waiting room. VIEWPORT=390x844 for phones.
// Usage: BASE=http://localhost:3000 node e2e/spellbook.mjs
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const [w, h] = (process.env.VIEWPORT ?? '1280x800').split('x').map(Number);
const phone = w < 700;
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: w, height: h }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) })).newPage();
const errors = [];
page.on('pageerror', (e) => /Transition was (skipped|aborted)/.test(e.message) || errors.push(e.message));
const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    errors.push(`${what}: ${String(e.message).split('\n')[0]}`);
  }
};
await page.goto(`${base}/?view=2d`);
await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 20000 });
await check('turn on Custom Spellbook and draft', async () => {
  await page.getByLabel('Players').selectOption('2');
  await page.getByRole('button', { name: 'Create match' }).click();
  const box = page.getByRole('checkbox', { name: /Play with Custom Spellbook/ });
  await box.click();
  await page.waitForFunction(() => [...document.querySelectorAll('input[type=checkbox]')].some((i) => i.checked && i.closest('label')?.textContent?.includes('Custom Spellbook')), null, {
    timeout: 10000,
  });
  await page.getByRole('group', { name: "Your group's pick:" }).getByRole('button', { name: 'Alchemy' }).click();
  await page
    .getByTestId('spellbook-group-0')
    .getByText(/Schools: Alchemy/)
    .waitFor({ timeout: 10000 });
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  if (r.violations.length) throw new Error(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`).join(', '));
});
await check('the match starts', async () => {
  await page.getByRole('button', { name: 'Start match' }).click();
  await page.locator('svg.board').waitFor({ timeout: 30000 });
});
await browser.close();
if (errors.length) {
  console.error(`spellbook${phone ? ' (phone)' : ''}: FAIL\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`spellbook${phone ? ' (phone)' : ''}: ok`);
