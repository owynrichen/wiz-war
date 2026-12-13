// Rotate Sector carries the expansions' pieces on the sector with it (wiz-war-g57v): creatures (mid-activation too),
// hexes, Prismatic Mist, a Totem spirit, a Boneyard and a Skull Servant.
import { describe, expect, it } from 'vitest';
import '../src/expansions/index.js';
import { SECTOR_SIZE } from '../src/board.js';
import { rotateSector } from '../src/cards/neutral.js';
import { listActions } from '../src/legal.js';
import type { GameState, Pos } from '../src/types.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

const turnPos = (p: Pos, o: Pos, rot: number): Pos => {
  let x = p.x - o.x;
  let y = p.y - o.y;
  for (let i = 0; i < rot; i++) [x, y] = [SECTOR_SIZE - 1 - y, x];
  return { x: o.x + x, y: o.y + y };
};

function game(): GameState {
  const s = setup();
  s.config.expansions = ['malefic-curses', 'bestial-forces'];
  clearWalls(s);
  place(s, 'p1', { x: 12, y: 12 });
  return s;
}
const cast = (s: GameState, defId: string, pos: Pos, dice: number[] = []) => {
  const c = give(s, 'p0', defId);
  s.dice = dice;
  s.turn.movement = 3;
  act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'square', pos } });
  pass(s);
};

/** p0's sector, with one of each piece on it */
function stocked() {
  const s = game();
  cast(s, 'hexcraft-hex-of-pain', { x: 0, y: 1 });
  cast(s, 'chaos-prismatic-mist', { x: 4, y: 0 });
  cast(s, 'necromancy-boneyard', { x: 3, y: 2 });
  cast(s, 'necromancy-skull-servant', { x: 2, y: 4 });
  cast(s, 'totem-summon-totem-spirit', { x: 1, y: 2 }, [3]);
  return s;
}

const snapshot = (s: GameState) => ({
  creatures: (s.creatures ?? []).map((c) => ({ id: c.id, pos: { ...c.pos }, controller: c.controller, life: c.life })),
  hexes: s.effects.filter((e) => e.data?.hex).map((e) => ({ id: e.id, pos: { ...(e.target as { pos: Pos }).pos }, casterId: e.casterId })),
  mists: s.effects.filter((e) => e.data?.mist).map((e) => ({ id: e.id, squares: (e.data.squares as Pos[]).map((q) => ({ ...q })) })),
  objects: s.objects.map((o) => ({ id: o.id, kind: o.kind, pos: { ...o.pos }, ownerId: o.ownerId })),
});

describe('Rotate Sector with expansion pieces (wiz-war-g57v)', () => {
  it('starts with every piece in the sector', () => {
    const s = stocked();
    const snap = snapshot(s);
    expect(snap.creatures).toHaveLength(1);
    expect(snap.hexes).toHaveLength(1);
    expect(snap.mists).toHaveLength(1);
    expect(snap.objects.map((o) => o.kind).sort()).toEqual(['boneyard', 'skull-servant']);
  });

  for (const rot of [1, 2, 3]) {
    it(`moves creatures, hexes, mist and objects by ${rot * 90} degrees, keeping ownership`, () => {
      const s = stocked();
      const o = s.board.sectors[0].origin;
      const before = snapshot(s);
      rotateSector(s, 0, rot);
      const after = snapshot(s);
      const t = (p: Pos) => turnPos(p, o, rot);
      expect(after.creatures).toEqual(before.creatures.map((c) => ({ ...c, pos: t(c.pos) })));
      expect(after.hexes).toEqual(before.hexes.map((h) => ({ ...h, pos: t(h.pos) })));
      expect(after.mists).toEqual(before.mists.map((m) => ({ ...m, squares: m.squares.map(t) })));
      expect(after.objects).toEqual(before.objects.map((b) => ({ ...b, pos: t(b.pos) })));
    });
  }

  it('the moved hex triggers on its new square, not the old one', () => {
    const s = stocked();
    const hex = s.effects.find((e) => e.data?.hex)!;
    const old = { ...(hex.target as { pos: Pos }).pos };
    rotateSector(s, 0, 1);
    const now = (hex.target as { pos: Pos }).pos;
    s.dice = [2];
    let life = P(s, 'p0').life;
    place(s, 'p0', { x: now.x - 1, y: now.y });
    s.turn.movement = 3;
    act(s, 'p0', { type: 'move', dir: 'E' });
    expect(P(s, 'p0').life).toBeLessThan(life);
    // the old square holds no hex now
    expect(s.effects.some((e) => e.data?.hex && e.target.kind === 'square' && e.target.pos.x === old.x && e.target.pos.y === old.y)).toBe(false);
    life = P(s, 'p0').life;
    expect(life).toBeGreaterThan(0);
  });

  it('a creature mid-activation keeps acting from its new square', () => {
    const s = stocked();
    const k = s.creatures![0];
    act(s, 'p0', { type: 'activateCreature', creatureId: k.id });
    rotateSector(s, 0, 2);
    expect(s.turn.activation?.creatureId).toBe(k.id);
    const moves = listActions(s, 'p0').filter((a) => a.action.type === 'creatureMove');
    expect(moves.length).toBeGreaterThan(0);
    const a = moves[0].action as { dir?: 'N' | 'E' | 'S' | 'W'; to?: Pos };
    const from = { ...k.pos };
    act(s, 'p0', a as never);
    pass(s);
    expect(Math.abs(k.pos.x - from.x) + Math.abs(k.pos.y - from.y)).toBeGreaterThan(0);
  });

  it('pieces on other sectors stay put', () => {
    const s = stocked();
    const before = snapshot(s);
    rotateSector(s, 1, 1);
    expect(snapshot(s)).toEqual(before);
  });
});
