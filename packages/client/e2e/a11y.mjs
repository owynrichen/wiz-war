// Accessibility audit (axe-core, WCAG 2.1 A/AA) of every screen, plus tablet screenshots.
// Usage: BASE=http://localhost:3000 [OUT=dir] node e2e/a11y.mjs
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright';
import { tabRowInside } from './tabRow.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT;
// CI runners render WebGL in software on 2 CPUs: every wait scales by this factor there
const SLOW = Number(process.env.E2E_SLOW ?? (process.env.CI ? 3 : 1));
const T = (ms) => ms * SLOW;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const results = [];
const toasts = [];
/** Every error toast a page shows (an action the server rejected): the audit fails on any (wiz-war-3e3.11). */
async function watchToasts(context, label) {
  await context.addInitScript(() => {
    new MutationObserver(() => {
      for (const t of document.querySelectorAll('.toast, .ui-toast[data-tone=error]')) {
        const text = t.textContent?.trim();
        if (text && !(window.__toasts ??= []).includes(text)) window.__toasts.push(text);
      }
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  return async (page) => {
    for (const t of await page.evaluate(() => window.__toasts ?? []).catch(() => [])) toasts.push(`${label}: ${t}`);
  };
}

async function audit(page, name) {
  // axe reads computed colours: a dialog still fading in (ui-pop-in) has partial opacity and fails contrast, so let
  // every finite animation and transition end first (looping ones, like the highlight pulse, never do)
  // (again until none are left: one can start on the next frame, like a tab's content crossfade or a card's FLIP)
  await settle(page);
  let r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  // contrast is read from computed colours at one instant: on a starved runner a fade (a lazily loaded motion.css
  // animation, a crossfade started after the settle) can still be under way. Settle again and re-check just contrast;
  // a real contrast fault fails both times.
  if (r.violations.some((v) => v.id === 'color-contrast')) {
    await page.waitForTimeout(1000);
    await settle(page);
    const again = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    r = { violations: [...r.violations.filter((v) => v.id !== 'color-contrast'), ...again.violations] };
  }
  for (const v of r.violations) results.push({ screen: name, id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, sample: v.nodes[0]?.target?.join(' ') });
}

async function settle(page) {
  await page.evaluate(async () => {
    const end = Date.now() + 5000;
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    for (;;) {
      await frame();
      const finite = document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime));
      if (!finite.length || Date.now() > end) break;
      await Promise.race([Promise.all(finite.map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, Math.max(0, end - Date.now())))]);
    }
  });
}

/** The Library: a card with its art and status, a 3D wizard preview, and a board layout. */
async function libraryJourney(viewport, label) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(T(30000));
  for (const [path, wait] of [
    ['/library/cards/elemental-fireball', '.library-detail img.library-art'],
    ['/library/wizards/wizard', '.library-stage canvas'],
    ['/library/boards/layout-4', '.library-layout svg.board'],
    ['/library/voice/tutorial.basic.welcome.say', '.library-voice-bubble'],
    // About & Credits (wiz-war-d05)
    ['/credits', '.credits-screen h2'],
  ]) {
    await page.goto(base + path);
    // heavier pages since drawn cards and the 2D+3D effect previews; under seven parallel journeys allow 40 s
    await page.locator(wait).waitFor({ timeout: T(40000) });
    await audit(page, `${label} ${path}`);
  }
  await context.close();
}

