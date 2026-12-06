import { describe, expect, it } from 'vitest';
import { newGame, viewFor, type GameEvent } from '@wizwar/engine';
import { rotateSector } from '../../engine/src/cards/neutral';
import { advanceSpin, currentSpin, endSpin, noteSpins, spinCentre, spinFor, spinning } from '../src/sectorSpin';
import { spinPose } from '../src/SectorSpin3D';

const game = () =>
  newGame({
    seed: 1,
    side: 'A',
    players: [
      { id: 'p0', name: 'A' },
      { id: 'p1', name: 'B' },
    ],
  });
const rotateEv = (seq: number, sector: number, rot: number): GameEvent => ({ seq, turn: 1, type: 'rotate', playerId: 'p0', text: '', data: { sector, rot } });

/** Where the 3D spin draws a point of the new layout at progress t (three.js yaw about +Y, about the centre). */
function drawn(p: [number, number], c: [number, number], yaw: number): [number, number] {
  const [x, z] = [p[0] - c[0], p[1] - c[1]];
  return [x * Math.cos(yaw) + z * Math.sin(yaw) + c[0], -x * Math.sin(yaw) + z * Math.cos(yaw) + c[1]];
}

describe('Rotate Sector board animation (wiz-war-txh.10)', () => {
  it('reads the turn from the engine event, three quarter turns as one back', () => {
    const v = viewFor(game(), 'p0');
    expect(spinFor(v, rotateEv(5, 1, 1), false)).toMatchObject({ sector: 1, quarters: 1, fade: false, t: 0 });
    expect(spinFor(v, rotateEv(5, 1, 2), false)?.quarters).toBe(2);
    expect(spinFor(v, rotateEv(5, 1, 3), true)).toMatchObject({ quarters: -1, fade: true });
    expect(spinFor(v, { ...rotateEv(5, 1, 1), data: undefined })).toBeNull();
  });

  it('starts from the old layout and ends on the new one, lifted only in between', () => {
    for (const rot of [1, 2, 3]) {
      const s = game();
      const before = { ...s.players[0].pos };
      const index = s.board.sectors.findIndex((sec) => before.x >= sec.origin.x && before.x < sec.origin.x + 5 && before.y >= sec.origin.y && before.y < sec.origin.y + 5);
      rotateSector(s, index, rot);
      const after = s.players[0].pos;
      const spin = spinFor(viewFor(s, 'p0'), rotateEv(9, index, rot), false)!;
      const c = spinCentre(spin);
      const start = spinPose(0, spin.quarters);
      const [x0, z0] = drawn([after.x + 0.5, after.y + 0.5], c, start.yaw);
      expect(x0).toBeCloseTo(before.x + 0.5);
      expect(z0).toBeCloseTo(before.y + 0.5);
      expect(start.lift).toBe(0);
      const end = spinPose(1, spin.quarters);
      expect(end.yaw).toBeCloseTo(0);
      expect(end.lift).toBeCloseTo(0);
      expect(spinPose(0.5, spin.quarters).lift).toBeGreaterThan(0);
    }
  });

  it('starts once per new event, blocks clicks while it plays, and ends on time', () => {
    const v = viewFor(game(), 'p0');
    const seen = { current: -1 };
    const view = { ...v, log: [rotateEv(3, 0, 2)] };
    noteSpins(view, seen);
    expect(currentSpin()).toMatchObject({ seq: 3, quarters: 2 });
    expect(spinning()).toBe(true);
    noteSpins(view, seen);
    advanceSpin(0.5);
    expect(currentSpin()!.t).toBeGreaterThan(0);
    advanceSpin(10);
    expect(spinning()).toBe(false);
    endSpin();
  });
});
