// SC-002 (specs/012-card-creator): base cards re-expressed as building blocks play exactly like their hand-written
// code. Two copies of one game, one dealing the base card and one the block card under the same instance ids, take
// the same seeded random actions (biased toward playing the card); the legal actions and the whole state must match
// after every action (the block card's id is mapped back, status tags and log wording aside).
import { describe, expect, it } from 'vitest';
import { applyActionMut, CARD_DEFS, installCustomCards, listActions, newGame, REFERENCE_BLOCKS, type CustomCard, type GameState } from '../../src/index.js';

function blockCard(baseId: string, n: number): CustomCard {
  const d = CARD_DEFS[baseId];
  return {
    schema: 'wizwar-card@1',
    id: `u-par1ty${String(n).padStart(4, '0')}`,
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
    behavior: REFERENCE_BLOCKS[baseId],
  };
}

function normal(s: GameState, from: string, to: string) {
  const o = JSON.parse(JSON.stringify(s).split(`"${from}"`).join(`"${to}"`));
  for (const e of o.effects) {
    delete e.data.status;
    delete e.data.global;
  }
  o.log = o.log.length;
  return o;
}

const rand = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648);
const actionsOf = (s: GameState, pid: string) => listActions(s, pid).map((a) => JSON.stringify(a.action));

describe('building blocks play exactly like the base cards they re-express', () => {
  Object.keys(REFERENCE_BLOCKS).forEach((baseId, n) => {
    it(baseId, () => {
      const card = blockCard(baseId, n);
      installCustomCards([card]);
      let played = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const players = Array.from({ length: 2 + (seed % 2) }, (_, i) => ({ id: `s${i}`, name: `P${i}` }));
        const a = newGame({ seed: `parity-${baseId}-${seed}`, side: seed % 2 ? 'A' : 'B', players });
        // everyone holds three of the card, and more are in the deck
        const ids: string[] = [];
        for (const p of a.players)
          for (let k = 0; k < 3; k++) {
            const id = `x${p.id}${k}`;
            a.cards[id] = { id, defId: baseId };
            p.hand.push(id);
            ids.push(id);
          }
        for (let k = 0; k < 4; k++) {
          const id = `xd${k}`;
          a.cards[id] = { id, defId: baseId };
          a.deck.splice(k * 3, 0, id);
          ids.push(id);
        }
        for (const p of a.players) a.turnsTaken[p.id] = 2;
        const b = structuredClone(a);
        // every copy of the card in the game (also those the schools dealt), so the two games hold the same cards
        for (const id of Object.keys(b.cards)) if (b.cards[id].defId === baseId) b.cards[id].defId = card.id;
        const r = rand(seed * 7919 + n);
        for (let i = 0; i < 160 && !a.winner; i++) {
          const pid = a.pending[0]?.playerId ?? a.players[a.turn.active].id;
          const la = actionsOf(a, pid);
          const lb = actionsOf(b, pid);
          if (process.env.PARITY_DEBUG && JSON.stringify(lb) !== JSON.stringify(la))
            console.log(
              'A only',
              la.filter((x) => !lb.includes(x)),
              'B only',
              lb.filter((x) => !la.includes(x)),
              JSON.stringify(a.effects.map((e) => [e.defId, e.target, e.tokens])),
              JSON.stringify(b.effects.map((e) => [e.defId, e.target, e.tokens])),
            );
          expect(lb, `${baseId} seed ${seed} step ${i}: legal actions`).toEqual(la);
          if (!la.length) break;
          const mine = la.filter((x) => /"type":"(cast|respond)"/.test(x) && ids.some((id) => x.includes(`"cardId":"${id}"`)));
          const pick = JSON.parse(mine.length && r() < 0.8 ? mine[Math.floor(r() * mine.length)] : la[Math.floor(r() * la.length)]);
          if (mine.some((x) => x === JSON.stringify(pick))) played++;
          let ea: unknown = null;
          let eb: unknown = null;
          try {
            applyActionMut(a, { playerId: pid, action: pick });
          } catch (e) {
            ea = (e as Error).message;
          }
          try {
            applyActionMut(b, { playerId: pid, action: pick });
          } catch (e) {
            eb = (e as Error).message;
          }
          expect(!!eb, `${baseId} seed ${seed} step ${i}: error ${String(ea)} vs ${String(eb)}`).toBe(!!ea);
          expect(normal(b, card.id, baseId), `${baseId} seed ${seed} step ${i}`).toEqual(normal(a, card.id, baseId));
        }
      }
      expect(played, `${baseId} was hardly played`).toBeGreaterThanOrEqual(5);
    });
  });
});
