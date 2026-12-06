import { describe, expect, it } from 'vitest';
import { newGame, viewFor } from '@wizwar/engine';
import { treasureModel } from '../src/pieceModels';
import { treasureStyle } from '../src/treasureKit';

// wiz-war-8ew.5.2: each player's treasure shows their chosen chest style, fixed in the match config
describe('treasure chest styles in the match', () => {
  const look = { body: 'female', hat: 'mushroom', robe: 'cloak', prop: 'lantern' };
  const players = [
    { id: 'p0', name: 'A', look: { ...look, chest: 'hoard' } },
    { id: 'p1', name: 'B', look },
    { id: 'p2', name: 'C' },
  ];

  it("draws each player's treasure, on the floor and carried, in their style", () => {
    const view = viewFor(newGame({ seed: 3, side: 'A', players }), 'p0');
    expect(treasureModel(view, 'p0').parts).toEqual(['chest-hoard']);
    expect(treasureModel(view, 'p0', true).parts).toEqual(['sack']);
  });

  it('gives old matches and replays without a style the stable default for the owner', () => {
    const view = viewFor(newGame({ seed: 3, side: 'A', players }), 'p0');
    expect(treasureModel(view, 'p1').parts).toEqual([`chest-${treasureStyle('p1')}`]);
    expect(treasureModel(view, 'p2').parts).toEqual([`chest-${treasureStyle('p2')}`]);
  });

  it('replays the same styles from the same config', () => {
    const a = viewFor(newGame({ seed: 3, side: 'A', players }), 'p1');
    const b = viewFor(newGame({ seed: 3, side: 'A', players }), 'p1');
    expect(a.players.map((p) => treasureModel(a, p.id).parts)).toEqual(b.players.map((p) => treasureModel(b, p.id).parts));
  });

  it('ignores a style the kit does not have', () => {
    expect(treasureStyle('p1', { chest: 'barrel' })).toBe(treasureStyle('p1'));
  });
});
