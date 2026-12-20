import {
  applyActionMut,
  canSee,
  CARD_DEFS,
  listActions,
  posKey,
  victoryPoints,
  type Action,
  type BoardState,
  type Dir,
  type GameState,
  type LegalAction,
  type PlayerId,
  type Pos,
  type Target,
  type PlayerState,
} from '@wizwar/engine';
import { rulesSeq, step } from '@wizwar/engine';
import { creaturePlanStep, creatureValue, playActivation } from './creatures.js';

export type AIStyle = 'casual' | 'tactical' | 'competitive';

export const AI_STYLES: { id: AIStyle; name: string; description: string }[] = [
  { id: 'casual', name: 'Casual', description: 'Plays loosely, often picks random moves.' },
  { id: 'tactical', name: 'Tactical', description: 'Weighs every option, values survival and treasure.' },
  { id: 'competitive', name: 'Competitive', description: 'Aggressive and careful: hunts weak wizards, always counters.' },
];

export interface Weights {
  vp: number;
  life: number;
  enemyLife: number;
  dist: number;
  hand: number;
  random: number;
  exposure: number;
  counterChance: number;
  /** within-turn lookahead: how many of the best first actions get follow-ups searched (0 = one action ahead) */
  beam: number;
  /** plan from a belief state (shuffled unknown cards, guessed traps and dice) instead of the true state */
  honest: boolean;
  /** discount casts and item uses by the chance an enemy counters them */
  counterModel: boolean;
  /** extra weight on the leading enemy's progress (VP and a carried treasure near its home) */
  threat: number;
}

export const WEIGHTS: Record<AIStyle, Weights> = {
  casual: { vp: 150, life: 2, enemyLife: 1, dist: 3, hand: 1, random: 0.45, exposure: 0, counterChance: 0.5, beam: 0, honest: false, counterModel: false, threat: 0 },
  tactical: { vp: 200, life: 4, enemyLife: 2.5, dist: 5, hand: 2, random: 0, exposure: 1.5, counterChance: 1, beam: 0, honest: false, counterModel: false, threat: 0 },
  competitive: { vp: 220, life: 5, enemyLife: 7, dist: 6, hand: 2, random: 0, exposure: 3, counterChance: 1, beam: 3, honest: true, counterModel: true, threat: 40 },
};

