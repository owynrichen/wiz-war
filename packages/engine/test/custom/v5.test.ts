// Pack interpreter 5 (specs/016-workshop-improvements WS-2): a card's look in play (`fx`), from closed lists only.
import { describe, expect, it } from 'vitest';
import { CARD_DEFS, cloneCard, INTERPRETER, installCustomCards, newGame, validateCustomCard, validatePack, type CustomCard, type CustomPack } from '../../src/index.js';

const fireball = (fx?: CustomCard['fx']): CustomCard => ({ ...cloneCard('elemental-fireball', 'u-v5fxcard01', 'Ember'), ...(fx ? { fx } : {}) });
const blocks = (steps: unknown[], target: unknown = { kind: 'wizard', range: 'los' }, fx?: CustomCard['fx']): CustomCard =>
  ({
    schema: 'wizwar-card@1',
    id: 'u-v5fxcard02',
    name: 'Zap',
    look: { school: 'Elemental', illustration: 'Fireball' },
    type: 'attack',
    types: ['attack'],
    range: 'los',
    ranges: ['los'],
    duration: 'instant',
    traits: [],
    energyValue: null,
    copies: 1,
    text: '',
    behavior: { kind: 'blocks', cast: { target, steps } },
    ...(fx ? { fx } : {}),
  }) as CustomCard;
const pack = (cards: CustomCard[], interpreter = INTERPRETER): CustomPack => ({ schema: 'wizwar-pack@1', interpreter, name: 'P', description: '', look: 'Elemental', cards });
const keys = (c: CustomCard) => validateCustomCard(c).map((i) => `${i.field}:${i.key}`);

describe('pack interpreter 5: a card look in play', () => {
  it('is interpreter 5 or later', () => expect(INTERPRETER).toBeGreaterThanOrEqual(5));

  it('takes every choice from the lists, a palette tint or a #rrggbb colour', () => {
    expect(keys(fireball({ effect: 'projectile-bolt', color: { tint: 'sky' }, castSound: 'fire-whoosh', impactSound: 'none' }))).toEqual([]);
    expect(keys(fireball({ effect: 'beam', color: { custom: '#12ab9F' } }))).toEqual([]);
    expect(keys(fireball({ color: { school: 'Mentalism' } }))).toEqual([]);
  });

  it('refuses ids that are not choices, and media', () => {
    expect(keys(fireball({ effect: 'laser' as never }))).toContain('fx.effect:fx');
    expect(keys(fireball({ color: { custom: 'red' } }))).toContain('fx.color:fxColor');
    expect(keys(fireball({ color: { custom: 'url(x)' } }))).toContain('fx.color:fxColor');
    expect(keys(fireball({ color: { tint: 'chartreuse' as never } }))).toContain('fx.color:fxColor');
    expect(keys(fireball({ castSound: 'https://x/y.mp3' as never }))).toContain('fx.castSound:fx');
    expect(keys(fireball({ impactSound: 'scream' as never }))).toContain('fx.impactSound:fx');
    expect(keys(fireball({ image: 'x' } as never))).toContain('fx.image:fx');
  });

  it('a projectile needs a target; a marker needs something left on the board; a wash needs a global effect', () => {
    const self = blocks([{ do: 'heal', amount: 2, who: 'caster' }], { kind: 'self' }, { effect: 'beam' });
    expect(keys(self)).toContain('fx.effect:fxNeedsTarget');
    expect(keys(blocks([{ do: 'damage', amount: 2 }], undefined, { marker: 'rune-ward' }))).toContain('fx.marker:fxNothingLeft');
    expect(keys(blocks([{ do: 'createObject', object: 'stone-block' }], { kind: 'square', range: 'los' }, { marker: 'rune-ward' }))).not.toContain('fx.marker:fxNothingLeft');
    expect(keys(blocks([{ do: 'damage', amount: 2 }], undefined, { wash: { tint: 'gold' } }))).toContain('fx.wash:fxNotGlobal');
  });

  it('a pack with fx must say interpreter 5 (older servers refuse it; older clients ignore the field)', () => {
    const c = fireball({ effect: 'burst' });
    expect(validatePack(pack([c], 4)).map((i) => `${i.field}:${i.key}`)).toContain('cards.0.fx:interpreter');
    expect(validatePack(pack([c], 5))).toEqual([]);
    expect(validatePack(pack([fireball()], 4))).toEqual([]);
  });

  it("goes onto the card's definition and doesn't change the rules", () => {
    const c = fireball({ effect: 'burst', color: { tint: 'gold' } });
    installCustomCards([c]);
    expect(CARD_DEFS[c.id].fx).toEqual({ effect: 'burst', color: { tint: 'gold' } });
    const plain = fireball();
    const base = {
      seed: 'fx',
      side: 'A' as const,
      schools: ['Elemental', 'Mentalism', 'Thaumaturgy'],
      players: [
        { id: 's0', name: 'A' },
        { id: 's1', name: 'B' },
      ],
    };
    const a = newGame({ ...base, customCards: { pack: pack([c]), mode: 'addToDeck' } });
    const b = newGame({ ...base, customCards: { pack: pack([plain]), mode: 'addToDeck' } });
    expect(a.deck.map((x) => a.cards[x].defId)).toEqual(b.deck.map((x) => b.cards[x].defId));
  });
});
