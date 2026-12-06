import { afterAll, describe, expect, it } from 'vitest';
import { applyActionMut, newGame, type GameState } from '@wizwar/engine';
import { chooseAction } from '@wizwar/ai';
import { AiPool, defaultAiWorkers } from '../src/aiPool.js';

function game(seed: number, players: number): GameState {
  return newGame({ seed, side: 'A', players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `AI${i}` })) });
}
const actor = (s: GameState) => s.pending[0]?.playerId ?? s.players[s.turn.active].id;

describe('AI worker pool (wiz-war-x0f.5)', () => {
  const pool = new AiPool({ size: 2 });
  afterAll(() => pool.close());

  it('gives the same actions as the inline AI for the same state and seed', async () => {
    // no time budget, so the search is fully determined by the state and seed
    const s = game(42, 3);
    for (let i = 0; i < 40 && !s.winner; i++) {
      const pid = actor(s);
      const seed = s.seq * 7919 + i;
      const style = i % 2 ? 'competitive' : 'tactical';
      const want = chooseAction(s, pid, { style, seed });
      const got = await pool.decide({ matchId: 'm', state: s, playerId: pid, style, seed });
      expect(got.where).toBe('worker');
      expect(got.action).toEqual(want);
      applyActionMut(s, { playerId: pid, action: want! });
    }
    expect(pool.readyWorkers).toBe(2);
  }, 120_000);

  it('runs decisions for several matches at once without blocking the event loop', async () => {
    const states = [1, 2, 3, 4].map((n) => game(n, 4));
    let ticks = 0;
    const iv = setInterval(() => ticks++, 5);
    const pending = Promise.all(states.map((s, i) => pool.decide({ matchId: `m${i}`, state: s, playerId: actor(s), style: 'competitive', seed: i, budgetMs: 250 })));
    expect(pool.load).toEqual({ size: 2, busy: 2, queued: 2 });
    const rs = await pending;
    clearInterval(iv);
    expect(pool.load).toEqual({ size: 2, busy: 0, queued: 0 });
    expect(rs.every((r) => r.where === 'worker' && r.action)).toBe(true);
    expect(ticks).toBeGreaterThan(0);
  }, 60_000);

  it('cancels a match’s queued and running jobs', async () => {
    const s = game(7, 4);
    const jobs = [0, 1, 2, 3].map((i) => pool.decide({ matchId: 'gone', state: s, playerId: actor(s), style: 'competitive', seed: i, budgetMs: 250 }));
    pool.cancel('gone');
    const rs = await Promise.all(jobs);
    expect(rs.every((r) => r.cancelled && r.action === null)).toBe(true);
    // a job whose match moved on before it started is dropped too
    const stale = await pool.decide({ matchId: 'x', state: s, playerId: actor(s), style: 'casual', seed: 1, live: () => false });
    expect(stale.cancelled).toBe(true);
  }, 60_000);

  it('falls back to the inline AI when workers cannot start', async () => {
    const bad = new AiPool({ size: 1, workerUrl: new URL('./no-such-worker.ts', import.meta.url) });
    const s = game(9, 2);
    const want = chooseAction(s, actor(s), { style: 'tactical', seed: 3 });
    const r = await bad.decide({ matchId: 'm', state: s, playerId: actor(s), style: 'tactical', seed: 3 });
    expect(r.action).toEqual(want);
    expect(r.where).toBe('inline');
    for (let i = 0; i < 50 && !bad.broken; i++) await new Promise((ok) => setTimeout(ok, 100));
    expect(bad.broken).toBe(true);
    await bad.close();
  }, 60_000);

  it('sizes itself from AI_WORKERS or the core count', () => {
    expect(defaultAiWorkers({ AI_WORKERS: '0' })).toBe(0);
    expect(defaultAiWorkers({ AI_WORKERS: '3' })).toBe(3);
    expect(defaultAiWorkers({ AI_WORKERS: 'x' })).toBe(0);
    const d = defaultAiWorkers({});
    expect(d).toBeGreaterThanOrEqual(1);
    expect(d).toBeLessThanOrEqual(4);
  });
});
