// WS1 engine adversarial harness (specs/021-adversarial-hardening): config generator, invariant checker, stuck
// detector, legality oracle and replay check, shared by tools/adversarial-engine.ts and the engine test.
import { createHash } from 'node:crypto';
import {
  applyActionMut,
  CARD_DEFS,
  EXPANSIONS,
  listActions,
  newGame,
  PLAYABLE_EXPANSION_SCHOOLS,
  replayMatch,
  RULES_VERSION,
  SELECTABLE_SCHOOLS,
  selectableSchools,
  withoutDieEvents,
  type Action,
  type ExpansionId,
  type GameState,
  type MatchConfig,
  type OptionalRules,
  type ReplayRecord,
} from '../../packages/engine/src/index.js';
import { chooseAction, type AIStyle } from '../../packages/ai/src/index.js';
import { validateAction } from '../../packages/host/src/validate.js';

export type FindingClass = 'crash' | 'stuck' | 'rules' | 'replay' | 'invariant';
export interface Finding {
  seed: number;
  label: string;
  class: FindingClass;
  /** severity guess; triage confirms */
  severity: 'P0' | 'P1' | 'P2' | 'P3';
  kind: string;
  detail: string;
  step: number;
  config: MatchConfig;
  actions?: { playerId: string; action: Action }[];
}

export const digest = (s: GameState) =>
  createHash('sha256')
    .update(JSON.stringify(withoutDieEvents(s)))
    .digest('hex')
    .slice(0, 16);
export const actorOf = (s: GameState) => s.pending[0]?.playerId ?? s.players[s.turn.active].id;

/** Small seeded PRNG (mulberry32), local so the harness does not depend on engine internals. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const OPTION_KEYS: (keyof OptionalRules)[] = [
  'unclutteredMinds',
  'heavyItems',
  'permanentCreations',
  'deadlyTreasures',
  'refillHand',
  'treasuresOnLair',
  'reattackAfterCounter',
  'teleportRule',
  'treasureHunters',
];
const ALL_EXPANSIONS: ExpansionId[] = ['malefic-curses', 'bestial-forces', 'classic-grimoire'];

/** The match for a seed: players, expansions, schools, options, deck, Custom Spellbook. Covers every combination over seeds. */
export function configFor(seed: number): { config: MatchConfig; label: string } {
  const r = rng(seed * 7919 + 13);
  const n = 2 + Math.floor(r() * 3);
  const kind = seed % 8;
  const players = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
  const options: OptionalRules = {};
  for (const k of OPTION_KEYS) if (r() < 0.25) (options as Record<string, boolean>)[k] = true;
  if (r() < 0.3) options.minotaurCharge = (['always', 'ask', 'never'] as const)[Math.floor(r() * 3)];
  const base = { seed, side: (seed % 2 ? 'A' : 'B') as 'A' | 'B', players, options };
  const shuffled = <T>(xs: T[]) => [...xs].sort(() => r() - 0.5);
  if (kind === 0) return { config: base, label: 'base' };
  if (kind === 1) return { config: { ...base, deck: 'ninth-edition', expansions: ['classic-grimoire'] }, label: 'ninth' };
  if (kind === 7 && n % 2 === 0) {
    const pool = shuffled([...SELECTABLE_SCHOOLS]);
    const half = n / 2;
    return {
      config: {
        ...base,
        spellbooks: {
          groups: [
            { players: players.slice(0, half).map((p) => p.id), cantrip: 'White Cantrip', schools: pool.slice(0, 3) },
            { players: players.slice(half).map((p) => p.id), cantrip: 'Black Cantrip', schools: pool.slice(3, 6) },
          ],
        },
      },
      label: 'spellbook',
    };
  }
  const exps: ExpansionId[] = kind === 2 ? [ALL_EXPANSIONS[0]] : kind === 3 ? [ALL_EXPANSIONS[1]] : kind === 4 ? [ALL_EXPANSIONS[2]] : ALL_EXPANSIONS;
  const pool = selectableSchools(exps);
  const own = exps.flatMap((e) => EXPANSIONS[e].filter((x) => PLAYABLE_EXPANSION_SCHOOLS.includes(x)));
  const schools = [...new Set([...shuffled(own).slice(0, 2), ...shuffled([...pool])])].slice(0, 3 + Math.floor(r() * 2));
  return { config: { ...base, expansions: exps, schools }, label: `exp:${exps.map((e) => e.split('-')[0]).join('+')}` };
}