/** Small deterministic PRNG for AI decisions. */
function rand(state: { r: number }): number {
  let t = (state.r = (state.r + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Path cost of entering a hex square, roughly its expected harm in life points. */
const HEX_COST: Record<string, number> = { 'hex-of-pain': 4, 'hex-of-lethargy': 4, 'hex-of-amnesia': 3, 'hex-of-teleportation': 3 };

/** Value of my hexes: worth most guarding my treasures and home, where enemies must walk. */
function hexValue(s: GameState, meId: PlayerId): number {
  let v = 0;
  const guard = [s.board.homes[meId], ...s.treasures.filter((t) => t.ownerId === meId && t.pos).map((t) => t.pos!)];
  for (const e of s.effects) {
    if (e.casterId !== meId || !e.data?.hex || e.target.kind !== 'square') continue;
    const p = e.target.pos;
    const near = Math.min(...guard.map((g) => Math.abs(g.x - p.x) + Math.abs(g.y - p.y)));
    // right next to home it is on my own way in and out: worth little
    const home = s.board.homes[meId];
    const atDoor = Math.abs(home.x - p.x) + Math.abs(home.y - p.y) <= 1;
    v += atDoor ? 1 : 2 + Math.max(0, 4 - near) * 2;
  }
  return v;
}

/** Weighted path costs from a wizard's square (Dijkstra). Hazards and obstacles that could be
 * removed (locked doors, breakable walls, bushes) cost extra instead of being impassable, so the
 * AI always has a gradient toward its goal and values clearing the way. */
function distances(s: GameState, p: PlayerState): Map<string, number> {
  const dist = new Map<string, number>([[posKey(p.pos), 0]]);
  const hazard = new Map<string, number>();
  for (const o of s.objects) {
    const k = posKey(o.pos);
    const c = o.kind === 'stone-block' ? 12 : o.kind === 'rosebush' || o.kind === 'tacks' || o.kind === 'boneyard' ? 3 : o.kind === 'thornbush' ? 4 : 0;
    hazard.set(k, (hazard.get(k) ?? 0) + c);
  }
  // hexes (Malefic Curses): every wizard who enters pays, the caster too (specs/013-malefic-curses)
  if (s.config.expansions)
    for (const e of s.effects) {
      const hex = e.data?.hex as string | undefined;
      if (!hex || e.target.kind !== 'square') continue;
      const k = posKey(e.target.pos);
      hazard.set(k, (hazard.get(k) ?? 0) + (HEX_COST[hex] ?? 3));
    }
  // Prismatic Mist (Chaos): a die-roll table, about 2 life's worth on each square
  if (s.config.expansions)
    for (const e of s.effects) {
      if (!e.data?.mist) continue;
      for (const q of e.data.squares as Pos[]) hazard.set(posKey(q), (hazard.get(posKey(q)) ?? 0) + 2);
    }
  const dirs: Dir[] = ['N', 'E', 'S', 'W'];
  // binary min-heap of [cost, pos]
  const heap: [number, Pos][] = [[0, p.pos]];
  const push = (n: [number, Pos]) => {
    heap.push(n);
    for (let i = heap.length - 1; i > 0;) {
      const j = (i - 1) >> 1;
      if (heap[j][0] <= heap[i][0]) break;
      [heap[i], heap[j]] = [heap[j], heap[i]];
      i = j;
    }
  };
  const pop = (): [number, Pos] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m], heap[i]];
        i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [d, q] = pop();
    if (d > (dist.get(posKey(q)) ?? Infinity) || d > 60) continue;
    for (const dir of dirs) {
      const st = step(s.board, q, dir);
      if (!st) continue;
      let cost = 1;
      for (const k of st.edges) {
        const e = s.board.edges[k];
        if (!e) continue;
        if (e.kind === 'wall') cost += e.maxCracks === null ? 1000 : 10;
        else if (e.kind === 'door' && e.homeOf !== p.id && !e.unlocked) cost += 6;
        if (e.overlay === 'fire') cost += 4;
      }
      if (cost >= 1000) continue;
      cost += hazard.get(posKey(st.to)) ?? 0;
      const k = posKey(st.to);
      const nd = d + cost;
      if (nd < (dist.get(k) ?? Infinity)) {
        dist.set(k, nd);
        push([nd, st.to]);
      }
    }
  }
  return dist;
}

function goalDistance(s: GameState, me: PlayerState): number {
  const dist = distances(s, me);
  const d = (p: Pos) => dist.get(posKey(p)) ?? 30;
  if (me.treasure) {
    const t = s.treasures.find((x) => x.id === me.treasure)!;
    if (t.ownerId !== me.id) return d(s.board.homes[me.id]);
  }
  let best = Infinity;
  if (!me.treasure)
    for (const t of s.treasures) {
      if (t.ownerId === me.id || t.carriedBy || !t.pos) continue;
      const owner = s.players.find((p) => p.id === t.ownerId)!;
      if (!owner.alive) continue;
      // treasure already scoring for me
      if (t.pos.x === s.board.homes[me.id].x && t.pos.y === s.board.homes[me.id].y) continue;
      // treasuresOnLair: a treasure still on its owner's Lair sits behind locked doors and the owner's guard, so
      // the AI weighs it a little further off and kills stay worth chasing
      const home = s.board.homes[t.ownerId];
      const onLair = s.options?.treasuresOnLair && t.pos.x === home.x && t.pos.y === home.y;
      best = Math.min(best, d(t.pos) + (onLair ? 3 : 0));
    }
  for (const e of s.players) {
    if (!e.alive || e.id === me.id) continue;
    const thief = e.treasure && s.treasures.find((t) => t.id === e.treasure)?.ownerId === me.id;
    if (thief || e.life <= 6) best = Math.min(best, d(e.pos) + 1);
    else best = Math.min(best, d(e.pos) + 6);
  }
  return best === Infinity ? 0 : best;
}

/** Own lying treasures in a straight, open line of sight from an enemy within 5 squares (Drag range in practice). */
function dragExposure(s: GameState, meId: PlayerId): number {
  let n = 0;
  for (const t of s.treasures) {
    if (t.ownerId !== meId || t.carriedBy || !t.pos) continue;
    const tp = t.pos;
    if (s.players.some((e) => e.alive && e.id !== meId && (e.pos.x === tp.x || e.pos.y === tp.y) && Math.abs(e.pos.x - tp.x) + Math.abs(e.pos.y - tp.y) <= 5 && canSee(s, e.pos, tp))) n++;
  }
  return n;
}

