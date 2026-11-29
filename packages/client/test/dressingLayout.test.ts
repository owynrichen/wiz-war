import { describe, expect, it } from 'vitest';
import { dressingPlacement, MARKER, PROP_RADIUS, TABLE_PROPS, tableHalf } from '../src/dressingLayout';
import { pilePlacement } from '../src/pileLayout';
import { playAreaSlots } from '../src/Board3D';

const CARD_W = 0.93;
const CARD_H = (CARD_W * 1052) / 670;

describe('table dressing', () => {
  const cases = [
    { board: { width: 10, height: 10 }, homes: [{ x: 0, y: 0 }, { x: 9, y: 9 }, { x: 9, y: 0 }] },
    { board: { width: 10, height: 10 }, homes: [{ x: 9, y: 9 }, { x: 0, y: 9 }, { x: 9, y: 0 }] }, // piles far left
    { board: { width: 10, height: 10 }, homes: [{ x: 0, y: 0 }, { x: 0, y: 9 }, { x: 9, y: 9 }] }, // piles far right
    { board: { width: 15, height: 10 }, homes: [{ x: 0, y: 0 }, { x: 14, y: 9 }, { x: 14, y: 0 }] },
    { board: { width: 10, height: 5 }, homes: [{ x: 0, y: 0 }, { x: 9, y: 4 }] }, // boards are 2x2 sectors of 5 at most
  ];
  for (const { board, homes } of cases) {
    const players = homes.map((home, i) => ({ id: `p${i}`, home }));
    const placed = dressingPlacement(board, players);
    const props = placed.filter((p) => p.id !== MARKER);
    const r = (p: { id: string }) => PROP_RADIUS[p.id];
    const outside = (p: { pos: number[] }) => Math.max(-p.pos[0], p.pos[0] - board.width, -p.pos[2], p.pos[2] - board.height);

    it(`places every prop once and a marker per player (${board.width}x${board.height})`, () => {
      expect(props.map((p) => p.id).sort()).toEqual([...TABLE_PROPS].sort());
      expect(placed.filter((p) => p.id === MARKER).map((p) => p.playerId)).toEqual(players.map((p) => p.id));
    });

    it(`keeps everything off the board and clear of play areas, piles and each other (${board.width}x${board.height})`, () => {
      const reach = 1.05 + CARD_H / 2;
      for (const p of placed) expect(outside(p) - r(p)).toBeGreaterThan(reach);
      const { deck, discard } = pilePlacement(board, homes);
      for (const pile of [deck, discard])
        for (const p of placed) {
          const gapX = Math.abs(p.pos[0] - pile[0]) - CARD_W / 2 - r(p);
          const gapZ = Math.abs(p.pos[2] - pile[2]) - CARD_H / 2 - r(p);
          expect(Math.max(gapX, gapZ)).toBeGreaterThan(0);
        }
      for (const a of placed)
        for (const b of placed) if (a !== b) expect(Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2])).toBeGreaterThan(r(a) + r(b));
      // a long play area still ends before the props
      for (const h of homes)
        for (const s of playAreaSlots(board, h, 12))
          for (const p of placed) expect(Math.hypot(s.pos[0] - p.pos[0], s.pos[2] - p.pos[2])).toBeGreaterThan(r(p) + CARD_H / 2);
    });

    it(`keeps the book and the tall candle on the far side, in view of the Angled camera (${board.width}x${board.height})`, () => {
      // the Angled camera looks across the board from the near (high z) side: the far side and the sides are in
      // view, anything well past the near edge is behind it
      for (const id of ['prop-book', 'prop-candle']) expect(props.find((p) => p.id === id)!.pos[2]).toBeLessThan(board.height / 2);
      for (const p of placed) expect(p.pos[2] - r(p)).toBeLessThan(board.height + 6);
    });

    it(`puts every prop wholly on the table top (${board.width}x${board.height})`, () => {
      const half = tableHalf(board);
      for (const p of placed) {
        expect(Math.abs(p.pos[0] - board.width / 2) + r(p)).toBeLessThan(half);
        expect(Math.abs(p.pos[2] - board.height / 2) + r(p)).toBeLessThan(half);
      }
    });
  }
});