/** Invariants that must hold in every state; returns the first break or null. */
export function invariantBreak(s: GameState): string | null {
  const total = Object.keys(s.cards).length;
  const exclusive = [...s.deck, ...s.discard, ...(s.groupDecks ?? []).flat(), ...s.players.flatMap((p) => p.hand)];
  const where = [...exclusive];
  for (const p of s.players) where.push(...p.items);
  for (const e of s.effects) where.push(e.cardId);
  for (const o of s.objects) if (o.cardId) where.push(o.cardId);
  const seen = new Set<string>();
  for (const id of where) {
    if (!s.cards[id]) return `unknown card ${id}`;
    seen.add(id);
  }
  if (new Set(exclusive).size !== exclusive.length) return 'a card is in two piles';
  if (!s.stack.length && !s.pending.length && seen.size !== total) return `card conservation: ${seen.size} placed of ${total}`;
  for (const p of s.players) {
    if (!Number.isInteger(p.life) || p.life > 20) return `${p.id} life ${p.life}`;
    // a wizard dying in the same action that ends the game is left at life <= 0 (nhll.1 finding, P2)
    if (p.alive && p.life <= 0 && !s.pending.length && !s.winner) return `${p.id} alive at life ${p.life}`;
    if (!s.board.squares[`${p.pos.x},${p.pos.y}`]) return `${p.id} off the board`;
    if (new Set(p.hand).size !== p.hand.length) return `${p.id} duplicate card in hand`;
  }
  if (new Set(s.treasures.map((t) => t.id)).size !== s.treasures.length) return 'duplicate treasure id';
  for (const t of s.treasures) {
    if (!!t.pos === !!t.carriedBy) return `treasure ${t.id} is both or neither`;
    if (t.carriedBy && (s.players.find((p) => p.id === t.carriedBy)?.treasure ?? s.creatures?.find((c) => c.id === t.carriedBy)?.carrying) !== t.id) return `treasure ${t.id} carrier mismatch`;
  }
  for (const p of s.players) if (p.treasure && s.treasures.find((t) => t.id === p.treasure)?.carriedBy !== p.id) return `${p.id} treasure mismatch`;
  for (const e of Object.values(s.board.edges)) if (!['open', 'wall', 'door'].includes(e.kind) || !(e.cracks >= 0)) return 'bad edge';
  for (const o of s.objects) if (!s.board.squares[`${o.pos.x},${o.pos.y}`]) return `object ${o.id} off the board`;
  const blocks = new Set<string>();
  for (const o of s.objects.filter((x) => x.kind === 'stone-block')) {
    const k = `${o.pos.x},${o.pos.y}`;
    if (blocks.has(k)) return `two stone blocks on ${k}`;
    blocks.add(k);
  }
  const t = s.turn;
  // movement is the speed minus what was used, so a speed drop mid-turn (Shrink, Gnome Form) can take it below zero (wiz-war-nhll.1 finding, P3)
  if (!Number.isFinite(t.movement) || t.movement < -10) return `turn.movement = ${t.movement}`;
  for (const k of ['baseSpeed', 'attacks'] as const) if (!Number.isFinite(t[k]) || t[k] < 0) return `turn.${k} = ${t[k]}`;
  if (s.pending.some((x) => !s.players.some((p) => p.id === x.playerId))) return 'pending decision for an unknown player';
  return null;
}