export function evaluate(s: GameState, meId: PlayerId, w: Weights): number {
  const me = s.players.find((p) => p.id === meId)!;
  if (s.winner === meId) return 1e6;
  if (s.winner) return -1e6;
  if (!me.alive) return -1e5;
  const enemies = s.players.filter((p) => p.alive && p.id !== meId);
  let score = 0;
  score += victoryPoints(s, me) * w.vp;
  score += me.life * w.life;
  for (const e of enemies) {
    score -= e.life * w.enemyLife;
    score -= victoryPoints(s, e) * w.vp * 0.8;
    score += e.stun * 4;
  }
  score -= enemies.length * 30;
  if (me.treasure && s.treasures.find((t) => t.id === me.treasure)?.ownerId !== meId) score += 70;
  // own treasures stolen
  for (const t of s.treasures) if (t.ownerId === meId && t.carriedBy && t.carriedBy !== meId) score -= 30;
  // Classic Grimoire's Drag pulls a lying treasure along a straight line of sight: an own treasure an enemy could pull
  // isn't quite safe (wiz-war-420k.16 follow-up; only in matches with the Grimoire, so other matches score as before)
  if (s.schools.includes('Grimoire')) score -= dragExposure(s, meId) * 4;
  const gd = goalDistance(s, me);
  score -= gd * w.dist;
  const active = s.players[s.turn.active]?.id === meId && s.turn.phase === 'moveCast';
  if (active) score += Math.min(s.turn.movement, gd) * 1.5;
  score += me.hand.length * w.hand + me.items.length * 3;
  score += s.effects.filter((e) => e.casterId === meId).length * 3;
  if (s.config.expansions) score += hexValue(s, meId);
  if (s.creatures?.length) score += creatureValue(s, meId);
  score -= me.stun * 6;
  if (w.threat) {
    let lead = 0;
    for (const e of enemies) {
      let prog = victoryPoints(s, e);
      const t = e.treasure && s.treasures.find((x) => x.id === e.treasure);
      if (t && t.ownerId !== e.id) {
        const h = s.board.homes[e.id];
        prog += 0.5 + 0.5 * Math.max(0, 1 - (Math.abs(h.x - e.pos.x) + Math.abs(h.y - e.pos.y)) / 16);
      }
      lead = Math.max(lead, prog);
    }
    score -= lead * w.threat;
  }
  if (w.exposure && me.life < 10) {
    const seen = enemies.filter((e) => canSee(s, e.pos, me.pos)).length;
    score -= seen * w.exposure * (10 - me.life);
  }
  return score;
}

/** A scratch copy of the state; the card table is shared (it never changes) and the log is dropped. */
function scratch(s: GameState): GameState {
  const { log: _log, cards, board, ...rest } = s;
  const c = structuredClone(rest) as GameState;
  c.log = [];
  c.cards = cards;
  // the board is most of the state's size; only its edges, sector rotations and homes ever change (and each square's
  // sector, when Swap Sectors is simulated: copying squares keeps that off the real board, wiz-war-nhll.1)
  const edges: BoardState['edges'] = {};
  for (const k in board.edges) {
    const e = board.edges[k];
    edges[k] = e.prev ? { ...e, prev: { ...e.prev } } : { ...e };
  }
  c.board = {
    ...board,
    squares: Object.fromEntries(Object.entries(board.squares).map(([k, v]) => [k, { ...v }])),
    edges,
    sectors: board.sectors.map((x) => ({ ...x })),
    homes: Object.fromEntries(Object.entries(board.homes).map(([k, v]) => [k, { ...v }])),
  };
  return c;
}

/** What `meId` can know, filled in with one guess (a determinization): the unknown cards (the deck and enemies'
 * hands) are shuffled and dealt back in the same counts, which of each enemy trap effect's tokens are real is
 * re-guessed, and the dice get a fresh seed. Planning on this instead of the true state means the AI can't see
 * hidden hands, the deck order, which traps are blanks, or future rolls. */
