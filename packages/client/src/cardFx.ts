// A player-made card's look in play (specs/016-workshop-improvements WS-2): which base card's effect it plays, in
// which colour, with which sounds. The author's `fx` comes first; a clone without one plays its base card's
// (decision 5); anything else plays the defaults (the school's cast circle and a mark). Free of three.js.
import { CARD_DEFS, FX_PALETTE, fxColorHex, type CardFx, type FxKind, type GameView, type Pos } from '@wizwar/engine';

/** The base card (by name, without its school) each general effect borrows its animation from. */
const PLAYS_AS: Record<Exclude<FxKind, 'projectile-bolt' | 'mark' | 'none'>, string> = {
  'projectile-orb': 'globe-of-pain',
  'projectile-darts': 'fire-darts',
  beam: 'mental-force',
  burst: 'psychic-storm',
  aura: 'fire-cloak',
  cloud: 'dust-cloud',
  'edge-flash': 'destroy-wall',
  shield: 'shield',
  drain: 'thought-steal',
};

const bySlug = new Map<string, string | null>();
const defIdFor = (slug: string): string | null => {
  if (!bySlug.has(slug)) bySlug.set(slug, Object.keys(CARD_DEFS).find((id) => !CARD_DEFS[id].custom && (id === slug || id.endsWith(`-${slug}`))) ?? null);
  return bySlug.get(slug)!;
};

/** A colour's hue, 0-360 (grey: -1). */
export function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d < 0.08) return -1;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/** A bolt flies as the painted projectile nearest its colour: fire (warm), water (blue) or lightning (the rest). */
const boltFor = (hex: string | null) => {
  const h = hex ? hue(hex) : 20;
  if (h >= 0 && (h < 45 || h >= 330)) return 'fireball';
  if (h >= 170 && h < 250) return 'waterbolt';
  return 'lightning-bolt';
};

/** The author's choices, for a player-made card. */
export const fxOf = (defId: string | undefined): CardFx | undefined => (defId && CARD_DEFS[defId]?.custom ? CARD_DEFS[defId].fx : undefined);

/** The card's colour in play, or null for its school's. */
export function fxColor(defId: string | undefined, schoolColor: (school: string) => string | undefined): string | null {
  return fxColorHex(fxOf(defId)?.color, schoolColor);
}

/**
 * The card whose effect plays when `defId` is cast: a base card itself; a player-made card's chosen effect (as the
 * base card that has it); a clone's base card; or null for a player-made card with 'none' or 'mark' (or no choice),
 * which plays only the cast circle and its mark.
 */
export function playsAs(defId: string, schoolColor: (school: string) => string | undefined = () => undefined): string | null {
  const d = CARD_DEFS[defId];
  if (!d?.custom) return defId;
  const kind = d.fx?.effect;
  if (kind === 'projectile-bolt') return defIdFor(boltFor(fxColorHex(d.fx?.color, schoolColor) ?? schoolColor(d.school) ?? null));
  if (kind === 'none' || kind === 'mark') return null;
  if (kind) return defIdFor(PLAYS_AS[kind]);
  return d.variantOf ?? null;
}

/** Whether a player-made card chose no effect at all (not even the mark). */
export const fxNone = (defId: string | undefined) => fxOf(defId)?.effect === 'none';

/** The painted rune circle (fx-runes cell) of each board marker. */
const MARKER_CELL: Record<string, number> = {
  'rune-cast': 0,
  'rune-ward': 8,
  'rune-seal': 9,
  'rune-dispel': 10,
  'rune-trap': 11,
  'rune-meditate': 12,
  'rune-mark': 13,
  'rune-gravity': 14,
  'rune-decay': 15,
};

export interface CardMarker {
  key: string;
  /** the square it marks; none for a global effect (the whole board) */
  pos?: Pos;
  cell: number | null;
  color: string;
  /** a global effect's board wash */
  wash?: string;
  defId: string;
}

/**
 * The author-chosen markers on the board (WS-4): on each object and hex a player-made card left, and over the board
 * for its global effect. Cards without a choice keep the game's own look (none here).
 */
export function cardMarkers(view: Pick<GameView, 'effects' | 'objects'> & Partial<Pick<GameView, 'players' | 'creatures'>>, schoolColor: (school: string) => string | undefined): CardMarker[] {
  const out: CardMarker[] = [];
  for (const e of view.effects) {
    const d = CARD_DEFS[e.defId];
    const fx = d?.custom ? d.fx : undefined;
    if (!fx || (!fx.marker && !fx.wash)) continue;
    const cell = fx.marker && fx.marker !== 'default' ? (MARKER_CELL[fx.marker] ?? null) : null;
    const color = fxColorHex(fx.color, schoolColor) ?? schoolColor(d.school) ?? schoolColor('White Cantrip') ?? FX_PALETTE.gold;
    // a closed seam covers the board's edge, as a global effect does
    if (e.data?.global || e.data?.seam) {
      out.push({ key: e.id, cell, color, defId: e.defId, ...(fx.wash ? { wash: fxColorHex(fx.wash, schoolColor) ?? color } : {}) });
      continue;
    }
    if (cell === null) continue;
    if (e.data?.hex && e.target.kind === 'square') out.push({ key: e.id, pos: e.target.pos, cell, color, defId: e.defId });
    // the v6-v10 blocks (wiz-war-bf9s): each square of a mist, a curtain's border line, a summoned creature, a lasting
    // status on a wizard
    if (e.data?.mist && Array.isArray(e.data.squares)) (e.data.squares as Pos[]).forEach((q, i) => out.push({ key: `${e.id}-m${i}`, pos: q, cell, color, defId: e.defId }));
    if (e.target.kind === 'edge') {
      const [x, y] = e.target.key.slice(2).split(',').map(Number);
      out.push({ key: e.id, pos: { x, y }, cell, color, defId: e.defId });
    }
    if (e.target.kind === 'creature') {
      const id = e.target.creatureId;
      const c = view.creatures?.find((k) => k.id === id);
      if (c) out.push({ key: e.id, pos: c.pos, cell, color, defId: e.defId });
    }
    if (e.target.kind === 'wizard' && (e.data?.status || e.data?.reduce || e.data?.dot)) {
      const id = e.target.playerId;
      const p = view.players?.find((w) => w.id === id);
      if (p?.pos) out.push({ key: e.id, pos: p.pos, cell, color, defId: e.defId });
    }
    for (const o of view.objects) if (o.effectId === e.id) out.push({ key: `${e.id}-${o.id}`, pos: o.pos, cell, color, defId: e.defId });
  }
  return out;
}
