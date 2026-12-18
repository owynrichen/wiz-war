import { useEffect, type RefObject } from 'react';

/** While open: a tap outside the element, or Esc (focus back to its first button), closes it. */
export function useDismiss(open: boolean, close: () => void, root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => root.current && !root.current.contains(e.target as Node) && close();
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
      root.current?.querySelector('button')?.focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => (document.removeEventListener('pointerdown', away), document.removeEventListener('keydown', key));
  }, [open, close, root]);
}
