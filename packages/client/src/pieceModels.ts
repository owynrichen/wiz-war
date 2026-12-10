// Which model (and look) stands for each game piece (wiz-war-8ew.31). Shared by the 3D board and the 2D
// board's top-down renders, so both always show the same art. Light: no three.js here.
import { CARD_DEFS, type GameView, type Pos } from '@wizwar/engine';
import { colorHex } from './Board';
import { treasureParts, treasureStyle } from './treasureKit';
import { lookOf, lookParts } from './wizardLook';

type BoardObject = GameView['objects'][number];
type Player = GameView['players'][number];

/** The form a wizard is transformed into (card name as a slug: "golem-form"), or null. */
export function formOf(view: GameView, pid: string): string | null {
  const p = view.players.find((x) => x.id === pid);
  const e = p?.transformation ? view.effects.find((x) => x.id === p.transformation) : null;
  return e ? (CARD_DEFS[e.defId]?.name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-') : null;
}

/** A wizard's model, colour and kit parts: the form's model when transformed, else their chosen look. */
export function wizardModel(view: GameView, p: Player): { id: string; tint: string; parts?: string[] } {
  const form = formOf(view, p.id);
  // a form keeps the wizard's look parts, so a form with body variants (Big Man) matches the wizard's body
  return form ? { id: `form-${form.replace(/-(form|body)$/, '')}`, tint: colorHex(p.color), parts: lookParts(lookOf(p)) } : { id: 'wizard', tint: colorHex(p.color), parts: lookParts(lookOf(p)) };
}

/** Card id without its school prefix: elemental-fireball -> fireball. */
export const slug = (defId: string) => defId.replace(/^(cantrip|blackcantrip|alchemy|conjuring|elemental|mentalism|mutation|thaumaturgy)-/, '');

/** A board object's model: its kind, a dropped item's own model, or a trap (real only to its owner). */
export function objectModelId(view: GameView, o: BoardObject, me: string | null): string {
  if (o.kind === 'item') {
    const defId = o.cardId ? view.cards[o.cardId]?.defId : undefined;
    return defId ? `item-${slug(defId)}` : 'dropped-item';
  }
  if (o.kind === 'trap') {
    if (o.ownerId !== me || !o.data?.real) return 'trap';
    const defId = view.effects.find((e) => e.id === o.effectId)?.defId;
    return defId ? `trap-${slug(defId)}` : 'trap';
  }
  return o.kind;
}

/** Glowing dropped items (tools/blender/items.py): the colour of the light they cast on the floor and on
 * pieces nearby. Items lie in the square's front-left corner. */
export const ITEM_GLOW: Record<string, string> = {
  'item-boomstone': '#ff7a2a',
  'item-brainstone': '#9b5de5',
  'item-lifestone': '#3ddc84',
  'item-mightstone': '#d0402e',
  'item-powerstone': '#f1c40f',
  'item-speedstone': '#4fc3f7',
  'item-spellstone': '#3d6bfe',
  'item-visionstone': '#a7f3eb',
  'item-bloodshard': '#ff3048',
};
export const ITEM_GLOW_AT: [number, number, number] = [-0.22, 0.12, 0.22];

/** The colour of the wizard who created a wall (or other effect), for its glow. */
export function casterColor(view: GameView, effectId: string | undefined): string | undefined {
  const fx = effectId ? view.effects.find((x) => x.id === effectId) : undefined;
  const caster = fx ? view.players.find((x) => x.id === fx.casterId) : undefined;
  return caster ? colorHex(caster.color) : undefined;
}

/** The 2D board's raised view for upright edge pieces whose face identifies them (doors, portals): the
 * camera leans this far (radians) from straight down toward the piece's front, so from above they read as a
 * door or an archway rather than a short wall. On a vertical edge the image is turned to lie along it. */
export const UPRIGHT_TILT = 0.85;

/** Which way a held door opens: away from its holder, toward its back (local -Z) when they stand in front.
 * `center` is the edge's centre in board units (x, z), `horizontal` whether it runs along x; `from`, the square
 * of a wizard walking through it, replaces the holder's square. */
export function doorAway(view: GameView, heldBy: string | undefined, horizontal: boolean, center: [number, number], from?: Pos): 'front' | 'back' {
  const p = from ?? (heldBy ? view.players.find((x) => x.id === heldBy)?.pos : undefined);
  const front = p ? (horizontal ? p.y + 0.5 > center[1] : p.x + 0.5 > center[0]) : false;
  return front ? 'back' : 'front';
}

/** A door's hinge angle: closed, or open toward `away` (a negative turn about Y swings it toward +Z). */
export function doorSwing(open: boolean, away: 'front' | 'back'): number {
  return open ? (away === 'back' ? Math.PI / 2.2 : -Math.PI / 2.2) : 0;
}

// ---------------------------------------------------------------------------
// Printed walls: the sector glow at their base, and their damage models

type Board = GameView['board'];
const SECTOR_GLOW: Record<string, string> = { red: '#ff3d2e', yellow: '#ffd23f', blue: '#3d8bff', green: '#3ddc6a', purple: '#b04dff' };

/** Glow colour of the sector a board point lies in (walls on a sector seam take either side's). */
export function sectorGlowAt(board: Board, x: number, y: number): string {
  return sectorGlowIn(board, x, y) ?? '#f3c96b';
}

function sectorGlowIn(board: Board, x: number, y: number): string | null {
  for (const s of board.sectors) {
    if (x >= s.origin.x && x <= s.origin.x + 5 && y >= s.origin.y && y <= s.origin.y + 5) return SECTOR_GLOW[s.sectorId.split('-')[0]] ?? '#f3c96b';
  }
  return null;
}

/**
 * Glow colours for the two faces of a wall: [front (+Z in the model), back]. Each face takes the colour of
 * the sector it faces, so a wall between two sectors glows in both; an outer wall uses its inner side's.
 */
export function wallSideGlows(board: Board, w: Pick<WallSpot, 'center' | 'horizontal'>): [string, string] {
  const [x, , z] = w.center;
  // the model's +Z faces +z for horizontal walls and +x for vertical ones (turned a quarter about Y)
  const front = w.horizontal ? sectorGlowIn(board, x, z + 0.5) : sectorGlowIn(board, x + 0.5, z);
  const back = w.horizontal ? sectorGlowIn(board, x, z - 0.5) : sectorGlowIn(board, x - 0.5, z);
  return [front ?? back ?? '#f3c96b', back ?? front ?? '#f3c96b'];
}

/** Model for a printed wall's damage: cracked below half its cracks, broken from half until it falls. */
export function wallModelId(cracks = 0, maxCracks: number | null = null): 'wall' | 'wall-cracked' | 'wall-broken' {
  if (cracks <= 0) return 'wall';
  return maxCracks && cracks / maxCracks >= 0.5 ? 'wall-broken' : 'wall-cracked';
}

export interface WallSpot {
  key: string;
  center: [number, number, number];
  horizontal: boolean;
  cracks?: number;
  maxCracks?: number | null;
  /** force a look ('', '-b', '-c'), for the Library; otherwise picked by position */
  look?: string;
}

/** The looks of printed walls and columns (wiz-war-8ew.30): model `<id><look>`, e.g. wall-cracked-b, column-c. */
export const PIECE_LOOKS = ['', '-b', '-c'] as const;

/** The look for a wall or column at board position (x, z), the same every time for that spot. */
export function lookAt(x: number, z: number): string {
  const h = (Math.imul(Math.round(x * 2), 73856093) ^ Math.imul(Math.round(z * 2), 19349663)) >>> 0;
  return PIECE_LOOKS[(h >>> 3) % PIECE_LOOKS.length];
}

/** The model for a piece in a look: `<id><look>` when that file exists, else the plain model. */
export function lookModel(id: string, look: string, has: (id: string) => boolean): string {
  return look && has(id + look) ? id + look : id;
}

/** A treasure's model, its owner's colour and chest style (smaller and maybe a sack when carried). */
export function treasureModel(view: GameView, ownerId: string, carried = false): { id: string; tint: string; glow: string; parts: string[] } {
  const owner = view.players.find((p) => p.id === ownerId);
  const tint = colorHex(owner?.color ?? '');
  // glow: the runic coffer's runes shine in the owner's colour too
  return { id: 'treasure', tint, glow: tint, parts: treasureParts(treasureStyle(ownerId, owner?.look), carried) };
}

export interface TreasureSpot {
  /** offset within the square, in squares from its top-left corner */
  dx: number;
  dz: number;
  /** a little turn, fixed per treasure, so chests don't all face the same way */
  turn: number;
}

/**
 * Where each treasure on the floor sits within its square: centred on the square (the painted treasure pad), or
 * tucked into a corner while a wizard stands there so it doesn't hide the wizard; several on one square spread
 * apart. Shared by the 3D and 2D boards.
 */
export function treasureSpots(view: GameView, ground: { id: string; pos?: { x: number; y: number } | null }[]): Map<string, TreasureSpot> {
  const out = new Map<string, TreasureSpot>();
  const bySquare = new Map<string, string[]>();
  for (const t of ground) {
    if (!t.pos) continue;
    const k = `${t.pos.x},${t.pos.y}`;
    bySquare.set(k, [...(bySquare.get(k) ?? []), t.id]);
  }
  for (const [k, ids] of bySquare) {
    const [x, y] = k.split(',').map(Number);
    const occupied = view.players.some((p) => p.alive && p.pos.x === x && p.pos.y === y);
    ids.forEach((id, i) => {
      const turn = 0.4 + ([...id].reduce((a, c) => a + c.charCodeAt(0), 0) % 7) * 0.35;
      const spread = ids.length > 1 ? (i - (ids.length - 1) / 2) * 0.24 : 0;
      out.set(id, occupied ? { dx: 0.27 + spread * 0.6, dz: 0.27, turn } : { dx: 0.5 + spread, dz: 0.5, turn });
    });
  }
  return out;
}
