import { describe, expect, it } from 'vitest';
import { wallModelId, wallSideGlows } from '../src/Walls3D';

const RED = '#ff3d2e';
const BLUE = '#3d8bff';
// blue covers z 0..5, red covers z -5..0, both x -2..3
const board = {
  sectors: [
    { sectorId: 'blue-A', origin: { x: -2, y: 0 } },
    { sectorId: 'red-A', origin: { x: -2, y: -5 } },
  ],
} as never;

describe('printed wall glow sides', () => {
  it('lights each face of a seam wall with the sector it faces', () => {
    expect(wallSideGlows(board, { center: [0.5, 0, 0], horizontal: true })).toEqual([BLUE, RED]);
  });
  it('turns with vertical walls: the front faces +x', () => {
    const lr = {
      sectors: [
        { sectorId: 'red-A', origin: { x: -5, y: -2 } },
        { sectorId: 'blue-A', origin: { x: 0, y: -2 } },
      ],
    } as never;
    expect(wallSideGlows(lr, { center: [0, 0, 0.5], horizontal: false })).toEqual([BLUE, RED]);
  });
  it('uses the inner sector on both faces of an outer wall', () => {
    expect(wallSideGlows(board, { center: [0.5, 0, 5], horizontal: true })).toEqual([BLUE, BLUE]);
  });
});

describe('printed wall damage model', () => {
  it('is whole without cracks, cracked below half, broken from half', () => {
    expect([0, 1, 2, 3, 4].map((c) => wallModelId(c, 5))).toEqual(['wall', 'wall-cracked', 'wall-cracked', 'wall-broken', 'wall-broken']);
  });
  it('stays cracked when the wall cannot be destroyed', () => {
    expect(wallModelId(3, null)).toBe('wall-cracked');
  });
});
