// Seeded AI-vs-AI soak test: plays many complete games and reports crashes or stalls.
// Usage: npx tsx tools/soak.ts [games=100] [startSeed=1]
// Expansions: SOAK_EXPANSIONS=malefic-curses [SOAK_SCHOOLS=Hexcraft,Alchemy,Elemental] (specs/013-malefic-curses)
import { applyActionMut, newGame, type ExpansionId, type GameState } from '../packages/engine/src/index.js';
import { chooseAction, type AIStyle } from '../packages/ai/src/index.js';

const games = Number(process.argv[2] ?? 100);
const start = Number(process.argv[3] ?? 1);
const STYLES: AIStyle[] = ['casual', 'tactical', 'competitive'];
const expansions = process.env.SOAK_EXPANSIONS ? (process.env.SOAK_EXPANSIONS.split(',') as ExpansionId[]) : undefined;
const schools = process.env.SOAK_SCHOOLS ? process.env.SOAK_SCHOOLS.split(',') : undefined;
let failures = 0;
let stalls = 0;
let totalTurns = 0;
const t0 = Date.now();
const decisionTimes: number[] = [];
const applyTimes: number[] = [];

for (let seed = start; seed < start + games; seed++) {
  const n = 2 + (seed % 3);
  const styles = Array.from({ length: n }, (_, i) => STYLES[(seed + i) % 3]);
  let s: GameState | null = null;
  try {
    s = newGame({ seed, side: seed % 2 ? 'A' : 'B', players: styles.map((_, i) => ({ id: `p${i}`, name: `AI${i}` })), ...(expansions ? { expansions } : {}), ...(schools ? { schools } : {}) });
    let steps = 0;
    while (!s.winner && steps < 5000) {
      const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
      const i = Number(pid.slice(1));
      const d0 = performance.now();
      const a = chooseAction(s, pid, { style: styles[i], seed: seed * 31 + i });
      decisionTimes.push(performance.now() - d0);
      if (!a) throw new Error(`no action for ${pid}`);
      const a0 = performance.now();
      applyActionMut(s, { playerId: pid, action: a });
      applyTimes.push(performance.now() - a0);
      steps++;
    }
    totalTurns += s.turn.number;
    if (!s.winner) {
      stalls++;
      console.log(`seed ${seed}: no winner after ${s.turn.number} turns`);
    }
  } catch (e: any) {
    failures++;
    console.log(`seed ${seed}: ERROR ${e?.stack ?? e}`);
    if (s)
      console.log(
        s.log
          .slice(-8)
          .map((l) => '   ' + l.text)
          .join('\n'),
      );
  }
}
const pct = (a: number[], p: number) => a.sort((x, y) => x - y)[Math.floor(a.length * p)]?.toFixed(2);
console.log(
  JSON.stringify({
    games,
    failures,
    stalls,
    avgTurns: +(totalTurns / games).toFixed(1),
    seconds: Math.round((Date.now() - t0) / 1000),
    applyActionMs: { p50: pct(applyTimes, 0.5), p95: pct(applyTimes, 0.95), p99: pct(applyTimes, 0.99) },
    aiDecisionMs: { p50: pct(decisionTimes, 0.5), p95: pct(decisionTimes, 0.95) },
  }),
);
process.exit(failures ? 1 : 0);