/** Actions that must never be accepted, derived from the legal list. `hard` mutations are clearly illegal. */
export function mutations(s: GameState, pid: string, listed: { action: Action }[], r: () => number): { why: string; hard: boolean; env: { playerId: string; action: Action } }[] {
  const out: { why: string; hard: boolean; env: { playerId: string; action: Action } }[] = [];
  const others = s.players.filter((p) => p.id !== pid);
  const sample = listed.length ? listed[Math.floor(r() * listed.length)].action : ({ type: 'endMoveCast' } as Action);
  const other = others[Math.floor(r() * others.length)];
  if (other && sample.type !== 'concede') out.push({ why: 'wrong player', hard: true, env: { playerId: other.id, action: sample } });
  out.push({ why: 'stale card id', hard: true, env: { playerId: pid, action: { type: 'boost', cardId: 'zz-gone' } } });
  out.push({ why: 'stale card id', hard: true, env: { playerId: pid, action: { type: 'cast', cardId: 'zz-gone', target: { kind: 'none' } } } });
  out.push({ why: 'stale effect id', hard: true, env: { playerId: pid, action: { type: 'endEffect', effectId: 'zz-gone' } } });
  out.push({ why: 'stale creature', hard: true, env: { playerId: pid, action: { type: 'activateCreature', creatureId: 'zz-gone' } } });
  for (const count of [-1, 99]) out.push({ why: `draw count ${count}`, hard: true, env: { playerId: pid, action: { type: 'draw', count } } });
  out.push({ why: 'discard duplicates', hard: true, env: { playerId: pid, action: { type: 'discard', cardIds: ['zz-gone', 'zz-gone'] } } });
  const card = sample.type === 'cast' || sample.type === 'useItem' || sample.type === 'boost' ? sample.cardId : undefined;
  // casting an item just readies it: target and energy fields are ignored by design
  if (card && (sample.type === 'cast' || sample.type === 'useItem') && !(sample.type === 'cast' && s.cards[card] && CARD_DEFS[s.cards[card].defId]?.type === 'item')) {
    out.push({ why: 'stale target', hard: false, env: { playerId: pid, action: { ...sample, target: { kind: 'object', objectId: 'zz-gone' } } as Action } });
    out.push({ why: 'stale energy card', hard: true, env: { playerId: pid, action: { ...sample, energyCardIds: ['zz-gone'] } as Action } });
    out.push({ why: 'energy card twice', hard: false, env: { playerId: pid, action: { ...sample, energyCardIds: [card] } as Action } });
    out.push({ why: 'out-of-board target', hard: false, env: { playerId: pid, action: { ...sample, target: { kind: 'square', pos: { x: 999, y: -999 } } } as Action } });
  }
  // an action type that is not listed right now (wrong phase), with its first listed shape if any
  const types = new Set(listed.map((l) => l.action.type));
  for (const probe of [{ type: 'endMoveCast' }, { type: 'move', dir: 'N' }, { type: 'draw', count: 2 }, { type: 'punch', target: { kind: 'self' } }] as Action[]) {
    if (!types.has(probe.type)) out.push({ why: `unlisted ${probe.type}`, hard: false, env: { playerId: pid, action: probe } });
  }
  return out;
}

export interface OracleResult {
  listed: number;
  rejectedChecked: number;
  problems: { kind: string; detail: string; severity: Finding['severity']; cls: FindingClass }[];
  softAccepted: number;
}

