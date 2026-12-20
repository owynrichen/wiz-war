// Card creator fuzzer (specs/021-adversarial-hardening WS2, T2.3). Generates hostile card packs with
// tools/card-fuzz/gen.ts and pushes them through the pack validator (via the real PackStore, as POST /api/packs does),
// the power estimator and generated text, then plays accepted packs in the engine (three matches each, the custom cards
// dealt to hands) with the AI. Looks for crashes, hangs, CPU and memory blow-up, validator bypasses and AI budget breaches.
// A worker thread runs the cases so a hang or an out-of-memory is caught and reported with its seed.
//
//   npx tsx tools/card-fuzz.ts [--packs 2000] [--start 1] [--smoke 200] [--games 3] [--json out.json] [--server 60]
//     --packs N    generated packs through the validator (half valid, half hostile)
//     --smoke N    of the accepted packs, how many also get estimator + engine/AI smoke (default: all accepted, up to N)
//     --server N   afterwards, N hostile POSTs to a local server on a random port (never 3000/5173)
//     --min-coverage N   fail unless every block type (step, target, condition, formula, item stat, global rule, card type) is in at least N accepted packs
//     --case SEED  run one case verbosely (reproduce a finding)
// Local runs stay short; the nightly budget (200,000 / 20,000) runs in .github/workflows/card-fuzz.yml.
import { writeFileSync } from 'node:fs';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { performance } from 'node:perf_hooks';
import { CARD_DEFS, COND_KINDS, GLOBAL_RULE_KINDS, ITEM_STATS, STEP_KINDS, TARGET_KINDS } from '../packages/engine/src/index.js';
import { runCase, type CaseResult } from './card-fuzz/run.js';

process.env.LOG_LEVEL ??= 'error';

// ---- worker plumbing ------------------------------------------------------------------------------------------

if (!isMainThread) {
  const { from, to, games, smokeBudget } = workerData as { from: number; to: number; games: number; smokeBudget: number };
  let smoked = 0;
  for (let seed = from; seed < to; seed++) {
    parentPort!.postMessage({ type: 'start', seed });
    const before = Object.keys(CARD_DEFS).length;
    const res = runCase(seed, games, smoked < smokeBudget, (p) => parentPort!.postMessage({ type: 'phase', phase: p }));
    if (res.accepted && res.estimateMs + res.gameMs > 0) smoked++;
    const after = Object.keys(CARD_DEFS).length;
    if (after !== before) res.findings.push({ kind: 'card-defs-leak', detail: `CARD_DEFS grew by ${after - before}` });
    parentPort!.postMessage({ type: 'done', res: { ...res, heapMb: process.memoryUsage().heapUsed / 1048576 } });
  }
  parentPort!.postMessage({ type: 'end' });
}

