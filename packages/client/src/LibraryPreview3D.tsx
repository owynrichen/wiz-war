// 3D turntable for the Library (wiz-war-3e3.10): shows one piece (its model, or the stand-in) with an
// animation player, or replays a spell effect. Loaded only when a 3D entry is opened.
import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { lazy, Suspense, useMemo, useRef, useState } from 'react';
import type * as THREE from 'three';
import { poseGroup } from './SectorSpin3D';
import { SPIN_SECS, type Spin } from './sectorSpin';
import { CLIPS, OPTIONAL, type Clip } from './animation';
import { Figure, FxView, ObjectStandIn, StunStars, type Fx, CreatureStandIn } from './Board3D';
import { Board, colorHex } from './Board';
import { CROP, sampleEvent, sampleView } from './libraryFx2d';
import { modelUrl, Model } from './Model3D';
import { Chest, StandInAnimator, TrapReveal, TrapStandIn } from './Pieces3D';
import { TRAP_FACE } from './modelPrep';
import { DustCloud, FlameSheet, Flood, Fog } from './Spells3D';
import { DiseaseAura, SlowDeathAura } from './AuraFx';
import { LifeDial, Lighting } from './Tabletop3D';
import { TableProp } from './TableDressing';
import { CameraShake, FxFlash, fxUrl } from './Fx3D';
import { hasProjectileArt, PROJECTILES } from './fxArt';
import { AREA, colorOf, ON_EDGE, spellForLibrary, TWO_POINT } from './spellFxData';
import { DEFLECT, HEAL, HIT, SOUL, STUN, TELEPORT, TRAP } from './FeedbackFx';
import { Columns, CreatedWall, Door, Portal, PrintedWalls, Rubble } from './Walls3D';
import type { Preview } from './libraryData';
import { LOOK_SLOTS, LOOK_VARIANTS, lookParts, type WizardLook } from './wizardLook';
import { PORTAL_COLORS, portalColor } from './portalColors';
import { doorSwing, ITEM_GLOW, ITEM_GLOW_AT, PIECE_LOOKS, UPRIGHT_TILT, wallSideGlows } from './pieceModels';
import './library.css';
import { useTopDown, type TopDownSpec } from './useTopDown';
import { TREASURE_STYLES, treasureParts } from './treasureKit';
import { ARTIFACT_MODEL, artifactSize } from './artifactKit';
import { t } from './i18n';
import { PAINT_MODES, paintFor } from './paintFlag';
import { useSetting } from './settings';
import { optionLabel, slotLabel } from './wizardLook';

// painterly looks (wiz-war-8ew.48): the preview's Look chooser is the Graphics > Look setting, so a pick here is the
// board's look too; the pass loads lazily on the first look that's on and never on low quality
const PaintPass = lazy(() => import('./PaintPass'));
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
const WALL_STAGES: Record<string, number> = { wall: 0, 'wall-cracked': 1, 'wall-broken': 3 };
/** printed walls in each look (wiz-war-8ew.30): id to [cracks, look] */
const WALL_CRACKS: Record<string, [number, string]> = Object.fromEntries(Object.entries(WALL_STAGES).flatMap(([id, n]) => PIECE_LOOKS.map((l) => [id + l, [n, l]] as const)));
const COLUMN_LOOKS: Record<string, string> = Object.fromEntries(PIECE_LOOKS.map((l) => [`column${l}`, l]));

