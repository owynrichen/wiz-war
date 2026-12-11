// Directing a creature on the board (Bestial Forces, specs/014-bestial-forces/creatures-design.md#2-turn-flow): tap
// the creature to activate it, then a square to move it or a foe to attack.
import { applyActionMut, listActions, m, newGame, viewFor, type GameState } from '@wizwar/engine';
import { describe, expect, it } from 'vitest';
import { CREATURES, adjacentFoes } from '../../engine/src/creatures.js';
import { candidateActions, highlightsFor, matchesForTarget, moveSquaresFor, pieceSquare, targetId, untargeted } from '../src/interaction';

CREATURES['ix-brute'] = { speed: 2, life: 4, attacks: [{ label: m('creature.attack.claw'), targets: adjacentFoes, resolve: () => {} }] };

function scene() {
  const s: GameState = newGame({ seed: 'cr', side: 'A', players: [0, 1].map((i) => ({ id: `p${i}`, name: `P${i}` })), expansions: ['bestial-forces'] });
  for (const e of Object.values(s.board.edges)) if (!e.outer) e.kind = 'open';
  Object.assign(s.turn, { active: 0, phase: 'moveCast', movement: 3, number: 9 });
  s.players[0].pos = { x: 1, y: 1 };
  s.players[1].pos = { x: 4, y: 2 };
  s.creatures = [{ id: 'k1', kind: 'ix-brute', controller: 'p0', summoner: 'p0', pos: { x: 2, y: 2 }, life: 5, stun: 0, effectId: '' }];
  return s;
}

describe('creature interaction', () => {
  it('a tap on your creature activates it; then its steps are the board moves and foes in reach are targets', () => {
    const s = scene();
    const view = viewFor(s, 'p0');
    expect(targetId({ kind: 'creature', creatureId: 'k1' })).toBe('cr:k1');
    expect(pieceSquare({ kind: 'creature', creatureId: 'k1' }, view)).toEqual({ x: 2, y: 2 });
    const cands = candidateActions(listActions(s, 'p0'), null, false);
    expect(highlightsFor(cands, null, []).has('cr:k1')).toBe(true);
    const tap = matchesForTarget(cands, { kind: 'creature', creatureId: 'k1' }, view);
    expect(tap.map((a) => a.action)).toEqual([{ type: 'activateCreature', creatureId: 'k1' }]);
    applyActionMut(s, { playerId: 'p0', action: tap[0].action });
    const acts = listActions(s, 'p0');
    const moves = moveSquaresFor(acts, s.board, s.players[0].pos, { x: 2, y: 2 });
    expect(moves.get('3,2')).toEqual({ type: 'creatureMove', creatureId: 'k1', dir: 'E' });
    expect(moves.has('1,2') && !moves.has('0,1')).toBe(true);
    applyActionMut(s, { playerId: 'p0', action: moves.get('3,2')! });
    const attack = matchesForTarget(candidateActions(listActions(s, 'p0'), null, false), { kind: 'wizard', playerId: 'p1' }, viewFor(s, 'p0'));
    expect(attack[0].action).toMatchObject({ type: 'creatureAttack', creatureId: 'k1' });
    // ending the activation is a button, not a board target
    expect(untargeted(candidateActions(listActions(s, 'p0'), null, false)).map((a) => a.action.type)).toContain('endActivation');
  });
});
