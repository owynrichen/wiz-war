import {
  applyActionMut,
  canSee,
  CARD_DEFS,
  listActions,
  posKey,
  victoryPoints,
  type Action,
  type Dir,
  type GameState,
  type LegalAction,
  type PlayerId,
  type Pos,
  type PlayerState,
} from '@wizwar/engine';
import { step } from '@wizwar/engine';

export type AIStyle = 'casual' | 'tactical' | 'competitive';

export const AI_STYLES: { id: AIStyle; name: string; description: string }[] = [
  { id: 'casual', name: 'Casual', description: 'Plays loosely, often picks random moves.' },
  { id: 'tactical', name: 'Tactical', description: 'Weighs every option, values survival and treasure.' },
  { id: 'competitive', name: 'Competitive', description: 'Aggressive and careful: hunts weak wizards, always counters.' },
];

interface Weights {
  vp: number;
  life: number;
  enemyLife: number;
  dist: number;
  hand: number;
  random: number;
  exposure: number;
  counterChance: number;
}

const WEIGHTS: Record<AIStyle, Weights> = {
  casual: { vp: 150, life: 2, enemyLife: 1, dist: 3, hand: 1, random: 0.45, exposure: 0, counterChance: 0.5 },
  tactical: { vp: 200, life: 4, enemyLife: 2.5, dist: 5, hand: 2, random: 0, exposure: 1.5, counterChance: 1 },
  competitive: { vp: 220, life: 5, enemyLife: 4, dist: 6, hand: 2, random: 0, exposure: 3, counterChance: 1 },
};

