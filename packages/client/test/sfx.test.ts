import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALL_CARDS, newGame, viewFor, type GameEvent } from '@wizwar/engine';
import sounds from '../../../data/audio/sounds.json';
import { castSound, EFFECT_SOUND, effectSounds, LASTING_LOOP, SOUNDS, soundsFor, stepsBetween, variantsOf } from '../src/sfx';
import { EFFECTS } from '../src/libraryData';

const root = new URL('../../../', import.meta.url).pathname;
const sprites = new Set(Object.values(sounds.sheets as Record<string, { offsets: string }>).flatMap((s) => Object.keys(JSON.parse(readFileSync(root + s.offsets, 'utf8')).sprites)));

describe('sound effects (wiz-war-nzy.2)', () => {
  it('every sound and variation the game plays is on a sheet', () => {
    for (const s of SOUNDS) for (const id of variantsOf(s.id)) expect(sprites.has(id), id).toBe(true);
    for (const e of EFFECTS)
      for (const b of effectSounds(e.id))
        expect(
          SOUNDS.some((s) => s.id === b),
          `${e.id}: ${b}`,
        ).toBe(true);
  });

  it('casts swell in their school', () => {
    for (const c of ALL_CARDS) expect(sprites.has(castSound(c.id)), c.id).toBe(true);
    expect(castSound(ALL_CARDS.find((c) => c.school === 'Elemental')!.id)).toBe('cast-elemental');
  });

  it('maps log events to positioned sounds', () => {
    const s = newGame({ seed: 3, side: 'A', players: [0, 1].map((i) => ({ id: `p${i}`, name: `P${i}` })) });
    const view = viewFor(s, 'p0');
    const p0 = view.players[0];
    const ev = (type: string, playerId: string, data?: Record<string, unknown>): GameEvent => ({ seq: 1, turn: 1, type, text: '', playerId, data });
    expect(soundsFor(view, ev('damage', 'p0', { amount: 2 }), 'p0')).toEqual([{ id: 'hit', at: [p0.pos.x + 0.5, 0.45, p0.pos.y + 0.5] }]);
    expect(soundsFor(view, ev('damage', 'p0'), 'p0')).toEqual([]);
    expect(soundsFor(view, ev('win', 'p1'), 'p0').map((c) => c.id)).toEqual(['lose']);
    expect(soundsFor(view, ev('win', 'p0'), 'p0').map((c) => c.id)).toEqual(['win']);
    expect(soundsFor(view, ev('turn', 'p1'), 'p0')).toEqual([]);
    expect(soundsFor(view, ev('door', 'p0', { action: 'pass' }), 'p0').map((c) => c.id)).toEqual(['door-open', 'door-close']);
    // every die the engine rolls tumbles once; the rules' roll line is silent (wiz-war-v0yq)
    expect(soundsFor(view, ev('die', 'p0', { value: 3, purpose: 'summon' }), 'p0').map((c) => c.id)).toEqual(['die-tumble']);
    expect(soundsFor(view, ev('roll', 'p0', { value: 3 }), 'p0')).toEqual([]);
    // an Astrolabe reroll tumbles, then chimes (wiz-war-ca86)
    expect(soundsFor(view, ev('die', 'p0', { value: 3, purpose: 'summon', rerolled: 1 }), 'p0').map((c) => c.id)).toEqual(['die-tumble', 'astrolabe-reroll']);
    expect(stepsBetween({ x: 0, y: 0 }, { x: 2, y: 1 })).toBe(3);
    expect(stepsBetween({ x: 0, y: 0 }, { x: 9, y: 0 })).toBe(0);
  });

  it('batch 2: every spell effect, lasting loop and new event has a sound on a sheet (wiz-war-nzy.6)', () => {
    for (const id of [...Object.values(EFFECT_SOUND), ...Object.values(LASTING_LOOP)])
      expect(
        variantsOf(id).every((v) => sprites.has(v)),
        id,
      ).toBe(true);
    for (const e of EFFECTS) if (!['damage', 'death', 'heal', 'stun', 'cast'].includes(e.id)) expect(effectSounds(e.id).length, e.id).toBeGreaterThan(0);
    const s = newGame({ seed: 3, side: 'A', players: [0, 1].map((i) => ({ id: `p${i}`, name: `P${i}` })) });
    const p0 = s.players[0];
    p0.pos = { ...s.board.homes.p0 };
    const view = viewFor(s, 'p0');
    const e = (type: string, msg?: string, data?: Record<string, unknown>): GameEvent => ({
      seq: 1,
      turn: 1,
      type,
      playerId: 'p0',
      text: '',
      ...(msg ? { msg: { key: msg } } : {}),
      ...(data ? { data } : {}),
    });
    const ids = (ev: GameEvent) => soundsFor(view, ev, 'p0').map((c) => c.id);
    expect(ids(e('pickup', 'log.pickUpTreasure'))).toEqual(['treasure-pickup']);
    expect(ids(e('drop', 'log.dropTreasure'))).toEqual(['treasure-score']);
    expect(ids(e('trap', undefined, { real: true }))).toEqual(['trap-snap']);
    expect(ids(e('punch'))).toEqual(['punch']);
    expect(ids(e('move', undefined, { teleport: true, from: { x: 1, y: 1 }, to: { x: 3, y: 3 } }))).toEqual(['teleport', 'teleport']);
    expect(ids(e('create', 'neutral.doorAppears'))).toEqual([]);
  });
});

