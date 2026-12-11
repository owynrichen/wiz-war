import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '../../..');
const generator = readFileSync(join(ROOT, 'tools/art-manifest.ts'), 'utf8');
const manifest = JSON.parse(readFileSync(join(ROOT, 'data/art/manifest.json'), 'utf8')) as { entries: { id: string; kind: string }[] };
const cardIds = new Set(manifest.entries.filter((e) => e.kind === 'card').map((e) => e.id));
const schools = readdirSync(join(ROOT, 'data/cards/schools')).map((f) => f.replace(/\.json$/, ''));

// wiz-war-8nna: a school file the generator doesn't read would have its manifest entries dropped on regeneration
describe('art manifest generator', () => {
  it.each(schools)('enumerates the %s school', (school) => {
    expect(generator).toContain(`'${school}'`);
  });
  it.each(schools)('has a card entry for every %s card', (school) => {
    const cards = JSON.parse(readFileSync(join(ROOT, `data/cards/schools/${school}.json`), 'utf8')) as { id: string }[];
    expect(cards.filter((c) => !cardIds.has(c.id)).map((c) => c.id)).toEqual([]);
  });
});
