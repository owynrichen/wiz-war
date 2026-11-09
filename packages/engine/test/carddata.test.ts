import { describe, expect, it } from 'vitest';
import { ALL_CARDS, BASE_SCHOOLS } from '../src/data.js';
import { counterOptions } from '../src/engine.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

describe('card data', () => {
  it('each base school has 24 cards (White Cantrip 12)', () => {
    for (const school of BASE_SCHOOLS) {
      const n = ALL_CARDS.filter((c) => c.school === school).reduce((sum, c) => sum + c.copies, 0);
      expect(n, school).toBe(school === 'White Cantrip' ? 12 : 24);
    }
  });

  it('assigns the mis-filed scans to the right schools', () => {
    const fw = ALL_CARDS.filter((c) => c.name === 'Featherweight');
    expect(fw.map((c) => [c.school, c.copies])).toEqual([['Mutation', 2]]);
    expect(ALL_CARDS.find((c) => c.name === 'Absorb Spell')?.school).toBe('Mentalism');
  });

  it('every card has a type, image and sane energy value', () => {
    for (const c of ALL_CARDS) {
      expect(['attack', 'counter', 'neutral', 'item', 'energy'], c.id).toContain(c.type);
      expect(c.images.length, c.id).toBe(c.copies);
      if (c.energyValue !== null) expect(c.energyValue, c.id).toBeGreaterThanOrEqual(1);
      if (c.type === 'energy') expect(c.energyValue, c.id).toBeGreaterThanOrEqual(4);
    }
  });
});

describe('line-of-sight overrides', () => {
  it('Homunculus intercepts a thrown Stone Spike', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    const hom = give(s, 'p1', 'alchemy-homunculus');
    s.turn.active = 1;
    act(s, 'p1', { type: 'cast', cardId: hom, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    s.turn.active = 0;
    s.turn.flags = {};
    const spikes = give(s, 'p0', 'elemental-stone-spikes');
    act(s, 'p0', { type: 'cast', cardId: spikes, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    act(s, 'p0', { type: 'useItem', cardId: spikes, target: { kind: 'wizard', playerId: 'p1' }, energyCardIds: [] });
    pass(s);
    expect(P(s, 'p1').life).toBe(15);
    expect(s.log.some((l) => l.text.includes('Homunculus leaps'))).toBe(true);
  });

  it('Null Powder can cancel a Stretch punch (a LOS spell targeting you)', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    const np = give(s, 'p1', 'alchemy-null-powder');
    P(s, 'p1').hand.splice(P(s, 'p1').hand.indexOf(np), 1);
    P(s, 'p1').items.push(np);
    const st = give(s, 'p0', 'mutation-stretch');
    act(s, 'p0', { type: 'cast', cardId: st, target: { kind: 'wizard', playerId: 'p1' }, params: { mode: 'punch' } });
    const frame = s.stack[s.stack.length - 1];
    expect(counterOptions(s, 'p1', frame).some((o) => o.cardId === np)).toBe(true);
  });
});
