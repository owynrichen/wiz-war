#!/usr/bin/env node
// Link-preview art (wiz-war-op7): the 1200x630 share image and the site icons, built from the approved painted
// title ("vines", assets/ui/title.webp) over the menu background. Needs ImageMagick 7 (`magick`) on PATH.
// Usage: node tools/make-share-art.mjs  -> packages/client/public/{og-image.jpg,icons/*,favicon.ico}
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'packages/client/public');
const TITLE = join(ROOT, 'assets/ui/title.webp');
const BG = join(ROOT, 'assets/ui/bg-menu@2x.webp');
const DARK = '#1b1a14';
const magick = (...args) => execFileSync('magick', args, { stdio: 'inherit' });

mkdirSync(join(OUT, 'icons'), { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'wizwar-share-'));
try {
  // share image: the parchment background darkened toward the edges, the title centred with a soft shadow
  magick(
    BG,
    '-resize',
    '1200x630^',
    '-gravity',
    'center',
    '-extent',
    '1200x630',
    '(',
    '-size',
    '1200x630',
    'radial-gradient:#ffffff-#2a2618',
    ')',
    '-compose',
    'multiply',
    '-composite',
    '(',
    TITLE,
    '-resize',
    '1040x',
    '-background',
    'black',
    '-shadow',
    '70x14+0+8',
    ')',
    '-compose',
    'over',
    '-geometry',
    '+0+0',
    '-composite',
    '(',
    TITLE,
    '-resize',
    '1040x',
    ')',
    '-geometry',
    '+0+0',
    '-composite',
    '-strip',
    '-quality',
    '86',
    '-sampling-factor',
    '4:2:0',
    join(OUT, 'og-image.jpg'),
  );
  // icon: the title's first "W" on a dark rounded tile
  const w = join(tmp, 'w.png');
  magick(TITLE, '-crop', '200x200+28+30', '+repage', '-trim', '+repage', '-resize', '440x440', '-gravity', 'center', '-background', 'none', '-extent', '512x512', w);
  const tile = (size, pad, rounded, out) => {
    const inner = Math.round(size * (1 - 2 * pad));
    const r = rounded ? Math.round(size * 0.18) : 0;
    magick(
      '-size',
      `${size}x${size}`,
      'xc:none',
      '-fill',
      DARK,
      '-draw',
      r ? `roundrectangle 0,0 ${size - 1},${size - 1} ${r},${r}` : `rectangle 0,0 ${size - 1},${size - 1}`,
      '(',
      w,
      '-resize',
      `${inner}x${inner}`,
      ')',
      '-gravity',
      'center',
      '-composite',
      '-strip',
      '-depth',
      '8',
      '-define',
      'png:compression-level=9',
      out,
    );
  };
  tile(512, 0.04, true, join(OUT, 'icons/icon-512.png'));
  tile(192, 0.04, true, join(OUT, 'icons/icon-192.png'));
  tile(512, 0.16, false, join(OUT, 'icons/icon-maskable-512.png'));
  tile(180, 0.08, false, join(OUT, 'icons/apple-touch-icon.png'));
  tile(32, 0.02, true, join(OUT, 'icons/favicon-32.png'));
  tile(16, 0, true, join(tmp, 'f16.png'));
  magick(join(tmp, 'f16.png'), join(OUT, 'icons/favicon-32.png'), join(OUT, 'favicon.ico'));
  // svg favicon: the tile embedded at 64 px (WebP), so browsers that prefer SVG get a crisp-enough icon at any tab size
  const b64 = execFileSync('magick', [join(OUT, 'icons/icon-192.png'), '-resize', '64x64', '-quality', '82', 'WEBP:-']).toString('base64');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><image width="192" height="192" href="data:image/webp;base64,${b64}"/></svg>\n`;
  (await import('node:fs')).writeFileSync(join(OUT, 'icons/favicon.svg'), svg);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
