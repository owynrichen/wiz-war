// The selected card's actions (wiz-war-830.7.5.6.1.1): select a card at several sizes (desktop, tablet, phone
// portrait and landscape, right to left) and check every action button is visible and not covered (the element at
// its centre is the button), then that the default action proceeds. MODE=counter: the same for a counter-spell
// prompt during an opponent's turn (its server starts with the opponent first, attacking, and a counter in hand).
// Usage: BASE=http://localhost:3000 [MODE=counter] [OUT=dir] node e2e/card-actions.mjs  (servers: tools/e2e-all.mjs)
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const mode = process.env.MODE ?? 'select';
const out = process.env.OUT;
const SIZES = [
  { name: 'desktop', w: 1440, h: 900 },
  { name: 'tablet', w: 820, h: 1180, touch: true },
  { name: 'phone', w: 390, h: 844, touch: true },
  { name: 'phone-landscape', w: 844, h: 390, touch: true },
  { name: 'desktop-rtl', w: 1440, h: 900, lang: 'pseudo-rtl' },
];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const errors = [];
const results = [];

/** Buttons in `scope` whose centre is covered by something else (or off screen), each scrolled into view first
 * (a long list of choices scrolls inside its panel). */
const covered = (scope) =>
  scope.evaluateAll((els) =>
    els
      .map((b) => {
        b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const r = b.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        const off = x < 0 || y < 0 || x > innerWidth || y > innerHeight || !r.width;
        const hit = off ? null : document.elementFromPoint(x, y);
        return off || !(hit === b || b.contains(hit)) ? `${b.textContent?.trim()} (${off ? 'off screen' : `under ${hit?.tagName}.${hit?.className}`})` : null;
      })
      .filter(Boolean),
  );

