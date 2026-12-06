// The guide's highlights (TutorialGame.tsx, MenuTour.tsx): a dim layer with a hole and a glowing ring round each box,
// and an arrow from the guide to the first. Styles in tutorial.css (.guide-highlights).
import { useId } from 'react';
import type { Box } from './tutorialLayout';

export type Ring = Box & { kind: string };

export function Highlights({ boxes, sub, from }: { boxes: Ring[]; sub: { id: string } | null; from: { x: number; y: number } | null }) {
  const maskId = `guide-mask-${useId().replace(/[^a-z0-9]/gi, '')}`;
  if (!boxes.length) return null;
  const pad = 6;
  const first = boxes[0];
  const to = { x: first.x + first.w / 2, y: first.y + first.h / 2 };
  let pointer: string | null = null;
  if (from) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const d = Math.hypot(dx, dy);
    // stop short of the ring: the arrow points at it, it doesn't cover it
    const stop = Math.min(d - 24, d - Math.max(first.w, first.h) / 2 - pad - 10);
    if (stop > 60) {
      const ux = dx / d;
      const uy = dy / d;
      const ex = from.x + ux * stop;
      const ey = from.y + uy * stop;
      const sx = from.x + ux * 40;
      const sy = from.y + uy * 40;
      pointer = `M${sx},${sy} L${ex},${ey} M${ex - ux * 14 - uy * 8},${ey - uy * 14 + ux * 8} L${ex},${ey} L${ex - ux * 14 + uy * 8},${ey - uy * 14 - ux * 8}`;
    }
  }
  return (
    <svg className="guide-highlights" aria-hidden="true" width="100%" height="100%" data-sub={sub?.id ?? ''}>
      <defs>
        <mask id={maskId}>
          <rect width="100%" height="100%" fill="white" />
          {boxes.map((b, i) => (
            <rect key={i} x={b.x - pad} y={b.y - pad} width={b.w + pad * 2} height={b.h + pad * 2} rx={12} fill="black" />
          ))}
        </mask>
      </defs>
      <rect className="guide-dim" width="100%" height="100%" mask={`url(#${maskId})`} />
      {boxes.map((b, i) => (
        <rect key={i} className="guide-ring" data-kind={b.kind} x={b.x - pad} y={b.y - pad} width={b.w + pad * 2} height={b.h + pad * 2} rx={12} />
      ))}
      {pointer && <path className="guide-pointer" d={pointer} />}
    </svg>
  );
}
