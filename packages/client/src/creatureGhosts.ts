// Dead creatures (wiz-war-fgsk): the engine drops a creature from the view on creatureDeath, so the board keeps a
// short-lived, non-interactive "ghost" of it (last seen square, kind, controller) that plays its death clip and fades.
import { useEffect, useRef, useState } from 'react';
import type { GameView } from '@wizwar/engine';
import { clipSeconds } from './animation';

type Creature = NonNullable<GameView['creatures']>[number];
export interface CreatureGhost {
  id: string;
  kind: string;
  controller: string;
  pos: { x: number; y: number };
  started: number;
  /** Lifetime in ms: the death clip, or a quick fade under reduced motion. */
  ms: number;
}

export const GHOST_FADE_MS = 400;
const MAX_GHOSTS = 8;

export const ghostMs = (reduced: boolean) => (reduced ? GHOST_FADE_MS : clipSeconds('death') * 1000);

/**
 * The ghosts after a new view: expired ones are dropped, and each fresh creatureDeath (seq after `lastSeq`) adds one
 * for a creature that was on the board in `before`. A log that went backwards (replay seek, reconnect) clears them.
 */
export function nextGhosts(ghosts: CreatureGhost[], before: Creature[], view: GameView, lastSeq: number, now: number, reduced: boolean): CreatureGhost[] {
  const tail = view.log.length ? view.log[view.log.length - 1].seq : -1;
  if (tail < lastSeq) return [];
  const out = ghosts.filter((g) => now - g.started < g.ms);
  for (const e of view.log) {
    if (e.seq <= lastSeq || e.type !== 'creatureDeath') continue;
    const id = e.data?.creatureId as string | undefined;
    const c = id ? before.find((x) => x.id === id) : undefined;
    if (!c || view.creatures?.some((x) => x.id === id)) continue;
    const i = out.findIndex((g) => g.id === c.id);
    if (i >= 0) out.splice(i, 1);
    out.push({ id: c.id, kind: c.kind, controller: c.controller, pos: { ...c.pos }, started: now, ms: ghostMs(reduced) });
  }
  return out.slice(-MAX_GHOSTS);
}

const prefersReduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function useCreatureGhosts(view: GameView): CreatureGhost[] {
  const [ghosts, setGhosts] = useState<CreatureGhost[]>([]);
  const before = useRef<Creature[]>(view.creatures ?? []);
  const lastSeq = useRef(view.log.length ? view.log[view.log.length - 1].seq : -1);
  useEffect(() => {
    const tail = view.log.length ? view.log[view.log.length - 1].seq : -1;
    if (tail !== lastSeq.current) setGhosts((cur) => nextGhosts(cur, before.current, view, lastSeq.current, performance.now(), prefersReduced()));
    lastSeq.current = tail;
    before.current = view.creatures ?? [];
  }, [view]);
  useEffect(() => {
    if (!ghosts.length) return;
    const now = performance.now();
    const wait = Math.max(0, Math.min(...ghosts.map((g) => g.started + g.ms - now)));
    const tm = setTimeout(() => setGhosts((cur) => cur.filter((g) => performance.now() - g.started < g.ms)), wait + 16);
    return () => clearTimeout(tm);
  }, [ghosts]);
  return ghosts;
}