export function beliefState(s: GameState, meId: PlayerId, rs: { r: number }): GameState {
  const c = scratch(s);
  const enemies = c.players.filter((p) => p.id !== meId);
  const pool = [...c.deck, ...enemies.flatMap((p) => p.hand)];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand(rs) * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  let k = 0;
  for (const p of enemies) p.hand = p.hand.map(() => pool[k++]);
  c.deck = pool.slice(k);
  // Custom Spellbook: each group deck's order is unknown too
  if (c.groupDecks)
    c.groupDecks = c.groupDecks.map((d) => {
      const a = [...d];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rand(rs) * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    });
  const traps = new Map<string, NonNullable<GameState['objects']>>();
  for (const o of c.objects) {
    if (o.kind !== 'trap' || o.ownerId === meId || !o.effectId) continue;
    traps.set(o.effectId, [...(traps.get(o.effectId) ?? []), o]);
  }
  for (const group of traps.values()) {
    const real = group.filter((o) => o.data?.real).length;
    const order = group.map((o) => ({ o, r: rand(rs) })).sort((a, b) => a.r - b.r);
    order.forEach(({ o }, i) => (o.data = { ...o.data, real: i < real }));
  }
  c.rng = Math.floor(rand(rs) * 4294967296) >>> 0;
  return c;
}

interface SimResult {
  state: GameState;
  /** enemies who were asked to respond (and auto-passed) while holding cards: their hand sizes */
  responders: number[];
}

/** Apply an action to a scratch copy and auto-resolve other players' simple decisions. */
export function simulate(s: GameState, meId: PlayerId, action: Action): SimResult | null {
  const c = scratch(s);
  const responders: number[] = [];
  const settle = () => {
    for (let i = 0; i < 20 && c.pending.length && !c.winner; i++) {
      const d = c.pending[0];
      if (d.kind === 'respond') {
        const p = c.players.find((x) => x.id === d.playerId)!;
        if (d.playerId !== meId && p.hand.length) responders.push(p.hand.length);
        applyActionMut(c, { playerId: d.playerId, action: { type: 'respond', cardId: null } });
      } else if (d.kind === 'choice') applyActionMut(c, { playerId: d.playerId, action: { type: 'choose', optionIds: d.options.slice(0, d.min ?? d.pick ?? 1).map((o) => o.id) } });
      else if (d.kind === 'discardToLimit') {
        const p = c.players.find((x) => x.id === d.playerId)!;
        applyActionMut(c, { playerId: d.playerId, action: { type: 'discard', cardIds: p.hand.slice(0, d.count) } });
      }
    }
  };
  try {
    applyActionMut(c, { playerId: meId, action });
    settle();
    // a creature's activation is one compound action: its greedy plan is played out here
    if (action.type === 'activateCreature') playActivation(c, meId, settle);
  } catch {
    return null;
  }
  return { state: c, responders };
}

function cardValue(s: GameState, cardId: string): number {
  const def = CARD_DEFS[s.cards[cardId].defId];
  let v = def.energyValue ?? 0;
  if (def.type === 'attack') v += 4;
  if (def.type === 'counter') v += 3;
  if (def.type === 'item') v += 3;
  if (def.type === 'energy') v += 1;
  return v;
}

const MAX_CANDIDATES = 70;
/** follow-up candidates per searched line, and how many actions deep a line goes */
const FOLLOW_CANDIDATES = 16;
const DEPTH = 3;
/** simulations per decision, across the first ply and the follow-ups: keeps a decision well under the server's time
 * budget (see docs/architecture/ai.md) without reading a clock, so it stays deterministic */
const SIM_BUDGET = 120;

export interface AIContext {
  style: AIStyle;
  seed: number;
  /** optional wall-clock budget for one decision (the server sets it). Past it the search stops adding simulations
   * and returns its best so far, so a decision under load may differ from a replay of it; tests leave it unset. */
  budgetMs?: number;
}

/** targets tried per card (wizards first): spells like Boomstone list every wall in sight, and each costs a
 * simulation that has to validate the target */
const PER_CARD = 6;
const EDGE_TARGETS = 3;

/** Search context for one decision. */
interface Ctx {
  me: PlayerId;
  w: Weights;
  rs: { r: number };
  /** chance that one card in an enemy's hand is a counter, from the cards `me` can't see */
  counterRate: number;
  sims: number;
  deadline: number;
  /** deepest line searched (actions), and whether the budget cut the search short */
  depth: number;
  cut: boolean;
  /** simulations and first-ply candidates this decision may use (less in Grimoire matches, see below) */
  simBudget: number;
  candidates: number;
  follow: number;
}

