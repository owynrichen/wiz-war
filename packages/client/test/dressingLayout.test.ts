import { describe, expect, it } from 'vitest';
import { dressingPlacement, MARKER, PROP_RADIUS, TABLE_PROPS } from '../src/dressingLayout';
import { pilePlacement } from '../src/pileLayout';
import { playAreaSlots } from '../src/Board3D';

const CARD_W = 0.93;
const CARD_H = (CARD_W * 1052) / 670;

describe('table dressing', () => {
  for (const board of [{ width: 10, height: 10 }, { width: 15, height: 10 }, { width: 20, height: 20 }]) {
    const homes = [{ x: 0, y: 0 }, { x: board.width - 1, y: board.height - 1 }, { x: board.width - 1, y: 0 }];
    const players = homes.map((home, i) => ({ id: `p${i}`, home }));
    const placed = dressingPlacement(board, players);
    const props = placed.filter((p) => p.id !== MARKER);
    const r = (p: { id: string }) => PROP_RADIUS[p.id];
    const outside = (p: { pos: number[] }) => Math.max(-p.pos[0], p.pos[0] - board.width, -p.pos[2], p.pos[2] - board.height);

    it(`places every prop once and a marker per player (${board.width}x${board.height})`, () => {
      expect(props.map((p) => p.id).sort()).toEqual([...TABLE_PROPS].sort());
      expect(placed.filter((p) => p.id === MARKER).map((p) => p.playerId)).toEqual(['p0', 'p1', 'p2']);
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

    it(`keeps the tall candle on the far side, away from the Angled camera (${board.width}x${board.height})`, () => {
      const candle = props.find((p) => p.id === 'prop-candle')!;
      expect(candle.pos[2]).toBeLessThan(0);
    });
  }
});
