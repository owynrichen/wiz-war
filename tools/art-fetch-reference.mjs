#!/usr/bin/env node
// Copies the publisher's reference material from the art share (wiz-war-art/reference/) into git-ignored local
// folders, for private comparison only (it is copyrighted and never goes in the repo):
//   reference/cards/<School>/*.png  -> assets-private/cards/<School>/   (served at /assets/cards/..., ?cards=scans)
//   reference/boards/*.png          -> assets-private/boards/           (served at /assets/boards/...)
//   reference/rules/                -> reference-private/rules/         (the rules/FAQ PDFs and their text extracts)
// The game, the Library, the Rules and npm run art:check all work without them.
//
//   node tools/art-fetch-reference.mjs    (npm run art:fetch-reference)
import { cpSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, SHARE_ART } from './artpc.mjs';

const src = join(SHARE_ART, 'reference');
if (!existsSync(src)) {
  console.error(`✗ ${src} not found: is the art share mounted? (npm run art:check-pc)`);
  process.exit(1);
}
for (const [from, to] of [
  ['cards', 'assets-private/cards'],
  ['boards', 'assets-private/boards'],
  ['rules', 'reference-private/rules'],
]) {
  cpSync(join(src, from), join(ROOT, to), { recursive: true, force: false, errorOnExist: false });
  console.log(`✓ ${join(src, from)} -> ${to}`);
}
