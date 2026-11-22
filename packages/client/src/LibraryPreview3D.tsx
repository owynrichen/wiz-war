// 3D turntable for the Library (wiz-war-3e3.10): shows one piece (its model, or the stand-in) with an
// animation player, or replays a spell effect. Loaded only when a 3D entry is opened.
import { OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { useState } from 'react';
import { CLIPS, OPTIONAL, type Clip } from './animation';
import { Figure, FxView, ObjectStandIn, StunStars, type Fx } from './Board3D';
import { colorHex } from './Board';
import { modelUrl, Model } from './Model3D';
import { Chest, StandInAnimator, TrapStandIn } from './Pieces3D';
import { DustCloud, FlameSheet } from './Spells3D';
import { LifeDial, Lighting } from './Tabletop3D';
import { Columns, CreatedWall, Door, Portal, PrintedWalls, Rubble } from './Walls3D';
import type { Preview } from './libraryData';
import { LOOK_SLOTS, LOOK_VARIANTS, lookParts, type WizardLook } from './wizardLook';
import { PORTAL_COLORS, portalColor } from './portalColors';

const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const COLORS = ['red', 'blue', 'green', 'yellow', 'purple'];
const FORM_OF: Record<string, string> = {
  'form-big-man': 'big-man-form',
  'form-golem': 'golem-form',
  'form-werewolf': 'werewolf-form',
  'form-slime': 'slime-form',
  'form-gnome': 'gnome-form',
  'form-mist': 'mist-body',
};
// two sectors meeting along z = 0, so a wall at the origin glows blue on its front (+z) and red behind
const BOARD = {
  width: 3,
  height: 3,
  sectors: [
    { sectorId: 'blue-A', origin: { x: -2, y: 0 }, rotation: 0, ownerId: 'p0' },
    { sectorId: 'red-A', origin: { x: -2, y: -5 }, rotation: 0, ownerId: 'p1' },
  ],
} as never;
const WALL_CRACKS: Record<string, number> = { wall: 0, 'wall-cracked': 1, 'wall-broken': 3 };
// school accent colours (docs/3d-style-guide.md), to preview a created wall's runes
const SCHOOL_COLORS: Record<string, string> = { Conjuring: '#4fc3f7', Elemental: '#ff8a3d', Thaumaturgy: '#ffd54f', Mentalism: '#c77dff', Mutation: '#7cd67c' };

function Piece({ piece, model, clip, started, color, parts, portal = 'purple', school = 'Conjuring', cracks = 0 }: { piece: string; model?: string; clip: Clip; started: number; color: string; parts?: string[]; portal?: string; school?: string; cracks?: number }) {
  const tint = colorHex(color);
  const standIn = (() => {
    if (piece === 'wizard' || piece.startsWith('form-'))
      return (
        <StandInAnimator clip={clip} started={started}>
          <Figure form={FORM_OF[piece] ?? null} color={tint} isMe={false} />
          {clip === 'stunned' && <StunStars />}
        </StandInAnimator>
      );
    if (piece === 'treasure') return <Chest color={tint} />;
    if (piece === 'trap') return <TrapStandIn mine={false} real={false} />;
    if (piece === 'trap-booby-trap') return <TrapStandIn mine real />;
    if (piece === 'dust-cloud') return <DustCloud />;
    if (piece in WALL_CRACKS)
      return <PrintedWalls walls={[{ key: 'h:0,0', center: [0, 0, 0], horizontal: true, cracks: WALL_CRACKS[piece], maxCracks: 5 }]} board={BOARD} />;
    if (piece === 'created-wall') return <CreatedWall horizontal glow={SCHOOL_COLORS[school]} cracks={cracks} />;
    if (piece === 'column') return <Columns points={[[0, 0]]} />;
    if (piece === 'door') return <Door horizontal open={clip === 'open-door' || clip === 'hold-door'} away={clip === 'hold-door' ? 'back' : 'front'} sealed={clip === 'cast'} />;
    if (piece === 'portal') return <Portal color={portalColor(portal)} />;
    if (piece === 'rubble') return <Rubble horizontal />;
    if (piece === 'life-dial') return <LifeDial life={12} color={tint} name="Player" position={[0, 0, 0]} rotation={0} />;
    if (piece === 'die')
      return (
        <mesh position={[0, 0.16, 0]} rotation={[0.6, 0.4, 0]} castShadow>
          <tetrahedronGeometry args={[0.2]} />
          <meshStandardMaterial color="#f2e6c9" roughness={0.45} />
        </mesh>
      );
    if (piece === 'wall-of-fire') return <FlameSheet length={1.1} horizontal />;
    if (piece === 'stun') return <group position={[0, -0.6, 0]}><StunStars /></group>;
    if (piece === 'table')
      return (
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[2, 2]} />
          <meshStandardMaterial color="#6b4a2b" roughness={0.8} />
        </mesh>
      );
    return <ObjectStandIn kind={piece === 'dropped-item' ? 'item' : piece} />;
  })();
  // printed walls pick their own damage model and sector glows
  // pieces whose game component drives the model (damage stages, instancing, a door's hinge and seal, a
  // portal's colour)
  if (model && (piece in WALL_CRACKS || piece === 'door' || piece === 'column' || piece === 'portal' || piece === 'created-wall')) return standIn;
  return model ? <Model id={model} tint={tint} clip={clip} fallback={standIn} parts={piece === 'wizard' ? parts : undefined} /> : standIn;
}

