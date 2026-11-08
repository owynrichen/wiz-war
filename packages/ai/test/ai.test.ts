import { describe, expect, it } from 'vitest';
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

describe('AI', () => {
  it('AI-vs-AI games finish with a winner', () => {
    let wins = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const n = 2 + (seed % 3);
      const styles = (['tactical', 'competitive', 'casual', 'tactical'] as AIStyle[]).slice(0, n);
      const s = playAI(seed, styles);
      if (s.winner) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(5);
  });

  it('competitive beats casual more often than not', () => {
    let comp = 0;
    let total = 0;
    for (let seed = 10; seed < 18; seed++) {
      const styles: AIStyle[] = seed % 2 ? ['competitive', 'casual'] : ['casual', 'competitive'];
      const s = playAI(seed, styles);
      if (!s.winner) continue;
      total++;
      const idx = Number(s.winner.slice(1));
      if (styles[idx] === 'competitive') comp++;
    }
    expect(comp / Math.max(1, total)).toBeGreaterThan(0.5);
  });
});
