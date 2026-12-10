// Custom Spellbook (base rulebook p.17, specs/015): two groups, each with a cantrip and three drafted schools, each
// drawing from and discarding to its own deck. Black Cantrip duplicates White Cantrip.
import { describe, expect, it } from 'vitest';
import { ALL_CARDS, CARD_DEFS } from '../src/data.js';
import { drawCards } from '../src/engine.js';
import { implKey } from '../src/registry.js';
import { newGame } from '../src/index.js';
import { viewFor } from '../src/view.js';
import type { MatchConfig } from '../src/types.js';

const players = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id.toUpperCase() }));
const config: MatchConfig = {
  seed: 'book-1',
  side: 'A',
  players,
  spellbooks: {
    groups: [
      { players: ['a', 'c'], cantrip: 'White Cantrip', schools: ['Alchemy', 'Mentalism', 'Thaumaturgy'] },
      { players: ['b', 'd'], cantrip: 'Black Cantrip', schools: ['Conjuring', 'Elemental', 'Mutation'] },
    ],
  },
};
const schoolOf = (s: ReturnType<typeof newGame>, id: string) => CARD_DEFS[s.cards[id].defId].school;

describe('Custom Spellbook', () => {
  it('Black Cantrip is White Cantrip again: 12 cards with the same behaviour', () => {
    const black = ALL_CARDS.filter((c) => c.school === 'Black Cantrip');
    expect(black.reduce((n, c) => n + c.copies, 0)).toBe(12);
    for (const c of black) expect(implKey(c.id)).toBe(implKey(c.id.replace('blackcantrip-', 'cantrip-')));
  });

  it('builds two decks of 84 cards, deals each player from their group deck', () => {
    const s = newGame(config);
    expect(s.deck).toEqual([]);
    const all = [...s.groupDecks![0], ...s.groupDecks![1], ...s.players.flatMap((p) => p.hand), ...s.discard];
    expect(all.length).toBe(168);
    const g0 = new Set(['White Cantrip', 'Alchemy', 'Mentalism', 'Thaumaturgy']);
    for (const p of s.players) for (const c of p.hand) expect(g0.has(schoolOf(s, c))).toBe(p.group === 0);
    for (const c of s.groupDecks![1]) expect(g0.has(schoolOf(s, c))).toBe(false);
  });

  it('a group deck refills from its own discards only', () => {
    const s = newGame(config);
    const a = s.players.find((p) => p.id === 'a')!;
    s.discard.push(...s.groupDecks![0].splice(0), ...s.groupDecks![1].splice(0, 5));
    const before = a.hand.length;
    drawCards(s, a, 3);
    expect(a.hand.length).toBe(before + 3);
    expect(s.discard.every((c) => s.cards[c].group === 1)).toBe(true);
  });

  it('keeps the decks hidden: a view shows only their sizes', () => {
    const s = newGame(config);
    const v = viewFor(s, 'a');
    expect((v as unknown as { groupDecks?: unknown }).groupDecks).toBeUndefined();
    expect(v.groupDeckSizes).toEqual([s.groupDecks![0].length, s.groupDecks![1].length]);
  });

  it('leaves a match without the rule as it was (no Black Cantrip, one deck)', () => {
    const s = newGame({ seed: 'book-1', side: 'A', players });
    expect(s.groupDecks).toBeUndefined();
    expect(Object.values(s.cards).some((c) => c.defId.startsWith('blackcantrip-'))).toBe(false);
  });
});