/** A sample of each effect, cast from the left of the stage to the right. */
function sampleFx(effect: string, id: number): Fx[] {
  const from: [number, number, number] = [-1, 0.45, 0];
  const to: [number, number, number] = [1, 0.45, 0];
  switch (effect) {
    case 'fireball':
      return [{ id, kind: 'bolt', from, to, color: '#ff6d00', size: 0.2 }];
    case 'waterbolt':
      return [{ id, kind: 'bolt', from, to, color: '#29b6f6', size: 0.16 }];
    case 'fire-darts':
      return [0, 1, 2].map((i) => ({ id: id * 10 + i, kind: 'bolt' as const, from: [from[0], from[1] + i * 0.08, from[2]] as [number, number, number], to, color: '#ffab40', size: 0.06 }));
    case 'lightning-bolt':
      return [{ id, kind: 'lightning', from, to }];
    case 'psychic-storm':
      return [{ id, kind: 'ring', at: [0, 0.05, 0], color: '#c77dff', radius: 2.5 }];
    case 'erupt-earth':
      return [{ id, kind: 'erupt', at: [0, 0.05, 0], color: '#7a5a3a' }];
    case 'erupt-debris':
      return [{ id, kind: 'erupt', at: [0, 0.2, 0], color: '#5d5f66' }];
    case 'damage':
      return [{ id, kind: 'number', at: [0, 0.9, 0], text: '−3' }];
    case 'death':
      return [{ id, kind: 'pillar', at: [0, 0.45, 0], color: '#e53935' }];
    case 'school-ring':
      return [{ id, kind: 'ring', at: [0, 0.05, 0], color: '#4fc3f7', radius: 0.7 }];
    default:
      return [];
  }
}

/** Lasting effects shown as they look in play. */
function Lasting({ effect }: { effect: string }) {
  if (effect === 'wall-of-fire') return <FlameSheet length={1.1} horizontal />;
  if (effect === 'dust-cloud') return <DustCloud />;
  if (effect === 'fog')
    return (
      <group>
        {[-0.8, 0, 0.8].map((x, i) => (
          <mesh key={x} position={[x, 0.35 + i * 0.05, 0]}>
            <sphereGeometry args={[0.5, 16, 12]} />
            <meshStandardMaterial color="#dfe6ee" transparent opacity={0.35} depthWrite={false} />
          </mesh>
        ))}
      </group>
    );
  if (effect === 'flood')
    return (
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.08, 0]}>
        <planeGeometry args={[3, 3]} />
        <meshStandardMaterial color="#2f7fc1" transparent opacity={0.45} roughness={0.05} metalness={0.3} />
      </mesh>
    );
  return null;
}

