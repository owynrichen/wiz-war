// The main menu tour (wiz-war-hmf): a first visit shows the tutor's tour of the main menu; Next walks every step
// with its button lit, Skip and Esc end it, a reload doesn't show it again, Settings > Gameplay "Replay menu tour" does.
// Also: axe on the open tour, a phone layout (the bubble on screen and clear of the lit button), the still portrait
// on a low-tier device, and screenshots (SHOTS=<dir>). Browser automation hides the tour unless the URL has ?menuTour.
// Usage: BASE=http://localhost:3000 [VIEWPORT=390x844] [SHOTS=dir] node e2e/menu-tour.mjs
import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { chromium, webkit } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
// BROWSER=webkit: Safari's engine (iPhone)
const browser = await (process.env.BROWSER === 'webkit' ? webkit.launch() : chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] }));
const errors = [];
const fail = (m) => errors.push(m);
const STEPS = 10;
const tour = (page) => page.locator('.menu-tour');

// the tutor's dialog folds once said (wiz-war-7et): pages that walk the tour keep it open, except the folding check
async function fresh(viewport = { width: 1280, height: 800 }, opts = {}, fold = false) {
  const page = await (await browser.newContext({ viewport, ...opts })).newPage();
  if (!fold) await page.addInitScript(() => localStorage.getItem('wizwar.settings') || localStorage.setItem('wizwar.settings', JSON.stringify({ v: 3, values: { 'accessibility.keepBubble': true } })));
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
}
const shot = async (page, name) => shots && (await page.screenshot({ path: `${shots}/${name}.png` }));

async function axe(page, label) {
  await page.waitForTimeout(600);
  const r = await new AxeBuilder({ page }).include('.menu-tour').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  for (const v of r.violations) fail(`${label} axe: ${v.id}: ${v.help}`);
}

async function walk(page, label) {
  for (let i = 0; i < STEPS; i++) {
    const step = await tour(page).getAttribute('data-step');
    const want = `${i + 1} of ${STEPS}`;
    if (!(await tour(page).getByText(want).count())) fail(`${label} ${step}: progress is not "${want}"`);
    const ring = await page.locator('.guide-ring').count();
    if (!['welcome', 'end'].includes(step) && !ring) fail(`${label} ${step}: no button lit`);
    // the bubble stays on screen and off the lit button
    const g = await page.locator('.menu-tour .guide-bubble').boundingBox();
    const vp = page.viewportSize();
    if (!g || g.y < 0 || g.y + g.height > vp.height + 1 || g.x < 0 || g.x + g.width > vp.width + 1) fail(`${label} ${step}: bubble off screen`);
    if (ring) {
      const r = await page.locator('.guide-ring').first().boundingBox();
      if (r && g && r.x + 6 < g.x + g.width && r.x + r.width - 6 > g.x && r.y + 6 < g.y + g.height && r.y + r.height - 6 > g.y) fail(`${label} ${step}: the bubble covers the lit button`);
    }
    await shot(page, `${label}-${String(i + 1).padStart(2, '0')}-${step}`);
    await page.locator('.menu-tour-next').click();
    await page.waitForTimeout(250);
  }
  if (await tour(page).count()) fail(`${label}: the tour stayed open after Done`);
}

