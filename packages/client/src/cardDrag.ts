import { useEffect, useRef, useState } from 'react';
import { isDrag } from './pointerGesture';

/** Card being dragged from the hand onto the 3D board; targets accept the drop on pointer-up. */
export const cardDrag = { active: false };

/**
 * Drag a usable hand card onto a target (wiz-war-7cc.8). Moving the pointer past a small threshold selects
 * the card (so its targets light up) and shows a ghost; releasing over a highlighted target plays it.
 * A plain click still goes through the card's onClick.
 */
export function useCardDrag(select: (cardId: string) => void) {
  const start = useRef<{ id: string; x: number; y: number; img: string } | null>(null);
  const [ghost, setGhost] = useState<{ img: string; x: number; y: number } | null>(null);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const s = start.current;
      if (!s) return;
      if (!cardDrag.active && isDrag(e.clientX - s.x, e.clientY - s.y, e.pointerType)) {
        cardDrag.active = true;
        select(s.id);
      }
      if (cardDrag.active) setGhost({ img: s.img, x: e.clientX, y: e.clientY });
    };
    const up = () => {
      start.current = null;
      setGhost(null);
      // let the board's pointer-up handlers see the drop first, and swallow the click that follows
      setTimeout(() => (cardDrag.active = false), 0);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [select]);
  const onPointerDown = (cardId: string) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    // touch pointers are captured by the card; release so pointer-up reaches the board
    (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
    start.current = { id: cardId, x: e.clientX, y: e.clientY, img: e.currentTarget.querySelector('img')?.src ?? '' };
  };
  return { onPointerDown, ghost };
}