export default function LibraryPreview3D({ preview, name }: { preview: Preview; name: string }) {
  const [clip, setClip] = useState<Clip>('idle');
  const [started, setStarted] = useState(0);
  const [color, setColor] = useState('blue');
  const [portal, setPortal] = useState('purple');
  const [school, setSchool] = useState('Conjuring');
  const [cracks, setCracks] = useState(0);
  const [look, setLook] = useState<WizardLook>(() => Object.fromEntries(LOOK_SLOTS.map((s) => [s, LOOK_VARIANTS[s][0]])) as WizardLook);
  const [shot, setShot] = useState(1);
  const [fxs, setFxs] = useState<Fx[]>([]);
  const play = (c: Clip) => {
    setClip(c);
    setStarted(performance.now());
  };
  const isPiece = preview.type === 'piece';
  const hasModel = isPiece && preview.model ? !!modelUrl(preview.model) : false;
  const effect = preview.type === 'effect' ? preview.effect : null;
  const replay = () => {
    if (!effect) return;
    setShot((n) => n + 1);
    setFxs(sampleFx(effect, shot + 1));
  };
  return (
    <div>
      <div className="library-stage" role="img" aria-label={`${name}: 3D preview${isPiece && preview.clips ? `, playing ${clip}` : ''}`}>
        <Canvas shadows camera={{ position: [1.6, 1.4, 2.2], fov: 40 }} dpr={[1, 1.5]} onCreated={() => effect && setFxs(sampleFx(effect, 1))}>
          <color attach="background" args={['#15100c']} />
          <Lighting cx={0} cz={0} shadows />
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow position={[0, -0.001, 0]}>
            <circleGeometry args={[1.6, 48]} />
            <meshStandardMaterial color="#2a2b30" roughness={0.95} />
          </mesh>
          {isPiece && <Piece piece={preview.piece} model={preview.model} clip={clip} started={started} color={color} parts={lookParts(look)} portal={portal} school={school} cracks={cracks} />}
          {effect && <Lasting effect={effect} />}
          {fxs.map((f) => (
            <FxView key={f.id} fx={f} done={() => setFxs((cur) => cur.filter((x) => x.id !== f.id))} />
          ))}
          <OrbitControls target={[0, 0.35, 0]} autoRotate={!reducedMotion && !effect} autoRotateSpeed={1.2} minDistance={1.2} maxDistance={6} />
        </Canvas>
      </div>
      {isPiece && (
        <p className="small muted">
          {hasModel ? 'Showing the model.' : 'Showing the procedural stand-in: no model yet.'} Drag to turn it, scroll to zoom.
        </p>
      )}
      {isPiece && (preview.piece === 'wizard' || preview.piece.startsWith('form-') || preview.piece === 'treasure' || preview.piece === 'life-dial') && (
        <div className="row" role="group" aria-label="Player colour">
          {COLORS.map((c) => (
            <button key={c} className={`chip ${color === c ? 'on' : ''}`} aria-pressed={color === c} onClick={() => setColor(c)}>
              {c}
            </button>
          ))}
        </div>
      )}
      {isPiece && preview.piece === 'created-wall' && (
        <>
          <div className="row" role="group" aria-label="Caster's school">
            {Object.keys(SCHOOL_COLORS).map((c) => (
              <button key={c} className={`chip ${school === c ? 'on' : ''}`} aria-pressed={school === c} onClick={() => setSchool(c)}>
                {c}
              </button>
            ))}
          </div>
          <div className="row" role="group" aria-label="Cracks">
            {[0, 1, 2, 3].map((n) => (
              <button key={n} className={`chip ${cracks === n ? 'on' : ''}`} aria-pressed={cracks === n} onClick={() => setCracks(n)}>
                {n} {n === 1 ? 'crack' : 'cracks'}
              </button>
            ))}
          </div>
        </>
      )}
      {isPiece && preview.piece === 'portal' && (
        <div className="row" role="group" aria-label="Portal colour">
          {Object.keys(PORTAL_COLORS).map((c) => (
            <button key={c} className={`chip ${portal === c ? 'on' : ''}`} aria-pressed={portal === c} onClick={() => setPortal(c)}>
              {c}
            </button>
          ))}
        </div>
      )}
      {isPiece && preview.piece === 'wizard' && hasModel &&
        LOOK_SLOTS.map((s) => (
          <div key={s} className="row" role="group" aria-label={`Wizard ${s}`}>
            {LOOK_VARIANTS[s].map((v) => (
              <button key={v} className={`chip ${look[s] === v ? 'on' : ''}`} aria-pressed={look[s] === v} onClick={() => setLook({ ...look, [s]: v })}>
                {s}: {v}
              </button>
            ))}
          </div>
        ))}
      {isPiece && preview.clips && (
        <div className="library-clips" role="group" aria-label="Animations">
          {CLIPS.map((c) => (
            <button key={c} className={`chip ${clip === c ? 'on' : ''}`} aria-pressed={clip === c} onClick={() => play(c)} title={OPTIONAL.includes(c) ? 'Optional clip (falls back if missing)' : undefined}>
              {c}
              {OPTIONAL.includes(c) ? ' †' : ''}
            </button>
          ))}
        </div>
      )}
      {isPiece && preview.piece === 'door' && (
        <div className="row" role="group" aria-label="Door state">
          {(
            [
              ['idle', 'Closed'],
              ['open-door', 'Open (front)'],
              ['hold-door', 'Open (back)'],
              ['cast', 'Sealed'],
            ] as const
          ).map(([c, label]) => (
            <button key={c} className={`chip ${clip === c ? 'on' : ''}`} aria-pressed={clip === c} onClick={() => play(c)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {effect && sampleFx(effect, 0).length > 0 && (
        <button className="primary" onClick={replay}>
          Play effect
        </button>
      )}
    </div>
  );
}
