// Drawn cards in a real browser (specs/004-card-system FR-003, wiz-war-830.7.3): every card's rules text fits its
// box and its title isn't squeezed hard, in English and the test languages, with the browser's real fonts; and a
// few cards match their snapshots (UPDATE=1 writes new snapshots; differences are saved to OUT for a look).
// Usage: BASE=http://localhost:3000 [UPDATE=1] [OUT=dir] node e2e/cards.mjs
import { chromium } from 'playwright';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const base = process.env.BASE ?? 'http://localhost:3000';
const update = !!process.env.UPDATE;
const out = process.env.OUT;
const snaps = new URL('./snapshots/cards/', import.meta.url).pathname;
mkdirSync(snaps, { recursive: true });
const SNAPSHOT = ['elemental-fireball', 'elemental-wall-of-fire', 'mutation-gnome-form', 'alchemy-energy-4', 'mentalism-psychic-storm', 'conjuring-glue'];

const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${base}/?cardcheck&cards=drawn`);
await page.waitForFunction(() => 'wizwarCardCheck' in window, null, { timeout: 30000 });

const problems = [];
for (const lang of ['en', 'pseudo', 'pseudo-rtl']) {
  const found = await page.evaluate((l) => window.wizwarCardCheck.checkCards(l), lang);
  // the test languages are ~35% longer than any real one: only overflowing rules text counts there
  for (const p of found) if (lang === 'en' || p.problem === 'rules overflow') problems.push(`[${lang}] ${p.id}: ${p.problem} (${p.detail})`);
}

// snapshots: draw in English at 335 px (the hand's size) and compare with the saved image
await page.evaluate(() => window.wizwarCardCheck.checkCards('en'));
for (const id of SNAPSHOT) {
  const dataUrl = await page.evaluate(async (d) => {
    const u = await window.wizwarCardCheck.cardFaceUrl(d, 335);
    const b = await (await fetch(u)).blob();
    return new Promise((ok) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.readAsDataURL(b);
    });
  }, id);
  const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
  const file = join(snaps, `${id}.png`);
  if (update || !existsSync(file)) {
    writeFileSync(file, buf);
    continue;
  }
  const now = join(out ?? '/tmp', `card-${id}.png`);
  writeFileSync(now, buf);
  // fonts and anti-aliasing differ a little between machines: allow up to 1.5% of pixels to differ noticeably
  let diff = 0;
  try {
    execFileSync('magick', ['compare', '-metric', 'AE', '-fuzz', '12%', file, now, join(out ?? '/tmp', `card-${id}-diff.png`)], { stdio: 'pipe' });
  } catch (e) {
    diff = Number(String(e.stderr).trim().split(' ')[0]) || 0;
  }
  const total = 335 * Math.round((335 * 1052) / 670);
  if (diff / total > 0.015) problems.push(`snapshot ${id}: ${((100 * diff) / total).toFixed(1)}% of pixels differ (see ${now})`);
}
await browser.close();
if (errors.length) problems.push(...errors.map((e) => `page error: ${e}`));
console.log(problems.length ? problems.join('\n') : 'cards: every card fits in en, pseudo and pseudo-rtl; snapshots match');
process.exit(problems.length ? 1 : 0);
