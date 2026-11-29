import { describe, expect, it } from 'vitest';
import { CARD_DEFS, newGame, viewFor, type GameEvent } from '@wizwar/engine';
import { ANGLE_DIR, cinematicPose, clampTarget, fitPose, panBounds, playerDir, playerPoints, project, tablePoints, TOP_DIR, type FramePlayer } from '../src/cameraFraming';
import { isKeyEvent, keyMoment } from '../src/keyMoments';
import { playAreaSlots } from '../src/Board3D';

const s = newGame({ seed: 1, side: 'A', players: [{ id: 'p0', name: 'A' }, { id: 'p1', name: 'B' }, { id: 'p2', name: 'C' }, { id: 'p3', name: 'D' }] });
const view = viewFor(s, 'p0');
const board = view.board;
const players: FramePlayer[] = view.players.map((p) => ({ id: p.id, home: board.homes[p.id] ?? null, pos: p.pos ?? null, cards: 5 }));
const inside = (q: { x: number; y: number }) => Math.abs(q.x) <= 1 && Math.abs(q.y) <= 1;

describe('camera framing', () => {
  // phone portrait and landscape, tablet, desktop
  for (const aspect of [390 / 700, 844 / 330, 1024 / 700, 1600 / 850])
    for (const [name, dir] of [['top', TOP_DIR], ['angle', ANGLE_DIR]] as const)
      it(`${name} at aspect ${aspect.toFixed(2)} shows the board, every play area card and the piles`, () => {
        const pose = fitPose(tablePoints(board, players), dir, 45, aspect);
        for (const p of tablePoints(board, players)) expect(inside(project(p, pose, 45, aspect))).toBe(true);
        for (const p of players)
          for (const slot of playAreaSlots(board, p.home!, 6)) expect(inside(project(slot.pos, pose, 45, aspect))).toBe(true);
        expect(pose.target[1]).toBeCloseTo(0);
      });

  it('fills the view rather than leaving the board tiny', () => {
    const pose = fitPose(tablePoints(board, players), TOP_DIR, 45, 1.5);
    const xs = tablePoints(board, players).map((p) => project(p, pose, 45, 1.5));
    const span = Math.max(Math.max(...xs.map((q) => q.y)) - Math.min(...xs.map((q) => q.y)), Math.max(...xs.map((q) => q.x)) - Math.min(...xs.map((q) => q.x)));
    expect(span).toBeGreaterThan(1.7);
  });

  it("a player's view frames their wizard and their play area, from their side", () => {
    for (const p of players) {
      const pose = fitPose(playerPoints(board, p), playerDir(board, p.home), 45, 1.4);
      expect(inside(project([p.pos!.x + 0.5, 0, p.pos!.y + 0.5], pose, 45, 1.4))).toBe(true);
      for (const slot of playAreaSlots(board, p.home!, 4)) expect(inside(project(slot.pos, pose, 45, 1.4))).toBe(true);
      // closer than the whole-table view
      const table = fitPose(tablePoints(board, players), ANGLE_DIR, 45, 1.4);
      const d = (q: typeof pose) => Math.hypot(q.pos[0] - q.target[0], q.pos[1] - q.target[1], q.pos[2] - q.target[2]);
      expect(d(pose)).toBeLessThan(d(table));
    }
  });

  it('leaves the bottom clear for the hand of cards', () => {
    const pose = fitPose(tablePoints(board, players), ANGLE_DIR, 45, 1.4, 0.06, 0.3);
    for (const p of tablePoints(board, players)) {
      const q = project(p, pose, 45, 1.4);
      expect(inside(q)).toBe(true);
      expect(q.y).toBeGreaterThan(-1 + 2 * 0.3 - 1e-6);
    }
  });

  it('pan bounds keep the target on the table', () => {
    const b = panBounds(board, 4);
    expect(clampTarget([-50, 0, 99], b)).toEqual([-4, 0, board.height + 4]);
    expect(clampTarget([3, 0, 4], b)).toEqual([3, 0, 4]);
  });

  it('a cinematic pose shows both ends of the line', () => {
    const pose = cinematicPose([2, 0, 2], [8, 0, 5], 45, 1.5);
    expect(inside(project([2, 0.5, 2], pose, 45, 1.5))).toBe(true);
    expect(inside(project([8, 0.5, 5], pose, 45, 1.5))).toBe(true);
    expect(pose.pos[1]).toBeGreaterThan(1);
  });
});

describe('key moments', () => {
  const ev = (e: Partial<GameEvent>): GameEvent => ({ seq: 1, turn: 1, type: 'move', text: '', ...e });
  const attack = Object.values(CARD_DEFS).find((d) => d.type === 'attack')!;
  const neutral = Object.values(CARD_DEFS).find((d) => d.type === 'neutral')!;

  it('picks damage, deaths, counters, punches and attack spells', () => {
    expect(isKeyEvent(ev({ type: 'damage' }))).toBe(true);
    expect(isKeyEvent(ev({ type: 'death' }))).toBe(true);
    expect(isKeyEvent(ev({ type: 'counter' }))).toBe(true);
    expect(isKeyEvent(ev({ type: 'cast', data: { defId: attack.id } }))).toBe(true);
    expect(isKeyEvent(ev({ type: 'cast', data: { defId: neutral.id } }))).toBe(false);
    expect(isKeyEvent(ev({ type: 'move' }))).toBe(false);
    expect(keyMoment(view, [ev({ type: 'move' })])).toBeNull();
  });

  it('names the caster and the target, and marks damage as big', () => {
    const m = keyMoment(view, [
      ev({ seq: 4, type: 'cast', playerId: 'p0', data: { defId: attack.id, target: { kind: 'wizard', playerId: 'p1' } } }),
      ev({ seq: 5, type: 'damage', playerId: 'p1' }),
    ])!;
    expect(m.casterId).toBe('p0');
    expect(m.targetId).toBe('p1');
    expect(m.big).toBe(true);
    expect(m.seq).toBe(5);
    expect(m.events).toHaveLength(2);
  });
});
