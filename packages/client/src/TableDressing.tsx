// Table dressing for the 3D board (wiz-war-8ew.40): a lit candle, coins, a spellbook, a teacup and other clutter
// round the board edge, and a marker in each player's colour. Models from tools/blender/table_props.py; placement
// in dressingLayout.ts keeps them clear of the board, play areas, life dials and the card piles.
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { GameView } from '@wizwar/engine';
import { colorHex } from './Board';
import { fxQuality } from './Fx3D';
import { Label } from './Label3D';
import { Model, ModelInstances, type Instance } from './Model3D';
import { ARTIFACT_MODEL } from './artifactKit';
import { artifactPlacement, dressingPlacement, parsePileTuning, propsBudget, PROP_SCALE } from './dressingLayout';
import { useSetting } from './settings';
import { t } from './i18n';

// phones and tablets get the thinner table even before the frame rate sags
const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The candle's wick, in model space (the flame's base). */
const WICK: [number, number, number] = [0, 0.43, 0];

/** The candle's warm light, flickering gently with the flame (steady under reduced motion). Not on low quality. */
function CandleLight({ scale }: { scale: number }) {
  const ref = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    const l = ref.current;
    if (!l || reducedMotion) return;
    const s = clock.elapsedTime;
    l.intensity = 1.6 * scale * (0.85 + 0.1 * Math.sin(s * 9.3) + 0.05 * Math.sin(s * 23.1));
  });
  if (fxQuality.low) return null;
  return <pointLight ref={ref} color="#ffb357" intensity={1.6 * scale} distance={3 * scale} decay={1.6} position={[0, WICK[1] * scale, 0]} />;
}

/** One table prop (a manifest model id), as on the table and in the Library, drawn at `scale`. */
export function TableProp({ id, tint, scale = 1 }: { id: string; tint?: string; scale?: number }) {
  return (
    <>
      <group scale={scale}>
        <Model id={id} tint={tint} fallback={null} />
      </group>
      {id === 'prop-candle' && <CandleLight scale={scale} />}
    </>
  );
}

function Placed({ id, label, tint, pos, rot }: { id: string; label: string; tint?: string; pos: [number, number, number]; rot: number }) {
  const [hover, setHover] = useState(false);
  const over = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    setHover(true);
  };
  return (
    <group position={pos} rotation={[0, rot, 0]} onPointerOver={over} onPointerOut={() => setHover(false)}>
      <TableProp id={id} tint={tint} scale={PROP_SCALE[id] ?? 1} />
      {hover && <Label text={label} position={[0, 1.1 + (id === 'prop-candle' ? 3 : id === 'prop-scroll' ? 2.5 : 1), 0]} />}
    </group>
  );
}

/**
 * The piles of magical artifacts round the table edge (wiz-war-8ew.43): one instanced mesh per artifact kind, all
 * sharing the kit's atlas, so the whole perimeter costs a draw call or two per kind; static, so the shadow cache
 * draws their shadows once. Fewer pieces, and fewer kinds, on low quality and on phones.
 */
/** ?piles=ring:1.5,spacing:3,budget:90 tunes the piles (prototype, wiz-war-8ew.50); low quality still caps the count. */
const tuning = parsePileTuning(typeof location !== 'undefined' ? new URLSearchParams(location.search).get('piles') : null);

function ArtifactPiles({ view, players }: { view: GameView; players: { id: string; home: { x: number; y: number } | null }[] }) {
  const [density] = useSetting('graphics.tableProps');
  const budget = tuning.budget ?? propsBudget(density);
  const low = fxQuality.low || coarse;
  // laid out once per match: the players' homes don't move
  const key = `${view.config.seed}|${view.board.width}x${view.board.height}|${players.map((p) => `${p.id}@${p.home?.x},${p.home?.y}`).join()}`;
  const groups = useMemo(() => {
    if (budget === 0) return [];
    const tune = { ...tuning, budget };
    const placed = artifactPlacement(view.board, players, view.config.seed, low ? { ...tune, budget: Math.min(24, budget ?? 24), kinds: 9 } : tune);
    const by = new Map<string, Instance[]>();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (const a of placed) {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(...a.pos), q.setFromAxisAngle(up, a.rot), new THREE.Vector3(a.scale, a.scale, a.scale));
      by.set(a.id, [...(by.get(a.id) ?? []), { matrix: m, front: '', back: '' }]);
    }
    return [...by];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, low, budget]);
  return (
    <group>
      {groups.map(([node, items]) => (
        <ModelInstances key={node} id={ARTIFACT_MODEL} node={node} items={items} fallback={null} />
      ))}
    </group>
  );
}

export function TableDressing({ view }: { view: GameView }) {
  const homes = view.board.homes;
  const players = useMemo(() => view.players.map((p) => ({ id: p.id, home: homes[p.id] ?? null })), [view.players, homes]);
  const placed = useMemo(() => dressingPlacement(view.board, players), [view.board, players]);
  return (
    <group>
      <ArtifactPiles view={view} players={players} />
      {placed.map((p) => {
        const owner = p.playerId ? view.players.find((x) => x.id === p.playerId) : undefined;
        const label = owner ? t('board.prop.marker', { name: owner.name }) : t(`board.prop.${p.id.slice('prop-'.length)}`);
        return <Placed key={`${p.id}:${p.playerId ?? ''}`} id={p.id} label={label} tint={owner ? colorHex(owner.color) : undefined} pos={p.pos} rot={p.rot} />;
      })}
    </group>
  );
}
