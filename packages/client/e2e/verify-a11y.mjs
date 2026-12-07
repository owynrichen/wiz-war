// Review script (wiz-war-830.7.5.7, not run in CI): axe (WCAG 2.1 AA) on the main screens in the modes the CI audit
// doesn't cover (high contrast, text at 150%, browser zoom at 200% as a 720x450 window, reduced motion), the
// screen-reader live regions and names in a match, and a keyboard-only walk (Tab and Enter only) from the menu into a
// match, the settings, the rules and the Library. Writes screenshots and a JSON summary to OUT.
// Usage: BASE=http://localhost:3000 OUT=dir node e2e/verify-a11y.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT ?? '/tmp/verify-a11y';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const found = [];
const notes = [];

const MODES = {
  highContrast: { viewport: { width: 1280, height: 800 }, settings: { 'accessibility.highContrast': true } },
  text150: { viewport: { width: 1280, height: 800 }, settings: { 'accessibility.textSize': '150' } },
  zoom200: { viewport: { width: 720, height: 450 }, settings: {} },
  phoneReduced: { viewport: { width: 390, height: 844 }, settings: {}, reducedMotion: 'reduce', touch: true },
};

async function axe(page, label) {
  await page.waitForTimeout(600);
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    ),
  );
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  for (const v of r.violations) found.push({ screen: label, id: v.id, impact: v.impact, nodes: v.nodes.length, sample: v.nodes[0]?.target?.join(' ') });
  await page.screenshot({ path: `${out}/${label}.png` });
}

for (const [mode, m] of Object.entries(MODES)) {
  const ctx = await browser.newContext({ viewport: m.viewport, reducedMotion: m.reducedMotion ?? 'no-preference', hasTouch: !!m.touch, isMobile: !!m.touch });
  await ctx.addInitScript((values) => localStorage.setItem('wizwar.settings', JSON.stringify({ v: 3, values: { 'accessibility.keepBubble': true, ...values } })), m.settings);
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  try {
    await page.goto(`${base}/?view=2d&deviceTier=low`);
    await page.locator('main.menu-screen').waitFor();
    await axe(page, `${mode}-menu`);
    await page.locator('[data-tour="settings"]').first().click();
    await page.locator('dialog.ui-dialog[open]').waitFor();
    await axe(page, `${mode}-settings`);
    await page.keyboard.press('Escape');
    await page.goto(`${base}/rules?deviceTier=low`);
    await page.waitForLoadState('networkidle');
    await axe(page, `${mode}-rules`);
    await page.goto(`${base}/library/cards/elemental-fireball?deviceTier=low`);
    await page.locator('.library-detail img.library-art').waitFor();
    await axe(page, `${mode}-library`);
    await page.goto(`${base}/tutorial/basic?view=2d&deviceTier=low`);
    await page.locator('.guide[data-step]').first().waitFor();
    await axe(page, `${mode}-tutorial`);
    await page.goto(`${base}/?view=2d&deviceTier=low`);
    await page.locator('[data-tour="play"]').first().click();
    await page.locator('.menu-sheet form button[type=submit]').first().click();
    await page.locator('.seats').waitFor();
    await page
      .locator('button.primary')
      .last()
      .evaluate((e) => e.click());
    await page.locator('.board-wrap .board').first().waitFor();
    await page.getByRole('button', { name: 'End Move & Cast' }).waitFor({ timeout: 60000 });
    await axe(page, `${mode}-game`);
    const menu = page.locator('.ui-floating[data-panel="menu"] .ui-edgetab');
    await menu.evaluate((b) => b.click());
    await axe(page, `${mode}-game-menu`);
    await page.locator('.game-menu .report-link').evaluate((b) => b.click());
    await page.locator('dialog.ui-dialog[open]').waitFor();
    await axe(page, `${mode}-report`);
    if (mode === 'highContrast') {
      const live = await page.evaluate(() =>
        [...document.querySelectorAll('[aria-live], [role=status], [role=log], [role=alert]')].map(
          (e) => `${e.tagName.toLowerCase()}.${e.className} ${e.getAttribute('aria-live') ?? e.getAttribute('role')}`,
        ),
      );
      notes.push({ liveRegions: live });
      const unnamed = await page.evaluate(() =>
        [...document.querySelectorAll('button, [role=button], a[href], input, select, textarea')]
          .filter((e) => e.getClientRects().length && !(e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.textContent?.trim() || e.getAttribute('title') || e.labels?.length))
          .map((e) => e.outerHTML.slice(0, 120)),
      );
      notes.push({ unnamedControls: unnamed });
    }
  } catch (e) {
    found.push({ screen: mode, id: 'script', impact: 'n/a', sample: e.message.split('\n')[0] });
    await page.screenshot({ path: `${out}/${mode}-failed.png` }).catch(() => {});
  }
  await ctx.close();
}

