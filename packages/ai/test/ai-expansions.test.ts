import { applyActionMut, newGame, type ExpansionId } from '@wizwar/engine';
import { describe, expect, it } from 'vitest';
import { chooseAction, type AIStyle } from '../src/index.js';

// Expansion seed set (specs/013-malefic-curses): every style finishes games with the ready Malefic Curses schools, plays
// their cards, and walks into its own hexes no more often than into its opponents' ones. Slow lane (npm run test:ai-slow).
const STYLES: AIStyle[] = ['casual', 'tactical', 'competitive'];
const EXPANSIONS: ExpansionId[] = ['malefic-curses'];
const SCHOOLS = [
  ['Hexcraft', 'Alchemy', 'Elemental'],
  ['Hexcraft', 'Chaos', 'Mentalism'],
  ['Chaos', 'Necromancy', 'Thaumaturgy'],
  ['Necromancy', 'Hexcraft', 'Elemental'],
];

describe.runIf(process.env.AI_SLOW === '1')('AI with expansions', () => {
  it('finishes seeded games, casts expansion cards, and avoids its own hexes', async () => {
    let expansionCasts = 0;
    let ownHex = 0;
    let enemyHex = 0;
    for (let seed = 1; seed <= 12; seed++) {
      await new Promise((r) => setImmediate(r));
      const n = 2 + (seed % 2);
      const styles = Array.from({ length: n }, (_, i) => STYLES[(seed + i) % 3]);
      const s = newGame({ seed, side: seed % 2 ? 'A' : 'B', players: styles.map((_, i) => ({ id: `p${i}`, name: `AI${i}` })), expansions: EXPANSIONS, schools: SCHOOLS[seed % 4] });
      for (let step = 0; !s.winner && step < 5000; step++) {
        const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
        const a = chooseAction(s, pid, { style: styles[Number(pid.slice(1))], seed: seed * 31 + Number(pid.slice(1)) });
        expect(a, `seed ${seed}`).toBeTruthy();
        if (a!.type === 'cast' || (a!.type === 'respond' && a!.cardId)) {
          const id = (a as { cardId: string }).cardId;
          if (s.cards[id] && !/^(cantrip|alchemy|conjuring|elemental|mentalism|mutation|thaumaturgy)-/.test(s.cards[id].defId)) expansionCasts++;
        }
        const before = s.log.length;
        applyActionMut(s, { playerId: pid, action: a! });
        // hexes the mover walked into of their own accord (not pushed or teleported by someone else's spell)
        if (a!.type === 'move')
          for (const ev of s.log.slice(before)) {
            if (ev.type !== 'hex' || ev.playerId !== pid || !ev.data?.hex) continue;
            const hex = s.effects.find((e) => e.data?.hex && e.target.kind === 'square' && e.target.pos.x === ev.data!.pos.x && e.target.pos.y === ev.data!.pos.y);
            if (hex && hex.casterId === pid) ownHex++;
            else if (hex) enemyHex++;
          }
      }
      expect(s.winner, `seed ${seed} has a winner`).toBeTruthy();
    }
    expect(expansionCasts).toBeGreaterThan(10);
    expect(ownHex).toBeLessThanOrEqual(enemyHex);
  }, 600_000);
});

// Bestial Forces seed set (specs/014-bestial-forces): games with Mythology finish, and creatures get summoned and act.
describe.runIf(process.env.AI_SLOW === '1')('AI with Bestial Forces', () => {
  it('finishes seeded Mythology games, summoning and directing creatures', async () => {
    let summons = 0;
    let activations = 0;
    for (let seed = 1; seed <= 10; seed++) {
      await new Promise((r) => setImmediate(r));
      const n = 2 + (seed % 2);
      const styles = Array.from({ length: n }, (_, i) => STYLES[(seed + i) % 3]);
      const schools = [
        ['Mythology', 'Elemental', 'Conjuring'],
        ['Mythology', 'Hexcraft', 'Mutation'],
        ['Totem', 'Mythology', 'Alchemy'],
        ['Draconic', 'Totem', 'Mutation'],
      ][seed % 4];
      const s = newGame({ seed, side: seed % 2 ? 'A' : 'B', players: styles.map((_, i) => ({ id: `p${i}`, name: `AI${i}` })), expansions: ['bestial-forces', 'malefic-curses'], schools });
      for (let step = 0; !s.winner && step < 6000; step++) {
        const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
        const a = chooseAction(s, pid, { style: styles[Number(pid.slice(1))], seed: seed * 31 + Number(pid.slice(1)) });
        expect(a, `seed ${seed}`).toBeTruthy();
        if (a!.type === 'activateCreature') activations++;
        const before = s.log.length;
        applyActionMut(s, { playerId: pid, action: a! });
        summons += s.log.slice(before).filter((e) => e.type === 'summon').length;
      }
      expect(s.winner, `seed ${seed} has a winner`).toBeTruthy();
    }
    expect(summons).toBeGreaterThan(3);
    expect(activations).toBeGreaterThan(3);
  }, 900_000);
});