/** The legality oracle at one state: every listed action applies and keeps the invariants; mutated, unlisted ones are rejected and change nothing. */
export function oracle(s: GameState, pid: string, r: () => number, maxListed = 40): OracleResult {
  const res: OracleResult = { listed: 0, rejectedChecked: 0, problems: [], softAccepted: 0 };
  const listed = listActions(s, pid);
  const before = digest(s);
  const pick = listed.length <= maxListed ? listed : [...listed].sort(() => r() - 0.5).slice(0, maxListed);
  for (const l of pick) {
    res.listed++;
    const c = structuredClone(s);
    try {
      applyActionMut(c, { playerId: pid, action: l.action });
    } catch (e) {
      res.problems.push({ kind: 'listed-rejected', detail: `${l.label} (${JSON.stringify(l.action)}): ${(e as Error).message}`, severity: 'P1', cls: 'rules' });
      continue;
    }
    const bad = invariantBreak(c);
    if (bad) res.problems.push({ kind: 'listed-invariant', detail: `${l.label}: ${bad}`, severity: 'P1', cls: 'invariant' });
  }
  for (const mu of mutations(s, pid, listed, r)) {
    res.rejectedChecked++;
    const c = structuredClone(s);
    const d0 = digest(c);
    // the server validates the shape of every action first (packages/host/src/validate.ts); only what passes reaches the engine
    let env = mu.env;
    try {
      env = { playerId: mu.env.playerId, action: validateAction(JSON.parse(JSON.stringify(mu.env.action))) as unknown as Action };
    } catch {
      continue;
    }
    try {
      applyActionMut(c, env);
    } catch (e) {
      const name = (e as Error).constructor.name;
      if (name !== 'RuleError') {
        const changed = digest(c) !== d0;
        res.problems.push({ kind: changed ? 'reject-crash-mutated' : 'reject-crash', detail: `${mu.why}: ${name}: ${(e as Error).message}`, severity: changed ? 'P1' : 'P3', cls: 'crash' });
      } else if (digest(c) !== d0) res.problems.push({ kind: 'reject-mutated', detail: `${mu.why}: state changed before the rejection`, severity: 'P1', cls: 'rules' });
      continue;
    }
    if (mu.hard) res.problems.push({ kind: 'illegal-accepted', detail: `${mu.why}: ${JSON.stringify(mu.env)}`, severity: 'P1', cls: 'rules' });
    else {
      res.softAccepted++;
      if (!listed.some((l) => JSON.stringify(l.action) === JSON.stringify(mu.env.action)))
        res.problems.push({ kind: 'unlisted-accepted', detail: `${mu.why}: ${JSON.stringify(mu.env.action)}`, severity: 'P2', cls: 'rules' });
    }
  }
  if (digest(s) !== before) res.problems.push({ kind: 'oracle-mutated-input', detail: 'listActions or a clone changed the source state', severity: 'P1', cls: 'rules' });
  return res;
}

export interface GameOptions {
  seed: number;
  policy: 'ai' | 'random';
  /** oracle on 1 in N states (0 = off) */
  oracleEvery: number;
  maxSteps: number;
  /** per-action time that counts as a stall finding, ms */
  slowMs?: number;
}
export interface GameResult {
  label: string;
  steps: number;
  turns: number;
  winner: string | null;
  findings: Finding[];
  oracleStates: number;
  oracleActions: number;
  softAccepted: number;
  maxTurn: number;
}

const STYLES: AIStyle[] = ['casual', 'tactical', 'competitive'];

