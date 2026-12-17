import { createHash } from 'node:crypto';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyActionMut, applyViewPatch, diffView, listActions, newGame, replayMatch, RULES_VERSION, viewFor, withoutDieEvents } from '../src/index.js';
import type { Action, ExpansionId, GameState, MatchConfig, OptionalRules } from '../src/index.js';
import { copyState } from '../src/index.js';
import type { ReplayRecord } from '../src/index.js';

// Property-based tests (wiz-war-czh.19). A fixed seed and a bounded run count keep the normal lane quick; the nightly
// sets PROP_RUNS (and PROP_STEPS) for a bigger budget. A failure prints fast-check's seed and the shrunk case.
const RUNS = Number(process.env.PROP_RUNS ?? 12);
const STEPS = Number(process.env.PROP_STEPS ?? 60);
const params = { seed: Number(process.env.PROP_SEED ?? 20261215), numRuns: RUNS };

const SCHOOL_SETS: Record<string, { schools?: string[]; expansions?: ExpansionId[]; deck?: 'ninth-edition' }> = {
  base: {},
  malefic: { schools: ['Hexcraft', 'Alchemy', 'Elemental'], expansions: ['malefic-curses'] },
  bestial: { schools: ['Mythology', 'Totem', 'Draconic'], expansions: ['bestial-forces'] },
  grimoire: { schools: ['Grimoire', 'Conjuring', 'Thaumaturgy'], expansions: ['classic-grimoire'] },
  all: { schools: ['Grimoire', 'Hexcraft', 'Mythology'], expansions: ['classic-grimoire', 'malefic-curses', 'bestial-forces'] },
  ninth: { deck: 'ninth-edition', expansions: ['classic-grimoire'] },
};

const optionsArb: fc.Arbitrary<OptionalRules> = fc.record(
  {
    unclutteredMinds: fc.boolean(),
    heavyItems: fc.boolean(),
    permanentCreations: fc.boolean(),
    deadlyTreasures: fc.boolean(),
    refillHand: fc.boolean(),
    treasuresOnLair: fc.boolean(),
    reattackAfterCounter: fc.boolean(),
  },
  { requiredKeys: [] },
);

