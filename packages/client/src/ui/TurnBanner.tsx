import { useEffect, useState } from 'react';
import { dur } from './motion';

/**
 * A painted banner that sweeps in and out when `cue` changes to a new non-null value (a turn starting). It is
 * decoration: aria-hidden (the turn is announced by the game's live region) and never takes input.
 */
export function TurnBanner({ cue, text }: { cue: string | null; text: string }) {
  const [showing, setShowing] = useState<string | null>(null);
  useEffect(() => {
    if (!cue) return;
    setShowing(cue);
    const h = setTimeout(() => setShowing(null), dur('banner') + 50);
    return () => clearTimeout(h);
  }, [cue]);
  if (!showing || dur('banner') <= 0) return null;
  return (
    <div key={showing} className="ui-turn-banner" aria-hidden="true" onAnimationEnd={() => setShowing(null)}>
      <span>{text}</span>
    </div>
  );
}
