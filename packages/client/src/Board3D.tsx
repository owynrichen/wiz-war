// 3D game board (wiz-war-7cc.4, 7cc.6, 7cc.7). Same props as the 2D <Board>; interaction is shared
// via useGameInteraction. World axes: board x -> world x, board y -> world z, up = +y; 1 square = 1 unit.
import { seamPortals } from './seamPortals';
import { TeamRing } from './TeamRing3D';
import { usePatternsOn } from './teamPatterns';
import { PerformanceMonitor } from '@react-three/drei';
import { Label } from './Label3D';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import * as THREE from 'three';
import { capTexture, textureCap } from './textureBudget';
import { LightBudget } from './LightBudget';
import { ProgramPin, ShaderWarmup, StartupPrep } from './ShaderWarmup';
import { Panel } from './ui';
import { paintFor, paintLive, paintTuning } from './paintFlag';
import { CARD_DEFS, isColumn, SECTOR_SIZE, type Edge, type GameEvent, type GameView, type Pos, type Target } from '@wizwar/engine';
import { artFor, artUrl } from './gameArt';
import { useDoorPasses } from './doorMotion';
import { Board, colorHex } from './Board';
import { Mist3D } from './MistMarkers3D';
import { cardDrag } from './cardDrag';
import { gesture } from './pointerGesture';
import { Cues3D, YawTracker } from './Cues3D';
import type { CueLayer } from './dirCues';
import { Model, modelUrl, preloadModels } from './Model3D';
import { FrameStats, qualityDowngraded, webglContextLost, webglContextRestored, webglFailed, type LostContext } from './FrameStats';
import { essentialProgress, essentialsReady, modelPlan, onEssentialProgress } from './matchModels';
import { loadedModels } from './modelCache';
import { feedbackFx, FeedbackView, type FeedbackFx } from './FeedbackFx';
import { breathOf, DrakeBreath } from './DrakeBreath';
import { CameraShake, Fireball, flash, FxFlash, fxQuality, fxUrl, preloadFx, shareTexture, useSheet } from './Fx3D';
import { Projectile } from './FxProjectiles';
import { hasProjectileArt, PROJECTILES, type ProjectileEffect } from './fxArt';
import { cardMarkers, playsAs, type CardMarker } from './cardFx';
import { SpellView, type SpellFx } from './SpellFx';
import { Auras } from './AuraFx';
import { SCHOOL_FX, SEAM_OFFSET, spellCues, type Anchor } from './spellFxData';
import { casterColor, doorAway, formOf, ITEM_GLOW, ITEM_GLOW_AT, objectModelId, treasureModel, treasureSpots, wizardModel, type TreasureSpot } from './pieceModels';
import { useCreatureGhosts, type CreatureGhost as CreatureGhostData } from './creatureGhosts';
import { clipForEvent, clipSeconds, type Clip, WALK_SPEED } from './animation';
import { Appear, Chest, Drop, Lift, StandInAnimator, TrapReveal, TrapStandIn, useLeaving, Vanish } from './Pieces3D';
import { TRAP_FACE } from './modelPrep';
import { Ambience, DustCloud, Erupt, FlameSheet } from './Spells3D';
import { Dice, LifeDial, Lighting, Table } from './Tabletop3D';
import { TablePiles } from './TablePiles';
import { TableDressing } from './TableDressing';
import { focusAlpha, FocusLight, FocusToggle, initialFocus } from './FocusLight';
import { Columns as ColumnPillars, CreatedWall, Door, Portal, PrintedWalls, Rubble, WALL_H, WALL_T, type WallSpot } from './Walls3D';
import { targetId, type BoardTarget } from './interaction';
import { creatureLabel } from './creatureLabel';
import { portalColor } from './portalColors';
import { drawnCards } from './CardFace';
import { cardFaceUrl } from './cardRender';
import { cardName, objectName, t } from './i18n';
import { useSetting } from './settings';
import { useWizardLod } from './WizardLod';
import { FramePacer, UPDATE_MS, useResizing, wake } from './FramePacer';
import { pointInSector, SpinDriver, SpinVeil, Spun } from './SectorSpin3D';
import { columnInSector, currentSpin, edgeInSector, inSector, noteSpins, spinning, useSpin, type Spin } from './sectorSpin';
import { fadeNearCamera, firstPerson, onReplayFx, useCamera } from './Camera3D';

interface Props {
  view: GameView;
  highlights: Set<string>;
  moveSquares: Set<string>;
  /** `ground`: for a click on a piece, the square under the pointer behind it */
  onTarget: (t: BoardTarget, ground?: Pos) => void;
  me: string | null;
  /** direction choices to draw as paths (wiz-war-3e3.15) */
  cues?: CueLayer;
  /** the setup veil has lifted (the server starts the clocks, wiz-war-779) */
  onReady?: () => void;
}

const HL = '#f3c96b';
const debug3d = typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug3d');
// the painterly Look (wiz-war-8ew.48), loaded only once a look is on
const PaintPass = lazy(() => import('./PaintPass'));
/** The frame-rate watch (auto quality drop) starts this long after the warm-up finishes, or SETTLE_MAX_MS after setup. */
const SETTLE_MS = 4000;
const SETTLE_MAX_MS = 40000;
// Phones (a small touch screen) share their GPU memory with everything else and iOS drops the context when it runs
// short (wiz-war-c16): never more than 2x pixels, and
// textures at most 1024 px even on high quality (the 2048 px paintings are more than a phone's canvas shows).
const PHONE_MAX_DPR = 2;
const phoneClass = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && typeof screen !== 'undefined' && Math.min(screen.width, screen.height) < 600;
const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Shared hover label + pointer cursor for clickable things. */
function useHover(label: string | null, clickable: boolean) {
  const [hover, setHover] = useState(false);
  const handlers = {
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      setHover(true);
      if (clickable) document.body.style.cursor = 'pointer';
    },
    onPointerOut: () => {
      setHover(false);
      document.body.style.cursor = '';
    },
  };
  const tip = hover && label ? <Label text={label} position={[0, 1.1, 0]} /> : null;
  return { handlers, tip, hover };
}

/** Pulsing ring under highlighted (targetable) things. */
function Pulse({ radius = 0.42 }: { radius?: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!ref.current || reducedMotion) return;
    const m = ref.current.material as THREE.MeshBasicMaterial;
    m.opacity = 0.45 + 0.35 * Math.sin(clock.elapsedTime * 4);
  });
  return (
    <mesh ref={ref} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
      <ringGeometry args={[radius * 0.82, radius, 40]} />
      <meshBasicMaterial color={HL} transparent opacity={0.7} depthWrite={false} />
    </mesh>
  );
}

/** Click, or drop of a card dragged from the hand. */
function pick(t: BoardTarget, onTarget: Props['onTarget']) {
  return {
    onClick: click(t, onTarget),
    onPointerUp: (e: ThreeEvent<PointerEvent>) => {
      if (!cardDrag.active) return;
      e.stopPropagation();
      onTarget(t);
    },
  };
}

/** The board square where a pointer ray meets the table (behind any piece standing in the way). */
const groundSquare = (ray: THREE.Ray) => {
  if (Math.abs(ray.direction.y) < 1e-6) return undefined;
  const k = -ray.origin.y / ray.direction.y;
  if (k <= 0) return undefined;
  return { x: Math.floor(ray.origin.x + ray.direction.x * k), y: Math.floor(ray.origin.z + ray.direction.z * k) };
};

function click(t: BoardTarget, onTarget: Props['onTarget']) {
  return (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    // an orbit, pan or look-around drag that ends over something is not a click
    if (gesture.dragged) return;
    onTarget(t, t.kind === 'square' ? undefined : groundSquare(e.ray));
  };
}

// ---------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------

const TILE = 0.08;

/**
 * Loads a texture without suspending; null until loaded, and stays null if loading fails (a dropped
 * connection or a page reload mid-load must not throw out of the scene).
 */
function useTexture(url: string): THREE.Texture | null {
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    if (!url) return; // nothing to load yet (e.g. a card face still being drawn)
    let live = true;
    let loaded: THREE.Texture | null = null;
    new THREE.TextureLoader().load(
      url,
      (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        capTexture(t);
        loaded = t;
        if (live) setTex(t);
        else t.dispose();
      },
      undefined,
      () => live && console.warn(`3D board: could not load ${url}`),
    );
    return () => {
      live = false;
      loaded?.dispose();
    };
  }, [url]);
  return tex;
}

function Sector({ sectorId, origin, rotation }: { sectorId: string; origin: { x: number; y: number }; rotation: number }) {
  const [color, side] = sectorId.split('-');
  const url = artUrl(artFor('board', sectorId)?.image ?? `assets/boards/${color} ${side === 'A' ? 'front' : 'back'}.png`, artFor('board', sectorId));
  const tex = useTexture(url);
  return (
    // a thick board tile: printed top, dark pressed-board edges
    <mesh position={[origin.x + 2.5, -TILE / 2, origin.y + 2.5]} rotation={[0, -(rotation * Math.PI) / 2, 0]} receiveShadow castShadow geometry={sectorTile()}>
      {/* keyed on the texture: a material compiled without a map ignores one added later (three.js needs a shader
          rebuild), which left every board plain white */}
      <meshStandardMaterial attach="material-0" color="#1d1813" roughness={1} />
      <meshStandardMaterial key={tex ? tex.uuid : 'none'} attach="material-1" map={tex} color={tex ? '#ffffff' : '#3a3f45'} roughness={0.9} />
    </mesh>
  );
}

let tileGeom: THREE.BufferGeometry | null = null;
/** The sector tile: its five dark edges in one draw and the printed top in another (a plain box draws six). */
function sectorTile() {
  if (tileGeom) return tileGeom;
  const g = new THREE.BoxGeometry(4.98, TILE, 4.98);
  const idx = g.index!.array;
  const top = g.groups[2];
  const order: number[] = [];
  for (const gr of g.groups) if (gr !== top) for (let i = gr.start; i < gr.start + gr.count; i++) order.push(idx[i]);
  const edges = order.length;
  for (let i = top.start; i < top.start + top.count; i++) order.push(idx[i]);
  g.setIndex(order);
  g.clearGroups();
  g.addGroup(0, edges, 0);
  g.addGroup(edges, top.count, 1);
  return (tileGeom = g);
}

function edgeGeom(key: string) {
  const [t, rest] = key.split(':');
  const [x, y] = rest.split(',').map(Number);
  const horizontal = t === 'h';
  return {
    horizontal,
    center: (horizontal ? [x + 0.5, 0, y] : [x, 0, y + 0.5]) as [number, number, number],
    along: (horizontal ? [1, 0, 0] : [0, 0, 1]) as [number, number, number],
  };
}

