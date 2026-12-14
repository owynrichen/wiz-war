// The modifier table (phase-4-plan.md PR 4.2) gives exactly what the hand-written item counts gave. The old
// formulas are written out here as the reference; random wizards carry random stones over seeded states.
import { describe, expect, it } from 'vitest';
import { applyActionMut, baseSpeed, energyValueOf, handLimit, listActions, maxDraw, newGame } from '../src/index.js';
import { form, keyOfCard } from '../src/rules.js';
import { ITEM_MODS, itemStat } from '../src/modifiers.js';
import type { GameState, PlayerState } from '../src/types.js';
import { CARD_DEFS } from '../src/data.js';

const STONES = Object.keys(ITEM_MODS);
const idOf = (key: string) => Object.values(CARD_DEFS).find((d) => !d.custom && d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') === key)!.id;
const count = (s: GameState, p: PlayerState, key: string) => p.items.filter((c) => keyOfCard(s, c) === key).length;

// the formulas before PR 4.2
const old = {
  speed: (s: GameState, p: PlayerState) => {
    const f = form(s, p);
    const speed = f === 'gnome-form' || f === 'golem-form' ? 2 : f === 'werewolf-form' ? 4 : 3;
    return speed + count(s, p, 'speedstone');
  },
  hand: (s: GameState, p: PlayerState) => 7 + 2 * count(s, p, 'brainstone'),
  energy: (s: GameState, p: PlayerState, v: number) => v + count(s, p, 'powerstone'),
};

function* states(): Generator<GameState> {
  for (let seed = 1; seed <= 6; seed++) {
    const s = newGame({ seed: `mods-${seed}`, side: 'A', players: Array.from({ length: 2 + (seed % 3) }, (_, i) => ({ id: `s${i}`, name: `M${i}` })) });
    let r = seed;
    for (let i = 0; i < 120 && !s.winner; i++) {
      const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
      const acts = listActions(s, pid);
      if (!acts.length) break;
      if (i % 10 === 0) {
        // give each wizard 0 to 3 random stones
        const c = structuredClone(s);
        c.players.forEach((p, k) => {
          for (let n = 0; n < (seed + i + k) % 4; n++) {
            const key = STONES[(seed * 7 + i + k + n) % STONES.length];
            const id = `x${k}${n}${i}`;
            c.cards[id] = { id, defId: idOf(key) };
            p.items.push(id);
          }
        });
        yield c;
      }
      r = (r * 1103515245 + 12345) % 2147483648;
      applyActionMut(s, { playerId: pid, action: acts[r % acts.length].action });
    }
  }
}

describe('modifier table: same numbers as the hand-written counts', () => {
  it('speed, hand limit, damage taken, spell energy, draw and punch dice', () => {
    let checked = 0;
    for (const s of states())
      for (const p of s.players) {
        expect(baseSpeed(s, p)).toBe(old.speed(s, p));
        expect(handLimit(s, p)).toBe(old.hand(s, p));
        expect(itemStat(s, p, 'damageTaken') + count(s, p, 'bloodshard')).toBe(0);
        expect(itemStat(s, p, 'draw')).toBe(count(s, p, 'spellstone'));
        expect(itemStat(s, p, 'punchDice')).toBe(count(s, p, 'mightstone'));
        const energy = s.players.flatMap((x) => x.hand).find((c) => CARD_DEFS[s.cards[c].defId].energyValue !== null);
        if (energy) expect(energyValueOf(s, p, energy)).toBe(old.energy(s, p, CARD_DEFS[s.cards[energy].defId].energyValue!));
        expect(maxDraw(s, p)).toBe(
          Math.max(
            0,
            Math.min(
              2 + count(s, p, 'spellstone'),
              handLimit(s, p) -
                (p.hand.length +
                  (s.options?.unclutteredMinds ? 0 : s.effects.filter((e) => e.casterId === p.id && e.maintained).length) +
                  (s.effects.some((e) => e.target.kind === 'wizard' && e.target.playerId === p.id && keyOfCard(s, e.cardId) === 'extra-arms') ? 0 : p.items.length)),
            ),
          ),
        );
        checked++;
      }
    expect(checked).toBeGreaterThan(50);
  });
});

describe('modifier table in play', () => {
  it('bloodshards each take a point off damage (down to shrugging it off)', async () => {
    const { damageWizard } = await import('../src/rules.js');
    for (const n of [0, 1, 2, 4]) {
      const s = newGame({
        seed: 'shard',
        side: 'A',
        players: [
          { id: 'a', name: 'A' },
          { id: 'b', name: 'B' },
        ],
      });
      const p = s.players[1];
      for (let k = 0; k < n; k++) {
        s.cards[`b${k}`] = { id: `b${k}`, defId: idOf('bloodshard') };
        p.items.push(`b${k}`);
      }
      const before = p.life;
      damageWizard(s, 'b', 3, { magical: true, sourceId: 'a', isAttack: true });
      expect(before - p.life).toBe(Math.max(0, 3 - n));
    }
  });
});

describe('form numbers (PR 4.3): same as the hand-written checks', () => {
  const FORMS = ['golem-form', 'gnome-form', 'werewolf-form', 'big-man-form', 'slime-form', 'mist-body', null];
  const make = (f: string | null) => {
    const s = newGame({
      seed: 'forms',
      side: 'A',
      players: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    });
    const p = s.players[1];
    if (f) {
      const defId = idOf(f);
      s.cards.f1 = { id: 'f1', defId };
      s.effects.push({ id: 'e1', cardId: 'f1', defId, casterId: 'b', target: { kind: 'wizard', playerId: 'b' }, energy: 1, tokens: null, maintained: true, data: {} });
      p.transformation = 'e1';
    }
    return { s, p };
  };
  it('speed', () => {
    for (const f of FORMS) {
      const { s, p } = make(f);
      expect(form(s, p)).toBe(f);
      expect(baseSpeed(s, p), String(f)).toBe(old.speed(s, p));
    }
  });
  it('damage taken (Golem takes 2 less)', async () => {
    const { damageWizard } = await import('../src/rules.js');
    for (const f of FORMS) {
      const { s, p } = make(f);
      const before = p.life;
      damageWizard(s, 'b', 5, { magical: true, sourceId: 'a', isAttack: true });
      expect(before - p.life, String(f)).toBe(f === 'golem-form' ? 3 : 5);
    }
  });
  it('punch damage (Golem 2, Big Man 3, Werewolf a die, others 1)', async () => {
    const { formMods } = await import('../src/modifiers.js');
    for (const f of FORMS) {
      const { s, p } = make(f);
      const m = formMods(s, p);
      const was = f === 'golem-form' ? 2 : f === 'big-man-form' ? 3 : 1;
      expect(m.punch ?? 1, String(f)).toBe(was);
      expect(!!m.punchDie).toBe(f === 'werewolf-form');
    }
  });
});

describe('status table (PR 4.4): same answers as the effects by card key', () => {
  it('every status, for base effects and building-block statuses', async () => {
    const { hasStatus, statusEffects, EFFECT_STATUS } = await import('../src/statuses.js');
    const { effectsOn } = await import('../src/rules.js');
    const s = newGame({
      seed: 'status',
      side: 'A',
      players: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    });
    let n = 0;
    for (const [key, st] of Object.entries(EFFECT_STATUS)) {
      // a status of an expansion school that isn't ready yet (Classic Grimoire's Shrink until 420k.14) has no card
      if (!Object.values(CARD_DEFS).some((d) => !d.custom && d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') === key)) continue;
      for (const pid of ['a', 'b']) {
        expect(hasStatus(s, pid, st)).toBe(effectsOn(s, pid, key).length > 0);
        const defId = idOf(key);
        s.cards[`k${n}`] = { id: `k${n}`, defId };
        s.effects.push({ id: `e${n}`, cardId: `k${n}`, defId, casterId: pid, target: { kind: 'wizard', playerId: pid }, energy: 1, tokens: 2, maintained: true, data: {} });
        n++;
        expect(hasStatus(s, pid, st)).toBe(true);
        expect(statusEffects(s, pid, st)).toEqual(effectsOn(s, pid, key));
      }
    }
    // a block's status effect (data.status) gives the same status
    s.effects = [{ id: 'eb', cardId: 'k0', defId: 'u-blockstatus', casterId: 'a', target: { kind: 'wizard', playerId: 'a' }, energy: 1, tokens: 2, maintained: true, data: { status: 'strength' } }];
    expect(hasStatus(s, 'a', 'strength')).toBe(true);
    expect(hasStatus(s, 'b', 'strength')).toBe(false);
  });
});

describe('Visionstone through the modifier table (PR 4.5)', () => {
  it('line of sight for spells sees through one wall exactly when a Visionstone is carried', async () => {
    const { ctxFor, inRange } = await import('../src/targeting.js');
    const { canSee, hasItem } = await import('../src/rules.js');
    let checked = 0;
    for (const s of states()) {
      for (const p of s.players) {
        const cardId = p.hand[0];
        if (!cardId) continue;
        const ctx = ctxFor(s, p.id, cardId, 1);
        const through = hasItem(s, p, 'visionstone');
        expect(itemStat(s, p, 'seeThroughWalls') > 0).toBe(through);
        for (const k of Object.keys(s.board.squares).slice(0, 40)) {
          const [x, y] = k.split(',').map(Number);
          expect(inRange(ctx, { x, y }, 'los')).toBe(canSee(s, p.pos, { x, y }, { throughOneWall: through }));
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(500);
  });

  it('seeing through one wall tries only the walls that blocked, with the same answer as trying every wall (wiz-war-pfmr)', async () => {
    const { canSee, squareBlocksLos } = await import('../src/rules.js');
    const { edgeBlocksLos, hasLos } = await import('../src/board.js');
    const everyWall = (s: GameState, a: { x: number; y: number }, b: { x: number; y: number }) =>
      canSee(s, a, b) ||
      Object.values(s.board.edges).some(
        (e) => e.kind !== 'open' && !e.outer && hasLos(s.board, a, b, { squareBlocks: (p) => squareBlocksLos(s, p), edgeBlocks: (x) => edgeBlocksLos(x) && x.key !== e.key }),
      );
    let checked = 0;
    for (const s of [...states()].slice(0, 3)) {
      const sq = Object.keys(s.board.squares).map((k) => ({ x: Number(k.split(',')[0]), y: Number(k.split(',')[1]) }));
      for (let i = 0; i < sq.length; i += 7)
        for (let j = 0; j < sq.length; j += 3) {
          expect(canSee(s, sq[i], sq[j], { throughOneWall: true })).toBe(everyWall(s, sq[i], sq[j]));
          checked++;
        }
    }
    expect(checked).toBeGreaterThan(500);
  });
});
