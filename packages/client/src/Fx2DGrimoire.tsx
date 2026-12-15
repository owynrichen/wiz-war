// The Classic Grimoire's bespoke effects on the 2D board (spec 019 §6, wiz-war-420k.18): simple SVG signs of the 3D
// effects in SpellFx.tsx, in the school's olive and parchment gold. Animated by CSS (fx2dGrimoire.css);
// with reduced motion each just fades.
import type { SpellEffect } from './spellFxData';
import { GRIMOIRE_GOLD, GRIMOIRE_OLIVE } from './spellFxData';
import './fx2dGrimoire.css';

export type GrimoireShape = 'slide' | 'swirl' | 'band' | 'ring' | 'veil' | 'hasp' | 'chain' | 'mirror' | 'face' | 'trail' | 'tint';

/** Each Grimoire effect's 2D shape and size in squares. */
export const GRIMOIRE_2D: Record<
  'sector-slide' | 'lair-swirl' | 'seam-close' | 'seam-open' | 'wave-ring' | 'shadow-veil' | 'hasp-decal' | 'spectral-chain' | 'mirror-flash' | 'face-flash' | 'speed-trail' | 'foe-tint',
  [GrimoireShape, number]
> = {
  'sector-slide': ['slide', 2.5],
  'lair-swirl': ['swirl', 0.4],
  'seam-close': ['band', 2.6],
  'seam-open': ['band', 2.6],
  'wave-ring': ['ring', 2.2],
  'shadow-veil': ['veil', 0.5],
  'hasp-decal': ['hasp', 0.3],
  'spectral-chain': ['chain', 0.3],
  'mirror-flash': ['mirror', 0.4],
  'face-flash': ['face', 0.4],
  'speed-trail': ['trail', 0.6],
  'foe-tint': ['tint', 0.45],
};

interface Props {
  s: { effect?: SpellEffect; shape: string; size: number; color: string; a: [number, number]; b?: [number, number]; dir?: 'N' | 'E' | 'S' | 'W'; horiz?: boolean };
  cell: number;
}

/** A curve from a to b bowed to one side. */
const bow = (a: [number, number], b: [number, number], k: number) => `M${a.join(',')}Q${(a[0] + b[0]) / 2 - (b[1] - a[1]) * k},${(a[1] + b[1]) / 2 + (b[0] - a[0]) * k} ${b.join(',')}`;

