#!/usr/bin/env node
// Checks a painted sector floor against data/boards/sectors.json (wiz-war-830.7.1; docs/art-pipeline.md):
// every door must show its wooden sill, and no wall or open border may have grown one (the repaint sometimes
// copies a door's look onto a similar edge).
//
//   node tools/check-board-floor.mjs <sector-id> <image.png> [--debug]
//
// The image is read at 500 x 500 (100 px per square). For each border it measures the share of wood-coloured
// pixels (warm orange-brown, fairly saturated, mid brightness) on the border itself and just beside it: a sill is
// wood on the border with pale stone beside it, while glowing sector light (yellow is close to wood) spreads over
// both. Exit code 1 on any mismatch.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [id, file, ...rest] = process.argv.slice(2);
const debug = rest.includes('--debug');
if (!id || !file) {
  console.error('usage: node tools/check-board-floor.mjs <sector-id> <image.png> [--debug]');
  process.exit(2);
}
const sector = JSON.parse(readFileSync(join(root, 'data/boards/sectors.json'), 'utf8')).sectors.find((s) => s.id === id);
if (!sector) {
  console.error(`unknown sector ${id}`);
  process.exit(2);
}

const N = 500;
const CELL = N / 5;
const px = execFileSync('magick', [file, '-resize', `${N}x${N}!`, '-depth', '8', 'rgb:-'], { maxBuffer: N * N * 3 + 1024 });

/** Wood: warm orange-brown hue, saturated enough to be paint rather than grey stone, neither black nor glare. */
function isWood(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const v = max / 255;
  const s = max ? (max - min) / max : 0;
  if (s < 0.35 || v < 0.28 || v > 0.9 || max !== r) return false;
  const h = (60 * (g - b)) / (max - min || 1); // red is the max: hue in -60..60
  return h >= 18 && h <= 48;
}

/** Share of wood pixels along the border from (x0, y0) to (x1, y1) (pixels), over the middle 70% of its length, at
 * offsets across it between `near` and `far` pixels (both sides). */
function woodShare(x0, y0, x1, y1, near, far) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const ux = (x1 - x0) / len;
  const uy = (y1 - y0) / len;
  let wood = 0;
  let n = 0;
  for (let t = len * 0.15; t <= len * 0.85; t++) {
    for (let o = -far; o <= far; o++) {
      if (Math.abs(o) < near) continue;
      const x = Math.round(x0 + ux * t - uy * o);
      const y = Math.round(y0 + uy * t + ux * o);
      if (x < 0 || y < 0 || x >= N || y >= N) continue;
      const i = (y * N + x) * 3;
      n++;
      if (isWood(px[i], px[i + 1], px[i + 2])) wood++;
    }
  }
  return n ? wood / n : 0;
}

/** A sill is a solid band right on the border with pale worn stone either side; sector light (yellow is close to
 * wood's colour) spreads over the stone too. So a door needs wood on the border (the sill, about 6 px either side)
 * and clearly less just beside it (12-18 px out). Returns [on the border, beside it]. */
function sill(x0, y0, x1, y1) {
  return [woodShare(x0, y0, x1, y1, 0, 5), woodShare(x0, y0, x1, y1, 12, 18)];
}

const problems = [];
const unsure = [];
const report = [];
/** door: wood on the border, clearly more than beside it (a slim sill on clean stone counts); unsure: the stone
 * beside the border is as wood-coloured as the border (washed in yellow sector light), so the image can't tell */
function verdict([on, beside]) {
  if (beside >= 0.6 && on - beside < 0.2) return 'unsure';
  if ((on >= 0.3 && on - beside >= 0.2) || (on >= 0.12 && beside <= 0.06) || (on >= 0.18 && on - beside >= 0.08 && beside <= 0.15)) return 'door';
  return 'none';
}
const check = (kind, name, shares) => {
  const v = verdict(shares);
  const pct = `on ${(shares[0] * 100).toFixed(0)}%, beside ${(shares[1] * 100).toFixed(0)}%`;
  if (v === 'unsure') {
    if (kind === 'door') unsure.push(`door ${name}: can't tell, the stone round it is lit the colour of wood (${pct})`);
  } else if (kind === 'door' && v !== 'door') problems.push(`door ${name}: no wooden sill (${pct})`);
  else if (kind !== 'door' && v === 'door') problems.push(`${kind} ${name}: has a door sill it shouldn't (${pct})`);
  if (debug) report.push(`${kind.padEnd(4)} ${name.padEnd(10)} ${pct} -> ${v}`);
};
sector.hWalls.forEach((row, r) => row.forEach((e, c) => check(e, `h${r},${c}`, sill(c * CELL, r * CELL, (c + 1) * CELL, r * CELL))));
sector.vWalls.forEach((row, r) => row.forEach((e, c) => check(e, `v${r},${c}`, sill(c * CELL, r * CELL, c * CELL, (r + 1) * CELL))));
if (debug) console.log(report.join('\n'));
const doors = [...sector.hWalls, ...sector.vWalls].flat().filter((e) => e === 'door').length;
if (problems.length) {
  console.log(`✗ ${id} ${file}: ${problems.length} problem(s)\n  ${[...problems, ...unsure].join('\n  ')}`);
  process.exit(1);
}
if (unsure.length) console.log(`? ${id}: check by eye\n  ${unsure.join('\n  ')}`);
else console.log(`✓ ${id}: ${doors} door sill(s) where the data puts doors, none elsewhere`);
