// The Library's Left out section (wiz-war-420k.15) stays in sync with specs/018-ninth-edition-review.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import LEFT_OUT from '../../../data/library/left-out.json';
import { findEntry, libraryEntries, matches } from '../src/libraryData';

const spec = readFileSync(new URL('../../../specs/018-ninth-edition-review/spec.md', import.meta.url), 'utf8');

describe('Library: left out', () => {
  it('lists exactly the cards the spec drops (§3.2)', () => {
    const s32 = spec.slice(spec.indexOf('### 3.2'), spec.indexOf('### 3.3'));
    const dropped = s32
      .split('\n')
      .filter((l) => l.startsWith('| ') && /\|\s*\*\*Drop\*\*/.test(l))
      .map((l) => l.split('|')[1].trim());
    expect(dropped.length).toBeGreaterThan(10);
    expect(LEFT_OUT.cards.map((c) => c.spec).sort()).toEqual(dropped.sort());
  });

  it('lists the rules-level items the spec skips or parks (§4)', () => {
    const s4 = spec.slice(spec.indexOf('## 4.'));
    expect(s4).toMatch(/R-05.*\*\*Skip\*\*/); // number cards
    expect(s4).toMatch(/R-13.*a full 9th edition ruleset \| \*\*Skip\*\*/); // terrain hit points, full ruleset
    expect(s4).toMatch(/R-15 \| \*\*Parked\*\*: six players/);
    expect(LEFT_OUT.rules.map((r) => r.id).sort()).toEqual(['full-ruleset', 'number-cards', 'six-players', 'terrain-hit-points']);
  });

  it('builds localized, searchable entries with working cross-links', () => {
    const mine = libraryEntries().filter((e) => e.section === 'left-out');
    expect(mine).toHaveLength(LEFT_OUT.cards.length + LEFT_OUT.rules.length);
    for (const e of mine) {
      expect(e.name).not.toMatch(/^library\./);
      expect(e.group).not.toMatch(/^library\./);
      expect(e.summary).not.toMatch(/^library\./);
      for (const r of e.related) expect(findEntry(r.section, r.id), `${e.id} -> ${r.id}`).toBeDefined();
    }
    const star = mine.find((e) => e.id === 'card-throwing-star')!;
    expect(star.related.map((r) => r.id)).toEqual(['cantrip-large-rock']);
    expect(matches(star, 'large rock', 'all')).toBe(true);
  });
});
