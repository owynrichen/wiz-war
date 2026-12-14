// Block format v10 (wiz-war-bf9s group 4): creatures - player-made creature attack spells (cast through a creature you
// control), the Totem Spirit as a summon, and the six Totem spirits as objects.
import { describe, expect, it } from 'vitest';
import {
  installCustomCards,
  INTERPRETER,
  newGame,
  packUsesExpansions,
  packUsesSchools,
  powerScore,
  requiredInterpreter,
  validateBlocks,
  validateCustomCard,
  validatePack,
  type BlocksBehavior,
  type CustomCard,
  type CustomPack,
} from '../../src/index.js';
import { listActions } from '../../src/legal.js';
import type { Creature } from '../../src/types.js';
import { act, clearWalls, give, P, pass, place, setup } from '../helpers.js';

let n = 0;
const card = (behavior: BlocksBehavior, extra: Partial<CustomCard> = {}): CustomCard => ({
  schema: 'wizwar-card@1',
  id: `u-vtcard${String(++n).padStart(4, '0')}`,
  name: 'V10 Card',
  look: { school: 'Elemental', illustration: 'Fireball' },
  type: 'neutral',
  types: ['neutral'],
  range: 'adjacent',
  ranges: ['adjacent'],
  duration: 'permanent',
  traits: [],
  energyValue: null,
  copies: 1,
  text: '',
  behavior,
  ...extra,
});
const pack = (cards: CustomCard[], interpreter = INTERPRETER): CustomPack => ({ schema: 'wizwar-pack@1', interpreter, name: 'P', description: '', look: 'Elemental', cards });
const bite: BlocksBehavior = { kind: 'blocks', cast: { target: { kind: 'wizard', range: 'adjacent' }, steps: [{ do: 'damage', amount: 3, physical: true }] } };
const serpent: BlocksBehavior = { kind: 'blocks', cast: { target: { kind: 'square', range: 'adjacent' }, steps: [{ do: 'createObject', object: 'spirit-of-the-serpent' }] } };
const spiritSummon: BlocksBehavior = { kind: 'blocks', cast: { target: { kind: 'square', range: 'adjacent' }, steps: [{ do: 'summon', creature: 'totem-spirit' }] } };

describe('block format v10: creatures', () => {
  it('validates, needs interpreter 10 and names Bestial Forces and its schools', () => {
    expect(INTERPRETER).toBeGreaterThanOrEqual(10);
    for (const b of [serpent, spiritSummon]) {
      expect(validateBlocks(b, 'neutral')).toEqual([]);
      expect(requiredInterpreter(b)).toBe(10);
      expect(powerScore(b)).toBeGreaterThan(0);
    }
    expect(packUsesSchools(pack([card(serpent), card(spiritSummon)]))).toEqual(['Totem']);
    expect(packUsesExpansions(pack([card(serpent)]))).toEqual(['bestial-forces']);
    expect(
      validateBlocks({ kind: 'blocks', cast: { target: { kind: 'square', range: 'los' }, steps: [{ do: 'createObject', object: 'spirit-of-the-bear' }] } }, 'neutral').map((i) => i.key),
    ).toContain('summonAdjacent');
    const atk = card(bite, { type: 'attack', types: ['attack', 'creatureAttack'] as never });
    expect(validateCustomCard(atk)).toEqual([]);
    expect(validateCustomCard({ ...atk, type: 'neutral', types: ['neutral', 'creatureAttack'] as never }).map((i) => i.key)).toContain('types');
    expect(validatePack(pack([atk], 9)).some((i) => i.key === 'interpreter')).toBe(true);
    expect(packUsesExpansions(pack([atk]))).toEqual(['bestial-forces']);
    const cfg = {
      seed: 1,
      side: 'A' as const,
      players: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    };
    expect(newGame({ ...cfg, customCards: { pack: pack([atk]), mode: 'addToDeck' } }).config.expansions).toEqual([]);
  });

  it('a creature attack card is cast through a creature you control, from its square', () => {
    const atk = card(bite, { type: 'attack', types: ['attack', 'creatureAttack'] as never });
    installCustomCards([atk]);
    const s = setup();
    s.config = { ...s.config, expansions: [] };
    s.turn.number = 9;
    clearWalls(s);
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 6, y: 2 });
    const c: Creature = { id: 'kv1', kind: 'boggart', controller: 'p0', summoner: 'p0', pos: { x: 5, y: 2 }, life: 4, stun: 0, effectId: 'none' };
    s.creatures = [c];
    const id = give(s, 'p0', atk.id);
    act(s, 'p0', { type: 'activateCreature', creatureId: c.id });
    const a = listActions(s, 'p0').find((x) => x.kind === 'creatureCast' && x.cardId === id);
    expect(a).toBeTruthy();
    act(s, 'p0', a!.action);
    pass(s);
    expect(P(s, 'p1').life).toBe(12);
  });

  it('a Spirit of the Serpent slows and hurts foes who start in its sector', () => {
    const c = card(serpent);
    installCustomCards([c]);
    const s = setup();
    s.config = { ...s.config, expansions: [] };
    clearWalls(s);
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 3, y: 3 });
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', c.id), target: { kind: 'square', pos: { x: 2, y: 3 } } });
    pass(s);
    expect(s.objects.some((o) => o.kind === 'spirit-of-the-serpent')).toBe(true);
    const life = P(s, 'p1').life;
    act(s, 'p0', { type: 'endMoveCast' });
    act(s, 'p0', { type: 'draw', count: 0 });
    expect(P(s, 'p1').life).toBe(life - 1);
  });
});
