// A card face drawn from data (cardRender.ts) as an image: the hand, previews and the Library use it when drawn
// cards are on (drawnCards()), or to compare with the scans.
import { useEffect, useState } from 'react';
import { cardFaceUrl } from './cardRender';
import { cardName } from './i18n';

/** Drawn cards replace the scans when asked for (?cards=drawn, remembered; ?cards=scans turns them off), until the
 * painted frames and illustrations are approved and they become the default (specs/004-card-system). */
export function drawnCards(): boolean {
  if (typeof location === 'undefined') return false;
  const asked = new URLSearchParams(location.search).get('cards');
  try {
    if (asked) localStorage.setItem('wizwar.cards', asked);
    return (asked ?? localStorage.getItem('wizwar.cards')) === 'drawn';
  } catch {
    return asked === 'drawn';
  }
}

export function CardFace({ defId, width = 335, className }: { defId: string; width?: number; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    // drawn at twice the shown size, so it stays crisp on high-density screens
    void cardFaceUrl(defId, Math.round(width * 2)).then((u) => live && setSrc(u));
    return () => {
      live = false;
    };
  }, [defId, width]);
  return src ? <img src={src} alt={cardName(defId)} width={width} className={className} draggable={false} /> : <div className={`card-face-loading ${className ?? ''}`} style={{ width, aspectRatio: '670 / 1052' }} />;
}