/** Classic Grimoire matches offer more actions per turn (counters and conditional cards sit in bigger hands), at the
 * same cost per simulation; the search gets 80 % of the usual budget there, so a decision costs about what it does
 * in other matches (wiz-war-420k.17). Other matches keep the full budget, so their decisions don't change. */
const budgetFor = (s: GameState) => (s.schools.includes('Grimoire') ? 0.8 : 1);

/** Work done by the last decision that searched (for profiling: tools/ai-tournament.ts and the server's metrics). */
export const lastSearch = { sims: 0, depth: 0, cut: false };

/** Pick the next action for an AI-controlled player. Returns null when it is not this player's decision. */
export function chooseAction(real: GameState, meId: PlayerId, ai: AIContext): Action | null {
  const acts = listActions(real, meId);
  if (!acts.length) return null;
  const w = WEIGHTS[ai.style];
  // seeded on the rules' own events: the die events every roll adds (rng.ts) don't change the AI's choices
  const rs = { r: (ai.seed ^ (rulesSeq(real) * 2654435761)) >>> 0 };
  const me = real.players.find((p) => p.id === meId)!;
  const pend = real.pending[0];

  if (pend?.kind === 'discardToLimit') {
    const sorted = [...me.hand].sort((a, b) => cardValue(real, a) - cardValue(real, b));
    return { type: 'discard', cardIds: sorted.slice(0, pend.count) };
  }
  if (real.turn.phase === 'discardDraw' && !pend) {
    const draws = acts.filter((a) => a.kind === 'draw').map((a) => (a.action as any).count as number);
    const max = Math.max(...draws);
    // refillHand: the draw replaces whatever is discarded, so all the junk goes (not casual)
    if (real.options?.refillHand && !real.turn.flags.discarded && ai.style !== 'casual') {
      const junk = me.hand.filter((c) => cardValue(real, c) <= 2);
      if (junk.length) return { type: 'discard', cardIds: junk };
    }
    // discard junk first if the hand is full
    if (!real.turn.flags.discarded && max < 2 && me.hand.length > 3 && ai.style !== 'casual') {
      const junk = [...me.hand].sort((a, b) => cardValue(real, a) - cardValue(real, b))[0];
      if (cardValue(real, junk) <= 2) return { type: 'discard', cardIds: [junk] };
    }
    return { type: 'draw', count: max };
  }
  if (pend?.kind === 'choice' && (pend.pick ?? 1) > 1) {
    const sorted = [...pend.options].sort((a, b) => (real.cards[b.id] ? cardValue(real, b.id) : 0) - (real.cards[a.id] ? cardValue(real, a.id) : 0));
    return { type: 'choose', optionIds: sorted.slice(0, pend.pick ?? 1).map((o) => o.id) };
  }
  if (pend?.kind === 'respond') {
    const counters = acts.filter((a) => a.kind === 'counter');
    if (!counters.length || rand(rs) > w.counterChance) return { type: 'respond', cardId: null };
  }

  const s = w.honest ? beliefState(real, meId, rs) : real;
  const ctx: Ctx = {
    me: meId,
    w,
    rs,
    counterRate: w.counterModel ? counterRate(s, meId) : 0,
    sims: 0,
    depth: 0,
    cut: false,
    simBudget: Math.round(SIM_BUDGET * budgetFor(s)),
    candidates: Math.round(MAX_CANDIDATES * budgetFor(s)),
    follow: Math.round(FOLLOW_CANDIDATES * budgetFor(s)),
    deadline: ai.budgetMs ? performance.now() + ai.budgetMs : Infinity,
  };
  if (pend?.kind === 'choice') return bestBySim(s, ctx, acts, -Infinity, 0) ?? acts[0].action;
  if (pend?.kind === 'respond') return bestBySim(s, ctx, acts, -Infinity, 0) ?? { type: 'respond', cardId: null };
  // a creature acting: its greedy plan, unless a simulated creature attack spell (cast through it) does better
  if (real.turn.activation && !pend) {
    const plan = creaturePlanStep(real, meId);
    const casts = acts.filter((a) => a.kind === 'creatureCast');
    if (!casts.length) return plan;
    return bestBySim(s, ctx, [...casts, { action: plan, label: '', kind: 'plan' }], -Infinity, 0) ?? plan;
  }

  // Move and Cast
  // a creature acting: follow its plan (creatures.ts)

  // Casual directs its creatures greedily, without search
  if (ai.style === 'casual' && !pend) {
    const go = acts.find((a) => a.action.type === 'activateCreature');
    if (go) return go.action;
  }
  // anti-stall: explore more as a game drags on
  const explore = w.random + (s.turn.number > 300 ? 0.4 : s.turn.number > 120 ? 0.2 : 0);
  if (explore && rand(rs) < explore) {
    const nonEnd = acts.filter((a) => a.kind !== 'endPhase' && a.kind !== 'drop' && a.kind !== 'end');
    if (nonEnd.length && rand(rs) < 0.7) return nonEnd[Math.floor(rand(rs) * nonEnd.length)].action;
  }
  const best = bestBySim(
    s,
    ctx,
    acts.filter((a) => a.kind !== 'endPhase'),
    evaluate(s, meId, w) + 0.5,
    w.beam,
  );
  return best ?? { type: 'endMoveCast' };
}

