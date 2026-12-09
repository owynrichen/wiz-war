// Writes data/locales/en.json (the English display text) from the card data, the source text. Translations are
// made from it (specs/004-card-system). Usage: npx tsx tools/locale-extract.ts
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { playableCards, englishLocale } from '../packages/engine/src/index.js';
import { REPO_ROOT } from '../scripts/version.mjs';

const file = join(REPO_ROOT, 'data/locales/en.json');
writeFileSync(file, JSON.stringify(englishLocale(playableCards()), null, 2) + '\n');
console.log(`Wrote ${Object.keys(englishLocale(playableCards()).cards).length} cards to data/locales/en.json`);
