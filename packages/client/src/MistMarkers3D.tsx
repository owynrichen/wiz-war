// Prismatic Mist in 3D (specs/013-malefic-curses): the prismatic-mist model (tools/blender/mc_props.py) on each square
// of the mist, a soft sphere in the caster's colour while it loads. Kept apart from MistMarkers.tsx so the 2D app
// doesn't load three.js.
import type { GameView, Pos } from '@wizwar/engine';
import { Model } from './Model3D';
import { mists } from './MistMarkers';
import { Spun } from './SectorSpin3D';
import { inSector } from './sectorSpin';

export function Mist3D({ view, tint }: { view: GameView; tint: (casterId: string) => string }) {
  return (
    <group>
      {mists(view).map((e) =>
        (e.data.squares as Pos[]).map((p) => (
          <Spun key={`${e.id}-${p.x},${p.y}`} inside={(sp) => inSector(sp, p)}>
            <group position={[p.x + 0.5, 0, p.y + 0.5]}>
              <Model
                id="prismatic-mist"
                fallback={
                  <mesh position={[0, 0.25, 0]}>
                    <sphereGeometry args={[0.32, 12, 8]} />
                    <meshStandardMaterial color={tint(e.casterId)} transparent opacity={0.25} depthWrite={false} />
                  </mesh>
                }
              />
            </group>
          </Spun>
        )),
      )}
    </group>
  );
}