function EdgePiece({ e, view, highlighted, onTarget, passing }: { e: Edge; view: GameView; highlighted: boolean; onTarget: Props['onTarget']; passing?: Pos }) {
  const g = edgeGeom(e.key);
  const len = 1 + WALL_T;
  const size: [number, number, number] = g.horizontal ? [len, WALL_H, WALL_T] : [WALL_T, WALL_H, len];
  const holder = e.heldBy ? view.players.find((p) => p.id === e.heldBy)?.name : null;
  const label =
    e.kind === 'door'
      ? `${t(e.sealed ? 'board.doorSealed' : 'board.door')}${holder ? t('board.heldBy', { name: holder }) : ''}${e.cracks ? t('board.cracks', { n: e.cracks }) : ''}`
      : e.kind === 'wall'
        ? `${t(e.createdBy ? 'board.createdWall' : 'board.wall')}${e.cracks ? t('board.wallCracks', { n: e.cracks, max: e.maxCracks ?? '∞' }) : ''}`
        : e.overlay === 'fire'
          ? t('board.wallOfFire')
          : e.overlay === 'shadow'
            ? t('board.wallOfShadow')
            : e.destroyed
              ? t('board.destroyedWall')
              : t('board.border');
  const { handlers, tip } = useHover(label, highlighted);
  const onClick = click({ kind: 'edge', key: e.key }, onTarget);
  let body: ReactNode = null;
  if (e.kind === 'wall' && e.createdBy) {
    // glowing in the colour of the wizard who cast it
    body = <CreatedWall horizontal={g.horizontal} color={casterColor(view, e.createdBy)} cracks={e.cracks} />;
  } else if (e.kind === 'wall') {
    // drawn by the instanced PrintedWalls; this invisible box only takes the pointer for labels and picks
    body = (
      <mesh position={[0, WALL_H / 2, 0]} visible={false}>
        <boxGeometry args={size} />
      </mesh>
    );
  } else if (e.kind === 'door') {
    // the door opens away from whoever holds it, or walks through it
    body = (
      <Door horizontal={g.horizontal} open={!!e.heldBy || !!passing} away={doorAway(view, e.heldBy, g.horizontal, [g.center[0], g.center[2]], e.heldBy ? undefined : passing)} sealed={!!e.sealed} />
    );
  } else if (e.overlay === 'fire') {
    body = <FlameSheet length={len} horizontal={g.horizontal} />;
  } else if (e.overlay === 'shadow') {
    // Wall of Shadow (Classic Grimoire): the veil model, modelled along x; a dark translucent sheet until it loads
    body = (
      <group rotation={[0, g.horizontal ? 0 : Math.PI / 2, 0]}>
        <Model
          id="edge-shadow"
          fallback={
            <mesh position={[0, WALL_H / 2, 0]}>
              <boxGeometry args={[len, WALL_H, 0.02]} />
              <meshBasicMaterial color="#1a1024" transparent opacity={0.75} depthWrite={false} />
            </mesh>
          }
        />
      </group>
    );
  } else if (e.destroyed) {
    // rubble where a wall used to be
    body = <Rubble horizontal={g.horizontal} />;
  }
  return (
    <group position={g.center} {...handlers} onClick={highlighted ? onClick : undefined}>
      {body}
      {/* cracks: notches along the top, unless a damaged-wall model already shows them */}
      {e.cracks > 0 &&
        !(e.kind === 'wall' && !e.createdBy && modelUrl('wall-cracked')) &&
        !(e.kind === 'wall' && e.createdBy && modelUrl('created-wall')) &&
        Array.from({ length: Math.min(e.cracks, 8) }, (_, i) => {
          const o = (i - (Math.min(e.cracks, 8) - 1) / 2) * 0.12;
          return (
            <mesh key={`c${i}`} position={g.horizontal ? [o, WALL_H + 0.01, 0] : [0, WALL_H + 0.01, o]}>
              <boxGeometry args={[0.04, 0.03, 0.04]} />
              <meshBasicMaterial color="#ffb74d" />
            </mesh>
          );
        })}
      {/* clickable highlight over targetable border lines */}
      {highlighted && (
        <mesh position={[0, WALL_H + 0.06, 0]} {...pick({ kind: 'edge', key: e.key }, onTarget)}>
          <boxGeometry args={g.horizontal ? [len, 0.08, 0.3] : [0.3, 0.08, len]} />
          <meshBasicMaterial color={HL} transparent opacity={0.6} depthWrite={false} />
        </mesh>
      )}
      {tip}
    </group>
  );
}

function Columns({ view, spin }: { view: GameView; spin: Spin | null }) {
  const cols = useMemo(() => {
    const out: [number, number][] = [];
    for (let x = 0; x <= view.board.width; x++) for (let y = 0; y <= view.board.height; y++) if (isColumn(view.board, x, y)) out.push([x, y]);
    return out;
  }, [view.board]);
  // while a sector turns, its inner columns are instanced on their own, in a group that turns with it
  const split = useMemo(() => (spin && !spin.fade ? [cols.filter(([x, y]) => !columnInSector(spin, x, y)), cols.filter(([x, y]) => columnInSector(spin, x, y))] : null), [cols, spin]);
  if (!split) return <ColumnPillars points={cols} />;
  return (
    <>
      <ColumnPillars points={split[0]} />
      <Spun inside={() => true}>
        <ColumnPillars points={split[1]} />
      </Spun>
    </>
  );
}

function Homes({ view }: { view: GameView }) {
  return (
    <group>
      {Object.entries(view.board.homes).map(([pid, h]) => {
        const p = view.players.find((x) => x.id === pid);
        return (
          <Spun key={pid} inside={(s) => inSector(s, h)}>
            <group position={[h.x + 0.5, 0, h.y + 0.5]}>
              <TeamRing colour={p?.color ?? ''} hex={colorHex(p?.color ?? '')} inner={0.36} outer={0.46} />
            </group>
          </Spun>
        );
      })}
    </group>
  );
}

/** A seam portal marker: it shrinks as its seam closes and springs back open (still under reduced motion). */
function SeamMarker({ closed, children }: { closed: boolean; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const k = useRef(closed ? 0.5 : 1);
  useFrame((_, dt) => {
    const goal = closed ? 0.5 : 1;
    const to = reducedMotion ? goal : k.current + (goal - k.current) * Math.min(1, dt * 7);
    // opening overshoots a little before it settles
    k.current = to;
    const over = !closed && !reducedMotion ? Math.sin(Math.PI * Math.min(1, (to - 0.5) / 0.5)) * 0.12 : 0;
    ref.current?.scale.setScalar(0.8 * (to + over));
  });
  return (
    <group ref={ref} scale={0.8 * (closed ? 0.5 : 1)}>
      {children}
    </group>
  );
}

function Portals({ view }: { view: GameView }) {
  return (
    <group>
      {(view.board.portals ?? []).flatMap((pt, i) =>
        [pt.a, pt.b].map((end, j) => {
          const d = { N: [0, -0.5], S: [0, 0.5], E: [0.5, 0], W: [-0.5, 0] }[end.dir];
          const vertical = end.dir === 'N' || end.dir === 'S';
          const color = portalColor(pt.color);
          return (
            <group key={`${i}-${j}`} position={[end.pos.x + 0.5 + d[0], 0, end.pos.y + 0.5 + d[1]]} rotation={[0, vertical ? 0 : Math.PI / 2, 0]}>
              <Portal color={color} />
            </group>
          );
        }),
      )}
      {seamPortals(view).map((sp) => {
        const d = { N: [0, -0.5], S: [0, 0.5], E: [0.5, 0], W: [-0.5, 0] }[sp.dir];
        const vertical = sp.dir === 'N' || sp.dir === 'S';
        return (
          <group key={`seam-${sp.pos.x}-${sp.pos.y}-${sp.dir}`} position={[sp.pos.x + 0.5 + d[0], 0, sp.pos.y + 0.5 + d[1]]} rotation={[0, vertical ? 0 : Math.PI / 2, 0]}>
            <SeamMarker closed={sp.closed}>
              <Portal color={sp.color} />
            </SeamMarker>
          </group>
        );
      })}
    </group>
  );
}

function Squares({ view, highlights, moveSquares, onTarget }: Pick<Props, 'view' | 'highlights' | 'moveSquares' | 'onTarget'>) {
  const lit = { hl: [] as [number, number][], mv: [] as [number, number][] };
  const squares = Object.keys(view.board.squares).map((k) => {
    const [x, y] = k.split(',').map(Number);
    const hl = highlights.has(targetId({ kind: 'square', pos: { x, y } })!);
    const mv = moveSquares.has(k);
    if (hl) lit.hl.push([x, y]);
    else if (mv) lit.mv.push([x, y]);
    return { k, x, y, hl, mv };
  });
  return (
    <group>
      {squares.map(({ k, x, y, hl, mv }) => (
        // every square is a pick target, never drawn (picking ignores material visibility): the lit ones are drawn by
        // the two instanced overlays below, so a turn full of legal squares costs two draw calls, not one per square
        <mesh
          key={k}
          position={[x + 0.5, 0.012, y + 0.5]}
          rotation={[-Math.PI / 2, 0, 0]}
          {...pick({ kind: 'square', pos: { x, y } }, onTarget)}
          onPointerOver={() => (hl || mv) && (document.body.style.cursor = 'pointer')}
          onPointerOut={() => (document.body.style.cursor = '')}
        >
          <planeGeometry args={[0.92, 0.92]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      ))}
      <LitSquares at={lit.hl} color={HL} opacity={0.35} />
      <LitSquares at={lit.mv} color="#7fc4ff" opacity={0.3} />
    </group>
  );
}

const SQUARE_CAP = 64;
const squareMatrix = new THREE.Matrix4();
const squareTurn = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const squareScale = new THREE.Vector3(1, 1, 1);
const squarePos = new THREE.Vector3();

function LitSquares({ at, color, opacity }: { at: [number, number][]; color: string; opacity: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const key = at.map(([x, y]) => `${x},${y}`).join(';');
  const cap = Math.max(SQUARE_CAP, at.length);
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    at.forEach(([x, y], i) => m.setMatrixAt(i, squareMatrix.compose(squarePos.set(x + 0.5, 0.012, y + 0.5), squareTurn, squareScale)));
    m.count = at.length;
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, cap]);
  return (
    <instancedMesh key={cap} ref={ref} args={[undefined, undefined, cap]} raycast={() => null} frustumCulled={false} visible={at.length > 0}>
      <planeGeometry args={[0.92, 0.92]} />
      <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
    </instancedMesh>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

/** Wizard figure; transformed wizards get a distinct shape. */
export function Figure({ form, color, isMe }: { form: string | null; color: string; isMe: boolean }) {
  const hat = isMe ? '#ffffff' : '#2b2b2b';
  switch (form) {
    case 'big-man-form':
      return (
        <group scale={1.45}>
          <mesh position={[0, 0.3, 0]} castShadow>
            <boxGeometry args={[0.42, 0.6, 0.3]} />
            <meshStandardMaterial color={color} />
          </mesh>
          <mesh position={[0, 0.7, 0]} castShadow>
            <sphereGeometry args={[0.15, 20, 16]} />
            <meshStandardMaterial color="#d8b48a" />
          </mesh>
        </group>
      );
    case 'golem-form':
      return (
        <group>
          <mesh position={[0, 0.3, 0]} castShadow>
            <boxGeometry args={[0.5, 0.6, 0.38]} />
            <meshStandardMaterial color="#7d7f86" roughness={1} />
          </mesh>
          <mesh position={[0, 0.7, 0]} castShadow>
            <boxGeometry args={[0.28, 0.22, 0.24]} />
            <meshStandardMaterial color={color} roughness={1} />
          </mesh>
        </group>
      );
    case 'werewolf-form':
      return (
        <group>
          <mesh position={[0, 0.32, 0]} castShadow>
            <capsuleGeometry args={[0.18, 0.3, 8, 16]} />
            <meshStandardMaterial color="#6b4a2b" />
          </mesh>
          {[-0.08, 0.08].map((x) => (
            <mesh key={x} position={[x, 0.7, 0]} castShadow>
              <coneGeometry args={[0.05, 0.14, 8]} />
              <meshStandardMaterial color={color} />
            </mesh>
          ))}
        </group>
      );
    case 'slime-form':
      return (
        <mesh position={[0, 0.16, 0]} scale={[1.2, 0.6, 1.2]} castShadow>
          <sphereGeometry args={[0.3, 24, 16]} />
          <meshStandardMaterial color="#59d36b" transparent opacity={0.75} roughness={0.2} emissive={color} emissiveIntensity={0.25} />
        </mesh>
      );
    case 'gnome-form':
      return (
        <group scale={0.6}>
          <mesh position={[0, 0.25, 0]} castShadow>
            <cylinderGeometry args={[0.18, 0.26, 0.5, 24]} />
            <meshStandardMaterial color={color} />
          </mesh>
          <mesh position={[0, 0.62, 0]} castShadow>
            <coneGeometry args={[0.22, 0.45, 24]} />
            <meshStandardMaterial color="#d32f2f" />
          </mesh>
        </group>
      );
    case 'mist-body':
      return (
        <mesh position={[0, 0.35, 0]}>
          <sphereGeometry args={[0.32, 20, 16]} />
          <meshStandardMaterial color="#e3f2fd" transparent opacity={0.35} emissive={color} emissiveIntensity={0.3} />
        </mesh>
      );
    default:
      return (
        <group>
          <mesh position={[0, 0.25, 0]} castShadow>
            <cylinderGeometry args={[0.18, 0.26, 0.5, 24]} />
            <meshStandardMaterial color={color} />
          </mesh>
          <mesh position={[0, 0.6, 0]} castShadow>
            <coneGeometry args={[0.2, 0.36, 24]} />
            <meshStandardMaterial color={hat} />
          </mesh>
        </group>
      );
  }
}

export function StunStars() {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (ref.current && !reducedMotion) ref.current.rotation.y += dt * 2.5;
  });
  return (
    <group ref={ref} position={[0, 0.95, 0]}>
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[Math.cos((i * 2 * Math.PI) / 3) * 0.2, 0, Math.sin((i * 2 * Math.PI) / 3) * 0.2]}>
          <octahedronGeometry args={[0.05]} />
          <meshStandardMaterial color="#ffeb3b" emissive="#ffeb3b" emissiveIntensity={0.8} />
        </mesh>
      ))}
    </group>
  );
}

function Gem({ color, size = 0.12 }: { color: string; size?: number }) {
  return (
    <mesh castShadow>
      <octahedronGeometry args={[size]} />
      <meshStandardMaterial color={color} emissive="#ffd54f" emissiveIntensity={0.25} metalness={0.4} roughness={0.25} />
    </mesh>
  );
}

