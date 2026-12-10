// MatchConfig.expansions (specs/013-malefic-curses MC-1.1): off by default, no change to base matches, expansion
// schools join the pool and the deck only when ready and on.
import { describe, expect, it } from 'vitest';
import hexcraft from '../../../data/cards/expansions/hexcraft.json';
import { CARD_DEFS, readyExpansionSchool, selectableSchools } from '../src/data.js';
import { createGame } from '../src/state.js';
import type { MatchConfig } from '../src/types.js';

const players = [
  { id: 'p1', name: 'A' },
  { id: 'p2', name: 'B' },
];
const base: MatchConfig = { seed: 'exp-1', side: 'A', players };
const deckDefs = (c: MatchConfig) => {
  const s = createGame(c);
  return [...s.deck, ...s.players.flatMap((p) => p.hand)].map((id) => s.cards[id].defId);
};

describe('expansions in the match config', () => {
  it('without the expansion code (the client before it loads), such a match refuses to build', () => {
    expect(selectableSchools(['malefic-curses'])).toContain('Hexcraft');
    expect(CARD_DEFS['hexcraft-hex-of-pain']).toBeUndefined();
    expect(() => createGame({ ...base, schools: ['Hexcraft', 'Alchemy', 'Elemental'], expansions: ['malefic-curses'] })).toThrow(/not loaded/);
    // base schools only: identical to a base match
    const a = createGame({ ...base, schools: ['Alchemy', 'Elemental', 'Mentalism'] });
    const b = createGame({ ...base, schools: ['Alchemy', 'Elemental', 'Mentalism'], expansions: ['malefic-curses'] });
    expect(b.deck).toEqual(a.deck);
    expect(b.rng).toBe(a.rng);
  });

  it('a ready school joins the pool and the deck only in matches with its expansion', () => {
    readyExpansionSchool('Hexcraft', hexcraft);
    expect(CARD_DEFS['hexcraft-hex-of-pain']?.school).toBe('Hexcraft');
    expect(selectableSchools()).not.toContain('Hexcraft');
    const schools = ['Hexcraft', 'Alchemy', 'Elemental'];
    expect(createGame({ ...base, schools }).schools).toEqual(['White Cantrip', 'Alchemy', 'Elemental']);
    const on = { ...base, schools, expansions: ['malefic-curses'] } as MatchConfig;
    expect(createGame(on).schools).toEqual(['White Cantrip', 'Alchemy', 'Elemental', 'Hexcraft']);
    const defs = deckDefs(on);
    expect(defs.length).toBe(12 + 24 * 3);
    expect(defs.filter((d) => d.startsWith('hexcraft-')).length).toBe(24);
    expect(deckDefs({ ...base, schools: ['Alchemy', 'Elemental', 'Mentalism'] }).some((d) => d.startsWith('hexcraft-'))).toBe(false);
  });
});
