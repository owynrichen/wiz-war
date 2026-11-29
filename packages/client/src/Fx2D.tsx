// Simplified 2D versions of the projectile effects (specs/003-special-effects FR-007, wiz-war-txh.2): the
// projectile's path drawn as a short animated streak (jagged for lightning, an arc for lobs, three for Fire
// Darts, a gushing jet for Waterbolt and Acid Bath) and a flash at the target, in the effect's colour. With reduced motion only the flash shows, fading
// (styles.css).
import { useEffect, useRef, useState } from 'react';
import type { GameView, Pos, Target } from '@wizwar/engine';

type Shape = 'streak' | 'jagged' | 'arc' | 'darts' | 'rings' | 'stream';
const FX2D: Record<string, { color: string; shape: Shape }> = {
  fireball: { color: '#ff6d00', shape: 'arc' },
  waterbolt: { color: '#29b6f6', shape: 'stream' },
  'fire-darts': { color: '#ffab40', shape: 'darts' },
  'lightning-bolt': { color: '#b3e5fc', shape: 'jagged' },
  zot: { color: '#ffe27a', shape: 'jagged' },
  'mental-force': { color: '#c77dff', shape: 'rings' },
  'acid-bath': { color: '#9cff5a', shape: 'stream' },
};

interface Shot {
  id: number;
  color: string;
  shape: Shape;
  a: [number, number];
  b: [number, number];
}

/** The 2D effect for a cast, if it has one: [effect id, caster square, target square]. */
export function fx2dFor(view: GameView, ev: GameView['log'][number], targetSquare: (t: Target) => Pos | null): [string, Pos, Pos] | null {
  if (ev.type !== 'cast' || !ev.data?.defId || !ev.data.target) return null;
  const defId = ev.data.defId as string;
  const id = Object.keys(FX2D).find((n) => defId === n || defId.endsWith(`-${n}`));
  const from = view.players.find((p) => p.id === ev.playerId)?.pos;
  const to = targetSquare(ev.data.target as Target);
  return id && from && to ? [id, from, to] : null;
}

function jag(a: [number, number], b: [number, number], seed: number) {
  const pts = [a];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  for (let i = 1; i < 8; i++) {
    const k = i / 8;
    const off = (((seed * 31 + i * 17) % 11) / 11 - 0.5) * 0.25 * Math.min(len, 120);
    pts.push([a[0] + dx * k - (dy / len) * off, a[1] + dy * k + (dx / len) * off]);
  }
  pts.push(b);
  return pts.map((p) => p.join(',')).join(' ');
}

/** A gentle arc's control point, for streams. */
const mid2 = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.12];

function ShotView({ s }: { s: Shot }) {
  const [a, b] = [s.a, s.b];
  const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.3];
  const style = { color: s.color };
  return (
    <g className={`fx2d fx2d-${s.shape}`} style={style} pointerEvents="none" aria-hidden="true">
      {s.shape === 'jagged' && <polyline className="fx2d-path fx2d-bolt" points={jag(a, b, s.id)} />}
      {s.shape === 'arc' && <path className="fx2d-path" pathLength={1} d={`M${a.join(',')}Q${mid.join(',')} ${b.join(',')}`} />}
      {(s.shape === 'streak' || s.shape === 'rings') && <line className="fx2d-path" pathLength={1} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />}
      {s.shape === 'stream' && (
        <>
          <path className="fx2d-jet" pathLength={1} d={`M${a.join(',')}Q${mid2(a, b).join(',')} ${b.join(',')}`} />
          <path className="fx2d-jet fx2d-flow" pathLength={1} d={`M${a.join(',')}Q${mid2(a, b).join(',')} ${b.join(',')}`} />
        </>
      )}
      {s.shape === 'darts' &&
        [-6, 0, 6].map((o, i) => (
          <line key={o} className="fx2d-path" pathLength={1} style={{ animationDelay: `${i * 0.08}s` }} x1={a[0]} y1={a[1] + o} x2={b[0]} y2={b[1]} />
        ))}
      <circle className="fx2d-hit" cx={b[0]} cy={b[1]} r={s.shape === 'darts' || s.shape === 'jagged' ? 12 : s.shape === 'stream' ? 22 : 18} />
      {s.shape === 'rings' && <circle className="fx2d-hit fx2d-ring" cx={b[0]} cy={b[1]} r={24} />}
    </g>
  );
}

/** Plays the 2D projectile effects for new cast events; mount inside the board's SVG. */
export function Fx2D({ view, cell, targetSquare }: { view: GameView; cell: number; targetSquare: (t: Target) => Pos | null }) {
  const [shots, setShots] = useState<Shot[]>([]);
  const lastSeq = useRef(view.log.length ? view.log[view.log.length - 1].seq : -1);
  const counter = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    const fresh = view.log.filter((e) => e.seq > lastSeq.current);
    if (!fresh.length) return;
    lastSeq.current = fresh[fresh.length - 1].seq;
    const centre = (p: Pos): [number, number] => [p.x * cell + cell / 2, p.y * cell + cell / 2];
    const add: Shot[] = [];
    for (const e of fresh) {
      const hit = fx2dFor(view, e, targetSquare);
      if (hit) add.push({ id: ++counter.current, ...FX2D[hit[0]], a: centre(hit[1]), b: centre(hit[2]) });
    }
    if (!add.length) return;
    setShots((cur) => [...cur, ...add]);
    const ids = new Set(add.map((s) => s.id));
    timers.current.push(setTimeout(() => setShots((cur) => cur.filter((s) => !ids.has(s.id))), 1300));
  }, [view, cell, targetSquare]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  return (
    <>
      {shots.map((s) => (
        <ShotView key={s.id} s={s} />
      ))}
    </>
  );
}
