// Seam portals (Classic Grimoire, specs/019 §2.3): where the board wraps, each open outer edge gets a portal marker,
// blue on the west-east seam and gold on the north-south one, dark while Abolish Portals has closed it. Shown only in
// matches whose deck can close them (the Grimoire school), so base boards look as they always have.
import { edgeKeyOf, seamOf } from '@wizwar/engine/src/board.js';
import type { GameView } from '@wizwar/engine';
import type { Dir, Pos } from '@wizwar/engine/src/types.js';

export const SEAM_COLORS: Record<string, string> = { we: '#4dabf7', ns: '#ffd43b' };
const CLOSED = '#2b2135';

export interface SeamPortal {
  pos: Pos;
  dir: Dir;
  seam: 'we' | 'ns';
  closed: boolean;
  color: string;
}

/** The seam portal markers to draw for this view (none outside Grimoire matches). */
export function seamPortals(view: Pick<GameView, 'board' | 'schools'>): SeamPortal[] {
  if (!view.schools?.includes('Grimoire')) return [];
  const b = view.board;
  const out: SeamPortal[] = [];
  for (const k of Object.keys(b.squares)) {
    const [x, y] = k.split(',').map(Number);
    for (const dir of ['N', 'E', 'S', 'W'] as Dir[]) {
      const n = dir === 'N' ? `${x},${y - 1}` : dir === 'S' ? `${x},${y + 1}` : dir === 'E' ? `${x + 1},${y}` : `${x - 1},${y}`;
      if (b.squares[n]) continue;
      if (b.edges[edgeKeyOf({ x, y }, dir)]?.kind !== 'open') continue;
      const seam = seamOf(b, { x, y }, dir);
      if (seam !== 'we' && seam !== 'ns') continue; // the L layout's portal pairs draw as they always have
      const closed = !!b.closedSeams?.includes(seam);
      out.push({ pos: { x, y }, dir, seam, closed, color: closed ? CLOSED : SEAM_COLORS[seam] });
    }
  }
  return out;
}
