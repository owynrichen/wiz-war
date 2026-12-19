// Simplified 2D versions of the projectile effects (specs/003-special-effects FR-007, wiz-war-txh.2): the
// projectile's path drawn as a short animated streak (jagged for lightning, an arc for lobs, three for Fire
// Darts, a gushing jet for Waterbolt and Acid Bath) and a flash at the target, in the effect's colour. With reduced motion only the flash shows, fading
// (styles.css). Other spells (wiz-war-txh.3-6) get a simple sign of their 3D effect: a turning rune ring, a
// flashing dome, a spray of shards, a link between two wizards, a spreading wave, a sector's outline, or motes.
import { playsAs, type CardMarker } from './cardFx';
import { useEffect, useId, useRef, useState } from 'react';
import { SECTOR_SIZE, type GameView, type Pos, type Target } from '@wizwar/engine';
import { artFor, artUrl } from './gameArt';
import { RUNE_OF, SCHOOL_FX, SEAM_OFFSET, schoolCell, spellCues, type Anchor, type SpellEffect } from './spellFxData';
import { projectileFamily, projectileSounds } from './sfx';
import { BreathShape2D, breathOf } from './DrakeBreath2D';
import { boardSpeed } from './boardMotion';
import { GrimoireView, GRIMOIRE_2D, type GrimoireShape } from './Fx2DGrimoire';

type Shape = 'streak' | 'jagged' | 'arc' | 'darts' | 'rings' | 'stream' | 'orb';
const FX2D: Record<string, { color: string; shape: Shape }> = {
  fireball: { color: '#ff6d00', shape: 'arc' },
  waterbolt: { color: '#29b6f6', shape: 'stream' },
  'fire-darts': { color: '#ffab40', shape: 'darts' },
  'lightning-bolt': { color: '#b3e5fc', shape: 'jagged' },
  zot: { color: '#ffe27a', shape: 'jagged' },
  'mental-force': { color: '#c77dff', shape: 'rings' },
  'acid-bath': { color: '#9cff5a', shape: 'stream' },
  'globe-of-pain': { color: '#ff5a3a', shape: 'orb' },
};

interface Sign {
  id: number;
  sign: true;
  effect?: SpellEffect;
  shape: Shape2D;
  size: number;
  color: string;
  a: [number, number];
  b?: [number, number];
  /** the side of a seam portal marker, and whether an edge's line runs across the board */
  dir?: 'N' | 'E' | 'S' | 'W';
  horiz?: boolean;
}