const arg = (k: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const one = arg('case');
  if (one) {
    const res = runCase(Number(one), Number(arg('games') ?? 3), true);
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  const packs = Number(arg('packs') ?? 2000);
  const start = Number(arg('start') ?? 1);
  const smokeBudget = Number(arg('smoke') ?? 200);
  const games = Number(arg('games') ?? 3);
  const t00 = performance.now();
  const results: Omit<CaseResult, 'coverage'>[] = [];
  const findings: { seed: number; applied: string[]; kind: string; detail: string }[] = [];
  const cover = new Map<string, number>();
  const hangs: number[] = [];
  let next = start;
  const end = start + packs;
  let heapMax = 0;
  let accepted = 0;
  let acceptedHostile = 0;
  let hostile = 0;
  let smoked = 0;
  const issueCounts = new Map<string, number>();
  while (next < end) {
    let current = next;
    let phase = '';
    let lastBeat = Date.now();
    let finished = false;
    const done = await new Promise<'end' | 'hang' | 'crash'>((resolve) => {
      const w = new Worker(new URL(import.meta.url), {
        workerData: { from: next, to: end, games, smokeBudget: Math.max(0, smokeBudget - smoked) },
        resourceLimits: { maxOldGenerationSizeMb: 1536 },
        execArgv: process.execArgv,
      });
      const timer = setInterval(() => {
        if (Date.now() - lastBeat > 60_000) {
          clearInterval(timer);
          void w.terminate();
          resolve('hang');
        }
      }, 2000);
      w.on('message', (m: { type: string; seed?: number; res?: CaseResult & { heapMb: number } }) => {
        lastBeat = Date.now();
        if (m.type === 'start') current = m.seed!;
        if (m.type === 'phase') phase = (m as { phase?: string }).phase ?? '';
        if (m.type === 'done' && m.res) {
          const { coverage, ...r } = m.res;
          results.push(r);
          if (m.res.class === 'hostile') hostile++;
          if (m.res.accepted) {
            accepted++;
            if (m.res.class === 'hostile') acceptedHostile++;
            for (const c of coverage) cover.set(c, (cover.get(c) ?? 0) + 1);
            if (m.res.actions || m.res.gameMs) smoked++;
          }
          for (const i of m.res.issues) issueCounts.set(i, (issueCounts.get(i) ?? 0) + 1);
          heapMax = Math.max(heapMax, m.res.heapMb);
          for (const f of m.res.findings) findings.push({ seed: m.res.seed, applied: m.res.applied, ...f });
          next = m.res.seed + 1;
        }
        if (m.type === 'end') {
          finished = true;
          clearInterval(timer);
          resolve('end');
        }
      });
      w.on('error', (e) => {
        clearInterval(timer);
        findings.push({
          seed: current,
          applied: [],
          kind: /out of memory|ERR_WORKER_OUT_OF_MEMORY/i.test(String(e)) ? 'oom' : 'worker-crash',
          detail: `${String(e).slice(0, 240)} (in the ${phase || '?'} stage)`,
        });
        resolve('crash');
      });
      w.on('exit', () => {
        clearInterval(timer);
        resolve('end');
      });
    });
    if (done === 'hang') {
      hangs.push(current);
      findings.push({ seed: current, applied: [], kind: 'hang', detail: 'no progress for 60 s' });
    }
    if (finished) break;
    next = current + 1;
  }
  const minCover = Number(arg('min-coverage') ?? 0);
  const expected = [
    ...STEP_KINDS.map((x) => `step:${x}`),
    ...TARGET_KINDS.map((x) => `target:${x}`),
    ...COND_KINDS.map((x) => `cond:${x}`),
    ...Object.keys(ITEM_STATS).map((x) => `itemStat:${x}`),
    ...GLOBAL_RULE_KINDS.map((x) => `global:${x}`),
    ...['energy', 'count', 'roll'].map((x) => `expr:${x}`),
    ...['attack', 'counter', 'neutral', 'item', 'energy'].map((x) => `type:${x}`),
    'behavior:builtin',
    'behavior:blocks',
    'behavior:none',
  ];
  const thin = minCover ? expected.filter((k) => (cover.get(k) ?? 0) < minCover).map((k) => `${k}=${cover.get(k) ?? 0}`) : [];
  for (const t of thin) findings.push({ seed: start, applied: [], kind: 'coverage', detail: `${t} accepted packs, under ${minCover}` });
  const worst = (k: 'validateMs' | 'estimateMs' | 'gameMs' | 'aiMaxMs') => {
    const w = results.reduce((a, b) => (b[k] > a[k] ? b : a), results[0]);
    return { ms: Math.round(w[k]), seed: w.seed };
  };
  const byFinding = new Map<string, { n: number; seeds: number[]; sample: string }>();
  for (const f of findings) {
    const e = byFinding.get(f.kind) ?? { n: 0, seeds: [], sample: f.detail };
    e.n++;
    if (e.seeds.length < 5) e.seeds.push(f.seed);
    byFinding.set(f.kind, e);
  }
  const report = {
    date: new Date().toISOString().slice(0, 10),
    packs: results.length,
    valid: results.length - hostile,
    hostile,
    accepted,
    acceptedHostile,
    acceptRate: +(accepted / Math.max(1, results.length)).toFixed(3),
    smoked,
    worst: { validate: worst('validateMs'), estimate: worst('estimateMs'), game: worst('gameMs'), aiDecision: worst('aiMaxMs') },
    heapMaxMb: Math.round(heapMax),
    hangs,
    findings: Object.fromEntries(byFinding),
    topRefusals: [...issueCounts].sort((a, b) => b[1] - a[1]).slice(0, 12),
    coverage: Object.fromEntries([...cover].sort()),
    elapsedS: Math.round((performance.now() - t00) / 1000),
  };
  console.log(JSON.stringify(report, null, 2));
  const out = arg('json');
  if (out) writeFileSync(out, JSON.stringify({ ...report, allFindings: findings.slice(0, 500) }, null, 2));
  if (arg('server')) {
    const { serverFuzz } = await import('./card-fuzz/server.js');
    const sr = await serverFuzz(Number(arg('server')), start);
    console.log(JSON.stringify({ server: sr }, null, 2));
    if (sr.findings.length) process.exitCode = 1;
  }
  if (findings.length) process.exitCode = 1;
}

if (isMainThread) void main();
