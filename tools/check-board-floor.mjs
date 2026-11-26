#!/usr/bin/env node
// Checks a painted sector floor against data/boards/sectors.json (wiz-war-830.7.1; docs/art-pipeline.md):
// every door must show its wooden sill, and no wall or open border may have grown one (the repaint sometimes
// copies a door's look onto a similar edge).
//
//   node tools/check-board-floor.mjs <sector-id> <image.png> [--debug]
//
// The image is read at 500 x 500 (100 px per square). For each border it samples a band along the edge (the
// middle 70% of its length, 12 px across) and measures the share of wood-coloured pixels (warm orange-brown,
// fairly saturated, mid brightness). Exit code 1 on any mismatch.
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

/** Share of wood pixels in a band along the border from (x0, y0) to (x1, y1), in pixels. */
function woodShare(x0, y0, x1, y1) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const ux = (x1 - x0) / len;
  const uy = (y1 - y0) / len;
  let wood = 0;
  let n = 0;
  for (let t = len * 0.15; t <= len * 0.85; t++) {
    for (let o = -6; o <= 6; o++) {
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

const DOOR = 0.2; // a sill covers most of its band; stray coins or warm stone stay well under this
const problems = [];
const report = [];
const check = (kind, name, share) => {
  const looksDoor = share >= DOOR;
  if (kind === 'door' && !looksDoor) problems.push(`door ${name}: no wooden sill (wood ${(share * 100).toFixed(0)}%)`);
  if (kind !== 'door' && looksDoor) problems.push(`${kind} ${name}: has a door sill it shouldn't (wood ${(share * 100).toFixed(0)}%)`);
  if (debug) report.push(`${kind.padEnd(4)} ${name.padEnd(10)} wood ${(share * 100).toFixed(1)}%`);
};
sector.hWalls.forEach((row, r) => row.forEach((e, c) => check(e, `h${r},${c}`, woodShare(c * CELL, r * CELL, (c + 1) * CELL, r * CELL))));
sector.vWalls.forEach((row, r) => row.forEach((e, c) => check(e, `v${r},${c}`, woodShare(c * CELL, r * CELL, c * CELL, (r + 1) * CELL))));
if (debug) console.log(report.join('\n'));
const doors = [...sector.hWalls, ...sector.vWalls].flat().filter((e) => e === 'door').length;
if (problems.length) {
  console.log(`✗ ${id} ${file}: ${problems.length} problem(s)\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`✓ ${id}: ${doors} door sill(s) where the data puts doors, none elsewhere`);
