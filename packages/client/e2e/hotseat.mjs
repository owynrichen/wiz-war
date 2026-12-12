// Pass-and-play (specs/017-offline-play US4): two players on one device against the in-browser host. Between their
// decisions the hand-off screen covers everything (nothing of either hand shows), has focus, and names the next
// player; after "I'm …" that player's own seat is shown. Usage: BASE=http://localhost:3000 node e2e/hotseat.mjs
import { contextOptions, launch } from './browser.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const [vw, vh] = (process.env.VIEWPORT ?? '1280x800').split('x').map(Number);
const browser = await launch();
const page = await browser.newPage(contextOptions({ viewport: { width: vw, height: vh } }));
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const handoffs = [];
const visible = async (l) =>
  (await l.count()) > 0 &&
  (await l
    .first()
    .isVisible()
    .catch(() => false));

try {
  await page.goto(`${base}/?view=2d&offline`);
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 30000 });
  await page.getByLabel('Players').selectOption('2');
  await page.getByLabel('Taking turns on this device').selectOption('2');
  await page.getByLabel("Player 2's name").fill('Bo');
  await page.getByRole('button', { name: 'Create match' }).click();
  // the second player joins from their own connection; then the match can start
  await page.locator('li', { hasText: 'Bo ·' }).first().waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Start match' }).click({ timeout: 30000 });
  await page.locator('svg.board').waitFor({ timeout: 60000 });
  const t0 = Date.now();
  while (Date.now() - t0 < Number(process.env.LIMIT_MS ?? 240_000) && handoffs.length < 3) {
    const dlg = page.locator('dialog.handoff[open]');
    if (await visible(dlg)) {
      const title = await dlg.locator('h2').innerText();
      // the hand-off is opaque and modal: the middle of the screen is the dialog, and its button has focus
      const covered = await page.evaluate(() => !!document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('dialog.handoff'));
      const focused = await page.evaluate(() => !!document.activeElement?.closest('dialog.handoff'));
      if (!covered) errors.push(`hand-off "${title}" doesn't cover the screen`);
      if (!focused) errors.push(`hand-off "${title}" doesn't hold focus`);
      // Esc doesn't skip it
      await page.keyboard.press('Escape');
      if (!(await visible(dlg))) errors.push('Esc closed the hand-off');
      await dlg.getByRole('button').click();
      handoffs.push(title);
      await page.waitForTimeout(300);
      continue;
    }
    const prompt = page.locator('.prompt');
    if (await visible(prompt)) {
      const pass = prompt.getByRole('button', { name: /^(Pass|Discard|Confirm)/ });
      if (await visible(pass))
        await pass
          .first()
          .click({ timeout: 3000 })
          .catch(() => {});
      else
        await prompt
          .locator('.options > *, .card')
          .first()
          .click({ timeout: 3000 })
          .catch(() => {});
      continue;
    }
    for (const name of [/^End Move & Cast$/, /^Draw \d/]) {
      const b = page.getByRole('button', { name });
      if (await visible(b)) {
        await b
          .last()
          .click({ timeout: 3000 })
          .catch(() => {});
        break;
      }
    }
    await page.waitForTimeout(200);
  }
  if (handoffs.length < 2) errors.push(`only ${handoffs.length} hand-offs`);
  if (!handoffs.some((h) => /Bo/.test(h))) errors.push(`never handed to Bo: ${JSON.stringify(handoffs)}`);
} catch (e) {
  errors.push(String(e.message).split('\n')[0]);
}
console.log(JSON.stringify({ handoffs, errors }));
await browser.close();
process.exit(errors.length ? 1 : 0);