// keyboard only: Tab and Enter from a fresh menu into a match
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => localStorage.setItem('wizwar.settings', JSON.stringify({ v: 3, values: { 'accessibility.keepBubble': true } })));
  const page = await ctx.newPage();
  const tabTo = async (pred, label, max = 60) => {
    for (let i = 0; i < max; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate(pred)) return true;
    }
    found.push({ screen: 'keyboard', id: 'unreachable', impact: 'serious', sample: label });
    return false;
  };
  const focusVisible = () =>
    page.evaluate(() => {
      const e = document.activeElement;
      if (!e || e === document.body) return false;
      const s = getComputedStyle(e);
      return s.outlineStyle !== 'none' || s.boxShadow !== 'none';
    });
  try {
    await page.goto(`${base}/?view=2d&deviceTier=low`);
    await page.locator('main.menu-screen').waitFor();
    if (await tabTo(() => document.activeElement?.getAttribute('data-tour') === 'play', 'menu Play')) {
      if (!(await focusVisible())) found.push({ screen: 'keyboard', id: 'focus-not-visible', sample: 'menu Play' });
      await page.keyboard.press('Enter');
      await tabTo(() => document.activeElement?.matches('.menu-sheet form button[type=submit]'), 'Create match');
      await page.keyboard.press('Enter');
      await page.locator('.seats').waitFor();
      await tabTo(() => document.activeElement?.matches('button.primary') && /start/i.test(document.activeElement.textContent), 'Start match');
      await page.keyboard.press('Enter');
      await page.locator('.board-wrap .board').first().waitFor();
      await page.getByRole('button', { name: 'End Move & Cast' }).waitFor({ timeout: 60000 });
      await page.screenshot({ path: `${out}/keyboard-game.png` });
      await tabTo(() => document.activeElement?.closest('.hand') != null, 'a hand card');
      await tabTo(() => /End Move/.test(document.activeElement?.textContent ?? ''), 'End Move & Cast');
      await tabTo(() => document.activeElement?.matches('.ui-floating[data-panel="menu"] .ui-edgetab'), 'the Menu chip');
      await page.keyboard.press('Enter');
      await tabTo(() => document.activeElement?.matches('.report-link'), 'Report a problem', 20);
      await page.keyboard.press('Enter');
      await page.locator('dialog.ui-dialog[open]').waitFor();
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      if (await page.locator('dialog.ui-dialog[open]').count()) found.push({ screen: 'keyboard', id: 'esc', sample: 'Esc did not close the report' });
      notes.push({ keyboard: 'menu -> match -> hand -> End Move -> Menu chip -> Report -> Esc: done' });
    }
  } catch (e) {
    found.push({ screen: 'keyboard', id: 'script', sample: e.message.split('\n')[0] });
    await page.screenshot({ path: `${out}/keyboard-failed.png` }).catch(() => {});
  }
  await ctx.close();
}
await browser.close();
writeFileSync(`${out}/summary.json`, JSON.stringify({ found, notes }, null, 1));
console.log(JSON.stringify({ found, notes }, null, 1));
