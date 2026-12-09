import { applyActionMut, newGame, type ExpansionId } from '@wizwar/engine';
import { describe, expect, it } from 'vitest';
import { chooseAction, type AIStyle } from '../src/index.js';

// Expansion seed set (specs/013-malefic-curses): every style finishes games with the ready Malefic Curses schools, plays
// their cards, and walks into its own hexes less often than its opponents do. Slow lane (npm run test:ai-slow).
const STYLES: AIStyle[] = ['casual', 'tactical', 'competitive'];
const EXPANSIONS: ExpansionId[] = ['malefic-curses'];
const SCHOOLS = [
  ['Hexcraft', 'Alchemy', 'Elemental'],
  ['Hexcraft', 'Chaos', 'Mentalism'],
  ['Chaos', 'Conjuring', 'Thaumaturgy'],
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
      const s = newGame({ seed, side: seed % 2 ? 'A' : 'B', players: styles.map((_, i) => ({ id: `p${i}`, name: `AI${i}` })), expansions: EXPANSIONS, schools: SCHOOLS[seed % 3] });
      for (let step = 0; !s.winner && step < 5000; step++) {
        const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
        const a = chooseAction(s, pid, { style: styles[Number(pid.slice(1))], seed: seed * 31 + Number(pid.slice(1)) });
        expect(a, `seed ${seed}`).toBeTruthy();
        if (a!.type === 'cast' || (a!.type === 'respond' && a!.cardId)) {
          const id = (a as { cardId: string }).cardId;
          if (s.cards[id] && !/^(cantrip|alchemy|conjuring|elemental|mentalism|mutation|thaumaturgy)-/.test(s.cards[id].defId)) expansionCasts++;
        }
        applyActionMut(s, { playerId: pid, action: a! });
      }
      expect(s.winner, `seed ${seed} has a winner`).toBeTruthy();
      for (const ev of s.log) {
        if (ev.type !== 'hex' || !ev.playerId) continue;
        const hex = s.effects.find((e) => e.data?.hex && e.target.kind === 'square' && ev.data?.pos && e.target.pos.x === ev.data.pos.x && e.target.pos.y === ev.data.pos.y);
        if (hex && hex.casterId === ev.playerId) ownHex++;
        else if (hex) enemyHex++;
      }
    }
    expect(expansionCasts).toBeGreaterThan(10);
    expect(ownHex).toBeLessThanOrEqual(enemyHex);
  }, 600_000);
});
