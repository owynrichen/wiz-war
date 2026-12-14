// A player-made card's look in play (specs/016-workshop-improvements WS-2): the effect, colour and sounds its author
// chose; a clone plays its base card's; the base cards are unchanged.
import { describe, expect, it } from 'vitest';
import { CAST_SOUNDS, cloneCard, IMPACT_SOUNDS, installCustomCards, newGame, viewFor, type CustomCard, type GameEvent, type Target } from '@wizwar/engine';
import { fxFor } from '../src/Board3D';
import { fx2dFor } from '../src/Fx2D';
import { targetSquare } from '../src/Board';
import { cardMarkers, hue, playsAs } from '../src/cardFx';
import { castSound, effectCues, soundsFor, SOUNDS } from '../src/sfx';
import { SCHOOL_FX, spellCues } from '../src/spellFxData';

let k = 0;
const card = (fx?: CustomCard['fx']): CustomCard => {
  const c = { ...cloneCard('elemental-fireball', `u-fxtest${String(++k).padStart(4, '0')}`, `Ember ${k}`), ...(fx ? { fx } : {}) };
  installCustomCards([c]);
  return c;
};
const view = () =>
  viewFor(
    newGame({
      seed: 1,
      side: 'A',
      players: [
        { id: 'p0', name: 'A' },
        { id: 'p1', name: 'B' },
      ],
    }),
    'p0',
  );
const ev = (defId: string, target: Target = { kind: 'wizard', playerId: 'p1' }): GameEvent => ({ seq: 1, turn: 1, type: 'cast', playerId: 'p0', text: '', data: { defId, target } });

describe('a player-made card in play', () => {
  it('a clone with no choices plays its base card (decision 5)', () => {
    const c = card();
    expect(playsAs(c.id)).toBe('elemental-fireball');
    const v = view();
    expect(fxFor(v, ev(c.id), () => 1).map((f) => f.kind)).toEqual(fxFor(v, ev('elemental-fireball'), () => 1).map((f) => f.kind));
  });

  it('a chosen effect plays as the base card that has it, in the chosen colour', () => {
    const beam = card({ effect: 'beam', color: { tint: 'rose' } });
    expect(playsAs(beam.id)).toMatch(/-mental-force$/);
    const cues = spellCues(view(), ev(beam.id))!;
    expect(cues[0]).toMatchObject({ effect: 'cast', color: '#f48fb1' });
    const burst = card({ effect: 'burst' });
    expect(playsAs(burst.id)).toMatch(/-psychic-storm$/);
  });

  it('a bolt flies as fire, water or lightning by its colour', () => {
    const v = view();
    const sq = (t: Target) => targetSquare(v, t);
    expect(fx2dFor(v, ev(card({ effect: 'projectile-bolt', color: { tint: 'flame' } }).id), sq)?.[0]).toBe('fireball');
    expect(fx2dFor(v, ev(card({ effect: 'projectile-bolt', color: { tint: 'sky' } }).id), sq)?.[0]).toBe('waterbolt');
    expect(fx2dFor(v, ev(card({ effect: 'projectile-bolt', color: { custom: '#fff176' } }).id), sq)?.[0]).toBe('lightning-bolt');
    expect(hue('#808080')).toBe(-1);
  });

  it("'none' plays only the cast circle; 'mark' the circle and the mark", () => {
    expect(spellCues(view(), ev(card({ effect: 'none' }).id))!.map((c) => c.effect)).toEqual(['cast']);
    expect(spellCues(view(), ev(card({ effect: 'mark', color: { custom: '#123456' } }).id))).toMatchObject([
      { effect: 'cast', color: '#123456' },
      { effect: 'mark', color: '#123456' },
    ]);
  });

  it('the school colour is the default', () => {
    expect(spellCues(view(), ev(card({ effect: 'mark' }).id))![0].color).toBe(SCHOOL_FX.Elemental);
  });

  it('sounds: the chosen cast sound, and the impact sound (or silence) where it lands', () => {
    const c = card({ effect: 'shield', castSound: 'portal', impactSound: 'bonk' });
    expect(castSound(c.id)).toBe('portal');
    expect(soundsFor(view(), ev(c.id), 'p0').map((x) => x.id)).toContain('portal');
    expect(effectCues(view(), ev(c.id)).map((x) => x.id)).toEqual(['bonk']);
    const quiet = card({ effect: 'shield', impactSound: 'none' });
    expect(effectCues(view(), ev(quiet.id))).toEqual([]);
    expect(castSound(card().id)).toBe(castSound('elemental-fireball'));
  });

  it('every sound an author can pick is in the library', () => {
    const ids = new Set(SOUNDS.map((x) => x.id));
    for (const s of [...CAST_SOUNDS, ...IMPACT_SOUNDS.filter((x) => x !== 'none')]) expect(ids.has(s), s).toBe(true);
  });

  it('base cards are unchanged', () => {
    expect(playsAs('elemental-fireball')).toBe('elemental-fireball');
    expect(castSound('elemental-fireball')).toBe('cast-elemental');
  });
});

