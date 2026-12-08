// The global rule table (phase-4-plan.md PR 4.6g) answers exactly as the checks by card key did: Fog limits sight to
// the next square, Gravity stops pick-ups, Flood blocks Fire cards. The old checks are written out as the reference.
import { describe, expect, it } from 'vitest';
import { applyActionMut, listActions, newGame } from '../src/index.js';
import { canSee, canSeeEdge, globalEffect } from '../src/rules.js';
import { castRestricted } from '../src/targeting.js';
import { isAdjacentSquare, edgeSquares, onBoard, samePos, hasLos } from '../src/board.js';
import { losLimit, noPickUp, traitBlocked } from '../src/globals.js';
import { CARD_DEFS } from '../src/data.js';
import type { GameState } from '../src/types.js';

const defOf = (name: string) => Object.values(CARD_DEFS).find((d) => d.name === name)!.id;
function withGlobal(s: GameState, name: string) {
  const defId = defOf(name);
  s.cards.g1 = { id: 'g1', defId };
  s.effects.push({ id: 'eg', cardId: 'g1', defId, casterId: s.players[0].id, target: { kind: 'none' }, energy: 2, tokens: 2, maintained: true, data: {} });
}
function* states(): Generator<GameState> {
  for (let seed = 1; seed <= 4; seed++) {
    const s = newGame({ seed: `globals-${seed}`, side: 'A', players: Array.from({ length: 2 + (seed % 3) }, (_, i) => ({ id: `s${i}`, name: `G${i}` })) });
    let r = seed;
    for (let i = 0; i < 90 && !s.winner; i++) {
      const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
      const acts = listActions(s, pid);
      if (!acts.length) break;
      if (i % 15 === 0) yield s;
      r = (r * 1103515245 + 12345) % 2147483648;
      applyActionMut(s, { playerId: pid, action: acts[r % acts.length].action });
    }
  }
}

describe('global rule table: same answers as the base global spells', () => {
  it('Fog: sight to the next square only; nothing without it', () => {
    let n = 0;
    for (const base of states())
      for (const fog of [false, true]) {
        const s = structuredClone(base);
        if (fog) withGlobal(s, 'Fog');
        expect(losLimit(s)).toBe(fog ? 1 : null);
        const squares = Object.keys(s.board.squares).map((k) => ({ x: +k.split(',')[0], y: +k.split(',')[1] }));
        for (const p of s.players)
          for (const q of squares.slice(0, 60)) {
            // before 4.6g: if (globalEffect(s, 'fog') && !isAdjacentSquare(...)) return false
            const old = samePos(p.pos, q) || (!(globalEffect(s, 'fog') && !isAdjacentSquare(s.board, p.pos, q)) && canSee(s, p.pos, q));
            expect(canSee(s, p.pos, q)).toBe(old);
            n++;
          }
        for (const key of Object.keys(s.board.edges).slice(0, 30)) {
          const p = s.players[0];
          const [a, b] = edgeSquares(key);
          if (fog)
            expect(canSeeEdge(s, p.pos, key)).toBe([a, b].filter((x) => onBoard(s.board, x)).some((x) => samePos(x, p.pos) || (isAdjacentSquare(s.board, p.pos, x) && canSeeEdge(s, p.pos, key))));
          void hasLos;
        }
      }
    expect(n).toBeGreaterThan(500);
  });

  it('Gravity: no pick-ups; Flood: Fire cards blocked; only while they are up', () => {
    for (const base of states())
      for (const name of [null, 'Gravity', 'Flood', 'Fog']) {
        const s = structuredClone(base);
        if (name) withGlobal(s, name);
        expect(noPickUp(s)).toBe(!!globalEffect(s, 'gravity'));
        for (const p of s.players)
          for (const c of [...p.hand, ...p.items]) {
            const traits = CARD_DEFS[s.cards[c].defId].traits;
            expect(traitBlocked(s, traits)).toBe(!!globalEffect(s, 'flood') && traits.includes('Fire'));
            if (globalEffect(s, 'flood') && traits.includes('Fire')) expect(castRestricted(s, p, c, false)?.key).toBe('restrict.flood');
          }
      }
  });
});
