// A player-made card's look in play (specs/016-workshop-improvements WS-2): the effect, colour and sounds its author
// chose; a clone plays its base card's; the base cards are unchanged.
import { describe, expect, it } from 'vitest';
import { CAST_SOUNDS, cloneCard, IMPACT_SOUNDS, installCustomCards, newGame, viewFor, type CustomCard, type GameEvent, type Target } from '@wizwar/engine';
import { fxFor } from '../src/Board3D';
import { fx2dFor } from '../src/Fx2D';
import { targetSquare } from '../src/Board';
import { hue, playsAs } from '../src/cardFx';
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
