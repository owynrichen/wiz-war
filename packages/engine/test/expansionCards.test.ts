// Expansion card data (specs/013-malefic-curses, specs/014-bestial-forces): transcribed from the scans, not yet loaded
// by the engine. Guards the counts and the shape the loader (MC-1.1) will rely on.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(__dirname, '../../../data/cards/expansions');
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
const cards = files.flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Record<string, unknown>[]);
const EXPANSIONS: Record<string, string[]> = {
  'malefic-curses': ['Hexcraft', 'Chaos', 'Necromancy'],
  'bestial-forces': ['Draconic', 'Totem', 'Mythology'],
  'classic-grimoire': ['Grimoire'],
};

describe('expansion card data', () => {
  it('each expansion school has 24 copies', () => {
    for (const [exp, schools] of Object.entries(EXPANSIONS))
      for (const school of schools) {
        const list = cards.filter((c) => c.school === school);
        expect(
          list.every((c) => c.expansion === exp),
          school,
        ).toBe(true);
        expect(
          list.reduce((n, c) => n + (c.copies as number), 0),
          school,
        ).toBe(24);
      }
  });

  it('entry counts match the specs (41 Malefic Curses, 47 Bestial Forces, 16 Classic Grimoire)', () => {
    expect(cards.filter((c) => c.expansion === 'malefic-curses').length).toBe(41);
    expect(cards.filter((c) => c.expansion === 'bestial-forces').length).toBe(47);
    expect(cards.filter((c) => c.expansion === 'classic-grimoire').length).toBe(16);
  });

  it('every card has a well-formed id, one image per copy and known icons', () => {
    const ids = new Set<string>();
    for (const c of cards) {
      expect(c.id as string, String(c.name)).toMatch(/^[a-z]+(-[a-z0-9]+)+$/);
      expect(ids.has(c.id as string), c.id as string).toBe(false);
      ids.add(c.id as string);
      expect((c.images as string[]).length, c.id as string).toBe(c.copies);
      for (const t of c.types as string[]) expect(['attack', 'counter', 'neutral', 'item', 'energy', 'creatureAttack'], c.id as string).toContain(t);
      for (const r of c.ranges as string[]) expect(['caster', 'adjacent', 'los', 'anywhere', 'sector'], c.id as string).toContain(r);
      if (c.type === 'energy') expect(c.range, c.id as string).toBeNull();
      else expect((c.text as string).length, c.id as string).toBeGreaterThan(0);
    }
  });
});