describe('board markers (WS-4)', () => {
  const blocksCard = (fx: CustomCard['fx'], step: Record<string, unknown>, target: Record<string, unknown>, extra: Partial<CustomCard> = {}): CustomCard => {
    const c = {
      ...cloneCard('elemental-fireball', `u-fxmark${String(++k).padStart(4, '0')}`, `Mark ${k}`),
      clonedFrom: undefined,
      type: 'neutral',
      types: ['neutral'],
      duration: 'permanent',
      traits: [],
      behavior: { kind: 'blocks', cast: { target, steps: [step] } },
      fx,
      ...extra,
    } as unknown as CustomCard;
    installCustomCards([c]);
    return c;
  };
  it("marks each object a card left, in the card's colour; nothing without a choice", () => {
    const c = blocksCard({ marker: 'rune-ward', color: { tint: 'gold' } }, { do: 'createObject', object: 'stone-block' }, { kind: 'square', range: 'los' });
    const pos = { x: 3, y: 4 };
    const view = { effects: [{ id: 'e1', defId: c.id, target: { kind: 'square', pos }, data: {} }], objects: [{ id: 'o1', kind: 'stone-block', pos, effectId: 'e1' }] } as never;
    expect(cardMarkers(view, () => undefined)).toEqual([{ key: 'e1-o1', pos, cell: 8, color: '#ffd54f', defId: c.id }]);
    const plain = { effects: [{ id: 'e2', defId: 'elemental-stone-block', target: { kind: 'square', pos }, data: {} }], objects: [{ id: 'o2', kind: 'stone-block', pos, effectId: 'e2' }] } as never;
    expect(cardMarkers(plain, () => undefined)).toEqual([]);
  });
  it("a global effect's marker and wash cover the board", () => {
    const c = blocksCard(
      { marker: 'rune-gravity', wash: { custom: '#123456' } },
      { do: 'global', rules: [{ rule: 'losMax', squares: 2 }] },
      { kind: 'board' },
      { duration: 'temporary', traits: ['Global'], range: 'anywhere', ranges: ['anywhere'] },
    );
    const view = { effects: [{ id: 'g', defId: c.id, target: { kind: 'none' }, data: { global: { rules: [] } } }], objects: [] } as never;
    expect(cardMarkers(view, () => '#ff8a3d')).toEqual([{ key: 'g', cell: 14, color: '#ff8a3d', wash: '#123456', defId: c.id }]);
  });
  it('marks what the expansion blocks leave: a mist, a curtain, a creature, a status, a closed seam (wiz-war-bf9s)', () => {
    const c = blocksCard({ marker: 'rune-mark', color: { tint: 'gold' } }, { do: 'createMist' }, { kind: 'square', range: 'los' });
    const a = { x: 1, y: 1 };
    const b = { x: 2, y: 1 };
    const view = {
      effects: [
        { id: 'm', defId: c.id, target: { kind: 'square', pos: a }, data: { mist: 'prismatic-mist', squares: [a, b] } },
        { id: 'w', defId: c.id, target: { kind: 'edge', key: 'v:5,6' }, data: {} },
        { id: 'k', defId: c.id, target: { kind: 'creature', creatureId: 'c1' }, data: {} },
        { id: 's', defId: c.id, target: { kind: 'wizard', playerId: 'p0' }, data: { reduce: 2 } },
        { id: 'z', defId: c.id, target: { kind: 'none' }, data: { seam: 'we' } },
      ],
      objects: [],
      creatures: [{ id: 'c1', pos: { x: 7, y: 7 } }],
      players: [{ id: 'p0', pos: { x: 3, y: 3 } }],
    } as never;
    const out = cardMarkers(view, () => undefined).map((x) => [x.key, x.pos ?? null]);
    expect(out).toEqual([
      ['m-m0', a],
      ['m-m1', b],
      ['w', { x: 5, y: 6 }],
      ['k', { x: 7, y: 7 }],
      ['s', { x: 3, y: 3 }],
      ['z', null],
    ]);
  });
});

describe('another player and a replay (WS-5)', () => {
  it("a match's or replay's pack brings the author's look with it", async () => {
    const { installPackCards } = await import('../src/packs/matchCards');
    const c = { ...cloneCard('elemental-fireball', 'u-fxreplay01', 'Ember'), fx: { effect: 'burst' as const, color: { tint: 'teal' as const } } };
    installPackCards({ pack: { schema: 'wizwar-pack@1', interpreter: 5, name: 'P', description: '', look: 'Elemental', cards: [c] }, mode: 'addToDeck' });
    expect(playsAs(c.id)).toMatch(/-psychic-storm$/);
    expect(spellCues(view(), ev(c.id))![0].color).toBe('#4dd0b0');
  });
});