describe('Mythology creature and relic sounds (wiz-war-pjh.1.21)', () => {
  it('plays a creature kind its own summon, attack, hit and death', async () => {
    const { soundsFor } = await import('../src/sfx');
    const view = { players: [], creatures: [{ id: 'c1', kind: 'genie', pos: { x: 1, y: 2 } }] } as never;
    const ev = (type: string, data: object) => ({ seq: 1, turn: 1, type, text: '', data }) as never;
    expect(soundsFor(view, ev('summon', { creatureId: 'c1', kind: 'minotaur', pos: { x: 0, y: 0 } }), null)[0].id).toBe('minotaur-summon');
    expect(soundsFor(view, ev('creatureAttack', { creatureId: 'c1' }), null)[0].id).toBe('genie-attack');
    expect(soundsFor(view, ev('creatureDamage', { creatureId: 'c1' }), null)[0].id).toBe('genie-hit');
    expect(soundsFor(view, ev('creatureDeath', { creatureId: 'c9', kind: 'boggart' }), null)[0].id).toBe('boggart-death');
    expect(soundsFor(view, ev('summon', { creatureId: 'c2', kind: 'unknown-beast' }), null)).toEqual([]);
  });
});

describe('Classic Grimoire and relic sounds (wiz-war-420k.11)', () => {
  const view = { players: [{ id: 'p0', pos: { x: 1, y: 1 } }], creatures: [] } as never;
  const ev = (type: string, data: object, msg?: object) => ({ seq: 1, turn: 1, type, text: '', playerId: 'p0', data, ...(msg ? { msg } : {}) }) as never;
  it('casts with the Grimoire swell and each card adds its own sound', () => {
    expect(castSound('grimoire-drag')).toBe('cast-grimoire');
    expect(soundsFor(view, ev('cast', { defId: 'grimoire-shrink' }), 'p0').map((c) => c.id)).toContain('shrink-zip');
    expect(soundsFor(view, ev('use', { defId: 'grimoire-dagger' }), 'p0').map((c) => c.id)).toContain('dagger-throw');
  });
  it('plays the relic sounds by their card ids', () => {
    expect(soundsFor(view, ev('use', { defId: 'mythology-thors-hammer' }), 'p0').map((c) => c.id)).toContain('hammer-throw');
    expect(soundsFor(view, ev('pickup', {}, { key: 'log.pickUp', params: { card: { key: 'card', params: { id: 'mythology-eye-of-horus' } } } }), 'p0')[0].id).toBe('relic-pickup');
  });
});

describe('Totem and Draconic sounds (wiz-war-pjh.1.23, pjh.1.24)', () => {
  const view = { players: [{ id: 'p0', pos: { x: 1, y: 1 } }], creatures: [{ id: 'd1', kind: 'drake', pos: { x: 2, y: 2 } }] } as never;
  const ev = (type: string, data: object) => ({ seq: 1, turn: 1, type, text: '', playerId: 'p0', data }) as never;
  it('casts with each school swell, adds the card cue, and voices the Totem Spirit and the Drake', () => {
    expect(castSound('totem-feral-strike')).toBe('cast-totem');
    expect(castSound('draconic-tail-slap')).toBe('cast-draconic');
    expect(soundsFor(view, ev('cast', { defId: 'totem-spirit-of-the-owl' }), 'p0').map((c) => c.id)).toContain('spirit-appear');
    expect(soundsFor(view, ev('cast', { defId: 'draconic-tail-slap' }), 'p0').map((c) => c.id)).toContain('tail-slap');
    expect(soundsFor(view, ev('creatureAttack', { creatureId: 'd1' }), 'p0')[0].id).toBe('drake-attack');
    expect(soundsFor(view, ev('summon', { creatureId: 't1', kind: 'totem-spirit' }), 'p0')[0].id).toBe('totem-spirit-summon');
  });
});
