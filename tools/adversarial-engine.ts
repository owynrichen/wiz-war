// WS1 engine adversarial run (specs/021-adversarial-hardening): seeded random and AI-vs-AI games across every
// expansion, option set, deck and player count, with the legality oracle on a sample of states, invariant, stuck and
// replay checks. Prints the seeds of anything it finds and writes findings.jsonl.
//   npx tsx tools/adversarial-engine.ts [--runs 200] [--seed 1] [--minutes 0] [--shard 0/1] [--oracle-every 20]
//     [--max-steps 6000] [--policy mixed|ai|random] [--out findings.jsonl] [--replays dir]
// Seed N plays the same game every time (config from `configFor`, policy by seed). Reproduce one: --seed N --runs 1.
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { replayMatch, type ReplayRecord } from '../packages/engine/src/index.js';
import { digest, playGame, type Finding } from './adversarial/engine-harness.js';

const arg = (k: string, d?: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const runs = Number(arg('runs', '200'));
const seed0 = Number(arg('seed', '1'));
const minutes = Number(arg('minutes', '0'));
const [shard, shards] = (arg('shard', '0/1') as string).split('/').map(Number);
const oracleEvery = Number(arg('oracle-every', '20'));
const maxSteps = Number(arg('max-steps', '6000'));
const policyArg = arg('policy', 'mixed');
const out = arg('out', 'findings.jsonl') as string;
const replays = arg('replays');
writeFileSync(out, '');

const findings: Finding[] = [];
const byClass: Record<string, number> = {};
const byLabel: Record<string, number> = {};
let games = 0;
let steps = 0;
let oracleStates = 0;
let oracleActions = 0;
let soft = 0;
let deepest = 0;
let finished = 0;
const t0 = Date.now();

// logs saved by an earlier release must replay to their recorded final-state hash
if (replays && existsSync(replays)) {
  for (const f of readdirSync(replays).filter((x) => x.endsWith('.json'))) {
    const rec = JSON.parse(readFileSync(join(replays, f), 'utf8')) as ReplayRecord & { finalDigest?: string };
    const r = replayMatch(rec);
    const bad = r.error ?? (rec.finalDigest && digest(r.state) !== rec.finalDigest ? `digest ${digest(r.state)} != ${rec.finalDigest}` : null);
    if (bad) {
      const fi: Finding = { seed: -1, label: f, class: 'replay', severity: 'P1', kind: 'old-replay', detail: bad, step: r.applied, config: rec.config };
      findings.push(fi);
      appendFileSync(out, JSON.stringify(fi) + '\n');
      console.log(`REPLAY ${f}: ${bad}`);
    }
  }
}

for (let i = 0; i < runs; i++) {
  if (minutes && Date.now() - t0 > minutes * 60_000) break;
  const seed = seed0 + i;
  // shard on seed/8: configFor and the policy use seed % 8 and % 4, so sharding on seed % n alone gave each shard two game families
  if (Math.floor(seed / 8) % shards !== shard) continue;
  const policy = policyArg === 'mixed' ? (seed % 4 === 0 ? 'random' : 'ai') : (policyArg as 'ai' | 'random');
  const r = playGame({ seed, policy, oracleEvery, maxSteps, slowMs: 2000 });
  games++;
  steps += r.steps;
  oracleStates += r.oracleStates;
  oracleActions += r.oracleActions;
  soft += r.softAccepted;
  deepest = Math.max(deepest, r.maxTurn);
  if (r.winner) finished++;
  byLabel[r.label] = (byLabel[r.label] ?? 0) + 1;
  for (const f of r.findings) {
    findings.push(f);
    byClass[`${f.class}/${f.kind}`] = (byClass[`${f.class}/${f.kind}`] ?? 0) + 1;
    const { actions, ...slim } = f;
    appendFileSync(out, JSON.stringify({ ...slim, policy, actionCount: actions?.length }) + '\n');
    console.log(`FINDING seed ${f.seed} (${f.label}, ${policy}) ${f.severity} ${f.class}/${f.kind} step ${f.step}: ${f.detail.split('\n')[0].slice(0, 220)}`);
  }
}
const sec = (Date.now() - t0) / 1000;
console.log(
  JSON.stringify({
    games,
    finished,
    steps,
    statesPerSecond: Math.round(steps / sec),
    oracleStates,
    oracleActions,
    softAccepted: soft,
    deepestTurn: deepest,
    findings: findings.length,
    byClass,
    byLabel,
    seconds: Math.round(sec),
    seeds: `${seed0}..${seed0 + runs - 1}`,
    shard: `${shard}/${shards}`,
  }),
);
process.exit(findings.some((f) => f.severity === 'P0' || f.severity === 'P1') ? 1 : 0);
