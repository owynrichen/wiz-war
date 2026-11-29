// Pure placement for the table dressing (wiz-war-8ew.40): the candle, coins, book and other clutter round the
// board, and a marker in each player's colour. No three.js here.
import { pilePlacement } from './pileLayout';

/** The table props, in tools/blender/table_props.py; one per table, except the per-player marker. */
export const TABLE_PROPS = ['prop-candle', 'prop-teacup', 'prop-dice-tray', 'prop-scroll', 'prop-book', 'prop-gems', 'prop-coins'] as const;
export const MARKER = 'prop-marker';
/**
 * The models are built at miniature scale; on the table each is drawn at real-world size against the board
 * (a sector is ~10 in, so a square is ~2 in): a 6.5 in candle, a 6 in saucer, an 8 x 11 in spellbook, an 8 in
 * dice tray, a 9 in scroll, 1 in coins and gems, 1.3 in markers.
 */
export const PROP_SCALE: Record<string, number> = {
  'prop-candle': 6.5,
  'prop-teacup': 7.5,
  'prop-dice-tray': 5,
  'prop-scroll': 7.5,
  'prop-book': 9,
  'prop-gems': 5,
  'prop-coins': 4,
  'prop-marker': 2.6,
};
/** Furthest each prop reaches from its centre on the table, in squares (after PROP_SCALE). */
export const PROP_RADIUS: Record<string, number> = {
  'prop-candle': 1.65,
  'prop-teacup': 1.55,
  'prop-dice-tray': 2.45,
  'prop-scroll': 2.75,
  'prop-book': 3.5,
  'prop-gems': 1.5,
  'prop-coins': 1.1,
  'prop-marker': 0.28,
};
/** Clear band round the board: the play areas (1.05 + half a 0.93 card, ~1.8 out) and the markers behind them. */
const CLEAR = 2.6;
/** The markers sit between the play areas and the props, behind the middle of their owner's side. */
const MARKER_OUT = 2.15;

export interface Placed {
  id: string;
  pos: [number, number, number];
  /** turn about the vertical axis, radians */
  rot: number;
  playerId?: string;
}

type Side = 'N' | 'S' | 'W' | 'E';

/** The board side nearest a home (as playAreaSlots in Board3D picks it). */
export function homeSide(board: { width: number; height: number }, home: { x: number; y: number }): Side {
  const c = { x: home.x + 0.5, z: home.y + 0.5 };
  const dists = { N: c.z, S: board.height - c.z, W: c.x, E: board.width - c.x };
  return (Object.keys(dists) as Side[]).reduce((a, b) => (dists[b] < dists[a] ? b : a));
}

/**
 * Where each prop goes: the three board corners without the deck and discard, then one prop on each edge,
 * all beyond the play areas and life dials; and a marker per player behind their play area.
 */
export function dressingPlacement(board: { width: number; height: number }, players: { id: string; home: { x: number; y: number } | null }[]): Placed[] {
  const homes = players.flatMap((p) => (p.home ? [p.home] : []));
  const { deck } = pilePlacement(board, homes);
  const W = board.width;
  const H = board.height;
  // the three corners without the deck and discard, far side (low z, away from the Angled camera) first: the
  // tall candle and teacup go there, so they never stand between the camera and the board
  const corners = [
    { x: 0, z: 0, sx: -1, sz: -1 },
    { x: W, z: 0, sx: 1, sz: -1 },
    { x: W, z: H, sx: 1, sz: 1 },
    { x: 0, z: H, sx: -1, sz: 1 },
  ].filter((c) => Math.sign(deck[0] - W / 2) !== c.sx || Math.sign(deck[2] - H / 2) !== c.sz);
  corners.sort((a, b) => a.z - b.z);
  // each prop's front (glTF +Z) turned toward the board centre
  const face = (x: number, z: number) => Math.atan2(W / 2 - x, H / 2 - z);
  const out = (id: string) => CLEAR + PROP_RADIUS[id];
  const slot = (id: string, i: number): [number, number] => {
    if (i < 3) {
      const c = corners[i];
      return [c.x + c.sx * out(id), c.z + c.sz * out(id)];
    }
    // edges: the scroll's quill on the far side, the flat book on the near side, gems and coins either side
    if (i === 3) return [W / 2, -out(id)];
    if (i === 4) return [W / 2, H + out(id)];
    if (i === 5) return [-out(id), H / 2];
    return [W + out(id), H / 2];
  };
  const placed: Placed[] = TABLE_PROPS.map((id, i) => {
    const [x, z] = slot(id, i);
    return { id, pos: [x, 0, z], rot: face(x, z) };
  });
  for (const p of players) {
    if (!p.home) continue;
    const side = homeSide(board, p.home);
    const along = { x: p.home.x + 0.5, z: p.home.y + 0.5 };
    const pos: [number, number, number] =
      side === 'N' ? [along.x, 0, -MARKER_OUT] : side === 'S' ? [along.x, 0, H + MARKER_OUT] : side === 'W' ? [-MARKER_OUT, 0, along.z] : [W + MARKER_OUT, 0, along.z];
    placed.push({ id: MARKER, pos, rot: 0, playerId: p.id });
  }
  return placed;
}
