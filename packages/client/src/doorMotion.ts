// Doors swinging open as wizards walk through them (wiz-war-8ew.39). The engine logs a 'door' event with
// { key, action: 'pass', from } when a wizard opens a closed door by walking through it; the door stays open
// while the wizard glides across, then swings shut behind them. Held doors stay open from edge.heldBy.
import type { GameView, Pos } from '@wizwar/engine';
import { useEffect, useRef, useState } from 'react';
import { WALK_SPEED } from './animation';

/** How long a passed door stays open: the walk across the square plus a moment to clear the doorway. */
export const DOOR_PASS_MS = (1 / WALK_SPEED) * 1000 + 450;

/** Doors being walked through right now, by edge key, with the square the wizard came from. */
export function useDoorPasses(view: GameView): Record<string, Pos> {
  const [open, setOpen] = useState<Record<string, Pos>>({});
  // start after the events already in the log, so joining or reloading doesn't replay old passes
  const lastSeq = useRef(view.log.length ? view.log[view.log.length - 1].seq : -1);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const fresh = view.log.filter((e) => e.seq > lastSeq.current);
    if (!fresh.length) return;
    lastSeq.current = fresh[fresh.length - 1].seq;
    const add: Record<string, Pos> = {};
    for (const e of fresh) if (e.type === 'door' && e.data?.action === 'pass' && e.data.key && e.data.from) add[e.data.key] = e.data.from;
    if (!Object.keys(add).length) return;
    setOpen((cur) => ({ ...cur, ...add }));
    for (const key of Object.keys(add)) {
      clearTimeout(timers.current.get(key));
      timers.current.set(
        key,
        setTimeout(() => {
          timers.current.delete(key);
          setOpen((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => k !== key)));
        }, DOOR_PASS_MS),
      );
    }
  }, [view]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  return open;
}
