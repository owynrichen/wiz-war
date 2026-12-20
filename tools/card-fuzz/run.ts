// The fuzzer's per-case pipeline (specs/021 WS2): see tools/card-fuzz.ts for the command line.
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import {
  CARD_DEFS,
  INTERPRETER,
  LIMITS,
  allSteps,
  abilitiesOf,
  applyActionMut,
  blocksText,
  listActions,
  newGame,
  packTextIssues,
  textIssue,
  powerWarning,
  powerScore,
  releaseCustomCards,
  scopePack,
  validatePack,
  type CustomPack,
  type GameState,
} from '../../packages/engine/src/index.js';
import { chooseAction } from '../../packages/ai/src/index.js';
import { PackStore } from '../../packages/server/src/packs.js';
import { genPack, mutate, rng } from './gen.js';

process.env.LOG_LEVEL ??= 'error';

export interface CaseResult {
  seed: number;
  class: 'valid' | 'hostile';
  applied: string[];
  bytes: number;
  accepted: boolean;
  issues: string[];
  validateMs: number;
  estimateMs: number;
  gameMs: number;
  aiMaxMs: number;
  aiBudgetMs: number;
  actions: number;
  findings: { kind: string; detail: string }[];
  coverage: string[];
}

const AI_BUDGET_MS = 100;
/** slack over the AI's wall-clock budget before it counts as a breach (one simulation may overrun it) */
const AI_SLACK_MS = 400;
const MAX_ACTIONS = 260;

function coverageOf(p: CustomPack): string[] {
  const out = new Set<string>();
  for (const c of p.cards) {
    out.add(`type:${c.type}`);
    out.add(`behavior:${c.behavior.kind}`);
    if (c.energyKind) out.add(`energyKind:${c.energyKind}`);
    if (c.fx) out.add('fx');
    if (c.behavior.kind !== 'blocks') continue;
    const b = c.behavior;
    for (const a of abilitiesOf(b)) {
      out.add(`target:${a.target.kind}`);
      for (const s of allSteps(a.steps)) {
        out.add(`step:${s.do}`);
        const e = (s as { amount?: unknown; distance?: unknown }).amount ?? (s as { distance?: unknown }).distance;
        if (e && typeof e === 'object') out.add(`expr:${Object.keys(e)[0]}`);
        if (s.do === 'if') out.add(`cond:${Object.keys(s.cond)[0]}`);
        if (s.do === 'global') for (const g of s.rules) out.add(`global:${g.rule}`);
      }
    }
    for (const m of b.item?.modifiers ?? []) out.add(`itemStat:${m.stat}`);
  }
  return [...out];
}

function stateBrief(s: GameState, pid: string): string {
  const p = s.players.find((x) => x.id === pid);
  const d = (id: string) => (CARD_DEFS[s.cards[id]?.defId]?.name ?? id) + (CARD_DEFS[s.cards[id]?.defId]?.custom ? '*' : '');
  return JSON.stringify({
    hand: p?.hand.map(d),
    items: (p as unknown as { items?: string[] })?.items?.map(d),
    pending: s.pending[0],
    effects: s.effects?.map((e) => `${e.defId ?? ''}:${JSON.stringify(e.data ?? {})}`).slice(0, 6),
  }).slice(0, 700);
}