/** Small deterministic PRNG for AI decisions. */
function rand(state: { r: number }): number {
  let t = (state.r = (state.r + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Shortest path lengths (movement steps) from a wizard's square, honoring walls & doors. */
function distances(s: GameState, p: PlayerState): Map<string, number> {
  const dist = new Map<string, number>([[posKey(p.pos), 0]]);
  let frontier: Pos[] = [p.pos];
  const dirs: Dir[] = ['N', 'E', 'S', 'W'];
  for (let d = 1; frontier.length && d < 60; d++) {
    const next: Pos[] = [];
    for (const q of frontier)
      for (const dir of dirs) {
        const st = step(s.board, q, dir);
        if (!st) continue;
        const blocked = st.edges.some((k) => {
          const e = s.board.edges[k];
          return e && (e.kind === 'wall' || (e.kind === 'door' && e.homeOf !== p.id));
        });
        if (blocked) continue;
        if (s.objects.some((o) => o.kind === 'stone-block' && o.pos.x === st.to.x && o.pos.y === st.to.y)) continue;
        const k = posKey(st.to);
        if (dist.has(k)) continue;
        dist.set(k, d);
        next.push(st.to);
      }
    frontier = next;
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
      best = Math.min(best, d(t.pos));
    }
  for (const e of s.players) {
    if (!e.alive || e.id === me.id) continue;
    const thief = e.treasure && s.treasures.find((t) => t.id === e.treasure)?.ownerId === me.id;
    if (thief || e.life <= 6) best = Math.min(best, d(e.pos) + 1);
    else best = Math.min(best, d(e.pos) + 6);
  }
  return best === Infinity ? 0 : best;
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
  const gd = goalDistance(s, me);
  score -= gd * w.dist;
  const active = s.players[s.turn.active]?.id === meId && s.turn.phase === 'moveCast';
  if (active) score += Math.min(s.turn.movement, gd) * 1.5;
  score += me.hand.length * w.hand + me.items.length * 3;
  score += s.effects.filter((e) => e.casterId === meId).length * 3;
  score -= me.stun * 6;
  if (w.exposure && me.life < 10) {
    const seen = enemies.filter((e) => canSee(s, e.pos, me.pos)).length;
    score -= seen * w.exposure * (10 - me.life);
  }
  return score;
}

/** Apply an action to a scratch copy and auto-resolve other players' simple decisions. */
function simulate(s: GameState, meId: PlayerId, action: Action): GameState | null {
  const { log: _log, cards, ...rest } = s;
  const c = structuredClone(rest) as GameState;
  c.log = [];
  c.cards = cards;
  try {
    applyActionMut(c, { playerId: meId, action });
    for (let i = 0; i < 20 && c.pending.length && !c.winner; i++) {
      const d = c.pending[0];
      if (d.kind === 'respond') applyActionMut(c, { playerId: d.playerId, action: { type: 'respond', cardId: null } });
      else if (d.kind === 'choice') applyActionMut(c, { playerId: d.playerId, action: { type: 'choose', optionIds: d.options.slice(0, d.min ?? d.pick ?? 1).map((o) => o.id) } });
      else if (d.kind === 'discardToLimit') {
        const p = c.players.find((x) => x.id === d.playerId)!;
        applyActionMut(c, { playerId: d.playerId, action: { type: 'discard', cardIds: p.hand.slice(0, d.count) } });
      }
    }
  } catch {
    return null;
  }
  return c;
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

export interface AIContext {
  style: AIStyle;
  seed: number;
}

/** Pick the next action for an AI-controlled player. Returns null when it is not this player's decision. */
export function chooseAction(s: GameState, meId: PlayerId, ai: AIContext): Action | null {
  const acts = listActions(s, meId);
  if (!acts.length) return null;
  const w = WEIGHTS[ai.style];
  const rs = { r: (ai.seed ^ (s.seq * 2654435761)) >>> 0 };
  const me = s.players.find((p) => p.id === meId)!;
  const pend = s.pending[0];

  if (pend?.kind === 'discardToLimit') {
    const sorted = [...me.hand].sort((a, b) => cardValue(s, a) - cardValue(s, b));
    return { type: 'discard', cardIds: sorted.slice(0, pend.count) };
  }
  if (pend?.kind === 'choice') {
    const pick = pend.pick ?? 1;
    if (pick > 1) {
      const sorted = [...pend.options].sort((a, b) => (s.cards[b.id] ? cardValue(s, b.id) : 0) - (s.cards[a.id] ? cardValue(s, a.id) : 0));
      return { type: 'choose', optionIds: sorted.slice(0, pick).map((o) => o.id) };
    }
    return bestBySim(s, meId, acts, w, rs) ?? acts[0].action;
  }
  if (pend?.kind === 'respond') {
    const counters = acts.filter((a) => a.kind === 'counter');
    if (!counters.length || rand(rs) > w.counterChance) return { type: 'respond', cardId: null };
    return bestBySim(s, meId, acts, w, rs) ?? { type: 'respond', cardId: null };
  }

  if (s.turn.phase === 'discardDraw') {
    const draws = acts.filter((a) => a.kind === 'draw').map((a) => (a.action as any).count as number);
    const max = Math.max(...draws);
    // discard junk first if the hand is full
    if (!s.turn.flags.discarded && max < 2 && me.hand.length > 3 && ai.style !== 'casual') {
      const junk = [...me.hand].sort((a, b) => cardValue(s, a) - cardValue(s, b))[0];
      if (cardValue(s, junk) <= 2) return { type: 'discard', cardIds: [junk] };
    }
    return { type: 'draw', count: max };
  }

  // Move and Cast
  if (w.random && rand(rs) < w.random) {
    const nonEnd = acts.filter((a) => a.kind !== 'endPhase' && a.kind !== 'drop' && a.kind !== 'end');
    if (nonEnd.length && rand(rs) < 0.7) return nonEnd[Math.floor(rand(rs) * nonEnd.length)].action;
  }
  const best = bestBySim(s, meId, acts.filter((a) => a.kind !== 'endPhase'), w, rs, evaluate(s, meId, w) + 0.5);
  return best ?? { type: 'endMoveCast' };
}

function bestBySim(s: GameState, meId: PlayerId, acts: LegalAction[], w: Weights, rs: { r: number }, threshold = -Infinity): Action | null {
  let cands = acts;
  if (cands.length > MAX_CANDIDATES) {
    // keep all moves/punches/pickups, sample the rest
    const core = cands.filter((a) => ['move', 'punch', 'pickup', 'pass'].includes(a.kind));
    const rest = cands.filter((a) => !core.includes(a));
    const sample: LegalAction[] = [];
    while (sample.length < MAX_CANDIDATES - core.length && rest.length) sample.push(...rest.splice(Math.floor(rand(rs) * rest.length), 1));
    cands = [...core, ...sample];
  }
  let best: Action | null = null;
  let bestScore = threshold;
  for (const a of cands) {
    const c = simulate(s, meId, a.action);
    if (!c) continue;
    const sc = evaluate(c, meId, w) + rand(rs) * 0.01;
    if (sc > bestScore) {
      bestScore = sc;
      best = a.action;
    }
  }
  return best;
}
