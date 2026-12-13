// Block format v4 (wiz-war-pjh.5): player-made cards may etch Hexcraft's hexes (createHex); the pack then declares the
// expansion it needs (packUsesExpansions) and the client loads that code first.
import { describe, expect, it } from 'vitest';
import { installCustomCards, INTERPRETER, needsV4, newGame, packUsesExpansions, validateBlocks, validatePack, type BlocksBehavior, type CustomCard, type CustomPack } from '../../src/index.js';
import { act, clearWalls, give, P, place, setup } from '../helpers.js';

const hex: BlocksBehavior = { kind: 'blocks', cast: { target: { kind: 'square', range: 'los' }, steps: [{ do: 'createHex', hex: 'hex-of-pain' }] } };
const card = (behavior: BlocksBehavior): CustomCard => ({
  schema: 'wizwar-card@1',
  id: 'u-v4hexcard1',
  name: 'Pack Hex',
  look: { school: 'Elemental', illustration: 'Fireball' },
  type: 'neutral',
  types: ['neutral'],
  range: 'los',
  ranges: ['los'],
  duration: 'permanent',
  traits: [],
  energyValue: null,
  copies: 1,
  text: '',
  behavior,
});
const pack = (interpreter: number): CustomPack => ({ schema: 'wizwar-pack@1', interpreter, name: 'P', description: '', look: 'Elemental', cards: [card(hex)] });

describe('block format v4: expansion mechanics in player-made cards', () => {
  it('is interpreter 4 or later; createHex validates, needs v4, and declares Malefic Curses', () => {
    expect(INTERPRETER).toBeGreaterThanOrEqual(4);
    expect(validateBlocks(hex, 'neutral')).toEqual([]);
    expect(validateBlocks({ kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'createHex', hex: 'hex-of-pain' }] } }, 'neutral').map((i) => i.key)).toContain('stepTarget');
    expect(needsV4(hex)).toBe(true);
    expect(validatePack(pack(3)).some((i) => i.key === 'interpreter')).toBe(true);
    expect(validatePack(pack(4))).toEqual([]);
    expect(packUsesExpansions(pack(4))).toEqual(['malefic-curses']);
    expect(packUsesExpansions({ cards: [] })).toEqual([]);
  });

  it('a pack hex works in a base match (no expansions on): placed, then triggered on entering', () => {
    const c = card(hex);
    installCustomCards([c]);
    const s = setup(2);
    s.config.customCards = { pack: pack(4), mode: 'addToDeck' };
    clearWalls(s);
    place(s, 'p1', { x: 0, y: 2 });
    const id = give(s, 'p0', c.id);
    act(s, 'p0', { type: 'cast', cardId: id, target: { kind: 'square', pos: { x: 1, y: 2 } } });
    while (s.pending[0]?.kind === 'respond') act(s, s.pending[0].playerId, { type: 'respond', cardId: null });
    expect(s.effects.some((e) => e.data?.hex === 'hex-of-pain')).toBe(true);
    s.turn.active = 1;
    s.turn.movement = 3;
    s.dice = [2];
    const life = P(s, 'p1').life;
    act(s, 'p1', { type: 'move', dir: 'E' });
    expect(P(s, 'p1').life).toBe(life - 3);
    // a whole match with the pack builds (the expansion code is in: Node loads it eagerly)
    expect(() =>
      newGame({
        seed: 1,
        side: 'A',
        players: [
          { id: 'a', name: 'A' },
          { id: 'b', name: 'B' },
        ],
        customCards: { pack: pack(4), mode: 'addToDeck' },
      }),
    ).not.toThrow();
  });
});
