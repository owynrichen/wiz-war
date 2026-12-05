// Seeded AI-vs-AI games between arbitrary decision functions, with per-seat play statistics. Shared by the AI tests
// and tools/ai-tournament.ts.
import { applyActionMut, newGame, type Action, type GameState, type PlayerId } from '@wizwar/engine';

export type Decide = (s: GameState, pid: PlayerId, seed: number) => Action | null;

export interface SeatStats {
  decisions: number;
  maxMs: number;
  totalMs: number;
  actions: Record<string, number>;
  /** respond decisions with a counter in hand, and how many were countered */
  counterChances: number;
  countered: number;
  damageDealt: number;
  damageTaken: number;
  turns: number;
  /** every decision's time in ms */
  times: number[];
}

export interface GameResult {
  state: GameState;
  winner: number | null;
  stats: SeatStats[];
}

export function playGame(seed: number, players: Decide[], maxSteps = 6000): GameResult {
  const s: GameState = newGame({
    seed,
    side: seed % 2 ? 'A' : 'B',
    players: players.map((_, i) => ({ id: `p${i}`, name: `AI${i}` })),
  });
  const stats: SeatStats[] = players.map(() => ({ decisions: 0, maxMs: 0, totalMs: 0, actions: {}, counterChances: 0, countered: 0, damageDealt: 0, damageTaken: 0, turns: 0, times: [] }));
  let steps = 0;
  while (!s.winner && steps < maxSteps) {
    const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
    const i = Number(pid.slice(1));
    const t0 = performance.now();
    const a = players[i](s, pid, seed * 31 + i);
    const ms = performance.now() - t0;
    if (!a) throw new Error(`AI ${pid} had no action`);
    const st = stats[i];
    st.decisions++;
    st.totalMs += ms;
    st.times.push(ms);
    st.maxMs = Math.max(st.maxMs, ms);
    st.actions[a.type] = (st.actions[a.type] ?? 0) + 1;
    if (a.type === 'draw') st.turns++;
    if (s.pending[0]?.kind === 'respond' && s.pending[0].playerId === pid) {
      st.counterChances++;
      if (a.type === 'respond' && a.cardId) st.countered++;
    }
    const lifeBefore = s.players.map((p) => p.life);
    const actor = s.players[s.turn.active].id === pid ? i : -1;
    applyActionMut(s, { playerId: pid, action: a });
    s.players.forEach((p, j) => {
      const lost = Math.max(0, lifeBefore[j] - p.life);
      stats[j].damageTaken += lost;
      if (actor >= 0 && j !== actor) stats[actor].damageDealt += lost;
    });
    steps++;
  }
  return { state: s, winner: s.winner ? Number(s.winner.slice(1)) : null, stats };
}

/** Wilson score interval for a binomial proportion (95% by default). */
export function wilson(wins: number, n: number, z = 1.96): [number, number] {
  if (!n) return [0, 1];
  const p = wins / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [c - h, c + h];
}

/** Head-to-head: `a` against `b` over seeded games, alternating seats (and in 3-4 player games, `a` takes one seat
 * that rotates while `b` fills the rest). Draws (no winner, or a winner among neither) count as half. */
export async function headToHead(a: Decide, b: Decide, seeds: number[], players = 2) {
  let wins = 0;
  let games = 0;
  let maxMs = 0;
  const times: number[] = [];
  const all: number[] = [];
  for (const seed of seeds) {
    await new Promise((r) => setImmediate(r));
    const seat = seed % players;
    const seats = Array.from({ length: players }, (_, i) => (i === seat ? a : b));
    const r = playGame(seed, seats);
    games++;
    if (r.winner === seat) wins++;
    else if (r.winner === null) wins += 0.5;
    maxMs = Math.max(maxMs, r.stats[seat].maxMs);
    all.push(...r.stats[seat].times);
    times.push(r.stats[seat].totalMs / Math.max(1, r.stats[seat].decisions));
  }
  return { wins, games, rate: wins / games, ci: wilson(wins, games), maxMs, p95Ms: percentile(all, 0.95), p99Ms: percentile(all, 0.99), meanMs: times.reduce((x, y) => x + y, 0) / times.length };
}

export function percentile(xs: number[], q: number): number {
  if (!xs.length) return 0;
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(q * a.length))];
}
