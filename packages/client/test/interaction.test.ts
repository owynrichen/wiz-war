import { applyActionMut, listActions, newGame, viewFor, type GameState } from '@wizwar/engine';
import { describe, expect, it } from 'vitest';
import {
  candidateActions,
  destinationsFor,
  energyOptions,
  filterByEnergy,
  highlightsFor,
  matchesForTarget,
  moveSquaresFor,
  pieceSquare,
  splitByOrigin,
  squareChoiceOf,
  targetId,
  untargeted,
} from '../src/interaction';

/** A real game where p0 is on turn 2 with a known hand. */
function scene() {
  const s: GameState = newGame({
    seed: 'ix',
    side: 'A',
    players: [
      { id: 'p0', name: 'A' },
      { id: 'p1', name: 'B' },
    ],
  });
  s.turn.active = 0;
  s.turnsTaken.p0 = 2;
  for (const e of Object.values(s.board.edges)) if (!e.outer) e.kind = 'open';
  s.players[0].pos = { x: 1, y: 2 };
  s.players[1].pos = { x: 3, y: 2 };
  const give = (defId: string) => {
    const id = `x${Object.keys(s.cards).length}`;
    s.cards[id] = { id, defId };
    s.players[0].hand.push(id);
    return id;
  };
  s.players[0].hand = [];
  const fb = give('elemental-fireball');
  const zot = give('cantrip-zot');
  const e5 = give('elemental-energy-5');
  return { s, fb, zot, e5, view: () => viewFor(s, 'p0') };
}

describe('shared interaction logic', () => {
  it('offers the selected card’s casts, or punches/pick-ups when nothing is selected', () => {
    const { s, fb } = scene();
    const acts = listActions(s, 'p0');
    expect(candidateActions(acts, fb, false).every((a) => a.cardId === fb)).toBe(true);
    expect(candidateActions(acts, null, false).every((a) => a.kind === 'punch' || a.kind === 'pickup')).toBe(true);
    expect(candidateActions(acts, fb, true)).toEqual([]);
  });

  it('highlights and click-matches targets, including clicking a wizard’s square', () => {
    const { s, fb, view } = scene();
    const cands = filterByEnergy(candidateActions(listActions(s, 'p0'), fb, false), '');
    const h = highlightsFor(cands, null, []);
    expect(h.has('wz:p1')).toBe(true);
    const byWizard = matchesForTarget(cands, { kind: 'wizard', playerId: 'p1' }, view());
    const bySquare = matchesForTarget(cands, { kind: 'square', pos: { x: 3, y: 2 } }, view());
    expect(byWizard).toHaveLength(1);
    expect(bySquare).toEqual(byWizard);
    // the matched action is accepted by the engine
    applyActionMut(s, { playerId: 'p0', action: byWizard[0].action });
    expect(s.stack.length + s.log.filter((l) => l.type === 'cast').length).toBeGreaterThan(0);
  });

  it('groups energy options and filters by the chosen boost', () => {
    const { s, zot, e5, view } = scene();
    const cands = candidateActions(listActions(s, 'p0'), zot, false);
    const names = energyOptions(cands, (c) => (view().cards[c] ? 'Energy 5' : '?'));
    expect([...names.keys()].sort()).toEqual(['', e5]);
    expect(filterByEnergy(cands, e5).every((a) => (a.action as any).energyCardIds?.[0] === e5)).toBe(true);
    expect(filterByEnergy(cands, '').every((a) => !(a.action as any).energyCardIds?.length)).toBe(true);
  });

  it('maps legal moves to destination squares', () => {
    const { s, view } = scene();
    const m = moveSquaresFor(listActions(s, 'p0'), view().board, { x: 1, y: 2 });
    expect(m.get('2,2')).toEqual({ type: 'move', dir: 'E' });
    expect(m.get('1,1')).toEqual({ type: 'move', dir: 'N' });
    expect(moveSquaresFor([], view().board, null).size).toBe(0);
  });

  it('separates astral casts and lists untargeted options', () => {
    const astral = { action: { type: 'cast', cardId: 'c', target: { kind: 'none' }, modifiers: [{ cardId: 'a', pos: { x: 1, y: 1 } }] }, label: 'x', kind: 'cast' } as any;
    const direct = { action: { type: 'cast', cardId: 'c', target: { kind: 'wizard', playerId: 'p1' } }, label: 'y', kind: 'cast' } as any;
    expect(splitByOrigin([astral, direct], false).actions).toEqual([direct]);
    expect(splitByOrigin([astral, direct], true).actions).toEqual([astral]);
    expect(splitByOrigin([astral], false)).toMatchObject({ useAstral: true, hasDirect: false });
    expect(untargeted([astral, direct])).toEqual([astral]);
  });

  it('recognises square choices and target ids', () => {
    const { s, view } = scene();
    s.pending.push({
      kind: 'choice',
      playerId: 'p0',
      prompt: 'p',
      options: [
        { id: '1,1', label: 'a' },
        { id: '2,2', label: 'b' },
      ],
      handler: 'x',
      data: {},
    });
    expect(squareChoiceOf(view(), 'p0')?.options).toHaveLength(2);
    expect(squareChoiceOf(view(), 'p1')).toBeNull();
    expect(highlightsFor([], squareChoiceOf(view(), 'p0'), ['1,1'])).toEqual(new Set(['sq:2,2']));
    expect(targetId({ kind: 'edge', key: 'h:1,2' })).toBe('ed:h:1,2');
    expect(targetId({ kind: 'none' } as any)).toBeNull();
  });
});