async function startMatch(s) {
  const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, hasTouch: !!s.touch, isMobile: !!s.touch && s.w < 900 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${s.name}: ${e.message}`));
  await page.goto(`${base}/?view=2d${s.lang ? `&lang=${s.lang}` : ''}`);
  const create = page.locator('form', { has: page.locator('option[value="competitive"]') }).first();
  // the counter check: one AI opponent (competitive), so its attacks come at you
  if (mode === 'counter') {
    await create.locator('select').nth(0).selectOption('2');
    await create.locator('select').nth(2).selectOption('competitive');
  }
  await create.locator('button[type=submit]').click();
  await page.locator('.seats').waitFor({ timeout: 20000 });
  await page
    .locator('button.primary')
    .last()
    .evaluate((e) => e.click());
  await page.locator('svg.board').waitFor({ timeout: 30000 });
  return { ctx, page };
}

for (const s of SIZES) {
  const { ctx, page } = await startMatch(s);
  const r = { size: s.name };
  try {
    if (mode === 'counter') {
      // the opponent attacks first: the counter prompt opens; its choices must be visible and pressable
      const prompt = page.locator('.overlay .prompt');
      await prompt.waitFor({ timeout: 150000 });
      // the attack can now come at once (the opponent starts in line of sight): let the screen entrance, the deal
      // and the prompt's own entrance finish so the choices are still
      await page.evaluate(async () => {
        const end = Date.now() + 10000;
        for (;;) {
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const finite = document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime));
          if (!finite.length || Date.now() > end) break;
          await Promise.race([Promise.all(finite.map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 1000))]);
        }
      });
      // a hand card hovered or focused under the prompt (the screenshots showed one at 844x390): its zoom must not be
      // drawn over the prompt (wiz-war-a5q)
      await page.locator('.hand .card').last().dispatchEvent('focusin', { bubbles: true });
      await page.waitForTimeout(200);
      if (await page.locator('.card-zoom').count()) errors.push(`${s.name}: a hand card's zoom is drawn over the counter prompt`);
      const bad = await covered(prompt.locator('button'));
      if (bad.length) errors.push(`${s.name} counter prompt: covered ${bad.join(', ')}`);
      if (out) await page.screenshot({ path: `${out}/counter-${s.name}.png` });
      const choice = prompt.locator('.counter-choice').first();
      if (await choice.count()) {
        await choice.click({ timeout: 5000 });
        const confirm = prompt.locator('.respond-confirm');
        await confirm.waitFor({ timeout: 5000 });
        const bad2 = await covered(prompt.locator('button'));
        if (bad2.length) errors.push(`${s.name} counter step: covered ${bad2.join(', ')}`);
        if (out) await page.screenshot({ path: `${out}/counter-${s.name}-confirm.png` });
        const focusedConfirm = await page.evaluate(() => document.activeElement?.classList.contains('respond-confirm'));
        if (!focusedConfirm) errors.push(`${s.name}: the counter's confirm does not have focus`);
        await confirm.click({ timeout: 5000 });
        r.countered = true;
        // proceeded: this step is gone (the opponent may attack again at once, opening a new prompt)
        await confirm.waitFor({ state: 'detached', timeout: 15000 }).catch(() => errors.push(`${s.name}: the counter did not proceed`));
        await ctx.close();
        results.push(r);
        continue;
      } else {
        await prompt.getByRole('button').last().click({ timeout: 5000 });
        r.passed = true;
      }
      await prompt.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => errors.push(`${s.name}: the counter prompt did not proceed`));
    } else {
      await page.locator('.action-bar .end-turn').waitFor({ timeout: 60000 });
      const card = page.locator('.hand .card.usable').first();
      await card.click({ timeout: 10000 });
      const inspect = page.locator('.card-inspect');
      await inspect.waitFor({ timeout: 5000 });
      await page.waitForTimeout(400); // the lift animation
      const bad = await covered(inspect.locator('button'));
      if (bad.length) errors.push(`${s.name}: covered ${bad.join(', ')}`);
      const focused = await page.evaluate(() => document.activeElement?.hasAttribute('data-primary') ?? false);
      if (!focused) errors.push(`${s.name}: the default action does not have focus`);
      if (out) await page.screenshot({ path: `${out}/select-${s.name}.png` });
      // the default action: Enter takes it; a targeted spell folds into the turn panel's chip
      await page.keyboard.press('Enter');
      const chip = page.locator('.target-chip');
      const proceeded = await inspect
        .waitFor({ state: 'hidden', timeout: 5000 })
        .then(async () => ((await chip.isVisible()) ? 'target' : 'done'))
        .catch(() => null);
      if (!proceeded) errors.push(`${s.name}: the default action did not proceed`);
      r.proceeded = proceeded;
      if (proceeded === 'target') {
        if (await inspect.isVisible()) errors.push(`${s.name}: the card still covers the board while targeting`);
        const hl = await page.locator('svg .wiz.hl, svg .sq.hl, svg .obj.hl, svg .edge-hl').count();
        if (!hl) errors.push(`${s.name}: no targets highlighted`);
        if (out) await page.screenshot({ path: `${out}/target-${s.name}.png` });
        await page.keyboard.press('Escape');
        await chip.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => errors.push(`${s.name}: Esc did not cancel`));
      }
      // a card that can't be played now: the zoom and a reason, no actions
      const unusable = page.locator('.hand .card:not(.usable)').first();
      if (await unusable.count()) {
        await unusable.click({ timeout: 5000 });
        const reason = await page
          .locator('.card-inspect .card-inspect-reason')
          .isVisible()
          .catch(() => false);
        if (!reason) errors.push(`${s.name}: no reason shown for a card that can't be played`);
        if (await page.locator('.card-inspect .card-action').count()) errors.push(`${s.name}: actions shown for a card that can't be played`);
        await page.keyboard.press('Escape');
      }
    }
  } catch (e) {
    errors.push(`${s.name}: ${e.message.split('\n').slice(0, 8).join(' | ')}`);
    if (out) await page.screenshot({ path: `${out}/fail-${mode}-${s.name}.png` }).catch(() => {});
  }
  results.push(r);
  await ctx.close();
}
console.log(JSON.stringify({ mode, results, errors }));
await browser.close();
process.exit(errors.length ? 1 : 0);