function counterRate(s: GameState, meId: PlayerId): number {
  const unseen = [...s.deck, ...(s.groupDecks ?? []).flat(), ...s.players.filter((p) => p.id !== meId).flatMap((p) => p.hand)];
  if (!unseen.length) return 0;
  return unseen.filter((c) => CARD_DEFS[s.cards[c].defId].type === 'counter').length / unseen.length;
}

const out = (ctx: Ctx) => {
  if (ctx.sims < ctx.simBudget && performance.now() <= ctx.deadline) return false;
  ctx.cut = true;
  return true;
};

/** Keep every move, punch, pickup and pass, and sample the rest down to `max` (with `perCard`, at most that many
 * targets per card, wizard targets first). */
/** Classic Grimoire curtains (Wall of Shadow) can go on any border line in sight: only the few nearest an enemy are
 * worth simulating (wiz-war-420k.17). Other cards' casts are untouched, so base games decide as before. */
function capShadowLines(s: GameState, me: PlayerId, acts: LegalAction[]): LegalAction[] {
  const isShadow = (a: LegalAction) => a.kind === 'cast' && !!a.cardId && (a.action as { target?: { kind: string } }).target?.kind === 'edge' && s.cards[a.cardId]?.defId === 'grimoire-wall-of-shadow';
  const shadows = acts.filter(isShadow);
  if (shadows.length <= EDGE_TARGETS) return acts;
  const foes = s.players.filter((p) => p.alive && p.id !== me).map((p) => p.pos);
  const near = (a: LegalAction) => {
    const [kx, xy] = (a.action as { target: { key: string } }).target.key.split(':');
    const [x, y] = xy.split(',').map(Number);
    void kx;
    return Math.min(...foes.map((f) => Math.abs(f.x - x) + Math.abs(f.y - y)));
  };
  const keep = new Set(shadows.sort((a, b) => near(a) - near(b)).slice(0, EDGE_TARGETS));
  return capTeleportFoe(
    s,
    capSelfSpells(
      s,
      me,
      acts.filter((a) => !isShadow(a) || keep.has(a)),
    ),
  );
}

/** Power Run: only the biggest run that keeps 5 life; Swap Sectors: only swaps that move the AI's own sector or the
 * leader's (wiz-war-420k.17). */
function capSelfSpells(s: GameState, me: PlayerId, acts: LegalAction[]): LegalAction[] {
  const def = (a: LegalAction) => (a.kind === 'cast' && a.cardId ? s.cards[a.cardId]?.defId : undefined);
  const runs = acts.filter((a) => def(a) === 'grimoire-power-run');
  // a player-made card's swapSectors step counts as Swap Sectors (wiz-war-hyq5)
  const isSwap = (a: LegalAction) => def(a) === 'grimoire-swap-sectors' || (!!CARD_DEFS[def(a) ?? '']?.custom && typeof (a.action as { params?: { with?: number } }).params?.with === 'number');
  const swaps = acts.filter(isSwap);
  if (!runs.length && swaps.length <= 2) return acts;
  const life = s.players.find((p) => p.id === me)?.life ?? 0;
  const n = (a: LegalAction) => Number((a.action as { params?: { n?: number } }).params?.n ?? 0);
  const best = runs.filter((a) => life - n(a) >= 5 && !(a.action as { energyCardIds?: string[] }).energyCardIds?.length).sort((x, y) => n(y) - n(x))[0];
  const mySector = s.board.sectors.findIndex((x) => x.ownerId === me);
  const sector = (a: LegalAction) => [(a.action as { target: { index?: number } }).target.index, (a.action as { params?: { with?: number } }).params?.with];
  const okSwap = (a: LegalAction) => sector(a).includes(mySector);
  return acts.filter((a) => (def(a) === 'grimoire-power-run' ? a === best : isSwap(a) ? okSwap(a) : true));
}

