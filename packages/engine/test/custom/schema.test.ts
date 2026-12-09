import { describe, expect, it } from 'vitest';
import {
  BUILTIN_PARAMS,
  CARD_DEFS,
  cloneCard,
  implKey,
  installCustomCards,
  newCustomId,
  newGame,
  replayMatch,
  validateCustomCard,
  validatePack,
  applyActionMut,
  listActions,
  type CustomCard,
  type CustomPack,
  type MatchConfig,
} from '../../src/index.js';
import { act, clearWalls, give, P, place, setup } from '../helpers.js';

const seq = (n: number) => () => ((n = (n * 9301 + 49297) % 233280), n / 233280);
const pack = (cards: CustomCard[]): CustomPack => ({ schema: 'wizwar-pack@1', interpreter: 1, name: 'Test pack', description: '', look: 'Elemental', cards });
const firebolt = (dmg: number) => {
  const c = cloneCard('elemental-fireball', 'u-fireb0lt23', 'Firebolt');
  (c.behavior as { params: Record<string, number> }).params.damage = dmg;
  return c;
};

describe('custom card schema', () => {
  it('a clone is valid, keeps the rules fields, and gets the default numbers', () => {
    const c = cloneCard('elemental-fireball', newCustomId(seq(1)), 'Fireball (copy)');
    expect(validateCustomCard(c)).toEqual([]);
    expect(c.behavior).toEqual({ kind: 'builtin', of: 'fireball', params: { damage: 5 } });
    expect(c.id).toMatch(/^u-[a-z0-9]{10}$/);
  });

  it('every base card can be cloned into a valid card (expansion cards are not clonable yet)', () => {
    for (const d of Object.values(CARD_DEFS).filter((x) => !x.custom && !x.expansion)) {
      expect(validateCustomCard(cloneCard(d.id, 'u-abcdefghij', d.name.slice(0, 32))), d.id).toEqual([]);
    }
  });

  it('rejects bad input with field keys', () => {
    const c = cloneCard('elemental-fireball', 'u-abcdefghij', '');
    (c.behavior as { params: Record<string, number> }).params.damage = 40;
    c.type = 'neutral';
    c.copies = 9;
    const keys = validateCustomCard(c).map((i) => `${i.field}:${i.key}`);
    expect(keys).toEqual(expect.arrayContaining(['name:nameRequired', 'params.damage:between', 'type:locked', 'copies:between']));
    expect(validateCustomCard({ ...c, behavior: { kind: 'script', lang: 'x', src: '' } }).some((i) => i.key === 'scriptLater')).toBe(true);
    expect(validateCustomCard({ ...c, id: 'elemental-fireball' }).some((i) => i.field === 'id')).toBe(true);
  });

  it('validates packs and their limits', () => {
    expect(validatePack(pack([firebolt(3)]))).toEqual([]);
    expect(validatePack(pack([])).some((i) => i.field === 'cards')).toBe(true);
    expect(validatePack(pack([firebolt(3), firebolt(3)])).some((i) => i.key === 'duplicateId')).toBe(true);
  });

  it('every exposed number has its default inside its range', () => {
    for (const specs of Object.values(BUILTIN_PARAMS))
      for (const p of specs) {
        expect(p.default).toBeGreaterThanOrEqual(p.min);
        expect(p.default).toBeLessThanOrEqual(p.max);
      }
  });
});

describe('custom cards in the engine', () => {
  it('are keyed by id, never by name; sealed clones run their base', () => {
    const named = { ...cloneCard('elemental-energy-4', 'u-energyfire', 'Fireball'), type: 'energy' as const };
    installCustomCards([named, firebolt(3)]);
    expect(implKey('u-energyfire')).toBe('u-energyfire');
    expect(implKey('u-fireb0lt23')).toBe('fireball');
    expect(CARD_DEFS['u-fireb0lt23'].variantOf).toBe('elemental-fireball');
  });

  it("a sealed clone's numbers change what it does; the base card is unchanged", () => {
    installCustomCards([firebolt(3)]);
    for (const [defId, want] of [
      ['u-fireb0lt23', 12],
      ['elemental-fireball', 10],
    ] as const) {
      const s = setup();
      clearWalls(s);
      place(s, 'p0', { x: 1, y: 2 });
      place(s, 'p1', { x: 4, y: 2 });
      const c = give(s, 'p0', defId);
      act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p1' } });
      while (s.pending[0]?.kind === 'respond') act(s, s.pending[0].playerId, { type: 'respond', cardId: null });
      expect(P(s, 'p1').life, defId).toBe(want);
    }
  });

  const config = (mode: 'replaceSchool' | 'addToDeck'): MatchConfig => ({
    seed: 'custom',
    side: 'A',
    schools: ['Elemental', 'Mentalism', 'Mutation'],
    players: [
      { id: 's0', name: 'A' },
      { id: 's1', name: 'B' },
    ],
    customCards: { pack: pack([firebolt(3)]), mode, replaces: 'Mutation' },
  });

  it('the host chooses: replace a school or add to the deck', () => {
    const r = newGame(config('replaceSchool'));
    expect(r.schools).toEqual(['White Cantrip', 'Elemental', 'Mentalism']);
    const a = newGame(config('addToDeck'));
    expect(a.schools).toContain('Mutation');
    for (const s of [r, a]) expect(Object.values(s.cards).filter((c) => c.defId === 'u-fireb0lt23')).toHaveLength(firebolt(3).copies);
  });

  it('matches with custom cards are deterministic and replay exactly', () => {
    const cfg = config('replaceSchool');
    const s = newGame(cfg);
    const actions: { playerId: string; action: any }[] = [];
    for (let i = 0; i < 60 && !s.winner; i++) {
      const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
      const legal = listActions(s, pid);
      if (!legal.length) break;
      const a = { playerId: pid, action: legal[(i * 7) % legal.length].action };
      actions.push(a);
      applyActionMut(s, a);
    }
    const rep = replayMatch({ format: 'wizwar-replay', version: 1, id: 'x', name: 'x', serverVersion: 't', createdAt: 0, config: cfg, seats: [], actions, winner: null });
    expect(rep.error).toBeNull();
    expect(JSON.stringify(rep.state)).toBe(JSON.stringify(s));
  });

  it('an invalid pack in a config is refused', () => {
    const bad = config('addToDeck');
    bad.customCards!.pack.cards[0] = { ...firebolt(3), behavior: { kind: 'builtin', of: 'fireball', params: { damage: 99 } } };
    expect(() => newGame(bad)).toThrow(/Invalid custom card/);
  });
});
