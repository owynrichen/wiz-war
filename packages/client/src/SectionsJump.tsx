// Phones and tablets (wiz-war-3e3.4.5): the Library's and the rules' section picker sits at the top of a page that
// scrolls, so once it is out of sight a small floating "Section" button brings it back and focuses it.
import { useEffect, useState, type RefObject } from 'react';
import { Button } from './ui/Button';

export default function SectionsJump({ target, label }: { target: RefObject<HTMLElement | null>; label: string }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const el = target.current;
    if (!el || typeof IntersectionObserver !== 'function') return;
    const io = new IntersectionObserver(([e]) => setHidden(!e.isIntersecting), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, [target]);
  if (!hidden) return null;
  return (
    <Button
      size="sm"
      className="sections-jump"
      onClick={() => {
        const el = target.current;
        if (!el) return;
        el.scrollIntoView({ block: 'start' });
        (el.querySelector<HTMLElement>('select') ?? el.querySelector<HTMLElement>('a, button'))?.focus({ preventScroll: true });
      }}
    >
      <span aria-hidden="true">↑ </span>
      {label}
    </Button>
  );
}
