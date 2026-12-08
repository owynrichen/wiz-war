// Where the tutorial guide sits (TutorialGame.tsx): pure geometry, tested in test/tutorial.test.ts.

/** A box on screen (client pixels). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Placement = 'home' | 'flip' | 'top' | 'top-flip';
const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * Where the guide goes: its corner (home, the reserved slot), else the other bottom corner, else the top under the
 * turn panel (start, then end), so that it doesn't cover what it points at or the game's pop-ups; when every place
 * covers something, the one that covers least. `size` is the guide's box; `start`/`bottom`/`top` the slot's offsets.
 * `soft` (what the step only talks about, your wizard) only weighs between places that cover as much of `avoid`: a
 * large lit area at the top must never push the guide back over a click (wiz-war-830.7.5.18). `left`: places it
 * has had to leave for this click, not taken again while another is clear.
 */
export function guidePlacement(
  size: { w: number; h: number },
  start: number,
  bottom: number,
  vw: number,
  vh: number,
  rtl: boolean,
  avoid: readonly Box[],
  top = 8,
  soft: readonly Box[] = [],
  left: readonly Placement[] = [],
): Placement {
  const startX = rtl ? vw - start - size.w : start;
  const endX = rtl ? start : vw - start - size.w;
  const low = vh - bottom - size.h;
  const places: [Placement, number, number][] = [
    ['home', startX, low],
    ['flip', endX, low],
    ['top', startX, top],
    ['top-flip', endX, top],
  ];
  const sum = (list: readonly Box[], x: number, y: number) => list.reduce((n, b) => n + overlap({ x, y, w: size.w, h: size.h }, b), 0);
  const cost = places.map(([p, x, y]) => [p, sum(avoid, x, y), sum(soft, x, y)] as const);
  // a place it had to leave isn't taken again while another is clear: its size differs from place to place (wrapped
  // buttons, a shorter top slot), so measured elsewhere the place it left may look clear, and it would hop back and
  // forth (wiz-war-rdq)
  const clear = cost.filter(([, c, s]) => c === 0 && s === 0);
  return (clear.find(([p]) => !left.includes(p)) ?? clear[0] ?? [...cost].sort((a, b) => a[1] - b[1] || a[2] - b[2])[0])[0];
}

/** Whether some place covers nothing (else the guide folds its words away while you aim a card: TutorialGame.tsx). */
export function guideFits(size: { w: number; h: number }, start: number, bottom: number, vw: number, vh: number, rtl: boolean, avoid: readonly Box[], top = 8): boolean {
  const p = guidePlacement(size, start, bottom, vw, vh, rtl, avoid, top);
  const x = (p === 'home' || p === 'top') !== rtl ? start : vw - start - size.w;
  const y = p.startsWith('top') ? top : vh - bottom - size.h;
  return avoid.every((b) => overlap({ x, y, w: size.w, h: size.h }, b) === 0);
}
