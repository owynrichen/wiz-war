import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALL_CARDS, newGame, viewFor, type GameEvent } from '@wizwar/engine';
import sounds from '../../../data/audio/sounds.json';
import { castSound, effectSounds, SOUNDS, soundsFor, stepsBetween, variantsOf } from '../src/sfx';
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
    expect(stepsBetween({ x: 0, y: 0 }, { x: 2, y: 1 })).toBe(3);
    expect(stepsBetween({ x: 0, y: 0 }, { x: 9, y: 0 })).toBe(0);
  });
});
