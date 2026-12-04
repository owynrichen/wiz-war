// Pure placement for the table dressing (wiz-war-8ew.40): the candle, coins, book and other clutter round the
// board, and a marker in each player's colour. No three.js here.
import { pilePlacement } from './pileLayout';

/** The table props, in tools/blender/table_props.py; one per table, except the per-player marker. */
export const TABLE_PROPS = ['prop-book', 'prop-candle', 'prop-dice-tray', 'prop-teacup', 'prop-scroll', 'prop-gems', 'prop-coins'] as const;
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
  'prop-book': 1, // modelled at real size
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
  'prop-book': 3.45,
  'prop-gems': 1.5,
  'prop-coins': 1.1,
  'prop-marker': 0.28,
};
/** Clear band round the board: the play areas (1.05 + half a 0.93 card, ~1.8 out) and the markers behind them. */
const CLEAR = 2.6;
/** The markers sit between the play areas and the props, behind the middle of their owner's side. */
const MARKER_OUT = 2.15;
/** The table model is 36 squares across, grown for big boards (Table in Tabletop3D.tsx). */
const TABLE_SIZE = 36;
/** How far the deck reaches out from its corner along the board edge (pileLayout: 2.35 + half a 0.93 card). */
const PILE_REACH_X = 2.35 + 0.93 / 2;
/** ...and out from the board edge (2.6 + half a card's length). */
const PILE_REACH_Z = 2.6 + (0.93 * 1052) / 670 / 2;