/** Pieces under this group (walls, doors, columns) dissolve near the first-person camera. */
function NearFade({ children }: { children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const last = useRef(-Infinity);
  useFrame(({ clock }) => {
    if (!ref.current || clock.elapsedTime - last.current < 1) return;
    last.current = clock.elapsedTime;
    ref.current.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if ((o as THREE.Mesh).isMesh && m) for (const x of Array.isArray(m) ? m : [m]) fadeNearCamera(x);
    });
  });
  return <group ref={ref}>{children}</group>;
}

/** Where each wizard is currently drawn (mid-glide), so the follow camera tracks the figure, not the square. */
const livePos = new Map<string, THREE.Vector3>();

const TELEPORT = 4; // jumps longer than this (teleports, portals) snap instead of gliding

/** Moves a group smoothly to `to` at walking pace with a little hop per square; snaps for teleports and reduced motion. */
const TURN_SPEED = 14; // radians per second
const TURN_FIRST = 0.6; // turn on the spot until within this many radians of the step's direction, then walk

/**
 * Moves a wizard between squares (wiz-war-8ew.36): it slides along each step in turn at walk speed (the walk
 * clip plays meanwhile; no hop), turning on the spot to face each step before setting off, and keeps facing
 * that way when it stops. Steps that arrive while it is still walking queue up, so it follows the squares
 * rather than cutting corners. Long jumps (teleports, portals) snap. `noTurn` slides without turning (pushed
 * back by knockback). Returns the group to move and, inside it, the group to turn (the figure and anything it
 * carries).
 */
function useGlide(to: [number, number, number], id?: string, onMoving?: (moving: boolean) => void, noTurn = false) {
  const ref = useRef<THREE.Group>(null);
  const face = useRef<THREE.Group>(null);
  const wasMoving = useRef(false);
  const goal = useMemo(() => new THREE.Vector3(...to), [to[0], to[1], to[2]]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = useRef<THREE.Vector3 | null>(null);
  const path = useRef<THREE.Vector3[]>([]);
  const yaw = useRef(0);
  const turnLock = useRef(noTurn);
  turnLock.current = noTurn;
  const spun = useRef(-1);
  // each new goal is a step on the path, unless it is a long jump, which snaps
  useEffect(() => {
    const last = path.current.at(-1) ?? cur.current;
    if (!last || reducedMotion || last.distanceTo(goal) > TELEPORT) {
      path.current = [];
      cur.current = goal.clone();
    } else if (last.distanceTo(goal) > 1e-3) path.current.push(goal.clone());
  }, [goal]);
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    cur.current ??= goal.clone();
    // carried round by a turning sector (its group draws the turn): snap there, still facing the same way on it
    const s = currentSpin();
    if (s && s.seq !== spun.current && pointInSector(s, goal.x, goal.z)) {
      spun.current = s.seq;
      path.current = [];
      cur.current.copy(goal);
      yaw.current -= (s.quarters * Math.PI) / 2;
    }
    const c = cur.current;
    const next = path.current[0];
    let moving = false;
    if (next) {
      const step = next.clone().sub(c);
      const d = step.length();
      // face the step (not for small shuffles within a square, or when pushed back)
      let turning = false;
      if (d > 0.3 && !turnLock.current) {
        const want = Math.atan2(step.x, step.z);
        const diff = Math.atan2(Math.sin(want - yaw.current), Math.cos(want - yaw.current));
        yaw.current += Math.sign(diff) * Math.min(Math.abs(diff), TURN_SPEED * dt);
        turning = Math.abs(diff) > TURN_FIRST;
      }
      if (!turning) c.add(step.multiplyScalar(Math.min(1, (WALK_SPEED * dt) / Math.max(d, 1e-6))));
      if (c.distanceTo(next) < 1e-3) {
        c.copy(next);
        path.current.shift();
      }
      moving = true;
    }
    g.position.copy(c);
    if (face.current) face.current.rotation.y = yaw.current;
    if (id) livePos.set(id, c);
    if (moving !== wasMoving.current) {
      wasMoving.current = moving;
      onMoving?.(moving);
    }
  });
  return { ref, face };
}

function Wizard({
  view,
  pid,
  offset,
  highlighted,
  me,
  onTarget,
  action,
}: {
  view: GameView;
  pid: string;
  offset: number;
  highlighted: boolean;
  me: string | null;
  onTarget: Props['onTarget'];
  action: { clip: Clip; started: number } | undefined;
}) {
  const p = view.players.find((x) => x.id === pid)!;
  const form = formOf(view, pid);
  const active = view.players[view.turn.active]?.id === pid;
  const carried = p.treasure ? view.treasures.find((t) => t.id === p.treasure) : null;
  const carriedModel = carried ? treasureModel(view, carried.ownerId, true) : null;
  const label = `${t('board.wizardTip', { name: `${p.name}${p.id === me ? t('board.you') : ''}`, life: Math.max(0, p.life) })}${form ? t('board.form', { form: objectName(form) }) : ''}${p.stun ? t('board.stunned') : ''}`;
  const { handlers, tip } = useHover(label, highlighted);
  const [moving, setMoving] = useState(false);
  const [walkStart, setWalkStart] = useState(0);
  const patterns = usePatternsOn();
  const { ref, face } = useGlide(
    [p.pos.x + 0.5 + offset, 0, p.pos.y + 0.5],
    pid,
    (m) => {
      setMoving(m);
      setWalkStart(performance.now());
    },
    action?.clip === 'knockback',
  );
  // one-shot actions (cast, punch, hit...) win over walking, which wins over idle
  // a wizard holding a door open loops hold-door while they stand there
  const holding = !moving && Object.values(view.board.edges).some((e) => e.heldBy === pid);
  const clip: Clip = action?.clip ?? (moving ? (carried ? 'walk-carrying' : 'walk') : holding ? 'hold-door' : 'idle');
  const started = action?.started ?? walkStart;
  // first person: the camera is inside this figure, so it is hidden (from view and from clicks: layer 31 is off)
  const hidden = useRef(false);
  useWizardLod(ref);
  useFrame(() => {
    const hide = firstPerson.hide === pid;
    if (!ref.current || (!hide && !hidden.current)) return;
    hidden.current = hide;
    ref.current.traverse((o) => (hide ? o.layers.set(31) : o.layers.set(0)));
  });
  return (
    <Spun inside={(s) => inSector(s, p.pos)}>
      <group ref={ref} {...handlers} {...pick({ kind: 'wizard', playerId: pid }, onTarget)}>
        <group ref={face}>
          <Model
            {...wizardModel(view, p)}
            clip={clip}
            fallback={
              <StandInAnimator clip={clip} started={started}>
                <Figure form={form} color={colorHex(p.color)} isMe={pid === me} />
              </StandInAnimator>
            }
          />
          {carriedModel && (
            // the treasure rides on the wizard's back
            <group position={[0, 0.32, -0.24]} rotation={[0.3, 0, 0]} scale={0.5}>
              <Model {...carriedModel} fallback={<Chest color={carriedModel.tint} />} />
            </group>
          )}
        </group>
        {carriedModel && <TreasureGlow color={carriedModel.tint} radius={0.3} />}
        {patterns && <TeamRing colour={p.color} hex={colorHex(p.color)} inner={0.38} outer={0.47} y={0.022} opacity={0.95} />}
        {active && (
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
            <ringGeometry args={[0.3, 0.34, 40]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.8} />
          </mesh>
        )}
        {highlighted && <Pulse radius={0.4} />}
        {p.stun > 0 && <StunStars />}
        {tip}
      </group>
    </Spun>
  );
}

/** Animation states triggered by new log events, per wizard; each lasts its clip's length. */
function useWizardActions(view: GameView) {
  const [actions, setActions] = useState<Record<string, { clip: Clip; started: number }>>({});
  const lastSeq = useRef(view.log.length ? view.log[view.log.length - 1].seq : -1);
  useEffect(() => {
    const fresh = view.log.filter((e) => e.seq > lastSeq.current);
    if (!fresh.length) return;
    lastSeq.current = fresh[fresh.length - 1].seq;
    const add: Record<string, { clip: Clip; started: number }> = {};
    for (const e of fresh) {
      const a = clipForEvent(view, e);
      if (a) add[a.playerId] = { clip: a.clip, started: performance.now() };
    }
    if (!Object.keys(add).length) return;
    setActions((cur) => ({ ...cur, ...add }));
    for (const [pid, a] of Object.entries(add))
      setTimeout(() => setActions((cur) => (cur[pid] === a ? Object.fromEntries(Object.entries(cur).filter(([k]) => k !== pid)) : cur)), clipSeconds(a.clip) * 1000);
  }, [view]);
  return actions;
}

function Wizards({ view, highlights, me, onTarget }: Pick<Props, 'view' | 'highlights' | 'me' | 'onTarget'>) {
  const actions = useWizardActions(view);
  const bySquare = new Map<string, string[]>();
  // a wizard who just died stays on the board while the death animation plays
  for (const p of view.players) if (p.alive || actions[p.id]?.clip === 'death') bySquare.set(`${p.pos.x},${p.pos.y}`, [...(bySquare.get(`${p.pos.x},${p.pos.y}`) ?? []), p.id]);
  return (
    <group>
      {[...bySquare.values()].flatMap((ids) =>
        ids.map((pid, i) => (
          <Wizard
            key={pid}
            view={view}
            pid={pid}
            offset={ids.length > 1 ? (i - (ids.length - 1) / 2) * 0.28 : 0}
            highlighted={highlights.has(`wz:${pid}`)}
            me={me}
            onTarget={onTarget}
            action={actions[pid]}
          />
        )),
      )}
    </group>
  );
}

/** A creature's stand-in figure until its model is approved (Bestial Forces): a hunched body in its controller's
 * colour with horns, so it never reads as a wizard. */