function Piece({
  piece,
  model,
  clip,
  started,
  color,
  parts,
  portal = 'purple',
  cracks = 0,
  chest = TREASURE_STYLES[0],
}: {
  piece: string;
  model?: string;
  clip: Clip;
  started: number;
  color: string;
  parts?: string[];
  portal?: string;
  cracks?: number;
  chest?: string;
}) {
  const tint = colorHex(color);
  const standIn = (() => {
    // a creature's stand-in (Bestial Forces) until its model is approved
    if (piece.startsWith('creature-'))
      return (
        <StandInAnimator clip={clip} started={started}>
          <CreatureStandIn color={tint} />
        </StandInAnimator>
      );
    if (piece === 'wizard' || piece.startsWith('form-'))
      return (
        <StandInAnimator clip={clip} started={started}>
          <Figure form={FORM_OF[piece] ?? null} color={tint} isMe={false} />
          {clip === 'stunned' && <StunStars />}
        </StandInAnimator>
      );
    if (piece === 'treasure')
      return (
        <>
          <Model id="treasure" tint={tint} glow={tint} parts={treasureParts(chest)} fallback={<Chest color={tint} />} />
          {chest === 'runic' && <pointLight color={tint} intensity={0.8} distance={0.9} decay={1.5} position={[0, 0.15, 0]} />}
        </>
      );
    if (piece === 'trap') {
      const tok = (faceUp: boolean) => <Model id="trap" tint={tint} parts={faceUp ? [TRAP_FACE] : undefined} fallback={<TrapStandIn mine={false} real={false} />} />;
      // replays the reveal each time its button is pressed (`started` remounts it)
      if (clip === 'cast' || clip === 'dispel')
        return <TrapReveal key={started} real={clip === 'cast'} token={tok} trap={<Model id="trap-booby-trap" tint={tint} fallback={null} />} onDone={() => {}} />;
      return tok(false);
    }
    if (piece === 'trap-booby-trap') return <TrapStandIn mine real />;
    if (piece === 'dust-cloud') return <DustCloud />;
    if (piece in WALL_CRACKS)
      return <PrintedWalls walls={[{ key: 'h:0,0', center: [0, 0, 0], horizontal: true, cracks: WALL_CRACKS[piece][0], maxCracks: 5, look: WALL_CRACKS[piece][1] }]} board={BOARD} />;
    if (piece === 'created-wall') return <CreatedWall horizontal color={tint} cracks={cracks} />;
    if (piece in COLUMN_LOOKS) return <Columns points={[[0, 0]]} look={COLUMN_LOOKS[piece]} />;
    if (piece === 'door') return <Door horizontal open={clip === 'open-door' || clip === 'hold-door'} away={clip === 'hold-door' ? 'back' : 'front'} sealed={clip === 'cast'} />;
    if (piece === 'portal') return <Portal color={portalColor(portal)} />;
    if (piece === 'rubble') return <Rubble horizontal />;
    if (piece.startsWith('prop-')) return <TableProp id={piece} tint={piece === 'prop-marker' ? tint : undefined} scale={piece === 'prop-book' ? 1 / 9 : 1} />; // the book is modelled at real size, the others as miniatures
    // table artifacts are built at real size: fitted to the stage, each shown alone from the shared kit model
    if (piece.startsWith('artifact-'))
      return (
        <group scale={1.1 / artifactSize(piece)}>
          <Model id={ARTIFACT_MODEL} parts={[piece]} fallback={null} />
        </group>
      );
    if (piece === 'life-dial') return <LifeDial life={12} color={tint} name="Player" position={[0, 0, 0]} rotation={0} />;
    if (piece === 'die') {
      const tetra = (
        <mesh position={[0, 0.16, 0]} rotation={[0.6, 0.4, 0]} castShadow>
          <tetrahedronGeometry args={[0.2]} />
          <meshStandardMaterial color="#f2e6c9" roughness={0.45} />
        </mesh>
      );
      // resting on a face, as it lands after a roll
      return modelUrl('die') ? (
        <group position={[0, 0.06, 0]}>
          <Model id="die" fallback={tetra} />
        </group>
      ) : (
        tetra
      );
    }
    if (piece === 'wall-of-fire') return <FlameSheet length={1.1} horizontal />;
    if (piece === 'stun')
      return (
        <group position={[0, -0.6, 0]}>
          <StunStars />
        </group>
      );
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
  if (
    model &&
    (piece in WALL_CRACKS ||
      piece === 'door' ||
      piece in COLUMN_LOOKS ||
      piece === 'portal' ||
      piece === 'created-wall' ||
      piece === 'rubble' ||
      piece === 'treasure' ||
      piece === 'trap' ||
      piece === 'life-dial' ||
      piece === 'die' ||
      piece.startsWith('prop-') ||
      piece.startsWith('artifact-'))
  )
    return standIn;
  if (model && ITEM_GLOW[model])
    return (
      <>
        <Model id={model} fallback={standIn} />
        <pointLight color={ITEM_GLOW[model]} intensity={1.2} distance={1.4} decay={1.5} position={ITEM_GLOW_AT} />
      </>
    );
  return model ? <Model id={model} tint={tint} clip={clip} fallback={standIn} parts={piece === 'wizard' || piece.startsWith('form-') ? parts : undefined} /> : standIn;
}

/** Effects with small pieces (an orb, a mallet, cards) are shown larger on the stage, standing on its floor. */
const STAGE_SCALE: Record<string, number> = { 'globe-of-pain': 1.7, 'ka-bong': 1.6, 'thought-steal': 1.15 };

/** A sample of each effect, cast from the left of the stage to the right. */
function sampleFx(effect: string, id: number): Fx[] {
  // effects shown larger are played closer together, so they still fit the stage once scaled
  const reach = STAGE_SCALE[effect] ? 0.65 / STAGE_SCALE[effect] : 1;
  const from: [number, number, number] = [-reach, 0.45, 0];
  const to: [number, number, number] = [reach, 0.45, 0];
  const projectile = PROJECTILES.find((e) => e === effect);
  if (projectile && hasProjectileArt(projectile)) return [{ id, kind: 'projectile', effect: projectile, from, to }];
  const spell = spellForLibrary(effect);
  if (spell) {
    const color = colorOf(spell, 'Conjuring');
    const at: [number, number, number] = TWO_POINT.includes(spell)
      ? from
      : ON_EDGE.includes(spell)
        ? [0, 0.05, 0]
        : spell === 'rotate-sector'
          ? [0, 0.05, 0]
          : spell === 'sector-slide'
            ? [-1.1, 0.05, 0]
            : [0, 0.45, 0];
    const fx: Fx = {
      id,
      kind: 'spell',
      effect: spell,
      color,
      at,
      ...(TWO_POINT.includes(spell) ? { to: spell === 'sector-slide' ? ([1.1, 0.05, 0] as [number, number, number]) : to } : {}),
      ...(ON_EDGE.includes(spell) ? { yaw: 0 } : {}),
      ...(AREA.includes(spell) ? { scale: 0.45 } : {}),
      ...(spell === 'rotate-sector' ? { size: 2 } : {}),
      ...(spell === 'sector-slide' ? { size: 1 } : {}),
    };
    const rocks: Fx[] =
      effect === 'erupt-earth'
        ? [{ id: id * 10 + 1, kind: 'erupt', at: [0, 0.05, 0], color: '#7a5a3a' }]
        : effect === 'erupt-debris'
          ? [{ id: id * 10 + 1, kind: 'erupt', at: [0, 0.2, 0], color: '#5d5f66' }]
          : [];
    return [fx, ...rocks];
  }
  switch (effect) {
    case 'fireball':
      return [fxUrl('fx-fire-burst') ? { id, kind: 'fireball', from, to } : { id, kind: 'bolt', from, to, color: '#ff6d00', size: 0.2 }];
    case 'drake-breath':
      return [{ id, kind: 'breath', from: [from[0], 0.5, from[2]], to }];
    case 'waterbolt':
      return [{ id, kind: 'bolt', from, to, color: '#29b6f6', size: 0.16 }];
    case 'fire-darts':
      return [0, 1, 2].map((i) => ({ id: id * 10 + i, kind: 'bolt' as const, from: [from[0], from[1] + i * 0.08, from[2]] as [number, number, number], to, color: '#ffab40', size: 0.06 }));
    case 'lightning-bolt':
      return [{ id, kind: 'lightning', from, to }];
    case 'zot':
      return [{ id, kind: 'bolt', from, to, color: '#ffe27a', size: 0.05 }];
    case 'mental-force':
      return [{ id, kind: 'ring', at: to, color: '#c77dff', radius: 0.7 }];
    case 'acid-bath':
      return [{ id, kind: 'bolt', from, to, color: '#9cff5a', size: 0.08 }];
    case 'damage':
      return [
        { id: id * 10 + 1, kind: 'burst', at: [0, 0.45, 0], color: HIT, style: 'sparks' },
        { id, kind: 'number', at: [0, 0.9, 0], text: '−3' },
      ];
    case 'death':
      return [{ id, kind: 'burst', at: [0, 0.3, 0], color: SOUL, style: 'wisp' }];
    case 'heal':
      return [
        { id, kind: 'burst', at: [0, 0.2, 0], color: HEAL, style: 'sparkles' },
        { id: id * 10 + 1, kind: 'number', at: [0, 0.9, 0], text: '+2', color: HEAL },
      ];
    case 'stun':
      return [{ id, kind: 'burst', at: [0, 0.45, 0], color: STUN, style: 'stars' }];
    case 'deflect':
      return [{ id, kind: 'burst', at: [0, 0.45, 0], color: DEFLECT, style: 'deflect' }];
    case 'teleport':
      return [
        { id, kind: 'burst', at: from, color: TELEPORT, style: 'implode' },
        { id: id * 10 + 1, kind: 'burst', at: to, color: TELEPORT, style: 'burst', delay: 0.45 },
      ];
    case 'transform':
      return [{ id, kind: 'burst', at: [0, 0.45, 0], color: '#7cd67c', style: 'morph' }];
    case 'item-use':
      return [{ id, kind: 'burst', at: [0, 0.45, 0], color: '#3ddc84', style: 'pulse' }];
    case 'throw':
      return [
        { id, kind: 'bolt', from, to, color: '#a1887f', size: 0.08 },
        { id: id * 10 + 1, kind: 'burst', at: to, color: HIT, style: 'sparks', delay: 0.5 },
      ];
    case 'trap-sprung':
      return [
        { id, kind: 'burst', at: [0, 0.2, 0], color: TRAP, style: 'burst' },
        { id: id * 10 + 1, kind: 'burst', at: [0, 0.1, 0], color: '#8a8580', style: 'smoke', delay: 0.15 },
      ];
    default:
      return [];
  }
}

/** The 2D board version of an effect, played over a small slice of the board; `shot` 0 waits, each new shot
 * plays it again (in step with the 3D preview). */
function Effect2D({ effect, shot }: { effect: string; shot: number }) {
  const base = useMemo(() => sampleView(effect === 'drake-breath'), [effect]);
  const ev = shot ? sampleEvent(effect, shot) : null;
  const view = useMemo(() => ({ ...base, log: ev ? [ev] : [] }), [base, ev?.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  const none = useMemo(() => new Set<string>(), []);
  if (!sampleEvent(effect, 1)) return null;
  return (
    <figure className="library-fx-panel library-fx-2d">
      <Board view={view} highlights={none} moveSquares={none} onTarget={() => {}} me="p0" crop={CROP} />
      <figcaption className="small muted">{t('library.preview.2d')}</figcaption>
    </figure>
  );
}

/** Rotate Sector's sample (wiz-war-txh.10): a small board tile with a wall, a door post and a figure, turning a
 * quarter like a sector does in play (still under reduced motion). */
function SpinSample() {
  const ref = useRef<THREE.Group>(null);
  const spin = useRef<Spin>({ seq: 1, sector: 0, origin: { x: 0, y: 0 }, quarters: 1, fade: reducedMotion, t: 0 });
  useFrame((_, dt) => {
    const s = spin.current;
    s.t = Math.min(1, s.t + Math.min(dt, 0.1) / SPIN_SECS);
    if (ref.current) poseGroup(ref.current, s.t < 1 ? s : null, [0, 0]);
  });
  return (
    <group ref={ref}>
      <mesh position={[0, -0.03, 0]} receiveShadow>
        <boxGeometry args={[1.8, 0.06, 1.8]} />
        <meshStandardMaterial color="#5b4b3a" roughness={0.95} />
      </mesh>
      <mesh position={[0.35, 0.15, -0.45]} castShadow>
        <boxGeometry args={[0.9, 0.3, 0.08]} />
        <meshStandardMaterial color="#8d939a" roughness={0.9} />
      </mesh>
      <group position={[-0.45, 0, 0.35]} scale={0.7}>
        <Figure form={null} color="#5b8fd9" isMe={false} />
      </group>
    </group>
  );
}

/** Lasting effects shown as they look in play. */
function Lasting({ effect }: { effect: string }) {
  if (effect === 'wall-of-fire') return <FlameSheet length={1.1} horizontal />;
  if (effect === 'dust-cloud') return <DustCloud />;
  // auras that last on a wizard: shown on one
  if (effect === 'disease' || effect === 'slow-death')
    return (
      <>
        <Figure form={null} color="#5b8fd9" isMe={false} />
        {effect === 'disease' ? <DiseaseAura at={[0, 0.45, 0]} /> : <SlowDeathAura at={[0, 0.45, 0]} />}
      </>
    );
  if (effect === 'fog')
    return (
      <group position={[-1.5, 0, -1.5]} scale={0.6}>
        <Fog width={5} height={5} />
      </group>
    );
  if (effect === 'flood') return <Flood width={3} height={3} x0={-1.5} z0={-1.5} pieces={[[0, 0]]} walls={[{ x: 0.5, z: -0.7, horizontal: true }]} />;
  return null;
}

/** How the 2D board draws a piece from above (wiz-war-8ew.31): the render spec for its current state here. */
function topDownSpec(piece: string, s: { tint: string; parts: string[]; portal: string; cracks: number; clip: Clip; chest: string }): TopDownSpec | null {
  if (piece === 'wizard') return { extent: 1, tint: s.tint, parts: s.parts };
  if (piece.startsWith('form-')) return { extent: 1, tint: s.tint };
  if (piece === 'treasure') return { extent: 0.6, tint: s.tint, glow: s.tint, parts: treasureParts(s.chest) };
  if (piece in WALL_CRACKS) return { extent: 1.2, glow: wallSideGlows(BOARD, { center: [0, 0, 0], horizontal: true }) };
  if (piece === 'created-wall') return { extent: 1.2, tint: s.tint, glow: s.tint, stage: s.cracks };
  if (piece === 'door')
    return { extent: 1.2, tilt: UPRIGHT_TILT, swing: doorSwing(s.clip === 'open-door' || s.clip === 'hold-door', s.clip === 'hold-door' ? 'back' : 'front'), sealed: s.clip === 'cast' };
  if (piece === 'portal') return { extent: 1.2, tilt: UPRIGHT_TILT, glow: portalColor(s.portal) };
  if (piece === 'rubble') return { extent: 1.2 };
  if (piece in COLUMN_LOOKS) return { extent: 0.4 };
  if (piece === 'trap' || piece === 'trap-booby-trap') return { extent: 1, tint: s.tint };
  if (['table', 'die', 'life-dial'].includes(piece) || piece.startsWith('prop-') || piece.startsWith('artifact-')) return null; // around the board, not on it
  return { extent: 1 };
}

/** The piece as the 2D board draws it: its model from straight above, with one board square outlined for
 * scale (edge pieces are a little longer than a square). */
function TopDownPreview({ model, spec }: { model: string; spec: TopDownSpec }) {
  const src = useTopDown(model, spec);
  const frame = 150;
  const square = frame / 1.25;
  const w = square * spec.extent;
  return (
    <figure className="library-2d">
      <div className="library-2d-tile" style={{ width: frame, height: frame }}>
        <div className="library-2d-square" style={{ width: square, height: square }} />
        {src ? <img src={src} alt="" width={w} height={w} /> : <span className="small muted">{t('preview.rendering')}</span>}
      </div>
      <figcaption className="small muted">{t(spec.tilt ? 'preview.topDownTilt' : 'preview.topDown')}</figcaption>
    </figure>
  );
}

export default function LibraryPreview3D({ preview, name }: { preview: Preview; name: string }) {
  const [clip, setClip] = useState<Clip>('idle');
  const [started, setStarted] = useState(0);
  const [color, setColor] = useState('blue');
  const [portal, setPortal] = useState('purple');
  const [cracks, setCracks] = useState(0);
  const [chest, setChest] = useState(TREASURE_STYLES[0]);
  const [look, setLook] = useState<WizardLook>(() => Object.fromEntries(LOOK_SLOTS.map((s) => [s, LOOK_VARIANTS[s][0]])) as WizardLook);
  const [shot, setShot] = useState(1);
  const [fxs, setFxs] = useState<Fx[]>([]);
  const [paintLook, setPaintLook] = useSetting('graphics.paint');
  const [quality] = useSetting('graphics.quality');
  const lowQuality = quality === 'low';
  const paint = paintFor(paintLook, lowQuality);
  const [paintLoaded, setPaintLoaded] = useState(paint !== 'off');
  const play = (c: Clip) => {
    setClip(c);
    setStarted(performance.now());
  };
  const isPiece = preview.type === 'piece';
  const hasModel = isPiece && preview.model ? !!modelUrl(preview.model) : false;
  const effect = preview.type === 'effect' ? preview.effect : null;
  const spec2d = isPiece ? topDownSpec(preview.piece, { tint: colorHex(color), parts: lookParts(look), portal, cracks, clip, chest }) : null;
  const [on2d, setOn2d] = useState(false);
  const replay = () => {
    if (!effect) return;
    setShot((n) => n + 1);
    setFxs(sampleFx(effect, shot + 1));
  };
  return (
    <div>
      <div className={effect && sampleEvent(effect, 1) ? 'library-fx-pair' : undefined}>
        <figure className="library-fx-panel">
          <div className="library-stage" role="img" aria-label={isPiece && preview.clips ? t('preview.ariaClip', { name, clip: t(`clip.${clip}`) }) : t('preview.aria', { name })}>
            <Canvas
              shadows
              camera={{ position: [1.6, 1.4, 2.2], fov: 40 }}
              dpr={[1, 1.5]}
              gl={{ alpha: true, premultipliedAlpha: true }}
              onCreated={() => {
                if (effect) {
                  setFxs(sampleFx(effect, 1));
                  setOn2d(true);
                }
              }}
            >
              {/* opaque backdrop: additive effect sprites leave dark boxes on a see-through canvas (their alpha isn't
              premultiplied for it); the canvas itself keeps alpha, which the paint passes carry through */}
              <color attach="background" args={['#15100c']} />
              <Lighting cx={0} cz={0} shadows />
              {paintLoaded && !lowQuality && (
                <Suspense fallback={null}>
                  <PaintPass mode={paint} half />
                </Suspense>
              )}
              <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow position={[0, -0.001, 0]}>
                <circleGeometry args={[1.6, 48]} />
                <meshStandardMaterial color="#2a2b30" roughness={0.95} />
              </mesh>
              {isPiece && <Piece piece={preview.piece} model={preview.model} clip={clip} started={started} color={color} parts={lookParts(look)} portal={portal} cracks={cracks} chest={chest} />}
              {effect && <Lasting effect={effect} />}
              {effect === 'rotate-sector' && <SpinSample key={shot} />}
              <group scale={(effect && STAGE_SCALE[effect]) || 1}>
                {fxs.map((f) => (
                  <FxView key={f.id} fx={f} done={() => setFxs((cur) => cur.filter((x) => x.id !== f.id))} />
                ))}
              </group>
              <OrbitControls target={[0, 0.35, 0]} autoRotate={!reducedMotion && !effect} autoRotateSpeed={1.2} minDistance={1.2} maxDistance={6} />
              <CameraShake />
              <FxFlash />
            </Canvas>
          </div>
          {effect && sampleEvent(effect, 1) && <figcaption className="small muted">{t('library.preview.3d')}</figcaption>}
        </figure>
        {!lowQuality && (
          <div className="row library-paint" role="group" aria-label={t('preview.paintLook')}>
            {PAINT_MODES.map((m) => (
              <button key={m} className={`chip ${paintLook === m ? 'on' : ''}`} aria-pressed={paintLook === m} onClick={() => (setPaintLook(m), m !== 'off' && setPaintLoaded(true))}>
                {t(`preview.paint.${m}`)}
              </button>
            ))}
          </div>
        )}
        {effect && <Effect2D effect={effect} shot={on2d ? shot : 0} />}
      </div>
      {isPiece && <p className="small muted">{t(hasModel ? 'preview.model' : 'preview.standIn')}</p>}
      {isPiece && hasModel && preview.model && spec2d && <TopDownPreview model={preview.model} spec={spec2d} />}
      {isPiece && !hasModel && spec2d && <p className="small muted">{t('preview.no2d')}</p>}
      {isPiece &&
        (preview.piece === 'wizard' ||
          preview.piece.startsWith('form-') ||
          preview.piece === 'treasure' ||
          preview.piece === 'life-dial' ||
          preview.piece === 'prop-marker' ||
          preview.piece === 'created-wall' ||
          preview.piece === 'trap' ||
          preview.piece === 'trap-booby-trap') && (
          <div className="row" role="group" aria-label={t('preview.playerColour')}>
            {COLORS.map((c) => (
              <button key={c} className={`chip ${color === c ? 'on' : ''}`} aria-pressed={color === c} onClick={() => setColor(c)}>
                {t(`colour.${c}`)}
              </button>
            ))}
          </div>
        )}
      {isPiece && preview.piece === 'treasure' && (
        <div className="row" role="group" aria-label={t('preview.chest')}>
          {TREASURE_STYLES.map((c) => (
            <button key={c} className={`chip ${chest === c ? 'on' : ''}`} aria-pressed={chest === c} onClick={() => setChest(c)}>
              {t(`chest.${c}`)}
            </button>
          ))}
        </div>
      )}
      {isPiece && preview.piece === 'created-wall' && (
        <>
          <div className="row" role="group" aria-label={t('preview.cracks')}>
            {[0, 1, 2, 3].map((n) => (
              <button key={n} className={`chip ${cracks === n ? 'on' : ''}`} aria-pressed={cracks === n} onClick={() => setCracks(n)}>
                {t('preview.crackCount', { n })}
              </button>
            ))}
          </div>
        </>
      )}
      {isPiece && preview.piece === 'portal' && (
        <div className="row" role="group" aria-label={t('preview.portalColour')}>
          {Object.keys(PORTAL_COLORS).map((c) => (
            <button key={c} className={`chip ${portal === c ? 'on' : ''}`} aria-pressed={portal === c} onClick={() => setPortal(c)}>
              {c}
            </button>
          ))}
        </div>
      )}
      {isPiece &&
        (preview.piece === 'wizard' || preview.piece === 'form-big-man') &&
        hasModel &&
        LOOK_SLOTS.filter((s) => preview.piece === 'wizard' || s === 'body').map((s) => (
          <div key={s} className="row" role="group" aria-label={t('preview.wizardSlot', { slot: slotLabel(s) })}>
            {LOOK_VARIANTS[s].map((v) => (
              <button key={v} className={`chip ${look[s] === v ? 'on' : ''}`} aria-pressed={look[s] === v} onClick={() => setLook({ ...look, [s]: v })}>
                {t('preview.slotOption', { slot: slotLabel(s), option: optionLabel(s, v) })}
              </button>
            ))}
          </div>
        ))}
      {isPiece && preview.clips && (
        <div className="library-clips" role="group" aria-label={t('preview.animations')}>
          {CLIPS.map((c) => (
            <button key={c} className={`chip ${clip === c ? 'on' : ''}`} aria-pressed={clip === c} onClick={() => play(c)} title={OPTIONAL.includes(c) ? t('preview.optionalClip') : undefined}>
              {t(`clip.${c}`)}
              {OPTIONAL.includes(c) ? ' †' : ''}
            </button>
          ))}
        </div>
      )}
      {isPiece && preview.piece === 'trap' && (
        <div className="row" role="group" aria-label={t('preview.trap')}>
          {(['idle', 'cast', 'dispel'] as const).map((c) => (
            <button key={c} className={`chip ${clip === c ? 'on' : ''}`} aria-pressed={clip === c} onClick={() => play(c)}>
              {t(`preview.trap.${c}`)}
            </button>
          ))}
        </div>
      )}
      {isPiece && preview.piece === 'door' && (
        <div className="row" role="group" aria-label={t('preview.door')}>
          {(['idle', 'open-door', 'hold-door', 'cast'] as const).map((c) => (
            <button key={c} className={`chip ${clip === c ? 'on' : ''}`} aria-pressed={clip === c} onClick={() => play(c)}>
              {t(`preview.door.${c}`)}
            </button>
          ))}
        </div>
      )}
      {effect && sampleFx(effect, 0).length > 0 && (
        <button className="primary" onClick={replay}>
          {t('preview.playEffect')}
        </button>
      )}
    </div>
  );
}
