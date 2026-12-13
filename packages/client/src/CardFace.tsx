// A card face drawn from data (cardRender.ts) as an image: the hand, previews and the Library use it when drawn
// cards are on (drawnCards()), or to compare with the scans.
import { useEffect, useRef, useState } from 'react';
import { cardFaceUrl } from './cardRender';
import { cardName } from './i18n';
import { getSetting } from './settings';

/** Cards are drawn by the game from their data (specs/004-card-system; approved 2026-11-29). The Graphics setting
 * (or ?cards=scans for this page) shows the original scans instead, for private comparison: they aren't in the repo
 * (npm run art:fetch-reference copies them from the art share into the git-ignored assets-private/). */
export function drawnCards(): boolean {
  if (getSetting('graphics.cardArt') !== 'scans') return true;
  probeScans();
  return scansMissing;
}

// The scans are only on a developer's machine (assets-private/); without them, scans mode falls back to drawn cards.
let scansMissing = false;
let probed = false;
function probeScans() {
  if (probed || typeof fetch !== 'function') return;
  probed = true;
  fetch('/assets/cards/Elemental/Fireball.png', { method: 'HEAD' })
    .then((r) => (scansMissing = !r.ok))
    .catch(() => (scansMissing = true));
}

export function CardFace({
  defId,
  width = 335,
  className,
  decorative,
  lazy,
  version,
}: {
  defId: string;
  width?: number;
  className?: string;
  decorative?: boolean;
  lazy?: boolean;
  /** redraw when it changes (a player-made card being edited, specs/012-card-creator) */
  version?: number;
}) {
  const [src, setSrc] = useState<string | null>(null);
  // lazy (long lists like the Library's): draw only once the card scrolls into view
  const [visible, setVisible] = useState(!lazy);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (visible || !box.current) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setVisible(true), { rootMargin: '200px' });
    io.observe(box.current);
    return () => io.disconnect();
  }, [visible]);
  useEffect(() => {
    if (!visible) return;
    let live = true;
    // drawn at twice the shown size, so it stays crisp on high-density screens
    void cardFaceUrl(defId, Math.round(width * 2)).then((u) => live && setSrc(u));
    return () => {
      live = false;
    };
  }, [defId, width, visible, version]);
  // the face takes no taps of its own, its card does: the placeholder swapped for the picture under a finger took the
  // press with it and the tap was lost (wiz-war-qvys)
  return src ? (
    <img src={src} alt={decorative ? '' : cardName(defId)} width={width} className={className} draggable={false} style={{ pointerEvents: 'none' }} />
  ) : (
    <div ref={box} className={`card-face-loading ${className ?? ''}`} style={{ width, aspectRatio: '670 / 1052', pointerEvents: 'none' }} />
  );
}