/** Play one match with the pack's cards dealt to the hands; the AI picks most moves, a seeded sampler the rest. */
function smoke(pack: CustomPack, seed: number, r: ReturnType<typeof rng>, res: CaseResult) {
  const players = 2 + (seed % 3);
  const scoped = scopePack(pack, `fuzz-${seed}`);
  const mode = seed % 2 ? 'addToDeck' : 'replaceSchool';
  let s: GameState;
  try {
    s = newGame({ seed, side: seed % 2 ? 'A' : 'B', players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}` })), customCards: { pack: scoped, mode } });
  } catch (e) {
    res.findings.push({ kind: 'engine-crash', detail: `newGame threw: ${(e as Error).message}` });
    return;
  }
  const ids = scoped.cards.map((c) => c.id);
  try {
    // deal the custom cards: one of each to the active player, so something of the pack is played
    const p0 = s.players[0];
    let n = 0;
    for (const id of ids) {
      if (!CARD_DEFS[id]) {
        res.findings.push({ kind: 'engine-crash', detail: `card ${id} not installed` });
        continue;
      }
      const cid = `fz${seed}-${n++}`;
      s.cards[cid] = { id: cid, defId: id };
      p0.hand.push(cid);
    }
    for (const p of s.players) s.turnsTaken[p.id] = 2;
    let stuck = 0;
    const trail: string[] = [];
    for (let step = 0; step < MAX_ACTIONS && !s.winner; step++) {
      const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
      const acts = listActions(s, pid);
      if (!acts.length) {
        if (++stuck > 3) {
          res.findings.push({ kind: 'stuck', detail: `no legal action for ${pid} (phase ${s.turn.phase}, pending ${s.pending[0]?.kind ?? '-'})` });
          return;
        }
        continue;
      }
      stuck = 0;
      {
        // the server applies actions to a copy of the state (applyAction clones): both must list the same
        const a1 = JSON.stringify(acts.map((x) => x.action));
        const a2 = JSON.stringify(listActions(structuredClone(s), pid).map((x) => x.action));
        if (a1 !== a2) {
          if (process.env.FUZZ_DUMP) writeFileSync(process.env.FUZZ_DUMP, JSON.stringify({ before: structuredClone(s), pid, action: acts[0].action, pack: scoped }));
          res.findings.push({ kind: 'clone-divergence', detail: `listActions differs on a structuredClone of the state at step ${step} (${acts.length} vs ${JSON.parse(a2).length} actions)` });
          return;
        }
      }
      let action;
      const t0 = performance.now();
      if (r.chance(0.6)) {
        const custom = acts.filter(
          (a) => JSON.stringify(a.action).includes('"u-') || ((a.action as { cardId?: string }).cardId && ids.includes(s.cards[(a.action as { cardId: string }).cardId]?.defId)),
        );
        action = (custom.length && r.chance(0.7) ? r.pick(custom) : r.pick(acts)).action;
      } else {
        const snap = step % 4 === 0 ? JSON.stringify(s) : null;
        action = chooseAction(s, pid, { style: r.pick(['casual', 'tactical', 'competitive'] as const), seed: seed + step, budgetMs: AI_BUDGET_MS }) ?? r.pick(acts).action;
        if (snap !== null && JSON.stringify(s) !== snap) {
          res.findings.push({ kind: 'ai-mutated-state', detail: `the AI's decision changed the real state at step ${step}` });
          return;
        }
        const ms = performance.now() - t0;
        res.aiMaxMs = Math.max(res.aiMaxMs, ms);
        if (ms > AI_BUDGET_MS + AI_SLACK_MS) res.findings.push({ kind: 'ai-budget', detail: `decision took ${ms.toFixed(0)} ms (budget ${AI_BUDGET_MS})` });
      }
      const brief = (a: unknown) => JSON.stringify(a).slice(0, 120);
      trail.push(
        `${pid} ${brief(action)} [hand ${s.players.find((x) => x.id === pid)?.hand.length}, pending ${s.pending[0]?.kind ?? '-'}${s.pending[0] && 'count' in s.pending[0] ? ' ' + s.pending[0].count : ''}]`,
      );
      if (trail.length > 6) trail.shift();
      const before = process.env.FUZZ_DUMP ? structuredClone(s) : null;
      try {
        applyActionMut(s, { playerId: pid, action });
        res.actions++;
        const pd = s.pending[0];
        if (pd?.kind === 'discardToLimit' && pd.count > (s.players.find((x) => x.id === pd.playerId)?.hand.length ?? 0)) {
          if (before) writeFileSync(process.env.FUZZ_DUMP!, JSON.stringify({ before, pid, action, pack: scoped }));
          res.findings.push({
            kind: 'pending-discard-exceeds-hand',
            detail: `count ${pd.count} > hand after ${brief(action)}\n  trail: ${trail.join('\n         ')}\n  state: ${stateBrief(s, pd.playerId)}`,
          });
          return;
        }
      } catch (e) {
        // a listed action that the engine refuses is an oracle failure (WS1's territory, but custom cards cause it here)
        const msg = (e as Error).message ?? String(e);
        if (before) writeFileSync(process.env.FUZZ_DUMP!, JSON.stringify({ before, pid, action, pack: scoped }));
        res.findings.push({
          kind: 'listed-action-refused',
          detail: `${JSON.stringify(action).slice(0, 200)} -> ${msg.slice(0, 160)}\n  trail: ${trail.join('\n         ')}\n  state: ${stateBrief(s, pid)}`,
        });
        return;
      }
    }
  } catch (e) {
    res.findings.push({ kind: 'engine-crash', detail: `${(e as Error).name}: ${(e as Error).message}\n${((e as Error).stack ?? '').split('\n').slice(1, 4).join('\n')}` });
  } finally {
    releaseCustomCards(ids);
  }
}