describe('a click on a piece falls through to its square', () => {
  it('finds the square under a treasure, an object and a wizard', () => {
    const s: GameState = newGame({
      seed: 'ps',
      side: 'A',
      players: [
        { id: 'p0', name: 'A' },
        { id: 'p1', name: 'B' },
      ],
    });
    s.players[1].pos = { x: 3, y: 2 };
    const v = viewFor(s, 'p0');
    const tr = v.treasures.find((t) => t.pos)!;
    expect(pieceSquare({ kind: 'treasure', treasureId: tr.id }, v)).toEqual(tr.pos);
    expect(pieceSquare({ kind: 'wizard', playerId: 'p1' }, v)).toEqual({ x: 3, y: 2 });
    expect(pieceSquare({ kind: 'square', pos: { x: 1, y: 1 } }, v)).toBeNull();
    expect(pieceSquare({ kind: 'object', objectId: 'nope' }, v)).toBeNull();
  });

  it('turns a moving card’s variants into landing squares with their paths (wiz-war-qkjt)', () => {
    const { s, view } = scene();
    const id = 'mf';
    s.cards[id] = { id, defId: 'mentalism-mental-force' };
    s.players[0].hand.push(id);
    const v = view();
    const acts = candidateActions(listActions(s, 'p0'), id, false);
    const onB = matchesForTarget(acts, { kind: 'wizard', playerId: 'p1' }, v);
    const ds = destinationsFor(onB, v)!;
    expect(ds.length).toBeGreaterThan(1);
    for (const d of ds) {
      expect(d.path.at(-1)).toEqual(d.pos);
      expect(d.path.length).toBe((d.action.action as { params: { path: unknown[] } }).params.path.length);
    }
    expect(destinationsFor(onB.slice(0, 1), v)).toBeNull();
    // a `to` square (Teleport Foe) works as well; actions without either keep the menu
    const fake = (to: { x: number; y: number }) => ({ ...onB[0], action: { ...onB[0].action, params: { to } } }) as (typeof onB)[0];
    expect(destinationsFor([fake({ x: 0, y: 0 }), fake({ x: 1, y: 0 })], v)!.map((d) => d.key)).toEqual(['0,0', '1,0']);
    expect(destinationsFor(candidateActions(listActions(s, 'p0'), null, false), v)).toBeNull();
  });
});
