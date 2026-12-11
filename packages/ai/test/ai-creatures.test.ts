// The AI directs creatures (specs/014-bestial-forces/creatures-design.md#4-the-ai): it activates its creature, which
// walks to an enemy and attacks it, and ends the activation.
import { applyActionMut, m, newGame, type GameState } from '@wizwar/engine';
import { describe, expect, it } from 'vitest';
import { CREATURES, adjacentFoes } from '../../engine/src/creatures.js';
import { hitWizard } from '../../engine/src/engine.js';
import { chooseAction } from '../src/index.js';

CREATURES['ai-brute'] = {
  speed: 3,
  life: 4,
  attacks: [{ label: m('creature.attack.claw'), targets: adjacentFoes, resolve: (s, f) => f.target.kind === 'wizard' && void hitWizard(s, f, f.target.playerId, 3, { magical: false }) }],
};

function game(): GameState {
  const s = newGame({ seed: 3, side: 'A', players: [0, 1].map((i) => ({ id: `p${i}`, name: `AI${i}` })), expansions: ['bestial-forces'] });
  for (const e of Object.values(s.board.edges)) if (!e.outer) e.kind = 'open';
  s.turn.active = 0;
  s.turn.phase = 'moveCast';
  s.turn.number = 9;
  s.turn.movement = 3;
  s.turnsTaken = { p0: 4, p1: 4 };
  s.players[0].pos = { x: 2, y: 2 };
  s.players[1].pos = { x: 6, y: 2 };
  s.creatures = [{ id: 'k1', kind: 'ai-brute', controller: 'p0', summoner: 'p0', pos: { x: 3, y: 2 }, life: 6, stun: 0, effectId: '' }];
  return s;
}

describe('AI with creatures', () => {
  for (const style of ['casual', 'tactical', 'competitive'] as const)
    it(`${style}: activates its creature, which closes in and attacks`, () => {
      const s = game();
      const life = s.players[1].life;
      let activated = false;
      for (let i = 0; i < 30 && s.turn.active === 0 && !s.winner; i++) {
        const pid = s.pending[0]?.playerId ?? 'p0';
        const a = chooseAction(s, pid, { style, seed: 5 })!;
        if (a.type === 'activateCreature') activated = true;
        if (pid === 'p0' && a.type === 'endMoveCast') break;
        applyActionMut(s, { playerId: pid, action: a });
      }
      expect(activated).toBe(true);
      expect(s.players[1].life).toBeLessThan(life);
    });
});