export function CreatureStandIn({ color }: { color: string }) {
  return (
    <group>
      <mesh position={[0, 0.22, 0]} castShadow>
        <sphereGeometry args={[0.2, 14, 10]} />
        <meshStandardMaterial color="#5d4a3a" roughness={0.85} />
      </mesh>
      <mesh position={[0, 0.42, 0.06]} castShadow>
        <sphereGeometry args={[0.12, 12, 8]} />
        <meshStandardMaterial color={color} roughness={0.7} />
      </mesh>
      {[-1, 1].map((k) => (
        <mesh key={k} position={[k * 0.09, 0.53, 0.06]} rotation={[0, 0, -k * 0.5]}>
          <coneGeometry args={[0.03, 0.12, 6]} />
          <meshStandardMaterial color="#e8dcc0" roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

/** Clips creatures play from new log events: attacking, being hurt, evading (clips.json `creature`). */
function useCreatureActions(view: GameView) {
  const [actions, setActions] = useState<Record<string, { clip: Clip; started: number }>>({});
  const lastSeq = useRef(view.log.length ? view.log[view.log.length - 1].seq : -1);
  useEffect(() => {
    const fresh = view.log.filter((e) => e.seq > lastSeq.current);
    if (!fresh.length) return;
    lastSeq.current = fresh[fresh.length - 1].seq;
    const add: Record<string, { clip: Clip; started: number }> = {};
    for (const e of fresh) {
      const id = e.data?.creatureId as string | undefined;
      // 'summon-in' is a creature clip (clips.json "creature"), not one of the wizard's, hence the cast
      const clip: Clip | null = !id
        ? null
        : e.type === 'creatureAttack'
          ? 'punch'
          : e.type === 'creatureDamage'
            ? 'hit'
            : e.type === 'creatureEvade'
              ? 'evade'
              : e.type === 'summon'
                ? ('summon-in' as Clip)
                : null;
      if (id && clip) add[id] = { clip, started: performance.now() };
      // the Genie's attack lands on frame 10 of his clip (tools/blender/mythology_rig.py): a burst of light there
      if (id && e.type === 'creatureAttack') {
        const c = view.creatures?.find((x) => x.id === id);
        if (c?.kind === 'genie') setTimeout(() => flash([c.pos.x + 0.5, 0.3, c.pos.y + 0.5], '#ffb347', 8, 0.3), (10 / 30) * 1000);
      }
    }
    if (!Object.keys(add).length) return;
    setActions((cur) => ({ ...cur, ...add }));
    for (const [id, a] of Object.entries(add))
      setTimeout(() => setActions((cur) => (cur[id] === a ? Object.fromEntries(Object.entries(cur).filter(([k]) => k !== id)) : cur)), clipSeconds(a.clip) * 1000);
  }, [view]);
  return actions;
}

function Creature3D({ view, id, highlighted, onTarget, action }: { view: GameView; id: string; highlighted: boolean; onTarget: Props['onTarget']; action?: { clip: Clip; started: number } }) {
  const c = view.creatures!.find((x) => x.id === id)!;
  const owner = view.players.find((p) => p.id === c.controller);
  const acting = view.turn.activation?.creatureId === c.id;
  const { handlers, tip } = useHover(creatureLabel(view, c), highlighted);
  const [moving, setMoving] = useState(false);
  const [walkStart, setWalkStart] = useState(0);
  const { ref, face } = useGlide([c.pos.x + 0.72, 0, c.pos.y + 0.72], c.id, (m) => {
    setMoving(m);
    setWalkStart(performance.now());
  });
  const clip: Clip = action?.clip ?? (moving ? 'walk' : 'idle');
  const color = colorHex(owner?.color ?? 'gray');
  return (
    <Spun inside={(s) => inSector(s, c.pos)}>
      <group ref={ref} {...handlers} {...pick({ kind: 'creature', creatureId: c.id }, onTarget)}>
        <group ref={face} scale={0.8}>
          <Model
            id={`creature-${c.kind}`}
            clip={clip}
            tint={color}
            fallback={
              <StandInAnimator clip={clip} started={action?.started ?? walkStart}>
                {<CreatureStandIn color={color} />}
              </StandInAnimator>
            }
          />
        </group>
        <TeamRing colour={owner?.color ?? 'gray'} hex={color} inner={0.22} outer={0.28} y={0.022} opacity={0.95} />
        {acting && (
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
            <ringGeometry args={[0.3, 0.34, 40]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.8} />
          </mesh>
        )}
        {highlighted && <Pulse radius={0.32} />}
        {c.stun > 0 && <StunStars />}
        {tip}
      </group>
    </Spun>
  );
}

/** A creature that just died (creatureGhosts.ts): plays its death clip in place, then sinks away. No pick handlers, so it can't be targeted. */
function CreatureGhost3D({ view, ghost }: { view: GameView; ghost: CreatureGhostData }) {
  const owner = view.players.find((p) => p.id === ghost.controller);
  const color = colorHex(owner?.color ?? 'gray');
  const ref = useRef<THREE.Group>(null);
  const clip: Clip = reducedMotion ? 'idle' : 'death';
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const t = Math.min(1, (performance.now() - ghost.started) / ghost.ms);
    const fade = reducedMotion ? t : Math.max(0, t - 0.75) / 0.25;
    g.scale.setScalar(0.8 * (1 - fade));
    g.position.y = -0.3 * fade;
  });
  return (
    <Spun inside={(s) => inSector(s, ghost.pos)}>
      <group position={[ghost.pos.x + 0.72, 0, ghost.pos.y + 0.72]} userData={{ creatureGhost: ghost.id }}>
        <group ref={ref} scale={0.8}>
          <Model
            id={`creature-${ghost.kind}`}
            clip={clip}
            tint={color}
            fallback={
              <StandInAnimator clip={clip} started={ghost.started}>
                <CreatureStandIn color={color} />
              </StandInAnimator>
            }
          />
        </group>
      </group>
    </Spun>
  );
}

/** Summoned creatures (Bestial Forces), in the corner of their square so they don't hide a wizard standing there. */
function Creatures({ view, highlights, onTarget }: Pick<Props, 'view' | 'highlights' | 'onTarget'>) {
  const actions = useCreatureActions(view);
  const ghosts = useCreatureGhosts(view);
  if (!view.creatures?.length && !ghosts.length) return null;
  return (
    <group>
      {(view.creatures ?? []).map((c) => (
        <Creature3D key={c.id} view={view} id={c.id} highlighted={highlights.has(`cr:${c.id}`)} onTarget={onTarget} action={actions[c.id]} />
      ))}
      {ghosts.map((g) => (
        <CreatureGhost3D key={`ghost-${g.id}`} view={view} ghost={g} />
      ))}
    </group>
  );
}

let glowTex: THREE.Texture | null = null;
/** One shared soft radial texture for the treasure glow pools. */
function treasureGlowTexture() {
  if (glowTex || typeof document === 'undefined') return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

// Shared by every treasure glow (wiz-war-8ew.42): one unit plane, one merged geometry for the four studs, and
// one pool + stud material per colour, pulsed once per frame however many treasures share it.
const glowPlane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
let studGeo: THREE.BufferGeometry | null = null;
function treasureStuds() {
  if (studGeo) return studGeo;
  const parts = [0, 1, 2, 3].map((i) => {
    const a = (i * Math.PI) / 2;
    return new THREE.PlaneGeometry(0.0625, 0.0625)
      .rotateZ(Math.PI / 4)
      .rotateX(-Math.PI / 2)
      .translate(Math.cos(a) * 0.8, 0, Math.sin(a) * 0.8);
  });
  const pos = parts.flatMap((g) => [...(g.getAttribute('position').array as Float32Array)]);
  const idx = parts.flatMap((g, i) => Array.from(g.getIndex()!.array).map((n) => n + i * 4));
  studGeo = new THREE.BufferGeometry();
  studGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  studGeo.setIndex(idx);
  parts.forEach((g) => g.dispose());
  return studGeo;
}
const glowMats = new Map<string, { pool: THREE.MeshBasicMaterial; stud: THREE.MeshBasicMaterial; time: number }>();
function glowMaterials(color: string) {
  let m = glowMats.get(color);
  if (!m) {
    m = {
      pool: new THREE.MeshBasicMaterial({ map: treasureGlowTexture(), color, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      stud: new THREE.MeshBasicMaterial({ color, toneMapped: false }),
      time: -1,
    };
    glowMats.set(color, m);
  }
  return m;
}

/** A soft pool of the owner's colour under a treasure (an additive decal; no point light, which cost every lit
 *  material a light per treasure, wiz-war-8ew.42), ringed by four little diamond studs so it reads by shape as well
 *  as colour and differs from the round move/target pulse. */
export function TreasureGlow({ color, radius = 0.42 }: { color: string; radius?: number }) {
  const mats = glowMaterials(color);
  useFrame(({ clock }) => {
    if (reducedMotion || mats.time === clock.elapsedTime) return;
    mats.time = clock.elapsedTime;
    mats.pool.opacity = 0.7 + 0.2 * Math.sin(clock.elapsedTime * 2);
  });
  return (
    <group>
      <mesh geometry={glowPlane} material={mats.pool} position={[0, 0.015, 0]} scale={[radius * 2, 1, radius * 2]} renderOrder={1} />
      <mesh geometry={treasureStuds()} material={mats.stud} position={[0, 0.018, 0]} scale={[radius, 1, radius]} />
    </group>
  );
}

/** A gentle bob and sway for a treasure chest (still under reduced motion). */
function Bob({ children }: { children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const phase = useMemo(() => Math.random() * 6, []);
  useFrame(({ clock }) => {
    if (!ref.current || reducedMotion) return;
    const tt = clock.elapsedTime * 1.6 + phase;
    ref.current.position.y = 0.03 + 0.03 * Math.sin(tt);
    ref.current.rotation.y = 0.12 * Math.sin(tt * 0.5);
  });
  return <group ref={ref}>{children}</group>;
}

/** Treasures on the floor: dropped ones fall and bounce, picked-up ones lift away onto the carrier. */
function Treasures({ view, highlights, onTarget }: Pick<Props, 'view' | 'highlights' | 'onTarget'>) {
  const ground = useMemo(() => view.treasures.filter((t) => t.pos && !t.carriedBy), [view.treasures]);
  const initial = useRef(new Set(ground.map((t) => t.id)));
  const { leaving, done } = useLeaving(ground);
  const spots = treasureSpots(view, ground);
  return (
    <group>
      {ground.map((t) => (
        <Spun key={t.id} inside={(s) => inSector(s, t.pos!)}>
          <TreasureGem
            view={view}
            id={t.id}
            pos={t.pos!}
            owner={t.ownerId}
            spot={spots.get(t.id)!}
            highlighted={highlights.has(`tr:${t.id}`)}
            onTarget={onTarget}
            phase={initial.current.has(t.id) ? 'still' : 'drop'}
          />
        </Spun>
      ))}
      {leaving.map((t) => (
        <TreasureGem
          key={`gone-${t.id}`}
          view={view}
          id={t.id}
          pos={t.pos!}
          owner={t.ownerId}
          spot={spots.get(t.id) ?? { dx: 0.5, dz: 0.5, turn: 0.4 }}
          highlighted={false}
          onTarget={() => {}}
          phase="lift"
          onGone={() => done(t.id)}
        />
      ))}
    </group>
  );
}

function TreasureGem({
  view,
  id,
  pos,
  owner,
  spot,
  highlighted,
  onTarget,
  phase = 'still',
  onGone,
}: {
  view: GameView;
  id: string;
  pos: { x: number; y: number };
  owner: string;
  spot: TreasureSpot;
  highlighted: boolean;
  onTarget: Props['onTarget'];
  phase?: 'still' | 'drop' | 'lift';
  onGone?: () => void;
}) {
  const ownerP = view.players.find((p) => p.id === owner);
  const { handlers, tip } = useHover(t('board.treasure', { name: ownerP?.name ?? '?' }), highlighted);
  const tm = treasureModel(view, owner);
  const patterns = usePatternsOn();
  let body: ReactNode = (
    <>
      {patterns && ownerP && <TeamRing colour={ownerP.color} hex={colorHex(ownerP.color)} inner={0.3} outer={0.38} y={0.02} opacity={0.95} />}
      <Bob>
        <Model {...tm} fallback={<Chest color={tm.tint} />} />
      </Bob>
      <TreasureGlow color={tm.tint} />
      {/* the runic coffer's runes glow onto the floor round it (not on low quality) */}
      {tm.parts.includes('chest-runic') && !fxQuality.low && <pointLight color={tm.tint} intensity={0.8} distance={0.9} decay={1.5} position={[0, 0.15, 0]} />}
    </>
  );
  if (phase === 'drop') body = <Drop>{body}</Drop>;
  if (phase === 'lift') body = <Lift onDone={onGone ?? (() => {})}>{body}</Lift>;
  // a chest 0.45 of a square, on the square's treasure pad (see treasureSpots)
  return (
    <group position={[pos.x + spot.dx, 0, pos.y + spot.dz]} rotation={[0, spot.turn, 0]} {...handlers} {...pick({ kind: 'treasure', treasureId: id }, onTarget)}>
      {body}
      {highlighted && <Pulse radius={0.32} />}
      {tip}
    </group>
  );
}

type BoardObject = GameView['objects'][number];

/** Manifest model id for a board object (per item card and trap card; opponents only see the token). */

/** Procedural stand-in for a board object kind (also used by the Library). */
export function ObjectStandIn({ kind, mine = false, real = false }: { kind: string; mine?: boolean; real?: boolean }) {
  let body: ReactNode;
  switch (kind) {
    case 'stone-block':
      body = (
        <mesh position={[0, 0.3, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.86, 0.6, 0.86]} />
          <meshStandardMaterial color="#6d6d6d" roughness={1} />
        </mesh>
      );
      break;
    case 'rosebush':
    case 'thornbush':
      body = (
        <group>
          {[
            [0, 0.18, 0],
            [0.15, 0.13, 0.08],
            [-0.13, 0.12, 0.1],
            [0.02, 0.13, -0.15],
          ].map((p, i) => (
            <mesh key={i} position={p as [number, number, number]} castShadow>
              {kind === 'thornbush' ? <icosahedronGeometry args={[0.15, 0]} /> : <sphereGeometry args={[0.14, 12, 10]} />}
              <meshStandardMaterial color={kind === 'rosebush' ? (i === 0 ? '#e53935' : '#2e7d32') : '#558b2f'} flatShading={kind === 'thornbush'} />
            </mesh>
          ))}
        </group>
      );
      break;
    case 'dust-cloud':
      body = <DustCloud />;
      break;
    case 'tacks':
      body = (
        <group>
          {Array.from({ length: 7 }, (_, i) => (
            <mesh key={i} position={[Math.cos(i * 2.4) * 0.25, 0.04, Math.sin(i * 2.4) * 0.25]}>
              <coneGeometry args={[0.03, 0.08, 6]} />
              <meshStandardMaterial color="#b0bec5" metalness={0.8} roughness={0.3} />
            </mesh>
          ))}
        </group>
      );
      break;
    case 'trap':
      body = <TrapStandIn mine={mine} real={real} />;
      break;
    default:
      body = (
        <mesh position={[-0.22, 0.08, 0.22]} castShadow>
          <boxGeometry args={[0.18, 0.16, 0.18]} />
          <meshStandardMaterial color="#d9b44a" metalness={0.3} />
        </mesh>
      );
  }
  return <>{body}</>;
}

/** Board objects: new ones grow in, removed ones (dispelled, destroyed, picked up) shrink away. */
function ObjectPieces({ view, highlights, onTarget, me }: Pick<Props, 'view' | 'highlights' | 'onTarget' | 'me'>) {
  const initial = useRef(new Set(view.objects.map((o) => o.id)));
  const { leaving, done } = useLeaving(view.objects);
  return (
    <group>
      {view.objects.map((o) => {
        return (
          <Spun key={o.id} inside={(s) => inSector(s, o.pos)}>
            <ObjectPiece view={view} o={o} highlighted={highlights.has(`ob:${o.id}`)} onTarget={onTarget} me={me} phase={initial.current.has(o.id) ? 'still' : 'appear'} />
          </Spun>
        );
      })}
      {leaving.map((o) => {
        // a trap token someone stepped on springs (or shows it was blank) rather than just vanishing
        const sprung = o.kind === 'trap' ? [...view.log].reverse().find((e) => e.type === 'trap' && e.data?.objectId === o.id) : undefined;
        const phase = sprung ? (sprung.data!.real ? 'spring' : 'blank') : 'vanish';
        return <ObjectPiece key={`gone-${o.id}`} view={view} o={o} highlighted={false} onTarget={() => {}} me={me} phase={phase} onGone={() => done(o.id)} />;
      })}
    </group>
  );
}

function ObjectPiece({
  view,
  o,
  highlighted,
  onTarget,
  me,
  phase = 'still',
  onGone,
}: {
  view: GameView;
  o: BoardObject;
  highlighted: boolean;
  onTarget: Props['onTarget'];
  me: string | null;
  phase?: 'still' | 'appear' | 'vanish' | 'spring' | 'blank';
  onGone?: () => void;
}) {
  const itemName = o.kind === 'item' && o.cardId ? objectName('item', view.cards[o.cardId]?.defId) : null;
  const ownTrap = o.kind === 'trap' && o.ownerId === me;
  const label = itemName ?? (o.kind === 'trap' ? t(ownTrap ? (o.data?.real ? 'board.yourBoobyTrap' : 'board.yourBlankTrap') : 'board.trapDown') : objectName(o.kind));
  const { handlers, tip } = useHover(label, highlighted);
  let body: ReactNode = <ObjectStandIn kind={o.kind} mine={ownTrap} real={!!o.data?.real} />;
  if (o.kind === 'trap') {
    // everyone sees the face-down token, rimmed in its owner's colour; the owner sees their blanks grey and
    // their real trap's spikes ghosted over it (the server hides which is which from everyone else)
    const tint = colorHex(view.players.find((p) => p.id === o.ownerId)?.color ?? '');
    const standIn = body;
    const token = (faceUp: boolean) => <Model id="trap" tint={ownTrap && !o.data?.real ? '#8a8a8a' : tint} parts={faceUp ? [TRAP_FACE] : undefined} fallback={standIn} />;
    const trap = <Model id="trap-booby-trap" tint={tint} fallback={null} />;
    body =
      phase === 'spring' || phase === 'blank' ? (
        <TrapReveal real={phase === 'spring'} token={token} trap={trap} onDone={onGone ?? (() => {})} />
      ) : (
        <>
          {token(false)}
          {ownTrap && o.data?.real && modelUrl('trap-booby-trap') && <Model id="trap-booby-trap" tint={tint} ghost={0.4} fallback={null} />}
        </>
      );
  } else {
    const id = objectModelId(view, o, me);
    const glow = modelUrl(id) ? ITEM_GLOW[id] : undefined;
    body = (
      <>
        {/* an owned creation (the Skull Servant's witchfire) wears its owner's colour */}
        <Model id={id} tint={o.ownerId ? colorHex(view.players.find((p) => p.id === o.ownerId)?.color ?? '') : undefined} fallback={body} />
        {glow && !fxQuality.low && <pointLight color={glow} intensity={1.2} distance={1.4} decay={1.5} position={ITEM_GLOW_AT} />}
      </>
    );
  }
  if (phase === 'appear') body = <Appear>{body}</Appear>;
  if (phase === 'vanish') body = <Vanish onDone={onGone ?? (() => {})}>{body}</Vanish>;
  return (
    <group position={[o.pos.x + 0.5, 0, o.pos.y + 0.5]} {...handlers} {...pick({ kind: 'object', objectId: o.id }, onTarget)}>
      {body}
      {highlighted && <Pulse radius={0.46} />}
      {tip}
    </group>
  );
}

/** A player-made card's chosen marker (specs/016-workshop-improvements WS-4): its painted rune circle lying on the
 * square (or over the whole board for a global effect), in the card's colour; a dashed ring until the art loads. */
function CardMarker3D({ m, size }: { m: CardMarker; size: number }) {
  const ring = (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]}>
      <ringGeometry args={[size * 0.32, size * 0.4, 32]} />
      <meshBasicMaterial color={m.color} transparent opacity={0.7} toneMapped={false} depthWrite={false} />
    </mesh>
  );
  if (m.cell === null) return null;
  return fxUrl('fx-runes') ? (
    <Suspense fallback={ring}>
      <MarkerRunes cell={m.cell} color={m.color} size={size} opacity={m.pos ? 0.85 : 0.25} />
    </Suspense>
  ) : (
    ring
  );
}
function MarkerRunes({ cell, color, size, opacity }: { cell: number; color: string; size: number; opacity: number }) {
  const sheet = useSheet('fx-runes', 16);
  const map = useMemo(() => {
    const t = shareTexture(sheet.texture);
    t.repeat.set(1 / sheet.cols, 1 / sheet.rows);
    t.offset.set((cell % sheet.cols) / sheet.cols, 1 - (Math.floor(cell / sheet.cols) + 1) / sheet.rows);
    return t;
  }, [sheet, cell]);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]} renderOrder={2}>
      <planeGeometry args={[size * 0.9, size * 0.9]} />
      <meshBasicMaterial map={map} color={color} transparent opacity={opacity} toneMapped={false} depthWrite={false} blending={THREE.AdditiveBlending} />
    </mesh>
  );
}
function CardMarkers({ view }: { view: GameView }) {
  const markers = cardMarkers(view, (school) => SCHOOL_FX[school]);
  if (!markers.length) return null;
  const { width, height } = view.board;
  return (
    <group>
      {markers.map((m) =>
        m.pos ? (
          <Spun key={m.key} inside={(sp) => inSector(sp, m.pos!)}>
            <group position={[m.pos.x + 0.5, 0, m.pos.y + 0.5]}>
              <CardMarker3D m={m} size={1} />
            </group>
          </Spun>
        ) : (
          <group key={m.key} position={[width / 2, 0.01, height / 2]}>
            {m.wash && (
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
                <planeGeometry args={[width, height]} />
                <meshBasicMaterial color={m.wash} transparent opacity={0.14} toneMapped={false} depthWrite={false} />
              </mesh>
            )}
            <CardMarker3D m={m} size={Math.min(width, height) * 0.6} />
          </group>
        ),
      )}
    </group>
  );
}

/** Hexes (Malefic Curses): the hex's marker inlaid on the square, rimmed in its caster's colour; a glowing ring while
 * it loads. */
function HexMarkers({ view }: { view: GameView }) {
  return (
    <group>
      {view.effects
        .filter((e) => e.data?.hex && e.target.kind === 'square')
        .map((e) => {
          const p = (e.target as { pos: { x: number; y: number } }).pos;
          const tint = colorHex(view.players.find((pl) => pl.id === e.casterId)?.color ?? '');
          const standIn = (
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
              <ringGeometry args={[0.28, 0.38, 6]} />
              <meshStandardMaterial color={tint} emissive={tint} emissiveIntensity={0.8} transparent opacity={0.8} />
            </mesh>
          );
          return (
            <Spun key={e.id} inside={(sp) => inSector(sp, p)}>
              <group position={[p.x + 0.5, 0, p.y + 0.5]}>
                <Model id={String(e.data.hex)} tint={tint} fallback={standIn} />
              </group>
            </Spun>
          );
        })}
    </group>
  );
}

// ---------------------------------------------------------------------------
// Spell effects and damage numbers, driven by new log events (wiz-war-7cc.9)

type Vec = [number, number, number];
export type Fx =
  | { id: number; kind: 'bolt'; from: Vec; to: Vec; color: string; size: number }
  | { id: number; kind: 'fireball'; from: Vec; to: Vec }
  | { id: number; kind: 'lightning'; from: Vec; to: Vec }
  | { id: number; kind: 'projectile'; effect: ProjectileEffect; from: Vec; to: Vec }
  | { id: number; kind: 'ring'; at: Vec; color: string; radius: number }
  | { id: number; kind: 'number'; at: Vec; text: string; color?: string }
  | { id: number; kind: 'pillar'; at: Vec; color: string }
  | { id: number; kind: 'erupt'; at: Vec; color: string }
  | { id: number; kind: 'breath'; from: Vec; to: Vec }
  | FeedbackFx
  | SpellFx;

function wizardAt(view: GameView, pid: string | undefined): Vec | null {
  if (!pid) return null;
  const live = livePos.get(pid);
  if (live) return [live.x, 0.45, live.z];
  const p = view.players.find((x) => x.id === pid);
  return p ? [p.pos.x + 0.5, 0.45, p.pos.y + 0.5] : null;
}

function targetAt(view: GameView, t: Target | undefined): Vec | null {
  if (!t) return null;
  if (t.kind === 'wizard') return wizardAt(view, t.playerId);
  if (t.kind === 'square') return [t.pos.x + 0.5, 0.3, t.pos.y + 0.5];
  if (t.kind === 'edge') {
    const c = edgeGeom(t.key).center;
    return [c[0], 0.3, c[2]];
  }
  if (t.kind === 'object') {
    const o = view.objects.find((x) => x.id === t.objectId);
    return o ? [o.pos.x + 0.5, 0.3, o.pos.y + 0.5] : null;
  }
  if (t.kind === 'creature') {
    const c = view.creatures?.find((x) => x.id === t.creatureId);
    return c ? [c.pos.x + 0.72, 0.3, c.pos.y + 0.72] : null;
  }
  return null;
}

/** Where a spell effect's anchor is on the 3D board, and which way an edge runs. */
function anchorAt(view: GameView, a: Anchor): { at: Vec; yaw?: number } | null {
  if ('player' in a) {
    const w = wizardAt(view, a.player);
    return w ? { at: w } : null;
  }
  if ('pos' in a) return { at: [a.pos.x + 0.5, 0.3, a.pos.y + 0.5] };
  if ('sector' in a) {
    const sec = view.board.sectors[a.sector];
    return sec ? { at: [sec.origin.x + SECTOR_SIZE / 2, 0.05, sec.origin.y + SECTOR_SIZE / 2] } : null;
  }
  if (a.target.kind === 'edge') {
    const g = edgeGeom(a.target.key);
    return { at: [g.center[0], 0.05, g.center[2]], yaw: g.horizontal ? 0 : Math.PI / 2 };
  }
  const at = targetAt(view, a.target);
  return at ? { at } : null;
}

/** Effects for one log event (exported for tests). */
export function fxFor(view: GameView, ev: GameEvent, nextId: () => number): Fx[] {
  // casting circles, counters, boosts, and each spell's own effect (wiz-war-txh.3-6)
  const spells: Fx[] = (spellCues(view, ev) ?? []).flatMap((cue) => {
    const a = anchorAt(view, cue.at);
    if (!a) return [];
    // a seam portal marker stands on the board's edge, and its band runs along it
    if (cue.dir) {
      const o = SEAM_OFFSET[cue.dir];
      a.at = [a.at[0] + o[0], 0.05, a.at[2] + o[1]];
      a.yaw = cue.dir === 'N' || cue.dir === 'S' ? 0 : Math.PI / 2;
    }
    const b = cue.to ? anchorAt(view, cue.to) : null;
    return [
      {
        id: nextId(),
        kind: 'spell' as const,
        effect: cue.effect,
        color: cue.color,
        at: a.at,
        ...(b ? { to: b.at } : {}),
        ...(a.yaw !== undefined ? { yaw: a.yaw } : {}),
        ...(cue.delay ? { delay: cue.delay } : {}),
        ...(cue.effect === 'rotate-sector' || cue.effect === 'sector-slide' ? { size: SECTOR_SIZE / 2 } : {}),
      },
    ];
  });
  const breath = breathOf(view, ev, (t) => {
    const at = targetAt(view, t);
    return at ? { x: at[0] - 0.5, y: at[2] - 0.5 } : null;
  });
  if (breath) return [{ id: nextId(), kind: 'breath', from: [breath.from.x + 0.72, 0.5, breath.from.y + 0.72], to: targetAt(view, ev.data?.target as Target) ?? [0, 0, 0] }];
  const feedback = feedbackFx(view, ev, { wizardAt: (pid) => wizardAt(view, pid), targetAt: (t) => targetAt(view, t), schoolColor: (school) => SCHOOL_FX[school] }, nextId);
  if (feedback) return [...feedback, ...spells];
  if ((ev.type !== 'cast' && ev.type !== 'counter') || !ev.data?.defId) return spells;
  const from = wizardAt(view, ev.playerId);
  const to = targetAt(view, ev.data.target);
  if (!from) return spells;
  // card ids carry their school (elemental-fireball), and some spells exist in several schools
  // a player-made card flies as the effect its author chose, or its base card's (specs/016-workshop-improvements)
  const defId = playsAs(ev.data.defId as string, (school) => SCHOOL_FX[school]) ?? (ev.data.defId as string);
  const is = (name: string) => defId === name || defId.endsWith(`-${name}`);
  const id = ['fireball', 'waterbolt', 'fire-darts', 'lightning-bolt', 'zot', 'mental-force', 'acid-bath', 'globe-of-pain'].find(is) ?? defId;
  const own = ((): Fx[] => {
    if (to && (is('wall-of-earth') || is('create-wall'))) return [{ id: nextId(), kind: 'erupt', at: [to[0], 0.05, to[2]], color: is('wall-of-earth') ? '#7a5a3a' : '#8d939a' }];
    if (to && (is('destroy-wall') || is('wallivore'))) return [{ id: nextId(), kind: 'erupt', at: [to[0], 0.2, to[2]], color: '#5d5f66' }];
    if (!to || ev.type !== 'cast') return [];
    if (id === 'fireball') return [fxUrl('fx-fire-burst') ? { id: nextId(), kind: 'fireball', from, to } : { id: nextId(), kind: 'bolt', from, to, color: '#ff6d00', size: 0.2 }];
    // the painted projectiles (wiz-war-txh.2); the old procedural ones play only without their assets
    if (PROJECTILES.some((e) => e === id && hasProjectileArt(e))) return [{ id: nextId(), kind: 'projectile', effect: id as ProjectileEffect, from, to }];
    if (id === 'waterbolt') return [{ id: nextId(), kind: 'bolt', from, to, color: '#29b6f6', size: 0.16 }];
    if (id === 'fire-darts') return [0, 1, 2].map((i) => ({ id: nextId(), kind: 'bolt' as const, from: [from[0], from[1] + i * 0.08, from[2]] as Vec, to, color: '#ffab40', size: 0.06 }));
    if (id === 'lightning-bolt') return [{ id: nextId(), kind: 'lightning', from, to }];
    return [];
  })();
  return [...own, ...spells];
}

/** Runs `fn(t)` with t going 0→1 over `secs`, then calls `done`. */
function useTimeline(secs: number, fn: (t: number) => void, done: () => void) {
  const start = useRef<number | null>(null);
  const finished = useRef(false);
  useFrame(({ clock }) => {
    if (finished.current) return;
    start.current ??= clock.elapsedTime;
    const t = reducedMotion ? 1 : Math.min(1, (clock.elapsedTime - start.current) / secs);
    fn(t);
    if (t >= 1 && (!reducedMotion || clock.elapsedTime - start.current > 1.2)) {
      finished.current = true;
      done();
    }
  });
}

export function Bolt({ fx, done }: { fx: Extract<Fx, { kind: 'bolt' }>; done: () => void }) {
  const ball = useRef<THREE.Mesh>(null);
  const burst = useRef<THREE.Mesh>(null);
  const a = useMemo(() => new THREE.Vector3(...fx.from), [fx]);
  const b = useMemo(() => new THREE.Vector3(...fx.to), [fx]);
  useTimeline(
    0.9,
    (t) => {
      const fly = Math.min(1, t / 0.55);
      if (ball.current) {
        ball.current.position.lerpVectors(a, b, fly);
        ball.current.position.y += Math.sin(fly * Math.PI) * 0.6;
        ball.current.visible = fly < 1;
      }
      if (burst.current) {
        const k = Math.max(0, (t - 0.55) / 0.45);
        burst.current.visible = k > 0;
        burst.current.scale.setScalar(0.2 + k * 3);
        (burst.current.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k);
      }
    },
    done,
  );
  return (
    <group>
      <mesh ref={ball}>
        <sphereGeometry args={[fx.size, 16, 12]} />
        <meshBasicMaterial color={fx.color} />
      </mesh>
      <mesh ref={burst} position={fx.to} visible={false}>
        <sphereGeometry args={[fx.size, 16, 12]} />
        <meshBasicMaterial color={fx.color} transparent depthWrite={false} />
      </mesh>
    </group>
  );
}

export function Lightning({ fx, done }: { fx: Extract<Fx, { kind: 'lightning' }>; done: () => void }) {
  const line = useMemo(() => {
    const a = new THREE.Vector3(...fx.from);
    const b = new THREE.Vector3(...fx.to);
    const pts = Array.from({ length: 12 }, (_, i) => {
      const p = a.clone().lerp(b, i / 11);
      if (i > 0 && i < 11) p.add(new THREE.Vector3((Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3));
      return p;
    });
    return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#b3e5fc', transparent: true }));
  }, [fx]);
  useTimeline(0.5, (t) => ((line.material as THREE.LineBasicMaterial).opacity = t < 0.6 ? (Math.floor(t * 20) % 2 ? 1 : 0.4) : 1 - (t - 0.6) / 0.4), done);
  return <primitive object={line} />;
}

export function Ring({ fx, done }: { fx: Extract<Fx, { kind: 'ring' }>; done: () => void }) {
  const ref = useRef<THREE.Mesh>(null);
  useTimeline(
    0.8,
    (t) => {
      if (!ref.current) return;
      ref.current.scale.setScalar(0.2 + t * fx.radius);
      ref.current.position.y = 0.05 + t * 0.4;
      (ref.current.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - t);
    },
    done,
  );
  return (
    <mesh ref={ref} position={fx.at} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.8, 1, 40]} />
      <meshBasicMaterial color={fx.color} transparent depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

export function Pillar({ fx, done }: { fx: Extract<Fx, { kind: 'pillar' }>; done: () => void }) {
  const ref = useRef<THREE.Mesh>(null);
  useTimeline(
    1.2,
    (t) => {
      if (!ref.current) return;
      ref.current.scale.set(1, 0.2 + t * 3, 1);
      (ref.current.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - t);
    },
    done,
  );
  return (
    <mesh ref={ref} position={[fx.at[0], 0.6, fx.at[2]]}>
      <cylinderGeometry args={[0.35, 0.35, 1, 24, 1, true]} />
      <meshBasicMaterial color={fx.color} transparent depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

export function DamageNumber({ fx, done }: { fx: Extract<Fx, { kind: 'number' }>; done: () => void }) {
  const ref = useRef<THREE.Group>(null);
  const [opacity, setOpacity] = useState(1);
  useTimeline(
    1.3,
    (t) => {
      if (ref.current) ref.current.position.y = fx.at[1] + t * 0.6;
      setOpacity(reducedMotion ? 1 : 1 - Math.max(0, t - 0.6) / 0.4);
    },
    done,
  );
  return (
    <group ref={ref} position={fx.at}>
      <Label text={fx.text} position={[0, 0, 0]} height={0.32} color={fx.color ?? '#ff5252'} background={false} opacity={opacity} />
    </group>
  );
}

/** Plays one spell effect; calls `done` when it has finished. */
export function FxView({ fx: f, done }: { fx: Fx; done: () => void }) {
  if (f.kind === 'fireball')
    return (
      <Suspense fallback={null}>
        <Fireball from={f.from} to={f.to} done={done} />
      </Suspense>
    );
  if (f.kind === 'projectile')
    return (
      <Suspense fallback={null}>
        <Projectile effect={f.effect} from={f.from} to={f.to} done={done} />
      </Suspense>
    );
  if (f.kind === 'breath') return <DrakeBreath from={f.from} to={f.to} done={done} />;
  if (f.kind === 'bolt') return <Bolt fx={f} done={done} />;
  if (f.kind === 'lightning') return <Lightning fx={f} done={done} />;
  if (f.kind === 'ring') return <Ring fx={f} done={done} />;
  if (f.kind === 'erupt') return <Erupt at={f.at} color={f.color} done={done} />;
  if (f.kind === 'pillar') return <Pillar fx={f} done={done} />;
  if (f.kind === 'burst') return <FeedbackView fx={f} done={done} />;
  if (f.kind === 'spell') return <SpellView fx={f} done={done} />;
  return <DamageNumber fx={f} done={done} />;
}

function Effects({ view }: { view: GameView }) {
  const [fxs, setFxs] = useState<Fx[]>([]);
  // start after the events already in the log, so joining or reloading doesn't replay old effects
  const lastSeq = useRef(view.log.length ? view.log[view.log.length - 1].seq : -1);
  const counter = useRef(0);
  useEffect(() => {
    const fresh = view.log.filter((e) => e.seq > lastSeq.current);
    if (!fresh.length) return;
    lastSeq.current = fresh[fresh.length - 1].seq;
    const add = fresh.flatMap((e) => fxFor(view, e, () => ++counter.current));
    if (add.length) setFxs((cur) => [...cur, ...add].slice(-24));
  }, [view]);
  // instant replay (Camera3D) re-plays a key moment's effects
  useEffect(() => onReplayFx((v, evs) => setFxs((cur) => [...cur, ...evs.flatMap((e) => fxFor(v, e, () => ++counter.current))].slice(-24))), []);
  const remove = (id: number) => () => setFxs((cur) => cur.filter((f) => f.id !== id));
  return (
    <group>
      {fxs.map((f) => (
        <FxView key={f.id} fx={f} done={remove(f.id)} />
      ))}
    </group>
  );
}

// ---------------------------------------------------------------------------
// Play area: items and maintained spells laid on the table by each player's home (wiz-war-7cc.8)

// table cards are 1.5x their first size, closer to real cards next to ~2-inch squares (Owyn, 2026-11-29)
const CARD_W = 0.93;
const CARD_H = 1.3;

export function cardImageUrl(defId: string): string | null {
  const def = CARD_DEFS[defId];
  return def ? artUrl(artFor('card', def.id)?.image ?? def.images[0], artFor('card', def.id)) : null;
}

/** A card's face for the table: the drawn card (in the player's language, painted icons and illustration) when
 * drawn cards are on, else its scan. */
function useCardFace(defId: string): { url: string | null; drawn: boolean } {
  const drawn = drawnCards();
  const [url, setUrl] = useState<string | null>(drawn ? null : cardImageUrl(defId));
  useEffect(() => {
    if (!drawn) return;
    let live = true;
    void cardFaceUrl(defId, 512).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [defId, drawn]);
  return { url, drawn };
}

function TableCard({ defId, label, tokens, position, rotation }: { defId: string; label: string; tokens: number | null | undefined; position: [number, number, number]; rotation: number }) {
  const face = useCardFace(defId);
  const tex = useTexture(face.url ?? '');
  // drawn cards are 670 x 1052; the scans are a little squarer
  const h = face.drawn ? (CARD_W * 1052) / 670 : CARD_H;
  const { handlers, tip, hover } = useHover(label, false);
  return (
    <group position={position} rotation={[0, rotation, 0]} {...handlers}>
      {/* lies on the table; lifts and grows on hover */}
      {/* a zoomed card is drawn over everything so walls and the board can't hide it */}
      <mesh rotation={[-Math.PI / 2 + (hover ? 0.5 : 0.12), 0, 0]} position={[0, hover ? 0.35 : 0.02, 0]} scale={hover ? 1.8 : 1} castShadow renderOrder={hover ? 10 : 0}>
        <planeGeometry args={[CARD_W, h]} />
        {/* keyed on the texture: a material compiled before the card face arrived wouldn't show it until recompiled */}
        <meshStandardMaterial key={tex ? tex.uuid : 'none'} map={tex} color={tex ? '#ffffff' : '#e8d8b0'} side={THREE.DoubleSide} roughness={0.7} depthTest={!hover} transparent={hover} />
      </mesh>
      {tokens !== undefined && <Label text={tokens === null ? '∞' : String(tokens)} position={[CARD_W / 2, 0.15, -h / 2]} height={0.16} />}
      {tip}
    </group>
  );
}

/** Where a player's play area sits: just outside the board edge nearest their home, cards running along it. */
export function playAreaSlots(board: { width: number; height: number }, home: { x: number; y: number }, count: number) {
  const c = { x: home.x + 0.5, z: home.y + 0.5 };
  const dists = { N: c.z, S: board.height - c.z, W: c.x, E: board.width - c.x };
  const side = (Object.keys(dists) as (keyof typeof dists)[]).reduce((a, b) => (dists[b] < dists[a] ? b : a));
  const gap = CARD_W + 0.08;
  return Array.from({ length: count }, (_, i) => {
    const along = (i - (count - 1) / 2) * gap;
    // a card's length out from the board edge, clear of the rim
    const out = 1.05;
    if (side === 'N') return { pos: [c.x + along, 0, -out] as [number, number, number], rot: Math.PI };
    if (side === 'S') return { pos: [c.x + along, 0, board.height + out] as [number, number, number], rot: 0 };
    if (side === 'W') return { pos: [-out, 0, c.z + along] as [number, number, number], rot: -Math.PI / 2 };
    return { pos: [board.width + out, 0, c.z + along] as [number, number, number], rot: Math.PI / 2 };
  });
}

/** Table positions of a player's life dial and cards in play (as PlayArea lays them out). */
function playAreaSlotsFor(view: GameView, pid: string): [number, number, number][] {
  const home = view.board.homes[pid];
  const p = view.players.find((x) => x.id === pid);
  if (!home || !p) return [];
  const n = p.items.filter((c) => view.cards[c]?.defId && cardImageUrl(view.cards[c].defId)).length + view.effects.filter((e) => e.casterId === pid && cardImageUrl(e.defId)).length;
  return playAreaSlots(view.board, home, n + 1).map((s) => s.pos);
}

function PlayArea({ view }: { view: GameView }) {
  return (
    <group>
      {view.players.map((p) => {
        const home = view.board.homes[p.id];
        if (!home) return null;
        const cards = [
          ...p.items.map((c) => ({ key: c, defId: view.cards[c]?.defId, tokens: undefined as number | null | undefined, what: 'board.tableItem' })),
          ...view.effects.filter((e) => e.casterId === p.id).map((e) => ({ key: e.id, defId: e.defId, tokens: e.tokens, what: 'board.tableSpell' })),
        ].filter((c) => c.defId && cardImageUrl(c.defId));
        // the life dial comes first, then the cards
        const slots = playAreaSlots(view.board, home, cards.length + 1);
        const dial = <LifeDial key={`life-${p.id}`} life={p.life} color={colorHex(p.color)} name={p.name} position={slots[0].pos} rotation={slots[0].rot} />;
        return [
          dial,
          ...cards.map((c, i) => (
            <Suspense key={c.key} fallback={null}>
              <TableCard defId={c.defId!} label={t(c.what, { name: p.name, card: cardName(c.defId!) })} tokens={c.tokens} position={slots[i + 1].pos} rotation={slots[i + 1].rot} />
            </Suspense>
          )),
        ];
      })}
    </group>
  );
}

// Camera: see Camera3D.tsx (wiz-war-7cc.5, wiz-war-8ew.44)
export { smoothDamp, type CameraPreset } from './Camera3D';

/**
 * Shadows are redrawn only on frames where something that casts one moved, appeared or disappeared (wiz-war-8ew.42):
 * on a still board the shadow pass (about as many draw calls again as the scene) is skipped, with identical pixels.
 * Each frame compares a cheap signature of the visible shadow casters' world transforms with the last one.
 */
/** How often ShadowCache looks for moved shadow casters (ms). */
const SHADOW_CHECK_MS = 45;

function ShadowCache({ on }: { on: boolean }) {
  const { gl, scene } = useThree();
  const last = useRef({ coarse: '', fine: '', at: 0, checked: 0, frames: 0 });
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = on;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl, on]);
  useFrame(() => {
    if (!gl.shadowMap.enabled || !on) return;
    // timed as well as counted (the board draws at a lower rate when idle, FramePacer; a slow device must not
    // redraw shadows every frame), and the scene walk itself only every SHADOW_CHECK_MS: hashing every caster
    // each frame cost the main thread on every high-tier frame
    const now = performance.now();
    const s = last.current;
    s.frames++;
    if (now - s.checked < SHADOW_CHECK_MS) return;
    s.checked = now;
    scene.updateMatrixWorld();
    // two signatures of the visible shadow casters (and shadow lights): coarse (~1/10 square, ~6 degrees) catches real
    // movement, fine (~1/50 square) catches idle breathing and a treasure's gentle bob
    let coarse = 0;
    let fine = 0;
    let n = 0;
    const add = (h: number, v: number, k: number, step: number) => (h * 31 + Math.round(v * step) * k) % 1e9;
    scene.traverseVisible((o) => {
      if (!o.castShadow || !((o as THREE.Mesh).isMesh || (o as THREE.Light).isLight)) return;
      const e = o.matrixWorld.elements;
      for (const [i, k] of [
        [0, 997],
        [1, 13],
        [5, 991],
        [8, 17],
        [10, 983],
        [12, 7919],
        [13, 7907],
        [14, 7901],
      ]) {
        coarse = add(coarse, e[i], k, 10);
        fine = add(fine, e[i], k, 50);
      }
      n++;
    });
    const c = `${n}:${coarse}`;
    const f = `${n}:${fine}`;
    // shadows follow movement at up to ~20 updates a second (a 50 ms lag on a sway or a tumble isn't visible), and
    // small idle motion (breathing, a bob) at ~10; a still board skips the shadow pass entirely
    if ((c !== s.coarse && s.frames >= 3 && now - s.at >= 45) || (f !== s.fine && s.frames >= 6 && now - s.at >= 95)) {
      s.coarse = c;
      s.fine = f;
      s.at = now;
      s.frames = 0;
      gl.shadowMap.needsUpdate = true;
      // counted for e2e/perf3d.mjs, which budgets the plain frame's draw calls apart from a shadow frame's
      (gl as unknown as { shadowUpdates?: number }).shadowUpdates = ((gl as unknown as { shadowUpdates?: number }).shadowUpdates ?? 0) + 1;
    }
  });
  return null;
}

// ---------------------------------------------------------------------------
// Fallback to the 2D board (wiz-war-7cc.10)

/**
 * three.js throws a bare TypeError ("Cannot read properties of null (reading 'precision')", Safari's "null is not an
 * object (evaluating 'e.getShaderPrecisionFormat...')") when it is handed a WebGL context that is already lost, as when
 * the GPU drops it while the board is being switched to 3D. Say what happened rather than the engine's message.
 */
export function webglFailureReason(message: string): string {
  return /precision|getShaderPrecisionFormat|context (lost|creation)|CONTEXT_LOST/i.test(message) ? 'graphics context lost' : message || 'WebGL error';
}

class WebGLBoundary extends Component<{ onError: (why: string) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, _info: ErrorInfo) {
    this.props.onError(webglFailureReason(error.message));
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** 3D board; falls back to the 2D board if WebGL can't start or the GPU context is lost. */
export default function Board3D(props: Props) {
  const [failure, setFailure] = useState<string | null>(null);
  const [lost, setLost] = useState(false);
  // load the match's models most-needed first (wiz-war-8ew.38): the board's pieces now, then likely arrivals and
  // the rest when idle, so pieces (and forms, items, effects that turn up mid-game) show their model rather than
  // a stand-in. A short 'setting up the table' cover hides the first pieces arriving one by one.
  const settingUp = useSettingUp(props.view, props.me);
  useEffect(() => {
    preloadFx();
  }, []);
  const fallback = (why: string) => (
    <div className="board3d-fallback">
      <div className="notice small" role="status">
        {t('board.3dFailed', { why })}
      </div>
      <Board {...props} />
    </div>
  );
  if (failure) return fallback(failure);
  // After a lost GPU context the scene stays mounted but hidden: tearing the canvas down mid-frame
  // made its DOM overlays fail to unmount.
  return (
    <>
      {lost && fallback('graphics context lost')}
      <div style={lost ? { display: 'none' } : { display: 'contents' }}>
        <WebGLBoundary onError={(why) => (webglFailed(why), setFailure(why))}>
          <Board3DScene {...props} settingUp={settingUp} onContextLost={(c) => (webglContextLost(c), setLost(true))} onContextRestored={() => (webglContextRestored(), setLost(false))} />
        </WebGLBoundary>
      </div>
    </>
  );
}

const TIPS = 5;
/** How long the window must stop changing size before the canvas is resized (ms). */
const RESIZE_DEBOUNCE_MS = 150;

/** The painted veil over the board while it sets up (wiz-war-5d9): the pieces arriving, then the table being prepared
 * (shaders and textures), with a tip. Progress: the pieces are the first 60%, the preparing the rest. */
function SetupVeil({ settingUp, prep }: { settingUp: { done: number; total: number } | null; prep: number }) {
  const [tip] = useState(() => 1 + Math.floor(Math.random() * TIPS));
  const value = settingUp ? 0.6 * (settingUp.total ? settingUp.done / settingUp.total : 0) : 0.6 + 0.4 * prep;
  const label = settingUp ? t('board.settingUp', { done: settingUp.done, total: settingUp.total }) : t('board.preparing');
  return (
    <div className="board3d-setup">
      <Panel clasp className="board3d-veil">
        <p className="board3d-veil-title" role="status">
          {label}
        </p>
        <progress className="board3d-veil-bar" max={100} value={Math.round(value * 100)} aria-label={t('board.loading')} />
        <p className="board3d-veil-tip">
          <strong>{t('board.tipLabel')}</strong> {t(`board.tip.${tip}`)}
        </p>
      </Panel>
    </div>
  );
}

/** Longest the board stays covered while its models load; slow connections see stand-ins after this. */
const SETUP_TIMEOUT_MS = 5000;

/** Parse the match's models in priority order; null once the essentials are in (or the wait timed out), else
 * how many of them have arrived. */
const PARTICLE_SCALE = { low: 0.5, normal: 1, high: 1.5 } as const;

function useSettingUp(view: GameView, me: string | null): { done: number; total: number } | null {
  const [plan] = useState(() => modelPlan(view, me));
  const [ready, setReady] = useState(() => plan.essential.every((id) => loadedModels.has(modelUrl(id)!)));
  const [count, setCount] = useState(essentialProgress);
  useEffect(() => {
    preloadModels(plan.essential);
    let live = true;
    const done = () => live && setReady(true);
    const timer = setTimeout(done, SETUP_TIMEOUT_MS);
    const off = onEssentialProgress(() => live && setCount(essentialProgress()));
    essentialsReady(view, me).then(() => {
      // hand the files (now in the HTTP cache) to the 3D loader: essentials first, the rest when idle
      preloadModels(plan.essential);
      done();
      const later = () => preloadModels(modelPlan(view, me).later);
      if (window.requestIdleCallback) window.requestIdleCallback(later, { timeout: 2000 });
      else setTimeout(later, 300);
    });
    return () => {
      live = false;
      clearTimeout(timer);
      off();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return ready ? null : count;
}

function Board3DScene(props: Props & { onContextLost: (c: LostContext) => void; onContextRestored: () => void; settingUp?: { done: number; total: number } | null }) {
  const { view, highlights, me } = props;
  // ?debug3d: remember the last thing clicked, so a click test can say what a stuck click hit
  // a sector turning (Rotate Sector): its pieces swing to where the state already has them, and clicks wait for it
  const seen = useRef(view.log.length ? view.log[view.log.length - 1].seq : -1);
  noteSpins(view, seen);
  const spin = useSpin();
  const onTarget = (t: BoardTarget, ground?: Pos) => {
    if (spinning()) return;
    if (debug3d) (window as unknown as { __wizwar3dLastTarget: unknown }).__wizwar3dLastTarget = { t, ground };
    props.onTarget(t, ground);
  };
  const cx = view.board.width / 2;
  const cz = view.board.height / 2;
  const passes = useDoorPasses(view);
  const edges = Object.values(view.board.edges).filter((e) => e.kind !== 'open' || e.overlay || e.destroyed || highlights.has(`ed:${e.key}`));
  // key, cracks and max cracks per printed wall, so damage changes rebuild the list
  const wallKeys = edges
    .filter((e) => e.kind === 'wall' && !e.createdBy)
    .map((e) => `${e.key}#${e.cracks}#${e.maxCracks ?? ''}`)
    .sort()
    .join('|');
  const allWalls = useMemo<WallSpot[]>(
    () =>
      (wallKeys ? wallKeys.split('|') : []).map((s) => {
        const [key, cracks, max] = s.split('#');
        return { key, ...edgeGeom(key), cracks: Number(cracks), maxCracks: max ? Number(max) : null };
      }),
    [wallKeys],
  );
  // while a sector turns, its inner walls are instanced on their own, in a group that turns with it
  const turning = spin && !spin.fade ? spin : null;
  const printedWalls = useMemo(() => (turning ? allWalls.filter((w) => !edgeInSector(turning, w.key)) : allWalls), [allWalls, turning]);
  const spunWalls = useMemo(() => (turning ? allWalls.filter((w) => edgeInSector(turning, w.key)) : []), [allWalls, turning]);
  const cam = useCamera({
    view,
    me,
    livePos: (pid) => livePos.get(pid),
    slots: (pid) => playAreaSlotsFor(view, pid),
    highlights,
    onTargetSelf: () => me && onTarget({ kind: 'wizard', playerId: me }),
  });
  // ?debug3d: what a click can do right now (e2e/camera.mjs clicks only legal squares and targets)
  if (debug3d)
    (window as unknown as { __wizwar3dBoard: unknown }).__wizwar3dBoard = {
      moveSquares: [...props.moveSquares],
      highlights: [...highlights],
      cues: props.cues?.cues.map((c) => ({ key: c.key, dir: c.dir, end: c.path[c.path.length - 1] })) ?? [],
      // Bestial Forces: the creatures and which one acts (e2e/creatures.mjs in 3D)
      creatures: view.creatures?.map((c) => ({ id: c.id, kind: c.kind, pos: c.pos })) ?? [],
      acting: view.turn.activation?.creatureId ?? null,
    };
  const posOf = (pid: string) => {
    const v = wizardAt(view, pid);
    return v ? new THREE.Vector3(v[0], 0, v[2]) : null;
  };
  // adaptive quality: drop resolution and shadows when the frame rate sags
  // phones and low-core devices start in low quality (no shadows, 1x pixels) rather than waiting to sag
  // ?quality=high|low pins the quality (perf tests, screenshots); otherwise weak devices start low and others drop
  // to low when the frame rate sags
  // (the Graphics quality setting, or ?quality= for this page; settings.ts)
  const [quality] = useSetting('graphics.quality');
  const pinned = quality === 'auto' ? null : quality;
  const [low, setLow] = useState(() => (pinned ? pinned === 'low' : matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 8) <= 4));
  // a mid-match sag first only lowers the resolution and effects: changing shadows, the Look or the focus recompiles
  // every shader on the board, a 2 to 3 s hang that made the sag worse (wiz-war-5d9). Still sagging after that (or
  // the monitor giving up), a weak device takes the one recompile and goes fully low.
  const [sagged, setSagged] = useState(false);
  // with Hybrid on, a first sustained sag only drops it to its cheap tuning (half resolution, the pre-crisp cost;
  // uniforms only), before any of the steps below (wiz-war-sie0)
  const [paintCheap, setPaintCheap] = useState(paintTuning.cheap);
  const sag = (reason: 'decline' | 'fallback') => {
    if (low) return;
    if (reason === 'decline' && !sagged && !paintTuning.cheap && !paintTuning.soft && paintNow.current === 'hybrid') {
      paintTuning.cheap = true;
      setPaintCheap(true);
      return qualityDowngraded('paint');
    }
    if (!sagged) qualityDowngraded(reason);
    if (sagged || reason === 'fallback') setLow(true);
    else setSagged(true);
  };
  useEffect(() => {
    if (pinned) setLow(pinned === 'low');
  }, [pinned]);
  // the Graphics settings for effects, shadows, frame rate and resolution (settings.ts)
  const [effects] = useSetting('graphics.effects');
  const [particleSetting] = useSetting('graphics.particles');
  const [shakeOn] = useSetting('graphics.cameraShake');
  const [shadowsOn] = useSetting('graphics.shadows');
  const [fpsCap] = useSetting('graphics.fpsCap');
  const [resolution] = useSetting('graphics.resolution');
  fxQuality.low = low || sagged || effects === 'minimal';
  fxQuality.sheets = effects === 'full';
  fxQuality.particles = PARTICLE_SCALE[particleSetting];
  fxQuality.shake = shakeOn;
  textureCap.max = low || phoneClass ? 1024 : 4096;
  const tierNow = useRef<'low' | 'high'>('high');
  tierNow.current = low || sagged ? 'low' : 'high';
  // the shadow pipeline is compiled whenever quality allows it; the Shadows setting only fades the light's shadow and
  // stops redrawing the map (a uniform, no shader recompile: toggling it used to hitch, wiz-war-ce5)
  const shadows = !low;
  const dpr: number | [number, number] =
    resolution === 'auto'
      ? low || sagged
        ? 1
        : [1, 1.5]
      : Math.min(Number(resolution), phoneClass ? PHONE_MAX_DPR : Infinity, typeof devicePixelRatio === 'number' ? Math.max(1, devicePixelRatio) : 1);
  const [focusSetting] = useSetting('graphics.focus');
  const [focus, setFocus] = useState(() => initialFocus(low));
  // a changed Focus setting applies now (vignette-layer only on a canvas made with alpha: see the settings menu)
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    const f = initialFocus(low);
    setFocus(f === 'vignette-layer' && !(focusAlpha && !low) ? 'vignette' : f);
  }, [focusSetting]); // eslint-disable-line react-hooks/exhaustive-deps
  const alpha = focusAlpha && !low;
  // the Look setting (Hybrid by default; low quality draws Off). Once loaded the pass stays mounted, drawing Off when
  // asked, so switching back never reloads or recompiles it
  const [look] = useSetting('graphics.paint');
  const paint = paintFor(look, low);
  paintLive.on = paint !== 'off';
  const paintNow = useRef(paint);
  paintNow.current = paint;
  const paintMounted = useRef(false);
  // the frame-rate watch starts once the board has settled: loading (model decode, texture uploads, the shader
  // warm-up) used to read as a sagging frame rate and drop the whole match to low quality a few seconds in, which
  // turned the Look off and the canvas opaque (wiz-war-8ew.48)
  const [watchFps, setWatchFps] = useState(false);
  const [warmed, setWarmed] = useState(false);
  useEffect(() => {
    if (props.settingUp || watchFps) return;
    // a few seconds after the warm-up finishes, or SETTLE_MAX_MS after setup whatever happens
    const id = setTimeout(() => setWatchFps(true), warmed ? SETTLE_MS : SETTLE_MAX_MS);
    return () => clearTimeout(id);
  }, [props.settingUp, watchFps, warmed]);
  // the artifact piles and the table dressing (many small models and textures) come in once the board is playable
  const [dressed, setDressed] = useState(false);
  useEffect(() => {
    if (props.settingUp || dressed) return;
    const go = () => setDressed(true);
    const id = typeof requestIdleCallback === 'function' ? requestIdleCallback(go, { timeout: 1500 }) : setTimeout(go, 300);
    return () => (typeof cancelIdleCallback === 'function' ? cancelIdleCallback(id as number) : clearTimeout(id));
  }, [props.settingUp, dressed]);
  paintMounted.current ||= paint !== 'off';
  const ready = !props.settingUp;
  // the board stays veiled, and the canvas draws nothing, until its shaders and textures are on the GPU (wiz-war-av3)
  const [prepared, setPrepared] = useState(false);
  const [prep, setPrep] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const warmModels = useMemo(
    () =>
      ready
        ? modelPlan(view, me)
            .later.map((id) => modelUrl(id))
            .filter((u): u is string => !!u)
        : [],
    [ready],
  );
  // dropping to low quality mid-match falls back to the colour vignette
  useEffect(() => {
    if (low) setFocus((f) => (f === 'vignette-layer' ? 'vignette' : f));
  }, [low]);
  const veiled = !!props.settingUp || !prepared;
  const [pacedIdle, setPacedIdle] = useState(false);
  // resizing the window rebuilds the canvas and its buffers: those frames run long on any device, so the frame-rate
  // watch stops meanwhile (it restarts with fresh samples), else it dropped quality mid-resize (wiz-war-fzqp)
  const resizingNow = useResizing();
  // a game update (a move, a spell, an effect starting) draws at the full frame rate while it plays out
  // (the view object is rebuilt with the same content as the clock ticks: its sequence number says when it changed)
  useEffect(() => wake(UPDATE_MS, 'update'), [view.seq, spin, veiled, props.cues?.cues.length, props.moveSquares.size, highlights.size]);
  const { onReady } = props;
  useEffect(() => {
    if (!veiled) onReady?.();
  }, [veiled, onReady]);
  return (
    <div className={focus === 'vignette-layer' ? 'board3d focus-layer' : 'board3d'}>
      {veiled && <SetupVeil settingUp={props.settingUp ?? null} prep={prep} />}
      {cam.bar}
      <FocusToggle mode={focus} onChange={setFocus} />
      <div className="board3d-canvas" role="img" aria-label={t('board.label3d')}>
        <Canvas
          shadows={shadows}
          camera={{ position: cam.initial.pos, fov: 45 }}
          dpr={dpr}
          frameloop="never"
          // the drawing buffer (and the Look's and shadow targets) follow the size once a resize pauses, not on every
          // event of a window being dragged (wiz-war-fzqp)
          resize={{ debounce: { scroll: 50, resize: RESIZE_DEBOUNCE_MS } }}
          gl={alpha ? { alpha: true, premultipliedAlpha: true } : undefined}
          onCreated={({ gl, invalidate }) => {
            const made = performance.now();
            gl.domElement.addEventListener('webglcontextlost', (e) => {
              // preventDefault lets the browser restore the context (iOS does when memory frees up or the page returns)
              e.preventDefault();
              const m = gl.info.memory;
              props.onContextLost({
                tier: tierNow.current,
                dpr: gl.getPixelRatio(),
                buffer: `${gl.domElement.width}x${gl.domElement.height}`,
                textures: m.textures,
                geometries: m.geometries,
                uptime: Math.round((performance.now() - made) / 1000),
              });
            });
            // three re-creates its GL state on restore and re-uploads textures and targets as they're next drawn
            gl.domElement.addEventListener('webglcontextrestored', () => {
              invalidate();
              props.onContextRestored();
            });
          }}
        >
          {/* first, so its light class is registered before any other light in the canvas is made */}
          <LightBudget />
          <SpinDriver />
          {/* one-way: a sag never flips back */}
          <ProgramPin />
          <StartupPrep ready={ready && dressed} painted={paint !== 'off'} onReady={() => setPrepared(true)} onProgress={setPrep} />
          <FramePacer fps={fpsCap === 'unlimited' ? 0 : Number(fpsCap)} onIdle={setPacedIdle} />
          {/* a capped frame rate (or the quiet board's idle rate) would read as a sagging one */}
          {!pinned && watchFps && fpsCap === 'unlimited' && !pacedIdle && !resizingNow && <PerformanceMonitor onDecline={() => sag('decline')} onFallback={() => sag('fallback')} />}
          <FrameStats tier={low || sagged ? 'low' : 'high'} paint={paint === 'hybrid' && paintCheap ? 'hybrid-cheap' : paint} />
          <CameraShake />
          <FxFlash />
          <color attach="background" args={['#120d09']} />
          <fog attach="fog" args={['#120d09', 26, 48]} />
          <Lighting cx={cx} cz={cz} shadows={shadows} shadowsOn={shadowsOn} />
          <ShadowCache on={shadowsOn} />
          <ShaderWarmup ready={prepared} painted={paint !== 'off'} models={warmModels} onSettled={() => setWarmed(true)} />
          {paintMounted.current && (
            <Suspense fallback={null}>
              <PaintPass mode={paint} />
            </Suspense>
          )}
          <Suspense fallback={null}>
            {view.board.sectors.map((s, i) => (
              <Spun key={i} inside={(sp) => sp.sector === i}>
                <Sector sectorId={s.sectorId} origin={s.origin} rotation={s.rotation} />
              </Spun>
            ))}
          </Suspense>
          <Table width={view.board.width} height={view.board.height} />
          <Dice view={view} posOf={posOf} />
          {dressed && <TablePiles view={view} />}
          {dressed && <TableDressing view={view} />}
          <FocusLight view={view} mode={focus} />
          <Homes view={view} />
          <NearFade>
            <Columns view={view} spin={spin} />
            <PrintedWalls walls={printedWalls} board={view.board} />
            {spunWalls.length > 0 && (
              <Spun inside={() => true}>
                <PrintedWalls walls={spunWalls} board={view.board} />
              </Spun>
            )}
            {edges.map((e) => (
              <Spun key={e.key} inside={(s) => edgeInSector(s, e.key)}>
                <EdgePiece e={e} view={view} highlighted={highlights.has(`ed:${e.key}`)} onTarget={onTarget} passing={passes[e.key]} />
              </Spun>
            ))}
          </NearFade>
          <Portals view={view} />
          <Squares {...props} onTarget={onTarget} />
          <YawTracker />
          {props.cues && props.cues.cues.length > 0 && <Cues3D layer={props.cues} />}
          <ObjectPieces view={view} highlights={highlights} onTarget={onTarget} me={me} />
          <HexMarkers view={view} />
          <CardMarkers view={view} />
          <Mist3D view={view} tint={(id) => colorHex(view.players.find((pl) => pl.id === id)?.color ?? '')} />
          <Treasures view={view} highlights={highlights} onTarget={onTarget} />
          <Wizards view={view} highlights={highlights} me={me} onTarget={onTarget} />
          <Creatures view={view} highlights={highlights} onTarget={onTarget} />
          <PlayArea view={view} />
          <Effects view={view} />
          <SpinVeil />
          <Ambience view={view} />
          <Auras view={view} wizardAt={(pid) => wizardAt(view, pid)} />
          {cam.rig}
        </Canvas>
      </div>
    </div>
  );
}
