// Prismatic Mist (Malefic Curses, specs/013-malefic-curses): a cloud over several squares, 2D and 3D. 2D here (the 2D board also
// draws the prismatic-mist model from above on each square, Board.tsx); 3D in MistMarkers3D.tsx. Hexes have their own markers (Board.tsx, Board3D.tsx).
import type { CSSProperties } from 'react';
import type { GameView, Pos } from '@wizwar/engine';
import { cardName } from './i18n';

export const mists = (view: GameView) => view.effects.filter((e) => e.data?.mist && Array.isArray(e.data.squares));

/** `turn`: a square's class and style while Rotate Sector turns it (Board.tsx) */
export function Mist2D({ view, cell, turn }: { view: GameView; cell: number; turn?: (p: Pos) => { className?: string; style?: CSSProperties } }) {
  return (
    <g className="mist-markers" pointerEvents="none">
      {mists(view).map((e) => (
        <g key={e.id} data-mist={e.data.mist}>
          <title>{cardName(e.defId)}</title>
          {(e.data.squares as Pos[]).map((p) => (
            <rect key={`${p.x},${p.y}`} className="mist-square" {...turn?.(p)} x={p.x * cell + 3} y={p.y * cell + 3} width={cell - 6} height={cell - 6} rx={cell / 3} />
          ))}
        </g>
      ))}
    </g>
  );
}