async function journey(viewport, label, view = '2d') {
  const context = await browser.newContext({ viewport });
  const collect = await watchToasts(context, label);
  const page = await context.newPage();
  page.setDefaultTimeout(T(30000));
  await page.goto(`${base}/?view=${view}`);
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: T(60000) });
  await audit(page, `${label} lobby`);
  if (out) await page.screenshot({ path: `${out}/a11y-${label}-lobby.png` });
  await page.getByRole('button', { name: 'Create match' }).click();
  await page.getByRole('button', { name: 'Start match' }).waitFor();
  await audit(page, `${label} waiting room`);
  await page.getByRole('button', { name: 'Start match' }).click();
  await page.locator(view === '3d' ? '.board3d canvas' : 'svg.board').waitFor({ timeout: T(30000) });
  // pass any counter prompts until it is our turn
  // (time-based, not a fixed count: under parallel load a turn can take a while, and a prompt can open
  // just after our turn starts and briefly hide the button again)
  const endBtn = page.getByRole('button', { name: 'End Move & Cast' });
  const deadline = Date.now() + T(120_000);
  let stable = 0;
  while (Date.now() < deadline && stable < 2) {
    stable = (await endBtn.isVisible().catch(() => false)) ? stable + 1 : 0;
    const pass = page.locator('.prompt').getByRole('button', { name: /^Pass/ });
    if (await pass.isVisible().catch(() => false)) await pass.click({ timeout: T(3000) }).catch(() => {});
    await page.waitForTimeout(500);
  }
  if (out) await page.screenshot({ path: `${out}/a11y-${label}-turn.png` });
  // under parallel software-WebGL load an AI turn can outlast the loop above: wait out the rest of the window
  await endBtn.waitFor({ timeout: Math.max(T(10000), deadline - Date.now()) }).catch(async (e) => {
    if (out) await page.screenshot({ path: `${out}/a11y-${label}-no-turn.png` });
    throw new Error(`${label}: our turn never came (${e.message.split('\n')[0]})`);
  });
  await audit(page, `${label} game`);
  if (out) await page.screenshot({ path: `${out}/a11y-${label}-game.png` });
  const usable = page.locator('.hand .card.usable');
  if (await usable.count()) {
    // the hand can still be settling (deal animation) on a slow runner: wait for the click to land, and only skip
    // when the card stopped being usable in the meantime (a prompt or the AI took the turn back)
    // under software GL a busy 3D frame loop can stall Playwright's real input for minutes: fall back to a DOM
    // click (the same React handler), unless the card stopped being usable (a prompt or the AI took the turn)
    const clicked = await usable
      .first()
      .click({ timeout: T(10000) })
      .then(
        () => true,
        async () =>
          (await usable.count()) > 0 &&
          (await usable
            .first()
            .dispatchEvent('click')
            .then(() => true)),
      );
    if (clicked) {
      await audit(page, `${label} card selected`);
      await page.keyboard.press('Escape');
    }
  }
  await collect(page);
  await context.close();
}

/** The settings menu (wiz-war-3e3.14.1): opens from the button and the O key, every tab audited, tabs by keyboard,
 * a change saved across a reload, and the reset buttons. */
async function settingsJourney(viewport, label, lang = 'en') {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(T(30000));
  const fail = (m) => results.push({ screen: `${label} settings`, id: m, impact: 'serious', help: m, nodes: 1, sample: '' });
  const q = lang === 'en' ? '' : `&lang=${lang}`;
  await page.goto(`${base}/?view=2d${q}`);
  await page.locator('main.lobby').waitFor({ timeout: T(60000) });
  await page.locator('.settings-link').click();
  const dialog = page.locator('dialog.ui-dialog[open]');
  await dialog.waitFor();
  const tabs = dialog.getByRole('tab');
  const n = await tabs.count();
  if (n !== 8) fail(`settings has ${n} tabs, not 8`);
  for (let i = 0; i < n; i++) {
    await tabs.nth(i).click();
    await audit(page, `${label} settings tab ${i}`);
    for (const m of await tabRowInside(dialog)) fail(`settings tab ${i}: ${m}`);
    if (out) await page.screenshot({ path: `${out}/a11y-${label}-settings-${i}.png` });
  }
  // keyboard: arrows move between tabs
  await tabs.first().click();
  await tabs.first().focus();
  await page.keyboard.press(lang.endsWith('rtl') ? 'ArrowLeft' : 'ArrowRight');
  if ((await tabs.nth(1).getAttribute('aria-selected')) !== 'true') fail('arrow key did not move to the next settings tab');
  // change a setting (Graphics > Card art) and see it saved after a reload
  await tabs.first().click();
  await dialog.locator('select:has(option[value="scans"])').selectOption('scans');
  await page.keyboard.press('Escape');
  if (await dialog.isVisible()) fail('Esc did not close settings');
  await page.reload();
  await page.locator('main.lobby').waitFor({ timeout: T(60000) });
  await page.keyboard.press('o');
  await dialog.waitFor();
  if ((await dialog.locator('select:has(option[value="scans"])').inputValue()) !== 'scans') fail('card art setting did not survive a reload');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('wizwar.settings') ?? '{}'));
  if (saved.values?.['graphics.cardArt'] !== 'scans') fail('card art setting not saved');
  if (lang !== 'en' && saved.values?.['language.locale'] != null) fail('?lang was saved as a setting');
  // reset all puts it back
  await dialog.locator('.ui-dialog-actions button').nth(1).click();
  if ((await dialog.locator('select:has(option[value="scans"])').inputValue()) !== 'drawn') fail('reset all did not restore card art');
  await context.close();
}