export function runCase(seed: number, games: number, doSmoke: boolean, phase: (p: string) => void = () => {}): CaseResult {
  phase('generate');
  const r = rng(seed * 7919 + 13);
  const hostile = r.chance(0.55);
  const res: CaseResult = {
    seed,
    class: hostile ? 'hostile' : 'valid',
    applied: [],
    bytes: 0,
    accepted: false,
    issues: [],
    validateMs: 0,
    estimateMs: 0,
    gameMs: 0,
    aiMaxMs: 0,
    aiBudgetMs: AI_BUDGET_MS,
    actions: 0,
    findings: [],
    coverage: [],
  };
  const pack = genPack(r);
  let value: unknown = pack;
  if (hostile) ({ value, applied: res.applied } = mutate(pack, r));
  // the wire: only JSON arrives; a value that can't be serialised can't reach the server
  let text: string;
  try {
    text = JSON.stringify(value);
  } catch {
    text = '';
  }
  if (text === undefined) text = 'null';
  res.bytes = text.length;
  // what POST /api/packs does with the body: parse (capped at packBytes + 4096), then PackStore.publish
  let body: unknown = null;
  if (text && text.length <= LIMITS.packBytes + 4096) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  if (!body || typeof body !== 'object') {
    res.issues = ['unparsed'];
    return res;
  }
  phase('validate');
  const store = new PackStore(null, { secret: 'fuzz' });
  let t0 = performance.now();
  let pub: ReturnType<PackStore['publish']>;
  try {
    pub = store.publish(body as CustomPack, 'fuzz-guest', 'Fuzz');
  } catch (e) {
    res.findings.push({ kind: 'validator-throw', detail: `publish threw ${(e as Error).name}: ${(e as Error).message}`.slice(0, 300) });
    return res;
  }
  res.validateMs = performance.now() - t0;
  // the raw validators may throw (publish catches that); it still has to be a refusal, never a pass
  try {
    validatePack(body as CustomPack);
    if (Array.isArray((body as CustomPack).cards)) packTextIssues(body as CustomPack);
  } catch (e) {
    if (pub.ok) res.findings.push({ kind: 'validator-bypass', detail: `validators threw but publish accepted: ${(e as Error).message}`.slice(0, 300) });
    else res.findings.push({ kind: 'validator-throws-internally', detail: `${(e as Error).name}: ${(e as Error).message}`.slice(0, 160) });
  }
  if (res.validateMs > 250) {
    // a stall can be the machine (GC, another process): it counts only if the same body is slow again
    const again = [1, 2].map(() => {
      const t = performance.now();
      new PackStore(null, { secret: 'fuzz' }).publish(body as CustomPack, 'fuzz-guest', 'Fuzz');
      return performance.now() - t;
    });
    res.validateMs = Math.min(res.validateMs, ...again);
    if (res.validateMs > 250) {
      if (process.env.FUZZ_SLOW) writeFileSync(`${process.env.FUZZ_SLOW}/slow-${seed}.json`, text);
      res.findings.push({ kind: 'slow-validate', detail: `${res.validateMs.toFixed(0)} ms for ${res.bytes} bytes (three tries)` });
    }
  }
  if (!pub.ok) {
    res.issues = pub.issues.slice(0, 6).map((i) => i.key);
    return res;
  }
  res.accepted = true;
  // accepted: everything the bypass checks can say without running it
  const stored = store.get(pub.code);
  const sp = stored as unknown as CustomPack;
  const size = JSON.stringify({ ...sp, author: undefined, code: undefined, createdAt: undefined, warnings: undefined }).length;
  if (size > LIMITS.packBytes) res.findings.push({ kind: 'validator-bypass', detail: `accepted a pack of ${size} bytes (cap ${LIMITS.packBytes})` });
  if (sp.cards.length > LIMITS.packCards) res.findings.push({ kind: 'validator-bypass', detail: `accepted ${sp.cards.length} cards (cap ${LIMITS.packCards})` });
  if (sp.cards.some((c) => c.copies > LIMITS.copies || c.copies < 1)) res.findings.push({ kind: 'validator-bypass', detail: 'accepted copies out of range' });
  if (sp.interpreter > INTERPRETER) res.findings.push({ kind: 'validator-bypass', detail: `accepted interpreter ${sp.interpreter}` });
  const proto = {} as { polluted?: unknown; polluted2?: unknown };
  if (proto.polluted || proto.polluted2) res.findings.push({ kind: 'prototype-pollution', detail: 'Object.prototype was polluted' });
  // the text filter looks at the raw text: a link or word hidden by width, zero-width or format characters passes it
  for (const [where, v] of [
    ['name', sp.name],
    ['description', sp.description],
    ...sp.cards.flatMap((c, i) => [
      [`cards.${i}.name`, c.name],
      [`cards.${i}.text`, c.text],
    ]),
  ] as [string, string][]) {
    const folded = String(v)
      .normalize('NFKC')
      .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u00ad]/g, '');
    if (folded !== v && textIssue(folded)) res.findings.push({ kind: 'text-filter-bypass', detail: `${where}: ${JSON.stringify(String(v).slice(0, 60))}` });
  }
  res.coverage = coverageOf(sp);
  if (!doSmoke) return res;

  phase('estimate');
  t0 = performance.now();
  try {
    for (const c of sp.cards) {
      if (c.behavior.kind === 'blocks') {
        powerScore(c.behavior);
        powerWarning(c.behavior);
        blocksText(c.behavior);
      }
    }
  } catch (e) {
    res.findings.push({ kind: 'estimator-crash', detail: `${(e as Error).name}: ${(e as Error).message}`.slice(0, 300) });
  }
  res.estimateMs = performance.now() - t0;
  if (res.estimateMs > 250) res.findings.push({ kind: 'slow-estimate', detail: `${res.estimateMs.toFixed(0)} ms` });
  t0 = performance.now();
  phase('game');
  for (let g = 0; g < games; g++) smoke(sp, seed * 10 + g, rng(seed * 31 + g), res);
  res.gameMs = performance.now() - t0;
  if (res.gameMs > 20000) res.findings.push({ kind: 'slow-game', detail: `${(res.gameMs / 1000).toFixed(1)} s for ${games} games` });
  return res;
}
