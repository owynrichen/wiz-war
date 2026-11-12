// Plays a whole AI-vs-AI game. Shared by the AI tests, which live in separate files so vitest runs them
// on separate workers (each is a few seconds to half a minute of pure CPU).
import { applyActionMut, newGame, type GameState } from '@wizwar/engine';
import { chooseAction, type AIStyle } from '../src/index.js';

export function playAI(seed: number, styles: AIStyle[], maxSteps = 6000) {
  const s: GameState = newGame({
    seed,
    side: seed % 2 ? 'A' : 'B',
    players: styles.map((_, i) => ({ id: `p${i}`, name: `AI${i}` })),
  });
  let steps = 0;
  while (!s.winner && steps < maxSteps) {
    const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
    const i = Number(pid.slice(1));
    const a = chooseAction(s, pid, { style: styles[i], seed: seed * 31 + i });
    if (!a) throw new Error(`AI ${pid} had no action`);
    applyActionMut(s, { playerId: pid, action: a });
    steps++;
  }
  return s;
}
