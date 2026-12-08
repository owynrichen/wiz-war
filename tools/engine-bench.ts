// Engine performance benchmark (specs/012-card-creator phase-4-plan.md, PR 4.1): the hot paths the phase 4
// refactors touch (legal actions, stat queries, line of sight, AI decisions), on fixed seeded states.
//   npx tsx tools/engine-bench.ts                       this checkout: operations per second (JSON)
//   npx tsx tools/engine-bench.ts <base-dir> [<head-dir>=.]   the 3 % hold: both checkouts in one process, measured
//       in alternating short slices so machine load hits both alike; exits 1 when head is > 3 % slower on any metric
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

type Engine = typeof import('../packages/engine/src/index.js');
type Ai = typeof import('../packages/ai/src/index.js');
interface Impl {
  e: Engine;
  ai: Ai;
  states: unknown[];
}

const load = async (dir: string): Promise<Impl> => {
  const e = (await import(pathToFileURL(resolve(dir, 'packages/engine/src/index.ts')).href)) as Engine;
  const ai = (await import(pathToFileURL(resolve(dir, 'packages/ai/src/index.ts')).href)) as Ai;
  return { e, ai, states: sample(e) };
};

/** Seeded random-play states, every 7th step, 2 to 4 players. */
function sample(e: Engine) {
  const out: ReturnType<Engine['newGame']>[] = [];
  for (let seed = 1; seed <= 8; seed++) {
    const n = 2 + (seed % 3);
    const s = e.newGame({ seed: `bench-${seed}`, side: seed % 2 ? 'A' : 'B', players: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `B${i}` })) });
    let r = seed * 7919;
    for (let i = 0; i < 300 && !s.winner; i++) {
      const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
      const acts = e.listActions(s, pid);
      if (!acts.length) break;
      if (i % 7 === 0) out.push(structuredClone(s));
      r = (r * 1103515245 + 12345) % 2147483648;
      e.applyActionMut(s, { playerId: pid, action: acts[r % acts.length].action });
    }
  }
  return out;
}

type S = ReturnType<Engine['newGame']>;
const actor = (s: S) => s.pending[0]?.playerId ?? s.players[s.turn.active].id;

/** One unit of each metric on state i; returns the operations done. */
const METRICS: Record<string, (m: Impl, i: number) => number> = {
  listActions: (m, i) => {
    const s = m.states[i] as S;
    m.e.listActions(s, actor(s));
    return 1;
  },
  ruleQueries: (m, i) => {
    const s = m.states[i] as S;
    for (const p of s.players) {
      m.e.baseSpeed(s, p);
      m.e.handLimit(s, p);
    }
    return s.players.length;
  },
  los: (m, i) => {
    const s = m.states[i] as S;
    let n = 0;
    const squares = Object.keys(s.board.squares);
    for (const p of s.players)
      for (let k = 0; k < squares.length; k += 3) {
        const [x, y] = squares[k].split(',').map(Number);
        m.e.canSee(s, p.pos, { x, y });
        n++;
      }
    return n;
  },
  aiTactical: (m, i) => {
    const s = m.states[i] as S;
    m.ai.chooseAction(s, actor(s), { style: 'tactical', seed: 1 });
    return 1;
  },
};

/** Operations in `ms` of one metric, walking the states from `from`. */
function slice(m: Impl, f: (m: Impl, i: number) => number, ms: number, from: { i: number }) {
  let ops = 0;
  const t0 = performance.now();
  // CPU time of this process (not wall time): other work on the machine affects it far less
  const c0 = process.cpuUsage();
  while (performance.now() - t0 < ms) {
    ops += f(m, from.i);
    from.i = (from.i + 1) % m.states.length;
  }
  const c = process.cpuUsage(c0);
  return { ops, ms: (c.user + c.system) / 1000 };
}

const [baseDir, headDir = '.'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!baseDir) {
  const m = await load('.');
  const out: Record<string, number> = { states: m.states.length };
  for (const [k, f] of Object.entries(METRICS)) {
    slice(m, f, 300, { i: 0 });
    const r = slice(m, f, k === 'aiTactical' ? 4000 : 1500, { i: 0 });
    out[k] = Math.round((r.ops * 1000) / r.ms);
  }
  console.log(JSON.stringify(out));
} else {
  const LIMIT = 0.03;
  const base = await load(baseDir);
  const head = await load(headDir);
  if (JSON.stringify(base.states) !== JSON.stringify(head.states)) console.log('note: the sample states differ between the two checkouts (a rules change?)');
  let failed = false;
  for (const [k, f] of Object.entries(METRICS)) {
    // paired slices (base then head, or head then base, alternating): each pair sees the same machine load, so the
    // median of the pairs' ratios is robust to other work on the machine
    const pairs = 41;
    const ms = k === 'aiTactical' ? 250 : 80;
    const ratios: number[] = [];
    const tot = { base: 0, head: 0 };
    const pos = { base: { i: 0 }, head: { i: 0 } };
    slice(base, f, 200, { i: 0 });
    slice(head, f, 200, { i: 0 });
    for (let n = 0; n < pairs; n++) {
      const rate: Record<string, number> = {};
      for (const side of n % 2 ? (['head', 'base'] as const) : (['base', 'head'] as const)) {
        const r = slice(side === 'base' ? base : head, f, ms, pos[side]);
        rate[side] = r.ops / r.ms;
        tot[side] += rate[side];
      }
      ratios.push(rate.head / rate.base);
    }
    ratios.sort((x, y) => x - y);
    const change = ratios[Math.floor(ratios.length / 2)] - 1;
    const overall = tot.head / tot.base - 1;
    // held only when both the median of the pairs and the overall rate say so (one alone is noise on a busy machine)
    const slow = change < -LIMIT && overall < -LIMIT;
    failed ||= slow;
    const fmt = (x: number) =>
      Math.round((x * 1000) / pairs)
        .toString()
        .padStart(9);
    console.log(
      `${slow ? '✗' : '✓'} ${k.padEnd(12)} base ${fmt(tot.base)}/s  head ${fmt(tot.head)}/s  median paired ${change >= 0 ? '+' : ''}${(change * 100).toFixed(1)} %, overall ${overall >= 0 ? '+' : ''}${(overall * 100).toFixed(1)} %`,
    );
  }
  process.exit(failed ? 1 : 0);
}
