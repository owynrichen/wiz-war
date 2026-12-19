import { useId } from 'react';
import type { GameEvent, GameView, Pos, Target } from '@wizwar/engine';
import { DRACONIC_CORE, SCHOOL_FX } from './spellFxData';

// the 2D board's half of the Drake's breath: no three.js, so the 2D board never downloads it (wiz-war-vu2z)
export const BREATH_GOLD = SCHOOL_FX.Draconic;
export const BREATH_CORE = DRACONIC_CORE;
export const JAW_OPEN = 10 / 30;
export const JAW_SHUT = 20 / 30;

/** Who breathes where: a Drake's attack, or Flame Breath cast through the Drake. */
export function breathOf(view: GameView, ev: GameEvent, targetSquare: (t: Target) => Pos | null): { from: Pos; to: Pos } | null {
  const via = ev.type === 'cast' ? (ev.data?.via as string | undefined) : (ev.data?.creatureId as string | undefined);
  const flame = ev.type === 'cast' && /(^|-)flame-breath$/.test(String(ev.data?.defId ?? ''));
  if (!via || !(ev.type === 'creatureAttack' || flame)) return null;
  const c = view.creatures?.find((x) => x.id === via);
  const target = ev.data?.target as Target | undefined;
  const to = target && targetSquare(target);
  return c?.kind === 'drake' && to ? { from: c.pos, to } : null;
}

/** The 2D flame: layered tongues (gold, ember, red core, a hot heart) with a turbulence-ragged edge, flickering, widening from the token to the target (positions in pixels). */
export function BreathShape2D({ a, b }: { a: [number, number]; b: [number, number] }) {
  const id = useId().replace(/:/g, '');
  const ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  const len = Math.max(20, Math.hypot(b[0] - a[0], b[1] - a[1]) - 14);
  // a flame tongue curling up and back: widest two thirds along, ending in a ragged lick
  const tongue = (w: number, l = len) =>
    `M0,0 C${l * 0.3},${-w * 0.6} ${l * 0.7},${-w * 1.1} ${l},${-w * 0.2} C${l + 10},${-w * 0.1} ${l + 10},${w * 0.1} ${l},${w * 0.3} C${l * 0.7},${w * 1.1} ${l * 0.3},${w * 0.6} 0,0Z`;
  return (
    <g
      className="fx2d fx2d-breath"
      pointerEvents="none"
      aria-hidden="true"
      style={{
        color: BREATH_GOLD,
        ['--breath-core' as string]: BREATH_CORE,
        ['--breath-open' as string]: `${JAW_OPEN}s`,
        ['--breath-secs' as string]: `${JAW_SHUT + 0.1}s`,
        ['--breath-hit' as string]: `${JAW_OPEN + 0.12}s`,
      }}
    >
      <defs>
        <filter id={`flame-${id}`} x="-10%" y="-40%" width="130%" height="180%">
          <feTurbulence type="fractalNoise" baseFrequency="0.05 0.09" numOctaves="2" seed="3" result="n">
            <animate attributeName="baseFrequency" dur="0.5s" values="0.05 0.09;0.06 0.12;0.05 0.09" repeatCount="indefinite" />
          </feTurbulence>
          <feDisplacementMap in="SourceGraphic" in2="n" scale="14" />
        </filter>
      </defs>
      <g transform={`translate(${a[0]} ${a[1]}) rotate(${ang})`}>
        <g filter={`url(#flame-${id})`}>
          <path className="fx2d-breath-outer" d={tongue(len * 0.3)} />
          <path className="fx2d-breath-mid" d={tongue(len * 0.21, len * 0.85)} />
          <path className="fx2d-breath-core" d={tongue(len * 0.12, len * 0.62)} />
          <path className="fx2d-breath-hot" d={tongue(len * 0.06, len * 0.38)} />
        </g>
      </g>
      <circle className="fx2d-hit fx2d-breath-hit" cx={b[0]} cy={b[1]} r={20} />
    </g>
  );
}
