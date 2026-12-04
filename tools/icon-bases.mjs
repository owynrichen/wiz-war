#!/usr/bin/env node
// Renders the bases for the painted card icons and card back (data/art/card-icons.json) with the game's own card
// renderer (cardRender.ts drawIconBase), to the share's review/icons/<id>.png, for tools/paint-icons.mjs.
// Starts its own Vite dev server on a spare port (5198) and draws in a headless browser.
//
//   node tools/icon-bases.mjs [--masks]
//
// --masks draws each shape alone on a transparent canvas, to review/icons/masks/<id>.png: the masks that
// tools/import-icons.mjs cuts the paintings out with.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { icons } = JSON.parse(readFileSync(join(root, 'data/art/card-icons.json'), 'utf8'));
const share = JSON.parse(execFileSync('node', [join(root, 'tools/art-share.mjs'), 'paths'], { encoding: 'utf8' })).dev;
const masks = process.argv.includes('--masks');
const out = join(share.review, 'icons', masks ? 'masks' : '');
mkdirSync(out, { recursive: true });

const PORT = 5198;
const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: join(root, 'packages/client'), stdio: 'ignore' });
try {
  await new Promise((r) => setTimeout(r, 9000));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`http://localhost:${PORT}/`);
  for (const [id, icon] of Object.entries(icons)) {
    const dataUrl = await page.evaluate(
      async ({ kind, key, masks }) => {
        const m = await import('/src/cardRender.ts');
        const c = document.createElement('canvas');
        const back = kind === 'back';
        c.width = back ? 1340 : 1024;
        c.height = back ? Math.round((1340 * 1052) / 670) : 1024;
        m.drawIconBase(c.getContext('2d'), kind, key, c.width, { background: !masks });
        return c.toDataURL('image/png');
      },
      { ...icon, masks },
    );
    writeFileSync(join(out, `${id}.png`), Buffer.from(dataUrl.split(',')[1], 'base64'));
    console.log(`✓ ${id}`);
  }
  await browser.close();
} finally {
  vite.kill();
}
