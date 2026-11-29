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
import { Model } from './Model3D';
import { dressingPlacement, PROP_SCALE } from './dressingLayout';
import { t } from './i18n';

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

export function TableDressing({ view }: { view: GameView }) {
  const homes = view.board.homes;
  const placed = useMemo(() => dressingPlacement(view.board, view.players.map((p) => ({ id: p.id, home: homes[p.id] ?? null }))), [view.board, view.players, homes]);
  return (
    <group>
      {placed.map((p) => {
        const owner = p.playerId ? view.players.find((x) => x.id === p.playerId) : undefined;
        const label = owner ? t('board.prop.marker', { name: owner.name }) : t(`board.prop.${p.id.slice('prop-'.length)}`);
        return <Placed key={`${p.id}:${p.playerId ?? ''}`} id={p.id} label={label} tint={owner ? colorHex(owner.color) : undefined} pos={p.pos} rot={p.rot} />;
      })}
    </group>
  );
}