/** Points along a path from `from` that bends and coils into `c` (Absorb Spell); `lane` offsets the coil. */
function coilPoints(from: [number, number], c: [number, number], cell: number, lane = 0, jitter = 0): string {
  const pts: string[] = [];
  const dx = c[0] - from[0];
  const dy = c[1] - from[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const R = Math.min(0.45 * cell, len * 0.18);
  for (let i = 0; i <= 48; i++) {
    const u = i / 48;
    const w = Math.max(0, (u - 0.3) / 0.7);
    const r = R * Math.sin(Math.PI * Math.min(1, w * 1.6)) ** 0.6 * (1 - w) ** 0.4;
    const a = w * w * Math.PI * 8 + lane;
    // seen from above the coil is an ellipse: across the path, and a little along it
    const bow = Math.sin(Math.PI * u) * len * 0.12;
    const j = jitter ? (((i * 7919 + lane * 31) % 13) / 13 - 0.5) * jitter : 0;
    pts.push(
      `${(from[0] + dx * u + nx * (Math.cos(a) * r + bow + j) + (dx / len) * Math.sin(a) * r * 0.5).toFixed(1)},${(from[1] + dy * u + ny * (Math.cos(a) * r + bow + j) + (dy / len) * Math.sin(a) * r * 0.5).toFixed(1)}`,
    );
  }
  return pts.join(' ');
}

/** A gentle curve between two points bowed to one side (`bow` in fractions of its length). */
function bowed(a: [number, number], b: [number, number], bow: number) {
  const m: [number, number] = [(a[0] + b[0]) / 2 - (b[1] - a[1]) * bow, (a[1] + b[1]) / 2 + (b[0] - a[0]) * bow];
  return `M${a.join(',')}Q${m.join(',')} ${b.join(',')}`;
}

/** Share Life on the 2D board: braided red and gold streams flowing both ways, both hearts beating. */
function LifeView({ s, cell }: { s: Sign; cell: number }) {
  const [a, b] = [s.a, s.b!];
  return (
    <g className="fx2d fx2d-sign fx2d-life" pointerEvents="none" aria-hidden="true">
      <path className="fx2d-life-strand" pathLength={1} d={bowed(a, b, -0.12)} />
      <path className="fx2d-life-strand fx2d-life-back" pathLength={1} d={bowed(b, a, -0.12)} />
      <circle className="fx2d-heart" cx={a[0]} cy={a[1]} r={cell * 0.22} />
      <circle className="fx2d-heart fx2d-heart-b" cx={b[0]} cy={b[1]} r={cell * 0.22} />
    </g>
  );
}

/** Absorb Spell on the 2D board: the spell bends and whirls into the card the wizard holds up, and flashes. */
function AbsorbView({ s, cell }: { s: Sign; cell: number }) {
  const [a, b] = [s.a, s.b!];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const c: [number, number] = [a[0] + ((b[0] - a[0]) / len) * cell * 0.3, a[1] + ((b[1] - a[1]) / len) * cell * 0.3];
  const w = cell * 0.16;
  return (
    <g className="fx2d fx2d-sign fx2d-absorb" style={{ color: s.color }} pointerEvents="none" aria-hidden="true">
      <polyline className="fx2d-absorb-jet" pathLength={1} points={coilPoints(b, c, cell)} />
      <polyline className="fx2d-absorb-core" pathLength={1} points={coilPoints(b, c, cell)} />
      <rect className="fx2d-absorb-card" x={c[0] - w / 2} y={c[1] - w * 0.7} width={w} height={w * 1.4} rx={2} />
      <circle className="fx2d-hit fx2d-absorb-flash" cx={c[0]} cy={c[1]} r={cell * 0.3} />
    </g>
  );
}

/** Backlash on the 2D board: the spell streams in, rebounds off a flash of mirror runes in front of the
 * backlashing wizard (`a`) and streaks back into its own caster (`b`), who flashes. */
function ReboundView({ s, cell }: { s: Sign; cell: number }) {
  const [a, b] = [s.a, s.b!];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const m: [number, number] = [a[0] + ((b[0] - a[0]) / len) * cell * 0.4, a[1] + ((b[1] - a[1]) / len) * cell * 0.4];
  return (
    <g className="fx2d fx2d-sign fx2d-rebound" style={{ color: s.color }} pointerEvents="none" aria-hidden="true">
      <path className="fx2d-rebound-in" pathLength={1} d={bowed(b, m, 0.06)} />
      <circle className="fx2d-rebound-mirror" cx={m[0]} cy={m[1]} r={cell * 0.3} />
      <path className="fx2d-rebound-out" pathLength={1} d={bowed(m, b, -0.2)} />
      <circle className="fx2d-hit fx2d-rebound-hit" cx={b[0]} cy={b[1]} r={cell * 0.35} />
    </g>
  );
}

/** Two-point attacks, tricks and throws on the 2D board: a lob (a thrown thing arcing over and landing with a
 * burst), a beam (a straight lance), a tether (shoots out, then is drawn back with what it caught), a drain
 * (motes streaming from the target into the caster) and a swap (two streaks crossing). */
function TwoView({ s, cell }: { s: Sign; cell: number }) {
  const [a, b] = [s.a, s.b!];
  const k = s.shape;
  const hit = k === 'lob' ? cell * s.size * 0.8 : cell * 0.25;
  return (
    <g className={`fx2d fx2d-sign fx2d-two fx2d-${k}`} style={{ color: s.color }} pointerEvents="none" aria-hidden="true">
      {k === 'lob' && (
        <path
          className="fx2d-two-path"
          pathLength={1}
          d={`M${a.join(',')}Q${((a[0] + b[0]) / 2).toFixed(1)},${(Math.min(a[1], b[1]) - Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.4).toFixed(1)} ${b.join(',')}`}
        />
      )}
      {(k === 'beam' || k === 'tether') && <line className="fx2d-two-path" pathLength={1} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />}
      {k === 'drain' && (
        <>
          <path className="fx2d-two-path fx2d-drain-band" pathLength={1} d={bowed(b, a, 0.12)} />
          <path className="fx2d-two-path fx2d-drain-core" pathLength={1} d={bowed(b, a, 0.12)} />
        </>
      )}
      {k === 'drain' && s.effect === 'bloodshard' && (
        <polygon className="fx2d-shard" points={`${a[0]},${a[1] - cell * 0.28} ${a[0] + cell * 0.1},${a[1]} ${a[0]},${a[1] + cell * 0.12} ${a[0] - cell * 0.1},${a[1]}`} />
      )}
      {k === 'swap' && (
        <>
          <circle className="fx2d-swap-ring" cx={a[0]} cy={a[1]} r={cell * 0.4} />
          <circle className="fx2d-swap-ring" cx={b[0]} cy={b[1]} r={cell * 0.4} />
          <path className="fx2d-two-path" pathLength={1} d={bowed(a, b, 0.15)} />
          <path className="fx2d-two-path" pathLength={1} d={bowed(b, a, 0.15)} />
        </>
      )}
      <circle className="fx2d-hit" cx={k === 'drain' || k === 'tether' ? a[0] : b[0]} cy={k === 'drain' || k === 'tether' ? a[1] : b[1]} r={hit} />
    </g>
  );
}

/** One cell of a painted effects sheet (4 x 4 cells of 256 px, light on black), tinted with the current
 * colour: the cell is a luminance mask over a filled square. */
export function PaintedCell({ id, cell, x, y, r, className }: { id: string; cell: number; x: number; y: number; r: number; className: string }) {
  const mask = `fx2d-mask-${useId().replace(/:/g, '')}`;
  const a = artFor('fx', id);
  if (!a?.image) return null;
  const box = { x: x - r, y: y - r, width: 2 * r, height: 2 * r };
  return (
    <g className={className}>
      <mask id={mask} maskUnits="userSpaceOnUse" {...box}>
        <svg {...box} viewBox={`${(cell % 4) * 256} ${Math.floor(cell / 4) * 256} 256 256`}>
          <image href={artUrl(a.image, a)} width={1024} height={1024} />
        </svg>
      </mask>
      <rect {...box} fill="currentColor" mask={`url(#${mask})`} />
    </g>
  );
}
export const hasArt = (id: string) => !!artFor('fx', id)?.image;

function SignView({ s, cell }: { s: Sign; cell: number }) {
  if (GRIMOIRE_2D_SHAPES.includes(s.shape as GrimoireShape)) return <GrimoireView s={s} cell={cell} />;
  if (s.shape === 'life' && s.b) return <LifeView s={s} cell={cell} />;
  if (s.shape === 'absorb' && s.b) return <AbsorbView s={s} cell={cell} />;
  if (s.shape === 'rebound' && s.b) return <ReboundView s={s} cell={cell} />;
  if (TWO_2D.includes(s.shape) && s.b && s.shape !== 'link') return <TwoView s={s} cell={cell} />;
  if (s.shape === 'slash')
    return (
      <g className="fx2d fx2d-sign fx2d-slash" style={{ color: s.color }} pointerEvents="none" aria-hidden="true">
        <path className="fx2d-slash-arc" pathLength={1} d={`M${s.a[0] - cell * 0.35},${s.a[1] + cell * 0.2} Q${s.a[0]},${s.a[1] - cell * 0.45} ${s.a[0] + cell * 0.35},${s.a[1] + cell * 0.2}`} />
      </g>
    );
  const r = s.size * cell;
  const [x, y] = s.a;
  const style = { color: s.color };
  const n = s.shape === 'motes' ? 6 : 8;
  // painted rune circles and the Psychic Storm's vortex, when they have art
  if (s.shape === 'runes' && hasArt('fx-runes'))
    return (
      <g className={`fx2d fx2d-sign fx2d-${s.shape}`} style={style} pointerEvents="none" aria-hidden="true">
        <PaintedCell id="fx-runes" cell={(s.effect && RUNE_OF[s.effect]) ?? schoolCell(s.color)} x={x} y={y} r={r * 1.15} className="fx2d-painted fx2d-painted-turn" />
      </g>
    );
  return (
    <g className={`fx2d fx2d-sign fx2d-${s.shape}`} style={style} pointerEvents="none" aria-hidden="true">
      {s.effect === 'psychic-storm' && hasArt('fx-vortex') && <PaintedCell id="fx-vortex" cell={0} x={x} y={y} r={r} className="fx2d-painted fx2d-painted-spin" />}
      {(s.shape === 'runes' || s.shape === 'dome' || s.shape === 'wave') && <circle className="fx2d-sign-ring" cx={x} cy={y} r={r} />}
      {s.shape === 'square' && <rect className="fx2d-sign-ring" x={x - r} y={y - r} width={r * 2} height={r * 2} />}
      {s.shape === 'link' && s.b && <line className="fx2d-sign-link" x1={x} y1={y} x2={s.b[0]} y2={s.b[1]} />}
      {(s.shape === 'shards' || s.shape === 'motes') &&
        Array.from({ length: n }, (_, i) => {
          const a = (i / n) * Math.PI * 2;
          return s.shape === 'shards' ? (
            <line key={i} className="fx2d-sign-shard" x1={x + Math.cos(a) * r * 0.3} y1={y + Math.sin(a) * r * 0.3} x2={x + Math.cos(a) * r} y2={y + Math.sin(a) * r} />
          ) : (
            <circle key={i} className="fx2d-sign-mote" style={{ animationDelay: `${(i % 3) * 0.12}s` }} cx={x + Math.cos(a) * r * 0.6} cy={y + Math.sin(a) * r * 0.6} r={Math.max(2, cell * 0.05)} />
          );
        })}
    </g>
  );
}

interface Breath {
  id: number;
  breath: true;
  a: [number, number];
  b: [number, number];
}

interface Shot {
  id: number;
  color: string;
  shape: Shape;
  a: [number, number];
  b: [number, number];
}

export type Shape2D = GrimoireShape | 'runes' | 'dome' | 'shards' | 'link' | 'wave' | 'square' | 'motes' | 'life' | 'absorb' | 'rebound' | 'lob' | 'beam' | 'tether' | 'drain' | 'swap' | 'slash';
/** Each spell effect's 2D sign, and its size in squares. */
const SPELL_2D: Record<SpellEffect, [Shape2D, number]> = {
  cast: ['runes', 0.4],
  mark: ['runes', 0.3],
  shield: ['dome', 0.45],
  'full-shield': ['dome', 0.5],
  ward: ['runes', 0.55],
  negate: ['shards', 0.45],
  'anti-anti': ['shards', 0.55],
  absorb: ['absorb', 0],
  backlash: ['rebound', 0],
  dispel: ['runes', 0.5],
  shatter: ['shards', 0.45],
  'fools-gold': ['shards', 0.4],
  featherweight: ['motes', 0.4],
  boost: ['motes', 0.35],
  add: ['motes', 0.4],
  meditate: ['runes', 0.45],
  'psychic-storm': ['wave', 2.5],
  'globe-of-pain': ['wave', 1.5],
  gravity: ['wave', 3],
  'rotate-sector': ['square', SECTOR_SIZE / 2],
  'stone-spikes': ['shards', 0.4],
  disease: ['motes', 0.35],
  'slow-death': ['motes', 0.35],
  'pain-link': ['link', 0.4],
  'share-life': ['life', 0],
  'dust-cloud': ['wave', 0.6],
  fog: ['wave', 3],
  flood: ['wave', 3.5],
  'mist-body': ['motes', 0.35],
  windrider: ['motes', 0.4],
  invisible: ['dome', 0.35],
  astral: ['dome', 0.35],
  'mad-dash': ['motes', 0.45],
  'fire-cloak': ['motes', 0.35],
  'wall-of-fire': ['motes', 0.5],
  'wall-rise': ['motes', 0.5],
  'wall-smash': ['shards', 0.5],
  'create-door': ['motes', 0.4],
  'seal-door': ['runes', 0.3],
  'pick-lock': ['motes', 0.25],
  'pass-wall': ['dome', 0.35],
  'stone-block': ['wave', 0.6],
  vines: ['motes', 0.35],
  thorns: ['motes', 0.35],
  glue: ['wave', 0.4],
  'trap-set': ['runes', 0.3],
  solvent: ['motes', 0.3],
  'ka-bong': ['lob', 0.4],
  powerthrust: ['beam', 0.4],
  'brain-burn': ['beam', 0.3],
  yoink: ['tether', 0.25],
  'thought-steal': ['drain', 0.3],
  swap: ['swap', 0.4],
  'heave-ho': ['lob', 0.5],
  'drop-object': ['shards', 0.35],
  'stone-dead': ['dome', 0.4],
  homunculus: ['motes', 0.4],
  'around-the-corner': ['runes', 0.35],
  'rock-throw': ['lob', 0.4],
  boomstone: ['lob', 0.7],
  tacks: ['lob', 0.3],
  wizardblade: ['slash', 0.4],
  bloodshard: ['drain', 0.3],
  'gem-pulse': ['dome', 0.35],
  'null-powder': ['wave', 0.5],
  ...GRIMOIRE_2D,
};

const GRIMOIRE_2D_SHAPES = Object.values(GRIMOIRE_2D).map(([shape]) => shape);

/** Signs drawn between two points (without the second they fall back to a rune ring). */
const TWO_2D: Shape2D[] = ['slide', 'swirl', 'chain', 'mirror', 'link', 'life', 'absorb', 'rebound', 'lob', 'beam', 'tether', 'drain', 'swap'];

/** The 2D spell signs for an event: [effect, shape, size in squares, colour, centre, second point] in board
 * squares (centres are fractional: a sector's middle, a wall's edge). */
export function spells2dFor(
  view: GameView,
  ev: GameView['log'][number],
  targetSquare: (t: Target) => Pos | null,
): { effect: SpellEffect; shape: Shape2D; size: number; color: string; a: [number, number]; b?: [number, number]; dir?: Sign['dir']; horiz?: boolean }[] {
  const where = (a: Anchor): [number, number] | null => {
    if ('player' in a) {
      const p = view.players.find((x) => x.id === a.player)?.pos;
      return p ? [p.x + 0.5, p.y + 0.5] : null;
    }
    if ('pos' in a) return [a.pos.x + 0.5, a.pos.y + 0.5];
    if ('sector' in a) {
      const s = view.board.sectors[a.sector];
      return s ? [s.origin.x + SECTOR_SIZE / 2, s.origin.y + SECTOR_SIZE / 2] : null;
    }
    const p = targetSquare(a.target);
    return p ? [p.x + 0.5, p.y + 0.5] : null;
  };
  return (spellCues(view, ev) ?? []).flatMap((c) => {
    let a = where(c.at);
    const b = c.to ? where(c.to) : null;
    // a seam portal marker stands on the board's edge; an edge's line runs across (horizontal) or up and down
    if (a && c.dir) a = [a[0] + SEAM_OFFSET[c.dir][0], a[1] + SEAM_OFFSET[c.dir][1]];
    const horiz = 'target' in c.at && c.at.target.kind === 'edge' ? c.at.target.key.startsWith('h') : c.dir ? c.dir === 'N' || c.dir === 'S' : undefined;
    const [shape, size] = SPELL_2D[c.effect];
    const two = TWO_2D.includes(shape);
    if (!a || (two && !b)) return two && a ? [{ effect: c.effect, shape: 'runes' as const, size: 0.4, color: c.color, a }] : [];
    return [{ effect: c.effect, shape, size, color: c.color, a, ...(b ? { b } : {}), ...(c.dir ? { dir: c.dir } : {}), ...(horiz !== undefined ? { horiz } : {}) }];
  });
}

/** The 2D effect for a cast, if it has one: [effect id, caster square, target square]. */
export function fx2dFor(view: GameView, ev: GameView['log'][number], targetSquare: (t: Target) => Pos | null): [string, Pos, Pos] | null {
  if (ev.type !== 'cast' || !ev.data?.defId || !ev.data.target) return null;
  const defId = playsAs(ev.data.defId as string, (school) => SCHOOL_FX[school]) ?? (ev.data.defId as string);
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

/** A thorny star round `c` (Globe of Pain's burst): `n` points out to `r`. */
function thorns(c: [number, number], r: number, n: number) {
  return Array.from({ length: n * 2 }, (_, i) => {
    const a = (i / (n * 2)) * Math.PI * 2;
    const k = i % 2 ? 0.4 : 1;
    return `${(c[0] + Math.cos(a) * r * k).toFixed(1)},${(c[1] + Math.sin(a) * r * k).toFixed(1)}`;
  }).join(' ');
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
      {s.shape === 'darts' && [-6, 0, 6].map((o, i) => <line key={o} className="fx2d-path" pathLength={1} style={{ animationDelay: `${i * 0.08}s` }} x1={a[0]} y1={a[1] + o} x2={b[0]} y2={b[1]} />)}
      {s.shape === 'orb' && (
        <>
          <path className="fx2d-orb-path" pathLength={1} d={`M${a.join(',')}Q${mid2(a, b).join(',')} ${b.join(',')}`} />
          <polygon className="fx2d-orb-burst" points={thorns(b, 26, 10)} />
        </>
      )}
      <circle className="fx2d-hit" cx={b[0]} cy={b[1]} r={s.shape === 'darts' || s.shape === 'jagged' ? 12 : s.shape === 'stream' ? 22 : 18} />
      {s.shape === 'rings' && <circle className="fx2d-hit fx2d-ring" cx={b[0]} cy={b[1]} r={24} />}
    </g>
  );
}

function ShotOrSign({ s, cell }: { s: Shot | Sign | Breath; cell: number }) {
  if ('breath' in s) return <BreathShape2D a={s.a} b={s.b} />;
  return 'sign' in s ? <SignView s={s} cell={cell} /> : <ShotView s={s} />;
}

/** Plays the 2D projectile effects for new cast events; mount inside the board's SVG. */
export function Fx2D({ view, cell, targetSquare }: { view: GameView; cell: number; targetSquare: (t: Target) => Pos | null }) {
  const [shots, setShots] = useState<(Shot | Sign | Breath)[]>([]);
  const lastSeq = useRef(view.log.length ? view.log[view.log.length - 1].seq : -1);
  const counter = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    const fresh = view.log.filter((e) => e.seq > lastSeq.current);
    if (!fresh.length) return;
    lastSeq.current = fresh[fresh.length - 1].seq;
    const centre = (p: Pos): [number, number] => [p.x * cell + cell / 2, p.y * cell + cell / 2];
    const add: (Shot | Sign | Breath)[] = [];
    const px = (p: [number, number]): [number, number] => [p[0] * cell, p[1] * cell];
    for (const e of fresh) {
      const breath = breathOf(view, e, targetSquare);
      if (breath) add.push({ id: ++counter.current, breath: true, a: centre(breath.from), b: centre(breath.to) });
      const hit = fx2dFor(view, e, targetSquare);
      if (hit) add.push({ id: ++counter.current, ...FX2D[hit[0]], a: centre(hit[1]), b: centre(hit[2]) });
      // the shot's sounds: it flies for 0.4 s and hits (the .fx2d-hit animation)
      const family = hit && projectileFamily(hit[0]);
      if (hit && family) projectileSounds(family, [hit[1].x + 0.5, 0.45, hit[1].y + 0.5], [hit[2].x + 0.5, 0.3, hit[2].y + 0.5], 0, 0.4 / boardSpeed());
      for (const g of spells2dFor(view, e, targetSquare))
        add.push({
          id: ++counter.current,
          sign: true,
          effect: g.effect,
          shape: g.shape,
          size: g.size,
          color: g.color,
          a: px(g.a),
          ...(g.b ? { b: px(g.b) } : {}),
          ...(g.dir ? { dir: g.dir } : {}),
          ...(g.horiz !== undefined ? { horiz: g.horiz } : {}),
        });
    }
    if (!add.length) return;
    setShots((cur) => [...cur, ...add]);
    const ids = new Set(add.map((s) => s.id));
    timers.current.push(setTimeout(() => setShots((cur) => cur.filter((s) => !ids.has(s.id))), 2000 / boardSpeed()));
  }, [view, cell, targetSquare]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  return (
    <>
      {shots.map((s) => (
        <ShotOrSign key={s.id} s={s} cell={cell} />
      ))}
    </>
  );
}

/** The author-chosen markers of player-made cards (specs/016-workshop-improvements WS-4): a still rune circle in
 * the card's colour on each object and hex it left, and one over the board for a global effect. */
export function CardMarkers2D({ markers, cell, width, height }: { markers: CardMarker[]; cell: number; width: number; height: number }) {
  return (
    <g className="card-markers" pointerEvents="none" aria-hidden="true">
      {markers.map((m) => {
        const [x, y, r] = m.pos ? [m.pos.x * cell + cell / 2, m.pos.y * cell + cell / 2, cell * 0.42] : [width / 2, height / 2, Math.min(width, height) * 0.3];
        return (
          <g key={m.key} className={m.pos ? 'card-marker' : 'card-marker card-marker-global'} style={{ color: m.color }}>
            {m.wash && <rect className="card-marker-wash" x={-8} y={-8} width={width + 16} height={height + 16} style={{ fill: m.wash }} />}
            {m.cell !== null &&
              (hasArt('fx-runes') ? <PaintedCell id="fx-runes" cell={m.cell} x={x} y={y} r={r} className="card-marker-rune" /> : <circle className="card-marker-ring" cx={x} cy={y} r={r * 0.8} />)}
          </g>
        );
      })}
    </g>
  );
}
