// Prismatic Mist (Malefic Curses, specs/013-malefic-curses): a cloud over several squares, 2D and 3D. Placeholder art
// until approved; hexes have their own markers (Board.tsx, Board3D.tsx).
import type { GameView, Pos } from '@wizwar/engine';
import { cardName } from './i18n';

const mists = (view: GameView) => view.effects.filter((e) => e.data?.mist && Array.isArray(e.data.squares));

export function Mist2D({ view, cell }: { view: GameView; cell: number }) {
  return (
    <g className="mist-markers" pointerEvents="none">
      {mists(view).map((e) => (
        <g key={e.id} data-mist={e.data.mist}>
          <title>{cardName(e.defId)}</title>
          {(e.data.squares as Pos[]).map((p) => (
            <rect key={`${p.x},${p.y}`} className="mist-square" x={p.x * cell + 3} y={p.y * cell + 3} width={cell - 6} height={cell - 6} rx={cell / 3} />
          ))}
        </g>
      ))}
    </g>
  );
}

export function Mist3D({ view, tint }: { view: GameView; tint: (casterId: string) => string }) {
  return (
    <group>
      {mists(view).map((e) =>
        (e.data.squares as Pos[]).map((p) => (
          <mesh key={`${e.id}-${p.x},${p.y}`} position={[p.x + 0.5, 0.25, p.y + 0.5]}>
            <sphereGeometry args={[0.32, 12, 8]} />
            <meshStandardMaterial color={tint(e.casterId)} transparent opacity={0.25} depthWrite={false} />
          </mesh>
        )),
      )}
    </group>
  );
}
