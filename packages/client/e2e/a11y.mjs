// Accessibility audit (axe-core, WCAG 2.1 A/AA) of every screen, plus tablet screenshots.
// Usage: BASE=http://localhost:3000 [OUT=dir] node e2e/a11y.mjs
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const results = [];
const toasts = [];
/** Every error toast a page shows (an action the server rejected): the audit fails on any (wiz-war-3e3.11). */
async function watchToasts(context, label) {
  await context.addInitScript(() => {
    new MutationObserver(() => {
      for (const t of document.querySelectorAll('.toast')) {
        const text = t.textContent?.trim();
        if (text && !(window.__toasts ??= []).includes(text)) window.__toasts.push(text);
      }
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  return async (page) => {
    for (const t of (await page.evaluate(() => window.__toasts ?? []).catch(() => []))) toasts.push(`${label}: ${t}`);
  };
}

async function audit(page, name) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  for (const v of r.violations)
    results.push({ screen: name, id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, sample: v.nodes[0]?.target?.join(' ') });
}

/** The Library: a card with its art and status, a 3D wizard preview, and a board layout. */
async function libraryJourney(viewport, label) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  for (const [path, wait] of [
    ['/library/cards/elemental-fireball', '.library-detail img.library-art'],
    ['/library/wizards/wizard', '.library-stage canvas'],
    ['/library/boards/layout-4', '.library-layout svg.board'],
  ]) {
    await page.goto(base + path);
    // heavier pages since drawn cards and the 2D+3D effect previews; under seven parallel journeys allow 40 s
    await page.locator(wait).waitFor({ timeout: 40000 });
    await audit(page, `${label} ${path}`);
  }
  await context.close();
}

async function journey(viewport, label, view = '2d') {
  const context = await browser.newContext({ viewport });
  const collect = await watchToasts(context, label);
  const page = await context.newPage();
  await page.goto(`${base}/?view=${view}`);
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 60000 });
  await audit(page, `${label} lobby`);
  if (out) await page.screenshot({ path: `${out}/a11y-${label}-lobby.png` });
  await page.getByRole('button', { name: 'Create match' }).click();
  await page.getByRole('button', { name: 'Start match' }).waitFor();
  await audit(page, `${label} waiting room`);
  await page.getByRole('button', { name: 'Start match' }).click();
  await page.locator(view === '3d' ? '.board3d canvas' : 'svg.board').waitFor({ timeout: 30000 });
  // pass any counter prompts until it is our turn
  // (time-based, not a fixed count: under parallel load a turn can take a while, and a prompt can open
  // just after our turn starts and briefly hide the button again)
  const endBtn = page.getByRole('button', { name: 'End Move & Cast' });
  const deadline = Date.now() + 120_000;
  let stable = 0;
  while (Date.now() < deadline && stable < 2) {
    stable = (await endBtn.isVisible().catch(() => false)) ? stable + 1 : 0;
    const pass = page.locator('.prompt').getByRole('button', { name: /^Pass/ });
    if (await pass.isVisible().catch(() => false)) await pass.click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(500);
  }
  if (out) await page.screenshot({ path: `${out}/a11y-${label}-turn.png` });
  // under parallel software-WebGL load an AI turn can outlast the loop above: wait out the rest of the window
  await endBtn.waitFor({ timeout: Math.max(10000, deadline - Date.now()) }).catch(async (e) => {
    if (out) await page.screenshot({ path: `${out}/a11y-${label}-no-turn.png` });
    throw new Error(`${label}: our turn never came (${e.message.split('\n')[0]})`);
  });
  await audit(page, `${label} game`);
  if (out) await page.screenshot({ path: `${out}/a11y-${label}-game.png` });
  const usable = page.locator('.hand .card.usable');
  if (await usable.count()) {
    await usable.first().click();
    await audit(page, `${label} card selected`);
    await page.keyboard.press('Escape');
  }
  await collect(page);
  await context.close();
}

// journeys are independent matches in separate browser contexts, so run them side by side
await Promise.all([
  journey({ width: 1440, height: 900 }, 'desktop'),
  journey({ width: 1024, height: 768 }, 'tablet-landscape'),
  journey({ width: 768, height: 1024 }, 'tablet-portrait'),
  journey({ width: 1440, height: 900 }, '3d-desktop', '3d'),
  journey({ width: 768, height: 1024 }, '3d-tablet-portrait', '3d'),
  libraryJourney({ width: 1440, height: 900 }, 'library-desktop'),
  libraryJourney({ width: 768, height: 1024 }, 'library-tablet'),
]);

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