/** Teleport Foe offers every square within its energy: per target, only the farthest few landings are simulated. */
const FOE_LANDINGS = 6;
function capTeleportFoe(s: GameState, acts: LegalAction[]): LegalAction[] {
  // and a player-made card's teleportTarget step (wiz-war-hyq5): its landings come the same way (params.to)
  const isTf = (a: LegalAction) => {
    const id = a.kind === 'cast' && a.cardId ? s.cards[a.cardId]?.defId : undefined;
    return !!id && (id === 'grimoire-teleport-foe' || (!!CARD_DEFS[id]?.custom && !!(a.action as { params?: { to?: Pos } }).params?.to));
  };
  if (acts.filter(isTf).length <= FOE_LANDINGS) return acts;
  const groups = new Map<string, LegalAction[]>();
  for (const a of acts.filter(isTf)) {
    const c = a.action as { target: Target; energyCardIds?: string[] };
    const k = JSON.stringify(c.target) + (c.energyCardIds ?? []).join(',');
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(a);
  }
  const keep = new Set<LegalAction>();
  for (const list of groups.values()) {
    const t = (list[0].action as { target: Target }).target;
    const at = t.kind === 'wizard' ? s.players.find((p) => p.id === t.playerId)?.pos : t.kind === 'creature' ? s.creatures?.find((c) => c.id === t.creatureId)?.pos : null;
    const far = (a: LegalAction) => {
      const to = (a.action as { params?: { to?: Pos } }).params?.to;
      return at && to ? Math.abs(to.x - at.x) + Math.abs(to.y - at.y) : 0;
    };
    for (const a of [...list].sort((x, y) => far(y) - far(x)).slice(0, FOE_LANDINGS)) keep.add(a);
  }
  return acts.filter((a) => !isTf(a) || keep.has(a));
}

function prune(acts: LegalAction[], max: number, rs: { r: number }, perCard = Infinity): LegalAction[] {
  if (acts.length <= max && perCard === Infinity) return acts;
  const core = acts.filter((a) => ['move', 'punch', 'pickup', 'pass', 'creature'].includes(a.kind));
  let rest = acts.filter((a) => !core.includes(a));
  if (perCard !== Infinity) {
    const seen = new Map<string, number>();
    const kind = (a: LegalAction) => (a.action as { target?: { kind: string } }).target?.kind;
    const target = (a: LegalAction) => (kind(a) === 'wizard' ? 0 : kind(a) === 'edge' ? 2 : 1);
    let edges = 0;
    rest = rest
      .map((a) => ({ a, k: target(a) + rand(rs) }))
      .sort((x, y) => x.k - y.k)
      .map((x) => x.a)
      .filter((a) => {
        // a cast at a wall is costly to simulate (the engine re-checks sight to every wall) and rarely the best move
        if (kind(a) === 'edge' && ++edges > EDGE_TARGETS) return false;
        if (!a.cardId) return true;
        const n = (seen.get(a.cardId) ?? 0) + 1;
        seen.set(a.cardId, n);
        return n <= perCard;
      });
  }
  if (core.length + rest.length <= max) return [...core, ...rest];
  const sample: LegalAction[] = [];
  while (sample.length < max - core.length && rest.length) sample.push(...rest.splice(Math.floor(rand(rs) * rest.length), 1));
  return [...core, ...sample];
}

/** Score of one simulated action, discounted by the chance an enemy who was asked to respond would have countered it
 * (then the card and its energy are spent for nothing). */