/** Half the table's width, centred under the board. */
export function tableHalf(board: { width: number; height: number }): number {
  return (TABLE_SIZE * Math.max(1, (Math.max(board.width, board.height) + 10) / TABLE_SIZE)) / 2;
}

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
  // one prop per board corner: the book far left and the tall candle far right (the far side, low z, is in view
  // of the Angled camera and nothing there stands between it and the board), the dice tray and teacup near
  const corners = [
    { id: 'prop-book', x: 0, z: 0, sx: -1, sz: -1 },
    { id: 'prop-candle', x: W, z: 0, sx: 1, sz: -1 },
    { id: 'prop-dice-tray', x: 0, z: H, sx: -1, sz: 1 },
    { id: 'prop-teacup', x: W, z: H, sx: 1, sz: 1 },
  ];
  const pileCorner = (c: { sx: number; sz: number }) => Math.sign(deck[0] - W / 2) === c.sx && Math.sign(deck[2] - H / 2) === c.sz;
  // each prop's front (glTF +Z) turned toward the board centre
  const face = (x: number, z: number) => Math.atan2(W / 2 - x, H / 2 - z);
  const out = (id: string) => CLEAR + PROP_RADIUS[id];
  const slot = (id: string): [number, number] => {
    const c = corners.find((k) => k.id === id);
    if (c) {
      // the corner with the deck and discard: a far-side prop moves on past them, away from the camera, where the
      // Angled view still sees it; a near-side one moves out sideways, level with the board
      if (pileCorner(c)) return c.sz < 0 ? [c.x - c.sx * 0.5, c.z + c.sz * (PILE_REACH_Z + 0.3 + PROP_RADIUS[id])] : [c.x + c.sx * (PILE_REACH_X + 0.3 + PROP_RADIUS[id]), c.z + c.sz * 1.0];
      return [c.x + c.sx * out(id), c.z + c.sz * out(id)];
    }
    // edges: the scroll's quill on the far side, gems and coins either side; the near side stays clear
    // (toward the far corner without the piles, as the prop pushed past them takes room there)
    if (id === 'prop-scroll') return [deck[2] < H / 2 && deck[0] > W / 2 ? W * 0.3 : W * 0.7, -out(id)];
    if (id === 'prop-gems') return [-out(id), H / 2];
    return [W + out(id), H / 2];
  };
  const placed: Placed[] = TABLE_PROPS.map((id) => {
    const [x, z] = slot(id);
    // the book lies a little askew, as if put down in passing
    return { id, pos: [x, 0, z], rot: face(x, z) + (id === 'prop-book' ? 0.3 : 0) };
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

// --- Magical artifact piles round the table edge (wiz-war-8ew.43.2) ---

/**
 * Each artifact's footprint on the table and height, in squares at scale 1 (measured from assets/models/artifacts.glb,
 * tools/blender/table_artifacts.py): the box x0..x1, z0..z1 about its origin, its height, and for the flat ones
 * others can stand on, `top`.
 */
export const ARTIFACT_SHAPE: Record<string, { x0: number; x1: number; z0: number; z1: number; h: number; top?: number }> = {
  'potion-round': { x0: -0.86, x1: 0.86, z0: -0.84, z1: 0.84, h: 2.44 },
  'potion-tall': { x0: -0.43, x1: 0.43, z0: -0.43, z1: 0.47, h: 3.47 },
  'potion-flask': { x0: -0.88, x1: 1.62, z0: -0.88, z1: 1.26, h: 2.66 },
  tomes: { x0: -2.44, x1: 2.4, z0: -1.89, z1: 2.02, h: 1.68, top: 1.68 },
  scrolls: { x0: -2.63, x1: 2.32, z0: -1.62, z1: 3.23, h: 0.82 },
  crystals: { x0: -1.29, x1: 1.24, z0: -1.26, z1: 1.13, h: 2.85 },
  orb: { x0: -1, x1: 1, z0: -1, z1: 1, h: 2.58 },
  'skull-candle': { x0: -0.91, x1: 0.92, z0: -1.23, z1: 1.56, h: 3.22 },
  orrery: { x0: -1.82, x1: 2.13, z0: -1.82, z1: 1.82, h: 3.81 },
  wands: { x0: -3, x1: 3.29, z0: -1.04, z1: 0.54, h: 0.85 },
  staff: { x0: -5, x1: 5.62, z0: -0.32, z1: 0.32, h: 0.73 },
  'rune-stones': { x0: -2.04, x1: 1.61, z0: -1.87, z1: 1.15, h: 0.98 },
  hourglass: { x0: -0.87, x1: 0.9, z0: -1, z1: 1, h: 3.5 },
  hoard: { x0: -2.25, x1: 2.59, z0: -2.04, z1: 1.87, h: 1.27 },
  mushrooms: { x0: -1.18, x1: 1.21, z0: -0.76, z1: 0.8, h: 2.04 },
  quills: { x0: -3.4, x1: 1.2, z0: -1.49, z1: 1.14, h: 4.89 },
  cauldron: { x0: -2.19, x1: 2.19, z0: -1.95, z1: 1.95, h: 2.76 },
  map: { x0: -4, x1: 4, z0: -2.75, z1: 2.75, h: 0.64, top: 0.64 },
  'moth-cage': { x0: -0.92, x1: 0.92, z0: -0.92, z1: 0.92, h: 3.39 },
};
/** Small pieces that may stand on a stack of tomes or a spread map. */
const STACKABLE = ['potion-round', 'potion-tall', 'orb', 'crystals', 'mushrooms', 'hourglass', 'skull-candle', 'moth-cage'];

/** Pieces a pile tends to start from. */
const BASES = ['tomes', 'map', 'hoard', 'cauldron', 'tomes'];

/** Clear ring round the board, the play areas and life dials (out to ~1.8) and the card piles, in squares. */
export const ARTIFACT_CLEAR = 1.5;
/** Typical gap between pile centres along the table edge, in squares (each step adds up to 75% more at random):
 * tight, so the piles crowd in and the table feels full (Owyn, wiz-war-8ew.50). */
export const PILE_SPACING = 0.5;
/** How many artifacts a table may hold. */
export const PILE_BUDGET = 90;

/** The Graphics "table props" setting as a pile budget (undefined: the default); ?piles=budget: still wins. */
export function propsBudget(density: 'off' | 'low' | 'normal' | 'high'): number | undefined {
  return density === 'normal' ? undefined : { off: 0, low: 24, high: Math.round(PILE_BUDGET * 1.6) }[density];
}

/** Pile tuning: the clear ring, pile spacing and budget (wiz-war-8ew.50: crowd the piles in so the table feels full). */
export interface PileTuning {
  clear?: number;
  spacing?: number;
  budget?: number;
  kinds?: number;
}

/** Reads `ring:1.5,spacing:3,budget:90` (any subset, from `?piles=`); unknown or bad values are dropped. */
export function parsePileTuning(text: string | null): PileTuning {
  const out: PileTuning = {};
  for (const part of (text ?? '').split(',')) {
    const [k, v] = part.split(':');
    const n = Number(v);
    if (!Number.isFinite(n) || v === undefined || v === '') continue;
    if (k === 'ring' && n >= 0) out.clear = n;
    else if (k === 'spacing' && n >= 1) out.spacing = n;
    else if (k === 'budget' && n >= 0) out.budget = Math.floor(n);
  }
  return out;
}
/** How far out from the board edge the play areas and life dials reach. */
export const PLAY_REACH = 1.05 + (0.93 * 1052) / 670 / 2;
/** The longest play area kept clear (cards in play and the life dial). */
export const PLAY_CARDS = 10;
/** Gap kept round the table props and markers. */
const PROP_GAP = 0.4;
/** The tallest artifact allowed by where it stands: low on the near side (between the Angled camera and the board),
 * mid-height at the near corners and the near half of the sides, anything on the far side and far corners. */
export function heightCap(board: { width: number; height: number }, x: number, z: number): number {
  const sideways = x < 0 || x > board.width;
  if (z > board.height) return sideways ? 2.7 : 1.3;
  if (z > board.height / 2) return 3;
  return Infinity;
}

export interface PlacedArtifact {
  /** the artifact's node name, artifact-<name> */
  id: string;
  pos: [number, number, number];
  rot: number;
  scale: number;
  /** index of the artifact it stands on */
  on?: number;
}

/** A turned box on the table: centre, unit axes and half sizes. */
export interface Box {
  c: [number, number];
  u: [number, number];
  v: [number, number];
  hu: number;
  hv: number;
  /** bounding radius, filled in on first use */
  r?: number;
}

/** The footprint of an artifact as placed (three.js turn about +Y: local x -> (cos, -sin), local z -> (sin, cos)). */
export function artifactBox(a: { id: string; pos: [number, number, number]; rot: number; scale: number }, shrink = 1): Box {
  const s = ARTIFACT_SHAPE[a.id.replace(/^artifact-/, '')];
  const cos = Math.cos(a.rot);
  const sin = Math.sin(a.rot);
  const mx = ((s.x0 + s.x1) / 2) * a.scale;
  const mz = ((s.z0 + s.z1) / 2) * a.scale;
  return {
    c: [a.pos[0] + mx * cos + mz * sin, a.pos[2] - mx * sin + mz * cos],
    u: [cos, -sin],
    v: [sin, cos],
    hu: ((s.x1 - s.x0) / 2) * a.scale * shrink,
    hv: ((s.z1 - s.z0) / 2) * a.scale * shrink,
  };
}

export function rectBox(x0: number, z0: number, x1: number, z1: number): Box {
  return { c: [(x0 + x1) / 2, (z0 + z1) / 2], u: [1, 0], v: [0, 1], hu: (x1 - x0) / 2, hv: (z1 - z0) / 2 };
}

export function boxCorners(b: Box): [number, number][] {
  return [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ].map(([i, j]) => [b.c[0] + b.u[0] * b.hu * i + b.v[0] * b.hv * j, b.c[1] + b.u[1] * b.hu * i + b.v[1] * b.hv * j]);
}

/** Whether two boxes overlap by more than `slack` (separating axis test). */
export function boxesOverlap(a: Box, b: Box, slack = 0): boolean {
  const d = [b.c[0] - a.c[0], b.c[1] - a.c[1]];
  // quick out: bounding circles apart (most pairs, once the table fills up)
  const reach = (a.r ??= Math.hypot(a.hu, a.hv)) + (b.r ??= Math.hypot(b.hu, b.hv)) - slack;
  if (reach <= 0 || d[0] * d[0] + d[1] * d[1] >= reach * reach) return false;
  for (const ax of [a.u, a.v, b.u, b.v]) {
    const r = (x: Box) => x.hu * Math.abs(x.u[0] * ax[0] + x.u[1] * ax[1]) + x.hv * Math.abs(x.v[0] * ax[0] + x.v[1] * ax[1]);
    if (Math.abs(d[0] * ax[0] + d[1] * ax[1]) >= r(a) + r(b) - slack) return false;
  }
  return true;
}

/** A small seeded random generator (mulberry32) from any seed. */
export function seededRandom(seed: number | string): () => number {
  let h = 1779033703;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 3432918353) >>> 0;
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The areas the artifacts keep clear of: the board with its play areas and life dials, and the card piles, each
 * grown by the clear ring; and the table props and markers. */
export function artifactKeepOut(board: { width: number; height: number }, players: { id: string; home: { x: number; y: number } | null }[], clear = ARTIFACT_CLEAR): Box[] {
  const homes = players.flatMap((p) => (p.home ? [p.home] : []));
  const ring = PLAY_REACH + clear;
  const out = [rectBox(-ring, -ring, board.width + ring, board.height + ring)];
  // a long play area (up to PLAY_CARDS cards and the dial) runs on past the board corner
  const reach = (PLAY_CARDS * (0.93 + 0.08)) / 2 + 0.93 / 2 + clear;
  for (const h of homes) {
    const c = { x: h.x + 0.5, z: h.y + 0.5 };
    const side = homeSide(board, h);
    const g = clear;
    if (side === 'N' || side === 'S') out.push(rectBox(c.x - reach, side === 'N' ? -ring : board.height - g, c.x + reach, side === 'N' ? g : board.height + ring));
    else out.push(rectBox(side === 'W' ? -ring : board.width - g, c.z - reach, side === 'W' ? g : board.width + ring, c.z + reach));
  }
  const { deck, discard } = pilePlacement(board, homes);
  const cw = 0.93 / 2 + clear;
  const ch = (0.93 * 1052) / 670 / 2 + clear;
  for (const p of [deck, discard]) out.push(rectBox(p[0] - cw, p[2] - ch, p[0] + cw, p[2] + ch));
  for (const p of dressingPlacement(board, players)) {
    const r = PROP_RADIUS[p.id] + PROP_GAP;
    out.push(rectBox(p.pos[0] - r, p.pos[2] - r, p.pos[0] + r, p.pos[2] + r));
  }
  return out;
}

/**
 * Piles of magical artifacts all round the table edge, the same for every viewer of a match (seeded): clusters of
 * two to six of varied size and turn, some standing on tomes or a map, keeping the clear ring, off the table props
 * and inside the table top, tall ones only where they don't stand between the camera and the board.
 * `budget` caps how many (fewer on low quality and phones) and `kinds` how many different artifacts (draw calls).
 */
export function artifactPlacement(
  board: { width: number; height: number },
  players: { id: string; home: { x: number; y: number } | null }[],
  seed: number | string,
  { budget = PILE_BUDGET, kinds = Object.keys(ARTIFACT_SHAPE).length, clear = ARTIFACT_CLEAR, spacing = PILE_SPACING }: PileTuning = {},
): PlacedArtifact[] {
  const rand = seededRandom(`${seed}:${board.width}x${board.height}`);
  const half = tableHalf(board);
  const cx = board.width / 2;
  const cz = board.height / 2;
  const keep = artifactKeepOut(board, players, clear);
  const table = rectBox(cx - half + 0.3, cz - half + 0.3, cx + half - 0.3, cz + half - 0.3);
  const inner = PLAY_REACH + clear;
  const all = Object.keys(ARTIFACT_SHAPE);
  // which artifacts this table uses: a seeded pick when kinds are cut down, always keeping a base to stack on
  const order = [...all].sort(() => rand() - 0.5);
  const types = new Set(order.slice(0, kinds));
  if (kinds < all.length && !types.has('tomes')) types.add('tomes');
  const placed: PlacedArtifact[] = [];
  // the placed pieces, bucketed in a coarse grid so each test only looks at its neighbours (dense piles stay quick)
  const CELL = 4;
  const grid = new Map<string, Box[]>();
  const cells = (b: Box, f: (k: string) => void) => {
    const r = (b.r ??= Math.hypot(b.hu, b.hv));
    for (let i = Math.floor((b.c[0] - r) / CELL); i <= Math.floor((b.c[0] + r) / CELL); i++) for (let j = Math.floor((b.c[1] - r) / CELL); j <= Math.floor((b.c[1] + r) / CELL); j++) f(`${i},${j}`);
  };
  const addBox = (b: Box) => cells(b, (k) => (grid.get(k) ?? grid.set(k, []).get(k)!).push(b));
  const hits = (b: Box, slack = 0) => {
    let hit = false;
    cells(b, (k) => (hit ||= !!grid.get(k)?.some((o) => boxesOverlap(o, b, slack))));
    return hit;
  };
  const used: Record<string, number> = {};
  const inside = (b: Box) => boxCorners(b).every(([x, z]) => Math.abs(x - table.c[0]) <= table.hu && Math.abs(z - table.c[1]) <= table.hv);
  // a bound on the work: a crowded or cramped table stops looking for room rather than trying every spot in vain
  let work = 2500;
  const fits = (a: PlacedArtifact) => {
    work--;
    const s = ARTIFACT_SHAPE[a.id.slice('artifact-'.length)];
    if (s.h * a.scale > heightCap(board, a.pos[0], a.pos[2])) return false;
    const b = artifactBox(a);
    if (!inside(b)) return false;
    if (keep.some((k) => boxesOverlap(k, b))) return false;
    return !hits(b, 0.05);
  };
  // pick the least used artifact that may stand here (ties at random)
  const pick = (x: number, z: number, list: string[]) => {
    const cap = heightCap(board, x, z);
    const ok = list.filter((n) => types.has(n) && ARTIFACT_SHAPE[n].h * 0.85 <= cap);
    if (!ok.length) return null;
    const least = Math.min(...ok.map((n) => used[n] ?? 0));
    const best = ok.filter((n) => (used[n] ?? 0) <= least + (rand() < 0.3 ? 1 : 0));
    return best[Math.floor(rand() * best.length)];
  };
  // walk round the table edge, one pile every few squares, at a seeded depth in the band between the ring and the edge
  const W = board.width + 2 * inner;
  const H = board.height + 2 * inner;
  const perimeter = 2 * (W + H);
  let along = rand() * 4;
  const spot = (t: number, depth: number): [number, number] => {
    t = ((t % perimeter) + perimeter) % perimeter;
    if (t < W) return [-inner + t, -inner - depth];
    if ((t -= W) < H) return [board.width + inner + depth, -inner + t];
    if ((t -= H) < W) return [board.width + inner - t, board.height + inner + depth];
    t -= W;
    return [-inner - depth, board.height + inner - t];
  };
  const room = Math.max(1, half - Math.max(board.width, board.height) / 2 - inner);
  // two rounds: piles near the ring, then more filling the gaps further out
  for (let round = 0; round < 2; round++, along = rand() * 4) placePiles(round);
  function placePiles(round: number) {
    while (along < perimeter && placed.length < budget && work > 0) {
      const [px, pz] = spot(along, room * (round ? 0.45 + 0.5 * rand() : 0.1 + 0.4 * rand()));
      // spot already taken (piles crowd in): move on
      if (hits(rectBox(px - 0.3, pz - 0.3, px + 0.3, pz + 0.3))) {
        along += spacing * (1 + rand() * 0.75);
        continue;
      }
      const size = 3 + Math.floor(rand() * 4);
      let misses = 0;
      for (let k = 0; k < size && placed.length < budget; k++) {
        // most piles start from something to lean on or stand things on
        const name = (k === 0 && rand() < 0.6 && pick(px, pz, BASES)) || pick(px, pz, all);
        if (!name) break;
        // a crowded spot: once two pieces find no room, the pile is done (keeps dense layouts quick)
        if (misses >= 2) break;
        let fitted = false;
        for (let tries = 0; tries < 12; tries++) {
          const spread = 1.5 + k + tries * 0.25;
          const ang = rand() * Math.PI * 2;
          const a: PlacedArtifact = {
            id: `artifact-${name}`,
            pos: [px + Math.cos(ang) * spread * rand(), 0, pz + Math.sin(ang) * spread * rand()],
            rot: rand() * Math.PI * 2,
            scale: 0.8 + rand() * 0.35,
          };
          if (!fits(a)) continue;
          placed.push(a);
          addBox(artifactBox(a));
          used[name] = (used[name] ?? 0) + 1;
          // now and then a small piece stands on the tomes or the map
          const top = ARTIFACT_SHAPE[name].top;
          if (top && rand() < 0.75 && placed.length < budget) stackOn(placed.length - 1, top);
          fitted = true;
          break;
        }
        if (!fitted) misses++;
      }
      along += spacing * (1 + rand() * 0.75);
    }
  }
  function stackOn(i: number, top: number) {
    const base = placed[i];
    const area = artifactBox(base, 0.75);
    const count = 1 + Math.floor(rand() * 2);
    const onTop: Box[] = [];
    for (let n = 0; n < count && placed.length < budget; n++) {
      const name = pick(base.pos[0], base.pos[2], STACKABLE);
      if (!name) return;
      for (let tries = 0; tries < 10; tries++) {
        const a: PlacedArtifact = {
          id: `artifact-${name}`,
          pos: [area.c[0] + (rand() - 0.5) * area.hu, top * base.scale, area.c[1] + (rand() - 0.5) * area.hv],
          rot: rand() * Math.PI * 2,
          scale: 0.6 + rand() * 0.25,
          on: i,
        };
        const b = artifactBox(a);
        const corners = boxCorners(b);
        const within = corners.every(([x, z]) => {
          const d = [x - area.c[0], z - area.c[1]];
          return Math.abs(d[0] * area.u[0] + d[1] * area.u[1]) <= area.hu && Math.abs(d[0] * area.v[0] + d[1] * area.v[1]) <= area.hv;
        });
        const tall = a.pos[1] + ARTIFACT_SHAPE[name].h * a.scale;
        if (!within || tall > heightCap(board, a.pos[0], a.pos[2]) || onTop.some((o) => boxesOverlap(o, b))) continue;
        placed.push(a);
        onTop.push(b);
        used[name] = (used[name] ?? 0) + 1;
        break;
      }
    }
  }
  return placed;
}
