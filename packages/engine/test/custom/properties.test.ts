// Property tests for phase 4 (phase-4-plan.md PR 4.10; shared approach with wiz-war-czh.19): seeded random cases, no
// extra dependency. Each property is checked over many generated states, items, areas and block cards.
import { describe, expect, it } from 'vitest';
import {
  applyActionMut,
  baseSpeed,
  handLimit,
  installCustomCards,
  ITEM_STATS,
  listActions,
  newGame,
  REFERENCE_BLOCKS,
  validateCustomCard,
  validatePack,
  CARD_DEFS,
  type BlocksBehavior,
  type CustomCard,
  type GameState,
  type ItemStat,
  type Step,
} from '../../src/index.js';
import { damageWizard } from '../../src/rules.js';
import { itemStat } from '../../src/modifiers.js';
import { ctxFor, wizardTargets } from '../../src/targeting.js';
import { areaTargets } from '../../src/custom/interpret.js';

/** A small deterministic generator. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  const next = () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0) / 2 ** 32;
  return { next, int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)), pick: <T>(a: readonly T[]) => a[Math.floor(next() * a.length)] };
}

function* states(count: number): Generator<GameState> {
  for (let seed = 1; seed <= count; seed++) {
    const s = newGame({ seed: `prop-${seed}`, side: seed % 2 ? 'A' : 'B', players: Array.from({ length: 2 + (seed % 3) }, (_, i) => ({ id: `s${i}`, name: `P${i}` })) });
    const r = rng(seed);
    for (let i = 0; i < 60 && !s.winner; i++) {
      const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
      const acts = listActions(s, pid);
      if (!acts.length) break;
      if (i % 12 === 0) yield structuredClone(s);
      applyActionMut(s, { playerId: pid, action: r.pick(acts).action });
    }
  }
}

let n = 0;
const itemCard = (mods: { stat: ItemStat; add: number }[]): CustomCard => ({
  schema: 'wizwar-card@1',
  id: `u-pr0p${String(++n).padStart(6, '0')}`,
  name: 'Prop item',
  look: { school: 'Alchemy', illustration: 'Speedstone' },
  type: 'item',
  types: ['item'],
  range: 'caster',
  ranges: ['caster'],
  duration: 'permanent',
  traits: [],
  energyValue: null,
  copies: 1,
  text: '',
  behavior: { kind: 'blocks', item: { modifiers: mods } },
});

describe('phase 4 properties', () => {
  it('carried item modifiers add up exactly; a +speed item never lowers speed', () => {
    const r = rng(7);
    const stats = Object.keys(ITEM_STATS) as ItemStat[];
    let checked = 0;
    for (const s of states(10)) {
      for (const p of s.players) {
        const before = { speed: baseSpeed(s, p), hand: handLimit(s, p), stats: Object.fromEntries(stats.map((k) => [k, itemStat(s, p, k)])) };
        const picked = [...new Set(Array.from({ length: r.int(1, 3) }, () => r.pick(stats)))];
        const mods = picked.map((stat) => {
          const [lo, hi] = ITEM_STATS[stat];
          let add = 0;
          while (!add) add = r.int(lo, hi);
          return { stat, add };
        });
        const c = itemCard(mods);
        expect(validateCustomCard(c)).toEqual([]);
        installCustomCards([c]);
        const id = `pi${checked}`;
        s.cards[id] = { id, defId: c.id };
        p.items.push(id);
        for (const k of stats) expect(itemStat(s, p, k)).toBe(before.stats[k] + (mods.find((m) => m.stat === k)?.add ?? 0));
        const speedMod = mods.find((m) => m.stat === 'speed')?.add ?? 0;
        expect(baseSpeed(s, p)).toBe(before.speed + speedMod);
        if (speedMod > 0) expect(baseSpeed(s, p)).toBeGreaterThan(before.speed);
        expect(handLimit(s, p)).toBe(before.hand + (mods.find((m) => m.stat === 'handLimit')?.add ?? 0));
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(30);
  });

  it('no modifier makes damage heal: life never rises from damage', () => {
    const r = rng(11);
    for (const s of states(8))
      for (const p of s.players) {
        const c = itemCard([{ stat: 'damageTaken', add: r.pick([-2, -1, 1] as const) }]);
        installCustomCards([c]);
        s.cards[`d${p.id}`] = { id: `d${p.id}`, defId: c.id };
        p.items.push(`d${p.id}`);
        if (!p.alive) continue;
        const before = p.life;
        damageWizard(s, p.id, r.int(0, 6), { magical: true, sourceId: null, isAttack: false });
        expect(p.life).toBeLessThanOrEqual(before);
      }
  });

  it('area shapes hit exactly the wizards in them', () => {
    for (const s of states(10)) {
      const caster = s.players[s.turn.active];
      const cardId = caster.hand[0];
      if (!cardId || !caster.alive) continue;
      const ctx = ctxFor(s, caster.id, cardId, 1);
      const ids = (range: 'los' | 'adjacent') =>
        wizardTargets(ctx, range, { self: false, others: true, attack: true })
          .flatMap((t) => (t.kind === 'wizard' ? [t.playerId] : []))
          .sort();
      expect(areaTargets(ctx, { kind: 'area', shape: 'losWizards' }, true).sort()).toEqual(ids('los'));
      expect(areaTargets(ctx, { kind: 'area', shape: 'adjacentWizards' }, true).sort()).toEqual(ids('adjacent'));
      const sector = s.board.squares[`${caster.pos.x},${caster.pos.y}`]?.sector;
      expect(areaTargets(ctx, { kind: 'area', shape: 'sectorWizards' }, true).sort()).toEqual(
        s.players
          .filter((p) => p.alive && p.id !== caster.id && s.board.squares[`${p.pos.x},${p.pos.y}`]?.sector === sector)
          .map((p) => p.id)
          .sort(),
      );
    }
  });

  it('every v1 reference card still validates in an interpreter 1 pack under interpreter 2', () => {
    for (const [id, b] of Object.entries(REFERENCE_BLOCKS)) {
      const d = CARD_DEFS[id];
      const v1 = !b.item && !(b.cast?.target.kind === 'board');
      const c: CustomCard = {
        schema: 'wizwar-card@1',
        id: 'u-v1refcard0',
        name: d.name,
        look: { school: d.school, illustration: d.illustration },
        type: d.type,
        types: [...d.types],
        range: d.range,
        ranges: [...d.ranges],
        duration: d.duration,
        traits: [...d.traits],
        energyValue: d.energyValue,
        copies: d.copies,
        text: '',
        behavior: b,
      };
      const issues = validatePack({ schema: 'wizwar-pack@1', interpreter: v1 ? 1 : 2, name: 'P', description: '', look: 'Elemental', cards: [c] });
      expect(issues, id).toEqual([]);
    }
  });

  it('random valid attack blocks play without breaking the game (fuzz)', () => {
    const r = rng(23);
    const step = (): Step =>
      r.pick<Step>([
        { do: 'damage', amount: r.int(0, 6) },
        { do: 'stun', amount: r.int(0, 2) },
        { do: 'heal', amount: r.int(0, 3), who: 'caster' },
        { do: 'push', distance: r.int(0, 3) },
        { do: 'dot', amount: r.int(1, 2), tokens: r.int(1, 3) },
      ]);
    let played = 0;
    for (let k = 0; k < 40; k++) {
      const target = r.pick([
        { kind: 'wizard', range: 'los' },
        { kind: 'area', shape: r.pick(['losWizards', 'adjacentWizards', 'sectorWizards'] as const) },
      ] as const);
      const b: BlocksBehavior = { kind: 'blocks', cast: { target, steps: Array.from({ length: r.int(1, 4) }, step) } };
      const c: CustomCard = {
        ...itemCard([]),
        type: 'attack',
        types: ['attack'],
        range: 'los',
        duration: 'instant',
        behavior: b,
        ranges: [target.kind === 'area' ? (target.shape === 'adjacentWizards' ? 'adjacent' : target.shape === 'sectorWizards' ? 'anywhere' : 'los') : 'los'],
      };
      c.range = c.ranges[0];
      expect(validateCustomCard(c)).toEqual([]);
      installCustomCards([c]);
      for (const base of states(2)) {
        const s = base;
        const p = s.players[s.turn.active];
        if (s.pending.length || s.turn.phase !== 'moveCast') continue;
        s.cards.fz = { id: 'fz', defId: c.id };
        p.hand.push('fz');
        s.turnsTaken[p.id] = 2;
        const cast = listActions(s, p.id).find((a) => a.action.type === 'cast' && a.action.cardId === 'fz');
        if (!cast) continue;
        applyActionMut(s, { playerId: p.id, action: cast.action });
        for (let i = 0; i < 20 && s.pending[0]?.kind === 'respond'; i++) applyActionMut(s, { playerId: s.pending[0].playerId, action: { type: 'respond', cardId: null } });
        for (const w of s.players) expect(w.life).toBeLessThanOrEqual(20);
        played++;
      }
    }
    expect(played).toBeGreaterThan(5);
  });
});