export function GrimoireView({ s, cell }: Props) {
  const [x, y] = s.a;
  const r = s.size * cell;
  const style = { color: s.color };
  const g = (cls: string, children: React.ReactNode, st: React.CSSProperties = style) => (
    <g className={`fx2d fx2d-sign fx2d-gr fx2d-gr-${cls}`} style={st} pointerEvents="none" aria-hidden="true">
      {children}
    </g>
  );
  switch (s.shape) {
    case 'slide': {
      if (!s.b) return null;
      const dx = s.b[0] - x;
      const dy = s.b[1] - y;
      return g(
        'slide',
        <>
          <rect className="gr-frame gr-slide" style={{ ['--dx' as string]: `${dx}px`, ['--dy' as string]: `${dy}px`, color: GRIMOIRE_GOLD }} x={x - r} y={y - r} width={r * 2} height={r * 2} />
          <rect
            className="gr-frame gr-slide"
            style={{ ['--dx' as string]: `${-dx}px`, ['--dy' as string]: `${-dy}px`, color: GRIMOIRE_OLIVE }}
            x={s.b[0] - r}
            y={s.b[1] - r}
            width={r * 2}
            height={r * 2}
          />
        </>,
      );
    }
    case 'swirl': {
      if (!s.b) return null;
      return g(
        'swirl',
        <>
          <path className="gr-line" pathLength={1} d={bow(s.a, s.b, 0.25)} style={{ color: GRIMOIRE_GOLD }} />
          <path className="gr-line gr-line-late" pathLength={1} d={bow(s.b, s.a, 0.25)} style={{ color: GRIMOIRE_OLIVE }} />
          <circle className="gr-ring" cx={x} cy={y} r={r} />
          <circle className="gr-ring" cx={s.b[0]} cy={s.b[1]} r={r} style={{ color: GRIMOIRE_OLIVE }} />
        </>,
      );
    }
    case 'band': {
      const closing = s.effect === 'seam-close';
      const [dx, dy] = s.horiz === false ? [0, 1] : [1, 0];
      const half = r;
      return g(
        closing ? 'close' : 'open',
        <>
          <line className="gr-band" pathLength={1} x1={x - dx * half} y1={y - dy * half} x2={x} y2={y} />
          <line className="gr-band" pathLength={1} x1={x + dx * half} y1={y + dy * half} x2={x} y2={y} />
          <circle className="gr-pop" cx={x} cy={y} r={cell * 0.35} />
        </>,
      );
    }
    case 'ring':
      return g(
        'ring',
        <>
          {[0, 1, 2].map((i) => (
            <circle key={i} className="gr-wave" style={{ animationDelay: `${i * 0.15}s` }} cx={x} cy={y} r={r} />
          ))}
        </>,
      );
    case 'veil': {
      const w = s.horiz === false ? cell * 0.24 : cell;
      const h = s.horiz === false ? cell : cell * 0.24;
      return g('veil', <rect className="gr-veil" x={x - w / 2} y={y - h / 2} width={w} height={h} rx={3} style={{ color: GRIMOIRE_OLIVE }} />);
    }
    case 'hasp': {
      const k = cell * 0.2;
      return g(
        'hasp',
        <>
          <path className="gr-shackle" d={`M${x - k * 0.6},${y - k * 0.2}v${-k * 0.5}a${k * 0.6},${k * 0.6} 0 0 1 ${k * 1.2},0v${k * 0.5}`} />
          <rect className="gr-lock" x={x - k} y={y - k * 0.2} width={k * 2} height={k * 1.5} rx={2} />
        </>,
      );
    }
    case 'chain': {
      if (!s.b) return null;
      return g(
        'chain',
        <>
          <path className="gr-link" pathLength={1} d={bow(s.a, s.b, 0.06)} />
          <circle className="gr-pop gr-pop-late" cx={s.b[0]} cy={s.b[1]} r={cell * 0.3} />
        </>,
      );
    }
    case 'mirror': {
      if (!s.b) return null;
      const len = Math.hypot(s.b[0] - x, s.b[1] - y) || 1;
      const ux = (s.b[0] - x) / len;
      const uy = (s.b[1] - y) / len;
      const mx = x + ux * cell * 0.4;
      const my = y + uy * cell * 0.4;
      const px = -uy * cell * 0.3;
      const py = ux * cell * 0.3;
      return g(
        'mirror',
        <>
          <line className="gr-pane" x1={mx - px} y1={my - py} x2={mx + px} y2={my + py} />
          <line className="gr-glint" x1={mx - px * 0.8} y1={my - py * 0.8} x2={mx + px * 0.8} y2={my + py * 0.8} />
          <path className="gr-line gr-line-late" pathLength={1} d={bow([mx, my], s.b, -0.08)} />
          <circle className="gr-pop gr-pop-late" cx={s.b[0]} cy={s.b[1]} r={cell * 0.3} />
        </>,
      );
    }
    case 'face': {
      const k = cell * 0.3;
      return g(
        'face',
        <>
          <circle className="gr-face" cx={x} cy={y - cell * 0.3} r={k} />
          <path
            className="gr-face"
            d={`M${x - k * 0.6},${y - cell * 0.3 - k * 0.35}l${k * 0.4},${k * 0.2}M${x + k * 0.6},${y - cell * 0.3 - k * 0.35}l${-k * 0.4},${k * 0.2}M${x - k * 0.55},${y - cell * 0.3 + k * 0.4}l${k * 0.22},${-k * 0.3}l${k * 0.22},${k * 0.3}l${k * 0.22},${-k * 0.3}l${k * 0.22},${k * 0.3}`}
          />
        </>,
      );
    }
    case 'trail':
      return g(
        'trail',
        <>
          {[-0.2, 0, 0.2].map((o, i) => (
            <line key={i} className="gr-speed" pathLength={1} style={{ animationDelay: `${i * 0.06}s` }} x1={x - cell * 0.2} y1={y + o * cell} x2={x - r * 1.6} y2={y + o * cell} />
          ))}
          <circle className="gr-pop" cx={x} cy={y} r={cell * 0.3} />
        </>,
      );
    case 'tint':
      return g(
        'tint',
        <>
          <circle className="gr-tint" cx={x} cy={y} r={r} />
          <circle className="gr-ring" cx={x} cy={y} r={r * 1.3} />
        </>,
      );
    default:
      return null;
  }
}