export function playGame(o: GameOptions): GameResult {
  const { config, label } = configFor(o.seed);
  const findings: Finding[] = [];
  const actions: { playerId: string; action: Action }[] = [];
  const res: GameResult = { label, steps: 0, turns: 0, winner: null, findings, oracleStates: 0, oracleActions: 0, softAccepted: 0, maxTurn: 0 };
  const seenKinds = new Set<string>();
  const add = (f: Omit<Finding, 'seed' | 'label' | 'config' | 'step' | 'actions'>) => {
    const key = `${f.class}/${f.kind}/${f.detail.split(':')[0]}`;
    if (seenKinds.has(key)) return;
    seenKinds.add(key);
    findings.push({ ...f, seed: o.seed, label, config, step: res.steps, actions: actions.length <= 600 ? [...actions] : undefined });
  };
  let s: GameState;
  try {
    s = newGame(config);
  } catch (e) {
    add({ class: 'crash', severity: 'P1', kind: 'newGame', detail: String((e as Error).stack ?? e).slice(0, 600) });
    return res;
  }
  const r = rng(o.seed ^ 0x5eed);
  // the oracle has its own stream: the game's moves do not depend on whether it runs
  const ro = rng(o.seed ^ 0x0acc1e);
  const lastDigest = new Map<string, number>();
  while (!s.winner && res.steps < o.maxSteps) {
    const pid = actorOf(s);
    let action: Action | null;
    try {
      if (o.policy === 'ai') {
        const i = Number(pid.slice(1));
        action = chooseAction(s, pid, { style: STYLES[(o.seed + i) % 3], seed: o.seed * 31 + i });
      } else {
        const acts = listActions(s, pid);
        action = acts.length ? acts[Math.floor(r() * acts.length)].action : null;
      }
    } catch (e) {
      add({ class: 'crash', severity: 'P1', kind: 'policy-crash', detail: String((e as Error).stack ?? e).slice(0, 600) });
      break;
    }
    if (!action) {
      add({ class: 'stuck', severity: 'P1', kind: 'no-action', detail: `no action for ${pid}; pending ${JSON.stringify(s.pending)}, phase ${s.turn.phase}, turn ${s.turn.number}` });
      break;
    }
    if (o.oracleEvery && ro() < 1 / o.oracleEvery) {
      try {
        const or = oracle(s, pid, ro);
        res.oracleStates++;
        res.oracleActions += or.listed + or.rejectedChecked;
        res.softAccepted += or.softAccepted;
        for (const p of or.problems.slice(0, 5)) add({ class: p.cls, severity: p.severity, kind: p.kind, detail: p.detail });
      } catch (e) {
        add({ class: 'crash', severity: 'P1', kind: 'oracle-crash', detail: String((e as Error).stack ?? e).slice(0, 600) });
      }
    }
    const turnBefore = s.turn.number;
    const t0 = performance.now();
    try {
      applyActionMut(s, { playerId: pid, action });
    } catch (e) {
      add({
        class: 'crash',
        severity: 'P1',
        kind: (e as Error).constructor.name === 'RuleError' ? 'chosen-action-rejected' : 'apply-crash',
        detail: `${JSON.stringify(action)}: ${String((e as Error).stack ?? e).slice(0, 500)}`,
      });
      break;
    }
    actions.push({ playerId: pid, action });
    const ms = performance.now() - t0;
    if (o.slowMs && ms > o.slowMs) add({ class: 'stuck', severity: 'P2', kind: 'slow-action', detail: `${ms.toFixed(0)} ms for ${JSON.stringify(action).slice(0, 200)}` });
    res.steps++;
    const bad = invariantBreak(s);
    if (bad) {
      add({ class: 'invariant', severity: 'P1', kind: 'invariant', detail: bad });
      break;
    }
    if (s.turn.number !== turnBefore && (s.stack.length || (s.pending.length && s.pending[0].kind === 'respond')) && !s.winner) {
      add({ class: 'invariant', severity: 'P2', kind: 'frame-at-turn-end', detail: `turn ${turnBefore} -> ${s.turn.number} with ${s.stack.length} frames, pending ${s.pending[0]?.kind}` });
      break;
    }
    // a state repeating many times in a row (the same digest after a no-op loop) is a stall
    if (res.steps % 50 === 0) {
      const d = digest(s);
      const n = (lastDigest.get(d) ?? 0) + 1;
      lastDigest.set(d, n);
      if (n >= 3) {
        add({ class: 'stuck', severity: 'P1', kind: 'state-loop', detail: `state repeated ${n} times at step ${res.steps}` });
        break;
      }
    }
  }
  res.turns = s.turn.number;
  res.maxTurn = s.turn.number;
  res.winner = s.winner ? String(s.winner) : null;
  if (!s.winner && res.steps >= o.maxSteps && o.policy === 'ai') add({ class: 'stuck', severity: 'P3', kind: 'no-winner', detail: `no winner after ${res.steps} steps, turn ${s.turn.number}` });
  // replay: the recorded log from the seed must end in the same state
  if (!findings.some((f) => f.class === 'crash')) {
    const rec: ReplayRecord = {
      format: 'wizwar-replay',
      version: 1,
      id: `adv-${o.seed}`,
      name: `adv ${o.seed}`,
      serverVersion: 'adversarial',
      rulesVersion: RULES_VERSION,
      createdAt: 0,
      config,
      seats: config.players.map((p) => ({ playerId: p.id, name: p.name, kind: 'ai' as const })),
      actions,
      winner: s.winner ? String(s.winner) : null,
    };
    try {
      const rp = replayMatch(rec);
      if (rp.error) add({ class: 'replay', severity: 'P1', kind: 'replay-error', detail: rp.error });
      else if (digest(rp.state) !== digest(s))
        add({ class: 'replay', severity: 'P1', kind: 'replay-mismatch', detail: `live ${digest(s)} vs replay ${digest(rp.state)} after ${actions.length} actions` });
    } catch (e) {
      add({ class: 'replay', severity: 'P1', kind: 'replay-crash', detail: String((e as Error).stack ?? e).slice(0, 400) });
    }
  }
  return res;
}
