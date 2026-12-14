// Block format v9 (wiz-war-bf9s group 3): board pieces - Prismatic Mist, and Necromancy's Boneyard and Skull Servant.
import { describe, expect, it } from 'vitest';
import {
  blocksText,
  installCustomCards,
  INTERPRETER,
  newGame,
  packUsesExpansions,
  packUsesSchools,
  powerScore,
  requiredInterpreter,
  validateBlocks,
  validatePack,
  type BlocksBehavior,
  type CustomCard,
  type CustomPack,
} from '../../src/index.js';
import { listActions } from '../../src/legal.js';
import { act, clearWalls, give, P, pass, place, setup } from '../helpers.js';

let n = 0;
const card = (behavior: BlocksBehavior): CustomCard => ({
  schema: 'wizwar-card@1',
  id: `u-v9card${String(++n).padStart(4, '0')}`,
  name: 'V9 Card',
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
const pack = (cards: CustomCard[], interpreter = INTERPRETER): CustomPack => ({ schema: 'wizwar-pack@1', interpreter, name: 'P', description: '', look: 'Elemental', cards });
const sq = (steps: BlocksBehavior['cast'] extends infer A ? (A extends { steps: infer S } ? S : never) : never): BlocksBehavior => ({
  kind: 'blocks',
  cast: { target: { kind: 'square', range: 'los' }, steps },
});
const B = {
  mist: sq([{ do: 'createMist' }]),
  bones: sq([{ do: 'createObject', object: 'boneyard' }]),
  skull: sq([{ do: 'createObject', object: 'skull-servant' }]),
};

describe('block format v9: board pieces', () => {
  it('validates, needs interpreter 9, scores, writes text and names the schools to load', () => {
    expect(INTERPRETER).toBeGreaterThanOrEqual(9);
    for (const [k, b] of Object.entries(B)) {
      expect(validateBlocks(b, 'neutral'), k).toEqual([]);
      expect(requiredInterpreter(b), k).toBe(9);
      expect(powerScore(b), k).toBeGreaterThan(0);
      expect(blocksText(b).length, k).toBeGreaterThan(0);
    }
    expect(validatePack(pack([card(B.mist)], 8)).some((i) => i.key === 'interpreter')).toBe(true);
    expect(packUsesExpansions(pack([card(B.bones)]))).toEqual(['malefic-curses']);
    expect(packUsesSchools(pack([card(B.mist), card(B.skull)]))).toEqual(['Chaos', 'Necromancy']);
    expect(packUsesSchools(pack([card({ kind: 'blocks', cast: { target: { kind: 'square', range: 'los' }, steps: [{ do: 'createHex', hex: 'hex-of-pain' }] } })]))).toEqual(['Hexcraft']);
  });

  it('a hex-only pack keeps the plain rules; a Boneyard pack turns the expansion rules on', () => {
    const cfg = {
      seed: 2,
      side: 'A' as const,
      players: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    };
    const hex = card({ kind: 'blocks', cast: { target: { kind: 'square', range: 'los' }, steps: [{ do: 'createHex', hex: 'hex-of-pain' }] } });
    expect(newGame({ ...cfg, customCards: { pack: pack([hex]), mode: 'addToDeck' } }).config.expansions).toBeUndefined();
    expect(newGame({ ...cfg, customCards: { pack: pack([card(B.bones)]), mode: 'addToDeck' } }).config.expansions).toEqual([]);
  });

  it('createMist lays a cloud; a Boneyard hurts whoever enters it', () => {
    const mist = card(B.mist);
    const bones = card(B.bones);
    installCustomCards([mist, bones]);
    const s = setup();
    s.config = { ...s.config, expansions: [], customCards: { pack: pack([mist, bones]), mode: 'addToDeck' } };
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 1 });
    place(s, 'p1', { x: 4, y: 1 });
    const mid = give(s, 'p0', mist.id);
    const at = listActions(s, 'p0').find((a) => a.action.type === 'cast' && (a.action as { cardId: string }).cardId === mid)!;
    act(s, 'p0', at.action);
    pass(s);
    expect(s.effects.some((e) => e.data?.mist === 'prismatic-mist')).toBe(true);
    const bid = give(s, 'p0', bones.id);
    const spots = listActions(s, 'p0')
      .filter((a) => a.action.type === 'cast' && (a.action as { cardId: string }).cardId === bid)
      .map((a) => (a.action as { target: { pos: { x: number; y: number } } }).target.pos);
    const spot = spots.find((q) => q.x < 8 && !s.effects.some((e) => (e.data?.squares as { x: number; y: number }[] | undefined)?.some((m) => m.x === q.x + 1 && m.y === q.y)))!;
    act(s, 'p0', { type: 'cast', cardId: bid, target: { kind: 'square', pos: spot } });
    pass(s);
    place(s, 'p1', { x: spot.x + 1, y: spot.y });
    expect(s.objects.some((o) => o.kind === 'boneyard')).toBe(true);
    s.turn.active = 1;
    s.turn.movement = 3;
    s.dice = [3];
    act(s, 'p1', { type: 'move', dir: 'W' });
    expect(P(s, 'p1').life).toBeLessThan(15);
  });
});
