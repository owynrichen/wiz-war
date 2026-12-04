import { describe, expect, it } from 'vitest';
import {
  ARTIFACT_CLEAR,
  ARTIFACT_SHAPE,
  artifactBox,
  artifactKeepOut,
  artifactPlacement,
  parsePileTuning,
  boxCorners,
  boxesOverlap,
  dressingPlacement,
  heightCap,
  MARKER,
  PLAY_CARDS,
  PLAY_REACH,
  PROP_RADIUS,
  rectBox,
  TABLE_PROPS,
  tableHalf,
} from '../src/dressingLayout';
import { pilePlacement } from '../src/pileLayout';
import { playAreaSlots } from '../src/Board3D';

const CARD_W = 0.93;
const CARD_H = (CARD_W * 1052) / 670;

describe('table dressing', () => {
  const cases = [
    {
      board: { width: 10, height: 10 },
      homes: [
        { x: 0, y: 0 },
        { x: 9, y: 9 },
        { x: 9, y: 0 },
      ],
    },
    {
      board: { width: 10, height: 10 },
      homes: [
        { x: 9, y: 9 },
        { x: 0, y: 9 },
        { x: 9, y: 0 },
      ],
    }, // piles far left
    {
      board: { width: 10, height: 10 },
      homes: [
        { x: 0, y: 0 },
        { x: 0, y: 9 },
        { x: 9, y: 9 },
      ],
    }, // piles far right
    {
      board: { width: 15, height: 10 },
      homes: [
        { x: 0, y: 0 },
        { x: 14, y: 9 },
        { x: 14, y: 0 },
      ],
    },
    {
      board: { width: 10, height: 5 },
      homes: [
        { x: 0, y: 0 },
        { x: 9, y: 4 },
      ],
    }, // boards are 2x2 sectors of 5 at most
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
      for (const a of placed) for (const b of placed) if (a !== b) expect(Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2])).toBeGreaterThan(r(a) + r(b));
      // a long play area still ends before the props
      for (const h of homes) for (const s of playAreaSlots(board, h, 12)) for (const p of placed) expect(Math.hypot(s.pos[0] - p.pos[0], s.pos[2] - p.pos[2])).toBeGreaterThan(r(p) + CARD_H / 2);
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

describe('artifact piles', () => {
  const players = (homes: { x: number; y: number }[]) => homes.map((home, i) => ({ id: `p${i}`, home }));
  const cases = [
    {
      board: { width: 10, height: 10 },
      homes: [
        { x: 0, y: 0 },
        { x: 9, y: 9 },
      ],
    },
    {
      board: { width: 10, height: 10 },
      homes: [
        { x: 0, y: 0 },
        { x: 9, y: 9 },
        { x: 9, y: 0 },
      ],
    },
    {
      board: { width: 15, height: 10 },
      homes: [
        { x: 0, y: 0 },
        { x: 14, y: 9 },
        { x: 14, y: 0 },
      ],
    },
    {
      board: { width: 20, height: 20 },
      homes: [
        { x: 0, y: 0 },
        { x: 19, y: 19 },
        { x: 19, y: 0 },
        { x: 0, y: 19 },
      ],
    },
  ];
  // the clear ring is tunable (?piles=ring:…): the default and 2.5, 1.5 and 1.0
  for (const clear of [...new Set([ARTIFACT_CLEAR, 2.5, 1.5, 1.0])])
    for (const { board, homes } of cases)
      for (const seed of [1, 'abc', 987654]) {
        const ps = players(homes);
        const tune = clear === ARTIFACT_CLEAR ? {} : { clear };
        const placed = artifactPlacement(board, ps, seed, tune);
        const label = `${board.width}x${board.height}, ${homes.length} players, seed ${seed}, ring ${clear}`;
        const ground = placed.filter((a) => a.on === undefined);

        it(`fills the table edge, the same for every viewer (${label})`, () => {
          expect(placed.length).toBeGreaterThanOrEqual(board.width >= 20 ? 8 : 15);
          expect(artifactPlacement(board, ps, seed, tune)).toEqual(placed);
          expect(new Set(placed.map((a) => a.id)).size).toBeGreaterThanOrEqual(8);
          expect(new Set(placed.map((a) => a.scale)).size).toBeGreaterThan(placed.length / 2);
        });

        it(`keeps the artifacts apart, on the table and clear of the ring, piles and props (${label})`, () => {
          const half = tableHalf(board);
          for (const a of placed)
            for (const [x, z] of boxCorners(artifactBox(a))) {
              expect(Math.abs(x - board.width / 2)).toBeLessThan(half);
              expect(Math.abs(z - board.height / 2)).toBeLessThan(half);
            }
          // the clear ring: `clear` squares past the play areas and life dials, and round the card piles
          const ring = PLAY_REACH + clear;
          expect(ring).toBeGreaterThanOrEqual(1.05 + CARD_H / 2 + clear - 1e-9);
          for (const a of placed) for (const k of artifactKeepOut(board, ps, clear)) expect(boxesOverlap(k, artifactBox(a))).toBe(false);
          // whatever the ring, never on the board or within it
          for (const a of placed) expect(boxesOverlap(artifactBox(a), rectBox(-PLAY_REACH, -PLAY_REACH, board.width + PLAY_REACH, board.height + PLAY_REACH))).toBe(false);
          for (const a of ground) for (const b of ground) if (a !== b) expect(boxesOverlap(artifactBox(a), artifactBox(b), 0.05)).toBe(false);
          for (const h of homes)
            for (const s of playAreaSlots(board, h, PLAY_CARDS))
              for (const a of placed)
                expect(boxesOverlap(artifactBox(a), rectBox(s.pos[0] - clear - CARD_H / 2, s.pos[2] - clear - CARD_H / 2, s.pos[0] + clear + CARD_H / 2, s.pos[2] + clear + CARD_H / 2))).toBe(false);
        });

        it(`stands stacked pieces on their base, and keeps tall ones out of the camera's way (${label})`, () => {
          for (const a of placed) {
            const s = ARTIFACT_SHAPE[a.id.slice('artifact-'.length)];
            expect(a.pos[1] + s.h * a.scale).toBeLessThanOrEqual(heightCap(board, a.pos[0], a.pos[2]));
            if (a.on === undefined) continue;
            const base = placed[a.on];
            expect(base.on).toBeUndefined();
            expect(a.pos[1]).toBeCloseTo(ARTIFACT_SHAPE[base.id.slice('artifact-'.length)].top! * base.scale);
            const area = artifactBox(base);
            for (const [x, z] of boxCorners(artifactBox(a))) {
              const d = [x - area.c[0], z - area.c[1]];
              expect(Math.abs(d[0] * area.u[0] + d[1] * area.u[1])).toBeLessThanOrEqual(area.hu + 1e-9);
              expect(Math.abs(d[0] * area.v[0] + d[1] * area.v[1])).toBeLessThanOrEqual(area.hv + 1e-9);
            }
          }
          // on the near side, between the Angled camera and the board, only low pieces
          for (const a of placed) if (a.pos[2] > board.height && a.pos[0] > 0 && a.pos[0] < board.width) expect(a.pos[1] + ARTIFACT_SHAPE[a.id.slice(9)].h * a.scale).toBeLessThanOrEqual(1.3);
        });

        it(`puts fewer pieces and kinds out on low quality (${label})`, () => {
          const low = artifactPlacement(board, ps, seed, { ...tune, budget: 24, kinds: 9 });
          expect(low.length).toBeLessThanOrEqual(24);
          expect(new Set(low.map((a) => a.id)).size).toBeLessThanOrEqual(10);
        });
      }
});

describe('pile tuning', () => {
  it('reads ?piles= and drops bad values', () => {
    expect(parsePileTuning('ring:1.5,spacing:3,budget:90')).toEqual({ clear: 1.5, spacing: 3, budget: 90 });
    expect(parsePileTuning('ring:-1,spacing:0,budget:x,foo:2')).toEqual({});
    expect(parsePileTuning(null)).toEqual({});
  });
  it('crowds more pieces in by default than the old wide ring and spacing', () => {
    const board = { width: 10, height: 10 };
    const ps = [
      { id: 'p0', home: { x: 0, y: 0 } },
      { id: 'p1', home: { x: 9, y: 9 } },
    ];
    expect(artifactPlacement(board, ps, 1).length).toBeGreaterThan(artifactPlacement(board, ps, 1, { clear: 2.5, spacing: 4, budget: 60 }).length);
  });
  it('lays out a big, dense table quickly', () => {
    const board = { width: 20, height: 20 };
    const ps = [
      { x: 0, y: 0 },
      { x: 19, y: 19 },
      { x: 19, y: 0 },
      { x: 0, y: 19 },
    ].map((home, i) => ({ id: `p${i}`, home }));
    artifactPlacement(board, ps, 0);
    const t0 = performance.now();
    for (const seed of [1, 2, 3, 4, 5]) artifactPlacement(board, ps, seed);
    // ~5 ms each on a laptop; loose so a busy CI machine doesn't flake
    expect((performance.now() - t0) / 5).toBeLessThan(40);
  });
});
