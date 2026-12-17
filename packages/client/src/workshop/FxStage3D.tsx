// The Workshop's 3D "Play effect" vignette (specs/016-workshop-improvements WS-3.2): a caster and a target on a small
// stage, the card's chosen effect played by the board's own effect code (`fxFor`). Its own lazy chunk.
import { Canvas } from '@react-three/fiber';
import { useMemo, useState } from 'react';
import type { GameEvent, Target } from '@wizwar/engine';
import { FxView, fxFor, type Fx } from '../Board3D';
import { sampleView } from '../libraryFx2d';
import { FxFlash } from '../Fx3D';
import { Lighting } from '../Tabletop3D';
import { t } from '../i18n';

export default function FxStage3D({ cardId, seq }: { cardId: string; seq: number }) {
  const view = useMemo(() => sampleView(), []);
  const [done, setDone] = useState<number[]>([]);
  const fxs = useMemo<Fx[]>(() => {
    if (!seq) return [];
    const target: Target = { kind: 'wizard', playerId: 'p1' };
    const ev: GameEvent = { seq, turn: 1, type: 'cast', playerId: 'p0', text: '', data: { defId: cardId, target } };
    let n = seq * 100;
    return fxFor(view, ev, () => ++n);
  }, [view, cardId, seq]);
  const [a, b] = view.players;
  const mid: [number, number, number] = [(a.pos.x + b.pos.x) / 2 + 0.5, 0.4, (a.pos.y + b.pos.y) / 2 + 0.5];
  const span = Math.max(2.5, Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) + 1.5);
  return (
    <div className="workshop-fx-stage" role="img" aria-label={t('fx.preview.stage3d')}>
      <Canvas camera={{ position: [mid[0], span * 0.9, mid[2] + span * 0.8], fov: 40 }} dpr={[1, 1.5]} onCreated={({ camera }) => camera.lookAt(...mid)}>
        <color attach="background" args={['#15100c']} />
        <Lighting cx={mid[0]} cz={mid[2]} shadows={false} />
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[mid[0], 0, mid[2]]}>
          <circleGeometry args={[span, 40]} />
          <meshStandardMaterial color="#2a2b30" roughness={0.95} />
        </mesh>
        {[a, b].map((p, i) => (
          <mesh key={p.id} position={[p.pos.x + 0.5, 0.35, p.pos.y + 0.5]}>
            <capsuleGeometry args={[0.18, 0.3, 4, 12]} />
            <meshStandardMaterial color={i ? '#8a3a3a' : '#3a5a8a'} roughness={0.8} />
          </mesh>
        ))}
        {fxs
          .filter((f) => !done.includes(f.id))
          .map((f) => (
            <FxView key={f.id} fx={f} done={() => setDone((d) => [...d, f.id])} />
          ))}
        <FxFlash />
      </Canvas>
    </div>
  );
}
