// Library 2D (top-down) renders stay in their tile (wiz-war-pr6b): opened straight from a deep link (no look picker
// loaded), in each section with piece previews, at desktop, tablet and phone, left to right and right to left. The
// render and its dashed square sit inside the tile, and the tile overlaps no text. SHOTS=<dir> saves each detail panel.
// Usage: BASE=http://localhost:3000 node e2e/library-2d-layout.mjs
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const SECTIONS = (process.env.SECTIONS ?? 'wizards,objects,malefic-curses,bestial-forces').split(',');
const PER_SECTION = Number(process.env.PER_SECTION ?? 1);
const SIZES = { desktop: { width: 1440, height: 900 }, tablet: { width: 820, height: 1180 }, phone: { width: 390, height: 844 } };
const LANGS = ['en', 'pseudo-rtl'];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const errors = [];
let checked = 0;

const layout = () => {
  const r = (el) => el.getBoundingClientRect();
  const inside = (a, b) => a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
  const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const tile = document.querySelector('.library-2d-tile');
  const img = tile?.querySelector('img');
  if (!tile || !img) return 'no render';
  const t = r(tile);
  if (getComputedStyle(tile).position !== 'relative') return 'tile unstyled';
  if (!inside(r(img), t)) return 'render outside its tile';
  if (!inside(r(tile.querySelector('.library-2d-square')), t)) return 'square outside its tile';
  if (!inside(t, r(document.querySelector('.library-detail')))) return 'tile outside the detail panel';
  const texts = [...document.querySelectorAll('.library-detail p, .library-detail h2, .library-detail figcaption, .library-detail button, .library-detail label')];
  const over = texts.find((el) => !tile.contains(el) && r(el).width > 0 && hit(r(el), t));
  return over ? `render overlaps "${over.textContent.trim().slice(0, 30)}"` : '';
};

for (const [size, viewport] of Object.entries(SIZES))
  for (const lang of LANGS) {
    const page = await browser.newPage({ viewport });
    page.on('pageerror', (e) => errors.push(`${size} ${lang}: ${e.message}`));
    for (const section of SECTIONS) {
      // ids from the list, then each opened by deep link (a fresh load, as a shared link would be)
      await page.goto(`${base}/library/${section}?lang=${lang}`);
      await page.locator('.library-item').first().waitFor({ timeout: 20000 });
      const ids = await page.locator('.library-item[data-entry]').evaluateAll((els) => els.map((e) => e.getAttribute('data-entry')));
      let found = 0;
      for (const id of ids) {
        if (found >= PER_SECTION) break;
        await page.goto(`${base}/library/${section}/${encodeURIComponent(id)}?lang=${lang}`);
        await page.locator('.library-detail h2').waitFor({ timeout: 20000 });
        const has2d = await page
          .locator('.library-2d')
          .waitFor({ timeout: 2500 })
          .then(() => true)
          .catch(() => false);
        if (!has2d) continue;
        found++;
        const where = `${size} ${lang} ${section}/${id}`;
        try {
          await page.locator('.library-2d img').waitFor({ timeout: 30000 });
          await page.locator('.library-2d').scrollIntoViewIfNeeded();
          const bad = await page.evaluate(layout);
          if (bad) errors.push(`${where}: ${bad}`);
          checked++;
          if (shots) await page.locator('.library-detail').screenshot({ path: `${shots}/${size}-${lang}-${section}-${id}.png` });
        } catch (e) {
          errors.push(`${where}: ${String(e.message).split('\n')[0]}`);
        }
      }
      if (!found) errors.push(`${size} ${lang} ${section}: no entry with a 2D render`);
    }
    await page.close();
  }
await browser.close();
console.log(JSON.stringify({ checked, errors }, null, 1));
if (errors.length) process.exit(1);