function scoreSim(base: number, r: SimResult, a: Action, ctx: Ctx): number {
  const sc = evaluate(r.state, ctx.me, ctx.w);
  if (!ctx.counterRate || !r.responders.length || (a.type !== 'cast' && a.type !== 'useItem') || Math.abs(sc) >= 1e5) return sc;
  let pass = 1;
  for (const h of r.responders) pass *= Math.pow(1 - ctx.counterRate, h);
  const p = Math.min(0.6, 1 - pass);
  const spent = 1 + (a.energyCardIds?.length ?? 0);
  const fizzle = base - spent * ctx.w.hand - (a.type === 'cast' ? 2 : 0);
  return (1 - p) * sc + p * fizzle;
}

/** Best action by lookahead. Every candidate is simulated one action ahead; with `beam`, the best `beam` lines that
 * leave it still my Move and Cast are extended greedily up to DEPTH actions, and a line is worth the best state along
 * it (the turn can end anywhere). The work is a fixed number of simulations, never a clock, so a decision replays
 * exactly. */
function bestBySim(s: GameState, ctx: Ctx, acts: LegalAction[], threshold: number, beam: number): Action | null {
  const base = evaluate(s, ctx.me, ctx.w);
  const scored: { a: Action; sc: number; st: GameState }[] = [];
  for (const a of prune(capShadowLines(s, ctx.me, acts), ctx.candidates, ctx.rs, ctx.w.beam ? PER_CARD : Infinity)) {
    if (performance.now() > ctx.deadline && scored.length) {
      ctx.cut = true;
      break;
    }
    const r = simulate(s, ctx.me, a.action);
    ctx.sims++;
    if (!r) continue;
    scored.push({ a: a.action, sc: scoreSim(base, r, a.action, ctx) + rand(ctx.rs) * 0.01, st: r.state });
  }
  if (beam) {
    scored.sort((x, y) => y.sc - x.sc);
    for (const line of scored.slice(0, beam)) line.sc = Math.max(line.sc, extend(line.st, ctx, line.sc, DEPTH - 1));
  }
  ctx.depth = Math.max(ctx.depth, scored.length ? 1 : 0);
  Object.assign(lastSearch, { sims: ctx.sims, depth: ctx.depth, cut: ctx.cut });
  let best: Action | null = null;
  let bestScore = threshold;
  for (const { a, sc } of scored)
    if (sc > bestScore) {
      bestScore = sc;
      best = a;
    }
  return best;
}

/** Greedy continuation of a line: the best follow-up's score, recursively. */
function extend(s: GameState, ctx: Ctx, here: number, depth: number): number {
  if (depth <= 0 || out(ctx) || s.winner || s.pending.length || s.turn.phase !== 'moveCast' || s.players[s.turn.active].id !== ctx.me) return -Infinity;
  // a creature's activation is searched at the first ply only (each one is a whole simulated plan)
  const acts = listActions(s, ctx.me).filter((a) => a.kind !== 'endPhase' && a.kind !== 'end' && a.kind !== 'creature');
  let best = -Infinity;
  let bestState: GameState | null = null;
  for (const a of prune(capShadowLines(s, ctx.me, acts), ctx.follow, ctx.rs, PER_CARD)) {
    if (out(ctx)) break;
    const r = simulate(s, ctx.me, a.action);
    ctx.sims++;
    if (!r) continue;
    const sc = scoreSim(here, r, a.action, ctx);
    if (sc > best) {
      best = sc;
      bestState = r.state;
    }
  }
  if (!bestState) return -Infinity;
  ctx.depth = Math.max(ctx.depth, DEPTH - depth + 1);
  return Math.max(best, extend(bestState, ctx, best, depth - 1));
}

/** Custom Spellbook draft (specs/015): the AI's pick among the schools still free. It wants attacks and counters,
 * and a school its group hasn't got the like of; ties go by the seed (deterministic). */
export function draftSchool(free: string[], mine: string[], seed: number): string {
  const rs = { r: seed >>> 0 };
  const score = (school: string) => {
    const cards = Object.values(CARD_DEFS).filter((c) => c.school === school && !c.custom);
    const n = (t: string) => cards.filter((c) => c.type === t).reduce((k, c) => k + c.copies, 0);
    const counters = mine.length && !mine.some((m) => Object.values(CARD_DEFS).some((c) => c.school === m && c.type === 'counter')) ? 2 : 1;
    return n('attack') * 1.5 + n('counter') * counters + n('item') * 0.5 + rand(rs);
  };
  const scored = new Map(free.map((x) => [x, score(x)]));
  return [...free].sort((a, b) => scored.get(b)! - scored.get(a)! || a.localeCompare(b))[0];
}