/**
 * Painted frames keep true alpha outside their gold rim: over a black backdrop, the pixels just inside each frame's
 * bounding-box corners must not get lighter when the frame is shown (a parchment tint or square fill would).
 * Covers Panel, glass FloatingPanel bodies, closed EdgeTabs and the tops of Tabs, at this context's pixel ratio.
 */
async function cornerCheck(page, label, fail) {
  await page.addStyleTag({ content: '.ui-gallery, .ui-gallery-section, .ui-gallery-board { background: #000 !important; } .ui-orn, .ui-edgetab::after { display: none !important; }' });
  const targets = [
    ['.ui-gallery-panels > .ui-panel', 'all'],
    ['.ui-floating:not([data-open]) .ui-edgetab', 'all'],
    ['.ui-floating[data-open] .ui-floating-body > .ui-panel', 'all'],
    ['.ui-tab', 'top'],
  ];
  for (const [sel, which] of targets) {
    for (const el of await page.locator(sel).all()) {
      if (!(await el.isVisible())) continue;
      await el.scrollIntoViewIfNeeded();
      const box = await el.boundingBox();
      if (!box) continue;
      const shoot = async () => (await page.screenshot({ clip: box })).toString('base64');
      const shown = await shoot();
      await el.evaluate((e) => (e.style.visibility = 'hidden'));
      const hidden = await shoot();
      await el.evaluate((e) => (e.style.visibility = ''));
      const lighter = await page.evaluate(
        async ({ shown, hidden, which }) => {
          const px = async (b64) => {
            const img = new Image();
            img.src = `data:image/png;base64,${b64}`;
            await img.decode();
            const c = document.createElement('canvas');
            c.width = img.width;
            c.height = img.height;
            const g = c.getContext('2d');
            g.drawImage(img, 0, 0);
            return { d: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
          };
          const [a, b] = [await px(shown), await px(hidden)];
          const k = 2; // two device px in from each corner
          const pts = [
            [k, k],
            [a.w - 1 - k, k],
            ...(which === 'all'
              ? [
                  [k, a.h - 1 - k],
                  [a.w - 1 - k, a.h - 1 - k],
                ]
              : []),
          ];
          const lum = (o, x, y) => {
            const i = (y * o.w + x) * 4;
            return (o.d[i] + o.d[i + 1] + o.d[i + 2]) / 3;
          };
          return pts.filter(([x, y]) => lum(a, x, y) - lum(b, x, y) > 24).map(([x, y]) => `${x},${y}: ${Math.round(lum(b, x, y))}->${Math.round(lum(a, x, y))}`);
        },
        { shown, hidden, which },
      );
      if (lighter.length) fail(`${sel} is not transparent outside its rim (${lighter.join('; ')})`);
    }
  }
}

/**
 * An open edge tab and its glass panel share one frame: across the join (the panel's rim under the tab) the pixels are
 * parchment like the panel beside them, not the gold rim and not a doubled, darker overlap.
 */
async function joinCheck(page, fail) {
  for (const f of await page.locator('.ui-floating[data-open]').all()) {
    const side = await f.getAttribute('data-join');
    await f.locator('.ui-edgetab').scrollIntoViewIfNeeded();
    const tab = await f.locator('.ui-edgetab').boundingBox();
    const panel = await f.locator('.ui-floating-body > .ui-panel').boundingBox();
    if (!tab || !panel || !side) continue;
    const edge = side === 'left' ? panel.x : panel.x + panel.width;
    const vw = page.viewportSize().width;
    if (edge - 30 < 0 || edge + 30 > vw) continue; // the join is off-screen (a narrow phone): nothing to sample
    const clip = { x: edge - 30, y: tab.y + tab.height * 0.3, width: 60, height: tab.height * 0.4 };
    const png = (await page.screenshot({ clip })).toString('base64');
    const bad = await page.evaluate(
      async ({ png, side }) => {
        const img = new Image();
        img.src = `data:image/png;base64,${png}`;
        await img.decode();
        const c = document.createElement('canvas');
        [c.width, c.height] = [img.width, img.height];
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        const k = c.width / 60;
        const at = (cssX, y) => {
          const i = (y * c.width + Math.round(cssX * k)) * 4;
          return [d[i], d[i + 1], d[i + 2]];
        };
        const lum = (p) => (p[0] + p[1] + p[2]) / 3;
        const dir = side === 'left' ? 1 : -1;
        // the join (the middle of the panel's rim, under the tab) must match the parchment on both sides of it: the gold
        // rim showing through, or two glass layers stacked, both read lighter or darker than the tab and the panel
        const diffs = [];
        for (let y = 2; y < c.height - 2; y += Math.max(1, Math.floor(c.height / 12))) {
          const join = lum(at(30 + dir * 3, y));
          const around = (lum(at(30 - dir * 6, y)) + lum(at(30 + dir * 20, y))) / 2;
          diffs.push(Math.abs(join - around));
        }
        // measured: a joined pair differs by at most 10; the rim left showing under the tab, 16 or more
        const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
        const out = mean > 13 || Math.max(...at(30 + dir * 3, 2)) - Math.min(...at(30 + dir * 3, 2)) > 90 ? [`the join differs from the parchment around it by ${Math.round(mean)} on average`] : [];
        return out.slice(0, 3);
      },
      { png, side },
    );
    if (bad.length) fail(`open edge tab is not joined to its panel (${bad.join('; ')})`);
  }
}

/** A closed FloatingPanel never covers what is beneath it: hits inside its hidden body land on the page below. */
async function closedPanelsClickThrough(page, fail) {
  const hits = await page.evaluate(() =>
    [...document.querySelectorAll('.ui-floating:not([data-open])')].flatMap((f) => {
      const body = f.querySelector('.ui-floating-body');
      body.scrollIntoView({ block: 'center' });
      const r = body.getBoundingClientRect();
      const pts = [
        [r.left + r.width / 2, r.top + r.height / 2],
        [r.left + 4, r.top + 4],
        [r.right - 4, r.bottom - 4],
      ];
      return pts
        .map(([x, y]) => document.elementFromPoint(x, y))
        .filter((el) => el && el.closest('.ui-floating') === f && !el.closest('.ui-edgetab'))
        .map((el) => el.className);
    }),
  );
  if (hits.length) fail(`a closed floating panel takes pointer events (${hits.join(', ')})`);
}

/** Tabs stay on one row (they scroll sideways instead of wrapping), in every language and size. */
async function tabsOneRow(page, fail) {
  const tops = await page.locator('[role=tab]').evaluateAll((els) => els.map((e) => e.offsetTop));
  if (new Set(tops).size > 1) fail(`tabs wrapped onto ${new Set(tops).size} rows`);
}

/**
 * The painted form controls (ui/controls.css, wiz-war-ntvt) stay native: each keeps its role and keyboard behaviour,
 * shows a focus ring, and its touch target (the control, or the label around a check or radio) is at least 44 px tall.
 */
async function controlsCheck(page, lang, fail) {
  const sec = page.locator('.ui-gallery-section').filter({ has: page.locator('#g-controls') });
  const targets = await sec.evaluate((s) =>
    [...s.querySelectorAll('input, select, textarea')].map((el) => {
      const hit = el.matches('[type=checkbox], [type=radio]') ? el.closest('label') : el;
      return { what: `${el.tagName} ${el.type}`, h: hit.getBoundingClientRect().height, appearance: getComputedStyle(el).appearance };
    }),
  );
  if (targets.length < 10) fail(`the gallery shows ${targets.length} form controls, expected at least 10`);
  for (const t of targets) {
    if (t.h < 43.5) fail(`${t.what}: touch target ${Math.round(t.h)} px tall (min 44)`);
    if (t.what.startsWith('INPUT checkbox') && t.appearance !== 'none') fail('checkboxes are not painted (controls.css not loaded?)');
  }
  const check = sec.locator('input[type=checkbox]:not([disabled])').first();
  const was = await check.isChecked();
  await check.focus();
  await page.keyboard.press('Space');
  if ((await check.isChecked()) === was) fail('Space did not toggle a painted checkbox');
  const ring = await check.evaluate((el) => getComputedStyle(el).outlineStyle);
  if (ring === 'none') fail('a focused painted checkbox shows no focus ring');
  const seg = sec.locator('.ui-segmented input[type=radio]');
  await seg.first().focus();
  await page.keyboard.press(lang.endsWith('rtl') ? 'ArrowLeft' : 'ArrowRight');
  if (!(await seg.nth(1).isChecked())) fail('arrow key did not move the segmented choice');
  const range = sec.locator('input[type=range]');
  const before = await range.inputValue();
  await range.focus();
  await page.keyboard.press('ArrowRight');
  if ((await range.inputValue()) === before) fail('arrow key did not move the painted slider');
}

/** The style page (?ui=gallery): every shared component, audited and driven by keyboard (spec 007 FR-004, FR-010). */
async function galleryJourney(viewport, label, lang = 'en', dpr = 1) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce', deviceScaleFactor: dpr });
  const page = await context.newPage();
  page.setDefaultTimeout(T(30000));
  const fail = (m) => results.push({ screen: `${label} gallery`, id: 'ui-check', impact: 'serious', help: m, nodes: 1 });
  await page.goto(`${base}/?ui=gallery&lang=${lang}`);
  await page.locator('.ui-gallery').waitFor({ timeout: T(30000) });
  await page.evaluate(() => document.fonts.ready);
  await audit(page, `${label} gallery`);
  await tabsOneRow(page, fail);
  await closedPanelsClickThrough(page, fail);
  await controlsCheck(page, lang, fail);
  if (out) await page.screenshot({ path: `${out}/a11y-${label}-gallery.png`, fullPage: true });
  // edge tab: Enter opens and focuses the panel, Esc closes it and returns to the tab
  const tab = page.locator('.ui-edgetab').first();
  await tab.focus();
  await page.keyboard.press('Enter');
  if ((await tab.getAttribute('aria-expanded')) !== 'true') fail('edge tab did not open its panel');
  await audit(page, `${label} gallery panel open`);
  await page.keyboard.press('Escape');
  if ((await tab.getAttribute('aria-expanded')) !== 'false') fail('Esc did not close the floating panel');
  if (!(await tab.evaluate((el) => el === document.activeElement))) fail('focus did not return to the edge tab');
  // tabs: arrow keys move the selection
  const tabs = page.locator('[role=tab]');
  await tabs.first().focus();
  await page.keyboard.press(lang.endsWith('rtl') ? 'ArrowLeft' : 'ArrowRight');
  if ((await tabs.nth(1).getAttribute('aria-selected')) !== 'true') fail('arrow key did not move the tab selection');
  // dialog: opens modal, Esc closes, focus goes back to the opener
  const opener = page
    .locator('.ui-gallery-section')
    .filter({ has: page.locator('dialog') })
    .locator('button')
    .first();
  await opener.focus();
  await page.keyboard.press('Enter');
  await page
    .locator('dialog[open]')
    .waitFor({ timeout: T(5000) })
    .catch(() => fail('dialog did not open'));
  await audit(page, `${label} gallery dialog`);
  if (!(await page.evaluate(() => !!document.activeElement?.closest('dialog')))) fail('focus is not inside the open dialog');
  await page.keyboard.press('Escape');
  if (await page.locator('dialog[open]').count()) fail('Esc did not close the dialog');
  if (!(await opener.evaluate((el) => el === document.activeElement))) fail('focus did not return to the dialog opener');
  // frames over a dark board: closed edge tabs, then an open glass panel
  await cornerCheck(page, label, fail);
  await page.locator('.ui-edgetab').first().focus();
  await page.keyboard.press('Enter');
  await page.locator('.ui-floating[data-open]').waitFor();
  await cornerCheck(page, label, fail);
  await joinCheck(page, fail);
  // and on the other edge
  await page.locator('.ui-floating[data-edge=end] .ui-edgetab').first().focus();
  await page.keyboard.press('Enter');
  await page.locator('.ui-floating[data-edge=end][data-open]').waitFor();
  await joinCheck(page, fail);
  await context.close();
}