try {
  const phoneVp = process.env.VIEWPORT && process.env.VIEWPORT.split('x').map(Number);
  // first visit: shown, every step, then not again after a reload
  {
    const page = await fresh(phoneVp ? { width: phoneVp[0], height: phoneVp[1] } : undefined, phoneVp ? { isMobile: true, hasTouch: true } : {});
    const label = phoneVp ? 'phone' : 'desktop';
    const voiceFetched = page.waitForRequest((r) => /\/voice\/[^/]+\/guide[^/]*\/tutorial\.menuTour\./.test(r.url()), { timeout: 20000 }).catch(() => null);
    await page.goto(`${base}/?menuTour&deviceTier=high`);
    await tour(page)
      .waitFor({ timeout: 20000 })
      .catch(() => fail(`${label}: no tour on a first visit`));
    if (await tour(page).count()) {
      // approved menu-tour lines are voiced (wiz-war-hmf.1)
      await page
        .locator('.menu-tour[data-recorded]')
        .waitFor({ timeout: 10000 })
        .catch(() => fail(`${label}: the tour's line has no recorded voice`));
      if (!(await voiceFetched)) fail(`${label}: the tour's voice line was not loaded`);
      if ((await page.evaluate(() => localStorage.getItem('wizwar.menuTour'))) !== 'seen') fail('the tour was not remembered');
      if (!(await page.locator('.menu-tour-next:focus').count())) fail('Next is not focused');
      await page
        .locator('.menu-tour .guide-wizard[data-ready]')
        .waitFor({ timeout: 30000 })
        .catch(() => fail(`${label}: the 3D tutor did not draw`));
      await axe(page, label);
      await walk(page, label);
    }
    await page.reload();
    await page.locator('.menu-buttons').waitFor();
    await page.waitForTimeout(2500);
    if (await tour(page).count()) fail(`${label}: shown again on a second visit`);
    // Replay from Settings > Gameplay
    await page.locator('[data-tour="settings"]').click();
    await page.getByRole('tab', { name: 'Gameplay' }).click();
    await page.locator('.replay-tour').click();
    await tour(page)
      .waitFor({ timeout: 10000 })
      .catch(() => fail(`${label}: Replay menu tour did not show it`));
    await page.locator('.menu-tour-skip').click();
    if (await tour(page).count()) fail(`${label}: Skip did not close the tour`);
  }

  // Skip at the first step, Esc; RTL; the Moon aunt; the still portrait on a low-tier device; reduced motion
  {
    const page = await fresh(undefined, { reducedMotion: 'reduce' });
    await page.goto(`${base}/?menuTour&deviceTier=low&guide=guide-moon&lang=pseudo-rtl`);
    await tour(page).waitFor({ timeout: 20000 });
    if ((await tour(page).getAttribute('data-guide')) !== 'guide-moon') fail('not the chosen tutor');
    if (!(await page.locator('.menu-tour img.menu-tour-still').count())) fail('low tier: no still portrait');
    if (await page.locator('.menu-tour canvas').count()) fail('low tier: the 3D tutor loaded');
    if ((await page.evaluate(() => document.dir)) !== 'rtl') fail('pseudo-rtl is not right to left');
    await page.locator('.menu-tour-next').click();
    await shot(page, 'rtl-low-tier-moon');
    await page.keyboard.press('Escape');
    if (await tour(page).count()) fail('Esc did not close the tour');
    await page.reload();
    await page.locator('.menu-buttons').waitFor();
    await page.waitForTimeout(2500);
    if (await tour(page).count()) fail('shown again after Esc');
  }

  // wiz-war-49z: the words fold away once said (here: the reading time, no voice in automation); Next and Back stay
  // in view and off the lit button, the speech button opens them again, and "keep the tutor's words open" keeps them
  {
    const vp = phoneVp ? { width: phoneVp[0], height: phoneVp[1] } : { width: 1280, height: 800 };
    const page = await fresh(vp, phoneVp ? { isMobile: process.env.BROWSER !== 'webkit', hasTouch: true } : {}, true);
    await page.goto(`${base}/?menuTour&deviceTier=low`);
    await tour(page).waitFor({ timeout: 20000 });
    await page.locator('.menu-tour-next').click();
    const toggle = page.locator('.menu-tour .guide-bubble-toggle');
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') fail('collapse: the bubble starts folded');
    await page
      .locator('.menu-tour[data-collapsed]')
      .waitFor({ timeout: 25000 })
      .catch(() => fail('collapse: the bubble did not fold after its line'));
    if (await page.locator('.menu-tour .guide-say').isVisible()) fail('collapse: the words still show');
    if ((await toggle.getAttribute('aria-expanded')) !== 'false') fail('collapse: the speech button is not aria-expanded=false');
    if (!(await page.locator('.menu-tour [role="status"]').textContent())?.length) fail('collapse: the live region lost the words');
    const vpS = page.viewportSize();
    // wiz-war-7et: the whole dialog hides; only the speech button (with its new-line dot) stays
    for (const sel of ['.menu-tour .guide-bubble', '.menu-tour .guide-title', '.menu-tour-next', '.menu-tour-back', '.menu-tour-skip'])
      if (await page.locator(sel).isVisible()) fail(`collapse: ${sel} still shows`);
    if ((await toggle.getAttribute('aria-controls')) !== 'menu-tour-dialog') fail('collapse: aria-controls is not the dialog');
    if ((await toggle.getAttribute('data-fresh')) === null) fail('collapse: no new-line dot');
    {
      const b = await toggle.boundingBox();
      if (!b || b.y < 0 || b.y + b.height > vpS.height + 1 || b.x < 0 || b.x + b.width > vpS.width + 1) fail('collapse: the speech button is not on screen');
    }
    const ring = await page.locator('.guide-ring').first().boundingBox();
    for (const sel of ['.menu-tour .guide-bubble-toggle']) {
      const g = await page.locator(sel).boundingBox();
      if (ring && g && ring.x + 6 < g.x + g.width && ring.x + ring.width - 6 > g.x && ring.y + 6 < g.y + g.height && ring.y + ring.height - 6 > g.y) fail(`collapse: ${sel} covers the lit button`);
    }
    await shot(page, 'collapsed');
    await toggle.click();
    if (!(await page.locator('.menu-tour .guide-say').isVisible())) fail('collapse: the speech button did not open the words');
    await page.waitForTimeout(500);
    if (!(await page.locator('.menu-tour .guide-say').isVisible())) fail('collapse: reopened words folded again at once');
    if (!(await page.locator('.menu-tour-next').isVisible())) fail('collapse: reopening did not bring the buttons back');
    if ((await toggle.getAttribute('data-fresh')) !== null) fail('collapse: the new-line dot stayed after reopening');
    await page.locator('body').press('t');
    if (await page.locator('.menu-tour .guide-bubble').isVisible()) fail('collapse: T did not fold the dialog');
    await page.locator('body').press('t');
    if (!(await page.locator('.menu-tour .guide-bubble').isVisible())) fail('collapse: T did not reopen the dialog');
    await page.locator('.menu-tour-back').click();
    if (await page.locator('.menu-tour[data-collapsed]').count()) fail('collapse: a new line starts folded');
    // the Accessibility setting keeps them open
    const kept = await fresh(vp, phoneVp ? { isMobile: process.env.BROWSER !== 'webkit', hasTouch: true } : {});
    await kept.goto(`${base}/?menuTour&deviceTier=low`);
    await tour(kept).waitFor({ timeout: 20000 });
    await kept.waitForTimeout(9000);
    if (await kept.locator('.menu-tour[data-collapsed]').count()) fail('keepBubble: the bubble folded anyway');
  }

  // a deep link (an invite) is not interrupted, and automation without ?menuTour never sees it
  {
    const page = await fresh();
    await page.goto(`${base}/`);
    await page.locator('.menu-buttons').waitFor();
    await page.waitForTimeout(2500);
    if (await tour(page).count()) fail('shown to automation without ?menuTour');
  }
} catch (e) {
  fail(String(e?.message ?? e));
}

console.log(JSON.stringify({ errors }));
await browser.close();
if (errors.length) process.exit(1);