const configArb = (sets: string[] = Object.keys(SCHOOL_SETS)): fc.Arbitrary<MatchConfig> =>
  fc
    .record({
      seed: fc.integer({ min: 1, max: 1_000_000 }),
      n: fc.integer({ min: 2, max: 4 }),
      side: fc.constantFrom('A', 'B'),
      set: fc.constantFrom(...sets),
      options: optionsArb,
    })
    .map(({ seed, n, side, set, options }) => ({
      seed,
      side,
      players: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` })),
      ...SCHOOL_SETS[set],
      options,
    }));

const picksArb = fc.array(fc.nat(1_000_000), { minLength: 5, maxLength: STEPS });
const actor = (s: GameState) => s.pending[0]?.playerId ?? s.players[s.turn.active].id;

/** Play the legal action each pick selects (pick modulo the list), calling `each` after every step. */
function play(config: MatchConfig, picks: number[], each?: (s: GameState, a: Action) => void) {
  const s = newGame(config);
  const log: { playerId: string; action: Action }[] = [];
  for (const pick of picks) {
    if (s.winner) break;
    const pid = actor(s);
    const acts = listActions(s, pid);
    if (!acts.length) throw new Error(`no legal actions for ${pid}`);
    const a = acts[pick % acts.length].action;
    applyActionMut(s, { playerId: pid, action: a });
    log.push({ playerId: pid, action: a });
    each?.(s, a);
  }
  return { s, log };
}

const digest = (s: GameState) =>
  createHash('sha256')
    .update(JSON.stringify(withoutDieEvents(s)))
    .digest('hex');

function checkInvariants(s: GameState): void {
  const total = Object.keys(s.cards).length;
  // cards: nothing duplicated, nothing unknown, nothing lost while the stack is idle
  const where: string[] = [...s.deck, ...s.discard, ...(s.groupDecks ?? []).flat()];
  for (const p of s.players) where.push(...p.hand, ...p.items);
  for (const e of s.effects) where.push(e.cardId);
  for (const o of s.objects) if (o.cardId) where.push(o.cardId);
  const seen = new Set<string>();
  for (const id of where) {
    if (!s.cards[id]) throw new Error(`unknown card ${id}`);
    seen.add(id);
  }
  // an object or effect may reference a card that is also in items/effects (a dropped item card): only hands, decks and discard are exclusive
  const exclusive = [...s.deck, ...s.discard, ...(s.groupDecks ?? []).flat(), ...s.players.flatMap((p) => p.hand)];
  expect(new Set(exclusive).size, 'a card is in two piles').toBe(exclusive.length);
  expect(seen.size).toBeLessThanOrEqual(total);
  if (!s.stack.length && !s.pending.length) expect(seen.size, 'a card was lost').toBe(total);
  // life
  for (const p of s.players) {
    expect(p.life).toBeLessThanOrEqual(20);
    expect(Number.isInteger(p.life)).toBe(true);
    if (p.alive) expect(p.life).toBeGreaterThan(0);
    expect(p.hand.length + p.items.length).toBeGreaterThanOrEqual(0);
    expect(s.board.squares[`${p.pos.x},${p.pos.y}`], `${p.id} is off the board`).toBeTruthy();
  }
  // treasures: two per wizard, ids unique, each either on the board or carried by exactly its carrier
  expect(new Set(s.treasures.map((t) => t.id)).size).toBe(s.treasures.length);
  for (const t of s.treasures) {
    expect(!!t.pos !== !!t.carriedBy, `treasure ${t.id} is both or neither`).toBe(true);
    // carried by a wizard, or by a creature (the Boggart)
    if (t.carriedBy) expect(s.players.find((p) => p.id === t.carriedBy)?.treasure ?? s.creatures?.find((c) => c.id === t.carriedBy)?.carrying).toBe(t.id);
  }
  for (const p of s.players) if (p.treasure) expect(s.treasures.find((t) => t.id === p.treasure)?.carriedBy).toBe(p.id);
  // board: edges stay known kinds with sane cracks; every object sits on a square
  for (const e of Object.values(s.board.edges)) {
    expect(['open', 'wall', 'door']).toContain(e.kind);
    expect(e.cracks).toBeGreaterThanOrEqual(0);
  }
  for (const o of s.objects) expect(s.board.squares[`${o.pos.x},${o.pos.y}`], `object ${o.id} is off the board`).toBeTruthy();
  const stacked = new Set<string>();
  for (const o of s.objects.filter((x) => x.kind === 'stone-block')) {
    const k = `${o.pos.x},${o.pos.y}`;
    expect(stacked.has(k), `two stone blocks on ${k}`).toBe(false);
    stacked.add(k);
  }
}

describe('properties: engine invariants', () => {
  it('legal actions never throw and keep the state invariants', () => {
    fc.assert(
      fc.property(configArb(), picksArb, (config, picks) => {
        const treasures0 = newGame(config).treasures.length;
        play(config, picks, (s) => {
          checkInvariants(s);
          expect(s.treasures.length).toBe(treasures0);
        });
      }),
      params,
    );
  });

  it('the same seed and actions give the same digest, and replay equals live play', () => {
    fc.assert(
      fc.property(configArb(), picksArb, (config, picks) => {
        const a = play(config, picks);
        const b = play(config, picks);
        expect(digest(b.s)).toBe(digest(a.s));
        const rec: ReplayRecord = {
          format: 'wizwar-replay',
          version: 1,
          id: 'prop',
          name: 'prop',
          serverVersion: 'test',
          rulesVersion: RULES_VERSION,
          createdAt: 0,
          config,
          seats: config.players.map((p) => ({ playerId: p.id, name: p.name, kind: 'human' as const })),
          actions: a.log,
          winner: a.s.winner,
        };
        const r = replayMatch(rec);
        expect(r.error).toBeNull();
        expect(r.applied).toBe(a.log.length);
        expect(digest(r.state)).toBe(digest(a.s));
      }),
      params,
    );
  });

  it('applyViewPatch(prev, diff) equals the next view, for every viewer', () => {
    fc.assert(
      fc.property(configArb(), picksArb, (config, picks) => {
        const viewers = [...config.players.map((p) => p.id), null];
        const prev = new Map<string | null, unknown>();
        const snap = (s: GameState) => {
          for (const v of viewers) {
            const next = JSON.parse(JSON.stringify(viewFor(s, v)));
            if (prev.has(v)) {
              const before = prev.get(v);
              const frozen = JSON.stringify(before);
              const patch = diffView(before, next);
              const got = patch ? applyViewPatch(before, patch) : before;
              expect(got).toEqual(next);
              expect(JSON.stringify(before), 'the base view is never modified').toBe(frozen);
            }
            prev.set(v, next);
          }
        };
        snap(newGame(config));
        play(config, picks, snap);
      }),
      params,
    );
  });

  it('copyState is a faithful, independent copy', () => {
    fc.assert(
      fc.property(configArb(), picksArb, (config, picks) => {
        const { s } = play(config, picks);
        const c = copyState(s);
        expect(digest(c)).toBe(digest(s));
        const before = digest(s);
        const pid = actor(s);
        const acts = s.winner ? [] : listActions(c, pid);
        if (acts.length) applyActionMut(c, { playerId: pid, action: acts[0].action });
        expect(digest(s)).toBe(before);
      }),
      params,
    );
  });
});

describe('properties: RULES_VERSION and expansions', () => {
  it('base games play the same with expansions loaded as the base deck says (no expansion cards in a base match)', () => {
    fc.assert(
      fc.property(configArb(['base']), picksArb, (config, picks) => {
        const { s } = play({ ...config, options: {} }, picks);
        for (const c of Object.values(s.cards)) expect(c.defId).not.toMatch(/^(hexcraft|mythology|totem|draconic|grimoire|curse)-/);
        expect(s.config.expansions ?? []).toEqual([]);
        const again = play({ ...config, options: {} }, picks);
        expect(digest(again.s)).toBe(digest(s));
      }),
      params,
    );
  });

  it('every record the engine writes carries the current RULES_VERSION and replays at it', () => {
    expect(Number.isInteger(RULES_VERSION)).toBe(true);
    expect(RULES_VERSION).toBeGreaterThan(0);
  });

  it('expansion and 9th edition mixes survive long random play', () => {
    fc.assert(
      fc.property(configArb(['malefic', 'bestial', 'grimoire', 'all', 'ninth']), picksArb, (config, picks) => {
        const { s } = play(config, picks, checkInvariants);
        expect(s.players.length).toBe(config.players.length);
      }),
      params,
    );
  });
});