/** The tutorial guide's overlay: the bubble with its highlights, the Leave confirmation, the end screen. */
async function tutorialJourney(viewport, label, lang = 'en') {
  const context = await browser.newContext({ viewport });
  // the tutor's dialog folds once said (wiz-war-7et); this journey audits it open
  await context.addInitScript(() => localStorage.getItem('wizwar.settings') || localStorage.setItem('wizwar.settings', JSON.stringify({ v: 3, values: { 'accessibility.keepBubble': true } })));
  const collect = await watchToasts(context, label);
  const page = await context.newPage();
  page.setDefaultTimeout(T(30000));
  await page.goto(`${base}/tutorial/basic?view=2d&lang=${lang}`);
  await page.locator('.guide[data-step="welcome"]').waitFor({ timeout: T(60000) });
  await page.locator('.guide-highlights .guide-ring').first().waitFor();
  await audit(page, `${label} tutorial bubble`);
  // the step is announced, and Next has focus
  if (!(await page.locator('.guide [role=status]').textContent())?.trim())
    results.push({ screen: `${label} tutorial`, id: 'no-announcement', impact: 'serious', help: 'the step is not announced', nodes: 1 });
  await page.locator('.guide-leave').click();
  await page.locator('dialog.ui-dialog[open]').waitFor();
  await audit(page, `${label} tutorial leave`);
  await page.keyboard.press('Escape');
  await page.locator('.guide-next').click();
  for (let i = 0; i < 8; i++) await page.locator('.guide-skip').click();
  await page.locator('.guide-end').waitFor();
  await audit(page, `${label} tutorial end`);
  await collect(page);
  await context.close();
}

