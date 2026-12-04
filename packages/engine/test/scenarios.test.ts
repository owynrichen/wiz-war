import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { victoryPoints } from '../src/rules.js';
import type { Action, GameState } from '../src/types.js';
import { act, clearWalls, give, P, setup } from './helpers.js';

/**
 * Scenario files live in specs/001-wizwar-multiplayer/scenarios/*.json.
 * Cards are referenced by definition id ("elemental-fireball"); the runner resolves them to
 * the first matching card instance in the acting player's hand / items / effects.
 */
interface Scenario {
  id: string;
  title: string;
  source: string;
  players?: number;
  seed?: number;
  setup: {
    clearWalls?: boolean;
    walls?: string[];
    doors?: { key: string; homeOf?: string }[];
    players: Record<string, { pos?: [number, number]; life?: number; hand?: string[]; items?: string[]; stun?: number; firstTurn?: boolean; carry?: string }>;
    turn?: { stunned?: boolean; movement?: number };
    roll?: number[];
  };
  steps: ({ player: string; action: any; expectError?: string } | { passAll: true })[];
  expect: {
    players?: Record<string, { life?: number; pos?: [number, number]; alive?: boolean; vp?: number; stun?: number; handSize?: number; treasure?: boolean }>;
    winner?: string | null;
    effects?: number;
    edges?: Record<string, { kind?: string; cracks?: number }>;
    movement?: number;
    phase?: string;
    attacks?: number;
    logIncludes?: string[];
  };
}

const DIR = join(__dirname, '../../../specs/001-wizwar-multiplayer/scenarios');

function resolveCard(s: GameState, pid: string, defId: string): string {
  const p = P(s, pid);
  const pool = [...p.hand, ...p.items, ...s.effects.filter((e) => e.casterId === pid).map((e) => e.cardId)];
  const c = pool.find((id) => s.cards[id].defId === defId);
  if (!c) throw new Error(`${pid} has no ${defId}`);
  return c;
}

function translate(s: GameState, pid: string, a: any): Action {
  const out: any = { ...a };
  if (typeof a.card === 'string') {
    out.cardId = resolveCard(s, pid, a.card);
    delete out.card;
  }
  if (Array.isArray(a.energy)) {
    out.energyCardIds = a.energy.map((d: string) => resolveCard(s, pid, d));
    delete out.energy;
  }
  if (a.target === 'frame') out.target = { kind: 'spell', frameId: (s.pending[0] as any).frameId };
  else if (typeof a.target === 'string') out.target = { kind: 'wizard', playerId: a.target };
  else if (a.target?.square) out.target = { kind: 'square', pos: { x: a.target.square[0], y: a.target.square[1] } };
  else if (a.target?.edge) out.target = { kind: 'edge', key: a.target.edge };
  return out as Action;
}

const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .sort();

describe('canonical scenarios', () => {
  it('has at least 10 scenarios', () => expect(files.length).toBeGreaterThanOrEqual(10));
  for (const f of files) {
    const sc: Scenario = JSON.parse(readFileSync(join(DIR, f), 'utf8'));
    it(`${sc.id}: ${sc.title}`, () => {
      const s = setup(sc.players ?? 2, sc.seed ?? 7);
      if (sc.setup.clearWalls) clearWalls(s);
      for (const k of sc.setup.walls ?? []) Object.assign(s.board.edges[k], { kind: 'wall', maxCracks: 5, cracks: 0 });
      for (const d of sc.setup.doors ?? []) Object.assign(s.board.edges[d.key], { kind: 'door', maxCracks: 3, cracks: 0, homeOf: d.homeOf });
      for (const [pid, ps] of Object.entries(sc.setup.players)) {
        const p = P(s, pid);
        if (ps.pos) p.pos = { x: ps.pos[0], y: ps.pos[1] };
        if (ps.life !== undefined) p.life = ps.life;
        if (ps.stun !== undefined) p.stun = ps.stun;
        if (ps.firstTurn) s.turnsTaken[pid] = 1;
        if (ps.carry) {
          const t = s.treasures.find((x) => x.ownerId === ps.carry && !x.carriedBy)!;
          t.carriedBy = pid;
          t.pos = null;
          p.treasure = t.id;
        }
        for (const d of ps.hand ?? []) give(s, pid, d);
        for (const d of ps.items ?? []) {
          const c = give(s, pid, d);
          p.hand.splice(p.hand.indexOf(c), 1);
          p.items.push(c);
        }
      }
      if (sc.setup.turn?.stunned) s.turn.stunned = true;
      if (sc.setup.turn?.movement !== undefined) s.turn.movement = sc.setup.turn.movement;
      if (sc.setup.roll) {
        // force die results: find an rng state producing the wanted rolls
        const want = sc.setup.roll;
        for (let seed = 1; seed < 1e6; seed++) {
          const t = { rng: seed };
          let ok = true;
          for (const r of want) {
            let x = (t.rng = (t.rng + 0x6d2b79f5) >>> 0);
            x = Math.imul(x ^ (x >>> 15), x | 1);
            x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
            const v = Math.floor((((x ^ (x >>> 14)) >>> 0) / 4294967296) * 4) + 1;
            if (v !== r) {
              ok = false;
              break;
            }
          }
          if (ok) {
            s.rng = seed;
            break;
          }
        }
      }
      for (const st of sc.steps) {
        if ('passAll' in st) {
          while (s.pending[0]?.kind === 'respond') act(s, s.pending[0].playerId, { type: 'respond', cardId: null });
          continue;
        }
        const action = translate(s, st.player, st.action);
        if (st.expectError) expect(() => act(s, st.player, action)).toThrow(new RegExp(st.expectError, 'i'));
        else act(s, st.player, action);
      }
      const e = sc.expect;
      for (const [pid, exp] of Object.entries(e.players ?? {})) {
        const p = P(s, pid);
        if (exp.life !== undefined) expect(p.life, `${pid} life`).toBe(exp.life);
        if (exp.pos) expect(p.pos, `${pid} pos`).toEqual({ x: exp.pos[0], y: exp.pos[1] });
        if (exp.alive !== undefined) expect(p.alive, `${pid} alive`).toBe(exp.alive);
        if (exp.vp !== undefined) expect(victoryPoints(s, p), `${pid} vp`).toBe(exp.vp);
        if (exp.stun !== undefined) expect(p.stun, `${pid} stun`).toBe(exp.stun);
        if (exp.handSize !== undefined) expect(p.hand.length, `${pid} hand`).toBe(exp.handSize);
        if (exp.treasure !== undefined) expect(!!p.treasure, `${pid} treasure`).toBe(exp.treasure);
      }
      if (e.winner !== undefined) expect(s.winner).toBe(e.winner);
      if (e.effects !== undefined) expect(s.effects.length).toBe(e.effects);
      for (const [k, exp] of Object.entries(e.edges ?? {})) {
        if (exp.kind) expect(s.board.edges[k].kind, k).toBe(exp.kind);
        if (exp.cracks !== undefined) expect(s.board.edges[k].cracks, k).toBe(exp.cracks);
      }
      if (e.movement !== undefined) expect(s.turn.movement).toBe(e.movement);
      if (e.phase) expect(s.turn.phase).toBe(e.phase);
      if (e.attacks !== undefined) expect(s.turn.attacks).toBe(e.attacks);
      for (const t of e.logIncludes ?? []) expect(s.log.map((l) => l.text).join('\n')).toContain(t);
    });
  }
});
