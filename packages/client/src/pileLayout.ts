// Pure placement helpers for the draw deck and discard pile on the 3D table (wiz-war-8ew.40).

/** Thickness of one card in a pile, in squares. */
export const CARD_THICK = 0.004;
/** Piles stop growing past this many cards so a fresh deck stays a tidy stack. */
const MAX_SHOWN = 120;

/** Height of a pile of `n` cards (0 for an empty pile). */
export function pileHeight(n: number): number {
  return Math.min(Math.max(0, Math.floor(n)), MAX_SHOWN) * CARD_THICK;
}

/**
 * Where the deck and discard pile sit: beyond the board corner farthest from every home, clear of the play
 * areas that run along the edges (they reach about 1.05 + half a card out), side by side and facing the south side.
 */
export function pilePlacement(board: { width: number; height: number }, homes: { x: number; y: number }[]) {
  const corners = [
    { x: 0, z: 0, sx: -1, sz: -1 },
    { x: board.width, z: 0, sx: 1, sz: -1 },
    { x: 0, z: board.height, sx: -1, sz: 1 },
    { x: board.width, z: board.height, sx: 1, sz: 1 },
  ];
  const near = (c: { x: number; z: number }) =>
    homes.length ? Math.min(...homes.map((h) => Math.hypot(h.x + 0.5 - c.x, h.y + 0.5 - c.z))) : 0;
  const best = corners.reduce((a, b) => (near(b) > near(a) + 1e-9 ? b : a));
  const z = best.z + best.sz * 2.6;
  const deck: [number, number, number] = [best.x + best.sx * 2.35, 0, z];
  const discard: [number, number, number] = [best.x + best.sx * 1.25, 0, z];
  return { deck, discard };
}