// journeys are independent matches in separate browser contexts, so run them side by side
await Promise.all([
  galleryJourney({ width: 1440, height: 900 }, 'desktop'),
  galleryJourney({ width: 390, height: 844 }, 'phone-rtl', 'pseudo-rtl'),
  galleryJourney({ width: 1440, height: 900 }, 'desktop-2x-pseudo', 'pseudo', 2),
  galleryJourney({ width: 390, height: 844 }, 'phone-pseudo', 'pseudo', 2),
  galleryJourney({ width: 1440, height: 900 }, 'desktop-rtl', 'pseudo-rtl'),
  journey({ width: 1440, height: 900 }, 'desktop'),
  journey({ width: 1024, height: 768 }, 'tablet-landscape'),
  journey({ width: 768, height: 1024 }, 'tablet-portrait'),
  journey({ width: 1440, height: 900 }, '3d-desktop', '3d'),
  journey({ width: 768, height: 1024 }, '3d-tablet-portrait', '3d'),
  settingsJourney({ width: 1440, height: 900 }, 'desktop'),
  settingsJourney({ width: 390, height: 844 }, 'phone-rtl', 'pseudo-rtl'),
  libraryJourney({ width: 1440, height: 900 }, 'library-desktop'),
  libraryJourney({ width: 768, height: 1024 }, 'library-tablet'),
]);
// the tutorial overlay after the rest, so the parallel batch above isn't slowed further
await tutorialJourney({ width: 1440, height: 900 }, 'tutorial-desktop');
await tutorialJourney({ width: 390, height: 844 }, 'tutorial-phone-rtl', 'pseudo-rtl');

const serious = results.filter((r) => r.impact === 'serious' || r.impact === 'critical');
const byRule = {};
for (const r of results) {
  const k = `${r.impact} ${r.id}`;
  byRule[k] ??= { help: r.help, screens: new Set(), nodes: 0, sample: r.sample };
  byRule[k].screens.add(r.screen);
  byRule[k].nodes += r.nodes;
}
for (const [k, v] of Object.entries(byRule)) console.log(`${k}: ${v.help} (${v.nodes} nodes; e.g. ${v.sample}) [${[...v.screens].join(', ')}]`);
for (const t of toasts) console.log(`error toast: ${t}`);
console.log(JSON.stringify({ violations: results.length, serious: serious.length, toasts: toasts.length }));
if (toasts.length) process.exit(1);
await browser.close();
if (serious.length) process.exit(1);
