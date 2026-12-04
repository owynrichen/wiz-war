import { listActions, newGame, viewFor, type GameState } from '@wizwar/engine';
import { describe, expect, it } from 'vitest';
import { cuesFor, dirChoiceOf, nextCue, screenToDir, yawFromForward } from '../src/dirCues';

// wiz-war-3e3.15: arrow keys pick the way they point on screen, and choices by direction become board cues

describe('screen-relative directions', () => {
  it('top of the screen is the board top when unturned (the 2D board)', () => {
    expect(['up', 'right', 'down', 'left'].map((k) => screenToDir(k as 'up', 0))).toEqual(['N', 'E', 'S', 'W']);
  });

  it('follows the camera yaw, to the nearest quarter turn', () => {
    const lookEast = yawFromForward(1, 0);
    expect(screenToDir('up', lookEast)).toBe('E');
    expect(screenToDir('right', lookEast)).toBe('S');
    const lookSouth = yawFromForward(0, 1);
    expect(screenToDir('up', lookSouth)).toBe('S');
    expect(screenToDir('left', lookSouth)).toBe('E');
    const lookWest = yawFromForward(-1, 0);
    expect(screenToDir('up', lookWest)).toBe('W');
    expect(screenToDir('down', lookWest)).toBe('E');
    // a little off a quarter still snaps to it, either side of zero
    expect(screenToDir('up', yawFromForward(0.3, -1))).toBe('N');
    expect(screenToDir('up', yawFromForward(-0.3, -1))).toBe('N');
    expect(screenToDir('right', -Math.PI / 2)).toBe('N');
  });
});

function scene() {
  const s: GameState = newGame({
    seed: 'cues',
    side: 'A',
    players: [
      { id: 'p0', name: 'A' },
      { id: 'p1', name: 'B' },
    ],
  });
  s.turn.active = 0;
  s.turnsTaken.p0 = 2;
  for (const e of Object.values(s.board.edges)) if (!e.outer) e.kind = 'open';
  s.players[0].pos = { x: 2, y: 2 };
  s.players[1].pos = { x: 8, y: 8 };
  s.players[0].hand = [];
  const give = (defId: string) => {
    const id = `x${Object.keys(s.cards).length}`;
    s.cards[id] = { id, defId };
    s.players[0].hand.push(id);
    return id;
  };
  return { s, give };
}

describe('board cues', () => {
  it('draws a selected Lightning Bolt’s lines from the caster, one per way', () => {
    const { s, give } = scene();
    const lb = give('elemental-lightning-bolt');
    const acts = listActions(s, 'p0').filter((a) => a.cardId === lb);
    const cues = cuesFor(viewFor(s, 'p0'), 'p0', acts);
    expect(cues.map((c) => c.dir).sort()).toEqual(['E', 'N', 'S', 'W']);
    for (const c of cues) expect(c.from).toEqual({ x: 2, y: 2 });
    expect(cues.find((c) => c.dir === 'E')!.path[0]).toEqual({ x: 3, y: 2 });
    // moves are never cues (their squares are lit already)
    expect(
      cuesFor(
        viewFor(s, 'p0'),
        'p0',
        listActions(s, 'p0').filter((a) => a.kind === 'move'),
      ),
    ).toHaveLength(0);
  });

  it('turns a pending direction choice into cues that answer it', () => {
    const { s } = scene();
    s.pending.push({
      kind: 'choice',
      playerId: 'p0',
      prompt: 'Which way?',
      options: [
        { id: 'N', label: 'a', cue: { dir: 'N', path: [{ x: 2, y: 1 }] } },
        { id: 'E', label: 'b', cue: { dir: 'E', path: [{ x: 3, y: 2 }] } },
      ],
      handler: 'pushed',
      data: {},
    });
    const view = viewFor(s, 'p0');
    expect(dirChoiceOf(view, 'p0')).not.toBeNull();
    expect(dirChoiceOf(view, 'p1')).toBeNull();
    const cues = cuesFor(view, 'p0', []);
    expect(cues.map((c) => c.action)).toEqual([
      { type: 'choose', optionIds: ['N'] },
      { type: 'choose', optionIds: ['E'] },
    ]);
  });

  it('steps through the cues one way with repeated presses', () => {
    const { s, give } = scene();
    const wr = give('elemental-windrider');
    const cues = cuesFor(
      viewFor(s, 'p0'),
      'p0',
      listActions(s, 'p0').filter((a) => a.cardId === wr),
    );
    const south = cues.filter((c) => c.dir === 'S');
    expect(south.length).toBeGreaterThan(1);
    const first = nextCue(cues, 'S', null)!;
    expect(first.key).toBe(south[0].key);
    expect(nextCue(cues, 'S', first.key)!.key).toBe(south[1].key);
    expect(nextCue(cues, 'S', south[south.length - 1].key)!.key).toBe(south[0].key);
  });
});
